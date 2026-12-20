// Shared by the run page, the Engine forms and Autopilot: the "is it worth trading" card and the
// check for missing days before a backtest runs.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Spinner, toast } from '@/design-system'
import { inr } from '@/lib/format'
import { worthTrading } from '@/lib/tradeInsights'
import { cn } from '@/lib/utils'
import { getEngineCoverage, refetchBars } from '@/services/api'
import type { BarRange } from '@/services/api'

const signed = (v: number) => `${v < 0 ? '−' : v > 0 ? '+' : ''}${inr(Math.abs(Math.round(v)))}`
const tone = (v: number) => (v > 0 ? 'text-up' : v < 0 ? 'text-down' : '')

/** Profit before costs, costs, profit after costs, and what they add up to. */
export function WorthCard({
  gross,
  costs,
  net,
  trades,
  className,
}: {
  gross: number
  costs: number
  net: number
  trades: number
  className?: string
}) {
  const w = worthTrading({ gross, costs, net, trades })
  const figures: [string, string, string][] = [
    ['Before costs', signed(gross), tone(gross)],
    ['Costs', signed(-costs), costs > 0 ? 'text-down' : ''],
    ['After costs', signed(net), tone(net)],
  ]
  return (
    <section
      aria-label="Is this worth trading?"
      className={cn(
        'grid items-center gap-x-8 gap-y-3 rounded-md border border-border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_auto]',
        className,
      )}
    >
      <div>
        <p className="text-xs text-muted-foreground">Is this worth trading?</p>
        <h3
          className={cn(
            'text-lg font-semibold',
            w.tone === 'yes' ? 'text-up' : w.tone === 'no' ? 'text-down' : '',
          )}
        >
          {w.title}
        </h3>
        <p className="text-sm text-muted-foreground">{w.why}</p>
      </div>
      <dl className="grid grid-cols-3 gap-x-6">
        {figures.map(([label, value, color]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className={cn('text-lg font-semibold tabular-nums', color)}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Which picked stocks lack bars for some of the days a run would use, with a button that fetches them. */
export function MissingDays({
  symbols,
  range,
  days,
}: {
  symbols: string[]
  range?: BarRange
  days?: number
}) {
  const qc = useQueryClient()
  const { data } = useQuery({
    queryKey: ['engineCoverage', symbols, range ?? null, days ?? null],
    queryFn: () => getEngineCoverage({ symbols, range: range ?? { mode: 'all' }, days: days ?? null }),
    enabled: symbols.length > 0 && symbols.length <= 200,
    staleTime: 60_000,
    retry: false, // a half-typed date range is refused; the form already says so
  })
  const refetch = useMutation({
    // one at a time: each is a slow download, and the server does them one at a time anyway
    mutationFn: async (list: string[]) => {
      const none: string[] = []
      for (const s of list) if (!(await refetchBars(s)).added) none.push(s)
      return none
    },
    onSuccess: (none) => {
      if (none.length) toast.warning(`No source has the missing days for ${none.join(', ')}`)
      else toast.success('Missing days fetched')
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => qc.invalidateQueries({ queryKey: ['engineCoverage'] }),
  })
  const gaps = (data ?? []).flatMap((c) => (c.cached && c.missing > 0 ? [c] : []))
  const fresh = (data ?? []).filter((c) => !c.cached).map((c) => c.symbol)
  if (!gaps.length && !fresh.length) return null
  return (
    <div className="rounded-md border border-warning/40 px-3 py-2.5 text-sm">
      {gaps.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 basis-60 font-medium">
              {gaps.length === 1 ? '1 stock has' : `${gaps.length} stocks have`} missing days. A backtest
              skips them.
            </p>
            <Button
              size="sm"
              variant="outline"
              disabled={refetch.isPending}
              onClick={() => refetch.mutate(gaps.map((g) => g.symbol))}
            >
              {refetch.isPending && <Spinner className="size-3.5" />}
              {refetch.isPending ? 'Fetching…' : 'Fetch missing days'}
            </Button>
          </div>
          <ul className="mt-1.5 grid max-h-40 gap-x-6 gap-y-0.5 overflow-y-auto text-xs tabular-nums sm:grid-cols-2">
            {gaps.map((g) => (
              <li key={g.symbol}>
                {g.symbol}: {g.have} of {g.expected} days{' '}
                <span className="text-muted-foreground">
                  ({g.from === g.to ? `missing ${g.from}` : `gaps from ${g.from} to ${g.to}`})
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {fresh.length > 0 && (
        <p className={cn('text-xs text-muted-foreground', gaps.length > 0 && 'mt-1.5')}>
          Not downloaded yet, so not checked: {fresh.slice(0, 8).join(', ')}
          {fresh.length > 8 && ` and ${fresh.length - 8} more`}. The first run fetches them.
        </p>
      )}
    </div>
  )
}
