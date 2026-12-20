// /options - index option chains for NIFTY, BANKNIFTY and FINNIFTY from NSE's end-of-day F&O
// bhavcopy (app/routers/options.py), end of day - three tabs:
//
//   Chain         the strike ladder: price, change, OI and its change, volume, IV, Greeks, buildup
//   OI analysis   OI and change in OI by strike; PCR, max pain and total OI over the cached days
//   Volatility    the IV smile, ATM IV over days and the term structure across expiries
//   Builder       multi-leg strategies: payoff, breakevens, max profit/loss, POP, Greeks (OptionsBuilder)
//
// IV and Greeks are computed by the backend from closing prices against the forward the options
// themselves imply (put-call parity), at the rate set in Settings > Options. They won't match a
// broker's to the decimal - each picks its own rate and time convention.
import { useMemo, useState } from 'react'
import OptionsBacktest from './OptionsBacktest'
import OptionsBuilder from './OptionsBuilder'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { SettingsIcon } from 'lucide-react'
import {
  Badge,
  EmptyState,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  Spinner,
  Stat,
  StatStrip,
  Tabs,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsTab,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/design-system'
import { compact, fmt, formatDate } from '@/lib/format'
import { decodeLegs, encodeLegs } from '@/lib/optionsMath'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'
import type { OptionChain, OptionHistoryPoint, OptionSide, OptionUnderlying } from '@/services/api'
import {
  getOptionChain,
  getOptionHistory,
  getOptionTerm,
  getOptionUnderlyings,
  getOptionsStatus,
} from '@/services/api'

const OPTION_UNDERLYINGS: { id: OptionUnderlying; label: string }[] = [
  { id: 'NIFTY', label: 'Nifty' },
  { id: 'BANKNIFTY', label: 'Bank Nifty' },
  { id: 'FINNIFTY', label: 'Fin Nifty' },
]
export type OptionsTab = 'chain' | 'oi' | 'vol' | 'builder' | 'backtest'

const BUILDUP: Record<NonNullable<OptionSide['buildup']>, { label: string; short: string; tone: string }> = {
  long_buildup: {
    label: 'Long buildup - price up, OI up',
    short: 'LB',
    tone: 'text-up',
  },
  short_buildup: {
    label: 'Short buildup - price down, OI up',
    short: 'SB',
    tone: 'text-down',
  },
  short_covering: {
    label: 'Short covering - price up, OI down',
    short: 'SC',
    tone: 'text-up/70',
  },
  long_unwinding: {
    label: 'Long unwinding - price down, OI down',
    short: 'LU',
    tone: 'text-down/70',
  },
}

const signed = (v: number | null | undefined, d = 2) => (v == null ? '—' : `${v > 0 ? '+' : ''}${fmt(v, d)}`)
const tone = (v: number | null | undefined) => (!v ? '' : v > 0 ? 'text-up' : 'text-down')
const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
  })

export default function OptionsPage() {
  usePageTitle('Options')
  const search = useSearch({ from: '/options' })
  const navigate = useNavigate({ from: '/options' })
  const u = search.u
  const set = (patch: Partial<typeof search>) =>
    navigate({ search: (p) => ({ ...p, ...patch }), replace: true })

  const status = useQuery({
    queryKey: ['options', 'status'],
    queryFn: getOptionsStatus,
    // poll while the first download runs, so the page fills in by itself
    refetchInterval: (q) => (q.state.data?.sync.running || !q.state.data?.latest ? 4000 : false),
  })
  const date = search.date ?? status.data?.latest ?? undefined
  const unders = useQuery({
    queryKey: ['options', 'underlyings', date],
    queryFn: () => getOptionUnderlyings(date),
    enabled: !!status.data?.latest,
  })
  const expiries = unders.data?.underlyings.find((x) => x.underlying === u)?.expiries ?? []
  const expiry =
    search.expiry && expiries.some((e) => e.expiry === search.expiry) ? search.expiry : expiries[0]?.expiry
  const chain = useQuery({
    queryKey: ['options', 'chain', u, expiry, date],
    queryFn: () => getOptionChain(u, expiry, date),
    enabled: !!expiry,
  })

  const legs = useMemo(() => decodeLegs(search.legs), [search.legs])
  const sync = status.data?.sync
  const noData = status.data && !status.data.latest
  return (
    <div className="mx-auto max-w-7xl space-y-3 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold">Options</h1>
          <p className="text-xs text-muted-foreground">
            Index option chains from NSE's end-of-day F&amp;O files. IV and Greeks are computed here - see{' '}
            <Link to="/settings" search={{ tab: 'options' }} className="underline underline-offset-2">
              Settings › Options
            </Link>{' '}
            for the rate.
          </p>
        </div>
        {sync?.running && (
          <Badge variant="outline" className="gap-1.5">
            <Spinner className="size-3" /> Downloading F&amp;O files {sync.done}/{sync.total}
          </Badge>
        )}
        {status.data?.latest && (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            End of day
            <select
              className="h-7 rounded-md border border-input bg-background px-1.5 text-xs text-foreground"
              value={date}
              onChange={(e) =>
                set({
                  date: e.target.value === status.data?.latest ? undefined : e.target.value,
                  expiry: undefined,
                })
              }
            >
              {[...status.data.days].reverse().map((d) => (
                <option key={d} value={d}>
                  {formatDate(d)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-border bg-muted p-0.5">
          {OPTION_UNDERLYINGS.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => set({ u: x.id, expiry: undefined, legs: x.id === u ? search.legs : undefined })}
              className={cn(
                'rounded px-2.5 py-1 text-xs font-medium',
                u === x.id ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {x.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1">
          {expiries.slice(0, 8).map((e) => (
            <button
              key={e.expiry}
              type="button"
              onClick={() =>
                set({
                  expiry: e.expiry === expiries[0]?.expiry ? undefined : e.expiry,
                })
              }
              className={cn(
                'rounded-md border px-2 py-0.5 text-xs tabular',
                e.expiry === expiry
                  ? 'border-primary bg-primary/10 text-foreground'
                  : 'border-border text-muted-foreground hover:text-foreground',
              )}
            >
              {shortDate(e.expiry)} <span className="text-2xs text-muted-foreground">{e.dte}d</span>
            </button>
          ))}
        </div>
      </div>

      {search.tab === 'backtest' ? (
        <Tabs value={search.tab} onValueChange={(next) => set({ tab: next as OptionsTab })}>
          <TabList />
          <TabsPanel value="backtest">
            <OptionsBacktest u={u} lot={chain.data?.lot} />
          </TabsPanel>
        </Tabs>
      ) : status.isPending || (unders.isPending && !noData) ? (
        <Spinner />
      ) : noData ? (
        <EmptyState
          bordered
          title={sync?.running ? 'Downloading NSE’s F&O files…' : 'No F&O data yet'}
          description={
            sync?.last_error
              ? `Last error: ${sync.last_error}`
              : 'The last six weeks are fetched once (about a minute), then one file each evening.'
          }
        />
      ) : (
        <Tabs value={search.tab} onValueChange={(next) => set({ tab: next as OptionsTab })}>
          <TabList />
          {chain.error ? (
            <p className="mt-3 text-sm text-down">{chain.error.message}</p>
          ) : !chain.data ? (
            <Spinner className="mt-3" />
          ) : (
            <>
              <Summary c={chain.data} />
              <TabsPanel value="chain">
                <ChainTable c={chain.data} />
              </TabsPanel>
              <TabsPanel value="oi">
                <OiTab c={chain.data} />
              </TabsPanel>
              <TabsPanel value="vol">
                <VolTab c={chain.data} date={date} />
              </TabsPanel>
              <TabsPanel value="builder">
                <OptionsBuilder
                  c={chain.data}
                  date={date}
                  expiries={expiries}
                  legs={legs}
                  setLegs={(next) => set({ legs: next.length ? encodeLegs(next) : undefined })}
                />
              </TabsPanel>
            </>
          )}
        </Tabs>
      )}
    </div>
  )
}

// Backtest doesn't need the day's chain, so they render outside its loading states.
function TabList() {
  return (
    <TabsList>
      <TabsTab value="chain">Chain</TabsTab>
      <TabsTab value="oi">OI analysis</TabsTab>
      <TabsTab value="vol">Volatility</TabsTab>
      <TabsTab value="builder">Strategy builder</TabsTab>
      <TabsTab value="backtest">Backtest</TabsTab>
      <TabsIndicator />
    </TabsList>
  )
}

function Summary({ c }: { c: OptionChain }) {
  return (
    <StatStrip bordered className="mt-3">
      <Stat label={c.underlying} value={fmt(c.spot)} hint={`as of ${formatDate(c.date)}`} />
      <Stat
        label="Forward"
        value={fmt(c.forward)}
        hint={
          c.forward_source === 'parity'
            ? 'from put-call parity'
            : c.forward_source === 'future'
              ? 'the future'
              : 'spot + carry'
        }
      />
      <Stat label="Expiry" value={formatDate(c.expiry)} hint={`${c.dte} days · lot ${c.lot ?? '—'}`} />
      <Stat
        label="ATM IV"
        value={c.atm_iv == null ? '—' : `${fmt(c.atm_iv)}%`}
        hint={`strike ${fmt(c.atm, 0)}`}
      />
      <Stat
        label="ATM straddle"
        value={fmt(c.straddle)}
        hint={c.straddle && c.spot ? `±${fmt((c.straddle / c.spot) * 100)}% move priced` : undefined}
      />
      <Stat
        label="PCR (OI)"
        value={fmt(c.pcr_oi, 2)}
        tone={c.pcr_oi == null ? undefined : c.pcr_oi >= 1 ? 'up' : 'down'}
        hint={`volume ${fmt(c.pcr_volume, 2)}`}
      />
      <Stat
        label="Max pain"
        value={fmt(c.max_pain, 0)}
        hint={
          c.max_pain && c.spot ? signed(((c.max_pain - c.spot) / c.spot) * 100) + '% from spot' : undefined
        }
      />
      <Stat
        label="Call / put OI"
        value={`${compact(c.ce_oi)} / ${compact(c.pe_oi)}`}
        hint="contracts × lot (shares)"
      />
    </StatStrip>
  )
}

// --- Chain --------------------------------------------------------------------------------------

const RANGES = [10, 15, 25, 0] as const

function ChainTable({ c }: { c: OptionChain }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>(15)
  const [greeks, setGreeks] = useState(false)
  const rows = useMemo(() => {
    const i = c.rows.findIndex((r) => r.strike === c.atm)
    if (!range || i < 0) return c.rows
    return c.rows.slice(Math.max(0, i - range), i + range + 1)
  }, [c, range])
  const maxOi = Math.max(1, ...rows.flatMap((r) => [r.ce?.oi ?? 0, r.pe?.oi ?? 0]))
  const ceCols = greeks
    ? ['vega', 'theta', 'gamma', 'delta', 'iv', 'oi', 'price']
    : ['bu', 'volume', 'oi_change', 'oi', 'iv', 'change', 'price']
  const peCols = [...ceCols].reverse()
  const head: Record<string, string> = {
    price: 'Price',
    change: 'Chg',
    oi: 'OI',
    oi_change: 'Chg OI',
    volume: 'Volume',
    iv: 'IV',
    bu: '',
    delta: 'Delta',
    gamma: 'Gamma',
    theta: 'Theta',
    vega: 'Vega',
  }
  return (
    <Panel className="mt-3">
      <PanelHeader>
        <PanelTitle hint="calls left · puts right · ATM highlighted · faded = not traded that day">
          Chain
        </PanelTitle>
        <span className="flex-1" />
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          Strikes
          <select
            className="h-6 rounded border border-input bg-background px-1 text-xs text-foreground"
            value={range}
            onChange={(e) => setRange(Number(e.target.value) as (typeof RANGES)[number])}
          >
            {RANGES.map((r) => (
              <option key={r} value={r}>
                {r ? `±${r}` : 'All'}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => setGreeks((g) => !g)}
          className={cn(
            'rounded border px-2 py-0.5 text-xs',
            greeks ? 'border-primary bg-primary/10' : 'border-border text-muted-foreground',
          )}
        >
          Greeks
        </button>
      </PanelHeader>
      <div className="max-h-[70vh] overflow-auto">
        <table className="w-full text-xs tabular">
          <thead className="sticky top-0 z-10 bg-panel-head text-2xs text-muted-foreground uppercase">
            <tr>
              <th colSpan={ceCols.length} className="border-b border-border py-1 text-center font-medium">
                Calls
              </th>
              <th className="border-b border-border" />
              <th colSpan={peCols.length} className="border-b border-border py-1 text-center font-medium">
                Puts
              </th>
            </tr>
            <tr>
              {ceCols.map((k) => (
                <th key={`c${k}`} className="px-1.5 py-1 text-right font-medium">
                  {head[k]}
                </th>
              ))}
              <th className="bg-muted px-2 py-1 text-center font-medium">Strike</th>
              {peCols.map((k) => (
                <th key={`p${k}`} className="px-1.5 py-1 text-left font-medium">
                  {head[k]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const atm = r.strike === c.atm
              const fwd = c.forward ?? c.spot ?? 0
              return (
                <tr
                  key={r.strike}
                  className={cn('border-t border-border/60', atm && 'bg-primary/10 font-medium')}
                >
                  {ceCols.map((k) => (
                    <Cell key={`c${k}`} k={k} s={r.ce} itm={r.strike < fwd} maxOi={maxOi} side="ce" />
                  ))}
                  <td className="bg-muted px-2 py-1 text-center font-medium">{fmt(r.strike, 0)}</td>
                  {peCols.map((k) => (
                    <Cell key={`p${k}`} k={k} s={r.pe} itm={r.strike > fwd} maxOi={maxOi} side="pe" />
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function Cell({
  k,
  s,
  itm,
  maxOi,
  side,
}: {
  k: string
  s: OptionSide | null
  itm: boolean
  maxOi: number
  side: 'ce' | 'pe'
}) {
  const align = side === 'ce' ? 'text-right' : 'text-left'
  const base = cn(
    'px-1.5 py-1 whitespace-nowrap',
    align,
    itm && 'bg-warning/5',
    s && !s.traded && 'opacity-45',
  )
  if (!s) return <td className={base} />
  if (k === 'bu') {
    const b = s.buildup ? BUILDUP[s.buildup] : null
    return (
      <td className={base}>
        {b && (
          <Tooltip>
            <TooltipTrigger render={<span className={cn('text-2xs font-semibold', b.tone)} />}>
              {b.short}
            </TooltipTrigger>
            <TooltipContent>{b.label}</TooltipContent>
          </Tooltip>
        )}
      </td>
    )
  }
  if (k === 'oi') {
    const w = Math.round(((s.oi ?? 0) / maxOi) * 100)
    return (
      <td className={cn(base, 'relative')}>
        <span
          className={cn('absolute inset-y-1 opacity-25', side === 'ce' ? 'right-0 bg-down' : 'left-0 bg-up')}
          style={{ width: `${w}%` }}
        />
        <span className="relative">{compact(s.oi)}</span>
      </td>
    )
  }
  const v = (s as Record<string, unknown>)[k] as number | null | undefined
  const text =
    k === 'price'
      ? fmt(v)
      : k === 'change'
        ? signed(v)
        : k === 'oi_change'
          ? v
            ? `${v > 0 ? '+' : ''}${compact(v)}`
            : '—'
          : k === 'volume'
            ? compact(v)
            : k === 'iv'
              ? v == null
                ? '—'
                : fmt(v, 1)
              : k === 'gamma'
                ? fmt(v, 4)
                : fmt(v, k === 'delta' ? 2 : 1)
  return <td className={cn(base, (k === 'change' || k === 'oi_change') && tone(v))}>{text}</td>
}

// --- small SVG charts ---------------------------------------------------------------------------

type Series = {
  name: string
  color: string
  values: (number | null)[]
  dashed?: boolean
}

/** Lines over shared x labels, own y scale, legend on top. Nulls break the line. */
export function LineChart({
  labels,
  series,
  height = 180,
  yFmt = (v: number) => fmt(v, 1),
  marker,
}: {
  labels: string[]
  series: Series[]
  height?: number
  yFmt?: (v: number) => string
  marker?: number
}) {
  const all = series.flatMap((s) => s.values.filter((v): v is number => v != null))
  if (labels.length < 2 || !all.length)
    return <p className="py-6 text-center text-xs text-muted-foreground">Not enough days cached yet.</p>
  const W = 600,
    H = height,
    L = 46,
    R = 8,
    T = 8,
    B = 22
  let lo = Math.min(...all),
    hi = Math.max(...all)
  if (lo === hi) [lo, hi] = [lo - 1, hi + 1]
  const pad = (hi - lo) * 0.08
  lo -= pad
  hi += pad
  const x = (i: number) => L + (i / (labels.length - 1)) * (W - L - R)
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B)
  const ticks = [lo + pad, (lo + hi) / 2, hi - pad]
  const every = Math.ceil(labels.length / 8)
  return (
    <div>
      <div className="mb-1 flex flex-wrap gap-3 text-2xs text-muted-foreground">
        {series.map((s) => (
          <span key={s.name} className="flex items-center gap-1">
            <span className="inline-block h-0.5 w-3" style={{ background: s.color }} /> {s.name}
          </span>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeDasharray="2 3" />
            <text x={L - 4} y={y(t) + 3} textAnchor="end" className="fill-muted-foreground text-[10px]">
              {yFmt(t)}
            </text>
          </g>
        ))}
        {marker != null && marker >= 0 && (
          <line
            x1={x(marker)}
            x2={x(marker)}
            y1={T}
            y2={H - B}
            stroke="var(--primary)"
            strokeDasharray="3 3"
          />
        )}
        {labels.map((l, i) =>
          i % every === 0 || i === labels.length - 1 ? (
            <text
              key={i}
              x={x(i)}
              y={H - 6}
              textAnchor="middle"
              className="fill-muted-foreground text-[10px]"
            >
              {l}
            </text>
          ) : null,
        )}
        {series.map((s) => {
          const segs: string[] = []
          let cur = ''
          s.values.forEach((v, i) => {
            if (v == null) {
              if (cur) segs.push(cur)
              cur = ''
            } else cur += `${cur ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
          })
          if (cur) segs.push(cur)
          return segs.map((d, j) => (
            <path
              key={`${s.name}${j}`}
              d={d}
              fill="none"
              stroke={s.color}
              strokeWidth={1.6}
              strokeDasharray={s.dashed ? '4 3' : undefined}
            />
          ))
        })}
      </svg>
    </div>
  )
}

/** Paired bars per strike: calls (down colour) and puts (up colour); negative values hang below 0. */
function StrikeBars({
  strikes,
  ce,
  pe,
  atm,
  height = 190,
}: {
  strikes: number[]
  ce: number[]
  pe: number[]
  atm: number | null
  height?: number
}) {
  if (!strikes.length) return null
  const W = 600,
    H = height,
    L = 46,
    R = 8,
    T = 8,
    B = 22
  const hi = Math.max(0, ...ce, ...pe),
    lo = Math.min(0, ...ce, ...pe)
  const span = hi - lo || 1
  const y = (v: number) => T + ((hi - v) / span) * (H - T - B)
  const slot = (W - L - R) / strikes.length
  const bw = Math.max(1, slot * 0.38)
  const every = Math.ceil(strikes.length / 10)
  return (
    <div>
      <div className="mb-1 flex gap-3 text-2xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 bg-down" /> Calls
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 bg-up" /> Puts
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img">
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="var(--border)" />
        {[hi, lo]
          .filter((v) => v !== 0)
          .map((v) => (
            <text
              key={v}
              x={L - 4}
              y={y(v) + 3}
              textAnchor="end"
              className="fill-muted-foreground text-[10px]"
            >
              {compact(v)}
            </text>
          ))}
        {strikes.map((k, i) => {
          const x0 = L + i * slot + slot / 2
          const bar = (v: number, dx: number, color: string) => (
            <rect
              x={x0 + dx}
              y={Math.min(y(v), y(0))}
              width={bw}
              height={Math.abs(y(v) - y(0))}
              fill={color}
              opacity={0.85}
            />
          )
          return (
            <g key={k}>
              {k === atm && (
                <rect
                  x={L + i * slot}
                  y={T}
                  width={slot}
                  height={H - T - B}
                  fill="var(--primary)"
                  opacity={0.08}
                />
              )}
              {bar(ce[i], -bw, 'var(--down)')}
              {bar(pe[i], 0, 'var(--up)')}
              {(i % every === 0 || k === atm) && (
                <text
                  x={x0}
                  y={H - 6}
                  textAnchor="middle"
                  className={cn('text-[10px]', k === atm ? 'fill-foreground' : 'fill-muted-foreground')}
                >
                  {fmt(k, 0)}
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

function near(c: OptionChain, n: number) {
  const i = c.rows.findIndex((r) => r.strike === c.atm)
  return i < 0 ? c.rows : c.rows.slice(Math.max(0, i - n), i + n + 1)
}

// --- OI analysis --------------------------------------------------------------------------------

function OiTab({ c }: { c: OptionChain }) {
  const rows = near(c, 20)
  const strikes = rows.map((r) => r.strike)
  const hist = useQuery({
    queryKey: ['options', 'history', c.underlying, c.expiry],
    queryFn: () => getOptionHistory(c.underlying, c.expiry),
  })
  const pts: OptionHistoryPoint[] = hist.data?.points ?? []
  const labels = pts.map((p) => shortDate(p.date))
  const buildup = useMemo(() => {
    const out: { strike: number; side: string; s: OptionSide }[] = []
    for (const r of rows)
      for (const side of ['ce', 'pe'] as const) {
        const s = r[side]
        if (s?.buildup && s.oi_change) out.push({ strike: r.strike, side: side.toUpperCase(), s })
      }
    return out.sort((a, b) => Math.abs(b.s.oi_change ?? 0) - Math.abs(a.s.oi_change ?? 0)).slice(0, 12)
  }, [rows])
  return (
    <div className="mt-3 grid gap-3 lg:grid-cols-2">
      <Panel>
        <PanelHeader>
          <PanelTitle hint={`±20 strikes around ${fmt(c.atm, 0)}`}>Open interest by strike</PanelTitle>
        </PanelHeader>
        <PanelBody>
          <StrikeBars
            strikes={strikes}
            ce={rows.map((r) => r.ce?.oi ?? 0)}
            pe={rows.map((r) => r.pe?.oi ?? 0)}
            atm={c.atm}
          />
        </PanelBody>
      </Panel>
      <Panel>
        <PanelHeader>
          <PanelTitle hint="the day's change">Change in OI by strike</PanelTitle>
        </PanelHeader>
        <PanelBody>
          <StrikeBars
            strikes={strikes}
            ce={rows.map((r) => r.ce?.oi_change ?? 0)}
            pe={rows.map((r) => r.pe?.oi_change ?? 0)}
            atm={c.atm}
          />
        </PanelBody>
      </Panel>
      <Panel>
        <PanelHeader>
          <PanelTitle hint="this expiry, each cached day">Put-call ratio</PanelTitle>
        </PanelHeader>
        <PanelBody>
          <LineChart
            labels={labels}
            yFmt={(v) => fmt(v, 2)}
            series={[
              {
                name: 'PCR (OI)',
                color: 'var(--primary)',
                values: pts.map((p) => p.pcr_oi),
              },
              {
                name: 'PCR (volume)',
                color: 'var(--muted-foreground)',
                values: pts.map((p) => p.pcr_volume),
                dashed: true,
              },
            ]}
          />
        </PanelBody>
      </Panel>
      <Panel>
        <PanelHeader>
          <PanelTitle hint="this expiry">Max pain vs spot</PanelTitle>
        </PanelHeader>
        <PanelBody>
          <LineChart
            labels={labels}
            yFmt={(v) => fmt(v, 0)}
            series={[
              {
                name: 'Spot',
                color: 'var(--foreground)',
                values: pts.map((p) => p.spot),
              },
              {
                name: 'Max pain',
                color: 'var(--warning)',
                values: pts.map((p) => p.max_pain),
                dashed: true,
              },
            ]}
          />
        </PanelBody>
      </Panel>
      <Panel>
        <PanelHeader>
          <PanelTitle hint="this expiry">Total open interest</PanelTitle>
        </PanelHeader>
        <PanelBody>
          <LineChart
            labels={labels}
            yFmt={compact}
            series={[
              {
                name: 'Calls',
                color: 'var(--down)',
                values: pts.map((p) => p.ce_oi),
              },
              {
                name: 'Puts',
                color: 'var(--up)',
                values: pts.map((p) => p.pe_oi),
              },
            ]}
          />
        </PanelBody>
      </Panel>
      <Panel>
        <PanelHeader>
          <PanelTitle hint="largest OI changes near the money">Buildup</PanelTitle>
        </PanelHeader>
        <PanelBody className="p-0">
          <table className="w-full text-xs tabular">
            <thead className="text-2xs text-muted-foreground uppercase">
              <tr className="[&>th]:px-2 [&>th]:py-1 [&>th]:text-left">
                <th>Strike</th>
                <th>Side</th>
                <th>Reading</th>
                <th className="!text-right">Price chg</th>
                <th className="!text-right">OI chg</th>
              </tr>
            </thead>
            <tbody>
              {buildup.map((b) => {
                const info = BUILDUP[b.s.buildup!]
                return (
                  <tr
                    key={`${b.strike}${b.side}`}
                    className="border-t border-border/60 [&>td]:px-2 [&>td]:py-1"
                  >
                    <td>{fmt(b.strike, 0)}</td>
                    <td>{b.side}</td>
                    <td className={info.tone}>{info.label.split(' - ')[0]}</td>
                    <td className={cn('text-right', tone(b.s.change))}>{signed(b.s.change)}</td>
                    <td className={cn('text-right', tone(b.s.oi_change))}>
                      {b.s.oi_change! > 0 ? '+' : ''}
                      {compact(b.s.oi_change)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </PanelBody>
      </Panel>
    </div>
  )
}

// --- Volatility ---------------------------------------------------------------------------------

function VolTab({ c, date }: { c: OptionChain; date?: string }) {
  const rows = near(c, 20).filter((r) => r.ce?.iv != null || r.pe?.iv != null)
  const hist = useQuery({
    queryKey: ['options', 'history', c.underlying, 'front'],
    queryFn: () => getOptionHistory(c.underlying),
  })
  const term = useQuery({
    queryKey: ['options', 'term', c.underlying, date],
    queryFn: () => getOptionTerm(c.underlying, date),
  })
  const pts = hist.data?.points ?? []
  const tpts = term.data?.points ?? []
  // only traded strikes on the smile: an untraded strike's settle price gives a made-up IV
  const iv = (s: OptionSide | null) => (s?.traded ? s.iv : null)
  return (
    <div className="mt-3 grid gap-3 lg:grid-cols-2">
      <Panel className="lg:col-span-2">
        <PanelHeader>
          <PanelTitle hint={`${formatDate(c.expiry)} · traded strikes only · dashed line = ATM`}>
            Volatility smile
          </PanelTitle>
        </PanelHeader>
        <PanelBody>
          <LineChart
            labels={rows.map((r) => fmt(r.strike, 0))}
            yFmt={(v) => `${fmt(v, 0)}%`}
            marker={rows.findIndex((r) => r.strike === c.atm)}
            series={[
              {
                name: 'Call IV',
                color: 'var(--down)',
                values: rows.map((r) => iv(r.ce)),
              },
              {
                name: 'Put IV',
                color: 'var(--up)',
                values: rows.map((r) => iv(r.pe)),
              },
            ]}
            height={220}
          />
        </PanelBody>
      </Panel>
      <Panel>
        <PanelHeader>
          <PanelTitle hint="nearest expiry 2+ days out, each cached day">ATM IV</PanelTitle>
        </PanelHeader>
        <PanelBody>
          <LineChart
            labels={pts.map((p) => shortDate(p.date))}
            yFmt={(v) => `${fmt(v, 1)}%`}
            series={[
              {
                name: 'ATM IV',
                color: 'var(--primary)',
                values: pts.map((p) => p.atm_iv),
              },
            ]}
          />
        </PanelBody>
      </Panel>
      <Panel>
        <PanelHeader>
          <PanelTitle hint="ATM IV by expiry">Term structure</PanelTitle>
        </PanelHeader>
        <PanelBody>
          <LineChart
            labels={tpts.map((p) => `${shortDate(p.expiry)}`)}
            yFmt={(v) => `${fmt(v, 1)}%`}
            series={[
              {
                name: 'ATM IV',
                color: 'var(--accent-foreground)',
                values: tpts.map((p) => p.atm_iv),
              },
            ]}
          />
        </PanelBody>
      </Panel>
      <p className="text-2xs text-muted-foreground lg:col-span-2">
        <SettingsIcon className="mr-1 inline size-3" />
        IV is solved from each contract's close (or NSE's settlement price when it didn't trade) with Black-76
        on the forward implied by put-call parity, at a {c.rate}% risk-free rate. Expect small differences
        from broker apps.
      </p>
    </div>
  )
}
