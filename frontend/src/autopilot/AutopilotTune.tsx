import { useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IconX } from '@tabler/icons-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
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
  Textarea,
  toast,
} from '@/design-system'
import { InfoTip } from '@/engineUi'
import { MissingDays, WorthCard } from '@/RunInsights'
import { costText } from '@/lib/engine'
import {
  DAYS,
  HOLD,
  parseTuneValues,
  showValue,
  suggestValues,
  tuneFromJson,
  tuneGrid,
  tunePlan,
  tuneToJson,
  LUCK_BAR,
  tuneVerdict,
  uniq,
} from '@/lib/autopilotTune'
import type { Plan, TuneForm } from '@/lib/autopilotTune'
import { orderParams, paramHelp } from '@/lib/engineHelp'
import { copyText, download } from '@/lib/exportFile'
import { fmt, formatDateTime, inr } from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  createTune,
  deleteTune,
  getTune,
  getTuneSetup,
  getTuneStocks,
  getTunes,
  updateAutopilot,
} from '@/services/api'
import type { Autopilot, TuneCombine, TuneRow, TuneRule, TuneRun, TuneSetup, TuneSpan } from '@/services/api'
import {
  Block,
  errText,
  money,
  plural,
  shortDay,
  sourceLabel,
  textLink,
  toneText,
  useInvalidate,
  withLists,
} from './parts'

// Autopilot › Tune: give a strategy's params several values, trade every combination over past days
// on all of the Autopilot's stocks together, and see which would have worked. It only reads: the
// Autopilot changes when "Use these values" is confirmed, never by itself. Layout follows
// design/web-autopilot/tune.html; rules and counting are in lib/autopilotTune.ts.

const PRESS =
  'transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100'
const TOP = 10
const ALL = 200
const title = (strategy: string, k: string) =>
  paramHelp(strategy, k)?.title.replace(/\s*\([^)]*\)$/, '') ?? k.replaceAll('_', ' ')
const unit = (strategy: string, k: string) => paramHelp(strategy, k)?.title.match(/\(([^)]*)\)$/)?.[1]
const span = (s: TuneSpan) => `${shortDay(s.from)} to ${shortDay(s.to)}`
/** "fast 15 · atr_stop 2.5" */
const setText = (params: Record<string, number>, keys: string[], rules: Record<string, TuneRule> = {}) =>
  keys.map((k) => `${k} ${showValue(params[k], rules[k])}`).join(' · ')

function useShowRun(autopilotId: number) {
  const navigate = useNavigate()
  return (run?: string) =>
    navigate({
      to: '/autopilot/$autopilotId',
      params: { autopilotId: String(autopilotId) },
      search: { tab: 'tune', run },
    })
}

export function TuneTab({ ap, run }: { ap: Autopilot; run?: string }) {
  const show = useShowRun(ap.id)
  const [seed, setSeed] = useState<TuneRun | null>(null) // "Edit and run again"
  const setup = useQuery({
    queryKey: ['autopilot', ap.id, 'tune-setup', ap.config.strategy, ap.config.params, ap.config.risk],
    queryFn: () => getTuneSetup(ap.id),
    staleTime: 60_000,
  })
  const runs = useQuery({
    queryKey: ['autopilot', ap.id, 'tunes'],
    queryFn: () => getTunes(ap.id),
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === 'running') ? 2_000 : false),
  })
  const error = setup.error ?? runs.error
  if (error) return <p className="text-sm text-down">{errText(error)}</p>
  if (!setup.data || !runs.data) return <Spinner />
  if (run && run !== 'new')
    return (
      <Result
        key={run}
        ap={ap}
        id={run}
        rules={setup.data.rules}
        onEdit={(r) => {
          setSeed(r)
          show('new')
        }}
      />
    )
  // nothing to list yet: straight to the form
  if (run === 'new' || !runs.data.length)
    return (
      <NewRun
        key={`${seed?.id}|${setup.data.strategy}|${JSON.stringify(setup.data.params)}`}
        ap={ap}
        setup={setup.data}
        seed={seed}
        onBack={runs.data.length ? () => show() : undefined}
      />
    )
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="text-sm text-muted-foreground">
          Each run tries many values on past days. Your Autopilot keeps its own until you change them.
        </p>
        <Button
          className="ml-auto"
          onClick={() => {
            setSeed(null)
            show('new')
          }}
        >
          New tuning run
        </Button>
      </div>
      <ul className="divide-y divide-border rounded-md border border-border bg-card">
        {runs.data.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => show(r.id)}
              className="grid w-full gap-x-6 gap-y-1 px-4 py-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_auto] sm:items-center [@media(hover:hover)]:hover:bg-muted/50"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{r.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {formatDateTime(r.created)}, {plural(r.symbols.length, 'stock')}
                </span>
              </span>
              {r.status === 'done' && r.best ? (
                <>
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-xs">
                      {r.best.now
                        ? 'Your values came first'
                        : setText(r.best.params, r.keys ?? [], setup.data.rules)}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Best of {fmt(r.count)}. Yours came {r.now_rank ? fmt(r.now_rank) : '—'}.
                    </span>
                  </span>
                  <span className="tabular-nums sm:text-right">
                    <span className={cn('block', toneText(r.best.net))}>{money(r.best.net)}</span>
                    {r.best.check && (
                      <span className="block text-xs text-muted-foreground">
                        {money(r.best.check.net)} on unseen days
                      </span>
                    )}
                  </span>
                </>
              ) : r.status === 'running' ? (
                <span className="flex items-center gap-2 text-muted-foreground sm:col-span-2">
                  <Spinner className="size-3.5" /> {r.stage}
                </span>
              ) : (
                <span className="text-down sm:col-span-2">{r.error ?? 'Nothing traded'}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

// --- the form ---------------------------------------------------------------------------------------

function Seg<T extends string>({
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
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          onClick={() => onChange(v)}
          className={cn(
            'h-6 rounded-sm px-2.5 text-xs whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring',
            PRESS,
            v === value
              ? 'bg-muted text-foreground'
              : 'text-muted-foreground [@media(hover:hover)]:hover:text-foreground',
          )}
        >
          {text}
        </button>
      ))}
    </span>
  )
}

function NewRun({
  ap,
  setup,
  seed,
  onBack,
}: {
  ap: Autopilot
  setup: TuneSetup
  seed: TuneRun | null
  onBack?: () => void
}) {
  const show = useShowRun(ap.id)
  const qc = useQueryClient()
  const { strategy, params: now, rules, fixed } = setup
  const names = orderParams(strategy, Object.keys(now))
  const [form, setForm] = useState<TuneForm>(() => ({
    name: seed?.name ?? '',
    combine: seed?.combine ?? 'every',
    days: seed?.days ?? 60,
    hold: seed?.hold ?? 10,
    values: Object.fromEntries(
      names.map((k) => [k, (seed?.strategy === strategy && seed.values[k]) || [now[k]]]),
    ),
  }))
  const [json, setJson] = useState<string | null>(null)
  const [jsonError, setJsonError] = useState('')
  const stocks = useQuery({
    queryKey: ['autopilot', ap.id, 'tune-stocks', withLists(ap.config)],
    queryFn: () => getTuneStocks(ap.id),
    staleTime: 5 * 60_000,
    retry: false,
  })
  const set = (part: Partial<TuneForm>) => setForm((f) => ({ ...f, ...part }))
  const plan = tunePlan(form.values, now, form.combine, setup.limit)
  const symbols = stocks.data?.symbols ?? []

  const create = useMutation({
    mutationFn: () => createTune(ap.id, { ...form, symbols }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['autopilot', ap.id, 'tunes'] })
      show(r.id)
    },
    onError: (e) => toast.error(errText(e)),
  })

  const editJson = (text: string) => {
    setJson(text)
    try {
      const next = tuneFromJson(text, strategy, now, rules, fixed)
      setForm({ ...next, values: Object.fromEntries(names.map((k) => [k, next.values[k]])) })
      setJsonError('')
    } catch (e) {
      setJsonError(errText(e))
    }
  }

  const over = plan.total > setup.limit
  const problem = jsonError
    ? 'Fix the JSON first.'
    : over
      ? `The limit is ${fmt(setup.limit)}. Remove some values, or test one at a time.`
      : !plan.tuned.length
        ? 'Add a second value to any setting to start.'
        : plan.run - Number(plan.extra) === 0
          ? 'Fast must be below slow in at least one combination.'
          : stocks.error
            ? `Couldn't read the stocks: ${errText(stocks.error)}`
            : stocks.data && !symbols.length
              ? 'The Autopilot would pick no stocks right now, so there is nothing to test on.'
              : ''

  const dayOptions = uniq([...DAYS, form.days])
  const holdOptions = uniq([...HOLD.filter((d) => form.days - d >= 5), form.hold])

  return (
    <div className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="min-w-0 space-y-7">
        <section>
          <div className="flex flex-wrap items-center gap-2">
            {onBack && (
              <button type="button" onClick={onBack} className={textLink}>
                All runs
              </button>
            )}
            <h2 className="text-base font-semibold">New tuning run</h2>
            <span className="ml-auto">
              <Seg
                label="Edit as"
                value={json == null ? 'form' : 'json'}
                options={[
                  ['form', 'Form'],
                  ['json', 'JSON'],
                ]}
                onChange={(v) => {
                  if ((v === 'json') === (json != null)) return
                  setJsonError('') // leaving a broken text keeps the last values that were valid
                  setJson(v === 'json' ? tuneToJson(form, strategy) : null)
                }}
              />
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            <span className="text-foreground">{strategy}</span> on {setup.interval} bars,{' '}
            {sourceLabel(ap.config)}
            {stocks.data &&
              ` (${symbols.slice(0, 6).join(', ')}${symbols.length > 6 ? ` and ${symbols.length - 6} more` : ''})`}
            . Dhan's charges and {setup.slippage_bps} bps slippage are taken off every trade.
          </p>
        </section>

        {json != null ? (
          <JsonPane text={json} error={jsonError} name={form.name} onChange={editJson} />
        ) : (
          <>
            <label className="flex max-w-sm items-center gap-3 text-sm">
              Name
              <Input
                value={form.name}
                maxLength={80}
                placeholder="Stop and target check"
                onChange={(e) => set({ name: e.target.value })}
              />
            </label>

            <section>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold">Values to test</h2>
                <span className="ml-auto">
                  <Seg<TuneCombine>
                    label="How to combine values"
                    value={form.combine}
                    options={[
                      ['every', 'Every combination'],
                      ['one_at_a_time', 'One at a time'],
                    ]}
                    onChange={(combine) => set({ combine })}
                  />
                </span>
              </div>
              <p className="mt-1 max-w-[68ch] text-sm text-muted-foreground">
                {form.combine === 'every'
                  ? 'Type values with commas, or a range as from:to:step. A setting with one value stays fixed.'
                  : 'Changes one setting and keeps the rest as they are now. Fewer runs, but it misses values that only work together.'}
              </p>
              <div className="mt-3 divide-y divide-border border-y border-border">
                {names.map((k) => (
                  <ParamRow
                    key={k}
                    name={k}
                    strategy={strategy}
                    now={now[k]}
                    rule={rules[k]}
                    values={form.values[k]}
                    onChange={(v) => setForm((f) => ({ ...f, values: { ...f.values, [k]: v } }))}
                  />
                ))}
              </div>
              {fixed.max_open != null && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Max open positions stays at {fixed.max_open}, from the Autopilot's Risk settings.
                </p>
              )}
            </section>

            <section>
              <h2 className="text-base font-semibold">Days to test on</h2>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                The last
                <NumberSelect
                  label="Days to test on"
                  value={form.days}
                  options={dayOptions}
                  onChange={(days) => set({ days, hold: days - form.hold >= 5 ? form.hold : 5 })}
                />
                trading days, keeping the newest
                <NumberSelect
                  label="Days kept back"
                  value={form.hold}
                  options={holdOptions}
                  onChange={(hold) => set({ hold })}
                />
                to check the winner
              </div>
              {form.hold > 0 ? (
                <div className="mt-3 max-w-lg text-xs text-muted-foreground">
                  <div className="flex h-2 gap-0.5 overflow-hidden rounded-xs" aria-hidden>
                    <i className="bg-input" style={{ flex: form.days - form.hold }} />
                    <i className="bg-accent" style={{ flex: form.hold }} />
                  </div>
                  <div className="mt-1 flex justify-between">
                    <span>{form.days - form.hold} days choose the winner</span>
                    <span>{form.hold} unseen days check it</span>
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-sm text-warning">
                  With no days kept back, the best result may just be the luckiest one.
                </p>
              )}
              <div className="mt-3 empty:hidden">
                <MissingDays symbols={symbols} days={form.days} />
              </div>
              <p className="mt-3 max-w-[68ch] text-sm text-muted-foreground">
                Every past day uses the stocks the Autopilot would pick now. They may be on your list because
                they did well lately, so expect past results to look a little too good.
              </p>
            </section>
          </>
        )}
      </div>

      <aside className="rounded-md border border-border bg-card lg:sticky lg:top-4">
        <PlanSummary plan={plan} form={form} now={now} rules={rules} strategy={strategy} over={over} />
        <div className="border-t border-border p-4">
          <Button
            className="w-full"
            size="lg"
            disabled={!!problem || !stocks.data || create.isPending}
            onClick={() => create.mutate()}
          >
            {create.isPending && <Spinner className="size-3.5" />}
            {problem ? 'Run combinations' : `Run ${fmt(plan.run)} combinations`}
          </Button>
          <p role="status" className={cn('mt-2 text-xs', over ? 'text-down' : 'text-muted-foreground')}>
            {problem ||
              (stocks.data
                ? `Each one trades the same ${plural(symbols.length, 'stock')}. Your Autopilot keeps its current values.`
                : 'Reading the stocks…')}
          </p>
        </div>
      </aside>
    </div>
  )
}

function NumberSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: number
  options: number[]
  onChange: (v: number) => void
}) {
  return (
    <Select value={String(value)} onValueChange={(v) => v && onChange(Number(v))}>
      <SelectTrigger aria-label={label} className="w-20">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o} value={String(o)}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** One setting: its values as chips, a box to add more, and its count. */
function ParamRow({
  name,
  strategy,
  now,
  rule,
  values,
  onChange,
}: {
  name: string
  strategy: string
  now: number
  rule?: TuneRule
  values: number[]
  onChange: (v: number[]) => void
}) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const help = paramHelp(strategy, name)
  const multi = values.length > 1
  const label = title(strategy, name)
  const offer = suggestValues(now, rule)
  const add = () => {
    if (!text.trim()) return
    const got = parseTuneValues(text, rule)
    setError(got.error)
    if (got.error) return
    setText('')
    onChange(uniq([...values, ...got.values]))
  }
  const onKey = (e: KeyboardEvent) => {
    if ((e.key === 'Enter' || e.key === ',') && text.trim()) {
      e.preventDefault()
      add()
    } else if (e.key === 'Backspace' && !text && multi) onChange(values.slice(0, -1))
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[11rem_minmax(0,1fr)_4.5rem]">
      <div className="pt-1 text-sm leading-tight">
        <span className={cn('inline-flex items-center gap-1.5', multi && 'font-medium')}>
          {label}
          {help && <InfoTip help={help} />}
        </span>
        <span className="block text-xs text-muted-foreground">
          {unit(strategy, name) && `${unit(strategy, name)} · `}
          <span className="font-mono">{name}</span>
        </span>
      </div>
      <div className="col-span-2 row-start-2 min-w-0 sm:col-span-1 sm:row-start-auto">
        <div
          className={cn(
            'flex flex-wrap items-center gap-1 rounded-md border p-0.5 focus-within:border-accent',
            multi ? 'border-input bg-card' : 'border-transparent',
          )}
        >
          {values.map((v) => (
            <span
              key={v}
              className={cn(
                'inline-flex h-6.5 items-center gap-1.5 rounded-sm bg-muted pl-2 text-xs tabular-nums transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-opacity starting:scale-95 starting:opacity-0 motion-reduce:starting:scale-100',
                !multi && 'pr-2',
              )}
            >
              {showValue(v, rule)}
              {v === now && <span className="text-muted-foreground">now</span>}
              {multi && (
                <button
                  type="button"
                  aria-label={`Remove ${showValue(v, rule)} from ${label}`}
                  onClick={() => onChange(values.filter((x) => x !== v))}
                  className="grid h-6.5 w-6 place-items-center rounded-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground"
                >
                  <IconX className="size-3" />
                </button>
              )}
            </span>
          ))}
          <input
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setError('')
            }}
            onKeyDown={onKey}
            onBlur={add}
            autoComplete="off"
            aria-label={`Add values to ${label}`}
            aria-invalid={!!error}
            placeholder={multi ? 'Add' : 'Add values'}
            className="h-6.5 min-w-24 flex-1 bg-transparent px-1.5 text-xs outline-none placeholder:text-muted-foreground max-sm:text-base"
          />
          <span className="ml-auto flex">
            <RangeButton
              label={label}
              rule={rule}
              offer={offer}
              onAdd={(v) => onChange(uniq([...values, ...v]))}
            />
            {multi || values[0] !== now ? (
              <Button size="sm" variant="ghost" onClick={() => onChange([now])}>
                Reset
              </Button>
            ) : (
              offer.length > 1 && (
                <Button size="sm" variant="ghost" onClick={() => onChange(offer)}>
                  Suggest
                </Button>
              )
            )}
          </span>
        </div>
        {error && (
          <p role="alert" className="px-1 pt-1 text-xs text-down">
            {error}
          </p>
        )}
      </div>
      <span
        className={cn(
          'pt-1.5 text-right text-xs tabular-nums',
          multi ? 'font-medium text-accent' : 'text-muted-foreground',
        )}
      >
        {multi ? `${values.length} values` : 'Fixed'}
      </span>
    </div>
  )
}

function RangeButton({
  label,
  rule,
  offer,
  onAdd,
}: {
  label: string
  rule?: TuneRule
  offer: number[]
  onAdd: (v: number[]) => void
}) {
  const [open, setOpen] = useState(false)
  const step = rule?.time ? 30 : offer.length > 1 ? Number((offer[1] - offer[0]).toFixed(6)) : 1
  const start = { from: String(offer[0]), to: String(offer[offer.length - 1]), step: String(step) }
  const [r, setR] = useState(start)
  // a typed 14:30 would read as part of from:to:step, so the colon goes
  const got = parseTuneValues(
    [r.from, r.to].map((v) => (rule?.time ? v.replace(':', '') : v).trim()).join(':') + `:${r.step.trim()}`,
    rule,
  )
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) setR(start)
      }}
    >
      <PopoverTrigger render={<Button size="sm" variant="ghost" aria-label={`Add a range to ${label}`} />}>
        Range
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            if (got.error) return
            onAdd(got.values)
            setOpen(false)
          }}
        >
          <div className="grid grid-cols-3 gap-2">
            {(['from', 'to', 'step'] as const).map((k) => (
              <label key={k} className="text-xs text-muted-foreground">
                {k[0].toUpperCase() + k.slice(1)}
                {k === 'step' && rule?.time && ' (min)'}
                <Input
                  className="mt-1 tabular-nums"
                  value={r[k]}
                  onChange={(e) => setR({ ...r, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <p
            className={cn('my-2.5 min-h-8 text-xs', got.error ? 'text-down' : 'text-muted-foreground')}
            role="status"
          >
            {got.error ||
              `${plural(got.values.length, 'value')}: ${got.values
                .slice(0, 12)
                .map((v) => showValue(v, rule))
                .join(', ')}${got.values.length > 12 ? ' …' : ''}`}
          </p>
          <Button type="submit" size="sm" variant="outline" disabled={!!got.error}>
            Add values
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}

function PlanSummary({
  plan,
  form,
  now,
  rules,
  strategy,
  over,
}: {
  plan: Plan
  form: TuneForm
  now: Record<string, number>
  rules: TuneSetup['rules']
  strategy: string
  over: boolean
}) {
  const every = form.combine === 'every'
  const line = (key: string, label: string, value: string, className?: string) => (
    <li key={key} className={cn('flex justify-between gap-3', className)}>
      <span>{label}</span>
      <span className="whitespace-nowrap">{value}</span>
    </li>
  )
  return (
    <>
      <div className="p-4">
        <div
          className={cn('text-3xl font-semibold tracking-tight tabular-nums', over && 'text-down')}
          aria-live="polite"
        >
          {plan.tuned.length ? fmt(plan.run) : 0}
        </div>
        <div className="text-sm text-muted-foreground">combinations to run</div>
        {!!plan.tuned.length && (
          <ul className="mt-3 space-y-0.5 text-xs tabular-nums">
            {!every && line('start', 'Starting point', '1')}
            {plan.tuned.map((k) => {
              const n = every ? form.values[k].length : form.values[k].filter((v) => v !== now[k]).length
              return line(k, title(strategy, k), `${every ? '×' : '+'} ${n}`)
            })}
            {plan.skipped > 0 &&
              line('skip', 'Skipped: fast not below slow', `− ${fmt(plan.skipped)}`, 'text-warning')}
            {plan.extra && line('now', 'Your current values, to compare', '+ 1', 'text-muted-foreground')}
          </ul>
        )}
      </div>
      {!!plan.first.length && (
        <div className="border-t border-border">
          <h3 className="px-4 pt-3 pb-2 text-sm font-medium">What will run</h3>
          <ol
            tabIndex={0}
            aria-label="Combinations"
            className="max-h-48 divide-y divide-border overflow-y-auto border-t border-border text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {plan.first.map((s, i) => (
              <li key={i} className="flex gap-3 px-4 py-1.5">
                <span className="w-5 shrink-0 text-muted-foreground">{i + 1}</span>
                <span>
                  {i === 0 && <span className="block">Your current values</span>}
                  <span className={i === 0 ? 'text-muted-foreground' : undefined}>
                    {setText(s, plan.tuned, rules)}
                  </span>
                </span>
              </li>
            ))}
            {plan.run > plan.first.length && (
              <li className="px-4 py-1.5 text-muted-foreground">
                and {fmt(plan.run - plan.first.length)} more
              </li>
            )}
          </ol>
        </div>
      )}
    </>
  )
}

function JsonPane({
  text,
  error,
  name,
  onChange,
}: {
  text: string
  error: string
  name: string
  onChange: (text: string) => void
}) {
  return (
    <section>
      <p className="mb-3 max-w-[68ch] text-sm text-muted-foreground">
        Give any setting one value <code>20</code>, a list <code>[10, 15, 20]</code> or a range{' '}
        <code>"10:30:5"</code>. One left out keeps the Autopilot's value.
      </p>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => copyText(text).then(() => toast.success('Copied'))}
        >
          Copy
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            download(
              text,
              `tune-${(name || 'run').replace(/[^\w-]+/g, '-').toLowerCase()}.json`,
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
              const loaded = await input.files?.[0]?.text()
              input.value = '' // the same file again still loads
              if (loaded != null) onChange(loaded)
            }}
          />
        </Button>
        <span role="status" className={cn('ml-auto text-xs', error ? 'text-down' : 'text-muted-foreground')}>
          {error ? `Not applied: ${error}` : 'Edits apply as you type.'}
        </span>
      </div>
      <Textarea
        value={text}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        aria-label="Tuning run as JSON"
        aria-invalid={!!error}
        className="min-h-[30rem] font-mono text-xs leading-relaxed"
      />
    </section>
  )
}

// --- a result ---------------------------------------------------------------------------------------

function Result({
  ap,
  id,
  rules,
  onEdit,
}: {
  ap: Autopilot
  id: string
  rules: TuneSetup['rules']
  onEdit: (r: TuneRun) => void
}) {
  const show = useShowRun(ap.id)
  const qc = useQueryClient()
  const [using, setUsing] = useState<TuneRow | null>(null)
  const [deleting, setDeleting] = useState(false)
  const query = useQuery({
    queryKey: ['autopilot', ap.id, 'tune', id],
    queryFn: () => getTune(ap.id, id),
    refetchInterval: (q) => (q.state.data?.status === 'running' ? 1_000 : false),
    staleTime: (q) => (q.state.data?.status === 'done' ? Infinity : 0),
  })
  const remove = useMutation({
    mutationFn: () => deleteTune(ap.id, id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['autopilot', ap.id, 'tunes'] })
      show()
    },
    onError: (e) => toast.error(errText(e)),
  })
  const back = (
    <button type="button" onClick={() => show()} className={textLink}>
      All runs
    </button>
  )
  const r = query.data
  if (query.error)
    return (
      <div className="space-y-3">
        {back}
        <p className="text-sm text-down">{errText(query.error)}</p>
      </div>
    )
  if (!r) return <Spinner />
  const rows = r.rows ?? []
  const keys = orderParams(r.strategy, r.keys ?? [])
  const sameStrategy = r.strategy === ap.config.strategy

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {back}
        <h2 className="text-base font-semibold">{r.name}</h2>
        <span className="text-xs text-muted-foreground">{formatDateTime(r.created)}</span>
        {r.status !== 'running' && (
          <span className="ml-auto flex gap-1.5">
            <Button variant="ghost" onClick={() => setDeleting(true)}>
              Delete…
            </Button>
            <Button
              variant="outline"
              disabled={!sameStrategy}
              title={sameStrategy ? undefined : `The Autopilot now runs ${ap.config.strategy}`}
              onClick={() => onEdit(r)}
            >
              Edit and run again
            </Button>
          </span>
        )}
      </div>

      {r.status === 'running' ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" /> {r.stage}. You can leave this page; it keeps going.
        </p>
      ) : r.status === 'failed' ? (
        <p className="text-sm text-down">{r.error}</p>
      ) : (
        <>
          <Headline r={r} rows={rows} keys={keys} rules={rules} onUse={sameStrategy ? setUsing : undefined} />
          {rows[0]?.costs != null && (
            <WorthCard
              gross={rows[0].net + rows[0].costs}
              costs={rows[0].costs}
              net={rows[0].net}
              trades={rows[0].trades}
            />
          )}
          {r.combine === 'every' && keys.filter((k) => r.values[k].length > 1).length > 1 && (
            <PairGrid r={r} rows={rows} keys={keys.filter((k) => r.values[k].length > 1)} rules={rules} />
          )}
          <Ranking r={r} rows={rows} keys={keys} rules={rules} onUse={sameStrategy ? setUsing : undefined} />
        </>
      )}

      {using && (
        <UseValues
          ap={ap}
          row={using}
          keys={keys}
          rules={rules}
          strategy={r.strategy}
          onClose={() => setUsing(null)}
        />
      )}
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{r.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Only this tuning run goes. The Autopilot and its days stay as they are.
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

type ViewProps = {
  r: TuneRun
  rows: TuneRow[]
  keys: string[]
  rules: TuneSetup['rules']
  onUse?: (row: TuneRow) => void
}

function Headline({ r, rows, keys, rules, onUse }: ViewProps) {
  const verdict = tuneVerdict(rows, r.luck)
  const top = rows[0]
  const at = rows.findIndex((x) => x.now)
  const now = rows[at]
  const notes: ReactNode[] = []
  if (r.skipped?.length)
    notes.push(`Left out: ${r.skipped.map((s) => `${s.symbol} (${s.reason})`).join(', ')}.`)
  if (r.luck?.dsr != null)
    notes.push(
      `Luck check: ${Math.round(r.luck.dsr * 100)}% sure the best set has a real edge, after allowing for ${plural(r.luck.trials, 'set')} tried. ${r.luck.dsr >= LUCK_BAR ? 'That passes.' : `Below ${LUCK_BAR * 100}%, it may only be the luckiest one.`}`,
    )
  if (r.stale?.length) notes.push(`Bars stop early for ${r.stale.join(', ')}.`)
  if (r.tuned_on && r.tuned_on.days + (r.checked_on?.days ?? 0) < r.days)
    notes.push(
      `Only ${r.tuned_on.days + (r.checked_on?.days ?? 0)} of the ${r.days} days asked for had bars.`,
    )
  return (
    <section className="flex flex-wrap items-start gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-80">
        <h3 className="text-lg font-semibold tracking-tight">{verdict.title}</h3>
        {top && verdict.kind !== 'none' && (
          <p className="mt-1 max-w-[72ch] text-sm text-muted-foreground">
            {!top.now && (
              <>
                Best: <span className="text-foreground">{setText(top.params, keys, rules)}</span>,{' '}
                <span className={toneText(top.net)}>{money(top.net)}</span>.{' '}
                {now && (
                  <>
                    Your current values came {fmt(at + 1)} of {fmt(rows.length)} with{' '}
                    <span className={toneText(now.net)}>{money(now.net)}</span>.{' '}
                  </>
                )}
              </>
            )}
            {top.check && r.checked_on && (
              <>
                On the {r.checked_on.days} unseen days {top.now ? 'they' : 'the best set'} made{' '}
                <span className={toneText(top.check.net)}>{money(top.check.net)}</span>
                {!top.now && now?.check && (
                  <>
                    {' '}
                    and yours <span className={toneText(now.check.net)}>{money(now.check.net)}</span>
                  </>
                )}
                .
              </>
            )}
          </p>
        )}
        <p className="mt-1 text-xs text-muted-foreground">
          {plural(r.symbols.length - (r.skipped?.length ?? 0), 'stock')} together
          {r.tuned_on && `, tuned on ${span(r.tuned_on)}`}
          {r.checked_on && `, checked on ${span(r.checked_on)}`}. After {costText(r)}.
        </p>
        {notes.map((n, i) => (
          <p key={i} className="mt-1 text-xs text-warning">
            {n}
          </p>
        ))}
      </div>
      {onUse && verdict.kind === 'better' && <Button onClick={() => onUse(top)}>Use these values…</Button>}
    </section>
  )
}

/** Average result for each pair of two settings' values: a broad green area is worth more than one cell. */
function PairGrid({ r, rows, keys, rules }: ViewProps) {
  const [pair, setPair] = useState<[string, string]>([keys[keys.length - 1], keys[keys.length - 2]])
  const [x, y] = pair
  const xs = r.values[x]
  const ys = r.values[y]
  const grid = tuneGrid(rows, x, xs, y, ys)
  const max = Math.max(1, ...grid.flat().map((v) => Math.abs(v ?? 0)))
  // picking the other axis's setting swaps the two
  const pick = (axis: 0 | 1, k: string) => setPair(axis === 0 ? [k, k === y ? x : y] : [k === x ? y : x, k])
  const select = (axis: 0 | 1) => (
    <Select value={pair[axis]} onValueChange={(v) => v && pick(axis, String(v))}>
      <SelectTrigger aria-label={axis ? 'Rows' : 'Columns'} className="w-44">
        <SelectValue>{title(r.strategy, pair[axis])}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {keys.map((k) => (
          <SelectItem key={k} value={k}>
            {title(r.strategy, k)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
  return (
    <Block
      title="Where it works"
      action={
        <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {select(1)} by {select(0)}
        </span>
      }
    >
      <p className="mb-3 max-w-[72ch] text-sm text-muted-foreground">
        Average result of every combination with that pair. Trust a broad green area; one green cell among red
        is usually luck.
      </p>
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-0.5 text-xs tabular-nums">
          <thead>
            <tr>
              <td className="pr-2 text-right text-muted-foreground">
                {title(r.strategy, y)} ↓ {title(r.strategy, x)} →
              </td>
              {xs.map((v) => (
                <th key={v} scope="col" className="px-2 py-1 font-normal text-muted-foreground">
                  {showValue(v, rules[x])}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.map((line, i) => (
              <tr key={ys[i]}>
                <th scope="row" className="px-2 text-right font-normal text-muted-foreground">
                  {showValue(ys[i], rules[y])}
                </th>
                {line.map((v, j) => {
                  const own = xs[j] === r.current[x] && ys[i] === r.current[y]
                  return (
                    <td
                      key={xs[j]}
                      className={cn(
                        'h-10 min-w-20 rounded-sm px-2 text-center',
                        own && 'outline-2 -outline-offset-2 outline-accent',
                      )}
                      style={
                        v == null
                          ? undefined
                          : {
                              background: `color-mix(in srgb, var(--${v >= 0 ? 'up' : 'down'}) ${Math.round(8 + 34 * (Math.abs(v) / max))}%, transparent)`,
                            }
                      }
                    >
                      {v == null ? <span className="text-muted-foreground">skipped</span> : money(v)}
                      {own && <span className="block text-2xs text-muted-foreground">now</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Block>
  )
}

function Ranking({ r, rows, keys, rules, onUse }: ViewProps) {
  const [all, setAll] = useState(false)
  const shown = rows.slice(0, all ? ALL : TOP).map((row, i) => ({ row, rank: i + 1 }))
  const at = rows.findIndex((x) => x.now)
  if (at >= shown.length) shown.push({ row: rows[at], rank: at + 1 })
  return (
    <Block
      title="Ranking"
      hint={`${fmt(Math.min(rows.length, all ? ALL : TOP))} of ${fmt(rows.length)}, by profit on the ${r.tuned_on?.days} tuning days`}
      action={
        rows.length > TOP && (
          <button type="button" className={textLink} onClick={() => setAll(!all)}>
            {all ? `Top ${TOP} only` : rows.length > ALL ? `Show ${ALL}` : 'Show all'}
          </button>
        )
      }
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>#</TableHead>
            {keys.map((k) => (
              <TableHead key={k} className="text-right">
                {title(r.strategy, k)}
              </TableHead>
            ))}
            <TableHead className="text-right">Profit</TableHead>
            {r.checked_on && <TableHead className="text-right">Unseen {r.checked_on.days} days</TableHead>}
            <TableHead className="text-right">Trades</TableHead>
            <TableHead className="text-right">Won</TableHead>
            <TableHead className="text-right">Max drawdown</TableHead>
            {onUse && <TableHead />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map(({ row, rank }) => (
            <TableRow key={rank} className={cn(row.now && 'bg-accent-subtle')}>
              <TableCell>
                {rank}
                {row.now && <span className="ml-1.5 text-muted-foreground">now</span>}
              </TableCell>
              {keys.map((k) => (
                <TableCell key={k} className="text-right">
                  {showValue(row.params[k], rules[k])}
                </TableCell>
              ))}
              <TableCell className={cn('text-right', toneText(row.net))}>{money(row.net)}</TableCell>
              {r.checked_on && (
                <TableCell className={cn('text-right', toneText(row.check?.net))}>
                  {money(row.check?.net)}
                </TableCell>
              )}
              <TableCell className="text-right">{row.trades}</TableCell>
              <TableCell className="text-right">
                {row.trades ? `${Math.round(row.win_rate)}%` : '—'}
              </TableCell>
              <TableCell className="text-right">{inr(Math.round(row.max_dd))}</TableCell>
              {onUse && (
                <TableCell className="text-right">
                  {!row.now && (
                    <button
                      type="button"
                      className={textLink}
                      aria-label={`Use the values ranked ${rank}`}
                      onClick={() => onUse(row)}
                    >
                      Use…
                    </button>
                  )}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Block>
  )
}

function UseValues({
  ap,
  row,
  keys,
  rules,
  strategy,
  onClose,
}: {
  ap: Autopilot
  row: TuneRow
  keys: string[]
  rules: TuneSetup['rules']
  strategy: string
  onClose: () => void
}) {
  const invalidate = useInvalidate()
  const save = useMutation({
    mutationFn: () =>
      updateAutopilot(ap.id, {
        ...withLists(ap.config),
        params: { ...ap.config.params, ...row.params },
      }),
    onSuccess: () => {
      invalidate()
      toast.success('Saved. The next pick uses these values.')
      onClose()
    },
    onError: (e) => toast.error(errText(e)),
  })
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Use these values in “{ap.config.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {ap.config.mode === 'live'
              ? 'This Autopilot trades real money. It will trade with these values from the next pick.'
              : 'It uses them from the next pick.'}{' '}
            The old values stay in Config, where you can go back to them.
            {row.check && row.check.net <= 0 && ' This set lost money on the unseen days.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="space-y-1 text-sm tabular-nums">
          {keys.map((k) => (
            <li key={k} className="flex justify-between gap-4">
              <span className="text-muted-foreground">{title(strategy, k)}</span>
              {showValue(row.params[k], rules[k])}
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={save.isPending} onClick={() => save.mutate()}>
            Use these values
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
