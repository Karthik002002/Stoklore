// /options?tab=builder - the strategy builder: legs priced off the end-of-day chain, payoff at the
// first expiry and on a target date, breakevens, max profit/loss, probability of profit and the
// combined Greeks. All the maths is lib/optionsMath.ts (pure, self-checked); this file is the UI.
// Legs live in the URL (`legs`), so a strategy survives a reload and can be shared as a link.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { useQueries } from '@tanstack/react-query'
import { PlusIcon, Trash2Icon } from 'lucide-react'
import {
  Button,
  EmptyState,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  Stat,
  StatStrip,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/design-system'
import { compact, fmt, formatDate } from '@/lib/format'
import type { Leg, LegKind, Market } from '@/lib/optionsMath'
import {
  TEMPLATES,
  addDays,
  breakevens,
  curves,
  daysBetween,
  extremes,
  firstExpiry,
  fromTemplate,
  netPremium,
  pnl,
  probProfit,
  strategyGreeks,
} from '@/lib/optionsMath'
import { cn } from '@/lib/utils'
import type { OptionChain } from '@/services/api'
import { getOptionChain } from '@/services/api'

const inr = (v: number | null | undefined) =>
  v == null ? 'Unlimited' : `${v < 0 ? '−' : ''}₹${fmt(Math.abs(v), 0)}`
const pnlTone = (v: number | null | undefined) =>
  v == null ? undefined : v > 0 ? 'up' : v < 0 ? 'down' : undefined

/** The leg's market price and IV from its expiry's chain (FUT: the future, or the parity forward). */
function quote(chain: OptionChain | undefined, kind: LegKind, strike: number) {
  if (!chain) return { price: null as number | null, iv: null as number | null }
  if (kind === 'FUT') return { price: chain.future ?? chain.forward, iv: null }
  const row = chain.rows.find((r) => r.strike === strike)
  const s = kind === 'CE' ? row?.ce : row?.pe
  return { price: s?.price ?? null, iv: s?.iv ?? null }
}

export default function OptionsBuilder({
  c,
  date,
  expiries,
  legs,
  setLegs,
}: {
  c: OptionChain
  date?: string
  expiries: { expiry: string; dte: number }[]
  legs: Leg[]
  setLegs: (legs: Leg[]) => void
}) {
  // one chain per expiry the legs use (the page's own chain is cached under the same key)
  const exps = useMemo(() => [...new Set([c.expiry, ...legs.map((l) => l.expiry)])], [c.expiry, legs])
  const results = useQueries({
    queries: exps.map((e) => ({
      queryKey: ['options', 'chain', c.underlying, e, date],
      queryFn: () => getOptionChain(c.underlying, e, date),
    })),
  })
  const chains = useMemo(() => {
    const out: Record<string, OptionChain> = {}
    results.forEach((r, i) => r.data && (out[exps[i]] = r.data))
    return out
  }, [results, exps])

  const spot = c.spot ?? c.forward ?? 0
  const market: Market = useMemo(
    () => ({
      spot,
      rate: c.rate,
      asof: c.date,
      lot: (e) => chains[e]?.lot ?? c.lot ?? 1,
      basis: (e) => (chains[e]?.forward && spot ? chains[e].forward! / spot : 1),
    }),
    [chains, c, spot],
  )

  const [daysFwd, setDaysFwd] = useState(0)
  const [ivShift, setIvShift] = useState(0)
  const [width, setWidth] = useState(10) // ±% of spot on the chart

  const ready = legs.length > 0 && legs.every((l) => chains[l.expiry])
  const end = legs.length ? firstExpiry(legs) : c.expiry
  const maxDays = Math.max(0, daysBetween(c.date, end))
  const target = addDays(c.date, Math.min(daysFwd, maxDays))

  const stats = useMemo(() => {
    if (!ready || !spot) return null
    const lo = spot * (1 - width / 100)
    const hi = spot * (1 + width / 100)
    const cv = curves(legs, market, lo, hi, target, ivShift)
    const wide = curves(legs, market, spot * 0.5, spot * 1.5, end, ivShift, 2001) // breakevens beyond the chart too
    const be = breakevens(wide.xs, wide.expiry)
    return {
      cv,
      be,
      ext: extremes(legs, market),
      net: netPremium(legs, market),
      pop: c.atm_iv ? probProfit(legs, market, c.atm_iv) : null,
      g: strategyGreeks(legs, spot, target, market, ivShift),
      now: pnl(legs, spot, target, market, ivShift),
    }
  }, [ready, legs, market, spot, width, target, ivShift, end, c.atm_iv])

  const strikesFor = (e: string) => (chains[e] ?? c).rows.map((r) => r.strike)
  const fresh = (l: Omit<Leg, 'entry' | 'iv'>): Leg => {
    const q = quote(chains[l.expiry] ?? (l.expiry === c.expiry ? c : undefined), l.kind, l.strike)
    return { ...l, entry: q.price ?? 0, iv: q.iv }
  }
  const update = (i: number, patch: Partial<Leg>, reprice = false) => {
    const next = legs.map((l, j) =>
      j === i ? (reprice ? fresh({ ...l, ...patch }) : { ...l, ...patch }) : l,
    )
    setLegs(next)
  }
  const add = (kind: LegKind) =>
    setLegs(
      [...legs, fresh({ side: 'buy', kind, strike: c.atm ?? 0, expiry: c.expiry, lots: 1 })].slice(0, 12),
    )
  const applyTemplate = (id: string) => {
    const far = expiries.find((e) => e.expiry > c.expiry)?.expiry
    const t = fromTemplate(id, strikesFor(c.expiry), c.atm ?? 0, c.expiry, far)
    if (t) setLegs(t.map((l) => (l.expiry === c.expiry ? fresh(l) : { ...l, entry: 0, iv: null })))
  }
  // a leg on another expiry (a calendar's far leg, or an expiry just switched) is priced once its chain arrives
  const unpriced = legs.findIndex((l) => l.entry === 0 && chains[l.expiry])
  useEffect(() => {
    if (unpriced >= 0) update(unpriced, {}, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run only when a new leg becomes priceable
  }, [unpriced, chains])

  return (
    <div className="mt-3 space-y-3">
      <Panel>
        <PanelHeader>
          <PanelTitle hint={`priced at ${formatDate(c.date)} closes · lot ${c.lot ?? '—'}`}>Legs</PanelTitle>
          <span className="flex-1" />
          <select
            className="h-6 rounded border border-input bg-background px-1 text-xs"
            value=""
            onChange={(e) => e.target.value && applyTemplate(e.target.value)}
          >
            <option value="">Template…</option>
            {TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {t.view}
              </option>
            ))}
          </select>
          {(['CE', 'PE', 'FUT'] as const).map((k) => (
            <Button key={k} size="xs" variant="outline" onClick={() => add(k)}>
              <PlusIcon className="size-3" /> {k === 'CE' ? 'Call' : k === 'PE' ? 'Put' : 'Future'}
            </Button>
          ))}
          {legs.length > 0 && (
            <Button size="xs" variant="ghost" onClick={() => setLegs([])}>
              Clear
            </Button>
          )}
        </PanelHeader>
        {legs.length === 0 ? (
          <EmptyState
            title="No legs yet"
            description="Pick a template, or add calls, puts and futures one by one."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular">
              <thead className="text-2xs text-muted-foreground uppercase">
                <tr className="[&>th]:px-2 [&>th]:py-1 [&>th]:text-left [&>th]:font-medium">
                  <th>Side</th>
                  <th>Type</th>
                  <th>Expiry</th>
                  <th>Strike</th>
                  <th>Lots</th>
                  <th className="!text-right">Entry</th>
                  <th className="!text-right">Now</th>
                  <th className="!text-right">IV</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {legs.map((l, i) => {
                  const q = quote(chains[l.expiry], l.kind, l.strike)
                  return (
                    <tr key={i} className="border-t border-border/60 [&>td]:px-2 [&>td]:py-1">
                      <td>
                        <button
                          type="button"
                          onClick={() => update(i, { side: l.side === 'buy' ? 'sell' : 'buy' })}
                          className={cn(
                            'w-12 rounded px-1.5 py-0.5 text-2xs font-semibold uppercase',
                            l.side === 'buy' ? 'bg-up/15 text-up' : 'bg-down/15 text-down',
                          )}
                        >
                          {l.side}
                        </button>
                      </td>
                      <td>
                        <select
                          className="h-6 rounded border border-input bg-background px-1"
                          value={l.kind}
                          onChange={(e) => update(i, { kind: e.target.value as LegKind }, true)}
                        >
                          <option value="CE">Call</option>
                          <option value="PE">Put</option>
                          <option value="FUT">Future</option>
                        </select>
                      </td>
                      <td>
                        <select
                          className="h-6 rounded border border-input bg-background px-1"
                          value={l.expiry}
                          onChange={(e) =>
                            update(i, { expiry: e.target.value, entry: 0 }, !!chains[e.target.value])
                          }
                        >
                          {expiries.map((e) => (
                            <option key={e.expiry} value={e.expiry}>
                              {formatDate(e.expiry)} ({e.dte}d)
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {l.kind === 'FUT' ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <select
                            className="h-6 rounded border border-input bg-background px-1"
                            value={l.strike}
                            onChange={(e) => update(i, { strike: Number(e.target.value) }, true)}
                          >
                            {strikesFor(l.expiry).map((k) => (
                              <option key={k} value={k}>
                                {fmt(k, 0)}
                                {k === (chains[l.expiry] ?? c).atm ? ' · ATM' : ''}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          max={1000}
                          className="h-6 w-14 rounded border border-input bg-background px-1"
                          value={l.lots}
                          onChange={(e) =>
                            update(i, {
                              lots: Math.max(1, Math.min(1000, Math.round(Number(e.target.value) || 1))),
                            })
                          }
                        />
                      </td>
                      <td className="text-right">
                        <input
                          type="number"
                          step="0.05"
                          min={0}
                          className="h-6 w-20 rounded border border-input bg-background px-1 text-right"
                          value={l.entry}
                          onChange={(e) => update(i, { entry: Math.max(0, Number(e.target.value) || 0) })}
                        />
                      </td>
                      <td className="text-right">{fmt(q.price)}</td>
                      <td className="text-right">
                        {l.kind === 'FUT' ? (
                          '—'
                        ) : (
                          <input
                            type="number"
                            step="0.5"
                            min={0.5}
                            className="h-6 w-16 rounded border border-input bg-background px-1 text-right"
                            value={l.iv ?? ''}
                            placeholder="—"
                            onChange={(e) =>
                              update(i, {
                                iv: e.target.value === '' ? null : Math.max(0.5, Number(e.target.value)),
                              })
                            }
                          />
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          aria-label="Remove leg"
                          onClick={() => setLegs(legs.filter((_, j) => j !== i))}
                          className="text-muted-foreground hover:text-down"
                        >
                          <Trash2Icon className="size-3.5" />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {stats && (
        <>
          <StatStrip bordered>
            <Stat
              label={stats.net >= 0 ? 'Net credit' : 'Net debit'}
              value={`₹${fmt(Math.abs(stats.net), 0)}`}
              tone={stats.net >= 0 ? 'up' : 'down'}
            />
            <Stat label="Max profit" value={inr(stats.ext.maxProfit)} tone="up" hint="at the first expiry" />
            <Stat label="Max loss" value={inr(stats.ext.maxLoss)} tone="down" hint="at the first expiry" />
            <Stat
              label="Breakevens"
              value={stats.be.length ? stats.be.map((b) => fmt(b, 0)).join(' · ') : '—'}
              hint={
                stats.be.length && spot
                  ? stats.be
                      .map((b) => `${b > spot ? '+' : ''}${fmt(((b - spot) / spot) * 100, 1)}%`)
                      .join(' · ')
                  : undefined
              }
            />
            <Stat
              label="Prob. of profit"
              value={stats.pop == null ? '—' : `${fmt(stats.pop * 100, 0)}%`}
              hint={`lognormal at ATM IV ${fmt(c.atm_iv, 1)}% - an estimate`}
            />
            <Stat
              label={daysFwd ? `P&L on ${formatDate(target)}` : 'P&L now'}
              value={inr(stats.now)}
              tone={pnlTone(stats.now)}
              hint={`at spot ${fmt(spot, 0)}${ivShift ? `, IV ${ivShift > 0 ? '+' : ''}${ivShift}` : ''}`}
            />
            <Stat label="Delta" value={fmt(stats.g.delta, 1)} hint="₹ per point" />
            <Stat label="Gamma" value={fmt(stats.g.gamma, 3)} />
            <Stat label="Theta" value={inr(stats.g.theta)} tone={pnlTone(stats.g.theta)} hint="per day" />
            <Stat label="Vega" value={inr(stats.g.vega)} hint="per 1 IV point" />
          </StatStrip>

          <Panel>
            <PanelHeader>
              <PanelTitle hint="solid: at the first expiry · dashed: on the target date">Payoff</PanelTitle>
              <span className="flex-1" />
              <Slider
                label="Days forward"
                value={Math.min(daysFwd, maxDays)}
                min={0}
                max={maxDays}
                onChange={setDaysFwd}
                show={(v) => `${v}d`}
              />
              <Slider
                label="IV"
                value={ivShift}
                min={-10}
                max={10}
                onChange={setIvShift}
                show={(v) => `${v > 0 ? '+' : ''}${v}`}
              />
              <Slider
                label="Range"
                value={width}
                min={2}
                max={30}
                onChange={setWidth}
                show={(v) => `±${v}%`}
              />
            </PanelHeader>
            <PanelBody>
              <PayoffChart
                xs={stats.cv.xs}
                expiry={stats.cv.expiry}
                target={stats.cv.target}
                spot={spot}
                be={stats.be}
              />
            </PanelBody>
          </Panel>
          <p className="text-2xs text-muted-foreground">
            Entry defaults to the {formatDate(c.date)} close (or settlement price) - edit it to your own fill.
            Legs after the first expiry are valued at their IV (editable) with the time they have left. No
            brokerage, taxes or margin.{' '}
            <Tooltip>
              <TooltipTrigger render={<span className="underline decoration-dotted" />}>
                Backtest this
              </TooltipTrigger>
              <TooltipContent>Coming with the options backtester.</TooltipContent>
            </Tooltip>
          </p>
        </>
      )}
      {legs.length > 0 && !ready && (
        <p className="text-xs text-muted-foreground">Loading the other expiries…</p>
      )}
    </div>
  )
}

function Slider({
  label,
  value,
  min,
  max,
  onChange,
  show,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  show: (v: number) => string
}) {
  return (
    <label className="flex items-center gap-1.5 text-2xs text-muted-foreground">
      {label}
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-20 accent-primary"
      />
      <span className="w-9 tabular text-foreground">{show(value)}</span>
    </label>
  )
}

/** P&L (₹) against the underlying's level, profit shaded green and loss red under the expiry curve. */
function PayoffChart({
  xs,
  expiry,
  target,
  spot,
  be,
}: {
  xs: number[]
  expiry: number[]
  target: number[]
  spot: number
  be: number[]
}) {
  const ref = useRef<SVGSVGElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const W = 720,
    H = 280,
    L = 64,
    R = 12,
    T = 10,
    B = 26
  let lo = Math.min(0, ...expiry, ...target)
  let hi = Math.max(0, ...expiry, ...target)
  const pad = (hi - lo || 1) * 0.08
  lo -= pad
  hi += pad
  const x0 = xs[0],
    x1 = xs[xs.length - 1]
  const x = (v: number) => L + ((v - x0) / (x1 - x0)) * (W - L - R)
  const y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B)
  const path = (ys: number[]) =>
    ys.map((v, i) => `${i ? 'L' : 'M'}${x(xs[i]).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const area = (pos: boolean) =>
    `M${x(x0)},${y(0)}` +
    expiry
      .map((v, i) => `L${x(xs[i]).toFixed(1)},${y(pos ? Math.max(v, 0) : Math.min(v, 0)).toFixed(1)}`)
      .join('') +
    `L${x(x1)},${y(0)}Z`
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => x0 + f * (x1 - x0))
  const yTicks = [hi - pad, 0, lo + pad].filter((v, i, a) => a.indexOf(v) === i)
  const onMove = (e: MouseEvent) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const px = ((e.clientX - r.left) / r.width) * W
    const i = Math.round(((px - L) / (W - L - R)) * (xs.length - 1))
    setHover(i >= 0 && i < xs.length ? i : null)
  }
  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full"
      onMouseMove={onMove}
      onMouseLeave={() => setHover(null)}
      role="img"
    >
      <path d={area(true)} fill="var(--up)" opacity={0.12} />
      <path d={area(false)} fill="var(--down)" opacity={0.12} />
      {yTicks.map((v) => (
        <g key={v}>
          <line
            x1={L}
            x2={W - R}
            y1={y(v)}
            y2={y(v)}
            stroke="var(--border)"
            strokeDasharray={v === 0 ? undefined : '2 3'}
          />
          <text x={L - 4} y={y(v) + 3} textAnchor="end" className="fill-muted-foreground text-[10px]">
            {v === 0 ? '0' : `${v < 0 ? '−' : ''}${compact(Math.abs(v))}`}
          </text>
        </g>
      ))}
      {ticks.map((v) => (
        <text key={v} x={x(v)} y={H - 8} textAnchor="middle" className="fill-muted-foreground text-[10px]">
          {fmt(v, 0)}
        </text>
      ))}
      <line x1={x(spot)} x2={x(spot)} y1={T} y2={H - B} stroke="var(--primary)" strokeDasharray="3 3" />
      <text x={x(spot) + 3} y={T + 9} className="fill-primary text-[10px]">
        spot
      </text>
      {be
        .filter((b) => b >= x0 && b <= x1)
        .map((b) => (
          <circle key={b} cx={x(b)} cy={y(0)} r={3} fill="var(--warning)" />
        ))}
      <path d={path(expiry)} fill="none" stroke="var(--foreground)" strokeWidth={1.8} />
      <path d={path(target)} fill="none" stroke="var(--primary)" strokeWidth={1.4} strokeDasharray="5 3" />
      {hover != null && (
        <g>
          <line
            x1={x(xs[hover])}
            x2={x(xs[hover])}
            y1={T}
            y2={H - B}
            stroke="var(--muted-foreground)"
            strokeWidth={0.6}
          />
          <rect
            x={Math.min(x(xs[hover]) + 6, W - 150)}
            y={T + 14}
            width={142}
            height={44}
            rx={3}
            fill="var(--popover)"
            stroke="var(--border)"
          />
          <text x={Math.min(x(xs[hover]) + 12, W - 144)} y={T + 28} className="fill-foreground text-[10px]">
            {fmt(xs[hover], 0)} ({xs[hover] >= spot ? '+' : ''}
            {fmt(((xs[hover] - spot) / spot) * 100, 1)}%)
          </text>
          <text x={Math.min(x(xs[hover]) + 12, W - 144)} y={T + 41} className="fill-foreground text-[10px]">
            Expiry {inr(expiry[hover])}
          </text>
          <text x={Math.min(x(xs[hover]) + 12, W - 144)} y={T + 53} className="fill-primary text-[10px]">
            Target {inr(target[hover])}
          </text>
        </g>
      )}
    </svg>
  )
}
