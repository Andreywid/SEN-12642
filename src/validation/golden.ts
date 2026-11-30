import type { C4Mode, GainOption } from '../model/params.ts'

// reference vectors written by sim/golden.py into public/golden
export interface Scenario {
  name: string
  file: string
  fs: number
  duration: number
  drive: 'pressure' | 'n6'
  gainOption: GainOption
  c4Mode: C4Mode
  rippleVpp: number
  rippleHz: number
  sound?: string | null
}

export interface Golden {
  t: Float64Array
  p: Float64Array
  vAudio: Float64Array
  vN6: Float64Array
  vEnv: Float64Array
  vGate: Float64Array
}

function parseCsv(text: string): Golden {
  const lines = text.trimEnd().split('\n')
  const header = lines[0].split(',')
  const n = lines.length - 1
  const cols = header.map(() => new Float64Array(n))
  for (let i = 0; i < n; i++) {
    const f = lines[i + 1].split(',')
    for (let c = 0; c < cols.length; c++) cols[c][i] = Number(f[c])
  }
  const col = (name: string): Float64Array => cols[header.indexOf(name)] ?? new Float64Array(n)
  return { t: col('t'), p: col('p'), vAudio: col('v_audio'), vN6: col('v_n6'), vEnv: col('v_env'), vGate: col('v_gate') }
}

export async function loadScenarios(base: string): Promise<Scenario[]> {
  const res = await fetch(`${base}golden/index.json`)
  return (await res.json()) as Scenario[]
}

export async function loadGolden(base: string, s: Scenario): Promise<Golden> {
  return parseCsv(await (await fetch(`${base}golden/${s.file}`)).text())
}
