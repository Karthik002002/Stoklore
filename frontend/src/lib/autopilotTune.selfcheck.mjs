// node src/lib/autopilotTune.selfcheck.mjs
import assert from 'node:assert/strict'
import {
  parseTuneValues,
  suggestValues,
  tuneFromJson,
  tuneGrid,
  tunePlan,
  tuneToJson,
  tuneVerdict,
} from './autopilotTune.ts'

const int = { int: true, time: false, min: 2 }
const time = { int: false, time: true, min: null }
const any = { int: false, time: false, min: 0.1 }

assert.deepEqual(parseTuneValues('10, 15 20', int).values, [10, 15, 20])
assert.deepEqual(parseTuneValues('0.1:0.5:0.1', any).values, [0.1, 0.2, 0.3, 0.4, 0.5])
assert.deepEqual(parseTuneValues('1330:1430:30', time).values, [1330, 1400, 1430], 'minutes, never 13:60')
assert.deepEqual(parseTuneValues('14:15', time).values, [1415])
for (const [text, rule] of [
  ['abc', int],
  ['1', int],
  ['10.5', int],
  ['5:1:1', any],
  ['1:2', any],
  ['1360', time],
  ['1:1000:1', any],
  ['1:5:0', any],
])
  assert.ok(parseTuneValues(text, rule).error, text)

assert.deepEqual(suggestValues(20, int), [10, 15, 20, 25, 30])
assert.deepEqual(suggestValues(1, { int: true, time: false, min: 1 }), [1, 2, 3])
assert.deepEqual(suggestValues(1430, time), [1330, 1400, 1430])
assert.deepEqual(suggestValues(0, any), [0])

const now = { fast: 20, slow: 50, stop: 2 }
const p = tunePlan({ fast: [10, 20, 60], slow: [50], stop: [1, 2] }, now, 'every', 100)
assert.deepEqual([p.total, p.skipped, p.extra, p.run], [6, 2, false, 4])
assert.deepEqual(p.first[0], now)
assert.equal(p.first.length, 4)
const q = tunePlan({ fast: [10, 15], slow: [50], stop: [2] }, now, 'every', 100)
assert.deepEqual([q.total, q.extra, q.run], [2, true, 3], 'the current config always runs')
const o = tunePlan({ fast: [10, 15], slow: [50], stop: [1, 2, 3] }, now, 'one_at_a_time', 100)
assert.deepEqual([o.total, o.extra, o.run], [5, false, 5])
assert.deepEqual(tunePlan({ fast: [20], slow: [50], stop: [2] }, now, 'every', 100).tuned, [])
assert.equal(
  tunePlan({ fast: [1, 2, 3], slow: [5, 6], stop: [1, 2] }, now, 'every', 10).first.length,
  0,
  'over the limit',
)

const rules = { fast: int, slow: int, stop: any }
const form = {
  name: 'a',
  combine: 'every',
  values: { fast: [10, 20], slow: [50], stop: [2] },
  days: 60,
  hold: 10,
}
const text = tuneToJson(form, 's')
assert.match(text, /"fast": \[10, 20\]/)
const read = (t) => tuneFromJson(t, 's', now, rules, { max_open: 15 })
assert.deepEqual(read(text), form, 'round trip')
assert.deepEqual(read('{"params":{"slow":"40:60:10"}}').values, { fast: [20], slow: [40, 50, 60], stop: [2] })
assert.throws(() => read('{"params":{"max_open":[1,2]}}'), /Risk/)
assert.throws(() => read('{"params":{"toString":1}}'), /no such/)
assert.throws(() => read('{"params":{"fast":[true]}}'), /params.fast/)
assert.throws(() => read('{"strategy":"x","params":{}}'), /strategy/)
assert.throws(() => read('{"params":{},"test":{"days":20,"keep_back":18}}'), /keep_back/)

const row = (fast, net, check, extra) => ({
  params: { fast, stop: 2 },
  net,
  trades: 50,
  check: check == null ? null : { net: check },
  now: false,
  ...extra,
})
const own = row(20, 10, 5, { now: true })
assert.equal(tuneVerdict([row(10, 90, 30), own]).kind, 'better')
assert.equal(tuneVerdict([row(10, 90, 30), own], { dsr: 0.95, trials: 9 }).kind, 'better')
assert.match(tuneVerdict([row(10, 90, 30), own], { dsr: 0.4, trials: 9 }).title, /luck/)
assert.equal(tuneVerdict([row(10, 90, 3), own]).kind, 'unproven')
assert.equal(tuneVerdict([row(10, 90, 30, { trades: 4 }), own]).kind, 'unproven')
assert.equal(tuneVerdict([row(10, 90, null), own]).kind, 'unproven')
assert.equal(tuneVerdict([own, row(10, 5, 9)]).kind, 'same')
assert.equal(tuneVerdict([row(10, -5, 9), own]).kind, 'losing')
assert.equal(tuneVerdict([row(10, 0, 0, { trades: 0 })]).kind, 'none')
assert.deepEqual(tuneGrid([row(10, 4), row(10, 8), row(20, 1)], 'fast', [10, 20, 30], 'stop', [2]), [
  [6, 1, null],
])
console.log('autopilot tune selfcheck ok')
