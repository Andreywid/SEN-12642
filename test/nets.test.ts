import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { BoardData, Part, Track } from '../src/three/board-data.ts'
import { assignRoles, trackPaths } from '../src/three/nets.ts'

const smd = (name: string, x: number, y: number, signal: string) =>
  ({ name, kind: 'smd', x, y, dx: 1, dy: 1, rot: 0, roundness: 0, layer: '1', signal }) as const

const part = (name: string, pads: Part['pads']): Part => ({ name, value: '', package: 'X', library: 'X', x: 0, y: 0, rot: 0, mirror: false, pads })

const track = (x1: number, y1: number, x2: number, y2: number, signal: string): Track => ({ x1, y1, x2, y2, width: 0.25, curve: 0, layer: '1', signal })

// MIC1 feeds C2 through an L-shaped track with a branch to R1 on the same net
const tiny: BoardData = {
  units: 'mm',
  source: 'tiny',
  outline: [],
  parts: [
    part('MIC1', [smd('1', 0, 0, 'N$1')]),
    part('C2', [smd('1', 10, 5, 'N$1')]),
    part('R1', [smd('1', 4, 8, 'N$1')]),
    part('GND1', [smd('1', 20, 20, 'GND')]),
  ],
  tracks: [track(0, 0, 4, 0, 'N$1'), track(4, 0, 4, 5, 'N$1'), track(4, 5, 10, 5, 'N$1'), track(4, 5, 4, 8, 'N$1')],
  vias: [],
  holes: [],
  pours: [],
  silk: [],
  texts: [],
  signals: [
    { name: 'N$1', contacts: [{ element: 'MIC1', pad: '1' }, { element: 'C2', pad: '1' }, { element: 'R1', pad: '1' }] },
    { name: 'GND', contacts: [{ element: 'GND1', pad: '1' }] },
  ],
}

describe('net roles and copper distances', () => {
  it('gives a role from the parts on the net and leaves the rest alone', () => {
    expect(assignRoles(tiny)).toEqual([{ signal: 'N$1', role: 'mic', origin: 'MIC1' }])
  })

  it('measures distance along the copper from the origin pad', () => {
    const paths = trackPaths(tiny)
    expect(paths).toHaveLength(4)
    const [a, b, c, branch] = paths
    expect(a.d1).toBeCloseTo(0, 6)
    expect(a.d2).toBeCloseTo(4, 6)
    expect(b.d2).toBeCloseTo(9, 6)
    expect(c.d2).toBeCloseTo(15, 6)
    expect(branch.d2).toBeCloseTo(12, 6)
    for (const p of paths) expect(p.d2).toBeGreaterThan(p.d1)
  })

  it('finds every signal path on the real board', () => {
    const board = JSON.parse(readFileSync(new URL('../public/board.json', import.meta.url), 'utf8')) as BoardData
    const roles = new Map(assignRoles(board).map((a) => [a.signal, a.role]))
    expect(roles.get('N$')).toBe('audio')
    expect(roles.get('AUDIO')).toBe('audio')
    expect(roles.get('N$6')).toBe('v6')
    expect(roles.get('N$9')).toBe('rect')
    expect(roles.get('N$10')).toBe('env')
    expect(roles.get('AMPENV')).toBe('env')
    expect(roles.get('N$17')).toBe('gate')
    expect(roles.get('N$12')).toBe('gate')
    expect(roles.get('VCC')).toBe('vcc')
    expect(roles.has('GND')).toBe(false)
    const paths = trackPaths(board)
    // every routed track of a net with a role is reached from its origin
    expect(paths.every((p) => Number.isFinite(p.d1) && Number.isFinite(p.d2))).toBe(true)
    expect(paths.filter((p) => p.d1 === 0 && p.d2 === 0)).toHaveLength(0)
  })
})
