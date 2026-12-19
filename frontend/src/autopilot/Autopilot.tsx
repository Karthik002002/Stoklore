import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  IconAlertTriangle,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconPlus,
  IconSteeringWheel,
} from '@tabler/icons-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Spinner,
  Tabs,
  TabsList,
  TabsTab,
  toast,
} from '@/design-system'
import { copyText, downloadCsv } from '@/lib/exportFile'
import { inr } from '@/lib/format'
import { breakdown, isLate, matchTrades, pairNotes } from '@/lib/tradeInsights'
import { cn } from '@/lib/utils'
import { WorthCard } from '@/RunInsights'
import { BucketBars } from '@/EngineRunPage'
import {
  deleteAutopilot,
  getAutopilot,
  getAutopilotDays,
  getAutopilotHistory,
  getAutopilotReview,
  getAutopilotTrades,
  getAutopilots,
  getEngineRun,
  getTelegramConfig,
  pauseAutopilot,
  runAutopilot,
  updateAutopilot,
} from '@/services/api'
import type {
  Autopilot,
  AutopilotAlert,
  AutopilotDay,
  AutopilotHistory,
  AutopilotRegime,
  AutopilotStepName,
  EngineRun,
} from '@/services/api'
import type { SetupSection } from './AutopilotSetup'
import { TuneTab } from './AutopilotTune'
import {
  Block,
  DayBars,
  MODE_LABEL,
  ModeBadge,
  SummaryText,
  TREND,
  dayLabel,
  errText,
  istDay,
  istTime,
  longDay,
  money,
  plural,
  result,
  resultText,
  shortDay,
  sourceLabel,
  textLink,
  toneText,
  useInvalidate,
  whenLabel,
  withLists,
} from './parts'

// Autopilot: a screener.in screen (or your watchlists) picks the day's stocks before the open, an
// engine strategy trades them (paper or live on the VM, or only as a backtest), and an evening
// summary says how it went. The work happens on the server's clock (app/services/autopilot.py);
// these pages show it, AutopilotSetup.tsx sets it up. Layout follows
// design/web-autopilot/redesign.html.

export type AutopilotTab = 'today' | 'days' | 'review' | 'config' | 'log' | 'tune'
export const AUTOPILOT_TABS: AutopilotTab[] = ['today', 'days', 'review', 'config', 'log', 'tune']

/** Days before the Review tab calls anything a pattern, and days a cell needs before it is coloured. */
const REVIEW_DAYS = 20
const CELL_DAYS = 3
/** Days in the Today tab's strip, weeks in the calendar before "Show older". */
const STRIP_DAYS = 40
const WEEKS = 10

const STEPS: { id: AutopilotStepName; label: string }[] = [
  { id: 'pick', label: 'Pick' },
  { id: 'check', label: 'Check' },
  { id: 'handover', label: 'Hand over' },
  { id: 'collect', label: 'Collect' },
  { id: 'backtest', label: 'Backtest' },
  { id: 'summary', label: 'Summary' },
]

const marketText = (r: AutopilotRegime | null) =>
  r?.nifty_pct == null
    ? null
    : `NIFTY ${r.nifty_pct >= 0 ? '+' : '−'}${Math.abs(r.nifty_pct).toFixed(2)}%${r.trend ? `, ${TREND[r.trend]}` : ''}.${r.vix != null ? ` VIX ${r.vix.toFixed(1)}.` : ''}`

/** Green or red behind a number, stronger for a bigger one. Text stays the normal colour on top. */
const tint = (v: number, max: number) => ({
  background: `color-mix(in srgb, var(--${v >= 0 ? 'up' : 'down'}) ${Math.round(10 + 32 * Math.min(1, Math.abs(v) / (max || 1)))}%, transparent)`,
})

type Half = 'morning' | 'evening'
type Run = { start: (half: Half, day?: string) => void; busy: boolean }

// --- list ----------------------------------------------------------------------------------------

export function AutopilotList() {
  const { data, error } = useQuery({
    queryKey: ['autopilot', 'list'],
    queryFn: getAutopilots,
    refetchInterval: 30_000,
  })
  const next = data?.filter((a) => !a.paused).sort((a, b) => a.next.pick.localeCompare(b.next.pick))[0]
  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex items-center gap-3">
        <h1 className="text-lg font-semibold">Autopilot</h1>
        <Button className="ml-auto" nativeButton={false} render={<Link to="/autopilot/new" />}>
          <IconPlus /> New Autopilot
        </Button>
      </div>
      {next && (
        <p className="mt-0.5 text-sm text-muted-foreground">
          Next up: <span className="text-foreground">{next.config.name}</span> picks stocks{' '}
          {whenLabel(next.next.pick)}.
        </p>
      )}
      <div className="mt-4">
        {error ? (
          <p className="text-sm text-down">{errText(error)}</p>
        ) : !data ? (
          <Spinner />
        ) : !data.length ? (
          <EmptyState
            icon={IconSteeringWheel}
            title="No Autopilot yet"
            bordered
            description="Choose where the day's stocks come from, a strategy and a loss limit. It starts as a daily backtest, and nothing is sent anywhere until you switch it to paper."
          >
            <Button nativeButton={false} render={<Link to="/autopilot/new" />}>
              <IconPlus /> New Autopilot
            </Button>
          </EmptyState>
        ) : (
          <div className="overflow-hidden rounded-md border border-border bg-card">
            {data.map((ap) => (
              <ListRow key={ap.id} ap={ap} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function ListRow({ ap }: { ap: Autopilot }) {
  const d = ap.last_day
  const n = result(d)
  const made = ap.spark.filter((s) => s.net != null)
  return (
    <Link
      to="/autopilot/$autopilotId"
      params={{ autopilotId: String(ap.id) }}
      className="grid grid-cols-2 items-center gap-x-5 gap-y-3 border-b border-border p-4 outline-none last:border-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset lg:grid-cols-[minmax(0,1.6fr)_7.5rem_minmax(0,1fr)_minmax(0,1.1fr)] [@media(hover:hover)]:hover:bg-muted/50"
    >
      <span className="col-span-2 min-w-0 lg:col-span-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold">{ap.config.name}</span>
          <ModeBadge ap={ap} />
          {ap.running.length > 0 && <Spinner className="size-3" />}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          Up to {ap.config.universe.max} from {sourceLabel(ap.config)}, {ap.config.strategy} on{' '}
          {ap.config.interval} bars
        </span>
      </span>
      <span>
        <span className={cn('block text-xl font-semibold tabular-nums', toneText(n?.net))}>
          {money(n?.net)}
        </span>
        <span className="text-xs text-muted-foreground">{d ? dayLabel(d.day) : 'no days yet'}</span>
      </span>
      <span className="min-w-0">
        <DayBars days={ap.spark} className="h-8" />
        <span className="text-xs text-muted-foreground tabular-nums">
          {made.length
            ? `${money(made.reduce((s, x) => s + x.net!, 0))} over ${plural(made.length, 'day')}`
            : 'Nothing to show yet'}
        </span>
      </span>
      <span className="col-span-2 min-w-0 text-sm lg:col-span-1">
        {ap.paused ? (
          <>
            <span className="text-warning">Paused</span>
            <span className="block truncate text-xs text-muted-foreground">{ap.paused_reason}</span>
          </>
        ) : d?.alerts.length ? (
          <>
            <span className="text-warning">{plural(d.alerts.length, 'thing')} to fix</span>
            <span className="block truncate text-xs text-muted-foreground">{d.alerts[0].title}</span>
          </>
        ) : (
          <>
            <span>{d ? 'Running normally' : 'Waiting for its first day'}</span>
            <span className="block text-xs text-muted-foreground">Picks {whenLabel(ap.next.pick)}</span>
          </>
        )}
      </span>
    </Link>
  )
}

// --- detail ------------------------------------------------------------------------------------------

export function AutopilotDetail({
  autopilotId,
  tab,
  day,
  tuneRun,
}: {
  autopilotId: number
  tab: AutopilotTab
  day?: string
  /** Tune tab: a tuning run's id, or "new" */
  tuneRun?: string
}) {
  const navigate = useNavigate()
  const invalidate = useInvalidate()
  const ap = useQuery({
    queryKey: ['autopilot', autopilotId],
    queryFn: () => getAutopilot(autopilotId),
    refetchInterval: (q) => (q.state.data?.running.length ? 3_000 : 15_000),
  })
  const running = !!ap.data?.running.length
  const days = useQuery({
    queryKey: ['autopilot', autopilotId, 'days'],
    queryFn: () => getAutopilotDays(autopilotId),
    refetchInterval: running ? 3_000 : 15_000,
  })
  const [deleting, setDeleting] = useState(false)

  const pause = useMutation({
    mutationFn: (paused: boolean) => pauseAutopilot(autopilotId, paused),
    onSuccess: (r) => {
      invalidate()
      if (r.stand_down_error) toast.warning(`Paused, but the VM's list wasn't cleared: ${r.stand_down_error}`)
    },
    onError: (e) => toast.error(errText(e)),
  })
  const run = useMutation({
    mutationFn: ({ half, day: d }: { half: Half; day?: string }) => runAutopilot(autopilotId, half, d),
    onSuccess: (r) => {
      toast.success(
        r.started === 'morning' ? `Picking stocks for ${dayLabel(r.day)}` : `Summing up ${dayLabel(r.day)}`,
      )
      invalidate()
    },
    onError: (e) => toast.error(errText(e)),
  })
  const remove = useMutation({
    mutationFn: () => deleteAutopilot(autopilotId),
    onSuccess: () => {
      invalidate()
      navigate({ to: '/autopilot' })
    },
    onError: (e) => toast.error(errText(e)),
  })

  const list = useMemo(() => days.data ?? [], [days.data]) // newest first
  const at = Math.max(0, day ? list.findIndex((d) => d.day === day) : 0)
  const d: AutopilotDay | undefined = list[at]

  const show = (next: { tab?: AutopilotTab; day?: string }, replace = false) =>
    navigate({
      to: '/autopilot/$autopilotId',
      params: { autopilotId: String(autopilotId) },
      search: { tab, day, ...next },
      replace,
    })
  const pickDay = (to: string) => show({ day: to }, true)

  // ← / → step through days (older / newer). No animation: it's a keyboard action.
  useEffect(() => {
    if (tab !== 'today' && tab !== 'days') return
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.metaKey || e.ctrlKey || e.defaultPrevented) return
      if (
        e.target instanceof Element &&
        e.target.closest(
          'input, textarea, [contenteditable], [role=tablist], [role=menu], [role=alertdialog]',
        )
      )
        return
      const to = e.key === 'ArrowLeft' ? list[at + 1] : e.key === 'ArrowRight' ? list[at - 1] : undefined
      if (to)
        navigate({
          to: '/autopilot/$autopilotId',
          params: { autopilotId: String(autopilotId) },
          search: { tab, day: to.day },
          replace: true,
        })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab, list, at, navigate, autopilotId])

  if (!ap.data) return ap.error ? <p className="text-sm text-down">{errText(ap.error)}</p> : <Spinner />
  const a = ap.data
  const runner: Run = { start: (half, on) => run.mutate({ half, day: on }), busy: run.isPending || running }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to="/autopilot"
          className="text-sm text-muted-foreground [@media(hover:hover)]:hover:text-foreground"
        >
          Autopilot
        </Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-lg font-semibold">{a.config.name}</h1>
        <ModeBadge ap={a} />
        {running && (
          <Badge variant="accent">
            <Spinner className="size-3" /> {a.running.includes('morning') ? 'Picking stocks' : 'Summing up'}
          </Badge>
        )}
        <span className="ml-auto flex gap-1.5">
          <Button variant="outline" disabled={pause.isPending} onClick={() => pause.mutate(!a.paused)}>
            {a.paused ? 'Resume' : 'Pause'}
          </Button>
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link to="/autopilot/$autopilotId/edit" params={{ autopilotId: String(autopilotId) }} />}
          >
            Edit
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>
              More <IconChevronDown />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              {/* never for an older day: a source read now can't say what it held then */}
              <MenuAction
                title="Pick stocks now"
                text="Runs the morning steps for the latest trading day"
                disabled={runner.busy}
                onClick={() => runner.start('morning')}
              />
              <MenuAction
                title={at > 0 && d ? `Sum up ${dayLabel(d.day)} again` : 'Sum up now'}
                text="Updates the bars, backtests the day's stocks and writes the summary"
                disabled={runner.busy}
                onClick={() => runner.start('evening', at > 0 ? d?.day : undefined)}
              />
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() =>
                  copyText(JSON.stringify(withLists(a.config), null, 2)).then(() =>
                    toast.success('Config copied as JSON'),
                  )
                }
              >
                Copy config as JSON
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setDeleting(true)}>
                Delete Autopilot…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>
      {a.paused ? (
        <p className="mt-2 flex items-center gap-2 rounded-md border border-warning/40 bg-warning-subtle px-3 py-2 text-sm">
          <IconAlertTriangle className="size-4 shrink-0 text-warning" />
          Paused{a.paused_reason && a.paused_reason !== 'paused by you' ? `: ${a.paused_reason}` : ''}. It
          does nothing until you resume it.
        </p>
      ) : (
        <p className="mt-0.5 text-sm text-muted-foreground">
          Picks next <span className="text-foreground">{whenLabel(a.next.pick)}</span>, sums up next{' '}
          <span className="text-foreground">{whenLabel(a.next.summary)}</span>.
        </p>
      )}

      <Tabs value={tab} onValueChange={(t) => show({ tab: t as AutopilotTab })} className="mt-4 mb-5">
        <TabsList variant="line" className="w-full overflow-x-auto overflow-y-hidden">
          {AUTOPILOT_TABS.map((t) => (
            <TabsTab key={t} value={t}>
              {t[0].toUpperCase() + t.slice(1)}
              {t === 'log' && !!list[0]?.alerts.length && (
                <span
                  className="text-warning tabular-nums"
                  aria-label={`${plural(list[0].alerts.length, 'problem')} on the latest day`}
                >
                  {list[0].alerts.length}
                </span>
              )}
            </TabsTab>
          ))}
        </TabsList>
      </Tabs>

      {tab === 'tune' ? (
        <TuneTab ap={a} run={tuneRun} />
      ) : days.error ? (
        <p className="text-sm text-down">{errText(days.error)}</p>
      ) : !days.data ? (
        <Spinner />
      ) : tab === 'config' ? (
        <ConfigTab ap={a} />
      ) : !d ? (
        <EmptyState
          icon={IconSteeringWheel}
          title="No days yet"
          bordered
          description={
            a.paused
              ? 'It is paused, so nothing will be picked.'
              : `The first pick is ${whenLabel(a.next.pick)}.`
          }
        >
          <Button variant="outline" disabled={runner.busy} onClick={() => runner.start('morning')}>
            Pick stocks now
          </Button>
        </EmptyState>
      ) : tab === 'today' ? (
        <TodayTab ap={a} days={list} d={d} at={at} onDay={pickDay} run={runner} />
      ) : tab === 'days' ? (
        <DaysTab ap={a} days={list} d={d} onDay={pickDay} onOpen={() => show({ tab: 'today', day: d.day })} />
      ) : tab === 'review' ? (
        <ReviewTab autopilotId={autopilotId} />
      ) : (
        <LogTab days={list} run={runner} />
      )}

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{a.config.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Its {plural(list.length, 'recorded day')} and every saved version go with it. Backtest runs stay
              on the Engine page. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => remove.mutate()}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function MenuAction({
  title,
  text,
  disabled,
  onClick,
}: {
  title: string
  text: string
  disabled: boolean
  onClick: () => void
}) {
  return (
    <DropdownMenuItem
      className="h-auto flex-col items-start gap-0 py-1.5"
      disabled={disabled}
      onClick={onClick}
    >
      <span>{title}</span>
      <span className="text-2xs whitespace-normal text-muted-foreground">{text}</span>
    </DropdownMenuItem>
  )
}

/** What fixes a problem, as a button - or nothing, when the moment to fix it has passed. */
function AlertFix({
  alert,
  day,
  run,
  quiet,
}: {
  alert: AutopilotAlert
  day: string
  run: Run
  quiet?: boolean
}) {
  const button = (label: string, half: Half) => (
    <Button
      size="sm"
      variant={quiet ? 'link' : 'outline'}
      disabled={run.busy}
      onClick={() => run.start(half, day)}
    >
      {label}
    </Button>
  )
  if (alert.kind === 'telegram')
    return (
      <Button
        size="sm"
        variant={quiet ? 'link' : 'outline'}
        nativeButton={false}
        render={<Link to="/settings" search={{ tab: 'telegram' }} />}
      >
        Set up Telegram
      </Button>
    )
  if (alert.kind === 'bars') return button('Update bars and run again', 'evening')
  if (['pick', 'check', 'handover'].includes(alert.step))
    return day === istDay(new Date()) ? button('Pick again', 'morning') : null
  return button('Sum up again', 'evening')
}

// --- today ---------------------------------------------------------------------------------------------

/** The day's trades: the engine's own (paper or live) when it traded, and the backtest of the same stocks. */
function useDayRuns(d: AutopilotDay) {
  const report = d.paper_report?.replace(/\.json$/, '')
  const opts = { retry: false, staleTime: 60_000 } as const
  const own = useQuery({
    queryKey: ['engine', 'run', report],
    queryFn: () => getEngineRun(report!),
    enabled: !!report,
    ...opts,
  })
  const test = useQuery({
    queryKey: ['engine', 'run', d.backtest_run],
    queryFn: () => getEngineRun(d.backtest_run!),
    enabled: !!d.backtest_run,
    ...opts,
  })
  const main = report ? own : test
  return {
    main: main.data,
    shadow: report ? test.data : undefined,
    loading: main.isLoading,
    error: main.error,
  }
}

const minutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))
/** Engine trade times are IST wall-clock encoded as UTC. */
const tradeTime = (t: number) => new Date(t * 1000).toISOString().slice(11, 16)
const price = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function TodayTab({
  ap,
  days,
  d,
  at,
  onDay,
  run,
}: {
  ap: Autopilot
  days: AutopilotDay[]
  d: AutopilotDay
  at: number
  onDay: (d: string) => void
  run: Run
}) {
  const n = result(d)
  const market = marketText(d.regime)
  // the last 40 days, moved back when an older one is open
  const from = Math.max(0, Math.min(at - STRIP_DAYS / 2, days.length - STRIP_DAYS))
  const strip = days
    .slice(from, from + STRIP_DAYS)
    .reverse()
    .map((x) => ({ day: x.day, net: result(x)?.net }))
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="Previous day"
          disabled={!days[at + 1]}
          onClick={() => onDay(days[at + 1].day)}
        >
          <IconChevronLeft />
        </Button>
        <h2 className="text-base font-semibold">{longDay(d.day)}</h2>
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="Next day"
          disabled={at === 0}
          onClick={() => onDay(days[at - 1].day)}
        >
          <IconChevronRight />
        </Button>
        {strip.length > 1 && (
          <DayBars days={strip} selected={d.day} onPick={onDay} className="h-11 flex-1 justify-end" />
        )}
      </div>

      <div className="flex flex-wrap items-end gap-x-5 gap-y-1.5">
        <span
          className={cn(
            'text-[44px] leading-none font-semibold tracking-tight tabular-nums',
            toneText(n?.net),
          )}
        >
          {money(n?.net)}
        </span>
        <p className="text-sm">
          {n
            ? resultText(n)
            : d.steps.summary || d.steps.backtest
              ? 'No result for this day.'
              : `No result yet. It sums up at ${ap.config.schedule.summary}.`}{' '}
          {d.paper && d.backtest && `The backtest of the same stocks made ${money(d.backtest.net)}.`}
          {market && <span className="block text-muted-foreground">{market}</span>}
        </p>
      </div>

      {d.alerts.length > 0 && (
        <ul className="rounded-md border border-warning/40">
          {d.alerts.map((x) => (
            <li
              key={`${x.kind}-${x.step}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-3.5 py-2.5 text-sm last:border-0"
            >
              <IconAlertTriangle
                className={cn('size-4 shrink-0', x.kind === 'failed' ? 'text-down' : 'text-warning')}
              />
              <span className="min-w-0 flex-1 basis-72">
                <span className="font-medium">{x.title}.</span>{' '}
                <span className="text-muted-foreground">{x.detail}</span>
              </span>
              <AlertFix alert={x} day={d.day} run={run} />
            </li>
          ))}
        </ul>
      )}

      {d.summary && (
        <Block title="Summary">
          <SummaryText text={d.summary} />
        </Block>
      )}

      <Timeline ap={ap} d={d} />
      {d.paper && d.backtest && <FillCheck ap={ap} d={d} />}
    </div>
  )
}

const ROW = 'grid grid-cols-[8rem_minmax(12rem,1fr)_15rem] items-center border-b border-border'

function Timeline({ ap, d }: { ap: Autopilot; d: AutopilotDay }) {
  const { main, shadow, loading, error } = useDayRuns(d)

  // A step's place on the day. A re-run on a later date has no place on it: it sits at the end, dated.
  const point = (step: AutopilotStepName) => {
    const s = d.steps[step]
    if (!s) return null
    const same = istDay(s.at) === d.day
    return {
      ...s,
      at: same ? minutes(istTime(s.at)) : Infinity,
      label: same ? istTime(s.at) : `${shortDay(istDay(s.at))}, ${istTime(s.at)}`,
    }
  }
  const picked = point('check') ?? point('pick')
  const summed = point('summary')
  const inDay = [picked?.at, summed?.at].filter((m): m is number => m != null && Number.isFinite(m))
  const lo = Math.min(8 * 60, ...inDay.map((m) => m - 10))
  const hi = Math.min(24 * 60, Math.max(19 * 60, ...inDay.map((m) => m + 40)))
  const x = (m: number) => ((Math.min(m, hi) - lo) / (hi - lo)) * 100
  const stepMin = hi - lo > 700 ? 120 : 60
  const ticks: number[] = []
  for (let t = Math.ceil((lo + 20) / stepMin) * stepMin; t < hi - 10; t += stepMin) ticks.push(t)

  const trades = (r: EngineRun | undefined) => {
    const by = new Map<string, EngineRun['trades']>()
    for (const t of r?.trades ?? []) by.set(t[0], [...(by.get(t[0]) ?? []), t])
    return by
  }
  const mine = trades(main)
  const theirs = trades(shadow)
  const universe = new Map((d.universe ?? []).map((k) => [k.symbol, k]))
  // the engine can trade a list other than today's (a failed hand-over leaves yesterday's on the VM)
  const symbols = [...new Set([...mine.keys(), ...theirs.keys(), ...universe.keys()])]
  const runId = d.paper_report?.replace(/\.json$/, '') ?? d.backtest_run
  const dropped = d.dropped ?? []

  const session = (
    <i
      className="absolute inset-y-0 border-x border-dashed border-input bg-muted/30"
      style={{ left: `${x(9 * 60 + 15)}%`, right: `${100 - x(15 * 60 + 30)}%` }}
    />
  )
  const node = (m: number, label: ReactNode, sub: string, look: string, side: 'left' | 'right') => (
    <>
      <i
        className={cn('absolute top-3 -ml-1.5 size-3 rounded-full border-2 border-card ring-1', look)}
        style={{ left: `${x(m)}%` }}
      />
      <span
        className={cn(
          'absolute top-7 text-xs leading-tight whitespace-nowrap',
          side === 'left' ? '-translate-x-full pl-0 text-right' : '',
        )}
        style={{ left: `calc(${x(m)}% ${side === 'left' ? '+ 6px' : '- 5px'})` }}
      >
        {label}
        <span className="block text-2xs text-muted-foreground tabular-nums">{sub}</span>
      </span>
    </>
  )
  const look = (s: { status: string } | null, wrong: boolean) =>
    s?.status === 'failed'
      ? 'bg-down ring-down'
      : s?.status === 'running'
        ? 'bg-accent ring-accent'
        : wrong
          ? 'bg-warning ring-warning'
          : 'bg-up ring-up'
  const pickedLate = !!picked && x(picked.at) > 60
  const waiting = !summed && !ap.paused && d.day === istDay(new Date())
  const pickWrong = d.alerts.some((a) => ['pick', 'check', 'handover'].includes(a.step))
  const sumWrong = d.alerts.some((a) => ['collect', 'backtest', 'summary'].includes(a.step))

  const idle = (s: string): ReactNode =>
    loading ? (
      'loading…'
    ) : error ? (
      'run not found'
    ) : d.no_bars.includes(s) ? (
      <span className="text-warning">no bars for the day</span>
    ) : main ? (
      'no entry'
    ) : (
      'not tested yet'
    )

  return (
    <Block
      title="How the day went"
      action={
        runId && (
          <Link to="/engine/runs/$runId" params={{ runId }} className={textLink}>
            Open the full run
          </Link>
        )
      }
    >
      <div className="overflow-x-auto">
        <div className="min-w-[46rem] text-sm">
          <div className={cn(ROW, 'text-xs text-muted-foreground')}>
            <span />
            <div className="relative h-6 tabular-nums">
              {ticks.map((t) => (
                <span key={t} className="absolute -translate-x-1/2" style={{ left: `${x(t)}%` }}>
                  {String(t / 60).padStart(2, '0')}:00
                </span>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2 text-right">
              <span>Entry</span>
              <span>Exit</span>
              <span>P&L</span>
            </div>
          </div>

          <div className={ROW}>
            <span className="font-medium">Autopilot</span>
            <div className="relative h-16">
              {session}
              {picked &&
                node(
                  picked.at,
                  picked.status === 'failed'
                    ? 'Pick failed'
                    : picked.status === 'running'
                      ? 'Picking'
                      : `Picked ${universe.size}`,
                  `${picked.label}, ${dropped.length ? `${dropped.length} dropped` : 'none dropped'}`,
                  look(picked, pickWrong),
                  pickedLate ? 'left' : 'right',
                )}
              {summed
                ? node(
                    summed.at,
                    summed.status === 'failed'
                      ? 'Summary failed'
                      : summed.status === 'running'
                        ? 'Summing up'
                        : 'Summed up',
                    `${summed.label}${sumWrong ? ', with problems' : ''}`,
                    look(summed, sumWrong),
                    pickedLate ? 'right' : 'left',
                  )
                : waiting &&
                  node(
                    minutes(ap.config.schedule.summary),
                    'Sums up',
                    ap.config.schedule.summary,
                    'bg-card ring-muted-foreground',
                    'left',
                  )}
            </div>
            <span />
          </div>

          {symbols.map((s) => {
            const own = mine.get(s) ?? []
            const test = theirs.get(s) ?? []
            const k = universe.get(s)
            const pnl = own.reduce((sum, t) => sum + t[6], 0)
            return (
              <div key={s} className={ROW}>
                <span
                  className={cn('truncate pr-2', own.length ? 'font-medium' : 'text-muted-foreground')}
                  title={
                    [k?.name, k?.turnover_cr != null ? `₹${Math.round(k.turnover_cr)} cr a day` : k?.note]
                      .filter(Boolean)
                      .join(', ') || undefined
                  }
                >
                  {s}
                </span>
                <div className="relative h-10">
                  {session}
                  {own.map((t, i) => (
                    <TradeBar
                      key={i}
                      t={t}
                      x={x}
                      className={cn('top-3 h-4', t[6] >= 0 ? 'bg-up' : 'bg-down')}
                    />
                  ))}
                  {test.map((t, i) => (
                    <TradeBar
                      key={i}
                      t={t}
                      x={x}
                      className={cn('bottom-1 h-1.5 border', t[6] >= 0 ? 'border-up' : 'border-down')}
                    />
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2 text-right tabular-nums">
                  {own.length === 1 ? (
                    <>
                      <span>{price(own[0][4])}</span>
                      <span>{price(own[0][5])}</span>
                    </>
                  ) : (
                    <span className={cn('col-span-2', !own.length && 'col-span-3 text-muted-foreground')}>
                      {own.length ? `${own.length} trades` : idle(s)}
                    </span>
                  )}
                  {own.length > 0 && <span className={toneText(pnl)}>{money(pnl)}</span>}
                </div>
              </div>
            )
          })}
          {!symbols.length && (
            <p className="border-b border-border py-3 text-muted-foreground">No stocks were picked.</p>
          )}
        </div>
      </div>

      {dropped.length > 0 && (
        <details className="border-b border-border py-2.5 text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            {plural(dropped.length, 'stock')} dropped at the check
          </summary>
          <ul className="mt-2 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
            {dropped.map((x) => (
              <li key={x.symbol} className="flex gap-3">
                <span className="w-28 shrink-0 truncate">{x.symbol}</span>
                <span className="text-muted-foreground">{x.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="pt-3 text-xs text-muted-foreground">
        Shaded is market hours. P&L per trade is before costs.{' '}
        {shadow
          ? `Solid bars are ${ap.config.mode === 'live' ? 'the engine’s' : 'paper'} fills, outlined ones the backtest of the same stocks.`
          : ap.config.mode === 'backtest' &&
            'In paper mode the engine trades this list live, and its fills show here next to the backtest.'}
      </p>
    </Block>
  )
}

/** Every trade next to the backtest's: what was missed, came late or filled worse, and what it cost. */
function FillCheck({ ap, d }: { ap: Autopilot; d: AutopilotDay }) {
  const { main, shadow } = useDayRuns(d)
  if (!main || !shadow) return null
  const pairs = matchTrades(main.trades, shadow.trades)
  const own = ap.config.mode === 'live' ? 'Live' : 'Paper'
  const sum = (xs: number[]) => xs.reduce((s, v) => s + v, 0)
  const missed = pairs.filter((p) => p.kind === 'missed')
  const extra = pairs.filter((p) => p.kind === 'extra')
  const late = pairs.filter(isLate)
  const worse = sum(pairs.map((p) => p.entryWorse + p.exitWorse))
  const leg = (t: EngineRun['trades'][number] | null) =>
    t ? `${tradeTime(t[1])} at ${price(t[4])}, out ${tradeTime(t[2])} at ${price(t[5])}` : '—'
  return (
    <Block
      title={`${own} against the backtest`}
      hint={`${money(sum(pairs.map((p) => p.diff)))} before costs`}
    >
      {!pairs.length ? (
        <p className="text-sm text-muted-foreground">Neither made a trade.</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            {[
              `${missed.length} missed`,
              `${late.length} late`,
              `${extra.length} not in the backtest`,
              `different prices ${worse > 0 ? 'cost' : 'gained'} ${inr(Math.abs(Math.round(worse)))}`,
            ].join(', ')}
            .
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-sm tabular-nums [&_td]:border-t [&_td]:border-border [&_td]:py-2 [&_td]:pr-4 [&_th]:pb-1.5 [&_th]:pr-4 [&_th]:text-left [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted-foreground">
              <thead>
                <tr>
                  <th scope="col">Stock</th>
                  <th scope="col">What happened</th>
                  <th scope="col">{own}</th>
                  <th scope="col">Backtest</th>
                  <th scope="col" className="!pr-0 !text-right">
                    Difference
                  </th>
                </tr>
              </thead>
              <tbody>
                {pairs.map((p, i) => (
                  <tr key={i}>
                    <td className="font-medium">{p.symbol}</td>
                    <td>{pairNotes(p).join(', ')}</td>
                    <td className="text-muted-foreground">{leg(p.own)}</td>
                    <td className="text-muted-foreground">{leg(p.test)}</td>
                    <td className={cn('!pr-0 text-right', toneText(p.diff))}>{money(p.diff)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Block>
  )
}

function TradeBar({
  t,
  x,
  className,
}: {
  t: EngineRun['trades'][number]
  x: (m: number) => number
  className: string
}) {
  const [a, b] = [tradeTime(t[1]), tradeTime(t[2])]
  const left = x(minutes(a))
  return (
    <i
      className={cn('absolute min-w-1 rounded-xs', className)}
      style={{ left: `${left}%`, width: `${Math.max(0, x(minutes(b)) - left)}%` }}
      title={`${a} to ${b}: ${plural(Math.abs(t[3]), 'share')}${t[3] < 0 ? ' short' : ''}, ${price(t[4])} → ${price(t[5])}, ${money(t[6])}`}
    />
  )
}

// --- days ---------------------------------------------------------------------------------------------

const isoDay = (x: Date) =>
  `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`

function DaysTab({
  ap,
  days,
  d,
  onDay,
  onOpen,
}: {
  ap: Autopilot
  days: AutopilotDay[]
  d: AutopilotDay
  onDay: (d: string) => void
  onOpen: () => void
}) {
  const [all, setAll] = useState(false)
  const { main } = useDayRuns(d)
  const { weeks, cols } = useMemo(() => {
    const by = new Map(days.map((x) => [x.day, x]))
    // NSE sometimes trades on a weekend (Budget day, Muhurat): show those columns only then
    const weekend = days.some((x) => new Date(`${x.day}T00:00:00`).getDay() % 6 === 0)
    const n = weekend ? 7 : 5
    const monday = new Date(`${days.at(-1)!.day}T00:00:00`)
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
    const out: { day: string; row?: AutopilotDay }[][] = []
    for (const last = days[0].day; isoDay(monday) <= last; monday.setDate(monday.getDate() + 7)) {
      out.push(
        Array.from({ length: n }, (_, k) => {
          const c = new Date(monday)
          c.setDate(c.getDate() + k)
          return { day: isoDay(c), row: by.get(isoDay(c)) }
        }),
      )
    }
    return { weeks: out.reverse(), cols: n }
  }, [days])

  const done = days.filter((x) => result(x))
  const total = done.reduce((s, x) => s + result(x)!.net, 0)
  const green = done.filter((x) => result(x)!.net > 0).length
  const red = done.filter((x) => result(x)!.net < 0).length
  const max = Math.max(...done.map((x) => Math.abs(result(x)!.net)), 1)
  const shown = all ? weeks : weeks.slice(0, WEEKS)
  const n = result(d)

  const exportCsv = () =>
    downloadCsv(
      {
        headers: [
          'Day',
          'Picked',
          'Trades',
          'Won',
          'Paper/live',
          'Backtest',
          'Costs',
          'NIFTY %',
          'VIX',
          'Trend',
          'Problems',
        ],
        rows: [...days]
          .reverse()
          .map((x) => [
            x.day,
            x.universe?.length,
            result(x)?.trades,
            result(x)?.wins,
            x.paper?.net,
            x.backtest?.net,
            result(x)?.costs,
            x.regime?.nifty_pct?.toFixed(2),
            x.regime?.vix,
            x.regime?.trend,
            x.alerts.map((a) => a.title).join('; '),
          ]),
      },
      `autopilot-${ap.config.name.replace(/[^\w-]+/g, '-').toLowerCase()}-days`,
    )

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <Block
        title={`${money(total)} over ${plural(done.length, 'day')}`}
        hint={`${green} green, ${red} red`}
        action={
          <button type="button" className={textLink} onClick={exportCsv}>
            Export CSV
          </button>
        }
      >
        <div
          className="grid gap-1 text-xs [grid-template-columns:repeat(var(--cols),minmax(0,1fr))] sm:[grid-template-columns:repeat(var(--cols),minmax(0,1fr))_5.5rem]"
          style={{ '--cols': cols } as React.CSSProperties}
        >
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].slice(0, cols).map((w) => (
            <span key={w} className="px-0.5 text-muted-foreground">
              {w}
            </span>
          ))}
          <span className="hidden text-right text-muted-foreground sm:block">Week</span>
          {shown.map((week) => {
            const nets = week.flatMap((c) => (c.row && result(c.row) ? [result(c.row)!.net] : []))
            const sum = nets.reduce((s, v) => s + v, 0)
            return [
              ...week.map(({ day, row }) => {
                if (!row)
                  return (
                    <span
                      key={day}
                      className="min-h-18 rounded-sm border border-dashed border-border px-2 py-1.5 text-muted-foreground/70"
                    >
                      {shortDay(day)}
                    </span>
                  )
                const r = result(row)
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => onDay(day)}
                    aria-pressed={row === d}
                    style={r ? tint(r.net, max) : undefined}
                    className={cn(
                      'flex min-h-18 min-w-0 flex-col rounded-sm px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      !r && 'border border-border',
                      row === d && 'ring-2 ring-accent',
                    )}
                  >
                    <span className="flex w-full justify-between">
                      {shortDay(day)}
                      {row.alerts.length > 0 && (
                        <IconAlertTriangle className="size-3.5 text-warning" aria-label="had problems" />
                      )}
                    </span>
                    <span className="mt-auto text-sm font-semibold tabular-nums max-sm:text-2xs">
                      {r ? money(r.net) : 'no result'}
                    </span>
                    {r && (
                      <span className="text-2xs tabular-nums max-sm:hidden">
                        {r.trades ? `${r.wins} of ${r.trades} won` : 'no trades'}
                      </span>
                    )}
                  </button>
                )
              }),
              <span
                key={`${week[0].day}-sum`}
                className="hidden flex-col justify-end py-1.5 text-right tabular-nums sm:flex"
              >
                {nets.length > 0 && (
                  <>
                    <span className={cn('text-sm', toneText(sum))}>{money(sum)}</span>
                    <span className="text-2xs text-muted-foreground">{plural(nets.length, 'day')}</span>
                  </>
                )}
              </span>,
            ]
          })}
        </div>
        {shown.length < weeks.length && (
          <Button size="sm" variant="outline" className="mt-3" onClick={() => setAll(true)}>
            Show {plural(weeks.length - shown.length, 'older week')}
          </Button>
        )}
      </Block>

      <Block title={longDay(d.day)} className="lg:sticky lg:top-4">
        <div className="space-y-3.5">
          <div>
            <span
              className={cn(
                'text-[28px] leading-tight font-semibold tracking-tight tabular-nums',
                toneText(n?.net),
              )}
            >
              {money(n?.net)}
            </span>
            <p className="text-sm text-muted-foreground">{n ? resultText(n) : 'No result for this day.'}</p>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm tabular-nums [&_dd]:text-right [&_dt]:text-muted-foreground">
            {d.paper && (
              <>
                <dt>{ap.config.mode === 'live' ? 'Engine' : 'Paper'}</dt>
                <dd className={toneText(d.paper.net)}>{money(d.paper.net)}</dd>
                <dt>Backtest</dt>
                <dd className={toneText(d.backtest?.net)}>{money(d.backtest?.net)}</dd>
              </>
            )}
            <dt>Picked</dt>
            <dd>{plural(d.universe?.length ?? 0, 'stock')}</dd>
            {d.regime?.nifty_pct != null && (
              <>
                <dt>NIFTY</dt>
                <dd>
                  {d.regime.nifty_pct >= 0 ? '+' : '−'}
                  {Math.abs(d.regime.nifty_pct).toFixed(2)}%
                </dd>
              </>
            )}
            {d.regime?.vix != null && (
              <>
                <dt>VIX</dt>
                <dd>{d.regime.vix.toFixed(1)}</dd>
              </>
            )}
          </dl>
          {!!main?.trades.length && (
            <ul className="space-y-1 border-t border-border pt-3 text-sm tabular-nums">
              {main.trades.map((t, i) => (
                <li key={i} className="flex gap-2">
                  <span>{t[0]}</span>
                  <span className="text-muted-foreground">{tradeTime(t[1])}</span>
                  <span className={cn('ml-auto', toneText(t[6]))}>{money(t[6])}</span>
                </li>
              ))}
            </ul>
          )}
          {d.alerts.map((a) => (
            <p
              key={`${a.kind}-${a.step}`}
              className={cn('text-sm', a.kind === 'failed' ? 'text-down' : 'text-warning')}
            >
              {a.title}.
            </p>
          ))}
          <Button variant="outline" className="w-full" onClick={onOpen}>
            Open this day
          </Button>
        </div>
      </Block>
    </div>
  )
}

/** Which hours, exits and stocks made or lost the money, over every day so far. */
function WhereItGoes({ autopilotId }: { autopilotId: number }) {
  const { data } = useQuery({
    queryKey: ['autopilot', autopilotId, 'trades'],
    queryFn: () => getAutopilotTrades(autopilotId),
  })
  const b = useMemo(
    () =>
      data &&
      breakdown(
        data.trades,
        data.trades.map((t) => t[6] - (t[7] ?? 0)),
        data.strategy === 'pullback_long',
      ),
    [data],
  )
  if (!b || !data?.trades.length) return null
  return (
    <Block title="Where the money goes" hint="after costs, % = trades won, worst stocks and exits first">
      <div className="grid gap-6 md:grid-cols-3">
        <BucketBars title="Entry hour" rows={b.hour} />
        <BucketBars title="Exit reason, from the exit time and result" rows={b.exit} />
        <div className="max-h-72 overflow-y-auto">
          <BucketBars title="Stock" rows={b.stock} />
        </div>
      </div>
    </Block>
  )
}

// --- review -------------------------------------------------------------------------------------------

function ReviewTab({ autopilotId }: { autopilotId: number }) {
  const { data: r, error } = useQuery({
    queryKey: ['autopilot', autopilotId, 'review'],
    queryFn: () => getAutopilotReview(autopilotId),
  })
  if (error) return <p className="text-sm text-down">{errText(error)}</p>
  if (!r) return <Spinner />
  if (!r.days)
    return <p className="text-sm text-muted-foreground">The review starts once a day has a result.</p>

  const enough = r.days >= REVIEW_DAYS
  const left = REVIEW_DAYS - r.days
  const maxCell = Math.max(...Object.values(r.grid).map((g) => Math.abs(g.avg)), 1)

  const equity = [0, ...r.rolling.map((p) => p.equity)]
  const [lo, hi] = [Math.min(...equity), Math.max(...equity)]
  const [W, H] = [1000, 180]
  const X = (i: number) => (i / (equity.length - 1)) * W
  const Y = (v: number) => 8 + (1 - (v - lo) / (hi - lo || 1)) * (H - 16)
  const versions = r.rolling.flatMap((p, i) => (i && p.config_id !== r.rolling[i - 1].config_id ? [i] : []))

  // weekend sessions are rare enough to leave out of "by weekday"
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((name, k) => ({ name, w: r.weekday[String(k)] }))
  const maxDay = Math.max(...weekdays.map(({ w }) => Math.abs(w?.avg ?? 0)), 1)

  return (
    <div className="space-y-4">
      <section className="grid items-center gap-x-8 gap-y-4 rounded-md border border-border bg-card p-4 md:grid-cols-[minmax(0,1fr)_18rem]">
        <div>
          <h2 className="text-lg font-semibold">
            {!enough
              ? 'Too early to say'
              : r.net > 0
                ? 'Making money so far'
                : r.net < 0
                  ? 'Losing money so far'
                  : 'Flat so far'}
          </h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            {enough ? (
              <>
                {r.wins} of {r.trades} trades won.{' '}
                {r.recent_win_rate != null &&
                  r.earlier_win_rate != null &&
                  `The last 10 days won ${Math.round(r.recent_win_rate)}%, against ${Math.round(r.earlier_win_rate)}% before that. `}
                {r.drawdown > 0 &&
                  `The worst fall from a peak was ${inr(Math.round(r.drawdown))}${r.current_drawdown > 0 ? `, and it is ${inr(Math.round(r.current_drawdown))} below its peak now` : ''}.`}
              </>
            ) : (
              <>
                {plural(r.days, 'day')} and {plural(r.trades, 'trade')} so far. Any pattern below can be
                coincidence until about {REVIEW_DAYS} days, so nothing here is called best or worst yet.
              </>
            )}
          </p>
        </div>
        {enough ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm tabular-nums [&_dd]:text-right [&_dt]:text-muted-foreground">
            <dt>Total</dt>
            <dd className={toneText(r.net)}>{money(r.net)}</dd>
            <dt>Average day</dt>
            <dd className={toneText(r.net)}>{money(r.net / r.days)}</dd>
            <dt>Green days</dt>
            <dd>
              {r.green} of {r.days}
            </dd>
            {r.gap.avg != null && (
              <>
                <dt>Paper vs backtest</dt>
                <dd>{money(r.gap.avg)} a day</dd>
              </>
            )}
          </dl>
        ) : (
          <div>
            <div
              role="progressbar"
              aria-label="Days until the review is ready"
              aria-valuenow={r.days}
              aria-valuemin={0}
              aria-valuemax={REVIEW_DAYS}
              className="h-1.5 overflow-hidden rounded-full bg-muted"
            >
              <i className="block h-full bg-accent" style={{ width: `${(r.days / REVIEW_DAYS) * 100}%` }} />
            </div>
            <p className="mt-2 text-sm tabular-nums">
              {r.days} of {REVIEW_DAYS} days, {plural(left, 'trading day')} to go
            </p>
          </div>
        )}
      </section>

      <WorthCard gross={r.net + r.costs} costs={r.costs} net={r.net} trades={r.trades} />
      <WhereItGoes autopilotId={autopilotId} />

      <Block title="Money over time" hint={`${money(r.net)} now, worst fall ${inr(Math.round(r.drawdown))}`}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="h-45 w-full"
          role="img"
          aria-label={`Running total over ${plural(r.days, 'day')}, now ${money(r.net)}`}
        >
          <line
            x1="0"
            x2={W}
            y1={Y(0)}
            y2={Y(0)}
            stroke="var(--input)"
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
          {versions.map((i) => (
            <line
              key={i}
              x1={X(i)}
              x2={X(i)}
              y1="0"
              y2={H}
              stroke="var(--accent)"
              strokeOpacity="0.6"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <polyline
            points={equity.map((v, i) => `${X(i)},${Y(v)}`).join(' ')}
            fill="none"
            stroke="var(--foreground)"
            strokeWidth="1.75"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <p className="mt-1.5 flex justify-between gap-3 text-xs text-muted-foreground">
          <span>{dayLabel(r.rolling[0].day)}</span>
          {versions.length > 0 && <span>Blue lines mark config changes</span>}
          <span>{dayLabel(r.rolling.at(-1)!.day)}</span>
        </p>
      </Block>

      <div className="grid gap-4 lg:grid-cols-2">
        <Block title="By market" hint="average day">
          <table className="w-full table-fixed border-separate border-spacing-1 text-sm">
            <thead className="text-left text-xs text-muted-foreground [&_th]:px-1 [&_th]:font-normal">
              <tr>
                <th scope="col">NIFTY</th>
                <th scope="col">VIX under 13</th>
                <th scope="col">13 to 18</th>
                <th scope="col">Over 18</th>
              </tr>
            </thead>
            <tbody>
              {(['up', 'flat', 'down'] as const).map((t) => (
                <tr key={t}>
                  <th scope="row" className="px-1 text-left text-xs font-normal text-muted-foreground">
                    {TREND[t][0].toUpperCase() + TREND[t].slice(1)}
                  </th>
                  {(['low', 'normal', 'high'] as const).map((v) => {
                    const g = r.grid[`${t}|${v}`]
                    const thin = !g || g.days < CELL_DAYS
                    return (
                      <td
                        key={v}
                        style={thin ? undefined : tint(g.avg, maxCell)}
                        className={cn(
                          'h-12 rounded-sm px-2 leading-tight tabular-nums',
                          thin && 'border border-border',
                        )}
                      >
                        {!g ? (
                          <span className="text-xs text-muted-foreground">no days yet</span>
                        ) : (
                          <>
                            <span className={thin ? '' : 'font-semibold'}>{money(g.avg)}</span>
                            <span className="block text-2xs">
                              {plural(g.days, 'day')}
                              {thin ? ', too few' : g.win_rate != null && `, ${Math.round(g.win_rate)}% won`}
                            </span>
                          </>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </Block>

        <Block title="By weekday" hint="average day">
          <div className="grid h-42 grid-cols-5 text-center text-xs">
            {weekdays.map(({ name, w }) => {
              const up = (w?.avg ?? 0) >= 0
              const h = w ? (Math.abs(w.avg) / maxDay) * 26 : 0
              return (
                <div key={name} className="relative">
                  <i className="absolute inset-x-0 top-[44%] border-t border-input" />
                  {w && (
                    <>
                      <i
                        className={cn(
                          'absolute inset-x-[24%] rounded-xs',
                          up ? 'bg-up' : 'bg-down',
                          w.days < CELL_DAYS && 'opacity-50',
                        )}
                        style={{ [up ? 'bottom' : 'top']: up ? '56%' : '44%', height: `${h}%` }}
                      />
                      <span
                        className="absolute inset-x-0 tabular-nums"
                        style={{ [up ? 'bottom' : 'top']: `calc(${up ? 56 : 44}% + ${h}% + 3px)` }}
                      >
                        {money(w.avg)}
                      </span>
                    </>
                  )}
                  <span className="absolute inset-x-0 bottom-0 text-muted-foreground">
                    {name}, {w ? plural(w.days, 'day') : 'none'}
                  </span>
                </div>
              )
            })}
          </div>
        </Block>
      </div>
    </div>
  )
}

// --- config -------------------------------------------------------------------------------------------

function ConfigTab({ ap }: { ap: Autopilot }) {
  const invalidate = useInvalidate()
  const { data: history } = useQuery({
    queryKey: ['autopilot', ap.id, 'history'],
    queryFn: () => getAutopilotHistory(ap.id),
  })
  const { data: telegram } = useQuery({ queryKey: ['telegramConfig'], queryFn: getTelegramConfig })
  const [back, setBack] = useState<{ v: number; h: AutopilotHistory } | null>(null)
  const restore = useMutation({
    // Everything but the name - and never into live, which only the form's typed confirmation may do.
    mutationFn: (h: AutopilotHistory) =>
      updateAutopilot(ap.id, {
        ...h.config,
        name: ap.config.name,
        mode: h.config.mode === 'live' ? ap.config.mode : h.config.mode,
      }),
    onSuccess: () => {
      invalidate()
      setBack(null)
      toast.success('Saved as a new version')
    },
    onError: (e) => toast.error(errText(e)),
  })

  const c = ap.config
  const params = Object.entries(c.params)
  const noTelegram = telegram && c.notify.telegram !== 'off' && !(telegram.has_token && telegram.chat_id)
  const rows: { section: SetupSection; label: string; main: ReactNode; more?: ReactNode }[] = [
    {
      section: 'stocks',
      label: 'Stocks',
      main: `${sourceLabel(c)}, up to ${c.universe.max}`,
      more: `At least ₹${c.universe.min_turnover_cr} cr traded a day, priced ${inr(c.universe.price_min)} to ${inr(c.universe.price_max)}, ${c.universe.rank === 'turnover' ? 'most traded first' : `in ${c.source === 'watchlist' ? 'list' : 'screen'} order`}`,
    },
    {
      section: 'strategy',
      label: 'Strategy',
      main: `${c.strategy} on ${c.interval} bars`,
      more: `${params.length ? `${params.map(([k, v]) => `${k} ${v}`).join(', ')}. The rest are the engine defaults.` : 'All settings are the engine defaults.'} Dhan's charges and ${withLists(c).slippage_bps} bps slippage a side.`,
    },
    {
      section: 'risk',
      label: 'Risk',
      main: `Stops for the day after losing ${inr(c.risk.max_loss_day)}`,
      more: `${inr(c.risk.capital)} capital, up to ${plural(c.risk.max_positions, 'position')}, ${plural(c.risk.max_qty, 'share')} an order. ${c.risk.auto_pause_dd ? `Pauses itself ${inr(c.risk.auto_pause_dd)} below its peak.` : 'Auto-pause is off.'}`,
    },
    {
      section: 'risk',
      label: 'Mode',
      main: MODE_LABEL[c.mode],
      more: {
        backtest: 'Nothing goes to the VM, so the loss limits above do not apply yet.',
        paper: 'The engine on the VM trades the list with pretend money.',
        live: 'The engine on the VM places real orders.',
      }[c.mode],
    },
    {
      section: 'schedule',
      label: 'Schedule',
      main: `Picks at ${c.schedule.pick}, sums up at ${c.schedule.summary}`,
      more: 'NSE trading days only',
    },
    {
      section: 'schedule',
      label: 'Telegram',
      main: { summary: 'Every summary', failures: 'Only problems', off: 'Off' }[c.notify.telegram],
      more: noTelegram && (
        <span className="text-warning">
          Telegram is not set up, so nothing is sent.{' '}
          <Link to="/settings" search={{ tab: 'telegram' }} className={textLink}>
            Set up Telegram
          </Link>
        </span>
      ),
    },
  ]

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Block
        title="What it does now"
        action={
          <Link
            to="/autopilot/$autopilotId/edit"
            params={{ autopilotId: String(ap.id) }}
            search={{ json: true }}
            className={textLink}
          >
            View as JSON
          </Link>
        }
      >
        <dl className="text-sm">
          {rows.map((r) => (
            <div
              key={r.label}
              className="grid grid-cols-[5rem_minmax(0,1fr)_auto] gap-x-4 border-t border-border py-3 first:border-0 first:pt-1 sm:grid-cols-[7rem_minmax(0,1fr)_auto]"
            >
              <dt className="text-muted-foreground">{r.label}</dt>
              <dd className="min-w-0 break-words">
                {r.main}
                {r.more && <span className="block text-xs text-muted-foreground">{r.more}</span>}
              </dd>
              <dd>
                <Link
                  to="/autopilot/$autopilotId/edit"
                  params={{ autopilotId: String(ap.id) }}
                  search={{ section: r.section }}
                  aria-label={`Edit ${r.label.toLowerCase()}`}
                  className={textLink}
                >
                  Edit
                </Link>
              </dd>
            </div>
          ))}
        </dl>
      </Block>

      <Block title="Versions">
        {!history ? (
          <Spinner />
        ) : (
          <ol className="max-h-[36rem] overflow-y-auto">
            {history.map((h, i) => {
              const v = history.length - i
              return (
                <li key={h.id} className="relative pb-5 pl-5 text-sm last:pb-0">
                  <i
                    className={cn(
                      'absolute top-1.5 left-0.5 size-2 rounded-full',
                      i ? 'bg-muted-foreground' : 'bg-accent',
                    )}
                  />
                  {i < history.length - 1 && (
                    <i className="absolute top-5 -bottom-1 left-[5px] w-px bg-border" />
                  )}
                  <div className="flex items-baseline gap-2">
                    <span className="font-medium">v{v}</span>
                    <span className="text-xs text-muted-foreground">{shortDay(istDay(h.at))}</span>
                    {h.result && (
                      <span className={cn('ml-auto tabular-nums', toneText(h.result.avg))}>
                        {money(h.result.avg)} a day
                      </span>
                    )}
                  </div>
                  {h.changes.map((x) => (
                    <div key={x} className="break-words">
                      {x[0].toUpperCase() + x.slice(1)}
                    </div>
                  ))}
                  <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                    {h.result ? `${plural(h.result.days, 'day')} picked with it` : 'No results yet'}
                    {i === 0 ? (
                      <span>in use now</span>
                    ) : (
                      <button type="button" className={textLink} onClick={() => setBack({ v, h })}>
                        Go back to this
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </Block>

      <AlertDialog open={!!back} onOpenChange={(open) => !open && setBack(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Go back to v{back?.v}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its settings are saved again as a new version and count from the next pick. The current version
              stays in the list, and the name doesn't change.
              {back?.h.config.mode === 'paper' &&
                c.mode !== 'paper' &&
                ' This also switches the mode to paper.'}
              {back?.h.config.mode === 'backtest' &&
                c.mode !== 'backtest' &&
                ' This also switches the mode to backtest only.'}
              {back?.h.config.mode === 'live' &&
                c.mode !== 'live' &&
                ' It was live then. The mode stays as it is now.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={restore.isPending} onClick={() => back && restore.mutate(back.h)}>
              Go back to v{back?.v}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// --- log ----------------------------------------------------------------------------------------------

function LogTab({ days, run }: { days: AutopilotDay[]; run: Run }) {
  const [only, setOnly] = useState(false)
  const [flipped, setFlipped] = useState<Record<string, boolean>>({}) // the newest day starts open
  const shown = only ? days.filter((d) => d.alerts.length) : days
  const steps = (d: AutopilotDay) =>
    STEPS.flatMap((s) => {
      const st = d.steps[s.id]
      // a backtest-only day has no hand-over or collect; listing them as skipped every day is noise
      return st && !(st.status === 'skipped' && st.note?.startsWith('backtest only')) ? [{ ...s, ...st }] : []
    })
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Tabs value={only ? 'problems' : 'all'} onValueChange={(v) => setOnly(v === 'problems')}>
          <TabsList>
            <TabsTab value="all">All days</TabsTab>
            <TabsTab value="problems">Problems only</TabsTab>
          </TabsList>
        </Tabs>
        {days.some((d) => d.steps.handover?.note?.startsWith('backtest only')) && (
          <span className="text-xs text-muted-foreground">
            Hand over and Collect don't run in backtest only, so they are left out.
          </span>
        )}
      </div>
      <div className="rounded-md border border-border bg-card">
        {!shown.length && (
          <p className="p-4 text-sm text-muted-foreground">
            {only ? 'No problems on any day.' : 'Nothing has run yet.'}
          </p>
        )}
        {shown.map((d, i) => {
          const open = flipped[d.day] ?? i === 0
          const list = steps(d)
          const failed = d.alerts.some((a) => a.kind === 'failed')
          return (
            <div key={d.day} className="border-b border-border last:border-0">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setFlipped({ ...flipped, [d.day]: !open })}
                className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-3 px-4 py-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:grid-cols-[auto_7rem_minmax(0,1fr)_auto] [@media(hover:hover)]:hover:bg-muted/50"
              >
                <i
                  className={cn(
                    'size-2 rounded-full',
                    failed ? 'bg-down' : d.alerts.length ? 'bg-warning' : 'bg-up',
                  )}
                />
                <span className="font-medium">{dayLabel(d.day)}</span>
                <span className="text-muted-foreground max-sm:col-start-2 max-sm:row-start-2">
                  {d.alerts.length ? d.alerts.map((a) => a.title).join('. ') : 'Everything ran'}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {list.length > 0 && `${istTime(list[0].at)} to ${istTime(list.at(-1)!.at)}`}
                </span>
              </button>
              {open && (
                <ol className="space-y-1.5 px-4 pb-3.5 text-sm sm:pl-9">
                  {list.map((s) => {
                    const alerts = d.alerts.filter((a) => a.step === s.id)
                    return (
                      <li
                        key={s.id}
                        className="grid grid-cols-[3.25rem_minmax(0,1fr)] items-baseline gap-x-3 sm:grid-cols-[3.25rem_6rem_minmax(0,1fr)_auto]"
                      >
                        <span className="text-xs text-muted-foreground tabular-nums">{istTime(s.at)}</span>
                        <span>{s.label}</span>
                        <span
                          className={cn(
                            'break-words max-sm:col-start-2',
                            s.status === 'failed'
                              ? 'text-down'
                              : alerts.length
                                ? 'text-warning'
                                : 'text-muted-foreground',
                          )}
                        >
                          {s.status === 'running'
                            ? 'Running now. '
                            : s.status === 'skipped'
                              ? 'Skipped: '
                              : ''}
                          {s.note}
                          {/* an older run's note doesn't name the stocks it had no bars for */}
                          {s.id === 'backtest' &&
                            d.no_bars.length > 0 &&
                            !s.note?.includes('no bars for') &&
                            `, no bars for ${d.no_bars.join(', ')}`}
                        </span>
                        <span className="flex gap-2 max-sm:col-start-2">
                          {alerts.map((a) => (
                            <AlertFix key={a.kind} alert={a} day={d.day} run={run} quiet />
                          ))}
                          {s.id === 'backtest' && d.backtest_run && (
                            <Link
                              to="/engine/runs/$runId"
                              params={{ runId: d.backtest_run }}
                              className={textLink}
                            >
                              Open run
                            </Link>
                          )}
                        </span>
                      </li>
                    )
                  })}
                </ol>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
