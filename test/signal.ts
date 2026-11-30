// least-squares fit of a*sin + b*cos + c at frequency f over samples with t in [from, to);
// returns the amplitude, immune to where the samples fall on the wave
export function sineAmplitude(t: ArrayLike<number>, v: ArrayLike<number>, f: number, from: number, to: number): number {
  const w = 2 * Math.PI * f
  let ss = 0, sc = 0, s1 = 0, cc = 0, c1 = 0, n = 0, vs = 0, vc = 0, v1 = 0
  for (let i = 0; i < t.length; i++) {
    if (t[i] < from || t[i] >= to) continue
    const s = Math.sin(w * t[i])
    const c = Math.cos(w * t[i])
    ss += s * s; sc += s * c; s1 += s; cc += c * c; c1 += c; n += 1
    vs += v[i] * s; vc += v[i] * c; v1 += v[i]
  }
  const m = [
    [ss, sc, s1, vs],
    [sc, cc, c1, vc],
    [s1, c1, n, v1],
  ]
  for (let col = 0; col < 3; col++) {
    for (let row = col + 1; row < 3; row++) {
      const k = m[row][col] / m[col][col]
      for (let j = col; j < 4; j++) m[row][j] -= k * m[col][j]
    }
  }
  const x = [0, 0, 0]
  for (let row = 2; row >= 0; row--) {
    let acc = m[row][3]
    for (let j = row + 1; j < 3; j++) acc -= m[row][j] * x[j]
    x[row] = acc / m[row][row]
  }
  return Math.hypot(x[0], x[1])
}

export function maxAbsDiff(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let worst = 0
  for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]))
  return worst
}

export function halfSpan(v: ArrayLike<number>): number {
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < v.length; i++) {
    lo = Math.min(lo, v[i])
    hi = Math.max(hi, v[i])
  }
  return (hi - lo) / 2
}
