import { SILENT_TONE, frameEdges, type FrameMessage, type ToneParams } from '../audio/messages.ts'
import { DEFAULT_PARAMS, splFromAudioAmplitude, type BoardParams } from '../model/params.ts'
import type { ViewState } from '../ui/controls/types.ts'
import type { MetricState } from './types.ts'

// factory board, the starting point of every scene
export const STOCK: Partial<BoardParams> = {
  gainOption: 'default',
  sensitivityDb: DEFAULT_PARAMS.sensitivityDb,
  fullScaleSpl: DEFAULT_PARAMS.fullScaleSpl,
  rippleVpp: 0,
  rippleHz: 120,
  c4Mode: 'real',
}

// segments is set explicitly because control changes are merged and an old sequence must not survive
export const tone = (patch: Partial<ToneParams>): ToneParams => ({ ...SILENT_TONE, segments: undefined, ...patch })

export const view = (patch: Partial<ViewState>): ViewState => ({ window: 2, envZoom: 'low', showV6: false, ...patch })

// tone level that gives amplitude a (V) at AUDIO on the stock board
export const splFor = (a: number): number => splFromAudioAmplitude(DEFAULT_PARAMS, a)

export const within = (v: number, target: number, tolerance: number): MetricState => (Math.abs(v - target) <= tolerance ? 'ok' : 'off')

// time the GATE spent on during one frame
export function gateOnSeconds(f: FrameMessage, onAtStart: boolean): { seconds: number; onAtEnd: boolean } {
  const end = f.t0 + f.samples / f.fs
  let on = onAtStart
  let since = f.t0
  let seconds = 0
  for (const e of frameEdges(f)) {
    if (on && !e.rising) seconds += e.t - since
    if (e.rising) since = e.t
    on = e.rising
  }
  if (on) seconds += end - since
  return { seconds, onAtEnd: on }
}
