// What the Algos page (Algos.tsx) says about an algo, as plain functions. Checked by algos.selfcheck.mjs.
// Every time is IST-shifted seconds, as the engine writes them: t % 86400 is the time of day.
import type { Algo, AlgoLive, AlgoStart, AlgosState } from '@/services/api'

export const AWAKE: Algo['status'][] = ['preparing', 'running', 'stopping']
const OPEN = 9 * 3600 + 15 * 60
const CLOSE = 15 * 3600 + 30 * 60

export const clock = (t: number) => new Date(t * 1000).toISOString().slice(11, 16)

/** "No prices for 2 min": the laptop's internet or Dhan's feed is down, so nothing can be traded or
 *  closed. Null while all is well, before the open, and in the first minute after it. */
export function noPrices(live: AlgoLive, now: number): string | null {
  const tod = now % 86400
  if (live.done || tod < OPEN + 60 || tod >= CLOSE) return null
  const today = now - tod + OPEN
  const quiet = now - Math.max(live.quoted, today)
  return quiet < 60 ? null : `No prices for ${Math.floor(quiet / 60)} min`
}

/** The badge: what it is doing, in a few words, and how worried to be. */
export function badge(a: Algo, now: number): { text: string; tone: 'good' | 'warn' | 'bad' | 'quiet' } {
  const live = a.live
  if (a.status === 'off')
    return a.error ? { text: "Didn't start", tone: 'bad' } : { text: 'Off', tone: 'quiet' }
  if (a.status === 'preparing') return { text: 'Getting ready', tone: 'quiet' }
  if (a.status === 'stopping') return { text: 'Closing everything', tone: 'warn' }
  if (a.status === 'crashed') return { text: 'Stopped by itself', tone: 'bad' }
  if (a.status === 'done') return { text: 'Finished for today', tone: 'quiet' }
  // a status that isn't being rewritten means the engine hangs: what it last said may be wrong by now
  if (live && now - live.t > 20) return { text: 'Not responding', tone: 'bad' }
  if (live && noPrices(live, now)) return { text: 'No prices', tone: 'bad' }
  if (live?.halted)
    return {
      text: 'Closed for today',
      tone: live.why === 'square-off time' ? 'quiet' : 'warn',
    }
  if (a.pausing) return { text: 'Paused', tone: 'warn' }
  return now % 86400 < OPEN ? { text: 'Waiting for 09:15', tone: 'quiet' } : { text: 'Running', tone: 'good' }
}

/** Why it isn't trading, as a sentence, or null. */
export function reason(a: Algo): string | null {
  if (a.error) return a.error
  if (a.status === 'preparing') return a.step
  if (a.status === 'crashed')
    return a.live?.positions.length
      ? 'It stopped while holding stocks. Start it again: it picks up where it was.'
      : 'It stopped unexpectedly. Start it again, or look at the log.'
  const why = a.live?.halted ? a.live.why : ''
  if (why.startsWith('max loss')) return 'It reached its loss limit, so it closed everything for today.'
  if (why === 'stop signal') return 'You stopped it. It can start again on the next trading day.'
  if (why && why !== 'square-off time') return `It stopped itself: ${why}.`
  return null
}

/** What the open positions are worth against what they cost. */
export const openPnl = ([, qty, avg, last]: AlgoLive['positions'][number]) => qty * (last - avg)

/** The Dhan login: fine, missing, or ending before the close (a run can't outlive it). */
export function login(s: Pick<AlgosState, 'token' | 'now'>): {
  text: string
  ok: boolean
} {
  if (!s.token.set) return { text: 'No Dhan login saved', ok: false }
  if (!s.token.until) return { text: 'Dhan login saved', ok: true }
  const until = Math.floor(Date.parse(s.token.until) / 1000) + 19800
  if (until <= s.now) return { text: 'Dhan login expired', ok: false }
  const day = (t: number) => Math.floor(t / 86400)
  if (day(until) > day(s.now)) return { text: 'Dhan login good for today', ok: true }
  return until % 86400 >= CLOSE
    ? { text: 'Dhan login good for today', ok: true }
    : {
        text: `Dhan login ends at ${clock(until)}, before the close`,
        ok: s.now % 86400 >= CLOSE,
      }
}

/** The ones to start together: whatever ran on the latest day anything did, and can start now. */
export function lastSet(algos: Algo[]): Algo[] {
  const day = algos.reduce((d, a) => (a.settings && a.settings.day > d ? a.settings.day : d), '')
  return algos.filter(
    (a) => day && a.settings?.day === day && !AWAKE.includes(a.status) && a.status !== 'done',
  )
}

export type Draft = {
  symbols: string[]
  interval: AlgoStart['interval']
  params: Record<string, string>
  max_loss: string
  max_qty: string
  max_orders: string
}

/** The form as it opens: last time's settings over the strategy's own defaults. */
export function draftOf(a: Pick<Algo, 'settings' | 'defaults'>): Draft {
  const s = a.settings
  const params = Object.entries(a.defaults).filter(([k]) => k !== 'cost_bps')
  return {
    symbols: s?.symbols ?? [],
    interval: s?.interval ?? '5m',
    params: Object.fromEntries(params.map(([k, v]) => [k, String(s?.params[k] ?? v)])),
    max_loss: String(s?.max_loss ?? 2000),
    max_qty: String(s?.max_qty ?? 100),
    max_orders: String(s?.max_orders ?? 40),
  }
}

/** The request the form makes, or what is wrong with it. */
export function request(d: Draft): { ok: AlgoStart } | { wrong: string } {
  const num = (v: string) => (v.trim() === '' ? Number.NaN : Number(v))
  if (!d.symbols.length) return { wrong: 'Add at least one stock' }
  const params = Object.fromEntries(Object.entries(d.params).map(([k, v]) => [k, num(v)]))
  const bad = Object.keys(params).find((k) => !Number.isFinite(params[k]))
  if (bad) return { wrong: `${bad} needs a number` }
  const [max_loss, max_qty, max_orders] = [num(d.max_loss), num(d.max_qty), num(d.max_orders)]
  if (!(max_loss > 0)) return { wrong: 'Set a loss limit above 0' }
  if (!(Number.isInteger(max_qty) && max_qty > 0)) return { wrong: 'Set the most shares per order' }
  if (!(Number.isInteger(max_orders) && max_orders > 0)) return { wrong: 'Set the most orders per day' }
  // the engine refuses a bigger order rather than shrinking it, so it would silently never trade
  if (!(params.risk_rs > 0) && params.qty > max_qty)
    return {
      wrong: `qty is ${params.qty}, more than the ${max_qty} shares allowed per order`,
    }
  return {
    ok: {
      symbols: d.symbols,
      interval: d.interval,
      params,
      max_loss,
      max_qty,
      max_orders,
    },
  }
}

// ---- the phone's tabs: positions, trades, activity, what's next ---------------------------------------
export type Holding = {
  algo: string
  sym: string
  qty: number
  avg: number
  last: number
  since: number
  pnl: number
  /** set from the phone (or reported by the engine); null = none */
  stop: number | null
  target: number | null
}
/** Every open position across the algos, biggest first, with the money in use. */
export function holdingsOf(algos: Algo[]): {
  rows: Holding[]
  inUse: number
  pnl: number
} {
  const rows = algos
    .flatMap((a) =>
      (a.live?.positions ?? []).map(([sym, qty, avg, last, since, stop, target]) => ({
        algo: a.strategy,
        sym,
        qty,
        avg,
        last,
        since,
        pnl: qty * (last - avg),
        // what the phone saved wins: the engine reads it within a second, and an older engine never reports it
        stop: a.levels?.[sym]?.stop ?? (stop || null),
        target: a.levels?.[sym]?.target ?? (target || null),
      })),
    )
    .sort((x, y) => Math.abs(y.qty * y.avg) - Math.abs(x.qty * x.avg))
  return {
    rows,
    inUse: rows.reduce((s, r) => s + Math.abs(r.qty * r.avg), 0),
    pnl: rows.reduce((s, r) => s + r.pnl, 0),
  }
}

export type Done = {
  algo: string
  sym: string
  at: number
  out: number
  qty: number
  pin: number
  pout: number
  pnl: number
}
/** Today's finished trades, newest first, and how they went. `only`: one algo. */
export function tradesOf(algos: Algo[], only: string | null = null) {
  const rows: Done[] = algos
    .filter((a) => !only || a.strategy === only)
    .flatMap((a) =>
      (a.live?.trades ?? []).map(([sym, at, out, qty, pin, pout, pnl]) => ({
        algo: a.strategy,
        sym,
        at,
        out,
        qty,
        pin,
        pout,
        pnl,
      })),
    )
    .sort((x, y) => y.out - x.out)
  const wins = rows.filter((r) => r.pnl > 0).length
  return {
    rows,
    wins,
    losses: rows.length - wins,
    pnl: rows.reduce((s, r) => s + r.pnl, 0),
  }
}

const n = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 })
/** Today's timeline in plain words, newest first: every entry and exit the algos report. */
export type Event = { t: number; text: string; pnl: number | null; kind: 'buy' | 'sell' | 'sys' }
export function activityOf(algos: Algo[], actions: AlgosState['actions'] = []): Event[] {
  const out: Event[] = actions.map((x) => ({
    t: x.t,
    text: x.who === 'you' ? `You ${x.what}` : x.what,
    pnl: null,
    kind: 'sys',
  }))
  for (const a of algos) {
    for (const [sym, at, exit, qty, pin, pout, pnl] of a.live?.trades ?? []) {
      const long = qty > 0
      if (at)
        out.push({
          t: at,
          text: `${a.strategy} ${long ? 'bought' : 'sold short'} ${Math.abs(qty)} ${sym} at ${n(pin)}`,
          pnl: null,
          kind: 'buy',
        })
      out.push({
        t: exit,
        text: `${a.strategy} ${long ? 'sold' : 'bought back'} ${Math.abs(qty)} ${sym} at ${n(pout)}`,
        pnl,
        kind: 'sell',
      })
    }
    for (const [sym, qty, avg, , since] of a.live?.positions ?? [])
      if (since)
        out.push({
          t: since,
          text: `${a.strategy} ${qty > 0 ? 'bought' : 'sold short'} ${Math.abs(qty)} ${sym} at ${n(avg)}`,
          pnl: null,
          kind: 'buy',
        })
  }
  return out.sort((x, y) => y.t - x.t)
}

/** The day's fixed times (IST), each marked past or not. `auto`: an algo starts by itself. */
export function scheduleOf(now: number, auto: boolean, closed: string | null) {
  const tod = now % 86400
  const at = (h: number, m: number) => h * 3600 + m * 60
  const items: [number, string][] = [
    ...(auto
      ? ([
          [at(8, 50), 'Laptop kept awake'],
          [at(9, 5), 'Auto start'],
        ] as [number, string][])
      : []),
    [at(9, 15), 'Market opens'],
    [at(14, 30), 'Last auto start; no new pullback trades'],
    [at(15, 0), 'Algos start closing trades'],
    [at(15, 15), 'Everything still open is closed'],
    [at(15, 30), 'Market closes'],
  ]
  return items
    .map(([t, what]) => ({
      time: clock(t),
      what,
      past: !closed && tod >= t,
      next: false,
    }))
    .map((x, i, all) => ({
      ...x,
      next: !closed && !x.past && (i === 0 || all[i - 1].past),
    }))
}

/** A stop or target the engine would accept: on the right side of the price now, within 20% of the buy. */
export function levelOk(
  kind: 'stop' | 'target',
  v: number,
  h: Pick<Holding, 'qty' | 'avg' | 'last'>,
): boolean {
  if (!Number.isFinite(v) || v <= 0 || Math.abs(v / h.avg - 1) > 0.2) return false
  const below = (kind === 'stop') === h.qty > 0
  return below ? v < h.last : v > h.last
}
/** Risk to the stop and reward to the target in rupees, and the reward in units of risk. */
export function riskReward(h: Pick<Holding, 'qty' | 'avg'>, stop: number | null, target: number | null) {
  const q = Math.abs(h.qty),
    long = h.qty > 0
  const risk = stop == null ? null : (long ? h.avg - stop : stop - h.avg) * q
  const reward = target == null ? null : (long ? target - h.avg : h.avg - target) * q
  return { risk, reward, r: risk && reward && risk > 0 ? reward / risk : null }
}
