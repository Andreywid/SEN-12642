import { renderNoC4, renderOffline } from '../model/chain.ts'
import { DEFAULT_PARAMS, type BoardParams } from '../model/params.ts'
import type { Golden, Scenario } from './golden.ts'

const GATE_THRESHOLD = 2.5

export interface Metrics {
  name: string
  audioErr: number | null
  envErr: number
  envPeak: number
  envRms: number
  gateDiff: number
  envTol: number
  gateTol: number
  pass: boolean
}

export interface Result {
  scenario: Scenario
  golden: Golden
  audio: Float32Array | null
  env: Float32Array
  gate: Float32Array
  metrics: Metrics
  // first and last instants with input, for the zoom presets
  tOn: number
  tOff: number
}

export const paramsFor = (s: Scenario): BoardParams => ({
  ...DEFAULT_PARAMS,
  gainOption: s.gainOption,
  c4Mode: s.c4Mode,
  rippleVpp: s.rippleVpp,
  rippleHz: s.rippleHz,
})

// envelope error as a share of its peak, in percent
export const envErrorPercent = (m: Metrics): number => (m.envErr / Math.max(m.envPeak, 1e-9)) * 100

// same tolerances as test/chain.test.ts
const tolerance = (name: string): { env: number; gate: number } =>
  name === 'clap' ? { env: 0.05, gate: 0.01 } : { env: 0.03, gate: 0.005 }

function activity(s: Scenario, g: Golden): { tOn: number; tOff: number } {
  const x = s.drive === 'n6' ? g.vN6 : g.p
  let max = 0
  for (const v of x) max = Math.max(max, Math.abs(v))
  const n = g.t.length
  if (max === 0) return { tOn: 0, tOff: g.t[n - 1] }
  let on = 0
  while (on < n && Math.abs(x[on]) < 0.02 * max) on++
  let off = n - 1
  while (off > 0 && Math.abs(x[off]) < 0.02 * max) off--
  return { tOn: g.t[on], tOff: g.t[off] }
}

function measure(s: Scenario, g: Golden, audio: Float32Array | null, env: Float32Array, gate: Float32Array): Metrics {
  let envErr = 0
  let sq = 0
  let envPeak = 0
  let diff = 0
  let audioErr = 0
  for (let i = 0; i < g.vEnv.length; i++) {
    const e = Math.abs(env[i] - g.vEnv[i])
    envErr = Math.max(envErr, e)
    sq += e * e
    envPeak = Math.max(envPeak, g.vEnv[i])
    if (gate[i] > GATE_THRESHOLD !== g.vGate[i] > GATE_THRESHOLD) diff += 1
    if (audio) audioErr = Math.max(audioErr, Math.abs(audio[i] - g.vAudio[i]))
  }
  const tol = tolerance(s.name)
  const gateDiff = diff / g.vEnv.length
  return {
    name: s.name,
    audioErr: audio ? audioErr : null,
    envErr,
    envPeak,
    envRms: Math.sqrt(sq / g.vEnv.length),
    gateDiff,
    envTol: tol.env,
    gateTol: tol.gate,
    pass: envErr <= Math.max(tol.env * envPeak, 0.005) && gateDiff <= tol.gate,
  }
}

// runs the model on the same input as ngspice and compares the outputs
export function compare(s: Scenario, golden: Golden): Result {
  const p = paramsFor(s)
  let audio: Float32Array | null = null
  let env: Float32Array
  let gate: Float32Array
  if (s.drive === 'n6') {
    ;({ env, gate } = renderNoC4(golden.vN6, s.fs, p))
  } else {
    ;({ audio, env, gate } = renderOffline(Float32Array.from(golden.p), s.fs, p))
  }
  return { scenario: s, golden, audio, env, gate, metrics: measure(s, golden, audio, env, gate), ...activity(s, golden) }
}
