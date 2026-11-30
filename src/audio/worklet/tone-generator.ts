import { peakPressure } from '../../model/params.ts'
import { SILENT_TONE, type ToneParams } from '../messages.ts'

const TWO_PI = 2 * Math.PI

// test tone in pascal: continuous, burst, dB ramp or a sequence of levels
export class ToneGenerator {
  private readonly fs: number
  private tone: ToneParams = SILENT_TONE
  private segmentEnds: number[] = []
  private phase = 0
  // samples since the tone started
  sample = 0

  constructor(fs: number) {
    this.fs = fs
  }

  set(tone: ToneParams): void {
    this.tone = tone
    let end = 0
    this.segmentEnds = (tone.segments ?? []).map((s) => (end += Math.round(s.seconds * this.fs)))
    this.restart()
  }

  restart(): void {
    this.sample = 0
    this.phase = 0
  }

  level(sample = this.sample): number {
    const { levelDbSpl, rampTo, rampSeconds } = this.tone
    if (rampTo === null || rampSeconds <= 0) return levelDbSpl
    const k = Math.min(sample / (rampSeconds * this.fs), 1)
    return levelDbSpl + (rampTo - levelDbSpl) * k
  }

  // the amplitude is interpolated across the block; the phase restarts with each burst or segment
  render(out: Float32Array, n: number): void {
    const t = this.tone
    const bursting = t.burstOnMs > 0 && t.burstOffMs > 0
    const onLength = Math.round((t.burstOnMs * this.fs) / 1000)
    const period = bursting ? onLength + Math.round((t.burstOffMs * this.fs) / 1000) : 0
    const ampStart = peakPressure(this.level(this.sample))
    const ampEnd = peakPressure(this.level(this.sample + n))
    const step = (TWO_PI * t.freqHz) / this.fs
    const segments = t.segments
    for (let i = 0; i < n; i++) {
      const s = this.sample + i
      if (segments) {
        let k = 0
        while (k < segments.length - 1 && s >= this.segmentEnds[k]) k++
        if (k > 0 && s === this.segmentEnds[k - 1]) this.phase = 0
        out[i] = peakPressure(segments[k].levelDbSpl) * Math.sin(this.phase)
      } else {
        let on = true
        if (bursting) {
          const position = s % period
          if (position === 0) this.phase = 0
          on = position < onLength
        }
        const amp = ampStart + ((ampEnd - ampStart) * i) / n
        out[i] = on ? amp * Math.sin(this.phase) : 0
      }
      this.phase += step
      if (this.phase > TWO_PI) this.phase -= TWO_PI
    }
    this.sample += n
  }
}
