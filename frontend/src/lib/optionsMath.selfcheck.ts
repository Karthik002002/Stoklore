// node src/lib/optionsMath.selfcheck.ts
import assert from 'node:assert/strict'
import type { Leg, Market } from './optionsMath.ts'
import {
  breakevens,
  curves,
  decodeLegs,
  encodeLegs,
  extremes,
  fromTemplate,
  greeks,
  netPremium,
  pnl,
  price,
  probProfit,
  strategyGreeks,
} from './optionsMath.ts'

const near = (a: number, b: number, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`)

// Black-76 textbook (S=100, r=5%, T=1, vol=20%, F = S e^rT): call 10.4506, put 5.5735 - same as options_math.py
const F = 100 * Math.exp(0.05)
near(price('CE', F, 100, 1, 0.05, 0.2), 10.4506)
near(price('PE', F, 100, 1, 0.05, 0.2), 5.5735)
const g = greeks('CE', F, 100, 1, 0.05, 0.2, 100)
near(g.delta, 0.6368)
near(g.gamma, 0.018762, 1e-5)
near(g.vega, 0.3752)

// a flat market: spot 1000, no carry, lot 50, as of 2026-01-01, expiry 2026-01-31
const m: Market = { spot: 1000, rate: 0, asof: '2026-01-01', lot: () => 50, basis: () => 1 }
const E = '2026-01-31'
const leg = (
  side: 'buy' | 'sell',
  kind: 'CE' | 'PE' | 'FUT',
  strike: number,
  entry: number,
  lots = 1,
  expiry = E,
): Leg => ({
  side,
  kind,
  strike,
  expiry,
  lots,
  entry,
  iv: 20,
})

// long call 1000 @ 20: loses the premium below 1000, breakeven 1020, unlimited upside
let legs = [leg('buy', 'CE', 1000, 20)]
near(pnl(legs, 900, E, m), -20 * 50)
near(pnl(legs, 1100, E, m), 80 * 50)
let c = curves(legs, m, 800, 1200, E)
let be = breakevens(c.xs, c.expiry)
assert.equal(be.length, 1)
near(be[0], 1020, 0.01)
let x = extremes(legs, m)
assert.equal(x.maxProfit, null)
near(x.maxLoss!, -1000)
near(netPremium(legs, m), -1000)

// short straddle 1000 @ 20 + 20: credit 2000, breakevens 960 / 1040, max profit 2000, unlimited loss up
legs = [leg('sell', 'CE', 1000, 20), leg('sell', 'PE', 1000, 20)]
c = curves(legs, m, 800, 1200, E)
be = breakevens(c.xs, c.expiry)
assert.equal(be.length, 2)
near(be[0], 960, 0.01)
near(be[1], 1040, 0.01)
x = extremes(legs, m)
near(x.maxProfit!, 2000)
assert.equal(x.maxLoss, null)
near(netPremium(legs, m), 2000)

// bull call spread 1000/1100 @ 40 - 10: debit 1500, max profit (100 - 30) * 50 = 3500, max loss 1500, both bounded
legs = [leg('buy', 'CE', 1000, 40), leg('sell', 'CE', 1100, 10)]
x = extremes(legs, m)
near(x.maxProfit!, 3500)
near(x.maxLoss!, -1500)

// iron condor: four legs, bounded both ways
legs = [
  leg('sell', 'CE', 1050, 15),
  leg('buy', 'CE', 1100, 5),
  leg('sell', 'PE', 950, 15),
  leg('buy', 'PE', 900, 5),
]
x = extremes(legs, m)
near(x.maxProfit!, 20 * 50)
near(x.maxLoss!, -(50 - 20) * 50)

// a call calendar with carry (far forward 0.5% below spot) is bounded both ways - not "unlimited"
{
  const mc: Market = { ...m, basis: (e) => (e === E ? 1 : 0.995) }
  const cal = [leg('sell', 'CE', 1000, 20), leg('buy', 'CE', 1000, 35, 1, '2026-03-31')]
  const xc = extremes(cal, mc)
  assert.ok(
    xc.maxProfit != null && xc.maxLoss != null && xc.maxLoss < 0 && xc.maxProfit > 0,
    JSON.stringify(xc),
  )
}

// a long future: delta = quantity, P&L linear, unlimited profit up
legs = [leg('buy', 'FUT', 0, 1000)]
near(pnl(legs, 1010, E, m), 500)
near(strategyGreeks(legs, 1000, m.asof, m).delta, 50)
assert.equal(extremes(legs, m).maxProfit, null)

// straddle Greeks: long ATM straddle is ~delta-neutral, long gamma and vega, short theta
const sg = strategyGreeks([leg('buy', 'CE', 1000, 20), leg('buy', 'PE', 1000, 20)], 1000, m.asof, m)
assert.ok(Math.abs(sg.delta) < 5 && sg.gamma > 0 && sg.vega > 0 && sg.theta < 0, JSON.stringify(sg))

// before expiry the target-date curve sits above the expiry curve for a long option (time value)
legs = [leg('buy', 'CE', 1000, 20)]
c = curves(legs, m, 900, 1100, '2026-01-15')
assert.ok(c.target[100] > c.expiry[100])

// probability of profit: a short straddle priced fairly has POP around 55-60%; a long one the rest
const fair = price('CE', 1000, 1000, 30 / 365, 0, 0.2)
const pShort = probProfit([leg('sell', 'CE', 1000, fair), leg('sell', 'PE', 1000, fair)], m, 20)!
const pLong = probProfit([leg('buy', 'CE', 1000, fair), leg('buy', 'PE', 1000, fair)], m, 20)!
assert.ok(pShort > 0.5 && pShort < 0.65, String(pShort))
near(pShort + pLong, 1, 0.01)

// templates resolve around ATM; a calendar needs a far expiry
const strikes = [900, 950, 1000, 1050, 1100, 1150, 1200, 1250, 1300, 1350, 1400]
const ic = fromTemplate('iron_condor', strikes, 1000, E, undefined)!
assert.deepEqual(
  ic.map((l) => l.strike),
  [1200, 1400, 900, 900],
) // clamped at the low end
assert.equal(fromTemplate('calendar', strikes, 1000, E, undefined), null)
assert.deepEqual(
  fromTemplate('calendar', strikes, 1000, E, '2026-02-28')!.map((l) => l.expiry),
  [E, '2026-02-28'],
)

// URL round trip; junk is dropped
const enc = encodeLegs([leg('sell', 'PE', 950, 12.5, 2)])
assert.deepEqual(decodeLegs(enc), [
  { side: 'sell', kind: 'PE', strike: 950, expiry: E, lots: 2, entry: 12.5, iv: 20 },
])
assert.deepEqual(decodeLegs('x_CE_1_2026-01-01_1_1_,b_XX_1_2026-01-01_1_1_,b_CE_1_bad_1_1_'), [])

console.log('optionsMath: all checks passed')
