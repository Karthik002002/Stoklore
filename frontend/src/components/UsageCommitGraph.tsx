import { cn } from '@/lib/utils'
import { formatDate, formatDuration } from '@/lib/format'

// Fixed intensity buckets by seconds spent that day - same idea as GitHub's contribution graph,
// just keyed to time-on-app instead of commit count.
function intensityClass(seconds: number) {
  if (seconds <= 0) return 'bg-muted/40'
  if (seconds < 900) return 'bg-success/25' // <15m
  if (seconds < 1800) return 'bg-success/45' // 15-30m
  if (seconds < 3600) return 'bg-success/70' // 30-60m
  return 'bg-success' // 60m+
}

// GitHub-style weeks-x-days grid: `days` is the ascending {date, seconds_active} list from
// GET /api/activity/summary. Columns are calendar weeks (Sun-Sat), padded so the first real day
// lands in its correct weekday row - same hand-rolled-grid technique as ManualOverview's month
// calendar, just a different shape. The last day is today and gets an outline; a month label sits
// over the first week of each month.
/** One day of the year graph, as GET /api/activity/summary returns it. */
type ActivityDay = { date: string; seconds_active: number }

export default function UsageCommitGraph({ days, cell = 10 }: { days: ActivityDay[]; cell?: number }) {
  if (days.length === 0) return null

  const startWeekday = new Date(days[0].date).getDay()
  const padded: (ActivityDay | null)[] = [...Array(startWeekday).fill(null), ...days]
  const weeks: (ActivityDay | null)[][] = []
  for (let i = 0; i < padded.length; i += 7) weeks.push(padded.slice(i, i + 7))
  const today = days[days.length - 1].date
  let lastMonth = -1
  const months = weeks.map((week) => {
    const first = week.find((d) => d)
    const m = first ? new Date(first.date).getMonth() : lastMonth
    if (m === lastMonth) return ''
    lastMonth = m
    return new Date(first!.date).toLocaleDateString('en-GB', { month: 'short' })
  })
  const sq = { width: cell, height: cell }

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto pb-1">
        <div className="flex gap-[3px] text-[10px] leading-4 text-muted-foreground">
          {months.map((m, i) => (
            <span key={i} className="shrink-0 overflow-visible whitespace-nowrap" style={{ width: cell }}>
              {m}
            </span>
          ))}
        </div>
        <div className="flex gap-[3px]">
          {weeks.map((week, i) => (
            <div key={i} className="flex flex-col gap-[3px]">
              {week.map((day, j) =>
                day ? (
                  <div
                    key={day.date}
                    title={`${formatDate(day.date)} — ${formatDuration(day.seconds_active)}`}
                    style={sq}
                    className={cn(
                      'rounded-[2px]',
                      intensityClass(day.seconds_active),
                      day.date === today && 'ring-[1.5px] ring-foreground',
                    )}
                  />
                ) : (
                  <div key={j} style={sq} />
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
        Less
        <span className="size-2.5 rounded-[2px] bg-muted/40" />
        <span className="size-2.5 rounded-[2px] bg-success/25" />
        <span className="size-2.5 rounded-[2px] bg-success/45" />
        <span className="size-2.5 rounded-[2px] bg-success/70" />
        <span className="size-2.5 rounded-[2px] bg-success" />
        More
      </div>
    </div>
  )
}
