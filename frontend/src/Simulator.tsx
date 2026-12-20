// The Simulator (/simulator): your strategies run on this Mac against a pretend Dhan, on made-up or past
// prices. The run is a process of its own on the server (simulator/live.py), so leaving this page doesn't
// stop it; the page polls what has happened so far and is only a window on it.
// Mockup: design/simulator/simulator-page.html. Rules: lib/simulator.ts.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { LayoutGridIcon, PauseIcon, PlayIcon, PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/design-system'
import {
  DIALS,
  MIXED,
  SIZES,
  SPEEDS,
  USUAL,
  change,
  cleanState,
  clock,
  dayText,
  dialText,
  dialWorks,
  gridColumns,
  isTuned,
  lastWeekday,
  look,
  marketName,
  money,
  moodNow,
  newSeed,
  percent,
  price,
  problem,
  progress,
  requestOf,
} from '@/lib/simulator'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'
import { controlSim, getSimRuns, getSimSetup, getSimState, startSim } from '@/services/api'
import type { SimMood, SimRequest, SimSetup, SimState, SimStock, SimStrategy, SimTune } from '@/services/api'
import { useStored } from './Engine'
import ErrorBoundary from '@/components/ErrorBoundary'
import SimulatorChart from './SimulatorChart'
import { pnlClass } from './engineUi'

const PRESS =
  'transition-[color,background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:transition-colors motion-reduce:active:scale-100'
const TROUBLE = {
  none: 'None',
  some: 'A few rejected orders',
  lots: 'Rejections and dropped calls',
} as const
const DEFAULT: SimRequest = {
  strategies: [],
  source: 'sim',
  days: 1,
  seed: 7,
  mood: null,
  tune: USUAL,
  start: null,
  end: null,
  capital: 100_000,
  trouble: 'none',
  speed: 60,
}
const going = (s?: SimState | null) => s?.status === 'starting' || s?.status === 'running'
const sizes = Object.entries(SIZES) as [keyof typeof SIZES, string][]
const tone = (v: number) => (Math.round(v) === 0 ? '' : pnlClass(v))

export default function Simulator() {
  usePageTitle('Simulator')
  const queryClient = useQueryClient()
  const { data: setup, error: setupError } = useQuery({
    queryKey: ['simSetup'],
    queryFn: () => getSimSetup().then((s) => ({ ...s, chances: s.chances ?? {}, days: s.days ?? [] })),
  })
  const { data: state, isPending } = useQuery({
    queryKey: ['simState'],
    queryFn: () => getSimState().then(cleanState),
    refetchInterval: (q) => (going(q.state.data) ? 300 : false),
    refetchOnMount: 'always',
  })
  const [asked, setAsked] = useState(false) // "New run" pressed
  const [request, setRequest] = useStored<SimRequest>(
    'simulator.request',
    DEFAULT,
    (v) => typeof v === 'object' && v !== null && Array.isArray((v as SimRequest).strategies),
  )
  const [view, setView] = useState<'desk' | 'wall'>('desk')
  const running = going(state)

  // a run that just ended has saved its results
  useEffect(() => {
    if (!running) queryClient.invalidateQueries({ queryKey: ['simRuns'] })
  }, [running, queryClient])

  const start = useMutation({
    mutationFn: (q: SimRequest) => startSim(q).then(cleanState),
    onSuccess: (s) => {
      queryClient.setQueryData(['simState'], s)
      setAsked(false)
    },
    onError: (e) => toast.error(e.message),
  })
  const run = (q: SimRequest) => {
    setRequest(q)
    start.mutate(q)
  }

  const live = !!state && !asked
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="font-medium">Simulator</h1>
        <Badge variant="outline" className="border-warning/40 text-warning">
          {live && state.settings.source === 'past' ? 'Past prices' : 'Made-up prices'} · pretend orders
        </Badge>
        <span className="flex-1" />
        {live ? (
          <>
            <Segments
              label="View"
              value={view}
              onChange={setView}
              options={[
                ['desk', 'One stock'],
                ['wall', 'All 15'],
              ]}
            />
            <Button size="sm" variant="outline" onClick={() => setAsked(true)}>
              New run
            </Button>
          </>
        ) : (
          state && (
            <Button size="sm" variant="outline" onClick={() => setAsked(false)}>
              {running ? 'Back to the run going on' : 'Back to the last run'}
            </Button>
          )
        )}
      </div>
      {setupError ? (
        <p className="text-sm text-destructive">{setupError.message}</p>
      ) : !setup || isPending ? (
        <Spinner className="size-4" />
      ) : live ? (
        <Run
          state={state}
          view={view}
          setView={setView}
          busy={start.isPending}
          onStart={run}
          onAdd={() => {
            setRequest({ ...state.settings, speed: state.speed ?? state.settings.speed })
            setAsked(true)
          }}
        />
      ) : (
        <Setup
          setup={setup}
          request={request}
          setRequest={setRequest}
          busy={start.isPending}
          running={running}
          onStart={run}
        />
      )}
    </div>
  )
}

function Segments<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: [T, string][]
  onChange: (v: T) => void
}) {
  return (
    <span role="group" aria-label={label} className="inline-flex rounded-md border border-border p-0.5">
      {options.map(([v, text]) => (
        <Button
          key={v}
          size="xs"
          variant={v === value ? 'secondary' : 'ghost'}
          aria-pressed={v === value}
          className={PRESS}
          onClick={() => onChange(v)}
        >
          {text}
        </Button>
      ))}
    </span>
  )
}
const speedOptions = SPEEDS.map(([v, text]) => [v, text] as [number, string])

// --- before a run ---

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid items-center gap-x-3 gap-y-1.5 border-t border-border py-2.5 first-of-type:border-t-0 sm:grid-cols-[7.5rem_1fr]">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}
const Hint = ({ children }: { children: React.ReactNode }) => (
  <span className="text-xs text-muted-foreground">{children}</span>
)

function Setup({
  setup,
  request,
  setRequest,
  busy,
  running,
  onStart,
}: {
  setup: SimSetup
  request: SimRequest
  setRequest: (q: SimRequest) => void
  busy: boolean
  running: boolean
  onStart: (q: SimRequest) => void
}) {
  const known = request.strategies.filter((s) => setup.strategies.includes(s))
  const today = new Date(Date.now() + 19_800_000).toISOString().slice(0, 10)
  const last = lastWeekday(today)
  const q: SimRequest = {
    ...requestOf({ strategy: '', settings: request }), // remembered by an older version, parts can be missing
    strategies: known.length ? known : setup.strategies.slice(0, 1),
    start: request.start ?? last,
    end: request.end ?? last,
  }
  const set = (part: Partial<SimRequest>) => setRequest({ ...q, ...part })
  const wrong = problem(q, setup.strategies)
  const number = (v: string) => (v === '' ? Number.NaN : Number(v))
  const shown = (v: number) => (Number.isFinite(v) ? v : '')
  const panel = 'min-w-0 rounded-md border border-border bg-card p-4'
  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="grid min-w-0 gap-3">
        <form
          className={panel}
          onSubmit={(e) => {
            e.preventDefault()
            if (!wrong && !running && !busy) onStart(q)
          }}
        >
          <h2 className="mb-1 text-sm font-medium">What to run</h2>
          <Row label="Strategies">
            {setup.strategies.map((s) => {
              const on = q.strategies.includes(s)
              return (
                <Button
                  key={s}
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-pressed={on}
                  // one has to stay, and four at once is the most
                  disabled={on ? q.strategies.length === 1 : q.strategies.length >= 4}
                  className={cn(
                    PRESS,
                    on && 'border-accent bg-accent/10 text-foreground disabled:opacity-100',
                  )}
                  onClick={() =>
                    set({ strategies: on ? q.strategies.filter((x) => x !== s) : [...q.strategies, s] })
                  }
                >
                  {s}
                </Button>
              )
            })}
            <Button size="sm" variant="ghost" render={<Link to="/engine" search={{ tab: 'playground' }} />}>
              <PlusIcon /> Add
            </Button>
            <Hint>Each gets its own money and orders</Hint>
          </Row>
          <Row label="Prices">
            <Segments
              label="Prices"
              value={q.source}
              onChange={(source) => set({ source })}
              options={[
                ['sim', 'Made-up'],
                ['past', 'Past days'],
              ]}
            />
            <Button type="button" size="xs" variant="ghost" disabled title="Not built yet">
              Live · later
            </Button>
          </Row>
          {q.source === 'past' ? (
            <Row label="Days">
              <Input
                type="date"
                aria-label="First day"
                className="h-7 w-36"
                max={last}
                value={q.start ?? ''}
                onChange={(e) => set({ start: e.target.value || null })}
              />
              <Hint>to</Hint>
              <Input
                type="date"
                aria-label="Last day"
                className="h-7 w-36"
                max={last}
                value={q.end ?? ''}
                onChange={(e) => set({ end: e.target.value || null })}
              />
              <Hint>Real prices, replayed</Hint>
            </Row>
          ) : (
            <>
              <Row label="Days">
                <Input
                  type="number"
                  aria-label="Days"
                  min={1}
                  max={60}
                  className="h-7 w-20 tabular-nums"
                  value={shown(q.days)}
                  onChange={(e) => set({ days: number(e.target.value) })}
                />
                <Hint>Prices carry on from day to day</Hint>
              </Row>
              <Row label="Seed">
                <Input
                  type="number"
                  aria-label="Seed"
                  min={0}
                  className="h-7 w-24 tabular-nums"
                  value={shown(q.seed)}
                  onChange={(e) => set({ seed: number(e.target.value) })}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className={PRESS}
                  onClick={() => set({ seed: newSeed() })}
                >
                  New market
                </Button>
                <Hint>Same seed, same prices</Hint>
              </Row>
            </>
          )}
          <Row label="Money each">
            <Input
              type="number"
              aria-label="Money each, in rupees"
              min={1000}
              step={1000}
              className="h-7 w-32 tabular-nums"
              value={shown(q.capital)}
              onChange={(e) => set({ capital: number(e.target.value) })}
            />
            <Hint>
              {q.capital >= 1000 ? `${money(q.capital * 5, false)} to buy with, at 5× intraday` : 'In rupees'}
            </Hint>
          </Row>
          <Row label="Trouble at Dhan">
            <Select
              value={q.trouble}
              onValueChange={(v) => v && set({ trouble: v as SimRequest['trouble'] })}
              items={TROUBLE}
            >
              <SelectTrigger className="h-7 w-60" aria-label="Trouble at Dhan">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(TROUBLE).map(([v, text]) => (
                  <SelectItem key={v} value={v}>
                    {text}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 border-t border-border pt-3.5">
            <Button type="submit" className={PRESS} disabled={!!wrong || running || busy}>
              {busy ? <Spinner className="size-3.5" /> : <PlayIcon />} Start run
            </Button>
            <Segments
              label="Speed"
              value={q.speed}
              options={speedOptions}
              onChange={(speed) => set({ speed })}
            />
            <span
              className={cn('text-xs', wrong ? 'text-destructive' : 'text-muted-foreground')}
              role="status"
            >
              {running
                ? 'A run is going on: stop it to start another'
                : (wrong ?? SPEEDS.find(([v]) => v === q.speed)?.[2])}
            </span>
          </div>
        </form>
        <Recent disabled={running || busy} available={setup.strategies} onStart={onStart} />
      </div>
      <div className="grid min-w-0 gap-3">
        {q.source === 'sim' && (
          <div className={panel}>
            <h2 className="mb-2.5 text-sm font-medium">Market mood</h2>
            <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
              <MoodCard mood={null} on={q.mood === null} onPick={() => set({ mood: null })} />
              {[
                ['The whole market, one script a day', setup.days] as const,
                ['One mood all day', Object.keys(setup.chances)] as const,
              ].map(([title, names]) => (
                <Fragment key={title}>
                  <p className="col-span-full mt-1.5 text-xs text-muted-foreground">{title}</p>
                  {names.map((m) => (
                    <MoodCard key={m} mood={m} on={q.mood === m} onPick={() => set({ mood: m })} />
                  ))}
                </Fragment>
              ))}
            </div>
            <Tune setup={setup} mood={q.mood} tune={q.tune} onChange={(tune) => set({ tune })} />
          </div>
        )}
        <div className={panel}>
          <h2 className="mb-2.5 text-sm font-medium">Stocks</h2>
          <div className="space-y-2.5">
            {sizes.map(([size, label]) => (
              <div key={size}>
                <p className="mb-1 text-xs text-muted-foreground">{label}</p>
                <div className="flex flex-wrap gap-1.5">
                  {setup.stocks
                    .filter((s) => s.size === size)
                    .map((s) => (
                      <span key={s.symbol} className="rounded border border-border px-1.5 py-0.5 text-xs">
                        {s.symbol} <span className="text-muted-foreground">{sector(s.sector)}</span>
                      </span>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
const sector = (s: string) => (s === 'it' ? 'IT' : s)

function MoodCard({ mood, on, onPick }: { mood: SimMood | null; on: boolean; onPick: () => void }) {
  const { name, say, shape, color } = mood ? look(mood) : { ...MIXED, name: 'Mixed', color: 'currentColor' }
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      className={cn(
        'rounded-md border border-border px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
        PRESS,
        !mood && 'col-span-full',
        on && 'border-accent bg-accent/10',
      )}
    >
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden className="mb-1 block h-7.5 w-full">
        <polyline
          points={shape}
          fill="none"
          stroke={color}
          strokeWidth={1.6}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span className="block text-xs font-medium">{name}</span>
      <span className="block text-[11px] text-muted-foreground">{say}</span>
    </button>
  )
}

function Slider({
  label,
  hint,
  text,
  ...input
}: { label: string; hint?: string; text: string } & React.ComponentProps<'input'>) {
  return (
    <label className={cn('grid gap-0.5 text-xs', input.disabled && 'opacity-40')} title={hint}>
      <span className="flex justify-between gap-2">
        {label} <span className="text-muted-foreground tabular-nums">{text}</span>
      </span>
      <input type="range" className="w-full accent-accent" aria-valuetext={text} {...input} />
    </label>
  )
}

/** Bends the picked market. Only the days played change; the history before them stays normal. */
function Tune({
  setup,
  mood,
  tune,
  onChange,
}: {
  setup: SimSetup
  mood: SimMood | null
  tune: SimTune
  onChange: (t: SimTune) => void
}) {
  const [open, setOpen] = useState(() => isTuned(tune))
  const chances = { ...setup.chances, ...tune.chances }
  const total = Object.values(chances).reduce((a, b) => a + b, 0)
  return (
    <details
      className="mt-3 border-t border-border pt-3"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-medium">
        Tune it
        {isTuned(tune) && <span className="text-xs font-normal text-accent"> · changed</span>}
      </summary>
      <div className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2">
        {DIALS.map(([dial, label, min, max, hint]) => {
          const works = dialWorks(dial, mood)
          return (
            <Slider
              key={dial}
              label={label}
              hint={works ? hint : 'This scripted day sets its own'}
              text={works ? dialText(dial, tune[dial]) : 'Set by the day'}
              min={min}
              max={max}
              step={0.05}
              disabled={!works}
              value={tune[dial]}
              onChange={(e) => onChange({ ...tune, [dial]: Number(e.target.value) })}
            />
          )
        })}
      </div>
      {mood === null && (
        <>
          <p className="mt-4 mb-2 text-xs text-muted-foreground">What goes into the mix</p>
          <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
            {Object.entries(chances).map(([m, v]) => (
              <Slider
                key={m}
                label={look(m).name}
                hint={look(m).say}
                text={total ? `${Math.round((v / total) * 100)}%` : '0%'}
                min={0}
                max={100}
                step={1}
                value={v}
                onChange={(e) => onChange({ ...tune, chances: { ...chances, [m]: Number(e.target.value) } })}
              />
            ))}
          </div>
        </>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className={cn('mt-3', PRESS)}
        disabled={!isTuned(tune)}
        onClick={() => onChange(USUAL)}
      >
        Back to usual
      </Button>
    </details>
  )
}

function Recent({
  disabled,
  available,
  onStart,
}: {
  disabled: boolean
  available: string[]
  onStart: (q: SimRequest) => void
}) {
  const { data: runs = [] } = useQuery({ queryKey: ['simRuns'], queryFn: getSimRuns })
  const [all, setAll] = useState(false)
  return (
    <div className="min-w-0 rounded-md border border-border bg-card">
      <div className="flex items-center justify-between px-4 pt-3.5 pb-1">
        <h2 className="text-sm font-medium">Recent runs</h2>
        {runs.length > 8 && (
          <Button size="xs" variant="ghost" onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${runs.length}`}
          </Button>
        )}
      </div>
      {runs.length ? (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Market</TableHead>
                <TableHead>Strategy</TableHead>
                <TableHead className="text-right">Days</TableHead>
                <TableHead className="text-right">Trades</TableHead>
                <TableHead className="text-right">After costs</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(all ? runs : runs.slice(0, 8)).map((r) => {
                const q = requestOf(r)
                return (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link
                        to="/engine/runs/$runId"
                        params={{ runId: r.id }}
                        className="text-primary hover:underline"
                        title="Open the full run"
                      >
                        {marketName(q)}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {r.strategy}
                      {r.error && <span className="text-destructive"> · crashed</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{q.days}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.summary.trades}</TableCell>
                    <TableCell className={cn('text-right tabular-nums', tone(r.summary.net))}>
                      {money(r.summary.net)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={disabled || !q.strategies.every((s) => available.includes(s))}
                        onClick={() => onStart(q)}
                      >
                        Run again
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="px-4 pb-4 text-sm text-muted-foreground">None yet. Start one above.</p>
      )}
    </div>
  )
}

// --- a run, going on or over ---

function Run({
  state,
  view,
  setView,
  busy,
  onStart,
  onAdd,
}: {
  state: SimState
  view: 'desk' | 'wall'
  setView: (v: 'desk' | 'wall') => void
  busy: boolean
  onStart: (q: SimRequest) => void
  onAdd: () => void
}) {
  const running = going(state)
  const { stocks, strategies } = state
  const [symbol, setSymbol] = useStored<string>('simulator.stock', 'RELIANCE', (v) => typeof v === 'string')
  const [name, setName] = useState('')
  const stock = stocks.find((s) => s.symbol === symbol) ?? stocks[0]
  const strategy = strategies.find((s) => s.name === name) ?? strategies[0]

  // What was just pressed shows at once; the run picks it up a moment later, and its own word then counts.
  const [wanted, setWanted] = useState<{ speed?: number; paused?: boolean; stop?: boolean }>({})
  const speed = wanted.speed ?? state.speed ?? state.settings.speed
  const paused = wanted.paused ?? state.paused ?? false
  const [grid, setGrid] = useState(false)
  const last = useRef(0)
  const control = async (c: typeof wanted) => {
    setWanted((w) => ({ ...w, ...c }))
    const me = ++last.current
    try {
      await controlSim(c)
      // longer than the run takes to notice and the page to hear of it
      await new Promise((r) => setTimeout(r, 1200))
    } catch (e) {
      toast.error((e as Error).message)
    }
    if (last.current === me) setWanted((w) => (w.stop ? { stop: true } : {}))
  }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    const el = e.target as HTMLElement
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
    if (el.closest('input, select, textarea, [contenteditable], [role=dialog], [role=listbox], [role=menu]'))
      return
    const move = (by: number) => {
      const i = stocks.findIndex((s) => s.symbol === stock?.symbol)
      const to = stocks[Math.max(0, Math.min(stocks.length - 1, i + by))]
      if (to) setSymbol(to.symbol)
    }
    if (e.key === ' ') {
      if (!running || el.closest('button, a')) return // a focused button has its own use for Space
      control({ paused: !paused })
    } else if (e.key === 'j') move(1)
    else if (e.key === 'k') move(-1)
    else if (e.key === 'w') setView(view === 'wall' ? 'desk' : 'wall')
    else if (running && SPEEDS[Number(e.key) - 1]) control({ speed: SPEEDS[Number(e.key) - 1][0] })
    else return
    e.preventDefault()
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="space-y-3">
      {running ? (
        <Transport
          state={state}
          trades={strategy}
          speed={speed}
          paused={paused}
          stopping={!!wanted.stop}
          onGrid={() => setGrid(true)}
          onControl={control}
        />
      ) : (
        <Result state={state} busy={busy} onStart={onStart} />
      )}
      <PositionsGrid
        state={state}
        running={running}
        speed={speed}
        paused={paused}
        open={grid}
        onOpenChange={setGrid}
        onControl={control}
        onPick={(s, by) => {
          setSymbol(s)
          setName(by)
          setView('desk')
          setGrid(false)
        }}
      />
      {!stock || !strategy || !state.day ? (
        running && (
          <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground" role="status">
            <Spinner className="size-4" /> Getting the prices and strategies ready…
          </p>
        )
      ) : view === 'wall' ? (
        <Wall
          state={state}
          strategy={strategy}
          onStrategy={setName}
          onOpen={(s) => {
            setSymbol(s)
            setView('desk')
          }}
        />
      ) : (
        <div className="grid items-start gap-3 md:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[16.5rem_minmax(0,1fr)_17rem]">
          <StockList stocks={stocks} strategies={strategies} symbol={stock.symbol} onPick={setSymbol} />
          <div className="grid min-w-0 gap-3">
            <div className="min-w-0 rounded-md border border-border bg-card">
              <StockHead stock={stock} />
              <div className="px-2 pt-1.5 pb-2">
                <ErrorBoundary what="chart" resetKey={stock.symbol}>
                  <SimulatorChart stock={stock} strategy={strategy} day={state.day} />
                </ErrorBoundary>
              </div>
              {stock.moods.length > 0 && (
                <div className="flex flex-wrap gap-x-3 gap-y-1 px-3 pb-2.5 text-[11px] text-muted-foreground">
                  <span>Mood:</span>
                  {[...new Set(stock.moods.map((m) => m[2]))].map(look).map((m) => (
                    <span key={m.name} className="inline-flex items-center gap-1.5">
                      <Swatch color={m.color} /> {m.name}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <Activity
              key={strategy.name}
              strategy={strategy}
              running={running}
              many={strategies.length > 1}
            />
          </div>
          <div className="grid min-w-0 gap-3 md:col-span-full md:grid-cols-2 xl:col-span-1 xl:grid-cols-1">
            {strategies.map((s) => (
              <Account
                key={s.name}
                strategy={s}
                status={s.error ? 'Crashed' : !running ? 'Finished' : paused ? 'Paused' : 'Running'}
                picked={strategies.length > 1 && s.name === strategy.name}
                onPick={strategies.length > 1 ? () => setName(s.name) : undefined}
              />
            ))}
            <button
              type="button"
              onClick={onAdd}
              className={cn(
                'rounded-md border border-dashed border-border p-3.5 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
                PRESS,
              )}
            >
              + Run another strategy on the same market
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Every open position on its own live chart, as many side by side as fit. */
function PositionsGrid({
  state,
  running,
  speed,
  paused,
  open,
  onOpenChange,
  onControl,
  onPick,
}: {
  state: SimState
  running: boolean
  speed: number
  paused: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onControl: (c: { speed?: number; paused?: boolean }) => void
  onPick: (symbol: string, strategy: string) => void
}) {
  const tiles = state.strategies.flatMap((strategy) =>
    strategy.positions.flatMap((position) => {
      const stock = state.stocks.find((s) => s.symbol === position.symbol)
      return stock ? [{ strategy, position, stock }] : []
    }),
  )
  const total = tiles.reduce((sum, t) => sum + t.position.gross, 0)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[calc(100dvh-2rem)] sm:max-w-[calc(100%-2rem)]">
        <DialogHeader className="flex-row flex-wrap items-center gap-x-3 gap-y-1.5">
          <DialogTitle>Open positions · {tiles.length}</DialogTitle>
          {tiles.length > 0 && (
            <span className="tabular-nums">
              <span className={cn('font-semibold', tone(total))}>{money(total)}</span>{' '}
              <span className="text-muted-foreground">before costs</span>
            </span>
          )}
          <span className="flex-1" />
          {state.now != null && <span className="font-mono tabular-nums">{clock(state.now, true)}</span>}
          {running && (
            <>
              <Button
                size="icon-sm"
                variant="outline"
                className={PRESS}
                aria-label={paused ? 'Play' : 'Pause'}
                onClick={() => onControl({ paused: !paused })}
              >
                {paused ? <PlayIcon /> : <PauseIcon />}
              </Button>
              <Segments
                label="Speed"
                value={speed}
                options={speedOptions}
                onChange={(v) => onControl({ speed: v })}
              />
            </>
          )}
        </DialogHeader>
        {tiles.length && state.day ? (
          // flex, not grid: a last row that isn't full stretches across instead of leaving a hole
          <div className="flex min-h-0 flex-1 flex-wrap gap-2 overflow-y-auto p-2">
            {tiles.map(({ strategy, position: p, stock }) => (
              <section
                key={`${strategy.name}/${p.symbol}`}
                aria-label={p.symbol}
                className="flex min-h-56 min-w-[min(100%,18rem)] flex-col rounded-md border border-border bg-card"
                style={{ flex: `1 1 calc(${100 / gridColumns(tiles.length)}% - 0.5rem)` }}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-border px-2.5 py-1.5 tabular-nums">
                  <button
                    type="button"
                    title="Open it on the page"
                    onClick={() => onPick(p.symbol, strategy.name)}
                    className="rounded font-semibold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {p.symbol}
                  </button>
                  <span>{price(p.price)}</span>
                  <span className={pnlClass(change(stock))}>{percent(change(stock))}</span>
                  <span className={cn('ml-auto font-semibold', tone(p.gross))}>{money(p.gross)}</span>
                  <span className="w-full truncate text-[11px] text-muted-foreground">
                    {p.qty > 0 ? 'Bought' : 'Sold'} {Math.abs(p.qty)} at {price(p.avg)}, {clock(p.since)}
                    {state.strategies.length > 1 && ` · ${strategy.name}`}
                  </span>
                </div>
                <div className="relative min-h-0 flex-1">
                  <ErrorBoundary what="chart">
                    <SimulatorChart
                      stock={stock}
                      strategy={strategy}
                      day={state.day!}
                      className="absolute inset-0"
                    />
                  </ErrorBoundary>
                </div>
              </section>
            ))}
          </div>
        ) : (
          <p className="grid flex-1 place-content-center p-6 text-center text-sm text-muted-foreground">
            {running
              ? 'Nothing held right now. A chart appears here as soon as something is bought.'
              : 'The run is over: nothing is held.'}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Transport({
  state,
  trades,
  speed,
  paused,
  stopping,
  onGrid,
  onControl,
}: {
  state: SimState
  trades?: SimStrategy
  speed: number
  paused: boolean
  stopping: boolean
  onGrid: () => void
  onControl: (c: { speed?: number; paused?: boolean; stop?: boolean }) => void
}) {
  const now = state.now
  const from = now == null ? 0 : now - (now % 86400)
  const fills = [
    ...(trades?.trades ?? []).flatMap((t) => [[t[1], t[3], t[0]] as const, [t[2], -t[3], t[0]] as const]),
    ...(trades?.positions ?? []).map((p) => [p.since, p.qty, p.symbol] as const),
  ].filter(([t]) => t >= from)
  return (
    <div className="grid items-center gap-x-4 gap-y-2 rounded-md border border-border bg-card px-3 py-2 md:sticky md:top-2 md:z-10 md:grid-cols-[auto_minmax(12rem,1fr)_auto]">
      <div className="flex items-center gap-2.5">
        <Button
          size="icon"
          className={cn('rounded-full', PRESS)}
          aria-label={paused ? 'Play' : 'Pause'}
          title={`${paused ? 'Play' : 'Pause'} (Space)`}
          onClick={() => onControl({ paused: !paused })}
        >
          {paused ? <PlayIcon /> : <PauseIcon />}
        </Button>
        <span className="font-mono text-lg font-semibold tabular-nums">
          {now == null ? '--:--:--' : clock(now, true)}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">{dayText(state)}</span>
      </div>
      <div className="relative h-6.5">
        <div className="absolute inset-x-0 top-2.5 h-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full origin-left bg-accent"
            style={{ transform: `scaleX(${now == null ? 0 : progress(now)})` }}
          />
        </div>
        {fills.map(([t, qty, sym], i) => (
          <i
            key={i}
            title={`${qty > 0 ? 'Bought' : 'Sold'} ${sym}, ${clock(t)}`}
            className={cn('absolute top-1.5 h-3 w-0.5 rounded-full', qty > 0 ? 'bg-accent' : 'bg-foreground')}
            style={{ left: `${progress(t) * 100}%` }}
          />
        ))}
        <span className="absolute top-4 left-0 text-[10px] text-muted-foreground">09:15</span>
        <span className="absolute top-4 right-0 text-[10px] text-muted-foreground">15:30</span>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button size="sm" variant="outline" className={PRESS} onClick={onGrid}>
          <LayoutGridIcon /> Open positions
          <span className="tabular-nums">{state.strategies.reduce((n, s) => n + s.positions.length, 0)}</span>
        </Button>
        <Segments
          label="Speed"
          value={speed}
          options={speedOptions}
          onChange={(v) => onControl({ speed: v })}
        />
        <Button
          size="sm"
          variant="outline"
          className={PRESS}
          disabled={stopping}
          onClick={() => onControl({ stop: true })}
        >
          {stopping ? 'Stopping…' : 'Stop'}
        </Button>
      </div>
    </div>
  )
}

function Result({
  state,
  busy,
  onStart,
}: {
  state: SimState
  busy: boolean
  onStart: (q: SimRequest) => void
}) {
  const q = { ...state.settings, speed: state.speed ?? state.settings.speed }
  const days = state.day_no ?? 1
  const what =
    state.status === 'failed'
      ? 'The run failed'
      : state.status === 'stopped'
        ? 'Stopped'
        : days === 1
          ? 'Day finished'
          : `${days} days finished`
  return (
    <div className="grid items-center gap-x-4 gap-y-3 rounded-md border border-border bg-card px-4 py-3.5 transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] md:grid-cols-[minmax(0,1fr)_auto] starting:translate-y-1.5 starting:opacity-0 motion-reduce:starting:translate-y-0">
      <div className="min-w-0 space-y-1">
        <h2 className="text-sm font-semibold">
          {what}
          <span className="font-normal text-muted-foreground"> · {marketName(q)}</span>
        </h2>
        {state.error && <p className="text-sm break-words text-destructive">{state.error}</p>}
        {state.strategies.map((s) => {
          const won = s.trades.filter((t) => t[6] - (t[7] ?? 0) > 0).length
          return (
            <p key={s.name} className="text-sm">
              {state.strategies.length > 1 && <span className="font-medium">{s.name} </span>}
              <span className={cn('font-semibold tabular-nums', tone(s.net))}>{money(s.net)}</span> after
              costs
              <span className="text-muted-foreground">
                {' '}
                · {s.trades.length} trades, {won} made money
                {s.refused_count > 0 && ` · ${s.refused_count} buys refused`}
              </span>
              {state.runs[s.name] && (
                <>
                  {' · '}
                  <Link
                    to="/engine/runs/$runId"
                    params={{ runId: state.runs[s.name] }}
                    className="text-primary hover:underline"
                  >
                    Open full run
                  </Link>
                </>
              )}
            </p>
          )
        })}
        {q.source === 'sim' && state.status !== 'failed' && (
          <p className="text-xs text-muted-foreground">
            These prices are made up, so this shows how the strategy behaves, not whether it makes money.
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className={PRESS} disabled={busy} onClick={() => onStart(q)}>
          {q.source === 'sim' && q.days === 1 ? 'Same day again' : 'Same days again'}
        </Button>
        {q.source === 'sim' && (
          <Button
            size="sm"
            className={PRESS}
            disabled={busy}
            onClick={() => onStart({ ...q, seed: newSeed() })}
          >
            New market
          </Button>
        )}
      </div>
    </div>
  )
}

const Swatch = ({ color }: { color: string }) => (
  <span aria-hidden className="size-[7px] shrink-0 rounded-[2px]" style={{ background: color }} />
)
const Held = ({ children }: { children?: React.ReactNode }) => (
  <span className="rounded-[3px] bg-accent/20 px-1 text-[10px] font-semibold text-accent tabular-nums">
    HELD{children}
  </span>
)
const Mood = ({ stock }: { stock: SimStock }) => {
  const m = moodNow(stock)
  return m ? (
    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
      <Swatch color={look(m).color} /> {look(m).name}
    </span>
  ) : (
    <span className="text-[11px] text-muted-foreground">{sector(stock.sector)}</span>
  )
}

/** A line over the session's full width, so it grows to the right as the day goes. */
function Spark({
  values,
  of,
  base,
  className,
}: {
  values: number[]
  of: number
  base?: number | null
  className?: string
}) {
  const all = base == null ? values : [...values, base]
  const hi = Math.max(...all)
  const lo = Math.min(...all)
  const y = (v: number) => 3 + ((hi - v) / (hi - lo || 1)) * 34
  return (
    <svg
      viewBox="0 0 100 40"
      preserveAspectRatio="none"
      aria-hidden
      className={cn('block w-full', className)}
    >
      {base != null && (
        <line
          x1={0}
          x2={100}
          y1={y(base)}
          y2={y(base)}
          stroke="var(--border)"
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        />
      )}
      <polyline
        points={values
          .map((v, i) => `${((i / Math.max(1, of - 1)) * 100).toFixed(1)},${y(v).toFixed(1)}`)
          .join(' ')}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

function StockList({
  stocks,
  strategies,
  symbol,
  onPick,
}: {
  stocks: SimStock[]
  strategies: SimStrategy[]
  symbol: string
  onPick: (s: string) => void
}) {
  const held = new Set(strategies.flatMap((s) => s.positions.map((p) => p.symbol)))
  return (
    <div className="max-h-60 min-w-0 overflow-y-auto rounded-md border border-border bg-card pb-2 md:max-h-none">
      <div className="flex justify-between border-b border-border px-3 py-2 text-xs">
        <span className="font-medium">Stocks</span>
        <span className="text-muted-foreground">{stocks.length}</span>
      </div>
      {sizes.map(([size, label]) => (
        <div key={size}>
          <p className="px-3 pt-2 pb-0.5 text-[11px] text-muted-foreground">{label}</p>
          {stocks
            .filter((s) => s.size === size)
            .map((s) => {
              const c = change(s)
              return (
                <button
                  key={s.symbol}
                  type="button"
                  aria-current={s.symbol === symbol}
                  onClick={() => onPick(s.symbol)}
                  className={cn(
                    'grid w-full grid-cols-[minmax(0,1fr)_3.25rem_4.25rem] items-center gap-2 border-l-2 border-transparent py-1 pr-3 pl-2.5 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                    s.symbol === symbol && 'border-accent bg-accent/10',
                  )}
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-1 text-xs">
                      <span className="truncate">{s.symbol}</span>
                      {held.has(s.symbol) && <Held />}
                    </span>
                    <Mood stock={s} />
                  </span>
                  <Spark values={s.bars.map((b) => b[4])} of={75} className={cn('h-6', pnlClass(c))} />
                  <span className="text-right text-xs leading-tight tabular-nums">
                    {price(s.price)}
                    <span className={cn('block text-[11px]', pnlClass(c))}>{percent(c)}</span>
                  </span>
                </button>
              )
            })}
        </div>
      ))}
    </div>
  )
}

function StockHead({ stock }: { stock: SimStock }) {
  const c = change(stock)
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border px-3 py-2 text-xs">
      <span className="font-semibold">{stock.symbol}</span>
      <span className="text-muted-foreground">
        {SIZES[stock.size].slice(0, -1)} · {sector(stock.sector)}
      </span>
      <span className="tabular-nums">{price(stock.price)}</span>
      <span className={cn('tabular-nums', pnlClass(c))}>{percent(c)}</span>
      <span className="flex-1" />
      {stock.moods.length > 0 && <Mood stock={stock} />}
    </div>
  )
}

type Tab = 'positions' | 'trades' | 'log'
const TABS: [Tab, string][] = [
  ['positions', 'Positions'],
  ['trades', 'Trades'],
  ['log', 'Strategy log'],
]

function Activity({
  strategy: s,
  running,
  many,
}: {
  strategy: SimStrategy
  running: boolean
  many: boolean
}) {
  const [picked, setPicked] = useState<Tab | null>(null)
  const tab = picked ?? (running ? 'positions' : 'trades')
  const log = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  // follow the log unless you scrolled up to read
  useEffect(() => {
    if (tab === 'log' && atEnd.current && log.current) log.current.scrollTop = log.current.scrollHeight
  }, [tab, s.log])
  const trades = useMemo(() => s.trades.toReversed(), [s.trades])
  const empty = (text: string) => (
    <p className="px-3 py-9 text-center text-xs text-muted-foreground">{text}</p>
  )
  const right = 'text-right tabular-nums'
  return (
    <div className="min-w-0 rounded-md border border-border bg-card">
      <div className="flex items-center gap-1 border-b border-border px-2">
        <div role="tablist" aria-label="Activity" className="flex">
          {TABS.map(([t, text]) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setPicked(t)}
              className={cn(
                'relative h-9 px-2.5 text-xs whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                tab === t
                  ? 'font-medium after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {text}
            </button>
          ))}
        </div>
        {many && <span className="ml-auto truncate pr-1 text-xs text-muted-foreground">{s.name}</span>}
      </div>
      <div
        ref={log}
        className="h-52 overflow-auto"
        onScroll={(e) => {
          const el = e.currentTarget
          atEnd.current = el.scrollTop + el.clientHeight > el.scrollHeight - 20
        }}
      >
        {tab === 'positions' &&
          (s.positions.length ? (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Stock</TableHead>
                  <TableHead className="text-right">Shares</TableHead>
                  <TableHead className="text-right">Bought at</TableHead>
                  <TableHead className="text-right">Now</TableHead>
                  <TableHead className="text-right">Since</TableHead>
                  <TableHead className="text-right">Before costs</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {s.positions.map((p) => (
                  <TableRow key={p.symbol}>
                    <TableCell>{p.symbol}</TableCell>
                    <TableCell className={right}>{p.qty}</TableCell>
                    <TableCell className={right}>{price(p.avg)}</TableCell>
                    <TableCell className={right}>{price(p.price)}</TableCell>
                    <TableCell className={right}>{clock(p.since)}</TableCell>
                    <TableCell className={cn(right, tone(p.gross))}>{money(p.gross)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            empty(running ? 'Nothing held right now' : 'Everything was closed by 15:20')
          ))}
        {tab === 'trades' &&
          (trades.length ? (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Stock</TableHead>
                  <TableHead className="text-right">Shares</TableHead>
                  <TableHead className="text-right">In</TableHead>
                  <TableHead className="text-right">Out</TableHead>
                  <TableHead className="text-right">Before costs</TableHead>
                  <TableHead className="text-right">Costs</TableHead>
                  <TableHead className="text-right">After costs</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {trades.slice(0, 200).map((t, i) => {
                  const cost = t[7] ?? 0
                  return (
                    <TableRow key={trades.length - i}>
                      <TableCell>{t[0]}</TableCell>
                      <TableCell className={right}>{t[3]}</TableCell>
                      <TableCell className={right}>
                        {price(t[4])} <span className="text-muted-foreground">{clock(t[1])}</span>
                      </TableCell>
                      <TableCell className={right}>
                        {price(t[5])} <span className="text-muted-foreground">{clock(t[2])}</span>
                      </TableCell>
                      <TableCell className={cn(right, tone(t[6]))}>{money(t[6])}</TableCell>
                      <TableCell className={right}>{money(cost, false)}</TableCell>
                      <TableCell className={cn(right, tone(t[6] - cost))}>{money(t[6] - cost)}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          ) : (
            empty(running ? 'No trades closed yet' : 'No trades')
          ))}
        {tab === 'log' &&
          (s.log.length ? (
            <pre className="px-3 py-2 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap">
              {s.log.map((line, i) => (
                <div key={i} className={line.includes('RISK') ? 'text-warning' : undefined}>
                  {line}
                </div>
              ))}
            </pre>
          ) : (
            empty('It has printed nothing yet')
          ))}
      </div>
    </div>
  )
}

function Meter({ label, text, share, warn }: { label: string; text: string; share: number; warn?: boolean }) {
  return (
    <>
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{text}</span>
      <span className="col-span-full mb-1 h-1 overflow-hidden rounded-full bg-muted">
        <span
          className={cn('block h-full origin-left', warn ? 'bg-warning' : 'bg-accent')}
          style={{ transform: `scaleX(${Math.max(0, Math.min(1, share || 0))})` }}
        />
      </span>
    </>
  )
}

function Account({
  strategy: s,
  status,
  picked,
  onPick,
}: {
  strategy: SimStrategy
  status: string
  picked: boolean
  onPick?: () => void
}) {
  const lost = Math.max(0, -s.day_net)
  return (
    <div className={cn('min-w-0 rounded-md border border-border bg-card', picked && 'border-accent')}>
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 text-xs">
        {onPick ? (
          <button
            type="button"
            aria-pressed={picked}
            title="Show its trades and log"
            onClick={onPick}
            className="truncate rounded font-semibold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {s.name}
          </button>
        ) : (
          <span className="truncate font-semibold">{s.name}</span>
        )}
        <span className={s.error ? 'text-destructive' : 'text-muted-foreground'}>{status}</span>
      </div>
      <div className="p-3 text-xs">
        <p className={cn('text-[22px] leading-tight font-semibold tabular-nums', tone(s.net))}>
          {money(s.net)}
        </p>
        <p className="text-muted-foreground tabular-nums">after {money(s.costs, false)} costs</p>
        <Spark
          values={s.equity.length > 1 ? s.equity.map((e) => e[1]) : [0, 0]}
          of={Math.max(75, s.equity.length)}
          base={0}
          className={cn('my-2 h-13', tone(s.net) || 'text-muted-foreground')}
        />
        <div className="grid grid-cols-[1fr_auto] gap-x-2.5 gap-y-1 tabular-nums">
          <Meter
            label="Buying power used"
            text={`${money(s.used, false)} of ${money(s.buying_power, false)}`}
            share={s.used / s.buying_power}
          />
          {!!s.max_loss && (
            <Meter
              warn
              label="Daily loss limit"
              text={`${money(lost, false)} of ${money(s.max_loss, false)}`}
              share={lost / s.max_loss}
            />
          )}
          <span className="text-muted-foreground">Trades closed</span>
          <span className="text-right font-medium">{s.trades.length}</span>
          <span className="text-muted-foreground">Open now</span>
          <span className="text-right font-medium">{s.positions.length}</span>
        </div>
        {s.refused_count > 0 && (
          <p className="mt-2.5 rounded-md border border-warning/30 bg-warning/10 px-2.5 py-2">
            {s.refused_count} {s.refused_count === 1 ? 'buy' : 'buys'} refused by its own limits:{' '}
            {s.refused.map(([why, n]) => (s.refused.length > 1 ? `${why} (${n})` : why)).join(', ')}
          </p>
        )}
        {s.error && (
          <p className="mt-2.5 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-2 break-words">
            {s.error.message}
            {s.error.file && ` · ${s.error.file}${s.error.line ? `, line ${s.error.line}` : ''}`}
          </p>
        )}
      </div>
    </div>
  )
}

function Wall({
  state,
  strategy: s,
  onStrategy,
  onOpen,
}: {
  state: SimState
  strategy: SimStrategy
  onStrategy: (name: string) => void
  onOpen: (symbol: string) => void
}) {
  const held = new Map(s.positions.map((p) => [p.symbol, p.gross]))
  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-md border border-border bg-card px-3 py-2.5 text-xs text-muted-foreground tabular-nums">
        {state.strategies.length > 1 ? (
          <Segments
            label="Strategy"
            value={s.name}
            onChange={onStrategy}
            options={state.strategies.map((x) => [x.name, x.name])}
          />
        ) : (
          <span className="font-semibold text-foreground">{s.name}</span>
        )}
        <span>
          <span className={cn('font-semibold text-foreground', tone(s.net))}>{money(s.net)}</span> after costs
        </span>
        {[
          [s.positions.length, 'open'],
          [s.trades.length, 'closed'],
          [s.refused_count, 'buys refused'],
        ].map(([n, text]) => (
          <span key={text}>
            <span className="font-semibold text-foreground">{n}</span> {text}
          </span>
        ))}
      </div>
      {sizes.map(([size, label]) => (
        <div key={size}>
          <p className="mb-1.5 text-[11px] text-muted-foreground">{label}</p>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
            {state.stocks
              .filter((x) => x.size === size)
              .map((x) => {
                const c = change(x)
                const h = held.get(x.symbol)
                return (
                  <button
                    key={x.symbol}
                    type="button"
                    onClick={() => onOpen(x.symbol)}
                    className={cn(
                      'min-w-0 rounded-md border border-border bg-card px-2.5 py-2 text-left outline-none hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring',
                      PRESS,
                      h != null && 'border-accent/55',
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-semibold">
                      <span className="truncate">{x.symbol}</span>
                      {h != null && <Held> {money(h)}</Held>}
                    </span>
                    <Spark
                      values={x.bars.map((b) => b[4])}
                      of={75}
                      base={x.prev}
                      className={cn('my-1.5 h-15', pnlClass(c))}
                    />
                    <span className="flex flex-wrap justify-between gap-x-2 text-[11px] tabular-nums">
                      <span>
                        {price(x.price)} <span className={pnlClass(c)}>{percent(c)}</span>
                      </span>
                      <Mood stock={x} />
                    </span>
                  </button>
                )
              })}
          </div>
        </div>
      ))}
    </div>
  )
}
