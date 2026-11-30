import type { BoardParams } from '../model/params.ts'

export interface ToneParams {
  freqHz: number
  // -Infinity is silence
  levelDbSpl: number
  // both > 0 make bursts, starting on
  burstOnMs: number
  burstOffMs: number
  // linear ramp in dB up to rampTo, then hold
  rampTo: number | null
  rampSeconds: number
  // sample-timed level steps; replace levelDbSpl while set
  segments?: { seconds: number; levelDbSpl: number }[]
}

// input: mic or file scaled by L_FS; pa: recordings already in pascal; tone: made in the worklet
export type SourceKind = 'input' | 'pa' | 'tone'

// speakers play the sound at the capsule or the AUDIO output
export type MonitorWhat = 'source' | 'audio'

// sample-exact readings of the tone between two instants after a reset
export interface ProbeRequest {
  from: number
  to: number
  waveSeconds: number
}

export type ToWorklet =
  | { type: 'params'; params: BoardParams }
  | { type: 'source'; kind: SourceKind }
  | ({ type: 'tone' } & ToneParams)
  | { type: 'capture' }
  // the probe goes with the reset so no audio block falls between them
  | { type: 'reset'; probe?: ProbeRequest }
  | { type: 'listen'; gain: number; what: MonitorWhat }
  | { type: 'recycle'; buffer: ArrayBuffer }

// one value per audio block; v6 is a 10 ms average of N$6
export interface FrameMessage {
  type: 'frame'
  t0: number
  fs: number
  n: number
  samples: number
  audioMin: Float32Array
  audioMax: Float32Array
  env: Float32Array
  envIdeal: Float32Array
  gate: Float32Array
  v6: Float32Array
  pPeak: Float32Array
  // sample-exact GATE edges, read with frameEdges()
  edges: Float32Array
  // start time of the current tone and its level now
  toneT0: number
  toneLevel: number
  // incremented on every reset
  epoch: number
}

export interface CaptureMessage {
  type: 'capture'
  t0: number
  fs: number
  audio: Float32Array
  env: Float32Array
  gate: Float32Array
}

// means over [from, to), envelope peak of the first 50 ms and N$6 samples from `from`
export interface ProbeMessage {
  type: 'probe'
  fs: number
  env: number
  envIdeal: number
  v6: number
  peak: number
  peakMs: number
  wave: Float32Array
}

export type FromWorklet = FrameMessage | CaptureMessage | ProbeMessage

export const FRAME_BLOCKS = 8
// audioMin, audioMax, env, envIdeal, gate, v6, pPeak, edges
export const FRAME_CHANNELS = 8
export const MAX_EDGES = FRAME_BLOCKS - 1
export const CAPTURE_SAMPLES = 4096

export const SILENT_TONE: ToneParams = {
  freqHz: 1000,
  levelDbSpl: -Infinity,
  burstOnMs: 0,
  burstOffMs: 0,
  rampTo: null,
  rampSeconds: 0,
}

export interface GateEdge {
  t: number
  rising: boolean
}

// edges channel: [count, e1, e2, ...], each e = ±(1 + seconds after t0), + for rising
export function frameEdges(f: FrameMessage): GateEdge[] {
  const count = Math.min(f.edges[0], MAX_EDGES)
  const out: GateEdge[] = []
  for (let i = 1; i <= count; i++) {
    const v = f.edges[i]
    out.push({ t: f.t0 + Math.abs(v) - 1, rising: v > 0 })
  }
  return out
}
