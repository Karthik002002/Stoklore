import { useMemo, useState } from 'react'
import StockLinks from '@/components/StockLinks'
import ResultsBadge from '@/components/ResultsBadge'
import SurveillanceBadge from '@/components/SurveillanceBadge'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { ArrowLeftIcon, ChevronDownIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button, Spinner } from '@/design-system'
import { cn } from '@/lib/utils'
import { fmt, inr } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import type { ReplayBar, ReplayOrder } from '@/features/bar-replay/store'
import type { PaperModifyRequest, PaperPosition } from '@/services/api'
import PositionTicket from '@/components/PositionTicket'
import TradingChart, { intradayLoaders, isIntraday } from '@/features/bar-replay/TradingChart'
import { riskReward } from '@/features/bar-replay/orderEngine'
import type { ChartMarker } from '@/features/bar-replay/ReplayChart'
import { DRAFT_ID, editDraft, useTicketDraft } from '@/lib/ticketDraft'
import { BUY_COLOR, SELL_COLOR, barOfFill } from '@/lib/entryMarker'
import { useBarReplayStore } from '@/features/bar-replay/store'
import { closePaperPosition, getLivePositions, getPaperPositions, modifyPaperPosition } from '@/services/api'
import { TimeframeSelect, chartQuery } from '@/features/bar-replay/ChartControls'

// A paper position is the same object the replay chart already knows how to draw - an entry, a
// direction, a quantity and two ladders of legs - so it's mapped rather than re-rendered. The whole
// point of this page is that the chart component is the Bar Replay one, unmodified.
const asOrder = (p: PaperPosition): ReplayOrder => ({
  // The chart works in string ids; the API works in row ids. Converted here, and converted back
  // by `find` below, so neither side has to know about the other's.
  id: String(p.id),
  direction: p.direction,
  entryPrice: p.entry_price,
  quantity: p.quantity,
  status: p.status,
  stopLosses: p.stop_losses ?? [],
  targets: p.targets ?? [],
})

/** One line of the position panel: label left, value right, like a charting package's data window. */
function Row({
  label,
  value,
  sub,
  tone,
}: {
  label: string
  value: React.ReactNode
  sub?: React.ReactNode
  tone?: 'up' | 'down'
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn('tabular-nums', tone === 'up' && 'text-up', tone === 'down' && 'text-down')}>
        {value}
        {sub && <span className="ml-1.5 text-muted-foreground">{sub}</span>}
      </dd>
    </div>
  )
}

/** The `/paper/$symbol` page: the chart below, filling the viewport beside the nav rail, with a
 *  way back to holdings. Closing the position goes back there too. */
export default function PaperPositionChart() {
  const { symbol } = useParams({ from: '/paper/$symbol' })
  const { account } = useSearch({ from: '/paper/$symbol' })
  const navigate = useNavigate()
  usePageTitle(`${symbol} · Paper position`)
  return (
    // The whole viewport beside the nav rail, like Bar Replay: a thin symbol bar on top and the chart
    // under it, nothing else competing for height.
    <div className="fixed inset-y-0 right-0 left-[var(--sidebar-w,3.5rem)] z-40 flex flex-col bg-background">
      <PaperChart
        symbol={symbol}
        account={account ?? null}
        onClosed={() => navigate({ to: '/paper', search: { view: 'holdings', account } })}
        leading={
          <Button
            size="icon-sm"
            variant="ghost"
            nativeButton={false}
            aria-label="Back to holdings"
            render={<Link to="/paper" search={{ view: 'holdings', account }} />}
          >
            <ArrowLeftIcon className="size-4" />
          </Button>
        }
      />
    </div>
  )
}

/** One stock on the Bar Replay chart - with the chart settings and indicators saved in Bar Replay,
 *  the account's paper positions drawn and editable on it, and its price alerts. The one chart the
 *  app reuses: the paper position page and the chart modal (components/ChartModal.tsx) both render
 *  this. It fills its parent: give it a sized flex column. */
export function PaperChart({
  symbol,
  account,
  leading,
  trailing,
  side,
  footer,
  range: rangeProp,
  onRangeChange,
  onClosed,
  live = false,
  onNewOrder,
}: {
  symbol: string
  /** Paper account whose positions are drawn; null = every account's. */
  account: number | null
  /** Toolbar content before the symbol (a back button) and after the ranges (modal controls). */
  leading?: React.ReactNode
  trailing?: React.ReactNode
  /** A panel to the right of the chart - the modal's order ticket. */
  side?: React.ReactNode
  /** Under the chart, full width - the scan's mark bar. */
  footer?: React.ReactNode
  /** The range, when the host keeps it (a scan holds one range across every stock). */
  range?: string
  onRangeChange?: (range: string) => void
  /** After a position is closed from the chart. */
  onClosed?: () => void
  /** The Dhan account is picked (the chart modal): no paper positions on the chart, and the panel
   *  shows the live position in this stock instead. Its levels live on /live/$symbol. */
  live?: boolean
  /** Right-click "Buy/Sell here" on the chart - the host fills its order ticket with it. */
  onNewOrder?: (direction: 'long' | 'short', price: number | null) => void
}) {
  const queryClient = useQueryClient()
  const [ownRange, setOwnRange] = useState('D')
  const range = rangeProp ?? ownRange
  const setRange = onRangeChange ?? setOwnRange
  // The position panel sits on the candles; collapsed, it's one line - the summary is still there.
  const [panelOpen, setPanelOpen] = useState(true)
  // the zoom and the gap before the price axis, kept from one stock to the next (and across visits)
  const chartFrame = useBarReplayStore((st) => st.chartFrame ?? null)
  const setChartFrame = useBarReplayStore((st) => st.setChartFrame)

  const { data: positions = [], isPending } = useQuery({
    queryKey: ['paperPositions', account ?? null],
    queryFn: () => getPaperPositions(account ?? null),
    // Same cadence as the holdings table - the position lines move as the engine marks them.
    refetchInterval: 10_000,
    enabled: !live,
  })
  const mine = useMemo(
    () => (live ? [] : positions.filter((p) => p.symbol === symbol)),
    [positions, symbol, live],
  )
  const { data: livePositions = [] } = useQuery({
    queryKey: ['livePositions'],
    queryFn: getLivePositions,
    refetchInterval: 10_000,
    enabled: live,
  })
  const livePosition = live ? (livePositions.find((p) => p.symbol === symbol && p.net_qty) ?? null) : null

  const { data: chart, isPending: chartPending } = useQuery(chartQuery(symbol, range))
  // The chart endpoint sends a unix `time` and no `date`. ReplayChart only reads `date` for bars
  // whose time is a string (see its `stamp`), so these never reach that branch - hence the cast
  // rather than inventing a date field the API does not send.
  const bars = useMemo(() => (chart?.bars ?? []) as unknown as ReplayBar[], [chart])
  const loaders = useMemo(() => intradayLoaders(symbol, range), [symbol, range])

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['paperPositions'] })

  // Every on-chart edit goes straight to the server - nothing about this page is persisted
  // locally, so a reload shows exactly what the account actually holds.
  const modify = useMutation({
    mutationFn: ({ id, stop_losses, targets }: { id: number } & PaperModifyRequest) =>
      modifyPaperPosition(id, { stop_losses, targets }),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  })
  const close = useMutation({
    mutationFn: (id: number) => closePaperPosition(id),
    onSuccess: (data) => {
      refresh()
      queryClient.invalidateQueries({ queryKey: ['manualTrades'] })
      toast.success(`Closed at ${inr(data.closed_at)}`)
      onClosed?.()
    },
    onError: (e) => toast.error(e.message),
  })

  const closePart = useMutation({
    mutationFn: ({ id, qty }: { id: number; qty: number }) => closePaperPosition(id, qty),
    onSuccess: (data, { qty }) => {
      refresh()
      queryClient.invalidateQueries({ queryKey: ['manualTrades'] })
      toast.success(`Closed ${qty} at ${inr(data.closed_at)}`)
    },
    onError: (e) => toast.error(e.message),
  })

  const legsOf = (p: PaperPosition) => ({
    stop_losses: p.stop_losses ?? [],
    targets: p.targets ?? [],
  })
  const find = (id: string) => mine.find((p) => String(p.id) === id)

  // The order being typed into the ticket beside this chart (the chart modal's), drawn as a
  // not-yet-placed order. Every edit to it is sent back to the ticket rather than to the paper API.
  const ticketDraft = useTicketDraft((st) => (st.draft?.symbol === symbol ? st.draft : null))
  const draftOrder = useMemo<ReplayOrder | null>(
    () =>
      ticketDraft && {
        id: DRAFT_ID,
        draft: true,
        direction: ticketDraft.direction,
        status: 'pending',
        entryPrice: ticketDraft.entry,
        quantity: ticketDraft.quantity,
        stopLosses: ticketDraft.stops.map((l) => ({ ...l, qty: 0 })),
        targets: ticketDraft.targets.map((l) => ({ ...l, qty: 0 })),
      },
    [ticketDraft],
  )
  const legSide = (field: 'stopLoss' | 'target') => (field === 'stopLoss' ? 'stop' : 'target')

  // The handlers ReplayChart already calls, pointed at the paper API instead of the replay store.
  const adjustOrder = (id: string, field: 'entry' | 'stopLoss' | 'target', price: number, legId: string) => {
    if (id === DRAFT_ID) {
      editDraft(
        field === 'entry'
          ? { kind: 'entry', price }
          : { kind: 'leg', side: legSide(field), id: legId, price },
      )
      return
    }
    const p = find(id)
    if (!p) return
    const key = field === 'stopLoss' ? 'stop_losses' : 'targets'
    const legs = legsOf(p)
    modify.mutate({
      id: p.id,
      ...legs,
      [key]: legs[key].map((l) => (l.id === legId ? { ...l, price: Math.round(price * 100) / 100 } : l)),
    })
  }
  const removeLevel = (id: string, field: 'stopLoss' | 'target', legId: string) => {
    if (id === DRAFT_ID) return editDraft({ kind: 'removeLeg', side: legSide(field), id: legId })
    const p = find(id)
    if (!p) return
    const key = field === 'stopLoss' ? 'stop_losses' : 'targets'
    const legs = legsOf(p)
    modify.mutate({
      id: p.id,
      ...legs,
      [key]: legs[key].filter((l) => l.id !== legId),
    })
  }
  const adjustLegQty = (id: string, field: 'stopLoss' | 'target', legId: string, qty: number) => {
    if (id === DRAFT_ID)
      return editDraft({
        kind: 'legQty',
        side: legSide(field),
        id: legId,
        qty,
      })
    const p = find(id)
    if (!p || !(qty > 0)) return
    const key = field === 'stopLoss' ? 'stop_losses' : 'targets'
    const legs = legsOf(p)
    modify.mutate({
      id: p.id,
      ...legs,
      [key]: legs[key].map((l) => (l.id === legId ? { ...l, qty } : l)),
    })
  }
  const moveToBreakeven = (id: string) => {
    const p = find(id)
    if (!p?.stop_losses?.length) return
    modify.mutate({
      id: p.id,
      ...legsOf(p),
      stop_losses: p.stop_losses.map((l) => ({ ...l, price: p.entry_price })),
    })
  }
  const placeLevel = (id: string, field: 'stopLoss' | 'target', price: number) => {
    if (id === DRAFT_ID) return editDraft({ kind: 'addLeg', side: legSide(field), price })
    const p = find(id)
    if (!p) return
    const key = field === 'stopLoss' ? 'stop_losses' : 'targets'
    const legs = legsOf(p)
    const covered = legs[key].reduce((s, l) => s + l.qty, 0)
    const remaining = p.quantity - covered
    if (remaining <= 0) {
      toast.error(`Every share is already covered on that side`)
      return
    }
    modify.mutate({
      id: p.id,
      ...legs,
      [key]: [
        ...legs[key],
        {
          id: crypto.randomUUID(),
          price: Math.round(price * 100) / 100,
          qty: remaining,
        },
      ],
    })
  }

  // An arrow on the bar each position filled on - the same mark the closed trade's page draws, so
  // "when did I get in" reads off the chart instead of the panel. A resting limit has no fill yet.
  const markers = useMemo(
    () =>
      mine.flatMap((p): ChartMarker[] => {
        const bar = barOfFill(bars, p.opened_at)
        if (!bar || p.status !== 'open') return []
        const long = p.direction === 'long'
        return [
          {
            time: bar.time,
            position: long ? 'belowBar' : 'aboveBar',
            shape: long ? 'arrowUp' : 'arrowDown',
            // just the arrow: green for a buy, red for a sell - size and price are in the panel
            color: long ? BUY_COLOR : SELL_COLOR,
            size: 1.6,
          },
        ]
      }),
    [mine, bars],
  )

  const position = mine[0] ?? null
  const rr = position ? riskReward(asOrder(position)).rr : null
  const pctFrom = (price: number | null | undefined) =>
    position?.entry_price && price != null
      ? ((price - position.entry_price) / position.entry_price) * 100
      : null
  const signed = (v: number | null) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${fmt(v, 2)}%`)

  const tone = (v: number | null | undefined) =>
    (v == null ? undefined : v >= 0 ? 'up' : 'down') as 'up' | 'down' | undefined

  // On the chart, not above it: the candles get the whole page, the way a charting package lays out
  // a symbol, and the numbers sit in the corner under the OHLCV legend. Collapsed it keeps the one
  // line that matters - side, size, entry and the running P&L.
  const panel = live ? (
    <p className="rounded-md border border-down/40 bg-background/85 px-2.5 py-1.5 text-xs shadow-lg backdrop-blur-sm">
      <span className="font-semibold text-down">Dhan · live</span>{' '}
      {livePosition ? (
        <>
          {livePosition.net_qty > 0 ? 'long' : 'short'} {Math.abs(livePosition.net_qty)} @{' '}
          {inr(livePosition.net_qty > 0 ? livePosition.buy_avg : livePosition.sell_avg)}
          {livePosition.mark_pnl != null && (
            <span className={cn('ml-1.5 tabular-nums', livePosition.mark_pnl >= 0 ? 'text-up' : 'text-down')}>
              {inr(livePosition.mark_pnl)}
            </span>
          )}{' '}
          ·{' '}
          <Link to="/live/$symbol" params={{ symbol }} className="underline">
            levels
          </Link>
        </>
      ) : (
        <span className="text-muted-foreground">no open position in {symbol}</span>
      )}
    </p>
  ) : position ? (
    <div className="w-72 rounded-md border bg-background/85 text-xs shadow-lg backdrop-blur-sm">
      <button
        type="button"
        onClick={() => setPanelOpen((o) => !o)}
        aria-expanded={panelOpen}
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
      >
        <span
          className={cn(
            'rounded px-1.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase',
            position.direction === 'long' ? 'bg-up/15 text-up' : 'bg-down/15 text-down',
          )}
        >
          {position.direction}
        </span>
        <span className="tabular-nums">
          {position.quantity} @ {inr(position.entry_price)}
        </span>
        <span
          className={cn(
            'ml-auto font-medium tabular-nums',
            position.pnl != null && (position.pnl >= 0 ? 'text-up' : 'text-down'),
          )}
        >
          {position.pnl == null ? '—' : inr(position.pnl)}
        </span>
        <ChevronDownIcon
          className={cn('size-3.5 text-muted-foreground transition-transform', !panelOpen && '-rotate-90')}
        />
      </button>
      {panelOpen && (
        <dl className="space-y-1 border-t px-2.5 py-2">
          <Row
            label="Current"
            value={position.current_price == null ? '—' : inr(position.current_price)}
            sub={position.pnl_pct == null ? undefined : signed(position.pnl_pct)}
            tone={tone(position.pnl_pct)}
          />
          <Row label="Value" value={inr(position.value ?? position.entry_price * position.quantity)} />
          <Row
            label="Unrealised"
            value={position.pnl == null ? '—' : inr(position.pnl)}
            tone={tone(position.pnl)}
          />
          <Row
            label="Stop loss"
            value={position.stop_losses?.length ? inr(position.stop_losses[0].price) : '—'}
            sub={
              position.stop_losses?.length ? signed(pctFrom(position.stop_losses[0].price)) : 'unprotected'
            }
          />
          <Row
            label="Target"
            value={position.targets?.length ? inr(position.targets[0].price) : '—'}
            sub={position.targets?.length ? signed(pctFrom(position.targets[0].price)) : 'none set'}
          />
          <Row label="R:R" value={rr == null ? '—' : `${fmt(rr, 2)}R`} />
        </dl>
      )}
    </div>
  ) : isPending ? null : (
    <p className="rounded-md border bg-background/85 px-2.5 py-1.5 text-xs text-muted-foreground shadow-lg backdrop-blur-sm">
      No open position in {symbol} on this account - price only.
    </p>
  )

  // On the page (not the modal, which has its own order ticket) the position gets the ticket beside
  // the chart; the corner panel stays for the modal and for "no position".
  const ticket =
    !side && !live && position ? (
      <PositionTicket
        direction={position.direction}
        qty={position.quantity}
        avg={position.entry_price}
        last={position.current_price ?? null}
        pnl={position.pnl ?? null}
        stop={position.stop_losses?.[0]?.price ?? null}
        target={position.targets?.[0]?.price ?? null}
        venue="paper"
        busy={modify.isPending || close.isPending || closePart.isPending}
        onStopToBreakeven={() => moveToBreakeven(String(position.id))}
        // a starting price to drag from: 1% against the entry for a stop, 2% with it for a target
        onAddStop={() =>
          placeLevel(
            String(position.id),
            'stopLoss',
            position.entry_price * (position.direction === 'long' ? 0.99 : 1.01),
          )
        }
        onAddTarget={() =>
          placeLevel(
            String(position.id),
            'target',
            position.entry_price * (position.direction === 'long' ? 1.02 : 0.98),
          )
        }
        onClosePart={(qty) => closePart.mutate({ id: position.id, qty })}
        onClose={() => close.mutate(position.id)}
      />
    ) : null

  return (
    <>
      <TradingChart
        className="flex min-h-0 flex-1 flex-col"
        headerClassName="flex h-10 shrink-0 items-center gap-2 border-b px-2"
        chartClassName=""
        header={
          <>
            {leading}
            <h1 className="text-sm font-semibold">{symbol}</h1>
            <StockLinks symbol={symbol} />
            {position && (
              <span className="text-xs whitespace-nowrap text-muted-foreground capitalize">
                {position.direction} · {position.quantity} qty · paper
              </span>
            )}
            <ResultsBadge symbol={symbol} />
            <SurveillanceBadge symbol={symbol} />
          </>
        }
        headerEnd={
          <>
            <div className="flex items-center border-l pl-2">
              <TimeframeSelect value={range} onChange={setRange} />
            </div>
            {trailing}
          </>
        }
        placeholder={
          chartPending || (isPending && !live) ? (
            <p className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
              <Spinner className="size-4" /> Loading {symbol}…
            </p>
          ) : bars.length === 0 ? (
            <p className="flex h-full items-center justify-center text-sm text-muted-foreground">
              No price history for {symbol}.
            </p>
          ) : undefined
        }
        aside={side ?? ticket}
        // Everything drawn here (entry line, SL/target ladders, the pills and their actions) is the
        // same code path the replay chart runs; only the handlers differ, and they write to the
        // paper API rather than a local store.
        readOnly={false}
        symbol={symbol}
        bars={bars}
        orders={draftOrder ? [...mine.map(asOrder), draftOrder] : mine.map(asOrder)}
        markers={markers}
        resetKey={`${symbol}-${range}`}
        mode="position"
        {...(isIntraday(range) ? loaders : {})}
        frame={chartFrame}
        onFrameChange={setChartFrame}
        topLeft={ticket ? undefined : panel}
        onAdjustOrder={adjustOrder}
        onRemoveLevel={removeLevel}
        onAdjustLegQty={adjustLegQty}
        onMoveToBreakeven={moveToBreakeven}
        onPlaceLevel={placeLevel}
        onRequestClose={(order) => close.mutate(Number(order.id))}
        onCancelPending={(id) => (id === DRAFT_ID ? editDraft({ kind: 'clear' }) : close.mutate(Number(id)))}
        onNewOrder={onNewOrder}
      />
      {footer}
    </>
  )
}
