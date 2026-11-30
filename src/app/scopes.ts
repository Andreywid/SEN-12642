import { vth, vtl, type BoardParams } from '../model/params.ts'
import { byId, setPressed } from '../shared/dom.ts'
import { num } from '../shared/format.ts'
import type { ViewState } from '../ui/controls/types.ts'
import { PALETTE, UI } from '../ui/palette.ts'
import { Scope } from '../ui/scope/scope.ts'
import type { ScopeName } from '../scenes/types.ts'
import { elements } from './elements.ts'

const ENV_LOW = { max: 0.5, ticks: [0, 0.1, 0.2, 0.3, 0.4, 0.5], format: (v: number) => `${num(v * 1e3, 0)} mV` }
const ENV_HIGH = { max: 3, ticks: [0, 0.5, 1, 1.5, 2, 2.5, 3], format: (v: number) => `${num(v, 1)} V` }

export type Scopes = Record<ScopeName, Scope>

export const eachScope = (scopes: Scopes, run: (s: Scope) => void): void => Object.values(scopes).forEach(run)

export function createScopes(params: BoardParams, view: ViewState): Scopes {
  const scopes: Scopes = {
    audio: new Scope(byId('scope-audio'), {
      title: 'AUDIO',
      yMin: 0,
      yMax: 5,
      window: view.window,
      yTicks: [0, 1, 2, 3, 4, 5],
      formatY: (v) => `${num(v, 0)} V`,
      curves: [{ kind: 'band', name: 'AUDIO', min: 'audioMin', max: 'audioMax', color: PALETTE.audio, captureColumn: 'audio' }],
      refs: [
        { value: 2.5, label: '2,5 V · VCC/2' },
        { value: params.vohAudio, label: '4,99 V' },
        { value: params.volAudio, label: '0,07 V' },
      ],
    }),
    env: new Scope(byId('scope-env'), {
      title: 'ENVELOPE',
      yMin: 0,
      yMax: ENV_LOW.max,
      window: view.window,
      yTicks: ENV_LOW.ticks,
      formatY: ENV_LOW.format,
      curves: [
        { kind: 'line', name: 'placa', column: 'env', color: PALETTE.envelope, captureColumn: 'env', width: 2 },
        { kind: 'line', name: 'sem C4 nem DC', column: 'envIdeal', color: PALETTE.envelopeIdeal },
        { kind: 'line', name: 'N$6', column: 'v6', color: PALETTE.n6, visible: view.showV6 },
      ],
      refs: [
        { value: vth(params), label: `liga ${num(vth(params) * 1e3, 1)} mV`, color: UI.threshold },
        { value: vtl(params), label: `desliga ${num(vtl(params) * 1e3, 1)} mV`, color: UI.textDim },
      ],
    }),
    gate: new Scope(byId('scope-gate'), {
      title: 'GATE',
      yMin: 0,
      yMax: 5,
      window: view.window,
      yTicks: [0, 2.5, 5],
      formatY: (v) => `${num(v, 1)} V`,
      curves: [{ kind: 'line', name: 'GATE', column: 'gate', color: PALETTE.gate, captureColumn: 'gate', width: 2 }],
    }),
  }
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.png')) {
    btn.addEventListener('click', () => {
      const name = btn.dataset.scope as ScopeName
      scopes[name].exportPng(`sen12642-${name}.png`)
    })
  }
  // canvases drawn before the embedded fonts arrived are drawn again
  void document.fonts.ready.then(() => eachScope(scopes, (s) => s.redraw()))
  return scopes
}

export function applyView(scopes: Scopes, view: ViewState): void {
  eachScope(scopes, (s) => s.setWindow(view.window))
  const env = view.envZoom === 'low' ? ENV_LOW : ENV_HIGH
  scopes.env.setRange(0, env.max, env.ticks, env.format)
  scopes.env.setCurveVisible('N$6', view.showV6)
  setPressed(elements.chipV6, view.showV6)
}
