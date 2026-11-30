import { SchmittComparator } from './comparator.ts'
import { audioBias, type BoardParams } from './params.ts'

const LUT_SIZE = 4097
const LUT_MAX_DV = 6

let cachedLut: { key: string; table: Float64Array } | null = null

// voltage across R7 || D1 for current i (Newton's method)
function diodeVoltage(i: number, r7: number, is: number, nvt: number): number {
  if (i <= 0) return 0
  let vd = Math.min(i * r7, nvt * Math.log1p(i / is))
  for (let it = 0; it < 30; it++) {
    const ex = Math.exp(vd / nvt)
    const next = vd - (vd / r7 + is * (ex - 1) - i) / (1 / r7 + (is / nvt) * ex)
    const done = Math.abs(next - vd) < 1e-15
    vd = next
    if (done) break
  }
  return vd
}

// current through R4, R7 || D1 and R8 for a drop dv from N$6 to C1
function diodeLut(p: BoardParams): Float64Array {
  const key = `${p.r4},${p.r7},${p.r8},${p.diodeIs},${p.diodeNvt}`
  if (cachedLut?.key === key) return cachedLut.table
  const table = new Float64Array(LUT_SIZE)
  const rSeries = p.r4 + p.r8
  for (let k = 0; k < LUT_SIZE; k++) {
    const dv = (k * LUT_MAX_DV) / (LUT_SIZE - 1)
    let lo = 0
    let hi = dv / rSeries
    for (let it = 0; it < 40; it++) {
      const mid = (lo + hi) / 2
      if (mid * rSeries + diodeVoltage(mid, p.r7, p.diodeIs, p.diodeNvt) > dv) hi = mid
      else lo = mid
    }
    table[k] = (lo + hi) / 2
  }
  cachedLut = { key, table }
  return table
}

const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x)

export class Detector {
  private readonly fs: number
  private readonly comparator: SchmittComparator
  private lut: Float64Array = new Float64Array(LUT_SIZE)
  private lutScale = 0
  private lutSlope = 0
  private h = 0
  private r4 = 0
  private r7 = 0
  private r8 = 0
  private r9 = 0
  private c1 = 0
  private c4 = 0
  private is = 0
  private nvt = 0
  private voh = 0
  private isc = 0
  private ro = 0
  private bias = 0
  private ideal = false
  private envMin = 0
  private envMax = 0
  private q = 0
  private v = 0
  private lastV6 = 0
  private lastEnv = 0

  constructor(fs: number, p: BoardParams) {
    this.fs = fs
    this.comparator = new SchmittComparator(p)
    this.setParams(p)
    this.reset()
  }

  get env(): number {
    return this.lastEnv
  }

  get gateVoltage(): number {
    return this.comparator.output
  }

  get gateOn(): boolean {
    return this.comparator.on
  }

  get v6(): number {
    return this.lastV6
  }

  get vc1(): number {
    return this.v
  }

  setParams(p: BoardParams): void {
    this.h = 1 / (this.fs * p.substeps)
    this.r4 = p.r4
    this.r7 = p.r7
    this.r8 = p.r8
    this.r9 = p.r9
    this.c1 = p.c1
    this.c4 = p.c4
    this.is = p.diodeIs
    this.nvt = p.diodeNvt
    this.voh = p.voh
    this.isc = p.isc
    this.ro = p.ro
    // C4 rests charged to the AUDIO bias
    this.bias = audioBias(p)
    this.ideal = p.c4Mode === 'ideal'
    // input range of the IC1G4 follower
    this.envMin = p.envFloor
    this.envMax = p.vcc - p.vicrMargin
    this.lut = diodeLut(p)
    this.lutScale = (LUT_SIZE - 1) / LUT_MAX_DV
    this.lutSlope = 1 / (p.r4 + p.r8)
    this.comparator.setParams(p)
    if (this.ideal) this.q = this.bias
  }

  reset(): void {
    this.q = this.bias
    this.v = 0
    this.lastV6 = 0
    this.lastEnv = clamp(0, this.envMin, this.envMax)
    this.comparator.reset()
  }

  private passiveCurrent(dv: number): number {
    const x = dv * this.lutScale
    if (x >= LUT_SIZE - 1) return this.lut[LUT_SIZE - 1] + (dv - LUT_MAX_DV) * this.lutSlope
    const k = Math.floor(x)
    return this.lut[k] + (this.lut[k + 1] - this.lut[k]) * (x - k)
  }

  step(vAudio: number): void {
    const q = this.ideal ? this.bias : this.q
    const v = this.v
    const v6 = vAudio - q
    // C1 discharging toward C4, or positive half-cycle through D1
    const i = v6 <= v ? (v6 - v) / (this.r4 + this.r7 + this.r8) : this.passiveCurrent(v6 - v)
    let v7 = v6 - i * this.r4
    let v9: number
    if (v7 >= 0) {
      // IC1G3 at its 0 V rail, D2 off
      v9 = v + i * this.r8
    } else {
      // negative half-cycle: the loop closes through D2 and N$7 stays at 0 V
      v7 = 0
      v9 = -(this.r7 / this.r4) * v6
      let iD2 = v9 / this.r7 + (v9 - v) / this.r8
      const iP = iD2 > 0 ? iD2 : 0
      if (
        iD2 > this.isc ||
        v9 + this.nvt * Math.log1p(iP / this.is) > this.voh - this.isc * this.ro * Math.atanh(iP / this.isc)
      ) {
        // LMV324 output saturated
        for (let k = 0; k < 8; k++) {
          iD2 = clamp((v9 - v6) / (this.r4 + this.r7) + (v9 - v) / this.r8, 1e-9, 0.999 * this.isc)
          v9 = (v9 + this.voh - this.isc * this.ro * Math.atanh(iD2 / this.isc) - this.nvt * Math.log1p(iD2 / this.is)) / 2
        }
        v7 = (v6 * this.r7 + v9 * this.r4) / (this.r4 + this.r7)
      }
    }
    if (!this.ideal) this.q = q + (this.h * (v6 - v7)) / (this.r4 * this.c4)
    this.v = v + (this.h * ((v9 - v) / this.r8 - v / this.r9)) / this.c1
    this.lastV6 = v6
    this.lastEnv = clamp(this.v, this.envMin, this.envMax)
    this.comparator.update(this.lastEnv)
  }
}
