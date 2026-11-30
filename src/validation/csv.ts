import { envErrorPercent, type Metrics } from './compare.ts'

const HEADER = 'scenario,audio_max_err_mV,env_max_err_mV,env_max_err_pct_of_peak,env_rms_mV,gate_diff_pct,env_tol_pct,gate_tol_pct,pass'

export function toCsv(rows: Metrics[]): string {
  const lines = rows.map((m) =>
    [
      m.name,
      m.audioErr === null ? '' : (m.audioErr * 1e3).toFixed(3),
      (m.envErr * 1e3).toFixed(3),
      envErrorPercent(m).toFixed(3),
      (m.envRms * 1e3).toFixed(4),
      (m.gateDiff * 100).toFixed(4),
      (m.envTol * 100).toFixed(0),
      (m.gateTol * 100).toFixed(1),
      m.pass ? 'yes' : 'no',
    ].join(','),
  )
  return [HEADER, ...lines].join('\n') + '\n'
}
