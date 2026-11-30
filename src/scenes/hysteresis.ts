import { SILENT_TONE, frameEdges } from '../audio/messages.ts'
import { EMPTY, num, volts } from '../shared/format.ts'
import { PALETTE } from '../ui/palette.ts'
import { THRESHOLDS } from './formulas.ts'
import { STOCK, splFor, tone, view, within } from './shared.ts'
import type { Metric, RunningScene, SceneContext } from './types.ts'

const VTL = 0.1118
// 2 s at 0.15 V, 1 s of silence, then 0.20 V
const HIGH_STARTS_AT = 3

// scene 5: just below and just above the level that keeps the GATE on
export function hysteresis({ host, schedule, staleTone }: SceneContext): RunningScene {
  const low = splFor(0.15)
  const segments = [
    { seconds: 2, levelDbSpl: low },
    { seconds: 1, levelDbSpl: SILENT_TONE.levelDbSpl },
    { seconds: 60, levelDbSpl: splFor(0.2) },
  ]
  host.change({ params: STOCK, view: view({ window: 5 }) })
  host.useSource({ kind: 'tone', tone: tone({ levelDbSpl: low, segments }) }).catch(console.error)
  host.fly('comparator')
  schedule([[1600, () => host.fly('led')]])

  let step = 0
  let onLow: number | null = null
  let offLow: number | null = null
  let onHigh: number | null = null
  let fellHigh = false
  let envLow = 0
  let envHigh = 0
  const metrics: Metric[] = [
    { label: '0,15 V (89 dB SPL) · liga', value: EMPTY, expected: '2,9 ms', state: 'wait' },
    { label: '0,15 V · apaga', value: EMPTY, expected: '68 ms', state: 'wait' },
    { label: '0,20 V (91 dB SPL) · GATE', value: EMPTY, expected: 'fica', state: 'wait' },
    { label: 'ENVELOPE em regime', value: EMPTY, expected: 'limiar 111,8 mV', state: 'wait' },
  ]

  return {
    freeze: 'all',
    // ends with the 0.20 V tone still on, so the LED stays lit
    duration: 4.9,
    finish() {
      if (onHigh !== null && !fellHigh) metrics[2].state = 'ok'
    },
    view: {
      done: false,
      n: 5,
      title: 'Histerese do comparador',
      color: PALETTE.gate,
      who: 'Pessoa 3',
      formulas: THRESHOLDS,
      steps: [
        { label: '0,15 V', seconds: 2 },
        { label: 'silêncio', seconds: 1 },
        { label: '0,20 V', seconds: 2 },
      ],
      elapsed: 0,
      metrics,
      actions: [],
    },
    onFrame(f) {
      if (f.toneT0 === staleTone) return
      const toneT0 = f.toneT0
      const now = f.t0 + f.samples / f.fs - toneT0
      const stepAt = (t: number): number => (t < 2 ? 0 : t < HIGH_STARTS_AT ? 1 : 2)
      step = stepAt(now)
      const env = f.env[f.n - 1]
      for (const e of frameEdges(f)) {
        const at = e.t - toneT0
        const edgeStep = stepAt(at)
        // each tone counts from its own start
        const ms = (edgeStep === 2 ? at - HIGH_STARTS_AT : at) * 1000
        if (edgeStep === 0 && e.rising && onLow === null) {
          onLow = ms
          host.mark('gate', e.t, `liga · ${num(ms, 1)} ms`, PALETTE.gate)
        } else if (edgeStep === 0 && !e.rising && onLow !== null && offLow === null) {
          offLow = ms
          host.mark('gate', e.t, `apaga · ${num(ms, 1)} ms`, PALETTE.gate)
        } else if (edgeStep === 2 && e.rising && onHigh === null) {
          onHigh = ms
          host.mark('gate', e.t, `liga · ${num(ms, 1)} ms e fica`, PALETTE.gate)
        } else if (edgeStep === 2 && !e.rising && onHigh !== null) {
          fellHigh = true
        }
      }
      if (step === 0) envLow = env
      if (step === 2) envHigh = env
      if (onLow !== null) {
        metrics[0].value = `${num(onLow, 1)} ms`
        metrics[0].state = within(onLow, 3, 1.5)
      }
      if (offLow !== null) {
        metrics[1].value = `${num(offLow, 0)} ms`
        metrics[1].state = within(offLow, 68, 5)
      }
      if (onHigh !== null) {
        metrics[2].value = fellHigh ? 'caiu' : 'fica'
        metrics[2].detail = `ligou em ${num(onHigh, 1)} ms`
        metrics[2].state = fellHigh ? 'off' : 'live'
      }
      if (envLow > 0) {
        metrics[3].value = envHigh > 0 ? `${num(envLow * 1e3, 0)} | ${num(envHigh * 1e3, 0)} mV` : volts(envLow)
        metrics[3].detail = envHigh > 0 ? 'com 0,15 V | com 0,20 V' : 'com 0,15 V'
        metrics[3].state = envHigh > 0 && step >= 2 ? (envLow < VTL && envHigh > VTL ? 'ok' : 'off') : 'live'
      }
    },
  }
}
