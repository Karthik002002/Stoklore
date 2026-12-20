// /options?tab=datasets - option history downloaded on request for the backtester: the open dataset's
// end-of-day files, one per index per year (app/core/options_datasets.py), plus the exchange files the
// chain already caches. Click years to select them, then download or delete.
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Badge, Button, Panel, PanelBody, PanelHeader, PanelTitle, Spinner } from '@/design-system'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import OptionsSources from './OptionsSources'
import type { OptionDatasetFile } from '@/services/api'
import { deleteOptionDataset, downloadOptionDataset, getOptionDatasets } from '@/services/api'

const mb = (b: number | null | undefined) => (b == null ? '—' : `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0)} MB`)

export default function OptionsDatasets() {
  const qc = useQueryClient()
  const ds = useQuery({
    queryKey: ['options', 'datasets'],
    queryFn: getOptionDatasets,
    refetchInterval: (q) => (q.state.data?.job.running ? 2000 : false),
  })
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const key = (f: OptionDatasetFile) => `${f.underlying}:${f.year}`
  const refresh = () => qc.invalidateQueries({ queryKey: ['options', 'datasets'] })
  const act = useMutation({
    mutationFn: async (kind: 'download' | 'delete') => {
      const files = (ds.data?.files ?? []).filter((f) => picked.has(key(f)))
      if (kind === 'delete') {
        for (const f of files.filter((f) => f.installed)) await deleteOptionDataset(f.underlying, f.year)
      } else {
        for (const u of ['NIFTY', 'BANKNIFTY'] as const) {
          const years = files.filter((f) => f.underlying === u).map((f) => f.year)
          // one job at a time on the server: the second underlying starts once the first is done
          if (years.length) {
            await downloadOptionDataset(u, years)
            while ((await getOptionDatasets()).job.running) await new Promise((r) => setTimeout(r, 1500))
          }
        }
      }
    },
    onSettled: () => {
      setPicked(new Set())
      refresh()
    },
  })

  if (ds.isPending) return <Spinner className="mt-3" />
  if (ds.error) return <p className="mt-3 text-sm text-down">{ds.error.message}</p>
  const d = ds.data
  const sel = d.files.filter((f) => picked.has(key(f)))
  const toFetch = sel.filter((f) => !f.installed || f.stale)
  const toDelete = sel.filter((f) => f.installed)
  const toggle = (f: OptionDatasetFile) =>
    setPicked((p) => {
      const n = new Set(p)
      if (n.has(key(f))) n.delete(key(f))
      else n.add(key(f))
      return n
    })
  const disk = d.files.reduce((s, f) => s + (f.installed_size ?? 0), 0)

  return (
    <div className="mt-3 space-y-3">
      <Panel>
        <PanelHeader>
          <PanelTitle hint={`end of day · ${mb(disk)} on disk`}>
            <a href={d.page} target="_blank" rel="noreferrer" className="underline underline-offset-2">
              {d.repo}
            </a>
          </PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-3 text-xs">
          <p className="text-muted-foreground">
            Every contract's close, settle price, volume and OI per day, built from the exchange's F&amp;O
            files. Nifty from 2001, Bank Nifty from 2005 (no open Fin Nifty history exists). No lot sizes or
            spot: the backtester takes the lot size as an input and the index level from put-call parity.{' '}
            <Badge variant="outline">{d.licence}</Badge>
          </p>
          {!d.reachable && (
            <p className="text-down">Hugging Face can't be reached - showing installed files only.</p>
          )}
          {(['NIFTY', 'BANKNIFTY'] as const).map((u) => {
            const files = d.files.filter((f) => f.underlying === u)
            const cov = d.coverage[u]
            return (
              <div key={u} className="space-y-1.5">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-medium">{u === 'NIFTY' ? 'Nifty' : 'Bank Nifty'}</span>
                  <span className="text-muted-foreground">
                    {cov
                      ? `installed: ${formatDate(cov.first)} – ${formatDate(cov.last)}`
                      : 'nothing installed'}
                  </span>
                  <button
                    type="button"
                    className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
                    onClick={() =>
                      setPicked(
                        (p) => new Set([...p, ...files.filter((f) => !f.installed || f.stale).map(key)]),
                      )
                    }
                  >
                    select missing
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {files.map((f) => (
                    <button
                      key={f.year}
                      type="button"
                      title={`${f.year}: ${mb(f.size)}${f.installed ? ' · installed' : ''}${f.stale ? ' · newer upstream' : ''}`}
                      onClick={() => toggle(f)}
                      className={cn(
                        'rounded-md border px-1.5 py-0.5 tabular',
                        f.installed
                          ? 'border-primary/40 bg-primary/10 text-foreground'
                          : 'border-border text-muted-foreground',
                        f.stale && 'border-amber-500/60',
                        picked.has(key(f)) && 'ring-2 ring-primary',
                      )}
                    >
                      {f.year}
                      {f.stale && <span className="ml-0.5 text-amber-600">↻</span>}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              size="xs"
              disabled={!toFetch.length || act.isPending || d.job.running}
              onClick={() => act.mutate('download')}
            >
              Download{' '}
              {toFetch.length
                ? `${toFetch.length} (${mb(toFetch.reduce((s, f) => s + (f.size ?? 0), 0))})`
                : ''}
            </Button>
            <Button
              size="xs"
              variant="outline"
              disabled={!toDelete.length || act.isPending || d.job.running}
              onClick={() => {
                if (
                  confirm(
                    `Delete ${toDelete.length} installed file(s), ${mb(toDelete.reduce((s, f) => s + (f.installed_size ?? 0), 0))}?`,
                  )
                )
                  act.mutate('delete')
              }}
            >
              Delete {toDelete.length || ''}
            </Button>
            {picked.size > 0 && (
              <Button size="xs" variant="ghost" onClick={() => setPicked(new Set())}>
                Clear
              </Button>
            )}
            {d.job.running && (
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Spinner className="size-3" /> {d.job.current} ({d.job.done}/{d.job.total})
              </span>
            )}
            {d.job.error && <span className="text-down">Last download failed: {d.job.error}</span>}
          </div>
        </PanelBody>
      </Panel>
      <Panel>
        <PanelHeader>
          <PanelTitle hint="refreshed each evening">Exchange end-of-day files</PanelTitle>
        </PanelHeader>
        <PanelBody className="text-xs text-muted-foreground">
          {d.bhavcopy.days
            ? `${d.bhavcopy.days} days cached, ${formatDate(d.bhavcopy.first!)} – ${formatDate(d.bhavcopy.last!)}. All three indices, with spot and lot sizes; the backtester can run on these too.`
            : 'Not downloaded yet - opening the chain fetches the last six weeks.'}
        </PanelBody>
      </Panel>
      <OptionsSources />
    </div>
  )
}
