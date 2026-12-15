import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IconAlertTriangle,
  IconArrowLeft,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconPencil,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlus,
  IconSteeringWheel,
  IconTrash,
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
  EmptyState,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Stat,
  StatStrip,
  Tabs,
  TabsList,
  TabsTab,
  toast,
} from '@/design-system'
import { inr } from '@/lib/format'
import { PARAM_HELP, orderParams } from '@/lib/engineHelp'
import { cn } from '@/lib/utils'
import {
  createAutopilot,
  deleteAutopilot,
  getAutopilot,
  getAutopilotDays,
  getAutopilotDefaults,
  getAutopilotHistory,
  getAutopilotReview,
  getAutopilots,
  getEngineRun,
  getEngineStrategies,
  getWatchlistNames,
  pauseAutopilot,
  previewAutopilot,
  runAutopilot,
  updateAutopilot,
} from '@/services/api'
import type {
  Autopilot,
  AutopilotConfig,
  AutopilotDay,
  AutopilotMode,
  AutopilotNumbers,
  AutopilotPreview,
  AutopilotRegime,
  AutopilotStepName,
} from '@/services/api'

// Autopilot: a screener.in screen (or one of your watchlists) picks the day's stocks before the open, an engine strategy trades
// them (paper or live on the VM, or only as a backtest), and an evening summary says how it went.
// The work happens on the server's clock (app/services/autopilot.py); these pages show it and set
// it up. Layout follows design/web-autopilot/autopilot.html.

export type AutopilotTab = 'today' | 'days' | 'review' | 'config' | 'log'
export const AUTOPILOT_TABS: AutopilotTab[] = ['today', 'days', 'review', 'config', 'log']

const STEPS: { id: AutopilotStepName; label: string }[] = [
  { id: 'pick', label: 'Pick' },
  { id: 'check', label: 'Check' },
  { id: 'handover', label: 'Hand over' },
  { id: 'collect', label: 'Collect' },
  { id: 'backtest', label: 'Backtest' },
  { id: 'summary', label: 'Summary' },
]

const STEP_DOT = {
  ok: 'bg-up',
  running: 'bg-accent animate-pulse',
  skipped: 'bg-muted-foreground/40',
  failed: 'bg-down',
} as const

const MODE_BADGE: Record<AutopilotMode, { label: string; variant: 'secondary' | 'accent' | 'destructive' }> = {
  backtest: { label: 'Backtest only', variant: 'secondary' },
  paper: { label: 'Paper', variant: 'accent' },
  live: { label: 'Live', variant: 'destructive' },
}

const TREND = { up: 'trending up', down: 'trending down', flat: 'sideways' } as const
const VOL = { low: 'calm', normal: 'normal', high: 'nervous' } as const

const money = (v: number | null | undefined) =>
  v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${inr(Math.abs(Math.round(v)))}`
const tone = (v: number | null | undefined) => (v == null || v === 0 ? undefined : v > 0 ? 'up' : 'down')
const toneText = (v: number | null | undefined) => (v == null || v === 0 ? '' : v > 0 ? 'text-up' : 'text-down')
const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })
const timeLabel = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const result = (d: AutopilotDay | null | undefined): AutopilotNumbers | null => d?.paper ?? d?.backtest ?? null
const regimeText = (r: AutopilotRegime | null | undefined) => {
  if (!r || r.nifty_pct == null) return null
  const mood = [r.vol && VOL[r.vol], r.trend && TREND[r.trend]].filter(Boolean).join(', ')
  return `NIFTY ${r.nifty_pct >= 0 ? '+' : ''}${r.nifty_pct.toFixed(2)}%${r.vix != null ? `, VIX ${r.vix.toFixed(1)}` : ''}${mood ? ` (${mood})` : ''}`
}
const sourceLabel = (c: AutopilotConfig) =>
  c.source === 'watchlist' ? `Watchlist “${c.watchlist}”` : c.screen_url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') || 'screener.in screen'
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

function useInvalidate() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ['autopilot'] })
}

function StepDots({ day }: { day: AutopilotDay | null | undefined }) {
  return (
    <span className="flex gap-1" aria-label="Today's steps">
      {STEPS.map((s) => {
        const st = day?.steps?.[s.id]
        return (
          <i
            key={s.id}
            title={`${s.label}: ${st ? `${st.status}${st.note ? ` - ${st.note}` : ''}` : 'not yet'}`}
            className={cn('size-1.5 rounded-full', st ? STEP_DOT[st.status] : 'bg-border')}
          />
        )
      })}
    </span>
  )
}

function Spark({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2) return <div className={cn('h-11', className)} />
  let c = 0
  const pts = values.map((v) => (c += v))
  const lo = Math.min(0, ...pts)
  const hi = Math.max(0, ...pts)
  const W = 300
  const H = 44
  const xy = pts.map((v, i) => `${(i / (pts.length - 1)) * W},${H - ((v - lo) / (hi - lo || 1)) * (H - 4) - 2}`)
  const col = pts[pts.length - 1] >= 0 ? 'var(--up)' : 'var(--down)'
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={cn('h-11 w-full', className)} aria-hidden>
      <path d={`M0,${H} L${xy.join(' L')} L${W},${H} Z`} fill={`color-mix(in srgb, ${col} 14%, transparent)`} />
      <polyline points={xy.join(' ')} fill="none" stroke={col} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function ModeBadge({ ap }: { ap: Autopilot }) {
  if (ap.paused) return <Badge variant="warning" dot>Paused</Badge>
  const m = MODE_BADGE[ap.config.mode]
  return (
    <Badge variant={m.variant} dot>
      {m.label}
    </Badge>
  )
}

// --- list ----------------------------------------------------------------------------------------

export function AutopilotList() {
  const { data, isLoading } = useQuery({ queryKey: ['autopilot', 'list'], queryFn: getAutopilots, refetchInterval: 30_000 })
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h1 className="font-medium">Autopilot</h1>
        <span className="text-sm text-muted-foreground">A screen picks the stocks, a strategy trades them, you read the summary.</span>
        <Button className="ml-auto" render={<Link to="/autopilot/new" />}>
          <IconPlus /> New Autopilot
        </Button>
      </div>
      {isLoading ? (
        <Spinner />
      ) : !data?.length ? (
        <EmptyState
          icon={IconSteeringWheel}
          title="No Autopilot yet"
          bordered
          description="Paste a screener.in screen, pick a strategy and a risk limit. It starts as a daily backtest - nothing is sent anywhere until you switch it to paper."
        >
          <Button render={<Link to="/autopilot/new" />}>
            <IconPlus /> New Autopilot
          </Button>
        </EmptyState>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((ap) => (
            <Link
              key={ap.id}
              to="/autopilot/$autopilotId"
              params={{ autopilotId: String(ap.id) }}
              className="flex flex-col gap-2 rounded-md border border-border bg-card p-3 transition-[transform,border-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.99] [@media(hover:hover)]:hover:border-foreground/30"
            >
              <div className="flex items-center gap-2">
                <h4 className="truncate font-medium">{ap.config.name}</h4>
                <span className="ml-auto">
                  <ModeBadge ap={ap} />
                </span>
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {sourceLabel(ap.config)} · {ap.config.strategy} · {ap.config.interval}
              </div>
              <div className="flex items-end gap-2">
                <div>
                  <div className={cn('text-xl font-semibold tabular-nums', toneText(result(ap.last_day)?.net))}>
                    {money(result(ap.last_day)?.net)}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {ap.last_day ? dayLabel(ap.last_day.day) : 'no days yet'}
                  </div>
                </div>
                <div className="ml-auto text-right">
                  <StepDots day={ap.last_day} />
                  <div className="mt-1 text-xs text-muted-foreground">
                    {ap.paused ? ap.paused_reason : `next pick ${timeLabel(ap.next.pick)}`}
                  </div>
                </div>
              </div>
              <Spark values={ap.spark.map((s) => s.net ?? 0)} />
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

// --- setup -------------------------------------------------------------------------------------------

const SETUP_STEPS = ['Stocks', 'Strategy', 'Risk', 'Schedule'] as const

function NumField({
  label,
  value,
  onChange,
  hint,
  step,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  hint?: string
  step?: number
}) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Input type="number" step={step ?? 'any'} value={Number.isFinite(value) ? value : ''} onChange={(e) => onChange(Number(e.target.value))} />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  )
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-md border border-border p-0.5" role="radiogroup">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'h-7 flex-1 rounded px-2 text-xs transition-colors',
            value === v ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

function Picks({ kept, dropped, traded }: { kept: AutopilotPreview['kept']; dropped: AutopilotPreview['dropped']; traded?: Set<string> }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {kept.map((k) => (
        <span
          key={k.symbol}
          title={[k.name, k.turnover_cr != null ? `₹${k.turnover_cr.toFixed(1)} cr/day` : k.note].filter(Boolean).join(' · ')}
          className={cn(
            'rounded border px-1.5 py-0.5 text-xs tabular-nums',
            traded?.has(k.symbol) ? 'border-accent bg-accent-subtle text-accent' : 'border-border',
          )}
        >
          {k.symbol}
        </span>
      ))}
      {dropped.map((d) => (
        <span key={d.symbol} className="rounded border border-dashed border-border px-1.5 py-0.5 text-xs text-muted-foreground line-through decoration-muted-foreground/40">
          {d.symbol} <small className="no-underline">· {d.reason}</small>
        </span>
      ))}
    </div>
  )
}

export function AutopilotSetup({ autopilotId }: { autopilotId?: number }) {
  const navigate = useNavigate()
  const invalidate = useInvalidate()
  const defaults = useQuery({ queryKey: ['autopilot', 'defaults'], queryFn: getAutopilotDefaults })
  const existing = useQuery({
    queryKey: ['autopilot', autopilotId],
    queryFn: () => getAutopilot(autopilotId!),
    enabled: autopilotId != null,
  })
  const strategies = useQuery({ queryKey: ['engine', 'strategies'], queryFn: getEngineStrategies })
  const watchlists = useQuery({ queryKey: ['watchlist-names'], queryFn: getWatchlistNames })
  const [cfg, setCfg] = useState<AutopilotConfig | null>(null)
  const [step, setStep] = useState(0)
  const [confirm, setConfirm] = useState('')
  const [preview, setPreview] = useState<AutopilotPreview | null>(null)

  useEffect(() => {
    if (cfg) return
    if (autopilotId != null) {
      if (existing.data) setCfg(existing.data.config)
    } else if (defaults.data) setCfg(defaults.data.config)
  }, [cfg, autopilotId, existing.data, defaults.data])

  const strategy = strategies.data?.find((s) => s.name === cfg?.strategy)
  const tryIt = useMutation({
    mutationFn: () => previewAutopilot(cfg!),
    onSuccess: setPreview,
    onError: (e) => toast.error(errText(e)),
  })
  const save = useMutation({
    mutationFn: () => (autopilotId != null ? updateAutopilot(autopilotId, cfg!, confirm) : createAutopilot(cfg!)),
    onSuccess: (ap) => {
      invalidate()
      toast.success(autopilotId != null ? 'Saved' : 'Autopilot created')
      navigate({ to: '/autopilot/$autopilotId', params: { autopilotId: String(ap.id) } })
    },
    onError: (e) => toast.error(errText(e)),
  })

  if (!cfg) return <Spinner />
  const set = (patch: Partial<AutopilotConfig>) => {
    setCfg({ ...cfg, ...patch })
    if ('source' in patch || 'screen_url' in patch || 'watchlist' in patch) setPreview(null)
  }
  const fromList = cfg.source === 'watchlist'
  const canTry = fromList ? !!cfg.watchlist : !!cfg.screen_url
  const setU = (patch: Partial<AutopilotConfig['universe']>) => set({ universe: { ...cfg.universe, ...patch } })
  const setR = (patch: Partial<AutopilotConfig['risk']>) => set({ risk: { ...cfg.risk, ...patch } })
  const params = { ...(strategy?.params ?? {}), ...cfg.params }
  const goingLive = cfg.mode === 'live' && existing.data?.config.mode !== 'live'

  const panes = [
    <div key="screen" className="grid gap-3 sm:grid-cols-2">
      <Field className="sm:col-span-2">
        <FieldLabel>Stocks come from</FieldLabel>
        <Seg
          value={cfg.source}
          options={[
            ['screen', 'A screener.in screen'],
            ['watchlist', 'One of my watchlists'],
          ]}
          onChange={(source) => set({ source })}
        />
      </Field>
      {fromList ? (
        <Field className="sm:col-span-2">
          <FieldLabel>Watchlist</FieldLabel>
          <Select value={cfg.watchlist || null} onValueChange={(v) => v && set({ watchlist: String(v) })}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder={watchlists.isLoading ? 'Loading…' : 'Pick a watchlist'} />
            </SelectTrigger>
            <SelectContent>
              {(watchlists.data ?? []).map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>Read as it stands each trading morning - add or remove stocks any time and the next pick follows. NSE symbols only.</FieldDescription>
        </Field>
      ) : (
        <Field className="sm:col-span-2">
          <FieldLabel>screener.in screen URL</FieldLabel>
          <Input
            value={cfg.screen_url}
            placeholder="https://www.screener.in/screens/123456/my-screen/"
            onChange={(e) => set({ screen_url: e.target.value })}
          />
          <FieldDescription>Fetched once each trading morning with your screener.in login (Settings › Screener). NSE stocks only.</FieldDescription>
        </Field>
      )}
      <NumField label="Keep at most (stocks)" value={cfg.universe.max} step={1} onChange={(max) => setU({ max })} />
      <Field>
        <FieldLabel>When {fromList ? 'the list has' : 'the screen gives'} more</FieldLabel>
        <Seg
          value={cfg.universe.rank}
          options={[
            ['screen', fromList ? "The list's order" : "Screen's own order"],
            ['turnover', 'Highest turnover'],
          ]}
          onChange={(rank) => setU({ rank })}
        />
      </Field>
      <NumField
        label="Minimum average daily turnover (₹ cr)"
        value={cfg.universe.min_turnover_cr}
        onChange={(min_turnover_cr) => setU({ min_turnover_cr })}
        hint="Averaged over the last 20 sessions of NSE's bhavcopy."
      />
      <div className="grid grid-cols-2 gap-2">
        <NumField label="Price from (₹)" value={cfg.universe.price_min} onChange={(price_min) => setU({ price_min })} />
        <NumField label="to (₹)" value={cfg.universe.price_max} onChange={(price_max) => setU({ price_max })} />
      </div>
      <Panel className="sm:col-span-2">
        <PanelHeader>
          <PanelTitle hint={preview ? `${preview.fetched} found · ${preview.kept.length} kept${preview.truncated ? ' · first pages only' : ''}` : 'if it picked right now'}>
            Today's result
          </PanelTitle>
          <span className="flex-1" />
          <Button size="sm" variant="outline" disabled={!canTry || tryIt.isPending} onClick={() => tryIt.mutate()}>
            {tryIt.isPending ? <Spinner /> : <IconPlayerPlay />} Try it
          </Button>
        </PanelHeader>
        <PanelBody>
          {preview ? <Picks kept={preview.kept} dropped={preview.dropped} /> : <p className="text-xs text-muted-foreground">Runs the {fromList ? 'watchlist' : 'screen'} through the filters without saving anything.</p>}
        </PanelBody>
      </Panel>
    </div>,

    <div key="strategy" className="grid gap-3 sm:grid-cols-2">
      <Field>
        <FieldLabel>Strategy (from the engine)</FieldLabel>
        <Select value={cfg.strategy} onValueChange={(v) => v && set({ strategy: String(v), params: {} })}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(strategies.data ?? [{ name: cfg.strategy, params: {} }]).map((s) => (
              <SelectItem key={s.name} value={s.name}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field>
        <FieldLabel>Bars</FieldLabel>
        <Seg
          value={cfg.interval}
          options={[
            ['1m', '1m'],
            ['5m', '5m'],
            ['15m', '15m'],
            ['1H', '1H'],
          ]}
          onChange={(interval) => set({ interval })}
        />
      </Field>
      {orderParams(cfg.strategy, Object.keys(params))
        .filter((k) => k !== 'max_open')
        .map((k) => (
          <NumField
            key={k}
            label={PARAM_HELP[cfg.strategy]?.[k]?.title ?? k}
            hint={PARAM_HELP[cfg.strategy]?.[k]?.what}
            value={params[k]}
            onChange={(v) => set({ params: { ...cfg.params, [k]: v } })}
          />
        ))}
      <NumField label="Costs (bps per side)" value={cfg.cost_bps} onChange={(cost_bps) => set({ cost_bps })} />
    </div>,

    <div key="risk" className="grid gap-3 sm:grid-cols-2">
      <NumField label="Capital (₹)" value={cfg.risk.capital} onChange={(capital) => setR({ capital })} />
      <NumField label="Max positions at once" value={cfg.risk.max_positions} step={1} onChange={(max_positions) => setR({ max_positions })} />
      <NumField
        label="Stop trading for the day at a loss of (₹)"
        value={cfg.risk.max_loss_day}
        onChange={(max_loss_day) => setR({ max_loss_day })}
        hint="The engine's MAX_LOSS: it flattens and halts for the day."
      />
      <NumField label="Max shares per order" value={cfg.risk.max_qty} step={1} onChange={(max_qty) => setR({ max_qty })} />
      <NumField
        label="Auto-pause at drawdown (₹)"
        value={cfg.risk.auto_pause_dd}
        onChange={(auto_pause_dd) => setR({ auto_pause_dd })}
        hint="Paper/live only. Pauses it and clears the VM's list. 0 = off."
      />
      <Field>
        <FieldLabel>Mode</FieldLabel>
        <Seg
          value={cfg.mode}
          options={[
            ['backtest', 'Backtest only'],
            ['paper', 'Paper'],
            ...(autopilotId != null ? ([['live', 'Live']] as [AutopilotMode, string][]) : []),
          ]}
          onChange={(mode) => set({ mode })}
        />
        <FieldDescription>
          {cfg.mode === 'backtest'
            ? 'Every evening it backtests the day’s picks. Nothing goes to the VM.'
            : cfg.mode === 'paper'
              ? 'Each morning the list goes to the engine on the VM (Settings › Algo engine), which paper trades it.'
              : 'Real orders through Dhan.'}
        </FieldDescription>
      </Field>
      {goingLive && (
        <Panel className="sm:col-span-2">
          <PanelHeader>
            <PanelTitle>Before live is allowed</PanelTitle>
          </PanelHeader>
          <PanelBody className="space-y-2 text-sm">
            <p>
              It needs {defaults.data?.live_after_days ?? 20} paper days first. Dhan also needs this server's static IP
              registered - an order from any other IP is rejected.
            </p>
            <Field>
              <FieldLabel>Type {defaults.data?.live_confirm ?? 'GO LIVE'} to confirm real orders</FieldLabel>
              <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </Field>
          </PanelBody>
        </Panel>
      )}
    </div>,

    <div key="schedule" className="grid gap-3 sm:grid-cols-2">
      <Field className="sm:col-span-2">
        <FieldLabel>Name</FieldLabel>
        <Input value={cfg.name} placeholder="Quality momentum · 5m" onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field>
        <FieldLabel>Pick stocks at (IST)</FieldLabel>
        <Input type="time" value={cfg.schedule.pick} onChange={(e) => set({ schedule: { ...cfg.schedule, pick: e.target.value } })} />
        <FieldDescription>Before 09:00 so the list reaches the engine before it starts at 09:05.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel>Daily summary at (IST)</FieldLabel>
        <Input type="time" value={cfg.schedule.summary} onChange={(e) => set({ schedule: { ...cfg.schedule, summary: e.target.value } })} />
        <FieldDescription>After 15:35, once the day's bars are in.</FieldDescription>
      </Field>
      <Field className="sm:col-span-2">
        <FieldLabel>Telegram</FieldLabel>
        <Seg
          value={cfg.notify.telegram}
          options={[
            ['summary', 'Every summary'],
            ['failures', 'Only when something failed'],
            ['off', 'Off'],
          ]}
          onChange={(telegram) => set({ notify: { telegram } })}
        />
      </Field>
      <Panel className="sm:col-span-2">
        <PanelHeader>
          <PanelTitle>Dry run</PanelTitle>
        </PanelHeader>
        <PanelBody className="text-sm">
          Every NSE trading day at {cfg.schedule.pick} it keeps up to <b>{cfg.universe.max} stocks</b> from{' '}
          {fromList ? `the “${cfg.watchlist}” watchlist` : 'the screen'}, trades
          them on {cfg.interval} bars with <b>{cfg.strategy}</b> - at most {cfg.risk.max_positions} positions, stopping at a
          loss of {inr(cfg.risk.max_loss_day)} - in <b>{MODE_BADGE[cfg.mode].label.toLowerCase()}</b>, and sums the day up at{' '}
          {cfg.schedule.summary}.
        </PanelBody>
      </Panel>
    </div>,
  ]

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon-sm" aria-label="Back" onClick={() => history.back()}>
          <IconArrowLeft />
        </Button>
        <h1 className="font-medium">{autopilotId != null ? `Edit ${existing.data?.config.name ?? ''}` : 'New Autopilot'}</h1>
      </div>
      <ol className="flex gap-1">
        {SETUP_STEPS.map((name, i) => (
          <li key={name} className="flex-1">
            <button
              type="button"
              onClick={() => setStep(i)}
              aria-current={i === step ? 'step' : undefined}
              className={cn(
                'flex w-full items-center gap-2 border-b-2 px-1 py-2 text-left text-sm',
                i === step ? 'border-foreground font-medium' : 'border-border text-muted-foreground',
              )}
            >
              <span className={cn('grid size-5 place-items-center rounded-full text-2xs', i < step ? 'bg-up text-up-foreground' : 'bg-muted')}>
                {i < step ? <IconCheck className="size-3" /> : i + 1}
              </span>
              {name}
            </button>
          </li>
        ))}
      </ol>
      <Panel>
        <PanelBody className="p-4">{panes[step]}</PanelBody>
      </Panel>
      <div className="flex justify-end gap-2">
        {step > 0 && (
          <Button variant="outline" onClick={() => setStep(step - 1)}>
            Back
          </Button>
        )}
        {step < SETUP_STEPS.length - 1 ? (
          <Button onClick={() => setStep(step + 1)}>Next</Button>
        ) : (
          <Button disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending && <Spinner />} {autopilotId != null ? 'Save' : 'Create'}
          </Button>
        )}
      </div>
    </div>
  )
}

// --- detail ------------------------------------------------------------------------------------------

export function AutopilotDetail({ autopilotId, tab, day }: { autopilotId: number; tab: AutopilotTab; day?: string }) {
  const navigate = useNavigate()
  const invalidate = useInvalidate()
  const ap = useQuery({ queryKey: ['autopilot', autopilotId], queryFn: () => getAutopilot(autopilotId), refetchInterval: 15_000 })
  const days = useQuery({ queryKey: ['autopilot', autopilotId, 'days'], queryFn: () => getAutopilotDays(autopilotId), refetchInterval: 15_000 })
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
    mutationFn: (half: 'morning' | 'evening') => runAutopilot(autopilotId, half, day),
    onSuccess: (r) => {
      toast.success(`The ${r.started} for ${dayLabel(r.day)} is running`)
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

  if (!ap.data) return ap.error ? <p className="text-sm text-down">{errText(ap.error)}</p> : <Spinner />
  const a = ap.data
  const setTab = (t: string) => navigate({ to: '/autopilot/$autopilotId', params: { autopilotId: String(autopilotId) }, search: { tab: t as AutopilotTab, day } })
  const openDay = (d: string) => navigate({ to: '/autopilot/$autopilotId', params: { autopilotId: String(autopilotId) }, search: { tab: 'today', day: d } })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/autopilot" className="text-sm text-muted-foreground [@media(hover:hover)]:hover:text-foreground">
          Autopilot
        </Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="font-medium">{a.config.name}</h1>
        <ModeBadge ap={a} />
        {a.running.length > 0 && (
          <Badge variant="accent">
            <Spinner className="size-3" /> {a.running.join(' + ')} running
          </Badge>
        )}
        <span className="ml-auto flex gap-1.5">
          <Button size="sm" variant="outline" disabled={run.isPending || a.running.includes('morning')} onClick={() => run.mutate('morning')}>
            <IconPlayerPlay /> Pick now
          </Button>
          <Button size="sm" variant="outline" disabled={run.isPending || a.running.includes('evening')} onClick={() => run.mutate('evening')}>
            <IconPlayerPlay /> Sum up now
          </Button>
          <Button size="sm" variant="outline" disabled={pause.isPending} onClick={() => pause.mutate(!a.paused)}>
            {a.paused ? <IconPlayerPlay /> : <IconPlayerPause />} {a.paused ? 'Resume' : 'Pause'}
          </Button>
          <Button size="sm" variant="outline" render={<Link to="/autopilot/$autopilotId/edit" params={{ autopilotId: String(autopilotId) }} />}>
            <IconPencil /> Edit
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="Delete" onClick={() => setDeleting(true)}>
            <IconTrash />
          </Button>
        </span>
      </div>
      {a.paused && a.paused_reason && (
        <p className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning-subtle px-3 py-2 text-sm">
          <IconAlertTriangle className="size-4 text-warning" /> Paused: {a.paused_reason}. The clock skips it until you resume.
        </p>
      )}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          {AUTOPILOT_TABS.map((t) => (
            <TabsTab key={t} value={t}>
              {t[0].toUpperCase() + t.slice(1)}
            </TabsTab>
          ))}
        </TabsList>
      </Tabs>
      {tab === 'today' && <TodayTab ap={a} days={days.data ?? []} day={day} onDay={openDay} />}
      {tab === 'days' && <DaysTab days={days.data ?? []} onDay={openDay} />}
      {tab === 'review' && <ReviewTab autopilotId={autopilotId} />}
      {tab === 'config' && <ConfigTab ap={a} />}
      {tab === 'log' && <LogTab days={days.data ?? []} />}

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{a.config.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Its {days.data?.length ?? 0} recorded days and config history go with it. Backtest runs stay on the Engine page.
              This can't be undone.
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

function TodayTab({ ap, days, day, onDay }: { ap: Autopilot; days: AutopilotDay[]; day?: string; onDay: (d: string) => void }) {
  const idx = Math.max(0, day ? days.findIndex((d) => d.day === day) : 0)
  const d = days[idx]
  const run = useQuery({
    queryKey: ['engine', 'run', d?.backtest_run],
    queryFn: () => getEngineRun(d!.backtest_run!),
    enabled: !!d?.backtest_run,
    retry: false,
  })

  // ← / → step through days (older / newer). No animation: it's a keyboard action.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'ArrowLeft' && days[idx + 1]) onDay(days[idx + 1].day)
      if (e.key === 'ArrowRight' && idx > 0) onDay(days[idx - 1].day)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [days, idx, onDay])

  if (!d)
    return (
      <EmptyState
        icon={IconSteeringWheel}
        title="No days yet"
        description={`The first pick is ${timeLabel(ap.next.pick)}. “Pick now” runs it straight away.`}
      />
    )
  const n = result(d)
  const source = d.paper ? (ap.config.mode === 'live' ? 'live' : 'paper') : 'backtest'
  const trades = run.data?.trades ?? []
  const traded = new Set(trades.map((t) => t[0]))
  const issues = STEPS.filter((s) => d.steps[s.id]?.status === 'failed')
  const regime = regimeText(d.regime)

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button size="icon-sm" variant="ghost" aria-label="Previous day" disabled={!days[idx + 1]} onClick={() => onDay(days[idx + 1].day)}>
          <IconChevronLeft />
        </Button>
        <span className="min-w-28 text-center text-sm font-medium">{idx === 0 ? `Latest · ${dayLabel(d.day)}` : dayLabel(d.day)}</span>
        <Button size="icon-sm" variant="ghost" aria-label="Next day" disabled={idx === 0} onClick={() => onDay(days[idx - 1].day)}>
          <IconChevronRight />
        </Button>
        <span className="text-xs text-muted-foreground">← → to move between days</span>
      </div>

      <Panel>
        <div className="flex flex-wrap items-end gap-6 p-4">
          <div>
            <div className={cn('text-3xl font-semibold tabular-nums', toneText(n?.net))}>{money(n?.net)}</div>
            <div className="mt-1 text-sm text-muted-foreground">
              {n ? (
                <>
                  <b className="text-foreground">
                    {n.trades} trades, {n.wins} won
                  </b>{' '}
                  ({source}).
                </>
              ) : (
                'No result yet.'
              )}{' '}
              {regime && `Market: ${regime}.`}
            </div>
          </div>
          {n && (
            <StatStrip className="ml-auto">
              <Stat label="Win rate" value={n.trades ? `${Math.round((n.wins / n.trades) * 100)}%` : '—'} />
              <Stat label="Profit factor" value={n.profit_factor != null && n.trades ? n.profit_factor.toFixed(2) : '—'} />
              <Stat label="Worst trade" value={money(n.worst)} tone={tone(n.worst)} />
              <Stat label="Costs" value={inr(Math.round(n.costs))} />
            </StatStrip>
          )}
        </div>
        <div className="grid grid-cols-3 border-t border-border sm:grid-cols-6">
          {STEPS.map((s) => {
            const st = d.steps[s.id]
            return (
              <div key={s.id} className="flex flex-col gap-0.5 border-border px-3 py-2 text-xs not-last:border-r">
                <span className="flex items-center gap-1.5 font-medium">
                  <i className={cn('size-1.5 rounded-full', st ? STEP_DOT[st.status] : 'bg-border')} />
                  {s.label}
                </span>
                <span className={cn('truncate', st?.status === 'failed' ? 'text-down' : 'text-muted-foreground')} title={st?.note ?? undefined}>
                  {st ? st.note || st.status : 'not yet'}
                </span>
              </div>
            )
          })}
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <Panel>
          <PanelHeader>
            <PanelTitle hint="the backtest of the day's list">What it did</PanelTitle>
            <span className="flex-1" />
            {d.backtest_run && (
              <Link to="/engine/runs/$runId" params={{ runId: d.backtest_run }} className="text-xs text-accent">
                Open the run →
              </Link>
            )}
          </PanelHeader>
          <PanelBody className="p-0">
            {trades.length ? (
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="px-2 py-1.5 text-left font-normal">Time</th>
                    <th className="px-2 text-left font-normal">Stock</th>
                    <th className="px-2 text-right font-normal">Qty</th>
                    <th className="px-2 text-right font-normal">Entry</th>
                    <th className="px-2 text-right font-normal">Exit</th>
                    <th className="px-2 text-right font-normal">P&L</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {trades.map(([sym, t0, , qty, entry, exit, pnl], i) => (
                    <tr key={i} className="border-b border-border last:border-0">
                      <td className="px-2 py-1.5 text-muted-foreground">
                        {new Date(t0 * 1000).toISOString().slice(11, 16)}
                      </td>
                      <td className="px-2 font-medium">{sym}</td>
                      <td className="px-2 text-right">{qty}</td>
                      <td className="px-2 text-right">{entry.toFixed(2)}</td>
                      <td className="px-2 text-right">{exit.toFixed(2)}</td>
                      <td className={cn('px-2 text-right', toneText(pnl))}>{money(pnl)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="p-3 text-sm text-muted-foreground">
                {run.isLoading ? 'Loading…' : d.backtest_run ? 'No trades - the setup never appeared in these stocks today.' : 'The evening backtest hasn’t run for this day.'}
              </p>
            )}
          </PanelBody>
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel>
            <PanelHeader>
              <PanelTitle hint="same stocks, same day">Paper vs backtest</PanelTitle>
            </PanelHeader>
            <PanelBody className="text-sm">
              {d.paper && d.backtest ? (
                <div className="flex justify-between">
                  <span>
                    Paper <b className={toneText(d.paper.net)}>{money(d.paper.net)}</b>
                  </span>
                  <span>
                    Backtest <b>{money(d.backtest.net)}</b>
                  </span>
                  <span>
                    Gap <b>{money(d.paper.net - d.backtest.net)}</b>
                  </span>
                </div>
              ) : (
                <p className="text-muted-foreground">
                  {ap.config.mode === 'backtest'
                    ? 'Backtest only - switch to paper to compare the engine’s own fills with the backtest.'
                    : 'Both numbers appear once the evening has run.'}
                </p>
              )}
            </PanelBody>
          </Panel>
          <Panel>
            <PanelHeader>
              <PanelTitle>Anything wrong</PanelTitle>
            </PanelHeader>
            <PanelBody className="space-y-2 text-sm">
              {issues.length ? (
                issues.map((s) => (
                  <p key={s.id} className="flex gap-2">
                    <IconAlertTriangle className="mt-0.5 size-4 shrink-0 text-down" />
                    <span>
                      <b>{s.label} failed.</b> <span className="text-muted-foreground">{d.steps[s.id]?.note}</span>
                    </span>
                  </p>
                ))
              ) : (
                <p className="flex gap-2 text-muted-foreground">
                  <IconCheck className="mt-0.5 size-4 shrink-0 text-up" /> Every step that ran finished.
                </p>
              )}
              {!!d.dropped?.length && (
                <p className="text-muted-foreground">{d.dropped.length} stocks were dropped at Check - see the list below.</p>
              )}
            </PanelBody>
          </Panel>
        </div>
      </div>

      <Panel>
        <PanelHeader>
          <PanelTitle
            hint={`${d.universe?.length ?? 0} kept · ${traded.size} traded · ${d.dropped?.length ?? 0} dropped${d.screen?.name ? ` · from ${d.screen.kind === 'watchlist' ? 'watchlist' : 'screen'} “${d.screen.name}”` : ''}`}
          >
            What it picked
          </PanelTitle>
        </PanelHeader>
        <PanelBody>
          <Picks kept={d.universe ?? []} dropped={d.dropped ?? []} traded={traded} />
        </PanelBody>
      </Panel>
    </div>
  )
}

function DaysTab({ days, onDay }: { days: AutopilotDay[]; onDay: (d: string) => void }) {
  if (!days.length) return <p className="text-sm text-muted-foreground">No days recorded yet.</p>
  return (
    <Panel>
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b border-border">
            <th className="px-3 py-2 text-left font-normal">Day</th>
            <th className="px-2 text-left font-normal">Market</th>
            <th className="px-2 text-right font-normal">Stocks</th>
            <th className="px-2 text-right font-normal">Trades</th>
            <th className="px-2 text-right font-normal">Won</th>
            <th className="px-2 text-right font-normal">Paper</th>
            <th className="px-2 text-right font-normal">Backtest</th>
            <th className="px-2 text-left font-normal">Steps</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {days.map((d) => {
            const n = result(d)
            return (
              <tr
                key={d.day}
                onClick={() => onDay(d.day)}
                className="cursor-pointer border-b border-border last:border-0 [@media(hover:hover)]:hover:bg-muted/50"
              >
                <td className="px-3 py-1.5">{dayLabel(d.day)}</td>
                <td className="px-2 text-xs text-muted-foreground">
                  {d.regime?.trend ? TREND[d.regime.trend] : '—'}
                  {d.regime?.vix != null && ` · VIX ${d.regime.vix.toFixed(0)}`}
                </td>
                <td className="px-2 text-right">{d.universe?.length ?? '—'}</td>
                <td className="px-2 text-right">{n?.trades ?? '—'}</td>
                <td className="px-2 text-right">{n?.wins ?? '—'}</td>
                <td className={cn('px-2 text-right', toneText(d.paper?.net))}>{money(d.paper?.net)}</td>
                <td className={cn('px-2 text-right', d.paper ? 'text-muted-foreground' : toneText(d.backtest?.net))}>
                  {money(d.backtest?.net)}
                </td>
                <td className="px-2">
                  <StepDots day={d} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </Panel>
  )
}

const REGIME_LABEL = (key: string | null) => {
  if (!key) return '—'
  const [t, v] = key.split('|') as [keyof typeof TREND, keyof typeof VOL]
  return `${VOL[v][0].toUpperCase()}${VOL[v].slice(1)}, ${TREND[t]}`
}

function ReviewTab({ autopilotId }: { autopilotId: number }) {
  const { data: r } = useQuery({ queryKey: ['autopilot', autopilotId, 'review'], queryFn: () => getAutopilotReview(autopilotId) })
  const weekdays = useMemo(
    () => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((name, k) => [name, r?.weekday[String(k)]?.avg ?? null] as const),
    [r],
  )
  if (!r) return <Spinner />
  if (!r.days) return <p className="text-sm text-muted-foreground">The review fills in as days are recorded.</p>
  const maxWd = Math.max(1, ...weekdays.map(([, v]) => Math.abs(v ?? 0)))
  const maxCell = Math.max(1, ...Object.values(r.grid).map((g) => Math.abs(g.avg)))
  const W = 600
  const H = 120
  const pts = r.rolling.filter((p) => p.win_rate != null)
  return (
    <div className="space-y-4">
      <StatStrip bordered>
        <Stat label={`Last ${r.days} days`} value={money(r.net)} tone={tone(r.net)} delta={`${r.green} green days`} />
        <Stat label="Max drawdown" value={inr(Math.round(r.drawdown))} delta={`now ${inr(Math.round(r.current_drawdown))} below the peak`} />
        <Stat label="Best conditions" value={REGIME_LABEL(r.best)} delta="3+ days in that cell" />
        <Stat label="Worst conditions" value={REGIME_LABEL(r.worst)} />
        <Stat
          label="Paper vs backtest"
          value={r.gap.avg == null ? '—' : money(r.gap.avg)}
          delta={r.gap.days ? `average gap over ${r.gap.days} days` : 'needs paper days'}
        />
      </StatStrip>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHeader>
            <PanelTitle hint="average day, NIFTY trend × India VIX">When it works</PanelTitle>
          </PanelHeader>
          <PanelBody>
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th />
                  <th className="py-1 font-normal">VIX &lt; 13</th>
                  <th className="font-normal">13–18</th>
                  <th className="font-normal">&gt; 18</th>
                </tr>
              </thead>
              <tbody>
                {(['up', 'flat', 'down'] as const).map((t) => (
                  <tr key={t}>
                    <td className="pr-2 text-xs text-muted-foreground">NIFTY {TREND[t]}</td>
                    {(['low', 'normal', 'high'] as const).map((v) => {
                      const g = r.grid[`${t}|${v}`]
                      if (!g) return <td key={v} className="h-12 text-center text-muted-foreground">—</td>
                      const a = Math.round((Math.abs(g.avg) / maxCell) * 45 + 6)
                      return (
                        <td
                          key={v}
                          className="h-12 rounded text-center tabular-nums"
                          style={{ background: `color-mix(in srgb, ${g.avg >= 0 ? 'var(--up)' : 'var(--down)'} ${a}%, transparent)` }}
                        >
                          {money(g.avg)}
                          <div className="text-2xs text-muted-foreground">
                            {g.days} days{g.win_rate != null && ` · ${Math.round(g.win_rate)}% won`}
                          </div>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHeader>
            <PanelTitle hint="average day">By weekday</PanelTitle>
          </PanelHeader>
          <PanelBody>
            <div className="flex h-36 items-end gap-3">
              {weekdays.map(([name, v]) => (
                <div key={name} className="flex flex-1 flex-col items-center gap-1 text-xs">
                  <span className={cn('tabular-nums', toneText(v))}>{money(v)}</span>
                  <i
                    className={cn('w-full rounded-sm opacity-75', (v ?? 0) >= 0 ? 'bg-up' : 'bg-down')}
                    style={{ height: `${Math.max(3, (Math.abs(v ?? 0) / maxWd) * 80)}px` }}
                  />
                  <span className="text-muted-foreground">{name}</span>
                </div>
              ))}
            </div>
          </PanelBody>
        </Panel>
      </div>

      <Panel>
        <PanelHeader>
          <PanelTitle hint="rolling 20-day win rate">Is it still working</PanelTitle>
        </PanelHeader>
        <PanelBody>
          {pts.length > 1 ? (
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-32 w-full" role="img" aria-label="Rolling win rate">
              <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="var(--border)" strokeDasharray="3 3" />
              <polyline
                points={pts.map((p, i) => `${(i / (pts.length - 1)) * W},${H - ((p.win_rate ?? 0) / 100) * H}`).join(' ')}
                fill="none"
                stroke="var(--foreground)"
                strokeWidth="1.6"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          ) : (
            <p className="text-sm text-muted-foreground">Needs a few days with trades.</p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            Dashed line = 50%. A win rate sliding well under what the strategy showed in testing is the early sign to pause and
            re-tune. Stock lists overlapped {r.overlap.length ? Math.round(r.overlap.reduce((s, x) => s + x, 0) / r.overlap.length) : '—'} names
            day to day on average.
          </p>
        </PanelBody>
      </Panel>
    </div>
  )
}

function ConfigTab({ ap }: { ap: Autopilot }) {
  const { data: history } = useQuery({ queryKey: ['autopilot', ap.id, 'history'], queryFn: () => getAutopilotHistory(ap.id) })
  const c = ap.config
  const rows: [string, string][] = [
    ['Stocks', `${sourceLabel(c)} · max ${c.universe.max} · turnover ≥ ₹${c.universe.min_turnover_cr} cr · price ₹${c.universe.price_min}–₹${c.universe.price_max} · rank by ${c.universe.rank === 'screen' ? (c.source === 'watchlist' ? 'list order' : 'screen order') : 'turnover'}`],
    ['Strategy', `${c.strategy} · ${c.interval} · ${Object.entries(c.params).map(([k, v]) => `${k}=${v}`).join(' ') || 'engine defaults'} · ${c.cost_bps} bps`],
    ['Risk', `${inr(c.risk.capital)} · ${c.risk.max_positions} positions · stop at −${inr(c.risk.max_loss_day)}/day · ≤ ${c.risk.max_qty} shares/order · auto-pause at ${c.risk.auto_pause_dd ? inr(c.risk.auto_pause_dd) : 'off'}`],
    ['Schedule', `Pick ${c.schedule.pick} · Summary ${c.schedule.summary} · NSE trading days only`],
    ['Telegram', { summary: 'every summary', failures: 'only failures', off: 'off' }[c.notify.telegram]],
    ['Mode', MODE_BADGE[c.mode].label],
  ]
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel>
        <PanelHeader>
          <PanelTitle hint={`v${history?.length ?? 1}`}>Current</PanelTitle>
        </PanelHeader>
        <PanelBody>
          <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-2 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="break-words">{v}</dd>
              </div>
            ))}
          </dl>
        </PanelBody>
      </Panel>
      <Panel>
        <PanelHeader>
          <PanelTitle>History</PanelTitle>
        </PanelHeader>
        <PanelBody className="p-0">
          <table className="w-full text-sm">
            <tbody>
              {(history ?? []).map((h, i, all) => (
                <tr key={h.id} className="border-b border-border align-top last:border-0">
                  <td className="px-3 py-1.5 font-medium">v{all.length - i}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap text-muted-foreground">{new Date(h.at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</td>
                  <td className="px-2 py-1.5">{h.changes.join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PanelBody>
      </Panel>
    </div>
  )
}

function LogTab({ days }: { days: AutopilotDay[] }) {
  const rows = days.flatMap((d) =>
    STEPS.filter((s) => d.steps[s.id])
      .map((s) => ({ day: d.day, step: s.label, ...d.steps[s.id]! }))
      .sort((a, b) => b.at.localeCompare(a.at)),
  )
  if (!rows.length) return <p className="text-sm text-muted-foreground">Nothing has run yet.</p>
  const variant = { ok: 'success', running: 'accent', skipped: 'secondary', failed: 'destructive' } as const
  return (
    <Panel>
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b border-border">
            <th className="px-3 py-2 text-left font-normal">Day</th>
            <th className="px-2 text-left font-normal">At</th>
            <th className="px-2 text-left font-normal">Step</th>
            <th className="px-2 text-left font-normal">Status</th>
            <th className="px-2 text-left font-normal">Result</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.day}-${r.step}`} className="border-b border-border last:border-0">
              <td className="px-3 py-1.5 text-muted-foreground">{dayLabel(r.day)}</td>
              <td className="px-2 text-muted-foreground tabular-nums">
                {new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}
              </td>
              <td className="px-2 font-medium">{r.step}</td>
              <td className="px-2">
                <Badge variant={variant[r.status]}>{r.status}</Badge>
              </td>
              <td className="px-2 text-muted-foreground">{r.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  )
}
