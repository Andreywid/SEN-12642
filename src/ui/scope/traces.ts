import { CAPACITY, type CurveState, type TraceBuffer } from './buffer.ts'
import type { Columns, PlotArea } from './types.ts'

export const DASH = [6, 5]
export const SOLID: number[] = []

type ToY = (v: number) => number

// one min, max, first and last value per pixel column
export class LiveRenderer {
  private min = new Float32Array(0)
  private max = new Float32Array(0)
  private first = new Float32Array(0)
  private last = new Float32Array(0)
  private has = new Uint8Array(0)

  resize(columns: number): void {
    if (columns === this.min.length) return
    this.min = new Float32Array(columns)
    this.max = new Float32Array(columns)
    this.first = new Float32Array(columns)
    this.last = new Float32Array(columns)
    this.has = new Uint8Array(columns)
  }

  draw(ctx: CanvasRenderingContext2D, buffer: TraceBuffer, window: number, left: number, y: ToY): void {
    if (buffer.count === 0) return
    for (const curve of buffer.curves) {
      if (!curve.visible) continue
      this.decimate(buffer, curve, window)
      if (curve.spec.kind === 'band') this.band(ctx, curve, left, y)
      else this.line(ctx, curve, left, y)
    }
  }

  private decimate(buffer: TraceBuffer, c: CurveState, window: number): void {
    const cols = this.min.length
    const tStart = buffer.latest - window
    const scale = cols / window
    const oldest = buffer.oldest
    this.has.fill(0)
    for (let k = 0; k < buffer.count; k++) {
      const idx = (oldest + k) % CAPACITY
      const t = buffer.times[idx]
      if (t < tStart) continue
      const col = Math.min(cols - 1, Math.floor((t - tStart) * scale))
      const lo = c.a[idx]
      const hi = c.b ? c.b[idx] : lo
      if (Number.isNaN(lo) || Number.isNaN(hi)) continue
      if (!this.has[col]) {
        this.has[col] = 1
        this.min[col] = Math.min(lo, hi)
        this.max[col] = Math.max(lo, hi)
        this.first[col] = lo
      } else {
        if (lo < this.min[col]) this.min[col] = lo
        if (hi > this.max[col]) this.max[col] = hi
      }
      this.last[col] = c.b ? hi : lo
    }
  }

  private band(ctx: CanvasRenderingContext2D, c: CurveState, left: number, y: ToY): void {
    ctx.fillStyle = c.spec.color
    ctx.globalAlpha = 0.85
    let prev = -1
    for (let col = 0; col < this.min.length; col++) {
      if (!this.has[col]) continue
      // hold the band across columns without a block of their own
      const from = prev >= 0 && col - prev < 8 ? prev + 1 : col
      const yTop = y(this.max[col])
      const yBottom = y(this.min[col])
      ctx.fillRect(left + from, yTop, col - from + 1, Math.max(1, yBottom - yTop))
      prev = col
    }
    ctx.globalAlpha = 1
  }

  private line(ctx: CanvasRenderingContext2D, c: CurveState, left: number, y: ToY): void {
    if (c.spec.kind !== 'line') return
    ctx.strokeStyle = c.spec.color
    ctx.lineWidth = c.spec.width ?? 1.6
    ctx.setLineDash(c.spec.dashed ? DASH : SOLID)
    ctx.beginPath()
    let started = false
    for (let col = 0; col < this.min.length; col++) {
      if (!this.has[col]) continue
      const x = left + col + 0.5
      if (!started) {
        ctx.moveTo(x, y(this.first[col]))
        started = true
      } else {
        ctx.lineTo(x, y(this.first[col]))
      }
      if (this.max[col] - this.min[col] > 0) {
        ctx.lineTo(x, y(this.min[col]))
        ctx.lineTo(x, y(this.max[col]))
      }
      ctx.lineTo(x, y(this.last[col]))
    }
    ctx.stroke()
    ctx.setLineDash(SOLID)
  }
}

export function drawCaptureTraces(
  ctx: CanvasRenderingContext2D,
  curves: CurveState[],
  columns: Columns,
  length: number,
  area: PlotArea,
  y: ToY,
): void {
  const span = area.right - area.left
  for (const c of curves) {
    if (!c.visible || !c.spec.captureColumn) continue
    const data = columns[c.spec.captureColumn]
    if (!data) continue
    ctx.strokeStyle = c.spec.color
    ctx.lineWidth = 1.4
    ctx.beginPath()
    for (let i = 0; i < length; i++) {
      const x = area.left + (i / (length - 1)) * span
      if (i === 0) ctx.moveTo(x, y(data[i]))
      else ctx.lineTo(x, y(data[i]))
    }
    ctx.stroke()
  }
}
