// Options strategy maths for the /options builder - pure, no React, no network. The pricing mirrors
// app/core/options_math.py (Black-76 on the forward), so the builder's "today" curve agrees with the
// chain's IVs. Self-check: node src/lib/optionsMath.selfcheck.ts

export type Side = 'buy' | 'sell'
export type LegKind = 'CE' | 'PE' | 'FUT'
export type Leg = {
  side: Side
  kind: LegKind
  strike: number // ignored for FUT
  expiry: string // YYYY-MM-DD
  lots: number
  entry: number // premium (or future price) per unit when the position was opened
  iv: number | null // % - used to value the leg before its expiry; null = intrinsic only
}
/** Market for valuing legs: the underlying's level, the rate, and each expiry's lot size / forward basis. */
export type Market = {
  spot: number
  rate: number // % a year
  asof: string // YYYY-MM-DD, the chain's day
  lot: (expiry: string) => number
  /** forward / spot for an expiry - carries the dividend/carry the options priced in */
  basis: (expiry: string) => number
}

const YEAR = 365
const DAY = 86_400_000
const ncdf = (x: number) => 0.5 * (1 + erf(x / Math.SQRT2))
const npdf = (x: number) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI)

/** Abramowitz-Stegun 7.1.26 (|error| < 1.5e-7) - plenty for P&L curves. */
function erf(x: number) {
  const s = Math.sign(x)
  const a = Math.abs(x)
  const t = 1 / (1 + 0.3275911 * a)
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-a * a)
  return s * y
}

export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY)

export const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)

/** Black-76: option on forward f, strike k, t years, rate r, vol (fraction). */
export function price(kind: 'CE' | 'PE', f: number, k: number, t: number, r: number, vol: number) {
  const disc = Math.exp(-r * t)
  if (t <= 0 || vol <= 0) return disc * (kind === 'CE' ? Math.max(f - k, 0) : Math.max(k - f, 0))
  const sd = vol * Math.sqrt(t)
  const d1 = (Math.log(f / k) + 0.5 * sd * sd) / sd
  const d2 = d1 - sd
  return kind === 'CE' ? disc * (f * ncdf(d1) - k * ncdf(d2)) : disc * (k * ncdf(-d2) - f * ncdf(-d1))
}

export type Greeks = { delta: number; gamma: number; theta: number; vega: number }

/** Spot delta/gamma, theta per calendar day, vega per 1 vol point (matches options_math.greeks). */
export function greeks(
  kind: 'CE' | 'PE',
  f: number,
  k: number,
  t: number,
  r: number,
  vol: number,
  spot: number,
): Greeks {
  if (t <= 0 || vol <= 0) {
    const itm = kind === 'CE' ? f > k : f < k
    return { delta: itm ? (kind === 'CE' ? 1 : -1) : 0, gamma: 0, theta: 0, vega: 0 }
  }
  const disc = Math.exp(-r * t)
  const sd = vol * Math.sqrt(t)
  const d1 = (Math.log(f / k) + 0.5 * sd * sd) / sd
  const p = price(kind, f, k, t, r, vol)
  return {
    delta: kind === 'CE' ? ncdf(d1) : ncdf(d1) - 1,
    gamma: npdf(d1) / (spot * sd),
    theta: ((-disc * f * npdf(d1) * vol) / (2 * Math.sqrt(t)) + r * p) / YEAR,
    vega: (disc * f * npdf(d1) * Math.sqrt(t)) / 100,
  }
}

/** One leg's value per unit with the underlying at `s` on date `on`, IV shifted by `ivShift` points. */
export function legValue(leg: Leg, s: number, on: string, m: Market, ivShift = 0) {
  const t = Math.max(daysBetween(on, leg.expiry), 0) / YEAR
  const f =
    s * (t > 0 ? m.basis(leg.expiry) ** (t / Math.max(daysBetween(m.asof, leg.expiry) / YEAR, 1e-9)) : 1)
  if (leg.kind === 'FUT') return f
  const vol = leg.iv == null ? 0 : Math.max(leg.iv + ivShift, 0.5) / 100
  return price(leg.kind, f, leg.strike, t, m.rate / 100, vol)
}

const sign = (s: Side) => (s === 'buy' ? 1 : -1)
export const qty = (leg: Leg, m: Market) => leg.lots * m.lot(leg.expiry)

/** Strategy P&L in ₹ with the underlying at `s` on `on` (legs past their expiry sit at intrinsic). */
export function pnl(legs: Leg[], s: number, on: string, m: Market, ivShift = 0) {
  return legs.reduce(
    (sum, l) => sum + sign(l.side) * (legValue(l, s, on, m, ivShift) - l.entry) * qty(l, m),
    0,
  )
}

/** Net premium in ₹: positive = credit received, negative = debit paid (futures excluded). */
export const netPremium = (legs: Leg[], m: Market) =>
  legs.reduce((sum, l) => sum + (l.kind === 'FUT' ? 0 : -sign(l.side) * l.entry * qty(l, m)), 0)

export function strategyGreeks(legs: Leg[], s: number, on: string, m: Market, ivShift = 0): Greeks {
  const out = { delta: 0, gamma: 0, theta: 0, vega: 0 }
  for (const l of legs) {
    const q = sign(l.side) * qty(l, m)
    if (l.kind === 'FUT') {
      out.delta += q
      continue
    }
    const t = Math.max(daysBetween(on, l.expiry), 0) / YEAR
    const f = s * m.basis(l.expiry)
    const g = greeks(l.kind, f, l.strike, t, m.rate / 100, Math.max((l.iv ?? 0) + ivShift, 0) / 100, s)
    out.delta += q * g.delta
    out.gamma += q * g.gamma
    out.theta += q * g.theta
    out.vega += q * g.vega
  }
  return out
}

/** The date the strategy is judged at: its first expiry (later legs still carry time value then). */
export const firstExpiry = (legs: Leg[]) => legs.map((l) => l.expiry).sort()[0]

export type Curve = { xs: number[]; expiry: number[]; target: number[] }

/** P&L across underlying levels: at the first expiry, and on the target date. */
export function curves(
  legs: Leg[],
  m: Market,
  lo: number,
  hi: number,
  target: string,
  ivShift = 0,
  n = 241,
): Curve {
  const end = firstExpiry(legs)
  const xs = Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / (n - 1))
  return {
    xs,
    expiry: xs.map((s) => pnl(legs, s, end, m, ivShift)),
    target: xs.map((s) => pnl(legs, s, target, m, ivShift)),
  }
}

/** Underlying levels where the expiry curve crosses zero (linear interpolation between grid points). */
export function breakevens(xs: number[], ys: number[]) {
  const out: number[] = []
  for (let i = 1; i < xs.length; i++) {
    const [a, b] = [ys[i - 1], ys[i]]
    if (a === 0 && (i === 1 || ys[i - 2] !== 0)) out.push(xs[i - 1])
    else if ((a < 0 && b > 0) || (a > 0 && b < 0)) out.push(xs[i - 1] + ((xs[i] - xs[i - 1]) * -a) / (b - a))
  }
  return out
}

/** Max profit / loss on the expiry curve; null = unlimited (still sloping at the edge of a wide range). */
export function extremes(legs: Leg[], m: Market) {
  const end = firstExpiry(legs)
  // Unbounded or not: the slope far above spot. A naked call or a long future slopes one-for-one per
  // unit held; a calendar's far leg leaves a tiny slope from carry (its forward isn't quite spot),
  // which isn't "unlimited" in any real sense - so the bar is 2% of the biggest leg's quantity.
  const far = curves(legs, m, m.spot * 4.9, m.spot * 5, end, 0, 2)
  const upSlope = (far.expiry[1] - far.expiry[0]) / (far.xs[1] - far.xs[0])
  const tol = 0.02 * Math.max(1, ...legs.map((l) => qty(l, m)))
  // The bounded extremes over a realistic range (spot ±60%; the downside always stops at 0), plus
  // every strike exactly - an expiry payoff is piecewise linear with its kinks there.
  const { expiry } = curves(legs, m, m.spot * 0.4, m.spot * 1.6, end, 0, 1201)
  const ys = [...expiry, ...legs.filter((l) => l.kind !== 'FUT').map((l) => pnl(legs, l.strike, end, m))]
  return {
    maxProfit: upSlope > tol ? null : Math.max(...ys),
    maxLoss: upSlope < -tol ? null : Math.min(...ys),
  }
}

/** Chance the strategy is in profit at its first expiry, under a lognormal with the given ATM IV.
 *  A model estimate - real moves have fatter tails than this. */
export function probProfit(legs: Leg[], m: Market, atmIv: number) {
  const end = firstExpiry(legs)
  const t = Math.max(daysBetween(m.asof, end), 0) / YEAR
  if (t <= 0 || atmIv <= 0) return null
  const sd = (atmIv / 100) * Math.sqrt(t)
  const f = m.spot * m.basis(end)
  const mu = Math.log(f) - 0.5 * sd * sd
  let p = 0
  const n = 2000
  for (let i = 0; i < n; i++) {
    const z = -5 + (10 * (i + 0.5)) / n
    const s = Math.exp(mu + sd * z)
    if (pnl(legs, s, end, m) > 0) p += npdf(z) * (10 / n)
  }
  return Math.min(1, p)
}

// --- templates ---------------------------------------------------------------------------------

/** A leg relative to ATM: offset in strikes (positive = higher strike), on the near or the next expiry. */
type TLeg = { side: Side; kind: LegKind; off: number; lots?: number; far?: boolean }
export const TEMPLATES: { id: string; name: string; view: string; legs: TLeg[] }[] = [
  { id: 'long_call', name: 'Long call', view: 'Bullish', legs: [{ side: 'buy', kind: 'CE', off: 0 }] },
  { id: 'long_put', name: 'Long put', view: 'Bearish', legs: [{ side: 'buy', kind: 'PE', off: 0 }] },
  {
    id: 'bull_call',
    name: 'Bull call spread',
    view: 'Bullish',
    legs: [
      { side: 'buy', kind: 'CE', off: 0 },
      { side: 'sell', kind: 'CE', off: 4 },
    ],
  },
  {
    id: 'bull_put',
    name: 'Bull put spread',
    view: 'Bullish',
    legs: [
      { side: 'sell', kind: 'PE', off: 0 },
      { side: 'buy', kind: 'PE', off: -4 },
    ],
  },
  {
    id: 'bear_put',
    name: 'Bear put spread',
    view: 'Bearish',
    legs: [
      { side: 'buy', kind: 'PE', off: 0 },
      { side: 'sell', kind: 'PE', off: -4 },
    ],
  },
  {
    id: 'bear_call',
    name: 'Bear call spread',
    view: 'Bearish',
    legs: [
      { side: 'sell', kind: 'CE', off: 0 },
      { side: 'buy', kind: 'CE', off: 4 },
    ],
  },
  {
    id: 'long_straddle',
    name: 'Long straddle',
    view: 'Big move',
    legs: [
      { side: 'buy', kind: 'CE', off: 0 },
      { side: 'buy', kind: 'PE', off: 0 },
    ],
  },
  {
    id: 'short_straddle',
    name: 'Short straddle',
    view: 'Range',
    legs: [
      { side: 'sell', kind: 'CE', off: 0 },
      { side: 'sell', kind: 'PE', off: 0 },
    ],
  },
  {
    id: 'long_strangle',
    name: 'Long strangle',
    view: 'Big move',
    legs: [
      { side: 'buy', kind: 'CE', off: 4 },
      { side: 'buy', kind: 'PE', off: -4 },
    ],
  },
  {
    id: 'short_strangle',
    name: 'Short strangle',
    view: 'Range',
    legs: [
      { side: 'sell', kind: 'CE', off: 4 },
      { side: 'sell', kind: 'PE', off: -4 },
    ],
  },
  {
    id: 'iron_condor',
    name: 'Iron condor',
    view: 'Range',
    legs: [
      { side: 'sell', kind: 'CE', off: 4 },
      { side: 'buy', kind: 'CE', off: 8 },
      { side: 'sell', kind: 'PE', off: -4 },
      { side: 'buy', kind: 'PE', off: -8 },
    ],
  },
  {
    id: 'iron_fly',
    name: 'Iron butterfly',
    view: 'Range',
    legs: [
      { side: 'sell', kind: 'CE', off: 0 },
      { side: 'buy', kind: 'CE', off: 6 },
      { side: 'sell', kind: 'PE', off: 0 },
      { side: 'buy', kind: 'PE', off: -6 },
    ],
  },
  {
    id: 'call_ratio',
    name: 'Call ratio spread',
    view: 'Mildly bullish',
    legs: [
      { side: 'buy', kind: 'CE', off: 0 },
      { side: 'sell', kind: 'CE', off: 4, lots: 2 },
    ],
  },
  {
    id: 'put_ratio',
    name: 'Put ratio spread',
    view: 'Mildly bearish',
    legs: [
      { side: 'buy', kind: 'PE', off: 0 },
      { side: 'sell', kind: 'PE', off: -4, lots: 2 },
    ],
  },
  {
    id: 'calendar',
    name: 'Call calendar',
    view: 'Range, IV up',
    legs: [
      { side: 'sell', kind: 'CE', off: 0 },
      { side: 'buy', kind: 'CE', off: 0, far: true },
    ],
  },
]

/** Resolve a template to concrete strikes: `strikes` sorted ascending, `atm` among them. */
export function fromTemplate(
  id: string,
  strikes: number[],
  atm: number,
  near: string,
  far: string | undefined,
): Omit<Leg, 'entry' | 'iv'>[] | null {
  const t = TEMPLATES.find((x) => x.id === id)
  const i = strikes.indexOf(atm)
  if (!t || i < 0) return null
  if (t.legs.some((l) => l.far) && !far) return null
  return t.legs.map((l) => ({
    side: l.side,
    kind: l.kind,
    strike: strikes[Math.min(strikes.length - 1, Math.max(0, i + l.off))],
    expiry: l.far ? far! : near,
    lots: l.lots ?? 1,
  }))
}

// --- URL encoding: side.kind.strike.expiry.lots.entry.iv, comma-separated --------------------------

export const encodeLegs = (legs: Leg[]) =>
  legs.map((l) => [l.side[0], l.kind, l.strike, l.expiry, l.lots, l.entry, l.iv ?? ''].join('_')).join(',')

export function decodeLegs(s: string | undefined): Leg[] {
  if (!s) return []
  const out: Leg[] = []
  for (const part of s.split(',')) {
    const [sd, kind, strike, expiry, lots, entry, iv] = part.split('_')
    if (
      !['b', 's'].includes(sd) ||
      !['CE', 'PE', 'FUT'].includes(kind) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(expiry ?? '')
    )
      continue
    const n = [Number(strike), Number(lots), Number(entry)]
    if (n.some((v) => !Number.isFinite(v)) || n[1] <= 0 || n[1] > 1000) continue
    out.push({
      side: sd === 'b' ? 'buy' : 'sell',
      kind: kind as LegKind,
      strike: n[0],
      expiry,
      lots: Math.round(n[1]),
      entry: n[2],
      iv: iv === '' || iv == null || !Number.isFinite(Number(iv)) ? null : Number(iv),
    })
  }
  return out.slice(0, 12)
}
