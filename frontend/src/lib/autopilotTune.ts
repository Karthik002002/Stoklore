// Autopilot › Tune: reading typed values, counting combinations, the JSON form of a run and the
// verdict on its result. No React; asserted by autopilotTune.selfcheck.mjs. The server repeats every
// check (app/core/autopilot_tune.py) - these only say it while you type.
import type { TuneCombine, TuneRow, TuneRule, TuneRun } from '@/services/api'

export type Values = Record<string, number[]>
export type Rules = Record<string, TuneRule>
export type TuneForm = { name: string; combine: TuneCombine; values: Values; days: number; hold: number }

export const DAYS = [20, 60, 120, 250]
export const HOLD = [0, 5, 10, 20]
/** A winner with fewer trades than this is called too thin to trust. */
export const MIN_TRADES = 30

const minutes = (v: number) => Math.floor(v / 100) * 60 + (v % 100)
const hhmm = (m: number) => Math.floor(m / 60) * 100 + (m % 60)
export const uniq = (a: number[]) => [...new Set(a)].sort((x, y) => x - y)
export const showValue = (v: number, rule?: TuneRule) =>
  rule?.time
    ? `${String(Math.floor(v / 100)).padStart(2, '0')}:${String(v % 100).padStart(2, '0')}`
    : String(v)

export function valueError(v: number, rule?: TuneRule): string {
  if (!Number.isFinite(v)) return 'Use numbers only'
  if (rule?.time)
    return Number.isInteger(v) && v % 100 < 60 && v >= 915 && v <= 1500
      ? ''
      : 'Use a time from 09:15 to 15:00'
  if (rule?.int && !Number.isInteger(v)) return 'Use whole numbers'
  return rule?.min != null && v < rule.min ? `Use ${rule.min} or more` : ''
}

/** "10, 15", "10:30:5" (from:to:step, minutes for a time) or "14:30". All of it is good, or none. */
export function parseTuneValues(text: string, rule?: TuneRule): { values: number[]; error: string } {
  const bad = (error: string) => ({ values: [], error })
  const out: number[] = []
  for (const part of text.split(/[,\s]+/).filter(Boolean)) {
    const bits = part.split(':')
    if (rule?.time && bits.length === 2) {
      out.push(/^\d{1,2}$/.test(bits[0]) && /^\d{2}$/.test(bits[1]) ? Number(bits[0] + bits[1]) : NaN)
      continue
    }
    if (bits.length === 1) {
      out.push(Number(part))
      continue
    }
    if (bits.length !== 3 || bits.includes('')) return bad('Write a range as from:to:step')
    const [from, to, step] = bits.map(Number)
    const wrong = valueError(from, rule) || valueError(to, rule)
    if (wrong) return bad(wrong)
    if (!(step > 0) || from > to) return bad('From must be below to, and the step above 0')
    const a = rule?.time ? minutes(from) : from
    const b = rule?.time ? minutes(to) : to
    const n = Math.floor((b - a) / step + 1e-9)
    if (n >= 500) return bad('That range has more than 500 values')
    for (let i = 0; i <= n; i++) {
      const v = Number((a + i * step).toFixed(8))
      out.push(rule?.time ? hhmm(v) : v)
    }
  }
  const wrong = out.map((v) => valueError(v, rule)).find(Boolean)
  return wrong ? bad(wrong) : { values: out, error: '' }
}

/** A few values around the current one, or just it when there is nothing sensible to offer. */
export function suggestValues(now: number, rule?: TuneRule): number[] {
  const list = rule?.time
    ? [-60, -30, 0].map((d) => hhmm(minutes(now) + d))
    : now === 0
      ? [0]
      : rule?.int && now < 4
        ? [now, now + 1, now + 2]
        : [0.5, 0.75, 1, 1.25, 1.5].map((f) =>
            rule?.int ? Math.round(now * f) : Number((now * f).toPrecision(3)),
          )
  return uniq([...list.filter((v) => !valueError(v, rule)), now])
}

const works = (s: Record<string, number>) => !('fast' in s && 'slow' in s) || s.fast < s.slow
const isNow = (s: Record<string, number>, now: Record<string, number>) =>
  Object.keys(now).every((k) => s[k] === now[k])

export type Plan = {
  /** params with more than one value */
  tuned: string[]
  /** combinations before any are left out - what the engine's limit counts */
  total: number
  /** left out because the fast average isn't below the slow one */
  skipped: number
  /** the current config isn't one of the combinations, so it runs as well */
  extra: boolean
  run: number
  /** the first few sets, the current config first */
  first: Record<string, number>[]
}

/** Every combination, lazily: there can be thousands and the page lists only the first few. */
function* sets(values: Values, now: Record<string, number>, combine: TuneCombine) {
  const keys = Object.keys(values)
  if (combine === 'every') {
    const at = keys.map(() => 0)
    for (;;) {
      yield Object.fromEntries(keys.map((k, i) => [k, values[k][at[i]]]))
      let i = keys.length - 1
      while (i >= 0 && ++at[i] === values[keys[i]].length) at[i--] = 0
      if (i < 0) return
    }
  }
  const base = Object.fromEntries(keys.map((k) => [k, values[k].length === 1 ? values[k][0] : now[k]]))
  yield base
  for (const k of keys)
    if (values[k].length > 1) for (const v of values[k]) if (v !== base[k]) yield { ...base, [k]: v }
}

export function tunePlan(
  values: Values,
  now: Record<string, number>,
  combine: TuneCombine,
  limit: number,
  show = 40,
): Plan {
  const keys = Object.keys(values)
  const tuned = keys.filter((k) => values[k].length > 1)
  const total =
    combine === 'every'
      ? keys.reduce((n, k) => n * values[k].length, 1)
      : 1 + tuned.reduce((n, k) => n + values[k].filter((v) => v !== now[k]).length, 0)
  const plan: Plan = { tuned, total, skipped: 0, extra: false, run: total, first: [] }
  if (total > limit || !tuned.length) return plan
  let found = false
  const first: Record<string, number>[] = []
  for (const s of sets(values, now, combine)) {
    if (isNow(s, now)) found = true
    else if (!works(s)) plan.skipped++
    else if (first.length < show - 1) first.push(s)
  }
  plan.extra = !found
  plan.run = total - plan.skipped + (found ? 0 : 1)
  plan.first = [now, ...first]
  return plan
}

// --- JSON -------------------------------------------------------------------------------------------

export function tuneToJson(f: TuneForm, strategy: string) {
  const params = Object.fromEntries(Object.entries(f.values).map(([k, v]) => [k, v.length > 1 ? v : v[0]]))
  const text = JSON.stringify(
    { name: f.name, strategy, combine: f.combine, params, test: { days: f.days, keep_back: f.hold } },
    null,
    2,
  )
  return text.replace(/\[\s+([^\]]*?)\s+\]/g, (_, list: string) => `[${list.replace(/\s+/g, ' ')}]`)
}

/** The run a JSON text describes; throws the first problem, named by its key. A param left out keeps
 *  the Autopilot's value. */
export function tuneFromJson(
  text: string,
  strategy: string,
  now: Record<string, number>,
  rules: Rules,
  fixed: Record<string, number>,
): TuneForm {
  const o = JSON.parse(text)
  const isObject = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x)
  if (!isObject(o)) throw new Error('It needs to be a { … } object')
  if (o.strategy != null && o.strategy !== strategy)
    throw new Error(`strategy: this Autopilot runs "${strategy}", not "${o.strategy}"`)
  const combine = o.combine ?? 'every'
  if (combine !== 'every' && combine !== 'one_at_a_time')
    throw new Error('combine: use "every" or "one_at_a_time"')
  if (!isObject(o.params)) throw new Error('params is missing')
  const values: Values = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, [v]]))
  for (const [k, v] of Object.entries(o.params as Record<string, unknown>)) {
    if (Object.hasOwn(fixed, k)) throw new Error(`params.${k}: set by Risk, so it can't be tuned`)
    if (!Object.hasOwn(now, k)) throw new Error(`params.${k}: ${strategy} has no such setting`)
    const list: unknown[] = Array.isArray(v) ? v : [v]
    if (!list.length || list.some((x) => typeof x !== 'number' && (typeof x !== 'string' || !x.trim())))
      throw new Error(`params.${k}: use a number, a list like [10, 15] or a range like "10:30:5"`)
    const got = parseTuneValues(list.join(','), rules[k])
    if (got.error) throw new Error(`params.${k}: ${got.error}`)
    values[k] = uniq(got.values)
  }
  const days = o.test?.days ?? 60
  const hold = o.test?.keep_back ?? 10
  if (!Number.isInteger(days) || days < 10 || days > 500) throw new Error('test.days: use 10 to 500')
  if (!Number.isInteger(hold) || hold < 0 || days - hold < 5)
    throw new Error('test.keep_back: leave at least 5 days to tune on')
  return { name: typeof o.name === 'string' ? o.name : '', combine, values, days, hold }
}

// --- results ----------------------------------------------------------------------------------------

/** How sure the luck check must be - the Engine page's walk-forward uses the same bar. */
export const LUCK_BAR = 0.9

export type Verdict = { kind: 'better' | 'unproven' | 'same' | 'losing' | 'none'; title: string }

/** Whether the top row is worth switching to. Rows come best first; a winner has to make money, trade
 *  enough, beat the current config on the days it was not chosen on, and pass the luck check. */
export function tuneVerdict(rows: TuneRow[], luck?: TuneRun['luck']): Verdict {
  const top = rows[0]
  const now = rows.find((r) => r.now)
  if (!top || !top.trades) return { kind: 'none', title: 'No combination made a trade' }
  if (top.net <= 0) return { kind: 'losing', title: 'Every combination lost money' }
  if (top.now) return { kind: 'same', title: 'Your current values came first' }
  if (top.trades < MIN_TRADES)
    return { kind: 'unproven', title: `The best set made only ${top.trades} trades, too few to trust` }
  if (!top.check) return { kind: 'unproven', title: 'A better set was found, but not checked on unseen days' }
  if (top.check.net <= 0) return { kind: 'unproven', title: 'The best set lost money on the unseen days' }
  if (now?.check && top.check.net <= now.check.net)
    return { kind: 'unproven', title: 'The best set did not beat your current values on the unseen days' }
  if (luck?.dsr != null && luck.dsr < LUCK_BAR)
    return { kind: 'unproven', title: 'The best set held up on the unseen days, but it may still be luck' }
  return { kind: 'better', title: 'A better set was found, and it held up on the unseen days' }
}

/** Average net of every row with each pair of values; null where no set ran. */
export function tuneGrid(rows: TuneRow[], x: string, xs: number[], y: string, ys: number[]) {
  const sum = new Map<string, [number, number]>()
  for (const r of rows) {
    const key = `${r.params[x]}|${r.params[y]}`
    const s = sum.get(key) ?? [0, 0]
    sum.set(key, [s[0] + r.net, s[1] + 1])
  }
  return ys.map((b) =>
    xs.map((a) => {
      const s = sum.get(`${a}|${b}`)
      return s ? s[0] / s[1] : null
    }),
  )
}
