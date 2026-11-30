import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import '@fontsource/montserrat/latin-600.css'
import '@fontsource/montserrat/latin-700.css'
import 'katex/dist/katex.min.css'
import './styles/index.css'
import { AudioSession } from './app/audio-session.ts'
import { setupCapture } from './app/capture.ts'
import { elements } from './app/elements.ts'
import { Layout } from './app/layout.ts'
import { LiveView } from './app/live-view.ts'
import { createSceneHost } from './app/scene-host.ts'
import { SceneNav } from './app/scene-nav.ts'
import { applyView, createScopes } from './app/scopes.ts'
import { setupShortcuts } from './app/shortcuts.ts'
import { Stage } from './app/stage.ts'
import { ValidationRoute } from './app/validation-route.ts'
import { AudioEngine } from './audio/engine.ts'
import { SILENT_TONE } from './audio/messages.ts'
import { loadSounds } from './audio/sounds.ts'
import { DEFAULT_PARAMS } from './model/params.ts'
import { SceneCard } from './scenes/card.ts'
import { Scenes } from './scenes/controller.ts'
import { Controls } from './ui/controls/controls.ts'
import type { ControlState } from './ui/controls/types.ts'
import { N6Plot } from './ui/n6-plot.ts'

const initial: ControlState = {
  params: { ...DEFAULT_PARAMS },
  tone: { ...SILENT_TONE, levelDbSpl: 85 },
  view: { window: 2, envZoom: 'low', showV6: false },
  source: { kind: 'mic', preset: 'palmas', fileName: null },
  monitor: 'source',
}

const engine = new AudioEngine()
const scopes = createScopes(initial.params, initial.view)
const stage = new Stage()
const session: AudioSession = new AudioSession(engine, () => controls)

const controls: Controls = new Controls(elements.controls, initial, {
  onParams(p) {
    engine.setParams(p)
    stage.setParams(p)
  },
  onTone(tone) {
    if (engine.running && controls.current.source.kind === 'tone') engine.useTone(tone)
  },
  onView: (view) => applyView(scopes, view),
  onSource: (source) => session.sourceChanged(source),
  onPickFile: () => session.pickFile(),
  onMonitor: () => session.applyMonitor(),
})
stage.setParams(initial.params)
elements.chipV6.addEventListener('click', () => controls.change({ view: { showV6: !controls.current.view.showV6 } }))

const live = new LiveView(scopes, controls, stage)
const layout = new Layout(scopes, () => scenes.current === 0)
const nav = new SceneNav((n) => void scenes.play(n).catch(session.report))
const card = new SceneCard(elements.sceneCard, () => void scenes.play(0).catch(session.report))
const route = new ValidationRoute({
  inScene: () => scenes.current === 6,
  onClose: () => void scenes.play(0).catch(session.report),
  onLeft: () => nav.mark(0),
  report: session.report,
})
const scenes: Scenes = new Scenes(
  createSceneHost({
    engine,
    session,
    controls,
    scopes,
    stage,
    live,
    layout,
    card,
    nav,
    n6: new N6Plot(elements.n6Card.querySelector('canvas')!, elements.readoutN6),
    route,
    currentScene: () => scenes.current,
  }),
)

session.onStop = { before: () => scenes.play(0), after: () => scenes.forgetEpoch() }
engine.onFrame((f) => {
  if (!live.frozen && scenes.accepts(f)) live.show(f)
  scenes.onFrame(f, controls.current.params)
})
engine.onProbe((m) => scenes.onProbe(m))
setupCapture(engine, scopes)
setupShortcuts({ scenes, controls, stage, layout, route, report: session.report })

applyView(scopes, initial.view)
session.applyMonitor()
loadSounds()
  .then((list) => controls.setSounds(list))
  .catch(session.report)
route.apply()
stage
  .load3d(() => controls.current.params)
  .catch((err: unknown) => console.error('[board3d]', err))
  .then(() => route.preload())
  .catch((err: unknown) => console.error('[validation]', err))
