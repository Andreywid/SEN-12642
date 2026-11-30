import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js'
import type { FrameMessage } from '../../audio/messages.ts'
import type { BoardParams } from '../../model/params.ts'
import { POSE_STAGE, type CircuitStage } from '../../shared/circuit.ts'
import { boundsOf, loadBoard, type BoardData, type Bounds } from '../board-data.ts'
import { CameraRig, framePose, type Pose, type PoseName } from '../camera.ts'
import { LiveLevels } from '../live.ts'
import { PART_INFO, STAGE_PARTS, buildPart, type BuiltPart, type LedHandles, type ToScene } from '../parts.ts'
import { SignalLayer } from '../signal-layer.ts'
import { addCopper } from './copper.ts'
import { BOARD_T, COPPER_T } from './dimensions.ts'
import { addEnvironment } from './environment.ts'
import { LayerStack } from './layers.ts'
import { POSE_PARTS } from './poses.ts'
import { addSubstrate } from './substrate.ts'

export type Quality = 'high' | 'low'

// brightness of the parts outside the highlighted stage
const DIM = 0.3

export interface PickInfo {
  name: string
  value: string
  role: string
}

export class Board3D {
  readonly renderer: THREE.WebGLRenderer
  readonly live = new LiveLevels()
  private readonly scene = new THREE.Scene()
  private readonly camera: THREE.PerspectiveCamera
  private readonly controls: OrbitControls
  private readonly rig: CameraRig
  private readonly composer: EffectComposer
  private readonly bloom: UnrealBloomPass
  private readonly labels: CSS2DRenderer
  private readonly container: HTMLElement
  private readonly bounds: Bounds
  private readonly parts = new Map<string, BuiltPart>()
  private readonly pickable: THREE.Object3D[] = []
  private readonly raycaster = new THREE.Raycaster()
  private readonly pointer = new THREE.Vector2()
  private readonly ledLight: THREE.PointLight
  private readonly keyLight: THREE.DirectionalLight
  private readonly stack: LayerStack
  private readonly signals: SignalLayer
  private led: LedHandles | null = null
  private quality: Quality = 'high'
  private raf = 0
  private running = false
  private lastTime = 0
  private fpsValue = 60
  private downAt: { x: number; y: number } | null = null
  private insetLeft = 0
  onPick: ((info: PickInfo | null) => void) | null = null

  static async create(container: HTMLElement, url: string): Promise<Board3D> {
    return new Board3D(container, await loadBoard(url))
  }

  private constructor(container: HTMLElement, board: BoardData) {
    this.container = container
    this.bounds = boundsOf(board)

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.domElement.className = 'board3d-canvas'
    container.appendChild(renderer.domElement)
    this.renderer = renderer

    this.labels = new CSS2DRenderer()
    this.labels.domElement.className = 'board3d-labels'
    container.appendChild(this.labels.domElement)

    this.stack = new LayerStack(this.scene)

    this.camera = new THREE.PerspectiveCamera(32, 1, 1, 1200)
    this.camera.position.set(-9, 41, 46)
    this.controls = new OrbitControls(this.camera, renderer.domElement)
    this.controls.target.set(0, BOARD_T / 2, 0)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.minDistance = 18
    this.controls.maxDistance = 220
    this.controls.maxPolarAngle = Math.PI / 2 - 0.06
    this.controls.screenSpacePanning = true
    this.controls.update()
    this.rig = new CameraRig(this.camera, this.controls)

    this.keyLight = addEnvironment(this.scene, renderer)
    const layers = this.stack.groups
    this.stack.setCopperSheets(addSubstrate(board, this.bounds, layers, renderer.capabilities.getMaxAnisotropy()))
    addCopper(board, this.bounds, this.toScene, layers)
    this.addParts(board)
    this.signals = new SignalLayer({ board, parts: this.parts, toScene: this.toScene, surfaceY: BOARD_T + COPPER_T })
    layers.copperTop.add(this.signals.group)
    this.stack.addLabels(this.bounds)

    this.ledLight = new THREE.PointLight(0xff3018, 0, 40, 2)
    if (this.led) this.ledLight.position.copy(this.led.position).add(new THREE.Vector3(0, 1.2, 0))
    layers.parts.add(this.ledLight)

    this.composer = new EffectComposer(renderer)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    // only the LED die and the pulses are bright enough to bloom
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.4, 2.0)
    this.composer.addPass(this.bloom)
    this.composer.addPass(new OutputPass())

    new ResizeObserver(() => this.resize()).observe(container)
    this.resize()
    renderer.domElement.addEventListener('pointerdown', (e) => {
      this.downAt = { x: e.clientX, y: e.clientY }
      this.rig.wake()
    })
    renderer.domElement.addEventListener('pointerup', (e) => {
      if (this.downAt && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) < 5) this.pick(e)
      this.downAt = null
    })
    renderer.domElement.addEventListener('wheel', () => this.rig.wake(), { passive: true })
    this.start()
  }

  private toScene: ToScene = (x, y) => ({ x: x - this.bounds.cx, z: -(y - this.bounds.cy) })

  private addParts(board: BoardData): void {
    const surface = BOARD_T + COPPER_T
    for (const part of board.parts) {
      const { built, led } = buildPart(part, this.toScene, surface, BOARD_T)
      this.parts.set(part.name, built)
      this.stack.groups.parts.add(built.group)
      built.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) this.pickable.push(o)
      })
      if (led) this.led = led
    }
  }

  // live data from the audio worklet
  ingest(frame: FrameMessage, params: BoardParams): void {
    this.live.ingest(frame, params)
  }

  setParams(p: BoardParams): void {
    this.signals.setParams(p)
  }

  setLabelsVisible(on: boolean): void {
    this.signals.setLabelsVisible(on)
  }

  get labelsVisible(): boolean {
    return this.signals.labelsVisible
  }

  highlightStage(stage: CircuitStage | null): void {
    const focus = stage ? new Set(STAGE_PARTS[stage]) : null
    for (const [name, built] of this.parts) {
      const k = !focus || focus.has(name) ? 1 : DIM
      built.materials.forEach((m, i) => m.color.copy(built.baseColors[i]).multiplyScalar(k))
    }
  }

  pose(name: PoseName): Pose {
    if (name === 'overview') {
      const box = new THREE.Box3().setFromObject(this.stack.groups.parts)
      box.expandByPoint(new THREE.Vector3(-this.bounds.width / 2, 0, -this.bounds.height / 2))
      box.expandByPoint(new THREE.Vector3(this.bounds.width / 2, BOARD_T, this.bounds.height / 2))
        // the bounding sphere of a flat board is generous
      return framePose(box, this.camera, this.insetLeft > 0 ? 0.94 : 0.8, undefined, undefined, this.freeAspect())
    }
    const box = new THREE.Box3()
    for (const n of POSE_PARTS[name]) {
      const g = this.parts.get(n)?.group
      if (g) box.expandByObject(g)
    }
      // empty footprints such as R17 have no geometry
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(10, 2, 10))
    return framePose(box, this.camera, name === 'mic' ? 1.7 : 1.2, undefined, undefined, this.freeAspect())
  }

  // stages light their parts and dim the rest
  flyTo(name: PoseName, ms = 1200): void {
    this.rig.flyTo(this.pose(name), ms)
    this.highlightStage(POSE_STAGE[name] ?? null)
  }

  setAttract(allowed: boolean): void {
    this.rig.attractAllowed = allowed
    if (!allowed) this.rig.wake()
  }

  // apart, the stack is seen from the front so every layer and label fits
  setExploded(on: boolean): void {
    this.stack.setExploded(on)
    if (!on) {
      this.rig.flyTo(this.pose('overview'), 900)
      return
    }
    const direction = new THREE.Vector3(-0.12, 0.42, 1).normalize()
    this.rig.flyTo(framePose(this.stack.box(this.bounds), this.camera, 1.0, direction), 900)
    this.highlightStage(null)
  }

  get exploded(): boolean {
    return this.stack.exploded
  }

  setQuality(q: Quality): void {
    this.quality = q
    this.keyLight.castShadow = q === 'high'
    this.renderer.setPixelRatio(q === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1)
    this.resize()
  }

  get currentQuality(): Quality {
    return this.quality
  }

  // aspect of the area the scene card leaves visible
  private freeAspect(): number {
    const w = Math.max(1, this.container.clientWidth - this.insetLeft)
    return w / Math.max(1, this.container.clientHeight)
  }

  // a panel covers the left side: the projection shifts to centre the board in the rest
  setInsetLeft(px: number): void {
    this.insetLeft = px
    this.resize()
  }

  get fps(): number {
    return this.fpsValue
  }

  private pick(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hit = this.raycaster.intersectObjects(this.pickable, false)[0]
    const name = hit?.object.userData.part as string | undefined
    const built = name ? this.parts.get(name) : undefined
    this.onPick?.(built ? { name: built.part.name, value: built.part.value, role: PART_INFO[built.part.name] ?? '' } : null)
  }

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth)
    const h = Math.max(1, this.container.clientHeight)
    this.renderer.setSize(w, h, false)
    this.composer.setPixelRatio(this.renderer.getPixelRatio())
    this.composer.setSize(w, h)
    this.labels.setSize(w, h)
    this.camera.aspect = w / h
    if (this.insetLeft > 0) this.camera.setViewOffset(w, h, -this.insetLeft / 2, 0, w, h)
    else this.camera.clearViewOffset()
    this.camera.updateProjectionMatrix()
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.lastTime = performance.now()
    const loop = (now: number): void => {
      if (!this.running) return
      const dt = Math.min((now - this.lastTime) / 1000, 0.1)
      this.lastTime = now
      if (dt > 0) this.fpsValue += (1 / dt - this.fpsValue) * 0.05
      this.animate(dt, now)
      this.raf = requestAnimationFrame(loop)
    }
    this.raf = requestAnimationFrame(loop)
  }

  stop(): void {
    this.running = false
    cancelAnimationFrame(this.raf)
  }

  private animate(dt: number, now: number): void {
    this.live.step(dt)
    this.signals.update(dt, this.live)

    const gate = this.live.level.gate
    if (this.led) {
      this.led.die.emissiveIntensity = 12 * gate
      this.led.lens.emissiveIntensity = 2.6 * gate
    }
    this.ledLight.intensity = 70 * gate

    this.stack.update(dt)

    this.rig.update(now)
    if (!this.rig.flying) this.controls.update()
    if (this.quality === 'high') this.composer.render(dt)
    else this.renderer.render(this.scene, this.camera)
    this.labels.render(this.scene, this.camera)
  }
}
