// A bottom sheet for the phone app: slides up from the bottom, closes on the scrim, Escape or Back
// (it lives in the URL, so Back closes it). Opening animates; the first frame renders closed for that.
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'

export default function Sheet({
  open,
  onClose,
  label,
  children,
}: {
  open: boolean
  onClose: () => void
  label: string
  children: ReactNode
}) {
  const [shown, setShown] = useState(false) // what is drawn: closed for one frame so opening slides
  const [kept, setKept] = useState<ReactNode>(null) // the content stays while it slides away
  useEffect(() => {
    if (open) {
      setKept(children)
      const id = requestAnimationFrame(() => setShown(true))
      return () => cancelAnimationFrame(id)
    }
    setShown(false)
    const t = setTimeout(() => setKept(null), 280)
    return () => clearTimeout(t)
  }, [open, children])
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [open, onClose])
  if (!open && !kept) return null
  return (
    <>
      <div
        className="m-scrim fixed inset-0 z-50 bg-black/55"
        data-open={shown}
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-open={shown}
        className="m-sheet fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[88dvh] max-w-xl overflow-y-auto rounded-t-[28px] border-t border-border bg-card px-4 pt-2.5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-2xl"
      >
        <div className="mx-auto mb-3.5 h-1.5 w-10 rounded-full bg-foreground/15" />
        {open ? children : kept}
      </div>
    </>
  )
}
