import { Detector } from './detector.ts'
import { audioBias, fullScalePa, type BoardParams } from './params.ts'
import { Preamp } from './preamp.ts'

export type InputKind = 'pressure' | 'normalized'

export interface ChainOut {
  audio: Float32Array
  env: Float32Array
  envIdeal: Float32Array
  gate: Float32Array
  v6: Float32Array
}

export function createChainOut(n: number): ChainOut {
  return {
    audio: new Float32Array(n),
    env: new Float32Array(n),
    envIdeal: new Float32Array(n),
    gate: new Float32Array(n),
    v6: new Float32Array(n),
  }
}

export class BoardChain {
  readonly fs: number
  private readonly preamp: Preamp
  private readonly detector: Detector
  // same board with an ideal C4, for comparison
  private readonly idealDetector: Detector
  private substeps = 1
  private h = 0
  private pFS = 0
  private prev = 0

  constructor(fs: number, p: BoardParams) {
    this.fs = fs
    this.preamp = new Preamp(fs, p)
    this.detector = new Detector(fs, p)
    this.idealDetector = new Detector(fs, { ...p, c4Mode: 'ideal' })
    this.setParams(p)
  }

  setParams(p: BoardParams): void {
    this.substeps = p.substeps
    this.h = 1 / (this.fs * p.substeps)
    this.pFS = fullScalePa(p)
    this.preamp.setParams(p)
    this.detector.setParams(p)
    this.idealDetector.setParams({ ...p, c4Mode: 'ideal' })
  }

  reset(): void {
    this.preamp.reset()
    this.detector.reset()
    this.idealDetector.reset()
    this.prev = 0
  }

  // each sample is reached in substeps with the input ramping linearly, like ngspice's PWL
  processBlock(input: Float32Array, kind: InputKind, n: number, out: ChainOut, t0: number): void {
    const k = this.substeps
    const h = this.h
    const scale = kind === 'normalized' ? this.pFS : 1
    // integer index: same result for any block size
    const first = Math.round(t0 * this.fs)
    let prev = this.prev
    for (let i = 0; i < n; i++) {
      const x = input[i] * scale
      const edge = (first + i - 1) * k
      for (let j = 0; j < k; j++) {
        const x0 = prev + ((x - prev) * j) / k
        const x1 = prev + ((x - prev) * (j + 1)) / k
        const audio = this.preamp.step(x0, x1, (edge + j + 1) * h)
        this.detector.step(audio)
        this.idealDetector.step(audio)
      }
      prev = x
      out.audio[i] = this.preamp.audio
      out.env[i] = this.detector.env
      out.envIdeal[i] = this.idealDetector.env
      out.gate[i] = this.detector.gateVoltage
      out.v6[i] = this.detector.v6
    }
    this.prev = prev
  }
}

function slice(out: ChainOut, start: number, n: number): ChainOut {
  return {
    audio: out.audio.subarray(start, start + n),
    env: out.env.subarray(start, start + n),
    envIdeal: out.envIdeal.subarray(start, start + n),
    gate: out.gate.subarray(start, start + n),
    v6: out.v6.subarray(start, start + n),
  }
}

export function renderOffline(p: Float32Array, fs: number, params: BoardParams, blockSize = p.length): ChainOut {
  const chain = new BoardChain(fs, params)
  const out = createChainOut(p.length)
  const step = Math.max(1, blockSize)
  for (let start = 0; start < p.length; start += step) {
    const n = Math.min(step, p.length - start)
    chain.processBlock(p.subarray(start, start + n), 'pressure', n, slice(out, start, n), start / fs)
  }
  return out
}

// C4 removed and N$6 driven directly, as in the noc4 ngspice run
export function renderNoC4(v6: ArrayLike<number>, fs: number, params: BoardParams): { env: Float32Array; gate: Float32Array } {
  const det = new Detector(fs, { ...params, c4Mode: 'ideal' })
  const bias = audioBias(params)
  const k = params.substeps
  const env = new Float32Array(v6.length)
  const gate = new Float32Array(v6.length)
  env[0] = det.env
  gate[0] = det.gateVoltage
  for (let i = 1; i < v6.length; i++) {
    const a = v6[i - 1]
    const b = v6[i]
    for (let j = 0; j < k; j++) det.step(bias + a + ((b - a) * (j + 1)) / k)
    env[i] = det.env
    gate[i] = det.gateVoltage
  }
  return { env, gate }
}
