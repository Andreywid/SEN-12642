import { frameEdges } from '../audio/messages.ts'
import { audioBias } from '../model/params.ts'
import { EMPTY, num, volts } from '../shared/format.ts'
import { PALETTE } from '../ui/palette.ts'
import { ATTACK, GAIN, RECTIFIER, RELEASE } from './formulas.ts'
import { STOCK, view } from './shared.ts'
import type { Metric, RunningScene, SceneContext, SceneOptions } from './types.ts'

// claps closer than this share one label, so a quick run does not bury the trace
const LABEL_GAP_S = 1.2

// scene 1: one clap lights MIC1 to D3; it keeps listening and reads the latest clap
export function clap({ host, replay }: SceneContext, options: SceneOptions): RunningScene {
  const recorded = options.recorded === true
  host.change({ params: STOCK, view: view({ window: 4 }) })
  host.useSource(recorded ? { kind: 'preset', id: 'palmas', loop: true } : { kind: 'mic' }).catch(console.error)
  host.fly('overview')

  let claps = 0
  let lastOn: number | null = null
  let lastLabel = -Infinity
  let audioPeak = 0
  let envPeak = 0
  let shownAudio = 0
  let shownEnv = 0
  let pulseMs: number | null = null
  const metrics: Metric[] = [
    { label: 'GATE / LED D3', value: 'apagado', state: 'live' },
    { label: 'Pico de AUDIO', value: EMPTY, state: 'live' },
    { label: 'Pico do ENVELOPE', value: EMPTY, state: 'live' },
    { label: 'GATE ficou ligado', value: EMPTY, state: 'live' },
  ]

  return {
    freeze: 'all',
    duration: null,
    view: {
      n: 1,
      title: 'Uma palma, três sinais',
      color: PALETTE.sound,
      who: recorded ? 'Pessoa 1 · gravação' : 'Pessoa 1 · ao vivo',
      formulas: [GAIN, RECTIFIER, ATTACK, RELEASE],
      steps: [],
      elapsed: 0,
      metrics,
      actions: [
        { label: 'Microfone (1)', active: !recorded, run: () => replay(1) },
        { label: 'Palmas gravadas (G)', active: recorded, run: () => replay(1, { recorded: true }) },
      ],
      done: false,
    },
    onFrame(f, p) {
      const bias = audioBias(p)
      for (let i = 0; i < f.n; i++) {
        audioPeak = Math.max(audioPeak, f.audioMax[i] - bias, bias - f.audioMin[i])
        envPeak = Math.max(envPeak, f.env[i])
      }
      for (const e of frameEdges(f)) {
        if (e.rising) {
          claps += 1
          lastOn = e.t
          if (e.t - lastLabel > LABEL_GAP_S) host.mark('gate', e.t, 'GATE ligou', PALETTE.gate)
        } else if (lastOn !== null) {
          pulseMs = (e.t - lastOn) * 1000
          if (lastOn - lastLabel > LABEL_GAP_S) {
            host.mark('gate', e.t, `apagou · ${num(pulseMs, 0)} ms`, PALETTE.gate)
            lastLabel = lastOn
          }
          shownAudio = audioPeak
          shownEnv = envPeak
          audioPeak = 0
          envPeak = 0
        }
      }
      const on = f.gate[f.n - 1] > 2.5
      metrics[0].value = on ? 'LIGADO' : claps ? `ligou ${claps}×` : 'apagado'
      metrics[0].state = claps ? 'ok' : 'live'
      const audio = on ? audioPeak : shownAudio
      const env = on ? envPeak : shownEnv
      metrics[1].value = audio > 0 ? `${volts(audio)}p` : EMPTY
      metrics[2].value = env > 0 ? volts(env) : EMPTY
      metrics[3].value = pulseMs !== null ? `${num(pulseMs, 0)} ms` : EMPTY
    },
  }
}
