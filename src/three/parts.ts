import type { CircuitStage } from '../shared/circuit.ts'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Pad, Part } from './board-data.ts'


export const STAGE_PARTS: Record<CircuitStage, readonly string[]> = {
  pre: ['MIC1', 'R1', 'C2', 'R2', 'R3', 'R17', 'R5', 'R6', 'R19', 'C3', 'IC1'],
  rectifier: ['C4', 'R4', 'D1', 'D2', 'R7', 'R8', 'C1', 'R9', 'IC1'],
  follower: ['R10', 'R18', 'IC1'],
  comparator: ['R11', 'R12', 'R13', 'R14', 'R15', 'R16', 'D3', 'SJ1', 'IC1'],
}

export const PART_INFO: Record<string, string> = {
  MIC1: 'Cápsula de eletreto, −44 dB re 1 V/Pa; o JFET interno é uma fonte de corrente',
  R1: 'Polariza o JFET da cápsula a partir de VCC; soma-se a R2 no ganho',
  C2: 'Acopla a cápsula ao pré e corta DC: polo de 5 Hz com R1 + R2',
  R2: 'Entrada do inversor IC1G1',
  R3: 'Realimentação do pré: ganho R3/(R1 + R2) = 31,25',
  R17: 'GAIN: posição vazia. Em paralelo com R3 reduz o ganho (47k: 9,99); para ganho maior, R3 sai e R17 entra no lugar (1M: 312,5)',
  R5: 'Divisor R5/R6: põe VCC/2 = 2,5 V na entrada + de IC1G1',
  R6: 'Divisor R5/R6: põe VCC/2 = 2,5 V na entrada + de IC1G1',
  R19: 'Série de 100 Ω na saída AUDIO',
  C3: 'Desacoplamento de VCC, 1 µF',
  IC1: 'LMV324: quatro amp-ops; pré (G1), comparador (G2), retificador (G3) e seguidor (G4)',
  C4: 'Acopla a saída do pré (N$) ao retificador e bloqueia a corrente média: por isso N$6 sobe 0,58 V',
  R4: 'Entrada do retificador de precisão IC1G3',
  R7: 'Realimentação do retificador: −R7/R4 = −2,2 no semiciclo negativo',
  D1: 'RB751 (Schottky): caminho do semiciclo positivo, em paralelo com R7',
  D2: 'RB751 (Schottky): fecha o laço de IC1G3 no semiciclo negativo',
  R8: 'Carrega C1: subida de 1 ms (R8 · C1)',
  C1: 'Capacitor do envelope, 10 µF',
  R9: 'Descarrega C1: descida de 100 ms (R9 · C1)',
  R10: 'Realimentação do seguidor IC1G4 (ganho 1)',
  R18: 'Série de 100 Ω na saída ENVELOPE',
  R11: 'Divisor da referência do comparador: 160 mV com R12',
  R12: 'Divisor da referência do comparador: 160 mV com R11',
  R13: 'Histerese com R14: liga em 161,3 mV, desliga em 111,8 mV',
  R14: 'Histerese com R13: realimenta a saída do comparador',
  R15: 'Série de 100 Ω na saída GATE',
  R16: 'Limita a corrente do LED D3',
  D3: 'LED vermelho: acende com o GATE',
  SJ1: 'Jumper de solda: abra para desligar o LED',
  JP1: 'Conector: GND, VCC, GATE, ENVELOPE e AUDIO',
  FID3: 'Fiducial para a montagem automática',
  FID4: 'Fiducial para a montagem automática',
}

export interface BuiltPart {
  part: Part
  group: THREE.Group
  materials: THREE.MeshStandardMaterial[]
  baseColors: THREE.Color[]
}

export interface LedHandles {
  die: THREE.MeshStandardMaterial
  lens: THREE.MeshPhysicalMaterial
  position: THREE.Vector3
}

// Eagle millimetres to the scene: x right, y up becomes -z, board centred on the origin
export type ToScene = (x: number, y: number) => { x: number; z: number }

const MATERIALS = {
  black: () => new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.55 }),
  ceramic: () => new THREE.MeshStandardMaterial({ color: 0x957651, roughness: 0.66 }),
  tin: () => new THREE.MeshStandardMaterial({ color: 0xd4d7da, metalness: 1, roughness: 0.3 }),
  gold: () => new THREE.MeshStandardMaterial({ color: 0xe2b65e, metalness: 1, roughness: 0.28 }),
  plastic: () => new THREE.MeshStandardMaterial({ color: 0x101010, roughness: 0.72 }),
  can: () => new THREE.MeshStandardMaterial({ color: 0xbfc3c8, metalness: 1, roughness: 0.26 }),
  felt: () => new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 1 }),
  stripe: () => new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.5 }),
  ledBase: () => new THREE.MeshStandardMaterial({ color: 0xe9e5da, roughness: 0.5 }),
}

interface Builder {
  group: THREE.Group
  materials: THREE.MeshStandardMaterial[]
  add(geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[], x: number, y: number, z: number): THREE.Mesh
}

function builder(name: string): Builder {
  const group = new THREE.Group()
  group.name = name
  const materials: THREE.MeshStandardMaterial[] = []
  return {
    group,
    materials,
    add(geometry, material, x, y, z) {
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(x, y, z)
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData.part = name
      for (const m of Array.isArray(material) ? material : [material]) if (!materials.includes(m)) materials.push(m)
      group.add(mesh)
      return mesh
    },
  }
}

// many small identical pieces (IC leads, header pins) become one mesh: one draw call each
function mergedAt(geometry: THREE.BufferGeometry, positions: [number, number, number][]): THREE.BufferGeometry {
  const copies = positions.map(([x, y, z]) => geometry.clone().translate(x, y, z))
  const merged = mergeGeometries(copies, false)
  for (const c of copies) c.dispose()
  geometry.dispose()
  return merged
}

// two-terminal parts are laid along the line between their pads
function placeBetweenPads(group: THREE.Group, a: Pad, b: Pad, toScene: ToScene, surfaceY: number): void {
  const pa = toScene(a.x, a.y)
  const pb = toScene(b.x, b.y)
  group.position.set((pa.x + pb.x) / 2, surfaceY, (pa.z + pb.z) / 2)
  group.rotation.y = Math.atan2(-(pb.z - pa.z), pb.x - pa.x)
}

interface ChipSpec {
  length: number
  width: number
  height: number
  termination: number
  body: () => THREE.MeshStandardMaterial
}

const CHIPS: Record<string, ChipSpec> = {
  '0603-RES': { length: 1.6, width: 0.8, height: 0.45, termination: 0.3, body: MATERIALS.black },
  '0603-CAP': { length: 1.6, width: 0.8, height: 0.8, termination: 0.3, body: MATERIALS.ceramic },
  '1206': { length: 3.2, width: 1.6, height: 1.1, termination: 0.5, body: MATERIALS.ceramic },
}

function chip(b: Builder, spec: ChipSpec): void {
  const bodyLen = spec.length - 2 * spec.termination
  b.add(new RoundedBoxGeometry(bodyLen, spec.height, spec.width, 2, 0.04), spec.body(), 0, spec.height / 2, 0)
  const tin = MATERIALS.tin()
  const term = new RoundedBoxGeometry(spec.termination, spec.height + 0.02, spec.width + 0.02, 2, 0.05)
  b.add(term, tin, -(spec.length - spec.termination) / 2, spec.height / 2, 0)
  b.add(term, tin, (spec.length - spec.termination) / 2, spec.height / 2, 0)
}

function diode(b: Builder, cathodeAtEnd: number): void {
  b.add(new RoundedBoxGeometry(1.2, 0.6, 0.8, 2, 0.06), MATERIALS.black(), 0, 0.3, 0)
  b.add(new THREE.BoxGeometry(0.18, 0.02, 0.8), MATERIALS.stripe(), cathodeAtEnd * 0.38, 0.605, 0)
  const tin = MATERIALS.tin()
  const tab = new THREE.BoxGeometry(0.3, 0.12, 0.32)
  b.add(tab, tin, -0.72, 0.06, 0)
  b.add(tab, tin, 0.72, 0.06, 0)
}

function led(b: Builder): LedHandles {
  b.add(new THREE.BoxGeometry(1.0, 0.25, 0.8), MATERIALS.ledBase(), 0, 0.125, 0)
  const tin = MATERIALS.tin()
  const term = new THREE.BoxGeometry(0.3, 0.27, 0.82)
  b.add(term, tin, -0.65, 0.135, 0)
  b.add(term, tin, 0.65, 0.135, 0)
  const die = new THREE.MeshStandardMaterial({ color: 0x3a0a08, emissive: 0xff2a14, emissiveIntensity: 0, roughness: 0.4 })
  b.add(new THREE.BoxGeometry(0.28, 0.12, 0.28), die, 0, 0.31, 0)
  const lens = new THREE.MeshPhysicalMaterial({
    color: 0xffe4e0,
    roughness: 0.08,
    transmission: 0.82,
    thickness: 0.35,
    ior: 1.5,
    transparent: true,
    emissive: 0xff2a14,
    emissiveIntensity: 0,
  })
  const lensMesh = b.add(new RoundedBoxGeometry(1.6, 0.35, 0.8, 2, 0.06), lens, 0, 0.425, 0)
  lensMesh.castShadow = false
  return { die, lens, position: new THREE.Vector3() }
}

function solderBlob(b: Builder): void {
  const blob = b.add(new THREE.SphereGeometry(0.5, 24, 12), MATERIALS.tin(), 0, 0.05, 0)
  blob.scale.set(1.45, 0.42, 1.25)
}

function markingTexture(lines: string[]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 232
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#141414'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#8a8a8a'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '600 64px system-ui, sans-serif'
    ctx.fillText(lines[0] ?? '', 256, 92)
    ctx.font = '500 40px system-ui, sans-serif'
    ctx.fillText(lines[1] ?? '', 256, 162)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function soic(b: Builder, part: Part, toScene: ToScene, surfaceY: number): void {
  const pads = part.pads
  const cx = pads.reduce((s, p) => s + p.x, 0) / pads.length
  const cy = pads.reduce((s, p) => s + p.y, 0) / pads.length
  const c = toScene(cx, cy)
  const angle = (part.rot * Math.PI) / 180
  b.group.position.set(c.x, surfaceY, c.z)
  b.group.rotation.y = angle

  const length = 8.65
  const width = 3.9
  const height = 1.5
  const standoff = 0.15
  const black = MATERIALS.black()
  const top = new THREE.MeshStandardMaterial({ color: 0xffffff, map: markingTexture([part.value, 'TI']), roughness: 0.6 })
  b.materials.push(top)
  // RoundedBoxGeometry keeps BoxGeometry's face groups: +y is index 2
  b.add(new RoundedBoxGeometry(length, height, width, 2, 0.12), [black, black, top, black, black, black], 0, standoff + height / 2, 0)

  const cos = Math.cos(-angle)
  const sin = Math.sin(-angle)
  const feet: [number, number, number][] = []
  const legs: [number, number, number][] = []
  for (const pad of pads) {
    // pad in the package frame (x along the body, y across)
    const dx = pad.x - cx
    const dy = pad.y - cy
    const lx = dx * cos - dy * sin
    const side = Math.sign(dx * sin + dy * cos)
    feet.push([lx, 0.09, -side * (width / 2 + 0.62)])
    legs.push([lx, 0.4, -side * (width / 2 + 0.12)])
  }
  // gull-wing leads: a foot on the pad and a leg up into the body
  const leads = mergeGeometries([mergedAt(new THREE.BoxGeometry(0.42, 0.18, 0.95), feet), mergedAt(new THREE.BoxGeometry(0.42, 0.62, 0.2), legs)], false)
  b.add(leads, MATERIALS.tin(), 0, 0, 0)
  const pin1 = pads.find((p) => p.name === '1')
  if (pin1) {
    const lx = (pin1.x - cx) * cos - (pin1.y - cy) * sin
    const ly = (pin1.x - cx) * sin + (pin1.y - cy) * cos
    b.add(new THREE.CylinderGeometry(0.32, 0.32, 0.02, 24), MATERIALS.stripe(), lx + 0.5, standoff + height + 0.005, -Math.sign(ly) * (width / 2 - 0.6))
  }
}

function microphone(b: Builder, part: Part, toScene: ToScene, surfaceY: number): void {
  const c = toScene(part.x, part.y)
  b.group.position.set(c.x, surfaceY, c.z)
  const radius = 9.7 / 2
  const height = 4.5
  b.add(new THREE.CylinderGeometry(radius, radius, height, 72), MATERIALS.can(), 0, height / 2, 0)
  const felt = b.add(new THREE.CircleGeometry(radius - 0.55, 64), MATERIALS.felt(), 0, height + 0.01, 0)
  felt.rotation.x = -Math.PI / 2
  const lip = b.add(new THREE.TorusGeometry(radius - 0.3, 0.28, 12, 72), MATERIALS.can(), 0, height - 0.05, 0)
  lip.rotation.x = Math.PI / 2
}

function header(b: Builder, part: Part, toScene: ToScene, surfaceY: number, boardThickness: number): void {
  const pads = [...part.pads].sort((a, z) => Number(a.name) - Number(z.name))
  const first = pads[0]
  const last = pads[pads.length - 1]
  placeBetweenPads(b.group, first, last, toScene, surfaceY)
  const span = Math.hypot(last.x - first.x, last.y - first.y)
  const pitch = span / (pads.length - 1)
  b.add(new RoundedBoxGeometry(span + pitch, 2.5, 2.5, 2, 0.15), MATERIALS.plastic(), 0, 1.25, 0)
  const below = boardThickness + 3
  const above = 8.5
  const pins = pads.map((_, i): [number, number, number] => [-span / 2 + i * pitch, (above - below) / 2, 0])
  b.add(mergedAt(new THREE.BoxGeometry(0.64, below + above, 0.64), pins), MATERIALS.gold(), 0, 0, 0)
}

export interface PartBuildResult {
  built: BuiltPart
  led: LedHandles | null
}

export function buildPart(part: Part, toScene: ToScene, surfaceY: number, boardThickness: number): PartBuildResult {
  const b = builder(part.name)
  let ledHandles: LedHandles | null = null
  const [p1, p2] = part.pads
  const chipSpec = CHIPS[part.package]
  if (chipSpec && p1 && p2) {
    placeBetweenPads(b.group, p1, p2, toScene, surfaceY)
    chip(b, chipSpec)
  } else if (part.package === 'SOD-523' && p1 && p2) {
    placeBetweenPads(b.group, p1, p2, toScene, surfaceY)
    diode(b, p1.name === 'C' ? -1 : 1)
  } else if (part.package === 'LED-0603' && p1 && p2) {
    placeBetweenPads(b.group, p1, p2, toScene, surfaceY)
    ledHandles = led(b)
  } else if (part.package === 'SJ_2S' && p1 && p2) {
    placeBetweenPads(b.group, p1, p2, toScene, surfaceY)
    solderBlob(b)
  } else if (part.package === 'SO014') {
    soic(b, part, toScene, surfaceY)
  } else if (part.package === 'MIC-9.7MM') {
    microphone(b, part, toScene, surfaceY)
  } else if (part.package === '1X05') {
    header(b, part, toScene, surfaceY, boardThickness)
  } else if (part.package === 'AXIAL-0.1EZ' || part.package === 'FIDUCIAL-1X2') {
    // R17 leaves the factory unpopulated; fiducials are bare copper
  } else {
    console.warn(`[board3d] no model for package ${part.package} (${part.name}), drawing its pad outline`)
    const xs = part.pads.map((p) => p.x)
    const ys = part.pads.map((p) => p.y)
    const c = toScene((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2)
    b.group.position.set(c.x, surfaceY, c.z)
    b.add(new THREE.BoxGeometry(Math.max(...xs) - Math.min(...xs) + 0.5, 0.5, Math.max(...ys) - Math.min(...ys) + 0.5), MATERIALS.stripe(), 0, 0.25, 0)
  }
  if (ledHandles) b.group.getWorldPosition(ledHandles.position)
  return {
    built: { part, group: b.group, materials: b.materials, baseColors: b.materials.map((m) => m.color.clone()) },
    led: ledHandles,
  }
}
