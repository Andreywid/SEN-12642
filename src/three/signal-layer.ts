import * as THREE from 'three'
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'
import type { BoardParams, GainOption } from '../model/params.ts'
import { BOARD } from '../ui/palette.ts'
import { arcPoints, type BoardData, type Part } from './board-data.ts'
import type { LiveLevels } from './live.ts'
import { NET_ROLES, trackPaths, type NetRole } from './nets.ts'
import type { BuiltPart, ToScene } from './parts.ts'

const ROLE_COLOR: Record<NetRole, string> = {
  mic: BOARD.sound,
  audio: BOARD.audio,
  v6: BOARD.n6,
  rect: BOARD.envelope,
  env: BOARD.envelope,
  gate: BOARD.gate,
  vcc: BOARD.vcc,
}

// a pulse every 4 mm of copper, from source to loads
const WAVELENGTH_MM = 4
const MIN_RIBBON_MM = 0.34
const RINGS = 6

const vertexShader = /* glsl */ `
attribute float dist;
attribute float across;
attribute float role;
varying float vDist;
varying float vAcross;
varying float vRole;
void main() {
  vDist = dist;
  vAcross = across;
  vRole = role;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform float uLevel[7];
uniform float uSpeed[7];
uniform vec3 uColor[7];
varying float vDist;
varying float vAcross;
varying float vRole;
void main() {
  int r = int(vRole + 0.5);
  float level = uLevel[r];
  if (level < 0.003) discard;
  float phase = fract(vDist / ${WAVELENGTH_MM.toFixed(1)} - uTime * uSpeed[r]);
  // slow tail behind, sharp front ahead
  float pulse = smoothstep(0.0, 0.34, phase) * (1.0 - smoothstep(0.34, 0.46, phase));
  float edge = 1.0 - smoothstep(0.55, 1.0, abs(vAcross));
  float alpha = level * edge * (0.5 + 0.5 * pulse);
  // pulses go past the bloom threshold, the steady glow stays under it
  vec3 color = uColor[r] * (1.3 + 3.6 * pulse * level);
  gl_FragColor = vec4(color, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const BAND_COLORS = [0x1b1b1b, 0x7a4a21, 0xc0261d, 0xe5781c, 0xe9c61c, 0x2f8f3a, 0x2b4fb3, 0x7c3fb2, 0x8a8a8a, 0xf0f0f0]
// resistor colour code of the R17 options
const R17_BANDS: Record<Exclude<GainOption, 'default'>, { bands: [number, number, number]; label: string }> = {
  r17_47k: { bands: [4, 7, 3], label: 'R17 · 47 kΩ' },
  r17_4k7: { bands: [4, 7, 2], label: 'R17 · 4,7 kΩ' },
  r17_1m: { bands: [1, 0, 5], label: 'R17 · 1 MΩ, R3 removido' },
}

function label(className: string): { obj: CSS2DObject; el: HTMLDivElement } {
  const el = document.createElement('div')
  el.className = `label3d ${className}`
  const obj = new CSS2DObject(el)
  obj.center.set(0.5, 1)
  return { obj, el }
}

export interface SignalLayerOptions {
  board: BoardData
  parts: Map<string, BuiltPart>
  toScene: ToScene
  surfaceY: number
}

export class SignalLayer {
  readonly group = new THREE.Group()
  private readonly material: THREE.ShaderMaterial
  private readonly rings: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[] = []
  private readonly ringPhase: number[] = []
  private readonly micCenter = new THREE.Vector3()
  private readonly labels: { el: HTMLDivElement; render: (l: LiveLevels) => string }[] = []
  private readonly labelObjects: CSS2DObject[] = []
  private readonly parts: Map<string, BuiltPart>
  private readonly c4Bypass: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial> | null
  private readonly r17: THREE.Group
  private readonly r17Bands: THREE.MeshStandardMaterial[] = []
  private readonly r17Label: { obj: CSS2DObject; el: HTMLDivElement }
  private labelTimer = 0
  private labelsOn = true
  private time = 0
  private c4Ideal = false

  constructor(o: SignalLayerOptions) {
    this.parts = o.parts
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uLevel: { value: new Float32Array(NET_ROLES.length) },
        uSpeed: { value: new Float32Array(NET_ROLES.length) },
        uColor: { value: NET_ROLES.map((r) => new THREE.Color(ROLE_COLOR[r])) },
      },
      transparent: true,
      depthWrite: false,
    })
    const ribbons = this.ribbonGeometry(o.board, o.toScene, o.surfaceY)
    const mesh = new THREE.Mesh(ribbons, this.material)
    mesh.renderOrder = 2
    this.group.add(mesh)

    const mic = o.board.parts.find((p) => p.name === 'MIC1')
    if (mic) {
      const c = o.toScene(mic.x, mic.y)
      this.micCenter.set(c.x, o.surfaceY + 4.5, c.z)
    }
    for (let i = 0; i < RINGS; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.965, 1, 72),
        new THREE.MeshBasicMaterial({ color: BOARD.ring, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
      )
      ring.rotation.x = -Math.PI / 2
      ring.visible = false
      this.rings.push(ring)
      this.ringPhase.push(i / RINGS)
      this.group.add(ring)
    }

    // D3 and C1 are neighbours: their labels open to opposite sides
    this.addLabel(o, 'R19', 'audio', [0.5, 1], (l) => `AUDIO ${volts(l.readings.audioPeak)}p`)
    this.addLabel(o, 'C4', 'n6', [0.5, 1], (l) => `N$6 ${volts(l.readings.v6)}`)
    this.addLabel(o, 'C1', 'env', [0, 1], (l) => `ENVELOPE ${volts(l.readings.env)}`)
    this.addLabel(o, 'D3', 'gate', [1, 1], (l) => (l.readings.gateOn ? 'GATE LIGADO' : 'GATE desligado'))

    this.c4Bypass = this.makeC4Bypass(o)
    this.r17Label = label('r17')
    this.r17 = this.makeR17(o)
  }

  private ribbonGeometry(board: BoardData, toScene: ToScene, surfaceY: number): THREE.BufferGeometry {
    const pos: number[] = []
    const dist: number[] = []
    const across: number[] = []
    const role: number[] = []
    const index: number[] = []
    const y = surfaceY + 0.012
    for (const p of trackPaths(board)) {
      const t = p.track
      const pts = arcPoints(t.x1, t.y1, t.x2, t.y2, t.curve)
      const half = Math.max(t.width * 1.5, MIN_RIBBON_MM) / 2
      const total = pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0) || 1
      let run = 0
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i]
        const [bx, by] = pts[i + 1]
        const len = Math.hypot(bx - ax, by - ay)
        if (len < 1e-6) continue
        const ux = (bx - ax) / len
        const uy = (by - ay) / len
        // extend by half a width so neighbouring segments overlap at the joints
        const sx = ax - ux * half
        const sy = ay - uy * half
        const ex = bx + ux * half
        const ey = by + uy * half
        const nx = -uy * half
        const ny = ux * half
        const da = p.d1 + ((p.d2 - p.d1) * run) / total
        run += len
        const db = p.d1 + ((p.d2 - p.d1) * run) / total
        const base = pos.length / 3
        for (const [x, yy, d, a] of [
          [sx - nx, sy - ny, da, -1],
          [sx + nx, sy + ny, da, 1],
          [ex - nx, ey - ny, db, -1],
          [ex + nx, ey + ny, db, 1],
        ] as const) {
          const s = toScene(x, yy)
          pos.push(s.x, y, s.z)
          dist.push(d)
          across.push(a)
          role.push(NET_ROLES.indexOf(p.role))
        }
        // counter-clockwise seen from above, so the ribbon faces up
        index.push(base, base + 2, base + 1, base + 1, base + 2, base + 3)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('dist', new THREE.Float32BufferAttribute(dist, 1))
    g.setAttribute('across', new THREE.Float32BufferAttribute(across, 1))
    g.setAttribute('role', new THREE.Float32BufferAttribute(role, 1))
    g.setIndex(index)
    return g
  }

  private anchorAbove(o: SignalLayerOptions, part: Part, lift: number): THREE.Vector3 {
    const built = this.parts.get(part.name)
    const box = built ? new THREE.Box3().setFromObject(built.group) : null
    const c = o.toScene(part.x, part.y)
    const top = box && !box.isEmpty() ? box.max.y : o.surfaceY
    const center = box && !box.isEmpty() ? box.getCenter(new THREE.Vector3()) : new THREE.Vector3(c.x, top, c.z)
    return new THREE.Vector3(center.x, top + lift, center.z)
  }

  private addLabel(o: SignalLayerOptions, partName: string, kind: string, center: [number, number], render: (l: LiveLevels) => string): void {
    const part = o.board.parts.find((p) => p.name === partName)
    if (!part) return
    const { obj, el } = label(kind)
    obj.center.set(center[0], center[1])
    obj.position.copy(this.anchorAbove(o, part, 1.2))
    this.group.add(obj)
    this.labels.push({ el, render })
    this.labelObjects.push(obj)
  }

  private makeC4Bypass(o: SignalLayerOptions): THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial> | null {
    const c4 = o.board.parts.find((p) => p.name === 'C4')
    const [a, b] = c4?.pads ?? []
    if (!a || !b) return null
    const pa = o.toScene(a.x, a.y)
    const pb = o.toScene(b.x, b.y)
    const len = Math.hypot(pb.x - pa.x, pb.z - pa.z)
    const bar = new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, 0.3), new THREE.MeshBasicMaterial({ color: BOARD.n6 }))
    bar.position.set((pa.x + pb.x) / 2, o.surfaceY + 0.95, (pa.z + pb.z) / 2)
    bar.rotation.y = Math.atan2(-(pb.z - pa.z), pb.x - pa.x)
    bar.visible = false
    this.group.add(bar)
    return bar
  }

  // the GAIN footprint gets a standing through-hole resistor when an option is chosen
  private makeR17(o: SignalLayerOptions): THREE.Group {
    const g = new THREE.Group()
    const r17 = o.board.parts.find((p) => p.name === 'R17')
    const [p1, p2] = r17?.pads ?? []
    if (!p1 || !p2) return g
    const a = o.toScene(p1.x, p1.y)
    const b = o.toScene(p2.x, p2.y)
    const lead = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, metalness: 1, roughness: 0.3 })
    const body = new THREE.MeshStandardMaterial({ color: 0xd9c49a, roughness: 0.55 })
    const bodyH = 3.4
    const bodyBottom = 0.8
    const top = bodyBottom + bodyH + 0.9
    const cyl = new THREE.Mesh(new THREE.CapsuleGeometry(0.95, bodyH - 1.9, 8, 24), body)
    cyl.position.set(a.x, o.surfaceY + bodyBottom + bodyH / 2, a.z)
    g.add(cyl)
    for (let i = 0; i < 4; i++) {
      const m = new THREE.MeshStandardMaterial({ color: i === 3 ? 0xc9a33a : 0x000000, roughness: 0.5, metalness: i === 3 ? 0.6 : 0 })
      const band = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.32, 24), m)
      band.position.set(a.x, o.surfaceY + bodyBottom + bodyH - 0.75 - i * 0.62, a.z)
      g.add(band)
      if (i < 3) this.r17Bands.push(m)
    }
    const wire = (x: number, z: number, y0: number, y1: number): void => {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, y1 - y0, 12), lead)
      w.position.set(x, o.surfaceY + (y0 + y1) / 2, z)
      g.add(w)
    }
    wire(a.x, a.z, -1.2, bodyBottom)
    wire(b.x, b.z, -1.2, top)
    const span = Math.hypot(b.x - a.x, b.z - a.z)
    const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, span, 12), lead)
    bridge.position.set((a.x + b.x) / 2, o.surfaceY + top, (a.z + b.z) / 2)
    bridge.rotation.z = Math.PI / 2
    bridge.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x)
    g.add(bridge)
    wire(a.x, a.z, bodyBottom + bodyH, top)
    g.traverse((m) => {
      if ((m as THREE.Mesh).isMesh) m.castShadow = true
    })
    this.r17Label.obj.position.set((a.x + b.x) / 2, o.surfaceY + top + 1.2, (a.z + b.z) / 2)
    g.add(this.r17Label.obj)
    g.visible = false
    this.group.add(g)
    return g
  }

  setParams(p: BoardParams): void {
    this.c4Ideal = p.c4Mode === 'ideal'
    const c4 = this.parts.get('C4')
    if (c4) {
      for (const m of c4.materials) {
        m.transparent = this.c4Ideal
        m.opacity = this.c4Ideal ? 0.18 : 1
        m.depthWrite = !this.c4Ideal
      }
    }
    if (this.c4Bypass) this.c4Bypass.visible = this.c4Ideal
    // the 1M option replaces R3, the others sit in parallel with it
    const r3 = this.parts.get('R3')
    if (r3) {
      const gone = p.gainOption === 'r17_1m'
      for (const m of r3.materials) {
        m.transparent = gone
        m.opacity = gone ? 0.12 : 1
        m.depthWrite = !gone
      }
    }
    const option = p.gainOption === 'default' ? null : R17_BANDS[p.gainOption]
    this.r17.visible = option !== null
    if (option) {
      option.bands.forEach((digit, i) => this.r17Bands[i]?.color.setHex(BAND_COLORS[digit]))
      this.r17Label.el.textContent = option.label
    }
  }

  setLabelsVisible(on: boolean): void {
    this.labelsOn = on
    for (const o of this.labelObjects) o.visible = on
  }

  get labelsVisible(): boolean {
    return this.labelsOn
  }

  update(dt: number, live: LiveLevels): void {
    this.time += dt
    const u = this.material.uniforms
    u.uTime.value = this.time
    const level = u.uLevel.value as Float32Array
    const speed = u.uSpeed.value as Float32Array
    NET_ROLES.forEach((role, i) => {
      level[i] = live.level[role]
      speed[i] = 0.5 + 2.2 * live.level[role]
    })

    // sound arriving at the capsule: rings close in on the felt as they fade in
    const sound = live.level.mic
    for (let i = 0; i < RINGS; i++) {
      const ring = this.rings[i]
      this.ringPhase[i] = (this.ringPhase[i] + dt * (0.45 + 0.9 * sound)) % 1
      const ph = this.ringPhase[i]
      const r = 10 - 5.6 * ph
      ring.visible = sound > 0.02
      ring.scale.setScalar(r)
      ring.position.set(this.micCenter.x, this.micCenter.y + 3.2 - 3 * ph, this.micCenter.z)
      ring.material.opacity = 0.32 * sound * Math.sin(Math.PI * ph)
    }

    if (this.c4Bypass) this.c4Bypass.material.color.set(BOARD.n6).multiplyScalar(0.4 + 1.6 * live.level.v6)

    this.labelTimer -= dt
    if (this.labelsOn && this.labelTimer <= 0) {
      this.labelTimer = 0.1
      for (const l of this.labels) {
        const text = l.render(live)
        if (l.el.textContent !== text) l.el.textContent = text
      }
    }
  }
}

function volts(v: number): string {
  const opts = (d: number): Intl.NumberFormatOptions => ({ minimumFractionDigits: d, maximumFractionDigits: d })
  return Math.abs(v) < 1 ? `${(v * 1e3).toLocaleString('pt-BR', opts(0))} mV` : `${v.toLocaleString('pt-BR', opts(2))} V`
}
