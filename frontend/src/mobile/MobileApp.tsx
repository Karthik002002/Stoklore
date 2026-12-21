// The phone app (/m/<tab>): its own shell, made for a phone. Five tabs (Now, Positions, Trades, Next,
// Activity), More behind ⋯, and bottom sheets for one algo (?algo=) and one position's chart (?pos=algo:SYM),
// kept in the URL so the phone's Back closes them. Design: design/mobile/algos-app.html. Pretend money only.
import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  ActivityIcon,
  ArrowUpDownIcon,
  BriefcaseIcon,
  ChevronRightIcon,
  ClockIcon,
  ExternalLinkIcon,
  GaugeIcon,
  KeyRoundIcon,
  LaptopIcon,
  MoonIcon,
  MoreHorizontalIcon,
  PauseIcon,
  PlayIcon,
  SquareIcon,
  SunIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { Spinner, Switch } from '@/design-system'
import ErrorBoundary from '@/components/ErrorBoundary'
import {
  AWAKE,
  activityOf,
  badge,
  clock,
  holdingsOf,
  lastSet,
  levelOk,
  login,
  reason,
  riskReward,
  scheduleOf,
  tradesOf,
} from '@/lib/algos'
import type { Holding } from '@/lib/algos'
import { money, price } from '@/lib/simulator'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'
import {
  autoAlgo,
  getAlgoBars,
  getAlgoHistory,
  getBrokerConfig,
  pauseAlgo,
  pauseAlgos,
  setAlgoLevels,
  setDhanConfig,
  sleepLaptop,
  startAlgo,
  stopAlgo,
  stopAlgos,
} from '@/services/api'
import type { Algo, AlgosState } from '@/services/api'
import { Setup, tone, useAct, useAlgos } from '../Algos'
import LevelChart from './LevelChart'
import Sheet from './Sheet'
import './mobile.css'

export const M_TABS = ['now', 'positions', 'trades', 'next', 'activity', 'more'] as const
export type MTab = (typeof M_TABS)[number]
const BAR: [MTab, string, typeof GaugeIcon][] = [
  ['now', 'Now', GaugeIcon],
  ['positions', 'Positions', BriefcaseIcon],
  ['trades', 'Trades', ArrowUpDownIcon],
  ['next', 'Next', ClockIcon],
  ['activity', 'Activity', ActivityIcon],
]
const TITLE: Record<MTab, string> = {
  now: 'Now',
  positions: 'Positions',
  trades: 'Trades',
  next: 'Next',
  activity: 'Activity',
  more: 'More',
}

const group = 'overflow-hidden rounded-[18px] border border-border bg-card'
const row = 'm-press relative flex w-full items-center gap-3 px-3.5 py-3 text-left'
const sep = 'before:absolute before:top-0 before:right-0 before:left-[62px] before:h-px before:bg-border'
const btn =
  'm-press flex h-12 items-center justify-center gap-2 rounded-[15px] border border-border bg-card text-sm font-semibold disabled:opacity-50'
const danger = 'border-destructive/30 bg-destructive/10 text-destructive'

export default function MobileApp({ tab, algo, pos }: { tab: MTab; algo?: string; pos?: string }) {
  usePageTitle(`${TITLE[tab]} · Stoklore`)
  const navigate = useNavigate()
  const { data, error, isPending } = useAlgos()
  const go = (t: MTab) => navigate({ to: '/m/$tab', params: { tab: t }, search: {} })
  const sheet = (s: { algo?: string; pos?: string }) =>
    navigate({ to: '/m/$tab', params: { tab }, search: s })
  const close = useCallback(() => history.back(), [])
  const stale = !!error
  const posHolding =
    data && pos ? holdingsOf(data.algos).rows.find((r) => `${r.algo}:${r.sym}` === pos) : undefined
  const algoRow = data?.algos.find((a) => a.strategy === algo)
  return (
    <div className="m-app mx-auto min-h-dvh max-w-xl px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
      <header className="flex items-center gap-2.5 py-1.5 pb-3.5">
        <h1 className="flex-1 text-[26px] font-bold tracking-tight">{TITLE[tab]}</h1>
        {data && <MarketPill s={data} lost={stale} />}
        <button
          type="button"
          aria-label="More"
          onClick={() => go('more')}
          className="m-press grid size-9 place-items-center rounded-xl border border-border bg-card text-muted-foreground"
        >
          <MoreHorizontalIcon className="size-4.5" />
        </button>
      </header>
      {isPending && <Spinner className="size-5" />}
      {error && !data && (
        <p role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}
      {data && (
        <ErrorBoundary what={TITLE[tab]}>
          <div key={tab} className="m-screen space-y-0">
            {tab === 'now' && <Now s={data} lost={stale} onAlgo={(a) => sheet({ algo: a })} />}
            {tab === 'positions' && <Positions s={data} onPos={(p) => sheet({ pos: p })} />}
            {tab === 'trades' && <Trades s={data} />}
            {tab === 'next' && <Next s={data} onPos={(p) => sheet({ pos: p })} />}
            {tab === 'activity' && <Activity s={data} />}
            {tab === 'more' && <More s={data} />}
          </div>
        </ErrorBoundary>
      )}
      <Sheet open={!!algoRow} onClose={close} label={algo ?? 'Algo'}>
        {algoRow && data && <AlgoSheet a={algoRow} s={data} />}
      </Sheet>
      <Sheet open={!!posHolding} onClose={close} label={pos ?? 'Position'}>
        {posHolding && <PositionSheet h={posHolding} />}
      </Sheet>
      <nav
        aria-label="Tabs"
        className="m-tabbar fixed inset-x-2.5 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 mx-auto grid h-16 max-w-xl grid-cols-5 rounded-3xl border border-border bg-card/80 shadow-xl"
      >
        {BAR.map(([k, label, Icon]) => {
          const on = tab === k
          const count = k === 'positions' && data ? holdingsOf(data.algos).rows.length : 0
          return (
            <button
              key={k}
              type="button"
              aria-current={on ? 'page' : undefined}
              onClick={() => go(k)}
              className={cn(
                'm-press relative flex flex-col items-center justify-center gap-1 text-[10.5px] font-semibold',
                on ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              <span
                className={cn(
                  'grid h-6.5 w-10 place-items-center rounded-[10px] transition-colors',
                  on && 'bg-accent/15 text-accent',
                )}
              >
                <Icon className="size-[19px]" aria-hidden />
              </span>
              {label}
              {count > 0 && (
                <span className="absolute top-1.5 left-[calc(50%+8px)] grid h-4 min-w-4 place-items-center rounded-full border-2 border-card bg-accent px-1 text-[9.5px] font-bold text-accent-foreground">
                  {count}
                </span>
              )}
            </button>
          )
        })}
      </nav>
    </div>
  )
}

function MarketPill({ s, lost }: { s: AlgosState; lost: boolean }) {
  if (lost) return <Pill tone="bad">Offline</Pill>
  if (s.open)
    return (
      <Pill tone="good">
        <span className="m-live size-1.5 rounded-full bg-current" /> Market open
      </Pill>
    )
  return <Pill tone="quiet">{s.closed ? 'Closed' : 'Opens 09:15'}</Pill>
}
function Pill({ tone: t, children }: { tone: 'good' | 'warn' | 'bad' | 'quiet'; children: ReactNode }) {
  const c = {
    good: 'bg-success/12 text-success',
    warn: 'bg-warning/12 text-warning',
    bad: 'bg-destructive/12 text-destructive',
    quiet: 'bg-foreground/6 text-muted-foreground',
  }[t]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold whitespace-nowrap',
        c,
      )}
    >
      {children}
    </span>
  )
}
function Sec({ title, aside }: { title: string; aside?: ReactNode }) {
  return (
    <div className="mx-1 mt-5.5 mb-2.5 flex items-baseline justify-between">
      <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
      {aside && <span className="text-xs text-muted-foreground">{aside}</span>}
    </div>
  )
}
function Banner({ bad, icon, children }: { bad?: boolean; icon: ReactNode; children: ReactNode }) {
  return (
    <div
      role="alert"
      className={cn(
        'mb-2.5 flex gap-2.5 rounded-2xl border px-3.5 py-3 text-[12.5px] leading-snug',
        bad ? 'border-destructive/25 bg-destructive/10' : 'border-warning/25 bg-warning/10',
      )}
    >
      <span className={cn('mt-px shrink-0 [&_svg]:size-4.5', bad ? 'text-destructive' : 'text-warning')}>
        {icon}
      </span>
      <span>{children}</span>
    </div>
  )
}
function Empty({ children }: { children: ReactNode }) {
  return <p className={cn(group, 'px-4 py-5 text-sm leading-relaxed text-muted-foreground')}>{children}</p>
}
const Stat = ({ k, v, className }: { k: string; v: ReactNode; className?: string }) => (
  <div className="bg-background/70 px-2.5 py-2 text-[10.5px] tracking-wide text-muted-foreground uppercase">
    {k}
    <b
      className={cn(
        'mt-0.5 block text-[15px] font-semibold tracking-tight text-foreground normal-case tabular-nums',
        className,
      )}
    >
      {v}
    </b>
  </div>
)
const Stats = ({ children }: { children: ReactNode }) => (
  <div className="mt-3 grid grid-cols-3 gap-px overflow-hidden rounded-[14px] bg-border">{children}</div>
)
const pct = (v: number, base: number) =>
  base ? `${v >= 0 ? '+' : '−'}${Math.abs((v / base) * 100).toFixed(2)}%` : ''

// ---- Now ------------------------------------------------------------------------------------------------
function Now({ s, lost, onAlgo }: { s: AlgosState; lost: boolean; onAlgo: (a: string) => void }) {
  const live = s.algos.flatMap((a) => (a.live ? [a.live] : []))
  const pnl = live.reduce((t, l) => t + l.pnl, 0),
    costs = live.reduce((t, l) => t + l.costs, 0),
    orders = live.reduce((t, l) => t + l.orders, 0)
  const h = holdingsOf(s.algos),
    t = tradesOf(s.algos),
    dhan = login(s)
  const running = s.algos.filter((a) => a.status === 'running').length,
    autos = s.algos.filter((a) => a.auto).length
  return (
    <>
      <div>
        {lost && (
          <Banner bad icon={<TriangleAlertIcon />}>
            <b>Can't reach the laptop.</b> What you see may be old. Open the lid, or check Tailscale on this
            phone.
          </Banner>
        )}
        {s.auto_warning && !lost && <Banner icon={<KeyRoundIcon />}>{s.auto_warning}</Banner>}
        {!dhan.ok && !s.auto_warning && !lost && (
          <Banner icon={<KeyRoundIcon />}>
            {dhan.text}: algos paper trade on free prices, a few seconds behind. Renew it in ⋯ › Dhan login
            for live ticks.
          </Banner>
        )}
        {s.battery && !s.battery.plugged && !lost && (
          <Banner bad icon={<TriangleAlertIcon />}>
            <b>The laptop isn't charging.</b> If the battery runs out, the algos stop and nothing closes their
            trades.
          </Banner>
        )}
        <div
          className={cn(
            'm-hero relative overflow-hidden rounded-3xl border border-accent/25 px-4.5 pt-4.5 pb-3.5',
            lost && 'opacity-45 saturate-50',
          )}
        >
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Today · pretend money</span>
            <span className="tabular-nums">{orders} orders</span>
          </div>
          <div
            className={cn('mt-1 text-[40px] leading-none font-bold tracking-tighter tabular-nums', tone(pnl))}
          >
            {live.length ? money(pnl) : '₹0'}
          </div>
          <div className="mt-1.5 text-xs text-muted-foreground tabular-nums">
            {live.length ? `after ${money(costs, false)} estimated costs` : 'No trades yet today'}
          </div>
          <PnlLine rows={t.rows} />
          <Stats>
            <Stat k="Open" v={h.rows.length} />
            <Stat k="Won" v={t.rows.length ? `${t.wins} of ${t.rows.length}` : '—'} />
            <Stat k="In use" v={h.inUse ? money(h.inUse, false) : '—'} />
          </Stats>
        </div>
      </div>
      <div>
        <Sec title="Algos" aside={`${running} running${autos ? ` · auto start on ${autos}` : ''}`} />
        <div className={group}>
          {s.algos.map((a, i) => (
            <AlgoRow
              key={a.strategy}
              a={a}
              now={s.now}
              first={i === 0}
              closed={s.closed}
              onOpen={() => onAlgo(a.strategy)}
            />
          ))}
        </div>
      </div>
      <AllButtons s={s} />
      <div>
        <Sec title="Laptop" />
        <div className={group}>
          <div className={row}>
            <span
              className={cn(
                'grid size-9.5 shrink-0 place-items-center rounded-xl',
                lost ? 'bg-destructive/12 text-destructive' : 'bg-success/12 text-success',
              )}
            >
              <LaptopIcon className="size-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[14.5px] font-semibold">
                {lost ? "Can't reach it" : s.awake ? 'Kept awake until 15:35' : 'On'}
              </div>
              <div className="mt-0.5 truncate text-xs text-muted-foreground">
                {s.battery
                  ? `${s.battery.plugged ? 'Plugged in' : 'On battery'} · ${s.battery.percent}% · `
                  : ''}
                {dhan.text}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

// One tap on the row's right: Pause/Allow when running, Start (with its saved settings) when it can start.
// Stopping closes trades, so it stays behind a confirm in the sheet.
function QuickButton({ a, closed }: { a: Algo; closed?: string | null }) {
  const pause = useAct((on: boolean) => pauseAlgo(a.strategy, on))
  const start = useAct(() => {
    const { day: _, ...req } = a.settings!
    return startAlgo(a.strategy, req)
  })
  const run = a.status === 'running' && !a.live?.halted
  const can = !closed && a.settings && !AWAKE.includes(a.status) && a.status !== 'done'
  if (!run && !can) return null
  const busy = pause.isPending || start.isPending
  const label = run
    ? a.pausing
      ? `Allow new trades on ${a.strategy}`
      : `Pause new trades on ${a.strategy}`
    : `Start ${a.strategy}`
  return (
    <button
      type="button"
      aria-label={label}
      disabled={busy}
      onClick={() => (run ? pause.mutate(!a.pausing) : start.mutate(undefined))}
      className={cn(
        'grid size-10 shrink-0 place-items-center rounded-full transition-transform duration-150 active:scale-[0.94]',
        run && !a.pausing ? 'bg-foreground/8 text-foreground' : 'bg-accent text-accent-foreground',
      )}
    >
      {busy ? (
        <Spinner className="size-4" />
      ) : run && !a.pausing ? (
        <PauseIcon className="size-4" />
      ) : (
        <PlayIcon className="size-4" />
      )}
    </button>
  )
}

function AlgoRow({
  a,
  now,
  first,
  closed,
  onOpen,
}: {
  a: Algo
  now: number
  first: boolean
  closed?: string | null
  onOpen: () => void
}) {
  const b = badge(a, now)
  const dot = {
    good: 'bg-success',
    warn: 'bg-warning',
    bad: 'bg-destructive',
    quiet: 'bg-muted-foreground/50',
  }[b.tone]
  const held = a.live?.positions.map((p) => p[0]) ?? []
  return (
    <div className={cn('relative flex items-center gap-1 pr-3', !first && sep)}>
      <button type="button" onClick={onOpen} className={cn(row, 'min-w-0 flex-1 pr-1')}>
        <span className="relative grid size-9.5 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent">
          <span className="text-[13px] font-bold">{a.strategy.slice(0, 2).toUpperCase()}</span>
          <span
            className={cn(
              'absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-[2.5px] border-card',
              dot,
            )}
          />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 truncate text-[14.5px] font-semibold">
            {a.strategy} <PaperTag />
            {a.free && AWAKE.includes(a.status) && (
              <span className="shrink-0 rounded-full bg-foreground/8 px-1.5 py-px text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
                Free prices
              </span>
            )}
          </div>
          <div className="mt-0.5 truncate text-xs text-muted-foreground">
            {b.text}
            {held.length ? ` · holds ${held.join(', ')}` : ''}
            {a.auto ? ' · auto' : ''}
          </div>
        </div>
        <div className="text-right tabular-nums">
          <b
            className={cn(
              'block text-[14.5px] font-semibold',
              a.live ? tone(a.live.pnl) : 'text-muted-foreground',
            )}
          >
            {a.live ? money(a.live.pnl) : '—'}
          </b>
          {a.settings && (
            <span className="text-[11.5px] text-muted-foreground">
              {a.settings.interval} · {a.settings.symbols.length} stocks
            </span>
          )}
        </div>
      </button>
      <QuickButton a={a} closed={closed} />
    </div>
  )
}

// Today's booked P&L, one step per closed trade (open trades aren't in it). Needs two trades at least.
function PnlLine({ rows }: { rows: { out: number; pnl: number }[] }) {
  if (rows.length < 2) return null
  const pts = [...rows]
    .sort((a, b) => a.out - b.out)
    .reduce<number[]>((acc, r) => [...acc, (acc.at(-1) ?? 0) + r.pnl], [0])
  const lo = Math.min(...pts),
    span = Math.max(...pts) - lo || 1
  const d =
    'M' + pts.map((v, i) => `${(i / (pts.length - 1)) * 300},${40 - ((v - lo) / span) * 36}`).join(' L')
  const c = pts.at(-1)! >= 0 ? 'var(--success)' : 'var(--destructive)'
  return (
    <svg viewBox="0 0 300 44" preserveAspectRatio="none" className="mt-2 block h-11 w-full" aria-hidden>
      <path d={`${d} V44 H0Z`} fill={c} opacity={0.1} />
      <path d={d} fill="none" stroke={c} strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

// Every algo here trades pretend money: the engine runs with PAPER=1 and never sends an order to the broker.
function PaperTag() {
  return (
    <span className="shrink-0 rounded-full bg-warning/15 px-1.5 py-px text-[10px] font-bold tracking-wide text-warning uppercase">
      Paper
    </span>
  )
}

function AllButtons({ s }: { s: AlgosState }) {
  const queryClient = useQueryClient()
  const pause = useAct(pauseAlgos)
  const stop = useAct(() => stopAlgos())
  const [confirm, setConfirm] = useState(false)
  const start = useMutation({
    mutationFn: async (list: Algo[]) => {
      for (const a of list) {
        if (!a.settings) continue
        const { day: _, ...req } = a.settings
        try {
          await startAlgo(a.strategy, req)
        } catch (e) {
          toast.error(`${a.strategy}: ${e instanceof Error ? e.message : "didn't start"}`)
        }
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['algos'] }),
  })
  const on = s.algos.filter((a) => AWAKE.includes(a.status)),
    running = on.filter((a) => a.status === 'running')
  const paused = running.length > 0 && running.every((a) => a.pausing)
  const last = s.closed ? [] : lastSet(s.algos)
  const held = on.flatMap((a) => a.live?.positions.map((p) => p[0]) ?? [])
  if (!on.length && !last.length) return null
  return (
    <div className="mt-3.5 grid grid-cols-2 gap-2.5">
      {last.length > 0 && (
        <button
          type="button"
          className={cn(btn, 'col-span-2 border-transparent bg-accent text-accent-foreground')}
          disabled={start.isPending}
          onClick={() => start.mutate(last)}
        >
          {start.isPending ? <Spinner className="size-4" /> : <PlayIcon className="size-4" />} Start{' '}
          {last.map((a) => a.strategy).join(', ')}
        </button>
      )}
      {on.length > 0 && (
        <>
          <button
            type="button"
            className={btn}
            disabled={!running.length || pause.isPending}
            onClick={() => pause.mutate(!paused)}
          >
            {paused ? <PlayIcon className="size-4" /> : <PauseIcon className="size-4" />}{' '}
            {paused ? 'Allow all' : 'Pause all'}
          </button>
          <button
            type="button"
            className={cn(btn, danger)}
            disabled={stop.isPending}
            onClick={() => setConfirm(true)}
          >
            <SquareIcon className="size-4" /> Stop all
          </button>
        </>
      )}
      <Sheet open={confirm} onClose={() => setConfirm(false)} label="Stop every algo">
        <Confirm
          title="Stop every algo for today?"
          text={`${held.length ? `Closes ${held.join(', ')} at the latest price. ` : ''}None can start again until the next trading day. To only stop new trades, use Pause all.`}
          yes="Close all and stop"
          onNo={() => setConfirm(false)}
          onYes={() => {
            setConfirm(false)
            stop.mutate(undefined)
          }}
        />
      </Sheet>
    </div>
  )
}

function Confirm({
  title,
  text,
  yes,
  onYes,
  onNo,
}: {
  title: string
  text: string
  yes: string
  onYes: () => void
  onNo: () => void
}) {
  return (
    <div className="text-center">
      <div className="mx-auto mt-1 mb-3 grid size-13 place-items-center rounded-[17px] bg-destructive/12 text-destructive">
        <SquareIcon className="size-6" />
      </div>
      <div className="text-[19px] font-bold tracking-tight">{title}</div>
      <p className="mx-1.5 mt-2 text-[13.5px] leading-relaxed text-muted-foreground">{text}</p>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <button type="button" className={btn} onClick={onNo}>
          Keep running
        </button>
        <button type="button" className={cn(btn, danger)} onClick={onYes}>
          {yes}
        </button>
      </div>
    </div>
  )
}

// ---- one algo, as a sheet -----------------------------------------------------------------------------------
function AlgoSheet({ a, s }: { a: Algo; s: AlgosState }) {
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const pause = useAct((on: boolean) => pauseAlgo(a.strategy, on))
  const stop = useAct(() => stopAlgo(a.strategy))
  const auto = useAct((on: boolean) => autoAlgo(a.strategy, on))
  const start = useAct(() => {
    const { day: _, ...req } = a.settings!
    return startAlgo(a.strategy, req)
  })
  const b = badge(a, s.now),
    why = reason(a)
  const awake = AWAKE.includes(a.status)
  return (
    <div>
      <div className="flex items-center gap-3">
        <span className="grid size-11.5 shrink-0 place-items-center rounded-[15px] bg-accent/12 text-[15px] font-bold text-accent">
          {a.strategy.slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 truncate text-[19px] font-bold tracking-tight">
            {a.strategy} <PaperTag />
          </div>
          <div className="mt-0.5 text-[12.5px] text-muted-foreground">
            {a.settings
              ? `${a.settings.interval} · loss limit ${money(a.settings.max_loss, false)}`
              : 'Not set up yet'}
          </div>
        </div>
        <div className="text-right">
          <div
            className={cn(
              'text-xl font-bold tabular-nums',
              a.live ? tone(a.live.pnl) : 'text-muted-foreground',
            )}
          >
            {a.live ? money(a.live.pnl) : '—'}
          </div>
          <Pill tone={b.tone}>{b.text}</Pill>
        </div>
      </div>
      {a.settings && (
        <div className="mt-3.5 flex flex-wrap gap-1.5">
          {a.settings.symbols.map((x) => (
            <span
              key={x}
              className="rounded-full border border-border px-2.5 py-1 text-xs font-semibold text-muted-foreground"
            >
              {x}
            </span>
          ))}
        </div>
      )}
      {why && (
        <p className={cn('mt-3 text-sm', b.tone === 'bad' ? 'text-destructive' : 'text-muted-foreground')}>
          {why}
        </p>
      )}
      {a.gave_up && (
        <p className="mt-2 text-sm text-destructive">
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
        <label className={cn(group, 'mt-3.5 flex cursor-pointer items-center gap-3 px-3.5 py-3')}>
          <span className="flex-1">
            <span className="block text-[14.5px] font-semibold">Auto start every trading day</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              09:05 · restarts after a crash, never after you stop it
            </span>
          </span>
          <Switch checked={a.auto} disabled={auto.isPending} onCheckedChange={(on) => auto.mutate(on)} />
        </label>
      )}
      <div className="mt-3.5 grid grid-cols-2 gap-2.5">
        {a.status === 'running' && (
          <>
            <button
              type="button"
              className={btn}
              disabled={pause.isPending || a.live?.halted}
              onClick={() => pause.mutate(!a.pausing)}
            >
              {a.pausing ? <PlayIcon className="size-4" /> : <PauseIcon className="size-4" />}{' '}
              {a.pausing ? 'Allow new' : 'Pause new'}
            </button>
            <button
              type="button"
              className={cn(btn, danger)}
              disabled={stop.isPending}
              onClick={() => setConfirm(true)}
            >
              <SquareIcon className="size-4" /> Close &amp; stop
            </button>
          </>
        )}
        {a.status === 'preparing' && (
          <button type="button" className={cn(btn, 'col-span-2')} onClick={() => stop.mutate(undefined)}>
            Cancel
          </button>
        )}
        {!awake && a.status !== 'done' && !editing && a.settings && !s.closed && (
          <button
            type="button"
            className={cn(btn, 'border-transparent bg-accent text-accent-foreground')}
            disabled={start.isPending}
            onClick={() => start.mutate(undefined)}
          >
            {start.isPending ? <Spinner className="size-4" /> : <PlayIcon className="size-4" />}{' '}
            {a.status === 'crashed' ? 'Start again' : 'Start'}
          </button>
        )}
        {!awake && a.status !== 'done' && !editing && (
          <button
            type="button"
            className={cn(btn, !(a.settings && !s.closed) && 'col-span-2')}
            onClick={() => setEditing(true)}
          >
            {a.settings ? 'Change settings' : 'Set up'}
          </button>
        )}
      </div>
      {editing && (
        <div className="mt-3">
          <Setup algo={a} closed={s.closed} onClose={() => setEditing(false)} />
        </div>
      )}
      {a.log.length > 0 && (
        <>
          <Sec title="Log" aside="last lines" />
          <div
            className={cn(
              group,
              'px-3.5 py-3 font-mono text-[11.5px] leading-relaxed break-words text-muted-foreground',
            )}
          >
            {a.log.slice(-8).map((l, i) => (
              <div key={i}>{l}</div>
            ))}
          </div>
        </>
      )}
      <Sheet open={confirm} onClose={() => setConfirm(false)} label={`Stop ${a.strategy}`}>
        <Confirm
          title={`Stop ${a.strategy} for today?`}
          text={`${a.live?.positions.length ? `Closes ${a.live.positions.map((p) => p[0]).join(', ')} at the latest price. ` : ''}It can't start again until the next trading day.`}
          yes="Close and stop"
          onNo={() => setConfirm(false)}
          onYes={() => {
            setConfirm(false)
            stop.mutate(undefined)
          }}
        />
      </Sheet>
    </div>
  )
}

// ---- Positions ------------------------------------------------------------------------------------------
const SWATCH = [
  'var(--accent)',
  'oklch(0.68 0.15 250)',
  'var(--warning)',
  'var(--success)',
  'oklch(0.7 0.14 330)',
]
function Positions({ s, onPos }: { s: AlgosState; onPos: (p: string) => void }) {
  const h = holdingsOf(s.algos)
  if (!h.rows.length)
    return (
      <Empty>
        Nothing held right now. Stocks an algo buys show here; tap one for its chart, stop and target.
      </Empty>
    )
  return (
    <>
      <div className="m-hero rounded-3xl border border-accent/25 px-4.5 pt-4.5 pb-4">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Open P&amp;L</span>
          <span>{h.rows.length} stocks</span>
        </div>
        <div
          className={cn('mt-1 text-[40px] leading-none font-bold tracking-tighter tabular-nums', tone(h.pnl))}
        >
          {money(h.pnl)}
        </div>
        <div className="mt-1.5 text-xs text-muted-foreground tabular-nums">
          {money(h.inUse, false)} in use
        </div>
        <div className="mt-3.5 flex h-2 gap-0.5 overflow-hidden rounded-full">
          {h.rows.map((r, i) => (
            <i
              key={`${r.algo}${r.sym}`}
              className="block h-full rounded-full"
              style={{ flex: Math.abs(r.qty * r.avg), background: SWATCH[i % SWATCH.length] }}
            />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-3 text-[11.5px] text-muted-foreground tabular-nums">
          {h.rows.map((r, i) => (
            <span key={`${r.algo}${r.sym}`} className="flex items-center gap-1.5">
              <i className="size-1.75 rounded-[2px]" style={{ background: SWATCH[i % SWATCH.length] }} />
              {r.sym} {Math.round((Math.abs(r.qty * r.avg) / h.inUse) * 100)}%
            </span>
          ))}
        </div>
      </div>
      <div>
        <Sec title="Holding" aside="tap for its chart" />
        <div className={group}>
          {h.rows.map((r, i) => (
            <button
              key={`${r.algo}${r.sym}`}
              type="button"
              onClick={() => onPos(`${r.algo}:${r.sym}`)}
              className={cn(row, i > 0 && sep)}
            >
              <span
                className="grid size-9.5 shrink-0 place-items-center rounded-xl text-[11px] font-extrabold text-white"
                style={{ background: SWATCH[i % SWATCH.length] }}
              >
                {r.sym.slice(0, 3)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[14.5px] font-semibold">{r.sym}</div>
                <div className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">
                  {r.qty > 0 ? '' : 'Short '}
                  {Math.abs(r.qty)} @ {price(r.avg)} · {r.algo}
                  {r.stop || r.target ? ' · levels set' : ''}
                </div>
              </div>
              <div className="text-right tabular-nums">
                <b className={cn('block text-[14.5px] font-semibold', tone(r.pnl))}>{money(r.pnl)}</b>
                <span className={cn('text-[11.5px]', tone(r.pnl))}>
                  {pct(r.pnl, Math.abs(r.qty * r.avg))}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

const INTERVALS = ['1m', '5m', '15m', '1H'] as const
function PositionSheet({ h }: { h: Holding }) {
  const queryClient = useQueryClient()
  const [iv, setIv] = useState<(typeof INTERVALS)[number]>('5m')
  const [lv, setLv] = useState({ stop: h.stop, target: h.target })
  const [typed, setTyped] = useState({ stop: h.stop?.toString() ?? '', target: h.target?.toString() ?? '' })
  const bars = useQuery({
    queryKey: ['algo-bars', h.sym, iv],
    queryFn: () => getAlgoBars(h.sym, iv),
    refetchInterval: 30_000,
  })
  // a level saved elsewhere (or by the engine) shows up here unless you are changing it
  const saved = { stop: h.stop, target: h.target }
  const dirty = lv.stop !== saved.stop || lv.target !== saved.target
  useEffect(() => {
    if (!dirty) setTyped({ stop: h.stop?.toString() ?? '', target: h.target?.toString() ?? '' })
  }, [h.stop, h.target, dirty])
  const save = useMutation({
    mutationFn: () => setAlgoLevels(h.algo, h.sym, lv.stop, lv.target),
    onSuccess: (st) => {
      queryClient.setQueryData(['algos'], st)
      toast.success(`${h.sym}: levels saved`)
    },
    onError: (e) => toast.error(e.message),
  })
  const set = (k: 'stop' | 'target', v: number | null) => {
    setLv((x) => ({ ...x, [k]: v }))
    setTyped((x) => ({ ...x, [k]: v == null ? '' : String(v) }))
  }
  const rr = riskReward(h, lv.stop, lv.target)
  const start = (k: 'stop' | 'target') => {
    // a line to drag: 1.5% / 2% from the buy, on the right side of the price now
    const v = Math.round(h.avg * (1 + (k === 'stop' ? -0.015 : 0.02) * Math.sign(h.qty)) * 2) / 2
    set(
      k,
      levelOk(k, v, h)
        ? v
        : Math.round(h.last * (1 + (k === 'stop' ? -0.005 : 0.005) * Math.sign(h.qty)) * 2) / 2,
    )
  }
  return (
    <div>
      <div className="flex items-center gap-3">
        <span className="grid size-11.5 shrink-0 place-items-center rounded-[15px] bg-accent text-[12px] font-extrabold text-accent-foreground">
          {h.sym.slice(0, 3)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[19px] font-bold tracking-tight">{h.sym}</div>
          <div className="mt-0.5 text-[12.5px] text-muted-foreground">
            {h.qty > 0 ? 'Long' : 'Short'} {Math.abs(h.qty)} · {h.algo}
            {h.since ? ` · since ${clock(h.since)}` : ''}
          </div>
        </div>
        <div className="text-right tabular-nums">
          <div className="text-xl font-bold">{price(h.last)}</div>
          <div className={cn('text-[12.5px] font-semibold', tone(h.pnl))}>
            {money(h.pnl)} · {pct(h.pnl, Math.abs(h.qty * h.avg))}
          </div>
        </div>
      </div>
      <div className="mt-3 flex gap-1 rounded-[13px] border border-border bg-background p-[3px]">
        {INTERVALS.map((x) => (
          <button
            key={x}
            type="button"
            onClick={() => setIv(x)}
            className={cn(
              'h-8 flex-1 rounded-[10px] text-[12.5px] font-semibold',
              iv === x ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
            )}
          >
            {x}
          </button>
        ))}
      </div>
      {bars.isPending ? (
        <div className="grid h-52 place-items-center">
          <Spinner className="size-5" />
        </div>
      ) : (
        <LevelChart bars={bars.data?.bars ?? []} h={h} stop={lv.stop} target={lv.target} onChange={set} />
      )}
      <p className="mt-1 text-center text-[11.5px] text-muted-foreground">
        Drag the green or red line, or type a price.
      </p>
      <div className="mt-2.5 grid grid-cols-2 gap-2.5">
        {(['stop', 'target'] as const).map((k) => {
          const v = parseFloat(typed[k]),
            bad = typed[k] !== '' && !levelOk(k, v, h)
          return lv[k] == null && typed[k] === '' ? (
            <button
              key={k}
              type="button"
              className={cn(btn, k === 'stop' ? 'text-destructive' : 'text-success')}
              onClick={() => start(k)}
            >
              + {k === 'stop' ? 'Stop loss' : 'Target'}
            </button>
          ) : (
            <label
              key={k}
              className={cn(
                'block cursor-text rounded-[15px] border bg-card px-3 py-2.5',
                bad ? 'border-destructive/70' : 'border-border',
              )}
            >
              <span className="flex justify-between text-[11px] text-muted-foreground">
                {k === 'stop' ? 'Stop loss' : 'Target'}
                <button
                  type="button"
                  className="text-muted-foreground underline-offset-2 hover:underline"
                  onClick={() => set(k, null)}
                >
                  clear
                </button>
              </span>
              <input
                inputMode="decimal"
                value={typed[k]}
                onChange={(e) => {
                  const t = e.target.value
                  setTyped((x) => ({ ...x, [k]: t }))
                  const n = parseFloat(t)
                  if (levelOk(k, n, h)) setLv((x) => ({ ...x, [k]: n }))
                }}
                className="w-full bg-transparent pt-0.5 text-lg font-semibold tabular-nums outline-none"
                aria-label={k}
              />
              <span
                className={cn(
                  'text-[11.5px] font-semibold',
                  k === 'stop' ? 'text-destructive' : 'text-success',
                )}
              >
                {bad
                  ? k === 'stop'
                    ? `must be ${h.qty > 0 ? 'below' : 'above'} ${price(h.last)}`
                    : `must be ${h.qty > 0 ? 'above' : 'below'} ${price(h.last)}`
                  : lv[k] != null
                    ? pct(lv[k] - h.avg, h.avg)
                    : ''}
              </span>
            </label>
          )
        })}
      </div>
      {(rr.risk != null || rr.reward != null) && (
        <p className="mt-3 text-center text-xs text-muted-foreground tabular-nums">
          {rr.risk != null && `${money(rr.risk, false)} risk`}
          {rr.risk != null && rr.reward != null && ' · '}
          {rr.reward != null && `${money(rr.reward, false)} reward`}
          {rr.r != null && ` · ${rr.r.toFixed(1)}R`}
        </p>
      )}
      <div className="mt-3.5 grid grid-cols-2 gap-2.5">
        <button type="button" className={btn} disabled={!dirty} onClick={() => setLv(saved)}>
          Reset
        </button>
        <button
          type="button"
          className={cn(btn, 'border-transparent bg-accent text-accent-foreground')}
          disabled={!dirty || save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending && <Spinner className="size-4" />} Save levels
        </button>
      </div>
      <p className="mt-3 text-center text-[11.5px] leading-relaxed text-muted-foreground">
        The algo closes {h.sym} when the price reaches a saved level (pretend money). Its own rules still
        apply, and everything closes at 15:15.
      </p>
    </div>
  )
}

// ---- Trades ---------------------------------------------------------------------------------------------
const RANGES = [
  ['today', 'Today', 0],
  ['yesterday', 'Yesterday', 1],
  ['week', 'Week', 7],
] as const
function Trades({ s }: { s: AlgosState }) {
  const [range, setRange] = useState<(typeof RANGES)[number][0]>('today')
  const [only, setOnly] = useState<string | null>(null)
  const days = RANGES.find((r) => r[0] === range)![2]
  const past = useQuery({
    queryKey: ['algo-history', 7],
    queryFn: () => getAlgoHistory(7),
    enabled: days > 0,
  })
  const today = tradesOf(s.algos, only).rows.map((r) => ({ ...r, day: '' }))
  const yday = past.data?.trades.reduce((d, t) => (t.day > d ? t.day : d), '') ?? ''
  const rows =
    days === 0
      ? today
      : (past.data?.trades ?? []).filter((t) => (!only || t.algo === only) && (days === 7 || t.day === yday))
  const pnl = rows.reduce((t, r) => t + r.pnl, 0),
    wins = rows.filter((r) => r.pnl > 0).length
  const names = [
    ...new Set([
      ...s.algos.filter((a) => a.live?.trades.length).map((a) => a.strategy),
      ...(past.data?.trades.map((t) => t.algo) ?? []),
    ]),
  ]
  return (
    <>
      <div>
        <div className="flex gap-0.5 rounded-[13px] border border-border bg-background p-[3px]">
          {RANGES.map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => setRange(k)}
              className={cn(
                'h-8 flex-1 rounded-[10px] text-[12.5px] font-semibold',
                range === k ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
              )}
            >
              {l}
            </button>
          ))}
        </div>
        {names.length > 1 && (
          <div className="mt-2.5 flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
            {[null, ...names].map((n) => (
              <button
                key={n ?? 'all'}
                type="button"
                aria-pressed={only === n}
                onClick={() => setOnly(n)}
                className={cn(
                  'm-press shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold',
                  only === n
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border bg-card text-muted-foreground',
                )}
              >
                {n ?? 'All algos'}
              </button>
            ))}
          </div>
        )}
      </div>
      {days > 0 && past.isPending ? (
        <Spinner className="mt-4 size-5" />
      ) : !rows.length ? (
        <div className="mt-3.5">
          <Empty>
            {days
              ? 'No finished trades in those days.'
              : "No finished trades today. A trade shows here once it's closed, with what it made or lost."}
          </Empty>
        </div>
      ) : (
        <>
          <div className="m-hero mt-3.5 rounded-3xl border border-accent/25 px-4.5 pt-4.5 pb-4">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>
                Made{' '}
                {range === 'today' ? 'today' : range === 'yesterday' ? `on ${yday}` : 'in the last 7 days'}
              </span>
              <span>{rows.length} trades</span>
            </div>
            <div
              className={cn(
                'mt-1 text-[40px] leading-none font-bold tracking-tighter tabular-nums',
                tone(pnl),
              )}
            >
              {money(pnl)}
            </div>
            <Stats>
              <Stat k="Won" v={wins} />
              <Stat k="Lost" v={rows.length - wins} />
              <Stat k="Avg" v={money(pnl / rows.length)} className={tone(pnl)} />
            </Stats>
          </div>
          <div>
            <Sec title="Finished" aside="newest first" />
            <div className={group}>
              {rows.map((r, i) => (
                <div
                  key={`${r.algo}${r.sym}${r.out}${r.day}`}
                  className={cn(row, 'cursor-default', i > 0 && sep)}
                >
                  <span
                    className={cn(
                      'grid size-9.5 shrink-0 place-items-center rounded-xl text-sm',
                      r.pnl > 0 ? 'bg-success/12 text-success' : 'bg-destructive/12 text-destructive',
                    )}
                  >
                    {r.pnl > 0 ? '▲' : '▼'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14.5px] font-semibold">{r.sym}</div>
                    <div className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">
                      {price(r.pin)} → {price(r.pout)} · {r.day ? `${r.day.slice(5)} ` : ''}
                      {r.at ? `${clock(r.at)}–` : 'until '}
                      {clock(r.out)}
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <b className={cn('block text-[14.5px] font-semibold', tone(r.pnl))}>{money(r.pnl)}</b>
                    <span className="text-[11.5px] text-muted-foreground">{r.algo}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </>
  )
}

// ---- Next -----------------------------------------------------------------------------------------------
function Next({ s, onPos }: { s: AlgosState; onPos: (p: string) => void }) {
  const items = scheduleOf(
    s.now,
    s.algos.some((a) => a.auto),
    s.closed,
  )
  const h = holdingsOf(s.algos)
  const nowAt = items.findIndex((x) => x.next)
  return (
    <>
      {s.closed && (
        <p className="mb-3 text-sm text-muted-foreground">{s.closed}. This is the plan for a trading day.</p>
      )}
      <ol className={cn(group, 'px-3.5 py-1.5')}>
        {items.map((x, i) => (
          <TimelineItem
            key={x.time}
            time={x.time}
            kind={x.next ? 'now' : x.past ? 'past' : 'sys'}
            first={i === 0}
            last={i === items.length - 1 && nowAt !== -1}
            text={<>{x.what}</>}
          />
        ))}
      </ol>
      <div>
        <Sec title="Open trades' exits" aside="tap to set" />
        {h.rows.length ? (
          <div className={group}>
            {h.rows.map((r, i) => {
              const span = r.stop && r.target ? r.target - r.stop : 0
              return (
                <button
                  key={`${r.algo}${r.sym}`}
                  type="button"
                  onClick={() => onPos(`${r.algo}:${r.sym}`)}
                  className={cn(row, 'block', i > 0 && 'border-t border-border')}
                >
                  <div className="flex justify-between text-[14.5px] font-semibold">
                    {r.sym} <span className="text-[13px] tabular-nums">{price(r.last)}</span>
                  </div>
                  {span ? (
                    <>
                      <div className="relative mt-2.5 h-1.5 rounded-full bg-[linear-gradient(90deg,color-mix(in_oklab,var(--destructive)_55%,transparent),color-mix(in_oklab,var(--foreground)_8%,transparent)_40%,color-mix(in_oklab,var(--foreground)_8%,transparent)_55%,color-mix(in_oklab,var(--success)_55%,transparent))]">
                        <i
                          className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-card bg-foreground"
                          style={{
                            left: `${Math.min(100, Math.max(0, ((r.last - r.stop!) / span) * 100))}%`,
                          }}
                        />
                      </div>
                      <div className="mt-1.5 flex justify-between text-[11px] tabular-nums">
                        <span className="text-destructive">stop {price(r.stop)}</span>
                        <span className="text-success">target {price(r.target)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="mt-1 text-xs text-muted-foreground">
                      {r.stop
                        ? `Stop ${price(r.stop)}`
                        : r.target
                          ? `Target ${price(r.target)}`
                          : 'No stop or target set from the phone'}{' '}
                      · its algo's own rules, and 15:15 at the latest
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        ) : (
          <Empty>None open. Anything bought today is closed by 15:15 at the latest.</Empty>
        )}
      </div>
    </>
  )
}

function TimelineItem({
  time,
  kind,
  text,
  first,
  last,
}: {
  time: string
  kind: 'buy' | 'sell' | 'sys' | 'now' | 'past'
  text: ReactNode
  first?: boolean
  last?: boolean
}) {
  const ring = {
    buy: 'border-success',
    sell: 'border-accent',
    sys: 'border-warning',
    now: 'border-accent bg-accent shadow-[0_0_0_5px_color-mix(in_oklab,var(--accent)_18%,transparent)]',
    past: 'border-muted-foreground',
  }[kind]
  return (
    <li
      className={cn(
        'grid grid-cols-[44px_18px_1fr] gap-2 py-2.5 text-[13.5px] leading-snug',
        kind === 'past' && 'text-muted-foreground',
      )}
    >
      <span
        className={cn('pt-px text-xs tabular-nums', kind === 'now' ? 'text-accent' : 'text-muted-foreground')}
      >
        {time}
      </span>
      <span className="relative flex justify-center">
        <span
          className={cn(
            'absolute w-0.5 bg-border',
            first ? 'top-2' : '-top-2.5',
            last ? 'bottom-[calc(100%-8px)]' : '-bottom-2.5',
          )}
        />
        <i className={cn('relative mt-[3px] size-3 rounded-full border-2 bg-card', ring)} />
      </span>
      <span>{text}</span>
    </li>
  )
}

// ---- Activity -------------------------------------------------------------------------------------------
function Activity({ s }: { s: AlgosState }) {
  const list = activityOf(s.algos, s.actions)
  if (!list.length)
    return (
      <Empty>
        Nothing has happened yet today. Every buy and sell, and everything you do from here, shows up newest
        first.
      </Empty>
    )
  return (
    <ol className={cn(group, 'px-3.5 py-1.5')}>
      {list.map((x, i) => (
        <TimelineItem
          key={`${x.t}-${i}`}
          time={clock(x.t)}
          kind={x.kind}
          first={i === 0}
          last={i === list.length - 1}
          text={
            <>
              {x.text}
              {x.pnl != null && (
                <b className={cn('ml-1 font-semibold tabular-nums', tone(x.pnl))}>{money(x.pnl)}</b>
              )}
            </>
          }
        />
      ))}
    </ol>
  )
}

// ---- More -----------------------------------------------------------------------------------------------
const FULL = [
  ['/live', 'Live Trading'],
  ['/paper', 'Paper Trading'],
  ['/engine', 'Algo engine reports'],
  ['/', 'Open full Stoklore'],
] as const
function More({ s }: { s: AlgosState }) {
  const dhan = login(s)
  const awake = s.algos.some((a) => AWAKE.includes(a.status))
  const [ask, setAsk] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const sleep = useMutation({
    mutationFn: sleepLaptop,
    onSuccess: () => toast.success('The laptop is going to sleep'),
    onError: (e) => toast.error(e.message),
  })
  const item = (icon: ReactNode, tint: string, title: string, sub: string, i: number) => (
    <>
      <span className={cn('grid size-9.5 shrink-0 place-items-center rounded-xl [&_svg]:size-4.5', tint)}>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[14.5px] font-semibold">{title}</div>
        <div className="mt-0.5 truncate text-xs text-muted-foreground">{sub}</div>
      </div>
      {i >= 0 && <ChevronRightIcon className="size-4 text-muted-foreground" />}
    </>
  )
  return (
    <>
      <div className={group}>
        <button type="button" onClick={() => setLoginOpen(true)} className={row}>
          {item(
            <KeyRoundIcon />,
            dhan.ok ? 'bg-success/12 text-success' : 'bg-warning/12 text-warning',
            'Dhan login',
            dhan.text,
            0,
          )}
        </button>
        <div className={cn(row, sep, 'cursor-default')}>
          {item(
            <SunIcon />,
            'bg-warning/12 text-warning',
            'Laptop wake-up',
            'Set on the laptop: sudo pmset repeat wakeorpoweron MTWRF 08:45:00',
            -1,
          )}
        </div>
        {s.battery && (
          <button
            type="button"
            disabled={awake || sleep.isPending}
            onClick={() => setAsk(true)}
            className={cn(row, sep, 'disabled:opacity-50')}
          >
            {item(
              <MoonIcon />,
              'bg-foreground/6 text-muted-foreground',
              'Put the laptop to sleep',
              awake ? 'Stop the algos first' : "You can't wake it from the phone",
              0,
            )}
          </button>
        )}
      </div>
      <div>
        <Sec title="Full Stoklore" />
        <div className={group}>
          {FULL.map(([to, label], i) => (
            <Link
              key={to}
              to={to}
              className={cn(
                row,
                i > 0 &&
                  'before:absolute before:top-0 before:right-0 before:left-3.5 before:h-px before:bg-border',
              )}
            >
              <span className="flex-1 text-[14.5px] font-semibold">{label}</span>
              <ExternalLinkIcon className="size-4 text-muted-foreground" />
            </Link>
          ))}
        </div>
      </div>
      <Sheet open={loginOpen} onClose={() => setLoginOpen(false)} label="Dhan login">
        <DhanLogin s={s} onDone={() => setLoginOpen(false)} />
      </Sheet>
      <Sheet open={ask} onClose={() => setAsk(false)} label="Put the laptop to sleep">
        <div className="text-center">
          <div className="text-[19px] font-bold tracking-tight">Put the laptop to sleep?</div>
          <p className="mx-1.5 mt-2 text-[13.5px] leading-relaxed text-muted-foreground">
            You can't wake it from this phone. It wakes when someone opens it, or at its own wake-up time.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <button type="button" className={btn} onClick={() => setAsk(false)}>
              Keep it on
            </button>
            <button
              type="button"
              className={cn(btn, 'border-transparent bg-accent text-accent-foreground')}
              onClick={() => {
                setAsk(false)
                sleep.mutate()
              }}
            >
              Put to sleep
            </button>
          </div>
        </div>
      </Sheet>
    </>
  )
}

/** Renew the Dhan login from the phone: what Settings › Broker saves (logins last 24 hours). */
function DhanLogin({ s, onDone }: { s: AlgosState; onDone: () => void }) {
  const queryClient = useQueryClient()
  const config = useQuery({ queryKey: ['brokerConfig'], queryFn: getBrokerConfig })
  const [clientId, setClientId] = useState('')
  const [token, setToken] = useState('')
  const dhan = login(s)
  const saved = !!config.data?.dhan?.has_credentials
  const save = useMutation({
    mutationFn: () => setDhanConfig(clientId.trim(), token.trim()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['brokerConfig'] })
      queryClient.invalidateQueries({ queryKey: ['algos'] })
      toast.success('Dhan login saved')
      onDone()
    },
    onError: (e) => toast.error(e.message),
  })
  const field =
    'mt-1 block h-12 w-full rounded-[14px] border border-border bg-background px-3.5 text-base outline-none focus:border-accent/60'
  return (
    <div>
      <div className="text-[19px] font-bold tracking-tight">Dhan login</div>
      <p className={cn('mt-1 text-[13px]', dhan.ok ? 'text-muted-foreground' : 'text-warning')}>
        {dhan.text}
      </p>
      <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
        A new access token lasts 24 hours. Make one in Dhan: Profile › DhanHQ Trading APIs, then paste it
        here. For the algos to run all day, make it after 15:30 the day before.
      </p>
      <label className="mt-4 block text-xs text-muted-foreground">
        Client ID
        <input
          className={field}
          inputMode="numeric"
          autoComplete="off"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          placeholder={saved ? 'saved - type it again to renew' : '1000000000'}
        />
      </label>
      <label className="mt-3 block text-xs text-muted-foreground">
        Access token
        <textarea
          className={cn(field, 'h-24 resize-none py-2.5 font-mono text-[13px]')}
          autoComplete="off"
          spellCheck={false}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="eyJhbGciOi…"
        />
      </label>
      <button
        type="button"
        className={cn(btn, 'mt-4 w-full border-transparent bg-accent text-accent-foreground')}
        disabled={!clientId.trim() || !token.trim() || save.isPending}
        onClick={() => save.mutate()}
      >
        {save.isPending && <Spinner className="size-4" />} Save login
      </button>
      <a
        href="https://web.dhan.co"
        target="_blank"
        rel="noreferrer"
        className="mt-3 flex items-center justify-center gap-1.5 text-sm text-accent"
      >
        Open Dhan <ExternalLinkIcon className="size-3.5" />
      </a>
    </div>
  )
}
