import type { MonitorWhat, ToneParams } from '../../audio/messages.ts'
import type { BoardParams } from '../../model/params.ts'

export type EnvZoom = 'low' | 'high'
export type SourceKind = 'mic' | 'preset' | 'tone' | 'file'

export interface ViewState {
  window: number
  envZoom: EnvZoom
  showV6: boolean
}

export interface SourceState {
  kind: SourceKind
  preset: string
  fileName: string | null
}

export interface ControlState {
  params: BoardParams
  tone: ToneParams
  view: ViewState
  source: SourceState
  monitor: MonitorWhat
}

export interface ControlHandlers {
  onParams(p: BoardParams): void
  onTone(t: ToneParams): void
  onView(v: ViewState): void
  onSource(s: SourceState): void
  onPickFile(): void
  onMonitor(what: MonitorWhat): void
}

export interface ControlPatch {
  params?: Partial<BoardParams>
  tone?: Partial<ToneParams>
  view?: Partial<ViewState>
  source?: Partial<SourceState>
  monitor?: MonitorWhat
}

// what each group of the dock needs
export interface ControlContext {
  state(): ControlState
  change(patch: ControlPatch): void
  pickFile(): void
  // runs on every state change to keep the widgets in step
  onRefresh(refresh: () => void): void
}
