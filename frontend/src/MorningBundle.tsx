// The morning Dhan Cloud bundle (app/services/playground_bundle.py): each playground script set up
// for one gets today's stocks and its files, packages and variables ready to paste into Dhan Cloud.
// `MorningBundleWelcome` opens it once per bundle when Stoklore opens; the playground's setup lives
// in `BundleSetup`, inside its "Use in Dhan Cloud" sheet.
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { RefreshCwIcon, TriangleAlertIcon } from 'lucide-react'
import { toast } from 'sonner'
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsIndicator,
  TabsList,
  TabsTab,
} from '@/design-system'
import { cn } from '@/lib/utils'
import {
  getAutopilots,
  getPlaygroundBundleSetup,
  getScans,
  getTodaysBundles,
  getWatchlistNames,
  makePlaygroundBundle,
  savePlaygroundBundleSetup,
} from '@/services/api'
import type { PlaygroundBundle, PlaygroundBundleSetup } from '@/services/api'
import { DhanSteps, Step } from './DhanSteps'

const SEEN = 'playground.bundlesSeen'
const seenKey = (b: PlaygroundBundle) => `${b.script}@${b.made}`
const readSeen = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export function useTodaysBundles() {
  return useQuery({ queryKey: ['playgroundBundles'], queryFn: getTodaysBundles, refetchInterval: 5 * 60_000 })
}

/** Opens by itself for any bundle made since it was last closed. */
export function MorningBundleWelcome() {
  const { data = [] } = useTodaysBundles()
  const made = data.filter((b) => b.made)
  const fresh = made.filter((b) => !readSeen().includes(seenKey(b)))
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (fresh.length) setOpen(true)
  }, [fresh.length])
  const close = (v: boolean) => {
    setOpen(v)
    // remember only today's, so the list never grows
    if (!v) localStorage.setItem(SEEN, JSON.stringify(made.map(seenKey)))
  }
  return <MorningBundleDialog bundles={made} open={open} onOpenChange={close} />
}

export function MorningBundleDialog({
  bundles,
  open,
  onOpenChange,
}: {
  bundles: PlaygroundBundle[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [at, setAt] = useState<string | null>(null)
  const shown = bundles.find((b) => b.script === at) ?? bundles[0]
  if (!shown) return null
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] w-[min(720px,95vw)] !max-w-[95vw] flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle className="pr-10">Today's Dhan Cloud bundle</DialogTitle>
          <p className="text-xs text-muted-foreground">
            Paste these into Dhan Cloud before 09:10. Stoklore never sends anything to Dhan.
          </p>
        </DialogHeader>
        {bundles.length > 1 && (
          <Tabs value={shown.script} onValueChange={(v) => setAt(v as string)} className="shrink-0 px-4">
            <TabsList variant="line">
              {bundles.map((b) => (
                <TabsTab key={b.script} value={b.script}>
                  {b.script}
                  {b.error && <TriangleAlertIcon className="ml-1 size-3.5 text-warning" />}
                </TabsTab>
              ))}
              <TabsIndicator />
            </TabsList>
          </Tabs>
        )}
        <DialogBody className="min-h-0 flex-1 divide-y divide-border overflow-y-auto p-0 text-sm">
          <Bundle key={shown.script} b={shown} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

function Bundle({ b }: { b: PlaygroundBundle }) {
  const qc = useQueryClient()
  const again = useMutation({
    mutationFn: () => makePlaygroundBundle(b.script),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['playgroundBundles'] }),
    onError: (e) => toast.error(e.message),
  })
  const c = b.changes
  const symbols = b.symbols ?? []
  return (
    <>
      <Step
        title={b.script}
        hint={[b.source, b.made && `made ${b.made.slice(11, 16)}`].filter(Boolean).join(' · ')}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button size="xs" variant="outline" disabled={again.isPending} onClick={() => again.mutate()}>
            <RefreshCwIcon className={cn(again.isPending && 'animate-spin')} /> Make again
          </Button>
          <Button size="xs" variant="ghost" render={<Link to="/engine" search={{ tab: 'playground' }} />}>
            Open in the playground
          </Button>
        </div>
        {b.error && <p className="text-xs text-destructive">It couldn't be made: {b.error}</p>}
        {b.note && <p className="text-xs text-warning">{b.note}</p>}
        {!b.error && (
          <p className="text-xs">
            <span className="text-muted-foreground">{symbols.length} stocks: </span>
            {symbols.join(', ') || 'none'}
          </p>
        )}
        {!b.error && (
          <p className="text-xs text-muted-foreground">
            {!c
              ? 'The first bundle: nothing to compare with.'
              : `Since ${c.since}: ` +
                ([
                  c.added.length && `in ${c.added.join(', ')}`,
                  c.removed.length && `out ${c.removed.join(', ')}`,
                  c.files.length && `changed ${c.files.join(', ')}`,
                  c.vars.length && `variables ${c.vars.join(', ')}`,
                  c.requirements && 'packages changed',
                ]
                  .filter(Boolean)
                  .join(' · ') || 'nothing changed')}
          </p>
        )}
      </Step>
      {!b.error && b.files && (
        <DhanSteps
          files={b.files}
          requirements={b.requirements ?? ''}
          values={b.vars ?? {}}
          noId={symbols.filter((s) => !b.ids?.[s])}
          tested={!!b.tested}
        />
      )}
    </>
  )
}

const SOURCE_LABEL: Record<PlaygroundBundleSetup['source'], string> = {
  autopilot: "An Autopilot's daily pick",
  watchlist: 'A watchlist',
  scan: 'A scan',
  symbols: 'The stocks picked here',
}

/** The playground's side: whether this script gets a morning bundle, from where, and when. */
export function BundleSetup({ script, symbols }: { script: string; symbols: string[] }) {
  const qc = useQueryClient()
  const { data: saved, isLoading } = useQuery({
    queryKey: ['playgroundBundleSetup', script],
    queryFn: () => getPlaygroundBundleSetup(script),
  })
  const [draft, setDraft] = useState<PlaygroundBundleSetup | null>(null)
  useEffect(() => setDraft(saved ?? null), [saved])
  const kind = draft?.source
  const { data: autopilots = [] } = useQuery({
    queryKey: ['autopilots'],
    queryFn: getAutopilots,
    enabled: kind === 'autopilot',
  })
  const { data: lists = [] } = useQuery({
    queryKey: ['watchlistNames'],
    queryFn: getWatchlistNames,
    enabled: kind === 'watchlist',
  })
  const { data: scans = [] } = useQuery({ queryKey: ['scans'], queryFn: getScans, enabled: kind === 'scan' })
  const save = useMutation({
    mutationFn: (s: PlaygroundBundleSetup | null) => savePlaygroundBundleSetup(script, s),
    onSuccess: (s) => {
      qc.setQueryData(['playgroundBundleSetup', script], s)
      toast.success(s ? `A bundle is made each trading day at ${s.at}` : 'Morning bundle off')
    },
    onError: (e) => toast.error(e.message),
  })
  const make = useMutation({
    mutationFn: () => makePlaygroundBundle(script),
    onSuccess: async (b) => {
      await qc.invalidateQueries({ queryKey: ['playgroundBundles'] })
      if (b.error) toast.error(b.error)
      else toast.success(`Today's bundle is ready: ${b.symbols?.length ?? 0} stocks`)
    },
    onError: (e) => toast.error(e.message),
  })
  const ready =
    !draft ||
    (kind === 'autopilot' && draft.autopilot_id != null) ||
    (kind === 'watchlist' && !!draft.watchlists?.length) ||
    (kind === 'scan' && draft.scan_id != null) ||
    (kind === 'symbols' && !!draft.symbols?.length)
  if (isLoading) return null
  return (
    <Step
      title="Every morning"
      hint="Stoklore can make this bundle each trading day with that day's stocks and show it when you open it. You still paste it in yourself."
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Select
          value={kind ?? 'off'}
          onValueChange={(v) =>
            setDraft(
              v === 'off'
                ? null
                : {
                    at: draft?.at ?? '08:50',
                    source: v as PlaygroundBundleSetup['source'],
                    ...(v === 'symbols' ? { symbols } : {}),
                  },
            )
          }
        >
          <SelectTrigger size="sm" className="h-7 min-w-48 text-xs">
            <SelectValue>
              {(v: string) => (v === 'off' ? 'Off' : SOURCE_LABEL[v as keyof typeof SOURCE_LABEL])}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="off">Off</SelectItem>
            {Object.entries(SOURCE_LABEL).map(([k, l]) => (
              <SelectItem key={k} value={k}>
                {l}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {kind === 'autopilot' && (
          <Pick
            value={draft?.autopilot_id == null ? '' : String(draft.autopilot_id)}
            options={autopilots.map((a) => [String(a.id), a.config.name || `#${a.id}`])}
            empty="No Autopilots yet"
            onChange={(v) => setDraft({ ...draft!, autopilot_id: Number(v) })}
          />
        )}
        {kind === 'watchlist' && (
          <Pick
            value={draft?.watchlists?.[0] ?? ''}
            options={lists.map((n) => [n, n])}
            empty="No watchlists yet"
            onChange={(v) => setDraft({ ...draft!, watchlists: [v] })}
          />
        )}
        {kind === 'scan' && (
          <Pick
            value={draft?.scan_id == null ? '' : String(draft.scan_id)}
            options={scans.map((s) => [String(s.id), s.name])}
            empty="No scans yet"
            onChange={(v) => setDraft({ ...draft!, scan_id: Number(v) })}
          />
        )}
        {draft && (
          <label className="flex items-center gap-1.5">
            <span className="text-muted-foreground">at</span>
            <Input
              type="time"
              className="h-7 w-24 text-xs"
              value={draft.at}
              onChange={(e) => e.target.value && setDraft({ ...draft, at: e.target.value })}
            />
          </label>
        )}
      </div>
      {kind === 'symbols' && (
        <p className="text-xs text-muted-foreground">
          {draft?.symbols?.join(', ') || 'Pick stocks above first'}
          {symbols.join() !== draft?.symbols?.join() && symbols.length > 0 && (
            <>
              {' '}
              <button
                className="text-accent hover:underline"
                onClick={() => setDraft({ ...draft!, symbols })}
              >
                Use the {symbols.length} picked now
              </button>
            </>
          )}
        </p>
      )}
      {kind === 'autopilot' && (
        <p className="text-xs text-muted-foreground">
          Set the time after the Autopilot's pick. If it hasn't picked by then, the bundle waits for it until
          10:00.
        </p>
      )}
      <div className="flex gap-2">
        <Button
          size="xs"
          disabled={!ready || save.isPending || JSON.stringify(draft) === JSON.stringify(saved ?? null)}
          onClick={() => save.mutate(draft)}
        >
          Save
        </Button>
        {saved && (
          <Button size="xs" variant="outline" disabled={make.isPending} onClick={() => make.mutate()}>
            Make today's now
          </Button>
        )}
      </div>
    </Step>
  )
}

function Pick({
  value,
  options,
  empty,
  onChange,
}: {
  value: string
  options: string[][]
  empty: string
  onChange: (v: string) => void
}) {
  if (!options.length) return <span className="text-muted-foreground">{empty}</span>
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v as string)}>
      <SelectTrigger size="sm" className="h-7 min-w-40 text-xs">
        <SelectValue>{(v: string) => options.find((o) => o[0] === v)?.[1] ?? 'Pick one'}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
