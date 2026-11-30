import { describe, expect, it } from 'vitest'
import { renderOffline } from '../src/model/chain.ts'
import { DEFAULT_PARAMS, P_REF, splFromAudioAmplitude, type BoardParams } from '../src/model/params.ts'
import { RIPPLE_BLINK_MVPP, RIPPLE_STAY_MVPP } from '../src/scenes/ripple.ts'

// the numbers the presenters say out loud, with the rounding they are shown with

function run(fs: number, seconds: number, amplitude: number, params: BoardParams = DEFAULT_PARAMS) {
  const peak = amplitude > 0 ? Math.SQRT2 * P_REF * 10 ** (splFromAudioAmplitude(params, amplitude) / 20) : 0
  const p = new Float32Array(Math.round(fs * seconds))
  for (let i = 0; i < p.length; i++) p[i] = peak * Math.sin((2 * Math.PI * 1000 * i) / fs)
  return renderOffline(p, fs, params, 128)
}

const mean = (a: Float32Array, from: number): number => a.subarray(from).reduce((s, v) => s + v, 0) / (a.length - from)

describe('spoken numbers', () => {
  it.each([44100, 48000])('scene 4 at %i Hz', (fs) => {
    const r = run(fs, 0.5, 1)
    const from = Math.round(0.45 * fs)
    let best = 0
    for (let i = 0; i < 0.05 * fs; i++) if (r.env[i] > r.env[best]) best = i
    expect(mean(r.env, from).toFixed(2)).toBe('0.80')
    expect(mean(r.envIdeal, from).toFixed(2)).toBe('1.95')
    expect(mean(r.v6, from).toFixed(2)).toBe('0.58')
    expect(r.env[best].toFixed(2)).toBe('1.42')
    expect((((best + 1) / fs) * 1000).toFixed(1)).toMatch(/^7\.[89]$/)
  })

  it('scene 3: GATE blinks from 14 mVpp and stays on from 26 mVpp', () => {
    const gate = (mvpp: number) => {
      const r = run(48000, 4, 0, { ...DEFAULT_PARAMS, rippleVpp: mvpp / 1e3 })
      return { ever: r.gate.some((g) => g > 2.5), stays: r.gate.subarray(3 * 48000).every((g) => g > 2.5) }
    }
    expect(gate(RIPPLE_BLINK_MVPP).ever).toBe(false)
    expect(gate(RIPPLE_BLINK_MVPP + 1).ever).toBe(true)
    expect(gate(RIPPLE_STAY_MVPP).stays).toBe(false)
    expect(gate(RIPPLE_STAY_MVPP + 1).stays).toBe(true)
  })
})
