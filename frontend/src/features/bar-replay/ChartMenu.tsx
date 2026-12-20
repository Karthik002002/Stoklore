// The slim charts' one menu (▦): on position charts a template picker, the template's indicators with
// on/off switches and the "On chart" switches, plus save / save as / manage - shaped like Bar
// Replay's Templates menu, `*` and a Save button when the chart no longer matches its template. Run
// and trade charts get only the "On chart" switches.
import { Link } from '@tanstack/react-router'
import { CheckIcon, ChevronDownIcon, LayoutTemplateIcon, SaveIcon } from 'lucide-react'
import { Button, Popover, PopoverContent, PopoverTrigger, Switch } from '@/design-system'
import { INDICATOR_TYPES, indicatorLineColor } from '@/lib/indicators'
import { LAYER_LABELS, MODE_LAYERS, useTradeChartView, templated } from './tradeChartStore'
import type { ChartMode } from './tradeChartStore'

const Section = ({ children }: { children: React.ReactNode }) => (
  <p className="px-2 pt-2 pb-1 text-[10.5px] font-medium tracking-wider text-muted-foreground uppercase">
    {children}
  </p>
)

function Row({
  label,
  checked,
  onChange,
  swatch,
}: {
  label: React.ReactNode
  checked: boolean
  onChange: () => void
  swatch?: string
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
      {swatch && <i className="h-[3px] w-3 shrink-0 rounded-sm" style={{ background: swatch }} />}
      <span className="flex-1">{label}</span>
      <Switch size="sm" checked={checked} onCheckedChange={onChange} />
    </label>
  )
}

export default function ChartMenu({ mode }: { mode: ChartMode }) {
  const v = useTradeChartView(mode)
  const position = templated(mode)
  const saveNew = () => {
    const name = window.prompt('Template name')?.trim()
    if (name) v.saveAs(name)
  }
  return (
    <div className="flex items-center gap-1">
      <Popover>
        <PopoverTrigger render={<Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" />}>
          <LayoutTemplateIcon className="size-3.5" />
          {position ? (v.template?.name ?? 'Indicators') : 'Chart'}
          {v.dirty && <span className="text-muted-foreground">*</span>}
          <ChevronDownIcon className="size-3 opacity-50" />
        </PopoverTrigger>
        <PopoverContent align="end" className="max-h-[70vh] w-64 overflow-y-auto overscroll-contain p-1">
          {position && v.templates.length > 0 && (
            <>
              <Section>Template</Section>
              {v.templates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => v.pick(t)}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted"
                >
                  <span className="flex-1 truncate">{t.name}</span>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {t.indicators.length
                      ? t.indicators
                          .map(
                            (i) =>
                              `${INDICATOR_TYPES[i.type]?.label ?? i.type}${i.period ? ` ${i.period}` : ''}`,
                          )
                          .join(' · ')
                      : 'no indicators'}
                  </span>
                  {t.id === v.template?.id && <CheckIcon className="size-3.5 shrink-0" />}
                </button>
              ))}
            </>
          )}
          {position && (
            <>
              <Section>Indicators{v.source === 'replay' ? ' · from Bar Replay' : ''}</Section>
              {v.indicators.length === 0 && (
                <p className="px-2 py-1.5 text-xs text-muted-foreground">None in this template.</p>
              )}
              {v.indicators.map((i, n) => {
                const type = INDICATOR_TYPES[i.type]
                const lines = type?.lines ?? [{ key: null }]
                return (
                  <Row
                    key={i.key}
                    label={`${type?.label ?? i.type}${i.period ? ` ${i.period}` : ''}`}
                    swatch={indicatorLineColor(i, n, lines[0] as { key: string | null }, 0)}
                    checked={!('hidden' in i && i.hidden)}
                    onChange={() => v.toggleIndicator(i.key)}
                  />
                )
              })}
            </>
          )}
          <Section>On chart</Section>
          {MODE_LAYERS[mode].map((l) => (
            <Row key={l} label={LAYER_LABELS[l]} checked={v.on(l)} onChange={() => v.toggleLayer(l)} />
          ))}
          {position && (
            <>
              <div className="my-1 h-px bg-border" />
              <button
                type="button"
                onClick={saveNew}
                className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-muted"
              >
                Save current as new…
              </button>
              <Link
                to="/settings"
                search={{ tab: 'chart-templates' }}
                className="block rounded px-2 py-1.5 text-sm hover:bg-muted"
              >
                Manage templates…
              </Link>
            </>
          )}
        </PopoverContent>
      </Popover>
      {v.dirty && (
        <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" onClick={v.save}>
          <SaveIcon className="size-3.5" /> Save
        </Button>
      )}
    </div>
  )
}
