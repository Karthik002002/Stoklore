// The side panel beside a position chart (paper and live): the numbers, then the edits you'd make
// mid-trade - stop to breakeven, add a stop or target, take part off, close. Presentational: the page
// owns the position and passes handlers; one it leaves out is a button that isn't there.
import { useState } from 'react'
import { Button, Input } from '@/design-system'
import { fmt, inr } from '@/lib/format'
import { cn } from '@/lib/utils'

type Props = {
  direction: 'long' | 'short'
  qty: number
  avg: number
  last: number | null
  pnl: number | null
  stop: number | null
  target: number | null
  /** Extra rows under the levels (live: realised P&L). */
  extra?: { label: string; value: string }[]
  /** "paper" or "live · <broker>" - says where an edit goes. */
  venue: string
  onStopToBreakeven?: () => void
  onAddStop?: () => void
  onAddTarget?: () => void
  onClosePart?: (qty: number) => void
  onClose: () => void
  busy?: boolean
  /** Shown at the bottom: what this venue can't do and why. */
  note?: string
}

const pct = (price: number | null, avg: number) =>
  price == null || !avg ? '' : `${price >= avg ? '+' : ''}${fmt(((price - avg) / avg) * 100, 2)}%`

export default function PositionTicket(p: Props) {
  const [part, setPart] = useState('')
  const sign = p.direction === 'long' ? 1 : -1
  const risk = p.stop == null ? null : Math.abs(p.avg - p.stop)
  const r = risk && p.last != null ? ((p.last - p.avg) * sign) / risk : null
  const rr = risk && p.target != null ? Math.abs(p.target - p.avg) / risk : null
  const partQty = Math.floor(Number(part))
  const row = (label: string, value: React.ReactNode, sub?: React.ReactNode, cls?: string) => (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn('tabular-nums', cls)}>
        {value}
        {sub && <span className="ml-1.5 text-[11px] text-muted-foreground">{sub}</span>}
      </dd>
    </div>
  )
  const btn = 'h-8 text-xs active:scale-[0.97] transition-transform duration-150 ease-out'
  return (
    <aside className="flex w-64 shrink-0 flex-col gap-3 overflow-y-auto border-l border-border bg-card p-3 text-xs">
      <div className="flex items-center gap-2">
        <span
          className={cn(
            'rounded px-1.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase',
            p.direction === 'long' ? 'bg-up/15 text-up' : 'bg-down/15 text-down',
          )}
        >
          {p.direction}
        </span>
        <span className="font-medium tabular-nums">
          {p.qty} @ {inr(p.avg)}
        </span>
        <span className="ml-auto text-[11px] text-muted-foreground">{p.venue}</span>
      </div>

      <dl className="space-y-1.5">
        {row('Last', p.last == null ? '—' : inr(p.last), pct(p.last, p.avg))}
        {row(
          'P&L',
          p.pnl == null ? '—' : inr(p.pnl),
          r == null ? undefined : `${r >= 0 ? '+' : ''}${fmt(r, 2)}R`,
          p.pnl == null ? undefined : p.pnl >= 0 ? 'text-up' : 'text-down',
        )}
        {row(
          'Stop',
          p.stop == null ? '—' : inr(p.stop),
          p.stop == null ? 'unprotected' : pct(p.stop, p.avg),
          'text-down',
        )}
        {row(
          'Target',
          p.target == null ? '—' : inr(p.target),
          p.target == null ? 'none set' : pct(p.target, p.avg),
          'text-up',
        )}
        {row('R:R', rr == null ? '—' : `${fmt(rr, 2)}R`)}
        {p.extra?.map((e) => (
          <div key={e.label}>{row(e.label, e.value)}</div>
        ))}
      </dl>

      <div className="grid grid-cols-2 gap-1.5">
        {p.onStopToBreakeven && (
          <Button
            size="sm"
            variant="outline"
            className={btn}
            disabled={p.busy || p.stop == null}
            onClick={p.onStopToBreakeven}
          >
            Stop → BE
          </Button>
        )}
        {p.onAddStop && (
          <Button size="sm" variant="outline" className={btn} disabled={p.busy} onClick={p.onAddStop}>
            + Stop
          </Button>
        )}
        {p.onAddTarget && (
          <Button size="sm" variant="outline" className={btn} disabled={p.busy} onClick={p.onAddTarget}>
            + Target
          </Button>
        )}
      </div>

      {p.onClosePart && p.qty > 1 && (
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (partQty > 0 && partQty < p.qty) {
              p.onClosePart!(partQty)
              setPart('')
            }
          }}
        >
          <Input
            type="number"
            min={1}
            max={p.qty - 1}
            step={1}
            inputMode="numeric"
            placeholder="Qty"
            aria-label="Quantity to close"
            value={part}
            onChange={(e) => setPart(e.target.value)}
            className="h-8 text-xs tabular-nums"
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            className={cn(btn, 'shrink-0')}
            disabled={p.busy || !(partQty > 0 && partQty < p.qty)}
          >
            Close part
          </Button>
        </form>
      )}

      <Button
        size="sm"
        variant="outline"
        className={cn(btn, 'border-down/50 text-down hover:bg-down/10')}
        disabled={p.busy}
        onClick={p.onClose}
      >
        Close position
      </Button>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {p.note ??
          'Changes save at once. Drag the lines on the chart, or right-click it to add a level there.'}
      </p>
    </aside>
  )
}
