import type { Sound } from '../../audio/sounds.ts'
import { boardGroup, displayGroup, supplyGroup } from './board-groups.ts'
import { SourceGroup } from './source-group.ts'
import type { ControlContext, ControlHandlers, ControlPatch, ControlState } from './types.ts'

// the settings dock and the state it edits
export class Controls {
  private state: ControlState
  private readonly handlers: ControlHandlers
  private readonly refreshers: (() => void)[] = []
  private readonly source: SourceGroup

  constructor(root: HTMLElement, initial: ControlState, handlers: ControlHandlers) {
    this.state = initial
    this.handlers = handlers
    root.replaceChildren()
    const context: ControlContext = {
      state: () => this.state,
      change: (patch) => this.change(patch),
      pickFile: () => handlers.onPickFile(),
      onRefresh: (refresh) => this.refreshers.push(refresh),
    }
    this.source = new SourceGroup(root, context)
    boardGroup(root, context)
    supplyGroup(root, context)
    displayGroup(root, context)
    this.refresh()
  }

  get current(): ControlState {
    return this.state
  }

  setSounds(list: Sound[]): void {
    this.source.setSounds(list)
    this.refresh()
  }

  setInputLevel(dbfs: number): void {
    this.source.setInputLevel(dbfs)
  }

  // same path as a user change: widgets update and handlers fire
  change(patch: ControlPatch): void {
    const next: ControlState = {
      params: patch.params ? { ...this.state.params, ...patch.params } : this.state.params,
      tone: patch.tone ? { ...this.state.tone, ...patch.tone } : this.state.tone,
      view: patch.view ? { ...this.state.view, ...patch.view } : this.state.view,
      source: patch.source ? { ...this.state.source, ...patch.source } : this.state.source,
      monitor: patch.monitor ?? this.state.monitor,
    }
    this.state = next
    this.refresh()
    if (patch.params) this.handlers.onParams(next.params)
    // a source change already starts with the current tone
    if (patch.tone && !patch.source) this.handlers.onTone(next.tone)
    if (patch.view) this.handlers.onView(next.view)
    if (patch.source) this.handlers.onSource(next.source)
    if (patch.monitor) this.handlers.onMonitor(next.monitor)
  }

  private refresh(): void {
    for (const r of this.refreshers) r()
  }
}
