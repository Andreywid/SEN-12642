import type { FrameMessage, ProbeMessage } from '../audio/messages.ts'
import type { BoardParams } from '../model/params.ts'
import { c4Burst } from './c4-burst.ts'
import { clap } from './clap.ts'
import { gainRamp } from './gain-ramp.ts'
import { hysteresis } from './hysteresis.ts'
import { ripple } from './ripple.ts'
import { STOCK, tone, view } from './shared.ts'
import type { RunningScene, SceneContext, SceneHost, SceneOptions } from './types.ts'

const BUILDERS: Record<number, (ctx: SceneContext, options: SceneOptions) => RunningScene> = {
  1: clap,
  2: gainRamp,
  3: ripple,
  4: c4Burst,
  5: hysteresis,
}

// 0 is free mode, 1 to 5 are experiments on the board, 6 is the validation view
export class Scenes {
  private readonly host: SceneHost
  private timers: number[] = []
  private token = 0
  private active: RunningScene | null = null
  private startedAt = 0
  private lastRender = 0
  private firstFrameT = Number.NaN
  private lastToneT0 = Number.NaN
  private lastEpoch = 0
  private minEpoch = 0
  private readonly boardReading = { value: null as ProbeMessage | null }
  current = 0
  // scene 4 running with an ideal C4
  c4Ideal = false

  constructor(host: SceneHost) {
    this.host = host
  }

  // false for frames produced before the running scene reset the board
  accepts(f: FrameMessage): boolean {
    return f.epoch >= this.minEpoch
  }

  // a new worklet counts resets from zero
  forgetEpoch(): void {
    this.lastEpoch = 0
    this.minEpoch = 0
  }

  onFrame(f: FrameMessage, p: BoardParams): void {
    const scene = this.active
    this.lastEpoch = f.epoch
    if (!scene || !this.accepts(f)) {
      this.lastToneT0 = f.toneT0
      return
    }
    if (Number.isNaN(this.firstFrameT)) this.firstFrameT = f.t0
    scene.onFrame(f, p)
    this.lastToneT0 = f.toneT0
    const now = performance.now()
    if (scene.duration !== null && f.t0 + f.samples / f.fs - this.firstFrameT >= scene.duration) {
      scene.finish?.()
      scene.view.done = true
      this.host.freeze(scene.freeze)
      this.render(scene)
      this.stop()
    } else if (now - this.lastRender > 100) {
      this.lastRender = now
      this.render(scene)
    }
  }

  onProbe(m: ProbeMessage): void {
    this.active?.onProbe?.(m)
  }

  // playing the current scene again restarts it
  async play(n: number, options: SceneOptions = {}): Promise<void> {
    this.stop()
    const token = ++this.token
    const previous = this.current
    this.current = n
    this.c4Ideal = n === 4 && options.c4Ideal === true
    const h = this.host
    h.clearScopes()
    h.showN6(null)
    if (n === 0 || n === 6) {
      this.leave(previous, n)
      return
    }
    h.closeValidation()
    await h.ensureAudio()
    if (token !== this.token) return
    const build = BUILDERS[n]
    if (!build) return
    // the scene sets parameters and source first, then the board restarts from rest with them
    const scene = build(this.context(token), options)
    this.minEpoch = this.lastEpoch + 1
    h.resetBoard(scene.probe)
    scene.start?.()
    this.active = scene
    this.firstFrameT = Number.NaN
    this.startedAt = performance.now()
    scene.view.elapsed = 0
    h.render(scene.view)
  }

  private leave(previous: number, n: number): void {
    const h = this.host
    if (previous >= 1 && previous <= 5) {
      h.change({ params: STOCK, tone: tone({}), view: view({}) })
      h.release()
    }
    h.render(null)
    if (n === 6) {
      h.openValidation('burst_1k_1p0')
    } else {
      h.closeValidation()
      h.freeCamera()
    }
  }

  private context(token: number): SceneContext {
    return {
      host: this.host,
      replay: (n, options) => void this.play(n, options).catch(console.error),
      schedule: (steps) => {
        for (const [at, run] of steps) {
          this.timers.push(
            window.setTimeout(() => {
              if (token === this.token) run()
            }, at),
          )
        }
      },
      staleTone: this.lastToneT0,
      boardReading: this.boardReading,
    }
  }

  private stop(): void {
    for (const t of this.timers) clearTimeout(t)
    this.timers = []
    this.active = null
  }

  private render(scene: RunningScene): void {
    scene.view.elapsed = (performance.now() - this.startedAt) / 1000
    this.host.render(scene.view)
  }
}
