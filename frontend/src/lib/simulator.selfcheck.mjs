// node src/lib/simulator.selfcheck.mjs
import assert from 'node:assert/strict'
import * as s from './simulator.ts'

const day = 1_797_552_000 // an IST midnight
assert.equal(s.clock(day + 33_300), '09:15')
assert.equal(s.clock(day + 47_105, true), '13:05:05')
assert.equal(s.progress(day + 33_000), 0)
assert.equal(s.progress(day + s.CLOSE + 60), 1)
assert.equal(s.barOf(day + 33_300 + 299), day + 33_300)
assert.equal(s.money(-0.3), '₹0')
assert.equal(s.money(-123456.7), '−₹1,23,457')
assert.equal(s.money(50, false), '₹50')
assert.equal(s.percent(s.change({ price: 99, prev: 100 })), '−1.00%')
assert.equal(s.change({ price: 99, prev: null }), 0)

assert.deepEqual([0, 1, 2, 3, 4, 5, 9, 10, 15].map(s.gridColumns), [1, 1, 2, 2, 2, 3, 3, 4, 4])

const stock = {
  moods: [
    [0, 60, 'quiet'],
    [60, 70, 'shock'],
  ],
}
assert.equal(s.moodNow(stock), 'shock')
assert.equal(s.moodAt(stock, day + s.OPEN + 59 * 60), 'quiet')
assert.equal(s.moodAt(stock, day + s.OPEN + 71 * 60), null, 'nothing about later')
assert.equal(s.moodNow({ moods: [] }), null)

// older command-line runs kept other settings
const old = s.requestOf({
  strategy: 'x',
  settings: { days: 1, seed: 3, replay: ['2026-12-17', '2026-12-18'], errors: 2 },
})
assert.deepEqual(
  [old.strategies, old.source, old.start, old.end, old.trouble],
  [['x'], 'past', '2026-12-17', '2026-12-18', 'lots'],
)
assert.equal(s.marketName(old), 'Past days · 17 Dec – 18 Dec')
const sim = s.requestOf({
  strategy: 'x',
  settings: { strategies: ['x', 'y'], source: 'sim', days: 5, seed: 7, mood: 'momentum', speed: 0 },
})
assert.equal(s.marketName(sim), 'High momentum · seed 7')
assert.equal(sim.speed, 0, 'Max is kept')
assert.equal(s.isTuned(old.tune), false)
const bent = s.requestOf({ strategy: 'x', settings: { seed: 2, mood: 'crash', tune: { move: 2 } } })
assert.equal(s.marketName(bent), 'Market crash, tuned · seed 2')
assert.equal(bent.tune.volume, 1, 'the rest stay usual')
assert.deepEqual(
  [s.dialText('move', 1), s.dialText('move', 1.5), s.dialText('up', 0.8)],
  ['Usual', '1.5×', '80% up'],
)
assert.deepEqual(
  [
    s.dialWorks('length', 'crash'),
    s.dialWorks('up', 'news'),
    s.dialWorks('up', 'crash'),
    s.dialWorks('length', null),
  ],
  [false, true, false, true],
)
assert.ok(s.problem({ ...sim, mood: null, tune: { ...s.USUAL, chances: { quiet: 0 } } }, ['x']))
assert.equal(s.look('mine').name, 'mine', 'a mood added by hand still shows')
assert.equal(s.dayText({ day_no: 2, settings: sim }), 'Day 2 of 5')

assert.equal(s.problem(sim, ['x']), null)
assert.ok(
  s.problem(sim, ['z']) && s.problem({ ...sim, days: 0 }, ['x']) && s.problem({ ...sim, seed: 1.5 }, ['x']),
)
assert.ok(s.problem({ ...old, start: '2026-12-19' }, ['x']) && s.problem({ ...sim, capital: NaN }, ['x']))
assert.equal(s.lastWeekday('2026-12-21'), '2026-12-18')
assert.equal(s.lastWeekday('2026-12-18'), '2026-12-17')

// the last run can have been saved by an older version
const before = s.cleanState({
  status: 'finished',
  settings: { strategies: ['x'], source: 'sim', days: 1, seed: 7 },
  strategies: [{ name: 'x' }],
})
assert.equal(s.marketName(before.settings), 'Mixed · seed 7')
assert.deepEqual([before.stocks, before.runs, before.strategies[0].trades], [[], {}, []])
assert.equal(s.cleanState(null), null)
assert.equal(s.requestOf({ strategy: 'x', settings: null }).days, 1)
console.log('simulator ok')
