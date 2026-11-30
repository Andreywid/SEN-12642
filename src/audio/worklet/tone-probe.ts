import type { ChainOut } from '../../model/chain.ts'
import type { ProbeMessage, ProbeRequest } from '../messages.ts'

// envelope peaks are searched in the first 50 ms
const PEAK_SECONDS = 0.05

export class ToneProbe {
  private readonly fs: number
  private readonly from: number
  private readonly to: number
  private readonly wave: Float32Array
  private count = 0
  private env = 0
  private envIdeal = 0
  private v6 = 0
  private peak = 0
  private peakAt = 0

  constructor(fs: number, request: ProbeRequest) {
    this.fs = fs
    this.from = Math.round(request.from * fs)
    this.to = Math.round(request.to * fs)
    this.wave = new Float32Array(Math.round(request.waveSeconds * fs))
  }

  // `first` is the tone sample index of out[0]; returns the reading once the window has passed
  feed(out: ChainOut, first: number, n: number): ProbeMessage | null {
    for (let i = 0; i < n; i++) {
      const s = first + i
      if (s < PEAK_SECONDS * this.fs && out.env[i] > this.peak) {
        this.peak = out.env[i]
        this.peakAt = s + 1
      }
      if (s < this.from) continue
      if (s - this.from < this.wave.length) this.wave[s - this.from] = out.v6[i]
      if (s < this.to) {
        this.env += out.env[i]
        this.envIdeal += out.envIdeal[i]
        this.v6 += out.v6[i]
        this.count += 1
      }
    }
    if (first + n < this.to || this.count === 0) return null
    return {
      type: 'probe',
      fs: this.fs,
      env: this.env / this.count,
      envIdeal: this.envIdeal / this.count,
      v6: this.v6 / this.count,
      peak: this.peak,
      peakMs: (this.peakAt / this.fs) * 1000,
      wave: this.wave,
    }
  }
}
