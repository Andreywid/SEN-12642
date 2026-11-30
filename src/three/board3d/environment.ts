import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

const BENCH_GAP = 4.6

// background, reflections, lights and bench shadow; returns the key light, which casts the shadow
export function addEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer): THREE.DirectionalLight {
  // near white after tone mapping, still under the bloom threshold
  scene.background = new THREE.Color().setScalar(1.85)
  // reflections from a procedural room: no HDR file, works offline
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.5
  pmrem.dispose()

  const key = new THREE.DirectionalLight(0xfff3e6, 1.9)
  key.position.set(-38, 80, 46)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 10, far: 220 })
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.02
  scene.add(key)
  const rim = new THREE.DirectionalLight(0xc8d8ff, 1.1)
  rim.position.set(46, 30, -60)
  scene.add(rim)
  scene.add(new THREE.HemisphereLight(0xc4d2ff, 0x1a1410, 0.3))

  const bench = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.22 }))
  bench.rotation.x = -Math.PI / 2
  bench.position.y = -BENCH_GAP
  bench.receiveShadow = true
  scene.add(bench)
  return key
}
