import type { Sound } from '../../audio/sounds.ts'
import { button, el, setPressed, setText } from '../../shared/dom.ts'
import { EMPTY, num, upTo } from '../../shared/format.ts'
import { PALETTE } from '../palette.ts'
import type { ControlContext, SourceKind } from './types.ts'
import { control, group, segmented, slider } from './widgets.ts'

const BURST_MS = 500
const FREQ_MIN = 100
const FREQ_MAX = 5000

// the frequency slider is logarithmic
const freqFromSlider = (x: number): number => Math.round(FREQ_MIN * (FREQ_MAX / FREQ_MIN) ** x)
const sliderFromFreq = (f: number): number => Math.log(f / FREQ_MIN) / Math.log(FREQ_MAX / FREQ_MIN)
const freqText = (f: number): string => (f >= 1000 ? `${num(f / 1000, 2)} kHz` : `${f} Hz`)

// sound source: microphone, recordings, test tone or file
export class SourceGroup {
  private readonly ctx: ControlContext
  private soundChips!: HTMLElement
  private soundButtons: { b: HTMLButtonElement; id: string }[] = []
  private sounds: Sound[] = []
  private meterFill!: HTMLElement
  private meterText!: HTMLOutputElement

  constructor(root: HTMLElement, ctx: ControlContext) {
    this.ctx = ctx
    const g = group(root, 'Fonte de som', PALETTE.sound)
    g.classList.add('ctl-source')
    const pick = segmented<SourceKind>(
      g,
      [
        { value: 'mic', label: 'Microfone' },
        { value: 'preset', label: 'Sons' },
        { value: 'tone', label: 'Tom' },
        { value: 'file', label: 'Arquivo' },
      ],
      (kind) => (kind === 'file' && !ctx.state().source.fileName ? ctx.pickFile() : ctx.change({ source: { kind } })),
    )
    ctx.onRefresh(() => pick(ctx.state().source.kind))

    const panels: Record<SourceKind, HTMLElement> = {
      mic: this.micPanel(g),
      preset: this.soundPanel(g),
      tone: this.tonePanel(g),
      file: this.filePanel(g),
    }
    ctx.onRefresh(() => {
      for (const [kind, panel] of Object.entries(panels)) panel.hidden = kind !== ctx.state().source.kind
    })
  }

  // recordings arrive from public/sounds/index.json after start-up
  setSounds(list: Sound[]): void {
    this.sounds = list
    this.soundChips.replaceChildren()
    this.soundButtons = list.map((sound) => {
      const b = button('chip-btn', sound.short, () => this.ctx.change({ source: { kind: 'preset', preset: sound.id } }), this.soundChips)
      b.title = sound.label
      return { b, id: sound.id }
    })
  }

  // input level of the microphone or file, in dB below full scale
  setInputLevel(dbfs: number): void {
    const k = Math.min(Math.max((dbfs + 60) / 60, 0), 1)
    this.meterFill.style.transform = `scaleX(${k})`
    this.meterFill.classList.toggle('hot', dbfs > -3)
    setText(this.meterText, Number.isFinite(dbfs) ? `${upTo(dbfs, 0)} dBFS` : EMPTY)
  }

  // L_FS: level in dB SPL of a full-scale sine from the mic or file
  private fullScale(parent: HTMLElement): void {
    const c = control(parent, 'L_FS (fundo de escala)')
    const r = slider(c.box, 80, 130, 1, (fullScaleSpl) => this.ctx.change({ params: { fullScaleSpl } }))
    this.ctx.onRefresh(() => {
      const { fullScaleSpl } = this.ctx.state().params
      r.value = String(fullScaleSpl)
      c.value.textContent = `${upTo(fullScaleSpl, 0)} dB SPL`
    })
  }

  private micPanel(parent: HTMLElement): HTMLElement {
    const panel = el('div', 'src-panel', parent)
    const c = control(panel, 'Entrada')
    this.meterFill = el('div', 'meter-fill', el('div', 'meter', c.box))
    this.meterText = c.value
    this.fullScale(panel)
    return panel
  }

  private soundPanel(parent: HTMLElement): HTMLElement {
    const panel = el('div', 'src-panel', parent)
    this.soundChips = el('div', 'chips-grid', panel)
    el('span', 'ctl-note', this.soundChips, 'carregando os sons…')
    const credit = el('a', 'ctl-credit', panel)
    credit.target = '_blank'
    credit.rel = 'noopener'
    this.ctx.onRefresh(() => {
      const { preset } = this.ctx.state().source
      for (const { b, id } of this.soundButtons) setPressed(b, id === preset)
      const chosen = this.sounds.find((x) => x.id === preset)
      credit.textContent = chosen ? `${chosen.credit.title} · ${chosen.credit.author} · ${chosen.credit.license}` : ''
      credit.href = chosen?.credit.url ?? '#'
      credit.hidden = !chosen
    })
    return panel
  }

  private tonePanel(parent: HTMLElement): HTMLElement {
    const ctx = this.ctx
    const panel = el('div', 'src-panel', parent)
    const row = el('div', 'ctl-row', panel)
    const freq = control(row, 'Frequência')
    const freqInput = slider(freq.box, 0, 1, 0.001, (x) => ctx.change({ tone: { freqHz: freqFromSlider(x) } }))
    const level = control(row, 'Nível')
    const levelInput = slider(level.box, 60, 120, 0.5, (levelDbSpl) =>
      ctx.change({ tone: { levelDbSpl, rampTo: null, segments: undefined } }),
    )
    const shape = control(panel, 'Forma')
    const setShape = segmented<string>(
      shape.box,
      [
        { value: 'cont', label: 'contínuo' },
        { value: 'burst', label: 'rajadas 0,5 s' },
      ],
      (k) => {
        const ms = k === 'burst' ? BURST_MS : 0
        ctx.change({ tone: { burstOnMs: ms, burstOffMs: ms } })
      },
    )
    ctx.onRefresh(() => {
      const { freqHz, levelDbSpl, rampTo, burstOnMs, burstOffMs } = ctx.state().tone
      freqInput.value = String(sliderFromFreq(freqHz))
      freq.value.textContent = freqText(freqHz)
      if (Number.isFinite(levelDbSpl)) levelInput.value = String(levelDbSpl)
      level.value.textContent = !Number.isFinite(levelDbSpl)
        ? 'silêncio'
        : rampTo !== null
          ? `${upTo(levelDbSpl, 0)} → ${upTo(rampTo, 0)} dB`
          : `${upTo(levelDbSpl, 1)} dB SPL`
      setShape(burstOnMs > 0 && burstOffMs > 0 ? 'burst' : 'cont')
    })
    return panel
  }

  private filePanel(parent: HTMLElement): HTMLElement {
    const panel = el('div', 'src-panel', parent)
    const row = el('div', 'file-row', panel)
    button('chip-btn', 'Escolher arquivo…', () => this.ctx.pickFile(), row)
    const name = el('span', 'file-name', row)
    this.ctx.onRefresh(() => {
      name.textContent = this.ctx.state().source.fileName ?? 'nenhum arquivo'
    })
    this.fullScale(panel)
    return panel
  }
}
