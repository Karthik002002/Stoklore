import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import {
  IconActivity,
  IconLayoutGrid,
  IconMoon,
  IconPin,
  IconSunrise,
  IconSunset2,
} from '@tabler/icons-react'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/design-system'
import { cn } from '@/lib/utils'
import { NAV_GROUPS, NAV_ITEMS, isActive, type NavItem } from './navGroups'

// A sidebar ordered by the trading session instead of by category: the phase you're in is open,
// the others are a hover away. Every page appears in exactly one phase (23 in all), and "All pages"
// keeps the category view one hover away for when you're looking for something out of phase.
//
// Collapsing (the button at its foot, or ⌘\) shrinks it to a 64px rail instead of hiding it: a
// countdown, one icon per phase, and the current phase's pages hanging under its icon. Resting on
// the collapsed rail slides the full rail out over the page (the page doesn't move); the expand
// button pins it.

type Phase = {
  id: string
  label: string
  icon: ComponentType<{ className?: string; stroke?: number }>
  from: number
  to: number
  color: string
  status: string
  until: string
  paths: string[]
}

// Minutes since midnight IST. Evening runs to 08:00 next day (32 * 60).
const PHASES: Phase[] = [
  {
    id: 'pre',
    label: 'Pre-open',
    icon: IconSunrise,
    from: 8 * 60,
    to: 9 * 60 + 15,
    color: 'var(--warning)',
    status: 'Pre-open · market opens 09:15',
    until: 'to open',
    paths: ['/events', '/earnings', '/top-news', '/scans', '/leaders'],
  },
  {
    id: 'mkt',
    label: 'Market',
    icon: IconActivity,
    from: 9 * 60 + 15,
    to: 15 * 60 + 30,
    color: 'var(--up)',
    status: 'Market open · closes 15:30',
    until: 'to close',
    paths: ['/', '/chart', '/options', '/algos', '/paper', '/live', '/alerts', '/risk'],
  },
  {
    id: 'post',
    label: 'Post-market',
    icon: IconSunset2,
    from: 15 * 60 + 30,
    to: 18 * 60,
    color: 'var(--accent)',
    status: 'Market closed · review time',
    until: 'to evening',
    paths: ['/holdings', '/simulation', '/backtest/replay', '/shareholding'],
  },
  {
    id: 'eve',
    label: 'Evening',
    icon: IconMoon,
    from: 18 * 60,
    to: 32 * 60,
    color: 'var(--muted-foreground)',
    status: 'Evening · plan and automate',
    until: 'to pre-open',
    paths: [
      '/backtesting',
      '/engine',
      '/simulator',
      '/autopilot',
      '/workflows',
      '/agent',
      '/finance',
      '/dashboards',
      '/microcaps',
    ],
  },
]

const hhmm = (m: number) =>
  `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const span = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`)

/** Minutes since midnight and the weekday, in IST - the session runs on NSE's clock, not the browser's. */
function istNow() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(new Date())
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return { mins: +get('hour') * 60 + +get('minute'), weekend: ['Sat', 'Sun'].includes(get('weekday')) }
}

function useIstClock() {
  const [now, setNow] = useState(istNow)
  useEffect(() => {
    const id = setInterval(() => setNow(istNow()), 30_000)
    return () => clearInterval(id)
  }, [])
  return now
}

/** Before 08:00 counts as the previous evening, so the evening phase is one unbroken span. */
const onDayClock = (mins: number) => (mins < 8 * 60 ? mins + 1440 : mins)

/** Weekends are all "Evening": no session, the planning and backtesting pages are what's useful. */
const phaseAt = (mins: number, weekend: boolean) => {
  if (weekend) return PHASES[3]
  const m = onDayClock(mins)
  return PHASES.find((p) => m >= p.from && m < p.to) ?? PHASES[3]
}

const itemsOf = (p: Phase) =>
  p.paths.map((path) => NAV_ITEMS.find((i) => i.to === path)).filter((i) => i !== undefined)

type Common = { pathname: string; labelFor: (i: NavItem) => string }

function PageLink({ item, pathname, labelFor, onGo }: Common & { item: NavItem; onGo?: () => void }) {
  const active = isActive(String(item.to), pathname)
  return (
    <Link
      to={item.to}
      onClick={onGo}
      className={cn(
        'relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors',
        active
          ? 'bg-accent/12 font-medium text-foreground'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      {active && <span className="absolute top-2 bottom-2 left-0 w-[2px] rounded-full bg-accent" />}
      <item.icon className="size-4 shrink-0" />
      <span className="truncate">{labelFor(item)}</span>
    </Link>
  )
}

/** A hover menu (click for touch). `onOpenChange` lets the peek panel stay open while a menu is. */
function HoverMenu({
  trigger,
  className,
  children,
  onOpenChange,
}: {
  trigger: (open: boolean) => ReactNode
  className: (open: boolean) => string
  children: (close: () => void) => ReactNode
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const set = (o: boolean) => {
    setOpen(o)
    onOpenChange?.(o)
  }
  return (
    <Popover open={open} onOpenChange={set}>
      <PopoverTrigger openOnHover delay={90} closeDelay={200} className={className(open)}>
        {trigger(open)}
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={10}
        className="w-auto max-w-[calc(100vw-2rem)] gap-0 p-1"
      >
        {children(() => set(false))}
      </PopoverContent>
    </Popover>
  )
}

function PhasePages({ phase, close, ...c }: Common & { phase: Phase; close: () => void }) {
  return (
    <div className="w-52">
      <p className="px-2 pt-1 pb-1.5 text-[12px] font-semibold tracking-wide text-muted-foreground uppercase">
        {phase.label}
        <span className="block font-mono text-[11px] font-normal tracking-normal normal-case">
          {hhmm(phase.from)} – {hhmm(phase.to)}
        </span>
      </p>
      {itemsOf(phase).map((item) => (
        <PageLink key={String(item.to)} item={item} onGo={close} {...c} />
      ))}
    </div>
  )
}

function AllPages({ close, ...c }: Common & { close: () => void }) {
  return (
    <div className="grid w-[26rem] grid-cols-2 gap-x-1">
      {NAV_GROUPS.map((g) => (
        <div key={g.label} className="pb-1">
          <p className="px-2 pt-1 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            {g.label}
          </p>
          {g.items.map((item) => (
            <PageLink key={String(item.to)} item={item} onGo={close} {...c} />
          ))}
        </div>
      ))}
    </div>
  )
}

/** The full rail's body: clock, day bar, phases, All pages. Used by the expanded rail and the peek. */
function FullBody({ onMenu, ...c }: Common & { onMenu?: (open: boolean) => void }) {
  const { mins, weekend } = useIstClock()
  const now = phaseAt(mins, weekend)
  const left = Math.max(0, Math.min(100, ((onDayClock(mins) - 8 * 60) / (16 * 60)) * 100))
  return (
    <>
      <div className="px-2 pb-3">
        <div className="flex items-center gap-2.5">
          <Link
            to="/"
            aria-label="Home"
            className="flex size-8 items-center justify-center rounded-xl bg-accent/15 p-1.5"
          >
            <img src="/favicon.svg" alt="" className="size-full" />
          </Link>
          <span className="font-mono text-xl font-semibold tracking-tight">{hhmm(mins)}</span>
          <span className="text-[11px] text-muted-foreground">IST</span>
        </div>
        <div className="mt-1.5 text-xs text-muted-foreground">
          {weekend ? 'Weekend · markets closed' : now.status}
        </div>
        {/* the day from 08:00 to 24:00, one tinted segment per phase, a tick at now */}
        <div className="relative mt-2.5 flex h-1.5 overflow-hidden rounded-full bg-muted">
          {PHASES.map((p) => (
            <i
              key={p.id}
              className="h-full"
              style={{
                width: `${((Math.min(p.to, 24 * 60) - p.from) / (16 * 60)) * 100}%`,
                background: `color-mix(in srgb, ${p.color} 45%, transparent)`,
              }}
            />
          ))}
          {!weekend && (
            <span
              className="absolute top-0 h-full w-0.5 rounded-full bg-foreground"
              style={{ left: `${left}%` }}
            />
          )}
        </div>
      </div>

      <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
        {PHASES.map((p) =>
          p === now ? (
            <div key={p.id} className="rounded-xl bg-accent/[0.07] pb-1.5">
              <div className="flex h-9 items-center gap-2.5 px-2.5 text-sm font-medium text-foreground">
                <span className="size-2 rounded-full" style={{ background: p.color }} />
                <span className="flex-1">{p.label}</span>
                <span className="text-[11px] font-normal text-muted-foreground">now</span>
              </div>
              <div className="flex flex-col gap-0.5 px-1">
                {itemsOf(p).map((item) => (
                  <PageLink key={String(item.to)} item={item} {...c} />
                ))}
              </div>
            </div>
          ) : (
            <HoverMenu
              key={p.id}
              onOpenChange={onMenu}
              className={(open) =>
                cn(
                  'flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors',
                  open
                    ? 'bg-muted text-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )
              }
              trigger={() => (
                <>
                  <span className="size-2 shrink-0 rounded-full" style={{ background: p.color }} />
                  <span className="flex-1 font-medium">{p.label}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{itemsOf(p).length}</span>
                </>
              )}
            >
              {(close) => <PhasePages phase={p} close={close} {...c} />}
            </HoverMenu>
          ),
        )}
        <div className="my-1 h-px bg-border" />
        <HoverMenu
          onOpenChange={onMenu}
          className={(open) =>
            cn(
              'flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors',
              open
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )
          }
          trigger={() => (
            <>
              <IconLayoutGrid className="size-4" />
              <span className="flex-1 font-medium">All pages</span>
              <span className="font-mono text-[11px] text-muted-foreground">›</span>
            </>
          )}
        >
          {(close) => <AllPages close={close} {...c} />}
        </HoverMenu>
      </nav>
    </>
  )
}

const iconBtn = (open: boolean) =>
  cn(
    'relative flex size-9 items-center justify-center rounded-[10px] transition-[background-color,color,transform] duration-150 active:scale-95',
    open ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
  )

function Tip({ label, children }: { label: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

/** The 64px rail: countdown, one icon per phase, the current phase's pages hanging under its icon. */
function CollapsedBody(c: Common) {
  const { mins, weekend } = useIstClock()
  const now = phaseAt(mins, weekend)
  const m = onDayClock(mins)
  const leftMin = Math.max(0, now.to - m)
  const into = Math.max(0, Math.min(1, (m - now.from) / (now.to - now.from)))
  return (
    <>
      <Link
        to="/"
        aria-label="Home"
        className="flex size-8 items-center justify-center rounded-xl bg-accent/15 p-1.5"
      >
        <img src="/favicon.svg" alt="" className="size-full" />
      </Link>
      <div
        className="my-1.5 w-[52px] rounded-[10px] py-1.5 text-center font-mono text-[11.5px] leading-tight font-semibold"
        style={{ background: `color-mix(in srgb, ${now.color} 14%, transparent)`, color: now.color }}
        title={
          weekend
            ? 'Weekend · markets closed'
            : `${now.label}: ${span(leftMin)} ${now.until} (${hhmm(mins)} IST)`
        }
      >
        {weekend ? 'Wknd' : span(leftMin)}
        <span className="block text-[9px] font-normal opacity-80">{weekend ? 'closed' : now.until}</span>
      </div>
      <nav className="flex min-h-0 flex-1 flex-col items-center gap-0.5 overflow-y-auto overflow-x-hidden">
        {PHASES.map((p) =>
          p === now ? (
            <div key={p.id} className="flex flex-col items-center gap-0.5">
              <Tip label={`${p.label} · now`}>
                <span className="relative flex size-9 items-center justify-center text-foreground">
                  <p.icon className="size-[18px]" stroke={1.75} />
                  <span className="absolute right-2 bottom-1 left-2 h-0.5 overflow-hidden rounded-full bg-muted">
                    <i className="block h-full" style={{ width: `${into * 100}%`, background: p.color }} />
                  </span>
                </span>
              </Tip>
              {/* the current phase's pages hang under it */}
              <div className="flex flex-col items-center gap-0.5 pb-1">
                {itemsOf(p).map((item) => {
                  const active = isActive(String(item.to), c.pathname)
                  return (
                    <Tip key={String(item.to)} label={c.labelFor(item)}>
                      <Link
                        to={item.to}
                        aria-label={c.labelFor(item)}
                        className={cn(
                          iconBtn(false),
                          active &&
                            'bg-accent/16 text-foreground before:absolute before:top-2.5 before:bottom-2.5 before:-left-2.5 before:w-[3px] before:rounded-r before:bg-accent',
                        )}
                      >
                        <item.icon className="size-[18px]" />
                      </Link>
                    </Tip>
                  )
                })}
              </div>
            </div>
          ) : (
            <HoverMenu
              key={p.id}
              className={iconBtn}
              trigger={() => (
                <>
                  <p.icon className="size-[18px]" stroke={1.75} />
                  <span className="absolute right-0.5 bottom-0.5 font-mono text-[9px] leading-none font-semibold text-muted-foreground">
                    {itemsOf(p).length}
                  </span>
                  <span className="sr-only">{p.label}</span>
                </>
              )}
            >
              {(close) => <PhasePages phase={p} close={close} {...c} />}
            </HoverMenu>
          ),
        )}
        <HoverMenu
          className={iconBtn}
          trigger={() => (
            <>
              <IconLayoutGrid className="size-[18px]" />
              <span className="sr-only">All pages</span>
            </>
          )}
        >
          {(close) => <AllPages close={close} {...c} />}
        </HoverMenu>
      </nav>
    </>
  )
}

export default function DayRail({
  collapsed,
  onExpand,
  footer,
  ...c
}: Common & { collapsed: boolean; onExpand: () => void; footer: ReactNode }) {
  // ---- peek: click an empty part of the collapsed rail and the full rail slides out over the page.
  // Click, not hover: a hover-open panel covered the rail's own icons, so they couldn't be clicked.
  // The icons stay plain links; it closes when the pointer leaves it, on Esc, or on navigation. ----
  const [peek, setPeek] = useState(false)
  const timer = useRef(0)
  const menus = useRef(0)
  const inside = useRef(false)
  const closeSoon = () => {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      // a menu opened from the peek lives in a portal outside it; stay open until it closes
      if (menus.current > 0 || inside.current) return
      setPeek(false)
    }, 200)
  }
  useEffect(() => {
    if (!collapsed) setPeek(false)
  }, [collapsed])
  useEffect(() => setPeek(false), [c.pathname])
  useEffect(() => {
    if (!peek) {
      menus.current = 0
      return
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPeek(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [peek])

  return (
    <>
      <aside
        onClick={(e) => {
          if (!collapsed || (e.target as Element).closest('a, button, input, [role="button"], [role="link"]'))
            return
          clearTimeout(timer.current)
          setPeek(true)
        }}
        className={cn(
          'no-print sticky top-0 flex h-screen shrink-0 flex-col overflow-hidden border-r bg-background py-3',
          // the width change is the only animation, and only for the click: ⌘\ is instant
          'transition-[width] duration-[240ms] ease-[cubic-bezier(0.77,0,0.175,1)] motion-reduce:transition-none [[data-nav-instant]_&]:transition-none',
          collapsed
            ? 'w-16 cursor-e-resize items-center gap-1 px-0 [&_a]:cursor-pointer [&_button]:cursor-pointer'
            : 'w-60 gap-1 px-2',
        )}
      >
        {collapsed ? <CollapsedBody {...c} /> : <FullBody {...c} />}
        <div
          className={cn(
            'flex items-center justify-center gap-1 pt-2',
            collapsed ? 'flex-col' : 'flex-wrap border-t',
          )}
        >
          {footer}
        </div>
      </aside>

      {collapsed && (
        <div
          aria-hidden={!peek}
          onPointerEnter={() => {
            inside.current = true
            clearTimeout(timer.current)
          }}
          onPointerLeave={() => {
            inside.current = false
            closeSoon()
          }}
          className={cn(
            'no-print fixed inset-y-0 left-0 z-40 flex w-60 flex-col gap-1 border-r bg-background px-2 py-3 shadow-[18px_0_44px_-18px_rgb(0_0_0/0.55)]',
            'transition-[clip-path,opacity] motion-reduce:transition-opacity',
            peek
              ? 'pointer-events-auto opacity-100 [clip-path:inset(0_0_0_0)] duration-[220ms] ease-[cubic-bezier(0.23,1,0.32,1)]'
              : 'pointer-events-none opacity-0 [clip-path:inset(0_calc(100%-4rem)_0_0)] duration-150',
          )}
        >
          {peek && (
            <>
              <FullBody
                {...c}
                onMenu={(open) => {
                  menus.current += open ? 1 : -1
                  if (!open) closeSoon()
                }}
              />
              <button
                type="button"
                onClick={onExpand}
                className="mt-1 flex h-9 items-center justify-center gap-2 rounded-lg border-t pt-2 text-xs text-muted-foreground transition-colors hover:text-foreground"
              >
                <IconPin className="size-3.5" /> Keep it open
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
}
