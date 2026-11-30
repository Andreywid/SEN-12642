import { frameEdges } from '../audio/messages.ts'
import { peakPressure, preampGain, sensitivity } from '../model/params.ts'
import { EMPTY, num } from '../shared/format.ts'
import { PALETTE } from '../ui/palette.ts'
import { AUDIO_PEAK, GAIN } from './formulas.ts'
import { STOCK, tone, view, within } from './shared.ts'
import type { Metric, RunningScene, SceneContext } from './types.ts'

const FROM_DB = 70
const TO_DB = 120
const RAMP_S = 10

// scene 2: a level ramp shows the gain, the GATE turn-on level and the clipping level
export function gainRamp({ host, staleTone }: SceneContext): RunningScene {
  host.change({ params: STOCK, view: view({ window: 11, envZoom: 'high' }) })
  host.useSource({ kind: 'tone', tone: tone({ levelDbSpl: FROM_DB, rampTo: TO_DB, rampSeconds: RAMP_S }) }).catch(console.error)
  host.fly('pre')

  let gateDb: number | null = null
  let clipDb: number | null = null
  let gain: number | null = null
  const metrics: Metric[] = [
    { label: 'Nível agora', value: EMPTY, state: 'live' },
    { label: 'Ganho medido', value: EMPTY, expected: '31,25', state: 'wait' },
    { label: 'GATE ligou em', value: EMPTY, expected: 'perto de 92 dB SPL', state: 'wait' },
    { label: 'AUDIO satura em', value: EMPTY, expected: '113 dB SPL', state: 'wait' },
  ]

  return {
    freeze: 'all',
    duration: 10.3,
    view: {
      done: false,
      n: 2,
      title: 'Ganho do pré-amplificador',
      color: PALETTE.audio,
      who: 'Pessoa 1',
      formulas: [GAIN, AUDIO_PEAK],
      steps: [{ label: `rampa ${FROM_DB} → ${TO_DB} dB SPL`, seconds: RAMP_S }],
      elapsed: 0,
      metrics,
      actions: [],
    },
    onFrame(f, p) {
      if (f.toneT0 === staleTone) return
      const level = (t: number): number => FROM_DB + (TO_DB - FROM_DB) * Math.min(Math.max((t - f.toneT0) / RAMP_S, 0), 1)
      if (Number.isFinite(f.toneLevel)) metrics[0].value = `${num(f.toneLevel, 1)} dB SPL`
      const dt = f.samples / f.n / f.fs
      let amplitude = 0
      for (let i = 0; i < f.n; i++) {
        amplitude = Math.max(amplitude, (f.audioMax[i] - f.audioMin[i]) / 2)
        const clipped = f.audioMax[i] >= p.vohAudio - 1e-3 || f.audioMin[i] <= p.volAudio + 1e-3
        if (clipped && clipDb === null) {
          const t = f.t0 + i * dt
          clipDb = level(t)
          host.mark('audio', t, `satura · ${num(clipDb, 0)} dB SPL`, PALETTE.audio)
        }
      }
      // gain from a clean stretch of the ramp
      const now = level(f.t0 + f.samples / f.fs)
      if (clipDb === null && now > 85 && now < 105) gain = amplitude / (sensitivity(p) * peakPressure(now))
      for (const e of frameEdges(f)) {
        if (e.rising && gateDb === null) {
          gateDb = level(e.t)
          host.mark('gate', e.t, `GATE ligou · ${num(gateDb, 1)} dB SPL`, PALETTE.gate)
          host.mark('env', e.t, 'cruzou 161,3 mV', PALETTE.envelope)
        }
      }
      if (gain !== null) {
        metrics[1].value = num(gain, 2)
        metrics[1].state = within(gain, preampGain(p), 0.4)
      }
      if (gateDb !== null) {
        metrics[2].value = `${num(gateDb, 1)} dB SPL`
        metrics[2].state = within(gateDb, 92.5, 0.6)
      }
      if (clipDb !== null) {
        metrics[3].value = `${num(clipDb, 0)} dB SPL`
        metrics[3].state = within(clipDb, 112.8, 0.6)
      }
    },
  }
}
