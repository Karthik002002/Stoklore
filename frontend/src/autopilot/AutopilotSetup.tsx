import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { IconX } from '@tabler/icons-react'
import { SymbolPicker } from '@/Engine'
import {
  Badge,
  Button,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Textarea,
  toast,
} from '@/design-system'
import { InfoTip } from '@/engineUi'
import { FIELD_HELP, PARAM_HELP, orderParams, paramHelp } from '@/lib/engineHelp'
import type { Help } from '@/lib/engineHelp'
import { copyText, download } from '@/lib/exportFile'
import { fmt, inr } from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  createAutopilot,
  getAutopilot,
  getAutopilotDefaults,
  getEngineStrategies,
  getTelegramConfig,
  getWatchlistNames,
  previewAutopilot,
  updateAutopilot,
} from '@/services/api'
import type { AutopilotConfig, AutopilotMode } from '@/services/api'
import { Block, MODE_LABEL, errText, plural, sourceLabel, textLink, useInvalidate, withLists } from './parts'

// New / Edit: every setting on one page, with what it adds up to beside it. Layout follows
// design/web-autopilot/redesign.html.

export const SETUP_SECTIONS = [
  { id: 'stocks', label: 'Stocks' },
  { id: 'strategy', label: 'Strategy' },
  { id: 'risk', label: 'Risk and mode' },
  { id: 'schedule', label: 'Schedule' },
] as const
export type SetupSection = (typeof SETUP_SECTIONS)[number]['id']

const MODE_TEXT: Record<AutopilotMode, string> = {
  backtest: 'Tests the picks each evening. Nothing is sent anywhere.',
  paper: 'The engine on the VM trades live prices with pretend money.',
  live: 'Real orders through Dhan.',
}

/** Which part of the Strategy section a param belongs to, by name - works for strategies without help text. */
const paramGroup = (k: string) =>
  /stop|target|exit|trail|profit/.test(k)
    ? 'sell'
    : /^(qty|risk|per_day|size|capital)/.test(k)
      ? 'size'
      : 'buy'
const GROUPS = [
  ['buy', 'When to buy'],
  ['sell', 'When to sell'],
  ['size', 'How much'],
] as const

/** Leaves that differ between two configs - the "3 changes not saved" count. */
const changes = (a: unknown, b: unknown): number => {
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
    return [...new Set([...Object.keys(x), ...Object.keys(y)])].reduce((n, k) => n + changes(x[k], y[k]), 0)
  }
  return JSON.stringify(a) === JSON.stringify(b) ? 0 : 1
}

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

// --- fields ------------------------------------------------------------------------------------------

/** A label over one control. `group` for a set of buttons, which a <label> can't name. */
function Row({
  label,
  hint,
  help,
  group,
  children,
}: {
  label: string
  hint?: ReactNode
  help?: Help
  group?: boolean
  children: ReactNode
}) {
  const Tag = group ? 'div' : 'label'
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Tag className="flex flex-col gap-1" {...(group ? { role: 'group', 'aria-label': label } : {})}>
        <span className="flex items-center gap-1 text-xs">
          {label}
          {help && <InfoTip help={help} />}
        </span>
        {children}
      </Tag>
      {hint && <div className="text-2xs text-muted-foreground">{hint}</div>}
    </div>
  )
}

function Num({
  label,
  unit,
  value,
  onChange,
  hint,
  help,
}: {
  label: string
  unit?: string
  value: number
  onChange: (v: number) => void
  hint?: ReactNode
  help?: Help
}) {
  return (
    <Row label={label} hint={hint} help={help}>
      <InputGroup>
        <InputGroupInput
          type="number"
          step="any"
          className="tabular-nums"
          value={Number.isFinite(value) ? value : ''}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        {unit && <InputGroupAddon align="inline-end">{unit}</InputGroupAddon>}
      </InputGroup>
    </Row>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'h-(--control-h) rounded-md border px-2.5 text-xs transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] motion-reduce:active:scale-100',
        on
          ? 'border-accent bg-accent-subtle text-foreground'
          : 'border-input [@media(hover:hover)]:hover:bg-muted',
      )}
    >
      {children}
    </button>
  )
}

function Chips<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: [T, string][]
  onChange: (v: T) => void
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([v, label]) => (
        <Chip key={v} on={value === v} onClick={() => onChange(v)}>
          {label}
        </Chip>
      ))}
    </div>
  )
}

function Section({ id, title, children }: { id: SetupSection; title: string; children: ReactNode }) {
  return (
    <section id={`setup-${id}`} className="scroll-mt-4 space-y-4 border-b border-border pb-7 last:border-0">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  )
}

const two = 'grid gap-x-4 gap-y-3.5 sm:grid-cols-2'

/** pullback_long in one picture; the stop and target lines move with their settings. Not to scale. */
function PullbackPicture({
  fast,
  slow,
  stop,
  target,
}: {
  fast: number
  slow: number
  stop: number
  target: number
}) {
  const y = 88
  const r = Math.max(14, Math.min(46, 15 * (stop || 0)))
  const t = Math.max(14, Math.min(74, r * (target || 0)))
  return (
    <svg
      viewBox="0 0 560 170"
      role="img"
      aria-label={`Price dips to its ${fast}-bar average in an uptrend, bounces, and is bought. Stop ${stop} × ATR below, target ${target} × the risk above.`}
      className="w-full rounded-md border border-border bg-card text-[12px]"
    >
      <path
        d="M0 160 C120 146 300 122 420 102"
        fill="none"
        stroke="var(--muted-foreground)"
        strokeDasharray="4 4"
      />
      <text x="150" y="160" fill="var(--muted-foreground)">
        trend average, {slow}
      </text>
      <path
        d="M0 130 C90 112 160 70 230 78 S340 100 420 76"
        fill="none"
        stroke="var(--accent)"
        strokeWidth="1.5"
      />
      <text x="60" y="128" fill="var(--accent)">
        pullback average, {fast}
      </text>
      <path
        d={`M0 118 L40 100 L70 108 L110 66 L140 72 L170 38 L200 48 L225 64 L245 ${y - 6} L262 ${y}`}
        fill="none"
        stroke="var(--foreground)"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <line x1="262" x2="420" y1={y - t} y2={y - t} stroke="var(--up)" />
      <text x="430" y={y - t + 4} fill="var(--up)">
        target, {target} × risk
      </text>
      <line x1="262" x2="420" y1={y + r} y2={y + r} stroke="var(--down)" />
      <text x="430" y={y + r + 4} fill="var(--down)">
        stop, {stop} × ATR
      </text>
      <circle cx="262" cy={y} r="5" fill="var(--foreground)" />
      <text x="430" y={y + 4} fill="var(--foreground)">
        buy on the bounce
      </text>
    </svg>
  )
}

// --- page --------------------------------------------------------------------------------------------

export function AutopilotSetup({
  autopilotId,
  section,
  startJson,
}: {
  autopilotId?: number
  section?: SetupSection
  startJson?: boolean
}) {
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
  const telegram = useQuery({ queryKey: ['telegramConfig'], queryFn: getTelegramConfig })

  const [saved, setSaved] = useState<AutopilotConfig | null>(null) // what the form started from
  const [cfg, setCfg] = useState<AutopilotConfig | null>(null)
  const [confirm, setConfirm] = useState('')
  // The whole config as JSON - to read, copy, keep in a file, or paste one in. A valid edit applies
  // at once; the server still validates everything on save.
  const [json, setJson] = useState<string | null>(null)
  const [jsonError, setJsonError] = useState<string | null>(null)
  const [here, setHere] = useState<SetupSection>(section ?? 'stocks')
  const jumped = useRef(false)

  useEffect(() => {
    if (cfg) return
    const start =
      autopilotId != null ? existing.data && withLists(existing.data.config) : defaults.data?.config
    if (!start) return
    setSaved(start)
    setCfg(start)
    if (startJson) setJson(JSON.stringify(start, null, 2))
  }, [cfg, autopilotId, existing.data, defaults.data, startJson])

  const go = (id: SetupSection) => {
    jumped.current = true // the jump's own scroll event must not re-pick a section
    setHere(id)
    document.getElementById(`setup-${id}`)?.scrollIntoView({ block: 'start' })
  }
  const ready = !!cfg
  useEffect(() => {
    if (ready && section) go(section)
  }, [ready, section])
  useEffect(() => {
    const onScroll = () => {
      if (jumped.current) {
        jumped.current = false
        return
      }
      const passed = SETUP_SECTIONS.filter(
        (s) =>
          (document.getElementById(`setup-${s.id}`)?.getBoundingClientRect().top ?? Infinity) <
          window.innerHeight * 0.35,
      )
      const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
      setHere((end && window.scrollY > 0 ? SETUP_SECTIONS.at(-1)! : (passed.at(-1) ?? SETUP_SECTIONS[0])).id)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const save = useMutation({
    mutationFn: () =>
      autopilotId != null ? updateAutopilot(autopilotId, cfg!, confirm) : createAutopilot(cfg!),
    onSuccess: (ap) => {
      invalidate()
      toast.success(autopilotId != null ? 'Saved' : 'Autopilot created')
      navigate({ to: '/autopilot/$autopilotId', params: { autopilotId: String(ap.id) } })
    },
    onError: (e) => toast.error(errText(e)),
  })

  // What it would pick right now. Watchlists are ours, so that follows the form as it changes; a
  // screen is a request to screener.in, so it waits for the button.
  const fromList = cfg?.source === 'watchlist'
  const canPick = !!cfg && (fromList ? cfg.watchlists.length + cfg.symbols.length > 0 : !!cfg.screen_url)
  const pickKey = cfg
    ? JSON.stringify({
        source: cfg.source,
        screen_url: cfg.screen_url,
        watchlists: cfg.watchlists,
        symbols: cfg.symbols,
        universe: cfg.universe,
        mode: cfg.mode,
      })
    : ''
  const settled = useDebounced(pickKey, 400)
  const [asked, setAsked] = useState('')
  const key = fromList ? settled : asked
  const preview = useQuery({
    queryKey: ['autopilot-preview', key],
    queryFn: () => previewAutopilot(JSON.parse(key)),
    enabled: canPick && !!key,
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  })

  if (!cfg || !saved) {
    const error = autopilotId != null ? existing.error : defaults.error
    return error ? <p className="text-sm text-down">{errText(error)}</p> : <Spinner />
  }

  const set = (patch: Partial<AutopilotConfig>) => setCfg({ ...cfg, ...patch })
  const setU = (patch: Partial<AutopilotConfig['universe']>) =>
    set({ universe: { ...cfg.universe, ...patch } })
  const setR = (patch: Partial<AutopilotConfig['risk']>) => set({ risk: { ...cfg.risk, ...patch } })
  const setS = (patch: Partial<AutopilotConfig['schedule']>) =>
    set({ schedule: { ...cfg.schedule, ...patch } })
  const toggleList = (name: string) =>
    set({
      watchlists: cfg.watchlists.includes(name)
        ? cfg.watchlists.filter((n) => n !== name)
        : [...cfg.watchlists, name],
    })

  const strategy = strategies.data?.find((s) => s.name === cfg.strategy)
  const params: Record<string, number> = { ...(strategy?.params ?? {}), ...cfg.params }
  const names = orderParams(cfg.strategy, Object.keys(params)).filter((k) => k !== 'max_open') // Risk sets it
  const isNew = autopilotId == null
  const dirty = changes(saved, cfg)
  const paperDays = existing.data?.paper_days ?? 0
  const needDays = defaults.data?.live_after_days ?? 20
  const liveWord = defaults.data?.live_confirm ?? 'GO LIVE'
  const goingLive = cfg.mode === 'live' && saved.mode !== 'live'

  const editJson = (text: string) => {
    setJson(text)
    try {
      const parsed = JSON.parse(text)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        throw new Error('needs to be a { … } object')
      const base = defaults.data?.config ?? cfg
      // a file from another Autopilot may lack newer keys, or part of a group: the defaults fill them
      setCfg(
        withLists({
          ...base,
          ...parsed,
          universe: { ...base.universe, ...parsed.universe },
          risk: { ...base.risk, ...parsed.risk },
          schedule: { ...base.schedule, ...parsed.schedule },
          notify: { ...base.notify, ...parsed.notify },
          params: parsed.params ?? {},
        }),
      )
      setJsonError(null)
    } catch (e) {
      setJsonError(errText(e))
    }
  }
  const showJson = (on: boolean) => {
    setJsonError(null)
    setJson(on ? JSON.stringify(cfg, null, 2) : null)
  }

  const navHint: Record<SetupSection, string> = {
    stocks: sourceLabel(cfg),
    strategy: `${cfg.strategy}, ${cfg.interval}`,
    risk: `${MODE_LABEL[cfg.mode]}, ${inr(cfg.risk.max_loss_day)} a day`,
    schedule: `${cfg.schedule.pick} and ${cfg.schedule.summary}`,
  }

  const form = (
    <div className="space-y-6">
      <Section id="stocks" title="Stocks">
        <Row label="Where they come from" group>
          <Chips
            value={cfg.source}
            options={[
              ['screen', 'A screener.in screen'],
              ['watchlist', 'Watchlists and stocks'],
            ]}
            onChange={(source) => set({ source })}
          />
        </Row>
        {fromList ? (
          <>
            <Row
              label="Watchlists"
              group
              hint="Merged in the order you pick them. Read fresh each morning, so list edits count from the next pick."
            >
              <div className="flex flex-wrap gap-1.5">
                {watchlists.isLoading && <Spinner />}
                {/* a list picked earlier and since deleted still shows, so it can be taken off */}
                {[...new Set([...(watchlists.data ?? []), ...cfg.watchlists])].map((name) => (
                  <Chip key={name} on={cfg.watchlists.includes(name)} onClick={() => toggleList(name)}>
                    {name}
                    {watchlists.data && !watchlists.data.includes(name) && ' (deleted)'}
                  </Chip>
                ))}
                {watchlists.data?.length === 0 && (
                  <span className="text-xs text-muted-foreground">No watchlists yet.</span>
                )}
              </div>
            </Row>
            <Row label="Single stocks" group hint="Added after the lists, or used on their own.">
              <div className="flex flex-wrap items-center gap-1.5">
                <SymbolPicker value={cfg.symbols} onChange={(symbols) => set({ symbols })} />
                {cfg.symbols.map((s) => (
                  <Badge key={s} variant="outline" className="gap-1">
                    {s}
                    <button
                      type="button"
                      aria-label={`Remove ${s}`}
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => set({ symbols: cfg.symbols.filter((x) => x !== s) })}
                    >
                      <IconX className="size-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            </Row>
          </>
        ) : (
          <Row
            label="Screen address"
            hint="Run each trading morning with your screener.in login (Settings › Screener). NSE stocks only."
          >
            <Input
              value={cfg.screen_url}
              placeholder="https://www.screener.in/screens/123456/my-screen/"
              onChange={(e) => set({ screen_url: e.target.value })}
            />
          </Row>
        )}
        <div className={two}>
          <Num
            label="Keep at most"
            unit="stocks"
            value={cfg.universe.max}
            onChange={(max) => setU({ max })}
          />
          <Row label="If there are more, keep" group>
            <Chips
              value={cfg.universe.rank}
              options={[
                ['screen', fromList ? 'First in the list' : 'First in the screen'],
                ['turnover', 'Most traded'],
              ]}
              onChange={(rank) => setU({ rank })}
            />
          </Row>
          <Num
            label="Traded a day, at least"
            unit="₹ cr"
            value={cfg.universe.min_turnover_cr}
            onChange={(min_turnover_cr) => setU({ min_turnover_cr })}
            hint="20-day average"
          />
          <div className="grid grid-cols-2 gap-2">
            <Num
              label="Price from"
              unit="₹"
              value={cfg.universe.price_min}
              onChange={(price_min) => setU({ price_min })}
            />
            <Num
              label="to"
              unit="₹"
              value={cfg.universe.price_max}
              onChange={(price_max) => setU({ price_max })}
            />
          </div>
        </div>
      </Section>

      <Section id="strategy" title="Strategy">
        <div className={two}>
          <Row
            label="Strategy"
            group
            hint={strategies.error ? `The engine didn't answer: ${errText(strategies.error)}` : undefined}
          >
            <Select value={cfg.strategy} onValueChange={(v) => v && set({ strategy: String(v), params: {} })}>
              <SelectTrigger className="w-full" aria-label="Strategy">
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
          </Row>
          <Row label="Bars" group>
            <Chips
              value={cfg.interval}
              options={['1m', '5m', '15m', '1H'].map((i) => [i, i] as [string, string])}
              onChange={(interval) => set({ interval })}
            />
          </Row>
        </div>
        {cfg.strategy === 'pullback_long' && params.fast != null && (
          <PullbackPicture
            fast={params.fast}
            slow={params.slow}
            stop={params.atr_stop}
            target={params.target_r}
          />
        )}
        {GROUPS.map(([group, title]) => {
          const keys = names.filter((k) => paramGroup(k) === group)
          if (!keys.length && group !== 'size') return null
          return (
            <div key={group} className="space-y-3">
              <h3 className="text-sm font-medium">{title}</h3>
              <div className={two}>
                {keys.map((k) => {
                  // "Stop (× ATR)" in the help text: the bracket is the unit
                  const [, label, unit] =
                    /^(.*?) \(([^)]+)\)$/.exec(PARAM_HELP[cfg.strategy]?.[k]?.title ?? k) ?? []
                  return (
                    <Num
                      key={k}
                      label={label ?? PARAM_HELP[cfg.strategy]?.[k]?.title ?? k}
                      unit={unit}
                      help={paramHelp(cfg.strategy, k)}
                      value={params[k]}
                      onChange={(v) => set({ params: { ...cfg.params, [k]: v } })}
                    />
                  )
                })}
                {group === 'size' && (
                  <Num
                    label="Slippage"
                    unit="bps a side"
                    help={FIELD_HELP.slippage_bps}
                    value={cfg.slippage_bps}
                    onChange={(slippage_bps) => set({ slippage_bps })}
                  />
                )}
              </div>
            </div>
          )
        })}
      </Section>

      <Section id="risk" title="Risk and mode">
        <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Mode">
          {(['backtest', 'paper', 'live'] as const).map((m) => {
            const locked = m === 'live' && saved.mode !== 'live' && (isNew || paperDays < needDays)
            return (
              <button
                key={m}
                type="button"
                aria-pressed={cfg.mode === m}
                disabled={locked}
                onClick={() => set({ mode: m })}
                className={cn(
                  'rounded-md border p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60',
                  cfg.mode === m
                    ? 'border-accent bg-accent-subtle'
                    : 'border-input enabled:[@media(hover:hover)]:hover:bg-muted',
                )}
              >
                <span className="block text-sm font-medium">{MODE_LABEL[m]}</span>
                <span className="block text-2xs text-muted-foreground">
                  {locked
                    ? `Real orders. Opens after ${needDays} paper days (${paperDays} so far).`
                    : MODE_TEXT[m]}
                </span>
              </button>
            )
          })}
        </div>
        {goingLive && (
          <Row
            label={`Type ${liveWord} to confirm real orders`}
            hint="Dhan also needs this server's static IP registered. It rejects orders from any other."
          >
            <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Row>
        )}
        <div className={two}>
          <Num label="Capital" unit="₹" value={cfg.risk.capital} onChange={(capital) => setR({ capital })} />
          <Num
            label="Positions at once"
            value={cfg.risk.max_positions}
            onChange={(max_positions) => setR({ max_positions })}
          />
          <Num
            label="Stop for the day after losing"
            unit="₹"
            value={cfg.risk.max_loss_day}
            onChange={(max_loss_day) => setR({ max_loss_day })}
            hint="The engine closes everything and halts. Paper and live only."
          />
          <Num
            label="Shares an order, at most"
            value={cfg.risk.max_qty}
            onChange={(max_qty) => setR({ max_qty })}
          />
          <Num
            label="Pause it when down from its peak by"
            unit="₹"
            value={cfg.risk.auto_pause_dd}
            onChange={(auto_pause_dd) => setR({ auto_pause_dd })}
            hint="Paper and live only. 0 turns this off."
          />
        </div>
      </Section>

      <Section id="schedule" title="Schedule">
        <div className={two}>
          <Row label="Name">
            <Input
              value={cfg.name}
              placeholder="Quality momentum"
              onChange={(e) => set({ name: e.target.value })}
            />
          </Row>
          <Row
            label="Telegram"
            group
            hint={
              telegram.data &&
              cfg.notify.telegram !== 'off' &&
              !(telegram.data.has_token && telegram.data.chat_id) && (
                <span className="text-warning">
                  Not set up yet.{' '}
                  <Link to="/settings" search={{ tab: 'telegram' }} className={textLink}>
                    Set up Telegram
                  </Link>
                </span>
              )
            }
          >
            <Chips
              value={cfg.notify.telegram}
              options={[
                ['summary', 'Every summary'],
                ['failures', 'Only problems'],
                ['off', 'Off'],
              ]}
              onChange={(t) => set({ notify: { telegram: t } })}
            />
          </Row>
          <Row label="Pick stocks at (IST)" hint="Before 09:00, so the engine has the list in time.">
            <Input type="time" value={cfg.schedule.pick} onChange={(e) => setS({ pick: e.target.value })} />
          </Row>
          <Row label="Sum up at (IST)" hint="After 15:35, once the day's bars are in.">
            <Input
              type="time"
              value={cfg.schedule.summary}
              onChange={(e) => setS({ summary: e.target.value })}
            />
          </Row>
        </div>
      </Section>
    </div>
  )

  const jsonPane = (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          variant="outline"
          onClick={() => copyText(JSON.stringify(cfg, null, 2)).then(() => toast.success('Copied'))}
        >
          Copy
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            download(
              JSON.stringify(cfg, null, 2),
              `autopilot-${(cfg.name || 'config').replace(/[^\w-]+/g, '-').toLowerCase()}.json`,
              'application/json',
            )
          }
        >
          Download
        </Button>
        <Button size="sm" variant="outline" nativeButton={false} render={<label />}>
          Load a file…
          <input
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={async (e) => {
              const input = e.currentTarget
              const text = await input.files?.[0]?.text()
              input.value = '' // the same file again still loads
              if (text != null) editJson(text)
            }}
          />
        </Button>
        <span
          role="status"
          className={cn('ml-auto text-xs', jsonError ? 'text-down' : 'text-muted-foreground')}
        >
          {jsonError ? `Not applied: ${jsonError}` : 'Edits apply as you type. Saving checks every field.'}
        </span>
      </div>
      <Textarea
        value={json ?? ''}
        onChange={(e) => editJson(e.target.value)}
        spellCheck={false}
        aria-label="Autopilot config as JSON"
        aria-invalid={!!jsonError}
        className="min-h-[34rem] font-mono text-xs leading-relaxed"
      />
    </div>
  )

  const p = canPick && key ? preview.data : undefined
  const stale = !fromList && !!asked && asked !== pickKey
  const rail = (
    <aside className="space-y-3 lg:sticky lg:top-4">
      <Block title="What it will do">
        <p className="text-sm leading-relaxed text-muted-foreground [&_b]:font-medium [&_b]:text-foreground">
          At <b>{cfg.schedule.pick}</b> it picks up to <b>{plural(cfg.universe.max, 'stock')}</b> from{' '}
          <b className="break-words">{sourceLabel(cfg)}</b>, then{' '}
          {cfg.mode === 'live' ? (
            <b className="text-down!">trades with real money</b>
          ) : cfg.mode === 'paper' ? (
            'paper trades'
          ) : (
            'tests'
          )}{' '}
          <b>{cfg.strategy}</b> on {cfg.interval} bars.{' '}
          {cfg.mode !== 'backtest' && (
            <>
              It stops for the day after losing <b>{inr(cfg.risk.max_loss_day)}</b>.{' '}
            </>
          )}
          It sums up at <b>{cfg.schedule.summary}</b>.
        </p>
      </Block>
      <Block
        title="If it picked now"
        hint={p && `${p.kept.length} kept${p.truncated ? ', first pages only' : ''}`}
        action={
          !fromList && (
            <Button
              size="sm"
              variant="outline"
              disabled={!canPick || preview.isFetching}
              onClick={() => setAsked(pickKey)}
            >
              {preview.isFetching && <Spinner className="size-3" />} {stale ? 'Check again' : 'Check'}
            </Button>
          )
        }
      >
        {!canPick ? (
          <p className="text-xs text-warning">
            {fromList ? 'Choose a watchlist or add a stock.' : 'Paste a screen address.'}
          </p>
        ) : preview.error ? (
          <p className="text-xs text-down">{errText(preview.error)}</p>
        ) : p ? (
          <ul
            className={cn('max-h-80 space-y-1.5 overflow-y-auto text-xs tabular-nums', stale && 'opacity-50')}
          >
            {p.kept.map((k) => (
              <li key={k.symbol} className="flex gap-3" title={k.name ?? undefined}>
                <span className="mr-auto font-medium">{k.symbol}</span>
                <span>{fmt(k.close)}</span>
                <span className="w-20 text-right text-muted-foreground">
                  {k.turnover_cr != null ? `₹${Math.round(k.turnover_cr)} cr` : (k.note ?? '—')}
                </span>
              </li>
            ))}
            {p.dropped.map((d) => (
              <li key={d.symbol} className="flex gap-3 text-muted-foreground">
                <span className="mr-auto line-through">{d.symbol}</span>
                <span className="text-right">{d.reason}</span>
              </li>
            ))}
            {!p.kept.length && !p.dropped.length && (
              <li className="text-muted-foreground">Nothing came back.</li>
            )}
          </ul>
        ) : preview.isFetching ? (
          <Spinner />
        ) : (
          <p className="text-xs text-muted-foreground">
            Runs the screen through the filters. Nothing is saved.
          </p>
        )}
      </Block>
    </aside>
  )

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center gap-2">
        {isNew ? (
          <Link
            to="/autopilot"
            className="text-sm text-muted-foreground [@media(hover:hover)]:hover:text-foreground"
          >
            Autopilot
          </Link>
        ) : (
          <Link
            to="/autopilot/$autopilotId"
            params={{ autopilotId: String(autopilotId) }}
            className="text-sm text-muted-foreground [@media(hover:hover)]:hover:text-foreground"
          >
            {saved.name}
          </Link>
        )}
        <span className="text-muted-foreground">/</span>
        <h1 className="text-lg font-semibold">{isNew ? 'New Autopilot' : 'Edit'}</h1>
        <span className="ml-auto flex gap-1.5" role="group" aria-label="Edit as">
          <Chip on={json == null} onClick={() => showJson(false)}>
            Form
          </Chip>
          <Chip on={json != null} onClick={() => json == null && showJson(true)}>
            JSON
          </Chip>
        </span>
      </div>

      <div className="mt-5 grid items-start gap-6 lg:grid-cols-[10.5rem_minmax(0,1fr)_18.5rem]">
        <nav aria-label="Sections" className={cn('hidden lg:sticky lg:top-4', json == null && 'lg:block')}>
          {SETUP_SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-current={here === s.id ? 'true' : undefined}
              onClick={() => go(s.id)}
              className={cn(
                'block w-full border-l-2 px-3 py-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
                here === s.id
                  ? 'border-accent'
                  : 'border-border text-muted-foreground [@media(hover:hover)]:hover:text-foreground',
              )}
            >
              {s.label}
              <span className="block truncate text-2xs text-muted-foreground">{navHint[s.id]}</span>
            </button>
          ))}
        </nav>
        <div className={cn('min-w-0', json != null && 'lg:col-span-2')}>
          {json == null ? form : jsonPane}
          {/* the chat button floats over the bottom right corner on narrow screens */}
          <div className="sticky bottom-0 z-10 mt-4 flex items-center gap-2 border-t border-border bg-background py-3 max-lg:pr-16">
            <span className="mr-auto text-xs text-muted-foreground" role="status">
              {isNew ? 'Not created yet' : dirty ? `${plural(dirty, 'change')} not saved` : 'No changes'}
            </span>
            <Button
              variant="outline"
              disabled={!dirty && !jsonError}
              onClick={() => {
                setCfg(saved)
                setConfirm('')
                setJsonError(null)
                if (json != null) setJson(JSON.stringify(saved, null, 2))
              }}
            >
              Discard
            </Button>
            <Button
              disabled={(!isNew && !dirty) || save.isPending || !!jsonError}
              onClick={() => save.mutate()}
            >
              {save.isPending && <Spinner />} {isNew ? 'Create' : 'Save'}
            </Button>
          </div>
        </div>
        {rail}
      </div>
    </div>
  )
}
