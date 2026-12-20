// node src/lib/tradeInsights.selfcheck.mjs
import assert from 'node:assert/strict'
import { breakdown, exitReason, isLate, matchTrades, pairNotes, worthTrading } from './tradeInsights.ts'

const w = (gross, costs, trades = 50) => worthTrading({ gross, costs, net: gross - costs, trades })
assert.equal(w(1000, 100).tone, 'yes')
assert.match(w(1000, 100).why, /90%/)
assert.match(w(-10, 100).why, /before costs/)
assert.match(w(100, 200).why, /bigger than the profit/)
assert.equal(w(100, 60).title, 'Barely worth it')
assert.equal(w(1000, 1, 5).title, 'Too early to say')
assert.equal(w(0, 0, 0).tone, 'wait')

const at = (h, m, day = 1) => day * 86400 + h * 3600 + m * 60
const t = (sym, from, to, qty, a, b) => [sym, from, to, qty, a, b, (b - a) * qty]
assert.equal(exitReason(t('A', at(9, 30), at(10, 0), 1, 10, 11), true), 'Target')
assert.equal(exitReason(t('A', at(9, 30), at(15, 0), 1, 10, 9), true), 'Stop', 'decided on the 14:55 bar')
assert.equal(exitReason(t('A', at(9, 30), at(15, 5), 1, 10, 11), true), 'Day end')
assert.equal(exitReason(t('A', at(9, 30), at(15, 15, 3), 1, 10, 11), false), 'In profit', 'held for days')

const trades = [
  t('A', at(9, 30), at(10, 0), 1, 10, 30),
  t('B', at(9, 45), at(10, 0), 1, 50, 10),
  t('B', at(13, 0), at(15, 5), 1, 10, 15),
]
const b = breakdown(
  trades,
  trades.map((x) => x[6] - 1),
  true,
)
assert.deepEqual(
  b.hour.map((x) => [x.label, x.trades, x.net]),
  [
    ['09:00', 2, -22],
    ['13:00', 1, 4],
  ],
)
assert.deepEqual(
  b.stock.map((x) => x.label),
  ['B', 'A'],
  'worst first',
)
assert.equal(b.exit[0].label, 'Stop')
assert.equal(
  b.stock.reduce((s, x) => s + x.net, 0),
  b.exit.reduce((s, x) => s + x.net, 0),
)

const test = [
  t('A', at(10, 0), at(11, 0), 10, 100, 110),
  t('B', at(10, 0), at(11, 0), 10, 100, 105),
  t('A', at(13, 0), at(14, 0), 10, 100, 101),
]
const own = [
  t('A', at(10, 6), at(11, 0), 10, 101, 110),
  t('C', at(10, 0), at(11, 0), 5, 10, 9),
  t('A', at(13, 0), at(14, 0), 10, 100, 101),
]
const m = matchTrades(own, test)
const of = (s, k) => m.find((p) => p.symbol === s && p.kind === k)
assert.deepEqual([m.length, of('B', 'missed').diff, of('C', 'extra').diff], [4, -50, -5])
const late = m.find((p) => p.late === 6)
assert.deepEqual([late.entryWorse, late.exitWorse, late.diff, isLate(late)], [10, 0, -10, true])
assert.deepEqual(pairNotes(late), ['6 min late', 'worse entry price'])
assert.deepEqual(pairNotes(m.find((p) => p.kind === 'both' && p.late === 0)), ['Same'])
assert.equal(
  m.reduce((s, p) => s + p.diff, 0),
  own.reduce((s, x) => s + x[6], 0) - test.reduce((s, x) => s + x[6], 0),
  'the gap is fully explained',
)
// a short that sold lower got the worse price; opposite directions are never the same trade
assert.equal(
  matchTrades([t('A', at(10, 0), at(11, 0), -10, 99, 90)], [t('A', at(10, 0), at(11, 0), -10, 100, 90)])[0]
    .entryWorse,
  10,
)
assert.equal(
  matchTrades([t('A', at(10, 0), at(11, 0), -1, 99, 90)], [t('A', at(10, 0), at(11, 0), 1, 99, 90)]).length,
  2,
)

console.log('trade insights selfcheck passed')
