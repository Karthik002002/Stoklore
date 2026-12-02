// Reports (#/reports/<tab>) and the holding actions behind them: splits / bonuses, dividends. Loaded BEFORE
// app.js (whose last lines open the first screen, which may be Holdings) - only functions here, which use app.js's helpers when called (portfolio, savePortfolio, setTop, toast, the sheet). Taps are data-r="what:arg".

const RTABS = [['returns', 'Returns'], ['tax', 'Tax'], ['dividends', 'Dividends'], ['actions', 'Splits & bonuses']]
const rp = { tab: 'returns', form: null, fy: null, nifty: undefined } // nifty: undefined = not loaded, null = unavailable

function reportsScreen(tab) {
  rp.tab = RTABS.some(([k]) => k === tab) ? tab : store.get('reports.tab', RTABS[0][0])
  setTop({ title: 'Reports', small: selPf() === 'all' ? 'All portfolios' : pfName(hd.sel), back: true, right: refreshBtn() })
  current.refresh = (force) => loadReports(force)
  renderReports(); loadReports(); endIntro()
}
/** Prices (for today's value) and, for Returns, the Nifty 50's daily closes since the first buy. */
async function loadReports(force) {
  spin(true)
  try { await priceHoldings(force) } catch {}
  if (rp.tab === 'returns') {
    const first = returnsData().flows[0]?.d
    if (first) {
      const from = Math.floor(dayMs(first) / 1000) - 10 * 86400, now = Math.floor(Date.now() / 1000), back = Math.ceil((now - from) / 86400 * 5 / 7) + 10
      rp.nifty = await cached(`nifty:${first}`, 3600e3, async () => mcBars(await getJson(`https://priceapi.moneycontrol.com/techCharts/indianMarket/index/history?symbol=${encodeURIComponent('in;NSX')}&resolution=1D&from=${from}&to=${now}&countback=${back}&currencyCode=INR`), '1Y'), force).catch(() => null)
    }
  }
  spin(false)
  renderReports()
}
const mine = (list) => selPf() === 'all' ? list : list.filter((x) => (x.pf || 'main') === hd.sel)
const dayText = (d) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
const ACTION_TEXT = (x) => x.kind === 'bonus' ? `Bonus ${x.a}:${x.b} (${x.a} free for every ${x.b})` : `Split: every ${x.b} share${x.b > 1 ? 's' : ''} → ${x.a}`

function renderReports() {
  if (current.name !== 'reports') return
  const tabs = `<div class="chips stabs">${RTABS.map(([k, l]) => `<button data-r="tab:${k}" class="${rp.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`
  view.innerHTML = tabs + ({ returns: returnsHtml, tax: taxHtml, actions: actionsHtml }[rp.tab] || dividendsHtml)()
}

// ---- returns: XIRR (yours, each stock's) against the same money in the Nifty 50 ----
const pctOrDash = (r) => r == null ? '—' : `<span class="${pctClass(r)}">${pctText(r * 100)}</span>`
const valueNow = (h) => { const px = priceOf(h)?.price; return px != null ? h.qty * px : null }
function returnsData() {
  const pf = portfolio()
  return portfolioFlows(mine(pf.holdings), mine(pf.sells), mine(pf.divs), valueNow, todayIST())
}
function returnsHtml() {
  const pf = portfolio(), { flows, left } = returnsData()
  if (!flows.some((f) => f.buy)) return `<div class="state">Returns need buy dates. Edit a holding and set its buy date (or import a broker file that has one) - then this shows your yearly return against the Nifty 50.</div>`
  const r = xirr(flows), bm = rp.nifty?.length ? benchmark(flows, rp.nifty, todayIST()) : null
  const sum = (k) => flows.filter((f) => f[k]).reduce((t, f) => t + f.a, 0)
  const put = -sum('buy'), got = sum('sale') + sum('div'), now = sum('now'), gain = got + now - put
  const short = (Date.now() - dayMs(flows[0].d)) / 864e5 < 365
  const per = mine(pf.holdings).map((h) => {
    const f = portfolioFlows([h], mine(pf.sells).filter((x) => x.sym === h.sym && x.pf === h.pf), mine(pf.divs).filter((x) => x.sym === h.sym && x.pf === h.pf), valueNow, todayIST())
    return { h, r: f.left.length ? null : xirr(f.flows) }
  }).filter((x) => x.r != null).sort((a, b) => b.r - a.r)
  return `<div class="panel hsum"><div class="fk">Your yearly return (XIRR)</div><div class="fbig">${pctOrDash(r)}</div>
    <div class="kv">${kvHtml([['Nifty 50, same days', bm ? pctOrDash(bm.xirr) : rp.nifty === null ? 'unavailable' : '…'], ['Gain', `<span class="${pctClass(gain)}">${sinr(gain)}</span>`],
      ['Put in', inr(put)], ['Taken out + dividends', inr(got)], ['Worth now', inr(now)], ['Since', dayText(flows[0].d)]])}</div></div>
    ${bm ? `<div class="note" style="padding-top:8px">The same ${inr(put)}, bought into the Nifty 50 on the same days (and sold when you sold), would be worth <b>${inr(bm.value)}</b> now vs your <b>${inr(now)}</b>${got ? ` (plus ${inr(got)} you took out)` : ''}.${bm.from > flows[0].d ? ` Index history starts ${dayText(bm.from)}; earlier buys use that day.` : ''}</div>` : ''}
    ${short ? '<div class="note">Under a year of history: a yearly rate magnifies short swings, so read it with the ₹ gain.</div>' : ''}
    ${left.length ? `<div class="note">Left out (no buy date or price): ${esc(left.join(', '))}. Set the buy date under Edit to include them.</div>` : ''}
    ${per.length > 1 ? `<div class="sec">By stock<span class="act mute">XIRR</span></div><div class="panel">${per.map(({ h, r: x }) =>
      `<button class="li" data-h="hold:${esc(h.id)}"><div class="grow"><div class="t1">${esc(h.kind === 'mf' ? h.name : h.sym)}</div><div class="t2">since ${dayText(lotsOf(h).map((l) => l.d).sort()[0])}</div></div><div class="r b">${pctOrDash(x)}</div></button>`).join('')}</div>` : ''}
    <div class="note">XIRR counts when each rupee went in and came out, so buying more later doesn't distort it. The Nifty 50 here is the price index (no dividends), so it slightly flatters you if you count yours.</div>`
}

// ---- tax: realised gains this financial year, the estimate, what's open, ideas ----
function taxHtml() {
  const pf = portfolio(), cur = fyOf(todayIST()), fy = rp.fy ?? cur
  const rows = realised(mine(pf.sells), fy), sum = (f) => rows.filter(f).reduce((t, x) => t + (x.gain || 0), 0)
  const st = sum((x) => !x.long), lt = sum((x) => x.long), t = taxOn(st, lt)
  const lots = openLots(mine(pf.holdings), priceOf, todayIST()), ust = lots.filter((l) => !l.long).reduce((a, l) => a + l.gain, 0), ult = lots.filter((l) => l.long).reduce((a, l) => a + l.gain, 0)
  const hv = harvest(lots, t), years = [cur, cur - 1, cur - 2].filter((y) => y === cur || pf.sells.some((x) => fyOf(x.d) === y))
  const lotLine = (l, extra) => `<button class="li" data-h="hold:${esc(l.id)}"><div class="grow"><div class="t1">${esc(l.sym)} · ${qtyText(l.q)} @ ${inr(l.p, 2)}</div><div class="t2">${l.d ? `bought ${dayText(l.d)}` : 'buy date unknown'}${extra ? ` · ${extra}` : ''}</div></div><div class="r b ${pctClass(l.gain)}">${sinr(l.gain)}</div></button>`
  return `<div class="chips">${years.map((y) => `<button data-r="fy:${y}" class="${y === fy ? 'on' : ''}">${fyLabel(y)}</button>`).join('')}</div>
    <div class="panel hsum"><div class="fk">Estimated tax on sales · ${fyLabel(fy)}</div><div class="fbig">${inr(t.tax)}</div>
    <div class="kv">${kvHtml([['Short-term gains', `<span class="${pctClass(st)}">${sinr(st)}</span>`], ['Long-term gains', `<span class="${pctClass(lt)}">${sinr(lt)}</span>`],
      ['Long-term tax-free left', inr(t.exemptLeft)], ['Loss to carry forward', inr(t.carry)]])}</div></div>
    <div class="btnrow"><button class="btn primary" data-r="pick:sell">Record a sale</button></div>
    ${fy === cur ? `<div class="sec">If you sold everything today</div><div class="panel"><div class="kv" style="padding:10px">${kvHtml([['Short term (≤ 12 months)', `<span class="${pctClass(ust)}">${sinr(ust)}</span>`], ['Long term', `<span class="${pctClass(ult)}">${sinr(ult)}</span>`]])}</div></div>
    ${hv.losses.length ? `<div class="sec">Losses you could book<span class="act mute">offset gains</span></div><div class="panel">${hv.losses.map((l) => lotLine(l, l.long ? 'long-term loss' : 'short-term loss: offsets either kind')).join('')}</div>` : ''}
    ${hv.ltGains.length && t.exemptLeft > 0 ? `<div class="sec">Tax-free room left<span class="act mute">${inr(t.exemptLeft)}</span></div><div class="note" style="padding-top:0">Long-term gains up to ${inr(t.exemptLeft)} more are tax-free this year. Selling and buying back books them and raises your cost; your long-term lots hold ${sinr(hv.ltGain)}.</div><div class="panel">${hv.ltGains.map((l) => lotLine(l, 'long term')).join('')}</div>` : ''}
    ${hv.soon.length ? `<div class="sec">Long term soon<span class="act mute">20% → 12.5%</span></div><div class="panel">${hv.soon.map((l) => lotLine(l, `long term in ${l.toLong} day${l.toLong === 1 ? '' : 's'}`)).join('')}</div>` : ''}` : ''}
    <div class="sec">Sales · ${fyLabel(fy)}</div><div class="panel">${rows.length ? mine(pf.sells).filter((x) => fyOf(x.d) === fy).sort((a, b) => b.d.localeCompare(a.d)).map((x) => {
      const g = realised([x], fy).reduce((a, r) => a + (r.gain || 0), 0)
      return `<div class="li"><div class="grow"><div class="t1">${esc(x.kind === 'mf' ? x.name : x.sym)} · ${qtyText(x.q)} @ ${inr(x.p, 2)}</div><div class="t2">${dayText(x.d)}${x.buys.some((b) => !b.d) ? ' · a buy date unknown: counted short term' : ''}</div></div>
        <div class="r"><div class="b ${pctClass(g)}">${sinr(g)}</div><button class="pill" data-r="sundo:${esc(x.id)}">${rp.del === x.id ? 'tap again' : 'undo'}</button></div></div>`
    }).join('') : '<div class="state" style="padding:16px">No sales recorded this year. Sell from a holding\'s card (or "Record a sale") and the gain is worked out from your oldest shares first, as the tax rules do.</div>'}</div>
    <div class="note">Estimate for listed shares and equity funds at the Budget 2024 rates (short term 20%, long term 12.5% above ₹1.25 lakh a year), before cess and surcharge. Debt funds, F&amp;O and intraday aren't covered; after a bonus the app spreads the cost over all shares like brokers do, while for tax the bonus shares cost nothing. Not tax advice - check with your CA before acting.</div>`
}

// ---- recording a sale ----
function sellSheet(id) {
  const h = portfolio().holdings.find((x) => x.id === id)
  if (!h) return
  rp.form = { id }
  const px = priceOf(h)?.price
  $('sheet').innerHTML = `<h3>Sell ${esc(h.kind === 'mf' ? h.name : h.sym)}</h3><div class="mute">${qtyText(h.qty)} held${lotsOf(h).length > 1 ? ` in ${lotsOf(h).length} buys` : ''}</div>
    <div class="fxh">Quantity sold</div><div style="display:flex;gap:6px"><input class="in hin" id="sq" inputmode="decimal" placeholder="e.g. ${qtyText(h.qty)}"><button class="pill" data-r="sall">all</button></div>
    <div class="fxh">Price (₹ per ${h.kind === 'mf' ? 'unit' : 'share'})</div><input class="in hin" id="sp" inputmode="decimal" value="${px != null ? +px.toFixed(2) : ''}">
    <div class="fxh">Sold on</div><input class="in hin" id="sd" type="date" value="${todayIST()}">
    <div class="note" id="spre" style="padding:8px 0">Type the quantity to see the gain.</div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button><button class="btn primary" data-r="ssave">Save sale</button></div>`
  $('sheet').classList.add('on', 'big')
}
function sellPreview() {
  const h = portfolio().holdings.find((x) => x.id === rp.form?.id), box = $('spre')
  if (!h || !box) return null
  const r = sellHolding(h, parseNum($('sq').value), parseNum($('sp').value), $('sd').value || todayIST())
  if (!r) { box.textContent = parseNum($('sq').value) > h.qty ? `Only ${qtyText(h.qty)} held.` : 'Type the quantity and price.'; return null }
  const rows = realised([{ ...r.sale, d: r.sale.d }], fyOf(r.sale.d)), g = (f) => rows.filter(f).reduce((t, x) => t + (x.gain || 0), 0)
  box.innerHTML = `Gain <b class="${pctClass(g(() => true))}">${sinr(g(() => true))}</b>: short term ${sinr(g((x) => !x.long))}, long term ${sinr(g((x) => x.long))} (oldest shares go first). ${r.holding ? `${qtyText(r.holding.qty)} left.` : 'Nothing left - the holding goes.'}`
  return r
}
function saveSale() {
  const r = sellPreview(), pf = portfolio()
  if (!r) return toast('Check the quantity, price and date')
  const sale = { id: `s${Date.now().toString(36)}`, ...r.sale }, h = pf.holdings.find((x) => x.id === rp.form.id)
  const holdings = r.holding ? pf.holdings.map((x) => x.id === h.id ? r.holding : x) : pf.holdings.filter((x) => x.id !== h.id)
  if (!savePortfolio({ ...pf, holdings, sells: [...pf.sells, sale] })) return
  closeSheet(); toast(`${h.sym}: sale of ${qtyText(sale.q)} recorded`); hd.val = null; rerender(); if (current.name === 'holdings') loadHoldings()
}
/** Undo a sale: its shares go back as the buys they were (a sold-out holding comes back). */
function undoSale(id) {
  const pf = portfolio(), x = pf.sells.find((y) => y.id === id)
  if (!x) return
  if (rp.del !== id) { rp.del = id; return renderReports() }
  rp.del = null
  const hid = holdingId(x.pf, x.sym), h = pf.holdings.find((y) => y.id === hid)
  const base = h || { id: hid, pf: x.pf, sym: x.sym, name: x.name, et: x.et, kind: x.kind, code: x.code, isin: x.isin, scr: x.scr, qty: 0, avg: null, date: null, lots: [] }
  const back = withLots(base, [...(h ? lotsOf(h) : []), ...x.buys])
  savePortfolio({ ...pf, holdings: h ? pf.holdings.map((y) => y.id === hid ? back : y) : [...pf.holdings, back], sells: pf.sells.filter((y) => y.id !== id) })
  hd.val = null; toast(`${x.sym}: sale undone`); loadReports()
}

function dividendsHtml() {
  const pf = portfolio(), divs = mine(pf.divs), s = dividendSummary(divs, mine(pf.holdings))
  return `<div class="panel hsum"><div class="fk">Dividends · last 12 months</div><div class="fbig">${inr(s.year)}</div>
    <div class="kv">${kvHtml(s.years.slice(0, 4).map((y) => [y.label, inr(y.total)]))}</div></div>
    <div class="btnrow"><button class="btn primary" data-r="pick:div">+ Log a dividend</button></div>
    ${s.stocks.length ? `<div class="sec">By stock<span class="act mute">yield on cost, 12 months</span></div><div class="panel">${s.stocks.map((x) =>
      `<div class="li"><div class="grow"><div class="t1">${esc(x.sym)}</div><div class="t2">${inr(x.total)} in all</div></div><div class="r"><div class="b">${inr(x.year)}</div><div class="t2">${x.yoc != null ? `${fmt(x.yoc, 2)}%` : '—'}</div></div></div>`).join('')}</div>` : ''}
    <div class="sec">Received</div><div class="panel">${divs.length ? [...divs].sort((a, b) => b.d.localeCompare(a.d)).map((x) =>
      `<div class="li"><div class="grow"><div class="t1">${esc(x.sym)} · ${inr(x.amt, 2)}</div><div class="t2">${dayText(x.d)}${x.dps ? ` · ₹${fmt(x.dps, 2)}/share` : ''}${pf.portfolios.length > 1 ? ` · ${esc(pfName(x.pf))}` : ''}</div></div>
        <button class="pill" data-r="divdel:${esc(x.id)}">${rp.del === x.id ? 'tap again' : 'remove'}</button></div>`).join('')
      : '<div class="state" style="padding:16px">None logged yet. Dividend filings for your stocks show up on Holdings with the amount worked out - one tap logs them.</div>'}</div>
    <div class="note">Amounts as credited to your bank (after any TDS). Financial years run April to March.</div>`
}

function actionsHtml() {
  const pf = portfolio(), acts = mine(pf.actions)
  const newest = new Map() // only a holding's latest action can be undone (later ones were applied on top of it)
  for (const x of acts) newest.set(`${x.pf}|${x.sym}`, x.id)
  return `<div class="note" style="padding-top:10px">A split or bonus gives you more shares at a lower price for the same money. Brokers adjust it; this phone has to be told. Filings for your stocks show up on Holdings so you can apply them in one tap.</div>
    <div class="btnrow"><button class="btn primary" data-r="pick:act">+ Apply a split / bonus</button></div>
    <div class="sec">Applied</div><div class="panel">${acts.length ? [...acts].reverse().map((x) => {
      const undo = x.prev && newest.get(`${x.pf}|${x.sym}`) === x.id && pf.holdings.some((h) => h.id === holdingId(x.pf, x.sym))
      return `<div class="li"><div class="grow"><div class="t1">${esc(x.sym)} · ${esc(ACTION_TEXT(x))}</div><div class="t2">${dayText(x.d)}${x.prev ? ` · was ${qtyText(x.prev.qty)} × ${x.prev.avg != null ? inr(x.prev.avg, 2) : '—'}` : ''}</div></div>
        ${undo ? `<button class="pill" data-r="undo:${esc(x.id)}">${rp.del === x.id ? 'tap again' : 'undo'}</button>` : ''}</div>`
    }).join('') : '<div class="state" style="padding:16px">None applied.</div>'}</div>`
}

/** Pick which holding a dividend / split is for (stocks only). */
function pickHolding(what) {
  const hs = mine(portfolio().holdings).filter((h) => what === 'sell' || h.kind !== 'mf').sort((a, b) => a.sym.localeCompare(b.sym))
  if (!hs.length) return toast('Add a stock holding first')
  const multi = portfolio().portfolios.length > 1
  $('sheet').innerHTML = `<h3>${{ div: 'Dividend from', act: 'Split / bonus in', sell: 'Sell from' }[what]}</h3><div class="panel" style="margin:8px 0">${hs.map((h) =>
    `<button class="li" data-r="${what}:${esc(h.id)}"><div class="grow"><div class="t1">${esc(h.kind === 'mf' ? h.name : h.sym)}</div><div class="t2">${qtyText(h.qty)} shares${multi ? ` · ${esc(pfName(h.pf))}` : ''}</div></div><span class="chev">›</span></button>`).join('')}</div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button></div>`
  $('sheet').classList.add('on', 'big')
}

// ---- split / bonus ----
function actionSheet(id, pre = {}) {
  const h = portfolio().holdings.find((x) => x.id === id)
  if (!h) return
  rp.form = { id, kind: pre.kind || 'bonus', a: pre.a ?? null, b: pre.b ?? null, d: pre.d || todayIST(), url: pre.url || null }
  renderActionSheet(); $('sheet').classList.add('on', 'big')
}
function renderActionSheet() {
  const f = rp.form, h = portfolio().holdings.find((x) => x.id === f.id), after = applyAction(h, f.kind, f.a, f.b)
  $('sheet').innerHTML = `<h3>${esc(h.sym)}: split or bonus</h3><div class="mute">Now ${qtyText(h.qty)} × ${h.avg != null ? inr(h.avg, 2) : '—'}</div>
    <div class="fxh">What happened</div><div class="seg full"><button data-r="akind:bonus" class="${f.kind === 'bonus' ? 'on' : ''}">Bonus</button><button data-r="akind:split" class="${f.kind === 'split' ? 'on' : ''}">Split</button></div>
    <div class="fxh">${f.kind === 'bonus' ? 'Free shares for every shares held (e.g. 1 : 1)' : 'Every N shares become M (e.g. ₹10 → ₹2 face value: 1 → 5)'}</div>
    <div style="display:flex;gap:6px;align-items:center">${f.kind === 'bonus'
      ? `<input class="in" id="raa" inputmode="decimal" value="${f.a ?? ''}" placeholder="free"><span class="mute">for every</span><input class="in" id="rab" inputmode="decimal" value="${f.b ?? ''}" placeholder="held">`
      : `<input class="in" id="rab" inputmode="decimal" value="${f.b ?? ''}" placeholder="old"><span class="mute">become</span><input class="in" id="raa" inputmode="decimal" value="${f.a ?? ''}" placeholder="new">`}</div>
    <div class="fxh">Date (ex-date or when the shares arrived)</div><input class="in hin" id="rad" type="date" value="${f.d}">
    <div class="note" id="rapre" style="padding:8px 0">${after ? `After: <b>${qtyText(after.qty)} × ${after.avg != null ? inr(after.avg, 2) : '—'}</b> - same money in, ${fmt(actionFactor(f.kind, f.a, f.b), 3)}× the shares.${Number.isInteger(after.qty) ? '' : ' Companies pay fractional shares in cash; edit the quantity afterwards if needed.'}` : 'Type the ratio to see the result.'}</div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button><button class="btn primary" data-r="asave">Apply</button></div>`
}
function readActionForm() { const f = rp.form; f.a = parseNum($('raa')?.value); f.b = parseNum($('rab')?.value); f.d = $('rad')?.value || f.d }
function saveAction() {
  readActionForm()
  const f = rp.form, pf = portfolio(), h = pf.holdings.find((x) => x.id === f.id), after = h && applyAction(h, f.kind, f.a, f.b)
  if (!after) return toast('Type a ratio that changes the share count')
  const x = { id: `c${Date.now().toString(36)}`, pf: h.pf, sym: h.sym, kind: f.kind, a: f.a, b: f.b, d: f.d, prev: { qty: h.qty, avg: h.avg, date: h.date, lots: h.lots || null } }
  if (!savePortfolio({ ...pf, holdings: pf.holdings.map((y) => y.id === h.id ? after : y), actions: [...pf.actions, x] })) return
  if (f.url) dismissFiling(f.url)
  closeSheet(); toast(`${h.sym}: now ${qtyText(after.qty)} shares`); rerender()
}
function undoAction(id) {
  const pf = portfolio(), x = pf.actions.find((y) => y.id === id)
  if (!x?.prev) return
  if (rp.del !== id) { rp.del = id; return renderReports() }
  rp.del = null
  const hid = holdingId(x.pf, x.sym)
  savePortfolio({ ...pf, holdings: pf.holdings.map((h) => h.id === hid ? { ...h, ...x.prev } : h), actions: pf.actions.filter((y) => y.id !== id) })
  toast(`${x.sym}: back to ${qtyText(x.prev.qty)} shares`); renderReports()
}

// ---- dividends ----
function divSheet(id, pre = {}) {
  const h = portfolio().holdings.find((x) => x.id === id)
  if (!h) return
  rp.form = { id, dps: pre.dps ?? null, amt: pre.dps ? +(pre.dps * h.qty).toFixed(2) : null, d: pre.d || todayIST(), url: pre.url || null }
  renderDivSheet(); $('sheet').classList.add('on', 'big')
}
function renderDivSheet() {
  const f = rp.form, h = portfolio().holdings.find((x) => x.id === f.id)
  $('sheet').innerHTML = `<h3>${esc(h.sym)}: dividend</h3><div class="mute">${qtyText(h.qty)} shares held</div>
    <div class="fxh">Per share (₹, optional)</div><input class="in hin" id="rdps" inputmode="decimal" value="${f.dps ?? ''}" placeholder="e.g. 11">
    <div class="fxh">Amount received (₹)</div><input class="in hin" id="ramt" inputmode="decimal" value="${f.amt ?? ''}" placeholder="what reached your bank">
    <div class="fxh">Paid on</div><input class="in hin" id="rdd" type="date" value="${f.d}">
    <div class="note" style="padding:8px 0">The amount fills in as per-share × your shares; change it to what was actually credited (TDS is cut above ₹5,000 a year per company).</div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button><button class="btn primary" data-r="dsave">Save</button></div>`
}
function saveDividend() {
  const f = rp.form, pf = portfolio(), h = pf.holdings.find((x) => x.id === f.id)
  const amt = parseNum($('ramt').value), dps = parseNum($('rdps').value), d = $('rdd').value
  if (!h) return closeSheet()
  if (!(amt > 0)) return toast('Type the amount received')
  if (!d) return toast('Pick the date it was paid')
  const x = { id: `d${Date.now().toString(36)}`, pf: h.pf, sym: h.sym, d, amt, dps: dps > 0 ? dps : null }
  if (!savePortfolio({ ...pf, divs: [...pf.divs, x] })) return
  if (f.url) dismissFiling(f.url)
  closeSheet(); toast(`${h.sym}: ${inr(amt, 2)} dividend logged`); rerender()
}

// ---- filings that need a tap: a split / bonus / dividend announced for a stock you hold ----
const dismissed = () => new Set(store.json('filings.done', []))
function dismissFiling(url) { store.set('filings.done', JSON.stringify([...dismissed(), url].slice(-300))) }
/** Filings (hdF.list, newest first, Screener) that ask something of a holding, last 120 days, not yet handled:
 *  no action / dividend logged for that stock since the filing, not dismissed. */
function pendingFilings() {
  const pf = portfolio(), done = dismissed(), since = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10), out = []
  for (const f of hdF.list || []) {
    if (!['Bonus', 'Split', 'Dividend'].includes(f.kind) || done.has(f.url)) continue
    const d = (f.date || '').slice(0, 10)
    if (d && d < since) continue
    const p = parseAction(`${f.title} ${f.detail}`)
    if (!p) continue
    for (const h of pf.holdings.filter((x) => x.sym === f.sym && x.kind !== 'mf')) {
      const handled = p.kind === 'div' ? pf.divs.some((x) => x.sym === h.sym && x.pf === h.pf && x.d >= d) : pf.actions.some((x) => x.sym === h.sym && x.pf === h.pf && x.d >= d)
      if (!handled) out.push({ f, h, p, d })
    }
  }
  return out.slice(0, 6)
}
const pendingHtml = () => {
  const list = pendingFilings()
  if (!list.length) return ''
  return `<div class="sec">Needs a look<span class="act mute">from filings</span></div><div class="panel">${list.map(({ f, h, p }, i) => {
    const what = p.kind === 'div' ? (p.dps ? `₹${fmt(p.dps, 2)}/share dividend → about ${inr(p.dps * h.qty)} for your ${qtyText(h.qty)}` : 'Dividend announced')
      : p.a ? `${p.kind === 'bonus' ? `Bonus ${p.a}:${p.b}` : `Split 1 → ${fmt(p.a, 2)}`} - adjust your ${qtyText(h.qty)} shares when it happens` : `${p.kind === 'bonus' ? 'Bonus' : 'Split'} announced`
    return `<div class="li"><div class="grow" data-ext="${esc(f.url)}" data-pkg=""><div class="t1">${esc(h.sym)} · ${esc(what)}</div><div class="t2" style="white-space:normal">${esc(f.title)}</div></div>
      <button class="pill" data-r="pend:${i}">${p.kind === 'div' ? 'log' : 'apply'}</button><button class="pill" data-r="pendx:${i}">×</button></div>`
  }).join('')}</div>`
}

// ---- broker sync: your Dhan holdings with your own access token (kept by the app, never in a backup) ----
const brokerOn = () => { try { return window.Native?.brokerState?.() === 'dhan' } catch { return false } }
function brokerSheet() {
  if (!window.Native?.brokerHoldings) return toast('Broker sync works inside the app')
  const on = brokerOn()
  $('sheet').innerHTML = `<h3>Sync from Dhan</h3>
    ${on ? `<div class="note" style="padding:6px 0">Your Dhan access token is saved on this phone. Sync fetches your holdings and opens the review; "Replace" mirrors Dhan (holdings you didn't change keep their buy history).</div>
      <div class="btnrow fxbtns"><button class="btn" data-r="bkforget">${rp.del === 'broker' ? 'Tap again' : 'Forget token'}</button><button class="btn primary" data-r="bksync">Sync now</button></div>`
    : `<div class="note" style="padding:6px 0">Uses Dhan's own API with an access token you create - no password, read-only use here. On web.dhan.co: Profile → <b>Access DhanHQ APIs</b> → generate an access token (it expires; make a new one when sync says so). The token stays on this phone - never in backups, only ever sent to api.dhan.co.</div>
      <div class="fxh">Access token</div><input class="in hin" id="bktok" type="password" autocomplete="off" spellcheck="false" placeholder="paste it here">
      <div class="fxh">Dhan client id (optional)</div><input class="in hin" id="bkcid" inputmode="numeric" autocomplete="off" placeholder="e.g. 1000000001">
      <div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button><button class="btn primary" data-r="bksave">Save &amp; sync</button></div>`}`
  $('sheet').classList.add('on', 'big')
}
async function brokerSync() {
  toast('Fetching your Dhan holdings…')
  const r = await new Promise((resolve) => { const id = String(++nextReq); pending.set(id, resolve); Native.brokerHoldings(id) })
  if (r.status === 401 || r.status === 403) return toast('Dhan refused the token - it has probably expired. Generate a new one and save it here.')
  if (r.status !== 200) return toast(r.status ? `Dhan answered HTTP ${r.status}` : `Couldn't reach Dhan (${r.body})`)
  let rows = []
  try { rows = dhanRows(JSON.parse(r.body)) } catch {}
  if (!rows.length) return toast('Dhan returned no holdings')
  closeSheet()
  if (current.name !== 'holdings') goTab('holdings')
  setTimeout(() => { reviewRows(rows, 'Dhan'); if (hd.review && inPortfolio(portfolio().holdings, hd.review.pf).length) { hd.review.mode = 'replace'; renderReview() } }, 50)
}

const rerender = () => current.name === 'reports' ? renderReports() : current.name === 'holdings' && renderHoldings()

function repTap(el) {
  const [k, v] = el.dataset.r.split(/:(.*)/s)
  const pf = portfolio()
  switch (k) {
    case 'tab': rp.tab = v; rp.del = null; store.set('reports.tab', v); renderReports(); return v === 'returns' && loadReports()
    case 'fy': rp.fy = +v; return renderReports()
    case 'sell': return sellSheet(v)
    case 'sall': { const h = pf.holdings.find((x) => x.id === rp.form?.id); if (h) $('sq').value = h.qty; return sellPreview() }
    case 'ssave': return saveSale()
    case 'sundo': return undoSale(v)
    case 'pick': return pickHolding(v)
    case 'div': return divSheet(v)
    case 'act': return actionSheet(v)
    case 'akind': readActionForm(); rp.form.kind = v; return renderActionSheet()
    case 'asave': return saveAction()
    case 'dsave': return saveDividend()
    case 'undo': return undoAction(v)
    case 'divdel':
      if (rp.del !== v) { rp.del = v; return renderReports() }
      rp.del = null; savePortfolio({ ...pf, divs: pf.divs.filter((x) => x.id !== v) }); return renderReports()
    case 'broker': return brokerSheet()
    case 'bksave': {
      const tok = ($('bktok').value || '').trim()
      if (tok.length < 20) return toast('Paste the whole access token')
      Native.setBroker(tok, ($('bkcid').value || '').trim()); return brokerSync()
    }
    case 'bksync': return brokerSync()
    case 'bkforget':
      if (rp.del !== 'broker') { rp.del = 'broker'; return brokerSheet() }
      rp.del = null; Native.setBroker('', ''); closeSheet(); return toast('Dhan token forgotten')
    case 'pend': case 'pendx': {
      const it = pendingFilings()[+v]
      if (!it) return
      if (k === 'pendx') { dismissFiling(it.f.url); return renderHoldings() }
      const pre = { url: it.f.url, d: it.p.kind === 'div' ? todayIST() : it.d || todayIST() }
      return it.p.kind === 'div' ? divSheet(it.h.id, { ...pre, dps: it.p.dps }) : actionSheet(it.h.id, { ...pre, kind: it.p.kind, a: it.p.a, b: it.p.b })
    }
  }
}
// the split / bonus preview follows the typing; the dividend amount follows the per-share figure
document.addEventListener('input', (e) => {
  const t = e.target
  if ((t.id === 'raa' || t.id === 'rab') && rp.form) {
    readActionForm()
    const f = rp.form, h = portfolio().holdings.find((x) => x.id === f.id), after = h && applyAction(h, f.kind, f.a, f.b), box = $('rapre')
    if (box) box.innerHTML = after ? `After: <b>${qtyText(after.qty)} × ${after.avg != null ? inr(after.avg, 2) : '—'}</b> - same money in, ${fmt(actionFactor(f.kind, f.a, f.b), 3)}× the shares.` : 'Type the ratio to see the result.'
  }
  if (['sq', 'sp', 'sd'].includes(t.id) && rp.form) sellPreview()
  if (t.id === 'rdps' && rp.form) {
    const h = portfolio().holdings.find((x) => x.id === rp.form.id), dps = parseNum(t.value)
    if (h && dps > 0 && $('ramt')) $('ramt').value = +(dps * h.qty).toFixed(2)
  }
})
