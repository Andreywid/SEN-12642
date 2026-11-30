import { ValidationView } from '../validation/view.ts'
import { elements } from './elements.ts'

const HASH = /^#validacao(?:=(\w+))?$/

export interface RouteHooks {
  // true while scene 6 is the current one
  inScene(): boolean
  // the person left the validation screen
  onClose(): void
  // the hash left the validation screen during scene 6
  onLeft(): void
  report(err: unknown): void
}

// #validacao or #validacao=<scenario>: the model against ngspice
export class ValidationRoute {
  private readonly hooks: RouteHooks
  private view: ValidationView | null = null

  constructor(hooks: RouteHooks) {
    this.hooks = hooks
    window.addEventListener('hashchange', () => this.apply())
  }

  get open(): boolean {
    return !elements.validation.hidden
  }

  toggleLean(): void {
    if (this.open) this.view?.toggleLean()
  }

  show(scenario: string): void {
    location.hash = `#validacao=${scenario}`
  }

  close(): void {
    if (!location.hash.startsWith('#validacao')) return
    history.pushState(null, '', location.pathname)
    this.apply()
  }

  // computed in advance so scene 6 opens already complete
  preload(): Promise<void> {
    return this.screen().preload()
  }

  apply(): void {
    const match = HASH.exec(location.hash)
    elements.layout.hidden = match !== null
    elements.validation.hidden = match === null
    if (!match) {
      if (this.hooks.inScene()) this.hooks.onLeft()
      return
    }
    const view = this.screen()
    view.setLean(this.hooks.inScene())
    view.show(match[1] ?? 'burst_1k_1p0').catch(this.hooks.report)
  }

  private screen(): ValidationView {
    this.view ??= new ValidationView(elements.validation, import.meta.env.BASE_URL, () => {
      history.pushState(null, '', location.pathname)
      this.hooks.onClose()
      this.apply()
    })
    return this.view
  }
}
