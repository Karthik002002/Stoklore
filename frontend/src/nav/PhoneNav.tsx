// The full Stoklore on a phone (App.tsx): a top bar with ☰ instead of the side rail, so every page gets the
// whole width. ☰ opens every page as a list in a drawer from the left; the phone app (/m) is one tap away.
import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { MenuIcon, SmartphoneIcon, XIcon } from 'lucide-react'
import { PAGES } from '@/lib/navTargets'
import { cn } from '@/lib/utils'

const LIST = PAGES.filter((p) => p.to !== '/algos' && p.to !== '/m')

export default function PhoneNav({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [pathname]) // a pick closes it
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [open])
  const here = LIST.find((p) => (p.to === '/' ? pathname === '/' : pathname.startsWith(String(p.to))))
  return (
    <>
      <header className="no-print sticky top-0 z-40 flex h-13 items-center gap-2 border-b border-border bg-background/90 px-2 pt-[env(safe-area-inset-top)] backdrop-blur">
        <button
          type="button"
          aria-label="Menu"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          className="grid size-10 place-items-center rounded-xl text-foreground transition-transform duration-150 active:scale-[0.96]"
        >
          <MenuIcon className="size-5" />
        </button>
        <span className="flex-1 truncate font-medium">{here?.label ?? 'Stoklore'}</span>
        <Link
          to="/m/$tab"
          params={{ tab: 'now' }}
          className="flex h-9 items-center gap-1.5 rounded-xl bg-accent/12 px-3 text-sm font-medium text-accent"
        >
          <SmartphoneIcon className="size-4" /> Phone app
        </Link>
      </header>
      <div
        aria-hidden
        onClick={() => setOpen(false)}
        className={cn(
          'fixed inset-0 z-50 bg-black/55 transition-opacity duration-300',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      />
      <nav
        aria-label="Pages"
        aria-hidden={!open}
        inert={!open}
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-[82%] max-w-80 flex-col border-r border-border bg-card pt-[env(safe-area-inset-top)] shadow-2xl transition-transform duration-[380ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none',
          open ? 'translate-x-0' : '-translate-x-full duration-[240ms]',
        )}
      >
        <div className="flex h-13 items-center justify-between px-4">
          <span className="flex items-center gap-2 font-semibold">
            <img src="/favicon.svg" alt="" className="size-6" /> Stoklore
          </span>
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
            className="grid size-10 place-items-center rounded-xl text-muted-foreground"
          >
            <XIcon className="size-5" />
          </button>
        </div>
        <ul className="flex-1 overflow-y-auto px-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {LIST.map(({ icon: Icon, label, to }) => {
            const on = here?.to === to
            return (
              <li key={String(to)}>
                <Link
                  to={to}
                  aria-current={on ? 'page' : undefined}
                  className={cn(
                    'flex h-12 items-center gap-3 rounded-xl px-3 text-[15px]',
                    on ? 'bg-accent/12 font-medium text-accent' : 'text-foreground',
                  )}
                >
                  <Icon className={cn('size-[18px]', on ? 'text-accent' : 'text-muted-foreground')} />
                  {label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
    </>
  )
}
