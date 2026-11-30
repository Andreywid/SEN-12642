export type Columns = Readonly<Record<string, ArrayLike<number> | undefined>>

interface CurveBase {
  name: string
  color: string
  // column drawn in capture mode, where every sample is available
  captureColumn?: string
  visible?: boolean
}

export interface LineCurve extends CurveBase {
  kind: 'line'
  column: string
  dashed?: boolean
  width?: number
}

export interface BandCurve extends CurveBase {
  kind: 'band'
  min: string
  max: string
}

export type Curve = LineCurve | BandCurve

export interface RefLine {
  value: number
  label: string
  color?: string
}

export interface ScopeOptions {
  title: string
  yMin: number
  yMax: number
  window: number
  curves: Curve[]
  refs?: RefLine[]
  yTicks?: number[]
  formatY?: (v: number) => string
}

// event label in the time base of the traces
export interface Marker {
  t: number
  text: string
  color: string
}

// label pinned to a point of a curve
export interface Tag extends Marker {
  v: number
}

// plot area in CSS pixels
export interface PlotArea {
  left: number
  right: number
  top: number
  bottom: number
}
