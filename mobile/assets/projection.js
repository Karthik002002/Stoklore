// Projection (#/projection): where your net worth could go - from today's real numbers (holdings, net worth
// items, their monthly contributions, loans) plus a plan (portfolio.json "plan", lib.js cleanPlan). The engine is
// lib.js projectPlan (tested in check.mjs); this file only draws it. Loaded before app.js, functions only.
// Taps are data-p="what:arg"; inputs save as you type (data-pf="field").

const pj = { res: null, timer: 0 }
const plan = () => portfolio().plan

function projectionScreen() {
  setTop({ title: 'Projection', small: 'Where your net worth could go', back: true, right: refreshBtn() })
  current.refresh = async (force) => { spin(true); try { await priceHoldings(force) } catch {} rp.gold = await goldPrice(force); spin(false); renderProjection() }
  renderProjection(); current.refresh(false); endIntro()
}
function projectionStartNow() {
  const v = shownVal()
  return projectionStart(v ? v.rows : [], mine(portfolio().assets), todayIST(), rp.gold)
}
const fmtY = (y) => `${new Date().getFullYear() + y}`
/** Amounts in today's money (divided by the price level of that year) or in future rupees. */
const money = (v, row) => inr(plan().real ? v / (row?.priceIdx || 1) : v)

function renderProjection() {
  if (current.name !== 'projection') return
  withMask('nw', () => {
    const p = plan(), start = projectionStartNow(), top = window.scrollY
    const res = pj.res = projectPlan(p, start, p.mode === 'bands' ? 2000 : 1)
    const last = res.years.at(-1), startTotal = Object.values(start.classes).reduce((t, v) => t + v, 0) + start.fixed.reduce((t, f) => t + f.value, 0) - start.loans.reduce((t, l) => t + l.value, 0)
    const growth = last.p50 - startTotal - last.invested
    const marks = res.years.filter((r) => r.y % 5 === 0 || r.y === p.years)
    view.innerHTML = `<div class="btnrow" style="padding-top:10px"><div class="seg full">${[['bands', 'Range'], ['fixed', 'Simple'], ['crash', 'Crash test']].map(([k, l]) =>
        `<button data-p="mode:${k}" class="${p.mode === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      ${p.mode === 'crash' ? `<div class="chips">${Object.entries(CRASHES).map(([k, c]) => `<button data-p="crash:${k}" class="${p.crash === k ? 'on' : ''}">${esc(c.label)}</button>`).join('')}
        ${[1, 5, 10].filter((y) => y <= p.years).map((y) => `<button data-p="crashYear:${y}" class="${p.crashYear === y ? 'on' : ''}">in ${fmtY(y)}</button>`).join('')}</div>` : ''}
      <div class="panel hsum" style="margin-top:4px">${sumHead(`In ${p.years} years · ${fmtY(p.years)}${p.real ? ' · in today\'s money' : ''}`)}
        <div class="fbig">${money(last.p50, last)}</div>
        <div class="kv">${kvHtml([
          ...(p.mode === 'bands' ? [['Bad markets (1 in 10)', money(last.p10, last)], ['Good markets (1 in 10)', money(last.p90, last)]] : []),
          ['Today', inr(startTotal)], ['You put in', money(last.invested, last)], ['Growth', money(growth, last)], ['Still owed', money(last.owed, last)]])}</div></div>
      <div class="panel" style="padding:8px"><canvas id="pjchart" style="width:100%;height:220px;display:block"></canvas>
        <div class="legend" style="padding:6px 0 0"><span><i style="background:${T.accent}"></i>${p.mode === 'bands' ? 'Middle path' : p.mode === 'crash' ? 'With the crash' : 'Net worth'}</span>
          ${p.mode === 'bands' ? `<span><i style="background:${T.accent};opacity:.3"></i>1-in-10 bad to good</span>` : ''}${p.mode === 'crash' ? `<span><i style="background:${T['muted-foreground']}"></i>Without it</span>` : ''}
          <span><i style="background:${T.warning}"></i>Money you put in</span></div></div>
      <div class="btnrow"><div class="seg full"><button data-p="real:1" class="${p.real ? 'on' : ''}">Today's money</button><button data-p="real:0" class="${!p.real ? 'on' : ''}">Future ₹</button></div></div>

      <div class="sec">Year by year</div><div class="panel">${marks.map((r) => `<div class="li"><div class="grow"><div class="t1">${fmtY(r.y)} <span class="mute" style="font-weight:400">· in ${r.y} yr</span></div>
        ${p.mode === 'bands' ? `<div class="t2">${money(r.p10, r)} – ${money(r.p90, r)}</div>` : ''}</div><div class="r b">${money(r.p50, r)}</div></div>`).join('')}</div>

      <div class="sec">Goals<span class="act"><button class="pill" data-p="goaladd">+ goal</button></span></div>
      <div class="panel">${[
        res.target ? goalRow({ name: `Reach ${inr(p.target.amount)}`, year: p.target.year, on: p.target.on, chance: res.target.chance }, 'target', `Needs about ${inr(sipFor(p, start, p.target.amount, p.target.year))} a month from now (simple path)`) : '',
        ...res.goals.map((g, i) => goalRow(g, i, g.spend ? `${inr(g.amount)} spent ${dayText(g.on)}` : `${inr(g.amount)} by ${dayText(g.on)}`)),
      ].join('') || '<div class="state" style="padding:14px">No goals yet. Add a target ("₹1 crore by 2035"), or things you\'ll spend on - a house, education, a car - with their year.</div>'}</div>
      ${!res.target ? '<div class="btnrow" style="padding-top:6px"><button class="btn" data-p="targetadd">+ A target amount by a year</button></div>' : ''}

      <div class="sec">Freedom & retirement</div><div class="panel">
        <div class="li"><div class="grow"><div class="t1">Financial independence</div><div class="t2" style="white-space:normal">${p.fi ? (res.fiYear ? `Around <b>${fmtY(res.fiYear)}</b>: your money (not counting property) reaches ${p.fi.multiple}× a year of ${inr(p.fi.monthly)}/month expenses` : `Not within ${p.years} years at ${inr(p.fi.monthly)}/month expenses × ${p.fi.multiple}`) : 'The year your investments could pay your expenses for good (25–33× a year\'s spending).'}</div></div>
          <button class="pill" data-p="fi">${p.fi ? 'edit' : 'set'}</button></div>
        <div class="li"><div class="grow"><div class="t1">Retirement</div><div class="t2" style="white-space:normal">${p.retire ? `From ${fmtY(p.retire.year)}, ${inr(p.retire.monthly)}/month (today's money, rising with inflation): ${res.retirement.lasts >= 0.999 ? `lasts beyond ${fmtY(p.years)}` : res.retirement.emptyYear === Infinity ? `lasts beyond ${fmtY(p.years)} in most paths` : `runs out around <b>${fmtY(res.retirement.emptyYear)}</b>`}${p.mode === 'bands' ? ` · lasts the whole way in ${Math.round(res.retirement.lasts * 100)}% of paths` : ''}` : 'Stop saving at a year and draw a monthly amount - see how long it lasts.'}</div></div>
          <button class="pill" data-p="retire">${p.retire ? 'edit' : 'set'}</button></div>
        ${res.loansCleared.map((l) => `<div class="li"><div class="grow"><div class="t1">${esc(l.name)} paid off</div><div class="t2">${l.year ? `${new Date(Date.now() + l.month * 30.44 * 864e5).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}${p.freedEmi ? ' · its EMI is invested after that' : ''}` : start.loans.find((x) => x.name === l.name)?.emi ? `not within ${p.years} years at this EMI` : 'add its EMI and rate on the loan (Net worth) to see when'}</div></div></div>`).join('')}</div>

      <div class="sec">Assumptions & money in</div>
      <div class="panel" style="padding:10px">
        <div class="fxh">Years ahead</div><input class="in hin" data-pf="years" inputmode="numeric" value="${p.years}">
        <div class="fxh">New money</div><div class="seg full">${[['none', 'None'], ['sip', 'Contributions + SIP'], ['cashflow', 'Income − expenses']].map(([k, l]) => `<button data-p="flow:${k}" class="${p.flow === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${p.flow === 'sip' ? `<div class="fxh">Monthly SIP into your portfolio (₹)</div><input class="in hin" data-pf="sip" inputmode="decimal" value="${p.sip || ''}" placeholder="e.g. 20000">` : ''}
        ${p.flow === 'cashflow' ? `<div class="fxh">Monthly income / expenses (₹, take-home)</div><div style="display:flex;gap:6px"><input class="in" data-pf="income" inputmode="decimal" value="${p.income || ''}" placeholder="income"><input class="in" data-pf="expenses" inputmode="decimal" value="${p.expenses || ''}" placeholder="expenses (EMIs included)"></div>
          <div class="fxh">Yearly rise: income / expenses (%)</div><div style="display:flex;gap:6px"><input class="in" data-pf="incomeGrowth" inputmode="decimal" value="${p.incomeGrowth}"><input class="in" data-pf="expenseGrowth" inputmode="decimal" value="${p.expenseGrowth}"></div>
          <div class="fxh">Share of the surplus into equity (%) - the rest into debt</div><input class="in hin" data-pf="investShare" inputmode="decimal" value="${p.investShare}">` : ''}
        ${p.flow !== 'none' ? `<div class="fxh">Contributions rise each year by (%)</div><input class="in hin" data-pf="stepUp" inputmode="decimal" value="${p.stepUp}">
          <div class="note" style="padding:4px 0 0">${start.fixed.filter((f) => f.monthly).length || Object.keys(start.classMonthly).length ? `Also counted: your items' monthly contributions (${[...start.fixed.filter((f) => f.monthly).map((f) => `${esc(f.name)} ${inr(f.monthly)}`), ...Object.entries(start.classMonthly).map(([c, m]) => `${esc(PROJ_CLASSES.find(([x]) => x === c)?.[1] || c)} ${inr(m)}`)].join(', ')}).` : 'Items with a monthly contribution (PPF, NPS...) are added automatically - set them on Net worth.'}</div>` : ''}
        ${start.loans.length ? `<div class="fxh">When a loan is paid off</div><div class="seg full"><button data-p="freedEmi:1" class="${p.freedEmi ? 'on' : ''}">Invest its EMI</button><button data-p="freedEmi:0" class="${!p.freedEmi ? 'on' : ''}">Spend it</button></div>` : ''}
        <div class="fxh">Inflation (% a year)</div><input class="in hin" data-pf="inflation" inputmode="decimal" value="${p.inflation}">
        <div class="fxh">Expected return / yearly swing (%), per asset class</div>
        ${PROJ_CLASSES.map(([c, l]) => `<div style="display:flex;gap:6px;align-items:center;margin-top:4px"><span style="flex:1.2">${esc(l)}</span>
          <input class="in" data-pf="ret:${c}:0" inputmode="decimal" style="flex:1" value="${p.returns[c][0]}"><input class="in" data-pf="ret:${c}:1" inputmode="decimal" style="flex:1" value="${p.returns[c][1]}"></div>`).join('')}
        <div class="note" style="padding:6px 0 0">PPF, EPF, FDs and other items with a rate grow at their own rate, without swings. PPF takes at most ₹1.5 lakh a year (the rest goes to debt); PPF and EPF pay for retirement, not for goals along the way. NPS counts as equity here and is also meant for retirement. Defaults: equity 11% (swing 18), debt 7%, gold 8%, cash 3.5% - long-run Indian figures; change them to yours. <button class="pill" data-p="defaults">reset</button></div>
      </div>
      <div class="note">Starts from today: ${inr(startTotal)} (${[...Object.entries(start.classes).filter(([, v]) => v > 0).map(([c, v]) => `${PROJ_CLASSES.find(([x]) => x === c)?.[1]} ${inr(v)}`), ...start.fixed.map((f) => `${esc(f.name)} ${inr(f.value)}`), ...start.loans.map((l) => `${esc(l.name)} −${inr(l.value).replace('−', '')}`)].join(', ') || 'nothing yet - add holdings or net worth items'}).${mine(portfolio().assets).some(isThing) ? ' Things you own aren\'t counted.' : ''}
        ${p.mode === 'bands' ? `Range: ${res.runs.toLocaleString('en-IN')} random market paths; the middle line is the median, the band holds 8 in 10 of them.` : p.mode === 'crash' ? 'Crash test: the real Nifty 50 years replayed (2008: −51.8% then +75.8%; FY2020: −26.0% then +70.9%), everything else at its expected return.' : 'Simple: every year at the expected return - real markets wobble, see Range.'}
        Guidance, not a prediction - markets, rates and your life will differ.</div>`
    drawProjection(res, p)
    window.scrollTo(0, top)
  })
}
function goalRow(g, key, sub) {
  const pct = g.chance == null ? null : Math.round(g.chance * 100), cls = pct == null ? 'mute' : pct >= 80 ? 'up' : pct >= 50 ? 'acc' : 'down'
  return `<div class="li"><div class="grow"><div class="t1">${esc(g.name)} <span class="mute" style="font-weight:400">· ${g.on ? dayText(g.on) : fmtY(g.year)}</span></div><div class="t2" style="white-space:normal">${sub}</div></div>
    <div class="r"><div class="b ${cls}">${pct == null ? 'beyond the years' : plan().mode === 'bands' ? `${pct}%` : pct === 100 ? 'on track' : 'short'}</div><button class="pill" data-p="${key === 'target' ? 'targetdel' : `goaldel:${key}`}">remove</button></div></div>`
}

/** The chart: band (bands mode), middle line, the no-crash line (crash mode), money put in. */
function drawProjection(res, p) {
  const cv = $('pjchart')
  if (!cv) return
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth || 320, H = cv.clientHeight || 220
  cv.width = W * dpr; cv.height = H * dpr
  const g = cv.getContext('2d'); g.scale(dpr, dpr)
  const conv = (v, r) => p.real ? v / r.priceIdx : v
  const rows = res.years, nocrash = p.mode === 'crash' ? projectPlan({ ...p, mode: 'fixed' }, projectionStartNow(), 1).years : null
  const ys = rows.flatMap((r) => [conv(r.p10, r), conv(r.p90, r), conv(r.invested, r), ...(nocrash ? [conv(nocrash[r.y - 1].p50, r)] : [])])
  const lo = Math.min(0, ...ys), hi = Math.max(1, ...ys), L = 46, B = 18
  const x = (y) => L + (W - L - 6) * (y - 1) / Math.max(1, rows.length - 1), yy = (v) => 6 + (H - B - 6) * (1 - (v - lo) / (hi - lo || 1))
  g.font = `10px ${canvasFont}`; g.fillStyle = T['muted-foreground']; g.strokeStyle = T.border; g.lineWidth = 1
  for (const t of ticks(lo, hi, 4)) { g.beginPath(); g.moveTo(L, yy(t)); g.lineTo(W, yy(t)); g.stroke(); g.textAlign = 'right'; g.fillText(hidden() ? '••' : compact(t), L - 4, yy(t) + 3) }
  g.textAlign = 'center'
  for (const r of rows) if (r.y === 1 || r.y % 5 === 0 || r.y === rows.length) g.fillText(fmtY(r.y), x(r.y), H - 4)
  const line = (vals, color, width = 2, dash = []) => { g.beginPath(); g.setLineDash(dash); g.strokeStyle = color; g.lineWidth = width; vals.forEach((v, i) => i ? g.lineTo(x(i + 1), yy(v)) : g.moveTo(x(1), yy(v))); g.stroke(); g.setLineDash([]) }
  if (p.mode === 'bands') {
    g.beginPath(); rows.forEach((r, i) => i ? g.lineTo(x(r.y), yy(conv(r.p90, r))) : g.moveTo(x(r.y), yy(conv(r.p90, r))))
    for (const r of [...rows].reverse()) g.lineTo(x(r.y), yy(conv(r.p10, r)))
    g.closePath(); g.globalAlpha = 0.22; g.fillStyle = T.accent; g.fill(); g.globalAlpha = 1
  }
  if (nocrash) line(nocrash.map((r) => conv(r.p50, r)), T['muted-foreground'], 1.5, [4, 3])
  line(rows.map((r) => conv(r.invested, r)), T.warning, 1.5, [2, 3])
  line(rows.map((r) => conv(r.p50, r)), T.accent, 2.2)
}

// ---- Goals (Wealth → Goals): one card per goal - progress, milestones, the chance, the SIP it needs ----
/** What can pay for a goal: net worth items (not loans or things you own) and portfolios, with today's value. key: item id or 'pf:<id>'. */
function goalSources() {
  const pf = portfolio(), v = shownVal(), rows = v ? v.rows : [], n = netWorth(rows, pf.assets, todayIST(), rp.gold)
  return [...pf.portfolios.map((x) => ({ key: `pf:${x.id}`, name: x.name, now: rows.filter((r) => r.pf === x.id && r.value != null).reduce((t, r) => t + r.value, 0) })),
    ...n.items.filter((a) => !a.liability && !isThing(a)).map((a) => ({ key: a.id, name: a.name, now: a.now }))]
}
/** projectionStart over only the given sources (null = all); loans only with `loans` (the shared pool carries them). */
function startFor(keys, loans) {
  const pf = portfolio(), v = shownVal(), rows = v ? v.rows : []
  const on = (k) => !keys || keys.has(k)
  return projectionStart(rows.filter((r) => on(`pf:${r.pf}`)), pf.assets.filter((a) => on(a.id) || (loans && kindOf(a.kind)[3])), todayIST(), rp.gold)
}
/** What pays for a goal, as pots for goalMonth: a goal's earmarked items, or what isn't earmarked except property and
 *  retirement money; `whole`: 'nw' (the target: everything, minus loans) or 'spend' (FI: everything but property). Priced holdings only. */
function goalPots(pf, g) {
  const p = pf.plan, used = new Set(p.goals.flatMap((x) => x.from)), own = !g.whole && g.from.length > 0, on = (k) => g.whole ? true : own ? g.from.includes(k) : !used.has(k)
  const st = projectionStart((hd.val?.rows || []).filter((r) => on(`pf:${r.pf}`)), pf.assets.filter((a) => on(a.id) && (g.whole === 'nw' || !kindOf(a.kind)[3])), todayIST(), rp.gold)
  const sip = p.flow !== 'none' ? 1 : 0, surplus = !own && p.flow === 'cashflow' ? Math.max(0, p.income - p.expenses) : 0, eq = surplus * p.investShare / 100, all = own || g.whole === 'nw'
  return { own, loans: st.loans, pots: [...PROJ_CLASSES.map(([c]) => ({ cls: c, value: st.classes[c], rate: p.returns[c][0], add: sip * (st.classMonthly[c] || 0) + (!own && c === 'equity' && p.flow === 'sip' ? p.sip : 0),
      flat: c === 'equity' ? eq : c === 'debt' ? surplus - eq : 0, draw: !['realestate', 'other'].includes(c), counts: all || !['realestate', 'other'].includes(c) })),
    ...st.fixed.map((f) => ({ value: f.value, rate: f.rate, add: sip * f.monthly, flat: 0, draw: true, counts: all || g.whole === 'spend' || !f.locked }))] }
}
/** Months sooner each goal comes with 10% more a month: [{ name, on, months, amt (monthly now) }], goals it moves only.
 *  null while holdings aren't priced. A goal counts what its card's chance does: its earmarked items, or for the others
 *  everything not earmarked except property and retirement money. */
function sipBoosts(pf) {
  if (pf.holdings.length && !hd.val) return null
  const p = pf.plan, out = []
  if (p.flow === 'none') return out
  for (const g of p.goals) {
    const pots = goalPots(pf, g).pots.filter((x) => x.counts).map((x) => ({ value: x.value, rate: x.rate, sip: x.add, other: x.flat }))
    const months = sipSooner(pots, g.amount, p.inflation)
    if (months > 0) out.push({ name: g.name, on: g.on, months, amt: Math.round(pots.reduce((t, x) => t + x.sip, 0)) })
  }
  return out
}
/** The one the yearly check-in names: the nearest-dated goal (the last answer while prices are loading). */
function sipBoost(pf) {
  const all = sipBoosts(pf)
  if (!all) { const s = pf.engage.sip; return s && pf.plan.goals.some((g) => g.name === s.name) ? s : null }
  const b = all.sort((a, c) => a.on < c.on ? -1 : 1)[0]
  return b ? { name: b.name, months: b.months, amt: b.amt } : null
}
/** The soft deadline: a warning once the date is 90 days away or past and the goal isn't reached - nothing stops. */
function dueWarn(on, pct) {
  if (!on || pct >= 100) return ''
  const days = Math.round((Date.parse(on) - Date.parse(todayIST())) / 864e5)
  if (days > 90) return ''
  return `<div class="gx-status warn"><span>⚠ ${days < 0 ? `The date passed (${dayText(on)}) at ${Math.floor(pct)}% - keep going, or move the date`
    : days === 0 ? `Due today at ${Math.floor(pct)}%` : `${days} day${days === 1 ? '' : 's'} left`}</span></div>`
}
/** What a goal's card and its details both show. Until holdings are priced its figures would be too low, so they wait. */
function goalFacts(g) {
  const pf = portfolio(), wait = pf.holdings.length > 0 && !hd.val
  const pct = g.need > 0 ? Math.max(0, Math.min(100, g.have / g.need * 100)) : 0, done = !wait && pct >= 100
  const c = g.chance == null ? null : Math.round(g.chance * 100), by = g.on ? dayText(g.on) : g.by
  const pace = !wait && g.on ? goalPace(g.have, g.need, g.on, todayIST()) : null
  const [cls, text] = wait ? ['mute', 'Getting prices…'] : done ? ['up', 'Reached'] : g.line ? ['acc', g.line] : c == null ? ['mute', `Beyond the ${plan().years} years projected`]
    : [c >= 80 ? 'up' : c >= 50 ? 'acc' : 'down', plan().mode === 'bands' ? `${c}% chance by its date` : c === 100 ? 'On track' : 'Falls short']
  return { pct, done, wait, by, pace, status: `<div class="gx-status ${cls}"><span>${text}</span></div>${wait ? '' : dueWarn(g.on, pct)}`,
    bar: `<div class="gx-bar${done ? ' done' : ''}"><i style="width:${wait ? 0 : pct}%"></i></div>`, pctText: wait ? '—' : `${Math.floor(pct)}<small>%</small>` }
}
/** A goal: name and date, how far, the bar (notches at 25 / 50 / 75), the amounts, one status. The rest is a tap away. */
function goalCard(g, i) {
  const f = goalFacts(g)
  return `<button class="panel gx-card" data-p="gopen:${i}"><div class="gx-top"><div><div class="gx-name">${esc(g.name)}</div><div class="gx-sub">${f.by}</div></div><div class="gx-pct">${f.pctText}</div></div>
    ${f.bar}<div class="gx-nums"><span><b>${f.wait ? '…' : inr(g.have)}</b> <span class="mute">of ${inr(g.need)}</span></span>${f.pace ? `<span class="mute">${inr(f.pace.perDay)} a day</span>` : ''}</div>
    ${f.status}</button>`
}
/** A goal's details: what's left, what would get it there, what pays for it; its statement and Edit. */
function goalOpenSheet(i) {
  const g = pj.cards?.[i]
  if (!g) return
  $('sheet').innerHTML = withMask('nw', () => {
    const f = goalFacts(g)
    const lines = [!f.done && !f.wait && !g.line && g.chance != null ? (g.sip > 0 ? `About <b>${inr(g.sip)} a month</b> more would get it there.` : 'On course at today\'s contributions.') : '',
      g.boost && !f.done ? `Raise your SIP 10%: it comes <b>${monthsText(g.boost.months)} sooner</b>.` : '', `<span class="mute">${g.from}</span>`].filter(Boolean)
    return `<div class="gx-top"><div><h3 class="gx-name">${esc(g.name)}</h3><div class="gx-sub">${f.by}</div></div><div class="gx-pct">${f.pctText}</div></div>${f.bar}${f.status}
      <div class="kv gx-box">${kvHtml([['Saved', f.wait ? '…' : inr(g.have)], ['Goal', inr(g.need)], ['Left', f.wait ? '…' : inr(Math.max(0, g.need - g.have))], ['To save a day', f.pace ? inr(f.pace.perDay) : '—']])}</div>
      <div class="gx-lines">${lines.map((l) => `<div>${l}</div>`).join('')}</div>
      <div class="btnrow fxbtns" style="margin-top:8px"><button class="btn" data-r="st:${g.st}">Statement</button>${f.done ? '' : `<button class="btn" data-p="whatif:${g.edit}">What if</button>`}<button class="btn primary" data-p="${g.edit}">Edit</button></div>`
  })
  $('sheet').classList.add('on', 'big'); $('sheet').scrollTop = 0
}
function goalsHtml() {
  return withMask('nw', () => {
    const p = plan(), src = goalSources(), byKey = new Map(src.map((x) => [x.key, x]))
    const used = new Set(p.goals.flatMap((g) => g.from)), shared = new Set(src.map((x) => x.key).filter((k) => !used.has(k)))
    const all = startFor(null), pv = shownVal(), n = netWorth(pv ? pv.rows : [], portfolio().assets, todayIST(), rp.gold)
    const sharedHave = src.filter((x) => shared.has(x.key)).reduce((t, x) => t + x.now, 0)
    // whole net worth: the target and financial independence; goals without earmarks share what isn't earmarked
    const sharedStart = used.size ? startFor(shared, true) : all
    const whole = projectPlan({ ...p, goals: p.goals.filter((g) => !g.from.length) }, all, 2000)
    const sharedRes = used.size ? projectPlan({ ...p, target: null, retire: null, goals: p.goals.filter((g) => !g.from.length) }, sharedStart, 2000) : whole
    const boosts = sipBoosts(portfolio()) || [], boostOf = (g) => boosts.find((b) => b.name === g.name && b.on === g.on)
    const except = n.things ? ', without things you own' : ''
    let si = 0
    const cards = [
      ...(p.target ? [{ name: `Reach ${inr(p.target.amount)}`, on: p.target.on, have: n.total - n.things, need: p.target.amount, chance: whole.target?.chance ?? null,
        sip: sipFor(p, all, p.target.amount, p.target.year), from: `Counts your whole net worth${except}`, edit: 'targetadd', st: 'all' }] : []),
      ...(p.fi ? [{ name: 'Financial independence', by: whole.fiYear ? `Around ${new Date().getFullYear() + whole.fiYear}` : 'No date yet', have: n.total - n.things, need: p.fi.monthly * 12 * p.fi.multiple,
        line: whole.fiYear ? 'On the middle path' : `Not within ${p.years} years at this pace`,
        from: `${p.fi.multiple}× a year of ${inr(p.fi.monthly)}/month expenses · your whole net worth${except}`, edit: 'fi', st: 'all' }] : []),
      ...p.goals.map((g, i) => {
        const base = { name: g.name, on: g.on, need: g.amount, boost: boostOf(g), edit: `gedit:${i}`, st: `g:${i}` }
        if (!g.from.length) {
          const r = sharedRes.goals[si++]
          return { ...base, have: sharedHave, chance: r?.chance ?? null, sip: sipFor(p, sharedStart, g.amount, g.year), from: `Paid from everything not earmarked to another goal${g.spend ? ' · spent that year' : ''}` }
        }
        const keys = new Set(g.from.filter((k) => byKey.has(k))), st = startFor(keys)
        const r = projectPlan({ ...p, flow: p.flow === 'cashflow' ? 'sip' : p.flow, sip: 0, retire: null, goals: [], target: { amount: g.amount, year: g.year } }, st, 2000)
        return { ...base, have: [...keys].reduce((t, k) => t + byKey.get(k).now, 0), chance: r.target?.chance ?? null,
          sip: sipFor(p, st, g.amount, g.year), from: `Paid from ${[...keys].map((k) => esc(byKey.get(k).name)).join(', ') || 'items since removed'}` }
      }),
    ].sort((a, b) => (a.have >= a.need) - (b.have >= b.need) || (a.on || '9999').localeCompare(b.on || '9999')) // nearest first, undated then reached last
    pj.cards = cards
    const row = (attr, title, sub) => `<button class="li" ${attr}><div class="grow"><div class="t1">${title}</div><div class="t2">${sub}</div></div><span class="chev">›</span></button>`
    return `${wishesDueHtml()}${yearCard()}${freedomHtml()}${cards.length ? `<div class="gx-head"><span>${cards.length} goal${cards.length === 1 ? '' : 's'} · nearest first</span>${eyeBtn()}</div>${cards.map(goalCard).join('')}`
      : `<div class="gx-empty"><b>What are you saving for?</b>A house, a car, education. Give it an amount and a date, and see how far along you are.</div>`}
      <div class="btnrow"><button class="btn primary" data-p="goaladd">${cards.length ? '+ Add a goal' : 'Add your first goal'}</button></div>
      ${spendingHtml()}
      ${wishesHtml()}
      <div class="sec">More</div><div class="panel">
        ${row('data-push="life/calendar"', 'Money calendar', 'Bills, renewals, EMIs and FD maturities')}
        ${row('data-push="life/subs"', 'Subscriptions', 'Find what leaks: keep or cancel')}
        ${row('data-push="life/family"', 'Family file', 'Nominees, insurance and who to call')}
        ${row('data-push="games"', 'Games', 'Envelopes, a loan boss, a crash drill and more')}
        ${row('data-p="whatif"', 'What if', 'Save more or retire earlier: see the date move')}
        ${row('data-r="st:all"', 'Statement', 'All the money you\'ve put in')}
        ${p.target ? '' : row('data-p="targetadd"', 'Net worth target', 'A total to reach by a date')}
        ${p.fi ? '' : row('data-p="fi"', 'Financial independence', 'When your investments could pay your expenses')}
        ${row('data-push="projection"', 'Full projection', 'Where your net worth could go')}</div>
      <details class="gx-more"><summary>How this is worked out</summary><p>Progress is today's value against the amount in today's money. The chance and the extra SIP come from the projection (${p.mode === 'bands' ? '2,000 market paths' : 'the simple path'}) with its assumptions.</p>
        <p>A goal paid from chosen items counts only those and their monthly contributions; the rest share everything not earmarked. Guidance, not a prediction.</p></details>`
  })
}

// ---- spending and reminders: before you spend, the spend log, the daily and payday reminders ----
/** Goals still ahead (a date to come, not reached), nearest first, each with its daily pace. */
function goalPaces() {
  const p = plan(), src = goalSources(), used = new Set(p.goals.flatMap((g) => g.from)), v = shownVal(), nw = netWorth(v ? v.rows : [], portfolio().assets, todayIST(), rp.gold)
  const have = (g) => src.filter((x) => g.from.length ? g.from.includes(x.key) : !used.has(x.key)).reduce((t, x) => t + x.now, 0)
  return [...p.goals.map((g) => ({ name: g.name, on: g.on, have: have(g), need: g.amount })),
    ...(p.target ? [{ name: 'your net worth target', on: p.target.on, have: nw.total - nw.things, need: p.target.amount }] : [])]
    .map((g) => ({ ...g, pace: goalPace(g.have, g.need, g.on, todayIST()) })).filter((g) => g.pace).sort((a, b) => a.on < b.on ? -1 : 1)
}
function spendingHtml() {
  const s = portfolio().spends, today = todayIST(), w = spendWeek(s, today), by = new Map(s.map((x) => [x.d, x.amt])), t = by.get(today)
  const mon = Date.parse(today) - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7) * 864e5
  const days = [...'MTWTFSS'].map((l, i) => { const d = new Date(mon + i * 864e5).toISOString().slice(0, 10); return { l, d, amt: by.get(d) } }), top = Math.max(1, ...days.map((x) => x.amt || 0))
  const lim = portfolio().dayLimit, g = guessNow(), cover = portfolio().guess.on && g.open // guess your week: no peeking before Sunday
  return `<div class="sec">Spending<button class="pill" data-p="limit">${lim ? `limit ${inr(lim)} a day` : 'set a daily limit'}</button></div><div class="panel gx-panel"><div class="gx-top"><div><div class="gx-sub">This week</div><div class="fbig">${cover ? '?' : w.days ? inr(w.total) : '—'}</div></div>
      <div style="text-align:right;flex:none"><div class="gx-sub">Today</div><div class="b${lim && t > lim ? ' down' : ''}">${t == null ? 'Not logged' : `${inr(t)}${lim ? ` of ${inr(lim)}` : ''}`}</div></div></div>
    ${cover ? `<div class="gx-sub" style="margin-top:10px">${g.mine != null ? 'Covered until Sunday 6 pm: you\'re guessing this week' : 'Covered until Sunday 6 pm. Make your guess first'}</div><div class="btnrow" style="padding:10px 0 0"><button class="btn" data-push="games/guess">${g.mine != null ? 'Your guess' : 'Guess this week'}</button></div></div>` : `<div class="gx-days">${days.map((x) => `<div class="${x.d === today ? 'now' : ''}${x.amt == null ? ' none' : ''}"><span><i style="height:${(x.amt || 0) / top * 100}%"></i></span>${x.l}</div>`).join('')}</div>
    <div class="gx-sub" style="margin-top:10px">${w.diff != null ? spendDiffText(w.diff) : 'Log one total a day. After about two weeks, see each week against your usual one.'}</div></div>`}
    <div class="btnrow"><button class="btn" data-p="spendask">Before you spend</button><button class="btn" data-p="spendlog">${t == null ? 'Log today' : 'Edit today'}</button></div>`
}
const spendDiffText = (d) => Math.abs(d) < 1 ? 'About the same as your usual week' : `${inr(Math.abs(d))} ${d < 0 ? 'less' : 'more'} than your usual week`
function spendAskSheet() {
  $('sheet').innerHTML = `<h3>Before you spend</h3><div class="fxh">How much? (₹)</div><input class="in hin" id="spask" inputmode="decimal" placeholder="e.g. 2000">
    <div id="spout" class="gx-ask" aria-live="polite"></div><button class="pill" data-p="work">${portfolio().work ? 'Edit your pay' : 'See it in hours of your work'}</button>
    <div class="btnrow fxbtns"><button class="btn primary" data-p="wishadd:ask">Freeze 7 days</button><button class="btn" data-p="spendtook">I spent it: add to today</button></div>
    <div class="note" style="padding:6px 0 0">A day of saving is what's left of the goal divided by the days to its date.</div>`
  $('sheet').classList.add('on', 'big'); spendAskOut(); $('spask').focus()
}
function spendAskOut() {
  const amt = parseNum($('spask').value), gs = withMask('nw', goalPaces), perDay = freedomNow().perDay, hr = hourly(portfolio().work)
  $('spout').innerHTML = !gs.length && !perDay && !hr ? '<p class="mute">Add a goal with a date ahead to see what a purchase costs it.</p>' : !(amt > 0) ? '<p class="mute">Type a price to see it in days of saving.</p>'
    : gs.slice(0, 4).map((g) => { const n = amt / g.pace.perDay, d = Math.round(n)
      return `<p><b>${n < 0.95 ? 'Less than a day' : `${fmt(d, 0)} day${d === 1 ? '' : 's'}`}</b> of saving for ${esc(g.name)}</p>` }).join('') + (perDay ? `<p><b>${daysText(amt / perDay)}</b> of freedom</p>` : '') + (hr ? `<p><b>${hoursText(amt, hr)}</b> of your work</p>` : '')
}
/** Take-home pay and hours: turns a price into hours of work. Back to "Before you spend" after. */
function workSheet() {
  const pf = portfolio(), w = pf.work, pay = w?.pay || pf.split?.salary || pf.plan.income || ''
  pj.ask = $('spask')?.value || ''
  $('sheet').innerHTML = withMask('nw', () => `<h3>Your pay an hour</h3><div class="fxh">Take-home pay a month (₹)</div><input class="in hin" id="wkpay" inputmode="decimal" placeholder="${pay && hidden() ? '₹ •••• (unchanged)' : 'e.g. 60000'}" value="${hidden() ? '' : pay}">
    <div class="fxh">Hours you work a week</div><input class="in hin" id="wkhrs" inputmode="decimal" value="${w?.hours || 45}"><div class="note" id="wkout" style="padding:8px 0 0" aria-live="polite"></div>
    <div class="btnrow fxbtns">${w ? '<button class="btn" data-p="workdel">Remove</button>' : '<button class="btn" data-p="workback">Back</button>'}<button class="btn primary" data-p="worksave">Save</button></div>`)
  $('sheet').classList.add('on', 'big'); workOut()
}
function readWork() {
  const pf = portfolio(), raw = $('wkpay').value.trim(), pay = raw === '' && pf.hideNw ? pf.work?.pay || pf.split?.salary || pf.plan.income : parseNum(raw), hours = parseNum($('wkhrs').value)
  return pay > 0 && hours >= 1 && hours <= 120 ? { pay, hours } : null
}
function workOut() { const w = readWork(); $('wkout').textContent = !w ? 'Add travel time for a truer number.' : withMask('nw', () => `${inr(hourly(w))} an hour. Add travel time for a truer number.`) }
function askAgain() { spendAskSheet(); $('spask').value = pj.ask || ''; spendAskOut() }
function spendLogSheet() {
  const s = portfolio().spends, t = s.find((x) => x.d === todayIST())
  $('sheet').innerHTML = withMask('nw', () => `<h3>Spending</h3><div class="fxh">Total for the day (₹) <span class="mute">· 0 for a no-spend day</span></div><input class="in hin" id="slamt" inputmode="decimal" value="${t && !hidden() ? t.amt : ''}">
    <div class="fxh">Day</div><input class="in hin" id="sld" type="date" max="${todayIST()}" value="${todayIST()}">
    ${s.length ? `<div class="fxh">Last days logged</div><div class="panel">${s.slice(-7).reverse().map((x) => `<div class="li"><div class="grow"><div class="t1">${inr(x.amt)}</div><div class="t2">${dayText(x.d)}</div></div><button class="pill" data-p="spenddel:${x.d}">remove</button></div>`).join('')}</div>` : ''}
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Close</button><button class="btn primary" data-p="spendsave">Save</button></div>`)
  $('sheet').classList.add('on', 'big')
}
// ---- freedom days: how long you could live without a salary (lib.js freedom) ----
const freedomNow = () => freedom(hd.val?.rows || [], portfolio(), todayIST(), rp.gold)
const freedomWait = () => portfolio().holdings.length > 0 && !hd.val
const daysText = (n) => { const d = Math.round(n); return n < 0.95 ? 'Less than a day' : `${fmt(d, 0)} day${d === 1 ? '' : 's'}` }
function longText(days) {
  const m = Math.floor(days / 30.4), y = Math.floor(m / 12)
  return y ? `about ${y} year${y === 1 ? '' : 's'}${m % 12 ? ` ${monthsText(m % 12)}` : ''}` : m >= 2 ? `about ${monthsText(m)}` : `${fmt(days, 0)} day${days === 1 ? '' : 's'}`
}
function freedomHtml() {
  const f = freedomNow(), wait = freedomWait(), n = f.days == null ? '' : wait ? '…' : hidden() ? '••••' : fmt(f.days, 0)
  return `<button class="panel gx-card" data-p="freedom"><div class="gx-sub" style="margin:0">Freedom days</div>${f.days == null
    ? '<div class="gx-name" style="margin-top:4px">How long could you live without a salary?</div><div class="gx-sub">Tap to set what you spend a day</div>'
    : `<div class="fd-n">${n}<small>${f.days === 1 ? 'day' : 'days'}</small></div><div class="gx-sub">${wait ? 'Getting prices…' : hidden() ? 'You can live this long without a salary' : `You can live ${longText(f.days)} without a salary`}</div>`}</button>`
}
function freedomSheet() {
  $('sheet').innerHTML = withMask('nw', () => {
    const f = freedomNow(), wait = freedomWait(), pd = portfolio().perDay, auto = f.from === 'plan' ? 'from the monthly expenses in your plan' : f.from === 'log' ? 'the average of the days you logged' : ''
    return `<h3>Freedom days</h3><div class="mute">Money you can use ÷ what you spend a day. Saving adds days; spending removes them.</div>
      <div class="kv gx-box">${kvHtml([['Holdings', wait ? '…' : inr(f.holdings)], ['Bank, cash & liquid', inr(f.items)], ['Card dues', inr(f.cards)], ['Spent since', inr(f.spent)], ['You can use', wait ? '…' : inr(f.money)], ['You spend a day', f.perDay ? inr(f.perDay) : '—']])}</div>
      <div class="fxh">What you spend a day (₹)${auto ? ` <span class="mute">· empty: ${auto}</span>` : ''}</div><input class="in hin" id="fdday" inputmode="decimal" placeholder="${pd && hidden() ? '₹ •••• (unchanged)' : f.perDay && !pd && !hidden() ? fmt(f.perDay, 0) : 'e.g. 1500'}" value="${pd && !hidden() ? pd : ''}">
      <div class="note" style="padding:8px 0 0">${f.perDay && !hidden() ? `₹1,000 more saved is ${fmt(1000 / f.perDay, 1)} days. ` : ''}Include rent and bills. Counts ${[portfolio().holdings.length ? 'your holdings' : '', ...f.names.map(esc)].filter(Boolean).join(', ') || 'nothing yet: add your bank balance on Net worth'}; on Net worth, mark an item as liquid to count it.
        ${f.spent > 0 ? ` Spending logged from ${dayText(f.since)} is taken off your bank balance; updating the balance starts that again.` : ''} No growth or inflation.</div>
      <div class="btnrow fxbtns"><button class="btn" data-h="close">Close</button><button class="btn primary" data-p="fdsave">Save</button></div>`
  })
  $('sheet').classList.add('on', 'big'); $('sheet').scrollTop = 0
}
// ---- the wish freezer: 7 days between wanting and buying ----
const wishLeft = (x) => Math.max(0, Math.round((Date.parse(x.until) - Date.parse(todayIST())) / 864e5))
const wishCost = (x) => { const pd = freedomNow().perDay; return pd && !hidden() ? ` · ${daysText(x.amt / pd).toLowerCase()} of freedom` : '' }
/** The frozen ones whose days are up, at the top of Goals: still want it? */
function wishesDueHtml() {
  return portfolio().wishes.filter((x) => !x.done && !wishLeft(x)).map((x) => `<div class="panel gx-panel"><div class="gx-sub" style="margin:0">7 days are up. Still want it?</div><div class="gx-name" style="margin-top:4px">${esc(x.name)}</div>
    <div class="gx-sub">${inr(x.amt)}${wishCost(x)}</div><div class="btnrow" style="padding:12px 0 0"><button class="btn primary" data-p="wishskip:${esc(x.id)}">Skip</button><button class="btn" data-p="wishbuy:${esc(x.id)}">Buy</button></div></div>`).join('')
}
function wishesHtml() {
  const all = portfolio().wishes, ice = all.filter((x) => !x.done && wishLeft(x)).sort((a, b) => a.until < b.until ? -1 : 1), skips = all.filter((x) => x.done === 'skip'), saved = skips.reduce((t, x) => t + x.amt, 0)
  return `<div class="sec">Wish freezer<button class="pill" data-p="wishadd">+ freeze a wish</button></div><div class="panel">${all.some((x) => x.done) ? `<button class="li" data-p="wishlog"><div class="grow"><div class="t1">${inr(saved)} skipped so far</div>
      <div class="t2">${skips.length} thing${skips.length === 1 ? '' : 's'} you didn't buy${saved ? wishCost({ amt: saved }) : ''}</div></div><span class="chev">›</span></button>` : ''}
    ${ice.map((x) => `<button class="li" data-p="wishopen:${esc(x.id)}"><div class="grow"><div class="t1">${esc(x.name)}</div><div class="t2">Frozen · ${daysText(wishLeft(x))} left</div></div><div class="r b">${inr(x.amt)}</div></button>`).join('')}
    ${all.length ? '' : '<div class="state" style="padding:14px">Want something? Freeze it for 7 days, then decide to buy or skip it.</div>'}</div>`
}
function wishAddSheet(amt) {
  $('sheet').innerHTML = `<h3>Freeze a wish</h3><div class="fxh">What do you want?</div><input class="in hin" id="wname" maxlength="40" placeholder="e.g. Watch">
    <div class="fxh">Price (₹)</div><input class="in hin" id="wamt" inputmode="decimal" placeholder="e.g. 30000" value="${esc(amt || '')}">
    <div class="note" style="padding:8px 0 0">In 7 days Stoklore asks if you still want it.</div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button><button class="btn primary" data-p="wishsave">Freeze 7 days</button></div>`
  $('sheet').classList.add('on', 'big'); $('wname').focus()
}
function wishOpenSheet(x) {
  $('sheet').innerHTML = withMask('nw', () => `<h3>${esc(x.name)}</h3><div class="mute">${inr(x.amt)}${wishCost(x)} · ${daysText(wishLeft(x))} left</div>
    <div class="gx-lines"><div>Changed your mind already? You can answer now, or let it wait.</div></div>
    <div class="btnrow fxbtns"><button class="btn" data-p="wishdel:${esc(x.id)}">Delete</button><button class="btn" data-p="wishbuy:${esc(x.id)}">Buy</button><button class="btn primary" data-p="wishskip:${esc(x.id)}">Skip</button></div>`)
  $('sheet').classList.add('on', 'big')
}
function wishBuySheet(x) {
  $('sheet').innerHTML = withMask('nw', () => `<h3>Buy ${esc(x.name)}</h3><div class="gx-lines"><div>Add ${inr(x.amt)} to today's spending?</div></div>
    <div class="btnrow fxbtns"><button class="btn" data-p="wishbought:${esc(x.id)}">No</button><button class="btn primary" data-p="wishspent:${esc(x.id)}">Yes, add it</button></div>`)
  $('sheet').classList.add('on', 'big')
}
function wishLogSheet() {
  $('sheet').innerHTML = withMask('nw', () => `<h3>Wishes you answered</h3><div class="panel" style="margin:8px 0">${portfolio().wishes.filter((x) => x.done).reverse().map((x) => `<div class="li"><div class="grow"><div class="t1">${esc(x.name)}</div>
      <div class="t2">${x.done === 'skip' ? 'Skipped' : 'Bought'}${x.on ? ` ${dayText(x.on)}` : ''} · ${inr(x.amt)}</div></div><button class="pill" data-p="wishundo:${esc(x.id)}">undo</button><button class="pill" data-p="wishdel:${esc(x.id)}">delete</button></div>`).join('')}</div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Close</button></div>`)
  $('sheet').classList.add('on', 'big')
}
const setWish = (id, patch, more) => { const pf = portfolio(); return savePortfolio({ ...pf, ...more, wishes: pf.wishes.map((x) => x.id === id ? { ...x, ...patch } : x) }) }
// ---- what if: sliders for saving more and retiring, and when the goal comes ----
/** Goals the sliders can move, by their card's edit key. */
function whatIfGoals() {
  const p = plan()
  return [...p.goals.map((g, i) => ({ key: `gedit:${i}`, name: g.name, amount: g.amount, on: g.on, from: g.from })),
    ...(p.target ? [{ key: 'targetadd', name: 'Net worth target', amount: p.target.amount, on: p.target.on, whole: 'nw', from: [] }] : []),
    ...(p.fi ? [{ key: 'fi', name: 'Financial independence', amount: p.fi.monthly * 12 * p.fi.multiple, whole: 'spend', from: [] }] : [])]
}
const monthOf = (n) => { const [y, m] = todayIST().split('-').map(Number); return new Date(y, m - 1 + n, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) }
/** { base, now: months to the goal (null = not in 50 years), empty: the month retirement money runs out, if it's drawn } */
function whatIf(g, extra, retireIn) {
  const pf = portfolio(), p = pf.plan, { pots, loans, own } = goalPots(pf, g), draw = p.retire?.monthly || (freedomNow().perDay || 0) * 365 / 12
  const more = (xs) => xs.map((x) => x.cls === 'equity' ? { ...x, add: x.add + extra } : x)
  const run = (xs, yrs) => goalMonth(xs, g.amount, p.inflation, { step: p.stepUp, loans, retire: yrs ? { month: yrs * 12, monthly: own ? 0 : draw } : null })
  return { base: run(pots, p.retire?.year).month, now: run(more(pots), retireIn).month, draw,
    empty: retireIn && draw ? goalMonth(more(goalPots(pf, { whole: 'spend', from: [] }).pots), Infinity, p.inflation, { step: p.stepUp, retire: { month: retireIn * 12, monthly: draw } }).empty : null }
}
function whatIfSheet(key) {
  const gs = whatIfGoals(), p = plan(), g = gs.find((x) => x.key === key) || gs.find((x) => x.key === pj.wi?.key) || gs[0]
  if (!g) { $('sheet').innerHTML = `<h3>What if</h3><div class="gx-lines"><div>Add a goal first, then see what saving more does to its date.</div></div><div class="btnrow fxbtns"><button class="btn" data-h="close">Close</button><button class="btn primary" data-p="goaladd">Add a goal</button></div>`; return $('sheet').classList.add('on', 'big') }
  const monthly = goalPots(portfolio(), g).pots.reduce((t, x) => t + x.add + x.flat, 0), max = [20000, 50000, 100000, 200000, 500000].find((x) => x >= monthly * 1.5) || 1e6, never = Math.max(40, p.retire?.year || 0) + 1
  pj.wi = { key: g.key, never, extra: Math.min(max, (sheetOn() && pj.wi?.extra) || 0), ret: Math.min(never, (sheetOn() && pj.wi?.ret) || p.retire?.year || never) }
  $('sheet').innerHTML = `<h3>What if</h3>${gs.length > 1 ? `<div class="fchips">${gs.map((x) => `<button data-p="whatif:${x.key}" class="${x === g ? 'on' : ''}" aria-pressed="${x === g}">${esc(x.name)}</button>`).join('')}</div>` : ''}
    <div id="wiout" class="gx-ask wi-out" aria-live="polite"></div>
    <label class="wi-l" for="wiextra">Save more a month<b id="wiextrat"></b></label><input class="wi" type="range" id="wiextra" min="0" max="${max}" step="${max / 100}" value="${pj.wi.extra}">
    <label class="wi-l" for="wiret">Retire in<b id="wirett"></b></label><input class="wi" type="range" id="wiret" min="1" max="${never}" step="1" value="${pj.wi.ret}">
    <div class="note" style="padding:8px 0 0">Nothing is saved. An estimate at your plan's returns (${p.returns.equity[0]}% on the extra), inflation and yearly rise, without market swings. Retiring stops your saving${g.from.length ? '' : ' and starts your spending from savings'}.</div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Close</button></div>`
  $('sheet').classList.add('on', 'big'); whatIfOut()
}
function whatIfOut() {
  const g = whatIfGoals().find((x) => x.key === pj.wi.key), yrs = pj.wi.ret >= pj.wi.never ? null : pj.wi.ret, extra = `₹${fmt(pj.wi.extra, 0)}`, when = yrs ? `${fmtY(yrs)} (${yrs} yr${yrs === 1 ? '' : 's'})` : 'No date'
  $('wiextrat').textContent = `+${extra}`; $('wirett').textContent = when
  $('wiextra').setAttribute('aria-valuetext', extra); $('wiret').setAttribute('aria-valuetext', when)
  if (freedomWait()) { $('wiout').innerHTML = '<p class="mute">Getting prices…</p>'; return }
  const r = whatIf(g, pj.wi.extra, yrs), d = r.base != null && r.now != null ? r.base - r.now : null, span = (n) => n < 24 ? monthsText(n) : `${Math.floor(n / 12)} years${n % 12 ? ` ${monthsText(n % 12)}` : ''}`
  const line = r.now === 0 ? 'You have enough already' : r.now == null && r.base == null ? 'Try saving more' : r.now == null ? `It was ${monthOf(r.base)}` : d == null ? 'Without this: not in 50 years'
    : d === 0 ? (g.on ? `Your date: ${dayText(g.on)}` : 'At today\'s pace') : `${span(Math.abs(d))} ${d > 0 ? 'sooner' : 'later'} than ${monthOf(r.base)}`
  $('wiout').innerHTML = `<p><b>${r.now === 0 ? 'Reached' : r.now == null ? 'Not in 50 years' : monthOf(r.now)}</b><span class="${d > 0 || (d == null && r.now != null) ? 'up' : d < 0 || (r.now == null && r.base != null) ? 'down' : 'mute'}">${line}</span></p>
    <p>${!yrs ? '' : !r.draw ? 'Set what you spend a day (Freedom days) to see how long your money lasts' : r.empty == null ? 'Retired, your money lasts 50 years or more' : `Retired, your money runs out around ${monthOf(r.empty)}`}</p>`
}
/** One total per day: a new one replaces that day's. */
function setSpend(d, amt) {
  const pf = portfolio()
  return savePortfolio({ ...pf, spends: [...pf.spends.filter((x) => x.d !== d), ...(amt == null ? [] : [{ d, amt }])] })
}
/** Settings → Notifications: the two reminders you set up yourself (outside the check-ins' daily / weekly limit). */
function goalRemindersHtml() {
  const { daily, payday, evening, dayLimit } = portfolio()
  return `<div class="fxh setpad">Goal reminders</div><div class="panel">
    <div class="li"><div class="grow"><div class="t1">Daily goal reminder</div><div class="t2" style="white-space:normal">What to save today for your nearest goal, once a day at about this time</div></div>
      ${daily.on ? `<input class="in" type="time" id="dailyat" aria-label="Reminder time" max="23:30" value="${daily.at}" style="flex:none;width:104px">` : ''}<button class="pill" data-p="daily">${daily.on ? 'on' : 'off'}</button></div>
    <div class="li"><div class="grow"><div class="t1">Payday reminder</div><div class="t2" style="white-space:normal">${payday ? `Day ${payday.day}: move ${withMask('nw', () => inr(payday.amt))} to ${esc(payday.goal || 'your savings')} first` : 'On salary day: move money to a goal before spending'}</div></div>
      <button class="pill" data-p="payday">${payday ? 'edit' : 'set up'}</button></div></div>
    <div class="fxh setpad" id="set-spend">Spending</div><div class="panel">
    <div class="li"><div class="grow"><div class="t1">Evening question</div><div class="t2" style="white-space:normal">“How much did you spend today?” Type the answer in the notification itself</div></div>
      ${evening.on ? `<input class="in" type="time" id="eveningat" aria-label="Question time" max="23:30" value="${evening.at}" style="flex:none;width:104px">` : ''}<button class="pill" data-p="evening">${evening.on ? 'on' : 'off'}</button></div>
    <div class="li"><div class="grow"><div class="t1">Daily limit</div><div class="t2" style="white-space:normal">${dayLimit ? `${withMask('nw', () => inr(dayLimit))} a day. The Quick spend widget turns red past it` : 'The Quick spend widget turns red past it'}</div></div>
      <button class="pill" data-p="limit">${dayLimit ? 'edit' : 'set'}</button></div>
    <div class="li"><div class="grow"><div class="t1">Pull-down tile</div><div class="t2" style="white-space:normal">Swipe down in any app, tap Stoklore and type a price: see it in days of saving before you pay</div></div>
      <button class="pill" data-p="tile">add</button></div></div>`
}
function limitSheet() {
  const lim = portfolio().dayLimit
  $('sheet').innerHTML = `<h3>Daily spending limit</h3><div class="fxh">At most this much a day (₹)</div><input class="in hin" id="dlim" inputmode="decimal" placeholder="e.g. 800" value="${lim && !withMask('nw', hidden) ? lim : ''}">
    <div class="note" style="padding:6px 0 0">Only a guide: nothing is blocked.</div>
    <div class="btnrow fxbtns">${lim ? '<button class="btn" data-p="limdel">Remove limit</button>' : '<button class="btn" data-h="close">Cancel</button>'}<button class="btn primary" data-p="limsave">Save</button></div>`
  $('sheet').classList.add('on', 'big')
}
function paydaySheet() {
  const pd = portfolio().payday, g = withMask('nw', goalPaces).find((x) => plan().goals.some((y) => y.name === x.name))
  pj.payGoal = pd ? pd.goal : plan().goals.length ? g?.name || plan().goals[0].name : null
  $('sheet').innerHTML = `<h3>Payday reminder</h3><div class="fxh">Salary day of the month</div><input class="in hin" id="pdday" inputmode="numeric" value="${pd?.day ?? 1}">
    <div class="fxh">Move this much first (₹)</div><input class="in hin" id="pdamt" inputmode="decimal" placeholder="e.g. 15000" value="${pd?.amt ?? ''}">
    <div class="fxh">To</div><div class="fchips">${[...plan().goals.map((x) => x.name), ''].map((n) => `<button data-p="pdgoal:${esc(n)}" class="${(pj.payGoal || '') === n ? 'on' : ''}">${esc(n || 'Savings')}</button>`).join('')}</div>
    <div class="note" style="padding:6px 0 0">Only a reminder: Stoklore can't move money.</div>
    <div class="btnrow fxbtns">${pd ? '<button class="btn" data-p="pddel">Turn off</button>' : '<button class="btn" data-h="close">Cancel</button>'}<button class="btn primary" data-p="pdsave">Save</button></div>`
  $('sheet').classList.add('on', 'big')
}
const askNotify = () => { if (window.Native && Native.notifyState() !== 'on') Native.requestNotify() }
document.addEventListener('input', (e) => { if (e.target.id === 'spask') spendAskOut()
  if (pj.wi && (e.target.id === 'wiextra' || e.target.id === 'wiret')) { pj.wi[e.target.id === 'wiextra' ? 'extra' : 'ret'] = +e.target.value; whatIfOut() } })
document.addEventListener('change', (e) => {
  const k = { dailyat: 'daily', eveningat: 'evening' }[e.target.id]
  if (!k || !e.target.value) return
  const pf = portfolio(); savePortfolio({ ...pf, [k]: { ...pf[k], at: e.target.value.slice(0, 5) } })
})

// ---- editing the plan ----
function setPlan(patch) {
  const pf = portfolio()
  savePortfolio({ ...pf, plan: { ...pf.plan, ...patch } })
  if (current.name === 'projection') renderProjection(); else if (current.name === 'holdings') renderHoldings()
}
function goalSheet(kind, idx) {
  const target = kind === 'target', p = plan(), g = target ? p.target : idx != null ? p.goals[idx] : null
  pj.edit = target ? null : idx ?? null
  pj.from = new Set(g?.from || [])
  const taken = new Map(p.goals.flatMap((x, i) => i === idx ? [] : x.from.map((k) => [k, x.name])))
  $('sheet').innerHTML = `<h3>${target ? 'Net worth target' : g ? 'Edit goal' : 'A goal'}</h3>
    ${target ? '' : `<div class="fxh">What for</div><input class="in hin" id="pgname" maxlength="40" placeholder="e.g. House, Child's education, Car" value="${esc(g?.name || '')}">`}
    <div class="fxh">Amount in today's money (₹)</div><input class="in hin" id="pgamt" inputmode="decimal" placeholder="${target ? 'e.g. 10000000' : 'e.g. 3000000'}" value="${g?.amount ?? ''}">
    <div class="fxh">By <span class="mute">· a soft deadline: the card warns as it nears, nothing stops</span></div><input class="in hin" id="pgdate" type="date" min="${todayIST()}" value="${g?.on ?? `${new Date().getFullYear() + Math.min(10, p.years)}-12-31`}">
    ${target ? '' : `<div class="fxh">Paid from <span class="mute">· none picked = everything not earmarked</span></div>
      <div class="fchips">${goalSources().map((x) => taken.has(x.key) ? `<button disabled title="${esc(taken.get(x.key))}">${esc(x.name)} → ${esc(taken.get(x.key))}</button>`
        : `<button data-p="gfrom:${esc(x.key)}" class="${pj.from.has(x.key) ? 'on' : ''}">${esc(x.name)} <span class="mute">${inr(x.now)}</span></button>`).join('')}</div>`}
    ${target ? '<div class="note" style="padding:6px 0 0">A checkpoint: is your net worth there by then? It is not spent. The page also shows the SIP that would get you there.</div>'
      : `<div class="fxh">Then</div><div class="seg full"><button data-p="gspend:1" class="${g && !g.spend ? '' : 'on'}" id="gs1">Spend it (a purchase)</button><button data-p="gspend:0" class="${g && !g.spend ? 'on' : ''}" id="gs0">Just reach it</button></div>
      <div class="note" style="padding:6px 0 0">A purchase is taken from your investments that year (never from property), so later years shrink; the chance shows how often there was enough.</div>`}
    <div class="btnrow fxbtns">${g ? `<button class="btn" data-p="${target ? 'targetdel' : `goaldel:${idx}`}" style="color:var(--down)">Remove</button>` : '<button class="btn" data-h="close">Cancel</button>'}<button class="btn primary" data-p="${target ? 'targetsave' : 'goalsave'}">Save</button></div>`
  $('sheet').classList.add('on', 'big')
}
function readGoal() {
  const amount = parseNum($('pgamt').value), on = $('pgdate').value
  if (!(amount > 0)) { toast('Type the amount'); return null }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || on <= todayIST()) { toast('Pick a date after today'); return null }
  const year = Math.max(1, Math.round((Date.parse(on) - Date.parse(todayIST())) / (365.25 * 864e5)))
  if (year > 50) { toast('Pick a date within 50 years'); return null }
  if (year > plan().years) toast(`Beyond the ${plan().years} years shown - raise "Years ahead" to see it`)
  return { amount, on, year, by: +on.slice(0, 4) }
}
function fiSheet() {
  const f = plan().fi || { monthly: null, multiple: 30 }
  $('sheet').innerHTML = `<h3>Financial independence</h3><div class="mute" style="font-size:11px">When your investments (not your home) could pay your expenses for good. 25× a year's spending is the classic 4% rule; 30–33× is safer for Indian inflation and long retirements.</div>
    <div class="fxh">Monthly expenses today (₹)</div><input class="in hin" id="pfim" inputmode="decimal" value="${f.monthly ?? ''}">
    <div class="fxh">Times a year's expenses</div><div class="seg full">${[25, 30, 33].map((m) => `<button data-p="fimult:${m}" class="${f.multiple === m ? 'on' : ''}">${m}×</button>`).join('')}</div>
    <div class="btnrow fxbtns">${plan().fi ? '<button class="btn" data-p="fidel">Remove</button>' : '<button class="btn" data-h="close">Cancel</button>'}<button class="btn primary" data-p="fisave">Save</button></div>`
  pj.fiMult = f.multiple
  $('sheet').classList.add('on', 'big')
}
function retireSheet() {
  const r = plan().retire || { year: 20, monthly: null }
  $('sheet').innerHTML = `<h3>Retirement</h3><div class="mute" style="font-size:11px">From that year contributions stop and the monthly amount is drawn from your investments, PPF / EPF and FDs (not property), rising with inflation.</div>
    <div class="fxh">Retire in the year</div><input class="in hin" id="prty" inputmode="numeric" value="${new Date().getFullYear() + r.year}">
    <div class="fxh">Monthly spending then, in today's money (₹)</div><input class="in hin" id="prtm" inputmode="decimal" value="${r.monthly ?? ''}">
    <div class="note" style="padding:6px 0 0">Raise "Years ahead" past your retirement to see how long it lasts.</div>
    <div class="btnrow fxbtns">${plan().retire ? '<button class="btn" data-p="retdel">Remove</button>' : '<button class="btn" data-h="close">Cancel</button>'}<button class="btn primary" data-p="retsave">Save</button></div>`
  $('sheet').classList.add('on', 'big')
}

function projTap(el) {
  const [k, v] = el.dataset.p.split(/:(.*)/s)
  const p = plan()
  switch (k) {
    case 'mode': return setPlan({ mode: v })
    case 'crash': return setPlan({ crash: v })
    case 'crashYear': return setPlan({ crashYear: +v })
    case 'real': return setPlan({ real: v === '1' })
    case 'flow': return setPlan({ flow: v })
    case 'freedEmi': return setPlan({ freedEmi: v === '1' })
    case 'defaults': return setPlan({ returns: cleanPlan({}).returns, inflation: 6 })
    case 'goaladd': return goalSheet('goal')
    case 'gopen': return goalOpenSheet(+v)
    case 'gedit': return goalSheet('goal', +v)
    case 'gfrom': if (pj.from.has(v)) pj.from.delete(v); else pj.from.add(v); return el.classList.toggle('on', pj.from.has(v))
    case 'targetadd': return goalSheet('target')
    case 'gspend': for (const b of [$('gs1'), $('gs0')]) b?.classList.toggle('on', b.id === `gs${v}`); return
    case 'goalsave': {
      const name = ($('pgname').value || '').trim(), g = readGoal()
      if (!name) return toast('Name the goal')
      if (!g) return
      const goal = { name, ...g, spend: !!$('gs1')?.classList.contains('on') || !$('gs0'), from: [...pj.from] }
      const was = pj.edit != null ? p.goals[pj.edit]?.name : null, pf = portfolio()
      if (was && was !== name && pf.payday?.goal === was) pf.payday = { ...pf.payday, goal: name } // a renamed goal keeps its payday reminder
      closeSheet(); return setPlan({ goals: pj.edit != null ? p.goals.map((x, i) => i === pj.edit ? goal : x) : [...p.goals, goal] })
    }
    case 'targetsave': { const g = readGoal(); if (!g) return; closeSheet(); return setPlan({ target: g }) }
    case 'goaldel': closeSheet(); return setPlan({ goals: p.goals.filter((_, i) => i !== +v) })
    case 'targetdel': closeSheet(); return setPlan({ target: null })
    case 'fi': return fiSheet()
    case 'fimult': pj.fiMult = +v; for (const b of el.parentNode.children) b.classList.toggle('on', b === el); return
    case 'fisave': { const m = parseNum($('pfim').value); if (!(m > 0)) return toast('Type your monthly expenses'); closeSheet(); return setPlan({ fi: { monthly: m, multiple: pj.fiMult || 30 } }) }
    case 'fidel': closeSheet(); return setPlan({ fi: null })
    case 'retire': return retireSheet()
    case 'retsave': {
      const year = Math.round(parseNum($('prty').value)) - new Date().getFullYear(), m = parseNum($('prtm').value)
      if (!(year >= 1 && year <= 49)) return toast('Pick a year after this one')
      if (!(m > 0)) return toast('Type the monthly spending')
      closeSheet(); return setPlan({ retire: { year, monthly: m }, years: Math.max(p.years, Math.min(50, year + 25)) })
    }
    case 'retdel': closeSheet(); return setPlan({ retire: null })
    case 'freedom': return freedomSheet()
    case 'work': return workSheet()
    case 'workback': return askAgain()
    case 'workdel': return savePortfolio({ ...portfolio(), work: null }) && askAgain()
    case 'worksave': { const w = readWork(); if (!w) return toast('Type your pay, and 1 to 120 hours'); return savePortfolio({ ...portfolio(), work: w }) && askAgain() }
    case 'fdsave': {
      const raw = $('fdday').value.trim(), pf = portfolio(), amt = parseNum(raw)
      if (raw !== '' && !(amt > 0)) return toast('Type what you spend a day')
      const perDay = raw === '' ? (pf.perDay && pf.hideNw ? pf.perDay : null) : amt // hidden: an empty box is the one it has
      if (!perDay && !freedom([], { ...pf, perDay: null }, todayIST(), null).perDay) return toast('Type what you spend a day')
      if (savePortfolio({ ...pf, perDay })) { closeSheet(); reHold() }
      return
    }
    case 'whatif': return whatIfSheet(v)
    case 'wishadd': return wishAddSheet(v === 'ask' ? $('spask')?.value.trim() : '')
    case 'wishsave': {
      const name = $('wname').value.trim(), amt = parseNum($('wamt').value), pf = portfolio()
      if (!name) return toast('Type what you want')
      if (!(amt > 0)) return toast('Type the price')
      const until = new Date(Date.parse(todayIST()) + 7 * 864e5).toISOString().slice(0, 10)
      if (savePortfolio({ ...pf, wishes: [...pf.wishes, { id: `w${Date.now().toString(36)}`, name, amt, until, done: null, on: null }] })) { closeSheet(); toast(`${name} is frozen for 7 days`); askNotify(); reHold() }
      return
    }
    case 'wishopen': case 'wishbuy': { const x = portfolio().wishes.find((y) => y.id === v); return x && (k === 'wishopen' ? wishOpenSheet(x) : wishBuySheet(x)) }
    case 'wishskip': if (setWish(v, { done: 'skip', on: todayIST() })) { closeSheet(); toast('Skipped'); reHold() } return
    case 'wishbought': if (setWish(v, { done: 'buy', on: todayIST() })) { closeSheet(); reHold() } return
    case 'wishspent': {
      const pf = portfolio(), d = todayIST(), x = pf.wishes.find((y) => y.id === v)
      if (x && setWish(v, { done: 'buy', on: d }, { spends: [...pf.spends.filter((y) => y.d !== d), { d, amt: (pf.spends.find((y) => y.d === d)?.amt || 0) + x.amt }] })) { closeSheet(); toast('Added to today'); reHold() }
      return
    }
    case 'wishundo': if (setWish(v, { done: null, on: null })) { closeSheet(); reHold() } return
    case 'wishlog': return wishLogSheet()
    case 'wishdel': { const pf = portfolio(); if (savePortfolio({ ...pf, wishes: pf.wishes.filter((x) => x.id !== v) })) { closeSheet(); reHold() } return }
    case 'spendask': return spendAskSheet()
    case 'spendtook': {
      const amt = parseNum($('spask').value)
      if (!(amt > 0)) return toast('Type the amount')
      if (setSpend(todayIST(), (portfolio().spends.find((x) => x.d === todayIST())?.amt || 0) + amt)) { closeSheet(); toast('Added to today'); reHold() }
      return
    }
    case 'spendlog': return spendLogSheet()
    case 'spendsave': {
      const raw = $('slamt').value.trim(), amt = parseNum(raw), d = $('sld').value
      if (raw === '' || !(amt >= 0)) return toast('Type the day\'s total')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > todayIST()) return toast('Pick today or an earlier day')
      if (setSpend(d, amt)) { closeSheet(); toast('Saved'); reHold() }
      return
    }
    case 'spenddel': setSpend(v, null); spendLogSheet(); return reHold()
    case 'limit': return limitSheet()
    case 'limsave': {
      const amt = parseNum($('dlim').value)
      if (!(amt > 0)) return toast('Type the limit')
      if (savePortfolio({ ...portfolio(), dayLimit: amt })) { closeSheet(); reHold() }
      return
    }
    case 'limdel': savePortfolio({ ...portfolio(), dayLimit: null }); closeSheet(); return reHold()
    case 'tile': return window.Native?.addTile?.() ? undefined : toast('Swipe down twice, tap the pencil, and drag Stoklore in')
    case 'daily': case 'evening': { const pf = portfolio(), on = !pf[k].on; savePortfolio({ ...pf, [k]: { ...pf[k], on } }); if (on) askNotify(); return reHold() }
    case 'payday': return paydaySheet()
    case 'pdgoal': pj.payGoal = v || null; for (const b of el.parentNode.children) b.classList.toggle('on', b === el); return
    case 'pdsave': {
      const day = parseNum($('pdday').value), amt = parseNum($('pdamt').value)
      if (!Number.isInteger(day) || day < 1 || day > 31) return toast('Type a day from 1 to 31')
      if (!(amt > 0)) return toast('Type the amount')
      if (savePortfolio({ ...portfolio(), payday: { day, amt, goal: pj.payGoal } })) { closeSheet(); askNotify(); reHold() }
      return
    }
    case 'pddel': savePortfolio({ ...portfolio(), payday: null }); closeSheet(); return reHold()
  }
}
// numbers save as you type (redrawn after a short pause, so typing isn't interrupted)
document.addEventListener('input', (e) => {
  const f = e.target.dataset?.pf
  if (!f || current.name !== 'projection') return
  clearTimeout(pj.timer)
  pj.timer = setTimeout(() => {
    const val = parseNum(e.target.value), p = plan()
    if (!Number.isFinite(val)) return
    const patch = f.startsWith('ret:') ? (() => { const [, c, i] = f.split(':'); const r = { ...p.returns, [c]: [...p.returns[c]] }; r[c][+i] = val; return { returns: r } })() : { [f]: val }
    const pf = portfolio(), focus = f, pos = e.target.selectionStart
    savePortfolio({ ...pf, plan: { ...pf.plan, ...patch } })
    renderProjection()
    const again = document.querySelector(`[data-pf="${focus}"]`)
    if (again) { again.focus(); try { again.setSelectionRange(pos, pos) } catch {} }
  }, 600)
})
