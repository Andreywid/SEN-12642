import type { ChainOut } from '../../model/chain.ts'
import { FRAME_BLOCKS, FRAME_CHANNELS, MAX_EDGES, type FrameMessage } from '../messages.ts'

const FRAME_BYTES = FRAME_CHANNELS * FRAME_BLOCKS * Float32Array.BYTES_PER_ELEMENT
const POOL_SIZE = 16
const EDGES = 7 * FRAME_BLOCKS

export type FrameInfo = Pick<FrameMessage, 'toneT0' | 'toneLevel' | 'epoch'>

// packs one value per audio block into transferable buffers that the main thread returns
export class FrameBuilder {
  private readonly fs: number
  private readonly pool: ArrayBuffer[] = []
  private data: Float32Array | null = null
  private blocks = 0
  private samples = 0
  private t0 = 0
  // N$6 through a 10 ms one-pole average: the DC held by C4, without the 1 kHz ripple
  private v6 = 0
  private readonly v6Alpha: number

  constructor(fs: number) {
    this.fs = fs
    this.v6Alpha = 1 - Math.exp(-1 / (fs * 0.01))
    for (let i = 0; i < POOL_SIZE; i++) this.pool.push(new ArrayBuffer(FRAME_BYTES))
  }

  recycle(buffer: ArrayBuffer): void {
    if (buffer.byteLength === FRAME_BYTES) this.pool.push(buffer)
  }

  // drops the frame being filled, which belongs to the run before a reset
  reset(): void {
    if (this.data) this.pool.push(this.data.buffer as ArrayBuffer)
    this.data = null
    this.v6 = 0
  }

  open(sample: number): void {
    if (this.data) return
    this.data = new Float32Array(this.pool.pop() ?? new ArrayBuffer(FRAME_BYTES))
    this.data[EDGES] = 0
    this.blocks = 0
    this.samples = 0
    this.t0 = sample / this.fs
  }

  // edges channel: [count, ±(1 + seconds after t0), ...]
  addEdge(sample: number, rising: boolean): void {
    const f = this.data
    if (!f || f[EDGES] >= MAX_EDGES) return
    const dt = sample / this.fs - this.t0
    const count = f[EDGES]
    f[EDGES + 1 + count] = rising ? 1 + dt : -(1 + dt)
    f[EDGES] = count + 1
  }

  // returns the frame when it holds FRAME_BLOCKS blocks
  write(out: ChainOut, n: number, pPeak: number, info: FrameInfo): FrameMessage | null {
    const f = this.data
    if (!f) return null
    let lo = Infinity
    let hi = -Infinity
    for (let i = 0; i < n; i++) {
      const a = out.audio[i]
      if (a < lo) lo = a
      if (a > hi) hi = a
      this.v6 += (out.v6[i] - this.v6) * this.v6Alpha
    }
    const B = FRAME_BLOCKS
    const b = this.blocks
    f[b] = lo
    f[B + b] = hi
    f[2 * B + b] = out.env[n - 1]
    f[3 * B + b] = out.envIdeal[n - 1]
    f[4 * B + b] = out.gate[n - 1]
    f[5 * B + b] = this.v6
    f[6 * B + b] = pPeak
    this.blocks += 1
    this.samples += n
    if (this.blocks < B) return null

    this.data = null
    return {
      type: 'frame',
      t0: this.t0,
      fs: this.fs,
      n: B,
      samples: this.samples,
      audioMin: f.subarray(0, B),
      audioMax: f.subarray(B, 2 * B),
      env: f.subarray(2 * B, 3 * B),
      envIdeal: f.subarray(3 * B, 4 * B),
      gate: f.subarray(4 * B, 5 * B),
      v6: f.subarray(5 * B, 6 * B),
      pPeak: f.subarray(6 * B, 7 * B),
      edges: f.subarray(7 * B, 8 * B),
      ...info,
    }
  }
}
