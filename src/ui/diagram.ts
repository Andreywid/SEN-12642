import type { CircuitStage } from '../shared/circuit.ts'
import { PALETTE, UI } from './palette.ts'

type Net = 'sound' | 'audio' | 'n6' | 'rect' | 'env' | 'gate' | 'vcc'

export interface DiagramLevels {
  sound: number
  audio: number
  v6: number
  env: number
  gate: boolean
  ripple: number
}

const SVG_NS = 'http://www.w3.org/2000/svg'

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
  parent?.appendChild(node)
  return node
}

function label(parent: Element, x: number, y: number, content: string, attrs: Record<string, string | number> = {}): SVGTextElement {
  const t = el('text', { x, y, fill: UI.text, 'font-size': 15, 'text-anchor': 'middle', ...attrs }, parent)
  t.textContent = content
  return t
}

interface BlockSpec {
  stage: CircuitStage
  x: number
  title: string
  role: string
  parts: [string, string]
  key: string
}

// one row in signal order; net names as in sound-detector.brd
const ROW_Y = 165
const BLOCK_Y = 85
const BLOCK_W = 170
const BLOCK_H = 160
const PIN_Y = 396
const BLOCKS: BlockSpec[] = [
  { stage: 'pre', x: 90, title: 'Pré-amplificador', role: 'IC1G1 · inversor', parts: ['R1 2,2k · C2 10 µF', 'R2 1k · R3 100k'], key: 'ganho 31,25' },
  { stage: 'rectifier', x: 360, title: 'Retificador', role: 'IC1G3 · precisão', parts: ['R4 10k · R7 22k', 'D1 · D2 RB751'], key: '−R7/R4 = −2,2' },
  { stage: 'follower', x: 600, title: 'Envelope', role: 'C1 + seguidor IC1G4', parts: ['R8 100 · C1 10 µF', 'R9 10k · R10 1k'], key: 'τ 1 ms ↑ · 100 ms ↓' },
  { stage: 'comparator', x: 850, title: 'Comparador', role: 'IC1G2 · histerese', parts: ['R11 100k · R12 3,3k', 'R13 1k · R14 100k'], key: '161,3 / 111,8 mV' },
]

const NET_COLOR: Record<Net, string> = {
  sound: PALETTE.sound,
  audio: PALETTE.audio,
  n6: PALETTE.n6,
  rect: PALETTE.envelope,
  env: PALETTE.envelope,
  gate: PALETTE.gate,
  vcc: PALETTE.vcc,
}

interface Block {
  group: SVGGElement
  frame: SVGRectElement
  key: SVGTextElement
}

export class BlockDiagram {
  readonly svg: SVGSVGElement
  private readonly blocks = new Map<CircuitStage, Block>()
  private readonly wires = new Map<Net, SVGElement[]>()
  private readonly led: SVGCircleElement
  private readonly ledGlow: SVGCircleElement
  private readonly c4Plates: SVGGElement
  private readonly c4Bypass: SVGPathElement
  private readonly c4Label: SVGTextElement

  constructor(parent: HTMLElement) {
    const svg = el('svg', { viewBox: '0 0 1100 440', role: 'img', 'aria-label': 'Diagrama de blocos da SEN-12642' })
    this.svg = svg
    const defs = el('defs', {}, svg)
    const glow = el('filter', { id: 'led-glow', x: '-150%', y: '-150%', width: '400%', height: '400%' }, defs)
    el('feGaussianBlur', { stdDeviation: 8 }, glow)
    const marker = el('marker', { id: 'arrow', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' }, defs)
    el('path', { d: 'M0 0 L10 5 L0 10 z', fill: 'context-stroke' }, marker)

    const wire = (net: Net, d: string, arrow = false, width = 3): SVGPathElement => {
      const path = el('path', { d, fill: 'none', stroke: NET_COLOR[net], 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg)
      if (arrow) path.setAttribute('marker-end', 'url(#arrow)')
      const list = this.wires.get(net) ?? []
      list.push(path)
      this.wires.set(net, list)
      return path
    }
    const netName = (x: number, text: string, color: string): void => {
      label(svg, x, ROW_Y - 12, text, { 'font-size': 14, fill: color, 'font-weight': 700, 'letter-spacing': 0.5 })
    }

    // JP1, the five pins of the board
    el('rect', { x: 14, y: PIN_Y - 16, width: 1072, height: 32, rx: 8, fill: UI.panel, stroke: UI.panelEdge }, svg)
    label(svg, 14, PIN_Y + 36, 'JP1 · conector da placa', { 'font-size': 12, fill: UI.textDim, 'text-anchor': 'start' })
    const pin = (x: number, name: string, color: string): void => {
      el('circle', { cx: x, cy: PIN_Y, r: 6, fill: UI.panel, stroke: color, 'stroke-width': 2.5 }, svg)
      label(svg, x + 12, PIN_Y + 5, name, { 'font-size': 13, fill: color, 'text-anchor': 'start', 'font-weight': 600 })
    }

    // the two circuits of the deck, slide 3
    const circuit = (x: number, w: number, title: string, color: string, fill: string): void => {
      el('rect', { x, y: 52, width: w, height: 218, rx: 14, fill, stroke: color, 'stroke-width': 1.5, 'stroke-dasharray': '8 5' }, svg)
      label(svg, x + 4, 40, title, { 'font-size': 17, 'font-weight': 700, fill: color, 'text-anchor': 'start' })
    }
    circuit(8, 262, 'Circuito 1: pré-amplificador', PALETTE.envelope, '#fdeef0')
    circuit(296, 732, 'Circuito 2: envelope e GATE', PALETTE.gate, '#f4f2f3')
    // supply and ground
    wire('vcc', `M 175 ${PIN_Y - 7} L 175 ${BLOCK_Y + BLOCK_H + 4}`, true, 2.5)
    label(svg, 183, 318, 'VCC + ripple', { 'font-size': 12, fill: PALETTE.vcc, 'text-anchor': 'start' })
    label(svg, 183, 334, 'por R1 e R5/R6', { 'font-size': 12, fill: UI.textDim, 'text-anchor': 'start' })
    el('path', { d: `M 40 ${ROW_Y + 27} L 40 ${PIN_Y - 7}`, stroke: UI.gridStrong, 'stroke-width': 2, fill: 'none' }, svg)

    // signal row
    wire('sound', `M 68 ${ROW_Y} L 86 ${ROW_Y}`, true)
    wire('audio', `M 260 ${ROW_Y} L 304 ${ROW_Y}`)
    netName(281, 'N$', PALETTE.audio)
    wire('n6', `M 318 ${ROW_Y} L 356 ${ROW_Y}`, true)
    netName(337, 'N$6', PALETTE.n6)
    wire('rect', `M 530 ${ROW_Y} L 596 ${ROW_Y}`, true)
    netName(563, 'N$9', PALETTE.envelope)
    wire('env', `M 770 ${ROW_Y} L 846 ${ROW_Y}`, true)
    netName(808, 'AMPENV', PALETTE.envelope)
    wire('gate', `M 1020 ${ROW_Y} L 1056 ${ROW_Y}`)
    netName(1038, 'N$17', PALETTE.gate)

    // outputs through 100 ohm series resistors
    wire('audio', `M 282 ${ROW_Y} L 282 ${PIN_Y - 7}`, false, 2.5)
    label(svg, 290, 318, 'R19 100 Ω', { 'font-size': 12, fill: UI.textDim, 'text-anchor': 'start' })
    wire('env', `M 808 ${ROW_Y} L 808 ${PIN_Y - 7}`, false, 2.5)
    label(svg, 816, 318, 'R18 100 Ω', { 'font-size': 12, fill: UI.textDim, 'text-anchor': 'start' })
    wire('gate', `M 1038 ${ROW_Y} L 1038 ${PIN_Y - 7}`, false, 2.5)
    label(svg, 1030, 318, 'R15 100 Ω', { 'font-size': 12, fill: UI.textDim, 'text-anchor': 'end' })
    for (const x of [282, 808, 1038]) el('circle', { cx: x, cy: ROW_Y, r: 3.5, fill: UI.text }, svg)

    pin(40, 'GND', UI.textDim)
    pin(175, 'VCC', PALETTE.vcc)
    pin(282, 'AUDIO', PALETTE.audio)
    pin(808, 'ENVELOPE', PALETTE.envelope)
    pin(1038, 'GATE', PALETTE.gate)

    // C4 between AUDIO and the rectifier
    this.c4Bypass = el('path', { d: `M 304 ${ROW_Y} L 318 ${ROW_Y}`, stroke: PALETTE.n6, 'stroke-width': 3, 'stroke-dasharray': '3 3', opacity: 0 }, svg)
    this.c4Plates = el('g', {}, svg)
    el('path', { d: `M 306 ${ROW_Y - 16} L 306 ${ROW_Y + 16}`, stroke: UI.text, 'stroke-width': 3 }, this.c4Plates)
    el('path', { d: `M 316 ${ROW_Y - 16} L 316 ${ROW_Y + 16}`, stroke: UI.text, 'stroke-width': 3 }, this.c4Plates)
    this.c4Label = label(svg, 311, ROW_Y + 38, 'C4 1 µF', { 'font-size': 12, fill: UI.textDim })

    // capsule
    el('circle', { cx: 40, cy: ROW_Y, r: 26, fill: '#d6d1d2', stroke: '#5a5556', 'stroke-width': 2.5 }, svg)
    el('circle', { cx: 40, cy: ROW_Y, r: 15, fill: '#231f20' }, svg)
    label(svg, 40, ROW_Y - 38, 'MIC1', { 'font-size': 12, fill: UI.textDim })

    for (const b of BLOCKS) {
      const group = el('g', {}, svg)
      const frame = el('rect', { x: b.x, y: BLOCK_Y, width: BLOCK_W, height: BLOCK_H, rx: 12, fill: UI.panel, stroke: UI.gridStrong, 'stroke-width': 1.5 }, group)
      const cx = b.x + BLOCK_W / 2
      label(group, cx, BLOCK_Y + 31, b.title, { 'font-size': 21, 'font-weight': 600 })
      label(group, cx, BLOCK_Y + 54, b.role, { 'font-size': 15, fill: UI.textDim })
      label(group, cx, BLOCK_Y + 83, b.parts[0], { 'font-size': 15.5, fill: UI.textDim })
      label(group, cx, BLOCK_Y + 103, b.parts[1], { 'font-size': 15.5, fill: UI.textDim })
      el('path', { d: `M ${b.x + 16} ${BLOCK_Y + 116} L ${b.x + BLOCK_W - 16} ${BLOCK_Y + 116}`, stroke: UI.panelEdge, 'stroke-width': 1 }, group)
      const key = label(group, cx, BLOCK_Y + 143, b.key, { 'font-size': 18, 'font-weight': 600 })
      this.blocks.set(b.stage, { group, frame, key })
    }

    // D3 through SJ1 and R16 to ground
    this.ledGlow = el('circle', { cx: 1074, cy: ROW_Y, r: 20, fill: PALETTE.envelope, opacity: 0, filter: 'url(#led-glow)' }, svg)
    this.led = el('circle', { cx: 1074, cy: ROW_Y, r: 12, fill: '#f3c9cc', stroke: '#a8545c', 'stroke-width': 2 }, svg)
    label(svg, 1074, ROW_Y + 36, 'D3', { 'font-size': 12, fill: UI.textDim })

    parent.appendChild(svg)
    this.update({ sound: 0, audio: 0, v6: 0, env: 0, gate: false, ripple: 0 })
  }

  setGainText(text: string): void {
    const pre = this.blocks.get('pre')
    if (pre) pre.key.textContent = text
  }

  setC4Ideal(ideal: boolean): void {
    this.c4Plates.setAttribute('opacity', ideal ? '0.25' : '1')
    this.c4Bypass.setAttribute('opacity', ideal ? '1' : '0')
    this.c4Label.textContent = ideal ? 'C4 ideal' : 'C4 1 µF'
  }

  setStage(stage: CircuitStage | null): void {
    for (const [key, b] of this.blocks) {
      const focused = stage === key
      b.frame.setAttribute('stroke', focused ? PALETTE.sound : UI.gridStrong)
      b.frame.setAttribute('stroke-width', focused ? '2.5' : '1.5')
      b.group.setAttribute('opacity', stage === null || focused ? '1' : '0.4')
    }
  }

  // levels from 0 to 1 per net
  update(levels: DiagramLevels): void {
    const set = (net: Net, level: number): void => {
      const opacity = (0.22 + 0.78 * Math.min(Math.max(level, 0), 1)).toFixed(2)
      for (const w of this.wires.get(net) ?? []) w.setAttribute('opacity', opacity)
    }
    set('sound', levels.sound)
    set('audio', levels.audio)
    set('n6', levels.v6)
    set('rect', levels.env)
    set('env', levels.env)
    set('gate', levels.gate ? 1 : 0)
    set('vcc', levels.ripple)
    this.led.setAttribute('fill', levels.gate ? PALETTE.envelope : '#f3c9cc')
    this.led.setAttribute('stroke', levels.gate ? '#7c0f19' : '#a8545c')
    this.ledGlow.setAttribute('opacity', levels.gate ? '0.9' : '0')
  }
}
