import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { TriangleAlertIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/design-system'

// Something that throws while drawing takes down everything up to the nearest boundary. Three levels,
// so a failure stays as small as it can:
//   ErrorBoundary  around one part (a panel, a chart, a floating widget) - the page around it stays
//   PageError      a whole page, the router's defaultErrorComponent - the sidebar stays
//   ErrorBoundary  in main.tsx, for when even the router can't draw
// They catch rendering only: a failed click or request reports itself with a toast.

type Props = {
  children: ReactNode
  /** What failed, in "This ___ couldn't be shown". */
  what?: string
  /** A new key clears the error: one that stays after its cause is fixed is its own bug. */
  resetKey?: unknown
  /** Shown instead of the usual note; null for a widget better missing than broken. */
  fallback?: ReactNode
}
type State = { error: Error | null; key: unknown }

// anything can be thrown, not only an Error
const asError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)))

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey }

  static getDerivedStateFromError(error: unknown) {
    return { error: asError(error) }
  }

  // Clearing the error as the key changes, rather than in componentDidUpdate, keeps it to one render.
  static getDerivedStateFromProps(props: Props, state: State) {
    return props.resetKey === state.key ? null : { error: null, key: props.resetKey }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(`The ${this.props.what ?? 'part'} failed to render`, error, info.componentStack)
  }

  render() {
    const { error } = this.state
    const { children, fallback, what = 'part' } = this.props
    if (!error) return children
    if (fallback !== undefined) return fallback
    return (
      <div role="alert" className="flex h-full flex-col items-center justify-center gap-2 p-2 text-center">
        <TriangleAlertIcon className="size-4 text-down" />
        <p className="text-xs font-medium">This {what} couldn't be shown</p>
        <p className="max-w-[40ch] truncate text-[12px] text-muted-foreground" title={error.message}>
          {error.message}
        </p>
        <Button size="sm" variant="outline" onClick={() => this.setState({ error: null })}>
          Try again
        </Button>
      </div>
    )
  }
}

/** A page that failed. Moving to another page clears it. */
export function PageError({ error: thrown, reset }: { error: unknown; reset: () => void }) {
  const queryClient = useQueryClient()
  const error = asError(thrown)
  const details = `${location.pathname}\n${error.stack ?? error.message}`
  return (
    <div
      role="alert"
      className="mx-auto mt-16 max-w-xl space-y-3 rounded-md border border-border bg-card p-5"
    >
      <h1 className="flex items-center gap-2 font-medium">
        <TriangleAlertIcon className="size-4 text-down" /> This page hit a problem
      </h1>
      <p className="text-sm text-muted-foreground">
        The rest of the app still works, and nothing you saved is lost.
      </p>
      <p className="text-sm break-words">{error.message}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={() => {
            // what the page had loaded may be what broke it: fetch that again
            queryClient.removeQueries({ type: 'inactive' })
            reset()
          }}
        >
          Try again
        </Button>
        <Button size="sm" variant="outline" onClick={() => location.reload()}>
          Reload the app
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            navigator.clipboard.writeText(details).then(
              () => toast.success('Copied'),
              () => toast.error("Couldn't copy"),
            )
          }
        >
          Copy details
        </Button>
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Details</summary>
        <pre className="mt-2 max-h-60 overflow-auto rounded bg-muted p-2 whitespace-pre-wrap">{details}</pre>
      </details>
    </div>
  )
}
