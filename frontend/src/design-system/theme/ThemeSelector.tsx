import { IconCheck, IconMoon, IconPalette, IconSun } from '@tabler/icons-react'
import { Button } from '../components/button'
import { Popover, PopoverContent, PopoverTrigger } from '../components/popover'
import { THEMES } from '../tokens/themes'
import type { ThemePreset } from '../tokens/themes'
import { useTheme } from './store'
import { cn } from '@/lib/utils'

/** Three dots of a preset's own colors, so a theme is recognisable before it's applied. */
function Swatch({ preset }: { preset: ThemePreset }) {
  const c = preset.colors
  return (
    <span
      className="flex h-4 shrink-0 overflow-hidden rounded-xs border border-border"
      style={{ background: c.card }}
    >
      {[c.accent, c.up, c.down].map((col) => (
        <span key={col} className="w-1.5" style={{ background: col }} />
      ))}
    </span>
  )
}

/** A grid cell: a tiny mock of the theme (page, panel, a line of text, accent bar, up/down dots). */
function ThemeTile({ preset, active, onPick }: { preset: ThemePreset; active: boolean; onPick: () => void }) {
  const c = preset.colors
  return (
    <button
      type="button"
      onClick={onPick}
      title={preset.label}
      aria-pressed={active}
      className="flex min-w-0 flex-col gap-1 rounded-sm p-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        className={cn(
          'relative flex h-11 w-full overflow-hidden rounded-xs border p-1',
          active ? 'border-accent ring-1 ring-accent' : 'border-border',
        )}
        style={{ background: c.background }}
      >
        <span
          className="flex flex-1 flex-col justify-between rounded-[2px] p-1"
          style={{ background: c.card }}
        >
          <span className="h-[3px] w-3/4 rounded-full" style={{ background: c.foreground }} />
          <span className="h-[3px] w-1/2 rounded-full" style={{ background: c['muted-foreground'] }} />
          <span className="flex items-center gap-[3px]">
            <span className="h-[5px] flex-1 rounded-full" style={{ background: c.accent }} />
            <span className="size-[5px] rounded-full" style={{ background: c.up }} />
            <span className="size-[5px] rounded-full" style={{ background: c.down }} />
          </span>
        </span>
        {active && (
          <IconCheck
            className="absolute top-0.5 right-0.5 size-3 rounded-full p-px"
            style={{ background: c.accent, color: c['accent-foreground'] }}
          />
        )}
      </span>
      <span className={cn('truncate text-2xs', active ? 'text-foreground' : 'text-muted-foreground')}>
        {preset.label}
      </span>
    </button>
  )
}

/** Sun/moon button: jumps to the current preset's light/dark pair. Disabled (not hidden) when it
 *  has none, so the button doesn't come and go as themes change. */
export function ThemeModeToggle({ className }: { className?: string }) {
  const { resolved, toggleMode } = useTheme()
  const dark = resolved.preset.mode === 'dark'
  const label = dark ? 'Switch to light' : 'Switch to dark'
  const none = `${resolved.preset.label} has no ${dark ? 'light' : 'dark'} version`
  return (
    // The span carries the hint: a disabled button gets no pointer events, so no tooltip.
    <span title={resolved.preset.pair ? undefined : none} className="inline-flex">
      <Button
        variant="ghost"
        size="icon-sm"
        className={className}
        onClick={toggleMode}
        disabled={!resolved.preset.pair}
        aria-label={resolved.preset.pair ? label : none}
      >
        {dark ? <IconSun /> : <IconMoon />}
      </Button>
    </span>
  )
}

/** Theme picker. `onCustomize` opens wherever the app hosts the ThemeCustomizer. `compact` is an
 *  icon-only trigger for a narrow rail; it also puts the light/dark switch inside the menu. */
export function ThemeSelector({
  onCustomize,
  compact = false,
  side = 'bottom',
  align = 'end',
}: {
  onCustomize?: () => void
  compact?: boolean
  side?: 'top' | 'bottom' | 'left' | 'right'
  align?: 'start' | 'center' | 'end'
}) {
  const { resolved, state, setPreset, toggleMode } = useTheme()
  const dark = resolved.preset.mode === 'dark'
  const edited =
    Object.keys(state.overrides).length > 0 || state.radius !== undefined || state.density !== undefined
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size={compact ? 'icon' : 'sm'}
            aria-label={`Theme: ${resolved.preset.label}`}
            className="relative"
          />
        }
      >
        <Swatch preset={resolved.preset} />
        {!compact && <span>{resolved.preset.label}</span>}
        {edited && (
          <span
            className={cn('size-1.5 rounded-full bg-accent', compact && 'absolute top-0.5 right-0.5')}
            title="Customized"
          />
        )}
      </PopoverTrigger>
      <PopoverContent side={side} align={align} className="w-[29rem] max-w-[calc(100vw-1rem)] p-1">
        {/* 5 columns, about 5 rows tall; the rest scrolls. */}
        <div className="max-h-[23rem] overflow-y-auto overscroll-contain">
          {(['dark', 'light'] as const).map((mode) => (
            <div key={mode}>
              <div className="sticky top-0 z-10 bg-popover px-1.5 pt-1 pb-1.5 text-label text-muted-foreground uppercase">
                {mode}
              </div>
              <div className="grid grid-cols-5 gap-1 px-0.5 pb-1">
                {THEMES.filter((t) => t.mode === mode).map((t) => (
                  <ThemeTile
                    key={t.id}
                    preset={t}
                    active={t.id === resolved.preset.id}
                    onPick={() => setPreset(t.id)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
        {compact && (
          <>
            <div className="my-1 h-px bg-border" />
            <button
              type="button"
              onClick={toggleMode}
              disabled={!resolved.preset.pair}
              title={resolved.preset.pair ? undefined : `No ${dark ? 'light' : 'dark'} version of this theme`}
              className="flex h-7 w-full items-center gap-2 rounded-sm px-1.5 text-left hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent"
            >
              {dark ? (
                <IconSun className="size-3.5 text-muted-foreground" />
              ) : (
                <IconMoon className="size-3.5 text-muted-foreground" />
              )}
              <span className="flex-1">Switch to {dark ? 'light' : 'dark'}</span>
            </button>
          </>
        )}
        {onCustomize && (
          <>
            <div className="my-1 h-px bg-border" />
            <button
              type="button"
              onClick={onCustomize}
              className="flex h-7 w-full items-center gap-2 rounded-sm px-1.5 text-left hover:bg-muted"
            >
              <IconPalette className="size-3.5 text-muted-foreground" />
              <span className="flex-1">Customize colors…</span>
              {edited && <span className="text-2xs text-accent">edited</span>}
            </button>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
