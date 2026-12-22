// node src/lib/algos.selfcheck.mjs
import assert from 'node:assert/strict'
import { badge, draftOf, lastSet, login, noPrices, openPnl, reason, request } from './algos.ts'

const day = 20441 * 86400
const at = (h, m = 0) => day + h * 3600 + m * 60
const live = (over = {}) => ({
  t: at(11),
  done: false,
  halted: false,
  why: '',
  paused: false,
  quoted: at(11),
  pnl: 0,
  costs: 0,
  orders: 0,
  positions: [],
  trades: [],
  ...over,
})
const algo = (over = {}) => ({
  strategy: 'x',
  defaults: { qty: 1, fast: 9, cost_bps: 3 },
  status: 'running',
  step: null,
  error: null,
  settings: null,
  live: live(),
  log: [],
  pausing: false,
  ...over,
})
const text = (a, now = at(11)) => badge(a, now).text

// prices: quiet only counts from the open, and never before or after the session
assert.equal(noPrices(live(), at(11) + 59), null)
assert.equal(noPrices(live(), at(11, 3)), 'No prices for 3 min')
assert.equal(noPrices(live({ quoted: 0 }), at(9, 15) + 30), null)
assert.equal(noPrices(live({ quoted: 0 }), at(9, 17)), 'No prices for 2 min')
assert.equal(noPrices(live({ quoted: 0 }), at(8)), null)
assert.equal(noPrices(live({ quoted: at(15, 20) }), at(16)), null)

assert.equal(text(algo()), 'Running')
assert.equal(text(algo({ live: live({ t: at(8) }) }), at(8)), 'Waiting for 09:15')
assert.equal(text(algo({ pausing: true })), 'Paused')
assert.equal(text(algo(), at(11) + 30), 'Not responding')
assert.equal(text(algo({ live: live({ t: at(11, 5) }) }), at(11, 5)), 'No prices')
assert.equal(text(algo({ live: live({ halted: true, why: 'max loss hit, pnl -2001' }) })), 'Closed for today')
assert.equal(text(algo({ live: null })), 'Running')
assert.equal(text(algo({ status: 'off', live: null, error: 'x' })), "Didn't start")

assert.match(reason(algo({ status: 'crashed', live: live({ positions: [['A', 1, 1, 1, 0]] }) })), /holding/)
assert.match(reason(algo({ live: live({ halted: true, why: 'max loss hit, pnl -2001' }) })), /loss limit/)
assert.equal(reason(algo({ live: live({ halted: true, why: 'square-off time' }) })), null)
assert.equal(openPnl(['A', -10, 100, 98, 0]), 20)

const token = (iso, now) => login({ now, token: { set: true, until: iso } })
assert.equal(login({ now: at(9), token: { set: false, until: null } }).ok, false)
const iso = (h, m, d = 0) => new Date((at(h, m) + d * 86400 - 19800) * 1000).toISOString()
assert.deepEqual(token(iso(13, 10), at(9)), { text: 'Dhan login ends at 13:10, before the close', ok: false })
assert.equal(token(iso(8, 0, 1), at(9)).ok, true)
assert.equal(token(iso(15, 31), at(9)).ok, true)
assert.equal(token(iso(8, 0), at(9)).text, 'Dhan login expired')

const d = draftOf(algo())
assert.deepEqual(d.params, { qty: '1', fast: '9' }) // costs are the server's
assert.equal(request(d).wrong, 'Add at least one stock')
const ok = { ...d, symbols: ['INFY'] }
assert.deepEqual(request(ok).ok, {
  symbols: ['INFY'],
  interval: '5m',
  params: { qty: 1, fast: 9 },
  max_loss: 2000,
  max_qty: 100,
  max_orders: 40,
})
assert.match(request({ ...ok, params: { qty: '' } }).wrong, /qty needs a number/)
assert.match(request({ ...ok, params: { qty: '500' } }).wrong, /more than the 100 shares/)
assert.ok(request({ ...ok, params: { qty: '500', risk_rs: '200' } }).ok)
assert.match(request({ ...ok, max_loss: '0' }).wrong, /loss limit/)
const saved = draftOf(
  algo({
    settings: {
      symbols: ['TCS'],
      interval: '15m',
      params: { qty: 7 },
      max_loss: 500,
      max_qty: 9,
      max_orders: 4,
      day: '',
    },
  }),
)
assert.deepEqual(
  [saved.symbols, saved.interval, saved.params, saved.max_loss],
  [['TCS'], '15m', { qty: '7', fast: '9' }, '500'],
)
// starting together: what ran on the latest day, less what is running or finished
const ran = (strategy, day, status = 'off') => algo({ strategy, status, settings: day && { day } })
const names = (...list) => lastSet(list).map((a) => a.strategy)
assert.deepEqual(
  names(ran('a', '2026-12-18'), ran('b', '2026-11-02'), ran('c', null), ran('d', '2026-12-18')),
  ['a', 'd'],
)
assert.deepEqual(
  names(ran('a', '2026-12-18', 'running'), ran('b', '2026-12-18', 'done'), ran('c', '2026-12-18', 'crashed')),
  ['c'],
)
assert.deepEqual(names(ran('a', null)), [])
console.log('algos ok')
{
  // the phone's tabs
  const { holdingsOf, tradesOf, activityOf, scheduleOf } = await import('./algos.ts')
  const a = {
    strategy: 'ema',
    live: live({
      positions: [
        ['TCS', 5, 3000, 3010, at(10, 35)],
        ['INFY', -2, 1500, 1490, 0],
      ],
      trades: [
        ['SBIN', at(9, 30), at(10, 0), 10, 800, 810, 100],
        ['ITC', at(11), at(11, 30), -4, 400, 405, -20],
      ],
    }),
  }
  const b = { strategy: 'pull', live: live({ trades: [['HDFC', 0, at(12), 1, 100, 90, -10]] }) }
  const h = holdingsOf([a, b, { strategy: 'off', live: null }])
  assert.deepEqual(
    [h.rows.map((r) => r.sym), h.inUse, h.pnl, h.rows[0].algo],
    [['TCS', 'INFY'], 18000, 70, 'ema'],
  )
  const t = tradesOf([a, b])
  assert.deepEqual([t.rows.map((r) => r.sym), t.wins, t.losses, t.pnl], [['HDFC', 'ITC', 'SBIN'], 1, 2, 70])
  assert.deepEqual(
    tradesOf([a, b], 'pull').rows.map((r) => r.sym),
    ['HDFC'],
  )
  const act = activityOf([a, b])
  assert.equal(act[0].text, 'pull sold 1 HDFC at 90')
  assert.equal(act[0].pnl, -10)
  assert.ok(act.some((x) => x.text === 'ema bought 5 TCS at 3,000'))
  assert.ok(act.some((x) => x.text === 'ema bought back 4 ITC at 405'))
  assert.ok(
    !act.some((x) => /HDFC at 100/.test(x.text)),
    'an entry from before a restart has no time: left out',
  )
  assert.equal(act.length, 6)
  const s = scheduleOf(at(9, 10), true, null)
  assert.deepEqual(
    s.slice(0, 3).map((x) => [x.time, x.past, x.next]),
    [
      ['08:50', true, false],
      ['09:05', true, false],
      ['09:15', false, true],
    ],
  )
  assert.equal(scheduleOf(at(9, 10), false, null)[0].what, 'Market opens')
  assert.ok(scheduleOf(at(9, 10), true, 'The market is closed today').every((x) => !x.past && !x.next))
  console.log('phone tabs ok')
}
{
  // levels on a position's chart
  const { levelOk, riskReward, holdingsOf, activityOf } = await import('./algos.ts')
  const long = { qty: 30, avg: 3350, last: 3362 },
    short = { qty: -10, avg: 500, last: 495 }
  assert.ok(levelOk('stop', 3310, long) && !levelOk('stop', 3370, long) && !levelOk('stop', 2500, long))
  assert.ok(levelOk('target', 3430, long) && !levelOk('target', 3360, long))
  assert.ok(levelOk('stop', 510, short) && !levelOk('stop', 490, short) && levelOk('target', 480, short))
  assert.ok(!levelOk('stop', NaN, long))
  assert.deepEqual(riskReward(long, 3310, 3430), { risk: 1200, reward: 2400, r: 2 })
  assert.deepEqual(riskReward(short, 510, 480), { risk: 100, reward: 200, r: 2 })
  assert.equal(riskReward(long, null, 3430).r, null)
  const a = {
    strategy: 'x',
    levels: { TCS: { stop: 3300, target: null } },
    live: {
      positions: [
        ['TCS', 1, 3350, 3360, 0, 3200, 3500],
        ['INFY', 1, 1500, 1500, 0, 0, 1600],
      ],
      trades: [],
    },
  }
  const h = holdingsOf([a]).rows
  assert.deepEqual(
    h.map((r) => [r.sym, r.stop, r.target]),
    [
      ['TCS', 3300, 3500],
      ['INFY', null, 1600],
    ],
  )
  const act = activityOf(
    [a],
    [
      { t: 1, who: 'you', what: 'paused x' },
      { t: 2, who: 'auto', what: 'Auto start: x' },
    ],
  )
  assert.deepEqual(
    act.map((x) => [x.text, x.kind]),
    [
      ['Auto start: x', 'sys'],
      ['You paused x', 'sys'],
    ],
  )
  console.log('levels ok')
}
