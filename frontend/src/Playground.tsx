// Algo engine > Python playground: Dhan Cloud strategies written here, run unchanged on past days
// (app/core/playground.py), results by stock, then copied out to Dhan Cloud as they are.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeftIcon,
  Maximize2Icon,
  Minimize2Icon,
  PlayIcon,
  SquareIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import CodeEditor from '@/components/CodeEditor'
import SeriesChart from '@/components/charts/SeriesChart'
import { seriesColor } from '@/components/charts/colors'
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Kbd,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsIndicator,
  TabsList,
  TabsTab,
  Textarea,
} from '@/design-system'
import { istTime, runSheets } from '@/lib/engine'
import type { RunTrade } from '@/lib/engine'
import { fmt, inr } from '@/lib/format'
import { DHAN_FILLS, byStock, parseBatch, placeholders, runKey } from '@/lib/playground'
import type { BatchRun } from '@/lib/playground'
import { cn } from '@/lib/utils'
import {
  copyPlaygroundScript,
  getEngineRun,
  getEngineRuns,
  getPlaygroundIds,
  getPlaygroundScript,
  getPlaygroundScripts,
  runPlayground,
  savePlaygroundScript,
} from '@/services/api'
import type { EngineRun, PlaygroundCodeError, PlaygroundScript } from '@/services/api'
import { SymbolChips, SymbolPicker, useStored } from './Engine'
import { dedupe, points } from './EngineRunPage'
import { ExecutionsChart, ExportMenu, pnlClass } from './engineUi'
import { MissingDays, WorthCard } from './RunInsights'
import { DhanSteps } from './DhanSteps'
import PlaygroundRuns from './PlaygroundRuns'
import { BundleSetup, MorningBundleDialog, useTodaysBundles } from './MorningBundle'

const VARS = 'Variables'
const DAYS = [10, 20, 50, 100]
const NOTE: Record<string, string> = {
  ACCESS_TOKEN: 'Dhan fills this in',
  CLIENT_ID: 'Dhan fills this in',
  SYMBOLS: 'From the stocks you picked',
  PAPER: 'On Dhan, only 0 places real orders. Here every order goes to the pretend Dhan.',
}
/** the script being edited; it carries its own name, so a late save can't land on another script */
type Draft = PlaygroundScript
type Running = {
  day: number
  of: number
  abort: AbortController
  batch?: { at: number; of: number; label: string }
}

const signed = (v: number) =>
  (Math.round(v) < 0 ? '−₹' : Math.round(v) > 0 ? '+₹' : '₹') + fmt(Math.abs(v), 0)
const day = (t: number) => istTime(t).slice(0, 10)

export default function Playground() {
  const qc = useQueryClient()
  const { data: names = [], isLoading } = useQuery({
    queryKey: ['playgroundScripts'],
    queryFn: getPlaygroundScripts,
  })
  const [stored, setName] = useStored<string>('playground.script', '', (v) => typeof v === 'string')
  const name = names.includes(stored) ? stored : (names[0] ?? '')
  const [symbols, setSymbols] = useStored<string[]>('playground.symbols', [], Array.isArray)
  const [days, setDays] = useStored<number>('playground.days', 20, (v) => DAYS.includes(v as number))
  const [slippage, setSlippage] = useStored<number>('playground.slippage', 2, (v) => typeof v === 'number')

  const { data: script } = useQuery({
    queryKey: ['playgroundScript', name],
    queryFn: () => getPlaygroundScript(name),
    enabled: !!name,
    staleTime: Infinity,
  })
  const [draft, setDraft] = useState<Draft | null>(null)
  const [file, setFile] = useState('strategy.py')
  useEffect(() => {
    if (!script) return
    // only on opening a script: a save refreshing the cache must not undo what was typed meanwhile
    setDraft((d) => (d && d.name === script.name ? d : script))
    setFile((f) =>
      f === VARS || f in script.files ? f : 'strategy.py' in script.files ? 'strategy.py' : 'main.py',
    )
  }, [script])

  // saved a moment after the last keystroke
  const [saving, setSaving] = useState<'saved' | 'saving' | 'failed'>('saved')
  const pending = useRef<Promise<unknown> | null>(null)
  const save = useRef<() => Promise<unknown>>(async () => {})
  save.current = async () => {
    if (!draft) return
    setSaving('saving')
    try {
      // the cache must hold what was saved: coming back to this script reads it
      qc.setQueryData(['playgroundScript', draft.name], await savePlaygroundScript(draft))
      setSaving('saved')
    } catch (e) {
      setSaving('failed')
      toast.error(`Not saved: ${(e as Error).message}`)
      throw e
    }
  }
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const edit = (next: Draft) => {
    setDraft(next)
    setSaving('saving')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => (pending.current = save.current()), 600)
  }
  const flush = async () => {
    clearTimeout(timer.current)
    if (saving !== 'saved') await save.current()
    await pending.current
  }
  const pick = async (next: string) => {
    if (next === name) return
    try {
      await flush()
    } catch {
      return
    }
    setDraft(null)
    setError(null)
    setPicked(null)
    setName(next)
  }

  // this script's runs, newest first; the one shown is the newest unless one was just picked
  const { data: allRuns = [] } = useQuery({ queryKey: ['engineRuns'], queryFn: getEngineRuns })
  const runs = allRuns.filter((r) => r.id.startsWith('pg-') && r.strategy === name)
  const [picked, setPicked] = useState<string | null>(null)
  const shownId = picked && runs.some((r) => r.id === picked) ? picked : runs[0]?.id
  const { data: run } = useQuery({
    queryKey: ['engineRun', shownId],
    queryFn: () => getEngineRun(shownId!),
    enabled: !!shownId,
    staleTime: Infinity,
  })
  const before = runs[runs.findIndex((r) => r.id === shownId) + 1]

  const [running, setRunning] = useState<Running | null>(null)
  // the code and its latest run, or every run of the script (PlaygroundRuns)
  const [screen, setScreen] = useStored<'code' | 'runs'>(
    'playground.screen',
    'code',
    (v) => v === 'code' || v === 'runs',
  )
  const [error, setError] = useState<PlaygroundCodeError | null>(null)
  // results fill the window; Esc puts them back beside the code
  const [full, setFull] = useState(false)
  useEffect(() => {
    if (!full) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && setFull(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [full])
  /** Runs each job in turn (one, from the bar above, or an imported batch); Stop ends them all. */
  const runJobs = async (jobs: BatchRun[], batch: boolean) => {
    if (running || !draft) return
    try {
      await flush()
    } catch {
      return
    }
    const abort = new AbortController()
    const batchId = batch ? `imp-${Date.now().toString(36)}` : undefined
    setError(null)
    let last: string | null = null
    try {
      for (const [i, job] of jobs.entries()) {
        if (abort.signal.aborted) break
        setRunning({
          day: 0,
          of: job.days,
          abort,
          batch: batch ? { at: i + 1, of: jobs.length, label: job.label } : undefined,
        })
        const e = await runPlayground(
          batch
            ? { script: name, ...job, batch: batchId, collection: jobs[0].collection }
            : { script: name, symbols: job.symbols, days: job.days, slippage_bps: job.slippage_bps },
          (d, of) => setRunning((r) => r && { ...r, day: d, of }),
          abort.signal,
        )
        if (e.type === 'done') last = e.run.id
        else if (e.type === 'error') {
          setError(e)
          if (e.file && e.file in draft.files) setFile(e.file)
          break
        } else toast.error(batch ? `${job.label}: ${e.message}` : e.message)
      }
    } catch (e) {
      if (!abort.signal.aborted) toast.error((e as Error).message)
    } finally {
      if (last) {
        await qc.invalidateQueries({ queryKey: ['engineRuns'] })
        setPicked(last)
        if (batch) setScreen('runs')
      }
      setRunning(null)
    }
  }
  const start = () => {
    if (!symbols.length) return void toast.error('Pick at least one stock')
    return runJobs([{ label: '', symbols, days, slippage_bps: slippage, params: {} }], false)
  }

  const copy = useMutation({
    mutationFn: async (to: string) => {
      await flush()
      return copyPlaygroundScript(name, to)
    },
    onSuccess: async (s) => {
      await qc.invalidateQueries({ queryKey: ['playgroundScripts'] })
      await pick(s.name)
      toast.success(`Copied to ${s.name}`)
    },
    onError: (e) => toast.error(e.message),
  })

  const now = draft && runKey({ ...draft, symbols, days, slippage })
  const ranKey =
    run?.playground &&
    runKey({
      files: run.playground.files,
      requirements: run.playground.requirements,
      vars: run.playground.vars,
      symbols: run.playground.symbols ?? run.symbols,
      days: run.playground.days,
      slippage: run.slippage_bps ?? 2,
    })

  if (isLoading) return <Spinner className="size-4" />
  if (!names.length)
    return (
      <p className="text-sm text-muted-foreground">
        No scripts yet. Put a folder with a <code>main.py</code> in Stoklore's <code>playground/</code>{' '}
        folder, then reload.
      </p>
    )

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Select value={name} onValueChange={(v) => v && pick(v as string)}>
          <SelectTrigger size="sm" className="min-w-44 font-medium">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {names.map((n) => (
              <SelectItem key={n} value={n}>
                {n}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <CopyScript onCopy={(to) => copy.mutate(to)} busy={copy.isPending} />
        <span
          className={cn('text-xs', saving === 'failed' ? 'text-destructive' : 'text-muted-foreground')}
          role="status"
        >
          {saving === 'saved' ? 'Saved' : saving === 'saving' ? 'Saving…' : 'Not saved'}
        </span>
        <span className="inline-flex rounded-md border border-border p-0.5">
          {(['code', 'runs'] as const).map((v) => (
            <Button
              key={v}
              size="xs"
              variant={screen === v ? 'secondary' : 'ghost'}
              aria-pressed={screen === v}
              onClick={() => setScreen(v)}
            >
              {v === 'code' ? 'Code' : `Runs${runs.length ? ` · ${runs.length}` : ''}`}
            </Button>
          ))}
        </span>
        <span className="flex-1" />
        <ImportRuns script={name} disabled={!draft || !!running} onRun={(jobs) => runJobs(jobs, true)} />
        <TodaysBundle script={name} />
        {draft && <DhanSheet draft={draft} symbols={symbols} tested={!!ranKey && ranKey === now && !error} />}
        {running ? (
          <Button size="sm" variant="outline" onClick={() => running.abort.abort()}>
            <SquareIcon /> Stop
          </Button>
        ) : (
          <Button size="sm" onClick={start} disabled={!draft}>
            <PlayIcon /> Run <Kbd className="ml-1">⌘↵</Kbd>
          </Button>
        )}
      </div>

      {screen === 'runs' && !running ? (
        <PlaygroundRuns script={name} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border border-border bg-card px-3 py-2">
            <SymbolPicker value={symbols} onChange={setSymbols} />
            <span className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Last</span>
              <span className="inline-flex rounded-md border border-border p-0.5">
                {DAYS.map((d) => (
                  <Button
                    key={d}
                    size="xs"
                    variant={days === d ? 'secondary' : 'ghost'}
                    aria-pressed={days === d}
                    onClick={() => setDays(d)}
                  >
                    {d} days
                  </Button>
                ))}
              </span>
            </span>
            <label className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Slippage, bps a side</span>
              <Input
                className="h-7 w-16 text-right tabular-nums"
                inputMode="decimal"
                defaultValue={slippage}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  if (e.target.value !== '' && v >= 0 && v <= 100) setSlippage(v)
                }}
              />
            </label>
          </div>
          <SymbolChips value={symbols} onChange={setSymbols} />
          <MissingDays symbols={symbols} days={days} />

          <div className="grid gap-3 lg:h-[max(560px,calc(100vh-17rem))] lg:grid-cols-[minmax(0,46fr)_minmax(0,54fr)]">
            <section
              aria-label="Code"
              className="flex h-[70vh] min-h-0 flex-col overflow-hidden rounded-md border border-border lg:h-auto"
            >
              <div
                role="tablist"
                className="flex flex-none gap-4 overflow-x-auto border-b border-border bg-card px-3"
              >
                {[...Object.keys(draft?.files ?? {}), VARS].map((f) => (
                  <button
                    key={f}
                    role="tab"
                    aria-selected={file === f}
                    onClick={() => setFile(f)}
                    className={cn(
                      'relative h-9 whitespace-nowrap text-xs',
                      file === f
                        ? 'font-medium text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {f}
                  </button>
                ))}
              </div>
              {draft && file !== VARS && file in draft.files ? (
                <div className="min-h-0 flex-1">
                  <CodeEditor
                    file={`${name}/${file}`}
                    value={draft.files[file]}
                    onChange={(v) => edit({ ...draft, files: { ...draft.files, [file]: v } })}
                    onRun={start}
                    badLineAt={error?.file === file ? error.line : null}
                  />
                </div>
              ) : draft ? (
                <Variables draft={draft} onChange={edit} />
              ) : (
                <Spinner className="m-4 size-4" />
              )}
              {draft && file !== VARS && (
                <div className="flex flex-none gap-4 border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
                  <span>{(draft.files[file] ?? '').split('\n').length} lines</span>
                  <span>Python 3.11</span>
                </div>
              )}
            </section>

            <section
              aria-label="Results"
              className={cn(
                'flex min-h-0 flex-col overflow-hidden bg-card',
                full ? 'fixed inset-0 z-50' : 'h-[70vh] rounded-md border border-border lg:h-auto',
              )}
            >
              {running ? (
                <div className="grid flex-1 place-content-center justify-items-center gap-3 p-6 text-center">
                  {running.batch && (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Run {running.batch.at} of {running.batch.of} · {running.batch.label}
                    </p>
                  )}
                  <p className="font-medium tabular-nums" role="status">
                    {running.day ? `Day ${running.day} of ${running.of}` : 'Loading bars…'}
                  </p>
                  <div className="h-1 w-64 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full origin-left bg-accent transition-transform duration-200 ease-out"
                      style={{ transform: `scaleX(${running.of ? running.day / running.of : 0})` }}
                    />
                  </div>
                </div>
              ) : error ? (
                <CodeError error={error} onGo={() => error.file && setFile(error.file)} />
              ) : run ? (
                <Results
                  key={run.id}
                  run={run}
                  before={before?.summary.net}
                  stale={ranKey !== now}
                  onRun={start}
                  runs={runs.map((r) => ({ id: r.id, created: r.created, net: r.summary.net }))}
                  onPick={setPicked}
                  full={full}
                  onFull={() => setFull((f) => !f)}
                />
              ) : (
                <div className="grid flex-1 place-content-center justify-items-center gap-2 p-6 text-center">
                  <p className="font-medium">Run it to see how each stock did</p>
                  <p className="max-w-sm text-sm text-muted-foreground">
                    The files run as they are over the last {days} days of collected bars, with a pretend
                    Dhan. No real order can be placed.
                  </p>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}

const BATCH_EXAMPLE = `{
  "common": { "days": 120, "slippage_bps": 2, "params": { "risk_rs": 500 }, "symbols": ["INFY", "TCS"] },
  "runs": [
    { "name": "baseline" },
    { "name": "target_r 1.5", "params": { "target_r": 1.5 } }
  ]
}`

/** Paste a batch of runs (same stocks, different settings) and run them one after another. */
function ImportRuns({
  script,
  disabled,
  onRun,
}: {
  script: string
  disabled: boolean
  onRun: (jobs: BatchRun[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useStored<string>('playground.batch', '', (v) => typeof v === 'string')
  const parsed = useMemo(() => {
    if (!text.trim()) return null
    try {
      return { jobs: parseBatch(text, script) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [text, script])
  return (
    <>
      <Button size="sm" variant="ghost" disabled={disabled} onClick={() => setOpen(true)}>
        Import runs
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[min(640px,95vw)] !max-w-[95vw]">
          <DialogHeader>
            <DialogTitle>Import runs</DialogTitle>
            <p className="text-xs text-muted-foreground">
              Paste JSON. Each run uses <code>common</code> plus its own fields; <code>params</code> are set
              in <code>PARAMS</code> for that run only, so the saved script doesn't change.
            </p>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <Textarea
              autoFocus
              rows={14}
              spellCheck={false}
              className="font-mono text-xs"
              placeholder={BATCH_EXAMPLE}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {parsed && 'error' in parsed && (
              <p className="text-xs text-destructive" role="alert">
                {parsed.error}
              </p>
            )}
            {parsed && 'jobs' in parsed && (
              <ol className="space-y-0.5 text-xs text-muted-foreground">
                {parsed.jobs!.map((j) => (
                  <li key={j.label} className="tabular-nums">
                    <span className="font-medium text-foreground">{j.label}</span> · {j.symbols.length} stocks
                    · {j.days} days
                    {Object.keys(j.params).length > 0 &&
                      ` · ${Object.entries(j.params)
                        .map(([k, v]) => `${k}=${v}`)
                        .join(' ')}`}
                  </li>
                ))}
              </ol>
            )}
            <div className="flex justify-end">
              <Button
                size="sm"
                disabled={!parsed || !('jobs' in parsed)}
                onClick={() => {
                  if (parsed && 'jobs' in parsed) {
                    setOpen(false)
                    onRun(parsed.jobs!)
                  }
                }}
              >
                <PlayIcon /> Run {parsed && 'jobs' in parsed ? parsed.jobs!.length : ''}
              </Button>
            </div>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  )
}

function CopyScript({ onCopy, busy }: { onCopy: (name: string) => void; busy: boolean }) {
  const [to, setTo] = useState('')
  const ok = /^[A-Za-z0-9_-]{1,60}$/.test(to)
  return (
    <Popover>
      <PopoverTrigger render={<Button size="sm" variant="ghost" disabled={busy} />}>Duplicate</PopoverTrigger>
      <PopoverContent className="w-72 space-y-2">
        <p className="text-xs text-muted-foreground">
          A copy of every file, to change without touching this one.
        </p>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (ok) onCopy(to)
          }}
        >
          <Input
            autoFocus
            placeholder="new_name"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="h-8"
          />
          <Button size="sm" type="submit" disabled={!ok || busy}>
            Copy
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}

function Variables({ draft, onChange }: { draft: Draft; onChange: (d: Draft) => void }) {
  const names = placeholders(draft.files)
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-36">Name</TableHead>
            <TableHead className="w-[42%]">Value</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {names.map((k) => (
            <TableRow key={k} className="hover:bg-transparent">
              <TableCell className="align-top font-mono text-xs">{k}</TableCell>
              <TableCell className="align-top">
                {DHAN_FILLS.includes(k) || k === 'SYMBOLS' ? (
                  <span className="text-xs text-muted-foreground">Not needed here</span>
                ) : (
                  <Input
                    aria-label={k}
                    className="h-7 font-mono text-xs"
                    value={draft.vars[k] ?? ''}
                    onChange={(e) => onChange({ ...draft, vars: { ...draft.vars, [k]: e.target.value } })}
                  />
                )}
              </TableCell>
              <TableCell className="align-top text-xs whitespace-normal text-muted-foreground">
                {NOTE[k] ?? ''}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="space-y-1.5 p-3">
        <p className="text-sm font-medium">Packages</p>
        <p className="text-xs text-muted-foreground">
          One a line, with its version. Goes in Dhan's Dependencies tab. Here, scripts can use requests,
          pandas, numpy and dhanhq.
        </p>
        <Textarea
          aria-label="Packages"
          rows={3}
          className="font-mono text-xs"
          value={draft.requirements}
          onChange={(e) => onChange({ ...draft, requirements: e.target.value })}
        />
      </div>
    </div>
  )
}

function CodeError({ error, onGo }: { error: PlaygroundCodeError; onGo: () => void }) {
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-auto p-4">
      <div>
        <p className="font-medium">
          {error.file ? `${error.file} stopped on line ${error.line}` : 'The script stopped'}, on{' '}
          {day(error.day)}
        </p>
        <p className="mt-0.5 text-sm">{error.message}</p>
      </div>
      {error.file && (
        <Button size="sm" onClick={onGo}>
          Go to line {error.line}
        </Button>
      )}
      <pre className="overflow-auto rounded-md border border-border bg-background p-3 text-xs leading-5">
        {error.traceback}
      </pre>
      {error.log.trim() && (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">What it printed that day</summary>
          <pre className="mt-2 overflow-auto rounded-md border border-border bg-background p-3 text-xs leading-5">
            {error.log.slice(-20000)}
          </pre>
        </details>
      )}
    </div>
  )
}

function Results({
  run,
  before,
  stale,
  onRun,
  runs,
  onPick,
  full,
  onFull,
}: {
  run: EngineRun
  before?: number
  stale: boolean
  onRun: () => void
  runs: { id: string; created: string; net: number }[]
  onPick: (id: string) => void
  full: boolean
  onFull: () => void
}) {
  const [tab, setTab] = useState('stocks')
  const [stock, setStock] = useState<string | null>(null)
  const [focus, setFocus] = useState<RunTrade | null>(null)
  const pg = run.playground
  const asked = pg?.symbols ?? run.symbols
  const { rows, all } = useMemo(() => byStock(run.trades as RunTrade[], asked), [run, asked])
  const open = (sym: string, t: RunTrade | null = null) => {
    setTab('stocks')
    setStock(sym)
    setFocus(t)
  }
  const stockRun = useMemo(
    () => (stock ? { ...run, trades: run.trades.filter((t) => t[0] === stock) } : null),
    [run, stock],
  )
  const s = run.summary
  return (
    <>
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as string)}
        className="flex flex-none flex-row items-center justify-between border-b border-border px-3"
      >
        <TabsList variant="line">
          <TabsTab value="stocks">By stock</TabsTab>
          <TabsTab value="trades">Trades {s.trades}</TabsTab>
          <TabsTab value="log">Log</TabsTab>
          <TabsIndicator />
        </TabsList>
        <span className="flex-1" />
        <ExportMenu
          name={`${run.strategy}-${run.id}`}
          csvSheet={1}
          sheets={() => [
            ...runSheets(run as Parameters<typeof runSheets>[0]),
            {
              sheet: 'By stock after costs',
              headers: ['Stock', 'Trades', 'Won', 'Before costs', 'Costs', 'After costs'],
              rows: rows.map((r) => [r.symbol, r.trades, r.won, r.gross, r.costs, r.net]),
            },
          ]}
        />
        <Button
          size="sm"
          variant="ghost"
          onClick={onFull}
          title={full ? 'Back beside the code (Esc)' : 'Fill the window'}
        >
          {full ? <Minimize2Icon /> : <Maximize2Icon />} {full ? 'Exit full screen' : 'Full screen'}
        </Button>
      </Tabs>
      {stale && (
        <div
          role="status"
          className="flex flex-none flex-wrap items-center gap-x-3 border-b border-border bg-warning/10 px-4 py-2 text-xs"
        >
          You changed something after this run.
          <button className="text-accent hover:underline" onClick={onRun}>
            Run again
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'stocks' && !stock && (
          <div className="space-y-4 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {pg?.days ?? s.days} days · {istTime(s.from).slice(0, 10)} to {istTime(s.to).slice(0, 10)} ·
                slippage {fmt(run.slippage_bps ?? 0, 1)} bps
              </span>
              <span className="flex items-center gap-3">
                {runs.length > 1 && (
                  <Select value={run.id} onValueChange={(v) => v && onPick(v as string)}>
                    <SelectTrigger size="sm" className="h-7 text-xs">
                      <SelectValue>
                        {() => `Run of ${istTime(Date.parse(run.created) / 1000 + 19800)}`}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {runs.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {istTime(Date.parse(r.created) / 1000 + 19800)} · {signed(r.net)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <Link
                  to="/engine/runs/$runId"
                  params={{ runId: run.id }}
                  className="text-accent hover:underline"
                >
                  Full report
                </Link>
              </span>
            </div>
            <WorthCard gross={s.gross} costs={s.costs} net={s.net} trades={s.trades} />
            {before != null && (
              <p className="text-xs text-muted-foreground tabular-nums">
                {signed(s.net - before).replace(/^[+−]/, '')} {s.net >= before ? 'better' : 'worse'} than the
                run before
              </p>
            )}
            <Notices run={run} />
            {run.equity.length > 1 && (
              <div className="h-44">
                <SeriesChart
                  fill
                  format={inr}
                  datasets={[
                    {
                      key: 'After costs, running total',
                      color: seriesColor(0),
                      points: points(dedupe(run.equity)),
                    },
                  ]}
                />
              </div>
            )}
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Stock</TableHead>
                  <TableHead className="text-right">Days</TableHead>
                  <TableHead className="text-right">Trades</TableHead>
                  <TableHead className="text-right">Won</TableHead>
                  <TableHead className="text-right">Before costs</TableHead>
                  <TableHead className="text-right">Costs</TableHead>
                  <TableHead className="text-right">After costs</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...rows]
                  .sort((a, b) => b.net - a.net)
                  .map((r) => {
                    const have = run.coverage?.[r.symbol]?.sessions ?? 0
                    const short = have < (pg?.days ?? s.days)
                    return (
                      <TableRow key={r.symbol} className="cursor-pointer" onClick={() => open(r.symbol)}>
                        <TableCell className="font-medium">{r.symbol}</TableCell>
                        <TableCell className={cn('text-right tabular-nums', short && 'text-warning')}>
                          {short ? `${have} of ${pg?.days ?? s.days}` : have}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{r.trades}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {r.trades ? `${fmt((100 * r.won) / r.trades, 0)}%` : '—'}
                        </TableCell>
                        <TableCell className={cn('text-right tabular-nums', pnlClass(r.gross))}>
                          {signed(r.gross)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">₹{fmt(r.costs, 0)}</TableCell>
                        <TableCell className={cn('text-right font-medium tabular-nums', pnlClass(r.net))}>
                          {signed(r.net)}
                        </TableCell>
                      </TableRow>
                    )
                  })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell>All</TableCell>
                  <TableCell />
                  <TableCell className="text-right tabular-nums">{all.trades}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {all.trades ? `${fmt((100 * all.won) / all.trades, 0)}%` : '—'}
                  </TableCell>
                  <TableCell className={cn('text-right tabular-nums', pnlClass(all.gross))}>
                    {signed(all.gross)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">₹{fmt(all.costs, 0)}</TableCell>
                  <TableCell className={cn('text-right tabular-nums', pnlClass(all.net))}>
                    {signed(all.net)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        )}
        {tab === 'stocks' && stock && (
          <div className="space-y-3 p-4">
            <button
              className="flex items-center gap-1 text-xs text-accent hover:underline"
              onClick={() => setStock(null)}
            >
              <ArrowLeftIcon className="size-3.5" /> All stocks
            </button>
            {(() => {
              const r = rows.find((x) => x.symbol === stock)!
              return (
                <p className="flex flex-wrap items-baseline gap-x-3">
                  <span className="text-base font-semibold">{stock}</span>
                  <span className={cn('text-lg font-semibold tabular-nums', pnlClass(r.net))}>
                    {signed(r.net)}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    after costs · {r.trades} trades, {r.trades ? fmt((100 * r.won) / r.trades, 0) : 0}% won ·{' '}
                    {signed(r.gross)} before ₹{fmt(r.costs, 0)} costs
                  </span>
                </p>
              )
            })()}
            <ExecutionsChart
              key={stock}
              run={stockRun!}
              focus={focus}
              chartClassName={
                full ? 'h-[max(420px,calc(100vh-15rem))] rounded-md border border-border' : undefined
              }
            />
            <SessionTimeline
              trades={stockRun!.trades as RunTrade[]}
              focus={focus}
              onPick={(t) => setFocus(t)}
            />
          </div>
        )}
        {tab === 'trades' && (
          <TradeTable
            trades={run.trades as RunTrade[]}
            withStock
            focus={focus}
            onPick={(t) => open(t[0], t)}
          />
        )}
        {tab === 'log' && <Log logs={pg?.logs ?? {}} />}
      </div>
    </>
  )
}

function Notices({ run }: { run: EngineRun }) {
  const pg = run.playground
  const notes = [
    ...(pg?.refused.length
      ? [
          `The playground couldn't answer ${pg.refused.join('; ')}. Any result that depends on these is missing.`,
        ]
      : []),
    ...(pg?.squared_off
      ? [
          `${pg.squared_off} trade${pg.squared_off > 1 ? 's were' : ' was'} still open at 15:20 and closed by Dhan's square-off.`,
        ]
      : []),
    ...(run.skipped ?? []).map((x) => `${x.symbol}: ${x.reason}`),
  ]
  if (!notes.length) return null
  return (
    <ul className="space-y-1 rounded-md border border-warning/40 p-3 text-xs">
      {notes.map((n) => (
        <li key={n} className="flex gap-2">
          <TriangleAlertIcon className="mt-0.5 size-3.5 flex-none text-warning" />
          {n}
        </li>
      ))}
    </ul>
  )
}

// One row a trading day on a 09:15-15:30 track: each trade a bar from entry to exit, so when it
// trades and how long it holds read at a glance. Times are IST-shifted epochs (t % 86400 = time of day).
const OPEN = 9 * 3600 + 15 * 60
const CLOSE = 15 * 3600 + 30 * 60
const TICKS = ['09:15', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00']
const at = (t: number) => Math.min(100, Math.max(0, (((t % 86400) - OPEN) / (CLOSE - OPEN)) * 100))
const tick = (hm: string) => at(Number(hm.slice(0, 2)) * 3600 + Number(hm.slice(3)) * 60)
const held = (s: number) =>
  s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m` : `${Math.round(s / 60)}m`

function SessionTimeline({
  trades,
  focus,
  onPick,
}: {
  trades: RunTrade[]
  focus: RunTrade | null
  onPick: (t: RunTrade) => void
}) {
  const days = useMemo(() => {
    const by = new Map<string, RunTrade[]>()
    for (const t of [...trades].sort((a, b) => b[1] - a[1])) {
      const d = day(t[1])
      by.set(d, [...(by.get(d) ?? []), t])
    }
    return [...by]
  }, [trades])
  if (!trades.length) return <p className="p-4 text-sm text-muted-foreground">No trades.</p>
  const grid = TICKS.map((hm) => (
    <span key={hm} className="absolute inset-y-0 w-px bg-border/60" style={{ left: `${tick(hm)}%` }} />
  ))
  return (
    <div className="overflow-hidden rounded-md border border-border text-xs">
      <div className="grid h-7 grid-cols-[6.5rem_1fr_5.5rem] items-center border-b border-border text-muted-foreground">
        <span className="pl-3">Day</span>
        <div className="relative h-full">
          {TICKS.map((hm) => (
            <span
              key={hm}
              className="absolute inset-y-0 flex -translate-x-1/2 items-center tabular-nums first:translate-x-0"
              style={{ left: `${tick(hm)}%` }}
            >
              {hm}
            </span>
          ))}
        </div>
        <span className="pr-3 text-right">After costs</span>
      </div>
      {days.map(([d, ts]) => {
        const net = ts.reduce((a, t) => a + t[6] - (t[7] ?? 0), 0)
        const date = new Date(`${d}T00:00:00Z`)
        return (
          <div
            key={d}
            className={cn(
              'grid h-8 grid-cols-[6.5rem_1fr_5.5rem] items-center border-b border-border/60 last:border-b-0',
              ts.includes(focus!) && 'bg-muted',
            )}
          >
            <span className="pl-3 tabular-nums">
              {date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}
              <span className="ml-1.5 text-muted-foreground">
                {date.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}
              </span>
            </span>
            <div className="relative h-full">
              {/* the first hour, where an opening strategy does most of its trading */}
              <span
                className="absolute inset-y-0 left-0 bg-warning/5"
                style={{ width: `${tick('10:15')}%` }}
              />
              {grid}
              {ts.map((t) => {
                const a = at(t[1])
                const b = at(t[2])
                const tNet = t[6] - (t[7] ?? 0)
                const pct = ((t[5] / t[4] - 1) * 100 * Math.sign(t[3])).toFixed(2)
                const win = tNet >= 0
                return (
                  <button
                    key={t[1]}
                    type="button"
                    onClick={() => onPick(t)}
                    title={`${istTime(t[1]).slice(11)} → ${istTime(t[2]).slice(11)} · ${fmt(t[4])} → ${fmt(t[5])} · ${fmt(Math.abs(t[3]), 0)} shares · ${signed(t[6])} before ₹${fmt(t[7] ?? 0, 0)} costs`}
                    className={cn(
                      'absolute top-2 h-4 min-w-1.5 rounded-[4px] ring-1 ring-inset transition-transform duration-150 ease-out active:scale-[0.97]',
                      win ? 'bg-success/20 ring-success/55' : 'bg-destructive/20 ring-destructive/55',
                      focus === t && 'ring-2 ring-foreground',
                    )}
                    style={{ left: `${a}%`, width: `${b - a}%` }}
                  >
                    {/* beside the bar: right of it, or left once it ends late in the day */}
                    <span
                      className={cn(
                        'pointer-events-none absolute top-1/2 -translate-y-1/2 font-mono text-[11px] whitespace-nowrap tabular-nums',
                        b > 60 ? 'right-[calc(100%+6px)]' : 'left-[calc(100%+6px)]',
                        win ? 'text-success' : 'text-destructive',
                      )}
                    >
                      {istTime(t[1]).slice(11)}→{istTime(t[2]).slice(11)}
                      <span className="text-muted-foreground">
                        {' '}
                        · {Number(pct) >= 0 ? '+' : ''}
                        {pct}% · {held(t[2] - t[1])}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
            <span className={cn('pr-3 text-right font-medium tabular-nums', pnlClass(net))}>
              {signed(net)}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function TradeTable({
  trades,
  withStock,
  focus,
  onPick,
}: {
  trades: RunTrade[]
  withStock?: boolean
  focus: RunTrade | null
  onPick: (t: RunTrade) => void
}) {
  if (!trades.length) return <p className="p-4 text-sm text-muted-foreground">No trades.</p>
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Bought</TableHead>
          {withStock && <TableHead>Stock</TableHead>}
          <TableHead className="text-right">Price</TableHead>
          <TableHead className="text-right">Sold</TableHead>
          <TableHead className="text-right">Price</TableHead>
          <TableHead className="text-right">Shares</TableHead>
          <TableHead className="text-right">Costs</TableHead>
          <TableHead className="text-right">After costs</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {[...trades]
          .sort((a, b) => b[1] - a[1])
          .map((t) => {
            const net = t[6] - (t[7] ?? 0)
            return (
              <TableRow
                key={`${t[0]}-${t[1]}`}
                className={cn('cursor-pointer', focus === t && 'bg-muted')}
                onClick={() => onPick(t)}
              >
                <TableCell className="tabular-nums">{istTime(t[1])}</TableCell>
                {withStock && <TableCell className="font-medium">{t[0]}</TableCell>}
                <TableCell className="text-right tabular-nums">{fmt(t[4])}</TableCell>
                <TableCell className="text-right tabular-nums">{istTime(t[2]).slice(11)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmt(t[5])}</TableCell>
                <TableCell className="text-right tabular-nums">{fmt(t[3], 0)}</TableCell>
                <TableCell className="text-right tabular-nums">₹{fmt(t[7] ?? 0, 0)}</TableCell>
                <TableCell className={cn('text-right tabular-nums', pnlClass(net))}>{signed(net)}</TableCell>
              </TableRow>
            )
          })}
      </TableBody>
    </Table>
  )
}

function Log({ logs }: { logs: Record<string, string> }) {
  const keys = Object.keys(logs).sort().reverse()
  const [at, setAt] = useState(keys[0])
  if (!keys.length) return <p className="p-4 text-sm text-muted-foreground">Nothing was printed.</p>
  return (
    <div className="space-y-2 p-4">
      <label className="flex items-center gap-2 text-xs">
        <span className="text-muted-foreground">What it printed on</span>
        <Select value={at} onValueChange={(v) => v && setAt(v as string)}>
          <SelectTrigger size="sm" className="h-7 w-36 text-xs">
            <SelectValue>{(v: string) => day(Number(v))}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {keys.map((k) => (
              <SelectItem key={k} value={k}>
                {day(Number(k))}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
      <pre className="text-xs leading-5 break-words whitespace-pre-wrap">
        {(logs[at] ?? '').split('\n').map((l, i) => (
          <span key={i} className={cn('block', /HALT|RISK|failed|Error/.test(l) && 'text-warning')}>
            {l || ' '}
          </span>
        ))}
      </pre>
    </div>
  )
}

function DhanSheet({ draft, symbols, tested }: { draft: Draft; symbols: string[]; tested: boolean }) {
  const [open, setOpen] = useState(false)
  const { data: ids } = useQuery({
    queryKey: ['playgroundIds', symbols],
    queryFn: () => getPlaygroundIds(symbols),
    enabled: open && symbols.length > 0,
    staleTime: 60 * 60_000,
  })
  const noId = symbols.filter((s) => ids && !ids[s])
  const values: Record<string, string> = {
    ...draft.vars,
    SYMBOLS: ids
      ? symbols
          .filter((s) => ids[s])
          .map((s) => `${s}:${ids[s]}`)
          .join(',')
      : '',
  }
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Use in Dhan Cloud
      </Button>
      <SheetContent className="w-[min(620px,100%)] overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Use in Dhan Cloud</SheetTitle>
        </SheetHeader>
        <SheetBody className="space-y-0 divide-y divide-border p-0 text-sm">
          <BundleSetup script={draft.name} symbols={symbols} />
          <DhanSteps
            files={draft.files}
            requirements={draft.requirements}
            values={values}
            noId={noId}
            tested={tested}
          />
        </SheetBody>
      </SheetContent>
    </Sheet>
  )
}

/** Today's morning bundle for this script, when one was made. */
function TodaysBundle({ script }: { script: string }) {
  const { data = [] } = useTodaysBundles()
  const [open, setOpen] = useState(false)
  const b = data.find((x) => x.script === script && x.made)
  if (!b) return null
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        {b.error && <TriangleAlertIcon className="text-warning" />} Today's bundle
      </Button>
      <MorningBundleDialog bundles={[b]} open={open} onOpenChange={setOpen} />
    </>
  )
}
