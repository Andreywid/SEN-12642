import { fitCanvas, setText } from '../shared/dom.ts'
import { EMPTY, num } from '../shared/format.ts'
import type { ProbeMessage } from '../audio/messages.ts'
import { PALETTE, UI } from './palette.ts'

export type N6Data = ProbeMessage | 'pending' | null

// scene 4: 2 ms of N$6 in steady state, drawn as on the slide with the negative tip in light red
export class N6Plot {
  private readonly canvas: HTMLCanvasElement
  private readonly readout: HTMLElement
  private data: N6Data = null

  constructor(canvas: HTMLCanvasElement, readout: HTMLElement) {
    this.canvas = canvas
    this.readout = readout
    new ResizeObserver(() => this.draw()).observe(canvas)
  }

  set(data: N6Data): void {
    this.data = data
    this.draw()
  }

  private draw(): void {
    const data = this.data
    if (data === null) return
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    const ctx = fitCanvas(this.canvas, w, h)
    if (!ctx) return
    ctx.fillStyle = PALETTE.background
    ctx.fillRect(0, 0, w, h)
    // adding 0 turns a rounded -0,00 into 0,00
    setText(this.readout, data === 'pending' ? EMPTY : `média ${num(Math.round(data.v6 * 100) / 100 + 0, 2)} V`)

    const left = 52
    const right = w - 12
    const y = (v: number): number => 8 + ((2 - v) / 3.2) * (h - 26)
    const line = (at: number): void => {
      ctx.beginPath()
      ctx.moveTo(left, at)
      ctx.lineTo(right, at)
      ctx.stroke()
    }
    ctx.font = '11px Inter, system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'right'
    for (const v of [-1, 0, 1, 2]) {
      ctx.strokeStyle = v === 0 ? UI.gridStrong : UI.grid
      line(Math.round(y(v)) + 0.5)
      ctx.fillStyle = UI.textDim
      ctx.fillText(`${v} V`, left - 6, y(v))
    }
    if (data === 'pending') return

    ctx.textAlign = 'center'
    for (let ms = 0; ms <= 2; ms += 0.5) ctx.fillText(`${num(ms, 1)} ms`, left + (ms / 2) * (right - left - 30) + 10, h - 8)

    const x = (i: number): number => left + (i / (data.wave.length - 1)) * (right - left)

    ctx.fillStyle = 'rgba(219, 30, 47, 0.22)'
    ctx.beginPath()
    ctx.moveTo(left, y(0))
    data.wave.forEach((v, i) => ctx.lineTo(x(i), y(Math.min(v, 0))))
    ctx.lineTo(right, y(0))
    ctx.fill()

    ctx.save()
    ctx.beginPath()
    ctx.rect(left, 0, right - left, h)
    ctx.clip()
    ctx.strokeStyle = PALETTE.n6
    ctx.lineWidth = 2
    ctx.beginPath()
    data.wave.forEach((v, i) => (i === 0 ? ctx.moveTo(x(i), y(v)) : ctx.lineTo(x(i), y(v))))
    ctx.stroke()
    ctx.restore()

    // the mean held by C4
    ctx.strokeStyle = UI.text
    ctx.setLineDash([6, 5])
    ctx.lineWidth = 1
    line(y(data.v6))
    ctx.setLineDash([])
  }
}
