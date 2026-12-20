import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Badge } from '@/design-system'
import { inr } from '@/lib/format'
import { cn } from '@/lib/utils'
import type {
  Autopilot,
  AutopilotConfig,
  AutopilotDay,
  AutopilotMode,
  AutopilotNumbers,
} from '@/services/api'

// What the Autopilot list, detail tabs and setup page share: labels, number formats, the per-day
// bars and the plain titled box.

export const MODE_LABEL: Record<AutopilotMode, string> = {
  backtest: 'Backtest only',
  paper: 'Paper',
  live: 'Live',
}
const MODE_VARIANT = { backtest: 'secondary', paper: 'accent', live: 'destructive' } as const
export const TREND = { up: 'trending up', down: 'trending down', flat: 'sideways' } as const

export const money = (v: number | null | undefined) =>
  v == null ? '—' : `${Math.round(v) > 0 ? '+' : Math.round(v) < 0 ? '−' : ''}${inr(Math.abs(Math.round(v)))}`
export const toneText = (v: number | null | undefined) =>
  v == null || v === 0 ? '' : v > 0 ? 'text-up' : 'text-down'
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

const local = (iso: string) => new Date(`${iso}T00:00:00`)
export const dayLabel = (iso: string) =>
  local(iso)
    .toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
    .replace(',', '')
export const longDay = (iso: string) =>
  local(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }).replace(',', '')
export const shortDay = (iso: string) =>
  local(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

const IST = 'Asia/Kolkata'
/** A server timestamp as its IST calendar day, "2026-12-15". */
export const istDay = (at: string | Date) => new Date(at).toLocaleDateString('en-CA', { timeZone: IST })
export const istTime = (at: string) =>
  new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: IST })
export const whenLabel = (at: string) =>
  `${istDay(at) === istDay(new Date()) ? 'today' : new Date(at).toLocaleDateString('en-GB', { weekday: 'short', timeZone: IST })} at ${istTime(at)}`

/** The day's number: the engine's own when it traded, the backtest's otherwise. */
export const result = (d: AutopilotDay | null | undefined): AutopilotNumbers | null =>
  d?.paper ?? d?.backtest ?? null
/** "3 trades, 2 won, after ₹72 costs." */
export const resultText = (n: AutopilotNumbers) =>
  n.trades
    ? `${plural(n.trades, 'trade')}, ${n.wins} won, after ${inr(Math.round(n.costs))} costs.`
    : 'No stock gave an entry.'

/** A config saved when the source was one watchlist, in the many-lists shape the form edits. */
export const withLists = ({ watchlist, ...c }: AutopilotConfig): AutopilotConfig => ({
  ...c,
  watchlists: c.watchlists?.length ? c.watchlists : watchlist ? [watchlist] : [],
  symbols: c.symbols ?? [],
  slippage_bps: c.slippage_bps ?? 2, // saved before costs were Dhan's own
})
/** "Swing + Momentum + 3 stocks", or the screen's address. */
export const sourceLabel = (c: AutopilotConfig) => {
  if (c.source !== 'watchlist')
    return c.screen_url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') || 'a screener.in screen'
  const { watchlists, symbols } = withLists(c)
  const picked = symbols.length <= 3 ? symbols : [`${symbols.length} stocks`]
  return [...watchlists, ...picked].join(' + ') || 'nothing yet'
}

/** A day's stored summary, the same text Telegram gets, without its "Autopilot · name" first line. */
export function SummaryText({ text }: { text: string }) {
  return (
    <p className="max-w-[80ch] text-sm leading-relaxed whitespace-pre-line">
      {text.replace(/^Autopilot · .*\n/, '')}
    </p>
  )
}

export function useInvalidate() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ['autopilot'] })
}

export function ModeBadge({ ap }: { ap: Autopilot }) {
  if (ap.paused) return <Badge variant="warning">Paused</Badge>
  return <Badge variant={MODE_VARIANT[ap.config.mode]}>{MODE_LABEL[ap.config.mode]}</Badge>
}

/** A titled box. Quieter than Panel: no header strip, a sentence-case title. */
export function Block({
  title,
  hint,
  action,
  children,
  className,
}: {
  title?: ReactNode
  hint?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('min-w-0 rounded-md border border-border bg-card p-4', className)}>
      {title && (
        <header className="mb-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <h2 className="text-sm font-semibold">{title}</h2>
          {hint && <span className="text-xs text-muted-foreground tabular-nums">{hint}</span>}
          {action && <span className="ml-auto">{action}</span>}
        </header>
      )}
      {children}
    </section>
  )
}

export const textLink =
  'text-xs text-accent underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline'

/** One bar per day around a zero line, oldest first. With `onPick` each bar is a button. */
export function DayBars({
  days,
  selected,
  onPick,
  className,
}: {
  days: { day: string; net: number | null | undefined }[]
  selected?: string
  onPick?: (day: string) => void
  className?: string
}) {
  const max = Math.max(1, ...days.map((d) => Math.abs(d.net ?? 0)))
  return (
    <span className={cn('flex min-w-0 gap-0.5', className)} aria-hidden={onPick ? undefined : true}>
      {days.map((d) => {
        const net = d.net ?? 0
        const bar = (
          <>
            <i className="absolute inset-x-0 top-1/2 border-t border-border" />
            {net !== 0 && (
              <i
                className={cn(
                  'absolute inset-x-[12%] rounded-[1px]',
                  net > 0 ? 'bottom-1/2 bg-up' : 'top-1/2 bg-down',
                )}
                style={{ height: `${Math.max(4, (Math.abs(net) / max) * 48)}%` }}
              />
            )}
          </>
        )
        const box = 'relative h-full max-w-4.5 min-w-1 flex-1'
        if (!onPick)
          return (
            <span key={d.day} className={box}>
              {bar}
            </span>
          )
        const on = d.day === selected
        const label = `${dayLabel(d.day)}, ${d.net == null ? 'no result' : money(d.net)}`
        return (
          <button
            key={d.day}
            type="button"
            title={label}
            aria-label={label}
            aria-current={on ? 'date' : undefined}
            onClick={() => onPick(d.day)}
            className={cn(
              box,
              'rounded-xs outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted',
              on && 'bg-muted shadow-[inset_0_-2px_var(--accent)]',
            )}
          >
            {bar}
          </button>
        )
      })}
    </span>
  )
}
