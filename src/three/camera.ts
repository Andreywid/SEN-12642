import * as THREE from 'three'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'

export type PoseName = 'overview' | 'mic' | 'pre' | 'rectifier' | 'follower' | 'comparator' | 'led' | 'vcc'

export interface Pose {
  position: THREE.Vector3
  target: THREE.Vector3
}

// front left and above, like leaning over the bench
const VIEW_DIR = new THREE.Vector3(-0.32, 1, 0.92).normalize()

const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

// minRadius keeps the neighbours of a small part in view
export function framePose(box: THREE.Box3, camera: THREE.PerspectiveCamera, margin = 1.15, dir = VIEW_DIR, minRadius = 9, aspect = camera.aspect): Pose {
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  sphere.radius = Math.max(sphere.radius, minRadius)
  const vFov = (camera.fov * Math.PI) / 180
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect)
  const fit = Math.min(vFov, hFov) / 2
  const distance = (sphere.radius * margin) / Math.sin(fit)
  return {
    target: sphere.center.clone(),
    position: sphere.center.clone().addScaledVector(dir, distance),
  }
}

export class CameraRig {
  private readonly camera: THREE.PerspectiveCamera
  private readonly controls: OrbitControls
  private flight: { from: Pose; to: Pose; start: number; ms: number } | null = null
  private idleSince = performance.now()
  attractAllowed = true
  attractAfterMs = 20000

  constructor(camera: THREE.PerspectiveCamera, controls: OrbitControls) {
    this.camera = camera
    this.controls = controls
    controls.addEventListener('start', () => this.wake())
    controls.autoRotateSpeed = 0.5
  }

  get flying(): boolean {
    return this.flight !== null
  }

  wake(): void {
    this.idleSince = performance.now()
    this.controls.autoRotate = false
  }

  // a new flight replaces the one in progress, starting from where the camera is now
  flyTo(to: Pose, ms = 1200): void {
    this.wake()
    this.flight = {
      from: { position: this.camera.position.clone(), target: this.controls.target.clone() },
      to: { position: to.position.clone(), target: to.target.clone() },
      start: performance.now(),
      ms,
    }
    this.controls.enabled = false
  }

  update(now: number): void {
    const f = this.flight
    if (f) {
      const k = easeInOutCubic(Math.min((now - f.start) / f.ms, 1))
      this.camera.position.lerpVectors(f.from.position, f.to.position, k)
      this.controls.target.lerpVectors(f.from.target, f.to.target, k)
      this.camera.lookAt(this.controls.target)
      if (k >= 1) {
        this.flight = null
        this.controls.enabled = true
        this.idleSince = now
      }
      return
    }
    if (this.attractAllowed && !this.controls.autoRotate && now - this.idleSince > this.attractAfterMs) this.controls.autoRotate = true
    if (!this.attractAllowed) this.controls.autoRotate = false
  }
}
