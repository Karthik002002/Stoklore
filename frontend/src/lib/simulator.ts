// The Simulator page's rules, kept out of the component so they can be checked
// (simulator.selfcheck.mjs). Every time is IST-shifted seconds: t % 86400 is the time of day.
import type { SimMood, SimRequest, SimRunRow, SimState, SimStock, SimTune } from '@/services/api'

export const OPEN = 9 * 3600 + 15 * 60
export const CLOSE = 15 * 3600 + 30 * 60
export const SPEEDS: [number, string, string][] = [
  [1, '1×', 'Real time: 6¼ hours a day'],
  [10, '10×', 'About 38 minutes a day'],
  [60, '60×', 'About 6 minutes a day'],
  [0, 'Max', 'As fast as it goes'],
]
export const SIZES = { large: 'Large caps', mid: 'Mid caps', small: 'Small caps' } as const
type Look = { name: string; color: string; say: string; shape: string }
export const MOODS: Record<SimMood, Look> = {
  quiet: {
    name: 'Quiet',
    color: '#4a525c',
    say: 'Small moves, low volume',
    shape: '0,16 12,15 24,17 36,16 48,15 60,16 72,15 84,16 100,15',
  },
  sideways: {
    name: 'Sideways',
    color: '#6f7f92',
    say: 'Keeps returning to its average',
    shape: '0,15 12,8 24,20 36,9 48,21 60,10 72,20 84,9 100,15',
  },
  slow_trend: {
    name: 'Slow trend',
    color: '#3fa7b5',
    say: 'Steady drift up or down',
    shape: '0,25 15,22 30,21 45,17 60,15 75,11 100,6',
  },
  momentum: {
    name: 'High momentum',
    color: '#b07cf0',
    say: 'Fast moves, heavy volume',
    shape: '0,26 20,25 35,22 45,10 55,9 70,4 100,3',
  },
  false_breakout: {
    name: 'False breakout',
    color: '#e9b44c',
    say: 'Breaks out, then reverses',
    shape: '0,18 25,17 40,16 52,4 60,5 72,20 85,25 100,26',
  },
  shock: {
    name: 'Shock',
    color: '#f0705d',
    say: 'A sudden jump or drop',
    shape: '0,9 35,8 48,10 50,26 62,23 76,26 100,24',
  },
  choppy: {
    name: 'Choppy',
    color: '#d98fb5',
    say: 'Big swings that go nowhere',
    shape: '0,15 8,4 16,26 24,6 34,24 42,3 52,27 62,8 72,25 82,5 92,22 100,14',
  },
  reversal: {
    name: 'Reversal',
    color: '#7c8cf0',
    say: 'Trends, then gives it all back',
    shape: '0,25 15,20 30,12 45,5 52,4 65,11 80,19 100,25',
  },
  spike_fade: {
    name: 'Spike and fade',
    color: '#c9a27a',
    say: 'Jumps, then drifts back',
    shape: '0,24 25,24 28,4 36,9 46,14 60,18 78,22 100,23',
  },
  thin: {
    name: 'Thin trading',
    color: '#2f7f86',
    say: 'Hardly any volume',
    shape: '0,17 14,17 15,11 30,11 31,19 48,19 49,13 66,13 67,20 84,20 85,15 100,15',
  },
}
/** The whole market follows one script for the day. */
export const DAYS: Record<string, Omit<Look, 'color'>> = {
  crash: {
    name: 'Market crash',
    say: 'Quiet, then everything falls',
    shape: '0,4 14,5 32,20 40,17 48,21 70,23 100,27',
  },
  rally: {
    name: 'Market rally',
    say: 'Everything climbs all day',
    shape: '0,27 10,25 40,10 60,9 80,6 100,3',
  },
  gap_up_fade: {
    name: 'Gap up, then fade',
    say: 'Opens high, sells off',
    shape: '0,26 8,26 9,7 13,4 30,12 48,21 65,19 82,22 100,20',
  },
  gap_down_recover: {
    name: 'Gap down, then recover',
    say: 'Opens low, buyers return',
    shape: '0,4 8,4 9,23 13,26 32,17 52,8 68,10 84,7 100,9',
  },
  squeeze: {
    name: 'Squeeze, then breakout',
    say: 'Dead quiet, then each stock picks a side',
    shape: '0,22 12,21 24,23 36,22 48,22 56,12 64,6 80,5 100,3',
  },
  news: {
    name: 'Midday news',
    say: 'One sudden jolt, choppy after',
    shape: '0,10 20,9 40,10 41,24 52,18 62,27 74,19 86,26 100,21',
  },
  late_swing: {
    name: 'Last-hour swing',
    say: 'Calm until 14:00, then up and back, or the reverse',
    shape: '0,18 18,15 36,19 54,15 76,17 87,4 100,22',
  },
}
/** How to show a mood or day; one added to the json files still shows, plainly. */
export const look = (m: SimMood): Look =>
  MOODS[m] ?? { color: '#8a919a', ...(DAYS[m] ?? { name: m, say: '', shape: '0,15 100,15' }) }

export const USUAL: SimTune = {
  move: 1,
  trend: 1,
  volume: 1,
  gap: 1,
  together: 1,
  length: 1,
  up: 0.5,
  chances: null,
}
type Dial = Exclude<keyof SimTune, 'chances'>
/** [which, label, lowest, highest, what it does]; the limits are the server's or tighter */
export const DIALS: [Dial, string, number, number, string][] = [
  ['move', 'Size of moves', 0.25, 4, 'How far prices swing each minute'],
  ['trend', 'Trend strength', 0, 4, 'How hard trending moods push one way'],
  ['volume', 'Volume', 0.1, 5, 'Shares traded'],
  ['gap', 'Opening gaps', 0, 5, 'The jump from one day to the next'],
  ['together', 'Stocks move together', 0, 3, 'How much they follow the market and their sector'],
  ['length', 'Length of each mood', 0.25, 4, 'Longer means fewer changes in a day'],
  ['up', 'Direction', 0, 1, 'The chance that a trend or jump goes up'],
]
/** Scripted days keep their own timing, and those with a set direction keep that too. */
const SET = ['crash', 'rally', 'gap_up_fade', 'gap_down_recover']
export const dialWorks = (dial: Dial, mood: SimMood | null) =>
  mood == null || (dial === 'length' ? !(mood in DAYS) : dial !== 'up' || !SET.includes(mood))
export const dialText = (dial: Dial, v: number) =>
  dial === 'up'
    ? v === 0.5
      ? 'Even'
      : `${Math.round(v * 100)}% up`
    : v === 1
      ? 'Usual'
      : `${Number(v.toFixed(2))}×`
export const isTuned = (t: SimTune) => t.chances != null || DIALS.some(([d]) => t[d] !== USUAL[d])
export const MIXED = {
  say: 'Starts quiet, then changes at random',
  shape: '0,20 14,17 24,22 40,21 52,8 64,10 76,9 88,25 100,14',
}

export const clock = (t: number, seconds = false) => {
  const s = ((t % 86400) + 86400) % 86400
  return [s / 3600, (s / 60) % 60, s % 60]
    .slice(0, seconds ? 3 : 2)
    .map((x) => String(Math.floor(x)).padStart(2, '0'))
    .join(':')
}
/** How much of the session has gone, 0 to 1. */
export const progress = (t: number) => Math.max(0, Math.min(1, ((t % 86400) - OPEN) / (CLOSE - OPEN)))
/** The start of the 5-minute bar `t` falls in. */
export const barOf = (t: number) => t - (t % 300)

export const money = (v: number, sign = true) => {
  const r = Math.round(v)
  return `${r < 0 ? '−' : sign && r > 0 ? '+' : ''}₹${Math.abs(r).toLocaleString('en-IN')}`
}
export const price = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** % from yesterday's close. */
export const change = (s: Pick<SimStock, 'price' | 'prev'>) =>
  s.price == null || !s.prev ? 0 : (s.price / s.prev - 1) * 100
export const percent = (v: number) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(2)}%`

/** The stock's mood now (the last one known), or null on past days. */
export const moodNow = (s: Pick<SimStock, 'moods'>): SimMood | null => s.moods.at(-1)?.[2] ?? null
/** The mood a bar (its start) was in. */
export const moodAt = (s: Pick<SimStock, 'moods'>, t: number): SimMood | null => {
  const m = ((t % 86400) - OPEN) / 60
  return s.moods.find(([a, b]) => m >= a && m < b)?.[2] ?? null
}

/** Charts side by side for `n` open positions: as near a square as they go. */
export const gridColumns = (n: number) => Math.max(1, Math.ceil(Math.sqrt(n)))

const day = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** The settings that make a saved run again. Runs made on the command line kept fewer of them. */
export function requestOf(r: Pick<SimRunRow, 'strategy' | 'settings'>): SimRequest {
  const s = r.settings ?? {}
  const start = s.start ?? s.replay?.[0] ?? null
  return {
    strategies: s.strategies ?? [r.strategy],
    source: s.source ?? (start ? 'past' : 'sim'),
    days: s.days ?? 1,
    seed: s.seed ?? 1,
    mood: s.mood ?? null,
    tune: { ...USUAL, ...s.tune },
    start,
    end: s.end ?? s.replay?.at(-1) ?? start,
    capital: s.capital ?? 100_000,
    trouble: s.trouble ?? (s.errors ? 'lots' : s.reject ? 'some' : 'none'),
    speed: s.speed ?? 60,
  }
}
/** A run as the page needs it. The last run's file can be older than the page, so anything added since
 *  it was made is filled in here, once, instead of being doubted everywhere it is read. */
export const cleanState = (s: SimState | null): SimState | null =>
  s && {
    ...s,
    settings: requestOf({ strategy: s.strategies?.[0]?.name ?? '', settings: s.settings }),
    runs: s.runs ?? {},
    stocks: (s.stocks ?? []).map((x) => ({ ...x, bars: x.bars ?? [], moods: x.moods ?? [] })),
    strategies: (s.strategies ?? []).map((x) => ({
      ...x,
      positions: x.positions ?? [],
      trades: x.trades ?? [],
      equity: x.equity ?? [],
      log: x.log ?? [],
      refused: x.refused ?? [],
      refused_count: x.refused_count ?? 0,
    })),
  }
/** "Mixed · seed 7", "Past days · 17 Dec – 18 Dec". */
export const marketName = (q: SimRequest) =>
  q.source === 'past'
    ? `Past days · ${q.start ? day(q.start) : '?'}${q.end && q.end !== q.start ? ` – ${day(q.end)}` : ''}`
    : `${q.mood ? look(q.mood).name : 'Mixed'}${isTuned(q.tune) ? ', tuned' : ''} · seed ${q.seed}`
export const dayText = (s: Pick<SimState, 'day' | 'day_no' | 'settings'>) =>
  s.settings.source === 'past' ? (s.day ? day(s.day) : '') : `Day ${s.day_no ?? 1} of ${s.settings.days}`

/** What is wrong with the settings, or null. The server checks again. */
export function problem(q: SimRequest, available: string[]): string | null {
  if (!q.strategies.some((s) => available.includes(s))) return 'Pick a strategy'
  if (!(q.capital >= 1000)) return 'Give it at least ₹1,000'
  if (q.source === 'past') {
    if (!q.start || !q.end) return 'Pick the days to replay'
    if (q.start > q.end) return 'The last day is before the first'
    return null
  }
  if (!(Number.isInteger(q.days) && q.days >= 1 && q.days <= 60)) return 'Days: 1 to 60'
  if (!q.mood && q.tune.chances && !Object.values(q.tune.chances).some((c) => c > 0))
    return 'Give at least one mood a chance'
  return Number.isInteger(q.seed) && q.seed >= 0 && q.seed <= 2 ** 31
    ? null
    : 'The seed is a whole number, 0 or more'
}
/** The weekday before `today` (yyyy-mm-dd): the latest day sure to be over. */
export function lastWeekday(today: string) {
  const d = new Date(`${today}T00:00:00Z`)
  do d.setUTCDate(d.getUTCDate() - 1)
  while (d.getUTCDay() % 6 === 0)
  return d.toISOString().slice(0, 10)
}
export const newSeed = () => Math.floor(Math.random() * 9000) + 1
