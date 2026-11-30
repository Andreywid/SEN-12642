import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PARAMS,
  f1,
  f2,
  fullScalePa,
  nominalGain,
  preampGain,
  rippleFactor,
  splFromAudioAmplitude,
  vref,
  vth,
  vtl,
  type BoardParams,
  type GainOption,
} from '../src/model/params.ts'

const TOL = 0.002

function expectClose(actual: number, expected: number, rel = TOL): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(Math.abs(expected) * rel)
}

const withGain = (gainOption: GainOption): BoardParams => ({ ...DEFAULT_PARAMS, gainOption })

describe('board params', () => {
  const p = DEFAULT_PARAMS

  it('preamp gain is set by R3 over R1 + R2, not R2 alone', () => {
    expectClose(preampGain(p), 31.25)
    expectClose(nominalGain(p), 100)
  })

  it('preamp corners', () => {
    expectClose(f1(p), 4.974)
    expectClose(f2(p), 31.01e3)
  })

  it('comparator reference and hysteresis thresholds', () => {
    expectClose(vref(p), 0.15973)
    expectClose(vth(p), 0.16128)
    expectClose(vtl(p), 0.11183)
  })

  it('supply ripple factor at AUDIO', () => {
    expectClose(rippleFactor(p), -15.125)
  })

  it('R17 gain options', () => {
    expectClose(preampGain(withGain('r17_47k')), 9.99)
    expectClose(preampGain(withGain('r17_1m')), 312.5)
  })

  it('level conversions used by the scenes', () => {
    expectClose(fullScalePa(p), 2.8284)
    expect(splFromAudioAmplitude(p, 1)).toBeCloseTo(105.07, 1)
    expect(splFromAudioAmplitude(p, 0.15)).toBeCloseTo(88.6, 1)
    expect(splFromAudioAmplitude(p, 0.2)).toBeCloseTo(91.1, 1)
  })
})
