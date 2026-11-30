import { download, fitCanvas } from '../../shared/dom.ts'
import { upTo } from '../../shared/format.ts'
import { PALETTE, UI } from '../palette.ts'
import { FONT_SMALL, drawMarkers, drawRefLabels, drawRefLines, drawTags } from './annotations.ts'
import { TraceBuffer } from './buffer.ts'
import { LiveRenderer, drawCaptureTraces } from './traces.ts'
import type { Columns, Marker, PlotArea, RefLine, ScopeOptions, Tag } from './types.ts'

const MARGIN = { left: 52, right: 12, bottom: 20 }
// a PNG export draws title and legend into the canvas; on screen they are in the page header
const TOP_LIVE = 10
const TOP_EXPORT = 26
const MAX_MARKERS = 12
const FONT = '12px Inter, system-ui, sans-serif'

const defaultFormat = (v: number): string => `${upTo(v, 2)} V`

export class Scope {
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly buffer: TraceBuffer
  private readonly live = new LiveRenderer()
  private opts: ScopeOptions
  private width = 1
  private height = 1
  private top = TOP_LIVE
  private yLabels: { v: number; text: string }[] = []
  private xLabels: { frac: number; text: string }[] = []
  private capture: { fs: number; columns: Columns; length: number } | null = null
  private markers: Marker[] = []
  private tags: Tag[] = []
  private extraRefs: RefLine[] = []
  private dirty = true
  private translucent = false
  private frozen = false

  constructor(canvas: HTMLCanvasElement, opts: ScopeOptions) {
    this.canvas = canvas
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D unavailable')
    this.ctx = ctx
    this.opts = opts
    this.buffer = new TraceBuffer(opts.curves)
    this.updateLabels()
    new ResizeObserver(() => this.resize()).observe(canvas)
    this.resize()
    const loop = (): void => {
      if (this.dirty) this.draw()
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  }

  get inCapture(): boolean {
    return this.capture !== null
  }

  redraw(): void {
    this.dirty = true
  }

  setWindow(seconds: number): void {
    this.opts = { ...this.opts, window: seconds }
    this.updateLabels()
    this.redraw()
  }

  setRange(yMin: number, yMax: number, yTicks: number[], formatY: (v: number) => string): void {
    this.opts = { ...this.opts, yMin, yMax, yTicks, formatY }
    this.updateLabels()
    this.redraw()
  }

  setCurveVisible(name: string, visible: boolean): void {
    for (const c of this.buffer.curves) if (c.spec.name === name) c.visible = visible
    this.redraw()
  }

  // in full stage the board shows through the plot
  setTranslucent(on: boolean): void {
    this.translucent = on
    this.redraw()
  }

  // a frozen scope ignores new data
  setFrozen(on: boolean): void {
    this.frozen = on
  }

  mark(t: number, text: string, color: string): void {
    this.markers.push({ t, text, color })
    if (this.markers.length > MAX_MARKERS) this.markers.shift()
    this.redraw()
  }

  tag(t: number, v: number, text: string, color: string): void {
    this.tags.push({ t, v, text, color })
    this.redraw()
  }

  setExtraRefs(refs: RefLine[]): void {
    this.extraRefs = refs
    this.redraw()
  }

  clear(): void {
    this.markers = []
    this.tags = []
    this.extraRefs = []
    this.buffer.clear()
    this.redraw()
  }

  push(t0: number, dt: number, n: number, columns: Columns): void {
    if (this.frozen) return
    // time went back: a new audio context started
    if (this.buffer.count > 0 && t0 < this.buffer.latest - 1) this.clear()
    this.buffer.push(t0, dt, n, columns)
    if (!this.capture) this.dirty = true
  }

  showCapture(fs: number, columns: Columns, length: number): void {
    this.capture = { fs, columns, length }
    this.updateLabels()
    this.redraw()
  }

  showLive(): void {
    this.capture = null
    this.updateLabels()
    this.redraw()
  }

  exportPng(fileName: string): void {
    this.draw(true)
    this.canvas.toBlob((blob) => {
      this.redraw()
      if (blob) download(fileName, blob)
    }, 'image/png')
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect()
    this.width = Math.max(1, Math.round(rect.width))
    this.height = Math.max(1, Math.round(rect.height))
    fitCanvas(this.canvas, this.width, this.height)
    this.live.resize(Math.max(1, this.width - MARGIN.left - MARGIN.right))
    this.redraw()
  }

  private updateLabels(): void {
    const { yMin, yMax, yTicks, formatY = defaultFormat } = this.opts
    const ticks = yTicks ?? Array.from({ length: 6 }, (_, i) => yMin + ((yMax - yMin) * i) / 5)
    this.yLabels = ticks.map((v) => ({ v, text: formatY(v) }))
    const capture = this.capture
    const w = this.opts.window
    this.xLabels = Array.from({ length: 6 }, (_, i) => {
      const frac = i / 5
      if (capture) return { frac, text: `${Math.round((capture.length / capture.fs) * 1000 * frac)} ms` }
      return { frac, text: i === 5 ? 'agora' : `${upTo(-w + w * frac, 2)} s` }
    })
  }

  private readonly y = (v: number): number => {
    const { yMin, yMax } = this.opts
    const plot = this.height - this.top - MARGIN.bottom
    const k = (yMax - v) / (yMax - yMin)
    return this.top + Math.min(Math.max(k, -0.02), 1.02) * plot
  }

  private draw(withHeader = false): void {
    this.dirty = false
    this.top = withHeader ? TOP_EXPORT : TOP_LIVE
    const ctx = this.ctx
    const { width: w, height: h } = this
    ctx.clearRect(0, 0, w, h)
    if (!this.translucent || withHeader) {
      ctx.fillStyle = PALETTE.background
      ctx.fillRect(0, 0, w, h)
    }
    const area: PlotArea = { left: MARGIN.left, right: w - MARGIN.right, top: this.top, bottom: h - MARGIN.bottom }
    this.drawGrid(area)

    const refs = [...(this.opts.refs ?? []), ...this.extraRefs]
    drawRefLines(ctx, refs, area, this.y)

    ctx.save()
    ctx.beginPath()
    ctx.rect(area.left, area.top - 2, area.right - area.left, area.bottom - area.top + 4)
    ctx.clip()
    if (this.capture) drawCaptureTraces(ctx, this.buffer.curves, this.capture.columns, this.capture.length, area, this.y)
    else this.live.draw(ctx, this.buffer, this.opts.window, area.left, this.y)
    ctx.restore()

    const { latest } = this.buffer
    if (!this.capture) drawMarkers(ctx, this.markers, latest, this.opts.window, area)
    drawRefLabels(ctx, refs, area, this.y)
    if (!this.capture) drawTags(ctx, this.tags, latest, this.opts.window, area, this.y)

    if (withHeader) this.drawHeader(area.left)
    if (this.capture) {
      ctx.font = FONT_SMALL
      ctx.fillStyle = UI.bad
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.fillText(`CAPTURA · ${this.xLabels[this.xLabels.length - 1]?.text ?? ''}`, area.left + 6, area.top + 4)
    }
  }

  private drawGrid({ left, right, top, bottom }: PlotArea): void {
    const ctx = this.ctx
    ctx.lineWidth = 1
    ctx.font = FONT_SMALL
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'right'
    // on a short plot, label every other line
    const spacing = this.yLabels.length > 1 ? Math.abs(this.y(this.yLabels[1].v) - this.y(this.yLabels[0].v)) : 99
    const every = spacing < 18 ? 2 : 1
    this.yLabels.forEach((label, i) => {
      const y = Math.round(this.y(label.v)) + 0.5
      ctx.strokeStyle = UI.grid
      ctx.beginPath()
      ctx.moveTo(left, y)
      ctx.lineTo(right, y)
      ctx.stroke()
      if (i % every !== 0) return
      ctx.fillStyle = UI.textDim
      ctx.fillText(label.text, left - 6, y)
    })
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    for (const label of this.xLabels) {
      const x = Math.round(left + label.frac * (right - left)) + 0.5
      ctx.strokeStyle = UI.grid
      ctx.beginPath()
      ctx.moveTo(x, top)
      ctx.lineTo(x, bottom)
      ctx.stroke()
      ctx.fillStyle = UI.textDim
      ctx.fillText(label.text, Math.min(Math.max(x, left + 14), right - 14), bottom + 4)
    }
  }

  private drawHeader(left: number): void {
    const ctx = this.ctx
    ctx.font = FONT
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = UI.text
    ctx.fillText(this.opts.title, left, 13)
    let x = left + ctx.measureText(this.opts.title).width + 14
    ctx.font = FONT_SMALL
    for (const c of this.buffer.curves) {
      if (!c.visible || (this.capture && !c.spec.captureColumn)) continue
      ctx.fillStyle = c.spec.color
      ctx.fillRect(x, 12, 10, 2)
      ctx.fillStyle = UI.textDim
      ctx.fillText(c.spec.name, x + 14, 13)
      x += ctx.measureText(c.spec.name).width + 28
    }
  }
}
