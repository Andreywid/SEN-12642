import { button, el, setPressed, setText } from '../shared/dom.ts'
import { SCENES } from '../scenes/catalog.ts'
import { elements } from './elements.ts'

// scene buttons in the top bar and the "live" pill
export class SceneNav {
  private readonly buttons: { b: HTMLButtonElement; n: number }[]

  constructor(onPick: (n: number) => void) {
    this.buttons = SCENES.map((scene) => {
      const b = button('scene-btn', '', () => onPick(scene.n), elements.sceneNav)
      b.title = `Cena ${scene.n} (tecla ${scene.n})`
      el('b', '', b, String(scene.n))
      el('span', '', b, scene.short)
      return { b, n: scene.n }
    })
  }

  // 0 means no scene
  mark(n: number): void {
    for (const { b, n: k } of this.buttons) setPressed(b, k === n)
  }

  showPill(n: number): void {
    elements.livePill.hidden = n === 0
    setText(elements.livePillText, `AO VIVO · CENA ${n}`)
  }
}
