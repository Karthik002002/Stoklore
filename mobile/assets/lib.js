// Pure data + maths for the app: no DOM, no network. Loaded by index.html before app.js, and by
// mobile/check.mjs, which asserts on it in Node. Everything here is a global (classic script).

// ---- formatting ---------------------------------------------------------------------------------
const fmt = (v, d = 2) => v == null || Number.isNaN(+v) ? '—' : Number(v).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d })
const pctText = (v, d = 2) => v == null || Number.isNaN(+v) ? '—' : `${v >= 0 ? '+' : ''}${fmt(v, d)}%`
const pctClass = (v) => v == null || v === 0 ? 'mute' : v > 0 ? 'up' : 'down'
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** Rupees crore, short: 5,86,347 Cr -> "5.86L Cr", 8,112 Cr -> "8,112 Cr" (frontend/src/lib/sectors.ts). */
const croreShort = (v) => v == null ? '—' : Math.abs(v) >= 1e5 ? `${(v / 1e5).toFixed(2)}L Cr` : `${Math.round(v).toLocaleString('en-IN')} Cr`
const num = (v) => v == null || v === '' || Number.isNaN(+v) ? null : +v

// ---- colour -------------------------------------------------------------------------------------
const hexRgb = (hex) => {
  let h = String(hex || '').replace('#', '').trim()
  if (h.length === 3) h = [...h].map((c) => c + c).join('')
  const n = parseInt(h, 16)
  return /^[0-9a-f]{6}$/i.test(h) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [128, 128, 128]
}
const isHex = (v) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(v || '').trim())
const rgba = (hex, a) => `rgba(${hexRgb(hex).join(', ')}, ${a})`
/** Relative luminance 0..1 (WCAG). */
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** `fg` at alpha `a` laid over `bg`, as rgb. */
const blend = (fg, bg, a) => hexRgb(fg).map((c, i) => Math.round(c * a + hexRgb(bg)[i] * (1 - a)))

/** A day's % move as a fill: the theme's up colour for a gain, down for a loss, deeper the bigger the
 *  move, saturating at ±4% (frontend/src/lib/sectors.ts heatColor, with the colours made themeable).
 *  Returns { bg, fg }: the fill, and a text colour that stays readable on it. */
function heat(pct, t) {
  const flat = pct == null || Number.isNaN(pct) || pct === 0
  const a = flat ? 0.25 : 0.18 + 0.72 * Math.min(Math.abs(pct) / 4, 1)
  const col = flat ? t['muted-foreground'] : pct > 0 ? t.up : t.down
  const solid = blend(col, t.card, a)
  return { bg: `rgb(${solid.join(', ')})`, fg: luminance(solid) > 0.45 ? '#0b0b0b' : '#f5f5f5' }
}
/** The five breadth buckets (down >2% … up >2%) in the theme's colours. */
const bucketColors = (t) => [t.down, rgba(t.down, 0.55), rgba(t['muted-foreground'], 0.5), rgba(t.up, 0.55), t.up]
const BUCKET_LABELS = ['Down >2%', 'Down ≤2%', 'Unchanged', 'Up ≤2%', 'Up >2%']

// ---- themes: the web app's presets (frontend/src/design-system/tokens/themes.ts) + phone extras ----
const THEME_TOKENS = [
  ['background', 'Page'], ['card', 'Panel'], ['panel-head', 'Header / bars'], ['muted', 'Subtle fill'],
  ['foreground', 'Text'], ['muted-foreground', 'Muted text'], ['border', 'Hairline'], ['input', 'Control border'],
  ['accent', 'Accent'], ['up', 'Up / gain'], ['down', 'Down / loss'], ['warning', 'Warning'],
]
const THEMES = [
  { id: 'terminal-dark', label: 'Terminal Dark', mode: 'dark', colors: { background: '#0a0c0f', card: '#15181c', 'panel-head': '#101316', muted: '#1c1f24', foreground: '#d5d9de', 'muted-foreground': '#7d848d', border: '#23272c', input: '#30353b', accent: '#5b9cf5', up: '#2ebd85', down: '#ef5350', warning: '#e9b44c' } },
  { id: 'terminal-light', label: 'Terminal Light', mode: 'light', colors: { background: '#e9ebee', card: '#ffffff', 'panel-head': '#f7f8f9', muted: '#f0f1f3', foreground: '#262a30', 'muted-foreground': '#6b727c', border: '#dcdfe3', input: '#cdd1d6', accent: '#2f6fd6', up: '#0f9d6e', down: '#d8343f', warning: '#c98a12' } },
  { id: 'midnight', label: 'Midnight', mode: 'dark', colors: { background: '#060a12', card: '#0d1422', 'panel-head': '#0a101b', muted: '#131c2d', foreground: '#d6deeb', 'muted-foreground': '#7b8ba5', border: '#1c2638', input: '#2a3650', accent: '#7c8cff', up: '#3ddc97', down: '#ff5c7a', warning: '#ffc857' } },
  { id: 'amber', label: 'Amber Terminal', mode: 'dark', colors: { background: '#000000', card: '#0b0a08', 'panel-head': '#060504', muted: '#16130d', foreground: '#e8e2d0', 'muted-foreground': '#8a8068', border: '#262116', input: '#3a3222', accent: '#ffb000', up: '#4ade80', down: '#f87171', warning: '#ffb000' } },
  // black & white: gains bright, losses dim - direction still reads from the ▲▼ and the sign
  { id: 'mono-dark', label: 'Monochrome Black', mode: 'dark', colors: { background: '#000000', card: '#0a0a0a', 'panel-head': '#050505', muted: '#1a1a1a', foreground: '#f2f2f2', 'muted-foreground': '#8c8c8c', border: '#262626', input: '#3d3d3d', accent: '#ffffff', up: '#f5f5f5', down: '#6e6e6e', warning: '#bdbdbd' } },
  { id: 'mono-light', label: 'Monochrome White', mode: 'light', colors: { background: '#ffffff', card: '#ffffff', 'panel-head': '#f6f6f6', muted: '#efefef', foreground: '#0d0d0d', 'muted-foreground': '#6b6b6b', border: '#e3e3e3', input: '#c9c9c9', accent: '#000000', up: '#111111', down: '#a3a3a3', warning: '#555555' } },
  // blue up / orange down: tells gains from losses for red-green colour blindness
  { id: 'ocean', label: 'Ocean (colour-blind safe)', mode: 'dark', colors: { background: '#07121c', card: '#0c1b29', 'panel-head': '#091723', muted: '#122536', foreground: '#dbe7f0', 'muted-foreground': '#7f97ab', border: '#183044', input: '#24425c', accent: '#38bdf8', up: '#3b82f6', down: '#f97316', warning: '#facc15' } },
  { id: 'dusk', label: 'Dusk', mode: 'dark', colors: { background: '#141021', card: '#1d1730', 'panel-head': '#181328', muted: '#262040', foreground: '#e6dff7', 'muted-foreground': '#9488b3', border: '#2e2648', input: '#40365f', accent: '#c084fc', up: '#2dd4bf', down: '#fb7185', warning: '#fbbf24' } },
  { id: 'paper', label: 'Paper', mode: 'light', colors: { background: '#f4efe6', card: '#fbf8f2', 'panel-head': '#f0e9dc', muted: '#ebe3d4', foreground: '#2b2620', 'muted-foreground': '#7a6f60', border: '#e0d6c4', input: '#cfc3ae', accent: '#9a5b13', up: '#2f7d32', down: '#b3261e', warning: '#b7791f' } },
  { id: 'nord', label: 'Nordic', mode: 'dark', colors: { background: '#2e3440', card: '#3b4252', 'panel-head': '#353c4a', muted: '#434c5e', foreground: '#eceff4', 'muted-foreground': '#a3adbf', border: '#4c566a', input: '#5b667c', accent: '#88c0d0', up: '#a3be8c', down: '#e8808a', warning: '#ebcb8b' } },
  { id: 'forest', label: 'Forest', mode: 'dark', colors: { background: '#0d1410', card: '#141e18', 'panel-head': '#101812', muted: '#1c2a21', foreground: '#dde8df', 'muted-foreground': '#85998b', border: '#233329', input: '#32473a', accent: '#8fd694', up: '#4ade80', down: '#f2777a', warning: '#e6c364' } },
  { id: 'rose', label: 'Rosé', mode: 'dark', colors: { background: '#191724', card: '#1f1d2e', 'panel-head': '#1b1927', muted: '#2a273f', foreground: '#e0def4', 'muted-foreground': '#9a94b5', border: '#312e48', input: '#45405f', accent: '#ebbcba', up: '#7cc5b0', down: '#eb6f92', warning: '#f6c177' } },
  { id: 'ember', label: 'Ember', mode: 'dark', colors: { background: '#282420', card: '#322d28', 'panel-head': '#2c2823', muted: '#3d3731', foreground: '#ebdbb2', 'muted-foreground': '#b0a08a', border: '#453e36', input: '#5a5147', accent: '#fe9a3d', up: '#b8bb26', down: '#fb6a58', warning: '#fabd2f' } },
  { id: 'neon', label: 'Neon', mode: 'dark', colors: { background: '#0b0714', card: '#140e22', 'panel-head': '#100a1b', muted: '#1e1533', foreground: '#ece6ff', 'muted-foreground': '#9384b8', border: '#2a1e45', input: '#3d2c63', accent: '#ff4fd8', up: '#21f3a5', down: '#ff5470', warning: '#ffe14d' } },
  { id: 'graphite', label: 'Graphite', mode: 'dark', colors: { background: '#1c1c1e', card: '#28282a', 'panel-head': '#222224', muted: '#343437', foreground: '#f2f2f7', 'muted-foreground': '#98989f', border: '#3a3a3d', input: '#4c4c50', accent: '#0a84ff', up: '#30d158', down: '#ff5c52', warning: '#ffb340' } },
  { id: 'navy', label: 'Navy & Gold', mode: 'dark', colors: { background: '#0a1628', card: '#10203a', 'panel-head': '#0c1a31', muted: '#182c4c', foreground: '#e8edf6', 'muted-foreground': '#8a9bb8', border: '#1f3557', input: '#2e4870', accent: '#e0b04a', up: '#45c48c', down: '#f0716b', warning: '#e0b04a' } },
  { id: 'mint', label: 'Mint', mode: 'light', colors: { background: '#eaf4f0', card: '#ffffff', 'panel-head': '#f3faf7', muted: '#e0efe9', foreground: '#1c2f29', 'muted-foreground': '#5d7269', border: '#d0e3db', input: '#b9d2c8', accent: '#0b7f63', up: '#0f8a4f', down: '#cf3a3f', warning: '#a86f0c' } },
  { id: 'sky', label: 'Sky', mode: 'light', colors: { background: '#e9f1fa', card: '#ffffff', 'panel-head': '#f4f8fd', muted: '#e0eaf6', foreground: '#1b2838', 'muted-foreground': '#5c6f85', border: '#d2dfee', input: '#bccde1', accent: '#0b69c7', up: '#0d8a5f', down: '#d13440', warning: '#a86f0c' } },
  { id: 'blossom', label: 'Blossom', mode: 'light', colors: { background: '#faeef1', card: '#fffbfc', 'panel-head': '#fdf5f7', muted: '#f5e3e8', foreground: '#33222a', 'muted-foreground': '#7e626d', border: '#ecd5dc', input: '#dcbdc7', accent: '#b8326a', up: '#23804a', down: '#b3261e', warning: '#a86f0c' } },
  { id: 'sand', label: 'Solar Sand', mode: 'light', colors: { background: '#eee8d5', card: '#fdf6e3', 'panel-head': '#f5efdc', muted: '#e6dfca', foreground: '#3b4a50', 'muted-foreground': '#6f7c7f', border: '#dbd3bb', input: '#c9c0a5', accent: '#1f76b8', up: '#5f7d00', down: '#c9302c', warning: '#a37a00' } },
]
const SWATCHES = ['#000000', '#0a0c0f', '#15181c', '#1e293b', '#ffffff', '#f4efe6', '#d5d9de', '#7d848d', '#2ebd85', '#22c55e', '#3b82f6', '#38bdf8', '#5b9cf5', '#7c8cff', '#c084fc', '#2dd4bf', '#ef5350', '#f97316', '#fb7185', '#ffb000', '#facc15', '#6e6e6e', '#a3a3a3', '#f5f5f5']

/** The theme to paint with: a preset by id, or 'custom' (its own colours over a base preset). */
function resolveTheme(id, custom) {
  if (id === 'custom' && custom) {
    const base = THEMES.find((t) => t.id === custom.base) || THEMES[0]
    const colors = { ...base.colors }
    for (const [k] of THEME_TOKENS) if (isHex(custom.colors?.[k])) colors[k] = custom.colors[k]
    return { id: 'custom', label: 'Custom', mode: luminance(hexRgb(colors.background)) > 0.5 ? 'light' : 'dark', colors }
  }
  return THEMES.find((t) => t.id === id) || THEMES[0]
}

// ---- fonts: system stacks + Google Fonts, for body text and headings (Settings) ----------------------
const FONT_STACKS = { mono: 'ui-monospace, "Roboto Mono", "Droid Sans Mono", monospace', sans: 'system-ui, Roboto, "Noto Sans", sans-serif', serif: 'Georgia, "Noto Serif", serif' }
// [family, label, kind] - 'system-*' needs no download; the rest load from fonts.googleapis.com
const FONTS = [
  ['system-mono', 'System mono', 'mono'], ['system-sans', 'System sans', 'sans'], ['system-serif', 'System serif', 'serif'],
  ['JetBrains Mono', 'JetBrains Mono', 'mono'], ['IBM Plex Mono', 'IBM Plex Mono', 'mono'], ['Roboto Mono', 'Roboto Mono', 'mono'],
  ['Fira Code', 'Fira Code', 'mono'], ['Space Mono', 'Space Mono', 'mono'], ['Source Code Pro', 'Source Code Pro', 'mono'],
  ['Inter', 'Inter', 'sans'], ['Roboto', 'Roboto', 'sans'], ['Manrope', 'Manrope', 'sans'], ['IBM Plex Sans', 'IBM Plex Sans', 'sans'],
  ['Space Grotesk', 'Space Grotesk', 'sans'], ['DM Sans', 'DM Sans', 'sans'], ['Poppins', 'Poppins', 'sans'], ['Outfit', 'Outfit', 'sans'],
  ['Nunito', 'Nunito', 'sans'], ['Merriweather', 'Merriweather', 'serif'], ['Lora', 'Lora', 'serif'], ['IBM Plex Serif', 'IBM Plex Serif', 'serif'],
]
/** A Google Fonts family name: letters, digits, spaces. It goes into a URL and a CSS string, so nothing else. */
const fontNameOk = (n) => /^[A-Za-z0-9][A-Za-z0-9 ]{0,48}$/.test(String(n ?? '').trim())
const fontKind = (name) => name.startsWith('system-') ? name.slice(7)
  : FONTS.find((f) => f[0] === name)?.[2] || (/mono|code/i.test(name) ? 'mono' : /serif/i.test(name) && !/sans/i.test(name) ? 'serif' : 'sans')
const fontLabel = (name) => FONTS.find((f) => f[0] === name)?.[1] || name
/** The CSS font-family for a choice: the family first, then a system stack of the same kind. */
const fontStack = (name) => {
  if (!name || name.startsWith('system-') || !fontNameOk(name)) return FONT_STACKS[name?.slice(7)] || FONT_STACKS.mono
  return `"${name.trim()}", ${FONT_STACKS[fontKind(name)]}`
}
/** css2 URL; 400 + 700 when the family has them (the caller retries without weights if not). */
const googleFontUrl = (name, bold = true) => `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name.trim()).replace(/%20/g, '+')}${bold ? ':wght@400;700' : ''}&display=swap`

// ---- sectors: ET's feed -> Stoklore's shape (app/core/scraper.py::_sector_row) ------------------
function sectorRow(r) {
  const crore = (v) => v == null ? null : Math.round(v / 1e5) / 100
  const cons = r.sectorConstituents || []
  const members = cons.map((c) => ({
    name: c.companyName, slug: c.seoName, id: c.companyId, price: c.current, change_pct: c.percentChange,
    mcap_cr: c.marketCap, volume_k: c.volumeInThousand, sector: r.sectorName, sectorId: r.sectorId,
  })).sort((a, b) => (b.mcap_cr || 0) - (a.mcap_cr || 0))
  return {
    id: r.sectorId, name: r.sectorName, mcap_cr: crore(r.marketCap), mcap_change_cr: crore(r.marketCapChange),
    change_pct: r.marketCapPercentChange, advance: r.advance, decline: r.decline, unchanged: r.noChange,
    buckets: [r.countLessThanMinus2, r.countBetMinus2to0, r.countEq0, r.countBet0toPlus2, r.countGreaterThanPlus2].map((n) => n || 0),
    members, updated: cons.find((c) => c.updatedDateTime)?.updatedDateTime ?? null,
  }
}
const bucketShares = (b) => { const t = b.reduce((s, n) => s + (n || 0), 0); return b.map((n) => (t ? ((n || 0) / t) * 100 : 0)) }
const breadth = (s) => { const m = (s.advance ?? 0) + (s.decline ?? 0); return m ? (s.advance ?? 0) / m : null }
function sectorSummary(sectors) {
  const up = sectors.filter((s) => (s.change_pct ?? 0) > 0).length
  const down = sectors.filter((s) => (s.change_pct ?? 0) < 0).length
  const mcap = sectors.reduce((t, s) => t + (s.mcap_cr ?? 0), 0)
  const change = sectors.reduce((t, s) => t + (s.mcap_change_cr ?? 0), 0)
  const prev = mcap - change
  const ranked = sectors.filter((s) => s.change_pct != null).sort((a, b) => b.change_pct - a.change_pct)
  return {
    up, down, flat: sectors.length - up - down, mcap, change, changePct: prev > 0 ? (change / prev) * 100 : null,
    best: ranked[0] ?? null, worst: ranked.at(-1) ?? null,
    advance: sectors.reduce((t, s) => t + (s.advance ?? 0), 0), decline: sectors.reduce((t, s) => t + (s.decline ?? 0), 0),
  }
}

/** Sort with nulls last whichever way (frontend/src/lib/sortRows.ts). `value` = "key:asc|desc". */
function sortRows(rows, value, fields) {
  const [key, dir] = value.split(':'); const get = fields[key]; if (!get) return rows
  const sign = dir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const x = get(a), y = get(b)
    if (x == null) return y == null ? 0 : 1
    if (y == null) return -1
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sign
  })
}

// ---- market movers: every stock in ET's sector feed, bucketed the SEBI way (rank by market cap:
// 1-100 large, 101-250 mid, the rest small). The web's movers table is NSE's per-index gainers/losers,
// which the phone can't fetch (NSE refuses non-browser clients) - this is the same day, cut by size. ----
function allStocks(sectors) {
  const seen = new Map()
  for (const s of sectors) for (const m of s.members) if (m.id && !seen.has(m.id)) seen.set(m.id, m)
  const list = [...seen.values()].sort((a, b) => (b.mcap_cr || 0) - (a.mcap_cr || 0))
  list.forEach((m, i) => { m.capRank = i + 1; m.cap = i < 100 ? 'large' : i < 250 ? 'mid' : 'small' })
  return list
}
function movers(stocks, cap = 'all', dir = 'gainers', n = 15) {
  const pool = stocks.filter((m) => m.change_pct != null && (cap === 'all' || m.cap === cap))
  const sign = dir === 'gainers' ? -1 : 1
  return pool.filter((m) => (dir === 'gainers' ? m.change_pct > 0 : m.change_pct < 0))
    .sort((a, b) => (a.change_pct - b.change_pct) * sign).slice(0, n)
}

// ---- indices (ET getAllIndices) ------------------------------------------------------------------
const indexRow = (r) => ({
  id: r.indexId, name: r.indexName, symbol: r.scripCode1GivenByExhange, value: r.currentIndexValue,
  change: r.netChange, change_pct: r.perChange, open: r.openIndexValue, high: r.highIndexValue, low: r.lowIndexValue,
  prev: r.closeIndexValue, hi52: r.fiftyTwoWeekHighIndexValue, lo52: r.fiftyTwoWeekLowIndexValue,
  advance: r.advances, decline: r.declines, unchanged: r.noChange, time: r.datetimeStr,
})

// ---- Moneycontrol: index quotes + chart bars -----------------------------------------------------
// The four index cards and their Moneycontrol keys (priceapi.moneycontrol.com, as on its own pages).
const MC_INDICES = [
  { code: 'in;NSX', name: 'NIFTY 50' }, { code: 'in;SEN', name: 'SENSEX' },
  { code: 'in;nbx', name: 'BANK NIFTY' }, { code: 'in;IDXN', name: 'INDIA VIX' },
]
function mcQuote(d) {
  if (!d) return null
  const pct = (k) => num(d[k])
  return {
    name: d.company, price: num(d.pricecurrent), change: num(d.pricechange), change_pct: num(d.pricepercentchange),
    open: num(d.OPEN), high: num(d.HIGH), low: num(d.LOW), prev: num(d.priceprevclose), hi52: num(d['52wkhi']), lo52: num(d['52wklow']),
    advance: num(d.adv), decline: num(d.decl), state: d.market_state, updated: d.lastupd,
    returns: [['1W', pct('cl1wPerChange')], ['1M', pct('cl1mPerChange')], ['3M', pct('cl3mPerChange')], ['YTD', pct('clYtdPerChange')],
      ['1Y', pct('cl1yPerChange')], ['3Y', pct('cl3yPerChange')], ['5Y', pct('cl5yPerChange')]],
  }
}
// UI range -> Moneycontrol resolution + bars back. 1D keeps only the latest session's bars.
const RANGES = {
  '1D': { res: '5', back: 90, days: 6 }, '5D': { res: '15', back: 140, days: 10 },
  '1M': { res: '1D', back: 23, days: 45 }, '6M': { res: '1D', back: 128, days: 200 },
  '1Y': { res: '1D', back: 250, days: 380 }, '5Y': { res: '1W', back: 262, days: 365 * 5 + 20 },
}
function mcHistoryUrl(kind, symbol, range, now = Math.floor(Date.now() / 1000)) {
  const r = RANGES[range]
  return `https://priceapi.moneycontrol.com/techCharts/indianMarket/${kind}/history?symbol=${encodeURIComponent(symbol)}&resolution=${r.res}&from=${now - r.days * 86400}&to=${now}&countback=${r.back}&currencyCode=INR`
}
/** Moneycontrol's {s, t[], o[], h[], l[], c[], v[]} -> bars. */
function mcBars(j, range) {
  if (!j || j.s !== 'ok' || !Array.isArray(j.t)) return []
  let bars = j.t.map((t, i) => ({ t, o: j.o[i], h: j.h[i], l: j.l[i], c: j.c[i], v: j.v?.[i] ?? 0 }))
    .filter((b) => b.o != null && b.h != null && b.l != null && b.c != null)
  if (range === '1D' && bars.length) {
    const day = (t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10) // IST date
    const last = day(bars.at(-1).t)
    bars = bars.filter((b) => day(b.t) === last)
  }
  return bars
}
/** What a bar series says about itself: last, change over the series, range, average volume. */
function barStats(bars) {
  if (!bars.length) return null
  const first = bars[0], last = bars.at(-1)
  const hi = Math.max(...bars.map((b) => b.h)), lo = Math.min(...bars.map((b) => b.l))
  return { last: last.c, first: first.o, change: last.c - first.o, change_pct: first.o ? (last.c / first.o - 1) * 100 : null, hi, lo, avgVol: bars.reduce((s, b) => s + (b.v || 0), 0) / bars.length }
}
/** Nice round axis ticks between lo and hi, about `n` of them. */
function ticks(lo, hi, n = 4) {
  if (!(hi > lo)) return [lo]
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)
  const out = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10))
  return out
}

// ---- research links (frontend/src/components/StockLinks.tsx): only the ones keyed by the NSE
// symbol or by ET's own page - the rest need Stoklore's backend to look the page up ----
const researchLinks = (sym, et) => [
  { name: 'Screener', hint: 'Financials, ratios', url: `https://www.screener.in/company/${encodeURIComponent(sym)}/consolidated/` },
  { name: 'TradingView', hint: 'Chart, ideas', url: `https://www.tradingview.com/chart/?symbol=NSE:${encodeURIComponent(sym)}`, app: 'com.tradingview.tradingviewapp' },
  { name: 'ET Markets', hint: 'News, analysis', url: et?.seo && et?.id ? `https://economictimes.indiatimes.com/${et.seo}/stocks/companyid-${et.id}.cms` : 'https://economictimes.indiatimes.com/markets/stocks' },
  { name: 'Moneycontrol', hint: 'News, results', url: `https://www.moneycontrol.com/stocks/cptmarket/compsearchnew.php?topsearch_type=1&search_str=${encodeURIComponent(sym)}` },
  { name: 'NSE', hint: 'Quote, filings', url: `https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(sym)}` },
  { name: 'Google Finance', hint: 'Quick quote', url: `https://www.google.com/finance/quote/${encodeURIComponent(sym)}:NSE` },
]

/** Where to read more on a mutual fund. Screener and TradingView don't list Indian funds, and these sites' pages aren't
 *  keyed by AMFI code, so each opens a search limited to that site. `name` carries the plan. */
const fundLinks = (name) => [['Value Research', 'Rating, risk', 'site:valueresearchonline.com'], ['Morningstar', 'Rating, portfolio', 'site:morningstar.in'], ['Moneycontrol', 'Holdings, peers', 'site:moneycontrol.com/mutual-funds'],
  ['Tickertape', 'Ratios, compare', 'site:tickertape.in/mutualfunds'], ['Factsheet', 'From the fund house', 'factsheet'], ['News', 'Latest on this fund', 'mutual fund news']]
  .map(([n, hint, q]) => ({ name: n, hint, url: `https://www.google.com/search?q=${encodeURIComponent(q.startsWith('site:') ? `${q} ${name}` : `${name} ${q}`)}` }))

// ---- the Feed: 40-card pages picked from the sector feed alone (FEED_PLAN.md §10) ----------------
// No randomness: the same data + the same `seen` gives the same cards.
const FEED_PAGE = 40, FEED_MIN_MCAP = 500, FEED_PER_SECTOR = 3, FEED_MIN_SMALLER = 5, NEWS_EVERY = 5
const FEED_THEMES = [['top', 'Top of the day'], ['sectors', 'Sector deep dive'], ['smaller', 'Mid and small caps'], ['quiet', 'Big and quiet'], ['rest', 'Everything else']]
// page 1: 2 + 10 movers + sector + 7 + 10 + size + 5 sectors + 3 indices + the biggest surprise left = 40
const FEED_PAGE1 = ['idx:in;NSX', 'breadth', ...Array(10).fill('mv'), 'sec', 'tide', 'mv', 'tide', 'mv', 'tide', 'mv', 'tide',
  ...Array(5).fill(['mv', 'tide']).flat(), 'size', 'sec', 'sec', 'sec', 'sec', 'sec', 'idx:in;SEN', 'idx:in;nbx', 'idx:in;IDXN', 'tide']
const capWord = { large: 'Large cap', mid: 'Mid cap', small: 'Small cap' }
// squared log: a 4% move in a 5L Cr company (130) outranks a 9% move in a 600 Cr one (70)
const sizeWeight = (m) => Math.log10((m.mcap_cr || 0) + 10) ** 2
const TIDE_MIN_MOVE = 1
/** ET's sector % is its market-cap change, which breaks for some sectors (REITs, InvITs show -100%).
 *  A move past ±20% is replaced by the members' mcap-weighted move. */
function saneSector(s) {
  if (s.change_pct != null && Math.abs(s.change_pct) <= 20) return s
  const ms = s.members.filter((m) => m.change_pct != null && m.mcap_cr > 0)
  const w = ms.reduce((t, m) => t + m.mcap_cr, 0)
  return { ...s, change_pct: w ? ms.reduce((t, m) => t + m.change_pct * m.mcap_cr, 0) / w : null, mcap_change_cr: null }
}

/** Everything a page draws from, scored once per data load. */
function feedPools(sectors, news = []) {
  sectors = sectors.map(saneSector)
  const all = allStocks(sectors)
  const stocks = all.filter((m) => (m.mcap_cr || 0) >= FEED_MIN_MCAP && m.price != null && m.change_pct != null && (m.volume_k || 0) > 0)
  const byId = new Map(sectors.map((s) => [s.id, s]))
  const desc = (a, b) => b.score - a.score
  const best = new Set(), worst = new Set()
  for (const s of sectors) {
    const r = s.members.filter((m) => m.change_pct != null).sort((a, b) => b.change_pct - a.change_pct)
    if (r.length > 1) { best.add(r[0].id); worst.add(r.at(-1).id) }
  }
  const sizes = ['large', 'mid', 'small'].map((cap) => {
    const g = stocks.filter((m) => m.cap === cap)
    return { cap, n: g.length, avg: g.length ? g.reduce((t, m) => t + m.change_pct, 0) / g.length : null }
  })
  return {
    sectors, stocks, byId, best, worst, sizes, news,
    movers: stocks.filter((m) => m.change_pct !== 0).map((m) => ({ m, score: Math.abs(m.change_pct) * sizeWeight(m) })).sort(desc),
    tide: stocks.map((m) => ({ m, s: byId.get(m.sectorId) })).filter(({ m, s }) => s?.change_pct != null && s.change_pct * m.change_pct < 0 && Math.abs(m.change_pct) >= TIDE_MIN_MOVE)
      .map((x) => ({ ...x, score: Math.abs(x.m.change_pct - x.s.change_pct) * sizeWeight(x.m) })).sort(desc),
    secs: sectors.filter((s) => s.change_pct != null).map((s) => {
      const n = (s.advance ?? 0) + (s.decline ?? 0)
      return { s, score: Math.abs(s.change_pct) + (n ? Math.abs((s.advance ?? 0) - (s.decline ?? 0)) / n : 0) }
    }).sort(desc),
    quiet: stocks.filter((m) => m.cap === 'large' && Math.abs(m.change_pct) <= 0.3).sort((a, b) => (b.mcap_cr || 0) - (a.mcap_cr || 0)),
  }
}
const dirWord = (v) => (v >= 0 ? 'up' : 'down')
function moverStory(p, m) {
  const where = `${capWord[m.cap] || 'Stock'} · ${m.sector}`
  if (p.best.has(m.id)) return `Best in ${m.sector} today · ${capWord[m.cap] || ''}`.trim()
  if (p.worst.has(m.id)) return `Worst in ${m.sector} today · ${capWord[m.cap] || ''}`.trim()
  return `${m.change_pct > 0 ? 'Among the day\'s biggest gainers' : 'Among the day\'s biggest losers'} · ${where}`
}
const tideStory = (m, s) => `${dirWord(m.change_pct) === 'up' ? 'Up' : 'Down'} ${fmt(Math.abs(m.change_pct))}% while ${s.name} is ${dirWord(s.change_pct)} ${fmt(Math.abs(s.change_pct))}%`
function sectorStory(s) {
  const r = s.members.filter((m) => m.change_pct != null).sort((a, b) => b.change_pct - a.change_pct)
  const lead = (s.change_pct ?? 0) >= 0 ? r[0] : r.at(-1)
  const n = (s.advance ?? 0) + (s.decline ?? 0)
  return `${s.advance ?? 0} of ${n} up${lead ? ` · ${(s.change_pct ?? 0) >= 0 ? 'led' : 'dragged'} by ${lead.name} ${pctText(lead.change_pct)}` : ''}`
}

/** Page `page` (0-based) of the feed. Adds what it picks to `seen` ('s:<company id>', 'sec:<sector id>').
 *  Returns { theme, label, cards } - cards end with an 'end' card, or are [] when the theme had nothing left. */
function feedPage(p, page, seen) {
  const [theme, label] = FEED_THEMES[Math.min(page, FEED_THEMES.length - 1)]
  const cards = [], perSector = new Map()
  let wantUp = true, smaller = 0
  const free = (m) => !seen.has(`s:${m.id}`) && (perSector.get(m.sectorId) || 0) < FEED_PER_SECTOR
  const take = (card) => {
    const m = card.member
    seen.add(`s:${m.id}`); perSector.set(m.sectorId, (perSector.get(m.sectorId) || 0) + 1)
    if (card.kind === 'mover' && m.cap !== 'large') smaller++
    cards.push({ id: `s:${m.id}`, ...card }); return true
  }
  const mover = (ok = () => true) => {
    const pool = p.movers.filter((x) => free(x.m) && ok(x.m))
    const hit = pool.find((x) => x.m.change_pct > 0 === wantUp) || pool[0] // alternate gain / loss while both last
    if (!hit) return false
    wantUp = !(hit.m.change_pct > 0)
    return take({ kind: 'mover', member: hit.m, story: moverStory(p, hit.m) })
  }
  const tide = () => {
    const hit = p.tide.find((x) => free(x.m))
    return hit ? take({ kind: 'tide', member: hit.m, sector: hit.s, story: tideStory(hit.m, hit.s) }) : false
  }
  const sec = () => {
    const hit = p.secs.find((x) => !seen.has(`sec:${x.s.id}`))
    if (!hit) return false
    seen.add(`sec:${hit.s.id}`); cards.push({ kind: 'sector', id: `sec:${hit.s.id}`, sector: hit.s, story: sectorStory(hit.s) }); return true
  }
  if (theme === 'top') {
    FEED_PAGE1.forEach((slot, i) => {
      if (slot.startsWith('idx:')) return cards.push({ kind: 'index', id: `idx:${slot.slice(4)}`, code: slot.slice(4) })
      if (slot === 'breadth') return cards.push({ kind: 'breadth', id: 'breadth', summary: sectorSummary(p.sectors) })
      if (slot === 'size') return cards.push({ kind: 'size', id: 'size', sizes: p.sizes })
      if (slot === 'tide') return tide() || mover()
      if (slot === 'sec') return sec() || mover()
      // keep enough mid / small caps: once the mover slots left only just cover the shortfall, take those only
      const moverSlotsLeft = FEED_PAGE1.slice(i).filter((s) => s === 'mv').length
      if (FEED_MIN_SMALLER - smaller >= moverSlotsLeft && mover((m) => m.cap !== 'large')) return
      mover()
    })
  } else if (theme === 'sectors') { while (cards.length < FEED_PAGE && sec());
  } else if (theme === 'smaller') { while (cards.length < FEED_PAGE && mover((m) => m.cap !== 'large'));
  } else if (theme === 'quiet') {
    for (const m of p.quiet) {
      if (cards.length >= FEED_PAGE) break
      if (free(m)) take({ kind: 'quiet', member: m, story: `Barely moved (${pctText(m.change_pct)}) · ${croreShort(m.mcap_cr)} · ${m.sector}` })
    }
  } else { while (cards.length < FEED_PAGE && (mover() || tide())); }
  const stockCards = cards.filter((c) => c.member)
  if (!stockCards.length && !cards.some((c) => c.kind === 'sector') && theme !== 'top') return { theme, label, cards: [] }
  const out = [], heads = (p.news || []).filter((n) => !seen.has(n.id))
  cards.forEach((c, i) => {
    out.push(c)
    if ((i + 1) % NEWS_EVERY === 0 && heads.length) { const n = heads.shift(); seen.add(n.id); out.push({ kind: 'news', id: n.id, news: n }) }
  })
  out.push({ kind: 'end', id: `end:${page}`, page, label, next: FEED_THEMES[Math.min(page + 1, FEED_THEMES.length - 1)][1],
    shown: cards.length, news: out.length - cards.length, up: stockCards.filter((c) => c.member.change_pct > 0).length,
    down: stockCards.filter((c) => c.member.change_pct < 0).length, sectors: cards.filter((c) => c.kind === 'sector').length })
  return { theme, label, cards: out }
}

// ---- Feed filter: what the user picked instead of the mixed feed. Cards rotate through the picked
// kinds (gainer, loser, tide, sector, …) so the stream stays varied; the per-sector and mid/small
// rules don't apply - "only Banks" means only Banks. ----
const FEED_KINDS = [['overview', 'Indices & breadth'], ['gainers', 'Gainers'], ['losers', 'Losers'], ['tide', 'Against the tide'],
  ['sectors', 'Sector cards'], ['quiet', 'Big and quiet'], ['news', 'Headlines']]
const FEED_MOVES = [[0, 'Any move'], [2, '2%+'], [5, '5%+'], [10, '10%+']]
const filterOn = (f) => !!(f && (f.kinds?.length || f.caps?.length || f.sectors?.length || f.minMove))
/** A filter from storage, a template or a backup -> only known kinds / sizes / moves, kinds in the feed's
 *  own order (the order a filtered feed rotates through them), sectors as short strings. */
function cleanFilter(f) {
  const has = (arr, v) => Array.isArray(arr) && arr.includes(v)
  return {
    kinds: FEED_KINDS.map(([k]) => k).filter((k) => has(f?.kinds, k)),
    caps: ['large', 'mid', 'small'].filter((c) => has(f?.caps, c)),
    sectors: [...new Set((Array.isArray(f?.sectors) ? f.sectors : []).filter((x) => typeof x === 'string' && x && x.length <= 40))].sort().slice(0, 60),
    minMove: FEED_MOVES.some(([v]) => v === f?.minMove) ? f.minMove : 0,
  }
}
const sameFilter = (a, b) => JSON.stringify(cleanFilter(a)) === JSON.stringify(cleanFilter(b))
// ready-made filter templates; the user's own are saved next to them (feed.templates)
const FEED_TEMPLATES = [
  ['Gainers only', { kinds: ['gainers'] }], ['Losers only', { kinds: ['losers'] }], ['Big moves 5%+', { kinds: ['gainers', 'losers'], minMove: 5 }],
  ['Headlines', { kinds: ['news'] }], ['Against the tide', { kinds: ['tide'] }], ['Large caps', { caps: ['large'] }],
  ['Small-cap movers', { kinds: ['gainers', 'losers'], caps: ['small'] }],
].map(([name, f]) => ({ id: `b:${name}`, name, builtin: true, filter: cleanFilter(f) }))
/** The user's saved templates (from storage or a backup) -> well-formed ones, at most 20. */
const cleanTemplates = (list) => (Array.isArray(list) ? list : []).filter((t) => t && typeof t.name === 'string' && t.name.trim())
  .slice(0, 20).map((t, i) => ({ id: typeof t.id === 'string' && /^u:[\w-]{1,30}$/.test(t.id) ? t.id : `u:${i}`, name: t.name.trim().slice(0, 30), filter: cleanFilter(t.filter) }))
/** Adds (or, with the same name, replaces) a template; newest first. */
function saveTemplate(list, name, filter, id) {
  const n = String(name || '').trim().slice(0, 30)
  if (!n || !filterOn(filter)) return cleanTemplates(list)
  const rest = cleanTemplates(list).filter((t) => t.name.toLowerCase() !== n.toLowerCase())
  return cleanTemplates([{ id, name: n, filter }, ...rest])
}

/** NSE's regular session, Mon-Fri 09:15-15:30 IST (holidays aside), at time `now` (ms). */
function marketOpen(now = Date.now()) {
  const d = new Date(now + 19800e3), m = d.getUTCHours() * 60 + d.getUTCMinutes(), day = d.getUTCDay()
  return day >= 1 && day <= 5 && m >= 9 * 60 + 15 && m <= 15 * 60 + 30
}
/** Page `page` of a filtered feed: { theme: 'filtered', label, cards } - [] when nothing (more) matches. */
function feedFiltered(p, page, seen, f) {
  const kinds = f.kinds?.length ? f.kinds : FEED_KINDS.map(([k]) => k)
  const inSector = (id) => !f.sectors?.length || f.sectors.includes(id)
  const okStock = (m, move = true) => (!f.caps?.length || f.caps.includes(m.cap)) && inSector(m.sectorId) && (!move || Math.abs(m.change_pct) >= (f.minMove || 0))
  const stock = (kind, m, extra) => ({ kind, id: `s:${m.id}`, member: m, ...extra })
  const pools = {
    gainers: p.movers.filter((x) => x.m.change_pct > 0 && okStock(x.m)).map((x) => stock('mover', x.m, { story: moverStory(p, x.m) })),
    losers: p.movers.filter((x) => x.m.change_pct < 0 && okStock(x.m)).map((x) => stock('mover', x.m, { story: moverStory(p, x.m) })),
    tide: p.tide.filter((x) => okStock(x.m)).map((x) => stock('tide', x.m, { sector: x.s, story: tideStory(x.m, x.s) })),
    sectors: p.secs.filter((x) => inSector(x.s.id))
      .map((x) => ({ kind: 'sector', id: `sec:${x.s.id}`, sector: x.s, story: sectorStory(x.s) })),
    quiet: p.quiet.filter((m) => okStock(m, false)).map((m) => stock('quiet', m, { story: `Barely moved (${pctText(m.change_pct)}) · ${croreShort(m.mcap_cr)} · ${m.sector}` })),
    news: (p.news || []).map((n) => ({ kind: 'news', id: n.id, news: n })),
  }
  const cards = []
  if (page === 0 && kinds.includes('overview')) {
    cards.push({ kind: 'index', id: 'idx:in;NSX', code: 'in;NSX' }, { kind: 'breadth', id: 'breadth' }, { kind: 'size', id: 'size', sizes: p.sizes })
    for (const code of ['in;SEN', 'in;nbx', 'in;IDXN']) cards.push({ kind: 'index', id: `idx:${code}`, code })
  }
  const order = kinds.filter((k) => pools[k]), at = Object.fromEntries(order.map((k) => [k, 0]))
  let main = 0
  for (let progress = true; main < FEED_PAGE && progress;) {
    progress = false
    for (const k of order) {
      if (main >= FEED_PAGE) break
      const pool = pools[k]
      while (at[k] < pool.length && seen.has(pool[at[k]].id)) at[k]++
      if (at[k] < pool.length) { const c = pool[at[k]++]; seen.add(c.id); cards.push(c); main++; progress = true }
    }
  }
  if (!main && !cards.length) return { theme: 'filtered', label: 'Your filter', cards: [] }
  const st = cards.filter((c) => c.member)
  cards.push({ kind: 'end', id: `end:${page}`, page, label: 'Your filter', next: 'more matching your filter', shown: main,
    news: cards.filter((c) => c.kind === 'news').length, up: st.filter((c) => c.member.change_pct > 0).length,
    down: st.filter((c) => c.member.change_pct < 0).length, sectors: cards.filter((c) => c.kind === 'sector').length })
  return { theme: 'filtered', label: 'Your filter', cards }
}

// ---- holdings: parsing an upload / paste, valuing it, cleaning untrusted JSON -------------------------
/** "₹1,20,000.50", "Rs. 3450", " 10 " -> number; anything else -> null. */
function parseNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const t = String(v ?? '').replace(/₹|rs\.?|inr|,|\s/gi, '')
  return /^-?\d+(\.\d+)?$/.test(t) ? +t : null
}
/** CSV / TSV / semicolon text -> rows of cells (quotes, "" escapes and CRLF handled). */
function splitCsv(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
  const sample = lines.filter((l) => l.trim()).slice(0, 5).join('\n')
  const delim = ['\t', ';', ','].map((d) => [d, sample.split(d).length]).sort((a, b) => b[1] - a[1])[0][0]
  const rows = []
  let row = [], cell = '', q = false
  const src = lines.join('\n')
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (q) { if (c === '"' && src[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false; else cell += c; continue }
    if (c === '"') q = true
    else if (c === delim) { row.push(cell.trim()); cell = '' }
    else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  row.push(cell.trim()); rows.push(row)
  return rows.filter((r) => r.some((x) => x !== ''))
}
// header names brokers use (Zerodha, Groww, Dhan, Upstox, Angel, spreadsheets)
// column names across Indian brokers' holdings exports: Zerodha (Kite, Console), Groww, Dhan, Upstox, Angel
// One, ICICI Direct, HDFC Securities, Kotak, Motilal Oswal, 5paisa, Fyers, Paytm Money, IIFL, Sharekhan, and
// CDSL / NSDL demat statements (test/fixtures + check.mjs cover each shape)
const HOLD_COLS = {
  sym: /^(symbol|stock symbol|trading ?symbol|tradingsymbol|instrument( name)?|scrip( name| code)?|stock( name)?|company( name)?|security( name)?|name|scheme( name)?|fund name|isin( code)?)$/,
  qty: /^(qty|quantity|quantity available|available qty|units|units held|balance units|shares|shares held|no of shares|net qty|net quantity|holding qty|holding quantity|holdings|total qty|total quantity|current qty|free qty|demat qty|(current|free|total|closing) bal(ance)?|balance)$/,
  avg: /^(avg|avg ?cost|average ?(buy ?|cost ?)?(price|cost|rate|nav)|avg ?(buy ?|cost ?)?(price|cost|rate|nav)|buy ?(price|avg|average|rate)|cost ?price|purchase ?(price|rate|nav)|avg ?purchase ?price)$/,
  value: /^(buy value|invested value|investment value|invested amount|amount invested|invested|cost value|total cost|purchase value|investment)$/,
  date: /^(date|buy date|purchase date|trade date|date of purchase)$/,
}
/** "NSE:TCS-EQ" (Fyers), "TCS-BE", "BSE:500570" -> "TCS": exchange prefixes and series suffixes off a symbol. */
const cleanSymbol = (v) => String(v || '').trim().replace(/^(NSE|BSE|NFO|MCX)[:_ ]\s*/i, '').replace(/-(EQ|BE|BZ|SM|ST|E1|IL|BL)$/i, '')
const SUMMARY_ROW = /^(total|grand total|investment|invested|current value|overall|net|summary|note|portfolio value)\b/i
/** "Nippon Nifty 50 ETF (NIFTYBEES)" -> "NIFTYBEES": a symbol a broker puts in brackets after the name. */
const bracketSymbol = (name) => (String(name || '').match(/\(([A-Z0-9&.\-]{2,20})\)\s*$/) || [])[1] || null
// headings carry units and footnotes: "Avg. Price (₹)", "Qty (Nos.)", "Average Price (Rs.)"
const normHead = (h) => String(h).toLowerCase().replace(/₹|\(rs\.?\)|\(inr\)|\(nos\.?\)|\bin rs\.?|\binr\b/g, ' ').replace(/[()*:#_.\[\]]/g, ' ').replace(/\s+/g, ' ').trim()
// ---- .xlsx: a zip of XML parts. Unzipped with the platform's DecompressionStream (Android WebView, Node
// 18+) and read with regexes - only cell values are taken. A password-protected workbook is an encrypted
// OLE file, not a zip: fileKind says so, and the user is asked to save it without the password. ----
const fileKind = (bytes) => {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (b[0] === 0x50 && b[1] === 0x4b) return 'zip'
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'ole' // encrypted .xlsx, or an old .xls
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'pdf'
  return 'text'
}
async function inflateRaw(u8) {
  const stream = new ReadableStream({ start(c) { c.enqueue(u8); c.close() } }).pipeThrough(new DecompressionStream('deflate-raw'))
  const reader = stream.getReader(), parts = []
  let n = 0
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length }
  const out = new Uint8Array(n); let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
/** The named entries of a zip (stored or deflated), as text. */
async function unzipText(bytes, want) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out = new Map()
  let eocd = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('not a zip file')
  let p = dv.getUint32(eocd + 16, true)
  const count = dv.getUint16(eocd + 10, true), dec = new TextDecoder('utf-8')
  for (let k = 0; k < count && dv.getUint32(p, true) === 0x02014b50; k++) {
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true)
    const xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), local = dv.getUint32(p + 42, true)
    const name = dec.decode(b.subarray(p + 46, p + 46 + nl))
    if (want(name)) {
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true), raw = b.subarray(start, start + size)
      out.set(name, dec.decode(method === 0 ? raw : await inflateRaw(raw)))
    }
    p += 46 + nl + xl + cl
  }
  return out
}
const xmlText = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[e.toLowerCase()])
/** Every sheet of an .xlsx -> CSV text, in workbook order: [{ name, csv }]. */
async function xlsxSheets(bytes) {
  const files = await unzipText(bytes, (n) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(n))
  const shared = [...(files.get('xl/sharedStrings.xml') || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => xmlText(t[1])).join(''))
  const attr = (tag, a) => (tag.match(new RegExp(`\\s${a}="([^"]*)"`)) || [])[1] // attribute order differs between writers
  const rels = new Map([...(files.get('xl/_rels/workbook.xml.rels') || '').matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target')]))
  const sheets = [...(files.get('xl/workbook.xml') || '').matchAll(/<sheet\b[^>]*>/g)]
    .map((m) => ({ name: xmlText(attr(m[0], 'name')), path: `xl/${(rels.get(attr(m[0], 'r:id')) || '').replace(/^\/?xl\//, '')}` }))
  const list = sheets.length ? sheets : [...files.keys()].filter((n) => n.startsWith('xl/worksheets/')).sort().map((path) => ({ name: path, path }))
  const col = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
  const q = (v) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
  return list.map(({ name, path }) => {
    const rows = [...(files.get(path) || '').matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((r) => {
      const cells = []
      for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = (c[1].match(/r="([A-Z]+\d+)"/) || [])[1], type = (c[1].match(/t="([^"]+)"/) || [])[1], body = c[2] || ''
        const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1]
        const val = type === 's' ? shared[+v] ?? '' : type === 'inlineStr' ? xmlText((body.match(/<is>([\s\S]*?)<\/is>/) || [])[1]) : xmlText(v ?? '')
        cells[ref ? col(ref) : cells.length] = val
      }
      return [...cells].map((x) => q(x ?? '')).join(',')
    })
    return { name, csv: rows.join('\n') }
  }).filter((s) => s.csv.trim())
}

/** An HTML table (the ".xls" some brokers send is a web page) -> CSV text. */
function htmlTableCsv(html) {
  const q = (v) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
  return [...String(html || '').matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((tr) =>
    [...tr[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => q(xmlText(c[1].replace(/<br\s*\/?>/gi, ' ')).replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim())).join(',')).join('\n')
}

/** File bytes -> text: UTF-8 (with or without BOM), or UTF-16 as spreadsheet "Unicode text" exports write it. */
function decodeText(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2))
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2))
  const sample = b.subarray(0, 200), zeros = sample.filter((x) => x === 0).length
  if (zeros > sample.length / 4) return new TextDecoder(sample[0] === 0 ? 'utf-16be' : 'utf-16le').decode(b)
  return new TextDecoder('utf-8').decode(b).replace(/^\uFEFF/, '')
}
/** Upload or paste -> { rows: [{ name, qty, avg, date, line }], skipped }. With a header row the columns
 *  are found by name; without one, each line is "<name or symbol> <qty> <avg price>". */
function parseHoldings(text) {
  // JSON too: [{ "symbol": "TCS", "quantity": 10, "avg": 3450 }, …] (or { "holdings": [...] })
  const t = String(text || '').trim()
  if (/^[[{]/.test(t)) {
    try {
      const j = JSON.parse(t), list = Array.isArray(j) ? j : Array.isArray(j?.holdings) ? j.holdings : []
      const pick = (o, ks) => { for (const k of ks) if (o?.[k] != null && o[k] !== '') return o[k] }
      const rows = list.map((o, i) => {
        const name = String(pick(o, ['symbol', 'sym', 'tradingsymbol', 'name', 'isin']) ?? '').trim(), qty = parseNum(pick(o, ['quantity', 'qty', 'units', 'shares']))
        const avg = parseNum(pick(o, ['avg', 'average', 'averagePrice', 'average_price', 'avgPrice', 'buyPrice', 'price', 'cost']))
        const isin = String(o?.isin || '').toUpperCase(), hint = typeof o?.name === 'string' && o.name !== name ? o.name : null
        return name && qty > 0 ? { name, qty, avg: avg != null && avg >= 0 ? avg : null, date: normDate(pick(o, ['date', 'buyDate', 'buy_date'])), line: i + 1,
          ...(/^IN[A-Z0-9]{10}$/.test(isin) ? { isin } : {}), ...(hint ? { hint } : {}) } : null
      })
      return { rows: rows.filter(Boolean), skipped: rows.filter((r) => !r).length }
    } catch { /* not JSON after all: read it as rows */ }
  }
  const table = splitCsv(text), rows = []
  let skipped = 0
  const hi = table.findIndex((r) => { const h = r.map(normHead); return h.some((x) => HOLD_COLS.sym.test(x)) && h.some((x) => HOLD_COLS.qty.test(x)) })
  if (hi >= 0) {
    const h = table[hi].map(normHead), col = {}
    for (const [k, re] of Object.entries(HOLD_COLS)) col[k] = h.findIndex((x) => re.test(x))
    // prefer a symbol column over a name column when both exist
    const symCol = h.findIndex((x) => /^(symbol|stock symbol|trading ?symbol|tradingsymbol|instrument( name)?)$/.test(x))
    if (symCol >= 0) col.sym = symCol
    // an ISIN column first (CDSL / NSDL) is not the name: use the security / company name, keep the ISIN aside
    else if (/^isin/.test(h[col.sym] || '')) { const alt = h.findIndex((x) => HOLD_COLS.sym.test(x) && !/^isin/.test(x)); if (alt >= 0) col.sym = alt }
    // a blank symbol falls back to the name, then the ISIN column (a fund or ETF a statement only knows by ISIN)
    const nameCol = h.findIndex((x, i) => i !== col.sym && /^(name|company( name)?|stock name|security( name)?|scheme( name)?|scrip name)$/.test(x))
    const isinCol = h.findIndex((x) => /^isin( code)?$/.test(x))
    table.slice(hi + 1).forEach((r, i) => {
      const hint = nameCol >= 0 ? (r[nameCol] || '').trim() : '', isinV = isinCol >= 0 ? (r[isinCol] || '').trim().toUpperCase() : ''
      const symV = col.sym === symCol ? cleanSymbol(r[col.sym]) : (r[col.sym] || '').trim()
      const name = symV || hint || isinV, qty = parseNum(r[col.qty])
      // no average column (Groww's mutual funds): the amount invested over the quantity
      const avg = col.avg >= 0 ? parseNum(r[col.avg]) : col.value >= 0 && qty > 0 && parseNum(r[col.value]) > 0 ? parseNum(r[col.value]) / qty : null
      // brokers end the table with totals ("Investment,3053.45,Current Value,…" in Dhan's export): not holdings
      if (!name || !(qty > 0) || SUMMARY_ROW.test(name)) { skipped++; return }
      rows.push({ name, qty, avg: avg != null && avg >= 0 ? avg : null, date: col.date >= 0 ? normDate(r[col.date]) : null, line: hi + i + 2,
        ...(/^IN[A-Z0-9]{10}$/.test(isinV) ? { isin: isinV } : {}), ...(hint && hint !== name ? { hint } : {}) })
    })
  } else {
    String(text || '').replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).forEach((l, i) => {
      if (!l.trim()) return
      // a delimited line with headers we don't know ("GINNIFILA,22,,Ginni Filaments"): name first, then numbers
      const cells = l.split(/[,\t;]/).map((x) => x.replace(/^"|"$/g, '').trim())
      if (cells.length >= 2 && cells[0] && parseNum(cells[0]) == null) {
        const nums = cells.slice(1).map(parseNum)
        const qi = nums.findIndex((v) => v != null && v > 0)
        if (qi >= 0) {
          const avg = nums[qi + 1]
          rows.push({ name: cells[0], qty: nums[qi], avg: avg != null && avg >= 0 ? avg : null, date: null, line: i + 1 })
          return
        }
      }
      const toks = l.split(/[,\t;]|\s+/).map((x) => x.trim()).filter(Boolean)
      const nums = []
      while (toks.length > 1 && parseNum(toks.at(-1)) != null) nums.unshift(parseNum(toks.pop()))
      const name = toks.join(' ')
      if (!name || nums.length < 1 || !(nums[0] > 0)) { skipped++; return }
      rows.push({ name, qty: nums[0], avg: nums[1] != null && nums[1] >= 0 ? nums[1] : null, date: null, line: i + 1 })
    })
  }
  return { rows, skipped }
}
/** "2024-01-10", "10/01/2024", "10-Jan-2024" -> "2024-01-10"; else null. Day-first, as Indian statements are. */
function normDate(v) {
  const t = String(v || '').trim()
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  m = t.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{4})$/)
  const mon = m && ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].toLowerCase())
  return m && mon >= 0 ? `${m[3]}-${String(mon + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null
}
/** One row per symbol per portfolio: quantities add, the buy price is the quantity-weighted average, the
 *  earliest date stays. */
function mergeHoldings(list) {
  const by = new Map()
  for (const h of list) {
    const key = `${h.pf || 'main'}|${h.sym}`, o = by.get(key)
    if (!o) { by.set(key, { ...h }); continue }
    // both priced: keep each buy as a lot (tax, returns); otherwise the old average rule
    if (lotsOf(o).every((l) => l.p != null) && lotsOf(h).every((l) => l.p != null)) { by.set(key, withLots(o, [...lotsOf(o), ...lotsOf(h)])); continue }
    const qty = o.qty + h.qty
    o.avg = o.avg != null && h.avg != null ? (o.avg * o.qty + h.avg * h.qty) / qty : o.avg ?? h.avg
    o.qty = qty; o.lots = null
    if (h.date && (!o.date || h.date < o.date)) o.date = h.date
  }
  return [...by.values()]
}
/** Holdings of one portfolio ('all' = every one). */
const inPortfolio = (holdings, pf) => pf === 'all' ? holdings : holdings.filter((h) => (h.pf || 'main') === pf)
/** The stocks in one watchlist ('all' = every watched stock). */
const inWatchlist = (watch, id) => id === 'all' ? watch : watch.filter((w) => (w.lists || ['main']).includes(id))
const holdingId = (pf, sym) => `h${pf === 'main' || !pf ? '' : `${pf}-`}${sym}`
/** Value every holding at { price, prev } from priceOf(h) and total it. Unpriced holdings stay out of the
 *  totals and are counted as `missing`; P&L only covers holdings with both a price and a buy price. */
function valuePortfolio(holdings, priceOf) {
  const rows = holdings.map((h) => {
    const p = priceOf(h) || {}, price = p.price ?? null, prev = p.prev ?? null
    const invested = h.avg != null ? h.qty * h.avg : null, value = price != null ? h.qty * price : null
    const day = price != null && prev != null ? h.qty * (price - prev) : null
    return { ...h, price, prev, value, invested, pnl: value != null && invested != null ? value - invested : null,
      pnlPct: value != null && invested ? (value / invested - 1) * 100 : null, day, dayPct: price != null && prev ? (price / prev - 1) * 100 : null,
      sector: p.sector ?? null }
  })
  const sum = (k, rs) => rs.reduce((t, r) => t + (r[k] ?? 0), 0)
  const priced = rows.filter((r) => r.value != null), both = priced.filter((r) => r.pnl != null), dayRows = priced.filter((r) => r.day != null)
  const value = sum('value', priced), pnl = sum('pnl', both), base = sum('invested', both), day = sum('day', dayRows)
  const prevValue = sum('value', dayRows) - day
  return { rows, total: { value, invested: sum('invested', rows.filter((r) => r.invested != null)), pnl, pnlPct: base ? (pnl / base) * 100 : null,
    day, dayPct: prevValue ? (day / prevValue) * 100 : null, priced: priced.length, missing: rows.length - priced.length } }
}
/** Held since `date` (YYYY-MM-DD): days, long term (> 365 days, the equity LTCG line) and "1y 3m". */
function heldFor(date, now = Date.now()) {
  const t = Date.parse(`${date}T00:00:00+05:30`)
  if (!date || Number.isNaN(t)) return null
  const days = Math.max(0, Math.floor((now - t) / 864e5)), y = Math.floor(days / 365), m = Math.floor((days % 365) / 30.4)
  return { days, long: days > 365, text: y ? `${y}y ${m}m` : m ? `${m}m` : `${days}d` }
}
const ALERT_KINDS = [
  ['below', 'Portfolio falls to', '₹', false], ['above', 'Portfolio rises to', '₹', false],
  ['trail', 'Protect profit: give back no more than', '₹', false], ['dayloss', 'Down today by more than', '₹', false],
  ['pbelow', 'Stock falls to', '₹', true], ['pabove', 'Stock rises to', '₹', true], ['stockdrop', 'Any holding down today by', '%', false],
  // market kinds (Portfolio.MARKET): on one stock (sym) or every holding and watched stock (sym null)
  ['hi52', 'New 52-week high', '', false], ['lo52', 'New 52-week low', '', false], ['volx', 'Volume at least', '× 20-day average', false],
]
const MARKET_KINDS = new Set(['hi52', 'lo52', 'volx'])
// Level / zone alerts (Portfolio.java METRICS and MODES): what they watch [id, label, unit, needs a stock] ...
const ALERT_METRICS = [['value', 'Holdings value', '₹', false], ['pday', 'Holdings today', '%', false], ['price', 'Stock price', '₹', true], ['sday', 'Stock today', '%', true]]
// ... and when they fire. above / below fire whenever past the line (also at the first check); up / down /
// cross only on a crossing seen happen; enter / exit when moving into / out of the zone value..value2.
const ALERT_MODES = [['above', 'Is above'], ['below', 'Is below'], ['up', 'Crosses up'], ['down', 'Crosses down'], ['cross', 'Crosses either way'], ['enter', 'Enters zone'], ['exit', 'Leaves zone']]
const ZONE_MODES = new Set(['enter', 'exit'])
/** Is alert `a` (kind = a metric) well formed? ₹ levels above 0, % levels any number, a zone with two different ends. */
function levelAlertOk(a) {
  const m = ALERT_METRICS.find(([x]) => x === a?.kind), ok = (n) => typeof n === 'number' && Number.isFinite(n)
  if (!m || !ALERT_MODES.some(([x]) => x === a.mode) || !ok(a.value) || (m[2] === '₹' && a.value <= 0)) return false
  if (!ZONE_MODES.has(a.mode)) return true
  return ok(a.value2) && a.value2 !== a.value && (m[2] === '%' || a.value2 > 0)
}
const NOTIFY = [['off', 'Off'], ['openclose', 'Open & close'], ['2h', 'Every 2 hours'], ['hourly', 'Every hour']]
/** Check-in notifications from the background job, one switch each (all on). The job sends at most one a day
 *  and three a week, 10:00-20:30 only; holding alerts, filings and summaries don't count against that. */
const NUDGES = [
  ['goal', 'Goal milestones', 'Net worth passes 25, 50, 75 and 100% of your target or financial-independence number'],
  ['due', 'Goal deadlines', '90, 30 and 7 days before a goal\'s date, and once after it, while the goal isn\'t reached'],
  ['streak', 'Savings streak', 'The last days of a month, when a streak of 2+ months is waiting for this month\'s savings'],
  ['sipup', 'Yearly SIP increase', 'In April: how much sooner a goal comes if you raise your monthly savings 10%'],
  ['infl', 'Inflation check', 'Once a month: what one of your goals will cost a year from now'],
  ['spend', 'Weekly spending', 'Sunday evening, if you log your spending: this week against your usual one'],
  ['month', 'Monthly net worth', 'Early each month: where net worth ended last month, and the change'],
  ['week', 'Weekly recap', 'Sunday evening: how your holdings did this week'],
  ['stale', 'Balances to update', 'Mid-month, when EPF, PPF, bank and other balances are 4+ months old'],
  ['year', 'Your year in money', 'Late December: your best month, longest streak and what you skipped'],
  ['tax', 'Year-end tax check', 'Mid-March: gains to book under the yearly exemption, losses to set off, before 31 March'],
  ['away', 'While you\'re away', 'One reminder after 2 weeks without opening the app, one more after a month'],
]
// the money calendar: [id, label, repeats, days' notice]; months between repeats
const DATE_KINDS = [['card', 'Card bill', 'month', 3], ['insurance', 'Insurance', 'year', 15], ['emi', 'Loan EMI', 'month', 3], ['other', 'Other', 'once', 3]]
const EVERY = { once: 0, month: 1, quarter: 3, half: 6, year: 12 }
const SUB_KINDS = [['ott', 'OTT'], ['gym', 'Gym'], ['app', 'App'], ['cloud', 'Cloud'], ['other', 'Other']]
const POLICY_TYPES = [['life', 'Life'], ['health', 'Health'], ['vehicle', 'Vehicle'], ['home', 'Home'], ['other', 'Other']]
// net worth levels, each a badge (Portfolio.java LEVELS is the same list)
const LEVELS = [1e5, 5e5, 1e6, 2.5e6, 5e6, 1e7, 2e7, 5e7, 1e8]
const SYM_RE = /^[A-Z0-9&.\-]{1,20}$/
/** A holding's lots from a file: dated or not, quantity above 0, price 0 or more (or unknown); 200 at most.
 *  null when there are fewer than two (the holding's own qty / avg / date say it all then). */
function cleanLots(v) {
  const ok = (n) => typeof n === 'number' && Number.isFinite(n)
  const lots = (Array.isArray(v) ? v : []).filter((l) => l && ok(l.q) && l.q > 0 && (l.p == null || (ok(l.p) && l.p >= 0))).slice(0, 200)
    .map((l) => ({ d: normDate(l.d), q: l.q, p: l.p ?? null, ...(l.bonus ? { bonus: true } : {}) }))
  return lots.length > 1 ? lots : null
}
/** portfolio.json from an import or the device file -> only well-formed holdings and alerts. */
function cleanPortfolio(o) {
  const ok = (n) => typeof n === 'number' && Number.isFinite(n)
  const str = (v, n = 80) => typeof v === 'string' ? v.slice(0, n) : null
  const extra = (h) => ({ et: /^\d{1,12}$/.test(h.et || '') ? h.et : null, scr: /^\d{1,10}$/.test(String(h.scr ?? '')) ? String(h.scr) : null,
    isin: /^IN[A-Z0-9]{10}$/.test(h.isin || '') ? h.isin : null, kind: h.kind === 'mf' && /^\d{1,8}$/.test(String(h.code ?? '')) ? 'mf' : 'stock',
    code: h.kind === 'mf' && /^\d{1,8}$/.test(String(h.code ?? '')) ? String(h.code) : null })
  // portfolios: "main" always exists (everything from before portfolios lands there)
  const pfs = [{ id: 'main', name: 'My portfolio' }]
  for (const p of Array.isArray(o?.portfolios) ? o.portfolios : []) {
    const id = String(p?.id ?? ''), name = str(p?.name, 30)?.trim()
    if (id === 'main' && name) pfs[0].name = name
    else if (/^[a-z0-9]{1,12}$/.test(id) && name && !pfs.some((x) => x.id === id) && pfs.length < 20) pfs.push({ id, name })
  }
  const pfOf = (v) => pfs.some((x) => x.id === v) ? v : 'main'
  const holdings = (Array.isArray(o?.holdings) ? o.holdings : []).filter((h) => h && SYM_RE.test(h.sym) && ok(h.qty) && h.qty > 0 && (h.avg == null || (ok(h.avg) && h.avg >= 0)))
    .slice(0, 500).map((h) => { const pf = pfOf(h.pf), lots = cleanLots(h.lots)
      const base = { id: holdingId(pf, h.sym), pf, sym: h.sym, name: str(h.name) || h.sym, ...extra(h), qty: h.qty, avg: h.avg ?? null, date: normDate(h.date),
        ...(PICK_CLASSES.some(([c]) => c === h.cls) ? { cls: h.cls } : {}) }
      return lots ? withLots(base, lots) : base })
  // named watchlists ("main" always exists); a watched stock is one entry that belongs to one or more of them
  const watchlists = [{ id: 'main', name: 'Watchlist' }]
  for (const l of Array.isArray(o?.watchlists) ? o.watchlists : []) {
    const id = String(l?.id ?? ''), name = str(l?.name, 30)?.trim()
    if (id === 'main' && name) watchlists[0].name = name
    else if (/^[a-z0-9]{1,12}$/.test(id) && name && !watchlists.some((x) => x.id === id) && watchlists.length < 20) watchlists.push({ id, name })
  }
  const watch = (Array.isArray(o?.watch) ? o.watch : []).filter((w) => w && SYM_RE.test(w.sym) && (/^MF\d+$/.test(w.sym) ? w.kind === 'mf' && w.sym === `MF${w.code}` : true)).slice(0, 300)
    .map((w) => {
      const lists = (Array.isArray(w.lists) ? w.lists : []).filter((id, i, a) => watchlists.some((x) => x.id === id) && a.indexOf(id) === i)
      return { sym: w.sym, name: str(w.name) || w.sym, ...extra({ ...w, kind: /^MF\d+$/.test(w.sym) ? 'mf' : 'stock' }), lists: lists.length ? lists : ['main'] }
    }).filter((w, i, a) => a.findIndex((x) => x.sym === w.sym) === i)
  const syms = new Set([...holdings.map((h) => h.sym), ...watch.map((w) => w.sym)])
  const needsSym = (a) => ALERT_METRICS.find(([k]) => k === a.kind)?.[3] ?? ALERT_KINDS.find(([k]) => k === a.kind)?.[3]
  const alerts = (Array.isArray(o?.alerts) ? o.alerts : []).filter((a) => a && (levelAlertOk(a) || (ALERT_KINDS.some(([k]) => k === a.kind) && ok(a.value) && a.value > 0))
    && (!needsSym(a) || syms.has(a.sym))).slice(0, 50)
    .map((a) => ({ id: str(a.id, 40) || `a${Math.round(a.value)}`, kind: a.kind, value: a.value, sym: SYM_RE.test(a.sym || '') ? a.sym : null,
      ...(levelAlertOk(a) ? { mode: a.mode, value2: ZONE_MODES.has(a.mode) ? a.value2 : null } : {}),
      repeat: !!a.repeat, start: ok(a.start) ? a.start : null, created: ok(a.created) ? a.created : 0,
      pf: !needsSym(a) && a.pf && a.pf !== 'all' && pfs.some((x) => x.id === a.pf) ? a.pf : null })) // a portfolio alert on one portfolio, or (null) on all
  const date = (d) => normDate(d) && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null, pfx = (v) => pfs.some((x) => x.id === v) ? v : 'main'
  const actions = (Array.isArray(o?.actions) ? o.actions : []).filter((x) => x && SYM_RE.test(x.sym) && actionFactor(x.kind, x.a, x.b) && date(x.d)).slice(-200)
    .map((x) => ({ id: str(x.id, 40) || `c${x.d}${x.sym}`, pf: pfx(x.pf), sym: x.sym, kind: x.kind, a: x.a, b: x.b, d: x.d,
      prev: x.prev && ok(x.prev.qty) && x.prev.qty > 0 ? { qty: x.prev.qty, avg: ok(x.prev.avg) ? x.prev.avg : null, date: normDate(x.prev.date), lots: cleanLots(x.prev.lots) } : null }))
  const divs = (Array.isArray(o?.divs) ? o.divs : []).filter((x) => x && SYM_RE.test(x.sym) && ok(x.amt) && x.amt > 0 && date(x.d)).slice(-2000)
    .map((x) => ({ id: str(x.id, 40) || `d${x.d}${x.sym}`, pf: pfx(x.pf), sym: x.sym, d: x.d, amt: x.amt, dps: ok(x.dps) && x.dps > 0 ? x.dps : null }))
  const sells = (Array.isArray(o?.sells) ? o.sells : []).filter((x) => x && SYM_RE.test(x.sym) && ok(x.q) && x.q > 0 && ok(x.p) && x.p >= 0 && date(x.d)).slice(-2000)
    .map((x) => ({ id: str(x.id, 40) || `s${x.d}${x.sym}`, pf: pfx(x.pf), sym: x.sym, name: str(x.name) || x.sym, ...extra(x), d: x.d, q: x.q, p: x.p,
      buys: (Array.isArray(x.buys) ? x.buys : []).filter((l) => l && ok(l.q) && l.q > 0 && (l.p == null || (ok(l.p) && l.p >= 0))).slice(0, 200).map((l) => ({ d: normDate(l.d), q: l.q, p: l.p ?? null, ...(l.bonus ? { bonus: true } : {}) })) }))
  // upcoming events (filings' dates) for the job's day-before reminder
  const events = (Array.isArray(o?.events) ? o.events : []).filter((x) => x && SYM_RE.test(x.sym) && date(x.d) && typeof x.kind === 'string').slice(0, 100)
    .map((x) => ({ sym: x.sym, kind: x.kind.slice(0, 30), d: x.d, title: str(x.title, 120) || '' }))
  // net worth items (everything beyond holdings), 100 at most
  // money lent (dir 'to') or borrowed ('from'); one that counts in net worth is an item there too (id 'lent:<id>'), made here
  const lent = (Array.isArray(o?.lent) ? o.lent : []).filter((x) => x && str(x.id, 30) && str(x.name, 40)?.trim() && ok(x.amt) && x.amt > 0 && date(x.d)).slice(-200)
    .map((x) => ({ id: str(x.id, 30), dir: x.dir === 'from' ? 'from' : 'to', name: str(x.name, 40).trim(), amt: x.amt, d: x.d, by: date(x.by) || null, nw: x.nw === true, paid: (Array.isArray(x.paid) ? x.paid : []).filter((p) => p && date(p.d) && ok(p.amt) && p.amt > 0).slice(-100).map((p) => ({ d: p.d, amt: p.amt })) }))
  const lentItems = lent.filter((x) => x.nw && lentLeft(x) > 0).map((x) => ({ id: `lent:${x.id}`, kind: x.dir === 'to' ? 'other' : 'loan', name: x.dir === 'to' ? `${x.name} owes you` : `You owe ${x.name}`, value: lentLeft(x) }))
  const assets = [...(Array.isArray(o?.assets) ? o.assets : []).filter((a) => !String(a?.id ?? '').startsWith('lent:')), ...lentItems].filter((a) => a && ASSET_KINDS.some(([k]) => k === a.kind) && ok(a.value) && a.value >= 0).slice(0, 100)
    .map((a) => isThing(a) ? {
      id: str(a.id, 40) || `n${a.kind}${Math.round(a.value)}`, pf: pfx(a.pf), kind: 'thing', name: str(a.name, 40)?.trim() || kindOf('thing')[1], value: a.value, d: date(a.d) || date(a.bought) || null,
      type: THING_TYPES.some(([t]) => t === a.type) ? a.type : 'other', cost: ok(a.cost) && a.cost > 0 ? a.cost : a.value, bought: date(a.bought) || date(a.d) || null,
      dep: ok(a.dep) && a.dep >= 0 && a.dep <= 100 ? a.dep : thingDep(a.type), rate: null, maturity: null, ref: null, cls: null, liquid: false, emi: null, sip: null, adds: [],
    } : ({ id: str(a.id, 40) || `n${a.kind}${Math.round(a.value)}`, pf: pfx(a.pf), kind: a.kind, name: str(a.name, 40)?.trim() || kindOf(a.kind)[1], value: a.value, d: date(a.d) || null,
      rate: ok(a.rate) && a.rate > 0 && a.rate < 50 ? a.rate : null, maturity: date(a.maturity) || null, ref: ok(a.ref) && a.ref > 0 ? a.ref : null,
      cls: PICK_CLASSES.some(([c]) => c === a.cls) ? a.cls : null, liquid: a.liquid === true,
      emi: kindOf(a.kind)[3] && ok(a.emi) && a.emi > 0 ? a.emi : null, // loans: the monthly instalment (projection)
      // a monthly contribution (amount, day of the month, first month) and what went in: monthly ones (sip: true,
      // amt 0 = that month skipped) and one-time additions; 600 at most (50 years of months)
      sip: a.sip && ok(a.sip.amt) && a.sip.amt > 0 && Number.isInteger(a.sip.day) && a.sip.day >= 1 && a.sip.day <= 31 && /^\d{4}-\d{2}$/.test(a.sip.from || '')
        ? { amt: a.sip.amt, day: a.sip.day, from: a.sip.from } : null,
      adds: (Array.isArray(a.adds) ? a.adds : []).filter((x) => x && date(x.d) && ok(x.amt) && x.amt >= 0).slice(-600)
        .map((x) => ({ d: x.d, amt: x.amt, sip: x.sip === true, ...(ok(x.ref) && x.ref > 0 ? { ref: x.ref } : {}) })) }))
  // 31 Jan 2018 values (grandfathering), fetched or typed, per symbol
  const fmv = Object.fromEntries(Object.entries(o?.fmv && typeof o.fmv === 'object' ? o.fmv : {}).filter(([k, v]) => SYM_RE.test(k) && ok(v) && v > 0).slice(0, 500))
  // where each value came from: 'bse' (the bundled 31 Jan 2018 table), 'feed' (price feed, split / bonus adjusted), 'typed'
  const fmvSrc = Object.fromEntries(Object.entries(o?.fmvSrc && typeof o.fmvSrc === 'object' ? o.fmvSrc : {}).filter(([k, v]) => k in fmv && ['bse', 'feed', 'typed'].includes(v)))
  return { v: 1, hide: o?.hide === true, hideNw: o?.hideNw === true, plan: cleanPlan(o?.plan), watchlists, fmv, fmvSrc, imported: ok(o?.imported) ? o.imported : null, assets, updates: o?.updates !== false, portfolios: pfs, holdings, watch, alerts, actions, divs, sells, events, notify: NOTIFY.some(([k]) => k === o?.notify) ? o.notify : 'hourly', filings: o?.filings !== false,
    // the daily goal reminder (off until asked for), the payday one, and one spending total a day (400 days)
    // the evening "how much did you spend?" (off until asked for), the daily spending limit, and the last widget tap applied
    evening: { on: o?.evening?.on === true, at: /^([01]\d|2[0-3]):[0-5]\d$/.test(o?.evening?.at || '') ? (o.evening.at > '23:30' ? '23:30' : o.evening.at) : '21:00' },
    // freedom days: what a day costs (typed); the wish freezer: frozen until a date, then bought or skipped
    perDay: ok(o?.perDay) && o.perDay > 0 ? o.perDay : null,
    wishes: (Array.isArray(o?.wishes) ? o.wishes : []).filter((x, i, all) => x && str(x.id, 40) && str(x.name, 40)?.trim() && ok(x.amt) && x.amt > 0 && date(x.until) && all.findIndex((y) => y?.id === x.id) === i).slice(-500)
      .map((x) => ({ id: str(x.id, 40), name: str(x.name, 40).trim(), amt: x.amt, until: x.until, done: ['buy', 'skip'].includes(x.done) ? x.done : null, on: date(x.on) || null })),
    // games: opened envelopes (n of 1-100, saved to item `to`), extra loan payments (hp: the balance before), weekly
    // spending guesses (w: the Monday), the payday split (jars: 'bills', 'fun', 'savings' or 'g:<goal name>')
    envelopes: Number.isInteger(o?.envelopes?.seed) && o.envelopes.seed > 0 ? { seed: o.envelopes.seed, open: (Array.isArray(o.envelopes.open) ? o.envelopes.open : [])
      .filter((x, i, all) => x && Number.isInteger(x.n) && x.n >= 1 && x.n <= 100 && date(x.d) && all.findIndex((y) => y?.n === x.n) === i).map((x) => ({ n: x.n, d: x.d, to: str(x.to, 40) })) } : null,
    hits: (Array.isArray(o?.hits) ? o.hits : []).filter((x) => x && str(x.id, 40) && str(x.a, 40) && date(x.d) && ok(x.amt) && x.amt > 0 && ok(x.hp) && x.hp > 0).slice(-500)
      .map((x) => ({ id: str(x.id, 40), a: str(x.a, 40), d: x.d, amt: x.amt, saved: ok(x.saved) && x.saved >= 0 ? x.saved : null, hp: x.hp })),
    guess: { on: o?.guess?.on === true, weeks: [...new Map((Array.isArray(o?.guess?.weeks) ? o.guess.weeks : []).filter((x) => x && date(x.w) && ok(x.amt) && x.amt > 0).map((x) => [x.w, { w: x.w, amt: x.amt }])).values()]
      .sort((a, b) => a.w < b.w ? -1 : 1).slice(-60) },
    split: ok(o?.split?.salary) && o.split.salary > 0 ? { salary: o.split.salary, jars: (Array.isArray(o.split.jars) ? o.split.jars : [])
      .filter((x, i, all) => x && (['bills', 'fun', 'savings'].includes(x.k) || /^g:./s.test(str(x.k, 44) || '')) && ok(x.amt) && x.amt > 0 && all.findIndex((y) => y?.k === x.k) === i).slice(0, 20).map((x) => ({ k: str(x.k, 44), amt: x.amt })) } : null,
    // take-home a month and hours a week (a price in hours of work); net worth levels reached (null: never looked; on null: before that)
    work: ok(o?.work?.pay) && o.work.pay > 0 && ok(o.work.hours) && o.work.hours >= 1 && o.work.hours <= 120 ? { pay: o.work.pay, hours: o.work.hours } : null,
    levels: Array.isArray(o?.levels) ? LEVELS.map((a) => o.levels.find((x) => x?.a === a)).filter(Boolean).map((x) => ({ a: x.a, on: date(x.on) || null })) : null,
    // the money check-up: pay and spending a month, whether anyone depends on it; tax numbers; fund fees typed in
    lent, me: { income: ok(o?.me?.income) && o.me.income > 0 ? o.me.income : null, spend: ok(o?.me?.spend) && o.me.spend > 0 ? o.me.spend : null, family: o?.me?.family !== false },
    itr: Object.fromEntries(['salary', 'other', 'tds', 'c80', 'd80', 'nps', 'home', 'hra'].map((k) => [k, ok(o?.itr?.[k]) && o.itr[k] > 0 ? o.itr[k] : null])),
    fees: Object.fromEntries(Object.entries(o?.fees && typeof o.fees === 'object' ? o.fees : {}).filter(([k, v]) => SYM_RE.test(k) && ok(v) && v >= 0 && v < 5).slice(0, 200)),
    // money calendar: dates you added (d: the first one, done: the last one dealt with, a: the loan or card it's for), what's
    // done of the automatic ones; subscriptions; the family file (no passwords or PINs)
    dates: (Array.isArray(o?.dates) ? o.dates : []).filter((x) => x && str(x.id, 40) && str(x.name, 40)?.trim() && date(x.d)).slice(0, 100)
      .map((x) => ({ id: str(x.id, 40), kind: DATE_KINDS.some(([k]) => k === x.kind) ? x.kind : 'other', name: str(x.name, 40).trim(), d: x.d, every: x.every in EVERY ? x.every : 'once', amt: ok(x.amt) && x.amt > 0 ? x.amt : null,
        before: Number.isInteger(x.before) && x.before >= 1 && x.before <= 60 ? x.before : 3, auto: x.auto === true, done: date(x.done) || null, a: str(x.a, 40) })),
    calendar: { remind: o?.calendar?.remind !== false, tax: o?.calendar?.tax === true, done: Object.fromEntries(Object.entries(o?.calendar?.done && typeof o.calendar.done === 'object' ? o.calendar.done : {}).filter(([, v]) => date(v)).slice(-200)) },
    subs: (Array.isArray(o?.subs) ? o.subs : []).filter((x) => x && str(x.id, 40) && str(x.name, 40)?.trim() && ok(x.amt) && x.amt > 0).slice(0, 100)
      .map((x) => ({ id: str(x.id, 40), kind: SUB_KINDS.some(([k]) => k === x.kind) ? x.kind : 'other', name: str(x.name, 40).trim(), amt: x.amt, every: EVERY[x.every] > 0 ? x.every : 'month', d: date(x.d) || null, mark: ['keep', 'cancel', 'gone'].includes(x.mark) ? x.mark : null })),
    family: { exported: date(o?.family?.exported) || null,
      people: (Array.isArray(o?.family?.people) ? o.family.people : []).filter((x) => x && str(x.id, 40) && str(x.name, 40)?.trim()).slice(0, 30).map((x) => ({ id: str(x.id, 40), name: str(x.name, 40).trim(), rel: str(x.rel, 40) || '', phone: str(x.phone, 20) || '' })),
      info: Object.fromEntries(Object.entries(o?.family?.info && typeof o.family.info === 'object' ? o.family.info : {}).filter(([k, v]) => k.length <= 44 && v && typeof v === 'object').slice(0, 150).map(([k, v]) => [k, { nominee: str(v.nominee, 60) || '', where: str(v.where, 80) || '', note: str(v.note, 200) || '' }])),
      policies: (Array.isArray(o?.family?.policies) ? o.family.policies : []).filter((x) => x && str(x.id, 40) && str(x.name, 40)?.trim()).slice(0, 50).map((x) => ({ id: str(x.id, 40), type: POLICY_TYPES.some(([k]) => k === x.type) ? x.type : 'other', name: str(x.name, 40).trim(), company: str(x.company, 60) || '', number: str(x.number, 40) || '',
        nominee: str(x.nominee, 60) || '', phone: str(x.phone, 20) || '', cover: ok(x.cover) && x.cover > 0 ? x.cover : null, amt: ok(x.amt) && x.amt > 0 ? x.amt : null, d: date(x.d) || null, every: EVERY[x.every] > 0 ? x.every : 'year', done: date(x.done) || null })) },
    dayLimit: ok(o?.dayLimit) && o.dayLimit > 0 ? o.dayLimit : null, tapSeen: Number.isSafeInteger(o?.tapSeen) && o.tapSeen > 0 ? o.tapSeen : 0,
    daily: { on: o?.daily?.on === true, at: /^([01]\d|2[0-3]):[0-5]\d$/.test(o?.daily?.at || '') ? (o.daily.at > '23:30' ? '23:30' : o.daily.at) : '09:00' },
    payday: o?.payday && Number.isInteger(o.payday.day) && o.payday.day >= 1 && o.payday.day <= 31 && ok(o.payday.amt) && o.payday.amt > 0
      ? { day: o.payday.day, amt: o.payday.amt, goal: cleanPlan(o?.plan).goals.some((g) => g.name === o.payday.goal) ? o.payday.goal : null } : null,
    spends: [...new Map((Array.isArray(o?.spends) ? o.spends : []).filter((x) => x && date(x.d) && ok(x.amt) && x.amt >= 0).map((x) => [x.d, { d: x.d, amt: x.amt }])).values()]
      .sort((a, b) => a.d < b.d ? -1 : 1).slice(-400),
    nudges: Object.fromEntries(NUDGES.map(([k]) => [k, o?.nudges?.[k] !== false])),
    // what the job needs for the check-ins, written by the page: the day the app was last opened, net worth
    // outside holdings (the job adds its live holdings value) and the balances due for an update
    engage: { opened: date(o?.engage?.opened) || null, rest: ok(o?.engage?.rest) ? Math.round(o.engage.rest) : null,
      things: ok(o?.engage?.things) && o.engage.things > 0 ? Math.round(o.engage.things) : 0, // the part of rest that's things you own
      // the calendar's dates for the next year, for the job's reminders
      cal: (Array.isArray(o?.engage?.cal) ? o.engage.cal : []).filter((x) => x && str(x.key, 60) && str(x.name, 60) && date(x.d)).slice(0, 300)
        .map((x) => ({ key: str(x.key, 60), name: str(x.name, 60), kind: str(x.kind, 12) || 'other', d: x.d, amt: ok(x.amt) && x.amt > 0 ? x.amt : 0, before: Number.isInteger(x.before) && x.before > 0 ? x.before : 3, auto: x.auto === true, cancel: x.cancel === true })),
      stale: (Array.isArray(o?.engage?.stale) ? o.engage.stale : []).map((x) => str(x, 40)).filter(Boolean).slice(0, 5),
      // the savings streak: n months, unbroken through a month, and the first day one of the savings is due
      streak: Number.isInteger(o?.engage?.streak?.n) && o.engage.streak.n > 0 && /^\d{4}-\d{2}$/.test(o.engage.streak.through || '') && o.engage.streak.day >= 1 && o.engage.streak.day <= 31
        ? { n: o.engage.streak.n, through: o.engage.streak.through, day: o.engage.streak.day } : null,
      // the goal a 10% higher SIP brings nearer: months sooner, the monthly amount now
      sip: str(o?.engage?.sip?.name, 60) && Number.isInteger(o.engage.sip.months) && o.engage.sip.months > 0 && ok(o.engage.sip.amt) && o.engage.sip.amt > 0
        ? { name: str(o.engage.sip.name, 60), months: o.engage.sip.months, amt: o.engage.sip.amt } : null,
      // dated goals for the deadline check-in: have = fixed + the job's live value of portfolios pfs (whole: net worth)
      goals: (Array.isArray(o?.engage?.goals) ? o.engage.goals : []).filter((g) => g && str(g.name, 60) && date(g.on) && ok(g.amount) && g.amount > 0).slice(0, 12)
        .map((g) => ({ name: str(g.name, 60), on: g.on, amount: g.amount, fixed: ok(g.fixed) ? Math.round(g.fixed) : 0,
          pfs: (Array.isArray(g.pfs) ? g.pfs : []).map((x) => str(x, 40)).filter(Boolean).slice(0, 20), ...(g.whole === true ? { whole: true } : {}) })) } }
}

// ---- app updates: the newest published "mobile-vX.Y" release of this repo vs the installed version. Only
// main versions compare: a dev build (3.3-dev.2) is never told to "update" to 3.3, only to 3.4 and later. ----
const UPDATE_REPO = 'Karthik002002/Stoklore'
const RELEASES_API = `https://api.github.com/repos/${UPDATE_REPO}/releases?per_page=20`
// main versions are major.minor or major.minor.patch (a missing patch is 0); a "-dev.N" suffix is ignored
const verParts = (v) => { const m = String(v || '').match(/^v?(\d+)\.(\d+)(?:\.(\d+))?/); return m ? [+m[1], +m[2], +(m[3] || 0)] : [] }
/** Is main version `latest` newer than the installed `installed` ("3.3.1" vs "3.3-dev.2" -> true)? */
function newerVersion(latest, installed) {
  const a = verParts(latest), b = verParts(installed)
  if (!a.length) return false
  if (!b.length) return true
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}
/** GitHub's releases JSON -> the newest published mobile release { version, url, apk, notes }, or null. Only
 *  this repo's own release pages and downloads are accepted. */
function latestRelease(list) {
  const page = new RegExp(`^https://github\\.com/${UPDATE_REPO}/releases/`)
  return (Array.isArray(list) ? list : [])
    .filter((r) => r && !r.draft && !r.prerelease && /^mobile-v\d+\.\d+(\.\d+)?$/.test(r.tag_name || '') && page.test(r.html_url || ''))
    .map((r) => ({ version: r.tag_name.slice(8), url: r.html_url, notes: String(r.body || ''), published: r.published_at || null,
      apk: (r.assets || []).map((a) => a?.browser_download_url || '').find((u) => /\.apk$/i.test(u) && page.test(u)) || null }))
    .sort((a, b) => newerVersion(a.version, b.version) ? -1 : newerVersion(b.version, a.version) ? 1 : 0)[0] || null
}

// ---- treemap: squarified layout (Bruls, Huizing & van Wijk) - rectangles close to square, biggest first ----
/** values -> [{ i, x, y, w, h }] filling the w x h box at (x, y), area proportional to value (<= 0 left out).
 *  Biggest first unless keepOrder (a sorted heatmap: the given order runs top-left to bottom-right). */
function squarify(values, x, y, w, h, keepOrder = false) {
  const items = values.map((v, i) => ({ v: Math.max(+v || 0, 0), i })).filter((d) => d.v > 0)
  if (!keepOrder) items.sort((a, b) => b.v - a.v)
  const total = items.reduce((s, d) => s + d.v, 0)
  if (!total || w <= 0 || h <= 0) return []
  for (const d of items) d.a = (d.v * w * h) / total
  const out = []
  let row = []
  const worst = (r, side) => {
    const s = r.reduce((t, d) => t + d.a, 0), mx = Math.max(...r.map((d) => d.a)), mn = Math.min(...r.map((d) => d.a))
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn))
  }
  const layout = (r) => {
    const s = r.reduce((t, d) => t + d.a, 0)
    if (w >= h) { const cw = s / h; let cy = y; for (const d of r) { const ch = d.a / cw; out.push({ i: d.i, x, y: cy, w: cw, h: ch }); cy += ch } x += cw; w -= cw }
    else { const ch = s / w; let cx = x; for (const d of r) { const cw = d.a / ch; out.push({ i: d.i, x: cx, y, w: cw, h: ch }); cx += cw } y += ch; h -= ch }
  }
  for (const d of items) {
    const side = Math.min(w, h)
    if (!row.length || worst([...row, d], side) <= worst(row, side)) row.push(d)
    else { layout(row); row = [d] }
  }
  if (row.length) layout(row)
  return out
}

// ---- statements: a CAS PDF's text -> holdings. Works on the text, not a layout: every ISIN starts a
// block that runs to the next ISIN, and the block's holding is the first three numbers in it where
// units x price = value (within 0.5%) - true in CDSL, NSDL and CAMS / KFintech statements alike,
// whatever columns sit between (face value, free / lent balance, dates). A zero balance has no such
// triple and drops out. CAMS' "Total Cost Value" gives the average cost; demat statements carry none. ----
const ISIN_G = /\b(IN[EF][A-Z0-9]{8}\d)\b/g
/** pdf.js text items per page -> lines, top to bottom, left to right. */
function pdfLines(pages) {
  const out = []
  for (const items of pages) {
    const rows = [] // items on one baseline differ by a point or two: join neighbours within 2.5pt
    for (const it of items.filter((i) => i.str && i.str.trim()).sort((a, b) => b.y - a.y)) {
      const row = rows.at(-1)
      if (row && row.y - it.y <= 2.5) row.items.push(it); else rows.push({ y: it.y, items: [it] })
    }
    for (const r of rows) out.push(r.items.sort((a, b) => a.x - b.x).map((i) => i.str.trim()).join(' '))
  }
  return out
}
const numTokens = (t) => [...t.matchAll(/(?<![\w./-])-?\d[\d,]*(?:\.\d+)?(?![\w/-])/g)].map((m) => parseNum(m[0])).filter((v) => v != null)
function casHoldings(lines) {
  const marks = []
  lines.forEach((l, i) => { for (const m of l.matchAll(ISIN_G)) marks.push({ i, isin: m[1] }) })
  const by = new Map()
  marks.forEach((mk, k) => {
    const end = Math.min(marks[k + 1]?.i ?? lines.length, mk.i + 8)
    const first = lines[mk.i].slice(lines[mk.i].indexOf(mk.isin) + mk.isin.length)
    const block = [first, ...lines.slice(mk.i + 1, Math.max(end, mk.i + 1))].join(' ').replace(/(?:ISIN|Folio)\s*(?:No\.?)?\s*:?/gi, ' ')
    const nums = numTokens(block)
    let hit = null
    for (let a = 0; a < nums.length && !hit; a++) for (let b = a + 1; b < nums.length && !hit; b++) for (let c = b + 1; c < nums.length && !hit; c++) {
      const [u, p, v] = [nums[a], nums[b], nums[c]]
      if (u > 0 && p > 0 && v > 0 && Math.abs(u * p - v) <= Math.max(1, v * 0.005)) hit = { units: u, price: p, value: v }
    }
    if (!hit) return
    const cost = parseNum((block.match(/cost\s*value\s*:?\s*(?:INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i) || [])[1])
    // the name: the ISIN line before / after the ISIN, without numbers and statement furniture
    const line = lines[mk.i].replace(mk.isin, ' ')
    const name = line.replace(/(\s+-?[\d,]+(?:\.\d+)?)+\s*$/, ' ') // the row's numeric columns, keeping "NIFTY 50"
      .replace(/\(Advisor[^)]*\)|Registrar\s*:.*$|\bISIN\s*:?|-\s*EQUITY SHARES?|\bNEW\b/gi, ' ')
      .replace(/\s+-\s*$|^\s*-\s+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\s*-$/, '')
    const o = by.get(mk.isin)
    if (o) { o.units += hit.units; o.value += hit.value; o.cost = o.cost != null && cost != null ? o.cost + cost : null }
    else by.set(mk.isin, { isin: mk.isin, name, units: hit.units, price: hit.price, value: hit.value, cost: cost ?? null })
  })
  return [...by.values()].map((h) => ({ ...h, avg: h.cost != null && h.units ? h.cost / h.units : null, kind: h.isin.startsWith('INF') ? 'mf' : 'stock' }))
}
/** AMFI's NAVAll.txt -> Map(ISIN -> { code, name, nav, date }), both ISIN columns. */
function parseAmfiNav(text) {
  const out = new Map()
  for (const line of String(text || '').split(/\r?\n/)) {
    const f = line.split(';')
    if (f.length < 6 || !/^\d+$/.test(f[0].trim())) continue
    const nav = parseNum(f.at(-2)), name = [f[3], f.length >= 8 ? f[4] : ''].map((x) => (x || '').trim()).filter(Boolean).join(' - ')
    for (const isin of [f[1], f[2]]) if (/^INF[A-Z0-9]{9}$/.test((isin || '').trim())) out.set(isin.trim(), { code: f[0].trim(), name, nav, date: f.at(-1).trim() })
  }
  return out
}
// ---- mutual funds: search (AMFI's daily file, on the phone) and a fund's history (mfapi) ----
const words = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean)
/** How well `q` fits: every word typed must start a word of `title` or `more`. 0 = the title starts with it, 1 = all in
 *  the title, 2 = some only in `more`, null = no. */
function matchRank(q, title, more = '') {
  const qs = words(q), ts = words(title), ms = words(more)
  if (!qs.length) return null
  if (ts.join(' ').startsWith(qs.join(' '))) return 0
  if (qs.every((w) => ts.some((t) => t.startsWith(w)))) return 1
  return qs.every((w) => ts.some((t) => t.startsWith(w)) || ms.some((t) => t.startsWith(w))) ? 2 : null
}
/** AMFI's NAVAll.txt -> funds [{ name, house, cat, plans: [{ code, plan, option, nav, date }] }], one per fund with all its
 *  plans. Schemes whose NAV stopped 45+ days before the file's newest (matured, merged) are left out. */
function parseFunds(text) {
  const by = new Map()
  let house = '', cat = '', newest = 0
  for (const line of String(text || '').split(/\r?\n/)) {
    const f = line.split(';')
    if (f.length < 6) {
      const l = line.trim(), m = l.match(/^[^(]*Schemes?\s*\((.*)\)$/i)
      if (m) cat = m[1].split(' - ').pop().trim(); else if (/mutual fund$/i.test(l)) house = l
      continue
    }
    const code = f[0].trim(), nav = parseNum(f.at(-2)), at = Date.parse(`${f.at(-1).trim().replace(/-/g, ' ')} UTC`), name = (f[3] || '').trim()
    if (!/^\d{1,8}$/.test(code) || !(nav > 0) || Number.isNaN(at) || !name) continue
    newest = Math.max(newest, at)
    const key = `${house}|${name.toLowerCase()}`
    if (!by.has(key)) by.set(key, { name, house, cat, plans: [] })
    by.get(key).plans.push({ code, plan: f.length >= 8 ? f[4].trim() : '', option: f.length >= 8 ? f[5].trim() : '', nav, date: new Date(at).toISOString().slice(0, 10) })
  }
  const from = new Date(newest - 45 * DAY).toISOString().slice(0, 10), out = []
  for (const g of by.values()) { g.plans = g.plans.filter((p) => p.date >= from).sort((a, b) => planRank(a) - planRank(b)); if (g.plans.length) out.push(g) }
  return out
}
const planText = (p) => [p.plan, p.option].filter((x) => x && x !== '-').map((x) => x.replace(/\s+(plan|option)$/i, '')).join(' · ')
const PLAN_WORDS = new Set(['direct', 'regular', 'growth', 'idcw', 'dividend', 'plan', 'option', 'mutual', 'fund', 'funds', 'mf'])
/** Direct before regular, growth before payouts - unless the words typed ask for the other one. */
function planRank(p, typed = []) {
  const t = `${p.plan} ${p.option} ${p.name || ''}`.toLowerCase(), reg = typed.includes('regular'), pay = typed.includes('idcw') || typed.includes('dividend')
  return (/direct/.test(t) === reg ? 2 : 0) + (/growth/.test(t) === pay ? 1 : 0)
}
/** Funds matching `q`, best first. Words like "direct" or "fund" choose the plan (its `plans` order) instead of filtering. */
function searchFunds(funds, q) {
  const typed = words(q), core = typed.filter((w) => !PLAN_WORDS.has(w)), ask = (core.length ? core : typed).join(' ')
  return funds.map((g) => ({ g, r: matchRank(ask, g.name, `${g.house} ${g.cat}`) })).filter((x) => x.r != null)
    .sort((a, b) => a.r - b.r || a.g.name.length - b.g.name.length || a.g.name.localeCompare(b.g.name))
    .map(({ g }) => ({ ...g, plans: [...g.plans].sort((a, b) => planRank(a, typed) - planRank(b, typed)) }))
}
/** mfapi's [{ date: dd-mm-yyyy, nav }] newest first -> [{ d: YYYY-MM-DD, nav }] oldest first. */
const fundNavs = (data) => (Array.isArray(data) ? data : []).map((x) => ({ d: String(x?.date || '').split('-').reverse().join('-'), nav: parseNum(x?.nav) }))
  .filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.d) && x.nav > 0).sort((a, b) => a.d < b.d ? -1 : 1)
const FUND_RANGES = { '1M': 31, '6M': 183, '1Y': 366, '3Y': 1096, '5Y': 1827, Max: Infinity }
function fundBars(navs, range) {
  if (!navs.length) return []
  const from = dayMs(navs.at(-1).d) - FUND_RANGES[range] * DAY
  return navs.filter((x) => dayMs(x.d) >= from).map((x) => ({ t: dayMs(x.d) / 1000, o: x.nav, h: x.nav, l: x.nav, c: x.nav, v: 0 }))
}
/** [[label, %]] to the last NAV; a year and longer are per year. null where the fund isn't that old. */
function fundReturns(navs) {
  const last = navs.at(-1)
  if (!last) return []
  const back = (months) => { const [y, m, d] = last.d.split('-').map(Number), t = new Date(Date.UTC(y, m - 1 - months, 1)); t.setUTCDate(Math.min(d, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate())); return t.toISOString().slice(0, 10) }
  return [['1 month', 1], ['6 months', 6], ['1 year', 12], ['3 years', 36], ['5 years', 60], ['10 years', 120]].map(([k, m]) => {
    const d = back(m), then = navs[0].d <= d ? navs.filter((x) => x.d <= d).at(-1) : null
    return [m > 12 ? `${k}, a year` : k, then ? (Math.pow(last.nav / then.nav, m >= 12 ? 12 / m : 1) - 1) * 100 : null]
  })
}
// ---- the search screen's places to go: [id, title, what it is, icon, route, other words, what to tap (or #section) there] ----
const PLACES = [
  ['feed', 'Feed', 'Today, one card at a time', 'feed', 'feed', 'home news cards'],
  ['markets', 'Markets', 'Indices, watchlists, movers', 'markets', 'markets', 'breadth gainers losers filings events'],
  ['watchlist', 'Watchlists', 'On Markets', 'star', 'markets', 'watch starred'],
  ['sectors', 'Sectors', 'Every NSE stock by sector', 'sectors', 'sectors', 'heatmap industry'],
  ['portfolio', 'Portfolio', 'Your holdings', 'wallet', 'holdings/pf', 'wealth holdings stocks funds pnl profit'],
  ['networth', 'Net worth', 'Everything you own and owe', 'wallet', 'holdings/nw', 'wealth assets loans epf ppf nps gold property streak'],
  ['goals', 'Goals', 'What you\'re saving for', 'wallet', 'holdings/goals', 'wealth target house spending fire retirement'],
  ['statement', 'Statement', 'All the money you\'ve put in', 'repeat', 'statement/all', 'contributions sip history passbook'],
  ['projection', 'Projection', 'Where your net worth could go', 'trend', 'projection', 'forecast monte carlo crash retirement financial independence fire'],
  ['returns', 'Returns', 'XIRR against the Nifty 50', 'trend', 'reports/returns', 'reports xirr performance benchmark'],
  ['tax', 'Tax', 'Capital gains and the ITR export', 'wallet', 'reports/tax', 'reports ltcg stcg 112a harvest itr'],
  ['dividends', 'Dividends', 'Received and expected', 'wallet', 'reports/dividends', 'reports income payout'],
  ['actions', 'Splits & bonuses', 'Corporate actions', 'repeat', 'reports/actions', 'reports corporate split bonus'],
  ['settings', 'Settings', 'Theme, notifications, data', 'gear', 'settings', 'preferences options'],
  ['appearance', 'Theme', 'Settings', 'palette', 'settings/appearance', 'appearance dark light template'],
  ['colours', 'Custom colours', 'Settings', 'palette', 'settings/colours', 'colors appearance'],
  ['fonts', 'Fonts & text size', 'Settings', 'type', 'settings/fonts', 'zoom typeface'],
  ['charts', 'Charts & refresh', 'Settings', 'markets', 'settings/chart', 'candles line range auto-refresh reload'],
  ['feedset', 'Feed filter & templates', 'Settings', 'feed', 'settings/feed', 'cards seen'],
  ['notify', 'Notifications', 'Settings', 'bell', 'settings/notify', 'reminders alerts check-ins payday daily'],
  ['privacy', 'Privacy', 'Settings', 'lock', 'settings/privacy', 'app lock fingerprint hide'],
  ['widgets', 'Widgets', 'Settings', 'widgets', 'settings/widgets', 'home screen'],
  ['data', 'Data & backup', 'Settings', 'save', 'settings/data', 'import export csv excel cas broker sync restore erase delete'],
  ['about', 'About', 'Settings', 'info', 'settings/about', 'version credits updates request feature report problem bug feedback'],
  ['addholding', 'Add a holding', 'A stock, ETF or mutual fund', 'plus', 'holdings/pf', 'buy new stock fund', '[data-h="add"]'],
  ['addasset', 'Add an asset or loan', 'To net worth', 'plus', 'holdings/nw', 'new bank fd epf ppf gold property credit card phone laptop car bike gadget vehicle things', '[data-r="nwadd"]'],
  ['addgoal', 'Add a goal', 'With an amount and a date', 'plus', 'holdings/goals', 'new saving target', '[data-p="goaladd"]'],
  ['spendask', 'Before you spend', 'A price in days of saving', 'wallet', 'holdings/goals', 'purchase afford', '[data-p="spendask"]'],
  ['freedom', 'Freedom days', 'How long you could live without a salary', 'wallet', 'holdings/goals', 'runway emergency fund salary job quit', '[data-p="freedom"]'],
  ['wish', 'Freeze a wish', 'Wait 7 days before buying', 'plus', 'holdings/goals', 'wish freezer impulse buy skip purchase', '[data-p="wishadd"]'],
  ['whatif', 'What if', 'Save more or retire earlier', 'trend', 'holdings/goals', 'slider retire scenario goal date sooner', '[data-p="whatif"]'],
  ['hours', 'Price in work hours', 'What a price costs in hours of your work', 'wallet', 'holdings/goals', 'hourly pay wage salary time', '[data-p="spendask"]'],
  ['habit', 'Small habit, big number', 'A little a day, for years', 'trend', 'games/habit', 'compound interest sip calculator daily'],
  ['race', 'Inflation race', 'FD, gold and stocks against rising prices', 'trend', 'games/race', 'inflation fd gold nifty real return'],
  ['levels', 'Net worth levels', 'Your badges', 'star', 'holdings/nw', 'badge reward lakh crore milestone', '#set-levels'],
  ['year', 'Your year in money', 'Best month, longest streak, total skipped', 'star', 'games/year', 'story december wrapped review reward'],
  ['money', 'Money check-up', 'Your money health score', 'star', 'money', 'health score financial fitness emergency fund savings rate'],
  ['cover', 'Insurance check', 'Is your cover enough?', 'lock', 'money/cover', 'life term health cover policy'],
  ['lent', 'Lent and borrowed', 'Who owes whom', 'wallet', 'money/lent', 'owe friend iou udhaar debt pay back'],
  ['xray', 'Portfolio X-ray', 'Overlap, fees and big bets', 'search', 'money/xray', 'fund overlap expense ratio fees concentration'],
  ['taxplan', 'Tax planner', 'Old or new regime', 'wallet', 'money/tax', '80c advance salary regime income'],
  ['decide', 'Big decisions', 'Rent or buy, prepay or invest', 'trend', 'money/decide', 'rent buy house home car used new prepay loan invest calculator'],
  ['calendar', 'Money calendar', 'Bills, renewals, EMIs and maturities', 'repeat', 'life/calendar', 'due date reminder card bill insurance emi advance tax fd maturity'],
  ['subs', 'Subscriptions', 'Keep or cancel', 'repeat', 'life/subs', 'leak ott gym app cloud renew membership'],
  ['family', 'Family file', 'Nominees, insurance and who to call', 'wallet', 'life/family', 'nominee emergency locked pdf will death'],
  ['games', 'Games', 'Saving games and challenges', 'wallet', 'games', 'challenge play fun'],
  ['envelopes', '100 envelopes', 'Save ₹50,500, one envelope at a time', 'wallet', 'games/envelopes', 'game challenge saving'],
  ['boss', 'Loan boss fight', 'Extra payments and the interest saved', 'wallet', 'games/boss', 'game prepay prepayment emi debt monster'],
  ['crash', 'Crash drill', 'Hold, sell or buy more?', 'trend', 'games/crash', 'game 2008 2020 market fall simulate'],
  ['guess', 'Guess your week', 'What did you spend?', 'wallet', 'games/guess', 'game spending recap'],
  ['split', 'Payday split', 'Salary into jars', 'wallet', 'games/split', 'game budget salary bills fun jar'],
  ['spendlog', 'Log spending', 'Today\'s total', 'plus', 'holdings/goals', 'expense spent', '[data-p="spendlog"]'],
  ['limit', 'Daily spending limit', 'Settings', 'wallet', 'settings/notify', 'budget cap quick spend widget', '[data-p="limit"]'],
  ['evening', 'Evening spending question', 'Settings', 'bell', 'settings/notify', 'notification reply ask spent today tile widget', '#set-spend'],
  ['alerts', 'Price alerts', 'Your alerts', 'trend', 'holdings/pf', 'notify above below', '[data-h="alerts"]'],
  ['hidepf', 'Hide or show portfolio amounts', 'Settings', 'eye', 'settings/privacy', 'mask privacy', '[data-h="hide:pf"]'],
  ['hidenw', 'Hide or show net worth amounts', 'Settings', 'eye', 'settings/privacy', 'mask privacy', '[data-h="hide:nw"]'],
  ['leaves', 'What leaves this phone', 'Privacy', 'eye', 'settings/privacy', 'network data sent tracking', '[data-act="pv-leaves"]'],
].map(([id, title, sub, icon, to, more, then]) => ({ id, title, sub, icon, to, more, then: then || null }))
/** Items ({ title, more }) matching `q`, best first; nothing for a single letter. */
const findPlaces = (items, q) => q.trim().length < 2 ? [] : items.map((x, i) => ({ x, i, r: matchRank(q, x.title, x.more) })).filter((m) => m.r != null).sort((a, b) => a.r - b.r || a.i - b.i).map((m) => m.x)
// ---- filings that matter to a holder (the job notifies on these; Portfolio.java keeps the same list) ----
const FILING_KINDS = [
  [/financial results|\bresults?\b/i, 'Results'], [/board meeting/i, 'Board meeting'], [/dividend/i, 'Dividend'], [/record date/i, 'Record date'],
  [/bonus/i, 'Bonus'], [/split|sub-?division/i, 'Split'], [/buy ?back/i, 'Buyback'], [/rights issue/i, 'Rights issue'],
  [/annual general meeting|\bagm\b/i, 'AGM'], [/merger|amalgamation|acquisition|demerger/i, 'Merger / acquisition'], [/credit rating/i, 'Credit rating'],
]
const FILING_NOISE = /newspaper|trading window|74\s*\(5\)|loss of share|duplicate share|compliances?-certificate|investor (meet|presentation)|analyst/i
/** "Hide amounts": rupee figures in a message (an alert from the job) become ₹ ••••; Portfolio.mask's twin. */
const MASK = '₹ ••••'
const maskMsg = (s, hide) => hide ? String(s ?? '').replace(/[−+-]?₹\s?[0-9][0-9,]*(\.[0-9]+)?/g, MASK) : s
const filingKind = (text) => FILING_NOISE.test(text || '') ? null : FILING_KINDS.find(([re]) => re.test(text || ''))?.[1] || null

// ---- fundamentals: screener.in's public company page (the web app's Fundamentals / Financials /
// Shareholding / Filings come from the same page). Parsed from a DOM Document, so DOMParser in the
// app and jsdom in test/smoke.cjs; only text and https links come out - nothing of the page is rendered.
const SCREENER = 'https://www.screener.in'
const screenerUrl = (sym) => `${SCREENER}/company/${encodeURIComponent(sym)}/consolidated/`
function parseScreener(doc) {
  const txt = (el) => (el?.textContent || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim()
  const link = (h) => { try { const u = new URL(h, SCREENER); return u.protocol === 'https:' ? u.href : null } catch { return null } }
  const lines = (el) => { // text keeping the page's line breaks, footnote markers dropped
    if (!el) return ''
    const c = el.cloneNode(true)
    c.querySelectorAll('sup').forEach((x) => x.remove())
    c.querySelectorAll('br').forEach((x) => x.replaceWith('\n'))
    c.querySelectorAll('p, li').forEach((x) => x.append('\n'))
    return (c.textContent || '').replace(/ /g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  }
  const table = (sel) => {
    const t = doc.querySelector(sel)
    if (!t) return null
    const periods = [...t.querySelectorAll('thead th')].slice(1).map(txt)
    const rows = [...t.querySelectorAll('tbody tr')].map((tr) => {
      const td = [...tr.querySelectorAll('td')], head = td[0]?.cloneNode(true)
      head?.querySelectorAll('.tooltip').forEach((x) => x.remove()) // "CFO/EBITDA" carries its explanation inline
      return { label: txt(head).replace(/\s*\+$/, ''), values: td.slice(1).map(txt) }
    }).filter((r) => r.label && r.values.some((v) => v) && !/^raw pdf$/i.test(r.label))
    return periods.length && rows.length ? { periods, rows } : null
  }
  const docsIn = (cls) => [...doc.querySelectorAll(`#documents .documents.${cls} li`)]
  const name = txt(doc.querySelector('h1'))
  return {
    name,
    ratios: [...doc.querySelectorAll('#top-ratios li')].map((li) => [txt(li.querySelector('.name')), txt(li.querySelector('.value'))]).filter(([n, v]) => n && v),
    about: lines(doc.querySelector('.company-profile .about')),
    keyPoints: lines(doc.querySelector('.company-profile .commentary')),
    pros: [...doc.querySelectorAll('#analysis .pros li')].map(txt).filter(Boolean),
    cons: [...doc.querySelectorAll('#analysis .cons li')].map(txt).filter(Boolean),
    quarters: table('#quarters table.data-table'), annual: table('#profit-loss table.data-table'),
    balance: table('#balance-sheet table.data-table'), cashflow: table('#cash-flow table.data-table'),
    ratiosTable: table('#ratios table.data-table'), shareholding: table('#quarterly-shp table'),
    growth: [...doc.querySelectorAll('#profit-loss table.ranges-table')].map((t) => ({
      title: txt(t.querySelector('th')), rows: [...t.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('td')].map(txt)).filter((r) => r.length === 2),
    })).filter((g) => g.title && g.rows.length),
    announcements: [...doc.querySelectorAll('#company-announcements-tab li')].map((li) => {
      const a = li.querySelector('a'), d = a?.querySelector('div'), title = a ? txt(a.cloneNode(true).childNodes[0]) || txt(a).replace(txt(d), '').trim() : ''
      return { title, detail: txt(d).replace(/^[^-]*-\s*/, ''), date: li.querySelector('time')?.getAttribute('datetime') || null, url: link(a?.getAttribute('href')) }
    }).filter((x) => x.title && x.url).slice(0, 25),
    allAnnouncements: link(doc.querySelector('#company-announcements-tab a.button')?.getAttribute('href')),
    reports: docsIn('annual-reports').map((li) => { const a = li.querySelector('a'); return { title: txt(a), url: link(a?.getAttribute('href')) } }).filter((x) => x.title && x.url),
    ratings: docsIn('credit-ratings').map((li) => { const a = li.querySelector('a'); return { title: txt(a), detail: txt(li).replace(txt(a), '').trim(), url: link(a?.getAttribute('href')) } }).filter((x) => x.title && x.url),
    concalls: docsIn('concalls').map((li) => ({
      when: txt(li.querySelector('div')), links: [...li.querySelectorAll('a')].map((a) => ({ title: txt(a), url: link(a.getAttribute('href')) })).filter((x) => x.title && x.url),
    })).filter((x) => x.when && x.links.length),
    standalone: [...doc.querySelectorAll('#quarters thead th')].some((th) => /\(S\)/.test(th.textContent || '')),
  }
}
/** The latest quarter against a year before and the quarter before: Sales / Revenue, Operating profit,
 *  Net profit, EPS, OPM (banks report Revenue and Financing profit). */
function resultsSummary(q) {
  if (!q?.periods?.length) return null
  const n = q.periods.length - 1, num = (v) => parseNum(String(v ?? '').replace('%', ''))
  const pick = (re) => q.rows.find((r) => re.test(r.label))
  const items = [[/^(sales|revenue)/i, 'Sales'], [/^(operating|financing) profit/i, 'Operating profit'], [/^net profit/i, 'Net profit'], [/^eps/i, 'EPS (₹)'], [/^(opm|financing margin)/i, 'OPM %']]
    .map(([re, label]) => {
      const r = pick(re); if (!r) return null
      const now = num(r.values[n]), yr = num(r.values[n - 4]), qt = num(r.values[n - 1]), pct = label.endsWith('%')
      const g = (a, b) => a == null || b == null || b === 0 ? null : pct ? a - b : ((a - b) / Math.abs(b)) * 100
      return { label, value: now, yoy: g(now, yr), qoq: g(now, qt), points: pct }
    }).filter((x) => x && x.value != null)
  const sa = (i) => /\(S\)/.test(q.periods[i] || '')
  // a YoY / QoQ across a switch to consolidated accounts compares two different bases
  return items.length ? { period: q.periods[n].replace(/\s*\(S\)$/, ''), standalone: sa(n), mixed: n >= 4 && (sa(n) !== sa(n - 4) || sa(n) !== sa(n - 1)), items } : null
}

// ---- headlines: ET Markets' public RSS (phase 2). Title, summary, time and image only; the article
// itself opens in the browser ----
const ET_RSS = [
  ['Markets', 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms'],
  ['Stocks', 'https://economictimes.indiatimes.com/markets/stocks/news/rssfeeds/2146842.cms'],
  ['Earnings', 'https://economictimes.indiatimes.com/markets/stocks/earnings/rssfeeds/1808152121.cms'],
]
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const unxml = (v) => String(v ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, ' ')
  .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m)
  .replace(/\s+/g, ' ').trim()
/** RSS 2.0 items -> { id, title, link, time, desc, img, source }. Only https links and images are kept. */
function rssItems(xml, source) {
  return [...String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => {
    const tag = (t) => unxml(it.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`))?.[1])
    const link = tag('link') || tag('guid'), time = Date.parse(tag('pubDate')), img = it.match(/<enclosure[^>]*\surl="([^"]+)"/)?.[1]
    return { id: `n:${link}`, title: tag('title'), link, time: Number.isNaN(time) ? null : time, desc: tag('description'), img: /^https:\/\//.test(img || '') ? img : null, source }
  }).filter((n) => n.title && /^https:\/\//.test(n.link))
}
/** Several feeds -> one list, newest first, each story once. */
function mergeNews(lists) {
  const seen = new Set()
  return lists.flat().sort((a, b) => (b.time ?? 0) - (a.time ?? 0)).filter((n) => !seen.has(n.link) && seen.add(n.link))
}

/** What a stock card's 6M bars add: distance from the 6M high, the run of up / down closes, today's
 *  volume against the 20 sessions before it (volume_k is ET's, in thousands of shares). */
function barFacts(bars, volumeK) {
  if (!bars?.length) return null
  const last = bars.at(-1), hi = Math.max(...bars.map((b) => b.h))
  let streak = 0
  for (let i = bars.length - 1; i > 0; i--) {
    const d = Math.sign(bars[i].c - bars[i - 1].c)
    if (!d || (streak && Math.sign(streak) !== d)) break
    streak += d
  }
  const prior = bars.slice(-21, -1).filter((b) => b.v > 0)
  const avg = prior.length ? prior.reduce((t, b) => t + b.v, 0) / prior.length : 0
  const vol = volumeK ? volumeK * 1000 : last.v
  return { fromHigh: hi ? (last.c / hi - 1) * 100 : null, streak, volX: avg && vol ? vol / avg : null }
}

// ---- lots, corporate actions, dividends (v3.5) ----
// A holding is qty × avg since `date`. Buying more (and, later, selling) needs the buys one by one, so a holding
// may carry `lots` [{ d, q, p }] - then qty / avg / date are worked out from them. No lots = one lot of the holding.
const lotsOf = (h) => Array.isArray(h.lots) && h.lots.length ? h.lots : [{ d: h.date || null, q: h.qty, p: h.avg ?? null }]
/** The holding with these lots: qty = their sum, avg = quantity-weighted (only when every lot has a price),
 *  date = the earliest. One lot is kept as plain qty / avg / date. */
function withLots(h, lots) {
  lots = lots.filter((l) => l.q > 1e-9)
  const qty = lots.reduce((t, l) => t + l.q, 0)
  const avg = lots.length && lots.every((l) => l.p != null) ? lots.reduce((t, l) => t + l.q * l.p, 0) / qty : null
  const dates = lots.map((l) => l.d).filter(Boolean).sort()
  return { ...h, qty: +qty.toFixed(6), avg, date: dates[0] || null, lots: lots.length > 1 ? lots : null }
}
/** Split (every b shares become a) or bonus (a free shares for every b held): what the share count multiplies by. */
const actionFactor = (kind, a, b) => a > 0 && b > 0 && (kind === 'split' || kind === 'bonus') ? (kind === 'bonus' ? (a + b) / b : a / b) : null
/** The holding after a split / bonus on day `d`: more shares, the same money in. A split divides each lot's
 *  price (the shares keep their buy dates, as the tax rules do). A bonus adds a new lot at zero cost dated the
 *  allotment - the average and P&L come out exactly as brokers show them, and for tax the bonus shares cost
 *  nothing and count from their own date. Fractional shares are left for the user to round. */
function applyAction(h, kind, a, b, d) {
  const f = actionFactor(kind, a, b)
  if (!f || f === 1) return null
  if (kind === 'bonus') {
    const lots = lotsOf(h), held = lots.reduce((t, l) => t + l.q, 0)
    return withLots(h, [...lots, { d: d || null, q: +(held * a / b).toFixed(6), p: lots.every((l) => l.p != null) ? 0 : null, bonus: true }])
  }
  return withLots(h, lotsOf(h).map((l) => ({ ...l, q: +(l.q * f).toFixed(6), p: l.p == null ? null : l.p / f })))
}
const RUPEE = '(?:rs\\.?|₹|inr|re\\.?)\\s*'
/** What a filing's text says in numbers, best effort: a bonus ratio, a split (old -> new face value) or a
 *  dividend per share. null when it can't tell - the user types it then. */
function parseAction(text) {
  const t = String(text || '').replace(/\s+/g, ' ')
  if (/bonus/i.test(t)) { const m = t.match(/\b(\d{1,3})\s*:\s*(\d{1,3})\b/); return m ? { kind: 'bonus', a: +m[1], b: +m[2] } : { kind: 'bonus', a: null, b: null } }
  if (/split|sub-?division/i.test(t)) {
    const m = t.match(new RegExp(`${RUPEE}(\\d+(?:\\.\\d+)?)\\b.{1,80}?${RUPEE}(\\d+(?:\\.\\d+)?)\\b`, 'i'))
    const from = m && +m[1], to = m && +m[2]
    return from > to && to > 0 ? { kind: 'split', a: from / to, b: 1 } : { kind: 'split', a: null, b: null }
  }
  if (/dividend/i.test(t)) {
    const m = t.match(new RegExp(`${RUPEE}(\\d+(?:\\.\\d+)?)\\s*(?:/-)?\\s*(?:\\(.{0,30}?\\)\\s*)?(?:per|/)\\s*(?:fully paid[- ]up )?(?:equity )?share`, 'i'))
    return { kind: 'div', dps: m ? +m[1] : null }
  }
  return null
}
/** Indian financial year of a YYYY-MM-DD date: 2025-04-01 .. 2026-03-31 is 2025 ("FY 2025-26"). */
const fyOf = (d) => { const y = +d.slice(0, 4); return +d.slice(5, 7) >= 4 ? y : y - 1 }
const fyLabel = (y) => `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`
/** Dividends in: per financial year (newest first), per stock, and the last 12 months as a yield on what the
 *  stock cost (holdings with a buy price only). */
function dividendSummary(divs, holdings, now = Date.now()) {
  const byFy = new Map(), bySym = new Map(), since = new Date(now - 365 * 864e5).toISOString().slice(0, 10)
  for (const x of divs) {
    byFy.set(fyOf(x.d), (byFy.get(fyOf(x.d)) || 0) + x.amt)
    const s = bySym.get(x.sym) || { sym: x.sym, total: 0, year: 0 }
    s.total += x.amt; if (x.d >= since) s.year += x.amt
    bySym.set(x.sym, s)
  }
  for (const s of bySym.values()) {
    const cost = holdings.filter((h) => h.sym === s.sym && h.avg != null).reduce((t, h) => t + h.qty * h.avg, 0)
    s.yoc = cost ? (s.year / cost) * 100 : null
  }
  return { years: [...byFy].sort((a, b) => b[0] - a[0]).map(([fy, total]) => ({ fy, label: fyLabel(fy), total })),
    stocks: [...bySym.values()].sort((a, b) => b.total - a.total), year: [...bySym.values()].reduce((t, s) => t + s.year, 0) }
}

// ---- sells, returns (XIRR, vs Nifty 50) and capital-gains tax (v3.6) ----
const DAY = 864e5
const dayMs = (d) => Date.parse(`${d}T00:00:00Z`)
/** Sell q at price p on day d, first-in first-out (undated buys count as the oldest). Returns the holding left
 *  (null when nothing is) and the sale with the buys it used up. null when q is more than is held. */
function sellHolding(h, q, p, d) {
  if (!(q > 0) || q > h.qty + 1e-9 || !(p >= 0)) return null
  const lots = lotsOf(h).map((l) => ({ ...l })).sort((a, b) => (a.d || '').localeCompare(b.d || ''))
  const buys = []
  let left = q
  for (const l of lots) {
    if (left <= 1e-9) break
    const take = Math.min(l.q, left)
    buys.push({ d: l.d, q: +take.toFixed(6), p: l.p, ...(l.bonus ? { bonus: true } : {}) }); l.q = +(l.q - take).toFixed(6); left -= take
  }
  const rest = withLots(h, lots)
  return { holding: rest.qty > 1e-9 ? rest : null, sale: { pf: h.pf || 'main', sym: h.sym, name: h.name, et: h.et, kind: h.kind || 'stock', code: h.code, isin: h.isin, scr: h.scr, d, q, p, buys } }
}
/** XIRR: the yearly rate r where the flows ([{ d, a }], money in negative) are worth 0 today - bisection, so it
 *  never diverges. null without both money in and money out, or outside -99.99% .. +10000%. */
function xirr(flows) {
  flows = flows.filter((f) => f.d && Number.isFinite(f.a) && f.a)
  if (!flows.some((f) => f.a < 0) || !flows.some((f) => f.a > 0)) return null
  const t0 = Math.min(...flows.map((f) => dayMs(f.d)))
  const ys = flows.map((f) => [(dayMs(f.d) - t0) / DAY / 365, f.a])
  const npv = (r) => ys.reduce((t, [y, a]) => t + a / Math.pow(1 + r, y), 0)
  let lo = -0.9999, hi = 100, flo = npv(lo), fhi = npv(hi)
  if (Math.sign(flo) === Math.sign(fhi)) return null
  for (let i = 0; i < 200 && hi - lo > 1e-10; i++) {
    const mid = (lo + hi) / 2, fm = npv(mid)
    if (Math.sign(fm) === Math.sign(flo)) { lo = mid; flo = fm } else hi = mid
  }
  return (lo + hi) / 2
}
/** Money in and out of these holdings, for XIRR: each dated buy (lots, and the buys inside sales), each sale,
 *  each dividend, and what's held now at `value(h)` today. Holdings / sales with an undated or unpriced buy are
 *  left out whole (counted) - a guessed date would make the rate meaningless. */
function portfolioFlows(holdings, sells, divs, value, today) {
  const flows = [], left = []
  const dated = (lots) => lots.every((l) => l.d && l.p != null)
  for (const h of holdings) {
    const v = value(h)
    if (!dated(lotsOf(h)) || v == null) { left.push(h.sym); continue }
    for (const l of lotsOf(h)) flows.push({ d: l.d, a: -l.q * l.p, buy: true })
    flows.push({ d: today, a: v, now: true })
  }
  for (const x of sells) {
    if (!dated(x.buys)) { left.push(x.sym); continue }
    for (const l of x.buys) flows.push({ d: l.d, a: -l.q * l.p, buy: true })
    flows.push({ d: x.d, a: x.q * x.p, sale: true })
  }
  for (const x of divs) flows.push({ d: x.d, a: x.amt, div: true })
  return { flows: flows.sort((a, b) => a.d.localeCompare(b.d)), left: [...new Set(left)] }
}
/** The same money through the Nifty 50 instead: every buy buys index units at that day's close, every sale
 *  sells as many rupees' worth, dividends are left out (it's the price index). bars: daily { t (s), c }.
 *  Days before the first bar use the first bar (`from` says so). */
function benchmark(flows, bars, today) {
  if (!bars.length) return null
  const days = bars.map((b) => new Date((b.t + 19800) * 1000).toISOString().slice(0, 10))
  const close = (d) => { let i = days.length - 1; while (i > 0 && days[i] > d) i--; return bars[i].c }
  let units = 0
  const out = []
  for (const f of flows) {
    if (f.div || f.now) continue
    units += -f.a / close(f.d); out.push({ d: f.d, a: f.a })
  }
  const value = Math.max(0, units) * bars.at(-1).c
  out.push({ d: today, a: value })
  return { value, xirr: xirr(out), from: days[0], to: days.at(-1) }
}
// India, listed equity and equity funds, sales from 23 Jul 2024 (Budget 2024): short term (12 months or less)
// 20%, long term 12.5% on gains above ₹1.25 lakh a financial year. Before cess and surcharge.
const TAX = { st: 0.20, lt: 0.125, exempt: 125000 }
const isLong = (buy, sell) => buy ? dayMs(sell) - dayMs(buy) > 365 * DAY : false
/** Realised gains in financial year `fy`: each sale split into the buys it used. Undated buys count as short
 *  term (the dearer guess) and are flagged. */
// Grandfathering (section 112A): a long-term share or equity fund unit bought before 1 Feb 2018 costs the
// higher of what was paid and its fair market value on 31 Jan 2018 (the day's highest price; a fund's NAV),
// that value capped at the sale price - gains up to 31 Jan 2018 stay untaxed.
const GF_DATE = '2018-02-01'
/** The cost a lot counts at for tax: grandfathered when it qualifies and `fmv` (31 Jan 2018 value) is known. */
function taxCost(buy, sale, long, fmv) {
  if (!long || !buy.d || buy.d >= GF_DATE || !(fmv > 0)) return buy.p
  return Math.max(buy.p, Math.min(fmv, sale))
}
/** Taxed as listed equity (sections 111A / 112A): stocks, equity ETFs and equity funds. Debt funds (slab rate
 *  since April 2023) and gold / silver (their own rules) are kept out of the equity numbers. */
const equityTaxed = (x) => holdingClass(x) === 'equity'
/** Realised gains in financial year `fy`: each sale split into the buys it used, grandfathered with
 *  fmv[sym] where it applies. Undated buys count as short term (the dearer guess) and are flagged;
 *  pre-2018 long-term buys without a 31 Jan 2018 value are flagged needsFmv. */
function realised(sells, fy, fmv = {}) {
  const rows = []
  for (const x of sells) if (fyOf(x.d) === fy) for (const b of x.buys) {
    const base = { sym: x.sym, name: x.name, isin: x.isin, kind: x.kind, d: x.d, q: b.q, sale: x.p, buy: b.d, bonus: !!b.bonus, equity: equityTaxed(x), undated: !b.d }
    if (b.p == null) { rows.push({ ...base, gain: null, long: false }); continue }
    const long = isLong(b.d, x.d), cost = taxCost(b, x.p, long, fmv[x.sym])
    rows.push({ ...base, paid: b.p, cost, long, gain: b.q * (x.p - cost), grandfathered: cost !== b.p,
      needsFmv: long && !!b.d && b.d < GF_DATE && !(fmv[x.sym] > 0) && x.p > b.p })
  }
  return rows
}
const csvCell = (v) => v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v)
const r2 = (v) => v == null ? '' : (Math.round(v * 100) / 100).toFixed(2)
/** The ITR's Schedule 112A (long-term gains on listed equity, one row per sale lot, the form's columns in its
 *  order) followed by the short-term (section 111A) totals, as CSV. fy's rows from realised(). */
function schedule112A(rows, fy) {
  const lt = rows.filter((r) => r.equity && r.long && r.gain != null), st = rows.filter((r) => r.equity && !r.long && r.gain != null)
  const head = ['Share/unit acquired', 'ISIN', 'Name', 'No. of shares/units', 'Sale price per share/unit', 'Full value of consideration',
    'Cost of acquisition without indexation', 'Cost of acquisition', 'If long term acquired before 01.02.2018: lower of full value of consideration and total FMV',
    'Fair market value per share/unit as on 31.01.2018', 'Total fair market value as on 31.01.2018', 'Expenditure wholly in connection with transfer',
    'Total deductions', 'Balance', 'Sale date', 'Buy date']
  const lines = [`Stoklore capital gains - ${fyLabel(fy)} - listed equity shares and equity-oriented funds`, '', 'SCHEDULE 112A (long term)', head.map(csvCell).join(',')]
  for (const r of lt) {
    const pre = r.buy && r.buy < GF_DATE, full = r.q * r.sale, paid = r.q * r.paid, fmvU = pre && r.grandfathered ? r.cost : null
    const lower = pre && fmvU != null ? Math.min(full, r.q * fmvU) : null, cost = r.q * r.cost
    lines.push([pre ? 'On or before 31st January 2018' : 'After 31st January 2018', r.isin || '', r.name || r.sym, r.q, r2(r.sale), r2(full), r2(cost), r2(paid),
      lower == null ? '' : r2(lower), fmvU == null ? '' : r2(fmvU), fmvU == null ? '' : r2(r.q * fmvU), r2(0), r2(cost), r2(full - cost), r.d, r.buy || ''].map(csvCell).join(','))
  }
  const sum = (xs, f) => xs.reduce((t, r) => t + f(r), 0)
  lines.push('', 'SECTION 111A (short term) - totals for Schedule CG', ['Full value of consideration', 'Cost of acquisition', 'Gain'].map(csvCell).join(','),
    [r2(sum(st, (r) => r.q * r.sale)), r2(sum(st, (r) => r.q * r.cost)), r2(sum(st, (r) => r.gain))].join(','),
    '', 'Not included: debt and gold funds / ETFs (slab rate or their own rules), sales with an unknown buy price. Brokerage and STT are left at 0 - add them from your contract notes. 31 Jan 2018 values: BSE\'s real high that day for shares with an ISIN; otherwise a price feed adjusted for later splits / bonuses - compare with your broker\'s tax P&L. Check every figure before filing.')
  return { csv: lines.join('\n'), rows: lt.length, missingIsin: lt.filter((r) => !r.isin).length, needsFmv: lt.filter((r) => r.needsFmv).length }
}
/** Tax on a year's net short- and long-term gains: losses first set off within their kind, then a short-term
 *  loss against long-term gains (never the other way), then the ₹1.25 lakh long-term exemption. */
function taxOn(st, lt) {
  let s = st, l = lt
  if (s < 0) { l += s; s = 0 }
  const ltNet = Math.max(0, l), exemptUsed = Math.min(ltNet, TAX.exempt), ltTaxable = ltNet - exemptUsed
  return { st: s, lt: ltNet, carry: l < 0 ? -l : 0, exemptUsed, exemptLeft: TAX.exempt - exemptUsed, ltTaxable, tax: s * TAX.st + ltTaxable * TAX.lt }
}
/** Every open buy at today's price: gain, long / short term, and days until it turns long term. */
function openLots(holdings, priceOf, today, fmv = {}) {
  const out = []
  for (const h of holdings) {
    const px = priceOf(h)?.price
    if (px == null) continue
    for (const l of lotsOf(h)) {
      if (l.p == null) continue
      const long = isLong(l.d, today), toLong = l.d && !long ? Math.ceil((dayMs(l.d) + 366 * DAY - dayMs(today)) / DAY) : null
      const cost = taxCost(l, px, long, fmv[h.sym])
      out.push({ id: h.id, sym: h.sym, d: l.d, q: l.q, p: l.p, price: px, gain: l.q * (px - cost), long, toLong, equity: equityTaxed(h), bonus: !!l.bonus })
    }
  }
  return out
}
/** Ideas from the open lots against this year's realised gains: losses that would cut the tax, long-term gains
 *  that fit in what's left of the exemption, short-term gains a few weeks from the lower long-term rate. */
function harvest(lots, year) {
  const losses = lots.filter((l) => l.gain < -1).sort((a, b) => a.gain - b.gain).slice(0, 6)
  const ltGains = lots.filter((l) => l.long && l.gain > 1).sort((a, b) => b.gain - a.gain)
  const soon = lots.filter((l) => !l.long && l.gain > 1 && l.toLong != null && l.toLong <= 60).sort((a, b) => a.toLong - b.toLong).slice(0, 6)
  return { losses, exemptLeft: year.exemptLeft, ltGain: ltGains.reduce((t, l) => t + l.gain, 0), ltGains: ltGains.slice(0, 6), soon }
}

// ---- events: dates inside filings (v3.7) ----
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** The event day a filing names (a board meeting, record date, AGM...): the first real date in the text on or
 *  after the day it was filed, YYYY-MM-DD, else null. Understands 14/11/2025, 14-11-2025, 14.11.2025,
 *  14th November, 2025, 14 Nov 2025 and November 14, 2025. */
function eventDate(text, filed) {
  const t = String(text || ''), found = []
  const add = (y, m, d, at) => {
    const dt = new Date(Date.UTC(+y, m - 1, +d))
    if (m >= 1 && m <= 12 && dt.getUTCDate() === +d && +y > 2000 && +y < 2100) found.push([at, dt.toISOString().slice(0, 10)])
  }
  let m
  const num = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g
  while ((m = num.exec(t))) add(m[3], +m[2], m[1], m.index)
  const dmy = /\b(\d{1,2})(?:st|nd|rd|th)?(?:\s+day\s+of)?\s+([A-Za-z]{3,9})[,.]?\s+(\d{4})\b/g
  while ((m = dmy.exec(t))) { const i = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); if (i >= 0) add(m[3], i + 1, m[1], m.index) }
  const mdy = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/g
  while ((m = mdy.exec(t))) { const i = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); if (i >= 0) add(m[3], i + 1, m[2], m.index) }
  const from = (filed || '').slice(0, 10)
  return found.sort((a, b) => a[0] - b[0]).map(([, d]) => d).find((d) => !from || d >= from) || null
}
const EVENT_KINDS = new Set(['Results', 'Board meeting', 'Dividend', 'Record date', 'Bonus', 'Split', 'Buyback', 'Rights issue', 'AGM'])
/** Upcoming events from filings ([{ sym, kind, title, detail, date, url }]): one per stock, kind and day, from
 *  `today` on, soonest first. */
function upcomingEvents(filings, today) {
  const seen = new Set(), out = []
  for (const f of filings) {
    if (!EVENT_KINDS.has(f.kind)) continue
    const d = eventDate(`${f.title} ${f.detail || ''}`, f.date)
    const key = `${f.sym}|${f.kind}|${d}`
    if (!d || d < today || seen.has(key)) continue
    seen.add(key); out.push({ sym: f.sym, kind: f.kind, d, title: String(f.title || '').slice(0, 120), url: f.url || null })
  }
  return out.sort((a, b) => a.d.localeCompare(b.d))
}

// ---- broker sync (v3.7): Dhan's /v2/holdings -> import rows for the review ----
/** Dhan's holdings array -> [{ name, sym, isin, qty, avg }]: quantity is the total (demat + T1), rows with none
 *  dropped. Anything that isn't that shape gives []. */
function dhanRows(j) {
  const n = (v) => typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : null
  return (Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : []).map((h) => {
    const sym = String(h?.tradingSymbol || '').trim().toUpperCase()
    const qty = n(h?.totalQty) ?? ((n(h?.dpQty) ?? 0) + (n(h?.t1Qty) ?? 0)), avg = n(h?.avgCostPrice)
    return { name: sym, sym: SYM_RE.test(sym) ? sym : null, isin: /^IN[A-Z0-9]{10}$/.test(h?.isin || '') ? h.isin : null, qty, avg: avg > 0 ? avg : null }
  }).filter((r) => r.name && r.qty > 0)
}

// ---- net worth: holdings (live) + everything else you own or owe (v3.6) ----
// The same item kinds and asset classes as the web app's /finance page. Kept on the phone; no linking.
// [id, label, default class, liability, grows by its rate]
const ASSET_KINDS = [
  ['bank', 'Bank / savings', 'cash', false, false], ['fd', 'Fixed deposit', 'debt', false, true], ['epf', 'EPF', 'debt', false, true],
  ['ppf', 'PPF', 'debt', false, true], ['nps', 'NPS', 'equity', false, false], ['gold', 'Gold (jewellery, coins, SGB)', 'gold', false, false],
  ['property', 'Property', 'realestate', false, false], ['cash', 'Cash', 'cash', false, false], ['other', 'Other', 'other', false, true],
  ['thing', 'Gadgets, vehicles & things', 'things', false, false], ['loan', 'Loan', 'debt', true, false], ['card', 'Credit card', 'cash', true, false],
]
const ASSET_CLASSES = [['equity', 'Equity'], ['debt', 'Debt'], ['gold', 'Gold'], ['cash', 'Cash'], ['realestate', 'Real estate'], ['other', 'Other'], ['things', 'Things you own']]
// the classes you can pick for an item or holding: 'things' is only for kind 'thing'
const PICK_CLASSES = ASSET_CLASSES.filter(([c]) => c !== 'things')
// Things you own (kind 'thing') lose value: { type, cost (price paid), bought, dep (% lost a year) }. value / d are the last
// known value and its date - what was paid, until a resale price is entered. In net worth, but never in what pays for a
// goal, the target, financial independence or the projection. [id, label, % lost a year by default]
const THING_TYPES = [['phone', 'Phone', 35], ['laptop', 'Laptop / tablet', 30], ['appliance', 'TV / appliance', 20], ['furniture', 'Furniture', 15],
  ['car', 'Car', 15], ['bike', 'Bike / scooter', 15], ['other', 'Other', 20]]
const thingDep = (type) => (THING_TYPES.find(([t]) => t === type) || THING_TYPES.at(-1))[2]
const isThing = (a) => a.kind === 'thing'
/** Years from `d` to `today` by the calendar (an anniversary is a whole number, leap years or not); 0 before it. */
function yearsSince(d, today) {
  const t = dayMs(today), [y, m, dd] = d.split('-').map(Number), at = (n) => Date.UTC(y + n, m - 1, dd)
  if (!(t > at(0))) return 0
  let n = +today.slice(0, 4) - y
  if (at(n) > t) n--
  return n + (t - at(n)) / (at(n + 1) - at(n))
}
const kindOf = (k) => ASSET_KINDS.find(([x]) => x === k) || ASSET_KINDS.find(([x]) => x === 'other')
/** An item's value today: the balance as entered on its date, plus every contribution made after that date
 *  (a.adds: monthly ones confirmed, one-time ones), each grown yearly by the rate from its own day (stopping at
 *  maturity) when the item earns one; gold amounts move with a gold ETF's price since they went in
 *  (goldNow / ref). A thing you own loses `dep`% a year, down to a tenth of its cost (or its value, if that's less).
 *  Never below 0. */
function assetValue(a, today, goldNow) {
  if (isThing(a)) return Math.max(0, Math.min(a.value, a.cost / 10), a.value * Math.pow(1 - a.dep / 100, a.d ? yearsSince(a.d, today) : 0))
  const grow = (amt, from) => {
    if (kindOf(a.kind)[4] && a.rate > 0 && from) {
      const end = a.maturity && a.maturity < today ? a.maturity : today
      return amt * Math.pow(1 + a.rate / 100, Math.max(0, (dayMs(end) - dayMs(from)) / DAY / 365))
    }
    return amt
  }
  const gold = (amt, ref) => a.kind === 'gold' && ref > 0 && goldNow > 0 ? amt * goldNow / ref : amt
  let v = gold(grow(a.value, a.d), a.ref)
  for (const x of a.adds || []) if (x.amt > 0 && x.d <= today && (!a.d || x.d > a.d)) v += gold(grow(x.amt, x.d), x.ref)
  return Math.max(0, v)
}
/** Contributions due by `today` (YYYY-MM-DD): items with a monthly amount whose day has come this month
 *  (day 31 in a 30-day month = the 30th), from the month it was set up, not yet done or skipped this month
 *  (a.adds holds one entry per handled month; amt 0 = skipped). [{ a, month, amt }]. */
function dueContributions(assets, today) {
  const month = today.slice(0, 7), y = +today.slice(0, 4), m = +today.slice(5, 7), dom = +today.slice(8, 10)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return assets.filter((a) => a.sip && !kindOf(a.kind)[3] && month >= a.sip.from && dom >= Math.min(a.sip.day, last)
    && !(a.adds || []).some((x) => x.sip && x.d.slice(0, 7) === month)).map((a) => ({ a, month, amt: a.sip.amt }))
}
// ---- goal pace and spending (the goal widget, reminders and "Before you spend"; Portfolio.java mirrors these) ----
/** What a goal needs each day until its date, in today's money: what's left over the days left, with no growth or
 *  inflation (about even when returns only match inflation). null when it's reached or the date isn't ahead. */
function goalPace(have, need, on, today) {
  const days = Math.round((dayMs(on) - dayMs(today)) / DAY)
  return days > 0 && need > have ? { days, perDay: Math.ceil((need - have) / days), pct: Math.max(0, Math.floor(have / need * 100)) } : null
}
/** Entries made outside the app (Taps.java: widgets, the tile, the evening notification) put into the portfolio. Only ids
 *  after pf.tapSeen count, so applying the same ones twice changes nothing. */
function applyTaps(pf, taps) {
  const fresh = taps.filter((t) => t?.id > (pf.tapSeen || 0)).sort((a, b) => a.id - b.id)
  if (!fresh.length) return pf
  let spends = pf.spends, assets = pf.assets
  const onItem = (id, fn) => { assets = assets.map((a) => a.id === id ? { ...a, adds: fn(a.adds || []) } : a) }
  for (const t of fresh) {
    if (t.k === 'spend') {
      const amt = Math.max(0, Math.round(((spends.find((x) => x.d === t.d)?.amt || 0) + t.amt) * 100) / 100)
      spends = [...spends.filter((x) => x.d !== t.d), ...(amt > 0 || !t.clear ? [{ d: t.d, amt }] : [])]
    } else if (t.k === 'sip') onItem(t.a, (adds) => adds.some((x) => x.sip && x.d.slice(0, 7) === t.d.slice(0, 7)) ? adds : [...adds, { d: t.d, amt: t.amt, sip: true }])
    else if (t.k === 'unsip') onItem(t.a, (adds) => { const i = adds.map((x) => x.sip && x.d === t.d && x.amt === t.amt).lastIndexOf(true); return adds.filter((_, j) => j !== i) })
  }
  return { ...pf, spends, assets, tapSeen: fresh.at(-1).id }
}
/** This week's logged spending (Monday to `today`) against your usual: the average logged day of the 8 weeks before,
 *  times the days logged this week, so a day you didn't log isn't taken as a day you spent nothing.
 *  { total, days, diff } - diff (this week - usual) null until 3 days this week and 7 before it are logged. */
function spendWeek(spends, today) {
  const t = dayMs(today), mon = t - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7) * DAY
  const now = spends.filter((x) => dayMs(x.d) >= mon && x.d <= today), before = spends.filter((x) => dayMs(x.d) < mon && dayMs(x.d) >= mon - 56 * DAY)
  const sum = (a) => a.reduce((n, x) => n + x.amt, 0), total = sum(now)
  return { total, days: now.length, diff: now.length >= 3 && before.length >= 7 ? total - sum(before) / before.length * now.length : null }
}
/** Months sooner a goal of `amount` (today's money) is reached when monthly savings go up `pct`% once, now, against
 *  leaving them as they are. pots: [{ value, rate % a year, sip (raised), other (monthly, not raised) }].
 *  null when there's nothing to raise, it's already reached, or it isn't reached within 50 years. */
function sipSooner(pots, amount, inflation, pct = 10) {
  if (!pots.some((p) => p.sip > 0) || pots.reduce((t, p) => t + p.value, 0) >= amount) return null
  const months = (k) => goalMonth(pots.map((p) => ({ value: p.value, rate: p.rate, add: (p.sip || 0) * k + (p.other || 0) })), amount, inflation).month
  const base = months(1)
  return base == null ? null : base - months(1 + pct / 100)
}
/** Month by month at the expected returns: { month, empty } - months until the pots reach `amount` (today's money,
 *  rising with inflation; 0 = there already, null = not in 50 years), and the first month a retirement draw isn't covered.
 *  pots: [{ value, rate % a year, add (monthly), flat (monthly, never raised), counts: false (not towards the amount),
 *  draw: false (never spent in retirement) }]. o: { step (% a year `add` rises), loans: [{ value, rate, emi }] (subtracted),
 *  retire: { month (the last one with money going in), monthly (drawn after it, today's money) } }. */
function goalMonth(pots, amount, inflation, o = {}) {
  const v = pots.map((p) => p.value), g = pots.map((p) => Math.pow(1 + p.rate / 100, 1 / 12)), owed = (o.loans || []).map((l) => l.value)
  let month = null, empty = null
  for (let m = 0; m <= 600; m++) {
    const price = Math.pow(1 + inflation / 100, m / 12)
    if (m) {
      const off = o.retire && m > o.retire.month, rise = Math.pow(1 + (o.step || 0) / 100, Math.floor((m - 1) / 12))
      pots.forEach((p, i) => { v[i] = v[i] * g[i] + (off ? 0 : (p.add || 0) * rise + (p.flat || 0)) })
      if (off && o.retire.monthly > 0) {
        const need = o.retire.monthly * price, pot = pots.reduce((t, p, i) => p.draw === false ? t : t + v[i], 0)
        if (need > pot) empty ??= m
        const k = pot > 0 ? Math.min(1, need / pot) : 0
        pots.forEach((p, i) => { if (p.draw !== false) v[i] *= 1 - k })
      }
      owed.forEach((b, i) => { const l = o.loans[i]; owed[i] = Math.max(0, b * (1 + (l.rate || 0) / 1200) - (l.emi || 0)) })
    }
    if (month == null && pots.reduce((t, p, i) => p.counts === false ? t : t + v[i], 0) - owed.reduce((t, b) => t + b, 0) >= amount * price) month = m
  }
  return { month, empty }
}
// ---- games (assets/games.js) ----
/** 1-100 in a fixed shuffle for `seed`: the envelopes, face down. */
function envelopeOrder(seed) {
  const a = Array.from({ length: 100 }, (_, i) => i + 1), r = rng(seed)
  for (let i = 99; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}
/** What's left of a loan at its EMI: { months, interest }; null when the EMI is missing or never clears it. */
function loanCost(balance, rate, emi) {
  if (!(balance > 0)) return { months: 0, interest: 0 }
  const r = (rate || 0) / 1200
  if (!(rate > 0) || !(emi > balance * r)) return null
  let b = balance, interest = 0, months = 0
  while (b > 0.005 && months < 1200) { const i = b * r; interest += i; b = b + i - emi; months++ }
  return b > 0.005 ? null : { months, interest }
}
/** An extra payment on loan `a`, now: { amt (the balance at most), saved (interest) and months sooner, null when unknown }. */
function loanHit(a, amt) {
  amt = Math.min(a.value, Math.max(0, amt))
  const was = loanCost(a.value, a.rate, a.emi), now = loanCost(a.value - amt, a.rate, a.emi)
  return { amt, saved: was && now ? Math.round(was.interest - now.interest) : null, months: was && now ? was.months - now.months : null }
}
// The Nifty 50 at each month's end, from the month before; `at`: the months that ask you to choose.
const DRILLS = {
  gfc2008: { label: '2008 crash', months: 'Jan 2008 – Dec 2009', at: [1, 3, 6, 8, 10, 12, 14, 17], px: [6138.6, 5137.45, 5223.5, 4734.5, 5165.9, 4870.1, 4040.55, 4332.95, 4360, 3921.2, 2885.6, 2755.1, 2959.15,
    2874.8, 2763.65, 3020.95, 3473.95, 4448.95, 4291.1, 4636.45, 4662.1, 5083.95, 4711.7, 5032.7, 5201.05] },
  covid2020: { label: '2020 crash', months: 'Jan 2020 – Mar 2021', at: [1, 2, 3, 4, 6, 9], px: [12168.45, 11962.1, 11201.75, 8597.75, 9859.9, 9580.3, 10302.1, 11073.45, 11387.5, 11247.55, 11642.4, 12968.95, 13981.75, 13634.6, 14529.15, 14690.7] },
}
/** A drill so far. picks: 'hold' | 'sell' (all of it, to cash) | 'buy' (a tenth of the start, or back in with the cash).
 *  { i (month), now, out (in cash), added, hold (never touching it), done } */
function drillRun({ px, at }, picks, start) {
  let units = start / px[0], cash = 0, added = 0
  const end = picks.length < at.length ? at[picks.length] : px.length - 1
  picks.slice(0, at.length).forEach((p, n) => {
    const price = px[at[n]]
    if (p === 'sell') { cash += units * price; units = 0 }
    else if (p === 'buy' && cash > 0) { units += cash / price; cash = 0 }
    else if (p === 'buy') { added += start / 10; units += start / 10 / price }
  })
  return { i: end, now: units * px[end] + cash, out: cash > 0, added, hold: start * px[end] / px[0], done: picks.length >= at.length }
}
/** The weekly guess, revealed Sunday 18:00: { week (its Monday), open, mine (this week's guess), last: the newest revealed
 *  one { w, amt, actual, days (logged), miss (spent beyond the guess) } }. */
function guessState(guess, spends, today, hour) {
  const t = dayMs(today), dow = (new Date(t).getUTCDay() + 6) % 7, iso = (ms) => new Date(ms).toISOString().slice(0, 10), week = iso(t - dow * DAY), open = !(dow === 6 && hour >= 18)
  const g = guess.weeks.filter((x) => x.w < week || (x.w === week && !open)).at(-1), sp = g ? spends.filter((x) => x.d >= g.w && x.d <= iso(dayMs(g.w) + 6 * DAY)) : [], actual = sp.reduce((n, x) => n + x.amt, 0)
  return { week, open, mine: guess.weeks.find((x) => x.w === week)?.amt ?? null, last: g ? { ...g, actual, days: sp.length, miss: actual - g.amt } : null }
}
// ---- eye-openers and rewards (assets/games.js) ----
/** Take-home pay an hour; null until it's set. */
const hourly = (w) => w ? w.pay * 12 / 52 / w.hours : null
/** "20 hours", "1.5 hours", "45 minutes" of work for `price`. */
function hoursText(price, perHour) {
  const h = price / perHour, m = Math.round(h * 60), x = h < 10 ? Math.round(h * 10) / 10 : Math.round(h)
  return m < 1 ? 'Less than a minute' : m < 60 ? `${m} minute${m === 1 ? '' : 's'}` : `${fmt(x, Number.isInteger(x) ? 0 : 1)} hour${x === 1 ? '' : 's'}`
}
/** A daily amount invested every month for `years` at `rate`% a year: { put, worth }. */
function habit(perDay, years, rate) {
  const m = perDay * 365 / 12, n = years * 12, r = rate / 1200
  return { put: m * n, worth: r ? m * (Math.pow(1 + r, n) - 1) / r : m * n }
}
// Year-end Nifty 50 and gold ETF (GOLDBEES) prices from the end of 2015, and each year's inflation (World Bank CPI): add a
// year to all three once it's out.
const RACE = { from: 2015, stocks: [7946.35, 8185.8, 10530.7, 10862.55, 12168.45, 13981.75, 17354.05, 18105.3, 21731.4, 23644.8, 26129.6],
  gold: [22.79, 25.65, 26.27, 28.02, 34.45, 43.75, 41.48, 46.79, 53.66, 64.09, 110.11], cpi: [4.95, 3.33, 3.94, 3.73, 6.62, 5.13, 6.7, 5.65, 4.95, 2.4] }
/** The race after `i` years: what ₹100 became, and the last year's % (null at the start). */
function raceAt(i, fdRate) {
  const prices = RACE.cpi.slice(0, i).reduce((t, x) => t * (1 + x / 100), 100), px = (a) => ({ now: a[i] / a[0] * 100, pct: i ? (a[i] / a[i - 1] - 1) * 100 : null })
  return { year: RACE.from + i, prices: { now: prices, pct: i ? RACE.cpi[i - 1] : null }, stocks: px(RACE.stocks), gold: px(RACE.gold), fd: { now: 100 * Math.pow(1 + fdRate / 100, i), pct: i ? fdRate : null } }
}
/** Your year in money. hist: the job's month-end net worth { 'YYYY-MM': amount }. */
function yearStory(pf, year, today, hist = {}) {
  const inY = (d) => d?.startsWith(String(year)), rows = moneyIn(pf.assets, pf.holdings, null).filter((r) => inY(r.d) && r.d <= today), by = {}
  for (const r of rows) if (['monthly', 'once', 'buy'].includes(r.kind) && r.amt > 0) by[r.d.slice(0, 7)] = (by[r.d.slice(0, 7)] || 0) + r.amt
  const best = Object.entries(by).sort((a, b) => b[1] - a[1])[0]
  let run = 0, streak = 0
  for (const x of savingsStreak(pf.assets, today)?.months || []) if (inY(x.m)) { if (x.s === 'saved') streak = Math.max(streak, ++run); else if (x.s === 'missed') run = 0 }
  const skips = pf.wishes.filter((x) => x.done === 'skip' && inY(x.on)), ms = Object.keys(hist).filter((m) => m === `${year - 1}-12` || inY(m)).sort()
  return { year, saved: moneyTotals(rows).total, best: best ? { m: best[0], amt: best[1] } : null, streak, skipped: skips.reduce((t, x) => t + x.amt, 0), skips: skips.length,
    envelopes: (pf.envelopes?.open || []).filter((x) => inY(x.d)).length, interest: pf.hits.filter((x) => inY(x.d)).reduce((t, x) => t + (x.saved || 0), 0),
    worth: ms.length > 1 ? { from: hist[ms[0]], to: hist[ms.at(-1)], since: ms[0] } : null }
}
// ---- money calendar, subscriptions, family file (assets/life.js) ----
/** The n-th time of a date that repeats every `k` months; the 31st falls on a shorter month's last day. */
function nthDate(d, k, n) {
  const [y, m, day] = d.split('-').map(Number), t = y * 12 + m - 1 + k * n, yy = Math.floor(t / 12), mm = t % 12
  return `${yy}-${String(mm + 1).padStart(2, '0')}-${String(Math.min(day, new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate())).padStart(2, '0')}`
}
/** When { d, every, done, auto } is next due: the first time not done yet - so one missed stays until it's done, unless it's
 *  paid automatically. null when there's none left. */
function nextDue(e, today) {
  const k = EVERY[e.every] || 0, open = (x) => !(e.done && x <= e.done) && !(e.auto && x < today)
  if (!k) return open(e.d) ? e.d : null
  for (let n = 0; n < 2400; n++) { const x = nthDate(e.d, k, n); if (open(x)) return x }
  return null
}
/** "Done": the date that settles what's due now - every missed time at once, else the coming one. */
function doneDate(e, today) {
  let x = nextDue(e, today)
  if (!x) return e.done || today
  for (let n = nextDue({ ...e, done: x }, today); n && n <= today; n = nextDue({ ...e, done: x }, today)) x = n
  return x
}
const TAX_DAYS = [['06-15', '15%'], ['09-15', '45%'], ['12-15', '75%'], ['03-15', 'all']]
/** Every date that costs you if you miss it, its next time, soonest first: dates you added, FD maturities, insurance renewals,
 *  subscriptions and (if on) advance tax. [{ key, src, id, kind, name, d, amt, auto, before, e (for nextDue), cancel }] */
function calendarItems(pf, today, done = pf.calendar.done) {
  const out = [], add = (x, e) => { const d = nextDue(e, today); if (d) out.push({ auto: !!e.auto, ...x, d, e }) }
  for (const x of pf.dates) add({ key: `date:${x.id}`, src: 'date', id: x.id, kind: x.kind, name: x.name, amt: x.amt, before: x.before }, x)
  for (const a of pf.assets) if (a.kind === 'fd' && a.maturity && a.value > 0) add({ key: `fd:${a.id}`, src: 'fd', id: a.id, kind: 'fd', name: a.name, amt: Math.round(assetValue(a, a.maturity)), before: 15 }, { d: a.maturity, every: 'once', done: done[`fd:${a.id}`] })
  for (const x of pf.family.policies) if (x.d) add({ key: `ins:${x.id}`, src: 'ins', id: x.id, kind: 'insurance', name: x.name, amt: x.amt, before: 15 }, x)
  for (const x of pf.subs) if (x.d && x.mark !== 'gone') add({ key: `sub:${x.id}`, src: 'sub', id: x.id, kind: 'sub', name: x.name, amt: x.amt, before: 3, cancel: x.mark === 'cancel' }, { ...x, auto: true })
  for (const x of pf.lent || []) if (x.by && lentLeft(x) > 0) add({ key: `lent:${x.id}`, src: 'lent', id: x.id, kind: x.dir === 'to' ? 'lent' : 'other', name: x.dir === 'to' ? `${x.name} owes you` : `You owe ${x.name}`, amt: lentLeft(x), before: 3 }, { d: x.by, every: 'once', done: done[`lent:${x.id}`] })
  if (pf.calendar.tax) TAX_DAYS.forEach(([md, pct], i) => add({ key: `tax:${i}`, src: 'tax', id: md, kind: 'tax', name: `Advance tax: ${pct} of the year's`, amt: null, before: 7, auto: false }, { d: nthDate(`2020-${md}`, 12, +today.slice(0, 4) - 2020 - (md > today.slice(5) ? 1 : 0)), every: 'year', done: [done[`tax:${i}`] || '', new Date(dayMs(today) - 30 * DAY).toISOString().slice(0, 10)].sort().at(-1) }))
  return out.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0)
}
/** The calendar's times over the next 13 months, for the job. */
function calendarAhead(pf, today) {
  if (!pf.calendar.remind) return []
  const end = new Date(dayMs(today) + 400 * DAY).toISOString().slice(0, 10), out = []
  for (const x of calendarItems(pf, today)) for (let d = x.d; d && d <= end; d = nextDue({ ...x.e, done: d }, today)) out.push({ key: x.key, name: x.name, kind: x.kind, d, amt: x.amt || 0, before: x.before, auto: x.auto, cancel: !!x.cancel })
  return out.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0).slice(0, 300)
}
/** What subscriptions cost: { month, year, cancel (a year, the ones marked Cancel), saved (a year, cancelled) }. */
function subTotals(subs) {
  const year = (f) => subs.filter(f).reduce((t, x) => t + x.amt * 12 / EVERY[x.every], 0), all = year((x) => x.mark !== 'gone')
  return { month: all / 12, year: all, cancel: year((x) => x.mark === 'cancel'), saved: year((x) => x.mark === 'gone') }
}
/** Does this text look like it holds a password, a PIN or a card number? */
function hasSecret(t) {
  const s = String(t || '')
  if (/\b(pass ?words?|pass ?codes?|pwd|mpin|otp|cvv|cvc)\b/i.test(s) || /\b(upi|atm|card|net ?banking|login)\s+pin\b/i.test(s) || /\bpin\b(?!\s*code)[\s:=#-]*(is\s*)?\d{4,6}\b/i.test(s)) return true
  return (s.match(/\d(?:[ -]?\d){14,15}/g) || []).some((m) => { const d = m.replace(/\D/g, ''); return /^[3-6]/.test(d) && [...d].reverse().reduce((n, c, i) => n + (i % 2 ? (+c * 2 > 9 ? +c * 2 - 9 : +c * 2) : +c), 0) % 10 === 0 })
}
/** The family file's rows: accounts (net worth items and portfolios with holdings), loans, insurance. needs: it should have a nominee. */
function familyRows(pf) {
  const info = (key) => ({ nominee: '', where: '', note: '', ...pf.family.info[key] }), used = new Set(pf.holdings.map((h) => h.pf || 'main'))
  return [...pf.portfolios.filter((p) => used.has(p.id)).map((p) => ({ key: `pf:${p.id}`, name: p.name, label: 'Shares and funds', group: 'accounts', needs: true, ...info(`pf:${p.id}`) })),
    ...pf.assets.filter((a) => !isThing(a) && (a.value > 0 || !kindOf(a.kind)[3])).map((a) => ({ key: a.id, name: a.name, label: kindOf(a.kind)[1], group: kindOf(a.kind)[3] ? 'loans' : 'accounts', needs: ['bank', 'fd', 'epf', 'ppf', 'nps'].includes(a.kind), ...info(a.id) })),
    ...pf.family.policies.map((x) => ({ key: x.id, name: x.name, label: `${POLICY_TYPES.find(([t]) => t === x.type)[1]} insurance`, group: 'insurance', needs: x.type === 'life', nominee: x.nominee, where: x.company, note: '' }))]
}
/** The family file as [style, text] lines for the PDF (LockedPdf.java): h1, h2, b, p, s. */
function familyDoc(pf, rows, today, goldNow, amounts) {
  const out = [['h1', 'Family file'], ['s', `Made ${today} with Stoklore. It has no passwords or PINs: banks and insurers never need them from you.`]], n = netWorth(rows, pf.assets, today, goldNow), all = familyRows(pf)
  const rs = (v) => `₹${fmt(v, 0)}`, val = (key) => key.startsWith('pf:') ? rows.filter((r) => (r.pf || 'main') === key.slice(3) && r.value != null).reduce((t, r) => t + r.value, 0) : n.items.find((a) => a.id === key)?.now
  const sec = (title, list, f) => { if (list.length) { out.push(['h2', title]); list.forEach(f) } }, p = (label, t) => { if (t) out.push(['p', `${label}: ${t}`]) }
  sec('Who to call', pf.family.people, (x) => { out.push(['b', x.name]); p('Who', x.rel); p('Phone', x.phone) })
  const acc = (x) => { out.push(['b', `${x.name} (${x.label})`]); if (x.needs || x.nominee) p('Nominee', x.nominee || 'none added'); p('Where', x.where); const v = val(x.key); if (amounts && v > 0) p(x.group === 'loans' ? 'Owed' : 'Worth about', rs(v))
    const a = pf.assets.find((y) => y.id === x.key); p('Matures', a?.maturity); p('Note', x.note) }
  sec('Accounts and investments', all.filter((x) => x.group === 'accounts'), acc)
  sec('Insurance', pf.family.policies, (x) => { out.push(['b', `${x.name} (${POLICY_TYPES.find(([t]) => t === x.type)[1]})`]); p('Insurer', x.company); p('Policy number', x.number); p('Claims phone', x.phone); if (x.type === 'life' || x.nominee) p('Nominee', x.nominee || 'none added'); if (amounts && x.cover) p('Cover', rs(x.cover)); p('Renews', x.d && nextDue(x, today)) })
  sec('Loans and cards', all.filter((x) => x.group === 'loans'), acc)
  sec('Subscriptions to cancel', pf.subs.filter((x) => x.mark !== 'gone'), (x) => out.push(['p', x.name]))
  return out
}
/** Freedom days: how long you could live with no salary - money you can use / what you spend a day. Money = holdings +
 *  bank, cash and items marked liquid - card dues - what was logged as spent since the bank balance was entered (30 days
 *  at most: salary comes in too; never more than that balance). A day = your own figure, else the monthly expenses in the
 *  plan, else the average of 14+ logged days. No growth, no inflation. */
function freedom(rows, pf, today, goldNow) {
  const n = netWorth(rows, pf.assets, today, goldNow), p = pf.plan, bank = n.items.filter((a) => a.kind === 'bank' || a.kind === 'cash')
  const logged = pf.spends.filter((x) => x.d < today).slice(-30), sum = (xs, f) => xs.reduce((t, x) => t + f(x), 0)
  const [perDay, from] = pf.perDay ? [pf.perDay, 'own'] : p.fi?.monthly > 0 ? [p.fi.monthly * 12 / 365, 'plan'] : p.expenses > 0 ? [p.expenses * 12 / 365, 'plan']
    : logged.length >= 14 && sum(logged, (x) => x.amt) > 0 ? [sum(logged, (x) => x.amt) / logged.length, 'log'] : [null, null]
  const month = new Date(dayMs(today) - 30 * DAY).toISOString().slice(0, 10), since = bank.reduce((t, a) => a.d > t ? a.d : t, month)
  const usable = n.items.filter((a) => !a.liability && (a.liquid || bank.includes(a))), cards = sum(n.items.filter((a) => a.kind === 'card'), (a) => a.now)
  const spent = Math.min(sum(bank, (a) => a.now), sum(pf.spends.filter((x) => x.d >= since && x.d <= today), (x) => x.amt)), items = sum(usable, (a) => a.now)
  const money = Math.max(0, n.holdings + items - cards - spent)
  return { days: perDay ? Math.floor(money / perDay + 1e-9) : null, perDay, from, money, holdings: n.holdings, items, names: usable.map((a) => a.name), cards, spent, since }
}
/** The statement: every time money went in, newest first. keys: item ids and 'pf:<portfolio id>' (null = everything).
 *  [{ d, amt, kind, name }] - kind 'monthly' | 'once' (added to an item), 'skipped' (that month, amt 0), 'buy' (a dated
 *  lot of a holding you still own), 'balance' (the balance typed in: where an item starts, not money put in).
 *  Loans are left out. Money dated up to an item's balance date is already inside that balance (inBalance). */
function moneyIn(assets, holdings, keys) {
  const on = (k) => !keys || keys.has(k), out = []
  for (const a of assets) {
    if (kindOf(a.kind)[3] || isThing(a) || !on(a.id)) continue
    if (a.d && a.value > 0) out.push({ d: a.d, amt: a.value, kind: 'balance', name: a.name })
    for (const x of a.adds || []) out.push({ d: x.d, amt: x.amt, kind: !x.amt ? 'skipped' : x.sip ? 'monthly' : 'once', name: a.name, ...(a.d && x.d <= a.d ? { inBalance: true } : {}) })
  }
  for (const h of holdings) if (on(`pf:${h.pf || 'main'}`)) for (const l of lotsOf(h)) if (l.d && l.p > 0) out.push({ d: l.d, amt: l.q * l.p, kind: 'buy', name: h.name || h.sym })
  return out.sort((a, b) => a.d < b.d ? 1 : a.d > b.d ? -1 : 0)
}
const MONEY_KINDS = { monthly: 'Monthly', once: 'One-time', skipped: 'Skipped', buy: 'Bought', balance: 'Balance entered' }
/** Monthly / one-time (buys included) / all money put in: { total, monthly, once }. */
function moneyTotals(rows) {
  const sum = (...ks) => rows.filter((r) => ks.includes(r.kind)).reduce((t, r) => t + r.amt, 0)
  return { total: sum('monthly', 'once', 'buy'), monthly: sum('monthly'), once: sum('once', 'buy') }
}
const moneyCsv = (rows) => ['Date,Item,Type,Amount', ...rows.map((r) => [r.d, r.name, MONEY_KINDS[r.kind], Math.round(r.amt * 100) / 100].map(csvCell).join(','))].join('\n')
/** Months in a row of monthly savings. Each month is:
 *  - 'saved': money went in and nothing set up by then is unanswered (a one-time add to the item also answers it);
 *  - 'skipped': every item skipped on purpose (or nothing set up) - the streak neither grows nor breaks;
 *  - 'missed': an item has no entry - the streak starts over ('pending' instead while it's the current month).
 *  Items whose monthly amount was later turned off keep the months they saved. Returns { n, best, active,
 *  through (last unbroken month), day (first due day among what's open, else among all), months: [{ m, s }] oldest
 *  first }, or null when there have never been monthly savings. */
function savingsStreak(assets, today) {
  const month = today.slice(0, 7), own = assets.filter((a) => !kindOf(a.kind)[3]), active = own.filter((a) => a.sip)
  const froms = [...active.map((a) => a.sip.from), ...own.flatMap((a) => (a.adds || []).filter((x) => x.sip).map((x) => x.d.slice(0, 7)))].filter((m) => m <= month)
  if (!froms.length) return null
  const next = (m) => m.slice(5) === '12' ? `${+m.slice(0, 4) + 1}-01` : `${m.slice(0, 4)}-${String(+m.slice(5) + 1).padStart(2, '0')}`
  const inMonth = (a, m) => (a.adds || []).filter((x) => x.d.slice(0, 7) === m && x.d <= today && (x.sip || (a.sip && x.amt > 0)))
  const months = []
  let n = 0, best = 0, through = null, open = []
  for (let m = froms.reduce((a, b) => a < b ? a : b); m <= month; m = next(m)) {
    open = active.filter((a) => m >= a.sip.from && !inMonth(a, m).length)
    const s = open.length ? (m === month ? 'pending' : 'missed') : own.some((a) => inMonth(a, m).some((x) => x.amt > 0)) ? 'saved' : 'skipped'
    if (s === 'saved') best = Math.max(best, ++n)
    if (s === 'missed') n = 0
    if (s === 'saved' || s === 'skipped') through = m
    months.push({ m, s })
  }
  const days = (open.length ? open : active).map((a) => a.sip.day)
  return { n, best, active: active.length > 0, through, day: days.length ? Math.min(...days) : null, months }
}
// Gold ETFs and debt-like funds by name; everything else a holding is counts as equity.
const GOLD_NAME = /\bgold\b|GOLDBEES|GOLDIETF|SILVER/i
const DEBT_NAME = /\b(liquid|overnight|money market|gilt|debt|bond|corporate bond|banking (and|&) psu|short duration|ultra short|low duration|credit risk|floater|arbitrage|1d rate|treasury|sdl|g-sec|psu bond)\b|LIQUIDBEES|LIQUIDCASE/i
/** The asset class of a holding: its own choice, else gold / debt by its name, else equity. */
const holdingClass = (h) => h.cls || (GOLD_NAME.test(`${h.sym} ${h.name || ''}`) ? 'gold' : DEBT_NAME.test(`${h.sym} ${h.name || ''}`) ? 'debt' : 'equity')
/** Everything together. rows: valued holdings (valuePortfolio rows, value null = unpriced). Returns the
 *  total (assets - liabilities), its parts, the split by class (liabilities left out of the split), the
 *  liquid total, things you own (in the total, but not money towards a goal) and items not updated for `staleDays`. */
function netWorth(rows, assets, today, goldNow, staleDays = 120) {
  const byClass = Object.fromEntries(ASSET_CLASSES.map(([c]) => [c, 0]))
  let holdings = 0, other = 0, owed = 0, liquid = 0, things = 0
  for (const r of rows) if (r.value != null) { holdings += r.value; byClass[holdingClass(r)] += r.value; if (holdingClass(r) === 'cash') liquid += r.value }
  const items = assets.map((a) => {
    const k = kindOf(a.kind), now = assetValue(a, today, goldNow)
    if (k[3]) owed += now
    else { other += now; byClass[a.cls || k[2]] = (byClass[a.cls || k[2]] || 0) + now; if (a.liquid) liquid += now; if (isThing(a)) things += now }
    const age = a.d ? Math.floor((dayMs(today) - dayMs(a.d)) / DAY) : null
    return { ...a, now, liability: k[3], grows: k[4] && a.rate > 0, stale: !k[4] || !(a.rate > 0) ? age != null && age > staleDays && a.kind !== 'gold' && !isThing(a) : false, age }
  })
  const gross = holdings + other
  return { total: gross - owed, gross, holdings, other, owed, liquid, things, items,
    split: ASSET_CLASSES.map(([c, label]) => ({ cls: c, label, value: byClass[c] || 0, pct: gross ? ((byClass[c] || 0) / gross) * 100 : 0 })).filter((x) => x.value > 0) }
}
/** What an import changes against the holdings already in that portfolio: new ones, quantity changes,
 *  ones the file no longer has, unchanged. rows: [{ sym, qty }] (matched import rows). */
function importDiff(current, rows) {
  const by = new Map(current.map((h) => [h.sym, h])), seen = new Set(), out = { added: [], changed: [], gone: [], same: 0 }
  for (const r of rows) {
    if (!r.sym || seen.has(r.sym)) continue
    seen.add(r.sym)
    const h = by.get(r.sym)
    if (!h) out.added.push(r.sym)
    else if (Math.abs(h.qty - r.qty) > 1e-6) out.changed.push({ sym: r.sym, from: h.qty, to: r.qty })
    else out.same++
  }
  for (const h of current) if (!seen.has(h.sym)) out.gone.push(h.sym)
  return out
}

// ---- privacy: everything that can leave the phone (Settings > Privacy > What leaves this phone) ----
// [host, who it is, what the app gets there, what the request carries, how: 'fetch' (Http.java allowlist - check.mjs
// keeps the two identical), 'webview' (loaded by the web view itself), 'tap' (only opens when you tap a link)]
const NETWORK = [
  ['etmarketsapis.indiatimes.com', 'ET Markets', 'sector moves, stock prices, all indices', 'nothing about you - the same feed for everyone', 'fetch'],
  ['etsearch.indiatimes.com', 'ET Markets search', 'finding a company / its NSE symbol', 'what you type in search, and names from an import', 'fetch'],
  ['economictimes.indiatimes.com', 'Economic Times', 'the Feed\'s headlines (RSS)', 'nothing about you', 'fetch'],
  ['priceapi.moneycontrol.com', 'Moneycontrol', 'charts, index quotes, prices ET lacks (ETFs), 31 Jan 2018 prices', 'the stock symbols you open, hold or watch', 'fetch'],
  ['www.screener.in', 'Screener', 'fundamentals, results, filings', 'the stock symbols you open, hold or watch', 'fetch'],
  ['portal.amfiindia.com', 'AMFI', 'the daily list of every fund\'s NAV (fund search, matching an import)', 'nothing about you', 'fetch'],
  ['api.mfapi.in', 'mfapi.in', 'a fund\'s NAV history; fund search if AMFI\'s list can\'t be read', 'the scheme codes of funds you hold or open; only then, fund names you search', 'fetch'],
  ['www.amfiindia.com', 'AMFI', 'funds\' yearly fees (Portfolio X-ray)', 'pages of the public list, never a fund\'s name', 'fetch'],
  ['staticassets.zerodha.com', 'Zerodha', 'what a fund holds (Portfolio X-ray)', 'the ISINs of funds you hold', 'fetch'],
  ['api.github.com', 'GitHub', 'is there a newer Stoklore?', 'nothing about you (the release list is public)', 'fetch'],
  ['api.dhan.co', 'Dhan', 'your holdings - only if you set up broker sync', 'your own access token, to Dhan only', 'fetch'],
  ['fonts.googleapis.com', 'Google Fonts', 'a font you picked in Settings', 'the font\'s name', 'webview'],
  ['fonts.gstatic.com', 'Google Fonts', 'the font files', 'nothing about you', 'webview'],
  ['github.com', 'GitHub', 'downloading an update', 'nothing - only when you tap Download', 'tap'],
]
// what never leaves (said plainly on the screen)
const NEVER_SENT = ['quantities, buy prices, values, P&L', 'net worth items, loans, contributions, goals, your spending log', 'sales, dividends, tax figures',
  'alerts and notification settings', 'backups (they go only to the folder you pick, encrypted if you set a passphrase)', 'your name, phone number or any account - there is none']
/** Network log entries ([{ t, host, status, src }]) -> per host for the day `today` (YYYY-MM-DD, IST), most first. */
function netByHost(entries, today) {
  const by = new Map()
  for (const e of entries) {
    if (new Date(e.t + 19800e3).toISOString().slice(0, 10) !== today) continue
    const x = by.get(e.host) || { host: e.host, n: 0, failed: 0, refused: 0, background: 0, known: NETWORK.some(([h]) => h === e.host) }
    x.n++; if (e.status === 0) x.failed++; if (e.status === -1) x.refused++; if (e.src === 'background') x.background++
    by.set(e.host, x)
  }
  return [...by.values()].sort((a, b) => b.n - a.n)
}

// ---- projection: where net worth could go (#/projection) ----
// Yearly steps. Each asset class compounds at its expected return; in "bands" mode each year's return is drawn
// lognormal around it (classes independent - ponytail: no correlation between equity and gold; add a matrix if the
// bands look too narrow). Items with their own rate (PPF, EPF, FD...) grow at that rate, no noise.
const PROJ_CLASSES = [['equity', 'Equity', 11, 18], ['debt', 'Debt', 7, 3], ['gold', 'Gold', 8, 15], ['cash', 'Cash', 3.5, 0.5], ['realestate', 'Real estate', 6, 8], ['other', 'Other', 6, 8]]
// Real Indian years for the crash replays: Nifty 50 (equity) with gold and debt alongside.
const CRASHES = {
  gfc2008: { label: '2008 crash', years: [{ equity: -51.8, gold: 26, debt: 8 }, { equity: 75.8, gold: 22, debt: 5 }] },
  covid2020: { label: '2020 crash', years: [{ equity: -26.0, gold: 37, debt: 9 }, { equity: 70.9, gold: -3, debt: 5 }] },
}
/** A small seeded generator (mulberry32) so a projection is the same every time it's drawn. */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const gauss = (r) => { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) }
/** One loan's balance after `months` of EMIs at `rate` % a year; and the month it is cleared (null = not within). */
function loanAfter(balance, rate, emi, months) {
  let b = balance, cleared = null
  for (let m = 1; m <= months && b > 0; m++) { b = b * (1 + rate / 1200) - emi; if (b <= 0) { b = 0; cleared = m } }
  return { balance: Math.max(0, b), cleared }
}
/**
 * Year-by-year projection. Money is in today's rupees in the plan; the simulation runs in future rupees.
 * plan: { years, inflation %, stepUp % (yearly rise of every contribution and the SIP),
 *   mode: 'fixed' (one path at the expected returns) | 'bands' (`runs` random paths -> 10th / 50th / 90th percentile)
 *         | 'crash' (the fixed path with real crash years replayed from year crashYear),
 *   flow: 'none' (no new money) | 'sip' (item contributions + a monthly SIP into equity)
 *         | 'cashflow' (item contributions + (income - expenses), investShare % to equity, the rest to debt),
 *   sip, income, expenses (monthly), incomeGrowth, expenseGrowth (% a year), investShare,
 *   freedEmi (a cleared loan's EMI goes into equity), returns { cls: [mean %, volatility %] },
 *   retire: { year (years from now), monthly } | null - contributions stop, the monthly amount (today's money,
 *     rising with inflation) is drawn from spendable money,
 *   fi: { monthly expenses, multiple } | null, goals: [{ name, amount, year, spend }], target: { amount, year } | null }
 * start (projectionStart): { classes { cls: value }, classMonthly { cls: monthly }, fixed: [{ value, rate, monthly }],
 *   loans: [{ name, value, rate, emi }] }
 * "Spendable" = equity + debt + gold + cash + fixed-rate items (PPF, EPF, FD): what goals, retirement and financial
 * independence are judged on. Property and "other" count in net worth but are never sold by the projection.
 */
function projectPlan(plan, start, runs = 2000) {
  const Y = Math.max(1, Math.min(50, Math.round(plan.years || 20))), infl = (plan.inflation ?? 6) / 100, step = (plan.stepUp ?? 0) / 100
  const ret = Object.fromEntries(PROJ_CLASSES.map(([c, , m, v]) => [c, plan.returns?.[c] || [m, v]]))
  const flow = plan.flow || 'none', crashYear = plan.crashYear || 1
  const crash = plan.mode === 'crash' ? CRASHES[plan.crash] || CRASHES.gfc2008 : null
  const SPEND = ['equity', 'debt', 'gold', 'cash']
  const one = (draw, crashOn) => {
    const cls = Object.fromEntries(PROJ_CLASSES.map(([c]) => [c, start.classes?.[c] || 0]))
    const fixed = (start.fixed || []).map((f) => ({ ...f })), loans = (start.loans || []).map((l) => ({ ...l }))
    let invested = 0, income = plan.income || 0, expenses = plan.expenses || 0
    const out = [], spent = []
    for (let y = 1; y <= Y; y++) {
      const priceIdx = Math.pow(1 + infl, y), retired = !!plan.retire && y > plan.retire.year, rise = Math.pow(1 + step, y - 1)
      // 1. money going in this year (paid through the year, so it earns about half the year's return)
      const add = Object.fromEntries(PROJ_CLASSES.map(([c]) => [c, 0]))
      const fixedAdd = fixed.map(() => 0)
      if (!retired && flow !== 'none') {
        for (const [c, m] of Object.entries(start.classMonthly || {})) add[c] += m * 12 * rise
        fixed.forEach((f, k) => {
          const want = (f.monthly || 0) * 12 * rise
          fixedAdd[k] = f.cap ? Math.min(want, f.cap) : want
          add.debt += want - fixedAdd[k] // over a yearly cap (PPF: 1.5 lakh) the money goes to debt instead
        })
        if (flow === 'sip') add.equity += (plan.sip || 0) * 12 * rise
        if (flow === 'cashflow') { const surplus = Math.max(0, income - expenses) * 12, eq = surplus * (plan.investShare ?? 70) / 100; add.equity += eq; add.debt += surplus - eq }
      }
      // 2. loans: twelve EMIs; once one is cleared its EMI can be invested
      for (const l of loans) {
        const wasOpen = l.value > 0
        l.value = loanAfter(l.value, l.rate || 0, l.emi || 0, 12).balance
        if (plan.freedEmi && !wasOpen && !retired) add.equity += (l.emi || 0) * 12
      }
      invested += Object.values(add).reduce((t, v) => t + v, 0) + fixedAdd.reduce((t, v) => t + v, 0)
      // 3. growth: a crash year replays real returns, bands draw a lognormal year around the expectation
      const cy = crashOn && y >= crashYear && y < crashYear + crashOn.years.length ? crashOn.years[y - crashYear] : null
      for (const [c] of PROJ_CLASSES) {
        const [m, v] = ret[c], sd = v / 100
        const r = cy?.[c] != null ? cy[c] / 100 : draw ? Math.exp(Math.log(1 + m / 100) - sd * sd / 2 + sd * gauss(draw)) - 1 : m / 100
        cls[c] = Math.max(0, cls[c] * (1 + r) + add[c] * (1 + r / 2))
      }
      fixed.forEach((f, k) => { const r = (f.rate || 0) / 100; f.value = f.value * (1 + r) + fixedAdd[k] * (1 + r / 2) })
      // 4. spending: retirement draws, then goals due this year - from spendable money in proportion
      // retirement money (PPF, EPF) pays for retirement, not for goals along the way
      const free = () => SPEND.reduce((t, c) => t + cls[c], 0) + fixed.filter((f) => !f.locked).reduce((t, f) => t + f.value, 0)
      const spendable = () => SPEND.reduce((t, c) => t + cls[c], 0) + fixed.reduce((t, f) => t + f.value, 0)
      const take = (amt, all) => {
        const pot = all ? spendable() : free()
        if (pot <= 0 || amt <= 0) return 0
        const k = Math.min(1, amt / pot)
        for (const c of SPEND) cls[c] *= 1 - k
        for (const f of fixed) if (all || !f.locked) f.value *= 1 - k
        return Math.min(amt, pot)
      }
      if (retired) take(plan.retire.monthly * 12 * priceIdx, true)
      const beforeGoals = free()
      for (const g of plan.goals || []) if (g.spend && g.year === y) spent.push({ name: g.name, got: take(g.amount * priceIdx, false) })
      const owed = loans.reduce((t, l) => t + l.value, 0), sp = spendable()
      out.push({ y, nw: sp + cls.realestate + cls.other - owed, spendable: sp, free: free(), beforeGoals, invested, owed, priceIdx })
      income *= 1 + (plan.incomeGrowth ?? 0) / 100; expenses *= 1 + (plan.expenseGrowth ?? 0) / 100
    }
    return out
  }
  const path = one(null, crash)
  const sims = plan.mode === 'bands' ? Array.from({ length: runs }, (_, i) => one(rng(1000 + i), null)) : [path]
  const pct = (xs, p) => { const a = [...xs].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))] }
  const years = path.map((row, i) => {
    const v = sims.map((s) => s[i].nw), sp = sims.map((s) => s[i].spendable)
    return { y: row.y, p10: pct(v, 0.1), p50: pct(v, 0.5), p90: pct(v, 0.9), spendable50: pct(sp, 0.5), invested: row.invested, owed: row.owed, priceIdx: row.priceIdx }
  })
  const share = (f) => sims.filter(f).length / sims.length
  const inYears = (y) => y >= 1 && y <= Y
  const goals = (plan.goals || []).map((g) => {
    if (!inYears(g.year)) return { ...g, chance: null, need: null }
    const need = g.amount * Math.pow(1 + infl, g.year)
    return { ...g, need, chance: share((s) => (g.spend ? s[g.year - 1].beforeGoals : s[g.year - 1].free) >= need - 0.5) }
  })
  const target = plan.target && inYears(plan.target.year) ? (() => {
    const need = plan.target.amount * Math.pow(1 + infl, plan.target.year)
    return { ...plan.target, need, chance: share((s) => s[plan.target.year - 1].nw >= need - 0.5) }
  })() : null
  // financial independence: the first year the median spendable money covers `multiple` x a year's expenses
  const fiYear = plan.fi ? years.find((r) => r.spendable50 >= plan.fi.monthly * 12 * (plan.fi.multiple || 25) * r.priceIdx)?.y ?? null : null
  // retirement: does spendable money outlast the projection, and if not, from which year is it gone (median path)
  const retirement = plan.retire ? (() => {
    const emptyAt = (s) => s.find((r) => r.y > plan.retire.year && r.spendable < 1)?.y ?? null
    const empties = sims.map(emptyAt)
    return { lasts: share((s) => emptyAt(s) == null), emptyYear: pct(empties.map((e) => e ?? Infinity), 0.5) }
  })() : null
  const loansCleared = (start.loans || []).map((l) => { const r = loanAfter(l.value, l.rate || 0, l.emi || 0, Y * 12); return { name: l.name, year: r.cleared ? Math.ceil(r.cleared / 12) : null, month: r.cleared } })
  return { years, goals, target, fiYear, retirement, loansCleared, path: path.map((r) => r.nw), runs: sims.length }
}
/** The monthly SIP that reaches `amount` (today's money) in `year` years on the fixed-return path (bisection). */
function sipFor(plan, start, amount, year) {
  const need = amount * Math.pow(1 + (plan.inflation ?? 6) / 100, year)
  const at = (sip) => projectPlan({ ...plan, mode: 'fixed', flow: 'sip', sip, years: year, retire: null, goals: [] }, start, 1).years[year - 1].p50
  if (at(0) >= need) return 0
  let lo = 0, hi = 1e5
  while (at(hi) < need && hi < 1e9) hi *= 4
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (at(mid) >= need) hi = mid; else lo = mid }
  return hi
}
/** Today's net worth split for the projection: classes from holdings + items without their own rate; items that earn
 *  a rate (PPF, EPF, FD...) kept apart with their monthly contribution; loans with rate and EMI. Things you own are out. */
function projectionStart(rows, assets, today, goldNow) {
  const classes = Object.fromEntries(PROJ_CLASSES.map(([c]) => [c, 0])), classMonthly = {}, fixed = [], loans = []
  for (const r of rows) if (r.value != null) classes[holdingClass(r)] += r.value
  for (const a of assets) {
    if (isThing(a)) continue
    const k = kindOf(a.kind), now = assetValue(a, today, goldNow)
    if (k[3]) loans.push({ name: a.name, value: now, rate: a.rate || 0, emi: a.emi || 0 })
    else if (k[4] && a.rate > 0) fixed.push({ name: a.name, value: now, rate: a.rate, monthly: a.sip?.amt || 0,
      ...(a.kind === 'ppf' ? { cap: 150000 } : {}), ...(a.kind === 'ppf' || a.kind === 'epf' ? { locked: true } : {}) })
    else { classes[a.cls || k[2]] += now; if (a.sip?.amt) classMonthly[a.cls || k[2]] = (classMonthly[a.cls || k[2]] || 0) + a.sip.amt }
  }
  return { classes, classMonthly, fixed, loans }
}

/** The projection plan from portfolio.json -> only sane values, with defaults (today's rupees). */
function cleanPlan(p) {
  p = p && typeof p === 'object' ? p : {}
  const num = (v, lo, hi, d) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : d
  const ret = {}
  for (const [c, , m, v] of PROJ_CLASSES) { const x = p.returns?.[c]; ret[c] = Array.isArray(x) ? [num(x[0], -20, 40, m), num(x[1], 0, 80, v)] : [m, v] }
  // dates are real dates (`on`, YYYY-MM-DD) - a soft deadline: the Goals card warns as it nears or passes, nothing
  // stops. `by` (its year) and `year` (whole years from now, what the yearly engine counts in) follow from it, so a goal
  // doesn't drift as time passes. Older plans: `by` (a year) becomes 31 Dec of it; before that, `year` counted from now.
  const today = new Date(Date.now() + 19800e3).toISOString().slice(0, 10), nowY = +today.slice(0, 4)
  const when = (o, d) => {
    const okOn = /^\d{4}-\d{2}-\d{2}$/.test(o?.on || '') && !Number.isNaN(Date.parse(o.on)) && Math.abs(+o.on.slice(0, 4) - nowY) <= 60
    const by = Number.isInteger(o?.by) && o.by >= nowY - 50 && o.by <= nowY + 60 ? o.by : nowY + Math.round(num(o?.year, 1, 50, d))
    const on = okOn ? o.on : `${by}-12-31`
    return { on, by: +on.slice(0, 4), year: Math.max(1, Math.min(50, Math.round((Date.parse(on) - Date.parse(today)) / (365.25 * 864e5)))) }
  }
  // `from`: what pays for it - net worth item ids and 'pf:<portfolio id>'; empty = everything not earmarked
  const from = (a) => (Array.isArray(a) ? a : []).filter((x) => typeof x === 'string' && x && x.length <= 40).filter((x, i, all) => all.indexOf(x) === i).slice(0, 50)
  const goals = (Array.isArray(p.goals) ? p.goals : []).filter((g) => g && typeof g.name === 'string' && g.name.trim()).slice(0, 12)
    .map((g) => ({ name: g.name.trim().slice(0, 40), amount: num(g.amount, 1, 1e12, 0), ...when(g, 5), spend: g.spend !== false, from: from(g.from) })).filter((g) => g.amount > 0)
  return {
    years: Math.round(num(p.years, 1, 50, 20)), inflation: num(p.inflation, 0, 20, 6), stepUp: num(p.stepUp, 0, 50, 10),
    mode: ['fixed', 'bands', 'crash'].includes(p.mode) ? p.mode : 'bands', crash: CRASHES[p.crash] ? p.crash : 'gfc2008', crashYear: Math.round(num(p.crashYear, 1, 50, 1)),
    flow: ['none', 'sip', 'cashflow'].includes(p.flow) ? p.flow : 'sip', sip: num(p.sip, 0, 1e9, 0), income: num(p.income, 0, 1e9, 0), expenses: num(p.expenses, 0, 1e9, 0),
    incomeGrowth: num(p.incomeGrowth, -20, 50, 8), expenseGrowth: num(p.expenseGrowth, -20, 50, 6), investShare: num(p.investShare, 0, 100, 70), freedEmi: p.freedEmi !== false,
    returns: ret, real: p.real !== false,
    retire: p.retire && typeof p.retire === 'object' ? { ...when(p.retire, 20), monthly: num(p.retire.monthly, 0, 1e9, 0) } : null,
    fi: p.fi && typeof p.fi === 'object' ? { monthly: num(p.fi.monthly, 0, 1e9, 0), multiple: num(p.fi.multiple, 10, 60, 25) } : null,
    goals, target: p.target && typeof p.target === 'object' && num(p.target.amount, 1, 1e12, 0) > 0 ? { amount: p.target.amount, ...when(p.target, 10) } : null,
  }
}

// ---- money check-up (assets/money.js) ----
const lentLeft = (x) => Math.max(0, x.amt - x.paid.reduce((t, p) => t + p.amt, 0))
/** What the check-up needs to know. Pay and spending: typed (pf.me), else what the app already knows. safe: money you can
 *  reach (bank, cash, FDs, liquid items) after cards. top: the biggest single stock, % of money that isn't property or things. */
function moneyFacts(pf, rows, today, goldNow) {
  const n = netWorth(rows, pf.assets, today, goldNow), f = freedom(rows, pf, today, goldNow), sum = (xs, g) => xs.reduce((t, x) => t + g(x), 0), kind = (k) => n.items.filter((a) => a.kind === k)
  const card = sum(kind('card'), (a) => a.now), cover = (t) => sum(pf.family.policies.filter((x) => x.type === t), (x) => x.cover || 0)
  const base = n.gross - sum(n.split.filter((x) => x.cls === 'realestate' || x.cls === 'things'), (x) => x.value), by = new Map()
  for (const r of rows) if (r.value > 0 && r.kind !== 'mf' && !/\betf\b|bees$/i.test(`${r.name || ''} ${r.sym}`) && !/^INF/.test(r.isin || '')) by.set(r.sym, { name: r.name || r.sym, value: (by.get(r.sym)?.value || 0) + r.value })
  const top = [...by.values()].sort((a, b) => b.value - a.value)[0]
  return { income: pf.me.income || pf.work?.pay || pf.plan.income || null, spend: pf.me.spend || (f.perDay ? f.perDay * 365 / 12 : null), family: pf.me.family, loans: kind('loan').length, emi: sum(kind('loan'), (a) => a.emi || 0), owed: n.owed, card,
    safe: Math.max(0, sum(n.items.filter((a) => !a.liability && !isThing(a) && !a.id.startsWith('lent:') && (a.liquid || ['bank', 'cash', 'fd'].includes(a.kind))), (a) => a.now) - card),
    life: cover('life'), health: cover('health'), policies: pf.family.policies.length, invested: rows.some((r) => r.value > 0), top: top && base > 0 ? { name: top.name, pct: top.value / base * 100 } : null }
}
/** Life cover against loans + 10 years of spending, health against ₹10 lakh. left: the life cover after loans; years it then pays for. */
function coverCheck(f) {
  const need = f.family && f.spend ? f.owed + f.spend * 120 : 0, left = f.life - f.owed
  return { need, left, years: f.spend ? Math.max(0, left) / (f.spend * 12) : 0, lifeGap: Math.max(0, need - f.life), healthGap: Math.max(0, 1e6 - f.health) }
}
/** Out of 100: five parts of 20 (pts null = not known, left out and the rest scaled up); fix: the known part that loses most. */
function healthScore(f) {
  const lin = (v, zero, full) => Math.round(20 * Math.max(0, Math.min(1, (v - zero) / (full - zero)))), c = coverCheck(f)
  const parts = [
    { k: 'safe', label: 'Emergency fund', pts: f.spend ? lin(f.safe / f.spend, 0, 6) : null },
    { k: 'loans', label: 'Loans', pts: !f.income ? (f.owed ? null : 20) : f.loans && !f.emi ? null : Math.max(0, lin(f.emi / f.income, 0.5, 0.2) - (f.card > f.income ? 10 : 0)) },
    { k: 'cover', label: 'Insurance', pts: !f.policies || (f.family && !f.spend) ? null : Math.round(10 * Math.min(1, f.health / 1e6) + 10 * (c.need ? Math.min(1, f.life / c.need) : 1)) },
    { k: 'save', label: 'Savings rate', pts: f.income && f.spend ? lin(1 - f.spend / f.income, 0, 0.3) : null },
    { k: 'spread', label: 'Spread', pts: !f.invested ? null : f.top ? lin(f.top.pct, 40, 10) : 20 },
  ]
  const got = parts.filter((p) => p.pts != null), told = f.income || f.spend, worst = got.filter((p) => p.pts < 15).sort((a, b) => a.pts - b.pts)[0]
  return { parts, known: got.length, score: told && got.length >= 2 ? Math.round(got.reduce((t, p) => t + p.pts, 0) / got.length * 5) : null, fix: told && worst || null }
}
/** A fund's holdings file -> its shares [{ name, pct }], biggest first. */
const parseFundHoldings = (j) => (Array.isArray(j?.data) ? j.data : []).filter((x) => Array.isArray(x) && /^(equity|foreign securities)/i.test(x[3] || '') && x[5] > 0).map((x) => ({ name: String(x[1]), pct: x[5] })).sort((a, b) => b.pct - a.pct)
const companyKey = (s) => words(s).filter((w) => !/^(limited|ltd|the|inc|corp|corporation|co|company|and|of|india)$/.test(w)).join('')
/** A fund's fee in AMFI's list, which is in order of name: halving the pages finds it. page(n) -> that page. */
async function findFee(page, name) {
  const key = (s) => words(s).join(' '), want = key(name)
  let lo = 1, hi = (await page(1))?.meta?.pageCount || 0
  for (let i = 0; lo <= hi && i < 20; i++) {
    const mid = (lo + hi) >> 1, d = (await page(mid))?.data || [], hit = d.filter((x) => key(x.Scheme_Name) === want).at(-1)
    if (hit) return { regular: parseNum(hit.R_TER), direct: parseNum(hit.D_TER) }
    if (!d.length) return null
    if (key(d.at(-1).Scheme_Name) < want) lo = mid + 1; else if (key(d[0].Scheme_Name) > want) hi = mid - 1; else return null
  }
  return null
}
/** rows: priced holdings; hold: { sym: shares of that fund }; fees: { code: { fee, direct } }, own: typed ones. */
function xray(rows, hold, fees, own = {}) {
  const total = rows.reduce((t, r) => t + r.value, 0), by = new Map(), isFund = (r) => r.kind === 'mf' || /^INF/.test(r.isin || ''), one = new Map()
  for (const r of rows) { const x = one.get(r.sym); one.set(r.sym, x ? { ...x, value: x.value + r.value } : r) } // the same fund in two portfolios
  const add = (name, value, via) => { const k = companyKey(name), x = by.get(k) || { name, value: 0, own: 0, via: [] }; x.value += value; if (via) x.via.push(via); else x.own += value; by.set(k, x) }
  const funds = []
  for (const r of one.values()) {
    if (!isFund(r)) { add(r.name || r.sym, r.value); continue }
    const t = fees[r.code], mine = own[r.code || r.sym], fee = mine ?? t?.fee ?? null
    funds.push({ sym: r.sym, code: r.code, name: r.name || r.sym, value: r.value, fee, save: mine == null && t?.direct != null && fee > t.direct ? r.value * (fee - t.direct) / 100 : 0, seen: !!hold[r.sym]?.length })
    for (const s of hold[r.sym] || []) add(s.name, r.value * s.pct / 100, r.sym)
  }
  const pairs = [], seen = funds.filter((f) => f.seen)
  for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) {
    const b = new Map(hold[seen[j].sym].map((s) => [companyKey(s.name), s.pct])), same = hold[seen[i].sym].map((s) => ({ name: s.name, pct: Math.min(s.pct, b.get(companyKey(s.name)) || 0) })).filter((s) => s.pct > 0).sort((x, y) => y.pct - x.pct), pct = same.reduce((t, s) => t + s.pct, 0)
    if (pct >= 20) pairs.push({ a: seen[i].name, b: seen[j].name, pct, same: same.length, names: same.slice(0, 3).map((s) => s.name) })
  }
  const known = funds.filter((f) => f.fee != null)
  return { total, funds: funds.sort((a, b) => b.value - a.value), fees: known.reduce((t, f) => t + f.value * f.fee / 100, 0), feeKnown: known.length, save: funds.reduce((t, f) => t + f.save, 0), pairs: pairs.sort((a, b) => b.pct - a.pct),
    stocks: [...by.values()].map((x) => ({ ...x, pct: total ? x.value / total * 100 : 0 })).sort((a, b) => b.value - a.value) }
}
// Income tax, FY 2026-27 (unchanged by Budget 2026), under 60: [slab width, rate]; rebate: no tax up to this income
const REGIMES = { now: { slabs: [[4e5, 0], [4e5, 0.05], [4e5, 0.1], [4e5, 0.15], [4e5, 0.2], [4e5, 0.25], [Infinity, 0.3]], std: 75000, rebate: 12e5 }, old: { slabs: [[2.5e5, 0], [2.5e5, 0.05], [5e5, 0.2], [Infinity, 0.3]], std: 50000, rebate: 5e5 } }
/** Slab tax on `taxable` before cess. gains: share gains, taxed apart - they count towards the rebate's limit but get none. */
function slabTax(taxable, regime, gains = 0) {
  const r = REGIMES[regime]
  let left = taxable, tax = 0
  for (const [w, rate] of r.slabs) { const x = Math.min(left, w); tax += x * rate; left -= x; if (left <= 0) break }
  if (taxable + gains <= r.rebate) return 0
  return regime === 'now' && !gains ? Math.min(tax, taxable - r.rebate) : tax // just past the limit: never more than what's past it
}
/** What already counts for 80C this financial year: EPF and PPF money in, ELSS bought, life premiums. */
function auto80c(pf, today) {
  const from = `${fyOf(today)}-04-01`, out = []
  for (const a of pf.assets) if (a.kind === 'epf' || a.kind === 'ppf') out.push({ name: a.name, amt: (a.adds || []).filter((x) => x.d >= from && x.d <= today).reduce((t, x) => t + x.amt, 0) })
  for (const h of pf.holdings) if (/elss|tax ?saver/i.test(h.name || '')) out.push({ name: h.name, amt: lotsOf(h).filter((l) => l.d >= from && l.d <= today && l.p > 0).reduce((t, l) => t + l.q * l.p, 0) })
  for (const x of pf.family.policies) if (x.type === 'life' && x.amt) out.push({ name: x.name, amt: x.amt * 12 / EVERY[x.every] })
  return out.filter((x) => x.amt >= 1).map((x) => ({ ...x, amt: Math.round(x.amt) }))
}
/** Both regimes on your numbers (pf.itr). gains: taxOn() of the year's share sales, the same in both. */
function taxPlan(itr, auto, gains, today) {
  const n = (k, max = Infinity) => Math.min(itr[k] || 0, max), income = n('salary') + n('other'), g = gains.st + gains.lt, std = (r) => Math.min(REGIMES[r].std, n('salary'))
  const all80c = auto.reduce((t, x) => t + x.amt, 0) + n('c80'), used80c = Math.min(150000, all80c)
  const side = (r, ded) => { const taxable = Math.max(0, income - std(r) - ded); return { taxable, total: Math.round((slabTax(taxable, r, g) + gains.tax) * 1.04) } }
  const rest = n('d80', 100000) + n('nps', 50000) + n('home', 200000) + n('hra'), now = side('now', 0), old = side('old', used80c + rest), better = old.total < now.total ? 'old' : 'now'
  const due = Math.min(now.total, old.total) - n('tds'), fy = fyOf(today)
  return { now, old, better, diff: Math.abs(now.total - old.total), used80c, left80c: 150000 - used80c, oldFull: side('old', 150000 + rest).total, due,
    advance: due >= 10000 ? [['06-15', 15], ['09-15', 45], ['12-15', 75], ['03-15', 100]].map(([md, pct]) => ({ d: `${md < '04' ? fy + 1 : fy}-${md}`, pct, amt: Math.round(due * pct / 100) })) : [] }
}
/** Spare money into the loan, or invested? Both judged on the day the loan would have ended, after 12.5% tax on gains.
 *  Prepaying keeps the EMI, so the loan ends sooner and the EMIs after that are invested. */
function prepayOrInvest({ bal, rate, emi, extra, inv }) {
  extra = Math.min(extra, bal)
  const was = loanCost(bal, rate, emi), now = loanCost(bal - extra, rate, emi), i = Math.pow(1 + inv / 100, 1 / 12) - 1
  if (!was || !now) return null
  let a = bal, b = bal - extra, pot = 0, put = 0
  for (let m = 0; m < was.months; m++) { const pay = (x) => Math.min(emi, x * (1 + rate / 1200)), pa = pay(a), pb = pay(b); a = a * (1 + rate / 1200) - pa; b = b * (1 + rate / 1200) - pb; pot = pot * (1 + i) + (pa - pb); put += pa - pb }
  const net = (v, cost) => v - Math.max(0, v - cost) * TAX.lt
  return { saved: was.interest - now.interest, months: was.months - now.months, prepay: net(pot, put), invest: net(extra * Math.pow(1 + i, was.months), extra) }
}
/** Rent or buy: what you'd be worth after `stay` years. Whoever pays less each month invests the difference. */
function rentOrBuy({ price, down, rate, rent, stay, grow, up, inv }) {
  const loan = price * (1 - down / 100), r = rate / 1200, emi = !loan ? 0 : r ? loan * r / (1 - Math.pow(1 + r, -240)) : loan / 240, upfront = price - loan + price * 0.07, i = Math.pow(1 + inv / 100, 1 / 12) - 1
  let bal = loan, rentPot = upfront, buyPot = 0, even = null, out = null
  for (let m = 1; m <= 360; m++) {
    const y = Math.floor((m - 1) / 12), home = price * Math.pow(1 + grow / 100, m / 12), own = (bal > 0.5 ? emi : 0) + price * Math.pow(1 + grow / 100, y) * 0.01 / 12, pay = rent * Math.pow(1 + up / 100, y)
    bal = Math.max(0, bal * (1 + r) - (bal > 0.5 ? emi : 0)); rentPot = rentPot * (1 + i) + Math.max(0, own - pay); buyPot = buyPot * (1 + i) + Math.max(0, pay - own)
    const buy = home - bal + buyPot
    if (m % 12 === 0 && even == null && buy >= rentPot) even = m / 12
    if (m === Math.round(stay) * 12) out = { buy, rent: rentPot }
  }
  return { ...out, emi, upfront, even }
}
/** A car's cost a month: what it loses, its upkeep, and what the money would have earned. */
function newOrUsed({ nw, used, keep, nup, uup, inv }) {
  const one = (p, dep, upkeep) => { const sale = p * Math.pow(1 - dep, keep); return { sale, month: (p - sale + upkeep * keep + p * (Math.pow(1 + inv / 100, keep) - 1)) / (keep * 12) } }, a = one(nw, 0.15, nup), b = one(used, 0.12, uup)
  return { fresh: a.month, used: b.month, freshSale: a.sale, usedSale: b.sale }
}
if (typeof module !== 'undefined') module.exports = { lentLeft, moneyFacts, coverCheck, healthScore, parseFundHoldings, findFee, xray, slabTax, auto80c, taxPlan, prepayOrInvest, rentOrBuy, newOrUsed, cleanPlan, PROJ_CLASSES, CRASHES, projectPlan, sipFor, projectionStart, loanAfter, NETWORK, NEVER_SENT, netByHost, inWatchlist, GF_DATE, taxCost, equityTaxed, schedule112A, ASSET_KINDS, ASSET_CLASSES, THING_TYPES, yearsSince, assetValue, dueContributions, savingsStreak, goalPace, nthDate, nextDue, doneDate, calendarItems, calendarAhead, subTotals, hasSecret, familyRows, familyDoc, LEVELS, hourly, hoursText, habit, RACE, raceAt, yearStory, goalMonth, freedom, envelopeOrder, loanCost, loanHit, DRILLS, drillRun, guessState, applyTaps, spendWeek, sipSooner, moneyIn, moneyTotals, moneyCsv, holdingClass, netWorth, importDiff, MASK, maskMsg, dhanRows, eventDate, upcomingEvents, MARKET_KINDS, sellHolding, xirr, portfolioFlows, benchmark, TAX, isLong, realised, taxOn, openLots, harvest, cleanLots, lotsOf, withLots, actionFactor, applyAction, parseAction, fyOf, fyLabel, dividendSummary, fmt, pctText, croreShort, hexRgb, isHex, luminance, heat, bucketColors, THEMES, THEME_TOKENS, resolveTheme, sectorRow, sectorSummary, sortRows, allStocks, movers, indexRow, mcQuote, mcHistoryUrl, mcBars, barStats, ticks, researchLinks, fundLinks, RANGES, feedPools, feedPage, barFacts, saneSector, rssItems, mergeNews, NEWS_EVERY, feedFiltered, filterOn, FEED_KINDS, FONTS, fontNameOk, fontStack, fontKind, googleFontUrl, newerVersion, latestRelease, RELEASES_API, squarify, pdfLines, casHoldings, parseAmfiNav, matchRank, parseFunds, planText, searchFunds, fundNavs, fundBars, fundReturns, PLACES, findPlaces, filingKind, parseScreener, resultsSummary, screenerUrl, cleanFilter, sameFilter, FEED_TEMPLATES, cleanTemplates, saveTemplate, marketOpen, parseNum, splitCsv, parseHoldings, decodeText, bracketSymbol, fileKind, xlsxSheets, htmlTableCsv, cleanSymbol, inPortfolio, holdingId, normDate, mergeHoldings, valuePortfolio, heldFor, cleanPortfolio, ALERT_KINDS, ALERT_METRICS, ALERT_MODES, levelAlertOk, FEED_PAGE1, FEED_PAGE, FEED_THEMES }
