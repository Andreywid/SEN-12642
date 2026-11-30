import { afterAll, describe, expect, it } from 'vitest'
import { DEFAULT_PARAMS, f1, f2, preampGain, sensitivity, type BoardParams, type GainOption } from '../src/model/params.ts'
import { Preamp } from '../src/model/preamp.ts'
import { loadGolden, loadIndex, paramsFor, type GoldenScenario } from './golden.ts'
import { halfSpan, maxAbsDiff, sineAmplitude } from './signal.ts'

const FS = 48000

interface Trace {
  t: Float64Array
  v: Float64Array
}

// drives the preamp with an analytic pressure evaluated at every substep edge
function run(p: BoardParams, fs: number, duration: number, pressure: (t: number) => number): Trace {
  const pre = new Preamp(fs, p)
  const k = p.substeps
  const h = 1 / (fs * k)
  const n = Math.round(duration * fs)
  const t = new Float64Array(n + 1)
  const v = new Float64Array(n + 1)
  v[0] = pre.audio
  let edge = 0
  for (let i = 1; i <= n; i++) {
    for (let j = 0; j < k; j++) {
      const t0 = edge * h
      edge += 1
      pre.step(pressure(t0), pressure(edge * h), edge * h)
    }
    t[i] = i / fs
    v[i] = pre.audio
  }
  return { t, v }
}

// feeds sampled pressure the way ngspice's PWL sees it: linear between samples
function runSampled(p: BoardParams, fs: number, pressure: Float64Array): Float64Array {
  const pre = new Preamp(fs, p)
  const k = p.substeps
  const h = 1 / (fs * k)
  const out = new Float64Array(pressure.length)
  out[0] = pre.audio
  for (let i = 1; i < pressure.length; i++) {
    const a = pressure[i - 1]
    const b = pressure[i]
    for (let j = 0; j < k; j++) {
      pre.step(a + ((b - a) * j) / k, a + ((b - a) * (j + 1)) / k, ((i - 1) * k + j + 1) * h)
    }
    out[i] = pre.audio
  }
  return out
}

const sine = (f: number, peak: number) => (t: number) => peak * Math.sin(2 * Math.PI * f * t)

function expectRel(actual: number, expected: number, rel: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(Math.abs(expected) * rel)
}

describe('Preamp', () => {
  it('rests at 2.5 V in silence', () => {
    const { v } = run(DEFAULT_PARAMS, FS, 0.1, () => 0)
    expect(maxAbsDiff(v, new Float64Array(v.length).fill(2.5))).toBeLessThan(1e-12)
  })

  it('1 Pa peak at 1 kHz gives 0.1972 V at AUDIO', () => {
    const { t, v } = run(DEFAULT_PARAMS, FS, 0.7, sine(1000, 1))
    expectRel(sineAmplitude(t, v, 1000, 0.5, 0.7), 0.1972, 0.005)
  })

  describe.each<GainOption>(['default', 'r17_1m'])('corners with gain %s', (gainOption) => {
    const p: BoardParams = { ...DEFAULT_PARAMS, gainOption }
    const midband = 0.1
    const peak = midband / (preampGain(p) * sensitivity(p))

    it('is 3 dB down at f1', () => {
      const f = f1(p)
      const { t, v } = run(p, FS, 3, sine(f, peak))
      const db = 20 * Math.log10(sineAmplitude(t, v, f, 1, 3) / midband)
      expect(Math.abs(db + 3.01)).toBeLessThanOrEqual(0.3)
    })

    it('is 3 dB down at f2', () => {
      const f = f2(p)
      // f2 of the stock gain is 31 kHz, above Nyquist at 48 kHz, so use a fast grid
      const fs = 960000
      const { t, v } = run(p, fs, 40 / f, sine(f, peak))
      const db = 20 * Math.log10(sineAmplitude(t, v, f, 10 / f, 40 / f) / midband)
      expect(Math.abs(db + 3.01)).toBeLessThanOrEqual(0.3)
    })
  })

  it('10 mVpp of 120 Hz supply ripple shows as 75.6 mV at AUDIO', () => {
    const p: BoardParams = { ...DEFAULT_PARAMS, rippleVpp: 0.01, rippleHz: 120 }
    const { t, v } = run(p, FS, 0.6, () => 0)
    expectRel(sineAmplitude(t, v, 120, 0.4, 0.6), 0.0756, 0.01)
  })

  it('20 Pa peak at 1 kHz clips at the LMV324 output limits', () => {
    const { t, v } = run(DEFAULT_PARAMS, FS, 0.3, sine(1000, 20))
    const tail = v.filter((_, i) => t[i] >= 0.2)
    expect(Math.min(...tail)).toBe(DEFAULT_PARAMS.volAudio)
    expect(Math.max(...tail)).toBe(DEFAULT_PARAMS.vohAudio)
  })
})

describe('Preamp against ngspice', () => {
  const rows: string[] = []
  afterAll(() => {
    console.log(['scenario            max err (mV)   tolerance (mV)', ...rows].join('\n'))
  })

  const scenarios = loadIndex().filter((s) => s.drive === 'pressure')
  it.each(scenarios.map((s) => [s.name, s] as [string, GoldenScenario]))('%s', (_name, s) => {
    const golden = loadGolden(s)
    const audio = runSampled(paramsFor(s), s.fs, golden.p)
    const err = maxAbsDiff(audio, golden.vAudio)
    const tol = Math.max(0.002, 0.005 * halfSpan(golden.vAudio))
    rows.push(`${s.name.padEnd(18)} ${(err * 1e3).toFixed(3).padStart(12)} ${(tol * 1e3).toFixed(3).padStart(16)}`)
    expect(err).toBeLessThanOrEqual(tol)
  })
})
