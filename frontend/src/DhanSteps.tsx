// Copying a playground script into Dhan Cloud: the checks, then each file, the packages and the
// variables with a Copy button. Used by the playground's "Use in Dhan Cloud" sheet and the morning bundle.
import { CheckIcon, CopyIcon, DownloadIcon, TriangleAlertIcon } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/design-system'
import { DHAN_FILLS, dhanChecks, placeholders } from '@/lib/playground'
import { cn } from '@/lib/utils'

export function DhanSteps({
  files,
  requirements,
  values,
  noId,
  tested,
}: {
  files: Record<string, string>
  requirements: string
  /** every variable's value, SYMBOLS included */
  values: Record<string, string>
  /** stocks Dhan has no security id for */
  noId: string[]
  tested: boolean
}) {
  const shown = placeholders(files).filter((k) => !DHAN_FILLS.includes(k))
  const checks = dhanChecks({ files, requirements, values, tested })
  return (
    <>
      <Step title={checks.every((c) => c.ok) ? 'Ready to copy' : 'Fix these first'}>
        <ul className="space-y-1">
          {checks.map((c) => (
            <li key={c.text} className="flex gap-2">
              {c.ok ? (
                <CheckIcon className="mt-0.5 size-4 flex-none text-success" aria-label="OK" />
              ) : (
                <TriangleAlertIcon
                  className="mt-0.5 size-4 flex-none text-warning"
                  aria-label="Needs fixing"
                />
              )}
              {c.text}
            </li>
          ))}
        </ul>
      </Step>
      <Step title="1. Add the files" hint="In Dhan's Code Editor, create a blank project and upload them.">
        {Object.entries(files).map(([f, text]) => {
          const n = text.split('\n').length
          return (
            <Line
              key={f}
              label={<code>{f}</code>}
              sub={`${n} lines${n > 200 ? ". Upload this one: Dhan's editor can break files over 200 lines" : ''}`}
            >
              <CopyButton text={text} />
              <Button size="xs" variant="outline" onClick={() => download(f, text)}>
                <DownloadIcon /> Download
              </Button>
            </Line>
          )
        })}
      </Step>
      <Step title="2. Dependencies tab">
        <Line label={<code className="whitespace-pre">{requirements.trim() || 'Nothing'}</code>}>
          {requirements.trim() && <CopyButton text={requirements.trim()} />}
        </Line>
      </Step>
      <Step title="3. Env Variables tab" hint="Dhan already has CLIENT_ID and ACCESS_TOKEN.">
        {shown.map((k) => (
          <Line
            key={k}
            label={
              <>
                <code className="text-muted-foreground">{k}</code>
                <br />
                <code className="break-all">{values[k] || '—'}</code>
              </>
            }
            sub={
              k === 'PAPER'
                ? values[k] === '0'
                  ? '0 places real orders on Dhan'
                  : 'Starts on paper. Only 0 places real orders.'
                : k === 'SYMBOLS' && noId.length
                  ? `Dhan has no NSE cash id for ${noId.join(', ')}, so they are left out`
                  : undefined
            }
            warn={(k === 'PAPER' && values[k] === '0') || (k === 'SYMBOLS' && noId.length > 0)}
          >
            {values[k] && <CopyButton text={values[k]} label={`Copy ${k}`} />}
          </Line>
        ))}
      </Step>
      <Step
        title="4. Deploy and schedule"
        hint="Weekdays, 09:10 to 15:35. Sign in to Dhan Cloud each trading day before it starts: the access token lasts 24 hours."
      />
    </>
  )
}

export function Step({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <section className="space-y-2 px-4 py-3">
      <div>
        <h3 className="font-medium">{title}</h3>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  )
}

function Line({
  label,
  sub,
  warn,
  children,
}: {
  label: ReactNode
  sub?: string
  warn?: boolean
  children?: ReactNode
}) {
  return (
    <div className="flex items-center gap-2 border-t border-border py-1.5 first:border-t-0">
      <div className="min-w-0 flex-1 text-xs">
        {label}
        {sub && <p className={cn('text-xs', warn ? 'text-warning' : 'text-muted-foreground')}>{sub}</p>}
      </div>
      {children}
    </div>
  )
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <Button
      size="xs"
      variant="outline"
      aria-label={label}
      className="min-w-20"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => {
            setDone(true)
            setTimeout(() => setDone(false), 1500)
          },
          () => toast.error('Copy failed - select the text instead'),
        )
      }
    >
      {done ? <CheckIcon /> : <CopyIcon />} {done ? 'Copied' : 'Copy'}
    </Button>
  )
}

function download(name: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/x-python' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
