import { describe, expect, it } from 'vitest'
import { SchmittComparator } from '../src/model/comparator.ts'
import { Detector } from '../src/model/detector.ts'
import { DEFAULT_PARAMS, type BoardParams } from '../src/model/params.ts'

const FS = 48000
const BURST_ON = 0.1
const BURST_OFF = 0.6

interface Trace {
  t: Float64Array
  env: Float64Array
  gate: Uint8Array
  v6: Float64Array
}

// AUDIO = 2.5 + A sin(2 pi f (t - 0.1)) during the burst, evaluated at every substep
function runBurst(p: BoardParams, amp: number, f: number, duration = 1.0): Trace {
  const det = new Detector(FS, p)
  const k = p.substeps
  const h = 1 / (FS * k)
  const n = Math.round(duration * FS)
  const t = new Float64Array(n + 1)
  const env = new Float64Array(n + 1)
  const gate = new Uint8Array(n + 1)
  const v6 = new Float64Array(n + 1)
  env[0] = det.env
  let edge = 0
  for (let i = 1; i <= n; i++) {
    for (let j = 0; j < k; j++) {
      edge += 1
      const te = edge * h
      const on = te >= BURST_ON && te <= BURST_OFF
      det.step(2.5 + (on ? amp * Math.sin(2 * Math.PI * f * (te - BURST_ON)) : 0))
    }
    t[i] = i / FS
    env[i] = det.env
    gate[i] = det.gateOn ? 1 : 0
    v6[i] = det.v6
  }
  return { t, env, gate, v6 }
}

function mean(v: Float64Array, t: Float64Array, from: number, to: number): number {
  let sum = 0
  let n = 0
  for (let i = 0; i < v.length; i++) {
    if (t[i] >= from && t[i] < to) {
      sum += v[i]
      n += 1
    }
  }
  return sum / n
}

function expectRel(actual: number, expected: number, rel: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(Math.abs(expected) * rel)
}

const sampleAt = (time: number): number => Math.round(time * FS)

describe('Detector', () => {
  it('rests at the 5 mV floor with GATE low', () => {
    const det = new Detector(FS, DEFAULT_PARAMS)
    for (let i = 0; i < FS * DEFAULT_PARAMS.substeps * 0.1; i++) det.step(2.5)
    expect(det.env).toBeCloseTo(0.005, 9)
    expect(det.gateOn).toBe(false)
    expect(det.gateVoltage).toBe(DEFAULT_PARAMS.gateLow)
  })

  describe('1 V burst at 1 kHz', () => {
    const r = runBurst(DEFAULT_PARAMS, 1.0, 1000)

    it('peaks at 1.419 V 7.8 ms into the burst', () => {
      let best = 0
      for (let i = sampleAt(0.1); i <= sampleAt(0.15); i++) if (r.env[i] > r.env[best]) best = i
      expectRel(r.env[best], 1.419, 0.03)
      expectRel((r.t[best] - BURST_ON) * 1e3, 7.8, 0.03)
    })

    it('settles at 0.797 V with N$6 lifted 0.58 V by C4', () => {
      expectRel(mean(r.env, r.t, 0.55, 0.6), 0.797, 0.03)
      expectRel(mean(r.v6, r.t, 0.55, 0.6), 0.58, 0.05)
    })

    it('decays to 1/e in 105.5 ms and drops GATE 215 ms after the burst', () => {
      const end = sampleAt(BURST_OFF)
      const target = r.env[end] / Math.E
      let decay = end
      while (r.env[decay] >= target) decay++
      let off = end
      while (r.gate[off]) off++
      expect(Math.abs((r.t[decay] - BURST_OFF) * 1e3 - 105.5)).toBeLessThanOrEqual(5)
      expect(Math.abs((r.t[off] - BURST_OFF) * 1e3 - 215)).toBeLessThanOrEqual(10)
    })
  })

  it('0.1 V settles at 0.065 V and never fires GATE', () => {
    const r = runBurst(DEFAULT_PARAMS, 0.1, 1000)
    expectRel(mean(r.env, r.t, 0.55, 0.6), 0.065, 0.03)
    expect(r.gate.some((g) => g === 1)).toBe(false)
  })

  it('0.2 V fires GATE and holds it until the burst ends', () => {
    const r = runBurst(DEFAULT_PARAMS, 0.2, 1000)
    const first = r.gate.indexOf(1)
    expect(first).toBeGreaterThan(0)
    expect(r.gate.subarray(first, sampleAt(BURST_OFF) + 1).every((g) => g === 1)).toBe(true)
  })

  it('ideal C4 (no DC at N$6) settles at 1.95 V for 1 V', () => {
    const r = runBurst({ ...DEFAULT_PARAMS, c4Mode: 'ideal' }, 1.0, 1000)
    expectRel(mean(r.env, r.t, 0.55, 0.6), 1.95, 0.03)
  })

  it('runs 10 s of 48 kHz audio with 4 substeps in under 1 s', () => {
    const det = new Detector(FS, DEFAULT_PARAMS)
    const steps = 10 * FS * DEFAULT_PARAMS.substeps
    const w = (2 * Math.PI * 1000) / (FS * DEFAULT_PARAMS.substeps)
    const start = performance.now()
    for (let s = 0; s < steps; s++) det.step(2.5 + 0.5 * Math.sin(w * s))
    expect(performance.now() - start).toBeLessThan(1000)
  })
})

describe('SchmittComparator', () => {
  it('switches at 161.3 mV going up and 111.8 mV going down', () => {
    const cmp = new SchmittComparator(DEFAULT_PARAMS)
    let up = NaN
    let down = NaN
    for (let mv = 0; mv <= 300; mv += 0.01) {
      if (cmp.update(mv / 1e3) && Number.isNaN(up)) up = mv
    }
    for (let mv = 300; mv >= 0; mv -= 0.01) {
      if (!cmp.update(mv / 1e3) && Number.isNaN(down)) down = mv
    }
    expect(Math.abs(up - 161.3)).toBeLessThanOrEqual(1)
    expect(Math.abs(down - 111.8)).toBeLessThanOrEqual(1)
  })
})
