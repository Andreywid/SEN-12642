import type { FrameMessage } from '../audio/messages.ts'
import { preampGain, type BoardParams } from '../model/params.ts'
import { POSE_STAGE } from '../shared/circuit.ts'
import { setPressed } from '../shared/dom.ts'
import { upTo } from '../shared/format.ts'
// type only: three.js loads lazily with the 3D board
import type { Board3D } from '../three/board3d/board3d.ts'
import type { PoseName } from '../three/camera.ts'
import { BlockDiagram, type DiagramLevels } from '../ui/diagram.ts'
import { PartCard } from '../ui/part-card.ts'
import { elements } from './elements.ts'

export type StageMode = '3d' | '2d'

// width the scene card covers on the left of the stage, in px
const CARD_INSET = 436

// the 3D board when WebGL2 is there, the block diagram otherwise or on D
export class Stage {
  private readonly diagram = new BlockDiagram(elements.stageView)
  private readonly partCard = new PartCard(elements.partCard)
  private readonly modeButtons = document.querySelectorAll<HTMLButtonElement>('#stage-mode button')
  private board: Board3D | null = null
  private mode: StageMode = '2d'
  private hasCard = false
  private fpsTimer = 0

  constructor() {
    for (const b of this.modeButtons) b.addEventListener('click', () => this.setMode(b.dataset.mode as StageMode))
  }

  async load3d(params: () => BoardParams): Promise<void> {
    if (document.createElement('canvas').getContext('webgl2') === null) return
    const { Board3D } = await import('../three/board3d/board3d.ts')
    const board = await Board3D.create(elements.stage3d, `${import.meta.env.BASE_URL}board.json`)
    board.onPick = (info) => this.partCard.show(info)
    board.setParams(params())
    if (this.hasCard) board.setInsetLeft(CARD_INSET)
    this.board = board
    for (const b of this.modeButtons) b.disabled = false
    this.setMode('3d')
  }

  setMode(mode: StageMode): void {
    if (mode === '3d' && !this.board) return
    this.mode = mode
    elements.stage.classList.toggle('mode-3d', mode === '3d')
    elements.stage.classList.toggle('mode-2d', mode === '2d')
    for (const b of this.modeButtons) setPressed(b, b.dataset.mode === mode)
    this.partCard.show(null)
    if (mode === '3d') this.board?.start()
    else this.board?.stop()
  }

  toggleMode(): void {
    this.setMode(this.mode === '3d' ? '2d' : '3d')
  }

  setParams(p: BoardParams): void {
    this.diagram.setGainText(`ganho ${upTo(preampGain(p), 2)}`)
    this.diagram.setC4Ideal(p.c4Mode === 'ideal')
    this.board?.setParams(p)
  }

  show(frame: FrameMessage, params: BoardParams, levels: DiagramLevels): void {
    this.board?.ingest(frame, params)
    this.diagram.update(levels)
  }

  // scene camera: close up on a stage, framed beside the card
  fly(pose: PoseName): void {
    this.board?.setAttract(false)
    this.board?.setInsetLeft(CARD_INSET)
    if (this.board?.exploded) this.board.setExploded(false)
    this.board?.flyTo(pose)
    this.diagram.setStage(POSE_STAGE[pose] ?? null)
  }

  freeCamera(): void {
    this.board?.setInsetLeft(0)
    this.board?.flyTo('overview')
    this.board?.setAttract(true)
    this.diagram.setStage(null)
  }

  setCardVisible(visible: boolean): void {
    this.hasCard = visible
    elements.stage.classList.toggle('with-card', visible)
    this.board?.setInsetLeft(visible ? CARD_INSET : 0)
  }

  toggleQuality(): void {
    this.board?.setQuality(this.board.currentQuality === 'high' ? 'low' : 'high')
  }

  toggleLabels(): void {
    this.board?.setLabelsVisible(!this.board.labelsVisible)
  }

  toggleExploded(): void {
    this.board?.setExploded(!this.board.exploded)
  }

  toggleFps(): void {
    const node = elements.stageFps
    if (this.fpsTimer) {
      clearInterval(this.fpsTimer)
      this.fpsTimer = 0
      node.hidden = true
      return
    }
    node.hidden = false
    this.fpsTimer = window.setInterval(() => {
      const board = this.mode === '3d' ? this.board : null
      node.textContent = board ? `${Math.round(board.fps)} fps · ${board.currentQuality === 'high' ? 'alta' : 'leve'}` : '2D'
    }, 500)
  }
}
