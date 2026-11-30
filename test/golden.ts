import { readFileSync } from 'node:fs'
import { DEFAULT_PARAMS, type BoardParams, type C4Mode, type GainOption } from '../src/model/params.ts'

export interface GoldenScenario {
  name: string
  file: string
  fs: number
  duration: number
  drive: 'pressure' | 'n6'
  gainOption: GainOption
  c4Mode: C4Mode
  rippleVpp: number
  rippleHz: number
}

export interface GoldenData {
  t: Float64Array
  p: Float64Array
  vAudio: Float64Array
  vN6: Float64Array
  vEnv: Float64Array
  vGate: Float64Array
}

const GOLDEN_DIR = new URL('../public/golden/', import.meta.url)

export function loadIndex(): GoldenScenario[] {
  return JSON.parse(readFileSync(new URL('index.json', GOLDEN_DIR), 'utf8')) as GoldenScenario[]
}

export function loadGolden(s: GoldenScenario): GoldenData {
  const lines = readFileSync(new URL(s.file, GOLDEN_DIR), 'utf8').trimEnd().split('\n')
  const header = lines[0].split(',')
  const n = lines.length - 1
  const cols = header.map(() => new Float64Array(n))
  for (let i = 0; i < n; i++) {
    const fields = lines[i + 1].split(',')
    for (let c = 0; c < cols.length; c++) cols[c][i] = Number(fields[c])
  }
  const col = (name: string): Float64Array => {
    const i = header.indexOf(name)
    if (i < 0) throw new Error(`${s.file}: missing column ${name}`)
    return cols[i]
  }
  return { t: col('t'), p: col('p'), vAudio: col('v_audio'), vN6: col('v_n6'), vEnv: col('v_env'), vGate: col('v_gate') }
}

export function paramsFor(s: GoldenScenario): BoardParams {
  return {
    ...DEFAULT_PARAMS,
    gainOption: s.gainOption,
    c4Mode: s.c4Mode,
    rippleVpp: s.rippleVpp,
    rippleHz: s.rippleHz,
  }
}
