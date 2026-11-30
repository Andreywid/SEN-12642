import type { FrameMessage, ProbeMessage, ProbeRequest, ToneParams } from '../audio/messages.ts'
import type { BoardParams } from '../model/params.ts'
import type { PoseName } from '../three/camera.ts'
import type { ControlPatch } from '../ui/controls/types.ts'

export type MetricState = 'live' | 'wait' | 'ok' | 'off'

export interface Metric {
  label: string
  value: string
  detail?: string
  expected?: string
  state: MetricState
}

export interface SceneStep {
  label: string
  seconds: number
}

export interface SceneAction {
  label: string
  active: boolean
  run: () => void
}

export interface SceneView {
  n: number
  title: string
  color: string
  who: string
  // LaTeX, one display equation each, in the notation of the slides
  formulas: string[]
  steps: SceneStep[]
  elapsed: number
  metrics: Metric[]
  actions: SceneAction[]
  done: boolean
}

export type ScopeName = 'audio' | 'env' | 'gate'
export type SceneSource = { kind: 'mic' } | { kind: 'preset'; id: string; loop: boolean } | { kind: 'tone'; tone: ToneParams }

// what a scene may do to the application
export interface SceneHost {
  ensureAudio(): Promise<void>
  // every scene starts from rest, like the ngspice runs
  resetBoard(probe?: ProbeRequest): void
  useSource(source: SceneSource): Promise<void>
  change(patch: ControlPatch): void
  fly(pose: PoseName): void
  freeCamera(): void
  mark(scope: ScopeName, t: number, text: string, color: string): void
  clearScopes(): void
  tag(scope: ScopeName, t: number, v: number, text: string, color: string): void
  refLine(scope: ScopeName, value: number, label: string, color: string): void
  // 'scopes' holds the traces only; 'all' also holds the board and silences the source
  freeze(what: 'scopes' | 'all'): void
  release(): void
  // the N$6 plot replaces the GATE scope; null restores it
  showN6(data: ProbeMessage | 'pending' | null): void
  render(view: SceneView | null): void
  openValidation(scenario: string): void
  closeValidation(): void
}

export interface SceneOptions {
  recorded?: boolean
  c4Ideal?: boolean
}

export interface RunningScene {
  view: SceneView
  // what stays frozen at the end, and after how many seconds (null: never ends on its own)
  freeze: 'scopes' | 'all'
  duration: number | null
  onFrame(f: FrameMessage, p: BoardParams): void
  probe?: ProbeRequest
  // runs right after the board restarted from rest
  start?(): void
  onProbe?(m: ProbeMessage): void
  finish?(): void
}

export interface SceneContext {
  host: SceneHost
  // replays the current scene with other options
  replay(n: number, options?: SceneOptions): void
  // timers in ms, cancelled when the scene changes
  schedule(steps: [number, () => void][]): void
  // start time of the tone that was playing before this scene
  staleTone: number
  // last reading of scene 4 with the real C4
  boardReading: { value: ProbeMessage | null }
}
