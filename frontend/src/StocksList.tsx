import { useEffect, useMemo, useRef, useState } from 'react'
import {
  RsPill,
  Button,
  Change,
  IndexCard,
  Stat,
  StatStrip,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TickerStrip,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TableSortHead as SortTh,
} from '@/design-system'
import { useStrength } from '@/lib/useStrength'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  EyeOffIcon,
  MoveIcon,
  PlusIcon,
  BookmarkIcon,
  EllipsisVerticalIcon,
  PencilIcon,
  RadarIcon,
  RefreshCwIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { ChartButton, ScanButton } from '@/components/ChartModal'
import TerminalPanel, { TerminalRow } from '@/components/TerminalPanel'
import { fmt, formatDate, inr } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import { sortRows } from '@/lib/sortRows'
import type { Sort } from '@/lib/sortRows'
import { BoardGrid } from '@/dashboards/DashboardPage'
import { HOME_PANELS, useHomeLayout } from '@/lib/homeLayout'
import SectorPerformancePanel from '@/components/SectorPerformancePanel'
import { cn } from '@/lib/utils'
import {
  addStock,
  getEvents,
  getEventsAttention,
  getIndices,
  getMacroIndices,
  getMarketMovers,
  getStocks,
  getWatchlist,
  getWatchlistNames,
  pingActivity,
} from '@/services/api'
import type {
  AttentionScore,
  MacroIndices,
  FeedEvent,
  IndexQuote,
  MarketMovers,
  TrackedStock,
} from '@/services/api'
import DeleteStockButton from './DeleteStockButton'
import ResultsBadge from '@/components/ResultsBadge'
import SurveillanceBadge from '@/components/SurveillanceBadge'

// --- formatting helpers, shared by every panel ------------------------------------------------
const pctClass = (v: number | null | undefined) =>
  v == null ? 'text-muted-foreground' : v >= 0 ? 'text-up' : 'text-down'
const signedPct = (v: number | null | undefined) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${fmt(v)}%`)
const arrow = (v: number | null | undefined) => (v == null ? '' : v >= 0 ? '▲' : '▼')
const num = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('en-IN', { maximumFractionDigits: 2 })
const clock = (secs: number) =>
  [Math.floor(secs / 3600), Math.floor((secs % 3600) / 60), secs % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')

// NSE cash-market hours, evaluated in IST regardless of the viewer's own timezone (the exchange's
// clock is the only one that matters here) - 9:15-15:30, weekdays. Holidays aren't accounted for;
// there's no exchange-holiday calendar in this app, so a trading holiday reads as "OPEN".
// ponytail: add a holiday list if that ever misleads anyone in practice.
const OPEN_MINUTES = 9 * 60 + 15
const CLOSE_MINUTES = 15 * 60 + 30

function nseSession() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hourCycle: 'h23',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date())
  const get = (type: string) => parts.find((p) => p.type === type)?.value
  const weekday = get('weekday')
  const minutes = Number(get('hour')) * 60 + Number(get('minute'))
  const time = `${get('hour')}:${get('minute')} IST`
  if (weekday === 'Sat' || weekday === 'Sun') return { open: false, label: 'CLOSED · WEEKEND', time }
  if (minutes < OPEN_MINUTES) return { open: false, label: 'PRE-OPEN', time }
  if (minutes >= CLOSE_MINUTES) return { open: false, label: 'CLOSED', time }
  return { open: true, label: 'OPEN', time }
}

// --- ticker tape + overview ------------------------------------------------------------------
const quoted = (indices?: IndexQuote[]) =>
  (indices ?? [])
    .filter((i) => i.price != null)
    .map((i) => ({ label: i.name, value: i.price!, pct: i.changePercent ?? 0 }))

function TickerTape({ indices }: { indices?: IndexQuote[] }) {
  const items = quoted(indices)
  if (!items.length) return null
  return <TickerStrip items={items} scroll className="rounded-md border border-border bg-card" />
}

/** The Storybook home's top band: the first four indices as cards, then your universe in numbers. */
function Overview({
  indices,
  stocks,
  rsOf,
  attention,
}: {
  indices?: IndexQuote[]
  stocks?: TrackedStock[]
  rsOf: (symbol: string) => number | undefined
  attention?: AttentionScore[]
}) {
  const rated = (stocks ?? []).filter((s) => s.changePercent != null)
  const up = rated.filter((s) => s.changePercent! > 0).length
  const down = rated.filter((s) => s.changePercent! < 0).length
  const avg = rated.length ? rated.reduce((t, s) => t + s.changePercent!, 0) / rated.length : null
  const strong = (stocks ?? []).filter((s) => (rsOf(s.symbol) ?? 0) >= 80).length
  const cards = quoted(indices).slice(0, 4)
  return (
    <div className="flex flex-col gap-1">
      {cards.length > 0 && (
        <div className="grid grid-cols-2 gap-1 lg:grid-cols-4">
          {cards.map((i) => (
            <IndexCard key={i.label} name={i.label} value={i.value} pct={i.pct} />
          ))}
        </div>
      )}
      <StatStrip bordered>
        <Stat label="Tracked" value={stocks?.length ?? '—'} hint="stocks on your list" />
        <Stat
          label="Breadth"
          value={`${up} / ${down}`}
          tone={up >= down ? 'up' : 'down'}
          hint="advancers / decliners"
        />
        <Stat label="Avg change" value={<Change value={avg} />} hint="across tracked" />
        <Stat label="RS 80+" value={strong} hint="leaders by relative strength" />
        <Stat label="Unusual attention" value={attention?.length ?? '—'} hint="more events than usual" />
      </StatStrip>
    </div>
  )
}

// --- panels ----------------------------------------------------------------------------------
function IndicesPanel({
  indices,
  isFetching,
  onRefresh,
}: {
  indices?: IndexQuote[]
  isFetching: boolean
  onRefresh: () => void
}) {
  const [sort, setSort] = useState<Sort>(null)
  const rows = sortRows(indices ?? [], sort, {
    name: (i) => i.name,
    price: (i) => i.price,
    chg: (i) => i.changePercent,
  })
  return (
    <TerminalPanel
      title="Indices"
      accent="text-warning"
      actions={<RefreshButton busy={isFetching} onClick={onRefresh} label="Refresh indices" />}
    >
      {!indices ? (
        <PanelLoading />
      ) : (
        <table className="w-full font-mono text-xs">
          <thead>
            <tr className="border-b text-[11px] tracking-widest text-muted-foreground uppercase">
              <SortTh label="Symbol" k="name" sort={sort} onSort={setSort} align="left" first="asc" />
              <SortTh label="Price" k="price" sort={sort} onSort={setSort} />
              <SortTh label="Chg%" k="chg" sort={sort} onSort={setSort} />
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.name} className="border-b border-border/40 last:border-0">
                <td className="px-2 py-1 font-semibold">{i.name}</td>
                <td className="px-2 py-1 text-right tabular-nums">{num(i.price)}</td>
                <td className={`px-2 py-1 text-right tabular-nums ${pctClass(i.changePercent)}`}>
                  {signedPct(i.changePercent)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </TerminalPanel>
  )
}

// Breadth / movers are derived entirely from the tracked-stock list already on screen - this is
// "how is *your* universe doing", not a market-wide feed (the app has no such data source), so
// the counts deliberately say "tracked" rather than implying full-market breadth.
function MarketPulsePanel({ stocks }: { stocks?: TrackedStock[] }) {
  const rated = useMemo(() => (stocks ?? []).filter((s) => s.changePercent != null), [stocks])
  const advancers = rated.filter((s) => (s.changePercent ?? 0) > 0)
  const decliners = rated.filter((s) => (s.changePercent ?? 0) < 0)
  const advanceRatio = rated.length ? Math.round((advancers.length / rated.length) * 100) : null
  // Split by sign before slicing, so a mostly-green day never lists a gainer under "Top losers"
  // (which a plain sort-and-take-the-tail would do once there are fewer than 6 tracked stocks).
  const sorted = [...rated].sort((a, b) => (b.changePercent ?? 0) - (a.changePercent ?? 0))
  const gainers = advancers.length ? sorted.filter((s) => (s.changePercent ?? 0) > 0).slice(0, 3) : []
  const losers = sorted
    .filter((s) => (s.changePercent ?? 0) < 0)
    .slice(-3)
    .reverse()
  const session = nseSession()

  return (
    <TerminalPanel title="Market Pulse" accent="text-accent">
      <div className="border-b px-2 py-2">
        <div className="flex items-baseline justify-between font-mono">
          <span className="text-2xl font-semibold tabular-nums">{advanceRatio ?? '—'}</span>
          <span className="text-[11px] tracking-widest text-muted-foreground uppercase">Advance ratio</span>
        </div>
        <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="bg-up" style={{ width: `${advanceRatio ?? 0}%` }} />
          <div className="flex-1 bg-down" />
        </div>
        <p className="mt-1 font-mono text-[11px] text-muted-foreground">
          {advancers.length} up · {decliners.length} down · {rated.length} tracked
        </p>
      </div>

      <TerminalRow
        label="NSE session"
        value={session.label}
        valueClassName={session.open ? 'text-up' : 'text-muted-foreground'}
      />
      <TerminalRow label="Exchange time" value={session.time} />

      <MoverList title="Top gainers" rows={gainers} />
      <MoverList title="Top losers" rows={losers} />
    </TerminalPanel>
  )
}

function MoverList({ title, rows }: { title: string; rows: TrackedStock[] }) {
  if (rows.length === 0) return null
  return (
    <div className="border-b last:border-0">
      <p className="bg-muted/20 px-2 py-1 font-mono text-[11px] tracking-widest text-muted-foreground uppercase">
        {title}
      </p>
      {rows.map((s) => (
        <TerminalRow
          key={s.symbol}
          label={
            <span className="flex items-center gap-1">
              <ChartButton symbol={s.symbol} />
              {s.symbol}
            </span>
          }
          value={
            <span className="inline-flex items-center gap-1">
              <span
                className={pctClass(s.changePercent)}
              >{`${arrow(s.changePercent)} ${signedPct(s.changePercent)}`}</span>
              <WatchlistButton symbol={s.symbol} className="-my-1" />
            </span>
          }
        />
      ))}
    </div>
  )
}

// Surfaces GET /api/events/attention - which tracked stocks are getting more event coverage than
// their own normal pace (see docs/events-feed.md). Same scores the Events page charts, condensed.
function AttentionPanel({ attention }: { attention?: AttentionScore[] }) {
  const hot = (attention ?? [])
    .filter((a) => a.is_new_attention || (a.ratio != null && a.ratio >= 1.3))
    .slice(0, 8)
  return (
    <TerminalPanel
      title="Unusual Attention"
      accent="text-fuchsia-500"
      actions={<ScanButton symbols={hot.map((a) => a.symbol)} name="Unusual attention" source="attention" />}
    >
      {!attention ? (
        <PanelLoading />
      ) : hot.length === 0 ? (
        <PanelEmpty>Nothing above its usual coverage pace.</PanelEmpty>
      ) : (
        hot.map((a) => (
          // the bookmark sits beside the link, not inside it - a menu inside an anchor would navigate
          <div key={a.symbol} className="flex items-center pr-1 hover:bg-muted/40">
            <Link
              to="/stock/$exchange/$symbol"
              params={{ exchange: 'NSE', symbol: a.symbol }}
              className="block min-w-0 flex-1"
            >
              <TerminalRow
                label={
                  <>
                    <ChartButton symbol={a.symbol} className="mr-1 align-middle" />
                    <span className="font-semibold text-foreground">{a.symbol}</span>{' '}
                    <span className="text-muted-foreground">
                      {a.recent_count} evt{a.recent_count === 1 ? '' : 's'}
                    </span>
                  </>
                }
                value={a.is_new_attention ? 'NEW' : `${a.ratio}×`}
                valueClassName="text-fuchsia-500"
              />
            </Link>
            <WatchlistButton symbol={a.symbol} />
          </div>
        ))
      )}
    </TerminalPanel>
  )
}

function EventsPanel({ events }: { events?: FeedEvent[] }) {
  return (
    <TerminalPanel
      title="Recent Events"
      accent="text-up"
      actions={
        <ScanButton
          symbols={(events ?? []).slice(0, 12).map((e) => e.symbol)}
          name="Recent events"
          source="events"
        />
      }
    >
      {!events ? (
        <PanelLoading />
      ) : events.length === 0 ? (
        <PanelEmpty>
          No events yet — run a scan from the{' '}
          <Link to="/events" className="underline">
            Events
          </Link>{' '}
          page.
        </PanelEmpty>
      ) : (
        events.slice(0, 12).map((e) => (
          <div key={e.id} className="border-b border-border/40 px-2 py-1 font-mono text-xs last:border-0">
            <div className="flex items-center gap-2">
              <ChartButton symbol={e.symbol} className="shrink-0" />
              <Link
                to="/stock/$exchange/$symbol"
                params={{ exchange: 'NSE', symbol: e.symbol }}
                className="shrink-0 font-semibold hover:underline"
              >
                {e.symbol}
              </Link>
              <span className="truncate text-muted-foreground" title={e.headline}>
                {e.headline}
              </span>
              <span
                className={`ml-auto shrink-0 text-[11px] uppercase ${
                  e.sentiment_label === 'positive'
                    ? 'text-up'
                    : e.sentiment_label === 'negative'
                      ? 'text-down'
                      : 'text-muted-foreground'
                }`}
              >
                {e.event_time ? formatDate(e.event_time) : ''}
              </span>
              <WatchlistButton symbol={e.symbol} className="-my-1" />
            </div>
          </div>
        ))
      )}
    </TerminalPanel>
  )
}

// NSE's own top gainers/losers table (nseindia.com/market-data/top-gainers-losers), served from the
// backend's once-a-day cache. Two things shape this panel:
//
// - The payload carries SEVEN index buckets (NIFTY 50 / BANK NIFTY / NIFTY NEXT 50 / >Rs20 / <Rs20 /
//   F&O / All Securities) for both directions, so the bucket is a selector, exactly like NSE's own
//   page - showing one hardcoded cut would throw away six sevenths of a response already fetched.
// - It's a post-close snapshot, not a live feed. The session date it belongs to is in the header,
//   so a Monday morning reading of Friday's table can never be mistaken for today's move.
const MOVER_DIRECTIONS = [
  { key: 'gainers', label: 'Gainers' },
  { key: 'losers', label: 'Losers' },
]

// Turnover arrives in ₹ lakh. Crore is how an Indian trader reads a day's value traded.
const crore = (lakh: number | null | undefined) =>
  lakh == null ? '—' : `${fmt(lakh / 100, lakh >= 10000 ? 0 : 1)}`
const volume = (n: number | null | undefined) =>
  n == null ? '—' : n >= 1e7 ? `${fmt(n / 1e7, 1)}Cr` : n >= 1e5 ? `${fmt(n / 1e5, 1)}L` : num(n)

function MoversPanel({
  data,
  isFetching,
  onRefresh,
}: {
  data?: MarketMovers
  isFetching: boolean
  onRefresh: () => void
}) {
  const [bucket, setBucket] = useState('allSec')
  const [direction, setDirection] = useState<'gainers' | 'losers'>('gainers')
  const groups = data?.groups ?? []
  const active = groups.find((g) => g.key === bucket) ?? groups[0]
  const [sort, setSort] = useState<Sort>(null)
  // Sorted across the whole bucket before the top 12 are cut, so "Vol, highest first" is the
  // heaviest-traded movers rather than a reshuffle of whichever 12 NSE listed first.
  const rows = sortRows(active?.[direction] ?? [], sort, {
    symbol: (r) => r.symbol,
    ltp: (r) => r.ltp,
    chg: (r) => r.perChange,
    vol: (r) => r.trade_quantity,
    turnover: (r) => r.turnover,
  })

  return (
    <TerminalPanel
      title="Top Gainers / Losers"
      accent="text-accent"
      actions={
        <>
          {groups.length > 0 && (
            <select
              value={active?.key ?? ''}
              onChange={(e) => setBucket(e.target.value)}
              className="h-6 rounded border bg-background px-1 font-mono text-[11px] uppercase"
              aria-label="Index bucket"
            >
              {groups.map((g) => (
                <option key={g.key} value={g.key}>
                  {g.label}
                </option>
              ))}
            </select>
          )}
          <RefreshButton busy={isFetching} onClick={onRefresh} label="Refresh movers" />
        </>
      }
    >
      {!data ? (
        <PanelLoading />
      ) : (
        <>
          <div className="flex items-center gap-1 border-b bg-muted/20 px-1.5 py-1 font-mono text-[11px]">
            {MOVER_DIRECTIONS.map((d) => (
              <Button
                key={d.key}
                variant={direction === d.key ? 'secondary' : 'ghost'}
                size="sm"
                className={`h-5 font-mono text-[11px] uppercase ${
                  direction === d.key ? (d.key === 'gainers' ? 'text-up' : 'text-down') : ''
                }`}
                onClick={() => setDirection(d.key as 'gainers' | 'losers')}
              >
                {d.label}
              </Button>
            ))}
            <span
              className="ml-auto tracking-widest text-muted-foreground uppercase"
              title={
                data.fetched_at ? `Fetched ${new Date(data.fetched_at).toLocaleString('en-GB')}` : undefined
              }
            >
              {data.stale && <span className="mr-1 text-warning">STALE</span>}
              {data.timestamp ?? data.trade_date ?? '—'}
            </span>
          </div>

          {rows.length === 0 ? (
            <PanelEmpty>Nothing in this bucket for that session.</PanelEmpty>
          ) : (
            <table className="w-full font-mono text-xs">
              <thead>
                <tr className="border-b text-[11px] tracking-widest text-muted-foreground uppercase">
                  <th className="w-6 py-1 pl-1">
                    <ScanButton
                      symbols={rows.slice(0, 12).map((r) => r.symbol)}
                      name={`NSE ${direction} · ${bucket}`}
                      source={`nse-movers:${direction}:${bucket}`}
                    />
                  </th>
                  <SortTh label="Symbol" k="symbol" sort={sort} onSort={setSort} align="left" first="asc" />
                  <SortTh label="LTP" k="ltp" sort={sort} onSort={setSort} />
                  <SortTh label="Chg%" k="chg" sort={sort} onSort={setSort} />
                  <SortTh label="Vol" k="vol" sort={sort} onSort={setSort} />
                  <SortTh label="₹Cr" k="turnover" sort={sort} onSort={setSort} />
                  <th className="w-7" />
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 12).map((r) => (
                  <tr key={r.symbol} className="border-b border-border/40 last:border-0 hover:bg-muted/40">
                    <td className="py-1 pl-1">
                      <ChartButton symbol={r.symbol} />
                    </td>
                    <td className="px-2 py-1">
                      <Link
                        to="/stock/$exchange/$symbol"
                        params={{ exchange: 'NSE', symbol: r.symbol }}
                        className="font-semibold hover:underline"
                      >
                        {r.symbol}
                      </Link>
                      {/* An ex-dividend/bonus date is often the entire reason a name is in this
                          table - marking it stops a mechanical drop reading as a sell-off. */}
                      {r.ca_purpose && (
                        <span className="ml-1 text-[10px] text-warning" title={r.ca_purpose}>
                          CA
                        </span>
                      )}
                      {r.series && r.series !== 'EQ' && (
                        <span className="ml-1 text-[10px] text-muted-foreground">{r.series}</span>
                      )}
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums">{num(r.ltp)}</td>
                    <td className={`px-2 py-1 text-right tabular-nums ${pctClass(r.perChange)}`}>
                      {arrow(r.perChange)} {signedPct(r.perChange)}
                    </td>
                    <td className="px-2 py-1 text-right text-muted-foreground tabular-nums">
                      {volume(r.trade_quantity)}
                    </td>
                    <td className="px-2 py-1 text-right text-muted-foreground tabular-nums">
                      {crore(r.turnover)}
                    </td>
                    <td className="py-1 pr-1 text-right">
                      <WatchlistButton symbol={r.symbol} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </TerminalPanel>
  )
}

// Surfaces GET /api/macro-indices - NSE's full index-performance table
// (nseindia.com/market-data/index-performances), ~100+ indices grouped by category. A category
// filter keeps the table compact - showing every group at once would be ~150 rows of mono text.
// Defaults to "BROAD MARKET INDICES" (NIFTY 50 / NEXT 50 / MIDCAP / SMALLCAP), the most-glanced cut.
const DEFAULT_GROUP = 'BROAD MARKET INDICES'

function MacroIndicesPanel({
  data,
  isFetching,
  onRefresh,
}: {
  data?: MacroIndices
  isFetching: boolean
  onRefresh: () => void
}) {
  const [group, setGroup] = useState(DEFAULT_GROUP)
  const groups = data?.groups ?? []
  const active = groups.find((g) => g.key === group) ?? groups[0]
  const [sort, setSort] = useState<Sort>(null)
  const rows = sortRows(active?.indices ?? [], sort, {
    name: (i) => i.name,
    last: (i) => i.last,
    chg: (i) => i.percentChange,
    d30: (i) => i.perChange30d,
    y1: (i) => i.perChange365d,
    pe: (i) => (i.pe == null ? null : Number(i.pe)),
    // breadth as a ratio, so 40/10 outranks 45/45
    breadth: (i) =>
      i.advances == null || i.declines == null ? null : Number(i.advances) / Math.max(1, Number(i.declines)),
  })

  return (
    <TerminalPanel
      className="lg:col-span-2"
      title="Macro Indices"
      accent="text-chart-5"
      actions={
        <>
          {groups.length > 0 && (
            <select
              value={active?.key ?? ''}
              onChange={(e) => setGroup(e.target.value)}
              className="h-6 rounded border bg-background px-1 font-mono text-[11px] uppercase"
              aria-label="Index category"
            >
              {groups.map((g) => (
                <option key={g.key} value={g.key}>
                  {g.key}
                </option>
              ))}
            </select>
          )}
          <RefreshButton busy={isFetching} onClick={onRefresh} label="Refresh macro indices" />
        </>
      }
    >
      {!data ? (
        <PanelLoading />
      ) : rows.length === 0 ? (
        <PanelEmpty>No indices in this category.</PanelEmpty>
      ) : (
        <table className="w-full font-mono text-xs">
          <thead>
            <tr className="border-b text-[11px] tracking-widest text-muted-foreground uppercase">
              <SortTh label="Index" k="name" sort={sort} onSort={setSort} align="left" first="asc" />
              <SortTh label="Last" k="last" sort={sort} onSort={setSort} />
              <SortTh label="Chg%" k="chg" sort={sort} onSort={setSort} />
              <SortTh label="30d" k="d30" sort={sort} onSort={setSort} />
              <SortTh label="1y" k="y1" sort={sort} onSort={setSort} />
              <SortTh label="PE" k="pe" sort={sort} onSort={setSort} />
              <SortTh label="Adv/Dec" k="breadth" sort={sort} onSort={setSort} />
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.symbol || i.name} className="border-b border-border/40 last:border-0">
                <td className="px-2 py-1 font-semibold" title={i.name}>
                  <span className="truncate">{i.name}</span>
                </td>
                <td className="px-2 py-1 text-right tabular-nums">{num(i.last)}</td>
                <td className={`px-2 py-1 text-right tabular-nums ${pctClass(i.percentChange)}`}>
                  {arrow(i.percentChange)} {signedPct(i.percentChange)}
                </td>
                <td className={`px-2 py-1 text-right tabular-nums ${pctClass(i.perChange30d)}`}>
                  {signedPct(i.perChange30d)}
                </td>
                <td className={`px-2 py-1 text-right tabular-nums ${pctClass(i.perChange365d)}`}>
                  {signedPct(i.perChange365d)}
                </td>
                <td className="px-2 py-1 text-right text-muted-foreground tabular-nums">{i.pe ?? '—'}</td>
                <td className="px-2 py-1 text-right tabular-nums">
                  <span className="text-up">{i.advances ?? '—'}</span>
                  <span className="text-muted-foreground">/</span>
                  <span className="text-down">{i.declines ?? '—'}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </TerminalPanel>
  )
}

function PanelLoading() {
  return (
    <div className="flex items-center justify-center gap-2 py-8 font-mono text-xs text-muted-foreground">
      <Spinner className="size-3.5" /> LOADING…
    </div>
  )
}

function PanelEmpty({ children }: { children: React.ReactNode }) {
  return <p className="px-2 py-6 text-center font-mono text-xs text-muted-foreground">{children}</p>
}

function RefreshButton({ busy, onClick, label }: { busy: boolean; onClick: () => void; label: string }) {
  return (
    <Button size="icon-sm" variant="ghost" className="size-5" aria-label={label} onClick={onClick}>
      {busy ? <Spinner className="size-3" /> : <RefreshCwIcon className="size-3" />}
    </Button>
  )
}

// --- status bar ------------------------------------------------------------------------------
// Everything here is measured, not decorative: SESSION counts up from page mount, LAT is the last
// /api/stocks round-trip, MEM only renders where the browser actually exposes it (Chromium's
// performance.memory), and FEEDS reflects real query error state.
function StatusBar({
  session,
  latencyMs,
  symbolCount,
  stale,
  lastUpdated,
}: {
  session: number
  latencyMs: number | null
  symbolCount: number
  stale: boolean
  /** Already formatted as a clock time, or null before the first load. */
  lastUpdated: string | null
}) {
  // Chromium only - performance.memory is non-standard, so the panel just omits MEM elsewhere.
  const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border bg-card/40 px-3 py-1.5 font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
      <span className="text-foreground">NSE TERMINAL</span>
      <span>
        SESSION: <span className="text-foreground tabular-nums">{clock(session)}</span>
      </span>
      <span>
        SYMBOLS: <span className="text-foreground tabular-nums">{symbolCount}</span>
      </span>
      <span>
        FEEDS: <span className={stale ? 'text-down' : 'text-up'}>{stale ? 'DEGRADED' : 'CONNECTED'}</span>
      </span>
      <span className="ml-auto">
        LAT:{' '}
        <span className="text-foreground tabular-nums">{latencyMs == null ? '—' : `${latencyMs}ms`}</span>
      </span>
      {mem != null && (
        <span>
          MEM: <span className="text-foreground tabular-nums">{Math.round(mem / 1048576)}MB</span>
        </span>
      )}
      <span>
        UPDATED: <span className="text-foreground tabular-nums">{lastUpdated ?? '—'}</span>
      </span>
    </div>
  )
}

// --- watchlist management (unchanged behaviour, terminal styling) -----------------------------
function AddStock({ onAdded }: { onAdded: () => void }) {
  const [symbol, setSymbol] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!symbol.trim() || loading) return
    setLoading(true)
    try {
      const res = await fetch('/api/stocks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: symbol.trim() }),
      })
      if (!res.ok) {
        const { detail } = await res.json().catch(() => ({}))
        throw new Error(detail || 'Failed to add stock')
      }
      const { symbol: added } = await res.json()
      toast.success(`${added} added`)
      setSymbol('')
      onAdded()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex gap-1">
      <Input
        value={symbol}
        onChange={(e) => setSymbol(e.target.value)}
        placeholder="ADD SYMBOL"
        className="h-7 w-36 font-mono text-xs uppercase placeholder:normal-case"
        disabled={loading}
      />
      <Button type="submit" size="icon-sm" className="size-7" disabled={loading} aria-label="Add stock">
        {loading ? <Spinner className="size-3.5" /> : <PlusIcon className="size-3.5" />}
      </Button>
    </form>
  )
}

// A stock can belong to any number of watchlists (composite symbol+list_name key on the
// backend), so this is a checkbox menu rather than a single-select - toggling one list on/off
// doesn't touch its membership in any other.
/** Save a stock to one or more watchlists, from any row on the page. Self-contained (it reads the
 *  watchlist queries the page already has cached), so the movers, events and attention rows get it
 *  as easily as the watchlist table. A stock that isn't tracked yet - most of NSE's gainers - is
 *  tracked first: the watchlist table lists tracked stocks, so an untracked one would vanish. */
function WatchlistButton({ symbol, className }: { symbol: string; className?: string }) {
  const queryClient = useQueryClient()
  const { data: watchlist = [] } = useQuery({ queryKey: ['watchlist'], queryFn: getWatchlist })
  const { data: lists = [] } = useQuery({ queryKey: ['watchlists'], queryFn: getWatchlistNames })
  const memberOf = new Set(watchlist.filter((w) => w.symbol === symbol).map((w) => w.list_name))
  const refresh = () =>
    ['stocks', 'watchlist', 'watchlists'].forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }))

  const add = async (listName: string) => {
    const tracked = (queryClient.getQueryData<TrackedStock[]>(['stocks']) ?? []).some(
      (s) => s.symbol === symbol,
    )
    const id = toast.loading(tracked ? `Saving ${symbol}…` : `Tracking ${symbol}…`)
    try {
      if (!tracked) await addStock(symbol)
      const res = await fetch(`/api/watchlist/${symbol}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ list_name: listName }),
      })
      if (!res.ok) throw new Error(`Couldn't save ${symbol} to ${listName}`)
      toast.success(`${symbol} added to ${listName}`, { id })
    } catch (e) {
      toast.error((e as Error).message, { id })
    }
    refresh()
  }

  const remove = async (listName: string) => {
    await fetch(`/api/watchlist/${symbol}?list_name=${encodeURIComponent(listName)}`, { method: 'DELETE' })
    toast.success(`${symbol} removed from ${listName}`)
    refresh()
  }

  const createNew = () => {
    const name = window.prompt('New watchlist name (e.g. Banking, IT, Long term)')
    if (name?.trim()) add(name.trim())
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn('size-6 shrink-0', className)}
            aria-label={`Save ${symbol} to watchlist`}
            title={memberOf.size ? `In ${[...memberOf].join(', ')}` : 'Add to watchlist'}
            onClick={(e) => e.stopPropagation()}
          />
        }
      >
        <BookmarkIcon
          className={`size-3.5 ${memberOf.size ? 'text-primary' : 'text-muted-foreground'}`}
          fill={memberOf.size ? 'currentColor' : 'none'}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48" onClick={(e) => e.stopPropagation()}>
        {lists.map((name) => (
          <DropdownMenuCheckboxItem
            key={name}
            checked={memberOf.has(name)}
            onCheckedChange={(checked) => (checked ? add(name) : remove(name))}
          >
            {name}
          </DropdownMenuCheckboxItem>
        ))}
        {lists.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onClick={createNew}>
          <PlusIcon className="size-4" /> New watchlist…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function CreateWatchlistDialog({ onCreated }: { onCreated: (name: string) => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || loading) return
    setLoading(true)
    try {
      const res = await fetch('/api/watchlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      })
      if (!res.ok) {
        const { detail } = await res.json().catch(() => ({}))
        throw new Error(detail || 'Failed to create watchlist')
      }
      toast.success(`${name.trim()} created`)
      onCreated(name.trim())
      setName('')
      setOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={<Button variant="ghost" size="icon-sm" className="size-6" aria-label="New watchlist" />}
      >
        <PlusIcon className="size-3.5" />
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New watchlist</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex gap-2">
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Banking, IT, Long term"
          />
          <Button type="submit" disabled={loading}>
            {loading ? <Spinner className="size-4" /> : 'Create'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function WatchlistTabMenu({
  name,
  stockCount,
  onRenamed,
  onDeleted,
}: {
  name: string
  stockCount: number
  onRenamed: (name: string) => void
  onDeleted: () => void
}) {
  const [editOpen, setEditOpen] = useState(false)
  const [newName, setNewName] = useState(name)
  const [loading, setLoading] = useState(false)

  const openEdit = () => {
    setNewName(name)
    setEditOpen(true)
  }

  const rename = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = newName.trim()
    if (!trimmed || trimmed === name || loading) return
    setLoading(true)
    try {
      const res = await fetch(`/api/watchlists/${encodeURIComponent(name)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_name: trimmed }),
      })
      if (!res.ok) {
        const { detail } = await res.json().catch(() => ({}))
        throw new Error(detail || 'Failed to rename watchlist')
      }
      toast.success(`Renamed to ${trimmed}`)
      onRenamed(trimmed)
      setEditOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  const remove = async () => {
    if (stockCount > 0 || loading) return
    setLoading(true)
    try {
      const res = await fetch(`/api/watchlists/${encodeURIComponent(name)}`, { method: 'DELETE' })
      if (!res.ok) {
        const { detail } = await res.json().catch(() => ({}))
        throw new Error(detail || 'Failed to delete watchlist')
      }
      toast.success(`${name} deleted`)
      onDeleted()
      setEditOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" className="size-5" aria-label={`${name} options`} />}
        >
          <EllipsisVerticalIcon className="size-3" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={openEdit}>
            <PencilIcon className="size-4" /> Edit
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit watchlist</DialogTitle>
          </DialogHeader>
          <form onSubmit={rename} className="flex gap-2">
            <Input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} />
            <Button type="submit" disabled={loading || !newName.trim() || newName.trim() === name}>
              Save
            </Button>
          </form>
          <DialogFooter>
            <Tooltip>
              <TooltipTrigger render={<span className="inline-flex" />}>
                <Button variant="destructive" disabled={stockCount > 0 || loading} onClick={remove}>
                  Delete
                </Button>
              </TooltipTrigger>
              {stockCount > 0 && (
                <TooltipContent>
                  Move or remove its {stockCount} stock{stockCount === 1 ? '' : 's'} to delete this watchlist
                </TooltipContent>
              )}
            </Tooltip>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

// --- page ------------------------------------------------------------------------------------
export default function StocksList() {
  usePageTitle()
  useEffect(() => {
    pingActivity('review').catch(() => {})
  }, [])

  const queryClient = useQueryClient()
  const navigate = useNavigate({ from: '/' })
  const { list } = useSearch({ from: '/' })
  const tab = list ?? 'All'
  const setTab = (name: string) =>
    navigate({ search: (prev) => ({ ...prev, list: name === 'All' ? undefined : name }), replace: true })
  const [dragName, setDragName] = useState<string | null>(null)
  const [session, setSession] = useState(0)
  const [latencyMs, setLatencyMs] = useState<number | null>(null)
  const mountedAt = useRef(Date.now())

  useEffect(() => {
    const id = setInterval(() => setSession(Math.floor((Date.now() - mountedAt.current) / 1000)), 1000)
    return () => clearInterval(id)
  }, [])

  // Timed so the status bar's LAT figure is a real round-trip, not a guess - react-query v5 has
  // no onSuccess hook to measure from, so the timing wraps the fetch itself.
  const timedStocks = async () => {
    const t0 = performance.now()
    const data = await getStocks()
    setLatencyMs(Math.round(performance.now() - t0))
    return data
  }

  const stocksQuery = useQuery({ queryKey: ['stocks'], queryFn: timedStocks, refetchInterval: 30_000 })
  const indicesQuery = useQuery({ queryKey: ['indices'], queryFn: getIndices, refetchInterval: 60_000 })
  const { data: watchlist = [] } = useQuery({ queryKey: ['watchlist'], queryFn: getWatchlist })
  const { data: lists = [] } = useQuery({ queryKey: ['watchlists'], queryFn: getWatchlistNames })
  const listParam = tab === 'All' ? undefined : tab
  const { data: events } = useQuery({
    queryKey: ['events', listParam ?? 'all'],
    queryFn: () => getEvents(listParam),
    refetchInterval: 120_000,
  })
  const { data: attention } = useQuery({
    queryKey: ['eventsAttention', listParam ?? 'all'],
    queryFn: () => getEventsAttention(listParam),
    refetchInterval: 120_000,
  })
  // NSE's post-close gainers/losers table. The backend only goes out to NSE once a calendar day
  // (the table doesn't move intraday), so polling it here would just re-read the same cached row -
  // an hourly refetch is enough to pick up the new session after a close.
  const moversQuery = useQuery({
    queryKey: ['marketMovers'],
    queryFn: () => getMarketMovers(),
    refetchInterval: 3_600_000,
  })
  // NSE's full index-performance table (nseindia.com/market-data/index-performances) - slow-rotating
  // macro context, 5min cache on the backend. Polled less often than the watchlist's own prices.
  const macroQuery = useQuery({
    queryKey: ['macroIndices'],
    queryFn: getMacroIndices,
    refetchInterval: 300_000,
  })
  const stocks = stocksQuery.data
  const load = () => {
    ;['stocks', 'watchlist', 'watchlists'].forEach((key) =>
      queryClient.invalidateQueries({ queryKey: [key] }),
    )
  }

  // A symbol can sit in more than one watchlist, so membership is a set per symbol rather than a
  // single name.
  const membersOf = useMemo(() => {
    const m = new Map()
    watchlist.forEach((w) => {
      if (!m.has(w.symbol)) m.set(w.symbol, new Set())
      m.get(w.symbol).add(w.list_name)
    })
    return m
  }, [watchlist])
  const stockCountOf = (name: string) => watchlist.filter((w) => w.list_name === name).length
  const visible = tab === 'All' ? stocks : stocks?.filter((s) => membersOf.get(s.symbol)?.has(tab))
  // Kept across watchlist tabs: switching from All to a list should keep "by Chg%".
  const [stockSort, setStockSort] = useState<Sort>(null)
  const { bySymbol: strengthOf } = useStrength()
  const sortedVisible = sortRows(visible ?? [], stockSort, {
    symbol: (s) => s.symbol,
    price: (s) => s.price,
    chg: (s) => s.changePercent,
    reports: (s) => s.report_count,
    rs: (s) => strengthOf.get(s.symbol)?.rs,
    updated: (s) => s.last_scraped,
  })

  const dropOn = (targetName: string) => {
    if (!dragName || dragName === targetName) return
    const next = [...lists]
    next.splice(next.indexOf(dragName), 1)
    next.splice(next.indexOf(targetName), 0, dragName)
    queryClient.setQueryData(['watchlists'], next)
    fetch('/api/watchlists/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ names: next }),
    })
  }

  const lastUpdated = stocksQuery.dataUpdatedAt
    ? new Date(stocksQuery.dataUpdatedAt).toLocaleTimeString('en-GB')
    : null

  const { layout, hidden, setLayout, setHidden } = useHomeLayout()

  // Every panel by id, placed by the grid below from the saved layout (lib/homeLayout.ts).
  const panels: Record<string, React.ReactNode> = {
    indices: (
      <IndicesPanel
        indices={indicesQuery.data}
        isFetching={indicesQuery.isFetching}
        onRefresh={() => indicesQuery.refetch()}
      />
    ),
    watchlist: (
      <TerminalPanel
        title={`Watchlist · ${tab}`}
        accent="text-primary"
        actions={
          <>
            <AddStock onAdded={load} />
            <Button
              size="icon-sm"
              variant="ghost"
              className="size-5"
              aria-label="Events"
              render={<Link to="/events" />}
            >
              <RadarIcon className="size-3" />
            </Button>
            <RefreshButton
              busy={stocksQuery.isFetching}
              onClick={() => stocksQuery.refetch()}
              label="Refresh prices"
            />
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-0.5 border-b border-border bg-panel-head px-1.5 py-1">
          {lists.length > 0 && (
            <Button variant={tab === 'All' ? 'secondary' : 'ghost'} size="xs" onClick={() => setTab('All')}>
              ALL
            </Button>
          )}
          {lists.map((name) => (
            <div
              key={name}
              draggable
              onDragStart={() => setDragName(name)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                dropOn(name)
              }}
              onDragEnd={() => setDragName(null)}
              className={`flex cursor-grab items-center rounded transition-opacity active:cursor-grabbing ${
                dragName === name ? 'opacity-40' : ''
              }`}
            >
              <Button
                variant={tab === name ? 'secondary' : 'ghost'}
                size="xs"
                className="uppercase"
                onClick={() => setTab(name)}
              >
                {name}
              </Button>
              <WatchlistTabMenu
                name={name}
                stockCount={stockCountOf(name)}
                onRenamed={(newName) => {
                  load()
                  setTab(newName)
                }}
                onDeleted={() => {
                  load()
                  setTab('All')
                }}
              />
            </div>
          ))}
          <CreateWatchlistDialog
            onCreated={(name) => {
              load()
              setTab(name)
            }}
          />
        </div>

        {!stocks && <PanelLoading />}

        {visible?.length === 0 && (
          <PanelEmpty>
            {tab === 'All'
              ? 'No stocks tracked yet — add one above, or ask the chat about an NSE ticker.'
              : `Nothing in ${tab} yet — save a stock to it with the bookmark button.`}
          </PanelEmpty>
        )}

        {visible && visible.length > 0 && (
          // Scrolls past 600px so a long list doesn't push the panels below off the screen; the
          // header stays put so the sort controls are always in reach.
          <div className="min-h-0 flex-1 overflow-y-auto">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-panel-head">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-6 pl-1">
                    <ScanButton
                      symbols={sortedVisible.map((s) => s.symbol)}
                      name={tab === 'All' ? 'All tracked stocks' : tab}
                      source={tab === 'All' ? 'tracked' : `watchlist:${tab}`}
                    />
                  </TableHead>
                  <SortTh
                    label="Symbol"
                    k="symbol"
                    sort={stockSort}
                    onSort={setStockSort}
                    align="left"
                    first="asc"
                  />
                  <SortTh label="LTP" k="price" sort={stockSort} onSort={setStockSort} />
                  <SortTh label="Chg %" k="chg" sort={stockSort} onSort={setStockSort} />
                  <SortTh label="RS" k="rs" sort={stockSort} onSort={setStockSort} />
                  <SortTh label="Rpts" k="reports" sort={stockSort} onSort={setStockSort} />
                  <SortTh label="Updated" k="updated" sort={stockSort} onSort={setStockSort} />
                  <TableHead>Flags</TableHead>
                  <TableHead className="w-16" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedVisible.map((s) => (
                  <TableRow
                    key={s.symbol}
                    className="cursor-pointer"
                    onClick={() =>
                      navigate({
                        to: '/stock/$exchange/$symbol',
                        params: { exchange: 'NSE', symbol: s.symbol },
                      })
                    }
                  >
                    <TableCell className="pl-1">
                      <ChartButton symbol={s.symbol} />
                    </TableCell>
                    <TableCell className="font-semibold">{s.symbol}</TableCell>
                    <TableCell className="text-right">{inr(s.price)}</TableCell>
                    <TableCell className="text-right">
                      <Change value={s.changePercent} variant="pill" />
                    </TableCell>
                    <TableCell className="text-right">
                      <RsPill rs={strengthOf.get(s.symbol)?.rs} />
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">{s.report_count}</TableCell>
                    <TableCell className="text-right text-2xs text-muted-foreground">
                      {formatDate(s.last_scraped)}
                    </TableCell>
                    <TableCell>
                      <span className="flex gap-1">
                        <ResultsBadge symbol={s.symbol} />
                        <SurveillanceBadge symbol={s.symbol} />
                      </span>
                    </TableCell>
                    <TableCell className="px-1 text-right whitespace-nowrap">
                      <WatchlistButton symbol={s.symbol} />
                      <DeleteStockButton
                        symbol={s.symbol}
                        onDeleted={load}
                        stopPropagation
                        className="text-muted-foreground"
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </TerminalPanel>
    ),
    pulse: <MarketPulsePanel stocks={visible} />,
    attention: <AttentionPanel attention={attention} />,
    events: <EventsPanel events={events} />,
    movers: (
      <MoversPanel
        data={moversQuery.data}
        isFetching={moversQuery.isFetching}
        onRefresh={async () => {
          await getMarketMovers(true)
          moversQuery.refetch()
        }}
      />
    ),
    macro: (
      <MacroIndicesPanel
        data={macroQuery.data}
        isFetching={macroQuery.isFetching}
        onRefresh={() => macroQuery.refetch()}
      />
    ),
    sectors: <SectorPerformancePanel />,
  }
  const gridPanels = HOME_PANELS.filter((p) => p.layout && !hidden.includes(p.id))

  return (
    <div className="flex flex-col gap-1">
      {!hidden.includes('ticker') && <TickerTape indices={indicesQuery.data} />}
      {!hidden.includes('overview') && (
        <Overview
          indices={indicesQuery.data}
          stocks={stocks}
          rsOf={(sym) => strengthOf.get(sym)?.rs}
          attention={attention}
        />
      )}

      {gridPanels.length === 0 ? (
        <PanelEmpty>Every panel is hidden - turn some back on from Customize.</PanelEmpty>
      ) : (
        <BoardGrid
          panels={gridPanels.map((p) => ({ id: p.id, layout: layout[p.id] ?? p.layout! }))}
          // Always movable and resizable, no edit mode. Saved only when a drag or resize ends:
          // hiding a panel makes the grid close the gap, and that reflow must not overwrite where
          // everything else was placed.
          edit
          onCommit={(next) => setLayout([...next])}
        >
          {gridPanels.map((p) => (
            // The grid item. react-grid-layout appends its resize handle as a child of this div, so
            // nothing here may style children wholesale - an earlier `*:h-full` stretched the handle
            // and the drag bar over the whole panel. The handle is raised above the panel content.
            <div
              key={p.id}
              className={cn(
                'group/cell relative [&>.react-resizable-handle]:z-30',
                // A corner to resize from, shown on hover - the library's own handle is a dark
                // triangle that disappears on the dark theme
                '[&>.react-resizable-handle]:size-4 [&>.react-resizable-handle]:rounded-tl-md [&>.react-resizable-handle]:opacity-0 [&>.react-resizable-handle]:transition-opacity hover:[&>.react-resizable-handle]:bg-primary/60 hover:[&>.react-resizable-handle]:opacity-100',
              )}
            >
              {/* Drag grip: a small pill at the top centre on hover, so it never covers the panel's
                  own header buttons the way a full-width bar did. */}
              <div className="panel-drag absolute top-0 left-1/2 z-20 flex h-5 -translate-x-1/2 cursor-move items-center gap-1 rounded-b-md border border-t-0 border-primary/40 bg-primary/15 px-2 text-[11px] font-medium opacity-0 backdrop-blur-sm transition-opacity group-hover/cell:opacity-100">
                <MoveIcon className="size-3" />
                {p.label}
                <button
                  type="button"
                  className="panel-action ml-1 rounded p-0.5 hover:bg-background/60"
                  aria-label={`Hide ${p.label}`}
                  title="Hide this panel"
                  onClick={() => setHidden(p.id, true)}
                >
                  <EyeOffIcon className="size-3" />
                </button>
              </div>
              {/* the panel fills the cell the grid sized; its body scrolls inside it */}
              <div className="h-full *:h-full">{panels[p.id]}</div>
            </div>
          ))}
        </BoardGrid>
      )}

      {!hidden.includes('status') && (
        <StatusBar
          session={session}
          latencyMs={latencyMs}
          symbolCount={stocks?.length ?? 0}
          stale={stocksQuery.isError || indicesQuery.isError}
          lastUpdated={lastUpdated}
        />
      )}
    </div>
  )
}
