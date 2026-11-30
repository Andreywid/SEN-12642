import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { BoardData, Bounds, Pad } from '../board-data.ts'
import type { ToScene } from '../parts.ts'
import { BOARD_T, COPPER_T } from './dimensions.ts'
import type { LayerKey, Layers } from './layers.ts'
import { placeFlat } from './substrate.ts'

function toNonIndexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return g.index ? g.toNonIndexed() : g
}

function merge(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geometries.length === 0) return null
  const merged = mergeGeometries(geometries.map(toNonIndexed), false)
  for (const g of geometries) g.dispose()
  return merged
}

function smdShape(pad: Extract<Pad, { kind: 'smd' }>): THREE.Shape {
  const w = pad.dx
  const h = pad.dy
  const r = Math.min((pad.roundness / 100) * (Math.min(w, h) / 2), w / 2, h / 2)
  const s = new THREE.Shape()
  if (r <= 1e-4) {
    s.moveTo(-w / 2, -h / 2)
    s.lineTo(w / 2, -h / 2)
    s.lineTo(w / 2, h / 2)
    s.lineTo(-w / 2, h / 2)
    s.closePath()
    return s
  }
  s.moveTo(-w / 2 + r, -h / 2)
  s.lineTo(w / 2 - r, -h / 2)
  s.absarc(w / 2 - r, -h / 2 + r, r, -Math.PI / 2, 0, false)
  s.lineTo(w / 2, h / 2 - r)
  s.absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2, false)
  s.lineTo(-w / 2 + r, h / 2)
  s.absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI, false)
  s.lineTo(-w / 2, -h / 2 + r)
  s.absarc(-w / 2 + r, -h / 2 + r, r, Math.PI, Math.PI * 1.5, false)
  return s
}

// gold pads, vias and hole barrels, merged into one mesh per face
export function addCopper(board: BoardData, bounds: Bounds, toScene: ToScene, layers: Layers): void {
  const top: THREE.BufferGeometry[] = []
  const bottom: THREE.BufferGeometry[] = []
  const barrels: THREE.BufferGeometry[] = []
  const ring = (x: number, y: number, inner: number, outer: number): void => {
    const p = toScene(x, y)
    const t = new THREE.RingGeometry(inner, outer, 40)
    t.rotateX(-Math.PI / 2)
    t.translate(p.x, BOARD_T + COPPER_T, p.z)
    top.push(t)
    const b = new THREE.RingGeometry(inner, outer, 40)
    b.rotateX(Math.PI / 2)
    b.translate(p.x, -COPPER_T, p.z)
    bottom.push(b)
    const barrel = new THREE.CylinderGeometry(inner, inner, BOARD_T + 2 * COPPER_T, 32, 1, true)
    barrel.translate(p.x, BOARD_T / 2, p.z)
    barrels.push(barrel)
  }
  for (const part of board.parts) {
    for (const pad of part.pads) {
      if (pad.kind === 'pad') {
        ring(pad.x, pad.y, pad.drill / 2, pad.diameter / 2)
        continue
      }
      const g = new THREE.ExtrudeGeometry(smdShape(pad), { depth: COPPER_T, bevelEnabled: false, curveSegments: 8 })
      g.rotateZ((pad.rot * Math.PI) / 180)
      g.translate(pad.x, pad.y, 0)
      // the extrusion grows up for the top layer and down for the bottom
      if (pad.layer === '1') top.push(placeFlat(g, bounds, BOARD_T))
      else bottom.push(placeFlat(g.translate(0, 0, -COPPER_T), bounds, 0))
    }
  }
  for (const v of board.vias) ring(v.x, v.y, v.drill / 2, v.diameter / 2)

  const gold = new THREE.MeshStandardMaterial({ color: 0xe2b65e, metalness: 1, roughness: 0.26 })
  const targets: [THREE.BufferGeometry[], LayerKey][] = [
    [top, 'copperTop'],
    [bottom, 'copperBottom'],
  ]
  for (const [geometries, layer] of targets) {
    const g = merge(geometries)
    if (!g) continue
    const mesh = new THREE.Mesh(g, gold)
    mesh.receiveShadow = true
    layers[layer].add(mesh)
  }
  const barrelGeo = merge(barrels)
  if (barrelGeo) {
    const material = new THREE.MeshStandardMaterial({ color: 0xc9a24f, metalness: 1, roughness: 0.4, side: THREE.DoubleSide })
    layers.core.add(new THREE.Mesh(barrelGeo, material))
  }
}
