import { afterAll, describe, expect, it } from 'vitest'
import { renderNoC4, renderOffline } from '../src/model/chain.ts'
import { loadGolden, loadIndex, paramsFor, type GoldenData, type GoldenScenario } from './golden.ts'

const GATE_THRESHOLD = 2.5

interface Tolerance {
  envRel: number
  gateFraction: number
}

const toleranceFor = (s: GoldenScenario): Tolerance =>
  s.name === 'clap' ? { envRel: 0.05, gateFraction: 0.01 } : { envRel: 0.03, gateFraction: 0.005 }

function simulate(s: GoldenScenario, g: GoldenData): { env: ArrayLike<number>; gate: ArrayLike<number> } {
  const p = paramsFor(s)
  if (s.drive === 'n6') return renderNoC4(g.vN6, s.fs, p)
  return renderOffline(Float32Array.from(g.p), s.fs, p)
}

interface Metrics {
  maxErr: number
  peak: number
  rms: number
  gateDiff: number
}

function compare(env: ArrayLike<number>, gate: ArrayLike<number>, g: GoldenData): Metrics {
  let maxErr = 0
  let sq = 0
  let peak = 0
  let gateDiff = 0
  for (let i = 0; i < g.vEnv.length; i++) {
    const e = Math.abs(env[i] - g.vEnv[i])
    maxErr = Math.max(maxErr, e)
    sq += e * e
    peak = Math.max(peak, g.vEnv[i])
    if (gate[i] > GATE_THRESHOLD !== g.vGate[i] > GATE_THRESHOLD) gateDiff += 1
  }
  return { maxErr, peak, rms: Math.sqrt(sq / g.vEnv.length), gateDiff: gateDiff / g.vEnv.length }
}

describe('BoardChain against ngspice', () => {
  const rows: string[] = []
  afterAll(() => {
    const header = 'scenario            max err (mV)  max err (% peak)  rms (mV)  GATE diff (%)  tolerance'
    console.log([header, ...rows].join('\n'))
  })

  it.each(loadIndex().map((s) => [s.name, s] as [string, GoldenScenario]))('%s', (_name, s) => {
    const g = loadGolden(s)
    const { env, gate } = simulate(s, g)
    const m = compare(env, gate, g)
    const tol = toleranceFor(s)
    const envLimit = Math.max(tol.envRel * m.peak, 0.005)
    rows.push(
      [
        s.name.padEnd(18),
        (m.maxErr * 1e3).toFixed(2).padStart(13),
        ((m.maxErr / m.peak) * 100).toFixed(2).padStart(17),
        (m.rms * 1e3).toFixed(3).padStart(9),
        (m.gateDiff * 100).toFixed(3).padStart(14),
        `  ${(tol.envRel * 100).toFixed(0)}% / ${(tol.gateFraction * 100).toFixed(1)}%`,
      ].join(' '),
    )
    expect(m.maxErr).toBeLessThanOrEqual(envLimit)
    expect(m.gateDiff).toBeLessThanOrEqual(tol.gateFraction)
  })
})

describe('BoardChain block size', () => {
  const index = loadIndex()
  // ripple exercises the time base, the burst exercises GATE switching
  it.each(['burst_1k_1p0', 'ripple_120_16mv'])('%s gives identical output for any block split', (name) => {
    const s = index.find((x) => x.name === name)
    if (!s) throw new Error(`missing scenario ${name}`)
    const p = Float32Array.from(loadGolden(s).p)
    const params = paramsFor(s)
    const whole = renderOffline(p, s.fs, params)
    for (const block of [128, 100, 256]) {
      const split = renderOffline(p, s.fs, params, block)
      expect(split.audio).toEqual(whole.audio)
      expect(split.env).toEqual(whole.env)
      expect(split.envIdeal).toEqual(whole.envIdeal)
      expect(split.gate).toEqual(whole.gate)
      expect(split.v6).toEqual(whole.v6)
    }
  })
})
