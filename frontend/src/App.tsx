import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router'
import { MorningBundleWelcome } from './MorningBundle'
import {
  IconCheck,
  IconChevronRight,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconRefresh,
  IconSettings,
} from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import ErrorBoundary from '@/components/ErrorBoundary'
import IdleSleep from './IdleSleep'
import { useShortcut, useShortcutLabel } from '@/lib/shortcuts'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ThemeSelector,
  Toaster,
} from '@/design-system'
import { getEngineSettings } from '@/services/api'
import { isPhone } from '@/lib/phone'
import { cn } from '@/lib/utils'
import ActivityTracker from './ActivityTracker'
import ChatWidget from './ChatWidget'
import ChartModal from '@/components/ChartModal'
import CommandPalette from './CommandPalette'
import VoiceCapture from './VoiceCapture'
import useRunNotifications from './agent/useRunNotifications'
import WatchlistManager from './WatchlistManager'
import GuiltBanner from './GuiltBanner'
import PhoneNav from './nav/PhoneNav'
import Profile from './Profile'
import LoginGate from './LoginGate'
import SignOutButton from './SignOutButton'
import { NAV_GROUPS, isActive, type NavGroup, type NavItem } from './nav/navGroups'
import { useNavStyle, type NavStyle } from './nav/navStyle'
import RadialNav from './nav/RadialNav'
import DayRail from './nav/DayRail'

/** One group on the rail: its icon (lit when a page in it is open), and on hover a menu of its
 *  pages to the right. Clicking the icon opens the same menu, for touch. */
function NavGroupIcon({
  group,
  pathname,
  labelFor,
}: {
  group: NavGroup
  pathname: string
  labelFor: (i: NavItem) => string
}) {
  const [open, setOpen] = useState(false)
  const current = group.items.find((i) => isActive(String(i.to), pathname))
  const Icon = current?.icon ?? group.icon
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        openOnHover
        delay={60}
        closeDelay={120}
        aria-label={group.label}
        className={cn(
          'relative flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
          // the group of the page you're on stays lit, open or not - a hover must never hide it
          current ? 'bg-foreground/15 text-foreground' : open && 'bg-muted text-foreground',
        )}
      >
        <Icon className="size-5" stroke={1.75} />
        {current && <span className="absolute -left-[11px] h-5 w-[3px] rounded-r bg-foreground" />}
        {/* a small corner wedge inside the button, like a toolbar's "has a submenu" mark */}
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute right-1 bottom-1 size-0 border-b-[4px] border-l-[4px] border-b-current border-l-transparent',
            open ? 'opacity-50' : 'opacity-30',
          )}
        />
      </PopoverTrigger>
      <PopoverContent side="right" align="start" sideOffset={10} className="w-52 gap-0 p-1">
        <p className="px-2 pt-1 pb-1.5 text-[12px] font-semibold tracking-wide text-muted-foreground uppercase">
          {group.label}
          <span className="block text-[11px] font-normal tracking-normal text-muted-foreground/80 normal-case">
            {group.hint}
          </span>
        </p>
        {group.items.map((item) => {
          const active = isActive(String(item.to), pathname)
          return (
            <Link
              key={String(item.to)}
              to={item.to}
              onClick={() => setOpen(false)}
              className={cn(
                'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted',
                active
                  ? 'relative bg-foreground/10 font-semibold text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {active && (
                <span className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r bg-foreground" />
              )}
              <item.icon className="size-4 shrink-0" />
              {labelFor(item)}
              {active && <IconCheck className="ml-auto size-3.5 opacity-70" />}
            </Link>
          )
        })}
      </PopoverContent>
    </Popover>
  )
}

// A single page on the rail (Settings, at the foot) - TanStack Router's Link adds an "active" class on
// a route match (the [&.active] selector).
function NavIcon({ to, icon: Icon, label }: NavItem) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            to={to}
            className="relative flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground [&.active]:bg-primary/10 [&.active]:text-primary"
          />
        }
      >
        <Icon className="size-5" />
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

// Wraps an icon-button component (which owns its own click behavior) in a hover tooltip via a
// plain <span> - avoids composing two base-ui trigger primitives (Tooltip + Dialog/etc) on one
// element, which base-ui doesn't support cleanly. The span only intercepts hover, not clicks.
function TooltipIcon({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" />}>{children}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

function ReloadButton() {
  const [loading, setLoading] = useState(false)

  const reload = async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/cache/clear', { method: 'POST' })
      if (!res.ok) throw new Error('Failed to clear cache')
      window.location.reload()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to clear cache')
      setLoading(false)
    }
  }

  return (
    <Button variant="ghost" size="icon" onClick={reload} disabled={loading} aria-label="Reload">
      <IconRefresh className={`size-4 ${loading ? 'animate-spin' : ''}`} />
    </Button>
  )
}

// The nav rail can be hidden for more chart room (the trading-day rail collapses to 64px instead). The choice is per browser (localStorage), and its
// width is published as --sidebar-w so the full-screen pages pinned beside it (Bar Replay, the
// position charts: `fixed ... left-[var(--sidebar-w)]`) slide over with it.
const SIDEBAR_KEY = 'sidebar.hidden'
const readHidden = () => {
  try {
    // on a phone the full rail would take most of the screen
    const stored = localStorage.getItem(SIDEBAR_KEY)
    return stored ? stored === '1' : matchMedia('(max-width: 640px)').matches
  } catch {
    return false
  }
}

const NAV_WIDTH = { rail: '3.5rem', radial: '4.5rem', day: '15rem' } as const

function useSidebar(style: NavStyle) {
  const [hidden, setHidden] = useState(readHidden)
  useEffect(() => {
    const w = hidden ? (style === 'day' ? '4rem' : '0px') : NAV_WIDTH[style]
    document.documentElement.style.setProperty('--sidebar-w', w)
    try {
      localStorage.setItem(SIDEBAR_KEY, hidden ? '1' : '0')
    } catch {
      // private window: the choice lasts this session
    }
  }, [hidden, style])
  // keyboard toggles are instant: the day rail's width transition is skipped while this is set
  useShortcut('global.sidebar', () => {
    document.documentElement.setAttribute('data-nav-instant', '')
    setHidden((h) => !h)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => document.documentElement.removeAttribute('data-nav-instant')),
    )
  })
  return [hidden, setHidden] as const
}

function App() {
  const navigate = useNavigate()
  const navStyle = useNavStyle()
  const [sidebarHidden, setSidebarHidden] = useSidebar(navStyle)
  const sidebarKey = useShortcutLabel('global.sidebar')
  // Background runs finish while you're on another page - see agent/useRunNotifications.ts.
  useRunNotifications()
  // the engine's user-chosen name (Settings > Algo engine) labels its nav icon
  const { data: engineName } = useQuery({
    queryKey: ['engineSettings'],
    queryFn: getEngineSettings,
    select: (s) => s.name,
  })
  // Full-screen workspaces whose bottom-right corner is taken (Bar Replay's controls, the chart page's
  // watchlist) get no floating chat button. Read from the router, so it follows navigation.
  const pathname = useRouterState({ select: (st) => st.location.pathname })
  const phone = pathname === '/phone' || pathname === '/m' || pathname.startsWith('/m/')
  // the full app on a phone: a top bar with ☰ instead of the rail, so pages get the whole width (nav/PhoneNav.tsx)
  const phoneUi = isPhone()
  const hideChat = pathname.includes('/backtest/replay') || pathname === '/chart'
  const labelFor = (item: NavItem) => (item.to === '/engine' ? (engineName ?? item.label) : item.label)
  // the trading-day rail never hides: "hidden" collapses it to its 64px rail
  const dayCollapsed = navStyle === 'day' && sidebarHidden
  const collapseLabel = dayCollapsed ? 'Expand' : navStyle === 'day' ? 'Collapse' : 'Hide'
  const footer = (
    <>
      <TooltipIcon label="Reload">
        <ReloadButton />
      </TooltipIcon>
      <TooltipIcon label="Profile">
        <Profile />
      </TooltipIcon>
      <NavIcon to="/settings" icon={IconSettings} label="Settings" />
      <TooltipIcon label="Theme">
        <ThemeSelector
          compact
          side="right"
          align="end"
          onCustomize={() => navigate({ to: '/settings', search: { tab: 'appearance' } })}
        />
      </TooltipIcon>
      <TooltipIcon label="Sign out">
        <SignOutButton />
      </TooltipIcon>
      <TooltipIcon label={`${collapseLabel} sidebar (${sidebarKey})`}>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`${collapseLabel} sidebar`}
          onClick={() => setSidebarHidden((h) => !h)}
        >
          {dayCollapsed ? (
            <IconLayoutSidebarLeftExpand className="size-4" />
          ) : (
            <IconLayoutSidebarLeftCollapse className="size-4" />
          )}
        </Button>
      </TooltipIcon>
    </>
  )
  if (phone)
    return (
      <TooltipProvider>
        <LoginGate>
          <main>
            <Outlet />
          </main>
        </LoginGate>
        <Toaster position="top-center" closeButton />
      </TooltipProvider>
    )
  return (
    <TooltipProvider>
      <LoginGate>
        {phoneUi && <PhoneNav pathname={pathname} />}
        <div className={phoneUi ? 'min-h-screen' : 'flex min-h-screen'}>
          {!phoneUi && sidebarHidden && navStyle !== 'day' && (
            // A sliver on the left edge to bring the rail back - visible enough to find, small
            // enough to stay off the charts that now use the whole width.
            <button
              type="button"
              aria-label="Show sidebar"
              title={`Show sidebar (${sidebarKey})`}
              onClick={() => setSidebarHidden(false)}
              className="no-print fixed top-1/2 left-0 z-50 flex h-12 w-3 -translate-y-1/2 items-center justify-center rounded-r-md border border-l-0 bg-background text-muted-foreground opacity-60 hover:w-5 hover:opacity-100"
            >
              <IconChevronRight className="size-3" />
            </button>
          )}
          {!phoneUi && !sidebarHidden && navStyle === 'radial' && (
            <RadialNav pathname={pathname} labelFor={labelFor} footer={footer} />
          )}
          {!phoneUi && navStyle === 'day' && (
            <DayRail
              pathname={pathname}
              labelFor={labelFor}
              footer={footer}
              collapsed={sidebarHidden}
              onExpand={() => setSidebarHidden(false)}
            />
          )}
          <aside
            className={`no-print sticky top-0 h-screen w-14 shrink-0 flex-col items-center gap-1 border-r bg-background py-4 ${phoneUi || sidebarHidden || navStyle !== 'rail' ? 'hidden' : 'flex'}`}
          >
            <Link
              to="/"
              aria-label="NSE Research"
              className="mb-5 flex size-8 items-center justify-center rounded-xl p-2 [animation:gradient-move_4s_ease-in-out_infinite] [background-image:linear-gradient(135deg,rgba(126,20,255,0.4),rgba(134,59,255,0.4),rgba(71,191,255,0.4),rgba(126,20,255,0.4))] [background-size:200%_200%]"
            >
              <img src="/favicon.svg" alt="" className="size-full drop-shadow-sm" />
            </Link>

            <nav className="flex flex-col gap-1">
              {NAV_GROUPS.map((group) => (
                <NavGroupIcon key={group.label} group={group} pathname={pathname} labelFor={labelFor} />
              ))}
            </nav>

            <div className="mt-auto flex flex-col items-center gap-1">{footer}</div>
          </aside>

          {/* Full available width, no centered max-width column - the dashboard/table views are
            dense and horizontal, so capping them at a reading-width column wasted most of the
            screen. min-w-0 is what actually lets wide tables scroll inside this flex child
            instead of forcing the whole page to overflow sideways. */}
          <main className={`min-w-0 flex-1 px-2 py-3 `}>
            {/* on a phone only on the home page: it would push every page's content down */}
            {(!phoneUi || pathname === '/') && (
              <ErrorBoundary what="GuiltBanner" fallback={null}>
                <GuiltBanner />
              </ErrorBoundary>
            )}
            <Outlet />
          </main>
        </div>

        <ErrorBoundary what="IdleSleep" fallback={null}>
          <IdleSleep />
        </ErrorBoundary>
        <ErrorBoundary what="ActivityTracker" fallback={null}>
          <ActivityTracker />
        </ErrorBoundary>
        {!hideChat && (
          <ErrorBoundary what="ChatWidget" fallback={null}>
            <ChatWidget />
          </ErrorBoundary>
        )}
        <ErrorBoundary what="CommandPalette" fallback={null}>
          <CommandPalette />
        </ErrorBoundary>
        <ErrorBoundary what="MorningBundleWelcome" fallback={null}>
          <MorningBundleWelcome />
        </ErrorBoundary>
        <ErrorBoundary what="ChartModal" fallback={null}>
          <ChartModal />
        </ErrorBoundary>
        <ErrorBoundary what="VoiceCapture" fallback={null}>
          <VoiceCapture />
        </ErrorBoundary>
        <ErrorBoundary what="WatchlistManager" fallback={null}>
          <WatchlistManager />
        </ErrorBoundary>
      </LoginGate>
      {/* Outside the gate: a toast is how a failed sign-in and a dropped session announce
          themselves, so it has to exist while the login dialog is up. */}
      <Toaster position="top-center" closeButton />
    </TooltipProvider>
  )
}

export default App
