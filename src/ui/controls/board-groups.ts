import type { MonitorWhat } from '../../audio/messages.ts'
import { nominalGain, preampGain, type C4Mode, type GainOption } from '../../model/params.ts'
import { upTo } from '../../shared/format.ts'
import { PALETTE } from '../palette.ts'
import type { ControlContext, EnvZoom } from './types.ts'
import { control, group, segmented, slider } from './widgets.ts'

export function boardGroup(root: HTMLElement, ctx: ControlContext): void {
  const g = group(root, 'Placa', PALETTE.audio)

  const gain = control(g, 'Ganho (R17)')
  const setGain = segmented<GainOption>(
    gain.box,
    [
      { value: 'default', label: 'de fábrica' },
      { value: 'r17_47k', label: '47k' },
      { value: 'r17_4k7', label: '4,7k' },
      { value: 'r17_1m', label: '1M sem R3' },
    ],
    (gainOption) => ctx.change({ params: { gainOption } }),
  )

  const capsule = control(g, 'Cápsula (dB re 1 V/Pa)')
  const setCapsule = segmented<string>(
    capsule.box,
    [-42, -44, -46].map((d) => ({ value: String(d), label: `−${-d}` })),
    (d) => ctx.change({ params: { sensitivityDb: Number(d) } }),
  )

  const c4 = control(g, 'C4')
  c4.box.style.setProperty('--accent', PALETTE.n6)
  c4.box.classList.add('accented')
  const setC4 = segmented<C4Mode>(
    c4.box,
    [
      { value: 'real', label: 'real · 1 µF' },
      { value: 'ideal', label: 'ideal · sem DC' },
    ],
    (c4Mode) => ctx.change({ params: { c4Mode } }),
  )

  ctx.onRefresh(() => {
    const p = ctx.state().params
    setGain(p.gainOption)
    gain.value.textContent = `× ${upTo(preampGain(p), 2)}`
    gain.value.title = `nominal ${upTo(nominalGain(p), 1)}`
    setCapsule(String(p.sensitivityDb))
    setC4(p.c4Mode)
  })
}

export function supplyGroup(root: HTMLElement, ctx: ControlContext): void {
  const g = group(root, 'Alimentação', PALETTE.vcc)

  const ripple = control(g, 'Ripple')
  const rippleInput = slider(ripple.box, 0, 40, 1, (mv) => ctx.change({ params: { rippleVpp: mv / 1e3 } }))

  const freq = control(g, 'Frequência')
  const setFreq = segmented<string>(
    freq.box,
    [
      { value: '120', label: '120 Hz' },
      { value: '1000', label: '1 kHz' },
    ],
    (hz) => ctx.change({ params: { rippleHz: Number(hz) } }),
  )

  ctx.onRefresh(() => {
    const p = ctx.state().params
    rippleInput.value = String(Math.round(p.rippleVpp * 1e3))
    ripple.value.textContent = `${upTo(p.rippleVpp * 1e3, 0)} mVpp`
    setFreq(String(p.rippleHz))
  })
}

export function displayGroup(root: HTMLElement, ctx: ControlContext): void {
  const g = group(root, 'Tela e som', PALETTE.envelope)

  const setWindow = segmented<string>(
    control(g, 'Janela').box,
    [0.5, 2, 5].map((s) => ({ value: String(s), label: `${upTo(s, 1)} s` })),
    (s) => ctx.change({ view: { window: Number(s) } }),
  )

  const setZoom = segmented<EnvZoom>(
    control(g, 'Escala ENVELOPE').box,
    [
      { value: 'low', label: '0,5 V' },
      { value: 'high', label: '3 V' },
    ],
    (envZoom) => ctx.change({ view: { envZoom } }),
  )

  const setMonitor = segmented<MonitorWhat>(
    control(g, 'Alto-falante').box,
    [
      { value: 'source', label: 'o som' },
      { value: 'audio', label: 'AUDIO' },
    ],
    (monitor) => ctx.change({ monitor }),
  )

  ctx.onRefresh(() => {
    const { view, monitor } = ctx.state()
    setWindow(String(view.window))
    setZoom(view.envZoom)
    setMonitor(monitor)
  })
}
