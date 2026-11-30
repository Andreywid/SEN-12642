// public/board.json as written by sim/brd2json.py: millimetres, Eagle coordinates (x right, y up)

export interface Segment {
  x1: number
  y1: number
  x2: number
  y2: number
  width: number
  curve: number
}

export interface SmdPad {
  name: string
  kind: 'smd'
  x: number
  y: number
  dx: number
  dy: number
  rot: number
  roundness: number
  layer: string
  signal: string | null
}

export interface ThPad {
  name: string
  kind: 'pad'
  x: number
  y: number
  drill: number
  diameter: number
  shape: string
  rot: number
  signal: string | null
}

export type Pad = SmdPad | ThPad

export interface Part {
  name: string
  value: string
  package: string
  library: string
  x: number
  y: number
  rot: number
  mirror: boolean
  pads: Pad[]
}

export interface Track extends Segment {
  layer: string
  signal: string
}

export interface Via {
  x: number
  y: number
  drill: number
  diameter: number
  signal: string
}

export interface Hole {
  x: number
  y: number
  drill: number
}

export interface Vertex {
  x: number
  y: number
  curve: number
}

export interface Pour {
  signal: string
  layer: string
  width: number
  isolate: number
  vertices: Vertex[]
}

export type SilkShape =
  | ({ type: 'wire'; layer: string } & Segment)
  | { type: 'circle'; layer: string; x: number; y: number; radius: number; width: number }
  | { type: 'polygon'; layer: string; width: number; vertices: Vertex[] }

export interface SilkText {
  text: string
  layer: string
  x: number
  y: number
  size: number
  ratio: number
  rot: number
  mirror: boolean
  align: string
}

export interface Signal {
  name: string
  contacts: { element: string; pad: string }[]
}

export interface BoardData {
  units: 'mm'
  source: string
  outline: Segment[]
  parts: Part[]
  tracks: Track[]
  vias: Via[]
  holes: Hole[]
  pours: Pour[]
  silk: SilkShape[]
  texts: SilkText[]
  signals: Signal[]
}

export interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
  width: number
  height: number
  cx: number
  cy: number
}

export async function loadBoard(url: string): Promise<BoardData> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return (await res.json()) as BoardData
}

export function boundsOf(board: BoardData): Bounds {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const s of board.outline) {
    minX = Math.min(minX, s.x1, s.x2)
    minY = Math.min(minY, s.y1, s.y2)
    maxX = Math.max(maxX, s.x1, s.x2)
    maxY = Math.max(maxY, s.y1, s.y2)
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 }
}

// Eagle arc: the segment from p1 to p2 bulges by `curve` degrees, counterclockwise when positive
export function arcPoints(x1: number, y1: number, x2: number, y2: number, curve: number, maxStepDeg = 10): [number, number][] {
  if (Math.abs(curve) < 1e-6) {
    return [
      [x1, y1],
      [x2, y2],
    ]
  }
  const sweep = (curve * Math.PI) / 180
  const chord = Math.hypot(x2 - x1, y2 - y1)
  // centre sits on the chord's left normal; tan flips the side for clockwise arcs
  const offset = chord / 2 / Math.tan(sweep / 2)
  const cx = (x1 + x2) / 2 + (-(y2 - y1) / chord) * offset
  const cy = (y1 + y2) / 2 + ((x2 - x1) / chord) * offset
  const r = Math.hypot(x1 - cx, y1 - cy)
  const a0 = Math.atan2(y1 - cy, x1 - cx)
  const steps = Math.max(2, Math.ceil(Math.abs(curve) / maxStepDeg))
  const pts: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (sweep * i) / steps
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
  }
  return pts
}

// joins the Dimension segments end to end into one closed polygon
export function outlinePolygon(segments: Segment[], tolerance = 0.01): [number, number][] {
  if (segments.length === 0) return []
  const remaining = segments.slice(1)
  const first = segments[0]
  const pts: [number, number][] = arcPoints(first.x1, first.y1, first.x2, first.y2, first.curve)
  let guard = segments.length * 2
  while (remaining.length > 0 && guard-- > 0) {
    const [ex, ey] = pts[pts.length - 1]
    const i = remaining.findIndex(
      (s) => Math.hypot(s.x1 - ex, s.y1 - ey) <= tolerance || Math.hypot(s.x2 - ex, s.y2 - ey) <= tolerance,
    )
    if (i < 0) break
    const s = remaining.splice(i, 1)[0]
    const forward = Math.hypot(s.x1 - ex, s.y1 - ey) <= tolerance
    const arc = forward ? arcPoints(s.x1, s.y1, s.x2, s.y2, s.curve) : arcPoints(s.x2, s.y2, s.x1, s.y1, -s.curve)
    pts.push(...arc.slice(1))
  }
  const [fx, fy] = pts[0]
  const [lx, ly] = pts[pts.length - 1]
  if (Math.hypot(fx - lx, fy - ly) <= tolerance) pts.pop()
  return pts
}
