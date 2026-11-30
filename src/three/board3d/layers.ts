import * as THREE from 'three'
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'
import type { Bounds } from '../board-data.ts'
import { BOARD_T } from './dimensions.ts'

const EXPLODE_MS = 800

// exploded view: travel of each layer in mm and its label
export const LAYERS = {
  parts: { lift: 17, label: 'componentes' },
  maskTop: { lift: 11, label: 'máscara e silkscreen (face de cima)' },
  copperTop: { lift: 5.5, label: 'cobre, camada 1: trilhas, pads e plano de GND' },
  core: { lift: 0, label: 'FR4, 1,6 mm' },
  copperBottom: { lift: -5.5, label: 'cobre, camada 16' },
  maskBottom: { lift: -11, label: 'máscara e silkscreen (face de baixo)' },
} as const

export type LayerKey = keyof typeof LAYERS
export type Layers = Record<LayerKey, THREE.Group>

const KEYS = Object.keys(LAYERS) as LayerKey[]

// the board stack, which can come apart into its layers
export class LayerStack {
  readonly groups = {} as Layers
  private readonly labels: CSS2DObject[] = []
  private sheets: THREE.Mesh[] = []
  private position = 0
  private target = 0

  constructor(scene: THREE.Scene) {
    for (const key of KEYS) {
      const g = new THREE.Group()
      g.name = key
      this.groups[key] = g
      scene.add(g)
    }
  }

  get exploded(): boolean {
    return this.target === 1
  }

  setExploded(on: boolean): void {
    this.target = on ? 1 : 0
    if (on) for (const s of this.sheets) s.visible = true
  }

  // bare copper sheets, visible only while apart
  setCopperSheets(sheets: THREE.Mesh[]): void {
    this.sheets = sheets
  }

  addLabels(bounds: Bounds): void {
    const x = bounds.width / 2 + 3
    for (const key of KEYS) {
      const el = document.createElement('div')
      el.className = 'label3d layer'
      el.textContent = LAYERS[key].label
      const obj = new CSS2DObject(el)
      obj.center.set(0, 0.5)
      const y = key === 'parts' ? 2.5 : key.endsWith('Top') ? BOARD_T : key === 'core' ? BOARD_T / 2 : 0
      obj.position.set(x, y, -bounds.height / 2)
      obj.visible = false
      this.groups[key].add(obj)
      this.labels.push(obj)
    }
  }

  // box that holds the open stack and its labels
  box(bounds: Bounds): THREE.Box3 {
    const w = bounds.width / 2
    const h = bounds.height / 2
    return new THREE.Box3(
      new THREE.Vector3(-w, LAYERS.maskBottom.lift - 1, -h),
      new THREE.Vector3(w + 34, LAYERS.parts.lift + 6, h),
    )
  }

  update(dt: number): void {
    if (this.position === this.target) return
    const step = dt / (EXPLODE_MS / 1000)
    this.position = this.target > this.position ? Math.min(1, this.position + step) : Math.max(0, this.position - step)
    const k = this.position < 0.5 ? 4 * this.position ** 3 : 1 - (-2 * this.position + 2) ** 3 / 2
    for (const key of KEYS) this.groups[key].position.y = LAYERS[key].lift * k
    const labelsOn = this.position > 0.6
    for (const l of this.labels) l.visible = labelsOn
    if (this.position === 0) for (const s of this.sheets) s.visible = false
  }
}
