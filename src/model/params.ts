export type GainOption = 'default' | 'r17_47k' | 'r17_4k7' | 'r17_1m'
export type C4Mode = 'real' | 'ideal'

export interface BoardParams {
  vcc: number
  r1: number
  r2: number
  r3: number
  r4: number
  r5: number
  r6: number
  r7: number
  r8: number
  r9: number
  r10: number
  r11: number
  r12: number
  r13: number
  r14: number
  r15: number
  r16: number
  r18: number
  r19: number
  c1: number
  c2: number
  c3: number
  c4: number
  gbw: number
  vohAudio: number
  volAudio: number
  vicrMargin: number
  voh: number
  isc: number
  ro: number
  diodeIs: number
  diodeNvt: number
  gateHigh: number
  gateLow: number
  envFloor: number
  sensitivityDb: number
  fullScaleSpl: number
  gainOption: GainOption
  rippleVpp: number
  rippleHz: number
  c4Mode: C4Mode
  substeps: number
}

export const P_REF = 20e-6

// R17 (GAIN) comes unpopulated
export const R17_OPTIONS = {
  r17_47k: 47e3,
  r17_4k7: 4.7e3,
  r17_1m: 1e6,
} as const

export const DEFAULT_PARAMS: Readonly<BoardParams> = Object.freeze({
  vcc: 5,
  r1: 2.2e3,
  r2: 1e3,
  r3: 100e3,
  r4: 10e3,
  r5: 10e3,
  r6: 10e3,
  r7: 22e3,
  r8: 100,
  r9: 10e3,
  r10: 1e3,
  r11: 100e3,
  r12: 3.3e3,
  r13: 1e3,
  r14: 100e3,
  r15: 100,
  r16: 2.2e3,
  r18: 100,
  r19: 100,
  c1: 10e-6,
  c2: 10e-6,
  c3: 1e-6,
  c4: 1e-6,
  gbw: 1e6,
  vohAudio: 4.99,
  volAudio: 0.07,
  vicrMargin: 0.8,
  voh: 4.99,
  isc: 0.04,
  ro: 30,
  // RB751S40: VF <= 370 mV at 1 mA
  diodeIs: 1e-8,
  diodeNvt: 1.05 * 0.02585,
  gateHigh: 4.95,
  gateLow: 0.005,
  envFloor: 0.005,
  sensitivityDb: -44,
  fullScaleSpl: 100,
  gainOption: 'default',
  rippleVpp: 0,
  rippleHz: 120,
  c4Mode: 'real',
  substeps: 4,
})

const parallel = (a: number, b: number): number => (a * b) / (a + b)

export function r3Effective(p: BoardParams): number {
  switch (p.gainOption) {
    case 'default':
      return p.r3
    case 'r17_47k':
      return parallel(p.r3, R17_OPTIONS.r17_47k)
    case 'r17_4k7':
      return parallel(p.r3, R17_OPTIONS.r17_4k7)
    case 'r17_1m':
      // the 1M option replaces R3 instead of paralleling it
      return R17_OPTIONS.r17_1m
  }
}

// R1 is the capsule source resistance, in series with R2
export const preampGain = (p: BoardParams): number => r3Effective(p) / (p.r1 + p.r2)

export const nominalGain = (p: BoardParams): number => r3Effective(p) / p.r2

export const f1 = (p: BoardParams): number => 1 / (2 * Math.PI * p.c2 * (p.r1 + p.r2))

export const f2 = (p: BoardParams): number => p.gbw / (1 + preampGain(p))

export const vref = (p: BoardParams): number => (p.vcc * p.r12) / (p.r11 + p.r12)

// IC1G2 switches when (ENVELOPE·R14 + Vout·R13)/(R13 + R14) crosses Vref
export const vth = (p: BoardParams): number => (vref(p) * (p.r13 + p.r14) - p.gateLow * p.r13) / p.r14

export const vtl = (p: BoardParams): number =>
  (vref(p) * (p.r13 + p.r14) - p.gateHigh * p.r13) / p.r14

export const rippleFactor = (p: BoardParams): number => (1 - preampGain(p)) / 2

export const sensitivity = (p: BoardParams): number => 10 ** (p.sensitivityDb / 20)

// peak pressure in Pa of a sine at the given level
export const peakPressure = (dbSpl: number): number => Math.SQRT2 * P_REF * 10 ** (dbSpl / 20)

export const fullScalePa = (p: BoardParams): number => peakPressure(p.fullScaleSpl)

// DC level of AUDIO, set by R5/R6
export const audioBias = (p: BoardParams): number => (p.vcc * p.r6) / (p.r5 + p.r6)

// level in dB SPL of the mid-band tone that gives amplitude a (V) at AUDIO
export function splFromAudioAmplitude(p: BoardParams, a: number): number {
  const pa = a / (preampGain(p) * sensitivity(p))
  return 20 * Math.log10(pa / (Math.SQRT2 * P_REF))
}
