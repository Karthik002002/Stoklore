import { useEffect, useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCwIcon, WalletIcon } from 'lucide-react'
import { toast } from 'sonner'
import {
  Button,
  Change,
  DataTable,
  EmptyState,
  Panel,
  PanelHeader,
  PanelTitle,
  Progress,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Stat,
  StatStrip,
  Tabs,
  TabsCount,
  TabsList,
  TabsTab,
} from '@/design-system'
import type { DataTableColumns } from '@/design-system'
import LiveOrderTicket from '@/live/LiveOrderTicket'
import { LiveOrdersTable, LivePositionsTable, LiveStateBar } from '@/live/LiveTrading'
import type { HoldingsView } from '@/router'
import type { Broker } from '@/BrokerLogo'
import { BrokerLogo, brokerLabel } from '@/BrokerLogo'
import { inr, timeAgoShort } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import { getHoldings, setActiveBroker } from '@/services/api'
import type { Holding } from '@/services/api'

// The active broker lives in the URL (?broker=dhan) - shareable/bookmarkable, and survives a
// refresh without a round trip to read it back from settings first. Still persisted server-side
// via setActiveBroker so it's remembered as the default next time /holdings is opened with no
// query param at all (see router.jsx's validateSearch).
function BrokerSelect({ broker, onChange }: { broker: Broker; onChange: (next: Broker) => void }) {
  const save = useMutation({ mutationFn: setActiveBroker, onError: (e) => toast.error(e.message) })

  const select = (next: Broker) => {
    onChange(next)
    save.mutate(next)
  }

  return (
    <Select value={broker} onValueChange={(v) => select(v as Broker)}>
      <SelectTrigger size="sm" className="w-32">
        <SelectValue>
          {(value) => (
            <span className="inline-flex items-center gap-1.5">
              <BrokerLogo broker={value} /> {brokerLabel(value)}
            </span>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="min-w-44" alignItemWithTrigger={false}>
        <SelectItem value="dhan">
          <BrokerLogo broker="dhan" /> Dhan
        </SelectItem>
        <SelectItem value="kite">
          <BrokerLogo broker="kite" /> Kite
        </SelectItem>
      </SelectContent>
    </Select>
  )
}

export default function Holdings() {
  usePageTitle('Holdings')
  const { broker, kiteLogin, view: viewParam } = useSearch({ from: '/holdings' })
  // Positions / Orders / Trade are Dhan's live account - Kite only ever shows holdings here.
  const view: HoldingsView = broker === 'dhan' ? (viewParam ?? 'holdings') : 'holdings'
  const setView = (next: string) =>
    navigate({
      search: (prev) => ({ ...prev, view: next === 'holdings' ? undefined : (next as HoldingsView) }),
      replace: true,
    })
  const navigate = useNavigate({ from: '/holdings' })
  const queryClient = useQueryClient()
  const [reloading, setReloading] = useState(false)

  const setBroker = (next: Broker) => navigate({ search: { broker: next }, replace: true })

  // Lands here after the Kite login redirect (api.py's /api/kite/callback) - surface whether it
  // worked, then drop kiteLogin from the URL so refreshing the page doesn't re-show the toast.
  useEffect(() => {
    if (!kiteLogin) return
    if (kiteLogin === 'success') {
      toast.success('Connected to Kite')
      queryClient.invalidateQueries({ queryKey: ['brokerConfig'] })
      queryClient.invalidateQueries({ queryKey: ['holdings'] })
    } else {
      toast.error('Kite login failed - check your API key/secret in Settings > Kite')
    }
    navigate({ search: { broker }, replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kiteLogin])

  const { data, error, refetch, dataUpdatedAt } = useQuery({
    queryKey: ['holdings', broker],
    queryFn: () => getHoldings(broker, false),
    retry: false,
  })

  const reload = async () => {
    setReloading(true)
    try {
      await getHoldings(broker, true)
      await refetch()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not reload holdings')
    } finally {
      setReloading(false)
    }
  }

  const holdings = data?.holdings ?? []
  const investedValue = holdings.reduce((sum, h) => sum + (h.avg_price ?? 0) * (h.qty ?? 0), 0)
  const currentValue = holdings.reduce((sum, h) => sum + (h.ltp ?? h.avg_price ?? 0) * (h.qty ?? 0), 0)
  const pnl = currentValue - investedValue
  const pnlPct = investedValue > 0 ? (pnl / investedValue) * 100 : null
  const winners = holdings.filter((h) => (h.ltp ?? h.avg_price ?? 0) >= (h.avg_price ?? 0)).length

  const weightOf = (h: Holding) =>
    currentValue > 0 ? (((h.ltp ?? h.avg_price ?? 0) * (h.qty ?? 0)) / currentValue) * 100 : 0
  const columns: DataTableColumns<Holding> = [
    { accessorKey: 'symbol', header: 'Instrument', size: 130, meta: { className: 'font-semibold' } },
    {
      accessorKey: 'qty',
      header: 'Qty',
      size: 60,
      meta: { className: 'text-right', headClassName: 'text-right' },
    },
    {
      accessorKey: 'avg_price',
      header: 'Avg',
      size: 90,
      cell: ({ getValue }) => inr(getValue() as number | null),
      meta: { className: 'text-right', headClassName: 'text-right' },
    },
    {
      accessorKey: 'ltp',
      header: 'LTP',
      size: 90,
      cell: ({ getValue }) => inr(getValue() as number | null),
      meta: { className: 'text-right', headClassName: 'text-right' },
    },
    {
      id: 'invested',
      header: 'Invested',
      size: 100,
      accessorFn: (h) => (h.avg_price ?? 0) * (h.qty ?? 0),
      cell: ({ getValue }) => inr(getValue() as number),
      meta: { className: 'text-right', headClassName: 'text-right' },
    },
    {
      id: 'value',
      header: 'Value',
      size: 100,
      accessorFn: (h) => (h.ltp ?? h.avg_price ?? 0) * (h.qty ?? 0),
      cell: ({ getValue }) => inr(getValue() as number),
      meta: { className: 'text-right', headClassName: 'text-right' },
    },
    {
      id: 'pnl',
      header: 'P&L',
      size: 150,
      accessorFn: (h) => ((h.ltp ?? h.avg_price ?? 0) - (h.avg_price ?? 0)) * (h.qty ?? 0),
      cell: ({ row, getValue }) => {
        const h = row.original
        const pct = h.avg_price && h.ltp != null ? ((h.ltp - h.avg_price) / h.avg_price) * 100 : null
        return (
          <span>
            <Change value={getValue() as number} unit="₹" digits={0} />{' '}
            <Change value={pct} className="text-2xs" />
          </span>
        )
      },
      meta: { className: 'text-right', headClassName: 'text-right' },
    },
    {
      id: 'weight',
      header: 'Weight',
      size: 120,
      accessorFn: weightOf,
      cell: ({ getValue }) => {
        const w = getValue() as number
        return (
          <span className="flex items-center gap-1.5">
            <Progress value={w} size="sm" className="w-14" />
            <span className="tabular text-2xs">{w.toFixed(1)}%</span>
          </span>
        )
      },
    },
  ]

  // One panel, as in the Storybook page: header (view tabs / broker / sync), then the view.
  return (
    <Panel>
      <PanelHeader className={broker === 'dhan' ? 'py-0' : undefined}>
        {broker === 'dhan' ? (
          <Tabs value={view} onValueChange={setView} className="self-stretch">
            <TabsList variant="line" className="h-full border-0">
              <TabsTab value="holdings">Holdings {data && <TabsCount>{holdings.length}</TabsCount>}</TabsTab>
              <TabsTab value="positions">Positions</TabsTab>
              <TabsTab value="orders">Orders</TabsTab>
              <TabsTab value="trade">Trade</TabsTab>
            </TabsList>
          </Tabs>
        ) : (
          <PanelTitle>Holdings</PanelTitle>
        )}
        <BrokerSelect broker={broker} onChange={setBroker} />
        <span className="flex-1" />
        {dataUpdatedAt > 0 && (
          <span className="text-2xs text-muted-foreground">
            synced {timeAgoShort(new Date(dataUpdatedAt).toISOString())} ago
          </span>
        )}
        <Button variant="ghost" size="xs" onClick={reload} disabled={reloading}>
          <RefreshCwIcon className={reloading ? 'animate-spin' : undefined} />
          Sync
        </Button>
      </PanelHeader>

      {view !== 'holdings' && (
        <div className="flex flex-col gap-1 p-1">
          <LiveStateBar />
          {view === 'positions' && <LivePositionsTable bare />}
          {view === 'orders' && <LiveOrdersTable bare />}
          {view === 'trade' && (
            <div className="grid gap-1 lg:grid-cols-[22rem_1fr]">
              <LiveOrderTicket className="h-fit rounded-md border border-border bg-card p-3" />
              <div className="min-w-0 space-y-1">
                <Panel>
                  <PanelHeader>
                    <PanelTitle>Working orders</PanelTitle>
                  </PanelHeader>
                  <LiveOrdersTable openOnly bare />
                </Panel>
                <Panel>
                  <PanelHeader>
                    <PanelTitle>Open positions</PanelTitle>
                  </PanelHeader>
                  <LivePositionsTable bare />
                </Panel>
              </div>
            </div>
          )}
        </div>
      )}

      {view === 'holdings' && error && (
        <EmptyState
          icon={WalletIcon}
          title="Can't load holdings"
          description={error.message}
          className="py-16"
        >
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate({ to: '/settings', search: { tab: 'broker', broker } })}
          >
            Configure broker
          </Button>
        </EmptyState>
      )}

      {view === 'holdings' && !error && !data && (
        <div className="flex items-center justify-center gap-2 py-24 text-muted-foreground">
          <Spinner className="size-4" /> Syncing holdings…
        </div>
      )}

      {view === 'holdings' && !error && data && (
        <>
          <StatStrip>
            <Stat label="Available" value={inr(data.available_balance)} icon={WalletIcon} />
            <Stat label="Invested" value={inr(investedValue)} />
            <Stat label="Current" value={inr(currentValue)} />
            <Stat
              label="Total P&L"
              value={inr(pnl)}
              tone={pnl >= 0 ? 'up' : 'down'}
              delta={<Change value={pnlPct} />}
            />
            <Stat
              label="Holdings"
              value={holdings.length}
              delta={
                holdings.length > 0 && (
                  <>
                    <span className="text-up">{winners} up</span> ·{' '}
                    <span className="text-down">{holdings.length - winners} down</span>
                  </>
                )
              }
            />
          </StatStrip>
          {holdings.length === 0 ? (
            <EmptyState
              icon={WalletIcon}
              title="No holdings"
              description="Nothing held with this broker yet."
            />
          ) : (
            <DataTable
              columns={columns}
              data={holdings}
              getRowId={(h) => h.isin ?? h.symbol}
              sortable
              initialSorting={[{ id: 'value', desc: true }]}
              onRowClick={(h) =>
                navigate({ to: '/stock/$exchange/$symbol', params: { exchange: 'NSE', symbol: h.symbol } })
              }
            />
          )}
        </>
      )}
    </Panel>
  )
}
