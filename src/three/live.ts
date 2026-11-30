import type { FrameMessage } from '../audio/messages.ts'
import { P_REF, type BoardParams } from '../model/params.ts'
import { NET_ROLES, type NetRole } from './nets.ts'

export interface Readings {
  audioPeak: number
  v6: number
  env: number
  gateOn: boolean
  soundDb: number
}

const ATTACK = 0.03
const RELEASE = 0.3
const RIPPLE_FULL = 0.04
// AUDIO peak window, about 0.3 s like the scope readout
const PEAK_FRAMES = 14

// square root so a 0.1 V signal still shows; 1 V is full brightness
const glow = (v: number): number => Math.sqrt(Math.min(Math.max(v, 0), 1))

export class LiveLevels {
  readonly level: Record<NetRole, number> = { mic: 0, audio: 0, v6: 0, rect: 0, env: 0, gate: 0, vcc: 0 }
  private readonly target: Record<NetRole, number> = { mic: 0, audio: 0, v6: 0, rect: 0, env: 0, gate: 0, vcc: 0 }
  readonly readings: Readings = { audioPeak: 0, v6: 0, env: 0, gateOn: false, soundDb: -Infinity }
  private readonly peaks = new Float32Array(PEAK_FRAMES)
  private peakIndex = 0

  ingest(f: FrameMessage, p: BoardParams): void {
    const bias = (p.vcc * p.r6) / (p.r5 + p.r6)
    let peak = 0
    let pPeak = 0
    for (let i = 0; i < f.n; i++) {
      peak = Math.max(peak, f.audioMax[i] - bias, bias - f.audioMin[i])
      pPeak = Math.max(pPeak, f.pPeak[i])
    }
    const env = f.env[f.n - 1]
    const gateOn = f.gate[f.n - 1] > (p.gateHigh + p.gateLow) / 2
    const soundDb = pPeak > 0 ? 20 * Math.log10(pPeak / (Math.SQRT2 * P_REF)) : -Infinity
    this.peaks[this.peakIndex] = peak
    this.peakIndex = (this.peakIndex + 1) % PEAK_FRAMES
    let held = 0
    for (const v of this.peaks) held = Math.max(held, v)
    const r = this.readings
    r.audioPeak = held
    r.v6 = f.v6[f.n - 1]
    r.env = env
    r.gateOn = gateOn
    r.soundDb = soundDb

    const t = this.target
    t.mic = Math.min(Math.max((soundDb - 60) / 60, 0), 1)
    t.audio = glow(peak)
    // N$6 carries the same AC as AUDIO; C4 only removes the DC
    t.v6 = glow(peak)
    t.rect = glow(env - p.envFloor)
    t.env = glow(env - p.envFloor)
    t.gate = gateOn ? 1 : 0
    t.vcc = Math.min(p.rippleVpp / RIPPLE_FULL, 1)
  }

  // fast attack and slow release to avoid flicker
  step(dt: number): void {
    for (const role of NET_ROLES) {
      const target = this.target[role]
      const current = this.level[role]
      const tau = target > current ? ATTACK : RELEASE
      this.level[role] = current + (target - current) * (1 - Math.exp(-dt / tau))
    }
  }

  reset(): void {
    for (const role of NET_ROLES) {
      this.level[role] = 0
      this.target[role] = 0
    }
  }
}
