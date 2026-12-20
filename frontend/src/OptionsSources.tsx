// "My sources" on /options?tab=datasets - any dataset added by URL (Hugging Face, Zenodo, GitHub or a
// direct .parquet/.csv link): resolve -> pick files -> preview + map columns -> download and convert
// (app/core/options_sources.py). Each source can be renamed, re-mapped, checked for upstream updates,
// disabled, exported as a JSON definition (and imported back), or deleted.
import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Badge, Button, Panel, PanelBody, PanelHeader, PanelTitle, Spinner } from '@/design-system'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import type {
  CustomSource,
  OptionUnderlying,
  ResolvedSource,
  SourceDefinition,
  SourceFile,
  SourceMapping,
  SourceMappingField,
  SourcePreview,
} from '@/services/api'
import {
  checkSource,
  createSource,
  deleteSource,
  getSources,
  patchSource,
  previewSource,
  resolveSource,
  syncSource,
} from '@/services/api'

const mb = (b: number | null | undefined) => (b == null ? '—' : `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0)} MB`)
const input = 'h-7 rounded-md border border-input bg-background px-1.5 text-xs'

const FIELDS: { k: SourceMappingField; label: string; required?: boolean }[] = [
  { k: 'date', label: 'Date / timestamp', required: true },
  { k: 'expiry', label: 'Expiry', required: true },
  { k: 'strike', label: 'Strike', required: true },
  { k: 'option_type', label: 'CE / PE', required: true },
  { k: 'close', label: 'Close', required: true },
  { k: 'settle', label: 'Settle price' },
  { k: 'volume', label: 'Volume' },
  { k: 'oi', label: 'Open interest' },
  { k: 'underlying', label: 'Underlying' },
  { k: 'spot', label: 'Spot' },
  { k: 'granularity', label: 'Granularity' },
]

export const useSources = () =>
  useQuery({
    queryKey: ['options', 'sources'],
    queryFn: getSources,
    refetchInterval: (q) => (q.state.data?.some((s) => s.job?.running) ? 2000 : false),
  })

export default function OptionsSources() {
  const qc = useQueryClient()
  const sources = useSources()
  const [adding, setAdding] = useState(false)
  const importRef = useRef<HTMLInputElement>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['options', 'sources'] })
  const importDef = useMutation({
    mutationFn: async (file: File) => {
      const d = JSON.parse(await file.text()) as SourceDefinition
      if (!d.url || !Array.isArray(d.files) || !d.mapping) throw new Error('Not a source definition')
      return createSource(d)
    },
    onSettled: refresh,
  })
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle hint="any Hugging Face, Zenodo or GitHub dataset, or a direct .parquet / .csv link">
          My sources
        </PanelTitle>
        <div className="ml-auto flex gap-1">
          <Button size="xs" variant="outline" onClick={() => importRef.current?.click()}>
            Import
          </Button>
          <Button size="xs" onClick={() => setAdding((a) => !a)}>
            {adding ? 'Cancel' : 'Add from URL'}
          </Button>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) importDef.mutate(f)
              e.target.value = ''
            }}
          />
        </div>
      </PanelHeader>
      <PanelBody className="space-y-3 text-xs">
        {importDef.error && <p className="text-down">{importDef.error.message}</p>}
        {adding && (
          <AddSource
            onDone={() => {
              setAdding(false)
              refresh()
            }}
          />
        )}
        {sources.isPending ? (
          <Spinner />
        ) : sources.error ? (
          <p className="text-down">{sources.error.message}</p>
        ) : !sources.data.length && !adding ? (
          <p className="text-muted-foreground">
            None yet. Paste a dataset link: its files are listed, you pick some, check the columns on a
            preview, and they're downloaded and converted for the backtester.
          </p>
        ) : (
          sources.data.map((s) => <SourceRow key={s.id} s={s} refresh={refresh} />)
        )}
      </PanelBody>
    </Panel>
  )
}

function AddSource({ onDone }: { onDone: () => void }) {
  const [url, setUrl] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')
  const [name, setName] = useState('')
  const [mapping, setMapping] = useState<SourceMapping>({})
  const [underlying, setUnderlying] = useState<OptionUnderlying>('NIFTY')
  const resolve = useMutation({
    mutationFn: () => resolveSource(url),
    onSuccess: (r) => {
      setName(r.name)
      setPicked(new Set())
      preview.reset()
    },
  })
  const preview = useMutation({
    mutationFn: (f: SourceFile) => previewSource(f),
    onSuccess: (p) => setMapping(p.mapping),
  })
  const create = useMutation({
    mutationFn: (r: ResolvedSource) =>
      createSource({
        name,
        url,
        kind: r.kind,
        licence: r.licence,
        version: r.version,
        files: r.files.filter((f) => picked.has(f.path)),
        mapping,
        underlying: mapping.underlying ? null : underlying,
      }),
    onSuccess: onDone,
  })
  const r = resolve.data
  const shown = useMemo(() => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
    return (r?.files ?? []).filter((f) => words.every((w) => f.path.toLowerCase().includes(w)))
  }, [r, filter])
  const sel = (r?.files ?? []).filter((f) => picked.has(f.path))
  const missing = FIELDS.filter((f) => f.required && !mapping[f.k])

  return (
    <div className="space-y-2 rounded-md border border-border p-2">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (url.trim()) resolve.mutate()
        }}
      >
        <input
          className={cn(input, 'min-w-0 flex-1')}
          placeholder="https://huggingface.co/datasets/owner/name  ·  zenodo.org/records/…  ·  github.com/…  ·  …/file.parquet"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <Button size="xs" type="submit" disabled={!url.trim() || resolve.isPending}>
          {resolve.isPending ? <Spinner className="size-3" /> : 'List files'}
        </Button>
      </form>
      {resolve.error && <p className="text-down">{resolve.error.message}</p>}
      {r && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{r.name}</span>
            <Licence licence={r.licence} />
            {r.gated && <Badge variant="outline">gated: request access on the page first</Badge>}
            <span className="text-muted-foreground">
              {r.files.length} data file{r.files.length === 1 ? '' : 's'}
              {r.skipped
                ? ` · ${r.skipped} other files hidden (only .parquet / .csv / .csv.gz; no zip yet)`
                : ''}
            </span>
          </div>
          {r.files.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className={cn(input, 'w-56')}
                  placeholder="filter, e.g. NIFTY 2024"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => setPicked((p) => new Set([...p, ...shown.map((f) => f.path)]))}
                >
                  Select {shown.length} shown
                </Button>
                <Button size="xs" variant="ghost" onClick={() => setPicked(new Set())}>
                  Clear
                </Button>
                <span className="text-muted-foreground">
                  {sel.length} selected · {mb(sel.reduce((s, f) => s + (f.size ?? 0), 0))}
                </span>
              </div>
              <div className="max-h-48 overflow-auto rounded-md border border-border">
                {shown.slice(0, 500).map((f) => (
                  <label key={f.path} className="flex items-center gap-2 px-2 py-0.5 hover:bg-muted/50">
                    <input
                      type="checkbox"
                      checked={picked.has(f.path)}
                      onChange={() =>
                        setPicked((p) => {
                          const n = new Set(p)
                          if (n.has(f.path)) n.delete(f.path)
                          else n.add(f.path)
                          return n
                        })
                      }
                    />
                    <span className="min-w-0 flex-1 truncate font-mono text-2xs">{f.path}</span>
                    <span className="tabular text-muted-foreground">{mb(f.size)}</span>
                  </label>
                ))}
                {shown.length > 500 && (
                  <p className="px-2 py-1 text-muted-foreground">
                    {shown.length - 500} more - narrow the filter
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="xs"
                  variant="outline"
                  disabled={!sel.length || preview.isPending}
                  onClick={() => preview.mutate(sel[0])}
                >
                  {preview.isPending ? <Spinner className="size-3" /> : 'Preview'}
                </Button>
                <span className="text-muted-foreground">
                  {sel.length ? `reads the first selected file: ${sel[0].path}` : 'select files first'}
                </span>
              </div>
            </>
          )}
          {preview.error && <p className="text-down">{preview.error.message}</p>}
          {preview.data && (
            <>
              <PreviewTable p={preview.data} />
              <MappingForm
                columns={preview.data.columns}
                mapping={mapping}
                setMapping={setMapping}
                underlying={underlying}
                setUnderlying={setUnderlying}
              />
              <div className="flex flex-wrap items-center gap-2">
                <input className={cn(input, 'w-56')} value={name} onChange={(e) => setName(e.target.value)} />
                <Button
                  size="xs"
                  disabled={!sel.length || missing.length > 0 || create.isPending}
                  onClick={() => create.mutate(r)}
                >
                  Add and download {sel.length} file{sel.length === 1 ? '' : 's'}
                </Button>
                {missing.length > 0 && (
                  <span className="text-down">
                    map {missing.map((f) => f.label.toLowerCase()).join(', ')}
                  </span>
                )}
                {create.error && <span className="text-down">{create.error.message}</span>}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

function Licence({ licence }: { licence: string | null }) {
  const nc = licence?.toLowerCase().includes('nc')
  return licence ? (
    <Badge variant="outline" title={nc ? 'non-commercial use only' : undefined}>
      {licence}
      {nc ? ' · non-commercial' : ''}
    </Badge>
  ) : (
    <Badge variant="outline" className="border-amber-500/60 text-amber-600">
      licence unknown
    </Badge>
  )
}

function PreviewTable({ p }: { p: SourcePreview }) {
  return (
    <div className="max-h-56 overflow-auto rounded-md border border-border">
      <table className="text-2xs tabular">
        <thead className="sticky top-0 bg-background text-muted-foreground">
          <tr>
            {p.columns.map((c, i) => (
              <th key={c} className="px-1.5 py-1 text-left font-medium whitespace-nowrap" title={p.types[i]}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {p.rows.map((row, i) => (
            <tr key={i} className="border-t border-border">
              {row.map((v, j) => (
                <td key={j} className="px-1.5 py-0.5 whitespace-nowrap">
                  {v ?? <span className="text-muted-foreground">null</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function MappingForm({
  columns,
  mapping,
  setMapping,
  underlying,
  setUnderlying,
}: {
  columns: string[]
  mapping: SourceMapping
  setMapping: (m: SourceMapping) => void
  underlying: OptionUnderlying
  setUnderlying: (u: OptionUnderlying) => void
}) {
  return (
    <div className="space-y-1">
      <p className="text-2xs text-muted-foreground">
        Columns, guessed from the header names - fix any that are wrong. Minute data is rolled up to one row
        per contract per day; rows with no date, expiry, strike or type, or a price of 0, are dropped and
        counted.
      </p>
      <div className="flex flex-wrap gap-2">
        {FIELDS.map((f) => (
          <label key={f.k} className="flex flex-col gap-0.5 text-2xs text-muted-foreground">
            <span>
              {f.label}
              {f.required && <span className="text-down"> *</span>}
            </span>
            <select
              className={input}
              value={mapping[f.k] ?? ''}
              onChange={(e) => setMapping({ ...mapping, [f.k]: e.target.value || null })}
            >
              <option value="">—</option>
              {columns.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        ))}
        {!mapping.underlying && (
          <label className="flex flex-col gap-0.5 text-2xs text-muted-foreground">
            Every row is
            <select
              className={input}
              value={underlying}
              onChange={(e) => setUnderlying(e.target.value as OptionUnderlying)}
            >
              <option value="NIFTY">Nifty</option>
              <option value="BANKNIFTY">Bank Nifty</option>
              <option value="FINNIFTY">Fin Nifty</option>
            </select>
          </label>
        )}
      </div>
    </div>
  )
}

function SourceRow({ s, refresh }: { s: CustomSource; refresh: () => void }) {
  const [editing, setEditing] = useState(false)
  const [mapping, setMapping] = useState<SourceMapping>(s.mapping)
  const [underlying, setUnderlying] = useState<OptionUnderlying>(s.underlying ?? 'NIFTY')
  const act = useMutation({
    mutationFn: async (kind: 'check' | 'sync' | 'toggle' | 'delete' | 'rename' | 'mapping') => {
      if (kind === 'check') return checkSource(s.id)
      if (kind === 'sync') return syncSource(s.id)
      if (kind === 'toggle') return patchSource(s.id, { enabled: !s.enabled })
      if (kind === 'delete') return deleteSource(s.id)
      if (kind === 'mapping')
        return patchSource(s.id, { mapping, underlying: mapping.underlying ? null : underlying })
      const name = prompt('Name', s.name)?.trim()
      if (name) return patchSource(s.id, { name })
    },
    onSuccess: (_, kind) => kind === 'mapping' && setEditing(false),
    onSettled: refresh,
  })
  const preview = useMutation({ mutationFn: () => previewSource(s.files[0]) })
  const report = s.report ?? []
  const kept = report.reduce((n, r) => n + (r.kept ?? 0), 0)
  const dropped = report.reduce((n, r) => n + (r.dropped ?? 0), 0)
  const errors = report.filter((r) => r.error)
  const cov = Object.entries(s.coverage ?? {})
  const busy = act.isPending || !!s.job?.running

  const exportDef = () => {
    const d: SourceDefinition = {
      name: s.name,
      url: s.url,
      kind: s.kind,
      licence: s.licence,
      version: s.version,
      files: s.files,
      mapping: s.mapping,
      underlying: s.underlying,
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }))
    a.download = `${s.name.replace(/[^\w.-]+/g, '_')}.source.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className={cn('space-y-1 rounded-md border border-border p-2', !s.enabled && 'opacity-60')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{s.name}</span>
        {s.kind && <Badge variant="outline">{s.kind}</Badge>}
        <Licence licence={s.licence} />
        {!s.enabled && <Badge variant="outline">disabled</Badge>}
        <a
          href={s.url}
          target="_blank"
          rel="noreferrer"
          className="min-w-0 max-w-[24rem] truncate text-muted-foreground underline underline-offset-2"
        >
          {s.url}
        </a>
      </div>
      <div className="flex flex-wrap gap-x-3 text-muted-foreground">
        <span>
          {s.files.length} file{s.files.length === 1 ? '' : 's'} · {mb(s.disk)} on disk
        </span>
        {cov.map(([u, c]) => (
          <span key={u}>
            {u}: {formatDate(c.first)} – {formatDate(c.last)} ({c.days} days)
          </span>
        ))}
        {s.synced && (
          <span>
            {kept.toLocaleString()} contract-days
            {dropped ? `, ${dropped.toLocaleString()} bad rows dropped` : ''} · synced{' '}
            {formatDate(s.synced.slice(0, 10))}
          </span>
        )}
        {s.update && (
          <span className={s.update.changed.length || s.update.new_version ? 'text-amber-600' : ''}>
            {s.update.changed.length
              ? `${s.update.changed.length} file(s) changed upstream - Sync to fetch them`
              : s.update.new_version
                ? 'new upstream version (same files)'
                : 'up to date'}
            {s.update.gone.length ? ` · ${s.update.gone.length} gone upstream` : ''}
          </span>
        )}
      </div>
      {s.job?.running && (
        <p className="flex items-center gap-1.5 text-muted-foreground">
          <Spinner className="size-3" /> {s.job.current} ({s.job.done}/{s.job.total})
        </p>
      )}
      {s.job?.error && <p className="text-down">Failed: {s.job.error}</p>}
      {errors.length > 0 && (
        <p className="text-down">
          {errors.length} file(s) couldn't be converted - {errors[0].path}: {errors[0].error}
        </p>
      )}
      {act.error && <p className="text-down">{act.error.message}</p>}
      <div className="flex flex-wrap gap-1">
        <Button size="xs" variant="outline" disabled={busy} onClick={() => act.mutate('check')}>
          Check for updates
        </Button>
        <Button size="xs" variant="outline" disabled={busy} onClick={() => act.mutate('sync')}>
          Sync
        </Button>
        <Button
          size="xs"
          variant="outline"
          disabled={busy}
          onClick={() => {
            setEditing((e) => !e)
            if (!preview.data) preview.mutate()
          }}
        >
          Edit mapping
        </Button>
        <Button size="xs" variant="outline" disabled={busy} onClick={() => act.mutate('rename')}>
          Rename
        </Button>
        <Button size="xs" variant="outline" disabled={busy} onClick={() => act.mutate('toggle')}>
          {s.enabled ? 'Disable' : 'Enable'}
        </Button>
        <Button size="xs" variant="outline" onClick={exportDef}>
          Export
        </Button>
        <Button
          size="xs"
          variant="ghost"
          className="text-down"
          disabled={busy}
          onClick={() => confirm(`Delete "${s.name}" and its ${mb(s.disk)} of data?`) && act.mutate('delete')}
        >
          Delete
        </Button>
      </div>
      {editing && (
        <div className="space-y-2 pt-1">
          {preview.isPending && <Spinner />}
          {preview.error && <p className="text-down">{preview.error.message}</p>}
          {preview.data && (
            <>
              <PreviewTable p={preview.data} />
              <MappingForm
                columns={preview.data.columns}
                mapping={mapping}
                setMapping={setMapping}
                underlying={underlying}
                setUnderlying={setUnderlying}
              />
              <Button size="xs" disabled={busy} onClick={() => act.mutate('mapping')}>
                Save and re-convert (no re-download)
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
