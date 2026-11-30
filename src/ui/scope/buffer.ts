import type { Columns, Curve } from './types.ts'

// enough for 5 s of one value per 128-sample block at 192 kHz
export const CAPACITY = 8192

export interface CurveState {
  spec: Curve
  a: Float32Array
  b: Float32Array | null
  visible: boolean
}

// ring buffer of the live traces
export class TraceBuffer {
  readonly curves: CurveState[]
  readonly times = new Float64Array(CAPACITY)
  private head = 0
  count = 0
  latest = 0

  constructor(curves: Curve[]) {
    this.curves = curves.map((spec) => ({
      spec,
      a: new Float32Array(CAPACITY),
      b: spec.kind === 'band' ? new Float32Array(CAPACITY) : null,
      visible: spec.visible ?? true,
    }))
  }

  // index of the oldest sample still stored
  get oldest(): number {
    return (this.head - this.count + CAPACITY) % CAPACITY
  }

  clear(): void {
    this.head = 0
    this.count = 0
  }

  // n values per column, the first at t0 and then every dt seconds
  push(t0: number, dt: number, n: number, columns: Columns): void {
    for (let i = 0; i < n; i++) {
      const idx = this.head
      this.times[idx] = t0 + i * dt
      for (const c of this.curves) {
        const spec = c.spec
        if (spec.kind === 'line') {
          c.a[idx] = columns[spec.column]?.[i] ?? Number.NaN
        } else if (c.b) {
          c.a[idx] = columns[spec.min]?.[i] ?? Number.NaN
          c.b[idx] = columns[spec.max]?.[i] ?? Number.NaN
        }
      }
      this.head = (this.head + 1) % CAPACITY
      if (this.count < CAPACITY) this.count += 1
    }
    this.latest = t0 + (n - 1) * dt
  }
}
