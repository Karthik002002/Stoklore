// Reports (#/reports/<tab>) and the holding actions behind them: splits / bonuses, dividends. Loaded BEFORE
// app.js (whose last lines open the first screen, which may be Holdings) - only functions here, which use app.js's helpers when called (portfolio, savePortfolio, setTop, toast, the sheet). Taps are data-r="what:arg".

const RTABS = [['networth', 'Net worth'], ['returns', 'Returns'], ['tax', 'Tax'], ['dividends', 'Dividends'], ['actions', 'Splits & bonuses']]
const rp = { tab: 'networth', gold: null, form: null, fy: null, nifty: undefined } // nifty: undefined = not loaded, null = unavailable

function reportsScreen(tab) {
  const due = /\/due$/.test(tab || '') // from the savings reminder notification
  tab = (tab || '').replace(/\/due$/, '')
  rp.tab = RTABS.some(([k]) => k === tab) ? tab : store.get('reports.tab', RTABS[0][0])
  if (due) setTimeout(() => contributionsPrompt(true), 300)
  setTop({ title: 'Reports', small: selPf() === 'all' ? 'All portfolios' : pfName(hd.sel), back: true, right: refreshBtn() })
  current.refresh = (force) => loadReports(force)
  renderReports(); loadReports(); endIntro()
}
/** Prices (for today's value) and, for Returns, the Nifty 50's daily closes since the first buy. */
async function loadReports(force) {
  spin(true)
  try { await priceHoldings(force) } catch {}
  rp.gold = await goldPrice(force)
  if (rp.tab === 'tax') await fetchFmv()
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
  view.innerHTML = tabs + ({ networth: networthHtml, returns: returnsHtml, tax: taxHtml, actions: actionsHtml }[rp.tab] || dividendsHtml)()
}

// ---- net worth: live holdings + everything else you own, minus what you owe ----
/** A gold ETF's last close: gold items move with it from the day they were entered. */
const goldPrice = (force) => barsFor('stock', 'GOLDBEES', '1M', force).then((b) => b.at(-1)?.c ?? null).catch(() => null)
function netWorthNow() {
  const pf = portfolio(), v = shownVal()
  return netWorth(v ? v.rows : [], mine(pf.assets), todayIST(), rp.gold)
}
const kindLabel = (k) => ASSET_KINDS.find(([x]) => x === k)?.[1] || k
const CLASS_COLORS = () => ({ equity: T.accent, debt: T.up, gold: T.warning, cash: T['muted-foreground'], realestate: T.down, other: T.border, things: `color-mix(in srgb, ${T.accent} 50%, ${T.down})` })
const splitBar = (split) => `<div class="breadthbar" style="height:12px;margin:0">${split.map((x) => `<div style="width:${x.pct}%;background:${CLASS_COLORS()[x.cls]}"></div>`).join('')}</div>
  <div class="legend" style="padding:8px 0 0">${split.map((x) => `<span><i style="background:${CLASS_COLORS()[x.cls]}"></i>${esc(x.label)} ${fmt(x.pct, 1)}%</span>`).join('')}</div>`
const networthHtml = () => withMask('nw', networthBody) // its own hide-amounts switch
const monthsText = (n) => `${n} month${n === 1 ? '' : 's'}`
/** The savings streak: months in a row, the last 12 as squares, and this month's confirm button when savings are due. */
function streakHtml() {
  const assets = portfolio().assets, k = savingsStreak(assets, todayIST())
  if (!k?.active) return ''
  const look = { saved: `background:${T.up}`, skipped: `background:${T.border}`, missed: `background:${T.down}`, pending: `border:1px dashed ${T['muted-foreground']}` }
  const name = (m) => new Date(`${m}-01T00:00:00+05:30`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
  const last = k.months.at(-1), due = dueContributions(assets, todayIST()).length
  const line = last.s === 'saved' ? 'This month is in' : last.s === 'skipped' ? 'Skipped this month - the streak is paused, not lost'
    : k.n ? 'This month\'s savings keep it going' : 'This month\'s savings start it'
  return `<div class="sec">Savings streak<span class="act mute">best ${monthsText(k.best)}</span></div><div class="panel" style="padding:10px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div style="min-width:0"><div class="t1">${k.n ? `🔥 ${monthsText(k.n)} in a row` : 'No streak yet'}</div><div class="t2" style="white-space:normal">${line}</div></div>
      ${due ? '<button class="pill" data-r="sipopen">confirm</button>' : ''}</div>
    <div style="display:flex;gap:4px;margin-top:8px">${k.months.slice(-12).map((x) => `<i role="img" aria-label="${name(x.m)}: ${x.s}" title="${name(x.m)}: ${x.s}" style="width:14px;height:14px;border-radius:3px;box-sizing:border-box;${look[x.s]}"></i>`).join('')}</div>
    ${k.months.slice(-12).some((x) => x.s === 'missed') ? '<div class="t2" style="white-space:normal;margin-top:6px">Saved in a red month but didn\'t confirm it? Open the item and add the money with that month\'s date.</div>' : ''}</div>`
}
function networthBody() {
  const n = netWorthNow(), v = shownVal()
  const things = n.items.filter(isThing), items = n.items.filter((a) => !isThing(a)).sort((a, b) => (a.liability - b.liability) || (b.now - a.now))
  return `<div class="panel hsum">${sumHead(`Net worth${v?.total.missing ? ` · ${v.total.missing} holdings without a price` : ''}`)}<div class="fbig">${inr(n.total)}</div>${things.length ? `<div class="gx-sub" style="margin:0">Without things you own: ${inr(n.total - n.things)}</div>` : ''}
    <div class="kv">${kvHtml([['Holdings (live)', inr(n.holdings)], ['Other assets', inr(n.other)], ['Loans & cards', n.owed ? `<span class="down">−${inr(n.owed).replace('−', '')}</span>` : inr(0)], ['Liquid', inr(n.liquid)]])}</div></div>
    ${n.split.length ? `<div class="sec">Where it is<span class="act mute">by asset class</span></div><div class="panel" style="padding:10px">${splitBar(n.split)}</div>` : ''}
    ${streakHtml()}
    ${levelsHtml()}
    <div class="btnrow"><button class="btn primary" data-r="nwadd">+ Add an asset or loan</button><button class="btn" data-push="projection">Projection ›</button></div>
    <div class="sec">Everything else you own or owe<button class="pill" data-r="st:nw">statement</button></div><div class="panel">${items.length ? items.map((a) => `<button class="li" data-r="nwedit:${esc(a.id)}"><div class="grow">
      <div class="t1">${esc(a.name)}${a.stale ? ' <span class="pill">update?</span>' : ''}</div>
      <div class="t2">${esc(kindLabel(a.kind))}${a.grows ? ` · ${fmt(a.rate, 2)}% a year` : ''}${a.kind === 'gold' && a.ref ? ' · follows gold' : ''}${a.d ? ` · ${a.grows || (a.kind === 'gold' && a.ref) ? 'from' : 'as of'} ${dayText(a.d)}` : ''}${a.maturity ? ` · matures ${dayText(a.maturity)}` : ''}</div></div>
      <div class="r b ${a.liability ? 'down' : ''}">${a.liability ? '−' : ''}${inr(a.now).replace('−', '')}</div></button>`).join('')
      : '<div class="state" style="padding:16px">Nothing yet. Add your EPF, PPF, FDs, gold, NPS, property, bank balance - and loans - to see everything in one number. It all stays on this phone.</div>'}</div>
    ${thingsHtml(things)}
    <div class="note">Holdings are live. FDs, EPF and PPF grow by their rate from the date you enter (FDs stop at maturity), gold moves with the gold ETF's price, everything else stays as entered - update a balance when it changes ("update?" marks ones older than 4 months). Mutual funds count as debt or gold when their name says so (liquid, gilt, gold…), else equity.</div>`
}
/** Things you own: each at today's estimate, what was paid and how much of it is gone. */
function thingsHtml(list) {
  if (!list.length) return ''
  const now = list.reduce((t, a) => t + a.now, 0), paid = list.reduce((t, a) => t + a.cost, 0), gone = paid - now
  const age = (d) => { const y = d ? yearsSince(d, todayIST()) : 0, m = Math.floor(y * 12 + 1e-6); return m < 1 ? 'new' : y < 1 ? monthsText(m) : `${Math.floor(y)} yr${y < 2 ? '' : 's'}` }
  const lost = (c, v) => { const p = c > 0 ? Math.round((1 - v / c) * 100) : 0; return p > 0 ? `lost ${p}%` : p < 0 ? `up ${-p}%` : 'kept its value' }
  return `<div class="sec">Things you own<button class="pill" data-r="nwadd:thing">+ add</button></div><div class="panel hsum" style="margin-top:0"><div class="kv">${kvHtml([['Worth now', inr(now)], ['Paid', inr(paid)],
      [gone < 0 ? 'Value gained' : 'Value lost', inr(Math.abs(gone))], ['Of what you paid', paid > 0 ? `${Math.round(now / paid * 100)}%` : '—']])}</div></div>
    <div class="panel">${[...list].sort((a, b) => b.now - a.now).map((a) => `<button class="li" data-r="nwedit:${esc(a.id)}"><div class="grow"><div class="t1">${esc(a.name)}</div>
      <div class="t2" style="white-space:normal">Paid ${inr(a.cost)} · ${age(a.bought)} · ${lost(a.cost, a.now)}</div></div><div class="r b">${inr(a.now)}</div></button>`).join('')}</div>
    <div class="note">Estimated resale values. They count in net worth, but not towards goals or the projection.</div>`
}
// ---- a thing you own: add / edit, a real resale price, sold ----
const nwHidden = () => withMask('nw', hidden)
function readThing() {
  const f = rp.form, num = (id, was) => { const raw = $(id).value.trim(); return raw === '' && f.id && nwHidden() ? was : parseNum(raw) } // hidden: an empty box is the price it has
  Object.assign(f, { name: $('naname').value, cost: num('tcost', f.cost), bought: $('tbought').value, dep: parseNum($('tdep').value) })
  if ($('tsell')) f.sell = $('tsell').value.trim()
}
function renderThingSheet() {
  const f = rp.form, old = f.id && portfolio().assets.find((x) => x.id === f.id), multi = portfolio().portfolios.length > 1
  f.type ||= 'phone'; f.dep ??= thingDep(f.type); f.bought ??= todayIST()
  $('sheet').innerHTML = withMask('nw', () => `<h3>${f.id ? `Edit ${esc(old.name)}` : 'Add to net worth'}</h3>
    ${f.id ? `<div class="mute">Worth about ${inr(assetValue(old, todayIST()))} today (an estimate)</div>`
      : `<div class="fxh">What</div><div class="fchips">${ASSET_KINDS.map(([x, l]) => `<button data-r="nakind:${x}" class="${x === 'thing' ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`}
    <div class="fxh">Type</div><div class="fchips">${THING_TYPES.map(([t, l]) => `<button data-r="ttype:${t}" aria-pressed="${f.type === t}" class="${f.type === t ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
    <div class="fxh">Name</div><input class="in hin" id="naname" maxlength="40" value="${esc(f.name || '')}" placeholder="${esc(THING_TYPES.find(([t]) => t === f.type)[1])}">
    <div class="fxh">Price paid (₹)</div><input class="in hin" id="tcost" inputmode="decimal" value="${f.id && hidden() ? '' : f.cost ?? ''}" placeholder="${f.id && hidden() ? '₹ •••• (unchanged)' : 'e.g. 10000'}">
    <div class="fxh">Date bought</div><input class="in hin" id="tbought" type="date" max="${todayIST()}" value="${f.bought || ''}">
    <div class="fxh">Loses a year (%) <span class="mute">· 0 if it keeps its value</span></div><input class="in hin" id="tdep" inputmode="decimal" value="${f.dep}">
    ${f.id ? '' : `<div class="fxh">Sells for now (₹) <span class="mute">· optional</span></div><input class="in hin" id="tsell" inputmode="decimal" value="${esc(f.sell || '')}" placeholder="If you know today's resale price">`}
    ${multi ? `<div class="fxh">Portfolio</div><div class="fchips">${portfolio().portfolios.map((p) => `<button data-r="napf:${esc(p.id)}" class="${(f.pf || 'main') === p.id ? 'on' : ''}">${esc(p.name)}</button>`).join('')}</div>` : ''}
    <div class="note" style="padding:8px 0 0">Net worth counts an estimate of what it would sell for today, not what you paid. It stops falling at a tenth of the price.</div>
    ${f.id ? `<div class="btnrow" style="padding:8px 0 0"><button class="btn" data-r="tprice">Update resale price</button></div>` : ''}
    <div class="btnrow fxbtns">${f.id ? '<button class="btn" data-r="tsold">Sold</button>' : '<button class="btn" data-h="close">Cancel</button>'}<button class="btn primary" data-r="nasave">Save</button></div>`)
}
function saveThing() {
  readThing()
  const f = rp.form, pf = portfolio(), old = pf.assets.find((x) => x.id === f.id), sell = f.sell ? parseNum(f.sell) : null
  if (!(f.cost > 0)) return toast('Type the price you paid')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.bought) || f.bought > todayIST()) return toast('Pick the day you bought it, today or earlier')
  if (f.dep == null || f.dep < 0 || f.dep > 100) return toast('Type the % it loses a year, 0 to 100')
  if (f.sell && !(sell >= 0)) return toast('Type the resale price, or leave it empty')
  // the last known value: today's resale price, one entered before, or what was paid
  const known = !old && f.sell ? { value: sell, d: todayIST() } : old && !(old.value === old.cost && old.d === old.bought) ? { value: old.value, d: old.d } : { value: f.cost, d: f.bought }
  const a = { id: f.id || `n${Date.now().toString(36)}`, pf: f.pf || 'main', kind: 'thing', name: (f.name || '').trim() || THING_TYPES.find(([t]) => t === f.type)[1], ...known, type: f.type, cost: f.cost, bought: f.bought, dep: f.dep }
  if (!savePortfolio({ ...pf, assets: old ? pf.assets.map((x) => x.id === f.id ? a : x) : [...pf.assets, a] })) return
  closeSheet(); toast(`${a.name} saved`); rerender()
}
function thingPriceSheet() {
  const a = portfolio().assets.find((x) => x.id === rp.form.id)
  $('sheet').innerHTML = withMask('nw', () => `<h3>Resale price of ${esc(a.name)}</h3><div class="mute">Estimated at ${inr(assetValue(a, todayIST()))} today</div>
    <div class="fxh">Sells for now (₹)</div><input class="in hin" id="tnow" inputmode="decimal">
    <div class="note" style="padding:8px 0 0">It keeps losing ${fmt(a.dep, Number.isInteger(a.dep) ? 0 : 1)}% a year from this price.</div>
    <div class="btnrow fxbtns"><button class="btn" data-r="nwedit:${esc(a.id)}">Back</button><button class="btn primary" data-r="tpricesave">Save</button></div>`)
  $('tnow').focus()
}
function thingSoldSheet() {
  const a = portfolio().assets.find((x) => x.id === rp.form.id)
  $('sheet').innerHTML = `<h3>Sold ${esc(a.name)}?</h3><div class="gx-lines"><div>It leaves your net worth. The money you got isn't added by itself: update your bank balance with it.</div></div>
    <div class="btnrow fxbtns"><button class="btn" data-r="nwedit:${esc(a.id)}">Back</button><button class="btn primary" data-r="tsoldyes">Yes, remove it</button></div>`
}
function assetSheet(id, kind) {
  const a = id ? portfolio().assets.find((x) => x.id === id) : null
  rp.form = a ? { ...a, sipOn: !!a.sip, sipAmt: a.sip?.amt ?? null, sipDay: a.sip?.day ?? 5 }
    : { id: null, kind: kind || 'fd', name: '', value: null, d: todayIST(), rate: null, maturity: null, cls: null, liquid: false, pf: selPf() === 'all' ? 'main' : hd.sel, sipOn: false, sipAmt: null, sipDay: 5, adds: [] }
  renderAssetSheet(); $('sheet').classList.add('on', 'big')
}
function readAssetForm() {
  if ($('tcost')) return readThing()
  const f = rp.form
  Object.assign(f, { name: $('naname')?.value ?? f.name, value: parseNum($('naval')?.value), d: $('nad')?.value || f.d, rate: parseNum($('narate')?.value), maturity: $('namat')?.value || null })
  if ($('naemi')) f.emi = parseNum($('naemi').value)
  if ($('nasamt')) Object.assign(f, { sipAmt: parseNum($('nasamt').value), sipDay: Math.min(31, Math.max(1, Math.round(parseNum($('nasday').value) || 1))) })
}
function renderAssetSheet() {
  if (isThing(rp.form)) return renderThingSheet()
  const f = rp.form, k = ASSET_KINDS.find(([x]) => x === f.kind), multi = portfolio().portfolios.length > 1
  $('sheet').innerHTML = `<h3>${f.id ? `Edit ${esc(f.name)}` : 'Add to net worth'}</h3>
    <div class="fxh">What</div><div class="fchips">${ASSET_KINDS.filter(([x]) => !f.id || x !== 'thing').map(([x, l]) => `<button data-r="nakind:${x}" class="${f.kind === x ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
    <div class="fxh">Name</div><input class="in hin" id="naname" maxlength="40" value="${esc(f.name || '')}" placeholder="${esc(k[1])}${f.kind === 'fd' ? ' (e.g. SBI 2-year)' : ''}">
    <div class="fxh">${k[3] ? 'Outstanding amount (₹)' : f.kind === 'gold' ? 'What it is worth today (₹)' : 'Value / balance (₹)'}</div><input class="in hin" id="naval" inputmode="decimal" value="${f.value ?? ''}">
    <div class="fxh">${k[4] ? 'On (the date of that balance - it grows from here)' : 'As of'}</div><input class="in hin" id="nad" type="date" value="${f.d || ''}">
    ${k[3] ? `<div class="fxh">Interest rate (% a year) / EMI (₹ a month)</div><div style="display:flex;gap:6px"><input class="in" id="narate" inputmode="decimal" value="${f.rate ?? ''}" placeholder="e.g. 9"><input class="in" id="naemi" inputmode="decimal" value="${f.emi ?? ''}" placeholder="EMI"></div>
      <div class="note" style="padding:4px 0 0">Optional - with both, Projection pays the loan down month by month and shows when it's cleared.</div>` : ''}
    ${k[4] ? `<div class="fxh">Interest rate (% a year)</div><input class="in hin" id="narate" inputmode="decimal" value="${f.rate ?? ''}" placeholder="${{ epf: '8.25', ppf: '7.1', fd: 'e.g. 7' }[f.kind] || 'optional'}">` : ''}
    ${f.kind === 'fd' ? `<div class="fxh">Matures on (optional)</div><input class="in hin" id="namat" type="date" value="${f.maturity || ''}">` : ''}
    ${k[3] ? '' : `<div class="fxh">Counts as</div><div class="fchips">${PICK_CLASSES.map(([c, l]) => `<button data-r="nacls:${c}" class="${(f.cls || k[2]) === c ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
    <div class="fxh">Liquid (money you can use within days)</div><div class="seg full"><button data-r="naliq:0" class="${!f.liquid ? 'on' : ''}">No</button><button data-r="naliq:1" class="${f.liquid ? 'on' : ''}">Yes</button></div>`}
    ${multi ? `<div class="fxh">Portfolio</div><div class="fchips">${portfolio().portfolios.map((p) => `<button data-r="napf:${esc(p.id)}" class="${(f.pf || 'main') === p.id ? 'on' : ''}">${esc(p.name)}</button>`).join('')}</div>` : ''}
    ${f.kind === 'gold' ? '<div class="note" style="padding:8px 0 0">From here it moves with the price of gold (a gold ETF), so you only enter it once.</div>' : ''}
    ${k[3] ? '' : `<div class="fxh">Regular contribution</div><div class="seg full"><button data-r="nasip:0" class="${!f.sipOn ? 'on' : ''}">None</button><button data-r="nasip:1" class="${f.sipOn ? 'on' : ''}">Every month</button></div>
      ${f.sipOn ? `<div style="display:flex;gap:6px;align-items:center;margin-top:6px"><input class="in" id="nasamt" inputmode="decimal" placeholder="₹ a month" value="${f.sipAmt ?? ''}"><span class="mute">on day</span><input class="in" id="nasday" inputmode="numeric" style="max-width:70px" value="${f.sipDay ?? 5}"></div>
        <div class="note" style="padding:6px 0 0">On that day you get a notification and, when you open the app, a prompt to confirm it (or change / skip that month). Confirmed amounts add to the balance${k[4] ? ' and grow at its rate' : ''}.</div>` : ''}`}
    ${f.id && !k[3] ? `<div class="fxh">Money put in after ${f.d ? dayText(f.d) : 'the balance date'}</div><div class="panel">${(f.adds || []).filter((x) => !f.d || x.d > f.d).slice(-8).reverse().map((x) =>
      `<div class="li"><div class="grow"><div class="t1">${x.amt ? inr(x.amt) : '<span class="mute">skipped</span>'}</div><div class="t2">${dayText(x.d)} · ${x.sip ? 'monthly' : 'one-time'}</div></div><button class="pill" data-r="naundo:${esc(x.d)}|${x.amt}|${x.sip ? 1 : 0}">remove</button></div>`).join('')
      || '<div class="state" style="padding:10px">Nothing yet.</div>'}</div><div class="btnrow" style="padding-top:6px"><button class="btn" data-r="naonce">+ Add money (one time)</button><button class="btn" data-r="st:a:${esc(f.id)}">Statement</button></div>` : ''}
    <div class="btnrow fxbtns">${f.id ? `<button class="btn" data-r="nadel">${rp.del === f.id ? 'Tap again' : 'Delete'}</button>` : '<button class="btn" data-h="close">Cancel</button>'}<button class="btn primary" data-r="nasave">Save</button></div>`
}
async function saveAsset() {
  readAssetForm()
  const f = rp.form, pf = portfolio()
  if (!(f.value >= 0) || $('naval').value.trim() === '') return toast('Type the amount')
  const k = ASSET_KINDS.find(([x]) => x === f.kind)
  const a = { id: f.id || `n${Date.now().toString(36)}`, pf: f.pf || 'main', kind: f.kind, name: (f.name || '').trim() || k[1], value: f.value, d: f.d || todayIST(),
    rate: (k[4] || k[3]) && f.rate > 0 ? f.rate : null, emi: k[3] && f.emi > 0 ? f.emi : null, maturity: f.kind === 'fd' ? f.maturity : null, cls: f.cls && f.cls !== k[2] ? f.cls : null, liquid: !!f.liquid && !k[3], ref: null,
    sip: f.sipOn && !k[3] && f.sipAmt > 0 ? { amt: f.sipAmt, day: f.sipDay || 1, from: (pf.assets.find((x) => x.id === f.id)?.sip?.from) || todayIST().slice(0, 7) } : null,
    adds: f.adds || [] }
  if (f.sipOn && !(f.sipAmt > 0) && !k[3]) return toast('Type the monthly amount (or pick None)')
  if (f.kind === 'gold') { // the gold price it is pegged to from now on (a new value re-pegs it)
    const old = pf.assets.find((x) => x.id === f.id)
    a.ref = old && old.value === a.value && old.ref ? old.ref : await goldPrice(false)
  }
  if (!savePortfolio({ ...pf, assets: f.id ? pf.assets.map((x) => x.id === f.id ? a : x) : [...pf.assets, a] })) return
  closeSheet(); toast(`${a.name} saved`); rerender()
}

// ---- contributions: one-time additions, and the monthly ones confirmed when they fall due ----
/** Adds `amt` (0 = skipped that month) to an item, dated `d`; gold amounts keep the gold price they went in at. */
async function addTo(id, amt, d, sip) {
  const pf = portfolio(), a = pf.assets.find((x) => x.id === id)
  if (!a) return false
  const x = { d, amt, sip, ...(a.kind === 'gold' && amt > 0 ? { ref: await goldPrice(false) } : {}) }
  return savePortfolio({ ...portfolio(), assets: portfolio().assets.map((y) => y.id === id ? { ...y, adds: [...(y.adds || []), x] } : y) })
}
function onceSheet(id) {
  const a = portfolio().assets.find((x) => x.id === id)
  $('sheet').innerHTML = `<h3>Add money to ${esc(a.name)}</h3>
    <div class="fxh">Amount (₹)</div><input class="in hin" id="noamt" inputmode="decimal">
    <div class="fxh">On</div><input class="in hin" id="nod" type="date" value="${todayIST()}">
    <div class="btnrow fxbtns"><button class="btn" data-r="nwedit:${esc(id)}">Back</button><button class="btn primary" data-r="nooksave:${esc(id)}">Add</button></div>`
  $('sheet').classList.add('on', 'big')
}
/** The popup: monthly contributions due now - confirm (amount editable), skip this month, or later. */
function contributionsPrompt(force) {
  const due = dueContributions(portfolio().assets, todayIST())
  if (!due.length || (!force && (sheetOn() || store.get('sip.prompted', '') === todayIST()))) return false
  store.set('sip.prompted', todayIST())
  $('sheet').innerHTML = `<h3>Monthly savings due</h3><div class="mute" style="font-size:11px">Did these go in this month? Change the amount if it was different.</div>
    <div class="panel" style="margin:8px 0">${due.map(({ a, amt }) => `<div class="li" style="flex-wrap:wrap"><div class="grow"><div class="t1">${esc(a.name)}</div><div class="t2">${esc(kindLabel(a.kind))} · due on day ${a.sip.day}</div></div>
      <input class="in" id="sipamt-${esc(a.id)}" inputmode="decimal" style="max-width:110px" value="${amt}">
      <button class="pill" data-r="sipdone:${esc(a.id)}">done</button><button class="pill" data-r="sipskip:${esc(a.id)}">skip</button></div>`).join('')}</div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Later</button><button class="btn primary" data-r="sipall">All done</button></div>`
  $('sheet').classList.add('on', 'big')
  return true
}
window.onContributionsDue = () => contributionsPrompt(true) // the reminder notification was tapped

// ---- statements: every time money went in - everything, one item ('a:<id>') or a goal ('g:<index>') ----
function statementOf(scope) {
  const pf = portfolio(), gs = pf.plan.goals
  let [t, v] = scope.split(/:(.*)/s)
  if ((t === 'a' && !pf.assets.some((x) => x.id === v)) || (t === 'g' && !gs[+v])) t = 'all' // deleted since
  if (t === 'a') { const a = pf.assets.find((x) => x.id === v); return { name: a.name, rows: moneyIn([a], [], null) } }
  if (t === 'nw') return { name: 'Net worth', rows: moneyIn(mine(pf.assets), mine(pf.holdings), null) }
  if (t !== 'g') return { name: 'Everything', rows: moneyIn(pf.assets, pf.holdings, null) }
  const g = gs[+v], used = new Set(gs.flatMap((x) => x.from))
  const keys = g.from.length ? g.from : [...pf.assets.map((a) => a.id), ...pf.portfolios.map((x) => `pf:${x.id}`)].filter((k) => !used.has(k))
  return { name: g.name, rows: moneyIn(pf.assets, pf.holdings, new Set(keys)), shared: !g.from.length }
}
const ST_FILTERS = [['all', 'All'], ['monthly', 'Monthly'], ['once', 'One-time']]
const ST_ICON = { monthly: 'repeat', once: 'plus', buy: 'trend', balance: 'wallet', skipped: 'minus' }
const monthName = (m, o = { month: 'long', year: 'numeric' }) => new Date(`${m}-01T00:00:00+05:30`).toLocaleDateString('en-IN', o)
function statementScreen(scope) {
  rp.st = { scope: scope || 'all', filter: 'all' }
  const s = statementOf(rp.st.scope)
  setTop({ title: 'Statement', small: esc(s.name), back: true, right: s.rows.length ? `<button class="icon" data-r="stcsv" aria-label="Save as CSV">${I.save}</button>` : '' })
  renderStatement(); endIntro()
}
function renderStatement() {
  if (current.name !== 'statement') return
  const { rows, shared } = statementOf(rp.st.scope), t = moneyTotals(rows)
  view.innerHTML = withMask('nw', () => {
    if (!rows.length) return '<div class="gx-empty"><b>No money recorded yet</b>Confirm a monthly contribution or add money to an item on Net worth, and it shows here.</div>'
    // the last 12 months, this one included; a month with nothing in is a flat line
    const ms = []
    for (let m = todayIST().slice(0, 7); ms.length < 12; m = m.slice(5) === '01' ? `${m.slice(0, 4) - 1}-12` : `${m.slice(0, 5)}${String(m.slice(5) - 1).padStart(2, '0')}`) ms.unshift(m)
    const bars = ms.map((m) => moneyTotals(rows.filter((r) => r.d.startsWith(m))).total), top = Math.max(...bars), year = bars.reduce((a, b) => a + b, 0)
    return `<div class="panel gx-panel st-hero">${sumHead('Put in so far')}<div class="fbig">${inr(t.total)}</div>
      ${t.total ? `<div class="st-split"><i style="flex:${t.monthly / t.total}"></i><i style="flex:${t.once / t.total}"></i></div>
        <div class="st-key"><span><i></i>Monthly ${inr(t.monthly)}</span><span><i></i>One-time ${inr(t.once)}</span></div>` : ''}
      ${top ? `<div class="st-bars" role="img" aria-label="Money put in over the last 12 months: ${inr(year)}">${bars.map((b) => `<i class="${b ? '' : 'zero'}" style="height:${b / top * 100}%"></i>`).join('')}</div>
        <div class="st-axis"><span>${monthName(ms[0], { month: 'short', year: '2-digit' })}</span><span>${inr(year / 12)} a month on average</span><span>${monthName(ms[11], { month: 'short' })}</span></div>` : ''}</div>
    <div class="st-filter"><div class="seg full">${ST_FILTERS.map(([k, l]) => `<button data-r="stf:${k}" aria-pressed="${rp.st.filter === k}" class="${rp.st.filter === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div id="stlist">${statementList(rows)}</div>
    <details class="gx-more"><summary>What's counted</summary><p>${shared ? 'This goal shares everything not earmarked to another one, so its statement does too. ' : ''}A balance you typed in shows where an item starts; it isn't counted as put in.</p><p>Holdings show buys that have a date and price, for what you still own.</p></details>`
  })
}
function statementList(rows) {
  const f = rp.st.filter, list = f === 'all' ? rows : rows.filter((r) => (f === 'monthly' ? ['monthly', 'skipped'] : ['once', 'buy']).includes(r.kind)), months = new Map()
  for (const r of list) { const m = r.d.slice(0, 7); if (!months.has(m)) months.set(m, []); months.get(m).push(r) }
  const day = (d) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  return [...months].map(([m, rs]) => { const sum = moneyTotals(rs).total
    return `<section><div class="st-month"><span>${monthName(m)}</span><span>${sum ? inr(sum) : ''}</span></div>
    <div class="panel">${rs.map((r) => { const off = r.kind === 'balance' || r.kind === 'skipped'
      return `<div class="li st-row"><span class="st-ico${off ? ' off' : ''}" aria-hidden="true">${I[ST_ICON[r.kind]]}</span><div class="grow"><div class="t1">${esc(r.name)}</div><div class="t2">${day(r.d)} · ${MONEY_KINDS[r.kind]}${r.inBalance ? ' · already in the balance' : ''}</div></div>
      <div class="r ${off ? 'mute' : 'b'}">${r.kind === 'skipped' ? '—' : `${off ? '' : '+'}${inr(r.amt)}`}</div></div>` }).join('')}</div></section>` }).join('')
    || `<div class="gx-empty"><b>${f === 'monthly' ? 'No monthly money yet' : 'No one-time money yet'}</b>${f === 'monthly' ? 'Set a regular contribution on a net worth item.' : 'Open a net worth item and tap Add money.'}</div>`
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
  const all = realised(mine(pf.sells), fy, pf.fmv), rows = all.filter((x) => x.equity), other = all.filter((x) => !x.equity && x.gain != null)
  const sum = (f) => rows.filter(f).reduce((t, x) => t + (x.gain || 0), 0)
  const st = sum((x) => !x.long), lt = sum((x) => x.long), t = taxOn(st, lt), needFmv = fmvNeeded().length
  const lots = openLots(mine(pf.holdings), priceOf, todayIST(), pf.fmv).filter((l) => l.equity), ust = lots.filter((l) => !l.long).reduce((a, l) => a + l.gain, 0), ult = lots.filter((l) => l.long).reduce((a, l) => a + l.gain, 0)
  const hv = harvest(lots, t), years = [cur, cur - 1, cur - 2].filter((y) => y === cur || pf.sells.some((x) => fyOf(x.d) === y))
  const lotLine = (l, extra) => `<button class="li" data-h="hold:${esc(l.id)}"><div class="grow"><div class="t1">${esc(l.sym)} · ${qtyText(l.q)} @ ${inr(l.p, 2)}</div><div class="t2">${l.d ? `bought ${dayText(l.d)}` : 'buy date unknown'}${extra ? ` · ${extra}` : ''}</div></div><div class="r b ${pctClass(l.gain)}">${sinr(l.gain)}</div></button>`
  return `<div class="chips">${years.map((y) => `<button data-r="fy:${y}" class="${y === fy ? 'on' : ''}">${fyLabel(y)}</button>`).join('')}</div>
    <div class="panel hsum"><div class="fk">Estimated tax on sales · ${fyLabel(fy)}</div><div class="fbig">${inr(t.tax)}</div>
    <div class="kv">${kvHtml([['Short-term gains', `<span class="${pctClass(st)}">${sinr(st)}</span>`], ['Long-term gains', `<span class="${pctClass(lt)}">${sinr(lt)}</span>`],
      ['Long-term tax-free left', inr(t.exemptLeft)], ['Loss to carry forward', inr(t.carry)]])}</div></div>
    <div class="btnrow"><button class="btn primary" data-r="pick:sell">Record a sale</button><button class="btn" data-r="taxcsv:${fy}">Export for ITR</button></div><div class="btnrow"><button class="btn" data-push="money/tax">Tax planner: old or new regime ›</button></div>
    ${needFmv ? `<div class="note" style="padding-top:0"><b>${needFmv} bought before Feb 2018</b> without a 31 Jan 2018 value - their long-term gains count in full until it's in. <button class="pill" data-r="fmv">add values</button></div>`
      : Object.keys(pf.fmv).length ? '<div class="note" style="padding-top:0">Pre-Feb-2018 buys are grandfathered at their 31 Jan 2018 value. <button class="pill" data-r="fmv">check values</button></div>' : ''}
    ${other.length ? `<div class="note" style="padding-top:0">Not in this estimate: ${other.length} sale lot${other.length > 1 ? 's' : ''} of debt or gold funds / ETFs (gain ${sinr(other.reduce((a, r) => a + r.gain, 0))}) - debt funds bought since April 2023 are taxed at your slab rate, gold has its own rules.</div>` : ''}
    ${fy === cur ? `<div class="sec">If you sold everything today</div><div class="panel"><div class="kv" style="padding:10px">${kvHtml([['Short term (≤ 12 months)', `<span class="${pctClass(ust)}">${sinr(ust)}</span>`], ['Long term', `<span class="${pctClass(ult)}">${sinr(ult)}</span>`]])}</div></div>
    ${hv.losses.length ? `<div class="sec">Losses you could book<span class="act mute">offset gains</span></div><div class="panel">${hv.losses.map((l) => lotLine(l, l.long ? 'long-term loss' : 'short-term loss: offsets either kind')).join('')}</div>` : ''}
    ${hv.ltGains.length && t.exemptLeft > 0 ? `<div class="sec">Tax-free room left<span class="act mute">${inr(t.exemptLeft)}</span></div><div class="note" style="padding-top:0">Long-term gains up to ${inr(t.exemptLeft)} more are tax-free this year. Selling and buying back books them and raises your cost; your long-term lots hold ${sinr(hv.ltGain)}.</div><div class="panel">${hv.ltGains.map((l) => lotLine(l, 'long term')).join('')}</div>` : ''}
    ${hv.soon.length ? `<div class="sec">Long term soon<span class="act mute">20% → 12.5%</span></div><div class="panel">${hv.soon.map((l) => lotLine(l, `long term in ${l.toLong} day${l.toLong === 1 ? '' : 's'}`)).join('')}</div>` : ''}` : ''}
    <div class="sec">Sales · ${fyLabel(fy)}</div><div class="panel">${rows.length ? mine(pf.sells).filter((x) => fyOf(x.d) === fy).sort((a, b) => b.d.localeCompare(a.d)).map((x) => {
      const g = realised([x], fy, pf.fmv).reduce((a, r) => a + (r.gain || 0), 0)
      return `<div class="li"><div class="grow"><div class="t1">${esc(x.kind === 'mf' ? x.name : x.sym)} · ${qtyText(x.q)} @ ${inr(x.p, 2)}</div><div class="t2">${dayText(x.d)}${x.buys.some((b) => !b.d) ? ' · a buy date unknown: counted short term' : ''}</div></div>
        <div class="r"><div class="b ${pctClass(g)}">${sinr(g)}</div><button class="pill" data-r="sundo:${esc(x.id)}">${rp.del === x.id ? 'tap again' : 'undo'}</button></div></div>`
    }).join('') : '<div class="state" style="padding:16px">No sales recorded this year. Sell from a holding\'s card (or "Record a sale") and the gain is worked out from your oldest shares first, as the tax rules do.</div>'}</div>
    <div class="note">"Export for ITR" saves the year's Schedule 112A rows (long-term, one per sale lot, the form's columns in order, grandfathered where it applies) and the section 111A short-term totals as a CSV - check each figure, and add brokerage / STT from your contract notes. Estimate for listed shares and equity funds at the Budget 2024 rates (short term 20%, long term 12.5% above ₹1.25 lakh a year), before cess and surcharge. Debt funds, F&amp;O and intraday aren't covered; bonus shares count at ₹0 from their allotment date (the average still matches your broker's). Not tax advice - check with your CA before acting.</div>`
}

// ---- grandfathering: the 31 Jan 2018 value of every stock / fund with a buy before 1 Feb 2018 ----
/** Stocks / funds that have (or had, in a sale) a buy before 1 Feb 2018. */
function fmvCandidates() {
  const pf = portfolio(), need = new Map()
  for (const h of pf.holdings) if (equityTaxed(h) && lotsOf(h).some((l) => l.d && l.d < GF_DATE)) need.set(h.sym, h)
  for (const x of pf.sells) if (equityTaxed(x) && x.buys.some((b) => b.d && b.d < GF_DATE)) need.set(x.sym, x)
  return [...need.values()]
}
const fmvNeeded = () => fmvCandidates().filter((h) => !(portfolio().fmv[h.sym] > 0))
/** The bundled 31 Jan 2018 table (assets/fmv2018.js, ~60 KB), loaded the first time it's needed. */
let fmvTable = null
const loadFmvTable = () => fmvTable || (fmvTable = new Promise((resolve) => {
  if (window.FMV2018) return resolve(window.FMV2018)
  const el = document.createElement('script'); el.src = 'fmv2018.js'
  el.onload = () => resolve(window.FMV2018 || {}); el.onerror = () => resolve({})
  document.head.appendChild(el)
}))
/** Fills portfolio.fmv. A share with an ISIN takes the exchange's real high from the bundled table (it replaces
 *  an earlier feed value, never one the user typed); a fund takes that day's NAV (mfapi); anything else falls
 *  back to the price feed's high, which is adjusted for later splits / bonuses (marked, the user can fix it). */
async function fetchFmv() {
  const cands = fmvCandidates()
  if (!cands.length) return
  const pf0 = portfolio(), table = await loadFmvTable(), found = {}, src = {}
  for (const h of cands) if (h.kind !== 'mf' && h.isin && table[h.isin] > 0 && pf0.fmvSrc[h.sym] !== 'typed' && pf0.fmv[h.sym] !== table[h.isin]) { found[h.sym] = table[h.isin]; src[h.sym] = 'bse' }
  const need = cands.filter((h) => !(pf0.fmv[h.sym] > 0) && !found[h.sym])
  const from = Date.UTC(2018, 0, 29) / 1000, to = Date.UTC(2018, 1, 3) / 1000
  await Promise.all(need.map((h) => queued(async () => {
    try {
      if (h.kind === 'mf' && h.code) {
        const j = await getJson(`https://api.mfapi.in/mf/${encodeURIComponent(h.code)}`)
        const nav = (j.data || []).find((x) => x.date === '31-01-2018')
        if (nav && +nav.nav > 0) { found[h.sym] = +nav.nav; src[h.sym] = 'bse' } // a NAV is never adjusted
      } else {
        const j = await getJson(`https://priceapi.moneycontrol.com/techCharts/indianMarket/stock/history?symbol=${encodeURIComponent(h.sym)}&resolution=1D&from=${from}&to=${to}&countback=6&currencyCode=INR`)
        const i = (j?.t || []).findIndex((t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10) === '2018-01-31')
        if (i >= 0 && j.h[i] > 0) { found[h.sym] = j.h[i]; src[h.sym] = 'feed' }
      }
    } catch {}
  })))
  if (Object.keys(found).length) savePortfolio({ ...portfolio(), fmv: { ...portfolio().fmv, ...found }, fmvSrc: { ...portfolio().fmvSrc, ...src } })
}
function fmvSheet() {
  const need = fmvNeeded(), pf = portfolio()
  const known = Object.entries(pf.fmv).filter(([sym]) => pf.holdings.some((h) => h.sym === sym) || pf.sells.some((x) => x.sym === sym))
  $('sheet').innerHTML = `<h3>31 Jan 2018 values</h3><div class="mute" style="font-size:11px">Shares and equity funds bought before 1 Feb 2018 are taxed only on gains after 31 Jan 2018: their cost is the higher of what you paid and that day's value (a share's highest price, a fund's NAV). Fetched where possible; type the rest (from the NSE / BSE archive or your fund's statement).<br><br>Shares with an ISIN (imported from a CAS or broker file) use the exchange's real high that day, bundled in the app (BSE bhavcopy, 31 Jan 2018). Without an ISIN the price feed is used: it is <b>adjusted for later splits and bonuses</b>, so check those against your broker's tax P&amp;L.</div>
    <div class="panel" style="margin:8px 0">${[...need.map((h) => [h.sym, null]), ...known].map(([sym, v]) => `<div class="li"><div class="grow"><div class="t1">${esc(sym)}</div><div class="t2">${!v ? 'not found - type it' : { bse: 'exchange price that day', feed: '<span class="acc">price feed - check (adjusted for later splits / bonuses)</span>', typed: 'typed by you' }[pf.fmvSrc[sym]] || 'saved'}</div></div>
      <input class="in" id="fmv-${esc(sym)}" inputmode="decimal" style="max-width:120px" placeholder="₹ on 31 Jan 2018" value="${v ?? ''}"></div>`).join('') || '<div class="state" style="padding:12px">Nothing bought before 1 Feb 2018.</div>'}</div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button><button class="btn primary" data-r="fmvsave">Save</button></div>`
  $('sheet').classList.add('on', 'big')
}
/** The ITR export: Schedule 112A rows + the 111A totals for the financial year on screen, as a CSV file. */
function exportTax(fy) {
  const pf = portfolio(), r = schedule112A(realised(mine(pf.sells), fy, pf.fmv), fy)
  const name = `stoklore-capital-gains-${fyLabel(fy).replace(/\s+/g, '-')}.csv`
  if (!window.Native) return toast('Export works inside the app')
  Native.exportFile(name, r.csv)
  if (r.needsFmv || r.missingIsin) toast(`${r.rows} long-term rows - ${r.needsFmv ? `${r.needsFmv} need a 31 Jan 2018 value` : ''}${r.needsFmv && r.missingIsin ? ', ' : ''}${r.missingIsin ? `${r.missingIsin} without an ISIN` : ''}: check before filing`)
}

// ---- a holding's buys, editable: dates and prices (shares moved in from another demat keep their real buy date) ----
function lotsSheet(id) {
  const h = portfolio().holdings.find((x) => x.id === id)
  if (!h) return
  rp.form = { id, lots: lotsOf(h).map((l) => ({ ...l })) }
  renderLotsSheet(); $('sheet').classList.add('on', 'big')
}
function readLots() {
  rp.form.lots.forEach((l, i) => { l.d = $(`ld-${i}`)?.value || null; l.q = parseNum($(`lq-${i}`)?.value); l.p = $(`lp-${i}`)?.value.trim() === '' ? null : parseNum($(`lp-${i}`)?.value) })
}
function renderLotsSheet() {
  const f = rp.form, h = portfolio().holdings.find((x) => x.id === f.id)
  $('sheet').innerHTML = `<h3>${esc(h.sym)}: buys</h3><div class="mute" style="font-size:11px">Each buy's date, quantity and price - tax and returns work from these. Shares moved in from another demat: use the original buy date. Bonus shares cost ₹0.</div>
    <div class="panel" style="margin:8px 0">${f.lots.map((l, i) => `<div class="li" style="gap:4px"><input class="in" id="ld-${i}" type="date" value="${l.d || ''}" style="flex:1.4">
      <input class="in" id="lq-${i}" inputmode="decimal" value="${l.q ?? ''}" placeholder="qty" style="flex:1"><input class="in" id="lp-${i}" inputmode="decimal" value="${l.p ?? ''}" placeholder="₹" style="flex:1">
      ${l.bonus ? '<span class="pill">bonus</span>' : ''}<button class="pill" data-r="lotdel:${i}">×</button></div>`).join('')}</div>
    <div class="btnrow" style="padding-top:0"><button class="btn" data-r="lotadd">+ Another buy</button></div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button><button class="btn primary" data-r="lotsave">Save</button></div>`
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
  const f = rp.form, h = portfolio().holdings.find((x) => x.id === f.id), after = applyAction(h, f.kind, f.a, f.b, f.d)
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
  const f = rp.form, pf = portfolio(), h = pf.holdings.find((x) => x.id === f.id), after = h && applyAction(h, f.kind, f.a, f.b, f.d)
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

const rerender = () => current.name === 'reports' ? renderReports() : current.name === 'games' ? renderGames() : current.name === 'life' ? renderLife() : current.name === 'money' ? renderMoney() : current.name === 'holdings' && renderHoldings()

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
    case 'taxcsv': return exportTax(+v)
    case 'fmv': return fmvSheet()
    case 'fmvsave': {
      const fmv = { ...pf.fmv }, fmvSrc = { ...pf.fmvSrc }
      for (const el of document.querySelectorAll('[id^="fmv-"]')) {
        const v2 = parseNum(el.value), sym = el.id.slice(4)
        if (v2 > 0) { if (v2 !== fmv[sym]) fmvSrc[sym] = 'typed'; fmv[sym] = v2 } else { delete fmv[sym]; delete fmvSrc[sym] }
      }
      savePortfolio({ ...pf, fmv, fmvSrc }); closeSheet(); return renderReports()
    }
    case 'lots': return lotsSheet(v)
    case 'lotadd': readLots(); rp.form.lots.push({ d: todayIST(), q: null, p: null }); return renderLotsSheet()
    case 'lotdel': readLots(); rp.form.lots.splice(+v, 1); return renderLotsSheet()
    case 'lotsave': {
      readLots()
      const lots = rp.form.lots.filter((l) => l.q > 0)
      if (!lots.length) return toast('Keep at least one buy (or delete the holding)')
      if (lots.some((l) => l.p != null && !(l.p >= 0))) return toast('Prices must be numbers')
      const h = pf.holdings.find((x) => x.id === rp.form.id)
      if (!savePortfolio({ ...pf, holdings: pf.holdings.map((x) => x.id === h.id ? withLots(h, lots) : x) })) return
      closeSheet(); toast(`${h.sym}: buys saved`); hd.val = null; return rerender()
    }
    case 'nwadd': rp.del = null; return assetSheet(null, v)
    case 'ttype': { // its yearly loss follows the type, unless you changed it
      readThing()
      const f = rp.form, own = f.dep != null && f.dep !== thingDep(f.type)
      f.type = v; if (!own) f.dep = thingDep(v)
      return renderThingSheet()
    }
    case 'tprice': return thingPriceSheet()
    case 'tpricesave': {
      const now = parseNum($('tnow').value)
      if (!(now >= 0) || now === null) return toast('Type the price')
      if (savePortfolio({ ...pf, assets: pf.assets.map((x) => x.id === rp.form.id ? { ...x, value: now, d: todayIST() } : x) })) { closeSheet(); toast('Resale price saved'); rerender() }
      return
    }
    case 'tsold': return thingSoldSheet()
    case 'tsoldyes':
      if (savePortfolio({ ...pf, assets: pf.assets.filter((x) => x.id !== rp.form.id) })) { closeSheet(); toast('Removed. Now update your bank balance with what you got'); rerender() }
      return
    case 'nwedit': if (v.startsWith('lent:')) return push('money/lent'); rp.del = null; return assetSheet(v)
    case 'nakind': readAssetForm(); rp.form.kind = v; rp.form.cls = null; return renderAssetSheet()
    case 'nacls': readAssetForm(); rp.form.cls = v; return renderAssetSheet()
    case 'naliq': readAssetForm(); rp.form.liquid = v === '1'; return renderAssetSheet()
    case 'napf': readAssetForm(); rp.form.pf = v; return renderAssetSheet()
    case 'nasave': return isThing(rp.form) ? saveThing() : saveAsset()
    case 'nasip': readAssetForm(); rp.form.sipOn = v === '1'; return renderAssetSheet()
    case 'naonce': return onceSheet(rp.form.id)
    case 'nooksave': {
      const amt = parseNum($('noamt').value), d = $('nod').value
      if (!(amt > 0) || !d) return toast('Type the amount and date')
      return addTo(v, amt, d, false).then((ok) => { if (ok) { toast('Added'); assetSheet(v); rerender() } })
    }
    case 'naundo': {
      const [d, amt, sip] = v.split('|'), i = (rp.form.adds || []).findIndex((x) => x.d === d && x.amt === +amt && x.sip === (sip === '1'))
      if (i < 0) return
      const adds = rp.form.adds.filter((_, j) => j !== i)
      savePortfolio({ ...pf, assets: pf.assets.map((y) => y.id === rp.form.id ? { ...y, adds } : y) }); rp.form.adds = portfolio().assets.find((y) => y.id === rp.form.id)?.adds || adds; return renderAssetSheet()
    }
    case 'st': return push(`statement/${encodeURIComponent(v)}`)
    case 'stf': // only the list changes: the filter keeps its place (and focus) while it swaps
      rp.st.filter = v
      for (const b of el.parentNode.children) { b.classList.toggle('on', b === el); b.setAttribute('aria-pressed', b === el) }
      $('stlist').innerHTML = withMask('nw', () => statementList(statementOf(rp.st.scope).rows)); return
    case 'stcsv': {
      if (!window.Native) return toast('Export works inside the app')
      const s = statementOf(rp.st.scope)
      return Native.exportFile(`stoklore-statement-${s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'money-in'}-${todayIST()}.csv`, moneyCsv(s.rows))
    }
    case 'sipopen': return contributionsPrompt(true)
    case 'sipdone': case 'sipskip': case 'sipall': {
      const due = dueContributions(pf.assets, todayIST()).filter(({ a }) => k === 'sipall' || a.id === v)
      return (async () => {
        for (const { a } of due) await addTo(a.id, k === 'sipskip' ? 0 : parseNum($(`sipamt-${a.id}`)?.value) || 0, todayIST(), true)
        const sk = savingsStreak(portfolio().assets, todayIST()), was = savingsStreak(pf.assets, todayIST())?.n || 0
        toast(k === 'sipskip' ? 'Skipped this month' : sk?.n > was ? `Saved · 🔥 ${monthsText(sk.n)} in a row${sk.n > 1 && sk.n === sk.best ? ', your best yet' : ''}` : 'Saved')
        if (!contributionsPrompt(true)) { closeSheet(); rerender() }
      })()
    }
    case 'nadel':
      if (rp.del !== rp.form.id) { rp.del = rp.form.id; return renderAssetSheet() }
      rp.del = null; savePortfolio({ ...pf, assets: pf.assets.filter((x) => x.id !== rp.form.id) }); closeSheet(); return rerender()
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
    const f = rp.form, h = portfolio().holdings.find((x) => x.id === f.id), after = h && applyAction(h, f.kind, f.a, f.b, f.d), box = $('rapre')
    if (box) box.innerHTML = after ? `After: <b>${qtyText(after.qty)} × ${after.avg != null ? inr(after.avg, 2) : '—'}</b> - same money in, ${fmt(actionFactor(f.kind, f.a, f.b), 3)}× the shares.` : 'Type the ratio to see the result.'
  }
  if (['sq', 'sp', 'sd'].includes(t.id) && rp.form) sellPreview()
  if (t.id === 'rdps' && rp.form) {
    const h = portfolio().holdings.find((x) => x.id === rp.form.id), dps = parseNum(t.value)
    if (h && dps > 0 && $('ramt')) $('ramt').value = +(dps * h.qty).toFixed(2)
  }
})
