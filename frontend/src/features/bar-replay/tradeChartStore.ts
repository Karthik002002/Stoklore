// What the slim charts (TradingChart) show, kept apart from Bar Replay's own state so experimenting
// in one never moves the other. Position charts follow a template - the one pinned here, else the one
// last applied in Bar Replay, else Bar Replay's current indicators - with per-indicator switches and
// "On chart" switches on top. Run charts follow the same template; trade charts have only the switches.
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { ChartLayer, ChartTemplate } from './chartTemplates'
import { styleOf, useChartTemplates } from './chartTemplates'
import type { IndicatorConfig } from './store'
import { useBarReplayStore } from './store'

export type ChartMode = 'run' | 'trade' | 'position'
/** Charts that draw a template's indicators (one template, shared by both). */
export const templated = (mode: ChartMode) => mode !== 'trade'

/** Which switches each kind of chart offers, in menu order. */
export const MODE_LAYERS: Record<ChartMode, ChartLayer[]> = {
  run: ['arrows', 'path', 'card', 'volume'],
  trade: ['arrows', 'path', 'levels', 'volume'],
  position: ['arrows', 'levels', 'controls', 'volume'],
}
export const LAYER_LABELS: Record<ChartLayer, string> = {
  arrows: 'Trade arrows',
  path: 'Entry → exit line',
  levels: 'Entry, stop & target lines',
  controls: 'Order controls (drag, BE, ✕)',
  volume: 'Volume',
  card: 'Trade card on hover',
}

type State = {
  /** The template position charts follow; null = Bar Replay's active template, or its indicators. */
  templateId: string | null
  /** Position charts' indicators once loaded from a template; `hidden` is the switch. */
  indicators: (IndicatorConfig & { hidden?: boolean })[] | null
  layers: Record<ChartMode, Partial<Record<ChartLayer, boolean>>>
  setTemplate: (t: ChartTemplate) => void
  toggleIndicator: (key: string) => void
  toggleLayer: (mode: ChartMode, layer: ChartLayer) => void
}

export const useTradeChartStore = create<State>()(
  persist(
    (set, get) => ({
      templateId: null,
      indicators: null,
      layers: { run: {}, trade: {}, position: {} },
      setTemplate: (t) =>
        set((s) => ({
          templateId: t.id,
          indicators: t.indicators.map((i) => ({ ...i, key: crypto.randomUUID() })),
          layers: { ...s.layers, position: { ...t.layers } },
        })),
      toggleIndicator: (key) => {
        // first switch flipped with no template loaded: take a copy of what's showing, then flip
        const list = get().indicators ?? currentIndicators()
        set({ indicators: list.map((i) => (i.key === key ? { ...i, hidden: !i.hidden } : i)) })
      },
      toggleLayer: (mode, layer) =>
        set((s) => ({
          layers: { ...s.layers, [mode]: { ...s.layers[mode], [layer]: !(s.layers[mode][layer] ?? true) } },
        })),
    }),
    { name: 'tradeChart', version: 1 },
  ),
)

/** The position charts' indicator list as it stands, through the fallback chain. */
function currentIndicators(): (IndicatorConfig & { hidden?: boolean })[] {
  const { indicators, templateId } = useTradeChartStore.getState()
  if (indicators) return indicators
  const { templates, activeId } = useChartTemplates.getState()
  const t = templates.find((x) => x.id === (templateId ?? activeId))
  return t ? t.indicators : useBarReplayStore.getState().indicators
}

const fingerprint = (xs: IndicatorConfig[]) => JSON.stringify(xs.map(({ key: _k, ...rest }) => rest))

/** Everything a slim chart needs to draw itself and its ▦ menu. */
export function useTradeChartView(mode: ChartMode) {
  const st = useTradeChartStore()
  const replayIndicators = useBarReplayStore((s) => s.indicators)
  const { templates, activeId, upsert } = useChartTemplates()
  const template = templates.find((t) => t.id === (st.templateId ?? activeId)) ?? null
  const all = templated(mode) ? (st.indicators ?? template?.indicators ?? replayIndicators) : []
  const source = st.indicators || template ? 'template' : 'replay'
  const on = (layer: ChartLayer) => st.layers[mode][layer] ?? true
  const shown = all.filter((i) => !('hidden' in i && i.hidden))
  const layersNow = Object.fromEntries(MODE_LAYERS.position.map((l) => [l, st.layers.position[l] ?? true]))
  const dirty =
    templated(mode) &&
    !!template &&
    (fingerprint(shown) !== fingerprint(template.indicators) ||
      (mode === 'position' &&
        MODE_LAYERS.position.some((l) => (template.layers?.[l] ?? true) !== layersNow[l])))
  return {
    templates,
    template,
    /** Where the list came from when no template is in play - the menu says "from Bar Replay". */
    source,
    indicators: all,
    shown,
    on,
    dirty,
    pick: st.setTemplate,
    toggleIndicator: st.toggleIndicator,
    toggleLayer: (l: ChartLayer) => st.toggleLayer(mode, l),
    /** Write what's showing (indicators that are on, the switches) back into the template. */
    save: () => template && upsert({ ...template, indicators: shown, layers: layersNow }),
    saveAs: (name: string) => {
      const t: ChartTemplate = {
        id: crypto.randomUUID(),
        name,
        indicators: shown,
        style: template?.style ?? styleOf(useBarReplayStore.getState().settings),
        layers: layersNow,
      }
      upsert(t)
      st.setTemplate(t)
    },
  }
}
