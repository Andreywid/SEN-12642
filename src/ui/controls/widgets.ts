import { button, el, setPressed } from '../../shared/dom.ts'

// a group title carries the colour of the signal it acts on
export function group(root: HTMLElement, title: string, color: string): HTMLElement {
  const g = el('section', 'ctl-group', root)
  g.style.setProperty('--accent', color)
  const head = el('div', 'ctl-title', g)
  el('i', 'ctl-dot', head)
  el('span', '', head, title)
  return g
}

export function control(parent: HTMLElement, label: string): { box: HTMLElement; value: HTMLOutputElement } {
  const box = el('div', 'ctl', parent)
  const head = el('div', 'ctl-label', box)
  el('span', '', head, label)
  return { box, value: el('output', '', head) }
}

// returns a function that marks the selected option
export function segmented<T extends string>(
  parent: HTMLElement,
  options: { value: T; label: string }[],
  onPick: (v: T) => void,
): (value: T) => void {
  const seg = el('div', 'seg', parent)
  seg.setAttribute('role', 'group')
  const buttons = options.map((o) => ({ b: button('', o.label, () => onPick(o.value), seg), value: o.value }))
  return (value) => {
    for (const { b, value: v } of buttons) setPressed(b, v === value)
  }
}

export function slider(parent: HTMLElement, min: number, max: number, step: number, onInput: (v: number) => void): HTMLInputElement {
  const input = el('input', '', parent)
  input.type = 'range'
  input.min = String(min)
  input.max = String(max)
  input.step = String(step)
  input.addEventListener('input', () => onInput(Number(input.value)))
  return input
}
