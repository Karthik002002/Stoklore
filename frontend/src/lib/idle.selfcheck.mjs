// node src/lib/idle.selfcheck.mjs
import assert from 'node:assert/strict'
import { cleanMinutes, marketHours, shouldSleep } from './idle.ts'

assert.deepEqual([null, '', 'x', '10', '0', 7.6, -3, 9999].map(cleanMinutes), [5, 5, 5, 10, 0, 8, 0, 240])

const ist = (s) => Date.parse(`${s}+05:30`)
const friday = ist('2026-12-18T11:00:00')
assert.deepEqual(
  [
    '2026-12-18T08:59:00',
    '2026-12-18T09:00:00',
    '2026-12-18T15:34:00',
    '2026-12-18T15:35:00',
    '2026-12-19T11:00:00',
  ].map((s) => marketHours(ist(s))),
  [false, true, true, false, false],
)

const s = { now: friday, lastInput: friday - 5 * 60_000, minutes: 5, path: '/', busy: false }
assert.equal(shouldSleep(s), true)
assert.equal(shouldSleep({ ...s, lastInput: s.lastInput + 1 }), false)
assert.equal(shouldSleep({ ...s, minutes: 10 }), false)
assert.equal(shouldSleep({ ...s, minutes: 0, lastInput: 0 }), false, 'never')
assert.equal(shouldSleep({ ...s, busy: true }), false)
assert.equal(shouldSleep({ ...s, path: '/live/INFY' }), false, 'live positions stay up in market hours')
assert.equal(shouldSleep({ ...s, path: '/livestock' }), true)
const evening = ist('2026-12-18T20:00:00')
assert.equal(shouldSleep({ ...s, path: '/live', now: evening, lastInput: evening - 300_000 }), true)
console.log('idle ok')
