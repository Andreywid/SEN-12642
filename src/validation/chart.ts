import { vth, vtl } from '../model/params.ts'
import { fitCanvas } from '../shared/dom.ts'
import { num } from '../shared/format.ts'
import { PALETTE, UI } from '../ui/palette.ts'
import { titleOf } from './catalog.ts'
import { envErrorPercent, paramsFor, type Result } from './compare.ts'

export type Zoom = 'all' | 'start' | 'end'

const REFERENCE = '#c9c4c5'

function range(r: Result, zoom: Zoom): [number, number] {
  const T = r.golden.t[r.golden.t.length - 1] || 1
  if (zoom === 'start') return [Math.max(0, r.tOn - 0.003), Math.min(T, r.tOn + 0.03)]
  if (zoom === 'end') return [Math.max(0, r.tOff - 0.02), Math.min(T, r.tOff + 0.35)]
  return [0, T]
}

// AUDIO, ENVELOPE, error and GATE of the model over the ngspice reference
export function drawComparison(canvas: HTMLCanvasElement, r: Result, zoom: Zoom, withTitle = false): void {
  const rect = canvas.getBoundingClientRect()
  if (rect.width < 10 || rect.height < 10) return
  const ctx = fitCanvas(canvas, rect.width, rect.height)
  if (!ctx) return
  const w = rect.width
  const h = rect.height
  ctx.fillStyle = PALETTE.background
  ctx.fillRect(0, 0, w, h)

  const { golden: g, audio, env, gate, metrics: m, scenario: s } = r
  const [t0, t1] = range(r, zoom)
  const left = 70
  const right = w - 14
  const top = withTitle ? 34 : 10
  const bottom = h - 24
  const gap = 16
  const weights = [0.3, 0.32, 0.16, 0.22]
  const avail = bottom - top - gap * (weights.length - 1)
  let y0 = top
  const panels = weights.map((k) => {
    const p = { y: y0, h: avail * k }
    y0 += p.h + gap
    return p
  })
  const x = (t: number): number => left + ((t - t0) / (t1 - t0)) * (right - left)
  let i0 = 0
  while (i0 < g.t.length - 1 && g.t[i0] < t0) i0++
  let i1 = g.t.length - 1
  while (i1 > 0 && g.t[i1] > t1) i1--

  if (withTitle) {
    ctx.fillStyle = UI.text
    ctx.font = '600 14px Inter, system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.fillText(
      `${titleOf(s.name)} · ENVELOPE: erro máx ${num(m.envErr * 1e3, 2)} mV (${num(envErrorPercent(m), 2)} % do pico) · GATE diferente ${num(m.gateDiff * 100, 3)} %`,
      left,
      16,
    )
  }

  const limits = (series: ArrayLike<number>[], pad: number, floor: number): [number, number] => {
    let lo = Infinity
    let hi = -Infinity
    for (const v of series) for (let i = i0; i <= i1; i++) {
      lo = Math.min(lo, v[i])
      hi = Math.max(hi, v[i])
    }
    const span = Math.max(hi - lo, floor)
    const mid = (hi + lo) / 2
    return [mid - (span / 2) * (1 + pad), mid + (span / 2) * (1 + pad)]
  }

  const panel = (p: { y: number; h: number }, lo: number, hi: number, unit: (v: number) => string, title: string, refs: { v: number; label: string; color: string; below?: boolean }[] = []): ((v: number) => number) => {
    const y = (v: number): number => p.y + (1 - (v - lo) / (hi - lo)) * p.h
    ctx.strokeStyle = UI.panelEdge
    ctx.strokeRect(left + 0.5, p.y + 0.5, right - left, p.h)
    ctx.font = '11px Inter, system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    for (let k = 0; k <= 2; k++) {
      const v = lo + ((hi - lo) * k) / 2
      const yy = Math.round(y(v)) + 0.5
      ctx.strokeStyle = UI.grid
      ctx.beginPath()
      ctx.moveTo(left, yy)
      ctx.lineTo(right, yy)
      ctx.stroke()
      ctx.fillStyle = UI.textDim
      ctx.textAlign = 'right'
      ctx.fillText(unit(v), left - 8, yy)
    }
    for (const ref of refs) {
      if (ref.v < lo || ref.v > hi) continue
      const yy = Math.round(y(ref.v)) + 0.5
      ctx.strokeStyle = ref.color
      ctx.setLineDash([5, 4])
      ctx.beginPath()
      ctx.moveTo(left, yy)
      ctx.lineTo(right, yy)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = ref.color
      ctx.textAlign = 'right'
      ctx.fillText(ref.label, right - 6, ref.below ? yy + 9 : yy - 8)
    }
    ctx.fillStyle = UI.text
    ctx.textAlign = 'left'
    ctx.font = '600 11px Inter, system-ui, sans-serif'
    ctx.fillText(title, left + 8, p.y + 11)
    return y
  }

  // min and max per pixel keep long traces clean
  const trace = (values: ArrayLike<number>, y: (v: number) => number, color: string, width: number, dash: number[] = []): void => {
    ctx.save()
    ctx.beginPath()
    ctx.rect(left, 0, right - left, h)
    ctx.clip()
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.lineJoin = 'round'
    ctx.setLineDash(dash)
    ctx.beginPath()
    let col = Number.NaN
    let lo = 0
    let hi = 0
    let first = true
    const flush = (): void => {
      if (Number.isNaN(col)) return
      if (first) {
        ctx.moveTo(col, y(lo))
        first = false
      }
      ctx.lineTo(col, y(lo))
      if (hi !== lo) ctx.lineTo(col, y(hi))
    }
    for (let i = i0; i <= i1; i++) {
      const c = Math.round(x(g.t[i]) * 2) / 2
      const v = values[i]
      if (c !== col) {
        flush()
        col = c
        lo = v
        hi = v
      } else {
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
      }
    }
    flush()
    ctx.stroke()
    ctx.restore()
  }

  // one unit per panel
  const voltsFor = (lo: number, hi: number): ((v: number) => string) =>
    Math.max(Math.abs(lo), Math.abs(hi)) >= 1 ? (v) => `${num(v, 2)} V` : (v) => `${num(v * 1e3, 0)} mV`

  if (audio) {
    const [lo, hi] = limits([g.vAudio, audio], 0.15, 0.02)
    const yA = panel(panels[0], Math.max(lo, -0.1), Math.min(hi, 5.1), voltsFor(lo, hi), 'AUDIO')
    trace(g.vAudio, yA, REFERENCE, 4)
    trace(audio, yA, PALETTE.audio, 1.3)
  } else {
    const [lo, hi] = limits([g.vN6], 0.15, 0.02)
    const yN = panel(panels[0], lo, hi, voltsFor(lo, hi), 'N$6 (entrada deste cenário)')
    trace(g.vN6, yN, PALETTE.n6, 1.3)
  }

  const p = paramsFor(s)
  const [elo, ehi] = limits([g.vEnv, env], 0.12, 0.05)
  const yE = panel(panels[1], Math.max(0, elo), ehi, voltsFor(elo, ehi), 'ENVELOPE', [
    { v: vth(p), label: 'liga 161,3 mV', color: UI.threshold },
    { v: vtl(p), label: 'desliga 111,8 mV', color: UI.textDim, below: true },
  ])
  trace(g.vEnv, yE, REFERENCE, 4)
  trace(env, yE, PALETTE.envelope, 1.3)

  const err = new Float32Array(g.t.length)
  for (let i = 0; i < err.length; i++) err[i] = env[i] - g.vEnv[i]
  const limit = Math.max(m.envTol * m.envPeak, 0.005)
  const yErr = panel(panels[2], -limit * 1.15, limit * 1.15, (v) => `${num(v * 1e3, 1)} mV`, 'erro do ENVELOPE (software − ngspice)', [
    { v: limit, label: 'limite', color: '#d98a91' },
    { v: -limit, label: '', color: '#d98a91', below: true },
  ])
  trace(err, yErr, PALETTE.n6, 1.2)

  const yG = panel(panels[3], -0.3, 5.4, (v) => `${num(v, 1)} V`, 'GATE')
  trace(g.vGate, yG, REFERENCE, 5)
  trace(gate, yG, PALETTE.gate, 1.4, [6, 4])

  ctx.fillStyle = UI.textDim
  ctx.font = '11px Inter, system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  const span = t1 - t0
  const ms = span < 0.5
  for (let k = 0; k <= 6; k++) {
    const t = t0 + (span * k) / 6
    ctx.fillText(ms ? `${num(t * 1e3, span < 0.05 ? 1 : 0)} ms` : `${num(t, 2)} s`, x(t), bottom + 6)
  }
}
