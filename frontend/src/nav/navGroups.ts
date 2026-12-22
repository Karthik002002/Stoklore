import type { ComponentType } from 'react'
import type { LinkProps } from '@tanstack/react-router'
import {
  IconActivity,
  IconBolt,
  IconHistory,
  IconBell,
  IconScan,
  IconTelescope,
  IconChartCandle,
  IconChartLine,
  IconChartHistogram,
  IconTarget,
  IconCpu,
  IconDeviceMobile,
  IconRobot,
  IconShieldHalf,
  IconSitemap,
  IconSteeringWheel,
  IconLayoutDashboard,
  IconLayoutGrid,
  IconNews,
  IconPlayerTrackNext,
  IconTrendingUp,
  IconTrophy,
  IconChartDots3,
  IconDiamond,
  IconCalendarEvent,
  IconUsersGroup,
  IconWallet,
} from '@tabler/icons-react'

export type NavItem = { to: LinkProps['to']; icon: ComponentType<{ className?: string }>; label: string }

// The rail shows one icon per group; hovering it opens the group's pages as a menu beside the rail
// (like an admin sidebar's flyout), so the rail stays short however many pages there are.
export type NavGroup = {
  label: string
  hint: string
  icon: ComponentType<{ className?: string; stroke?: number }>
  items: NavItem[]
}

// Grouped by what you are doing: finding ideas, reading up on a company, trading, looking back at
// trades, and the automated side. The order inside a group is the order you'd usually use them.
export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Discover',
    hint: 'Find trade ideas',
    icon: IconTelescope,
    items: [
      { to: '/', icon: IconLayoutDashboard, label: 'Stocks' },
      { to: '/leaders', icon: IconTrophy, label: 'Leaders' },
      { to: '/options', icon: IconChartDots3, label: 'Options' },
      { to: '/microcaps', icon: IconDiamond, label: 'Microcaps' },
      { to: '/chart', icon: IconChartLine, label: 'Chart' },
      { to: '/scans', icon: IconScan, label: 'Scans' },
    ],
  },
  {
    label: 'Research',
    hint: 'News, events and ownership',
    icon: IconNews,
    items: [
      { to: '/events', icon: IconNews, label: 'Events' },
      { to: '/earnings', icon: IconCalendarEvent, label: 'Earnings' },
      { to: '/top-news', icon: IconTrendingUp, label: 'Top news' },
      { to: '/shareholding', icon: IconUsersGroup, label: 'Shareholding' },
    ],
  },
  {
    label: 'Trade',
    hint: 'Place and manage positions',
    icon: IconChartCandle,
    items: [
      { to: '/paper', icon: IconChartCandle, label: 'Paper Trading' },
      { to: '/live', icon: IconBolt, label: 'Live Trading' },
      { to: '/holdings', icon: IconWallet, label: 'Holdings' },
      { to: '/risk', icon: IconShieldHalf, label: 'Book risk' },
      { to: '/alerts', icon: IconBell, label: 'Alerts' },
    ],
  },
  {
    label: 'Review',
    hint: 'Journal, replay and practice',
    icon: IconHistory,
    items: [
      { to: '/backtesting', icon: IconHistory, label: 'Backtesting' },
      { to: '/backtest/replay', icon: IconPlayerTrackNext, label: 'Bar Replay' },
      { to: '/simulation', icon: IconChartHistogram, label: 'Trade Simulation' },
      { to: '/finance', icon: IconTarget, label: 'Net worth & goals' },
    ],
  },
  {
    label: 'Automate',
    hint: 'Algo engine, Autopilot, workflows and AI',
    icon: IconCpu,
    items: [
      { to: '/engine', icon: IconCpu, label: 'Algo engine' },
      { to: '/algos', icon: IconDeviceMobile, label: 'Algos' },
      { to: '/simulator', icon: IconActivity, label: 'Simulator' },
      { to: '/autopilot', icon: IconSteeringWheel, label: 'Autopilot' },
      { to: '/workflows', icon: IconSitemap, label: 'Workflows' },
      { to: '/agent', icon: IconRobot, label: 'Agent' },
      { to: '/dashboards', icon: IconLayoutGrid, label: 'Dashboards' },
    ],
  },
]

/** Is this page the one on screen (or a page under it)? "/" only matches itself. */
export const isActive = (to: string, pathname: string) =>
  to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`)

/** Every page with its group, for navigation styles that look pages up by path. */
export const NAV_ITEMS = NAV_GROUPS.flatMap((group) => group.items.map((item) => ({ ...item, group })))
