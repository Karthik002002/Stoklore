// Algos (/algos): the engine's strategies running on this machine, on live prices with pretend money.
// Made to be used from a phone: one column, big buttons. Each algo is a process of its own on the server
// (app/services/algos.py), so closing this page changes nothing. Rules: lib/algos.ts.
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { PauseIcon, PlayIcon, SquareIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Badge,
  Button,
  Input,
  Spinner,
  Switch,
} from '@/design-system'
import SymbolCombobox from '@/components/SymbolCombobox'
import ErrorBoundary from '@/components/ErrorBoundary'
import { AWAKE, badge, clock, draftOf, login, noPrices, openPnl, reason, request } from '@/lib/algos'
import type { Draft } from '@/lib/algos'
import { orderParams, paramHelp } from '@/lib/engineHelp'
import { money, price } from '@/lib/simulator'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'
import { autoAlgo, getAlgos, pauseAlgo, startAlgo, stopAlgo } from '@/services/api'
import type { Algo, AlgosState } from '@/services/api'
import { InfoTip, pnlClass } from './engineUi'

// thumbs need 44px, and iOS zooms the page when a field's text is under 16px
export const BIG = 'h-11 text-sm sm:h-8 sm:text-xs'
const FIELD = 'h-11 w-full text-base tabular-nums sm:h-8 sm:text-xs'
const TONE = {
  good: 'border-success/40 text-success',
  warn: 'border-warning/40 text-warning',
  bad: 'border-destructive/40 text-destructive',
  quiet: 'text-muted-foreground',
}
const INTERVALS = ['1m', '5m', '15m', '1H'] as const
export const tone = (v: number) => (Math.round(v) === 0 ? '' : pnlClass(v))

export const useAlgos = () =>
  useQuery({
    queryKey: ['algos'],
    queryFn: getAlgos,
    refetchInterval: (q) => (q.state.data?.algos.some((a) => AWAKE.includes(a.status)) ? 2000 : 15_000),
    refetchOnMount: 'always',
  })

export default function Algos() {
  usePageTitle('Algos')
  const { data, error, isPending } = useAlgos()
  const dhan = data && login(data)
  const running = data?.algos.filter((a) => a.live) ?? []
  const total = running.reduce((sum, a) => sum + (a.live?.pnl ?? 0), 0)
  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="font-medium">Algos</h1>
        <Badge variant="outline" className="border-warning/40 text-warning">
          Live prices · pretend money
        </Badge>
        {running.length > 1 && (
          <span className="ml-auto text-sm tabular-nums">
            All today <b className={tone(total)}>{money(total)}</b>
          </span>
        )}
      </div>
      {/* polls carry on after a failure, so what is below may be minutes old */}
      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive"
        >
          {data ? "Can't reach the laptop. What you see may be old." : error.message}
        </p>
      )}
      {isPending && <Spinner className="size-4" />}
      {data && dhan && (
        <>
          <p className="text-sm text-muted-foreground">
            {data.closed ?? (data.open ? 'The market is open' : 'The market opens at 09:15')} ·{' '}
            {dhan.ok ? (
              dhan.text
            ) : (
              <Link
                to="/settings"
                search={{ tab: 'broker' }}
                className="text-destructive underline underline-offset-2"
              >
                {dhan.text}
              </Link>
            )}
          </p>
          {data.algos.map((a) => (
            <ErrorBoundary key={a.strategy} what={a.strategy}>
              <AlgoCard algo={a} now={data.now} closed={data.closed} stale={!!error} />
            </ErrorBoundary>
          ))}
        </>
      )}
    </div>
  )
}

export function useAct<T>(fn: (v: T) => Promise<AlgosState>, done?: () => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (s) => {
      queryClient.setQueryData(['algos'], s)
      done?.()
    },
    onError: (e) => {
      toast.error(e.message)
      queryClient.invalidateQueries({ queryKey: ['algos'] })
    },
  })
}

export function AlgoCard({
  algo: a,
  now,
  closed,
  stale,
}: {
  algo: Algo
  now: number
  closed: string | null
  stale: boolean
}) {
  const [editing, setEditing] = useState(false)
  const { live } = a
  const awake = AWAKE.includes(a.status)
  const b = badge(a, now)
  const why = reason(a)
  const quiet = a.status === 'running' && live ? noPrices(live, now) : null
  const pause = useAct((on: boolean) => pauseAlgo(a.strategy, on))
  const stop = useAct(() => stopAlgo(a.strategy))
  const auto = useAct((on: boolean) => autoAlgo(a.strategy, on))
  const trades = live?.trades ?? []
  const canStart = !awake && a.status !== 'done'
  return (
    <section aria-label={a.strategy} className="rounded-md border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-medium">{a.strategy}</h2>
        <Badge variant="outline" className={cn(TONE[b.tone], stale && 'opacity-50')}>
          {b.text}
        </Badge>
        {a.settings && (
          <span className="text-xs text-muted-foreground">
            {a.settings.symbols.length} {a.settings.symbols.length === 1 ? 'stock' : 'stocks'} ·{' '}
            {a.settings.interval}
          </span>
        )}
      </div>

      {why && (
        <p className={cn('mt-2 text-sm', b.tone === 'bad' ? 'text-destructive' : 'text-muted-foreground')}>
          {why}
        </p>
      )}
      {quiet && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {quiet}. It can't trade or close anything until they are back: check the laptop's internet.
        </p>
      )}

      {live && (
        <div className={cn('mt-3', stale && 'opacity-50')}>
          <div className={cn('text-3xl font-medium tabular-nums', tone(live.pnl))}>{money(live.pnl)}</div>
          <div className="text-xs text-muted-foreground tabular-nums">
            today, after {money(live.costs, false)} estimated costs · {live.orders} orders
          </div>
          {live.positions.length > 0 ? (
            <ul className="mt-3 divide-y divide-border border-y border-border text-sm">
              {live.positions.map((p) => (
                <li key={p[0]} className="flex items-baseline justify-between gap-3 py-2 tabular-nums">
                  <span>
                    <b className="font-medium">{p[0]}</b>{' '}
                    <span className="text-muted-foreground">
                      {p[1] > 0 ? 'bought' : 'sold short'} {Math.abs(p[1])} at {price(p[2])}
                    </span>
                  </span>
                  <span className={tone(openPnl(p))}>{money(openPnl(p))}</span>
                </li>
              ))}
            </ul>
          ) : (
            awake && <p className="mt-3 text-sm text-muted-foreground">Holding nothing</p>
          )}
        </div>
      )}

      {a.status === 'preparing' && (
        <Button variant="outline" className={cn(BIG, 'mt-3 w-full')} onClick={() => stop.mutate(undefined)}>
          Cancel
        </Button>
      )}
      {a.status === 'running' && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            className={BIG}
            disabled={pause.isPending || live?.halted}
            onClick={() => pause.mutate(!a.pausing)}
          >
            {a.pausing ? <PlayIcon /> : <PauseIcon />}
            {a.pausing ? 'Allow new trades' : 'Pause new trades'}
          </Button>
          <AlertDialog>
            <AlertDialogTrigger
              render={<Button variant="destructive" className={BIG} disabled={stop.isPending} />}
            >
              <SquareIcon /> Close all and stop
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Stop {a.strategy} for today?</AlertDialogTitle>
                <AlertDialogDescription>
                  {live?.positions.length
                    ? `It closes ${live.positions.map((p) => p[0]).join(', ')} at the latest price. `
                    : ''}
                  It can't start again until the next trading day. To only stop new trades, use Pause.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className={BIG}>Keep running</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  className={BIG}
                  onClick={() => stop.mutate(undefined)}
                >
                  Close all and stop
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
      {canStart &&
        (editing ? (
          <Setup algo={a} closed={closed} onClose={() => setEditing(false)} />
        ) : (
          <Button
            variant={a.settings ? 'default' : 'outline'}
            className={cn(BIG, 'mt-3 w-full')}
            onClick={() => setEditing(true)}
          >
            {a.status === 'crashed' ? 'Start again' : a.settings ? 'Start' : 'Set up'}
          </Button>
        ))}

      {a.gave_up && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          It crashed {a.restarts + 1} times today, so it isn't restarted again. Check its log, then start it
          yourself.
        </p>
      )}
      {a.restarts > 0 && !a.gave_up && (
        <p className="mt-2 text-sm text-muted-foreground">
          Restarted by itself after a crash {a.restarts === 1 ? 'once' : `${a.restarts} times`} today.
        </p>
      )}
      {a.settings && (
        <label className="mt-3 flex min-h-11 cursor-pointer items-center justify-between gap-3 border-t border-border pt-3 text-sm">
          <span>
            Auto start every trading day
            <span className="block text-xs text-muted-foreground">
              At 09:05 with these settings. Restarts after a crash, never after you stop it.
            </span>
          </span>
          <Switch checked={a.auto} disabled={auto.isPending} onCheckedChange={(on) => auto.mutate(on)} />
        </label>
      )}

      {trades.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer py-1.5 text-muted-foreground">
            {trades.length} finished {trades.length === 1 ? 'trade' : 'trades'}
          </summary>
          <ul className="divide-y divide-border tabular-nums">
            {trades.toReversed().map((t) => (
              <li key={`${t[0]}-${t[1]}-${t[2]}`} className="flex items-baseline justify-between gap-3 py-2">
                <span>
                  {t[0]}{' '}
                  <span className="text-muted-foreground">
                    {Math.abs(t[3])} · {t[1] ? `${clock(t[1])}–` : 'until '}
                    {clock(t[2])} · {price(t[4])} → {price(t[5])}
                  </span>
                </span>
                <span className={tone(t[6])}>{money(t[6])}</span>
              </li>
            ))}
          </ul>
          <p className="pt-1 text-xs text-muted-foreground">Before costs.</p>
        </details>
      )}
      {a.log.length > 0 && (
        <details className="mt-1 text-sm">
          <summary className="cursor-pointer py-1.5 text-muted-foreground">Log</summary>
          <pre className="max-h-72 overflow-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap">
            {a.log.join('\n')}
          </pre>
        </details>
      )}
    </section>
  )
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1">
      <span className="block text-xs text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

export function Setup({
  algo: a,
  closed,
  onClose,
}: {
  algo: Algo
  closed: string | null
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(a))
  const set = (part: Partial<Draft>) => setDraft((d) => ({ ...d, ...part }))
  const start = useAct((q: Parameters<typeof startAlgo>[1]) => startAlgo(a.strategy, q), onClose)
  const q = request(draft)
  const wrong = closed ?? ('wrong' in q ? q.wrong : null)
  return (
    <form
      className="mt-3 space-y-4 border-t border-border pt-3"
      onSubmit={(e) => {
        e.preventDefault()
        if ('ok' in q && !closed && !start.isPending) start.mutate(q.ok)
      }}
    >
      <div className="space-y-2">
        <span className="text-xs text-muted-foreground">Stocks</span>
        <div className="flex flex-wrap items-center gap-2">
          {draft.symbols.map((s) => (
            <Button
              key={s}
              type="button"
              variant="secondary"
              className={BIG}
              aria-label={`Remove ${s}`}
              onClick={() => set({ symbols: draft.symbols.filter((x) => x !== s) })}
            >
              {s} <XIcon />
            </Button>
          ))}
          <SymbolCombobox
            value=""
            className={BIG}
            onChange={(s) => !draft.symbols.includes(s) && set({ symbols: [...draft.symbols, s] })}
          />
        </div>
      </div>
      <div className="space-y-2">
        <span className="text-xs text-muted-foreground">Candles</span>
        <div role="group" aria-label="Candles" className="grid grid-cols-4 gap-2">
          {INTERVALS.map((i) => (
            <Button
              key={i}
              type="button"
              variant="outline"
              aria-pressed={draft.interval === i}
              className={cn(BIG, draft.interval === i && 'border-accent bg-accent/10')}
              onClick={() => set({ interval: i })}
            >
              {i}
            </Button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {(
          [
            ['max_loss', 'Stop for the day at a loss of ₹'],
            ['max_qty', 'Most shares per order'],
            ['max_orders', 'Most orders per day'],
          ] as const
        ).map(([k, label]) => (
          <Labelled key={k} label={label}>
            <Input
              inputMode="decimal"
              className={FIELD}
              value={draft[k]}
              onChange={(e) => set({ [k]: e.target.value })}
            />
          </Labelled>
        ))}
      </div>
      <details>
        <summary className="cursor-pointer py-1.5 text-sm text-muted-foreground">Strategy settings</summary>
        <div className="grid grid-cols-2 gap-3 pt-2 sm:grid-cols-4">
          {orderParams(a.strategy, Object.keys(draft.params)).map((k) => {
            const help = paramHelp(a.strategy, k)
            return (
              // not a <label>: pressing one would open the help button inside it
              <div key={k} className="min-w-0 space-y-1">
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  {k} {help && <InfoTip help={help} />}
                </span>
                <Input
                  inputMode="decimal"
                  aria-label={k}
                  className={FIELD}
                  value={draft.params[k]}
                  onChange={(e) => set({ params: { ...draft.params, [k]: e.target.value } })}
                />
              </div>
            )
          })}
        </div>
      </details>
      {wrong && (
        <p role="status" className="text-sm text-muted-foreground">
          {wrong}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" className={BIG} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" className={BIG} disabled={!!wrong || start.isPending}>
          {start.isPending ? <Spinner className="size-3.5" /> : <PlayIcon />} Start on paper
        </Button>
      </div>
    </form>
  )
}
