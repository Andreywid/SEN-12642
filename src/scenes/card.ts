import katex from 'katex'
import { el, button, setPressed, setText } from '../shared/dom.ts'
import { SCENES } from './catalog.ts'
import type { MetricState, SceneView } from './types.ts'

const STATE_MARK: Record<MetricState, string> = { live: '', wait: '', ok: '✓', off: '≠' }

interface Built {
  n: number
  steps: { box: HTMLElement; fill: HTMLElement }[]
  metrics: { box: HTMLElement; value: HTMLElement; mark: HTMLElement; detail: HTMLElement }[]
  actions: HTMLButtonElement[]
}

export class SceneCard {
  private readonly root: HTMLElement
  private readonly onClose: () => void
  private built: Built | null = null
  private view: SceneView | null = null

  constructor(root: HTMLElement, onClose: () => void) {
    this.root = root
    this.onClose = onClose
  }

  get visible(): boolean {
    return this.built !== null
  }

  show(view: SceneView | null): void {
    if (!view) {
      this.built = null
      this.root.hidden = true
      this.root.replaceChildren()
      return
    }
    // a replay brings a new view object: rebuild so nothing old remains
    if (!this.built || this.view !== view) this.build(view)
    this.update(view)
  }

  private build(v: SceneView): void {
    const r = this.root
    r.replaceChildren()
    r.hidden = false
    r.style.setProperty('--accent', v.color)
    const head = el('header', 'sc-head', r)
    el('span', 'sc-num', head, `Cena ${v.n}`)
    el('span', 'sc-who', head, v.who)
    button('sc-close', '×', this.onClose, head).title = 'Sair da cena (0)'
    el('span', 'sc-chip', r, SCENES.find((s) => s.n === v.n)?.chip ?? '')
    el('h2', 'sc-title', r, v.title)
    const formulas = el('div', 'sc-formula', r)
    for (const tex of v.formulas) katex.render(tex, el('div', '', formulas), { displayMode: true })

    const steps: Built['steps'] = []
    if (v.steps.length) {
      const line = el('div', 'sc-steps', r)
      const total = v.steps.reduce((s, x) => s + x.seconds, 0)
      for (const s of v.steps) {
        const box = el('div', 'sc-step', line)
        box.style.flex = String(s.seconds / total)
        if (!s.label) box.classList.add('gap')
        const fill = el('div', 'sc-step-fill', box)
        el('span', 'sc-step-label', box, s.label)
        steps.push({ box, fill })
      }
    }

    const grid = el('div', 'sc-metrics', r)
    const metrics = v.metrics.map((m) => {
      const box = el('div', 'sc-metric', grid)
      el('span', 'sc-metric-label', box, m.label)
      const row = el('div', 'sc-metric-row', box)
      const value = el('b', 'sc-metric-value', row, m.value)
      const mark = el('span', 'sc-metric-mark', row)
      const detail = el('span', 'sc-metric-detail', box)
      if (m.expected) el('span', 'sc-metric-expected', box, `esperado: ${m.expected}`)
      return { box, value, mark, detail }
    })

    const actions: HTMLButtonElement[] = []
    if (v.actions.length) {
      const bar = el('div', 'sc-actions', r)
      for (const a of v.actions) actions.push(button('sc-action', a.label, a.run, bar))
    }
    this.view = v
    this.built = { n: v.n, steps, metrics, actions }
  }

  private update(v: SceneView): void {
    const b = this.built
    if (!b) return
    let left = v.elapsed
    v.steps.forEach((s, i) => {
      const k = Math.min(Math.max(left / s.seconds, 0), 1)
      left -= s.seconds
      const step = b.steps[i]
      step.fill.style.transform = `scaleX(${k})`
      step.box.classList.toggle('current', k > 0 && k < 1)
      step.box.classList.toggle('done', k >= 1)
    })
    v.metrics.forEach((m, i) => {
      const slot = b.metrics[i]
      setText(slot.value, m.value)
      const detail = m.detail ?? ''
      setText(slot.detail, detail)
      slot.detail.hidden = detail === ''
      slot.mark.textContent = STATE_MARK[m.state]
      slot.box.dataset.state = m.state
    })
    v.actions.forEach((a, i) => b.actions[i] && setPressed(b.actions[i], a.active))
    this.root.classList.toggle('done', v.done)
  }
}
