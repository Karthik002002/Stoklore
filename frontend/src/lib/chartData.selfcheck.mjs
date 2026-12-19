// node src/lib/chartData.selfcheck.mjs
import assert from 'node:assert/strict'
import { ascending } from './chartData.ts'

const ok = [
  { time: 1, value: 1 },
  { time: 2, value: 2 },
]
assert.equal(ascending(ok), ok) // already fine: same array, no copy
assert.deepEqual(
  ascending([
    { time: 5, v: 'a' },
    { time: 3, v: 'b' },
    { time: 5, v: 'c' },
    { time: 3, v: 'd' },
  ]),
  [
    { time: 3, v: 'd' },
    { time: 5, v: 'c' },
  ],
)
assert.deepEqual(
  ascending([{ time: '2026-12-02' }, { time: '2026-12-01' }, { time: '2026-12-02' }]).map((x) => x.time),
  ['2026-12-01', '2026-12-02'],
)
assert.deepEqual(
  ascending([{ time: { year: 2026, month: 12, day: 2 } }, { time: { year: 2026, month: 11, day: 30 } }]).map(
    (x) => x.time.day,
  ),
  [30, 2],
)
assert.deepEqual(ascending([]), [])
console.log('chartData selfcheck passed')
