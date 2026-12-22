import { useCallback, useEffect, useRef, useState } from 'react'
import { focusManager, useQueryClient } from '@tanstack/react-query'
import { MoonIcon } from 'lucide-react'
import { Button, Spinner } from '@/design-system'
import { shouldSleep, useIdleMinutes } from '@/lib/idle'
import type { SimState } from '@/services/api'

// After some minutes without input (lib/idle.ts) this covers the app and stops its polling, so neither
// the browser nor the API has anything to do. Telling react-query the window lost focus is what does it:
// every refetchInterval waits for focus, and getting it back refetches whatever is stale. The page stays
// mounted underneath, so nothing typed is lost.
//
// The API's own watchers (price alerts, paper exits, live orders, Autopilot, workflows) are not stopped:
// they cost next to nothing and are the reason to leave it running.

const CHECK_MS = 10_000
const INPUT = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart']
const POINTER = ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'click']

export default function IdleSleep() {
  const minutes = useIdleMinutes()
  const queryClient = useQueryClient()
  const [state, setState] = useState<'awake' | 'asleep' | 'waking' | 'down'>('awake')
  const [since, setSince] = useState(0)
  const lastInput = useRef(Date.now())
  const back = useRef<HTMLElement | null>(null)
  const awake = state === 'awake'

  useEffect(() => {
    if (!awake || !minutes) return
    lastInput.current = Date.now()
    const onInput = () => {
      lastInput.current = Date.now()
    }
    const check = () => {
      const path = location.pathname
      const sim = path === '/simulator' && queryClient.getQueryData<SimState | null>(['simState'])
      const busy =
        queryClient.isMutating() > 0 || (!!sim && (sim.status === 'running' || sim.status === 'starting'))
      if (!shouldSleep({ now: Date.now(), lastInput: lastInput.current, minutes, path, busy })) return
      back.current = document.activeElement as HTMLElement | null
      setSince(lastInput.current + minutes * 60_000)
      setState('asleep')
    }
    // capture: some widgets stop these from bubbling, and using one is still using the app
    for (const type of INPUT) window.addEventListener(type, onInput, { passive: true, capture: true })
    // a hidden tab's timer is slowed, so look at once when it is shown again
    document.addEventListener('visibilitychange', check)
    const timer = setInterval(check, CHECK_MS)
    return () => {
      for (const type of INPUT) window.removeEventListener(type, onInput, { capture: true })
      document.removeEventListener('visibilitychange', check)
      clearInterval(timer)
    }
  }, [awake, minutes, queryClient])

  useEffect(() => {
    if (awake) return
    focusManager.setFocused(false)
    return () => focusManager.setFocused(undefined)
  }, [awake])

  const wake = useCallback(async () => {
    setState('waking')
    try {
      const res = await fetch('/api/auth/status', { signal: AbortSignal.timeout(8000) })
      if (!res.ok) throw new Error(res.statusText)
      setState('awake')
      back.current?.focus?.()
    } catch {
      setState('down')
    }
  }, [])

  // Any key or click wakes it, and must reach nothing underneath: not the page's shortcuts, nor an open
  // dialog, which would take the click for one outside itself and close with what was typed in it.
  useEffect(() => {
    if (awake) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || ['Shift', 'CapsLock', 'Tab'].includes(e.key)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (state !== 'waking' && !e.repeat) wake()
    }
    const onPointer = (e: Event) => {
      e.stopImmediatePropagation()
      if (e.type === 'click' && state !== 'waking') wake()
    }
    window.addEventListener('keydown', onKey, true)
    for (const type of POINTER) window.addEventListener(type, onPointer, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      for (const type of POINTER) window.removeEventListener(type, onPointer, true)
    }
  }, [awake, state, wake])

  if (awake) return null
  const at = new Date(since).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Stoklore is asleep"
      className="fixed inset-0 z-[200] grid cursor-pointer place-content-center justify-items-center gap-3 bg-background/95 p-6 text-center transition-opacity duration-200 ease-out starting:opacity-0"
    >
      <MoonIcon className="size-7 text-muted-foreground" />
      <h2 className="text-base font-medium">
        {state === 'down' ? "The server isn't answering" : 'Stoklore went idle'}
      </h2>
      <p className="max-w-sm text-sm text-muted-foreground">
        {state === 'down' ? (
          <>
            Start it with <code>./scripts/run.sh</code> in the project folder, then try again.
          </>
        ) : (
          <>
            Nothing was touched for {minutes} {minutes === 1 ? 'minute' : 'minutes'}, so it stopped updating
            at {at}. Alerts and scheduled jobs are still running.
          </>
        )}
      </p>
      <Button autoFocus disabled={state === 'waking'}>
        {state === 'waking' && <Spinner className="size-3.5" />}
        {state === 'waking' ? 'Waking up…' : state === 'down' ? 'Try again' : 'Wake up'}
      </Button>
      <p className="text-xs text-muted-foreground">
        Click anywhere or press a key. Change the time in Settings › Appearance.
      </p>
    </div>
  )
}
