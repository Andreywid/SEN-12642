import type { AudioEngine } from '../audio/engine.ts'
import { SILENT_TONE } from '../audio/messages.ts'
import type { SceneCard } from '../scenes/card.ts'
import type { SceneHost } from '../scenes/types.ts'
import type { Controls } from '../ui/controls/controls.ts'
import type { N6Plot } from '../ui/n6-plot.ts'
import type { AudioSession } from './audio-session.ts'
import { elements } from './elements.ts'
import type { Layout } from './layout.ts'
import type { LiveView } from './live-view.ts'
import type { SceneNav } from './scene-nav.ts'
import { eachScope, type Scopes } from './scopes.ts'
import type { Stage } from './stage.ts'
import type { ValidationRoute } from './validation-route.ts'

export interface HostDependencies {
  engine: AudioEngine
  session: AudioSession
  controls: Controls
  scopes: Scopes
  stage: Stage
  live: LiveView
  layout: Layout
  card: SceneCard
  nav: SceneNav
  n6: N6Plot
  route: ValidationRoute
  currentScene(): number
}

// connects the scenes to the application
export function createSceneHost(d: HostDependencies): SceneHost {
  return {
    ensureAudio: () => d.session.boot(),
    resetBoard(probe) {
      // mic and recordings connect later: keep the previous sound off the board meanwhile
      if (d.controls.current.source.kind !== 'tone') d.engine.useTone(SILENT_TONE)
      d.engine.reset(probe)
    },
    async useSource(source) {
      if (source.kind === 'tone') d.controls.change({ tone: source.tone, source: { kind: 'tone' } })
      else if (source.kind === 'preset') d.session.playRecording(source.id, source.loop)
      else d.controls.change({ source: { kind: 'mic' } })
      await d.session.connected
    },
    change: (patch) => d.controls.change(patch),
    fly: (pose) => d.stage.fly(pose),
    freeCamera: () => d.stage.freeCamera(),
    mark: (scope, t, text, color) => d.scopes[scope].mark(t, text, color),
    tag: (scope, t, v, text, color) => d.scopes[scope].tag(t, v, text, color),
    refLine: (scope, value, label, color) => d.scopes[scope].setExtraRefs([{ value, label, color }]),
    clearScopes() {
      d.live.frozen = false
      eachScope(d.scopes, (s) => {
        s.setFrozen(false)
        s.clear()
      })
    },
    freeze(what) {
      eachScope(d.scopes, (s) => s.setFrozen(true))
      if (what !== 'all') return
      d.live.frozen = true
      d.engine.useTone(SILENT_TONE)
    },
    release: () => d.session.reconnect(),
    showN6(data) {
      elements.gateCard.hidden = data !== null
      elements.n6Card.hidden = data === null
      d.n6.set(data)
    },
    render(view) {
      if (view && !d.card.visible) d.layout.foldDock()
      if (!view && d.card.visible) d.layout.restoreDock()
      d.card.show(view)
      d.stage.setCardVisible(view !== null)
      const n = view ? view.n : d.currentScene() === 6 ? 6 : 0
      d.nav.mark(n)
      d.nav.showPill(n)
    },
    openValidation(scenario) {
      d.nav.mark(6)
      d.route.show(scenario)
    },
    closeValidation: () => d.route.close(),
  }
}
