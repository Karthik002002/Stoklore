// The phone screen's tabs past "Now" (Phone.tsx): Positions, Trades, Next and Activity. Everything comes from
// the same /api/algos answer; the sums are in lib/algos.ts (holdingsOf, tradesOf, activityOf, scheduleOf).
import { useState } from 'react'
import { clock, holdingsOf, scheduleOf, tradesOf, activityOf } from '@/lib/algos'
import { money, price } from '@/lib/simulator'
import { cn } from '@/lib/utils'
import type { AlgosState } from '@/services/api'
import { tone } from './Algos'

const box = 'rounded-md border border-border bg-card'
const empty = (text: string) => <p className={cn(box, 'p-4 text-sm text-muted-foreground')}>{text}</p>

export function Positions({ state: s }: { state: AlgosState }) {
  const h = holdingsOf(s.algos)
  if (!h.rows.length)
    return empty('Nothing held right now. Stocks an algo buys show here, with their profit or loss.')
  return (
    <section aria-label="Positions" className="space-y-3">
      <div className={cn(box, 'grid grid-cols-2 gap-3 p-4')}>
        <div>
          <div className="text-xs text-muted-foreground">Open P&amp;L</div>
          <div className={cn('text-2xl font-medium tabular-nums', tone(h.pnl))}>{money(h.pnl)}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">Money in use</div>
          <div className="text-2xl font-medium tabular-nums">{money(h.inUse, false)}</div>
        </div>
      </div>
      <ul className={cn(box, 'divide-y divide-border')}>
        {h.rows.map((r) => (
          <li
            key={`${r.algo}-${r.sym}`}
            className="flex items-center justify-between gap-3 px-4 py-3 tabular-nums"
          >
            <div className="min-w-0">
              <div className="font-medium">
                {r.sym} <span className="text-xs font-normal text-muted-foreground">{r.algo}</span>
              </div>
              <div className="text-xs text-muted-foreground">
                {r.qty > 0 ? 'Bought' : 'Sold short'} {Math.abs(r.qty)} at {price(r.avg)} · now{' '}
                {price(r.last)}
                {r.since ? ` · since ${clock(r.since)}` : ''}
              </div>
            </div>
            <div className="text-right">
              <div className={cn('font-medium', tone(r.pnl))}>{money(r.pnl)}</div>
              <div className={cn('text-xs', tone(r.pnl))}>
                {((r.pnl / Math.abs(r.qty * r.avg)) * 100).toFixed(2)}%
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function Trades({ state: s }: { state: AlgosState }) {
  const [only, setOnly] = useState<string | null>(null)
  const t = tradesOf(s.algos, only)
  const names = s.algos.filter((a) => a.live?.trades.length).map((a) => a.strategy)
  return (
    <section aria-label="Trades" className="space-y-3">
      {names.length > 1 && (
        <div role="group" aria-label="Which algo" className="flex flex-wrap gap-2">
          {[null, ...names].map((n) => (
            <button
              key={n ?? 'all'}
              type="button"
              aria-pressed={only === n}
              onClick={() => setOnly(n)}
              className={cn(
                'h-9 rounded-full border px-3 text-sm transition-transform active:scale-[0.97]',
                only === n
                  ? 'border-accent bg-accent text-accent-foreground'
                  : 'border-border text-muted-foreground',
              )}
            >
              {n ?? 'All'}
            </button>
          ))}
        </div>
      )}
      {!t.rows.length ? (
        empty("No finished trades today. A trade shows here once it's closed, with what it made or lost.")
      ) : (
        <>
          <div className={cn(box, 'grid grid-cols-3 gap-3 p-4 tabular-nums')}>
            <div>
              <div className="text-xs text-muted-foreground">Made</div>
              <div className={cn('text-xl font-medium', tone(t.pnl))}>{money(t.pnl)}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Won</div>
              <div className="text-xl font-medium">{t.wins}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Lost</div>
              <div className="text-xl font-medium">{t.losses}</div>
            </div>
          </div>
          <ul className={cn(box, 'divide-y divide-border')}>
            {t.rows.map((r) => (
              <li
                key={`${r.algo}-${r.sym}-${r.out}`}
                className="flex items-center justify-between gap-3 px-4 py-3 tabular-nums"
              >
                <div className="min-w-0">
                  <div className="font-medium">
                    {r.sym} <span className="text-xs font-normal text-muted-foreground">{r.algo}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {r.qty > 0 ? 'Long' : 'Short'} {Math.abs(r.qty)} · {price(r.pin)} → {price(r.pout)} ·{' '}
                    {r.at ? `${clock(r.at)}–` : 'until '}
                    {clock(r.out)}
                  </div>
                </div>
                <div className={cn('font-medium', tone(r.pnl))}>{money(r.pnl)}</div>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="text-xs text-muted-foreground">
        Today only. Past days are on the Algo engine page, as reports named
        local-&lt;algo&gt;-paper-&lt;date&gt;.
      </p>
    </section>
  )
}

export function Next({ state: s }: { state: AlgosState }) {
  const auto = s.algos.some((a) => a.auto)
  const items = scheduleOf(s.now, auto, s.closed)
  const h = holdingsOf(s.algos)
  return (
    <section aria-label="What happens next" className="space-y-3">
      {s.closed && (
        <p className="text-sm text-muted-foreground">{s.closed}. This is the plan for a trading day.</p>
      )}
      <ol className={cn(box, 'divide-y divide-border')}>
        {items.map((x) => (
          <li
            key={x.time}
            aria-current={x.next ? 'step' : undefined}
            className={cn(
              'flex items-center gap-4 px-4 py-3 text-sm',
              x.past && 'text-muted-foreground line-through decoration-border',
            )}
          >
            <span className="w-12 font-medium tabular-nums">{x.time}</span>
            <span className="flex-1">{x.what}</span>
            {x.next && (
              <span className="rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">Next</span>
            )}
          </li>
        ))}
      </ol>
      <div className={cn(box, 'p-4 text-sm')}>
        <div className="font-medium">Open trades</div>
        <p className="mt-1 text-muted-foreground">
          {h.rows.length
            ? `${h.rows.length} open (${h.rows.map((r) => r.sym).join(', ')}). Each closes at its stop or target, when its algo's rule says so, or at 15:15 at the latest.`
            : 'None open. Anything bought today is closed by 15:15 at the latest.'}
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Stop and target prices, and what each algo is waiting for, come in a later step: the engine doesn't
          report them yet. Nothing here predicts a trade.
        </p>
      </div>
    </section>
  )
}

export function Activity({ state: s }: { state: AlgosState }) {
  const list = activityOf(s.algos)
  if (!list.length)
    return empty(
      'Nothing has happened yet today. Every buy and sell the algos make shows here, newest first.',
    )
  return (
    <ol aria-label="Today's activity" className={cn(box, 'divide-y divide-border')}>
      {list.map((x, i) => (
        <li key={`${x.t}-${i}`} className="flex items-baseline gap-4 px-4 py-3 text-sm tabular-nums">
          <span className="w-12 shrink-0 text-muted-foreground">{clock(x.t)}</span>
          <span className="flex-1">{x.text}</span>
          {x.pnl != null && <span className={cn('font-medium', tone(x.pnl))}>{money(x.pnl)}</span>}
        </li>
      ))}
    </ol>
  )
}
