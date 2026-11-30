import type { ChainOut } from '../../model/chain.ts'
import { CAPTURE_SAMPLES, type CaptureMessage } from '../messages.ts'

// full-rate record starting at the next GATE rising edge after arm()
export class GateCapture {
  private readonly fs: number
  private armed = false
  private fill = -1
  private t0 = 0
  private audio = new Float32Array(CAPTURE_SAMPLES)
  private env = new Float32Array(CAPTURE_SAMPLES)
  private gate = new Float32Array(CAPTURE_SAMPLES)

  constructor(fs: number) {
    this.fs = fs
  }

  arm(): void {
    this.armed = true
    this.fill = -1
  }

  rising(sample: number): void {
    if (!this.armed) return
    this.armed = false
    this.fill = 0
    this.t0 = sample / this.fs
  }

  // returns the record when it is complete
  write(out: ChainOut, i: number): CaptureMessage | null {
    if (this.fill < 0) return null
    this.audio[this.fill] = out.audio[i]
    this.env[this.fill] = out.env[i]
    this.gate[this.fill] = out.gate[i]
    this.fill += 1
    if (this.fill < CAPTURE_SAMPLES) return null
    const message: CaptureMessage = { type: 'capture', t0: this.t0, fs: this.fs, audio: this.audio, env: this.env, gate: this.gate }
    this.audio = new Float32Array(CAPTURE_SAMPLES)
    this.env = new Float32Array(CAPTURE_SAMPLES)
    this.gate = new Float32Array(CAPTURE_SAMPLES)
    this.fill = -1
    return message
  }
}
