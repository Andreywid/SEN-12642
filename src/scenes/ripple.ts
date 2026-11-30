import { frameEdges } from '../audio/messages.ts'
import { preampGain } from '../model/params.ts'
import { EMPTY, num, volts } from '../shared/format.ts'
import { PALETTE } from '../ui/palette.ts'
import { RIPPLE } from './formulas.ts'
import { STOCK, gateOnSeconds, tone, view, within } from './shared.ts'
import type { Metric, RunningScene, SceneContext } from './types.ts'

// 120 Hz ripple levels where GATE starts blinking and stays on (checked in test/scenes.test.ts)
export const RIPPLE_BLINK_MVPP = 14
export const RIPPLE_STAY_MVPP = 26

const STEPS_MVPP = [10, 0, 16, 0, 30]
const STEP_SECONDS = [4, 1, 4, 1, 4]

// scene 3: supply ripple alone, with no sound, at three levels
export function ripple({ host, schedule }: SceneContext): RunningScene {
  host.change({ params: { ...STOCK, rippleVpp: STEPS_MVPP[0] / 1e3 }, view: view({ window: 14 }) })
  host.useSource({ kind: 'tone', tone: tone({}) }).catch(console.error)
  host.fly('vcc')

  let step = 0
  let stepStart = performance.now()
  const stats = STEPS_MVPP.map(() => ({ lo: Infinity, hi: -Infinity, envSum: 0, envN: 0, gateS: 0 }))
  let gateOn = false

  const timeline: [number, () => void][] = [[1600, () => host.fly('pre')]]
  let at = 0
  for (let k = 1; k < STEPS_MVPP.length; k++) {
    at += STEP_SECONDS[k - 1] * 1000
    timeline.push([
      at,
      () => {
        step = k
        stepStart = performance.now()
        host.change({ params: { rippleVpp: STEPS_MVPP[k] / 1e3 } })
      },
    ])
  }
  schedule(timeline)

  const metrics: Metric[] = [
    { label: 'AUDIO / ripple', value: EMPTY, expected: '15,1 ×', state: 'wait' },
    { label: '10 mVpp · GATE', value: EMPTY, expected: 'nada', state: 'wait' },
    { label: '16 mVpp · GATE', value: EMPTY, expected: 'pisca', state: 'wait' },
    { label: '30 mVpp · GATE', value: EMPTY, expected: 'fica', state: 'wait' },
    { label: 'Pisca e fica a partir de', value: `${RIPPLE_BLINK_MVPP} e ${RIPPLE_STAY_MVPP} mVpp`, state: 'live' },
  ]

  const report = (k: number): void => {
    const s = stats[k]
    const env = s.envN ? s.envSum / s.envN : 0
    const ms = s.gateS * 1000
    if (k === 0) {
      metrics[1].value = ms < 1 ? 'nada' : 'ligou'
      metrics[1].detail = `ENVELOPE ${volts(env)}`
      metrics[1].state = step > 0 ? (ms < 1 && within(env, 0.049, 0.004) === 'ok' ? 'ok' : 'off') : 'live'
    } else if (k === 2 && step >= 2) {
      metrics[2].value = ms > 0 ? `pisca ${num(ms, 0)} ms` : 'nada'
      metrics[2].detail = `ENVELOPE ${volts(env)}`
      metrics[2].state = step > 2 ? within(ms, 43, 8) : 'live'
    } else if (k === 4 && step === 4) {
      const elapsed = Math.max(0.001, (performance.now() - stepStart) / 1000)
      const share = Math.min(1, s.gateS / elapsed)
      metrics[3].value = share > 0.97 ? 'fica' : 'piscando'
      metrics[3].detail = `ligado ${num(share * 100, 0)} % da etapa`
      metrics[3].state = elapsed > 3 ? (share > 0.97 ? 'ok' : 'off') : 'live'
    }
  }

  return {
    freeze: 'all',
    duration: 14,
    view: {
      done: false,
      n: 3,
      title: 'Ripple da fonte',
      color: PALETTE.vcc,
      who: 'Pessoa 2',
      formulas: [RIPPLE],
      steps: STEPS_MVPP.map((mv, k) => ({ label: mv ? `${mv} mVpp` : '', seconds: STEP_SECONDS[k] })),
      elapsed: 0,
      metrics,
      actions: [],
    },
    onFrame(f, p) {
      const s = stats[step]
      const settled = (performance.now() - stepStart) / 1000 > 1.5
      for (let i = 0; i < f.n; i++) {
        if (!settled) continue
        s.lo = Math.min(s.lo, f.audioMin[i])
        s.hi = Math.max(s.hi, f.audioMax[i])
        s.envSum += f.env[i]
        s.envN += 1
      }
      const g = gateOnSeconds(f, gateOn)
      s.gateS += g.seconds
      gateOn = g.onAtEnd
      let lastOn: number | null = null
      for (const e of frameEdges(f)) {
        if (e.rising) {
          lastOn = e.t
          host.mark('gate', e.t, 'GATE ligou', PALETTE.gate)
        } else if (lastOn !== null) host.mark('gate', e.t, `apagou · ${num((e.t - lastOn) * 1000, 0)} ms`, PALETTE.gate)
      }
      if (STEPS_MVPP[step] > 0 && settled && Number.isFinite(s.hi)) {
        const ratio = (s.hi - s.lo) / 2 / (STEPS_MVPP[step] / 2e3)
        metrics[0].value = `${num(ratio, 1)} ×`
        metrics[0].state = within(ratio, Math.abs(1 - preampGain(p)) / 2, 0.4)
      }
      report(0)
      report(2)
      report(4)
    },
  }
}
