import type { ReactNode } from 'react'
import { Panel, PanelHeader, PanelTitle } from '@/design-system'
import { cn } from '@/lib/utils'

// Shared chrome for the home page's panels (StocksList, SectorPerformancePanel): the design
// system's Panel - header strip with the title and right-aligned actions, then a body that scrolls.
// `accent` is kept for old callers and ignored: panels are one colour in the design system.
export default function TerminalPanel({
  title,
  actions,
  className,
  children,
}: {
  title: ReactNode
  accent?: string
  actions?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <Panel className={cn('min-h-0', className)}>
      <PanelHeader>
        <PanelTitle>{title}</PanelTitle>
        {actions && <div className="ml-auto flex items-center gap-1">{actions}</div>}
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </Panel>
  )
}

// Dense monospace row used inside panels - a label on the left, a value (usually numeric, so
// tabular-nums) on the right. The one shape most of the dashboard's metric lists need.
export function TerminalRow({
  label,
  value,
  valueClassName,
  className,
}: {
  label: ReactNode
  value: ReactNode
  valueClassName?: string
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex h-(--row-h) items-center justify-between gap-2 border-b border-border/60 px-2 last:border-0',
        className,
      )}
    >
      <span className="truncate text-muted-foreground">{label}</span>
      <span className={cn('shrink-0 tabular-nums', valueClassName)}>{value}</span>
    </div>
  )
}
