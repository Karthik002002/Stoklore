// Python playground > Runs: every run of a script, grouped into collections (an import, or lone runs
// on the same stocks and days), reruns folded into one row. Tick runs across collections, then
// Compare shows them side by side: a table, stocks × runs, and their equity lines.
// Mockup: design/web-playground/runs-views.html. Grouping and naming: collections() in lib/playground.
import { useMemo, useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowLeftIcon, ArrowUpRightIcon, XIcon } from 'lucide-react'
import SeriesChart from '@/components/charts/SeriesChart'
import { seriesColor } from '@/components/charts/colors'
import {
  Badge,
  Button,
  Checkbox,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsIndicator,
  TabsList,
  TabsTab,
} from '@/design-system'
import { istTime } from '@/lib/engine'
import { fmt } from '@/lib/format'
import { collections } from '@/lib/playground'
import type { Collection, Folded } from '@/lib/playground'
import { cn } from '@/lib/utils'
import { getEngineRun, getEngineRuns } from '@/services/api'
import type { EngineRunRow } from '@/services/api'
import { useStored } from './Engine'
import { dedupe, points } from './EngineRunPage'
import { pnlClass } from './engineUi'

type Row = Folded<EngineRunRow> & { coll: Collection<EngineRunRow> }

const money = (v: number) => (Math.round(v) < 0 ? '−₹' : Math.round(v) > 0 ? '+₹' : '₹') + fmt(Math.abs(v), 0)
const when = (r: EngineRunRow) => istTime(Date.parse(r.created) / 1000 + 19800)
const perTrade = (r: EngineRunRow) => (r.summary.trades ? r.summary.net / r.summary.trades : 0)
const SHOWN = 5

export default function PlaygroundRuns({ script }: { script: string }) {
  const { data: all = [] } = useQuery({ queryKey: ['engineRuns'], queryFn: getEngineRuns })
  const colls = useMemo(
    () => collections(all.filter((r) => r.id.startsWith('pg-') && r.strategy === script)),
    [all, script],
  )
  const rows = useMemo(() => colls.flatMap((c) => c.runs.map((f) => ({ ...f, coll: c }))), [colls])
  const [stored, setPicked] = useStored<string[]>(`playground.picked.${script}`, [], Array.isArray)
  const picked = rows.filter((r) => stored.includes(r.run.id))
  const [comparing, setComparing] = useState(false)

  if (!rows.length)
    return (
      <p className="text-sm text-muted-foreground">
        No runs of {script} yet. Run it, or import a batch of runs.
      </p>
    )
  if (comparing && picked.length) return <Compare rows={picked} onBack={() => setComparing(false)} />
  return (
    <RunsList
      colls={colls}
      rows={rows}
      picked={picked}
      setPicked={(ids) => setPicked(ids)}
      onCompare={(ids) => {
        if (ids) setPicked(ids)
        setComparing(true)
      }}
    />
  )
}

function RunsList({
  colls,
  rows,
  picked,
  setPicked,
  onCompare,
}: {
  colls: Collection<EngineRunRow>[]
  rows: Row[]
  picked: Row[]
  setPicked: (ids: string[]) => void
  onCompare: (ids?: string[]) => void
}) {
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'new' | 'best' | 'big'>('new')
  const [only, setOnly] = useState<'all' | 'imports' | 'singles'>('all')
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const ids = new Set(picked.map((r) => r.run.id))
  const toggle = (some: string[]) => {
    const on = some.every((id) => ids.has(id))
    setPicked(on ? [...ids].filter((id) => !some.includes(id)) : [...new Set([...ids, ...some])])
  }

  const needle = q.trim().toLowerCase()
  const best = (c: Collection<EngineRunRow>) => Math.max(...c.runs.map((f) => f.run.summary.net))
  const trades = (c: Collection<EngineRunRow>) => c.runs.reduce((a, f) => a + f.run.summary.trades, 0)
  const shown = colls
    .filter((c) => only === 'all' || (only === 'imports') === c.imported)
    .filter(
      (c) =>
        !needle ||
        c.runs.some((f) =>
          [f.name, ...f.changed, ...f.run.symbols, JSON.stringify(f.run.params)]
            .join(' ')
            .toLowerCase()
            .includes(needle),
        ),
    )
    .sort((a, b) => (sort === 'best' ? best(b) - best(a) : sort === 'big' ? trades(b) - trades(a) : 0))

  const top = rows.reduce((a, r) => (r.run.summary.net > a.run.summary.net ? r : a))
  const last = rows.reduce((a, r) => (r.run.created > a.run.created ? r : a))
  return (
    <div className="space-y-3 pb-20">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-5">
        <Stat label="Runs" value={rows.length} note={`in ${colls.length} collections`} />
        <Stat
          label="Trades simulated"
          value={fmt(
            rows.reduce((a, r) => a + r.run.summary.trades, 0),
            0,
          )}
          note="latest of each run"
        />
        <Stat
          label="Best run"
          value={top.name}
          note={<span className={pnlClass(top.run.summary.net)}>{money(top.run.summary.net)}</span>}
        />
        <Stat
          label="In profit after costs"
          value={`${rows.filter((r) => r.run.summary.net > 0).length} of ${rows.length}`}
        />
        <Stat label="Last run" value={when(last.run).slice(5)} note={last.name} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="h-8 w-72"
          placeholder="Find a run, setting or stock…"
          aria-label="Find runs"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select value={sort} onValueChange={(v) => v && setSort(v as typeof sort)}>
          <SelectTrigger size="sm" aria-label="Sort collections">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="new">Newest first</SelectItem>
            <SelectItem value="best">Best net first</SelectItem>
            <SelectItem value="big">Most trades first</SelectItem>
          </SelectContent>
        </Select>
        <span className="inline-flex rounded-md border border-border p-0.5">
          {(['all', 'imports', 'singles'] as const).map((o) => (
            <Button
              key={o}
              size="xs"
              variant={only === o ? 'secondary' : 'ghost'}
              aria-pressed={only === o}
              onClick={() => setOnly(o)}
            >
              {o === 'all' ? 'All' : o === 'imports' ? 'Imports' : 'Single runs'}
            </Button>
          ))}
        </span>
      </div>

      {shown.map((c) => {
        const cIds = c.runs.map((f) => f.run.id)
        const all = cIds.every((id) => ids.has(id))
        const max = Math.max(1, ...c.runs.map((f) => Math.abs(f.run.summary.net)))
        const sweeps = [...new Set(c.runs.flatMap((f) => f.changed.map((x) => x.split(' ')[0])))]
        const win = c.runs.reduce((a, f) => (f.run.summary.net > a.run.summary.net ? f : a))
        const list = open.has(c.key) ? c.runs : c.runs.slice(0, SHOWN)
        return (
          <section key={c.key} className="overflow-hidden rounded-lg border border-border bg-card">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-3.5 py-3">
              <div className="min-w-0 flex-1">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  {c.name}
                  <Badge variant="outline">{c.runs.length > 1 ? `${c.runs.length} runs` : 'single'}</Badge>
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {c.runs[0].run.symbols.length} stocks · {c.runs[0].run.summary.days} days ·{' '}
                  {when(c.runs[0].run).slice(0, 10)}
                  {sweeps.length > 0 && (
                    <>
                      {' '}
                      · changes <code className="text-foreground">{sweeps.join(', ')}</code>
                    </>
                  )}
                </p>
              </div>
              {c.runs.length > 1 && (
                <div className="flex h-10 w-56 items-stretch gap-0.5" aria-hidden>
                  {c.runs.map((f) => {
                    const h = (Math.abs(f.run.summary.net) / max) * 50
                    return (
                      <span
                        key={f.run.id}
                        className="relative flex-1"
                        title={`${f.name}: ${money(f.run.summary.net)}`}
                      >
                        <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
                        <span
                          className={cn(
                            'absolute inset-x-0 rounded-sm',
                            f.run.summary.net >= 0 ? 'bg-success/70' : 'bg-destructive/70',
                          )}
                          style={
                            f.run.summary.net >= 0
                              ? { bottom: '50%', height: `${h}%` }
                              : { top: '50%', height: `${h}%` }
                          }
                        />
                      </span>
                    )
                  })}
                </div>
              )}
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" onClick={() => toggle(cIds)}>
                  {all ? 'Untick all' : 'Tick all'}
                </Button>
                <Button size="sm" variant="outline" onClick={() => onCompare(cIds)}>
                  Compare this →
                </Button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-9">
                      <Checkbox
                        checked={all}
                        onCheckedChange={() => toggle(cIds)}
                        aria-label={`Tick every run in ${c.name}`}
                      />
                    </TableHead>
                    <TableHead>Run</TableHead>
                    <TableHead>Changed</TableHead>
                    <TableHead className="text-right">Trades</TableHead>
                    <TableHead className="text-right">Won</TableHead>
                    <TableHead className="text-right">Per trade</TableHead>
                    <TableHead className="text-right">Costs</TableHead>
                    <TableHead className="text-right">Net after costs</TableHead>
                    <TableHead className="text-right">Ran</TableHead>
                    <TableHead className="w-8" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.map((f) => {
                    const s = f.run.summary
                    const on = ids.has(f.run.id)
                    return (
                      <TableRow
                        key={f.run.id}
                        aria-selected={on}
                        className={cn('cursor-pointer tabular-nums', on && 'bg-accent/10')}
                        onClick={() => toggle([f.run.id])}
                      >
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={on}
                            onCheckedChange={() => toggle([f.run.id])}
                            aria-label={`Tick ${f.name}`}
                          />
                        </TableCell>
                        <TableCell className="font-medium">
                          <span className="flex items-center gap-1.5">
                            {f.name}
                            {f === win && c.runs.length > 1 && <Badge variant="success">Best</Badge>}
                            {f.ran > 1 && (
                              <Badge
                                variant="outline"
                                title={`Same settings and code, run ${f.ran} times: showing the latest`}
                              >
                                ran {f.ran}×
                              </Badge>
                            )}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Changed f={f} />
                        </TableCell>
                        <TableCell className="text-right">{s.trades}</TableCell>
                        <TableCell className="text-right">{Math.round(s.win_rate * 100)}%</TableCell>
                        <TableCell className={cn('text-right', pnlClass(perTrade(f.run)))}>
                          {money(perTrade(f.run))}
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">{money(-s.costs)}</TableCell>
                        <TableCell className={cn('text-right font-semibold', pnlClass(s.net))}>
                          {money(s.net)}
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {when(f.run).slice(5)}
                        </TableCell>
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Link
                            to="/engine/runs/$runId"
                            params={{ runId: f.run.id }}
                            className="text-muted-foreground hover:text-foreground"
                            aria-label={`Full report of ${f.name}`}
                          >
                            <ArrowUpRightIcon className="size-4" />
                          </Link>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
            {c.runs.length > SHOWN && (
              <button
                type="button"
                className="px-3.5 py-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={() =>
                  setOpen((o) => new Set(o.has(c.key) ? [...o].filter((k) => k !== c.key) : [...o, c.key]))
                }
              >
                {open.has(c.key) ? 'Show fewer' : `Show all ${c.runs.length} runs`}
              </button>
            )}
          </section>
        )
      })}
      {!shown.length && <p className="text-sm text-muted-foreground">No runs match.</p>}

      {/* picked runs: slides up once something is ticked */}
      <div
        role="region"
        aria-label="Picked runs"
        className={cn(
          'fixed bottom-4 left-1/2 z-40 flex max-w-[min(900px,94vw)] items-center gap-2 rounded-xl border border-border bg-popover py-2 pr-2 pl-3.5 shadow-xl',
          'transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
          picked.length
            ? '-translate-x-1/2'
            : 'pointer-events-none -translate-x-1/2 translate-y-[calc(100%+2rem)]',
        )}
      >
        <b className="shrink-0 text-sm tabular-nums">{picked.length} picked</b>
        <div className="flex min-w-0 gap-1 overflow-x-auto">
          {picked.map((r) => (
            <span
              key={r.run.id}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-muted px-2 text-xs"
            >
              {r.name}
              <button type="button" aria-label={`Untick ${r.name}`} onClick={() => toggle([r.run.id])}>
                <XIcon className="size-3 text-muted-foreground" />
              </button>
            </span>
          ))}
        </div>
        <Button size="sm" variant="ghost" onClick={() => setPicked([])}>
          Clear
        </Button>
        <Button size="sm" onClick={() => onCompare()} disabled={!picked.length}>
          Compare →
        </Button>
      </div>
    </div>
  )
}

function Stat({ label, value, note }: { label: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="min-w-0 bg-card px-3 py-2.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="truncate text-base font-semibold tabular-nums">{value}</div>
      {note && <div className="truncate text-xs text-muted-foreground">{note}</div>}
    </div>
  )
}

function Changed({ f }: { f: Folded<EngineRunRow> }) {
  if (f.first) return <span className="text-xs text-muted-foreground">first run</span>
  if (!f.changed.length) return <span className="text-xs text-muted-foreground">same settings</span>
  return (
    <span className="flex flex-wrap gap-1">
      {f.changed.map((c) => (
        <code key={c} className="rounded bg-muted px-1.5 py-0.5 text-[11px]">
          {c}
        </code>
      ))}
    </span>
  )
}

function Compare({ rows, onBack }: { rows: Row[]; onBack: () => void }) {
  const [view, setView] = useState<'table' | 'stocks' | 'equity'>('table')
  const [sortBy, setSortBy] = useState<'net' | 'trades' | 'win_rate'>('net')
  const full = useQueries({
    queries: rows.map((r) => ({
      queryKey: ['engineRun', r.run.id],
      queryFn: () => getEngineRun(r.run.id),
      staleTime: Infinity,
    })),
  })
  const color = (i: number) => seriesColor(i)
  const best = rows.reduce((a, r) => (r.run.summary.net > a.run.summary.net ? r : a))
  const baseOf = (r: Row) => r.coll.runs[0].run
  const tradesMin = Math.min(...rows.map((r) => r.run.summary.trades))
  const sorted = [...rows].sort((a, b) => b.run.summary[sortBy] - a.run.summary[sortBy])

  // stocks × runs, from each run's by_symbol (needs the full run)
  const stocks = [...new Set(full.flatMap((q) => Object.keys(q.data?.by_symbol ?? {})))].sort()
  const cell = (i: number, s: string) => full[i].data?.by_symbol[s]?.pnl
  const span = Math.max(1, ...stocks.flatMap((s) => rows.map((_, i) => Math.abs(cell(i, s) ?? 0))))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="ghost" onClick={onBack}>
          <ArrowLeftIcon /> Runs
        </Button>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">
            Comparing {rows.length} run{rows.length > 1 ? 's' : ''}
          </h3>
          <p className="truncate text-xs text-muted-foreground">
            {[...new Set(rows.map((r) => r.coll.name))].join(' + ')}
          </p>
        </div>
        <span className="flex-1" />
        <Tabs value={view} onValueChange={(v) => setView(v as typeof view)}>
          <TabsList>
            <TabsTab value="table">Compare</TabsTab>
            <TabsTab value="stocks">Stocks × runs</TabsTab>
            <TabsTab value="equity">Equity</TabsTab>
            <TabsIndicator />
          </TabsList>
        </Tabs>
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-4">
        <Stat
          label="Best run"
          value={best.name}
          note={
            <span className={pnlClass(best.run.summary.net)}>{money(best.run.summary.net)} after costs</span>
          }
        />
        <Stat
          label="Versus its collection's first run"
          value={
            <span className={pnlClass(best.run.summary.net - baseOf(best).summary.net)}>
              {money(best.run.summary.net - baseOf(best).summary.net)}
            </span>
          }
          note={best.first ? 'it is the first run' : best.changed.join(', ')}
        />
        <Stat
          label="Runs in profit"
          value={`${rows.filter((r) => r.run.summary.net > 0).length} of ${rows.length}`}
          note="after costs"
        />
        <Stat
          label="Trades per run"
          value={`${tradesMin}–${Math.max(...rows.map((r) => r.run.summary.trades))}`}
          note={tradesMin < 150 ? 'under 150 in some: treat as a hint' : 'enough to read'}
        />
      </div>

      {view === 'table' && (
        <div className="overflow-x-auto rounded-md border border-border">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Run</TableHead>
                <TableHead>Changed</TableHead>
                {(
                  [
                    ['trades', 'Trades'],
                    ['win_rate', 'Won'],
                  ] as const
                ).map(([k, label]) => (
                  <TableHead key={k} className="text-right">
                    <button
                      type="button"
                      className={cn(sortBy === k && 'text-foreground')}
                      onClick={() => setSortBy(k)}
                    >
                      {label}
                    </button>
                  </TableHead>
                ))}
                <TableHead className="text-right">Per trade</TableHead>
                <TableHead className="text-right">Costs</TableHead>
                <TableHead className="text-right">Max drawdown</TableHead>
                <TableHead className="text-right">
                  <button
                    type="button"
                    className={cn(sortBy === 'net' && 'text-foreground')}
                    onClick={() => setSortBy('net')}
                  >
                    Net after costs
                  </button>
                </TableHead>
                <TableHead className="text-right">vs first run</TableHead>
                <TableHead className="w-8" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((r) => {
                const s = r.run.summary
                const d = s.net - baseOf(r).summary.net
                return (
                  <TableRow key={r.run.id} className="tabular-nums">
                    <TableCell className="font-medium">
                      <span className="flex items-center gap-2">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ background: color(rows.indexOf(r)) }}
                        />
                        {r.name}
                        {r === best && rows.length > 1 && <Badge variant="success">Best</Badge>}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Changed f={r} />
                    </TableCell>
                    <TableCell className="text-right">{s.trades}</TableCell>
                    <TableCell className="text-right">{Math.round(s.win_rate * 100)}%</TableCell>
                    <TableCell className={cn('text-right', pnlClass(perTrade(r.run)))}>
                      {money(perTrade(r.run))}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">{money(-s.costs)}</TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {money(-Math.abs(s.max_dd))}
                    </TableCell>
                    <TableCell className={cn('text-right font-semibold', pnlClass(s.net))}>
                      {money(s.net)}
                    </TableCell>
                    <TableCell className={cn('text-right', pnlClass(d))}>
                      {r.first ? '—' : money(d)}
                    </TableCell>
                    <TableCell>
                      <Link
                        to="/engine/runs/$runId"
                        params={{ runId: r.run.id }}
                        className="text-muted-foreground hover:text-foreground"
                        aria-label={`Full report of ${r.name}`}
                      >
                        <ArrowUpRightIcon className="size-4" />
                      </Link>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {view === 'stocks' && (
        <div className="overflow-x-auto rounded-md border border-border">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Stock</TableHead>
                {rows.map((r, i) => (
                  <TableHead key={r.run.id} className="text-right whitespace-nowrap">
                    <span
                      className="mr-1.5 inline-block size-2 rounded-full"
                      style={{ background: color(i) }}
                    />
                    {r.name}
                  </TableHead>
                ))}
                <TableHead className="text-right">All runs</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stocks.map((s) => {
                const tot = rows.reduce((a, _, i) => a + (cell(i, s) ?? 0), 0)
                return (
                  <TableRow key={s} className="tabular-nums">
                    <TableCell className="font-medium">{s}</TableCell>
                    {rows.map((r, i) => {
                      const v = cell(i, s)
                      const pct = v == null ? 0 : Math.round((Math.abs(v) / span) * 45)
                      return (
                        <TableCell
                          key={r.run.id}
                          className="text-right"
                          style={{
                            background:
                              v == null || !v
                                ? undefined
                                : `color-mix(in oklab, var(--color-${v > 0 ? 'success' : 'destructive'}) ${pct}%, transparent)`,
                          }}
                        >
                          {v == null ? <span className="text-muted-foreground">—</span> : money(v)}
                        </TableCell>
                      )
                    })}
                    <TableCell className={cn('text-right font-semibold', pnlClass(tot))}>
                      {money(tot)}
                    </TableCell>
                  </TableRow>
                )
              })}
              <TableRow className="tabular-nums font-semibold hover:bg-transparent">
                <TableCell>Total</TableCell>
                {rows.map((r) => (
                  <TableCell key={r.run.id} className={cn('text-right', pnlClass(r.run.summary.net))}>
                    {money(r.run.summary.net)}
                  </TableCell>
                ))}
                <TableCell />
              </TableRow>
            </TableBody>
          </Table>
          <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
            Net after costs by stock. A row in profit in every run suits the strategy whatever the setting; a
            row in loss in every run is one to drop.
          </p>
        </div>
      )}

      {view === 'equity' && (
        <div className="h-[420px] rounded-md border border-border p-2">
          {full.some((q) => q.isLoading) ? (
            <p className="p-4 text-sm text-muted-foreground">Loading runs…</p>
          ) : (
            <SeriesChart
              fill
              format={money}
              datasets={rows.flatMap((r, i) => {
                const eq = full[i].data?.equity
                return eq ? [{ key: r.name, color: color(i), points: points(dedupe(eq)) }] : []
              })}
            />
          )}
        </div>
      )}
    </div>
  )
}
