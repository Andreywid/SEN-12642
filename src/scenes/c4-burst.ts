import { EMPTY, num } from '../shared/format.ts'
import { PALETTE } from '../ui/palette.ts'
import { RECTIFIER, c4Charge } from './formulas.ts'
import { STOCK, splFor, tone, view, within } from './shared.ts'
import type { Metric, RunningScene, SceneContext, SceneOptions } from './types.ts'

// scene 4: one 500 ms burst of 1 V at AUDIO, read sample by sample by the worklet
export function c4Burst({ host, replay, staleTone, boardReading }: SceneContext, options: SceneOptions): RunningScene {
  const ideal = options.c4Ideal === true
  host.change({ params: { ...STOCK, c4Mode: ideal ? 'ideal' : 'real' }, view: view({ window: 0.85, envZoom: 'high' }) })
  host.useSource({ kind: 'tone', tone: tone({ levelDbSpl: splFor(1.0), burstOnMs: 500, burstOffMs: 60000 }) }).catch(console.error)
  host.fly('rectifier')

  // the ideal run keeps the real board readings beside it
  const real = ideal ? boardReading.value : null
  const shown = (v: number | undefined): string => (v === undefined ? EMPTY : `${num(v, 2)} V`)
  const state = real ? 'ok' : 'wait'
  const metrics: Metric[] = [
    { label: 'Placa (C4 real)', value: shown(real?.env), expected: '0,80 V', state },
    { label: 'Pico da placa', value: shown(real?.peak), detail: real ? `em ${num(real.peakMs, 1)} ms` : '', expected: '1,42 V em 7,8 ms', state },
    { label: 'Sem C4 nem DC', value: EMPTY, expected: '1,95 V', state: 'wait' },
    { label: 'Média de N$6', value: shown(real?.v6), expected: '0,58 V', state },
    { label: 'Conta ideal (tracejada)', value: '2,2 V', state: 'live' },
  ]
  let toneT0 = Number.NaN

  return {
    freeze: 'all',
    duration: 0.75,
    view: {
      done: false,
      n: 4,
      title: ideal ? 'C4 ideal: sem nível DC' : 'C4 e o nível DC',
      color: PALETTE.n6,
      who: 'Pessoa 2',
      formulas: [RECTIFIER, c4Charge(ideal)],
      steps: [],
      elapsed: 0,
      metrics,
      actions: [
        { label: 'C4 real', active: !ideal, run: () => replay(4) },
        { label: 'C4 ideal (C)', active: ideal, run: () => replay(4, { c4Ideal: true }) },
      ],
    },
    probe: { from: 0.45, to: 0.5, waveSeconds: 0.002 },
    start() {
      host.refLine('env', 2.2, 'conta ideal 2,2 V', PALETTE.sound)
      host.showN6('pending')
    },
    onFrame(f) {
      if (f.toneT0 !== staleTone) toneT0 = f.toneT0
    },
    onProbe(m) {
      metrics[2].value = `${num(m.envIdeal, 2)} V`
      metrics[2].state = within(m.envIdeal, 1.95, 0.005)
      if (ideal) {
        host.tag('env', toneT0 + 0.2, m.env, `C4 ideal ${num(m.env, 2)} V`, PALETTE.envelope)
      } else {
        boardReading.value = m
        metrics[0].value = `${num(m.env, 2)} V`
        metrics[0].state = within(m.env, 0.8, 0.005)
        metrics[1].value = `${num(m.peak, 2)} V`
        metrics[1].detail = `em ${num(m.peakMs, 1)} ms`
        metrics[1].state = within(m.peak, 1.42, 0.005)
        metrics[3].value = `${num(m.v6, 2)} V`
        metrics[3].state = within(m.v6, 0.58, 0.005)
        host.tag('env', toneT0 + m.peakMs / 1000, m.peak, `pico ${num(m.peak, 2)} V em ${num(m.peakMs, 1)} ms`, PALETTE.envelope)
        host.tag('env', toneT0 + 0.42, m.env, `placa ${num(m.env, 2)} V`, PALETTE.envelope)
        host.tag('env', toneT0 + 0.27, m.envIdeal, `sem C4 nem DC ${num(m.envIdeal, 2)} V`, PALETTE.envelopeIdeal)
      }
      host.showN6(m)
    },
  }
}
