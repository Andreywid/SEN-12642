import { UI } from '../palette.ts'
import { DASH, SOLID } from './traces.ts'
import type { Marker, PlotArea, RefLine, Tag } from './types.ts'

export const FONT_SMALL = '11px Inter, system-ui, sans-serif'
const FONT_TAG = '600 11.5px Inter, system-ui, sans-serif'

type ToY = (v: number) => number

export function drawRefLines(ctx: CanvasRenderingContext2D, refs: RefLine[], area: PlotArea, y: ToY): void {
  for (const ref of refs) {
    const at = Math.round(y(ref.value)) + 0.5
    ctx.strokeStyle = ref.color ?? UI.gridStrong
    ctx.setLineDash(DASH)
    ctx.beginPath()
    ctx.moveTo(area.left, at)
    ctx.lineTo(area.right, at)
    ctx.stroke()
    ctx.setLineDash(SOLID)
  }
}

// drawn after the curves so a band never hides them
export function drawRefLabels(ctx: CanvasRenderingContext2D, refs: RefLine[], area: PlotArea, y: ToY): void {
  ctx.font = FONT_SMALL
  ctx.textAlign = 'right'
  const placed: number[] = []
  for (const ref of refs) {
    const at = Math.round(y(ref.value)) + 0.5
    // above the line, or below it near the top and when another label is in the way
    const crowded = placed.some((p) => Math.abs(p - (at - 9)) < 14)
    const below = at < area.top + 16 || crowded
    placed.push(below ? at + 9 : at - 9)
    ctx.textBaseline = below ? 'top' : 'bottom'
    const textY = below ? at + 3 : at - 3
    const width = ctx.measureText(ref.label).width
    ctx.fillStyle = UI.plate
    ctx.fillRect(area.right - 8 - width, below ? textY - 1 : textY - 13, width + 6, 14)
    ctx.fillStyle = ref.color ?? UI.textDim
    ctx.fillText(ref.label, area.right - 5, textY)
  }
}

export function drawTags(
  ctx: CanvasRenderingContext2D,
  tags: Tag[],
  latest: number,
  window: number,
  area: PlotArea,
  y: ToY,
): void {
  const tStart = latest - window
  ctx.font = FONT_TAG
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  for (const tag of tags) {
    if (tag.t < tStart) continue
    const x = area.left + (Math.min(tag.t - tStart, window) / window) * (area.right - area.left)
    const at = y(tag.v)
    const width = ctx.measureText(tag.text).width + 12
    const boxX = Math.max(area.left + 2, Math.min(x - width / 2, area.right - width - 2))
    const boxY = at - 26 < area.top ? at + 7 : at - 25
    ctx.fillStyle = UI.plate
    ctx.fillRect(boxX, boxY, width, 18)
    ctx.fillStyle = tag.color
    ctx.fillRect(boxX, boxY + 16, width, 2)
    ctx.fillStyle = UI.text
    ctx.fillText(tag.text, boxX + 6, boxY + 9)
    ctx.beginPath()
    ctx.fillStyle = tag.color
    ctx.arc(x, at, 2.5, 0, Math.PI * 2)
    ctx.fill()
  }
}

export function drawMarkers(
  ctx: CanvasRenderingContext2D,
  markers: Marker[],
  latest: number,
  window: number,
  area: PlotArea,
): void {
  const tStart = latest - window
  ctx.font = FONT_SMALL
  ctx.textBaseline = 'top'
  // labels that would touch drop to the next of three rows
  const rows: { from: number; to: number }[][] = [[], [], []]
  for (const m of markers) {
    if (m.t < tStart || m.t > latest) continue
    const x = Math.round(area.left + ((m.t - tStart) / window) * (area.right - area.left)) + 0.5
    ctx.strokeStyle = m.color
    ctx.globalAlpha = 0.8
    ctx.setLineDash([3, 3])
    ctx.beginPath()
    ctx.moveTo(x, area.top)
    ctx.lineTo(x, area.bottom)
    ctx.stroke()
    ctx.setLineDash(SOLID)
    ctx.globalAlpha = 1
    const width = ctx.measureText(m.text).width + 10
    // right of the line, or left of it near the end of the window
    const boxX = x + width + 4 > area.right ? x - width - 3 : x + 3
    let row = rows.findIndex((r) => r.every((o) => boxX + width + 4 < o.from || boxX > o.to + 4))
    if (row < 0) row = rows.length - 1
    rows[row].push({ from: boxX, to: boxX + width })
    const boxY = area.top + 2 + row * 20
    ctx.fillStyle = UI.plate
    ctx.fillRect(boxX, boxY, width, 17)
    ctx.fillStyle = m.color
    ctx.fillRect(boxX, boxY, 2, 17)
    ctx.fillStyle = UI.text
    ctx.textAlign = 'left'
    ctx.fillText(m.text, boxX + 6, boxY + 3)
  }
}
