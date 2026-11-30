import { setPressed } from '../shared/dom.ts'
import { elements } from './elements.ts'
import { eachScope, type Scopes } from './scopes.ts'

// settings dock and full stage
export class Layout {
  private readonly scopes: Scopes
  // what the person chose; scenes fold the dock only while they run
  private dockWanted = true

  constructor(scopes: Scopes, inFreeMode: () => boolean) {
    this.scopes = scopes
    elements.toggleControls.addEventListener('click', () => {
      const on = elements.layout.classList.contains('no-controls')
      if (inFreeMode()) this.dockWanted = on
      this.showDock(on)
    })
  }

  foldDock(): void {
    this.showDock(false)
  }

  restoreDock(): void {
    this.showDock(this.dockWanted)
  }

  toggleFullStage(): void {
    const on = elements.layout.classList.toggle('fullstage')
    eachScope(this.scopes, (s) => s.setTranslucent(on))
    if (on && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => undefined)
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => undefined)
  }

  private showDock(on: boolean): void {
    elements.layout.classList.toggle('no-controls', !on)
    setPressed(elements.toggleControls, on)
  }
}
