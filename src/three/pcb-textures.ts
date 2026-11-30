import * as THREE from 'three'
import { arcPoints, type BoardData, type Bounds, type Pad, type Vertex } from './board-data.ts'

export type Side = 'top' | 'bottom'

export interface SideTextures {
  color: THREE.CanvasTexture
  bump: THREE.CanvasTexture
}

interface Inks {
  bare: string
  copper: string
  silk: string
}

const PX_PER_MM = 40
const THERMAL_SPOKE_MM = 0.4

// mask is darker over bare FR4 than over copper
const COLOR_INKS: Inks = { bare: '#6a120e', copper: '#a3261b', silk: '#f2f1ec' }
// height for the bump map: copper is 35 um proud of the laminate, ink a bit more
const BUMP_INKS: Inks = { bare: '#000000', copper: '#7a7a7a', silk: '#ffffff' }
// copper alone, white on black, for the exploded view's copper layer
const COPPER_INKS: Inks = { bare: '#000000', copper: '#ffffff', silk: '' }

const LAYERS: Record<Side, { copper: string; silk: string }> = {
  top: { copper: '1', silk: '21' },
  bottom: { copper: '16', silk: '22' },
}

function padOnLayer(pad: Pad, layer: string): boolean {
  return pad.kind === 'pad' || pad.layer === layer
}

function roundedRect(ctx: CanvasRenderingContext2D, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.roundRect(-w / 2, -h / 2, w, h, rr)
}

function padPath(ctx: CanvasRenderingContext2D, pad: Pad, grow: number): void {
  ctx.save()
  ctx.translate(pad.x, pad.y)
  ctx.rotate((pad.rot * Math.PI) / 180)
  if (pad.kind === 'smd') {
    const r = (pad.roundness / 100) * (Math.min(pad.dx, pad.dy) / 2)
    roundedRect(ctx, pad.dx + 2 * grow, pad.dy + 2 * grow, r + grow)
  } else {
    const r = pad.diameter / 2 + grow
    ctx.beginPath()
    if (pad.shape === 'square') ctx.rect(-r, -r, 2 * r, 2 * r)
    else ctx.arc(0, 0, r, 0, Math.PI * 2)
  }
  ctx.restore()
}

function polygonPath(ctx: CanvasRenderingContext2D, vertices: Vertex[]): void {
  ctx.beginPath()
  vertices.forEach((v, i) => {
    const next = vertices[(i + 1) % vertices.length]
    const pts = arcPoints(v.x, v.y, next.x, next.y, v.curve)
    if (i === 0) ctx.moveTo(pts[0][0], pts[0][1])
    for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y)
  })
  ctx.closePath()
}

function strokeSegment(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, curve: number, width: number): void {
  const pts = arcPoints(x1, y1, x2, y2, curve)
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(pts[0][0], pts[0][1])
  for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y)
  ctx.stroke()
}

function drawSide(ctx: CanvasRenderingContext2D, board: BoardData, b: Bounds, side: Side, inks: Inks): void {
  const { copper, silk } = LAYERS[side]
  const k = PX_PER_MM
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = inks.bare
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  // from here on, draw in board millimetres with y up
  ctx.setTransform(k, 0, 0, -k, -b.minX * k, b.maxY * k)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const pads = board.parts.flatMap((p) => p.pads).filter((pad) => padOnLayer(pad, copper))
  const tracks = board.tracks.filter((t) => t.layer === copper)

  for (const pour of board.pours.filter((p) => p.layer === copper)) {
    ctx.fillStyle = inks.copper
    polygonPath(ctx, pour.vertices)
    ctx.fill()
    const iso = pour.isolate
    ctx.fillStyle = inks.bare
    ctx.strokeStyle = inks.bare
    // the pour keeps its isolation from everything on other nets
    for (const t of tracks) if (t.signal !== pour.signal) strokeSegment(ctx, t.x1, t.y1, t.x2, t.y2, t.curve, t.width + 2 * iso)
    for (const pad of pads) {
      padPath(ctx, pad, iso)
      ctx.fill()
    }
    for (const v of board.vias) {
      if (v.signal === pour.signal) continue
      ctx.beginPath()
      ctx.arc(v.x, v.y, v.diameter / 2 + iso, 0, Math.PI * 2)
      ctx.fill()
    }
    for (const h of board.holes) {
      ctx.beginPath()
      ctx.arc(h.x, h.y, h.drill / 2 + iso, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.lineWidth = 2 * iso
    ctx.strokeRect(b.minX, b.minY, b.width, b.height)
    // same-net pads join the pour through four thermal spokes
    ctx.strokeStyle = inks.copper
    ctx.lineCap = 'butt'
    for (const pad of pads) {
      if (pad.signal !== pour.signal) continue
      const reach = (pad.kind === 'smd' ? Math.max(pad.dx, pad.dy) / 2 : pad.diameter / 2) + iso + 0.2
      ctx.save()
      ctx.translate(pad.x, pad.y)
      ctx.rotate((pad.rot * Math.PI) / 180)
      ctx.lineWidth = THERMAL_SPOKE_MM
      ctx.beginPath()
      ctx.moveTo(-reach, 0)
      ctx.lineTo(reach, 0)
      ctx.moveTo(0, -reach)
      ctx.lineTo(0, reach)
      ctx.stroke()
      ctx.restore()
    }
    ctx.lineCap = 'round'
  }

  ctx.strokeStyle = inks.copper
  ctx.fillStyle = inks.copper
  for (const t of tracks) strokeSegment(ctx, t.x1, t.y1, t.x2, t.y2, t.curve, t.width)
  for (const pad of pads) {
    padPath(ctx, pad, 0)
    ctx.fill()
  }
  for (const v of board.vias) {
    ctx.beginPath()
    ctx.arc(v.x, v.y, v.diameter / 2, 0, Math.PI * 2)
    ctx.fill()
  }

  if (!inks.silk) return
  ctx.strokeStyle = inks.silk
  ctx.fillStyle = inks.silk
  for (const s of board.silk) {
    if (s.layer !== silk) continue
    if (s.type === 'wire') {
      strokeSegment(ctx, s.x1, s.y1, s.x2, s.y2, s.curve, Math.max(s.width, 0.1))
    } else if (s.type === 'circle') {
      ctx.beginPath()
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2)
      if (s.width <= 0) ctx.fill()
      else {
        ctx.lineWidth = s.width
        ctx.stroke()
      }
    } else {
      polygonPath(ctx, s.vertices)
      ctx.fill()
      if (s.width > 0) {
        ctx.lineWidth = s.width
        ctx.stroke()
      }
    }
  }

  // text is drawn in pixel space, outside the y-up transform
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  for (const t of board.texts) {
    if (t.layer !== silk) continue
    const [vertical, horizontal = 'center'] = t.align === 'center' ? ['center', 'center'] : t.align.split('-')
    ctx.save()
    ctx.translate((t.x - b.minX) * k, (b.maxY - t.y) * k)
    ctx.rotate((-t.rot * Math.PI) / 180)
    if (t.mirror) ctx.scale(-1, 1)
    // Eagle size is about the cap height of its vector font
    ctx.font = `${t.ratio >= 12 ? 700 : 500} ${t.size * k * 1.36}px system-ui, sans-serif`
    ctx.textAlign = horizontal === 'left' ? 'left' : horizontal === 'right' ? 'right' : 'center'
    ctx.textBaseline = vertical === 'top' ? 'top' : vertical === 'center' ? 'middle' : 'alphabetic'
    ctx.fillStyle = inks.silk
    ctx.fillText(t.text, 0, 0)
    ctx.restore()
  }
}

function canvasTexture(board: BoardData, b: Bounds, side: Side, inks: Inks): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(b.width * PX_PER_MM)
  canvas.height = Math.round(b.height * PX_PER_MM)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D unavailable')
  drawSide(ctx, board, b, side, inks)
  const tex = new THREE.CanvasTexture(canvas)
  // the board shape uses Eagle millimetres as UVs
  tex.repeat.set(1 / b.width, 1 / b.height)
  tex.offset.set(-b.minX / b.width, -b.minY / b.height)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  return tex
}

export function pcbTextures(board: BoardData, b: Bounds, side: Side): SideTextures {
  const color = canvasTexture(board, b, side, COLOR_INKS)
  color.colorSpace = THREE.SRGBColorSpace
  const bump = canvasTexture(board, b, side, BUMP_INKS)
  return { color, bump }
}

export function copperMask(board: BoardData, b: Bounds, side: Side): THREE.CanvasTexture {
  return canvasTexture(board, b, side, COPPER_INKS)
}
