// Watchlists: any number of named lists (portfolio.json watchlists), a watched stock belonging to one or more
// (watch[].lists). Shown at the top of Markets; the ☆ on a stock's page and the stock card's "Watchlist" button
// open the picker. Loaded before app.js (only functions; app.js's helpers are used when they're called).
// Taps are data-w="what:arg". Alerts, the Watchlist widget and filings keep using the one watch list.

const wls = { sel: null, del: null, pick: null }
const wlSel = () => {
  const pf = portfolio(), v = wls.sel ?? store.get('watch.sel', 'all')
  return v === 'all' || pf.watchlists.some((l) => l.id === v) ? v : 'all'
}

/** The Watchlists block on Markets: list chips, then each stock with its live price and today's move. */
function marketsWatchHtml() {
  const pf = portfolio(), sel = wlSel(), rows = inWatchlist(pf.watch, sel)
  const chips = [['all', `All ${pf.watch.length}`], ...pf.watchlists.map((l) => [l.id, `${l.name} ${inWatchlist(pf.watch, l.id).length}`])]
  return `<div class="sec">Watchlists<span class="act"><button class="pill" data-w="manage">+ / manage</button></span></div>
    <div class="chips">${chips.map(([id, l]) => `<button data-w="sel:${esc(id)}" class="${sel === id ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
    <div class="panel">${rows.length ? rows.map((w) => {
      const p = priceOf(w), pct = p?.price != null && p.prev ? (p.price / p.prev - 1) * 100 : null
      const to = w.kind === 'mf' ? `fund/${w.code}` : `stock/${encodeURIComponent(w.sym)}`
      return `<div class="li"><div class="grow" data-push="${to}"><div class="t1">${esc(w.kind === 'mf' ? w.name : w.sym)}</div><div class="t2">${w.kind === 'mf' ? 'Mutual fund · NAV' : esc(w.name)}</div></div>
        <div class="r" data-push="${to}"><div class="b">${p?.price != null ? `₹${fmt(p.price)}` : '—'}</div><div class="t2">${pctSpan(pct)}</div></div>
        <button class="pill" data-w="pick:${esc(w.sym)}" aria-label="Lists">☆</button></div>`
    }).join('') : `<div class="state" style="padding:14px">${pf.watch.length ? 'Nothing in this list yet.' : 'Nothing watched yet.'} Tap ☆ on a stock's or fund's page, or "Watchlist" on any stock card, to add it - to as many lists as you like.</div>`}</div>`
}
const repaintWatch = () => { const el = $('mwatch'); if (el) el.innerHTML = marketsWatchHtml() }

/** Prices ET's sector feed doesn't carry: the last two daily closes (ETFs, SME), the last two NAVs (funds). */
async function priceWatch(force) {
  const today = todayIST()
  await Promise.all(portfolio().watch.filter((w) => !(w.et && memberIndex.get(String(w.et))) && (force || !hd.prices.has(w.sym))).map((w) => w.kind === 'mf'
    ? queued(() => mfNavFor(w.code, force)).then((p) => hd.prices.set(w.sym, p)).catch(() => {})
    : queued(() => barsFor('stock', w.sym, '1M', force)).then((bars) => {
      const last = bars.at(-1), prior = bars.at(-2)
      if (!last) return
      const lastDay = new Date((last.t + 19800) * 1000).toISOString().slice(0, 10)
      hd.prices.set(w.sym, { price: last.c, prev: lastDay === today ? prior?.c ?? null : last.c })
    }).catch(() => {})))
}

/** The picker: which lists this stock is in (tick any number), and a new list on the spot. */
function watchSheet(sym, name, et) {
  wls.pick = { sym, name: name || portfolio().watch.find((w) => w.sym === sym)?.name || sym, et: et || null }
  renderWatchSheet(); $('sheet').classList.add('on', 'big')
}
function renderWatchSheet() {
  const pf = portfolio(), { sym, name } = wls.pick, w = pf.watch.find((x) => x.sym === sym), lists = w ? w.lists : []
  $('sheet').innerHTML = `<h3>${esc(/^MF\d+$/.test(sym) ? name : sym)}</h3><div class="mute">${/^MF\d+$/.test(sym) ? 'Mutual fund' : esc(name)}</div>
    <div class="fxh">In these watchlists</div><div class="panel" style="margin:6px 0">${pf.watchlists.map((l) => `<button class="li" data-w="toggle:${esc(l.id)}">
      <div class="grow"><div class="t1">${esc(l.name)}</div><div class="t2">${inWatchlist(pf.watch, l.id).length} watched</div></div>
      <span class="pill"${lists.includes(l.id) ? ' style="color:var(--accent);border-color:var(--accent)"' : ''}>${lists.includes(l.id) ? '✓ in' : 'add'}</span></button>`).join('')}</div>
    <div style="display:flex;gap:6px;margin:6px 0"><input class="in" id="wlnew" maxlength="30" placeholder="New watchlist, e.g. IT, Banks, Ideas"><button class="btn" style="flex:none;padding:0 14px" data-w="newfor">Add</button></div>
    <div class="note" style="padding:0 0 8px">${/^MF\d+$/.test(sym) ? 'Watched funds can have NAV alerts' : 'Watched stocks get price alerts and their filings on Holdings'}, and show on Markets and the Watchlist widget.</div>
    <div class="btnrow fxbtns"><button class="btn primary" data-h="close">Done</button></div>`
}
/** Puts the stock in / out of a list; out of every list = no longer watched. */
function toggleList(id) {
  const pf = portfolio(), { sym, name, et } = wls.pick, w = pf.watch.find((x) => x.sym === sym)
  let watch
  if (!w) watch = [...pf.watch, { sym, name, et, lists: [id], ...(/^MF\d+$/.test(sym) ? { kind: 'mf', code: sym.slice(2) } : {}) }]
  else {
    const lists = w.lists.includes(id) ? w.lists.filter((x) => x !== id) : [...w.lists, id]
    watch = lists.length ? pf.watch.map((x) => x.sym === sym ? { ...x, lists } : x) : pf.watch.filter((x) => x.sym !== sym)
  }
  if (!savePortfolio({ ...pf, watch })) return
  renderWatchSheet(); afterWatchChange()
}
function newList(name) {
  const pf = portfolio()
  name = (name || '').trim().slice(0, 30)
  if (!name) { toast('Give the list a name'); return null }
  if (pf.watchlists.length >= 20) { toast('20 watchlists at most'); return null }
  const id = `w${Date.now().toString(36).slice(-7)}`
  return savePortfolio({ ...pf, watchlists: [...pf.watchlists, { id, name }] }) ? id : null
}
function manageSheet() {
  const pf = portfolio()
  $('sheet').innerHTML = `<h3>Watchlists</h3><div class="mute" style="font-size:11px">Names save as you type. Deleting a list keeps its stocks in your other lists (a stock in no list is no longer watched).</div>
    <div class="panel" style="margin:8px 0">${pf.watchlists.map((l) => `<div class="li"><input class="in" data-wlname="${esc(l.id)}" value="${esc(l.name)}" maxlength="30">
      <span class="mute" style="flex:none">${inWatchlist(pf.watch, l.id).length}</span>
      ${l.id === 'main' ? '' : `<button class="pill" data-w="del:${esc(l.id)}">${wls.del === l.id ? 'tap again' : 'delete'}</button>`}</div>`).join('')}</div>
    <div style="display:flex;gap:6px;margin:6px 0"><input class="in" id="wlnew" maxlength="30" placeholder="New watchlist"><button class="btn" style="flex:none;padding:0 14px" data-w="new">Add</button></div>
    <div class="btnrow fxbtns"><button class="btn primary" data-h="close">Done</button></div>`
  $('sheet').classList.add('on', 'big')
}
function afterWatchChange() {
  if (current.name === 'markets') repaintWatch()
  const star = $('wbtn')
  if (star) { const on = portfolio().watch.some((w) => w.sym === star.dataset.v); star.classList.toggle('on', on); star.innerHTML = on ? I.starOn : I.star }
}

function watchTap(el) {
  const [k, v] = el.dataset.w.split(/:(.*)/s)
  const pf = portfolio()
  switch (k) {
    case 'sel': wls.sel = v; store.set('watch.sel', v); return repaintWatch()
    case 'pick': return watchSheet(v)
    case 'pickm': { const [sym, et, ...name] = v.split('|'); return watchSheet(sym, name.join('|'), et || null) } // from a stock card
    case 'toggle': return toggleList(v)
    case 'newfor': { const id = newList($('wlnew').value); if (id) toggleList(id); return }
    case 'new': if (newList($('wlnew').value)) { manageSheet(); repaintWatch() } return
    case 'manage': wls.del = null; return manageSheet()
    case 'del': {
      if (wls.del !== v) { wls.del = v; return manageSheet() }
      wls.del = null
      const watch = pf.watch.map((w) => ({ ...w, lists: w.lists.filter((x) => x !== v) })).filter((w) => w.lists.length)
      savePortfolio({ ...pf, watchlists: pf.watchlists.filter((l) => l.id !== v), watch })
      if (wls.sel === v) { wls.sel = 'all'; store.set('watch.sel', 'all') }
      manageSheet(); return repaintWatch()
    }
  }
}
// list names save as you type
document.addEventListener('input', (e) => {
  const id = e.target.dataset?.wlname
  if (!id) return
  const pf = portfolio(), name = e.target.value.trim().slice(0, 30)
  if (name) { savePortfolio({ ...pf, watchlists: pf.watchlists.map((l) => l.id === id ? { ...l, name } : l) }); repaintWatch() }
})
