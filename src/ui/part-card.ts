import { el } from '../shared/dom.ts'
import type { PickInfo } from '../three/board3d/board3d.ts'

// details of the part clicked on the 3D board
export class PartCard {
  private readonly root: HTMLElement

  constructor(root: HTMLElement) {
    this.root = root
  }

  show(info: PickInfo | null): void {
    this.root.hidden = info === null
    if (!info) return
    const head = el('header', '')
    el('b', '', head, info.name)
    el('span', '', head, info.value)
    const role = el('p', '', undefined, info.role)
    this.root.replaceChildren(head, role)
  }
}
