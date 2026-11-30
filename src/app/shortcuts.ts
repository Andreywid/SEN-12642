import type { Scenes } from '../scenes/controller.ts'
import type { Controls } from '../ui/controls/controls.ts'
import type { Layout } from './layout.ts'
import type { Stage } from './stage.ts'
import type { ValidationRoute } from './validation-route.ts'

export interface ShortcutTargets {
  scenes: Scenes
  controls: Controls
  stage: Stage
  layout: Layout
  route: ValidationRoute
  report(err: unknown): void
}

// keys for the person at the notebook, listed in the README
export function setupShortcuts({ scenes, controls, stage, layout, route, report }: ShortcutTargets): void {
  const play = (n: number, options = {}): void => void scenes.play(n, options).catch(report)
  const actions: Record<string, () => void> = {
    d: () => stage.toggleMode(),
    f: () => layout.toggleFullStage(),
    q: () => stage.toggleQuality(),
    l: () => stage.toggleLabels(),
    e: () => stage.toggleExploded(),
    p: () => stage.toggleFps(),
    t: () => route.toggleLean(),
    // C4 switch: in scene 4 it replays the burst in the other position
    c() {
      if (scenes.current === 4) play(4, { c4Ideal: !scenes.c4Ideal })
      else if (scenes.current === 0) controls.change({ params: { c4Mode: controls.current.params.c4Mode === 'real' ? 'ideal' : 'real' } })
    },
    g() {
      if (scenes.current === 1) play(1, { recorded: true })
    },
  }
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
    if (/^[0-6]$/.test(e.key)) play(Number(e.key))
    else actions[e.key.toLowerCase()]?.()
  })
}
