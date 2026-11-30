import type { AudioEngine } from '../audio/engine.ts'
import { CAPTURE_SAMPLES } from '../audio/messages.ts'
import { setPressed } from '../shared/dom.ts'
import { elements } from './elements.ts'
import { eachScope, type Scopes } from './scopes.ts'

// full-rate capture from the next GATE rising edge
export function setupCapture(engine: AudioEngine, scopes: Scopes): void {
  const button = elements.capture
  let waiting = false

  engine.onCapture((c) => {
    waiting = false
    button.classList.remove('armed')
    setPressed(button, true)
    const columns = { audio: c.audio, env: c.env, gate: c.gate }
    eachScope(scopes, (s) => s.showCapture(c.fs, columns, CAPTURE_SAMPLES))
  })

  button.addEventListener('click', () => {
    if (scopes.audio.inCapture) {
      eachScope(scopes, (s) => s.showLive())
      setPressed(button, false)
      return
    }
    if (waiting) return
    waiting = true
    button.classList.add('armed')
    engine.capture()
  })
}
