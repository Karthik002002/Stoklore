// node src/lib/playground.selfcheck.mjs
import assert from 'node:assert/strict'
import { byStock, collections, dhanChecks, parseBatch, placeholders, runKey } from './playground.ts'

const files = {
  'main.py': 'A = "{{ACCESS_TOKEN}}"\nP = "{{PAPER}}"\nS = "{{SYMBOLS}}"',
  'strategy.py': 'x = "{{PAPER}}"',
}
assert.deepEqual(placeholders(files), ['ACCESS_TOKEN', 'PAPER', 'SYMBOLS'])

const ok = {
  files,
  requirements: 'requests==2.34.2\n',
  values: { PAPER: '1', SYMBOLS: 'FSL:1' },
  tested: true,
}
assert.ok(dhanChecks(ok).every((c) => c.ok))
const bad = dhanChecks({
  files: {
    'main.py':
      'import os\nt = os.getenv("X")\nopen("a.txt", "w")\nk = "eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0"\n"{{MAX_LOSS}}"',
  },
  requirements: 'requests\npandas==3.1.2',
  values: {},
  tested: false,
})
assert.deepEqual(
  bad.map((c) => c.ok),
  [false, false, false, false, false],
)
assert.match(bad[1].text, /os\.getenv.*writing files/)
assert.match(bad[3].text, /MAX_LOSS/)
assert.match(bad[4].text, /requests$/)

const t = (sym, gross, cost) => [sym, 0, 1, 1, 1, 1, gross, cost]
const { rows, all } = byStock([t('A', 10, 1), t('A', -4, 1), t('C', 3, 0.5)], ['A', 'B'])
assert.deepEqual(
  rows.map((r) => [r.symbol, r.trades, r.won, r.net]),
  [
    ['A', 2, 1, 4],
    ['B', 0, 0, 0],
    ['C', 1, 1, 2.5],
  ],
)
assert.deepEqual([all.trades, all.won, all.gross, all.costs, all.net], [3, 2, 9, 2.5, 6.5])

const k = {
  files: { 'b.py': '1', 'a.py': '2' },
  requirements: 'x\n',
  vars: { B: '1', A: '2' },
  symbols: ['B', 'A'],
  days: 20,
  slippage: 2,
}
assert.equal(
  runKey(k),
  runKey({ ...k, files: { 'a.py': '2', 'b.py': '1' }, symbols: ['A', 'B'], requirements: 'x' }),
)
assert.notEqual(runKey(k), runKey({ ...k, days: 50 }))
{
  const batch = JSON.stringify({
    common: { script: 'pl', days: 120, params: { risk_rs: 500 }, symbols: ['infy', 'TCS', 'INFY'] },
    runs: [{ name: 'base' }, { name: 't2', params: { target_r: 2 }, days: 50 }],
  })
  const got = parseBatch(batch, 'pl')
  assert.deepEqual(got[0], {
    label: 'base',
    symbols: ['INFY', 'TCS'],
    days: 120,
    slippage_bps: 2,
    params: { risk_rs: 500 },
  })
  assert.deepEqual(got[1].params, { risk_rs: 500, target_r: 2 })
  assert.equal(got[1].days, 50)
  assert.throws(() => parseBatch(batch, 'other'), /open that script/)
  assert.throws(() => parseBatch('{"runs":[{"symbols":["A"],"days":500}]}', 'pl'), /days/)
  assert.throws(() => parseBatch('{"runs":[{"symbols":["A"],"params":{"x":"1"}}]}', 'pl'), /number/)
  assert.throws(() => parseBatch('nope', 'pl'), /Not JSON/)
}
{
  const r = (id, created, o = {}) => ({
    id,
    created,
    params: { risk_rs: 500 },
    symbols: ['A', 'B'],
    summary: { days: 20, net: 1 },
    code: 'c1',
    ...o,
  })
  const cs = collections([
    r('1', '01', { batch: 'b1', collection: 'Sweep', symbols: ['A', 'B', 'C'] }),
    r('2', '02', {
      batch: 'b1',
      collection: 'Sweep',
      symbols: ['A', 'B', 'C'],
      params: { risk_rs: 500, target_r: 2 },
    }),
    r('3', '03'),
    r('4', '04'), // rerun of 3: folds
    r('5', '05', { code: 'c2' }), // edited code: its own row
    r('6', '00', { code: undefined }), // old run, no code id: never folds
    r('7', '00', { code: undefined }),
  ])
  assert.deepEqual(
    cs.map((c) => c.name),
    ['A+B · 20d', 'Sweep'],
  )
  assert.deepEqual(
    cs[0].runs.map((f) => [f.name, f.run.id, f.ran]),
    [
      ['A+B · 20d', '6', 1],
      ['A+B · 20d #2', '7', 1],
      ['A+B · 20d #3', '4', 2],
      ['A+B · 20d #4', '5', 1],
    ],
  )
  assert.deepEqual(cs[0].runs[3].changed, ['code edited'])
  assert.deepEqual(
    cs[1].runs.map((f) => [f.name, f.changed]),
    [
      ['Sweep', []],
      ['Sweep #2', ['target_r 2']],
    ],
  )
}
console.log('playground selfcheck passed')
