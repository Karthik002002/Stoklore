// Trade mode: a separate five-tab app (Home, Watch, Orders, Algos, Server) over the normal one, drawn here and fed by
// the server's /api/trade/* and /api/algos/* through MainActivity.laptopApi (lapi, algos.js). Opened by the Trade
// button in the top bar, closed by Done or Back. PAPER ONLY: the server refuses any other mode (app/routers/trade.py).
// Design: design/mobile/trading-app.html. Every string from the server is escaped.
const tr = { acct: null, on: false, tab: 'home', home: null, watch: null, list: null, stock: null, sym: null, iv: '5m', health: null, err: null, busy: false, timer: 0, sheet: null, ord: 'open' }
const TR_TABS = [
  ['home', 'Home', '<path d="M3.5 10.2 12 3.5l8.5 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-4.5v-6h-5v6H5A1.5 1.5 0 0 1 3.5 19z"/>'],
  ['watch', 'Watch', '<path d="M3 17l5.5-5.5 4 4L21 7"/><path d="M15 7h6v6"/>'],
  ['orders', 'Orders', '<rect x="4.5" y="3" width="15" height="18" rx="3"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4"/>'],
  ['algos', 'Algos', '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>'],
  ['server', 'Server', '<rect x="3.5" y="4" width="17" height="7" rx="2"/><rect x="3.5" y="13" width="17" height="7" rx="2"/><path d="M7.5 7.5h.01M7.5 16.5h.01"/>'],
]
const trSvg = (d, w = 25, sw = 1.8) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
const trRs = (v, d = 0) => `${v < 0 ? '−' : ''}₹${fmt(Math.abs(v ?? 0), d)}`
const trSigned = (v, d = 0) => `${v > 0 ? '+' : ''}${trRs(v, d)}`
const trTone = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : 'dim')
const trPct = (v) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`)

function tradeOpen() {
  let root = $('trade')
  if (!root) {
    root = document.createElement('div'); root.id = 'trade'
    root.innerHTML = `<div id="tr-view"></div><nav id="tr-tabs">${TR_TABS.map(([k, l, d]) => `<button data-tr="tab" data-v="${k}">${trSvg(d)}<span>${l}</span>${k === 'server' ? '<i id="tr-dot"></i>' : ''}</button>`).join('')}</nav><div id="tr-sheet"></div>`
    root.addEventListener('click', tradeClick)
    document.body.appendChild(root)
  }
  tr.on = true; document.body.classList.add('trade-on'); trGo(tr.tab)
}
function tradeClose() { tr.on = false; clearTimeout(tr.timer); trSheet(null); document.body.classList.remove('trade-on') }
// Android back: sheet, then stock, then leave Trade mode (wired in app.js window.onBack)
function tradeBack() {
  if (!tr.on) return false
  if (tr.sheet) trSheet(null); else if (tr.sym) { tr.sym = null; tr.stock = null; trDraw() } else tradeClose()
  return true
}

function trGo(tab) {
  tr.tab = tab; tr.sym = null; tr.err = null
  for (const b of $('tr-tabs').children) b.classList.toggle('on', b.dataset.v === tab)
  $('tr-view').scrollTop = 0; trDraw(); trPoll()
}

async function trGet(path) {
  const r = await lapi('GET', path)
  if (r.status === 200) { try { return JSON.parse(r.body) } catch { tr.err = 'The server sent something unreadable' } }
  else tr.err = r.status === -1 ? 'setup' : r.status === 401 ? 'signin' : r.status ? trDetail(r) : 'offline'
  return null
}
const trDetail = (r) => { try { return String(JSON.parse(r.body).detail).slice(0, 200) } catch { return `Error ${r.status}` } }

async function trLoad() {
  const t = tr.tab
  if (!tr.tpl) { const tpl = await trGet('/api/trade/chart-template'); tr.tpl = tpl ?? TR_TPL; if (!tr.ivSet && tr.tpl.intervals.includes(tr.tpl.interval)) tr.iv = tr.tpl.interval }
  if (tr.sym) { const sym = tr.sym, iv = tr.iv; try { const s = await trBars(sym, iv); if (tr.sym === sym && tr.iv === iv) { tr.stock = s; tr.err = null } } catch (e) { tr.err = `No prices for ${sym}: ${e.message}` } }
  else if (t === 'home' || t === 'orders') { const h = await trGet(`/api/trade/home${tr.acct ? `?account_id=${tr.acct}` : ''}`); if (h) tr.home = h }
  else if (t === 'watch') { const w = await trGet(`/api/trade/watch${tr.list ? `?list_name=${encodeURIComponent(tr.list)}` : ''}`); if (w) { tr.watch = w; tr.list = w.list; trQuotes(w) } }
  else if (t === 'algos') await alLoad()
  if (t === 'server' || !tr.health) { const h = await trGet('/api/algos/health'); if (h) tr.health = h }
  const dot = $('tr-dot'); if (dot) dot.className = tr.health ? (tr.health.ok ? 'ok' : 'bad') : ''
  if (tr.on && t === tr.tab) trDraw()
}
// every 5 s on screens with prices, 15 s otherwise; one timer; nothing while hidden or a ticket is open
function trPoll() {
  clearTimeout(tr.timer)
  if (!tr.on) return
  if (!document.hidden && !tr.sheet) trLoad()
  tr.timer = setTimeout(trPoll, tr.tab === 'server' || tr.tab === 'algos' ? 15000 : 5000)
}

// ---- screens -------------------------------------------------------------------------------------------------
function trNav(title, right = '') {
  return `<div class="tr-nav"><button class="tr-done" data-tr="done">Done</button><span class="tr-paper">Paper</span></div>
    <div class="tr-title"><h1>${title}</h1>${right}</div>`
}
function trState(icon, title, text, btns) { return `<div class="tr-state"><div class="tr-state-i">${icon}</div><b>${title}</b><p>${text}</p>${btns}</div>` }
function trProblem() {
  if (tr.err === 'setup') return trState('🖥️', 'Set your server address', 'Trade mode talks to your Stoklore server over Tailscale.', '<button class="tr-btn blue" data-tr="address">Set address</button>')
  if (tr.err === 'signin') return trState('🔑', 'Sign in once', 'Sign in to your server; Trade mode uses the same sign-in.', '<button class="tr-btn blue" data-tr="signin">Sign in</button>')
  return trState('📡', 'Can’t reach the server', tr.err === 'offline' ? 'Check that Tailscale is on, on this phone.' : esc(tr.err), '<button class="tr-btn grey" data-tr="retry">Retry</button>')
}

function trDraw() {
  const v = $('tr-view'); if (!v) return
  const data = tr.sym ? tr.stock : { home: tr.home, orders: tr.home, watch: tr.watch, algos: al.s, server: tr.health }[tr.tab]
  if (!data && tr.err) { v.innerHTML = trNav(tr.sym || TR_TABS.find((x) => x[0] === tr.tab)[1]) + trProblem(); return }
  if (!data) { v.innerHTML = trNav(tr.sym || TR_TABS.find((x) => x[0] === tr.tab)[1]) + '<div class="tr-load"><i></i></div>'; return }
  if (tr.sym && trc && $('tr-lwc') && trc.key === trKey(data)) return trStockTick(data)
  if (trc) { trc.chart.remove(); trc = null }
  v.innerHTML = tr.sym ? trStock(data) : { home: trHome, orders: trOrders, watch: trWatch, algos: trAlgos, server: trServer }[tr.tab](data)
  if (tr.sym) trLoadLib().then(() => { if (tr.sym === data.symbol && $('tr-lwc') && !trc) { $('tr-lwc').innerHTML = ''; trChart(data) } }).catch(() => {})
}

function trPosRow(p, exit) {
  const long = p.direction === 'long', q = Math.abs(p.quantity)
  return `<div class="tr-row" data-tr="stock" data-v="${esc(p.symbol)}"><div class="tr-main"><div class="tr-n">${esc(p.symbol)}</div>
    <div class="tr-s">${long ? '+' : '−'}${fmt(q, 0)} · ${fmt(p.entry_price)} → ${p.current_price == null ? '…' : fmt(p.current_price)}</div></div>
    <div class="tr-end"><div class="tr-p ${trTone(p.pnl)}">${p.pnl == null ? '—' : trSigned(p.pnl)}</div></div>
    ${exit ? `<button class="tr-pill" data-tr="exit-ask" data-v="${p.id}">Exit</button>` : ''}</div>`
}

function trHome(h) {
  const acct = h.accounts.length > 1 ? `<button class="tr-acct" data-tr="acct">${esc(h.account.name)} ▾</button>` : `<span class="tr-sub">${esc(h.account.name)}</span>`
  return `${trNav('Today', acct)}
    <div class="tr-eyebrow">Profit &amp; loss today</div>
    <div class="tr-hero ${trTone(h.pnl)}">${trSigned(h.pnl)}</div>
    <div class="tr-delta"><span class="tr-badge ${trTone(h.realised)}">Realised ${trSigned(h.realised)}</span><span class="tr-badge ${trTone(h.unrealised)}">Open ${trSigned(h.unrealised)}</span></div>
    <div class="tr-stats"><div><small>Available</small><strong>${trRs(h.available)}</strong></div><div><small>In trades</small><strong>${trRs(h.used)}</strong></div><div><small>Balance</small><strong>${trRs(h.balance)}</strong></div></div>
    <div class="tr-sec"><b>Positions</b>${h.positions.length ? `<a data-tr="tab" data-v="orders">See all</a>` : ''}</div>
    ${h.positions.length ? `<div class="tr-group">${h.positions.slice(0, 6).map((p) => trPosRow(p, false)).join('')}</div>` : '<div class="tr-empty">No open positions. Find a stock in Watch and tap Buy.</div>'}
    ${tr.health && !tr.health.ok ? `<button class="tr-warn" data-tr="tab" data-v="server">Server needs a look · ${esc(tr.health.checks.filter((c) => c.ok === false).map((c) => c.name).join(', '))}</button>` : ''}`
}

function trWatch(w) {
  if (!w.lists.length) return trNav('Watch') + '<div class="tr-empty">No watchlists yet. Add stocks to a list in Stoklore and they show here.</div>'
  return `${trNav('Watch')}
    <div class="tr-chips">${w.lists.map((l) => `<button data-tr="list" data-v="${esc(l)}" class="${l === w.list ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
    ${w.symbols.length ? `<div class="tr-group">${w.symbols.map((sym) => ({ symbol: sym, ...(tr.quotes?.[sym] ?? {}) })).map((r) => `<div class="tr-row" data-tr="stock" data-v="${esc(r.symbol)}"><div class="tr-main"><div class="tr-n">${esc(r.symbol)}</div></div>
      <div class="tr-end"><div class="tr-p">${r.price == null ? '—' : fmt(r.price)}</div><span class="tr-chg ${r.change > 0 ? 'up' : r.change < 0 ? 'down' : 'flat'}">${trPct(r.change)}</span></div></div>`).join('')}</div>` : '<div class="tr-empty">This list is empty.</div>'}`
}

function trCandles(bars, lines) {
  if (bars.length < 2) return '<div class="tr-empty" style="height:190px;display:grid;place-items:center">No chart for this interval yet.</div>'
  const W = 340, H = 190
  const lo = Math.min(...bars.map((b) => b[3]), ...lines.map((l) => l[0])), hi = Math.max(...bars.map((b) => b[2]), ...lines.map((l) => l[0]))
  const y = (v) => 10 + (H - 20) * (1 - (v - lo) / ((hi - lo) || 1)), bw = W / bars.length
  const c = bars.map(([, o, h, l, cl], i) => { const col = cl >= o ? 'var(--tr-up)' : 'var(--tr-down)', x = i * bw + bw / 2
    return `<line x1="${x}" x2="${x}" y1="${y(h)}" y2="${y(l)}" stroke="${col}"/><rect x="${x - bw * 0.32}" y="${y(Math.max(o, cl))}" width="${bw * 0.64}" height="${Math.max(1.5, Math.abs(y(o) - y(cl)))}" rx="1" fill="${col}"/>` }).join('')
  const ls = lines.map(([v, col, t]) => `<line x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="${col}" stroke-dasharray="3 4"/><rect x="${W - 80}" y="${y(v) - 9}" width="80" height="18" rx="5" fill="${col}"/><text x="${W - 40}" y="${y(v) + 4}" fill="#000" font-size="11" font-weight="600" text-anchor="middle">${esc(t)}</text>`).join('')
  return `<svg class="tr-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${c}${ls}</svg>`
}

// ---- the stock screen: a full chart (lightweight-charts, vendor/, Apache-2.0) in the style of a trading terminal ----
// Built once per symbol/interval/style; the 5 s poll only feeds it new bars, so a crosshair or a scroll-back stays put.
// Without the library (still loading, or a WebView without canvas) the plain SVG candles above stand in.
// The chart template comes from the server (GET /api/trade/chart-template, app/routers/trade.py); this copy is used
// only until it arrives or if the server can't be reached. Your own picks (style, indicators) are kept on the phone.
const TR_TPL = { intervals: ['1m', '5m', '15m', '1H', '1D'], interval: '5m', type: 'candles',
  colors: { up: '#089981', down: '#f23645', line: '#2962ff', grid: 'rgba(255,255,255,.045)', text: '#8b8f98', entry: '#2962ff', stop: '#f23645', target: '#089981' },
  indicators: [{ id: 'vol', name: 'Volume', about: 'bars under the price', kind: 'volume', on: true, color: '#5d606b' }, { id: 'ema20', name: 'EMA 20', about: 'exponential moving average', kind: 'ema', length: 20, on: true, color: '#f7a600' }] }
const trT = () => tr.tpl ?? TR_TPL
const trC = () => ({ ...TR_TPL.colors, ...trT().colors })
const trType = () => store.get('trade.type', trT().type || 'candles')
const trInd = () => { try { const v = store.get('trade.ind', ''); if (v) return JSON.parse(v) } catch { /* the template's defaults */ } return trT().indicators.filter((i) => i.on).map((i) => i.id) }
const trIndOn = () => trT().indicators.filter((i) => trInd().includes(i.id))

// ---- prices, straight from the phone to the price source (the same one the rest of the app uses), never via the server
const TR_RES = { '1m': ['1', 5], '5m': ['5', 20], '15m': ['15', 45], '1H': ['60', 120], '1D': ['1D', 700] } // resolution, days back
const trMc = (sym, res, days, back) => { const now = Math.floor(Date.now() / 1000); return `https://priceapi.moneycontrol.com/techCharts/indianMarket/stock/history?symbol=${encodeURIComponent(sym)}&resolution=${res}&from=${now - days * 86400}&to=${now}&countback=${back}&currencyCode=INR` }
const trIst = (t) => t + 19800 // bars carry IST wall-clock seconds, so the chart's axis reads Indian time
const trDay = (t) => Math.floor(trIst(t) / 86400)
async function trBars(sym, iv) {
  const [res, days] = TR_RES[iv] ?? TR_RES['5m']
  const raw = mcBars(await cached(`trbars:${sym}:${iv}`, 4e3, () => getJson(trMc(sym, res, days, 400))), '')
  if (!raw.length) throw new Error('the price source sent no bars')
  const bars = raw.map((b) => [trIst(b.t), b.o, b.h, b.l, b.c, b.v || 0]), last = raw.at(-1)
  // today's session from these bars; the previous session's close for the change (daily bars: the bar before)
  const today = iv === '1D' ? [raw.at(-1)] : raw.filter((b) => trDay(b.t) === trDay(last.t))
  const prev = iv === '1D' ? raw.at(-2)?.c : raw.filter((b) => trDay(b.t) < trDay(last.t)).at(-1)?.c
  return { symbol: sym, price: last.c, change: prev ? (last.c / prev - 1) * 100 : null, bars,
    day: { open: today[0].o, high: Math.max(...today.map((b) => b.h)), low: Math.min(...today.map((b) => b.l)), volume: today.reduce((t, b) => t + (b.v || 0), 0) } }
}
// Watch: each symbol's last two daily bars -> price and today's change, four at a time
async function trQuotes(w) {
  tr.quotes ??= {}
  const queue = [...w.symbols]
  await Promise.all([...Array(4)].map(async () => { for (let sym; (sym = queue.shift());) {
    try { const b = mcBars(await cached(`trq:${sym}`, 10e3, () => getJson(trMc(sym, '1D', 10, 2))), ''); if (b.length) tr.quotes[sym] = { price: b.at(-1).c, change: b.length > 1 ? (b.at(-1).c / b.at(-2).c - 1) * 100 : null } } catch { /* stays — */ }
  } }))
  if (tr.on && tr.tab === 'watch' && !tr.sym && tr.watch === w) trDraw()
}
let trc = null, trLib = null
// the test DOM (jsdom) has no canvas: there the SVG candles stand in, as they would if the script failed to load
const trLoadLib = () => trLib || (trLib = new Promise((ok, no) => { if (window.LightweightCharts) return ok(); if (/jsdom/.test(navigator.userAgent)) return no(); const el = document.createElement('script'); el.src = 'vendor/lightweight-charts.js'; el.onload = ok; el.onerror = no; document.head.appendChild(el) }))
const trVol = (v) => (v >= 1e7 ? `${(v / 1e7).toFixed(2)}Cr` : v >= 1e5 ? `${(v / 1e5).toFixed(2)}L` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : fmt(v, 0))
function trEma(bars, n) { const k = 2 / (n + 1); let e = null; return bars.map((b) => ({ time: b[0], value: (e = e == null ? b[4] : b[4] * k + e * (1 - k)) })).slice(n - 1) }
function trVwap(bars) { let day = null, pv = 0, v = 0; return bars.map((b) => { const d = Math.floor(b[0] / 86400); if (d !== day) { day = d; pv = 0; v = 0 } const tp = (b[2] + b[3] + b[4]) / 3; pv += tp * (b[5] || 0); v += b[5] || 0; return { time: b[0], value: v ? pv / v : tp } }) }
const trPos = (sym) => (tr.home?.positions ?? []).concat(tr.home?.pending ?? []).find((p) => p.symbol === sym)

const trKey = (s) => `${s.symbol}|${tr.iv}|${trType()}|${trInd().join()}|${JSON.stringify(trT().colors)}`

function trStock(s) {
  const pos = trPos(s.symbol), d = s.day, type = trType()
  const tone = trTone(s.change), chg = s.price != null && s.change != null ? s.price - s.price / (1 + s.change / 100) : null
  return `<div class="tv-top"><button class="tr-back" data-tr="back" aria-label="Back">${trSvg('<path d="M15 5 8 12l7 7"/>', 24, 2.4)}</button>
      <div class="tv-id"><b>${esc(s.symbol)}</b><span>NSE · ${esc(tr.iv)}</span></div><span class="tr-paper">Paper</span></div>
    <div class="tv-quote"><span class="tv-last" id="tv-last">${s.price == null ? '—' : fmt(s.price)}</span>
      <span class="tv-chg ${tone}" id="tv-chg">${chg == null ? '' : `${chg > 0 ? '+' : '−'}${fmt(Math.abs(chg))} `}(${trPct(s.change)})</span><i class="tv-live"></i></div>
    <div class="tv-bar">
      <div class="tv-ivs">${trT().intervals.map((i) => `<button data-tr="iv" data-v="${i}" class="${i === tr.iv ? 'on' : ''}">${i}</button>`).join('')}</div>
      <button class="tv-tool" data-tr="ctype" aria-label="Chart style">${trSvg(type === 'candles' ? '<path d="M7 4v16M17 4v16"/><rect x="5" y="8" width="4" height="7" rx="1"/><rect x="15" y="6" width="4" height="9" rx="1"/>' : type === 'line' ? '<path d="M3 17l5-6 4 3 8-9"/>' : '<path d="M3 17l5-6 4 3 8-9V20H3z"/>', 20, 1.8)}</button>
      <button class="tv-tool fx" data-tr="ind" aria-label="Indicators">ƒx</button></div>
    <div class="tv-chartbox"><div class="tv-legend" id="tv-legend"></div><div id="tr-lwc" class="tv-chart">${window.LightweightCharts ? '' : trCandles(s.bars.slice(-80), [])}</div></div>
    ${d ? `<div class="tv-stats"><div><small>Open</small><b>${fmt(d.open)}</b></div><div><small>High</small><b class="up">${fmt(d.high)}</b></div><div><small>Low</small><b class="down">${fmt(d.low)}</b></div><div><small>Volume</small><b>${trVol(d.volume)}</b></div></div>` : ''}
    ${pos ? `<div class="tv-pos"><div class="tr-main"><div class="tr-s" style="margin:0">${pos.status === 'pending' ? 'Limit order waiting' : `${pos.direction === 'long' ? 'Long' : 'Short'} position`}</div><div class="tr-n">${fmt(Math.abs(pos.quantity), 0)} @ ${fmt(pos.entry_price)}</div></div>
      <div class="tr-end"><div class="tr-p ${trTone(pos.pnl)}">${pos.pnl == null ? '—' : trSigned(pos.pnl, 2)}</div></div><button class="tr-pill" data-tr="exit-ask" data-v="${pos.id}">${pos.status === 'pending' ? 'Cancel' : 'Close'}</button></div>` : ''}
    <div class="tr-bar tv-trade"><button class="tv-sell" data-tr="ticket" data-v="sell"><small>SELL</small><b id="tv-sp">${s.price == null ? '—' : fmt(s.price)}</b></button>
      <button class="tv-buy" data-tr="ticket" data-v="buy"><small>BUY</small><b id="tv-bp">${s.price == null ? '—' : fmt(s.price)}</b></button></div>`
}

function trLegend(bar, prev) {
  const el = $('tv-legend'); if (!el || !bar) return
  const [, o, h, l, c, v] = bar, ch = prev ? (c - prev[4]) / prev[4] * 100 : null, t = c >= o ? 'up' : 'down'
  const at = (arr) => arr?.find((x) => x.time === bar[0])?.value
  el.innerHTML = `<div><span>O</span><b class="${t}">${fmt(o)}</b><span>H</span><b class="${t}">${fmt(h)}</b><span>L</span><b class="${t}">${fmt(l)}</b><span>C</span><b class="${t}">${fmt(c)}</b>${ch == null ? '' : `<b class="${ch >= 0 ? 'up' : 'down'}">${ch >= 0 ? '+' : ''}${ch.toFixed(2)}%</b>`}</div>
    <div>${trIndOn().map((i) => i.kind === 'volume' ? `<span>Vol</span><b>${trVol(v || 0)}</b>` : `<span style="color:${esc(i.color)}">${esc(i.name)}</span><b style="color:${esc(i.color)}">${fmt(at(trc?.data[i.id]))}</b>`).join('')}</div>`
}

function trChart(s) {
  const box = $('tr-lwc'); if (!box || s.bars.length < 2) return
  const L = window.LightweightCharts, type = trType(), ind = trInd(), TRC = trC()
  let chart
  try {
    chart = L.createChart(box, { autoSize: true, layout: { background: { type: 'solid', color: 'transparent' }, textColor: TRC.text, fontSize: 11, fontFamily: '-apple-system, system-ui, Roboto, sans-serif', attributionLogo: true },
      grid: { vertLines: { color: TRC.grid }, horzLines: { color: TRC.grid } }, crosshair: { mode: L.CrosshairMode.Normal, vertLine: { color: '#5d606b', labelBackgroundColor: '#2a2e39' }, horzLine: { color: '#5d606b', labelBackgroundColor: '#2a2e39' } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: ind.includes('vol') ? 0.22 : 0.06 } },
      timeScale: { borderVisible: false, timeVisible: tr.iv !== '1D', secondsVisible: false, rightOffset: 4, barSpacing: 7 },
      handleScale: { axisPressedMouseMove: { time: true, price: false } }, localization: { priceFormatter: (p) => fmt(p) } })
  } catch { box.innerHTML = trCandles(s.bars.slice(-80), []); return }
  const main = type === 'candles' ? chart.addSeries(L.CandlestickSeries, { upColor: TRC.up, downColor: TRC.down, wickUpColor: TRC.up, wickDownColor: TRC.down, borderVisible: false })
    : type === 'line' ? chart.addSeries(L.LineSeries, { color: TRC.line, lineWidth: 2 })
    : chart.addSeries(L.AreaSeries, { lineColor: TRC.line, topColor: 'rgba(41,98,255,.35)', bottomColor: 'rgba(41,98,255,0)', lineWidth: 2 })
  const vol = ind.includes('vol') ? chart.addSeries(L.HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false }) : null
  if (vol) chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })
  const lines = {}
  for (const i of trIndOn()) if (i.kind !== 'volume') lines[i.id] = chart.addSeries(L.LineSeries, { lineWidth: 1.5, color: i.color, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false })
  trc = { key: trKey(s), chart, main, vol, lines, type, data: {}, bars: [] }
  trFeed(s)
  const pos = trPos(s.symbol)
  if (pos) {
    main.createPriceLine({ price: pos.entry_price, color: TRC.entry, lineWidth: 1, lineStyle: L.LineStyle.Dashed, title: pos.status === 'pending' ? 'LIMIT' : `${pos.direction === 'long' ? 'LONG' : 'SHORT'} ${fmt(Math.abs(pos.quantity), 0)}` })
    for (const l of (pos.stop_losses ?? []).slice(0, 1)) main.createPriceLine({ price: l.price, color: TRC.stop, lineWidth: 1, lineStyle: L.LineStyle.Dashed, title: 'SL' })
    for (const l of (pos.targets ?? []).slice(0, 1)) main.createPriceLine({ price: l.price, color: TRC.target, lineWidth: 1, lineStyle: L.LineStyle.Dashed, title: 'TP' })
  }
  chart.timeScale().scrollToRealTime()
  chart.subscribeCrosshairMove((p) => { const i = p.time == null ? trc.bars.length - 1 : trc.bars.findIndex((b) => b[0] === p.time); trLegend(trc.bars[i], trc.bars[i - 1]) })
}

// every bar again: setData keeps the user's scroll and zoom, and 400 bars is nothing to redraw
function trFeed(s) {
  const c = trc, b = s.bars, TRC = trC(); c.bars = b
  c.main.setData(c.type === 'candles' ? b.map(([time, open, high, low, close]) => ({ time, open, high, low, close })) : b.map((x) => ({ time: x[0], value: x[4] })))
  c.vol?.setData(b.map((x) => ({ time: x[0], value: x[5] || 0, color: `${x[4] >= x[1] ? TRC.up : TRC.down}73` })))
  c.data = Object.fromEntries(trIndOn().filter((i) => i.kind !== 'volume').map((i) => [i.id, i.kind === 'vwap' ? trVwap(b) : trEma(b, i.length || 20)]))
  for (const k in c.lines) c.lines[k].setData(c.data[k])
  trLegend(b.at(-1), b.at(-2))
}

// the screen around the chart, without rebuilding the chart
function trStockTick(s) {
  const set = (id, t) => { const el = $(id); if (el) el.textContent = t }
  set('tv-last', s.price == null ? '—' : fmt(s.price)); set('tv-sp', s.price == null ? '—' : fmt(s.price)); set('tv-bp', s.price == null ? '—' : fmt(s.price))
  const chg = s.price != null && s.change != null ? s.price - s.price / (1 + s.change / 100) : null, el = $('tv-chg')
  if (el) { el.className = `tv-chg ${trTone(s.change)}`; el.textContent = `${chg == null ? '' : `${chg > 0 ? '+' : '−'}${fmt(Math.abs(chg))} `}(${trPct(s.change)})` }
  if (trc) trFeed(s)
}

function trIndSheet() {
  const ind = trInd()
  trSheet(`<div class="tr-th">Indicators</div><div class="tr-group" style="margin-top:14px">${trT().indicators.map((i) => `<div class="tr-row" data-tr="ind-t" data-v="${esc(i.id)}"><span class="tv-sw" style="background:${esc(i.color)}"></span><div class="tr-main"><div class="tr-n" style="font-weight:500">${esc(i.name)}</div><div class="tr-s">${esc(i.about || '')}</div></div><span class="tr-sw${ind.includes(i.id) ? ' on' : ''}"></span></div>`).join('')}</div>`)
}

function trOrders(h) {
  const seg = `<div class="tr-seg">${[['open', `Open · ${h.positions.length}`], ['pending', `Waiting · ${h.pending.length}`], ['done', `Filled · ${h.fills.length}`]].map(([k, l]) => `<button data-tr="ord" data-v="${k}" class="${tr.ord === k ? 'on' : ''}">${l}</button>`).join('')}</div>`
  let body
  if (tr.ord === 'pending') body = h.pending.length ? `<div class="tr-group">${h.pending.map((p) => `<div class="tr-row"><div class="tr-main"><div class="tr-n"><span class="${p.direction === 'long' ? 'up' : 'down'}">${p.direction === 'long' ? 'Buy' : 'Sell'}</span> ${fmt(p.quantity, 0)} ${esc(p.symbol)}</div><div class="tr-s">Limit ${fmt(p.entry_price)}</div></div><button class="tr-pill red" data-tr="exit-ask" data-v="${p.id}">Cancel</button></div>`).join('')}</div>` : '<div class="tr-empty">No limit orders waiting.</div>'
  else if (tr.ord === 'done') body = h.fills.length ? `<div class="tr-group">${h.fills.map((f) => `<div class="tr-row"><div class="tr-main"><div class="tr-n">${esc(f.symbol)}</div><div class="tr-s">${f.direction === 'long' ? '+' : '−'}${fmt(f.quantity, 0)} · ${fmt(f.entry)} → ${fmt(f.exit)}</div></div><div class="tr-end"><div class="tr-p ${trTone(f.pnl)}">${trSigned(f.pnl)}</div></div></div>`).join('')}</div>` : '<div class="tr-empty">Nothing closed today yet.</div>'
  else body = h.positions.length ? `<div class="tr-group">${h.positions.map((p) => trPosRow(p, true)).join('')}</div><button class="tr-btn red" style="margin-top:16px;width:100%" data-tr="exit-all-ask">Exit all positions</button>` : '<div class="tr-empty">No open positions.</div>'
  return trNav('Orders', `<span class="tr-sub ${trTone(h.unrealised)}">${trSigned(h.unrealised)}</span>`) + seg + body
}

function trAlgos(s) {
  const all = s.algos.reduce((t, a) => t + (a.live?.pnl ?? 0), 0), run = s.algos.filter((a) => AL_AWAKE.includes(a.status)).length
  return `${trNav('Algos')}<div class="tr-eyebrow">All algos today</div><div class="tr-hero ${trTone(all)}" style="font-size:38px">${trSigned(all)}</div>
    <div class="tr-sub" style="margin-top:6px">${run} running · ${s.algos.length} strategies${s.closed ? ` · ${esc(s.closed)}` : ''}</div>
    <div class="tr-group" style="margin-top:18px">${s.algos.map((a) => { const [b, tone] = alBadge(a, s.now); return `<div class="tr-row" data-al="open" data-v="${esc(a.strategy)}"><div class="tr-main"><div class="tr-n">${esc(a.strategy)}</div><div class="tr-s"><span class="${tone === 'mute' ? 'dim' : tone}">● ${esc(b)}</span>${a.settings ? ` · ${esc(a.settings.symbols.join(', '))}` : ''}</div></div>
      <div class="tr-end"><div class="tr-p ${trTone(a.live?.pnl ?? 0)}">${trSigned(a.live?.pnl ?? 0)}</div></div></div>` }).join('')}</div>`
}

const TR_ICONS = { API: ['#0a84ff', '<path d="M8 6 3 12l5 6M16 6l5 6-5 6"/>'], Database: ['#5e5ce6', '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>'], 'Free prices': ['#32d74b', '<path d="M3 17l5.5-5.5 4 4L21 7"/>'], 'Algo engine': ['#ff375f', '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>'], 'Dhan login': ['#ff9f0a', '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3"/>'], Backups: ['#64d2ff', '<path d="M4 7h16v13H4zM9 11h6M3 4h18v3H3z"/>'], Memory: ['#bf5af2', '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 7V4M12 7V4M17 7V4M7 20v-3M12 20v-3M17 20v-3"/>'], Disk: ['#8e8e93', '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 15h.01M11 15h6"/>'], 'CPU load': ['#30b0c7', '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>'] }
function trServer(h) {
  const tick = (ok) => ok === false ? `<span class="tr-x">${trSvg('<path d="M6 6l12 12M18 6 6 18"/>', 18, 2.6)}</span>` : ok ? `<span class="up">${trSvg('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 18, 2.6)}</span>` : '<span class="dim">–</span>'
  return `${trNav('Server')}
    <div class="tr-card tr-health"><div class="tr-ring ${h.ok ? 'ok' : 'bad'}">${trSvg(h.ok ? '<path d="m5 12.5 4.5 4.5L19 7.5"/>' : '<path d="M12 7v6M12 17h.01"/>', 26, 2.6)}</div>
      <div><b>${h.ok ? 'All systems normal' : 'Something needs a look'}</b><div class="tr-sub">${esc(h.host)}${h.uptime ? ` · up ${esc(h.uptime)}` : ''}</div></div></div>
    <div class="tr-group" style="margin-top:16px">${h.checks.map((c) => { const [col, d] = TR_ICONS[c.name] ?? ['#8e8e93', '<circle cx="12" cy="12" r="8"/>']
      return `<div class="tr-row tr-ic"><span class="tr-sq" style="background:${c.ok === false ? 'var(--tr-down)' : col}">${trSvg(d, 18, 2.2)}</span><div class="tr-main"><div class="tr-n" style="font-weight:500">${esc(c.name)}</div><div class="tr-s">${esc(c.detail)}</div></div>${tick(c.ok)}</div>` }).join('')}</div>
    <div class="tr-sub" style="text-align:center;margin-top:12px">Checked ${new Date(h.checked * 1000).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div>`
}

// ---- sheets: order ticket, confirmations, account picker ------------------------------------------------------
function trSheet(html) {
  tr.sheet = html; const el = $('tr-sheet'); if (!el) return
  const open = el.querySelector('.tr-panel') // already up: swap its content, so typing or a toggle doesn't replay the slide-in
  if (html && open) open.innerHTML = `<div class="tr-grab"></div>${html}`
  else el.innerHTML = html ? `<div class="tr-dim" data-tr="close"></div><div class="tr-panel"><div class="tr-grab"></div>${html}</div>` : ''
  el.classList.toggle('on', !!html)
  if (!html) trPoll()
}

function trTicket(side) {
  const s = tr.stock; if (!s || s.price == null) return toast('No price yet - try again in a moment')
  tr.t = { side, qty: 1, type: 'market', price: s.price }
  trTicketDraw()
}
function trTicketDraw() {
  const s = tr.stock, t = tr.t, buy = t.side === 'buy', px = t.type === 'limit' ? +($('tr-lim')?.value || t.price) : s.price
  const stop = +($('tr-stop')?.value || 0), tgt = +($('tr-tgt')?.value || 0)
  const risk = stop ? Math.abs(px - stop) * t.qty : null, reward = tgt ? Math.abs(tgt - px) * t.qty : null
  trSheet(`<div class="tr-thead"><div><div class="tr-th">${buy ? 'Buy' : 'Sell'} ${esc(s.symbol)}</div><div class="tr-sub">${t.type === 'limit' ? 'Limit' : 'Market'} · ${fmt(s.price)}</div></div>
      <div class="tr-mode"><button class="on">Paper</button><button data-tr="live-off">Live</button></div></div>
    <div class="tr-qty"><button data-tr="qty" data-v="-1" aria-label="Less">−</button><div><strong>${fmt(t.qty, 0)}</strong><small>shares · ${trRs(px * t.qty)}</small></div><button data-tr="qty" data-v="1" aria-label="More">+</button></div>
    <div class="tr-seg" style="margin-top:12px"><button data-tr="otype" data-v="market" class="${t.type === 'market' ? 'on' : ''}">Market</button><button data-tr="otype" data-v="limit" class="${t.type === 'limit' ? 'on' : ''}">Limit</button></div>
    ${t.type === 'limit' ? `<label class="tr-fld" style="margin-top:12px"><small>Limit price</small><input id="tr-lim" inputmode="decimal" value="${esc($('tr-lim')?.value || fmt(s.price).replace(/,/g, ''))}"></label>` : ''}
    <div class="tr-two"><label class="tr-fld"><small>Stop loss <em class="down">${risk != null ? `−${trRs(risk)}` : ''}</em></small><input id="tr-stop" inputmode="decimal" placeholder="optional" value="${esc($('tr-stop')?.value || '')}"></label>
      <label class="tr-fld"><small>Target <em class="up">${reward != null ? `+${trRs(reward)}` : ''}</em></small><input id="tr-tgt" inputmode="decimal" placeholder="optional" value="${esc($('tr-tgt')?.value || '')}"></label></div>
    ${risk && reward ? `<div class="tr-rr"><i style="width:${Math.round(risk / (risk + reward) * 100)}%"></i></div><div class="tr-rrl"><span>Risk ${trRs(risk)}</span><span>1 : ${(reward / risk).toFixed(1)}</span><span>Reward ${trRs(reward)}</span></div>` : ''}
    <div class="tr-lines"><div><span>Available</span><b>${tr.home ? trRs(tr.home.available) : '—'}</b></div></div>
    <button class="tr-btn ${buy ? 'buy' : 'sell'}" style="width:100%;margin-top:14px" data-tr="place" ${tr.busy ? 'disabled' : ''}>${tr.busy ? 'Placing…' : `${buy ? 'Buy' : 'Sell'} ${fmt(t.qty, 0)} · Paper`}</button>`)
}

async function trPost(path, body, ok) {
  tr.busy = true; if (tr.t && tr.sheet) trTicketDraw()
  const r = await lapi('POST', path, body)
  tr.busy = false
  if (r.status === 200) { trSheet(null); if (ok) toast(typeof ok === 'function' ? ok(JSON.parse(r.body)) : ok); tr.t = null; trLoad() }
  else { toast(trDetail(r)); if (tr.t && tr.sheet) trTicketDraw() }
}

function trConfirm(title, text, yes, act, v) {
  trSheet(`<div class="tr-th">${title}</div><p class="tr-sub" style="margin:6px 0 16px;line-height:1.45">${text}</p>
    <button class="tr-btn red" style="width:100%" data-tr="${act}" data-v="${v}">${yes}</button><button class="tr-btn grey" style="width:100%;margin-top:8px" data-tr="close">Keep</button>`)
}

function tradeClick(e) {
  e.stopPropagation() // Trade mode handles its own taps; the app behind it never sees them
  const t = e.target
  if (t.closest('input')) return
  const al = t.closest('[data-al]'); if (al) return algosTap(al)
  const el = t.closest('[data-tr]'); if (!el) return
  const v = el.dataset.v, h = tr.home, all = (h?.positions ?? []).concat(h?.pending ?? [])
  switch (el.dataset.tr) {
    case 'done': return tradeClose()
    case 'tab': trSheet(null); return trGo(v)
    case 'retry': tr.err = null; trDraw(); return trLoad()
    case 'address': return Native.openLaptop(true)
    case 'signin': return Native.openLaptop(false)
    case 'list': tr.list = v; tr.watch = null; trDraw(); return trLoad()
    case 'stock': tr.sym = v; tr.stock = null; $('tr-view').scrollTop = 0; trDraw(); return trLoad()
    case 'back': tr.sym = null; tr.stock = null; return trDraw()
    case 'iv': tr.iv = v; tr.ivSet = true; tr.stock = null; trDraw(); return trLoad()
    case 'ctype': { const t = ['candles', 'line', 'area'], cur = trType(); store.set('trade.type', t[(t.indexOf(cur) + 1) % 3]); return trDraw() }
    case 'ind': return trIndSheet()
    case 'ind-t': { const i = trInd(); store.set('trade.ind', JSON.stringify(i.includes(v) ? i.filter((x) => x !== v) : [...i, v])); trIndSheet(); return trDraw() }
    case 'ord': tr.ord = v; return trDraw()
    case 'acct': return trSheet(`<div class="tr-th">Paper account</div><div class="tr-group" style="margin-top:12px">${h.accounts.map((a) => `<div class="tr-row" data-tr="acct-pick" data-v="${a.id}"><div class="tr-main"><div class="tr-n">${esc(a.name)}</div></div>${a.id === h.account.id ? '<span class="up">✓</span>' : ''}</div>`).join('')}</div>`)
    case 'acct-pick': tr.acct = +v; tr.home = null; trDraw(); return trSheet(null)
    case 'ticket': return trTicket(v)
    case 'qty': tr.t.qty = Math.max(1, tr.t.qty + +v); return trTicketDraw()
    case 'otype': tr.t.type = v; return trTicketDraw()
    case 'live-off': return toast('Live trading comes later - paper orders only for now')
    case 'place': {
      const lim = +($('tr-lim')?.value || 0), stop = +($('tr-stop')?.value || 0) || null, target = +($('tr-tgt')?.value || 0) || null
      if (tr.t.type === 'limit' && !lim) return toast('Enter a limit price')
      return trPost('/api/trade/order', { account_id: h?.account.id ?? 0, symbol: tr.stock.symbol, side: tr.t.side, quantity: tr.t.qty, order_type: tr.t.type, limit_price: tr.t.type === 'limit' ? lim : null, stop, target, mode: 'paper' },
        (r) => r.status === 'pending' ? `Limit order placed at ${fmt(r.entry_price)}` : `Filled at ${fmt(r.entry_price)}`)
    }
    case 'exit-ask': { const p = all.find((x) => String(x.id) === v); if (!p) return
      return p.status === 'pending' ? trConfirm(`Cancel ${esc(p.symbol)} order?`, `The limit order at ${fmt(p.entry_price)} is removed.`, 'Cancel order', 'exit', v)
        : trConfirm(`Exit ${esc(p.symbol)}?`, `Closes ${fmt(Math.abs(p.quantity), 0)} at the live price${p.pnl != null ? ` (now ${trSigned(p.pnl)})` : ''}.`, 'Exit position', 'exit', v) }
    case 'exit': return trPost(`/api/trade/positions/${encodeURIComponent(v)}/close`, null, (r) => r.cancelled ? 'Order cancelled' : `Closed at ${fmt(r.closed_at)}`)
    case 'exit-all-ask': return trConfirm('Exit every position?', `Closes ${h.positions.map((p) => esc(p.symbol)).join(', ')} at the live price, and cancels waiting orders.`, 'Exit all', 'exit-all', '')
    case 'exit-all': return trPost(`/api/trade/close-all?account_id=${h.account.id}`, null, (r) => r.failed.length ? `Closed ${r.closed}; ${r.failed.length} failed` : `Closed ${r.closed}`)
    case 'close': return trSheet(null)
  }
}
document.addEventListener('input', (e) => { if (tr.sheet && tr.t && e.target.closest?.('#tr-sheet input')) { const id = e.target.id, pos = e.target.selectionStart; trTicketDraw(); const n = $(id); if (n) { n.focus(); n.setSelectionRange(pos, pos) } } })
document.addEventListener('visibilitychange', () => { if (tr.on && !document.hidden) trPoll() })
