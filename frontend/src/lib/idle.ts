import { useSyncExternalStore } from 'react'

// When the app goes to sleep: after this long without a key, click, scroll or pointer move, IdleSleep
// stops every poll until you come back. The minutes are per browser (localStorage), 0 = never, set in
// Settings > Appearance. Checked by idle.selfcheck.mjs.

const KEY = 'idle.minutes'
export const IDLE_DEFAULT = 5
export const IDLE_MAX = 240

/** What was stored or typed as whole minutes: 0 is never, anything unreadable the default. */
export function cleanMinutes(v: unknown): number {
  const n = typeof v === 'string' && v.trim() === '' ? Number.NaN : Number(v ?? Number.NaN)
  return Number.isFinite(n) ? Math.min(IDLE_MAX, Math.max(0, Math.round(n))) : IDLE_DEFAULT
}

const read = () => {
  try {
    return cleanMinutes(localStorage.getItem(KEY))
  } catch {
    return IDLE_DEFAULT
  }
}
let current = read()
const listeners = new Set<() => void>()

export function setIdleMinutes(minutes: number) {
  current = cleanMinutes(minutes)
  try {
    localStorage.setItem(KEY, String(current))
  } catch {
    // private window: the choice lasts this session
  }
  listeners.forEach((l) => l())
}

export const useIdleMinutes = () =>
  useSyncExternalStore(
    (l) => {
      // another tab may have changed it
      const onStorage = (e: StorageEvent) => {
        if (e.key !== KEY) return
        current = read()
        l()
      }
      listeners.add(l)
      window.addEventListener('storage', onStorage)
      return () => {
        listeners.delete(l)
        window.removeEventListener('storage', onStorage)
      }
    },
    () => current,
  )

/** NSE hours with the pre-open, on a weekday. Holidays count as open: staying awake is the safe mistake. */
export function marketHours(now: number) {
  const ist = new Date(now + 5.5 * 3_600_000)
  const minute = ist.getUTCHours() * 60 + ist.getUTCMinutes()
  return ist.getUTCDay() % 6 !== 0 && minute >= 9 * 60 && minute < 15 * 60 + 35
}

// Screens you watch without touching: covering an open position with a sleep screen could cost money.
const WATCHED = ['/algos', '/live', '/paper', '/alerts', '/risk']

export function shouldSleep(s: {
  now: number
  lastInput: number
  minutes: number
  path: string
  /** something on screen is still working: a save, a simulation being watched */
  busy: boolean
}) {
  if (!s.minutes || s.busy || s.now - s.lastInput < s.minutes * 60_000) return false
  return !(marketHours(s.now) && WATCHED.some((p) => s.path === p || s.path.startsWith(`${p}/`)))
}
