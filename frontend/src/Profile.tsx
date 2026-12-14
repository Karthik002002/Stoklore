import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { IconAlertTriangle, IconCheck, IconChevronRight, IconFlame, IconUser } from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/design-system'
import UsageCommitGraph from '@/components/UsageCommitGraph'
import { readStore, secondsOn, subscribeLive } from '@/lib/activityTime'
import { formatDuration } from '@/lib/format'
import { getActivitySummary, type ActivitySummary } from '@/services/api'

// Profile is a single instance mounted once in App - same "dispatch a window event, distant
// component reacts" pattern ChatWidget's tagInChat uses, so anything (the command palette) can
// open it without threading a callback down through App's whole tree. The event opens the full
// history sheet: it isn't anchored to the button, so it works whichever nav style is showing.
const OPEN_EVENT = 'profile:open'

export function openProfile() {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT))
}

/** Today's time against the daily goal; full (and green) once the goal is met. */
function GoalRing({ seconds, goalSeconds, size }: { seconds: number; goalSeconds: number; size: number }) {
  const pct = goalSeconds > 0 ? Math.min(100, (seconds / goalSeconds) * 100) : 0
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r="45" fill="none" strokeWidth="9" className="stroke-muted" />
        <circle
          cx="50"
          cy="50"
          r="45"
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={`${pct} 100`}
          className={cn('transition-[stroke-dasharray] duration-500 ease-out', pct >= 100 ? 'stroke-up' : 'stroke-accent')}
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <span className="font-mono text-lg font-semibold tracking-tight tabular-nums">{formatDuration(seconds)}</span>
        <span className="text-[11px] text-muted-foreground">of {Math.round(goalSeconds / 60)}m today</span>
      </div>
    </div>
  )
}

function Stat({ value, label, className }: { value: string; label: string; className?: string }) {
  return (
    <div className={cn('rounded-lg border bg-card px-3 py-2', className)}>
      <div className="font-mono text-lg font-semibold tracking-tight tabular-nums">{value}</div>
      <div className="text-[11.5px] text-muted-foreground">{label}</div>
    </div>
  )
}

const ACTIONS = [
  { key: 'traded', qualifier: 'trade', label: 'Traded', verb: 'trade' },
  { key: 'analyzed', qualifier: 'analyze', label: 'Analyzed', verb: 'analyze' },
  { key: 'reviewed', qualifier: 'review', label: 'Reviewed', verb: 'review' },
] as const

/** The one sentence that says what to do next. A streak day is earned by a qualifying action
 *  (Settings › Activity), not by time, so the copy names the actions. */
function Nudge({ s }: { s: ActivitySummary }) {
  const verbs = ACTIONS.filter((a) => s.qualifiers[a.qualifier]).map((a) => a.verb)
  const how = verbs.length ? verbs.join(', ').replace(/, ([^,]*)$/, ' or $1') : 'use the app'
  const missed = s.days_missed_in_a_row
  const bad = missed > 0
  if (!bad && s.current_streak === 0 && !s.today_qualifies) return null
  return (
    <div
      className={cn(
        'flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs',
        bad ? 'border-destructive/25 bg-destructive/10' : 'border-up/25 bg-up/10',
      )}
    >
      {bad ? (
        <IconAlertTriangle className="mt-px size-4 shrink-0 text-destructive" />
      ) : (
        <IconFlame className="mt-px size-4 shrink-0 text-up" />
      )}
      <div>
        <div className="font-semibold">
          {bad ? `${missed} day${missed > 1 ? 's' : ''} missed in a row` : `${s.current_streak}-day streak`}
        </div>
        <div className="mt-0.5 text-muted-foreground">
          {s.today_qualifies
            ? `Today counts. Best is ${s.best_streak} days.`
            : bad
              ? `${how[0].toUpperCase()}${how.slice(1)} today to start a new streak.`
              : `${how[0].toUpperCase()}${how.slice(1)} today to keep it going. Best is ${s.best_streak} days.`}
        </div>
      </div>
    </div>
  )
}

/** What you did today, as ticks. Derived from the journal and app use, so read-only. */
function TodayChecks({ s }: { s: ActivitySummary }) {
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {ACTIONS.map((a) => {
        const done = s.today_breakdown[a.key]
        return (
          <div
            key={a.key}
            className={cn(
              'flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs',
              done ? 'border-up/40 bg-up/8 text-foreground' : 'text-muted-foreground',
            )}
          >
            <span
              className={cn(
                'grid size-4 shrink-0 place-items-center rounded-full border-[1.5px]',
                done ? 'border-up bg-up text-up-foreground' : 'border-border',
              )}
            >
              {done && <IconCheck className="size-2.5" stroke={3} />}
            </span>
            {a.label}
          </div>
        )
      })}
    </div>
  )
}

const Label = ({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) => (
  <div className="mb-2 flex items-baseline justify-between text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
    {children}
    {hint && <span className="font-normal tracking-normal normal-case">{hint}</span>}
  </div>
)

// Self-contained trigger + popover + sheet, mounted in App's nav footer. The trigger carries its own
// "days behind" badge so the debt is visible without opening anything, reading the same shared
// ['activitySummary'] query GuiltBanner uses. Clicking it opens a small card anchored to the
// button (today, streak, last 16 weeks); "Full history" opens the side sheet with the whole year.
export default function Profile() {
  const { data: summary } = useQuery({ queryKey: ['activitySummary'], queryFn: getActivitySummary })
  const [cardOpen, setCardOpen] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const open = cardOpen || sheetOpen

  useEffect(() => {
    const onOpen = () => setSheetOpen(true)
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_EVENT, onOpen)
  }, [])

  // Today's figure comes from the browser's own ledger, not from the summary. The server only
  // learns about time every couple of minutes (lib/activityTime.js), so reading it from there
  // showed a number that was always behind and, when the sync was broken, permanently 0s.
  //
  // Seeded from storage on open (instant, even before the first tick), then live: the tracker
  // publishes every second while this subscription exists, and stops the moment both close.
  const [todaySeconds, setTodaySeconds] = useState(0)
  useEffect(() => {
    if (!open) return
    setTodaySeconds(secondsOn(readStore()))
    return subscribeLive(setTodaySeconds)
  }, [open])

  // The trigger's ring reads the local ledger too, refreshed once a minute - it's a glance, not a timer.
  const [ringSeconds, setRingSeconds] = useState(() => secondsOn(readStore()))
  useEffect(() => {
    const id = setInterval(() => setRingSeconds(secondsOn(readStore())), 60_000)
    return () => clearInterval(id)
  }, [])

  const daysBehind = summary?.days_missed_in_a_row ?? 0
  const goalSeconds = (summary?.daily_goal_minutes ?? 15) * 60
  const ringPct = goalSeconds > 0 ? Math.min(100, Math.round((Math.max(ringSeconds, todaySeconds) / goalSeconds) * 100)) : 0
  // Today's square is patched with the local count - the server's copy of today is up to two minutes stale.
  const days = summary
    ? summary.days.map((d, i) =>
        i === summary.days.length - 1 ? { ...d, seconds_active: Math.max(d.seconds_active, todaySeconds) } : d,
      )
    : []

  return (
    <>
      <Popover open={cardOpen} onOpenChange={setCardOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Profile: ${ringPct}% of today's goal${daysBehind > 0 ? `, ${daysBehind} days missed in a row` : ''}`}
              className="group relative transition-[background-color,color,transform] duration-150 ease-out active:scale-95"
            />
          }
        >
          {/* Today's goal as a ring around the avatar: fills as you put in time, full = goal met. */}
          <svg viewBox="0 0 24 24" className="size-[22px] -rotate-90" aria-hidden>
            <circle cx="12" cy="12" r="10.25" fill="none" strokeWidth="1.75" className="stroke-muted-foreground/25" />
            <circle
              cx="12"
              cy="12"
              r="10.25"
              fill="none"
              strokeWidth="1.75"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${ringPct} 100`}
              className={cn('transition-[stroke-dasharray] duration-500 ease-out', ringPct >= 100 ? 'stroke-up' : 'stroke-accent')}
            />
          </svg>
          <IconUser className="absolute size-3 text-muted-foreground transition-colors group-hover:text-foreground" stroke={2} />
          {daysBehind > 0 && (
            // A pill, not a fixed circle: "9+" needs more room than "3". The ring cuts it out of
            // the button so it reads as sitting on top rather than overlapping.
            <span className="absolute -top-1 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9.5px] leading-none font-semibold text-destructive-foreground tabular-nums ring-2 ring-background">
              {daysBehind > 9 ? '9+' : daysBehind}
            </span>
          )}
        </PopoverTrigger>
        <PopoverContent side="right" align="end" sideOffset={12} className="w-[25rem] gap-0 rounded-2xl p-0">
          <div className="px-4 pt-4 pb-1">
            <div className="text-sm font-semibold">Your consistency</div>
            <div className="text-[11.5px] text-muted-foreground">Tracked on this device only, never shared</div>
          </div>
          {!summary ? (
            <p className="px-4 py-6 text-xs text-muted-foreground">Loading…</p>
          ) : (
            <>
              <div className="flex items-center gap-4 px-4 py-3">
                <GoalRing seconds={todaySeconds} goalSeconds={goalSeconds} size={96} />
                <div className="grid flex-1 grid-cols-2 gap-1.5">
                  <Stat value={`${summary.current_streak}d`} label="Streak" />
                  <Stat value={`${summary.best_streak}d`} label="Best" />
                  <Stat value={formatDuration(summary.avg_seconds_7d)} label="7-day average / day" className="col-span-2" />
                </div>
              </div>
              <div className="px-4 pb-1">
                <Nudge s={summary} />
              </div>
              <div className="px-4 py-3">
                <Label>Today</Label>
                <TodayChecks s={summary} />
              </div>
              <div className="border-t px-4 py-3">
                <Label hint={`${days.slice(-112).filter((d) => d.seconds_active >= goalSeconds).length} goal days`}>
                  Last 16 weeks
                </Label>
                <UsageCommitGraph days={days.slice(-112)} cell={18} />
              </div>
              <div className="flex justify-end border-t px-3 py-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setCardOpen(false)
                    setSheetOpen(true)
                  }}
                >
                  Full history <IconChevronRight className="size-3.5" />
                </Button>
              </div>
            </>
          )}
        </PopoverContent>
      </Popover>

      {/* Full history: a sheet beside the nav, sized to its content rather than most of the screen. */}
      <Dialog open={sheetOpen} onOpenChange={setSheetOpen}>
        <DialogContent
          className={cn(
            'top-2 bottom-2 left-[calc(var(--sidebar-w,0px)+0.5rem)] max-h-none w-[34rem] max-w-[calc(100%-1rem)] translate-x-0 translate-y-0 rounded-2xl sm:max-w-[34rem]',
            'duration-300 data-open:slide-in-from-left-6 data-open:zoom-in-100 data-closed:slide-out-to-left-6 motion-reduce:data-open:slide-in-from-left-0',
          )}
        >
          <div className="px-5 pt-5 pb-2">
            <DialogTitle className="text-sm font-semibold">Your consistency</DialogTitle>
            <DialogDescription className="text-[11.5px]">Tracked on this device only, never shared</DialogDescription>
          </div>
          {!summary ? (
            <p className="px-5 py-6 text-xs text-muted-foreground">Loading…</p>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="px-5 pb-1">
                <Nudge s={summary} />
              </div>
              <div className="flex items-center gap-5 px-5 py-4">
                <GoalRing seconds={todaySeconds} goalSeconds={goalSeconds} size={112} />
                <div className="grid flex-1 gap-1.5">
                  {[
                    ['Current streak', `${summary.current_streak}d`],
                    ['Best streak', `${summary.best_streak}d`],
                    ['7-day average / day', formatDuration(summary.avg_seconds_7d)],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-baseline justify-between rounded-lg border bg-card px-3 py-2">
                      <span className="text-[11.5px] text-muted-foreground">{k}</span>
                      <span className="font-mono text-base font-semibold tabular-nums">{v}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="border-t px-5 py-4">
                <Label>Today</Label>
                <TodayChecks s={summary} />
              </div>
              <div className="border-t px-5 py-4">
                <Label hint={`${days.filter((d) => d.seconds_active > 0).length} active days`}>Last year</Label>
                <UsageCommitGraph days={days} cell={11} />
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
