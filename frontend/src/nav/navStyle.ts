import { useSyncExternalStore } from 'react'

/** How the app's navigation is laid out. Per browser (localStorage), set in Settings › Appearance. */
export type NavStyle = 'rail' | 'radial' | 'day'

export const NAV_STYLES: { id: NavStyle; label: string; hint: string }[] = [
  {
    id: 'day',
    label: 'Trading-day rail',
    hint: 'Default. Pages ordered by the session; collapses to a slim rail',
  },
  { id: 'rail', label: 'Icon rail', hint: 'A slim rail; hover a group for its pages' },
  {
    id: 'radial',
    label: 'Radial menu',
    hint: 'One button on the left edge; groups and pages fan out from it',
  },
]

const KEY = 'nav.style'
const listeners = new Set<() => void>()

const read = (): NavStyle => {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'radial' || v === 'rail' ? v : 'day'
  } catch {
    return 'day'
  }
}

let current = read()

export function setNavStyle(next: NavStyle) {
  current = next
  try {
    localStorage.setItem(KEY, next)
  } catch {
    // private window: the choice lasts this session
  }
  listeners.forEach((l) => l())
}

export function useNavStyle(): NavStyle {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}
