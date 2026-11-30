import { preampGain, sensitivity, type BoardParams } from './params.ts'

// exact first-order low-pass for an input ramping from x0 to x1 over h
function rampLowpass(y: number, x0: number, x1: number, h: number, tau: number, decay: number): number {
  const mTau = ((x1 - x0) / h) * tau
  return x1 - mTau + (y - x0 + mTau) * decay
}

export class Preamp {
  private readonly fs: number
  private h = 0
  private gain = 0
  private sens = 0
  private bias = 0
  private plusShare = 0
  private tau1 = 0
  private tau2 = 0
  private decay1 = 0
  private decay2 = 0
  private rippleAmp = 0
  private rippleOmega = 0
  // ripple starts at phase 0 when switched on or reset, like ngspice's SIN
  private rippleT0 = 0
  private anchorRipple = false
  private vMin = 0
  private vMax = 0
  private y1 = 0
  private y2 = 0
  private last = 0

  constructor(fs: number, p: BoardParams) {
    this.fs = fs
    this.setParams(p)
    this.reset()
    this.anchorRipple = false
  }

  get audio(): number {
    return this.last
  }

  setParams(p: BoardParams): void {
    this.h = 1 / (this.fs * p.substeps)
    this.gain = preampGain(p)
    this.sens = sensitivity(p)
    // R5/R6 set the + input of IC1G1 and its share of supply ripple
    this.plusShare = p.r6 / (p.r5 + p.r6)
    this.bias = p.vcc * this.plusShare
    // C2 high-pass
    this.tau1 = p.c2 * (p.r1 + p.r2)
    // closed-loop bandwidth of IC1G1
    this.tau2 = (1 + this.gain) / (2 * Math.PI * p.gbw)
    this.decay1 = Math.exp(-this.h / this.tau1)
    this.decay2 = Math.exp(-this.h / this.tau2)
    const omega = 2 * Math.PI * p.rippleHz
    if (p.rippleVpp > 0 && (this.rippleAmp === 0 || omega !== this.rippleOmega)) this.anchorRipple = true
    this.rippleAmp = p.rippleVpp / 2
    this.rippleOmega = omega
    this.vMin = p.volAudio
    this.vMax = p.vohAudio
  }

  reset(): void {
    this.y1 = 0
    this.y2 = 0
    this.last = this.bias
    this.anchorRipple = true
  }

  step(x0: number, x1: number, tEnd: number): number {
    let ripple0 = 0
    let ripple1 = 0
    if (this.anchorRipple) {
      this.rippleT0 = tEnd - this.h
      this.anchorRipple = false
    }
    if (this.rippleAmp !== 0) {
      ripple0 = this.rippleAmp * Math.sin(this.rippleOmega * (tEnd - this.h - this.rippleT0))
      ripple1 = this.rippleAmp * Math.sin(this.rippleOmega * (tEnd - this.rippleT0))
    }
    // ripple reaches N$1 whole but the + input only in part: the difference goes through C2
    const rippleIn = 1 - this.plusShare
    const u0 = this.sens * x0 - rippleIn * ripple0
    const u1 = this.sens * x1 - rippleIn * ripple1
    const y2Start = this.y2
    this.y2 = rampLowpass(this.y2, u0, u1, this.h, this.tau2, this.decay2)
    this.y1 = rampLowpass(this.y1, y2Start, this.y2, this.h, this.tau1, this.decay1)
    const v = this.bias + this.gain * (this.y2 - this.y1) + this.plusShare * ripple1
    this.last = v < this.vMin ? this.vMin : v > this.vMax ? this.vMax : v
    return this.last
  }
}
