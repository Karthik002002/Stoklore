// Money check-up (#/money): the health score, and its tools - insurance check (/cover), lent and borrowed (/lent), portfolio
// X-ray (/xray), tax planner (/tax), big decisions (/decide). The sums are lib.js (tested in check.mjs). Saved in
// portfolio.json: me, lent, itr, fees. Loaded before app.js, functions only. Taps are data-mn="what:arg".

const mn = { at: '', form: null, dec: 'prepay', v: {}, x: null, loading: false }
const MONEY = { '': 'Money check-up', cover: 'Insurance check', lent: 'Lent and borrowed', xray: 'Portfolio X-ray', tax: 'Tax planner', decide: 'Big decisions' }

function moneyScreen(arg) {
  mn.at = arg in MONEY ? arg : ''
  setTop({ title: MONEY[mn.at], small: mn.at === 'xray' ? '' : 'On this phone only', back: true })
  current.refresh = () => {}
  renderMoney(); endIntro()
  const tok = nav
  if (mn.at !== 'lent' && mn.at !== 'decide' && portfolio().holdings.length && !hd.val) priceHoldings().catch(() => {}).then(() => { if (tok === nav) { renderMoney(); if (mn.at === 'xray') loadXray() } })
  else if (mn.at === 'xray') loadXray()
}
function renderMoney() {
  if (current.name !== 'money') return
  const top = window.scrollY
  view.innerHTML = withMask(mn.at === 'xray' ? 'pf' : 'nw', () => ({ '': healthHtml, cover: coverHtml, lent: lentHtml, xray: xrayHtml, tax: taxPlanHtml, decide: decideHtml })[mn.at]())
  window.scrollTo(0, top)
}
const moneySave = (patch, msg) => { if (!savePortfolio({ ...portfolio(), ...patch })) return false; closeSheet(); if (msg) toast(msg); renderMoney(); return true }
const factsNow = () => moneyFacts(portfolio(), hd.val?.rows || [], todayIST(), rp.gold)
const mnRow = (attr, t, s, right = '') => `<button class="li" ${attr}><div class="grow"><div class="t1">${t}</div><div class="t2" style="white-space:normal">${s}</div></div>${right}<span class="chev">›</span></button>`
/** A number box. While amounts are hidden, a saved one isn't shown; empty keeps it. */
const mnIn = (id, label, val, ph = '') => `<div class="fxh">${label}</div><input class="in hin" id="${id}" inputmode="decimal" aria-label="${label.replace(/<[^>]*>/g, '')}" value="${val != null && !hidden() ? val : ''}" placeholder="${val != null && hidden() ? '•••• (unchanged)' : ph}">`
const mnRead = (id, was, scope = 'nw') => { const raw = $(id)?.value.trim(); return raw === '' || raw == null ? (withMask(scope, hidden) ? was : null) : parseNum(raw) }
const badNum = (...xs) => xs.some((x) => x != null && !(x >= 0)) && (toast('Type numbers of 0 or more'), true)

// ---- health score ----
function healthHtml() {
  const f = factsNow(), h = healthScore(f), wait = portfolio().holdings.length && !hd.val
  const tell = (p) => ({ safe: () => `${fmt(f.safe / f.spend, 1).replace(/\.0$/, '')} months of spending set aside. Aim for 6`, loans: () => f.emi ? `EMIs take ${fmt(f.emi / f.income * 100, 0)}% of your pay. Aim for 20% or less` : f.loans ? 'Add the EMIs of your loans' : 'No loans', cover: () => 'Life and health cover against what your family needs',
    save: () => f.spend < f.income ? `You keep ${fmt((1 - f.spend / f.income) * 100, 0)}% of your pay. Aim for 30%` : 'You spend all you earn', spread: () => f.top ? `${esc(f.top.name)} is ${fmt(f.top.pct, 0)}% of your money. Aim for 10% or less` : 'No single stock to worry about' })[p.k]()
  return `<div class="panel hsum" style="margin-top:10px">${sumHead('Money health')}<div class="fbig">${h.score == null ? '—' : wait ? '…' : `${h.score}<small class="mute"> / 100</small>`}</div>${h.score == null ? '<div class="gx-sub">Add your pay and spending to get a score.</div>' : `<div class="gx-bar plain"><i style="width:${h.score}%"></i></div>${h.known < 5 ? `<div class="gx-sub">From ${h.known} of 5 parts. Fill in the rest for a truer score.</div>` : ''}`}</div>
    ${h.fix && !wait ? `<div class="panel gx-panel"><div class="gx-sub">Fix this month</div><div class="gx-name" style="margin-top:2px">${fixText(h.fix, f)}</div></div>` : ''}
    <div class="sec">The five parts<button class="pill" data-mn="me">pay &amp; spending</button></div><div class="panel">${h.parts.map((p) => `<button class="li" data-mn="part:${p.k}"><div class="grow"><div class="t1">${p.label}</div><div class="t2" style="white-space:normal">${p.pts == null ? ({ safe: 'Add your spending', loans: 'Add your pay', cover: 'Add your policies', save: 'Add your pay and spending', spread: 'Add your holdings' })[p.k] : hidden() && p.k === 'safe' ? '••••' : tell(p)}</div></div><div class="r b ${p.pts == null ? 'mute' : p.pts >= 15 ? 'up' : p.pts < 8 ? 'down' : ''}">${p.pts == null ? '—' : `${p.pts}/20`}</div></button>`).join('')}</div>
    <div class="sec">Tools</div><div class="panel">${mnRow('data-push="money/cover"', 'Insurance check', 'Is your cover enough?')}${mnRow('data-push="money/lent"', 'Lent and borrowed', 'Who owes whom')}${mnRow('data-push="money/xray"', 'Portfolio X-ray', 'Overlap, fees and big bets')}${mnRow('data-push="money/tax"', 'Tax planner', 'Old or new regime, 80C, advance tax')}${mnRow('data-push="money/decide"', 'Big decisions', 'Rent or buy, new or used, prepay or invest')}</div>
    <div class="note">Rules of thumb, not advice.</div>`
}
function fixText(p, f) {
  return ({ safe: () => `Put ${inr(Math.max(0, f.spend * 6 - f.safe) / 12)} a month in your bank: a 6-month cushion in a year`, loans: () => f.card > f.income ? `Clear your credit card first: ${inr(f.card)}` : `Pay extra on ${f.loans ? 'your costliest loan' : 'loans'}, and take no new one`,
    cover: () => !f.health ? 'Get health insurance' : 'Check your life cover: it falls short', save: () => `Save ${inr(Math.max(0, f.spend - f.income * 0.7))} more a month`, spread: () => `Trim ${esc(f.top?.name || '')}: too much in one stock` })[p.k]()
}
function meSheet() {
  const f = factsNow(), me = portfolio().me
  mn.form = { income: f.income, spend: f.spend, family: me.family }
  $('sheet').innerHTML = withMask('nw', () => `<h3>Pay and spending</h3>${mnIn('mninc', 'Take-home pay a month (₹)', f.income && Math.round(f.income), 'e.g. 80000')}${mnIn('mnsp', 'Spending a month (₹) <span class="mute">· EMIs and rent too</span>', f.spend && Math.round(f.spend), 'e.g. 45000')}
    <div class="fxh">Does anyone depend on your pay?</div><div class="fchips">${[['1', 'Yes'], ['', 'No']].map(([k, l]) => `<button data-mn="fam:${k}" class="${!!k === me.family ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button><button class="btn primary" data-mn="mesave">Save</button></div>`)
  $('sheet').classList.add('on', 'big')
}

// ---- insurance check ----
function coverHtml() {
  const f = factsNow(), c = coverCheck(f), pf = portfolio(), y = (n) => n >= 1 ? `${fmt(n, n < 10 ? 1 : 0).replace(/\.0$/, '')} year${n === 1 ? '' : 's'}` : `${Math.round(n * 12)} months`
  const life = !f.spend ? 'Add your monthly spending to check it' : !f.family ? 'Nobody depends on your pay, so you may not need it' : !f.life ? `Nothing yet. ${f.owed ? `Your family would be left with ${inr(f.owed)} of loans` : 'Your family would have only your savings'}`
    : c.left < 0 ? `Your cover falls ${inr(-c.left)} short of your loans` : `Your cover ${f.owed ? 'pays off the loans, and leaves' : 'pays for'} ${y(c.years)} of expenses`
  const gap = (n) => n > 0 ? `<div class="gx-status warn"><span>About ${inr(n)} short</span></div>` : '<div class="gx-status up"><span>Looks enough</span></div>'
  return `<div class="panel gx-panel" style="margin-top:10px"><div class="gx-top"><div class="gx-name">Life cover</div>${eyeBtn()}</div><div class="fbig">${inr(f.life)}</div><div class="gx-sub">${life}</div>${f.spend && f.family ? `${gap(c.lifeGap)}<div class="kv gx-box">${kvHtml([['Loans to clear', inr(f.owed)], ['10 years of expenses', inr(f.spend * 120)]])}</div>` : ''}</div>
    <div class="panel gx-panel"><div class="gx-name">Health cover</div><div class="fbig">${inr(f.health)}</div><div class="gx-sub">Aim for ₹10 lakh or more, outside your employer's policy: that one ends with the job.</div>${gap(c.healthGap)}</div>
    <div class="btnrow"><button class="btn" data-mn="me">Pay &amp; spending</button><button class="btn primary" data-lf="policy">+ Add a policy</button></div>
    ${pf.family.policies.length ? `<div class="sec">Your policies</div><div class="panel">${pf.family.policies.map((x) => mnRow(`data-lf="policy:${esc(x.id)}"`, esc(x.name), `${POLICY_TYPES.find(([t]) => t === x.type)[1]}${x.cover ? ` · covers ${inr(x.cover)}` : ' · add its cover'}`)).join('')}</div>` : ''}
    <div class="note">The life target is your loans plus 10 years of expenses: a rule of thumb. Savings you already have lower what you need.</div>`
}

// ---- lent and borrowed ----
function lentHtml() {
  const all = portfolio().lent, open = all.filter((x) => lentLeft(x) > 0), sum = (dir) => open.filter((x) => x.dir === dir).reduce((t, x) => t + lentLeft(x), 0), done = all.filter((x) => lentLeft(x) <= 0)
  const row = (x) => { const left = lentLeft(x), over = x.by && x.by < todayIST() && left > 0
    return mnRow(`data-mn="lent:${esc(x.id)}"`, `${x.dir === 'to' ? `${esc(x.name)} owes you` : `You owe ${esc(x.name)}`}`, `${left > 0 ? `since ${monthName(x.d.slice(0, 7), x.d.slice(0, 4) === todayIST().slice(0, 4) ? { month: 'long' } : undefined)}` : 'settled'}${left > 0 && x.paid.length ? ` · ${inr(x.amt - left)} paid back` : ''}${x.by && left > 0 ? ` · <span class="${over ? 'down' : ''}">due ${dayText(x.by)}</span>` : ''}${x.nw && left > 0 ? ' · in net worth' : ''}`, `<div class="r b ${left <= 0 ? 'mute' : x.dir === 'to' ? 'up' : 'down'}">${inr(left > 0 ? left : x.amt)}</div>`) }
  return `<div class="panel hsum" style="margin-top:10px">${sumHead('You\'ll get back')}<div class="fbig">${inr(sum('to'))}</div><div class="gx-sub">You owe ${inr(sum('from'))}</div></div>
    <div class="btnrow"><button class="btn" data-mn="lentadd:from">I borrowed</button><button class="btn primary" data-mn="lentadd:to">I lent</button></div>
    ${open.length ? `<div class="panel">${open.map(row).join('')}</div>` : '<div class="gx-empty"><b>Nothing owed</b>Lent a friend money? Note it here so nobody has to remember.</div>'}
    ${done.length ? `<div class="sec">Settled</div><div class="panel">${done.map(row).join('')}</div>` : ''}`
}
function lentSheet() {
  const f = mn.form, left = f.id ? lentLeft(f) : 0
  $('sheet').innerHTML = withMask('nw', () => `<h3>${f.id ? (f.dir === 'to' ? `${esc(f.name)} owes you` : `You owe ${esc(f.name)}`) : f.dir === 'to' ? 'Money you lent' : 'Money you borrowed'}</h3>
    ${f.id && left > 0 ? `${mnIn('mnback', `Paid back now (₹) <span class="mute">· ${inr(left)} left</span>`, null, 'e.g. 1000')}<div class="btnrow fxbtns"><button class="btn" data-mn="lentall">All of it</button><button class="btn primary" data-mn="lentback">Record</button></div>` : ''}
    <div class="fxh">${f.dir === 'to' ? 'Who' : 'From whom'}</div><input class="in hin" id="mnname" maxlength="40" value="${esc(f.name)}" placeholder="e.g. Ravi">${mnIn('mnamt', 'Amount (₹)', f.amt, 'e.g. 5000')}
    <div class="fxh">On</div><input class="in hin" type="date" id="mnd" value="${f.d}"><div class="fxh">Remind me on <span class="mute">· optional</span></div><input class="in hin" type="date" id="mnby" value="${f.by || ''}">
    <div class="fxh">Count it in net worth?</div><div class="fchips">${[['', 'No'], ['1', 'Yes']].map(([k, l]) => `<button data-mn="lentnw:${k}" class="${!!k === f.nw ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="btnrow fxbtns">${f.id ? '<button class="btn" data-mn="lentdel">Delete</button>' : '<button class="btn" data-h="close">Cancel</button>'}<button class="btn primary" data-mn="lentsave">Save</button></div>`)
  $('sheet').classList.add('on', 'big')
}

// ---- portfolio X-ray ----
const FEE_GAP = 5000
const feeStore = () => store.json('fund.fees', {})
/** What each fund holds (by ISIN), then each fund's yearly fee from AMFI's list, looked up by place in the alphabet so no
 *  name is sent. AMFI turns away quick callers: one page at a time with a gap, and at the first refusal leave the rest for next time. */
async function loadXray() {
  if (mn.loading) return
  const funds = [...new Map((hd.val?.rows || []).filter((r) => r.value > 0 && (r.kind === 'mf' || /^INF/.test(r.isin || ''))).map((r) => [r.sym, r])).values()], tok = nav
  if (!funds.length) return
  mn.loading = true; renderMoney()
  try {
    const list = await amfi().catch(() => null), hold = {}
    await Promise.all(funds.map((r) => queued(async () => {
      const isins = [r.isin, ...(r.code && list ? [...list.map].filter(([, m]) => m.code === r.code).map(([i]) => i) : [])].filter((i) => /^INF[A-Z0-9]{9}$/.test(i || ''))
      for (const i of new Set(isins)) { hold[r.sym] = await cached(`xray:${i}`, 24 * 3600e3, async () => parseFundHoldings(await getJson(`https://staticassets.zerodha.com/coin/scheme-portfolio/${i}.json`))).catch(() => null); if (hold[r.sym]?.length) break }
    })))
    mn.x = hold; renderMoney()
    const [y, m] = todayIST().split('-').map(Number), month = m === 1 ? `12-${y - 1}` : `${String(m - 1).padStart(2, '0')}-${y}`
    const page = (p) => cached(`ter:${month}:${p}`, 24 * 3600e3, async () => { await new Promise((ok) => setTimeout(ok, FEE_GAP)); return getJson(`https://www.amfiindia.com/api/populate-te-rdata-revised?MF_ID=All&Month=${month}&strCat=-1&strType=-1&page=${p}&pageSize=100`) })
    for (const r of funds) {
      const fees = feeStore(), g = r.code && list?.funds.find((x) => x.plans.some((p) => p.code === r.code))
      if (!g || portfolio().fees[r.code] != null || (fees[r.code] && Date.now() - fees[r.code].at < 30 * 864e5)) continue
      if (tok !== nav) break
      const t = await findFee(page, g.name), plan = g.plans.find((p) => p.code === r.code)
      fees[r.code] = { at: Date.now(), fee: t && (/direct/i.test(`${plan.plan} ${plan.option}`) ? t.direct : t.regular), direct: t?.direct ?? null }
      store.set('fund.fees', JSON.stringify(fees)); renderMoney()
    }
  } catch { /* turned away, or offline: the fees found so far are kept */ }
  mn.loading = false; renderMoney()
}
function xrayHtml() {
  const rows = (hd.val?.rows || []).filter((r) => r.value > 0), pf = portfolio()
  if (!pf.holdings.length) return '<div class="gx-empty" style="margin-top:10px"><b>No holdings yet</b>Add your stocks and funds on Wealth first.</div>'
  if (!rows.length) return '<div class="state">Pricing your holdings…</div>'
  const x = xray(rows, mn.x || {}, feeStore(), pf.fees)
  const funds = x.funds
  return `<div class="panel hsum" style="margin-top:10px">${sumHead('Fund fees a year')}<div class="fbig">${funds.length ? (x.feeKnown ? inr(x.fees) : mn.loading ? '…' : '—') : '₹0'}</div>${x.feeKnown ? `<div class="gx-sub">Already taken out of the NAV${x.feeKnown < funds.length ? ` · from ${x.feeKnown} of ${funds.length} funds` : ''}</div>${x.save > 1 ? `<div class="gx-status warn"><span>Direct plans would cost ${inr(x.save)} a year less</span></div>` : ''}` : ''}</div>
    ${mn.loading ? `<div class="note" style="padding-top:0">${mn.x ? 'Looking up fees. This can take a few minutes the first time…' : 'Reading what your funds hold…'}</div>` : ''}
    <div class="sec">Your biggest bets</div><div class="panel">${x.stocks.slice(0, 8).map((s) => `<div class="li"><div class="grow"><div class="t1">${esc(s.name)}</div><div class="t2" style="white-space:normal">${[s.own > 0 ? 'held directly' : '', s.via.length ? `in ${s.via.length} fund${s.via.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}</div></div><div class="r"><div class="b ${s.pct > 10 ? 'down' : ''}">${fmt(s.pct, 1)}%</div><div class="t2">${inr(s.value)}</div></div></div>`).join('')}</div>
    ${x.stocks[0]?.pct > 10 ? `<div class="note">${esc(x.stocks[0].name)} is more than 10% of your portfolio: a bad year there hurts the whole.</div>` : ''}
    ${x.pairs.length ? `<div class="sec">Funds holding the same stocks</div><div class="panel">${x.pairs.slice(0, 6).map((p) => `<div class="li"><div class="grow"><div class="t1" style="white-space:normal">${esc(p.a)} + ${esc(p.b)}</div><div class="t2" style="white-space:normal">${p.same} in common: ${p.names.map(esc).join(', ')}</div></div><div class="r b ${p.pct >= 50 ? 'down' : ''}">${fmt(p.pct, 0)}%</div></div>`).join('')}</div><div class="note">The % is how much of the two funds is the same. Above 50%, one of them adds little.</div>` : ''}
    ${funds.length ? `<div class="sec">Fees, fund by fund</div><div class="panel">${funds.map((f) => mnRow(`data-mn="fee:${esc(f.code || f.sym)}"`, esc(f.name), `${f.fee == null ? (mn.loading ? 'Looking it up…' : 'Fee unknown: tap to type it') : `${fmt(f.fee, 2)}% a year`}${mn.x && !mn.loading && !f.seen ? ' · holdings not found' : ''}`, `<div class="r b">${f.fee == null ? '—' : inr(f.value * f.fee / 100)}</div>`)).join('')}</div>` : ''}
    <div class="note">Fund holdings are as last published, usually a month old. Overlap counts shares only.</div>`
}
function feeSheet(code) {
  const own = portfolio().fees[code]
  mn.form = { code }
  $('sheet').innerHTML = `<h3>Yearly fee</h3><div class="fxh">Expense ratio, % a year</div><input class="in hin" id="mnfee" inputmode="decimal" placeholder="e.g. 0.65" value="${own ?? feeStore()[code]?.fee ?? ''}"><div class="note" style="padding:6px 0 0">It's on the fund's factsheet. Leave it empty to use the published one.</div><div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button><button class="btn primary" data-mn="feesave">Save</button></div>`
  $('sheet').classList.add('on', 'big')
}

// ---- tax planner ----
function taxPlanNow() {
  const pf = portfolio(), today = todayIST(), fy = fyOf(today), all = realised(pf.sells, fy, pf.fmv).filter((x) => x.equity && x.gain != null), sum = (l) => all.filter((x) => x.long === l).reduce((t, x) => t + x.gain, 0), g = taxOn(sum(false), sum(true))
  return { ...taxPlan(pf.itr, auto80c(pf, today), g, today), auto: auto80c(pf, today), fy, gains: g }
}
function taxPlanHtml() {
  const itr = portfolio().itr, head = (x) => `<div class="btnrow" style="padding-top:10px"><button class="btn ${x ? '' : 'primary'}" data-mn="itr">${x ? 'Edit my numbers' : 'Add my salary'}</button><button class="btn" data-push="reports/tax">Capital gains ›</button></div>`
  if (!itr.salary) return `<div class="gx-empty" style="margin-top:10px"><b>Old or new regime?</b>Add your yearly salary and see which one costs less.</div>${head(false)}`
  const t = taxPlanNow(), low = t.better, next = t.advance.find((x) => x.d >= todayIST())
  const card = (k, l, x) => `<div class="${low === k ? 'up' : ''}"><span>${l}${low === k ? ' ✓' : ''}</span><b>${inr(x.total)}</b></div>`
  return `<div class="panel hsum" style="margin-top:10px">${sumHead(`Tax for ${fyLabel(t.fy)}`)}<div class="fbig">${inr(Math.min(t.old.total, t.now.total))}</div><div class="gx-sub">${t.diff < 1 ? 'Both regimes cost the same' : `The ${low === 'now' ? 'new' : 'old'} regime saves you ${inr(t.diff)}`}</div><div class="kv">${card('now', 'New regime', t.now)}${card('old', 'Old regime', t.old)}</div></div>${head(true)}
    <div class="sec">80C<span class="act mute">old regime only</span></div><div class="panel gx-panel"><div class="gx-top"><div class="gx-name">${t.left80c ? `${inr(t.left80c)} left` : 'All used'}</div><div class="b">${inr(t.used80c)}</div></div><div class="gx-bar plain"><i style="width:${t.used80c / 1500}%"></i></div><div class="gx-sub">${t.left80c ? (low === 'now' && t.oldFull >= t.now.total ? 'Filling it won\'t help: the new regime still costs less.' : `Filling it before 31 March would take the old regime to ${inr(t.oldFull)}.`) : 'You\'ve reached ₹1.5 lakh.'}</div>${t.auto.length ? `<div class="kv gx-box">${kvHtml(t.auto.map((x) => [esc(x.name), inr(x.amt)]))}</div>` : ''}</div>
    <div class="sec">Advance tax</div>${t.due < 10000 ? `<div class="panel gx-panel"><div class="gx-sub" style="margin:0">Not needed: after TDS you owe ${inr(Math.max(0, t.due))}, below ₹10,000.</div></div>` : `<div class="panel">${t.advance.map((x) => `<div class="li"><div class="grow"><div class="t1">By ${dayText(x.d)}</div><div class="t2">${x.pct}% of ${inr(t.due)} in all</div></div><div class="r b ${x === next ? '' : 'mute'}">${inr(x.amt)}</div></div>`).join('')}</div>
      ${portfolio().calendar.tax ? '<div class="note">You\'ll be reminded 7 days before each one.</div>' : '<div class="btnrow"><button class="btn" data-mn="taxcal">Remind me before each date</button></div>'}`}
    <div class="note">FY 2026-27 rates, under age 60, with 4% cess. Includes tax on shares you sold. Left out: surcharge (income above ₹50 lakh), past losses and the basic exemption against gains. Check with a CA before you decide.</div>`
}
const ITR = [['salary', 'Salary a year, before tax (₹)', 'e.g. 1500000'], ['other', 'Other income: interest, rent (₹)', ''], ['tds', 'TDS for the whole year (₹)', 'on your payslip or Form 16'], ['c80', 'More 80C: not listed here (₹)', 'school fees, home loan principal'], ['d80', '80D: health premiums (₹)', ''], ['nps', 'NPS, your own extra (₹)', 'up to 50,000'], ['home', 'Home loan interest (₹)', 'up to 2,00,000'], ['hra', 'HRA you can claim (₹)', '']]
function itrSheet() {
  $('sheet').innerHTML = withMask('nw', () => `<h3>For your tax</h3>${ITR.map(([k, l, ph]) => mnIn(`mn_${k}`, l, portfolio().itr[k] || null, ph)).join('')}<div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button><button class="btn primary" data-mn="itrsave">Save</button></div>`)
  $('sheet').classList.add('on', 'big')
}

// ---- big decisions ----
/** Each question's boxes: [key, label, starting number]. Starting numbers come from what you've saved. */
function decideFields() {
  const pf = portfolio(), eq = pf.plan.returns.equity[0], loan = withMask('nw', () => netWorth([], pf.assets, todayIST(), rp.gold).items).filter((a) => a.kind === 'loan' && a.now > 0).sort((a, b) => (b.rate || 0) - (a.rate || 0))[0], home = pf.plan.goals.find((g) => /house|home|flat/i.test(g.name)), car = pf.plan.goals.find((g) => /car\b/i.test(g.name))
  return { prepay: [['bal', 'Loan left (₹)', loan ? Math.round(loan.now) : 2000000], ['rate', 'Loan rate (%)', loan?.rate || 8.5], ['emi', 'EMI (₹)', loan?.emi || 25000], ['extra', 'Spare money (₹)', 200000], ['inv', 'If invested, it earns (% a year)', eq]],
    rent: [['price', 'Price of the home (₹)', home?.amount || 8000000], ['down', 'Down payment (%)', 20], ['rate', 'Loan rate (%)', 8.5], ['rent', 'Rent for a similar one (₹ a month)', 22000], ['stay', 'Years you\'d stay', 10], ['grow', 'Home price rises (% a year)', 5], ['up', 'Rent rises (% a year)', pf.plan.inflation], ['inv', 'Investments earn (% a year)', eq]],
    car: [['nw', 'New car (₹)', car?.amount || 1200000], ['used', 'Used car (₹)', Math.round((car?.amount || 1200000) * 0.6)], ['keep', 'Years you\'d keep it', 6], ['nup', 'New: upkeep a year (₹)', 25000], ['uup', 'Used: upkeep a year (₹)', 45000], ['inv', 'Investments earn (% a year)', eq]] }[mn.dec]
}
const decideVals = () => Object.fromEntries(decideFields().map(([k, , d]) => [k, mn.v[`${mn.dec}.${k}`] ?? d]))
function decideHtml() {
  return `<div class="btnrow" style="padding-top:10px"><div class="seg full">${[['prepay', 'Prepay or invest'], ['rent', 'Rent or buy'], ['car', 'New or used']].map(([k, l]) => `<button data-mn="dec:${k}" class="${mn.dec === k ? 'on' : ''}" aria-pressed="${mn.dec === k}">${l}</button>`).join('')}</div></div>
    <div class="panel gx-panel" id="mnout" aria-live="polite">${decideOut()}</div>
    <div class="sec">Your numbers${eyeBtn()}</div><div class="panel gx-panel">${decideFields().map(([k, l]) => mnIn(`mnv_${k}`, l, decideVals()[k])).join('')}</div>
    <div class="note">${{ prepay: 'Invested gains are taxed at 12.5%. Prepaying is certain; markets aren\'t.', rent: 'Counts 7% for stamp duty and registration, 1% of the price a year for upkeep, a 20-year loan, and investing whichever is cheaper each month. No tax benefits.', car: 'A new car loses 15% of its value a year, a used one 12%. Counts what the money would have earned instead.' }[mn.dec]}</div>`
}
function decideOut() {
  const v = decideVals(), big = (h, s, pairs) => `<div class="gx-name">${h}</div><div class="gx-sub">${s}</div><div class="kv gx-box">${kvHtml(pairs)}</div>`
  if (Object.values(v).some((x) => !(x >= 0))) return '<div class="gx-sub">Type numbers of 0 or more.</div>'
  if (mn.dec === 'prepay') {
    const r = prepayOrInvest(v)
    return !r ? '<div class="gx-sub">That EMI never clears the loan. Check the numbers.</div>' : big(r.prepay >= r.invest ? 'Prepay the loan' : 'Invest it', `You'd be ${inr(Math.abs(r.prepay - r.invest))} better off when the loan would have ended`, [['Prepay: interest saved', inr(r.saved)], ['Loan ends sooner by', monthsText(r.months)], ['Prepay, then invest EMIs', inr(r.prepay)], ['Invest it all', inr(r.invest)]])
  }
  if (mn.dec === 'rent') {
    if (!(v.stay >= 1 && v.stay <= 30) || v.down > 100) return '<div class="gx-sub">Use 1 to 30 years, and a down payment up to 100%.</div>'
    const r = rentOrBuy(v)
    return big(r.buy >= r.rent ? 'Buy' : 'Rent', `You'd be ${inr(Math.abs(r.buy - r.rent))} better off after ${fmt(v.stay, 0)} years${r.even ? `. Buying wins from year ${r.even}` : '. Buying doesn\'t win within 30 years'}`, [['EMI', inr(r.emi)], ['Paid at the start', inr(r.upfront)], ['Worth if you buy', inr(r.buy)], ['Worth if you rent', inr(r.rent)]])
  }
  if (!(v.keep >= 1 && v.keep <= 20)) return '<div class="gx-sub">Use 1 to 20 years.</div>'
  const r = newOrUsed(v)
  return big(r.used <= r.fresh ? 'Buy used' : 'Buy new', `It costs ${inr(Math.abs(r.fresh - r.used))} a month less to own`, [['New, a month', inr(r.fresh)], ['Used, a month', inr(r.used)], ['New, sold for', inr(r.freshSale)], ['Used, sold for', inr(r.usedSale)]])
}
document.addEventListener('input', (e) => {
  const k = /^mnv_(\w+)$/.exec(e.target.id || '')?.[1]
  if (!k) return
  const raw = e.target.value.trim(), n = parseNum(raw); mn.v[`${mn.dec}.${k}`] = raw === '' ? undefined : n ?? NaN
  $('mnout').innerHTML = withMask('nw', decideOut)
})

function mnTap(el) {
  const [k, v] = el.dataset.mn.split(/:(.*)/s), pf = portfolio(), f = mn.form
  const pick = () => { for (const b of el.parentNode.children) b.classList.toggle('on', b === el) }
  const keep = () => { f.name = $('mnname').value.trim(); f.amt = mnRead('mnamt', f.amt); f.d = $('mnd').value; f.by = $('mnby').value || null }
  const putLent = (x, msg) => moneySave({ lent: pf.lent.some((y) => y.id === x.id) ? pf.lent.map((y) => y.id === x.id ? x : y) : [...pf.lent, x] }, msg)
  switch (k) {
    case 'me': return meSheet()
    case 'fam': f.family = !!v; return pick()
    case 'mesave': { const income = mnRead('mninc', f.income), spend = mnRead('mnsp', f.spend); if (badNum(income, spend)) return; return moneySave({ me: { income, spend, family: f.family } }, 'Saved') }
    case 'part': return v === 'cover' ? push('money/cover') : v === 'spread' ? push('money/xray') : v === 'loans' && factsNow().income ? push('holdings/nw') : meSheet()
    case 'lent': { const x = pf.lent.find((y) => y.id === v); if (!x) return; mn.form = { ...x }; return lentSheet() }
    case 'lentadd': mn.form = { dir: v, name: '', amt: null, d: todayIST(), by: null, nw: false, paid: [] }; return lentSheet()
    case 'lentnw': f.nw = !!v; return pick()
    case 'lentsave':
      keep()
      if (!f.name) return toast('Type a name')
      if (!(f.amt > 0)) return toast('Type the amount')
      if (!okDate(f.d)) return toast('Pick the date')
      if (putLent({ ...f, id: f.id || newId('l') }, 'Saved') && f.by) askNotify()
      return
    case 'lentback': case 'lentall': {
      const x = pf.lent.find((y) => y.id === f.id), left = lentLeft(x), amt = k === 'lentall' ? left : parseNum($('mnback').value)
      if (!(amt > 0)) return toast('Type the amount paid back')
      if (amt > left + 0.005) return toast('That\'s more than what\'s left')
      return putLent({ ...x, paid: [...x.paid, { d: todayIST(), amt }] }, amt >= left - 0.005 ? 'Settled' : 'Recorded')
    }
    case 'lentdel': return moneySave({ lent: pf.lent.filter((x) => x.id !== f.id) }, 'Deleted')
    case 'fee': return feeSheet(v)
    case 'feesave': {
      const raw = $('mnfee').value.trim(), n = parseNum(raw), fees = { ...pf.fees }
      if (raw && !(n >= 0 && n < 5)) return toast('A fee is between 0 and 5%')
      if (raw) fees[f.code] = n; else delete fees[f.code]
      return moneySave({ fees }, 'Saved')
    }
    case 'itr': return itrSheet()
    case 'itrsave': { const itr = Object.fromEntries(ITR.map(([x]) => [x, mnRead(`mn_${x}`, pf.itr[x])])); if (badNum(...Object.values(itr))) return; return moneySave({ itr }, 'Saved') }
    case 'taxcal': if (moneySave({ calendar: { ...pf.calendar, tax: true, remind: true } }, 'Reminders on')) askNotify(); return
    case 'dec': mn.dec = v; return renderMoney()
  }
}
