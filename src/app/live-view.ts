import type { FrameMessage } from '../audio/messages.ts'
import { P_REF, audioBias, fullScalePa, splFromAudioAmplitude, type BoardParams } from '../model/params.ts'
import { setText } from '../shared/dom.ts'
import { num, volts } from '../shared/format.ts'
import type { Controls } from '../ui/controls/controls.ts'
import { elements } from './elements.ts'
import { eachScope, type Scopes } from './scopes.ts'
import type { Stage } from './stage.ts'

// AUDIO peak is held over the last 0.3 s of frames
const PEAK_FRAMES = 14

// readouts, scopes, meter and board, fed by every worklet frame
export class LiveView {
  private readonly scopes: Scopes
  private readonly controls: Controls
  private readonly stage: Stage
  private readonly peaks = new Float32Array(PEAK_FRAMES)
  private peakIndex = 0
  // a finished scene holds the screen
  frozen = false

  constructor(scopes: Scopes, controls: Controls, stage: Stage) {
    this.scopes = scopes
    this.controls = controls
    this.stage = stage
  }

  show(f: FrameMessage): void {
    const params = this.controls.current.params
    const dt = f.samples / f.n / f.fs
    const columns = { audioMin: f.audioMin, audioMax: f.audioMax, env: f.env, envIdeal: f.envIdeal, gate: f.gate, v6: f.v6 }
    eachScope(this.scopes, (s) => s.push(f.t0, dt, f.n, columns))

    const audio = this.recentPeak(f, params)
    let pressure = 0
    for (let i = 0; i < f.n; i++) pressure = Math.max(pressure, f.pPeak[i])
    const env = f.env[f.n - 1]
    const gateOn = f.gate[f.n - 1] > (params.gateHigh + params.gateLow) / 2

    setText(elements.readoutAudio, `${volts(audio)}p`)
    setText(elements.readoutSpl, audio > 0.002 ? `≈ ${num(splFromAudioAmplitude(params, audio), 1)} dB SPL` : '')
    setText(elements.readoutEnv, volts(env))
    setText(elements.readoutGate, gateOn ? 'LIGADO' : 'desligado')
    elements.readoutGate.classList.toggle('on', gateOn)

    const { kind } = this.controls.current.source
    if (kind === 'mic' || kind === 'file') {
      this.controls.setInputLevel(pressure > 0 ? 20 * Math.log10(pressure / fullScalePa(params)) : -Infinity)
    }

    // diagram levels from 0 to 1: square root keeps small signals visible
    const soundDb = pressure > 0 ? 20 * Math.log10(pressure / (Math.SQRT2 * P_REF)) : 0
    this.stage.show(f, params, {
      sound: (soundDb - 60) / 60,
      audio: Math.sqrt(audio),
      v6: Math.sqrt(audio),
      env: Math.sqrt(env),
      gate: gateOn,
      ripple: params.rippleVpp / 0.04,
    })
  }

  private recentPeak(f: FrameMessage, params: BoardParams): number {
    const bias = audioBias(params)
    let peak = 0
    for (let i = 0; i < f.n; i++) peak = Math.max(peak, f.audioMax[i] - bias, bias - f.audioMin[i])
    this.peaks[this.peakIndex] = peak
    this.peakIndex = (this.peakIndex + 1) % PEAK_FRAMES
    let recent = 0
    for (const p of this.peaks) recent = Math.max(recent, p)
    return recent
  }
}
