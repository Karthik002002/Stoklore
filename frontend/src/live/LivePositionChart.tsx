import { useMemo, useState } from 'react'
import ResultsBadge from '@/components/ResultsBadge'
import SurveillanceBadge from '@/components/SurveillanceBadge'
import StockLinks from '@/components/StockLinks'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from '@tanstack/react-router'
import { ArrowLeftIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button, Spinner } from '@/design-system'
import { inr } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import PositionTicket from '@/components/PositionTicket'
import TradingChart, { intradayLoaders, isIntraday } from '@/features/bar-replay/TradingChart'
import { TimeframeSelect, chartQuery } from '@/features/bar-replay/ChartControls'
import type { ReplayBar, ReplayLeg, ReplayOrder } from '@/features/bar-replay/store'
import type { LiveModifyRequest, LiveOrder, LivePosition } from '@/services/api'
import {
  cancelLiveOrder,
  closeLivePosition,
  getLiveOrders,
  getLivePositions,
  modifyLiveOrder,
} from '@/services/api'

// The paper version of this page (paper/PaperPositionChart.jsx) drives the same Bar Replay chart
// against a simulated position. This one drives it against a real one, and the difference is where
// the levels live: a paper stop is a row in this app's database, a live stop is a leg of a Super
// Order sitting at Dhan. Dragging the line here sends a modify to the broker - there is no local
// copy to update, and if the modify is refused the line snaps back on the next poll, which is the
// honest outcome.

/** The live position plus its broker-side exits, in the shape the replay chart already draws.
 *  Ids are the broker's order ids, so a dragged line knows which leg to modify. */
const asOrder = (position: LivePosition, legs: LiveOrder[]): ReplayOrder => {
  const long = position.net_qty > 0
  // A leg the broker reports without a price of its own is left off rather than drawn at zero:
  // an invented line is one the user would try to drag.
  const levels = (name: LiveOrder['leg']): ReplayLeg[] =>
    legs
      .filter((l) => l.leg === name)
      .map((l) => ({
        id: l.order_id,
        price: (name === 'STOP_LOSS_LEG' ? (l.trigger_price ?? l.price) : l.price) ?? 0,
        qty: l.quantity ?? 0,
      }))
      .filter((l) => l.price > 0)
  return {
    id: position.security_id,
    direction: long ? 'long' : 'short',
    entryPrice: (long ? position.buy_avg : position.sell_avg) ?? 0,
    quantity: Math.abs(position.net_qty),
    status: 'open',
    stopLosses: levels('STOP_LOSS_LEG'),
    targets: levels('TARGET_LEG'),
  }
}

export default function LivePositionChart() {
  const { symbol } = useParams({ from: '/live/$symbol' })
  const queryClient = useQueryClient()
  const [range, setRange] = useState('D')
  usePageTitle(`${symbol} · Live position`)

  const { data: positions = [], isPending } = useQuery({
    queryKey: ['livePositions'],
    queryFn: getLivePositions,
    refetchInterval: 10_000,
  })
  const { data: orders = [] } = useQuery({
    queryKey: ['liveOrders'],
    queryFn: () => getLiveOrders(),
    refetchInterval: 10_000,
  })
  const { data: chart, isPending: chartPending } = useQuery({
    ...chartQuery(symbol, range),
  })
  // The chart endpoint sends a unix `time` and no `date`. ReplayChart only reads `date` for bars
  // whose time is a string (see its `stamp`), so these never reach that branch - hence the cast
  // rather than inventing a date field the API does not send.
  const bars = useMemo(() => (chart?.bars ?? []) as unknown as ReplayBar[], [chart])
  const loaders = useMemo(() => intradayLoaders(symbol, range), [symbol, range])

  const position = useMemo(
    () => positions.find((p) => p.symbol === symbol && p.net_qty) ?? null,
    [positions, symbol],
  )
  // Only legs still working belong on the chart: a stop that already filled is history, and drawing
  // it as a line you could drag would offer an edit the broker will refuse.
  const legs = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.symbol === symbol &&
          o.parent_order_id &&
          ['TRANSIT', 'PENDING', 'PART_TRADED'].includes(o.status),
      ),
    [orders, symbol],
  )
  const entryOrder = useMemo(
    () => orders.find((o) => o.symbol === symbol && (!o.leg || o.leg === 'ENTRY_LEG')),
    [orders, symbol],
  )

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['livePositions'] })
    queryClient.invalidateQueries({ queryKey: ['liveOrders'] })
  }
  const modify = useMutation({
    mutationFn: ({ orderId, payload }: { orderId: string; payload: LiveModifyRequest }) =>
      modifyLiveOrder(orderId, payload),
    onSuccess: () => {
      refresh()
      toast.success('Sent to the broker')
    },
    onError: (e) => toast.error(e.message),
  })
  const cancel = useMutation({
    mutationFn: ({ orderId, leg }: { orderId: string; leg?: string | null }) => cancelLiveOrder(orderId, leg),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  })
  const close = useMutation({
    mutationFn: () => closeLivePosition(position!.security_id),
    onSuccess: () => {
      refresh()
      toast.success('Exit order sent')
    },
    onError: (e) => toast.error(e.message),
  })

  const legFor = (legId: string) => legs.find((l) => l.order_id === legId)
  const price2 = (p: number) => Math.round(p * 100) / 100

  // ReplayChart's own handlers, pointed at the broker. `field` is the chart's vocabulary
  // (stopLoss/target); the leg name is Dhan's.
  const adjustOrder = (_id: string, field: 'entry' | 'stopLoss' | 'target', price: number, legId: string) => {
    const leg = legFor(legId)
    if (!leg?.parent_order_id) return
    modify.mutate({
      orderId: leg.parent_order_id,
      payload:
        field === 'stopLoss'
          ? { leg: 'STOP_LOSS_LEG', stop_price: price2(price) }
          : { leg: 'TARGET_LEG', target_price: price2(price) },
    })
  }
  const removeLevel = (_id: string, _field: 'stopLoss' | 'target', legId: string) => {
    const leg = legFor(legId)
    if (!leg?.parent_order_id) return
    // Dhan will not let a cancelled leg be added back, so this is one-way and worth saying so.
    if (!window.confirm('Cancel this leg at the broker? It cannot be re-attached to this order.')) return
    cancel.mutate({ orderId: leg.parent_order_id, leg: leg.leg })
  }
  const moveToBreakeven = () => {
    const stop = legs.find((l) => l.leg === 'STOP_LOSS_LEG')
    const entry = position && position.net_qty > 0 ? position.buy_avg : position?.sell_avg
    if (!stop?.parent_order_id || !entry) return
    modify.mutate({
      orderId: stop.parent_order_id,
      payload: { leg: 'STOP_LOSS_LEG', stop_price: price2(entry) },
    })
  }

  const entry = position ? (position.net_qty > 0 ? position.buy_avg : position.sell_avg) : null
  const stopLeg = legs.find((l) => l.leg === 'STOP_LOSS_LEG')
  const targetLeg = legs.find((l) => l.leg === 'TARGET_LEG')

  return (
    <div className="flex h-[calc(100vh-5rem)] flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button
            size="icon-sm"
            variant="ghost"
            nativeButton={false}
            aria-label="Back to live trading"
            render={<Link to="/live" />}
          >
            <ArrowLeftIcon className="size-4" />
          </Button>
          <h1 className="text-lg font-semibold">{symbol}</h1>
          <StockLinks symbol={symbol} />
          <ResultsBadge symbol={symbol} />
          <SurveillanceBadge symbol={symbol} />
          {position && (
            <span className="text-xs text-muted-foreground">
              {position.net_qty > 0 ? 'long' : 'short'} · {Math.abs(position.net_qty)} qty ·{' '}
              {position.product}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <TimeframeSelect value={range} onChange={setRange} />
        </div>
      </div>

      <TradingChart
        className="flex min-h-0 flex-1 flex-col"
        chartClassName="rounded-l-md border border-border bg-card"
        aside={
          position && entry ? (
            <PositionTicket
              direction={position.net_qty > 0 ? 'long' : 'short'}
              qty={Math.abs(position.net_qty)}
              avg={entry}
              last={position.current_price ?? null}
              pnl={position.mark_pnl ?? null}
              stop={stopLeg ? (stopLeg.trigger_price ?? stopLeg.price ?? null) : null}
              target={targetLeg?.price ?? null}
              extra={[{ label: 'Realised', value: inr(position.realised ?? 0) }]}
              venue={`live · ${position.product}`}
              busy={modify.isPending || close.isPending}
              onStopToBreakeven={stopLeg ? moveToBreakeven : undefined}
              onClose={() => {
                // real money: the one edit here that can't be dragged back
                if (window.confirm(`Send a market order to close ${Math.abs(position.net_qty)} ${symbol}?`))
                  close.mutate()
              }}
              note="Edits go to the broker. Its order holds one stop and one target sized to the entry - drag them on the chart. To take part off, send an opposite order for that quantity."
            />
          ) : undefined
        }
        placeholder={
          chartPending || isPending ? (
            <p className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
              <Spinner className="size-4" /> Loading {symbol}…
            </p>
          ) : bars.length === 0 ? (
            <p className="flex h-full items-center justify-center text-sm text-muted-foreground">
              No price history for {symbol}.
            </p>
          ) : undefined
        }
        readOnly={false}
        symbol={symbol}
        bars={bars}
        orders={position ? [asOrder(position, legs)] : []}
        resetKey={`${symbol}-${range}`}
        mode="position"
        {...(isIntraday(range) ? loaders : {})}
        onAdjustOrder={adjustOrder}
        onRemoveLevel={removeLevel}
        onMoveToBreakeven={moveToBreakeven}
        onRequestClose={() => close.mutate()}
        onCancelPending={() => entryOrder && cancel.mutate({ orderId: entryOrder.order_id, leg: null })}
        // A Super Order carries one stop and one target, both sized to the entry. Adding a second
        // level or resizing a leg is a different order, not an edit - so these say so rather than
        // being left off, which would leave the chart's menu items silently dead.
        onPlaceLevel={() =>
          toast.info(
            'A broker-side order holds one stop and one target — modify the existing line, or send a new order to scale out.',
          )
        }
        onAdjustLegQty={() =>
          toast.info(
            'Leg quantity is set by the entry. To take part of the position off, send an opposite order for that quantity.',
          )
        }
      />

      {!position && !isPending && (
        <p className="text-xs text-muted-foreground">
          No open position in {symbol} at the broker — the chart is showing price only.
        </p>
      )}
    </div>
  )
}
