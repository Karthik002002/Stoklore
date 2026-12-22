// The phone screen (/phone): what you need away from the laptop, on one page. Today's result, the laptop
// itself, every algo at once, then each algo. A phone lands here (router.tsx); the rest is a tap away.
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  ActivityIcon,
  BriefcaseIcon,
  ClockIcon,
  GaugeIcon,
  ListChecksIcon,
  MoonIcon,
  PauseIcon,
  PlayIcon,
  SquareIcon,
} from 'lucide-react'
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
  Button,
  Spinner,
} from '@/design-system'
import ErrorBoundary from '@/components/ErrorBoundary'
import { AWAKE, lastSet, login } from '@/lib/algos'
import { money } from '@/lib/simulator'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'
import { pauseAlgos, sleepLaptop, startAlgo, stopAlgos } from '@/services/api'
import type { Algo, AlgosState } from '@/services/api'
import { AlgoCard, tone, useAct, useAlgos } from './Algos'
import { Activity, Next, Positions, Trades } from './PhoneTabs'

const TAP = 'h-12 text-sm'
const PAGES = [
  ['/live', 'Live Trading'],
  ['/paper', 'Paper Trading'],
  ['/alerts', 'Alerts'],
  ['/holdings', 'Holdings'],
] as const

const TABS = [
  ['now', 'Now', GaugeIcon],
  ['positions', 'Positions', BriefcaseIcon],
  ['trades', 'Trades', ListChecksIcon],
  ['next', 'Next', ClockIcon],
  ['activity', 'Activity', ActivityIcon],
] as const
type Tab = (typeof TABS)[number][0]
const savedTab = (): Tab => {
  try {
    const v = sessionStorage.getItem('phone.tab')
    return TABS.some(([k]) => k === v) ? (v as Tab) : 'now'
  } catch {
    return 'now'
  }
}

export default function Phone() {
  usePageTitle('Stoklore')
  const { data, error, isPending } = useAlgos()
  const [tab, setTabState] = useState<Tab>(savedTab)
  const setTab = (t: Tab) => {
    setTabState(t)
    window.scrollTo({ top: 0 })
    try {
      sessionStorage.setItem('phone.tab', t)
    } catch {
      /* private mode: the tab just isn't remembered */
    }
  }
  const results = data?.algos.flatMap((a) => (a.live ? [a.live.pnl] : [])) ?? []
  const total = results.reduce((sum, v) => sum + v, 0)
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 pt-4 pb-[calc(5rem+env(safe-area-inset-bottom))]">
      <header className={cn(error && 'opacity-50')}>
        <h1 className="text-sm text-muted-foreground">Today, pretend money</h1>
        <div className={cn('text-4xl font-medium tabular-nums', tone(total))}>
          {results.length ? money(total) : 'No trades yet'}
        </div>
      </header>
      {isPending && <Spinner className="size-5" />}
      {error && !data && (
        <p role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}
      {data && tab === 'positions' && <Positions state={data} />}
      {data && tab === 'trades' && <Trades state={data} />}
      {data && tab === 'next' && <Next state={data} />}
      {data && tab === 'activity' && <Activity state={data} />}
      {data && tab === 'now' && (
        <>
          <Laptop state={data} lost={!!error} />
          <All state={data} />
          {data.algos.map((a) => (
            <ErrorBoundary key={a.strategy} what={a.strategy}>
              <AlgoCard algo={a} now={data.now} closed={data.closed} stale={!!error} />
            </ErrorBoundary>
          ))}
        </>
      )}
      <nav
        aria-label="Phone tabs"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        <div className="mx-auto grid max-w-xl grid-cols-5">
          {TABS.map(([k, label, Icon]) => (
            <button
              key={k}
              type="button"
              aria-current={tab === k ? 'page' : undefined}
              onClick={() => setTab(k)}
              className={cn(
                'flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] transition-transform active:scale-[0.97]',
                tab === k ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              <Icon className="size-5" aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </nav>
      {tab === 'now' && (
        <nav aria-label="Full app" className="space-y-2 pt-2">
          <div className="grid grid-cols-2 gap-2">
            {PAGES.map(([to, label]) => (
              <Button
                key={to}
                variant="outline"
                className={TAP}
                render={<Link to={to} />}
                nativeButton={false}
              >
                {label}
              </Button>
            ))}
          </div>
          <Button
            variant="secondary"
            className={cn(TAP, 'w-full')}
            render={<Link to="/" />}
            nativeButton={false}
          >
            Open full Stoklore
          </Button>
        </nav>
      )}
    </div>
  )
}

/** Is it on, will it stay on, can it trade; and putting it to sleep. */
function Laptop({ state: s, lost }: { state: AlgosState; lost: boolean }) {
  const dhan = login(s)
  const awake = s.algos.some((a) => AWAKE.includes(a.status))
  const sleep = useMutation({
    mutationFn: sleepLaptop,
    onSuccess: () => toast.success('The laptop is going to sleep'),
    onError: (e) => toast.error(e.message),
  })
  const b = s.battery
  return (
    <section aria-label="Laptop" className="rounded-md border border-border bg-card p-4 text-sm">
      <div className="flex items-center gap-2">
        <span aria-hidden className={cn('size-2.5 rounded-full', lost ? 'bg-destructive' : 'bg-success')} />
        <h2 className="font-medium">{lost ? "Can't reach the laptop" : 'Laptop is on'}</h2>
        {b && !lost && (
          <span className="ml-auto text-muted-foreground tabular-nums">
            {b.percent}% · {b.plugged ? 'plugged in' : 'on battery'}
          </span>
        )}
      </div>
      {lost && (
        <p role="alert" className="mt-2 text-destructive">
          What you see may be old. Check Tailscale on this phone. Algos that were running carry on if only the
          phone is offline.
        </p>
      )}
      {s.auto_warning && !lost && (
        <p role="alert" className="mt-2 text-destructive">
          {s.auto_warning}
        </p>
      )}
      {s.awake && !lost && (
        <p className="mt-2 text-muted-foreground">
          Kept awake until 15:35 for auto start. Keep the lid open.
        </p>
      )}
      {b && !b.plugged && !lost && (
        <p role="alert" className="mt-2 text-destructive">
          Not charging: if the battery runs out, the algos stop and nothing closes their trades.
        </p>
      )}
      <p className="mt-2 text-muted-foreground">
        {s.closed ?? (s.open ? 'The market is open' : 'The market opens at 09:15')} ·{' '}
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
      {b && (
        <AlertDialog>
          <AlertDialogTrigger
            render={
              <Button
                variant="outline"
                className={cn(TAP, 'mt-3 w-full')}
                disabled={awake || lost || sleep.isPending}
              />
            }
          >
            <MoonIcon /> {awake ? 'Stop the algos to put it to sleep' : 'Put the laptop to sleep'}
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Put the laptop to sleep?</AlertDialogTitle>
              <AlertDialogDescription>
                You can't wake it from this phone. It wakes when someone opens it, or at its own wake-up time
                if you have set one.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className={TAP}>Keep it on</AlertDialogCancel>
              <AlertDialogAction className={TAP} onClick={() => sleep.mutate()}>
                Put to sleep
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </section>
  )
}

/** One after another, so one that can't start doesn't stop the rest. */
async function startEach(list: Algo[]) {
  for (const a of list) {
    if (!a.settings) continue
    const { day: _, ...req } = a.settings
    try {
      await startAlgo(a.strategy, req)
    } catch (e) {
      toast.error(`${a.strategy}: ${e instanceof Error ? e.message : "didn't start"}`)
    }
  }
}

/** Every algo at once. Nothing to show when none run and none ran before. */
function All({ state: s }: { state: AlgosState }) {
  const queryClient = useQueryClient()
  const pause = useAct(pauseAlgos)
  const stop = useAct(() => stopAlgos())
  const start = useMutation({
    mutationFn: startEach,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['algos'] }),
  })
  const on = s.algos.filter((a) => AWAKE.includes(a.status))
  const running = on.filter((a) => a.status === 'running')
  const last = s.closed ? [] : lastSet(s.algos)
  const paused = running.length > 0 && running.every((a) => a.pausing)
  const held = on.flatMap((a) => a.live?.positions.map((p) => p[0]) ?? [])
  if (!on.length && !last.length) return null
  return (
    <section aria-label="All algos" className="space-y-2">
      {last.length > 0 && (
        <Button
          className={cn(TAP, 'h-auto min-h-12 w-full whitespace-normal')}
          disabled={start.isPending}
          onClick={() => start.mutate(last)}
        >
          {start.isPending ? <Spinner className="size-4" /> : <PlayIcon />} Start{' '}
          {last.map((a) => a.strategy).join(', ')}
        </Button>
      )}
      {on.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            className={TAP}
            disabled={!running.length || pause.isPending}
            onClick={() => pause.mutate(!paused)}
          >
            {paused ? <PlayIcon /> : <PauseIcon />} {paused ? 'Allow all' : 'Pause all'}
          </Button>
          <AlertDialog>
            <AlertDialogTrigger
              render={<Button variant="destructive" className={TAP} disabled={stop.isPending} />}
            >
              <SquareIcon /> Stop all
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Stop every algo for today?</AlertDialogTitle>
                <AlertDialogDescription>
                  {held.length ? `It closes ${held.join(', ')} at the latest price. ` : ''}
                  None of them can start again until the next trading day. To only stop new trades, use Pause.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className={TAP}>Keep running</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  className={TAP}
                  onClick={() => stop.mutate(undefined)}
                >
                  Close all and stop
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </section>
  )
}
