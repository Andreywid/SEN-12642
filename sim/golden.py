"""Generate the ngspice reference vectors in public/golden from sim/board.cir."""

import json
import math
import multiprocessing
import os
import subprocess
import sys
import wave
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import numpy as np

FS = 48000
SIM = Path(__file__).resolve().parent
ROOT = SIM.parent
NETLIST = SIM / 'board.cir'
RUNS = SIM / 'runs'
GOLDEN = ROOT / 'public' / 'golden'
SOUNDS = ROOT / 'public' / 'sounds'

# preamp gain (R3/(R1+R2)) times capsule sensitivity (-44 dB re 1 V/Pa): volts at AUDIO per pascal
AUDIO_PER_PA = 31.25 * 6.31e-3
BURST = (0.1, 0.6)
GATE_THRESHOLD = 2.5


@dataclass(frozen=True)
class Scenario:
    name: str
    duration: float
    drive: str = 'pressure'  # 'pressure' at pin, or 'n6': sine straight into N$6 with C4 removed
    freq: float = 0.0
    peak: float = 0.0  # Pa for 'pressure', V for 'n6'
    clap: bool = False
    gain_option: str = 'default'
    c4_mode: str = 'real'
    ripple_vpp: float = 0.0
    ripple_hz: float = 120.0
    # a recording from public/sounds, in pascal at the capsule, as the browser plays it
    sound: str | None = None

    @property
    def is_burst(self) -> bool:
        return self.freq > 0


def burst(name: str, freq: float, audio_amp: float) -> Scenario:
    return Scenario(name, 1.0, freq=freq, peak=audio_amp / AUDIO_PER_PA)


def spl_peak_pa(db_spl: float) -> float:
    return math.sqrt(2) * 20e-6 * 10 ** (db_spl / 20)


SCENARIOS = [
    Scenario('silence', 0.3),
    burst('burst_1k_0p1', 1000, 0.1),
    burst('burst_1k_0p2', 1000, 0.2),
    burst('burst_1k_0p5', 1000, 0.5),
    burst('burst_1k_1p0', 1000, 1.0),
    burst('burst_1k_2p0', 1000, 2.0),
    burst('burst_100_0p5', 100, 0.5),
    burst('burst_5k_0p5', 5000, 0.5),
    Scenario('noc4_1k_1p0', 1.0, drive='n6', freq=1000, peak=1.0, c4_mode='ideal'),
    Scenario('ripple_120_10mv', 0.6, ripple_vpp=0.010),
    Scenario('ripple_120_16mv', 0.6, ripple_vpp=0.016),
    Scenario('ripple_120_30mv', 0.6, ripple_vpp=0.030),
    Scenario('clap', 0.45, clap=True),
    Scenario('gain1m_1k_80db', 1.0, freq=1000, peak=spl_peak_pa(80), gain_option='r17_1m'),
    Scenario('real_palmas', 1.6, sound='palmas'),
    Scenario('real_voz', 2.5, sound='voz'),
    Scenario('real_musica', 2.8, sound='musica'),
]


def sound_pa(sound_id: str, n: int) -> np.ndarray:
    # same samples the browser decodes (int16 / 32768), times the calibration in index.json
    entry = next(e for e in json.loads((SOUNDS / 'index.json').read_text()) if e['id'] == sound_id)
    with wave.open(str(SOUNDS / entry['file'])) as w:
        if w.getframerate() != FS or w.getnchannels() != 1 or w.getsampwidth() != 2:
            raise ValueError(f'{entry["file"]}: expected 48 kHz mono 16-bit')
        raw = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2')
    x = np.zeros(n)
    m = min(n, raw.size)
    x[:m] = raw[:m] / 32768 * entry['paFullScale']
    return x

# (scenario, metric, expected); 1% tolerance, booleans must match exactly
ACCEPTANCE = [
    ('burst_1k_1p0', 'amp', 0.999),
    ('burst_1k_1p0', 'env_mean', 0.797),
    ('burst_1k_1p0', 'env_peak', 1.419),
    ('burst_1k_0p1', 'env_mean', 0.065),
    ('burst_1k_0p1', 'gate_on', False),
    ('noc4_1k_1p0', 'env_mean', 1.95),
    ('ripple_120_10mv', 'amp', 0.0755),
    ('ripple_120_10mv', 'env_mean', 0.049),
    ('gain1m_1k_80db', 'amp', 0.53),
]
TOLERANCE = 0.01


def stimulus(s: Scenario) -> tuple[np.ndarray, np.ndarray]:
    n = round(s.duration * FS)
    t = np.arange(n + 1) / FS
    x = np.zeros(n + 1)
    if s.sound:
        x = sound_pa(s.sound, n + 1)
    elif s.clap:
        start = round(0.1 * FS)
        tail = t[start:] - t[start]
        noise = np.random.default_rng(7).standard_normal(tail.size) * np.exp(-tail / 0.015)
        x[start:] = noise * (3.0 / np.abs(noise).max())
    elif s.is_burst:
        on, off = round(BURST[0] * FS), round(BURST[1] * FS)
        x[on:off + 1] = s.peak * np.sin(2 * np.pi * s.freq * (t[on:off + 1] - t[on]))
    return t, x


def pwl(name: str, node: str, t: np.ndarray, x: np.ndarray) -> list[str]:
    if not np.any(x):
        return [f'{name} {node} 0 PWL(0 0 {t[-1]:.10g} 0)']
    # one pair per continuation line: a single 48k-pair line is over 1 MB
    return [f'{name} {node} 0 PWL('] + [f'+ {ti:.10g} {xi:.9g}' for ti, xi in zip(t, x)] + ['+ )']


def build_netlist(s: Scenario, t: np.ndarray, x: np.ndarray) -> str:
    hits: Counter[str] = Counter()
    out: list[str] = []
    for line in NETLIST.read_text().splitlines():
        stripped = line.strip()
        if stripped.startswith('Bp pin 0'):
            out += pwl('Vpw', 'pin', t, x if s.drive == 'pressure' else np.zeros_like(x))
            hits['stimulus'] += 1
        elif stripped.startswith('tran '):
            out.append(f'tran 5u {s.duration:g} 0 5u')
            hits['tran'] += 1
        elif s.drive == 'n6' and stripped == 'C4 naud n6 1u':
            out.append('Rsh n6x n6 1m')
            out += pwl('Vdrv', 'n6x', t, x)
            hits['c4'] += 1
        elif s.ripple_vpp and stripped == 'VCC vcc 0 DC 5':
            out.append(f'VCC vcc 0 DC 5 SIN(5 {s.ripple_vpp / 2:g} {s.ripple_hz:g})')
            hits['ripple'] += 1
        elif s.gain_option == 'r17_1m' and stripped == 'R3 n4 naud 100k':
            out.append('R17 n4 naud 1Meg')
            hits['gain'] += 1
        else:
            out.append(line)

    expected = Counter(stimulus=1, tran=1)
    if s.drive == 'n6':
        expected['c4'] = 1
    if s.ripple_vpp:
        expected['ripple'] = 1
    if s.gain_option == 'r17_1m':
        expected['gain'] = 1
    if hits != expected:
        raise RuntimeError(f'{s.name}: netlist edits {dict(hits)} != {dict(expected)}')
    return '\n'.join(out) + '\n'


def measure(s: Scenario, t: np.ndarray, data: np.ndarray) -> dict:
    v_audio, v_n6, v_env, v_gate = data[:, 2], data[:, 3], data[:, 4], data[:, 5]
    if s.is_burst:
        w = (t >= BURST[1] - 0.05) & (t < BURST[1])
    elif s.clap:
        w = (t >= 0.10) & (t < 0.15)
    else:
        w = t >= s.duration - 0.1
    driven = v_n6 if s.drive == 'n6' else v_audio
    peak_window = (t >= 0.10) & (t <= 0.15)
    return {
        'amp': float((driven[w].max() - driven[w].min()) / 2),
        'env_mean': float(v_env[w].mean()),
        'env_peak': float(v_env[peak_window].max()),
        'gate_on': bool((v_gate > GATE_THRESHOLD).any()),
    }


def run(s: Scenario) -> tuple[str, dict]:
    t, x = stimulus(s)
    run_dir = RUNS / s.name
    run_dir.mkdir(parents=True, exist_ok=True)
    (run_dir / 'board.cir').write_text(build_netlist(s, t, x))
    result_file = run_dir / 'out.txt'
    result_file.unlink(missing_ok=True)

    proc = subprocess.run(['ngspice', '-b', 'board.cir'], cwd=run_dir, capture_output=True, text=True)
    if proc.returncode != 0 or not result_file.exists():
        raise RuntimeError(f'{s.name}: ngspice failed\n{proc.stdout[-2000:]}\n{proc.stderr[-2000:]}')

    with result_file.open() as f:
        names = [name.lower() for name in f.readline().split()]
    raw = np.loadtxt(result_file, skiprows=1)
    ts = raw[:, names.index('time')]

    def resample(vector: str) -> np.ndarray:
        return np.interp(t, ts, raw[:, names.index(vector)])

    data = np.column_stack([
        t,
        resample('v(pin)'),
        resample('v(audio)'),
        resample('v(n6)'),
        resample('v(envelope)'),
        resample('v(gate)'),
    ])
    np.savetxt(GOLDEN / f'{s.name}.csv', data, fmt='%.7g', delimiter=',',
               header='t,p,v_audio,v_n6,v_env,v_gate', comments='')
    return s.name, measure(s, t, data)


def index_entry(s: Scenario) -> dict:
    return {
        'name': s.name,
        'file': f'{s.name}.csv',
        'fs': FS,
        'duration': s.duration,
        'drive': s.drive,
        'gainOption': s.gain_option,
        'c4Mode': s.c4_mode,
        'rippleVpp': s.ripple_vpp,
        'rippleHz': s.ripple_hz,
        'sound': s.sound,
    }


def main() -> int:
    GOLDEN.mkdir(parents=True, exist_ok=True)
    RUNS.mkdir(parents=True, exist_ok=True)
    # longest runs first so the pool finishes evenly
    order = sorted(SCENARIOS, key=lambda s: (-s.duration, not s.clap))
    with multiprocessing.Pool(min(len(order), os.cpu_count() or 1)) as pool:
        metrics = dict(pool.map(run, order))

    (GOLDEN / 'index.json').write_text(json.dumps([index_entry(s) for s in SCENARIOS], indent=2) + '\n')

    print(f'{"scenario":18s} {"amp (V)":>10s} {"env mean (V)":>13s} {"env peak (V)":>13s}  gate')
    for s in SCENARIOS:
        m = metrics[s.name]
        note = '  (amp at N$6)' if s.drive == 'n6' else ''
        print(f'{s.name:18s} {m["amp"]:10.4f} {m["env_mean"]:13.4f} {m["env_peak"]:13.4f}  '
              f'{"on" if m["gate_on"] else "off"}{note}')

    print('\nacceptance (1%):')
    failed = 0
    for name, key, expected in ACCEPTANCE:
        got = metrics[name][key]
        if isinstance(expected, bool):
            ok = got == expected
        else:
            ok = abs(got - expected) <= TOLERANCE * abs(expected)
        failed += not ok
        shown = str(got) if isinstance(got, bool) else f'{got:.4g}'
        print(f'  {"ok  " if ok else "FAIL"} {name:18s} {key:9s} expected {expected!s:7s} got {shown}')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
