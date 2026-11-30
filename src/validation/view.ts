import { button, download, el, setPressed } from '../shared/dom.ts'
import { EMPTY, num } from '../shared/format.ts'
import { GROUPS, titleOf } from './catalog.ts'
import { drawComparison, type Zoom } from './chart.ts'
import { compare, envErrorPercent, type Metrics, type Result } from './compare.ts'
import { toCsv } from './csv.ts'
import { loadGolden, loadScenarios, type Scenario } from './golden.ts'

const ZOOMS: [Zoom, string][] = [
  ['all', 'tudo'],
  ['start', 'início'],
  ['end', 'fim do sinal'],
]

const LEGEND =
  '<span><i class="ln ref"></i>ngspice 42</span><span><i class="ln sw audio"></i><i class="ln sw env"></i><i class="ln sw gate"></i>software</span><span><i class="ln err"></i>erro do ENVELOPE</span>'

export class ValidationView {
  private readonly base: string
  private readonly root: HTMLElement
  private readonly canvas: HTMLCanvasElement
  private readonly list: HTMLElement
  private readonly summary: HTMLElement
  private readonly title: HTMLElement
  private readonly badge: HTMLElement
  private readonly tiles: HTMLElement
  private readonly bigError: HTMLElement
  private readonly bigCount: HTMLElement
  private readonly bigReal: HTMLElement
  private readonly zoomButtons: { b: HTMLButtonElement; z: Zoom }[] = []
  private readonly items = new Map<string, { row: HTMLButtonElement; value: HTMLElement }>()
  private readonly cache = new Map<string, Promise<Result>>()
  private readonly realErrors = new Map<string, number>()
  private scenarios: Scenario[] = []
  private current: Result | null = null
  private zoom: Zoom = 'all'
  private sweeping = false

  constructor(root: HTMLElement, baseUrl: string, onClose: () => void) {
    this.base = baseUrl
    this.root = root
    root.replaceChildren()

    const head = el('header', 'val-head', root)
    const heading = el('div', 'val-heading', head)
    el('strong', '', heading, 'Validação contra o ngspice 42')
    this.summary = el('span', 'val-summary', head, 'calculando…')
    el('span', 'spacer', head)
    button('btn btn-quiet', 'Exportar PNG', () => this.exportPng(), head)
    button('btn btn-quiet', 'Exportar CSV', () => void this.exportCsv().catch(console.error), head)
    button('btn btn-quiet', 'Tabela', () => this.toggleLean(), head)
    button('btn btn-quiet', 'Voltar', onClose, head)

    const body = el('div', 'val-body', root)
    this.list = el('nav', 'val-list', body)
    this.list.setAttribute('aria-label', 'Cenários')
    const main = el('section', 'val-main', body)
    const top = el('div', 'val-top', main)
    this.title = el('h2', '', el('div', 'val-titles', top))
    this.badge = el('span', 'val-badge', top)
    this.tiles = el('div', 'val-tiles', main)

    // the three numbers of scene 6
    const big = el('div', 'val-big', main)
    const bigNumber = (initial: string, caption: string): HTMLElement => {
      const box = el('div', '', big)
      const value = el('b', '', box, initial)
      el('span', '', box, caption)
      return value
    }
    this.bigError = bigNumber(EMPTY, 'erro máximo do ENVELOPE, sobre o pico')
    this.bigCount = bigNumber(EMPTY, 'cenários dentro da tolerância')
    this.bigReal = bigNumber(EMPTY, 'pior caso nas gravações reais')

    const tools = el('div', 'val-tools', main)
    el('div', 'val-legend', tools).innerHTML = LEGEND
    const zoom = el('div', 'seg seg-small', tools)
    for (const [z, label] of ZOOMS) {
      const b = button(
        '',
        label,
        () => {
          this.zoom = z
          this.syncZoom()
          this.draw()
        },
        zoom,
      )
      this.zoomButtons.push({ b, z })
    }
    this.canvas = el('canvas', 'val-canvas', main)
    new ResizeObserver(() => this.draw()).observe(this.canvas)
    this.syncZoom()
  }

  // lean shows only what scene 6 needs; the full table is one key away
  setLean(on: boolean): void {
    this.root.classList.toggle('lean', on)
  }

  toggleLean(): void {
    this.root.classList.toggle('lean')
  }

  async show(name = 'burst_1k_1p0'): Promise<void> {
    await this.loadIndex()
    const s = this.scenarios.find((x) => x.name === name) ?? this.scenarios[0]
    if (!s) return
    for (const [n, { row }] of this.items) setPressed(row, n === s.name)
    this.title.textContent = titleOf(s.name)
    const result = await this.result(s)
    this.current = result
    this.showMetrics(result.metrics)
    this.draw()
    this.sweep().catch(console.error)
  }

  async preload(): Promise<void> {
    await this.loadIndex()
    await this.sweep()
  }

  private showMetrics(m: Metrics): void {
    this.bigError.textContent = `${num(envErrorPercent(m), 2)} %`
    this.badge.textContent = m.pass ? 'dentro da tolerância' : 'fora da tolerância'
    this.badge.classList.toggle('fail', !m.pass)
    const tiles: [string, string, string][] = [
      ['AUDIO · erro máximo', m.audioErr === null ? EMPTY : `${num(m.audioErr * 1e3, 2)} mV`, m.audioErr === null ? 'entrada direto em N$6' : 'saída do pré'],
      ['ENVELOPE · erro máximo', `${num(m.envErr * 1e3, 2)} mV`, `${num(envErrorPercent(m), 2)} % do pico (limite ${num(m.envTol * 100, 0)} %)`],
      ['ENVELOPE · erro RMS', `${num(m.envRms * 1e3, 3)} mV`, `pico do ngspice ${num(m.envPeak, 3)} V`],
      ['GATE diferente', `${num(m.gateDiff * 100, 3)} %`, `das amostras (limite ${num(m.gateTol * 100, 1)} %)`],
    ]
    this.tiles.replaceChildren(
      ...tiles.map(([label, value, note]) => {
        const tile = el('div', 'val-tile')
        el('span', 'val-tile-label', tile, label)
        el('b', '', tile, value)
        el('span', 'val-tile-note', tile, note)
        return tile
      }),
    )
  }

  private syncZoom(): void {
    for (const { b, z } of this.zoomButtons) setPressed(b, z === this.zoom)
  }

  private async loadIndex(): Promise<void> {
    if (this.scenarios.length) return
    this.scenarios = await loadScenarios(this.base)
    this.list.replaceChildren()
    const known = new Set(this.scenarios.map((s) => s.name))
    for (const group of GROUPS) {
      const names = group.names.filter((n) => known.has(n))
      if (!names.length) continue
      el('div', 'val-group', this.list, group.title)
      for (const name of names) {
        const row = button('val-item', '', () => void this.show(name).catch(console.error), this.list)
        el('i', 'val-dot', row)
        el('span', 'val-item-title', row, titleOf(name))
        const value = el('span', 'val-item-value', row, EMPTY)
        this.items.set(name, { row, value })
      }
    }
  }

  private result(s: Scenario): Promise<Result> {
    let hit = this.cache.get(s.name)
    if (!hit) {
      hit = loadGolden(this.base, s).then((golden) => {
        const result = compare(s, golden)
        this.mark(result.metrics)
        return result
      })
      this.cache.set(s.name, hit)
    }
    return hit
  }

  private mark(m: Metrics): void {
    const item = this.items.get(m.name)
    if (!item) return
    item.row.dataset.state = m.pass ? 'ok' : 'off'
    item.value.textContent = `${num(envErrorPercent(m), 1)} %`
    if (m.name.startsWith('real_')) {
      this.realErrors.set(m.name, envErrorPercent(m))
      const total = [...this.items.keys()].filter((n) => n.startsWith('real_')).length
      if (this.realErrors.size === total) this.bigReal.textContent = `${num(Math.max(...this.realErrors.values()), 1)} %`
    }
    this.updateSummary()
  }

  private updateSummary(): void {
    let done = 0
    let ok = 0
    for (const { row } of this.items.values()) {
      if (row.dataset.state) done++
      if (row.dataset.state === 'ok') ok++
    }
    const total = this.items.size
    this.summary.textContent = done < total ? `calculando ${done} de ${total}…` : `${ok} de ${total} cenários dentro da tolerância`
    this.summary.classList.toggle('all-ok', done === total && ok === total)
    this.bigCount.textContent = done < total ? `${done}/${total}…` : `${ok} de ${total}`
  }

  // one scenario at a time, so the list fills in without freezing the page
  private async sweep(): Promise<void> {
    if (this.sweeping) return
    this.sweeping = true
    for (const s of this.scenarios) {
      await this.result(s)
      await new Promise((r) => setTimeout(r, 0))
    }
    this.sweeping = false
  }

  private draw(withTitle = false): void {
    if (this.current) drawComparison(this.canvas, this.current, this.zoom, withTitle)
  }

  private exportPng(): void {
    if (!this.current) return
    const name = this.current.scenario.name
    this.draw(true)
    this.canvas.toBlob((blob) => {
      this.draw()
      if (blob) download(`sen12642-validacao-${name}.png`, blob)
    }, 'image/png')
  }

  private async exportCsv(): Promise<void> {
    await this.loadIndex()
    const rows: Metrics[] = []
    for (const s of this.scenarios) rows.push((await this.result(s)).metrics)
    download('sen12642-validacao.csv', new Blob([toCsv(rows)], { type: 'text/csv' }))
  }
}
