import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { NAV_GROUPS, isActive, type NavItem } from './navGroups'

// Radial navigation: one orb on the left edge. Opening it fans the five groups out along an arc;
// a group fans its pages out into a column that bends along a wider arc. Directions never change,
// so where a page lives becomes muscle memory.

const R1 = 130 // orb centre -> group nodes
const R2 = 270 // the arc the page column follows
const MIN_X = 210 // pages never come closer to the orb than this, so they clear the group labels
const GAP = 46 // page pill pitch: pill is 36px tall, so 10px between pills at any angle
const ANG = [-62, -31, 0, 31, 62].map((d) => (d * Math.PI) / 180)
const STAGGER = [0, 25, 45, 60, 70]

type Pt = { x: number; y: number }

/** Mounted at the orb's position, then moved to `to` on the next frame, so it flies out of `from`. */
function useArmed() {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setArmed(true))
    return () => cancelAnimationFrame(id)
  }, [])
  return armed
}

const fly =
  'fixed top-0 left-0 transition-[transform,opacity] duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-opacity'

function Nodes({
  origin,
  hot,
  current,
  onHot,
  onKey,
  refs,
}: {
  origin: Pt
  hot: number
  current: number
  onHot: (i: number) => void
  onKey: (e: React.KeyboardEvent, i: number) => void
  refs: React.MutableRefObject<(HTMLButtonElement | null)[]>
}) {
  const armed = useArmed()
  return NAV_GROUPS.map((g, i) => {
    const at = armed ? { x: origin.x + R1 * Math.cos(ANG[i]), y: origin.y + R1 * Math.sin(ANG[i]) } : origin
    return (
      <button
        key={g.label}
        ref={(el) => {
          refs.current[i] = el
        }}
        type="button"
        aria-label={g.label}
        aria-expanded={hot === i}
        onPointerEnter={() => onHot(i)}
        onFocus={() => onHot(i)}
        onClick={() => onHot(i)}
        onKeyDown={(e) => onKey(e, i)}
        className={cn(fly, 'z-[61] -mt-[26px] -ml-[26px] outline-none', armed ? 'opacity-100' : 'opacity-0')}
        style={{
          transform: `translate(${at.x}px, ${at.y}px) scale(${armed ? 1 : 0.9})`,
          transitionDelay: armed ? `${STAGGER[i]}ms` : '0ms',
        }}
      >
        <span
          className={cn(
            'relative grid size-[52px] place-items-center rounded-full border shadow-lg transition-colors',
            hot === i
              ? 'border-transparent bg-accent text-accent-foreground'
              : 'border-border bg-popover text-foreground',
            'group-focus-visible:ring-2',
          )}
        >
          <g.icon className="size-5" stroke={1.75} />
          {current === i && <span className="absolute -bottom-[7px] size-1 rounded-full bg-accent" />}
        </span>
        <span
          className={cn(
            'absolute top-1/2 left-[62px] -translate-y-1/2 text-[13px] whitespace-nowrap',
            hot === i ? 'font-semibold text-foreground' : 'text-muted-foreground',
          )}
        >
          {g.label}
        </span>
      </button>
    )
  })
}

/** Where group `i`'s pages go: an even column centred on the group's node, kept on screen, bending
 *  along an arc of radius R2 (wider when needed so no pill is nearer than MIN_X). Even spacing is
 *  what keeps the pills from overlapping at the steep ends of the arc. */
function leafSpots(origin: Pt, i: number, n: number): Pt[] {
  const nodeY = origin.y + R1 * Math.sin(ANG[i])
  const top = 16 + 18
  const bottom = window.innerHeight - 16 - 18
  let y0 = nodeY - ((n - 1) * GAP) / 2
  y0 = Math.max(top, Math.min(y0, bottom - (n - 1) * GAP))
  // A column reaching far above or below the orb would hit MIN_X and go straight there, breaking
  // the curve; widen that column's circle instead so its farthest pill lands exactly on MIN_X.
  const far = Math.max(Math.abs(y0 - origin.y), Math.abs(y0 + (n - 1) * GAP - origin.y))
  const r = Math.max(R2, Math.hypot(MIN_X, far))
  return Array.from({ length: n }, (_, k) => {
    const y = y0 + k * GAP
    const dy = y - origin.y
    return { x: origin.x + Math.sqrt(r * r - dy * dy), y }
  })
}

function Leaves({
  origin,
  group,
  pathname,
  labelFor,
  onGo,
  onKey,
  refs,
}: {
  origin: Pt
  group: number
  pathname: string
  labelFor: (i: NavItem) => string
  onGo: () => void
  onKey: (e: React.KeyboardEvent, k: number) => void
  refs: React.MutableRefObject<(HTMLAnchorElement | null)[]>
}) {
  const armed = useArmed()
  const g = NAV_GROUPS[group]
  const from = { x: origin.x + R1 * Math.cos(ANG[group]) - 18, y: origin.y + R1 * Math.sin(ANG[group]) }
  const spots = leafSpots(origin, group, g.items.length)
  return g.items.map((item, k) => {
    const at = armed ? spots[k] : from
    const active = isActive(String(item.to), pathname)
    return (
      <Link
        key={String(item.to)}
        ref={(el) => {
          refs.current[k] = el
        }}
        to={item.to}
        onClick={onGo}
        onKeyDown={(e) => onKey(e, k)}
        className={cn(
          fly,
          'z-[61] -mt-[18px] flex h-9 items-center gap-2 rounded-full border bg-popover pr-3.5 pl-3 text-sm whitespace-nowrap text-foreground shadow-lg outline-none',
          'hover:border-accent hover:bg-[color-mix(in_srgb,var(--accent)_14%,var(--popover))] focus-visible:border-accent',
          active ? 'border-accent' : 'border-border',
          armed ? 'opacity-100' : 'opacity-0',
        )}
        style={{
          transform: `translate(${at.x}px, ${at.y}px) scale(${armed ? 1 : 0.9})`,
          transitionDelay: armed ? `${k * 18}ms` : '0ms',
        }}
      >
        <item.icon className="size-4 shrink-0" />
        {labelFor(item)}
        <kbd className="ml-1 rounded border border-border bg-panel-head px-1.5 font-mono text-[10.5px] text-muted-foreground">
          {k + 1}
        </kbd>
      </Link>
    )
  })
}

export default function RadialNav({
  pathname,
  labelFor,
  footer,
}: {
  pathname: string
  labelFor: (i: NavItem) => string
  footer: ReactNode
}) {
  const [origin, setOrigin] = useState<Pt | null>(null)
  const [hot, setHot] = useState(-1)
  const orb = useRef<HTMLButtonElement>(null)
  const nodeRefs = useRef<(HTMLButtonElement | null)[]>([])
  const leafRefs = useRef<(HTMLAnchorElement | null)[]>([])
  const openT = useRef(0)
  const closeT = useRef(0)
  const open = origin !== null
  const current = NAV_GROUPS.findIndex((g) => g.items.some((i) => isActive(String(i.to), pathname)))

  const show = (focusCurrent = false) => {
    clearTimeout(closeT.current)
    const r = orb.current!.getBoundingClientRect()
    setOrigin({ x: r.left + r.width / 2, y: r.top + r.height / 2 })
    if (focusCurrent) setTimeout(() => nodeRefs.current[Math.max(0, current)]?.focus(), 30)
  }
  const hide = (focusOrb = false) => {
    clearTimeout(closeT.current)
    clearTimeout(openT.current)
    setOrigin(null)
    setHot(-1)
    if (focusOrb) orb.current?.focus()
  }

  // a new page closes it
  useEffect(() => hide(), [pathname])

  // Moving well away from the fan closes it, after a short grace so a sweep past the edge doesn't.
  useEffect(() => {
    if (!origin) return
    const move = (e: PointerEvent) => {
      clearTimeout(closeT.current)
      if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > R2 + 190)
        closeT.current = window.setTimeout(() => hide(), 200)
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && hide(true)
    window.addEventListener('pointermove', move)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('keydown', key)
    }
  }, [origin])

  const nodeKey = (e: React.KeyboardEvent, i: number) => {
    const g = NAV_GROUPS[i]
    if (e.key === 'ArrowDown') nodeRefs.current[(i + 1) % NAV_GROUPS.length]?.focus()
    else if (e.key === 'ArrowUp') nodeRefs.current[(i - 1 + NAV_GROUPS.length) % NAV_GROUPS.length]?.focus()
    else if (e.key === 'ArrowRight' || e.key === 'Enter') {
      setHot(i)
      setTimeout(() => leafRefs.current[0]?.focus(), 30)
    } else if (/^[1-9]$/.test(e.key) && +e.key <= g.items.length) {
      setHot(i)
      setTimeout(() => leafRefs.current[+e.key - 1]?.click(), 0)
    } else return
    e.preventDefault()
  }
  const leafKey = (e: React.KeyboardEvent, k: number) => {
    const n = NAV_GROUPS[hot].items.length
    if (e.key === 'ArrowDown') leafRefs.current[(k + 1) % n]?.focus()
    else if (e.key === 'ArrowUp') leafRefs.current[(k - 1 + n) % n]?.focus()
    else if (e.key === 'ArrowLeft') nodeRefs.current[hot]?.focus()
    else return
    e.preventDefault()
  }

  return (
    <>
      {/* keeps pages clear of the orb and the footer cluster */}
      <div className="no-print w-[4.5rem] shrink-0" aria-hidden />
      <div
        aria-hidden
        onClick={() => hide()}
        className={cn(
          'no-print fixed inset-0 z-[60] bg-background/55 backdrop-blur-[3px] transition-opacity duration-200',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      />
      {open && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[60] rounded-full border border-dashed border-foreground/15"
          style={{ left: origin.x - R1, top: origin.y - R1, width: R1 * 2, height: R1 * 2 }}
        />
      )}
      <button
        ref={orb}
        type="button"
        aria-label={`Navigate (now: ${current >= 0 ? NAV_GROUPS[current].label : 'other'})`}
        aria-haspopup="menu"
        aria-expanded={open}
        onPointerEnter={() => {
          openT.current = window.setTimeout(() => show(), 90)
        }}
        onPointerLeave={() => clearTimeout(openT.current)}
        onClick={() => (open ? hide() : show())}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
            e.preventDefault()
            show(true)
          }
        }}
        className={cn(
          'no-print fixed top-1/2 left-4 grid size-[52px] -translate-y-1/2 place-items-center rounded-full text-accent-foreground shadow-[0_10px_30px_-8px_var(--accent)] transition-transform duration-150 ease-out active:scale-95',
          '[background:radial-gradient(circle_at_32%_26%,color-mix(in_srgb,var(--accent)_60%,white),var(--accent)_58%,color-mix(in_srgb,var(--accent)_55%,black))]',
          open ? 'z-[62]' : 'z-30',
        )}
      >
        <img src="/favicon.svg" alt="" className="size-6 drop-shadow-sm" />
      </button>
      {open && (
        <>
          <Nodes origin={origin} hot={hot} current={current} onHot={setHot} onKey={nodeKey} refs={nodeRefs} />
          {hot >= 0 && (
            <Leaves
              key={hot}
              origin={origin}
              group={hot}
              pathname={pathname}
              labelFor={labelFor}
              onGo={() => hide()}
              onKey={leafKey}
              refs={leafRefs}
            />
          )}
        </>
      )}
      {/* reload, profile, settings, theme, sign out, hide: same controls as the rail's foot */}
      <div className="no-print fixed bottom-3 left-3 z-30 flex flex-col items-center gap-1 rounded-2xl border border-border bg-card/80 p-1 backdrop-blur-md">
        {footer}
      </div>
    </>
  )
}
