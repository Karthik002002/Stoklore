import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import ResultsBadge from '@/components/ResultsBadge'
import SurveillanceBadge from '@/components/SurveillanceBadge'
import { Link } from '@tanstack/react-router'
import {
  AlertTriangleIcon,
  CandlestickChartIcon,
  OctagonXIcon,
  PanelBottomCloseIcon,
  PanelBottomOpenIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SearchIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { prefillTicket } from '@/lib/ticketPrefill'
import { cn } from '@/lib/utils'
import { PaperChart } from '@/paper/PaperPositionChart'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  Change,
  EmptyState,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Panel,
  PanelHeader,
  PanelTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Tabs,
  TabsCount,
  TabsList,
  TabsPanel,
  TabsTab,
  WatchlistRow,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/design-system'
import { inr } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import LiveOrderTicket from './LiveOrderTicket'
import type { LiveStatus } from '@/services/api'
import {
  cancelLiveOrder,
  closeLivePosition,
  getStocks,
  getWatchlist,
  getWatchlistNames,
  getLiveOrders,
  getLivePositions,
  getLiveStatus,
  livePanic,
  recoverLiveOrder,
  resumeLive,
  syncLive,
  updateLiveSettings,
} from '@/services/api'

// Real orders, real money. The paper equivalent of this page (paper/PaperTrading.jsx) simulates
// everything; nothing here does. What the table shows is Dhan's own order and position books,
// mirrored by app/core/live.py - if this screen and the broker's app disagree, the broker is right.
//
// Three things on this page exist only because it is real:
//  - the state banner, which says out loud whether an order can even be sent right now;
//  - the kill switch, which halts for the day and cancels what's working (it does NOT liquidate);
//  - the unconfirmed list, for an order whose send timed out - resolved by asking the broker what
//    happened, never by sending it again.

const OPEN_STATUSES = ['TRANSIT', 'PENDING', 'PART_TRADED']

const legLabel = (leg: string | null) =>
  leg === 'STOP_LOSS_LEG' ? 'stop loss' : leg === 'TARGET_LEG' ? 'target' : 'entry'

const statusTone = (status: string) =>
  status === 'TRADED'
    ? 'success'
    : status === 'REJECTED'
      ? 'destructive'
      : OPEN_STATUSES.includes(status)
        ? 'default'
        : 'outline'

/** The one-line answer to "can I trade right now", and the button that takes it away. */
function StateBar({
  status,
  onPanic,
  onResume,
  onToggle,
  busy,
}: {
  status?: LiveStatus
  onPanic: () => void
  onResume: () => void
  onToggle: (enabled: boolean) => void
  busy: boolean
}) {
  const settings = status?.settings
  const runtime = status?.runtime
  const blocked = !status?.configured || !settings?.enabled || runtime?.halted

  return (
    <div
      className={`flex flex-wrap items-center gap-2 rounded-md border border-border p-3 ${
        blocked ? 'bg-card' : 'border-primary/40 bg-primary/5'
      }`}
    >
      <Badge variant={blocked ? 'outline' : 'success'}>{blocked ? 'Not trading' : 'Live'}</Badge>
      {/* The wallet, straight from Dhan's fund limit (cached 30s server-side). Shown even when
          trading is off - it is the number every size on this page is measured against. */}
      {status?.balance != null && (
        <span className="text-xs tabular-nums">
          <span className="text-muted-foreground">Wallet </span>
          <span className="font-semibold">{inr(status.balance)}</span>
        </span>
      )}
      {status?.sandbox && <Badge variant="secondary">Sandbox</Badge>}
      {!status?.configured && (
        <span className="text-xs text-muted-foreground">
          No Dhan credentials —{' '}
          <Link to="/settings" search={{ tab: 'broker' }} className="underline">
            add them in Settings
          </Link>
        </span>
      )}
      {runtime?.halted && (
        <span className="flex items-center gap-1 text-xs text-destructive">
          <AlertTriangleIcon className="size-3.5" />
          Halted today: {runtime.halt_reason}
        </span>
      )}
      <span className="text-xs text-muted-foreground tabular-nums">
        {runtime?.orders_today ?? 0}/{settings?.max_orders_per_day} orders · realised{' '}
        {inr(runtime?.realised_today ?? 0)} · cap {inr(settings?.max_order_value)}/order ·{' '}
        {settings?.max_position_pct}
        %/position · stop {inr(settings?.daily_loss_limit)}
      </span>

      <div className="ml-auto flex items-center gap-1.5">
        {runtime?.halted ? (
          <Button size="sm" variant="outline" onClick={onResume} disabled={busy}>
            Resume today
          </Button>
        ) : (
          <Button size="sm" variant="destructive" onClick={onPanic} disabled={busy}>
            <OctagonXIcon className="size-4" />
            Kill switch
          </Button>
        )}
        <Button
          size="sm"
          variant={settings?.enabled ? 'secondary' : 'default'}
          onClick={() => onToggle(!settings?.enabled)}
          disabled={busy || !status?.configured}
        >
          {settings?.enabled ? 'Switch off' : 'Switch on'}
        </Button>
      </div>
    </div>
  )
}

/** The live books and every action on them. Self-contained so any page can show a piece of them
 *  (Holdings' Positions / Orders tabs): react-query shares the three polls between the pieces. */
function useLiveBook() {
  const queryClient = useQueryClient()
  const { data: status, isPending } = useQuery({
    queryKey: ['liveStatus'],
    queryFn: getLiveStatus,
    refetchInterval: 10_000,
  })
  const { data: positions = [] } = useQuery({
    queryKey: ['livePositions'],
    queryFn: getLivePositions,
    refetchInterval: 10_000,
  })
  const { data: orders = [] } = useQuery({
    queryKey: ['liveOrders'],
    queryFn: () => getLiveOrders(),
    refetchInterval: 10_000,
  })
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['liveStatus'] })
    queryClient.invalidateQueries({ queryKey: ['livePositions'] })
    queryClient.invalidateQueries({ queryKey: ['liveOrders'] })
    queryClient.invalidateQueries({ queryKey: ['alerts'] })
  }
  return { status, isPending, positions, orders, refresh }
}

// Every action does the same three things on success - refetch the books, say so, and surface a
// refusal as the toast rather than a silent no-op.
function useLiveAction<TVars>(fn: (vars: TVars) => Promise<unknown>, message?: string) {
  const { refresh } = useLiveBook()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      refresh()
      if (message) toast.success(message)
    },
    onError: (e) => toast.error(e.message),
  })
}

/** Whether an order can be sent right now, the kill switch, and anything a timeout left unconfirmed. */
export function LiveStateBar() {
  const { status, isPending } = useLiveBook()
  const panic = useLiveAction<void>(livePanic, 'Halted for today, working orders cancelled')
  const resume = useLiveAction<void>(resumeLive)
  const toggle = useLiveAction((enabled: boolean) => updateLiveSettings({ enabled }))
  const recover = useLiveAction(recoverLiveOrder, 'Reconciled with the broker')
  return (
    <>
      <StateBar
        status={status}
        busy={panic.isPending || resume.isPending || toggle.isPending || isPending}
        onPanic={() => panic.mutate()}
        onResume={() => resume.mutate()}
        onToggle={(enabled) => toggle.mutate(enabled)}
      />
      {(status?.unconfirmed?.length ?? 0) > 0 && status && (
        <div className="space-y-1.5 rounded-md border border-destructive/50 bg-destructive/5 p-3">
          <p className="flex items-center gap-1.5 text-sm font-medium text-destructive">
            <AlertTriangleIcon className="size-4" />
            {status.unconfirmed.length} order
            {status.unconfirmed.length === 1 ? '' : 's'} sent without an answer
          </p>
          <p className="text-xs text-muted-foreground">
            The request timed out, so these may or may not have reached the exchange. Nothing was re-sent. Ask
            the broker what happened before trading the same symbol again.
          </p>
          {status.unconfirmed.map((intent) => (
            <div key={intent.correlation_id} className="flex items-center gap-2 text-xs">
              <span className="font-medium">{intent.symbol}</span>
              <span className="text-muted-foreground">{intent.correlation_id}</span>
              <Button
                size="sm"
                variant="outline"
                className="ml-auto"
                onClick={() => recover.mutate(intent.correlation_id)}
                disabled={recover.isPending}
              >
                Check with broker
              </Button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

/** Open positions on the Dhan account, each closable at market. */
/** `bare` drops the table's own border (inside a panel); `onSelectSymbol` makes a row pick its stock. */
export function LivePositionsTable({
  bare = false,
  onSelectSymbol,
}: {
  bare?: boolean
  onSelectSymbol?: (symbol: string) => void
} = {}) {
  const { positions } = useLiveBook()
  const close = useLiveAction(closeLivePosition)
  const open = positions.filter((p) => p.net_qty)
  return (
    <div className={bare ? 'overflow-x-auto' : 'overflow-x-auto rounded-md border border-border'}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Position</TableHead>
            <TableHead>Qty</TableHead>
            <TableHead>Avg</TableHead>
            <TableHead>Last</TableHead>
            <TableHead>Unrealised</TableHead>
            <TableHead>Realised</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {open.length === 0 ? (
            <TableRow>
              <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                No open positions.
              </TableCell>
            </TableRow>
          ) : (
            open.map((p) => (
              <TableRow
                key={p.security_id}
                className={onSelectSymbol ? 'cursor-pointer' : undefined}
                onClick={onSelectSymbol && p.symbol ? () => onSelectSymbol(p.symbol!) : undefined}
              >
                <TableCell>
                  <Link
                    to="/live/$symbol"
                    params={{ symbol: p.symbol ?? '' }}
                    className="font-medium hover:underline"
                  >
                    {p.symbol}
                  </Link>
                  {p.symbol && <ResultsBadge symbol={p.symbol} className="ml-1.5" />}
                  {p.symbol && <SurveillanceBadge symbol={p.symbol} className="ml-1.5" />}
                  <p className="text-xs text-muted-foreground">{p.product}</p>
                </TableCell>
                <TableCell className="tabular-nums">{p.net_qty}</TableCell>
                <TableCell className="tabular-nums">{inr(p.net_qty > 0 ? p.buy_avg : p.sell_avg)}</TableCell>
                <TableCell className="tabular-nums">
                  {p.current_price == null ? '—' : inr(p.current_price)}
                </TableCell>
                <TableCell className={`tabular-nums ${(p.mark_pnl ?? 0) >= 0 ? 'text-up' : 'text-down'}`}>
                  {p.mark_pnl == null ? '—' : inr(p.mark_pnl)}
                </TableCell>
                <TableCell className="tabular-nums">{inr(p.realised ?? 0)}</TableCell>
                <TableCell>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      window.confirm(
                        `Close ${p.symbol} (${p.net_qty} shares) at market on your Dhan account?`,
                      ) && close.mutate(p.security_id)
                    }
                    disabled={close.isPending}
                  >
                    Close
                  </Button>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  )
}

/** Today's order book on the Dhan account - every order, including ones placed outside this app
 *  (the mirror is Dhan's whole book) - with a Super Order's legs as rows of their own. */
export function LiveOrdersTable({ openOnly = false, bare = false }: { openOnly?: boolean; bare?: boolean }) {
  const { orders: all } = useLiveBook()
  const cancel = useLiveAction(
    ([orderId, leg]: [string, string | null]) => cancelLiveOrder(orderId, leg),
    'Cancelled',
  )
  const orders = openOnly ? all.filter((o) => OPEN_STATUSES.includes(o.status)) : all
  return (
    <div className={bare ? 'overflow-x-auto' : 'overflow-x-auto rounded-md border border-border'}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Order</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Qty</TableHead>
            <TableHead>Price</TableHead>
            <TableHead>Time</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {orders.length === 0 ? (
            <TableRow>
              <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                {openOnly ? 'No working orders.' : 'No orders today.'}
              </TableCell>
            </TableRow>
          ) : (
            orders.map((o) => (
              <TableRow key={o.order_id}>
                <TableCell>
                  <span className="font-medium">{o.symbol}</span>
                  <p className={`text-xs ${o.side === 'BUY' ? 'text-up' : 'text-down'}`}>
                    {o.side} <span className="text-muted-foreground">· {o.product}</span>
                  </p>
                </TableCell>
                <TableCell>
                  {o.order_type}
                  {/* A super order's stop and target are rows of their own; without this
                      they read as three unexplained orders on the same symbol. */}
                  {o.parent_order_id && <p className="text-xs text-muted-foreground">{legLabel(o.leg)}</p>}
                </TableCell>
                <TableCell>
                  <Badge variant={statusTone(o.status)}>{o.status}</Badge>
                  {o.error && <p className="mt-0.5 text-xs text-destructive">{o.error}</p>}
                </TableCell>
                <TableCell className="tabular-nums">
                  {o.filled_qty ?? 0}/{o.quantity}
                </TableCell>
                <TableCell className="tabular-nums">
                  {inr(o.avg_price || o.price || o.trigger_price)}
                  {o.trigger_price ? (
                    <p className="text-xs text-muted-foreground">trigger {inr(o.trigger_price)}</p>
                  ) : null}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground tabular-nums">
                  {o.time ? o.time.slice(11, 19) : '—'}
                </TableCell>
                <TableCell>
                  {OPEN_STATUSES.includes(o.status) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        cancel.mutate(o.parent_order_id ? [o.parent_order_id, o.leg] : [o.order_id, null])
                      }
                      disabled={cancel.isPending}
                    >
                      Cancel
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  )
}

/** The workspace's left column: tracked stocks (or one watchlist) as watchlist rows, filterable. */
function WorkspaceWatchlist({
  selected,
  onSelect,
}: {
  selected: string | undefined
  onSelect: (symbol: string) => void
}) {
  const [list, setList] = useState('all')
  const [filter, setFilter] = useState('')
  const { data: stocks = [], isPending } = useQuery({
    queryKey: ['stocks'],
    queryFn: getStocks,
    refetchInterval: 30_000,
  })
  const { data: lists = [] } = useQuery({ queryKey: ['watchlists'], queryFn: getWatchlistNames })
  const { data: members = [] } = useQuery({ queryKey: ['watchlist'], queryFn: getWatchlist })
  const inList =
    list === 'all' ? null : new Set(members.filter((m) => m.list_name === list).map((m) => m.symbol))
  const rows = stocks.filter(
    (s) => (!inList || inList.has(s.symbol)) && (!filter || s.symbol.includes(filter.toUpperCase())),
  )
  return (
    <Panel className="min-h-0 flex-1">
      <PanelHeader>
        <PanelTitle>Watchlist</PanelTitle>
        <Select value={list} onValueChange={(v) => v && setList(v as string)}>
          <SelectTrigger size="sm" className="w-auto max-w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All tracked · {stocks.length}</SelectItem>
            {lists.map((l) => (
              <SelectItem key={l} value={l}>
                {l}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PanelHeader>
      <div className="border-b border-border p-1.5">
        <InputGroup className="h-6">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </InputGroup>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {isPending && (
          <div className="flex items-center justify-center gap-2 p-4 text-muted-foreground">
            <Spinner /> Loading…
          </div>
        )}
        {!isPending && rows.length === 0 && (
          <EmptyState title="No stocks" description="Track a stock from Home to trade it here." />
        )}
        {rows.map((s) => (
          <WatchlistRow
            key={s.symbol}
            symbol={s.symbol}
            ltp={s.price ?? 0}
            pct={s.changePercent ?? 0}
            selected={s.symbol === selected}
            onClick={() => onSelect(s.symbol)}
            trailing={<SurveillanceBadge symbol={s.symbol} compact />}
          />
        ))}
      </div>
    </Panel>
  )
}

// The workspace's shape, per browser: which side panels show and how big each is. Dragged on the
// splitters, toggled from the icons beside Sync, and the stock last looked at.
type LiveLayout = {
  left: number
  right: number
  dock: number
  showLeft: boolean
  showRight: boolean
  showDock: boolean
  symbol?: string
}
const LAYOUT_DEFAULT: LiveLayout = {
  left: 240,
  right: 360,
  dock: 240,
  showLeft: true,
  showRight: true,
  showDock: true,
}
const useLiveLayout = create<LiveLayout & { set: (patch: Partial<LiveLayout>) => void }>()(
  persist((set) => ({ ...LAYOUT_DEFAULT, set: (patch) => set(patch) }), {
    name: 'live.layout',
    partialize: ({ set: _set, ...rest }) => rest,
  }),
)

/** A drag handle between two panes. `axis` x resizes a width, y a height; `invert` when the pane
 *  sits after the handle (right column, bottom dock), so dragging toward it grows it. */
function Splitter({
  axis,
  value,
  min,
  max,
  invert = false,
  onChange,
  onReset,
}: {
  axis: 'x' | 'y'
  value: number
  min: number
  max: number
  invert?: boolean
  onChange: (v: number) => void
  onReset: () => void
}) {
  const start = (e: React.PointerEvent) => {
    e.preventDefault()
    const p0 = axis === 'x' ? e.clientX : e.clientY
    const move = (ev: PointerEvent) => {
      const d = (axis === 'x' ? ev.clientX : ev.clientY) - p0
      onChange(Math.min(max, Math.max(min, value + (invert ? -d : d))))
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.style.cursor = ''
    }
    document.body.style.cursor = axis === 'x' ? 'col-resize' : 'row-resize'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  return (
    <div
      role="separator"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      title="Drag to resize · double-click to reset"
      onPointerDown={start}
      onDoubleClick={onReset}
      className={cn(
        'shrink-0 rounded-full transition-colors hover:bg-accent/60',
        axis === 'x' ? 'w-1 cursor-col-resize' : 'h-1 cursor-row-resize',
      )}
    />
  )
}

/** /live as a trading workspace: watchlist | the /chart page's chart over a positions/orders dock |
 *  account state and the Dhan order ticket. Each side can be hidden (icons by Sync) and resized
 *  (drag the gaps); both stick per browser. Picking a stock (watchlist, position row) charts it and
 *  loads it into the ticket; right-click on the chart fills the ticket too. Orders here are real. */
export default function LiveTrading() {
  usePageTitle('Live trading')
  const sync = useLiveAction<void>(syncLive)
  const layout = useLiveLayout()
  const { symbol, set } = layout
  const setSymbol = (s: string) => set({ symbol: s })
  const { orders, positions } = useLiveBook()
  const { data: stocks } = useQuery({ queryKey: ['stocks'], queryFn: getStocks })
  // Never an empty chart: the last stock looked at, else the first tracked one.
  useEffect(() => {
    if (!symbol && stocks?.length) set({ symbol: stocks[0].symbol })
  }, [symbol, stocks, set])
  const working = orders.filter((o) => OPEN_STATUSES.includes(o.status)).length
  const openCount = positions.filter((p) => p.net_qty).length
  const dayPnl = positions.reduce((t, p) => t + (p.mark_pnl ?? 0) + (p.realised ?? 0), 0)

  const toggles = [
    { key: 'showLeft', label: 'watchlist', Icon: layout.showLeft ? PanelLeftCloseIcon : PanelLeftOpenIcon },
    {
      key: 'showDock',
      label: 'positions & orders',
      Icon: layout.showDock ? PanelBottomCloseIcon : PanelBottomOpenIcon,
    },
    {
      key: 'showRight',
      label: 'order ticket',
      Icon: layout.showRight ? PanelRightCloseIcon : PanelRightOpenIcon,
    },
  ] as const

  return (
    <div className="flex h-[calc(100dvh-1rem)] min-h-[560px] flex-col gap-1 p-1">
      <div className="flex items-center gap-2 px-1">
        <h1 className="text-[15px] font-semibold">Live trading</h1>
        <Badge dot variant="destructive">
          Dhan · real orders
        </Badge>
        <span className="flex-1" />
        {toggles.map(({ key, label, Icon }) => (
          <Button
            key={key}
            variant={layout[key] ? 'secondary' : 'ghost'}
            size="icon-xs"
            aria-label={`${layout[key] ? 'Hide' : 'Show'} ${label}`}
            title={`${layout[key] ? 'Hide' : 'Show'} ${label}`}
            onClick={() => set({ [key]: !layout[key] })}
          >
            <Icon />
          </Button>
        ))}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Reset layout"
          title="Reset layout"
          onClick={() => set({ ...LAYOUT_DEFAULT, symbol })}
        >
          <RotateCcwIcon />
        </Button>
        <Button size="xs" variant="outline" onClick={() => sync.mutate()} disabled={sync.isPending}>
          {sync.isPending ? <Spinner className="size-3" /> : <RefreshCwIcon />}
          Sync
        </Button>
      </div>

      <div className="flex min-h-0 flex-1">
        {layout.showLeft && (
          <>
            <div className="flex min-h-0 shrink-0 flex-col" style={{ width: layout.left }}>
              <WorkspaceWatchlist selected={symbol} onSelect={setSymbol} />
            </div>
            <Splitter
              axis="x"
              value={layout.left}
              min={180}
              max={480}
              onChange={(left) => set({ left })}
              onReset={() => set({ left: LAYOUT_DEFAULT.left })}
            />
          </>
        )}

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-border bg-card">
            {symbol ? (
              <PaperChart
                key={symbol}
                symbol={symbol}
                account={null}
                live
                onNewOrder={(direction, price) => prefillTicket({ symbol, direction, price })}
              />
            ) : (
              <EmptyState
                icon={CandlestickChartIcon}
                title="Pick a stock"
                description="Track a stock from Home to chart and trade it here."
              />
            )}
          </div>
          {layout.showDock && (
            <>
              <Splitter
                axis="y"
                invert
                value={layout.dock}
                min={120}
                max={600}
                onChange={(dock) => set({ dock })}
                onReset={() => set({ dock: LAYOUT_DEFAULT.dock })}
              />
              <Panel className="shrink-0" style={{ height: layout.dock }}>
                <Tabs defaultValue="positions" className="min-h-0 flex-1 gap-0">
                  <PanelHeader className="py-0">
                    <TabsList variant="line" className="h-full self-stretch border-0">
                      <TabsTab value="positions">
                        Positions <TabsCount>{openCount}</TabsCount>
                      </TabsTab>
                      <TabsTab value="orders">
                        Orders <TabsCount>{working}</TabsCount>
                      </TabsTab>
                    </TabsList>
                    <span className="flex-1" />
                    <span className="text-2xs text-muted-foreground">Day P&amp;L</span>
                    <Change value={dayPnl} unit="₹" />
                  </PanelHeader>
                  <TabsPanel value="positions" className="min-h-0 flex-1 overflow-auto">
                    <LivePositionsTable bare onSelectSymbol={setSymbol} />
                  </TabsPanel>
                  <TabsPanel value="orders" className="min-h-0 flex-1 overflow-auto">
                    <LiveOrdersTable bare />
                  </TabsPanel>
                </Tabs>
              </Panel>
            </>
          )}
        </div>

        {layout.showRight && (
          <>
            <Splitter
              axis="x"
              invert
              value={layout.right}
              min={280}
              max={560}
              onChange={(right) => set({ right })}
              onReset={() => set({ right: LAYOUT_DEFAULT.right })}
            />
            <div className="flex min-h-0 shrink-0 flex-col gap-1" style={{ width: layout.right }}>
              <LiveStateBar />
              <Panel className="min-h-0 flex-1 overflow-y-auto">
                <LiveOrderTicket key={symbol ?? 'none'} symbol={symbol} className="p-2" />
              </Panel>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
