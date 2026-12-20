// Python playground: what the page works out on its own (app/core/playground.py runs the code).
import type { RunTrade } from './engine.ts'

/** The {{NAME}} placeholders in a script's files, in the order they first appear. */
export function placeholders(files: Record<string, string>): string[] {
  const seen = new Set<string>()
  for (const text of Object.values(files)) for (const m of text.matchAll(/\{\{(\w+)\}\}/g)) seen.add(m[1])
  return [...seen]
}

/** Dhan Cloud fills these in itself, from the account. */
export const DHAN_FILLS = ['ACCESS_TOKEN', 'CLIENT_ID']

// Dhan Cloud's scanner refuses these (docs: Security > Allowed Operations); any flag blocks a deploy.
const BLOCKED: [RegExp, string][] = [
  [/\bos\.getenv\b|\bos\.environ\b/, 'os.getenv / os.environ'],
  [/\bos\.path\b/, 'os.path'],
  [/\bsubprocess\b|\bos\.system\b|\bos\.popen\b/, 'shell commands (subprocess, os.system)'],
  [/\bopen\([^)\n]*['"][wax]b?\+?['"]/, 'writing files'],
]

export type Check = { ok: boolean; text: string }

/** What would stop the script on Dhan Cloud, or make it run something other than what was tested. */
export function dhanChecks(s: {
  files: Record<string, string>
  requirements: string
  values: Record<string, string>
  tested: boolean
}): Check[] {
  const code = Object.values(s.files).join('\n')
  const blocked = BLOCKED.filter(([re]) => re.test(code)).map(([, what]) => what)
  const token = /eyJ[\w-]{10,}\.[\w-]{10,}/.test(code)
  const missing = placeholders(s.files).filter((k) => !DHAN_FILLS.includes(k) && !s.values[k]?.trim())
  const loose = s.requirements
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.includes('=='))
  return [
    {
      ok: s.tested,
      text: s.tested
        ? 'You ran exactly this code and these settings'
        : 'Changed since the last run: run it again first',
    },
    {
      ok: !blocked.length,
      text: blocked.length ? `Dhan blocks ${blocked.join(', ')}` : "Nothing on Dhan's blocked list",
    },
    {
      ok: !token,
      text: token ? 'An access token is typed into the code' : 'No access token typed into the code',
    },
    {
      ok: !missing.length,
      text: missing.length ? `No value for ${missing.join(', ')}` : 'Every variable has a value',
    },
    {
      ok: !loose.length,
      text: loose.length ? `Add a version (==) to ${loose.join(', ')}` : 'Every package has a version',
    },
  ]
}

export type StockRow = {
  symbol: string
  trades: number
  won: number
  gross: number
  costs: number
  net: number
}

/** Results by stock, every stock that ran included (one that never traded shows zeros). Wins count on
 *  the gross result, as the engine's win rate does. */
export function byStock(trades: RunTrade[], symbols: string[]): { rows: StockRow[]; all: StockRow } {
  const row = (symbol: string): StockRow => ({ symbol, trades: 0, won: 0, gross: 0, costs: 0, net: 0 })
  const map = new Map(symbols.map((s) => [s, row(s)]))
  const all = row('All')
  for (const t of trades) {
    const cost = t[7] ?? 0
    for (const r of [map.get(t[0]) ?? map.set(t[0], row(t[0])).get(t[0])!, all]) {
      r.trades++
      r.won += t[6] > 0 ? 1 : 0
      r.gross += t[6]
      r.costs += cost
      r.net += t[6] - cost
    }
  }
  return { rows: [...map.values()], all }
}

/** "Changed since this run": the inputs that decide a run, as one comparable string. */
export const runKey = (s: {
  files: Record<string, string>
  requirements: string
  vars: Record<string, string>
  symbols: string[]
  days: number
  slippage: number
}) =>
  JSON.stringify([
    Object.entries(s.files).sort(),
    s.requirements.trim(),
    Object.entries(s.vars).sort(),
    [...s.symbols].sort(),
    s.days,
    s.slippage,
  ])

/** One run of an imported batch, as the run endpoint takes it. */
export type BatchRun = {
  label: string
  symbols: string[]
  days: number
  slippage_bps: number
  params: Record<string, number>
  /** the batch's `name` (or common.name): what the Runs screen calls the collection */
  collection?: string
}

/** Reads a pasted batch - `{common?: {script?, symbols, days, slippage_bps, params}, runs: [{name, params, ...}]}`
 *  - into runs for `script`; each run's fields win over `common`'s, params merged. Throws a readable Error. */
export function parseBatch(text: string, script: string): BatchRun[] {
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch (e) {
    throw new Error(`Not JSON: ${(e as Error).message}`)
  }
  const obj = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  const d = obj(doc)
  const common = obj(d.common)
  const named = d.name ?? common.name
  const collection = typeof named === 'string' && named.trim() ? named.trim().slice(0, 60) : undefined
  if (!Array.isArray(d.runs) || !d.runs.length) throw new Error('Needs a "runs" list with at least one run')
  if (d.runs.length > 20) throw new Error('At most 20 runs at a time')
  return d.runs.map((raw, i) => {
    const r: Record<string, unknown> & { params: Record<string, unknown> } = {
      ...common,
      ...obj(raw),
      params: { ...obj(common.params), ...obj(obj(raw).params) },
    }
    const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : `run ${i + 1}`
    const bad = (why: string) => new Error(`${name}: ${why}`)
    if (typeof r.script === 'string' && r.script !== script)
      throw bad(`it is for ${r.script}; open that script first`)
    const symbols = Array.isArray(r.symbols)
      ? r.symbols.map((s: unknown) => String(s).trim().toUpperCase()).filter(Boolean)
      : []
    if (!symbols.length || symbols.length > 50) throw bad('"symbols" needs 1 to 50 stocks')
    const days = r.days ?? 20
    if (!Number.isInteger(days) || (days as number) < 1 || (days as number) > 120)
      throw bad('"days" must be 1 to 120')
    const slippage = r.slippage_bps ?? 2
    if (typeof slippage !== 'number' || slippage < 0 || slippage > 100)
      throw bad('"slippage_bps" must be 0 to 100')
    for (const [k, v] of Object.entries(r.params))
      if (!/^\w+$/.test(k) || typeof v !== 'number' || !Number.isFinite(v))
        throw bad(`setting ${k} must be a number`)
    return {
      label: name,
      symbols: [...new Set<string>(symbols)],
      days: days as number,
      slippage_bps: slippage,
      params: r.params as Record<string, number>,
    }
  })
}

/** The bits of a runs-list row that collections() reads. */
export type RunLike = {
  id: string
  created: string
  params: Record<string, number>
  symbols: string[]
  summary: { days: number; net: number }
  slippage_bps?: number | null
  batch?: string | null
  collection?: string | null
  code?: string
}
/** One row of the Runs screen: a run, with any reruns of it folded in (`run` is the latest). */
export type Folded<R extends RunLike> = {
  run: R
  name: string
  ran: number
  changed: string[]
  first: boolean
}
export type Collection<R extends RunLike> = {
  key: string
  name: string
  runs: Folded<R>[]
  imported: boolean
}

/** Groups runs into collections, newest first: an import is one; lone runs on the same stocks and
 *  days are one. A run is named after its collection, later ones get #2, #3...; a rerun (same
 *  settings and code) folds into the run it repeats. `changed` = settings that differ from the first run, and code edited since the run before. */
export function collections<R extends RunLike>(runs: R[]): Collection<R>[] {
  const groups = new Map<string, R[]>()
  for (const r of [...runs].sort((a, b) => a.created.localeCompare(b.created))) {
    const key = r.batch || `${[...r.symbols].sort().join(',')}|${r.summary.days}`
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  const out: Collection<R>[] = []
  for (const [key, rs] of groups) {
    const syms = rs[0].symbols
    const name =
      rs.find((r) => r.collection)?.collection ||
      `${syms.length <= 2 ? syms.join('+') : `${syms.length} stocks`} · ${rs[0].summary.days}d`
    const same = (r: R) => (r.code ? `${JSON.stringify(r.params)}|${r.code}|${r.slippage_bps ?? ''}` : r.id)
    const folded: Folded<R>[] = []
    const at = new Map<string, Folded<R>>()
    for (const r of rs) {
      const hit = at.get(same(r))
      if (hit) {
        hit.run = r
        hit.ran++
        continue
      }
      const f = {
        run: r,
        name: folded.length ? `${name} #${folded.length + 1}` : name,
        ran: 1,
        changed: [],
        first: !folded.length,
      }
      at.set(same(r), f)
      folded.push(f)
    }
    const base = folded[0].run
    for (const [i, f] of folded.entries()) {
      if (!i) continue
      const prev = folded[i - 1].run.code
      const p = f.run.params
      f.changed = [...new Set([...Object.keys(p), ...Object.keys(base.params)])]
        .filter((k) => k !== 'cost_bps' && p[k] !== base.params[k])
        .map((k) => `${k} ${p[k] ?? '–'}`)
      if (f.run.code && prev && f.run.code !== prev) f.changed.push('code edited')
      if ((f.run.slippage_bps ?? 2) !== (base.slippage_bps ?? 2))
        f.changed.push(`slippage ${f.run.slippage_bps}`)
    }
    out.push({ key, name, runs: folded, imported: !!rs[0].batch })
  }
  const newest = (c: Collection<R>) => c.runs.reduce((m, f) => (f.run.created > m ? f.run.created : m), '')
  return out.sort((a, b) => newest(b).localeCompare(newest(a)))
}
