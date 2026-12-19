// What a list of engine trades says: whether it was worth trading after costs, where the money went
// (entry hour, exit reason, stock), and how the engine's own fills differ from the backtest of the
// same day. Pure; asserted by tradeInsights.selfcheck.mjs.
import type { RunBucket, RunTrade } from '@/lib/engine'

// --- worth trading? --------------------------------------------------------------------------------

/** Below this many trades a result is mostly luck, whichever way it went. */
const ENOUGH = 30
export type Worth = { tone: 'yes' | 'no' | 'wait'; title: string; why: string }

export function worthTrading(s: { gross: number; costs: number; net: number; trades: number }): Worth {
  if (!s.trades) return { tone: 'wait', title: 'Nothing to judge yet', why: 'It made no trades.' }
  if (s.trades < ENOUGH)
    return {
      tone: 'wait',
      title: 'Too early to say',
      why: `Only ${s.trades} trade${s.trades === 1 ? '' : 's'}. Wait for at least ${ENOUGH}.`,
    }
  if (s.gross <= 0)
    return { tone: 'no', title: 'Not worth trading', why: 'It loses money even before costs.' }
  if (s.net <= 0) return { tone: 'no', title: 'Not worth trading', why: 'Costs are bigger than the profit.' }
  const share = Math.round((100 * s.costs) / s.gross)
  if (share > 50)
    return {
      tone: 'wait',
      title: 'Barely worth it',
      why: `Costs take ${share}% of the profit, so a small slip turns it into a loss.`,
    }
  return {
    tone: 'yes',
    title: 'Worth trading so far',
    why: `It keeps ${100 - share}% of the profit after costs.`,
  }
}

// --- where the money went --------------------------------------------------------------------------

const DAY = 86400
const CLOSING = 15 * 3600 // strategies go flat on the 15:00 bar, so those exits fill after it

/** Engine trades don't say why they closed, so this reads it off the exit time and the result.
 *  `target`: the strategy has a profit target and a stop; others exit on a signal. */
export function exitReason(t: RunTrade, target: boolean): string {
  const sameDay = Math.floor(t[1] / DAY) === Math.floor(t[2] / DAY)
  if (sameDay && t[2] % DAY > CLOSING) return 'Day end'
  if (target) return t[6] > 0 ? 'Target' : 'Stop'
  return t[6] > 0 ? 'In profit' : 'At a loss'
}

function group(trades: RunTrade[], nets: number[], labelOf: (t: RunTrade) => string): RunBucket[] {
  const by = new Map<string, { n: number; net: number; wins: number }>()
  trades.forEach((t, i) => {
    const b = by.get(labelOf(t)) ?? { n: 0, net: 0, wins: 0 }
    b.n++
    b.net += nets[i]
    if (nets[i] > 0) b.wins++
    by.set(labelOf(t), b)
  })
  return [...by].map(([label, b], key) => ({
    key,
    label,
    trades: b.n,
    net: b.net,
    winRate: (100 * b.wins) / b.n,
  }))
}

/** After-cost results by entry hour (in clock order), exit reason and stock (worst first). */
export function breakdown(trades: RunTrade[], nets: number[], target: boolean) {
  const worst = (a: RunBucket, b: RunBucket) => a.net - b.net
  const hour = (t: RunTrade) => `${new Date(t[1] * 1000).toISOString().slice(11, 13)}:00`
  return {
    hour: group(trades, nets, hour).sort((a, b) => a.label.localeCompare(b.label)),
    exit: group(trades, nets, (t) => exitReason(t, target)).sort(worst),
    stock: group(trades, nets, (t) => t[0]).sort(worst),
  }
}

// --- the engine's fills against the backtest's -------------------------------------------------------

/** Entries further apart than this are two different trades, not one that came late. */
const SAME_TRADE = 60 * 60
/** Bars close and orders travel: a minute or so apart is on time. */
const LATE_MIN = 2

export type TradePair = {
  symbol: string
  kind: 'both' | 'missed' | 'extra'
  own: RunTrade | null
  test: RunTrade | null
  /** minutes the entry came after the backtest's; negative = before it */
  late: number
  /** ₹ lost to a worse price than the backtest's at entry and at exit; negative = a better one */
  entryWorse: number
  exitWorse: number
  /** own result minus the backtest's, before costs */
  diff: number
}

/** Pairs each backtest trade with the nearest entry the engine made in that stock, same direction. */
export function matchTrades(own: RunTrade[], test: RunTrade[]): TradePair[] {
  const all = test
    .flatMap((t, i) =>
      own.flatMap((o, j) =>
        o[0] === t[0] && Math.sign(o[3]) === Math.sign(t[3]) && Math.abs(o[1] - t[1]) <= SAME_TRADE
          ? [{ i, j, gap: Math.abs(o[1] - t[1]) }]
          : [],
      ),
    )
    .sort((a, b) => a.gap - b.gap)
  const ofTest = new Map<number, number>()
  const used = new Set<number>()
  for (const { i, j } of all)
    if (!ofTest.has(i) && !used.has(j)) {
      ofTest.set(i, j)
      used.add(j)
    }
  const none = { late: 0, entryWorse: 0, exitWorse: 0 }
  const rows = test.map((t, i): TradePair => {
    const j = ofTest.get(i)
    if (j === undefined) return { symbol: t[0], kind: 'missed', own: null, test: t, ...none, diff: -t[6] }
    const o = own[j]
    return {
      symbol: t[0],
      kind: 'both',
      own: o,
      test: t,
      late: Math.round((o[1] - t[1]) / 60),
      entryWorse: (o[4] - t[4]) * o[3], // signed qty: paying more is worse for a long, better for a short
      exitWorse: (t[5] - o[5]) * o[3],
      diff: o[6] - t[6],
    }
  })
  own.forEach((o, j) => {
    if (!used.has(j)) rows.push({ symbol: o[0], kind: 'extra', own: o, test: null, ...none, diff: o[6] })
  })
  return rows.sort((a, b) => a.diff - b.diff)
}

/** What was different about one trade, in words. Differences under ₹1 don't count. */
export function pairNotes(p: TradePair): string[] {
  if (p.kind === 'missed') return ['Missed']
  if (p.kind === 'extra') return ['Not in the backtest']
  const out: string[] = []
  if (Math.abs(p.late) >= LATE_MIN) out.push(`${Math.abs(p.late)} min ${p.late > 0 ? 'late' : 'early'}`)
  if (p.entryWorse >= 1) out.push('worse entry price')
  if (p.exitWorse >= 1) out.push('worse exit price')
  if (Math.abs(p.own![3]) !== Math.abs(p.test![3]))
    out.push(`${Math.abs(p.own![3])} shares, not ${Math.abs(p.test![3])}`)
  return out.length ? out : ['Same']
}

export const isLate = (p: TradePair) => p.kind === 'both' && p.late >= LATE_MIN
