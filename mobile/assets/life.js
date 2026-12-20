// Money calendar, subscriptions and the family file (#/life/calendar, /subs, /family). Dates and totals are lib.js (tested in
// check.mjs); this file draws them. Saved in portfolio.json: dates, calendar, subs, family. Loaded before app.js, functions
// only. Taps are data-lf="what:arg".

const lf = { at: 'calendar', form: null, exporting: false, amounts: true }
const LIFE = [['calendar', 'Money calendar'], ['subs', 'Subscriptions'], ['family', 'Family file']]
const EVERY_TEXT = { once: 'once', month: 'every month', quarter: 'every 3 months', half: 'every 6 months', year: 'every year' }

function lifeScreen(arg) {
  lf.at = LIFE.some(([k]) => k === arg) ? arg : 'calendar'
  setTop({ title: LIFE.find(([k]) => k === lf.at)[1], small: 'On this phone only', back: true })
  current.refresh = () => {}
  renderLife(); endIntro()
}
function renderLife() {
  if (current.name !== 'life') return
  const top = window.scrollY
  view.innerHTML = withMask('nw', () => ({ calendar: calendarHtml, subs: subsHtml, family: familyHtml })[lf.at]())
  window.scrollTo(0, top)
}
const lifeSave = (patch, msg) => { if (!savePortfolio({ ...portfolio(), ...patch })) return false; closeSheet(); if (msg) toast(msg); renderLife(); renderSettings(); renderMoney(); return true }
const newId = (p) => `${p}${Date.now().toString(36)}`
const inDays = (d) => Math.round((Date.parse(d) - Date.parse(todayIST())) / 864e5)
const inDaysText = (d) => { const n = inDays(d); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 0 ? `in ${n} days` : `${-n} day${n === -1 ? '' : 's'} late` }
const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '')
const lfChips = (key, list, on) => `<div class="fchips">${list.map(([k, l]) => `<button data-lf="set:${key}:${k}" class="${String(on) === String(k) ? 'on' : ''}" aria-pressed="${String(on) === String(k)}">${l}</button>`).join('')}</div>`
const lfIn = (id, label, value, more = '') => `<div class="fxh">${label}</div><input class="in hin" id="${id}" value="${esc(value ?? '')}" ${more}>`
/** An amount already saved isn't shown while amounts are hidden: an empty box keeps it. */
const lfAmt = (id, label, f, key, ph) => lfIn(id, label, f.id && hidden() ? '' : f[key], `inputmode="decimal" placeholder="${f.id && f[key] && hidden() ? '₹ •••• (unchanged)' : ph}"`)
const readAmt = (id, was) => { const raw = $(id).value.trim(); return raw === '' ? (lf.form.id && portfolio().hideNw ? was : null) : parseNum(raw) }
const noSecretToast = (...xs) => xs.some((x) => hasSecret(x)) ? (toast('No passwords, PINs or card numbers here'), true) : false

// ---- money calendar ----
function calendarHtml() {
  const pf = portfolio(), today = todayIST(), all = calendarItems(pf, today), soon = all.filter((x) => x.d >= today && inDays(x.d) <= 30), late = all.filter((x) => x.d < today), out = [...late, ...soon].filter((x) => x.kind !== 'fd' && x.kind !== 'lent')
  const linked = new Set(pf.dates.map((x) => x.a)), hints = [...pf.assets.filter((a) => ((a.kind === 'loan' && a.emi) || a.kind === 'card') && a.value > 0 && !linked.has(a.id)).map((a) => [`hint:${esc(a.id)}`, 'data-lf', a.name, a.kind === 'card' ? 'Add its bill date' : 'Add its EMI date']),
    ...pf.assets.filter((a) => a.kind === 'fd' && !a.maturity).map((a) => [`nwedit:${esc(a.id)}`, 'data-r', a.name, 'Add its maturity date'])]
  const row = (x) => { const [, m, d] = x.d.split('-'), past = x.d < today
    return `<div class="li"><div class="cal-d${past ? ' down' : ''}"><b>${+d}</b>${new Date(Date.UTC(2000, m - 1, 1)).toLocaleDateString('en-IN', { month: 'short' })}</div>
      <button class="grow lf-b" ${x.src === 'fd' ? `data-r="nwedit:${esc(x.id)}"` : x.src === 'sub' ? `data-lf="sub:${esc(x.id)}"` : x.src === 'ins' ? `data-lf="policy:${esc(x.id)}"` : x.src === 'date' ? `data-lf="date:${esc(x.id)}"` : x.src === 'lent' ? 'data-push="money/lent"' : 'disabled'}><div class="t1">${esc(x.name)}</div><div class="t2" style="white-space:normal"><span class="${past ? 'down' : ''}">${x.kind === 'fd' ? (past ? `Matured ${-inDays(x.d)} days ago: is it still earning?` : `Matures ${inDaysText(x.d)}`) : x.src === 'sub' ? `${x.cancel ? 'Cancel before it renews' : 'Renews'} ${inDaysText(x.d)}` : past ? inDaysText(x.d) : `Due ${inDaysText(x.d)}`}</span>${x.auto && x.src === 'date' ? ' · paid automatically' : ''}</div></button>
      <div class="r">${x.amt ? `<div class="b">${inr(x.amt)}</div>` : ''}${!x.auto && (x.kind !== 'fd' || past) && (past || inDays(x.d) <= 30) ? `<button class="pill" data-lf="done:${esc(x.key)}">done</button>` : ''}</div></div>` }
  const sec = (l, xs) => xs.length ? `<div class="sec">${l}</div><div class="panel">${xs.map(row).join('')}</div>` : ''
  const total = out.reduce((t, x) => t + (x.amt || 0), 0)
  return `<div class="panel hsum" style="margin-top:10px">${sumHead('To pay in the next 30 days')}<div class="fbig">${total ? inr(total) : '—'}</div><div class="gx-sub">${out.length} date${out.length === 1 ? '' : 's'}${out.some((x) => !x.amt) ? ` · ${out.filter((x) => !x.amt).length} without an amount` : ''}</div></div>
    <div class="btnrow"><button class="btn primary" data-lf="date">+ Add a date</button></div>
    ${all.length ? '' : '<div class="gx-empty"><b>Nothing to remember yet</b>Add card bills, insurance and EMIs. FD maturities and subscriptions come in by themselves.</div>'}
    ${sec('Missed', late)}${sec('Next 30 days', soon)}${sec('Later', all.filter((x) => inDays(x.d) > 30))}
    ${hints.length ? `<div class="sec">Missing a date</div><div class="panel">${hints.map(([k, attr, n, s]) => `<button class="li" ${attr}="${k}"><div class="grow"><div class="t1">${esc(n)}</div><div class="t2">${s}</div></div><span class="chev">›</span></button>`).join('')}</div>` : ''}
    <div class="sec">Settings</div><div class="panel"><div class="li"><div class="grow"><div class="t1">Reminders</div><div class="t2" style="white-space:normal">Before each date, and on the day</div></div><button class="pill" data-lf="remind" aria-pressed="${pf.calendar.remind}">${pf.calendar.remind ? 'on' : 'off'}</button></div>
      <div class="li"><div class="grow"><div class="t1">Advance tax dates</div><div class="t2" style="white-space:normal">15 June, September, December and March. Usually only if you owe ₹10,000 or more after TDS</div></div><button class="pill" data-lf="tax" aria-pressed="${pf.calendar.tax}">${pf.calendar.tax ? 'on' : 'off'}</button></div></div>`
}
function dateSheet() {
  const f = lf.form
  $('sheet').innerHTML = withMask('nw', () => `<h3>${f.id ? `Edit ${esc(f.was)}` : 'Add a date'}</h3><div class="fxh">What</div>${lfChips('kind', DATE_KINDS, f.kind)}
    ${lfIn('lfname', 'Name', f.name, `maxlength="40" placeholder="${{ card: 'e.g. HDFC card', insurance: 'e.g. Car insurance', emi: 'e.g. Home loan' }[f.kind] || 'e.g. School fees'}"`)}${lfIn('lfd', f.every === 'once' ? 'On' : 'Next one on', f.d, 'type="date"')}
    <div class="fxh">Repeats</div>${lfChips('every', [['once', 'Once'], ['month', 'Monthly'], ['quarter', '3 months'], ['half', '6 months'], ['year', 'Yearly']], f.every)}
    ${lfAmt('lfamt', 'Amount (₹) <span class="mute">· optional</span>', f, 'amt', 'e.g. 12000')}
    <div class="fxh">Remind me before</div>${lfChips('before', [1, 3, 7, 15, 30].map((n) => [n, `${n} day${n === 1 ? '' : 's'}`]), f.before)}
    <div class="fxh">Paid automatically?</div>${lfChips('auto', [['', 'No'], ['1', 'Yes']], f.auto ? '1' : '')}
    <div class="btnrow fxbtns">${f.id ? '<button class="btn" data-lf="datedel">Delete</button>' : '<button class="btn" data-h="close">Cancel</button>'}<button class="btn primary" data-lf="datesave">Save</button></div>`)
  $('sheet').classList.add('on', 'big')
}

// ---- subscriptions ----
const subSave = (year) => { const g = withMask('nw', goalPaces)[0], pd = freedomNow().perDay; return g ? `${daysText(year / g.pace.perDay).toLowerCase()} of saving for ${esc(g.name)}` : pd ? `${daysText(year / pd).toLowerCase()} of freedom` : '' }
function subsHtml() {
  const pf = portfolio(), t = subTotals(pf.subs), live = pf.subs.filter((x) => x.mark !== 'gone').sort((a, b) => b.amt * 12 / EVERY[b.every] - a.amt * 12 / EVERY[a.every]), gone = pf.subs.filter((x) => x.mark === 'gone'), days = t.year ? subSave(t.year) : ''
  return `${live.length ? `<div class="panel hsum" style="margin-top:10px">${sumHead('You pay every month')}<div class="fbig">${inr(t.month)}</div><div class="gx-sub">= ${inr(t.year)} a year${days ? `, or ${days}` : ''}</div>${t.cancel ? `<div class="gx-status up"><span>Cancelling the marked ones saves ${inr(t.cancel)} a year</span></div>` : ''}</div>`
      : `<div class="gx-empty"><b>Where does it leak?</b>List your OTT, gym, app and cloud payments, then decide which to keep.</div>`}
    <div class="btnrow"><button class="btn primary" data-lf="sub">+ Add a subscription</button></div>
    ${live.length ? `<div class="panel">${live.map((x) => { const d = x.d && nextDue({ ...x, auto: true }, todayIST())
      return `<div class="li" style="flex-wrap:wrap"><button class="grow lf-b" data-lf="sub:${esc(x.id)}"><div class="t1">${esc(x.name)}</div><div class="t2" style="white-space:normal">${inr(x.amt)} ${EVERY_TEXT[x.every]}${d ? ` · renews ${dayText(d)}` : ' · no renewal date'}</div></button>
        <div class="seg"><button data-lf="keep:${esc(x.id)}" class="${x.mark === 'keep' ? 'on' : ''}" aria-pressed="${x.mark === 'keep'}">Keep</button><button data-lf="cancel:${esc(x.id)}" class="${x.mark === 'cancel' ? 'on' : ''}" aria-pressed="${x.mark === 'cancel'}">Cancel</button></div>
        ${x.mark === 'cancel' ? `<button class="btn" style="flex-basis:100%" data-lf="gone:${esc(x.id)}">I've cancelled it</button>` : ''}</div>` }).join('')}</div>` : ''}
    ${gone.length ? `<div class="sec">Cancelled<span class="act up">${inr(t.saved)} a year saved</span></div><div class="panel">${gone.map((x) => `<div class="li"><div class="grow"><div class="t1">${esc(x.name)}</div><div class="t2">${inr(x.amt)} ${EVERY_TEXT[x.every]}</div></div><button class="pill" data-lf="ungone:${esc(x.id)}">undo</button><button class="pill" data-lf="subdel:${esc(x.id)}">delete</button></div>`).join('')}</div>` : ''}
    <div class="note">You get a reminder 3 days before each renewal. Cancel in the service's own app: Stoklore can't do it for you.</div>`
}
function subSheet() {
  const f = lf.form
  $('sheet').innerHTML = withMask('nw', () => `<h3>${f.id ? `Edit ${esc(f.was)}` : 'Add a subscription'}</h3><div class="fxh">What</div>${lfChips('kind', SUB_KINDS, f.kind)}
    ${lfIn('lfname', 'Name', f.name, 'maxlength="40" placeholder="e.g. Music"')}${lfAmt('lfamt', 'Price (₹)', f, 'amt', 'e.g. 649')}
    <div class="fxh">Paid</div>${lfChips('every', [['month', 'Monthly'], ['quarter', '3 months'], ['half', '6 months'], ['year', 'Yearly']], f.every)}
    ${lfIn('lfd', 'Next renewal <span class="mute">· for the reminder</span>', f.d, 'type="date"')}
    <div class="btnrow fxbtns">${f.id ? `<button class="btn" data-lf="subdel:${esc(f.id)}">Delete</button>` : '<button class="btn" data-h="close">Cancel</button>'}<button class="btn primary" data-lf="subsave">Save</button></div>`)
  $('sheet').classList.add('on', 'big')
}

// ---- family file ----
function familyHtml() {
  const pf = portfolio(), rows = familyRows(pf), miss = rows.filter((x) => x.needs && !x.nominee), f = pf.family
  const list = (g) => rows.filter((x) => x.group === g).map((x) => `<button class="li" data-lf="${g === 'insurance' ? `policy:${esc(x.key)}` : `info:${esc(x.key)}`}"><div class="grow"><div class="t1">${esc(x.name)}</div><div class="t2" style="white-space:normal">${[esc(x.label), esc(x.where)].filter(Boolean).join(' · ')}${x.nominee ? ` · nominee ${esc(x.nominee)}` : ''}</div>${x.needs && !x.nominee ? '<div class="t2 warn-t">⚠ No nominee added</div>' : ''}</div><span class="chev">›</span></button>`).join('')
  const sec = (l, g, add, empty) => { const h = list(g); return `<div class="sec">${l}${add}</div><div class="panel">${h || `<div class="state" style="padding:14px">${empty}</div>`}</div>` }
  return `${miss.length ? `<div class="panel gx-panel" style="margin-top:10px"><div class="gx-name">No nominee on ${miss.length} account${miss.length === 1 ? '' : 's'}</div><div class="gx-sub">Without one, your family may need court papers to get the money. Add the nominee with your bank or broker, then note it here: ${miss.slice(0, 4).map((x) => esc(x.name)).join(', ')}${miss.length > 4 ? ` and ${miss.length - 4} more` : ''}.</div></div>` : ''}
    <div class="btnrow" style="padding-top:10px"><button class="btn primary" data-lf="export">Export locked PDF</button></div>
    <div class="gx-sub" style="padding:0 10px 4px">${f.exported ? `Last exported ${dayText(f.exported)}. Export again when something changes.` : 'What your family would need in an emergency. Never put passwords or PINs in it.'}</div>
    <div class="sec">Who to call<button class="pill" data-lf="person">+ add</button></div><div class="panel">${f.people.map((x) => `<button class="li" data-lf="person:${esc(x.id)}"><div class="grow"><div class="t1">${esc(x.name)}</div><div class="t2">${[x.rel, x.phone].filter(Boolean).map(esc).join(' · ')}</div></div><span class="chev">›</span></button>`).join('') || '<div class="state" style="padding:14px">Add a relative, your CA, your agent.</div>'}</div>
    ${sec('Accounts', 'accounts', '<button class="pill" data-r="nwadd:bank">+ add</button>', 'Accounts you add on Net worth show here.')}${sec('Insurance', 'insurance', '<button class="pill" data-lf="policy">+ add</button>', 'Add your life, health and vehicle policies.')}${sec('Loans and cards', 'loans', '<button class="pill" data-r="nwadd:loan">+ add</button>', 'None.')}`
}
function infoSheet() {
  const f = lf.form
  $('sheet').innerHTML = `<h3>${esc(f.name)}</h3>${f.group === 'loans' ? '' : lfIn('lfnom', 'Nominee', f.nominee, 'maxlength="60" placeholder="e.g. Asha (wife)"')}${lfIn('lfwhere', f.group === 'loans' ? 'Lender, branch' : 'Bank or broker, branch', f.where, 'maxlength="80"')}${lfIn('lfnote', 'Note <span class="mute">· last 4 digits, where the papers are</span>', f.note, 'maxlength="200"')}
    <div class="note" style="padding:8px 0 0">No passwords or PINs.${f.key.startsWith('pf:') ? '' : ' The balance is on Net worth.'}</div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button><button class="btn primary" data-lf="infosave">Save</button></div>`
  $('sheet').classList.add('on', 'big')
}
function policySheet() {
  const f = lf.form
  $('sheet').innerHTML = withMask('nw', () => `<h3>${f.id ? `Edit ${esc(f.was)}` : 'Add a policy'}</h3><div class="fxh">What</div>${lfChips('type', POLICY_TYPES, f.type)}${lfIn('lfname', 'Name', f.name, 'maxlength="40" placeholder="e.g. Term plan"')}${lfIn('lfco', 'Insurer', f.company, 'maxlength="60"')}${lfIn('lfnum', 'Policy number', f.number, 'maxlength="40"')}
    ${lfIn('lfnom', 'Nominee', f.nominee, 'maxlength="60"')}${lfIn('lfph', 'Claims phone', f.phone, 'maxlength="20" inputmode="tel"')}${lfAmt('lfcover', 'Cover (₹)', f, 'cover', 'e.g. 10000000')}${lfAmt('lfprem', 'Premium (₹)', f, 'amt', 'e.g. 15000')}
    ${lfIn('lfd', 'Next renewal <span class="mute">· goes on the money calendar</span>', f.d, 'type="date"')}<div class="fxh">Paid</div>${lfChips('every', [['month', 'Monthly'], ['quarter', '3 months'], ['half', '6 months'], ['year', 'Yearly']], f.every)}
    <div class="btnrow fxbtns">${f.id ? '<button class="btn" data-lf="policydel">Delete</button>' : '<button class="btn" data-h="close">Cancel</button>'}<button class="btn primary" data-lf="policysave">Save</button></div>`)
  $('sheet').classList.add('on', 'big')
}
function personSheet() {
  const f = lf.form
  $('sheet').innerHTML = `<h3>${f.id ? `Edit ${esc(f.was)}` : 'Who to call'}</h3>${lfIn('lfname', 'Name', f.name, 'maxlength="40"')}${lfIn('lfrel', 'Who they are', f.rel, 'maxlength="40" placeholder="e.g. Brother, CA, insurance agent"')}${lfIn('lfph', 'Phone', f.phone, 'maxlength="20" inputmode="tel"')}
    <div class="btnrow fxbtns">${f.id ? '<button class="btn" data-lf="persondel">Delete</button>' : '<button class="btn" data-h="close">Cancel</button>'}<button class="btn primary" data-lf="personsave">Save</button></div>`
  $('sheet').classList.add('on', 'big')
}
function exportSheet() {
  $('sheet').innerHTML = `<h3>Export locked PDF</h3>${lfIn('lfp1', 'Password to open it <span class="mute">· 8 or more characters</span>', '', 'type="password" autocomplete="new-password"')}${lfIn('lfp2', 'Type it again', '', 'type="password" autocomplete="new-password"')}
    <div class="fxh">Include amounts</div>${lfChips('amounts', [['1', 'Yes'], ['', 'No']], lf.amounts ? '1' : '')}
    <div class="note" style="padding:8px 0 0">Tell your family this password in person. Stoklore doesn't keep it, and nobody can open the file without it.</div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button><button class="btn primary" data-lf="exportgo">Export</button></div>`
  $('sheet').classList.add('on', 'big')
}
/** window.onExported (app.js): the PDF was saved, or not. */
function familyExported(ok) {
  if (!lf.exporting) return
  lf.exporting = false
  if (ok) { savePortfolio({ ...portfolio(), family: { ...portfolio().family, exported: todayIST() } }); renderLife() }
}

/** What's typed in the open form, so a chip tap doesn't lose it. */
function readLf() {
  const f = lf.form
  if (!f) return
  for (const [id, k] of [['lfname', 'name'], ['lfd', 'd'], ['lfnom', 'nominee'], ['lfwhere', 'where'], ['lfnote', 'note'], ['lfco', 'company'], ['lfnum', 'number'], ['lfph', 'phone'], ['lfrel', 'rel']]) if ($(id)) f[k] = $(id).value.trim()
  for (const [id, k] of [['lfamt', 'amt'], ['lfprem', 'amt'], ['lfcover', 'cover']]) if ($(id)) f[k] = readAmt(id, f[k])
}
const LF_SHEETS = { date: dateSheet, sub: subSheet, policy: policySheet, person: personSheet, info: infoSheet }
function openLf(what, item, blank) { lf.form = { what, ...(item ? { ...item, was: item.name } : blank) }; LF_SHEETS[what]() }

function lfTap(el) {
  const [k, v] = el.dataset.lf.split(/:(.*)/s), pf = portfolio(), today = todayIST(), f = lf.form
  const put = (list, x) => list.some((y) => y.id === x.id) ? list.map((y) => y.id === x.id ? { ...y, ...x } : y) : [...list, x]
  const clean = ({ what, was, ...x }) => x
  switch (k) {
    case 'set': {
      const [key, val] = v.split(/:(.*)/s)
      if (key === 'amounts') { lf.amounts = !!val; for (const b of el.parentNode.children) b.classList.toggle('on', b === el); return }
      readLf()
      f[key] = key === 'before' ? +val : key === 'auto' ? !!val : val
      if (key === 'kind' && f.what === 'date' && !f.id) { const d = DATE_KINDS.find(([x]) => x === val); f.every = d[2]; f.before = d[3] }
      return LF_SHEETS[f.what]()
    }
    // dates
    case 'date': return openLf('date', v && pf.dates.find((x) => x.id === v), { kind: 'card', name: '', d: today, every: 'month', amt: null, before: 3, auto: false })
    case 'hint': { const a = pf.assets.find((x) => x.id === v); return a && openLf('date', null, { kind: a.kind === 'card' ? 'card' : 'emi', name: a.name, d: today, every: 'month', amt: a.kind === 'card' ? null : a.emi, before: 3, auto: a.kind !== 'card', a: a.id }) }
    case 'datesave': {
      readLf()
      if (!f.name) return toast('Type a name')
      if (!okDate(f.d)) return toast('Pick the date')
      if (Number.isNaN(f.amt) || f.amt < 0) return toast('Type the amount, or leave it empty')
      const old = pf.dates.find((x) => x.id === f.id)
      if (lifeSave({ dates: put(pf.dates, { ...clean(f), id: f.id || newId('d'), done: old && old.d === f.d && old.every === f.every ? old.done : null }) }, 'Saved')) askNotify()
      return
    }
    case 'datedel': return lifeSave({ dates: pf.dates.filter((x) => x.id !== f.id) }, 'Deleted')
    case 'done': {
      const x = calendarItems(pf, today).find((y) => y.key === v)
      if (!x) return
      const done = doneDate(x.e, today)
      return lifeSave(x.src === 'date' ? { dates: pf.dates.map((y) => y.id === x.id ? { ...y, done } : y) } : x.src === 'ins' ? { family: { ...pf.family, policies: pf.family.policies.map((y) => y.id === x.id ? { ...y, done } : y) } }
        : { calendar: { ...pf.calendar, done: { ...pf.calendar.done, [x.key]: done } } }, 'Done')
    }
    case 'remind': if (lifeSave({ calendar: { ...pf.calendar, remind: !pf.calendar.remind } }) && !pf.calendar.remind) askNotify(); return
    case 'tax': return lifeSave({ calendar: { ...pf.calendar, tax: !pf.calendar.tax } })
    // subscriptions
    case 'sub': return openLf('sub', v && pf.subs.find((x) => x.id === v), { kind: 'ott', name: '', amt: null, every: 'month', d: '' })
    case 'subsave': {
      readLf()
      if (!f.name) return toast('Type a name')
      if (!(f.amt > 0)) return toast('Type the price')
      if (lifeSave({ subs: put(pf.subs, { ...clean(f), id: f.id || newId('s'), d: okDate(f.d) ? f.d : null }) }, 'Saved') && okDate(f.d)) askNotify()
      return
    }
    case 'subdel': return lifeSave({ subs: pf.subs.filter((x) => x.id !== v) }, 'Deleted')
    case 'keep': case 'cancel': return lifeSave({ subs: pf.subs.map((x) => x.id === v ? { ...x, mark: x.mark === k ? null : k } : x) })
    case 'gone': return lifeSave({ subs: pf.subs.map((x) => x.id === v ? { ...x, mark: 'gone' } : x) }, 'Nice. That money is yours again')
    case 'ungone': return lifeSave({ subs: pf.subs.map((x) => x.id === v ? { ...x, mark: 'keep' } : x) })
    // family file
    case 'info': { const x = familyRows(pf).find((y) => y.key === v); return x && openLf('info', x) }
    case 'infosave': {
      readLf()
      if (noSecretToast(f.nominee, f.where, f.note)) return
      return lifeSave({ family: { ...pf.family, info: { ...pf.family.info, [f.key]: { nominee: f.nominee || '', where: f.where, note: f.note } } } }, 'Saved')
    }
    case 'person': return openLf('person', v && pf.family.people.find((x) => x.id === v), { name: '', rel: '', phone: '' })
    case 'personsave': readLf(); if (!f.name) return toast('Type a name'); if (noSecretToast(f.name, f.rel)) return; return lifeSave({ family: { ...pf.family, people: put(pf.family.people, { ...clean(f), id: f.id || newId('p') }) } }, 'Saved')
    case 'persondel': return lifeSave({ family: { ...pf.family, people: pf.family.people.filter((x) => x.id !== f.id) } }, 'Deleted')
    case 'policy': return openLf('policy', v && pf.family.policies.find((x) => x.id === v), { type: 'life', name: '', company: '', number: '', nominee: '', phone: '', cover: null, amt: null, d: '', every: 'year' })
    case 'policysave': {
      readLf()
      if (!f.name) return toast('Type a name')
      if (noSecretToast(f.name, f.company, f.number, f.nominee)) return
      const old = pf.family.policies.find((x) => x.id === f.id)
      return lifeSave({ family: { ...pf.family, policies: put(pf.family.policies, { ...clean(f), id: f.id || newId('i'), d: okDate(f.d) ? f.d : null, done: old && old.d === f.d && old.every === f.every ? old.done : null }) } }, 'Saved')
    }
    case 'policydel': return lifeSave({ family: { ...pf.family, policies: pf.family.policies.filter((x) => x.id !== f.id) } }, 'Deleted')
    case 'export': return exportSheet()
    case 'exportgo': {
      const p = $('lfp1').value
      if (!/^[\x20-\x7e]{8,64}$/.test(p)) return toast('Use 8 to 64 English letters, numbers or symbols')
      if (p !== $('lfp2').value) return toast('The two passwords differ')
      const doc = familyDoc(pf, hd.val?.rows || [], today, rp.gold, lf.amounts), bad = doc.slice(2).find(([, t]) => hasSecret(t)) // not our own heading
      if (bad) return toast(`Remove the password or PIN first: ${bad[1].slice(0, 40)}`)
      if (!window.Native?.exportPdf) return toast('Export works inside the app')
      lf.exporting = true
      const err = Native.exportPdf(`family-file-${today}.pdf`, JSON.stringify(doc), p)
      if (err) { lf.exporting = false; return toast(`Couldn't make the PDF: ${err}`) }
      return closeSheet()
    }
  }
}
