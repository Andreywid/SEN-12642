import type { BoardData, Pad, Track } from './board-data.ts'

export type NetRole = 'mic' | 'audio' | 'v6' | 'rect' | 'env' | 'gate' | 'vcc'

export const NET_ROLES: readonly NetRole[] = ['mic', 'audio', 'v6', 'rect', 'env', 'gate', 'vcc']

// role by the parts a net joins, not by its name; the first part is the signal source
const RULES: { role: NetRole; parts: string[] }[] = [
  { role: 'mic', parts: ['MIC1', 'C2'] },
  { role: 'mic', parts: ['C2', 'R2'] },
  { role: 'audio', parts: ['IC1', 'R3', 'C4'] },
  { role: 'audio', parts: ['R19', 'JP1'] },
  { role: 'v6', parts: ['C4', 'R4'] },
  { role: 'rect', parts: ['R4', 'R7'] },
  { role: 'rect', parts: ['IC1', 'D2'] },
  { role: 'rect', parts: ['D2', 'R8'] },
  { role: 'env', parts: ['R8', 'C1'] },
  { role: 'env', parts: ['IC1', 'R18'] },
  { role: 'env', parts: ['R18', 'JP1'] },
  { role: 'gate', parts: ['IC1', 'R15'] },
  { role: 'gate', parts: ['R15', 'JP1'] },
  { role: 'gate', parts: ['SJ1', 'D3'] },
  { role: 'gate', parts: ['D3', 'R16'] },
  { role: 'vcc', parts: ['JP1', 'R1'] },
]

export interface NetAssignment {
  signal: string
  role: NetRole
  origin: string
}

export interface TrackPath {
  track: Track
  role: NetRole
  // copper distance from the origin pads to each end, in mm
  d1: number
  d2: number
}

const SNAP = 100

const key = (x: number, y: number): string => `${Math.round(x * SNAP)},${Math.round(y * SNAP)}`

export function assignRoles(board: BoardData): NetAssignment[] {
  const out: NetAssignment[] = []
  for (const s of board.signals) {
    const parts = new Set(s.contacts.map((c) => c.element))
    const rule = RULES.find((r) => r.parts.every((p) => parts.has(p)))
    if (rule) out.push({ signal: s.name, role: rule.role, origin: rule.parts[0] })
  }
  return out
}

function trackLength(t: Track): number {
  const chord = Math.hypot(t.x2 - t.x1, t.y2 - t.y1)
  if (Math.abs(t.curve) < 1e-6) return chord
  const a = (Math.abs(t.curve) * Math.PI) / 180
  return (chord * a) / (2 * Math.sin(a / 2))
}

function touchesPad(x: number, y: number, pad: Pad): boolean {
  const dx = x - pad.x
  const dy = y - pad.y
  if (pad.kind === 'pad') return Math.hypot(dx, dy) <= pad.diameter / 2 + 0.01
  const a = (-pad.rot * Math.PI) / 180
  const lx = dx * Math.cos(a) - dy * Math.sin(a)
  const ly = dx * Math.sin(a) + dy * Math.cos(a)
  return Math.abs(lx) <= pad.dx / 2 + 0.01 && Math.abs(ly) <= pad.dy / 2 + 0.01
}

// distance from point to segment and the position along it (0..1)
function project(x: number, y: number, t: Track): { dist: number; u: number } {
  const vx = t.x2 - t.x1
  const vy = t.y2 - t.y1
  const len2 = vx * vx + vy * vy
  const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - t.x1) * vx + (y - t.y1) * vy) / len2))
  return { dist: Math.hypot(t.x1 + u * vx - x, t.y1 + u * vy - y), u }
}

// copper distance from the source along each net, for the pulse direction
export function trackPaths(board: BoardData): TrackPath[] {
  const paths: TrackPath[] = []
  for (const net of assignRoles(board)) {
    const tracks = board.tracks.filter((t) => t.signal === net.signal)
    if (tracks.length === 0) continue
    const edges = new Map<string, { to: string; w: number }[]>()
    const link = (a: string, b: string, w: number): void => {
      if (a === b) return
      if (!edges.has(a)) edges.set(a, [])
      if (!edges.has(b)) edges.set(b, [])
      edges.get(a)?.push({ to: b, w })
      edges.get(b)?.push({ to: a, w })
    }
    const ends = tracks.flatMap((t) => [
      { x: t.x1, y: t.y1, layer: t.layer },
      { x: t.x2, y: t.y2, layer: t.layer },
    ])
    for (const t of tracks) link(key(t.x1, t.y1), key(t.x2, t.y2), trackLength(t))

    const pads = board.parts.flatMap((part) => part.pads.filter((p) => p.signal === net.signal).map((pad) => ({ part: part.name, pad })))
    const starts: string[] = []
    for (const { part, pad } of pads) {
      const node = `pad:${part}.${pad.name}`
      if (part === net.origin) starts.push(node)
      for (const e of ends) if (touchesPad(e.x, e.y, pad)) link(node, key(e.x, e.y), Math.hypot(e.x - pad.x, e.y - pad.y))
    }
    // vias join the layers
    for (const v of board.vias.filter((via) => via.signal === net.signal)) {
      const node = `via:${key(v.x, v.y)}`
      for (const e of ends) if (Math.hypot(e.x - v.x, e.y - v.y) <= v.diameter / 2 + 0.01) link(node, key(e.x, e.y), Math.hypot(e.x - v.x, e.y - v.y))
    }
    // T-junctions: an end landing in the middle of another track
    for (const e of ends) {
      for (const t of tracks) {
        if (t.layer !== e.layer) continue
        const { dist, u } = project(e.x, e.y, t)
        if (dist > 0.01 || u < 1e-3 || u > 1 - 1e-3) continue
        const len = trackLength(t)
        link(key(e.x, e.y), key(t.x1, t.y1), u * len)
        link(key(e.x, e.y), key(t.x2, t.y2), (1 - u) * len)
      }
    }

    const dist = new Map<string, number>()
    const open = new Set<string>()
    for (const s of starts) {
      dist.set(s, 0)
      open.add(s)
    }
    while (open.size > 0) {
      let best = ''
      let bestD = Infinity
      for (const n of open) {
        const d = dist.get(n) ?? Infinity
        if (d < bestD) {
          bestD = d
          best = n
        }
      }
      open.delete(best)
      for (const { to, w } of edges.get(best) ?? []) {
        const nd = bestD + w
        if (nd < (dist.get(to) ?? Infinity)) {
          dist.set(to, nd)
          open.add(to)
        }
      }
    }

    for (const t of tracks) {
      const d1 = dist.get(key(t.x1, t.y1))
      const d2 = dist.get(key(t.x2, t.y2))
      // a piece cut off from the origin still lights, just without a direction
      paths.push({ track: t, role: net.role, d1: d1 ?? d2 ?? 0, d2: d2 ?? d1 ?? 0 })
    }
  }
  return paths
}
