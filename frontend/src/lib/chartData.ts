// lightweight-charts throws ("data must be asc ordered by time") unless every series' times strictly
// increase. Several trades can close in the same second, bars can repeat across a cache seam, and
// data can arrive out of order: every setData goes through ascending() so none of that can crash a chart.

type Timed = { time: unknown }

const key = (t: unknown): number | string => {
  if (typeof t === 'number' || typeof t === 'string') return t
  const d = t as { year: number; month: number; day: number } // lightweight-charts' BusinessDay
  return d.year * 10000 + d.month * 100 + d.day
}

/** `xs` sorted by time with one point per time (the last one given wins). Returns `xs` itself when
 *  it is already strictly ascending, so the hot path (every replay step) costs one pass. */
export function ascending<T extends Timed>(xs: readonly T[]): T[] {
  let ok = true
  for (let i = 1; i < xs.length && ok; i++) ok = key(xs[i - 1].time) < key(xs[i].time)
  if (ok) return xs as T[]
  const sorted = xs
    .map((x, i) => [key(x.time), i, x] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]))
  const out: T[] = []
  let last: number | string | undefined
  for (const [k, , x] of sorted) {
    if (out.length && k === last) out[out.length - 1] = x
    else out.push(x)
    last = k
  }
  return out
}
