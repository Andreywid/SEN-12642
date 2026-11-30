import { vref, type BoardParams } from './params.ts'

// IC1G2 with hysteresis from R13/R14 against Vref from R11/R12
export class SchmittComparator {
  private threshold = 0
  private feedback = 0
  private high = 0
  private low = 0
  private state = false

  constructor(p: BoardParams) {
    this.setParams(p)
    this.reset()
  }

  get on(): boolean {
    return this.state
  }

  get output(): number {
    return this.state ? this.high : this.low
  }

  setParams(p: BoardParams): void {
    this.threshold = vref(p)
    this.feedback = p.r13 / (p.r13 + p.r14)
    this.high = p.gateHigh
    this.low = p.gateLow
  }

  reset(): void {
    this.state = false
  }

  update(vIn: number): boolean {
    const vPlus = vIn + (this.output - vIn) * this.feedback
    this.state = vPlus > this.threshold
    return this.state
  }
}
