import * as THREE from 'three'
import { outlinePolygon, type BoardData, type Bounds } from '../board-data.ts'
import { copperMask, pcbTextures } from '../pcb-textures.ts'
import { BOARD_T } from './dimensions.ts'
import type { Layers } from './layers.ts'

// the mask planes float above the laminate to avoid z-fighting with the pads
const MASK_LIFT = 0.004

// shape in Eagle millimetres (x, y) to scene (x - cx, height, -(y - cy))
export function placeFlat(g: THREE.BufferGeometry, bounds: Bounds, height: number): THREE.BufferGeometry {
  g.rotateX(-Math.PI / 2)
  g.translate(-bounds.cx, height, bounds.cy)
  return g
}

function boardShape(board: BoardData): THREE.Shape {
  const poly = outlinePolygon(board.outline)
  const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)))
  const drill = (x: number, y: number, d: number): void => {
    const path = new THREE.Path()
    path.absarc(x, y, d / 2, 0, Math.PI * 2, true)
    shape.holes.push(path)
  }
  for (const part of board.parts) for (const pad of part.pads) if (pad.kind === 'pad') drill(pad.x, pad.y, pad.drill)
  for (const v of board.vias) drill(v.x, v.y, v.drill)
  for (const h of board.holes) drill(h.x, h.y, h.drill)
  return shape
}

// returns the bare copper sheets, shown only in the exploded view
export function addSubstrate(board: BoardData, bounds: Bounds, layers: Layers, anisotropy: number): THREE.Mesh[] {
  const shape = boardShape(board)
  const body = placeFlat(new THREE.ExtrudeGeometry(shape, { depth: BOARD_T, bevelEnabled: false, curveSegments: 20 }), bounds, 0)
  // caps come from the textured planes; the extrusion only shows the FR4 edge and hole walls
  const edge = new THREE.MeshStandardMaterial({ color: 0x8c7f55, roughness: 0.85 })
  const hidden = new THREE.MeshBasicMaterial({ visible: false })
  const core = new THREE.Mesh(body, [hidden, edge])
  core.castShadow = true
  core.receiveShadow = true
  layers.core.add(core)

  const sheets: THREE.Mesh[] = []
  for (const side of ['top', 'bottom'] as const) {
    const top = side === 'top'
    const tex = pcbTextures(board, bounds, side)
    tex.color.anisotropy = anisotropy
    const mask = new THREE.MeshPhysicalMaterial({
      map: tex.color,
      bumpMap: tex.bump,
      bumpScale: 1.2,
      roughness: 0.42,
      clearcoat: 0.85,
      clearcoatRoughness: 0.22,
      side: top ? THREE.FrontSide : THREE.BackSide,
    })
    const plane = new THREE.Mesh(placeFlat(new THREE.ShapeGeometry(shape, 20), bounds, top ? BOARD_T + MASK_LIFT : -MASK_LIFT), mask)
    plane.receiveShadow = true
    layers[top ? 'maskTop' : 'maskBottom'].add(plane)

    const sheet = new THREE.Mesh(
      placeFlat(new THREE.ShapeGeometry(shape, 20), bounds, top ? BOARD_T : 0),
      new THREE.MeshStandardMaterial({
        color: 0xc8823e,
        metalness: 1,
        roughness: 0.34,
        alphaMap: copperMask(board, bounds, side),
        alphaTest: 0.5,
        side: THREE.DoubleSide,
      }),
    )
    sheet.visible = false
    sheets.push(sheet)
    layers[top ? 'copperTop' : 'copperBottom'].add(sheet)
  }
  return sheets
}
