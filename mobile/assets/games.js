// Games (#/games), eye-openers (habit, inflation race) and rewards (levels, the year's story): 100 envelopes, loan boss fight, crash drill, guess your week, payday split. The rules are lib.js
// (tested in check.mjs); this file draws them. Saved in portfolio.json: envelopes, hits, guess, split. No money moves.
// Loaded before app.js, functions only. Taps are data-gm="what:arg".

const gm = { at: '', drill: null, env: null, size: 10, to: null, hp: {} }
const GAMES = [['envelopes', '100 envelopes'], ['boss', 'Loan boss fight'], ['crash', 'Crash drill'], ['guess', 'Guess your week'], ['split', 'Payday split'], ['habit', 'Small habit, big number'], ['race', 'Inflation race'], ['year', 'Your year in money']]
const istHour = () => new Date(Date.now() + 19800e3).getUTCHours()
const guessNow = () => guessState(portfolio().guess, portfolio().spends, todayIST(), istHour())

function gamesScreen(arg) {
  gm.at = GAMES.some(([k]) => k === arg) ? arg : ''; gm.hp = {}
  if (gm.at === 'crash') gm.drill = null
  clearInterval(gm.play); gm.play = 0; gm.race = RACE.cpi.length; gm.slide = 0
  setTop({ title: GAMES.find(([k]) => k === gm.at)?.[1] || 'Games', small: gm.at === 'split' ? 'Only a plan: no money moves' : 'On this phone only', back: true })
  current.refresh = async (force) => { if (gm.at !== 'crash' || gm.drill || (hd.val && !force)) return; try { await priceHoldings(force) } catch {} renderGames() }
  renderGames(); current.refresh(false); endIntro()
}
function renderGames() {
  if (current.name !== 'games') return
  const top = window.scrollY
  view.innerHTML = withMask('nw', () => ({ envelopes: envelopesHtml, boss: bossHtml, crash: crashHtml, guess: guessHtml, split: splitHtml, habit: habitHtml, race: raceHtml, year: yearHtml }[gm.at] || gamesHub)())
  window.scrollTo(0, top)
  if (gm.at === 'habit') habitOut()
  if (gm.at === 'race') raceOut()
  if (gm.at === 'boss') requestAnimationFrame(() => { for (const el of document.querySelectorAll('.boss i')) el.style.transform = `scaleX(${el.dataset.hp})` })
}
function gamesHub() {
  const pf = portfolio(), e = pf.envelopes, loans = bossLoans(), g = guessNow(), s = pf.split
  const sub = {
    envelopes: e?.open.length ? `${e.open.length} of 100 opened · ${inr(envSaved(e))} saved` : 'Open one, save 10× its number, reach ₹50,500',
    boss: loans.length ? `${loans.length} loan${loans.length === 1 ? '' : 's'} to beat with extra payments` : 'Beat a loan with extra payments',
    crash: 'Would you hold, sell or buy more?',
    guess: g.open && g.mine != null ? `You guessed ${inr(g.mine)} this week` : 'How much do you think you spent?',
    habit: '₹100 a day for 20 years is about ₹23 lakh', race: 'Your FD, gold and stocks against rising prices', year: `${storyYear()}: best month, longest streak, total skipped`,
    split: s ? `${inr(s.salary)} into ${s.jars.length} jar${s.jars.length === 1 ? '' : 's'}` : 'Drag your salary into jars',
  }
  const rows = (a, b) => `<div class="panel">${GAMES.slice(a, b).map(([k, l]) => `<button class="li" data-push="games/${k}"><div class="grow"><div class="t1">${l}</div><div class="t2">${sub[k]}</div></div><span class="chev">›</span></button>`).join('')}</div>`
  return `<div class="sec">Games and challenges</div>${rows(0, 5)}<div class="sec">Eye-openers</div>${rows(5, 7)}<div class="sec">Rewards</div>${rows(7)}`
}

// ---- 100 envelopes ----
const envSaved = (e) => e.open.reduce((t, x) => t + x.n * 10, 0)
function envelopesHtml() {
  const e = portfolio().envelopes || { seed: 1, open: [] }, n = e.open.length, open = new Set(e.open.map((x) => x.n)), full = n === 100
  return `<div class="panel hsum" style="margin-top:10px">${sumHead(full ? 'All 100 opened' : 'Saved so far')}<div class="fbig">${inr(envSaved(e))}</div>
      <div class="gx-bar"><i style="width:${n}%"></i></div><div class="gx-sub">${n} of 100 envelopes · ₹50,500 in all</div></div>
    <div class="envs">${envelopeOrder(e.seed).map((x, i) => open.has(x) ? `<button class="on" data-gm="envopen:${i}" aria-label="Envelope ${x}, saved">${x}</button>` : `<button data-gm="env:${i}" aria-label="Sealed envelope">✉︎</button>`).join('')}</div>
    <div class="btnrow"><button class="btn primary" data-gm="${full ? 'envagain' : 'envany'}">${full ? 'Start again' : 'Pick one for me'}</button></div>
    <div class="note">Each envelope hides a number from 1 to 100. Open one and save 10× its number.</div>`
}
function envSheet(i) {
  const n = envelopeOrder(portfolio().envelopes?.seed ?? 1)[i], items = envItems()
  if (!items.some((a) => a.id === gm.to)) gm.to = null
  gm.env = n
  $('sheet').innerHTML = withMask('nw', () => `<div class="env-n"><small>Envelope</small>${n}</div><div class="gx-lines" style="text-align:center"><div>Save <b>₹${fmt(n * 10, 0)}</b></div></div>
    ${items.length ? `<div class="fxh">Add it on Net worth to</div><div class="fchips">${[{ id: '', name: 'Nothing' }, ...items].map((a) => `<button data-gm="envto:${esc(a.id)}" class="${(gm.to || '') === a.id ? 'on' : ''}">${esc(a.name)}</button>`).join('')}</div>` : ''}
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Not now</button><button class="btn primary" data-gm="envsave">I saved it</button></div>`)
  $('sheet').classList.add('on', 'big')
}
// gold is left out: money into it needs the day's gold price
const envItems = () => portfolio().assets.filter((a) => !kindOf(a.kind)[3] && !isThing(a) && !['gold', 'property'].includes(a.kind))
function envOpenSheet(i) {
  const e = portfolio().envelopes, n = envelopeOrder(e.seed)[i], x = e.open.find((y) => y.n === n), a = portfolio().assets.find((y) => y.id === x.to)
  gm.env = n
  $('sheet').innerHTML = `<h3>Envelope ${n}</h3><div class="mute">₹${fmt(n * 10, 0)} saved ${dayText(x.d)}${a ? ` to ${esc(a.name)}` : ''}</div>
    <div class="btnrow fxbtns"><button class="btn" data-gm="envundo">Undo</button><button class="btn primary" data-h="close">Close</button></div>`
  $('sheet').classList.add('on', 'big')
}

// ---- loan boss fight ----
const bossLoans = () => portfolio().assets.filter((a) => kindOf(a.kind)[3] && (a.value > 0 || portfolio().hits.some((h) => h.a === a.id)))
/** Full health: the most this loan has been since the first hit. */
const bossHp = (a) => Math.max(a.value, ...portfolio().hits.filter((h) => h.a === a.id).map((h) => h.hp))
function bossHtml() {
  const loans = bossLoans()
  if (!loans.length) return `<div class="gx-empty"><b>No monsters here</b>Add a loan or credit card on Net worth, then beat it with extra payments.</div><div class="btnrow"><button class="btn primary" data-r="nwadd:loan">Add a loan</button></div>`
  return `<div class="gx-head" style="padding-top:12px"><span>Every extra payment is a hit</span>${eyeBtn()}</div>${loans.map((a) => {
    const hits = portfolio().hits.filter((h) => h.a === a.id), hp = bossHp(a) ? a.value / bossHp(a) : 0, saved = hits.reduce((t, h) => t + (h.saved || 0), 0), dead = a.value <= 0, c = loanCost(a.value, a.rate, a.emi), was = gm.hp[a.id] ?? hp
    const hurt = was > hp; gm.hp[a.id] = hp
    return `<div class="panel gx-panel"><div class="gx-top"><div><div class="gx-name">${esc(a.name)}</div><div class="gx-sub">${dead ? 'Defeated' : `${inr(a.value)} of health left`}</div></div><div class="boss-m${hurt ? ' hurt' : ''}" aria-hidden="true">${dead ? '🏆' : '👹'}</div></div>
      <div class="gx-bar boss" role="img" aria-label="${Math.round(hp * 100)}% health left"><i data-hp="${hp}" style="transform:scaleX(${was})"></i></div>
      <div class="gx-nums"><span class="mute">${hits.length} hit${hits.length === 1 ? '' : 's'}</span>${saved ? `<span class="up">${inr(saved)} interest saved</span>` : ''}</div>
      ${dead ? '' : `<div class="gx-sub" style="margin-top:8px">${c ? `Gone in ${monthsLong(c.months)} at this EMI, with ${inr(c.interest)} more interest` : a.rate && a.emi ? 'The EMI doesn\'t cover its interest' : 'Add its rate and EMI on Net worth to see the interest saved'}</div>`}
      <div class="btnrow" style="padding:12px 0 0">${hits.length ? `<button class="btn" data-gm="hits:${esc(a.id)}">Hits</button>` : ''}${dead ? '' : `${c ? '' : `<button class="btn" data-r="nwedit:${esc(a.id)}">Edit loan</button>`}<button class="btn primary" data-gm="hit:${esc(a.id)}">Extra payment</button>`}</div></div>`
  }).join('')}<div class="note">An extra payment lowers the loan's balance on Net worth. Interest saved assumes the same EMI and rate. Pay your lender first: no money moves here.</div>`
}
const monthsLong = (n) => n < 24 ? monthsText(n) : `${Math.floor(n / 12)} years${n % 12 ? ` ${monthsText(n % 12)}` : ''}`
function hitSheet(id) {
  const a = portfolio().assets.find((x) => x.id === id)
  if (!a) return
  gm.loan = id
  $('sheet').innerHTML = withMask('nw', () => `<h3>Hit ${esc(a.name)}</h3><div class="mute">${inr(a.value)} left</div><div class="fxh">Extra payment (₹)</div><input class="in hin" id="bamt" inputmode="decimal" placeholder="e.g. 10000">
    <div id="bout" class="gx-ask" aria-live="polite"></div><div class="btnrow fxbtns"><button class="btn" data-h="close">Cancel</button><button class="btn primary" data-gm="hitsave">I paid it</button></div>`)
  $('sheet').classList.add('on', 'big'); hitOut(); $('bamt').focus()
}
function hitOut() {
  const a = portfolio().assets.find((x) => x.id === gm.loan), s = loanHit(a, parseNum($('bamt').value) || 0)
  $('bout').innerHTML = withMask('nw', () => !s.amt ? '<p class="mute">Type an amount to see the interest it saves.</p>' : s.saved == null ? '<p class="mute">Add the loan\'s rate and EMI on Net worth to see the interest saved.</p>'
    : `<p><b>${inr(s.saved)}</b>interest saved${s.months ? `, and done ${monthsLong(s.months)} sooner` : ''}</p>`)
}
function hitsSheet(id) {
  $('sheet').innerHTML = withMask('nw', () => `<h3>Hits</h3><div class="panel" style="margin:8px 0">${portfolio().hits.filter((h) => h.a === id).reverse().map((h, i) => `<div class="li"><div class="grow"><div class="t1">${inr(h.amt)}</div><div class="t2">${dayText(h.d)}${h.saved ? ` · saved ${inr(h.saved)}` : ''}</div></div>${i ? '' : `<button class="pill" data-gm="hitundo:${esc(h.id)}">undo</button>`}</div>`).join('')}</div>
    <div class="btnrow fxbtns"><button class="btn" data-h="close">Close</button></div>`)
  $('sheet').classList.add('on', 'big')
}

// ---- crash drill: the Nifty's real months on your own equity; nothing is saved ----
function drillStart() {
  const eq = (hd.val?.rows || []).filter((r) => r.value > 0 && holdingClass(r) === 'equity').reduce((t, r) => t + r.value, 0)
  return eq > 0 ? { start: eq, own: true } : { start: 100000, own: false }
}
const signPct = (x) => `${x < 0 ? '−' : '+'}${fmt(Math.abs(x) * 100, 0)}%`
function crashHtml() {
  const d = gm.drill
  if (!d) {
    const wait = portfolio().holdings.length > 0 && !hd.val, s = drillStart()
    return `<div class="gx-empty"><b>Could you sit through a crash?</b>${wait ? 'Getting prices…' : s.own ? `Replay a real one on the ${inr(s.start)} you hold in shares and equity funds.` : 'You hold no shares yet, so this uses a pretend ₹1,00,000.'}</div>
      <div class="btnrow">${Object.entries(DRILLS).map(([k, x]) => `<button class="btn primary" data-gm="drill:${k}"${wait ? ' disabled' : ''}>${x.label}</button>`).join('')}</div>
      <div class="note">Your holdings move as the Nifty 50 did, month by month, without dividends. Your own shares could do better or worse.</div>`
  }
  const x = DRILLS[d.k], r = drillRun(x, d.picks, d.start), pct = r.now / (d.start + r.added) - 1, hold = r.hold / d.start - 1
  const top = Math.max(...x.px), low = Math.min(...x.px), line = x.px.slice(0, r.i + 1).map((p, i) => `${(i / (x.px.length - 1) * 300).toFixed(1)},${(84 - (p - low) / (top - low) * 78).toFixed(1)}`).join(' ')
  const chart = `<svg class="drill" viewBox="0 0 300 90" preserveAspectRatio="none" role="img" aria-label="The market so far"><polyline points="${line}" fill="none" stroke="var(--${hold < 0 ? 'down' : 'up'})" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`
  const cls = (v) => v < 0 ? 'down' : 'up', head = `<div class="fbig">${inr(r.now)} <span class="${cls(pct)}" style="font-size:15px">${signPct(pct)}</span></div>`
  if (!r.done) return `<div class="panel hsum" style="margin-top:10px">${sumHead(`Month ${r.i} · ${r.out ? 'you\'re out, in cash' : d.own ? 'your holdings' : 'pretend money'}`)}${head}${chart}<div class="gx-sub">The market is ${signPct(hold)} since the start${r.added ? ` · you added ${inr(r.added)}` : ''}</div></div>
    <div class="btnrow">${(r.out ? [['hold', 'Stay out'], ['buy', 'Buy back']] : [['sell', 'Sell'], ['hold', 'Hold'], ['buy', 'Buy more']]).map(([k, l]) => `<button class="btn" data-gm="pick:${k}">${l}</button>`).join('')}</div>
    <div class="note">Choice ${d.picks.length + 1} of ${x.at.length}. ${r.out ? '' : `"Buy more" adds ${inr(d.start / 10)}; "Sell" sells everything.`}</div>`
  const diff = (r.now - r.added - d.start) - (r.hold - d.start), worst = Math.min(...x.px) / x.px[0] - 1, held = Math.abs(diff) < 1
  return `<div class="panel hsum" style="margin-top:10px">${sumHead(`How it ended · ${x.months}`)}${head}${chart}
      <div class="kv">${kvHtml([['You gained or lost', sinr(r.now - r.added - d.start)], ['Just holding', sinr(r.hold - d.start)], ['Worst point', signPct(worst)], ['Market at the end', signPct(hold)]])}</div></div>
    <div class="gx-lines" style="padding:0 14px 12px"><div><b>${held ? 'The same as holding all the way.' : `${inr(Math.abs(diff))} ${diff > 0 ? 'better' : 'worse'} than just holding.`}</b></div>
      <div class="mute">This was the ${x.label}. The market fell ${fmt(Math.abs(worst) * 100, 0)}% at its worst month-end${hold < 0 ? `, and after ${r.i} months was still ${fmt(-hold * 100, 0)}% down` : ` and ended ${fmt(hold * 100, 0)}% up`}.</div></div>
    <div class="btnrow"><button class="btn" data-gm="drillend">Done</button><button class="btn primary" data-gm="drill:${d.k}">Try again</button></div>
    <div class="note">One past crash, not a forecast: the next one will fall and recover differently.</div>`
}

// ---- guess your week ----
function guessHtml() {
  const pf = portfolio(), g = guessNow(), l = g.last
  const big = l && l.days && l.miss > l.amt * 0.25, near = l && Math.abs(l.miss) <= l.amt * 0.1
  return `${l ? `<div class="panel hsum" style="margin-top:10px">${sumHead(l.w === g.week ? 'This week' : `Week of ${dayText(l.w)}`)}${!l.days ? '<div class="fbig">No spending logged</div><div class="gx-sub">Log what you spend each day to see how close you were.</div>'
      : `<div class="fbig ${big ? 'down' : near || l.miss <= 0 ? 'up' : ''}">${near ? 'Spot on' : l.miss > 0 ? `${inr(l.miss)} went unnoticed` : `${inr(-l.miss)} less than you thought`}</div>
      <div class="kv">${kvHtml([['You guessed', inr(l.amt)], ['You spent', inr(l.actual)]])}</div><div class="gx-sub">${l.days} of 7 days logged</div>`}</div>` : ''}
    ${g.open ? `<div class="sec">This week</div><div class="panel gx-panel"><div class="gx-name">What will this week's spending come to?</div><div class="gx-sub">Revealed Sunday at 6 pm. Until then Goals covers the week's total.</div>
      <div style="display:flex;gap:8px;margin-top:12px"><input class="in" id="gwamt" inputmode="decimal" aria-label="Your guess in rupees" placeholder="${g.mine != null && hidden() ? '₹ ••••' : 'e.g. 5000'}" value="${g.mine != null && !hidden() ? g.mine : ''}" style="flex:1;min-width:0"><button class="btn primary" data-gm="guess" style="flex:none">${g.mine != null ? 'Change' : 'Guess'}</button></div></div>`
      : `<div class="gx-empty"><b>${l?.w === g.week ? 'A new week starts tomorrow' : 'This week is over'}</b>Come back on Monday to guess the next one.</div>`}
    ${pf.guess.on ? '<div class="btnrow"><button class="btn" data-gm="guessoff">Stop playing</button></div>' : ''}`
}

// ---- small habit, big number ----
const bigText = (v) => v >= 1e7 ? `₹${fmt(v / 1e7, 2)} crore` : v >= 1e5 ? `₹${fmt(v / 1e5, 1)} lakh` : `₹${fmt(v, 0)}`
function habitHtml() {
  const h = gm.habit ||= { amt: 100, yrs: 20, rate: 10 }, row = (id, label, min, max, step) => `<label class="wi-l" for="hb${id}">${label}<b id="hb${id}t"></b></label><input class="wi" type="range" id="hb${id}" min="${min}" max="${max}" step="${step}" value="${h[id]}">`
  return `<div class="panel gx-panel" style="margin-top:10px"><div id="hbout" class="gx-ask wi-out" aria-live="polite" style="padding-top:0"></div>${row('amt', 'Every day', 10, 1000, 10)}${row('yrs', 'For', 1, 40, 1)}${row('rate', 'Growing at', 1, 15, 0.5)}</div>
    <div class="note">Invested once a month. Returns aren't guaranteed.</div>`
}
function habitOut() {
  const h = gm.habit, r = habit(h.amt, h.yrs, h.rate), infl = plan().inflation, t = { amt: `₹${fmt(h.amt, 0)}`, yrs: `${h.yrs} year${h.yrs === 1 ? '' : 's'}`, rate: `${h.rate}% a year` }
  for (const k of Object.keys(t)) { $(`hb${k}t`).textContent = t[k]; $(`hb${k}`).setAttribute('aria-valuetext', t[k]) }
  $('hbout').innerHTML = `<p><b>${bigText(r.worth)}</b>${bigText(r.put)} put in, ${bigText(r.worth - r.put)} of growth</p><p>Worth ${bigText(r.worth / Math.pow(1 + infl / 100, h.yrs))} in today's money, at ${infl}% inflation</p>`
}

// ---- inflation race: what ₹100 became, year by year ----
function raceFd() {
  const fds = portfolio().assets.filter((a) => a.kind === 'fd' && a.rate > 0 && a.value > 0), t = fds.reduce((n, a) => n + a.value, 0)
  return t ? { rate: fds.reduce((n, a) => n + a.rate * a.value, 0) / t, own: true } : { rate: plan().returns.debt[0], own: false }
}
function raceHtml() {
  const fd = raceFd(), lanes = [['stocks', 'Stocks'], ['gold', 'Gold'], ['fd', `${fd.own ? 'Your FD' : 'An FD'} at ${fmt(fd.rate, 1)}%`], ['prices', 'Prices']], n = RACE.cpi.length
  return `<div class="panel gx-panel" style="margin-top:10px"><div class="gx-top"><div><div class="gx-sub" style="margin:0">₹100 from the start of ${RACE.from + 1}</div><div class="fbig" id="rcyear"></div></div><button class="btn" data-gm="race" id="rcplay" style="flex:none">Race</button></div>
      <div class="race">${lanes.map(([k, l]) => `<div id="rc-${k}"><div class="gx-nums"><span>${l}</span><b></b></div><div class="race-b"><i></i></div><div class="gx-sub"></div></div>`).join('')}</div>
      <label class="wi-l" for="rcyr">Year</label><input class="wi" type="range" id="rcyr" min="0" max="${n}" step="1" value="${gm.race}"></div>
    <div class="note">Anything behind prices that year lost value, even if its number grew. Stocks: Nifty 50, without dividends. Gold: a gold ETF. Prices: India's consumer inflation (World Bank). The FD is at ${fd.own ? 'your average rate' : 'your plan\'s debt return'} every year, before tax; real rates changed.</div>`
}
function raceOut() {
  if (!$('rcyr')) return
  const fd = raceFd().rate, r = raceAt(gm.race, fd), end = raceAt(RACE.cpi.length, fd), max = Math.max(...['stocks', 'gold', 'fd', 'prices'].map((k) => end[k].now))
  $('rcyear').textContent = gm.race ? `End of ${r.year}` : 'The start'; $('rcyr').value = gm.race; $('rcyr').setAttribute('aria-valuetext', $('rcyear').textContent); $('rcplay').textContent = gm.play ? 'Stop' : 'Race'
  for (const k of ['stocks', 'gold', 'fd', 'prices']) {
    const el = $(`rc-${k}`), x = r[k], behind = k !== 'prices' && x.pct != null && x.pct < r.prices.pct
    el.className = behind ? 'behind' : k === 'prices' ? 'prices' : ''
    el.querySelector('b').textContent = `₹${fmt(x.now, 0)}`; el.querySelector('i').style.transform = `scaleX(${Math.min(1, x.now / max)})`
    el.querySelector('.gx-sub').textContent = x.pct == null ? '\u00a0' : `${x.pct < 0 ? '−' : '+'}${fmt(Math.abs(x.pct), 1)}% that year${k === 'prices' ? '' : behind ? ': lost value' : ': beat prices'}`
  }
}
function racePlay() {
  clearInterval(gm.play)
  if (gm.play) { gm.play = 0; return raceOut() }
  gm.race = 0
  gm.play = setInterval(() => {
    if (!$('rcyr')) { clearInterval(gm.play); gm.play = 0; return }
    gm.race++
    if (gm.race >= RACE.cpi.length) { clearInterval(gm.play); gm.play = 0 }
    raceOut()
  }, 900)
  raceOut()
}

// ---- your year in money: in January it's still last year's ----
const storyYear = () => +todayIST().slice(0, 4) - (todayIST().slice(5, 7) === '01' ? 1 : 0)
const storyOver = () => todayIST().slice(5, 7) === '12' || todayIST().slice(5, 7) === '01'
/** On Goals in December and January. */
const yearCard = () => !storyOver() ? '' : `<button class="panel gx-card" data-push="games/year"><div class="gx-name">Your ${storyYear()} in money</div><div class="gx-sub">Your best month, longest streak and what you skipped ›</div></button>`
function yearSlides() {
  const y = yearStory(portfolio(), storyYear(), todayIST(), jobState().nwHist || {}), perDay = freedomNow().perDay, up = y.worth ? y.worth.to - y.worth.from : 0
  const mon = (m, f = { month: 'long' }) => new Date(`${m}-01T00:00:00+05:30`).toLocaleDateString('en-IN', f), out = [
    y.saved ? ['You put away', inr(y.saved), 'into savings and investments'] : null,
    y.best ? ['Your best month', mon(y.best.m), `${inr(y.best.amt)} put away`] : null,
    y.streak ? ['Your longest streak', monthsText(y.streak), y.streak > 1 ? 'of saving in a row' : 'of saving. Two in a row is next'] : null,
    y.skips ? ['You skipped', inr(y.skipped), `${y.skips} thing${y.skips === 1 ? '' : 's'} you didn't buy${perDay && !hidden() ? `: ${daysText(y.skipped / perDay).toLowerCase()} of freedom` : ''}`] : null,
    y.envelopes ? ['Envelopes opened', String(y.envelopes), 'out of 100'] : null,
    y.interest ? ['Interest saved', inr(y.interest), 'by paying loans early'] : null,
    y.worth ? ['Your net worth', sinr(up), `since ${mon(y.worth.since, { month: 'long', year: 'numeric' })}`] : null,
  ].filter(Boolean)
  return [[storyOver() ? 'Your year in money' : 'Your year so far', String(y.year), out.length ? 'Tap to see it' : 'Nothing recorded yet. Confirm a saving, add money or skip a wish, and it shows here'], ...out]
}
function yearHtml() {
  const s = yearSlides(), i = gm.slide = Math.max(0, Math.min(gm.slide, s.length - 1)), [a, b, c] = s[i]
  return `<div class="gx-head" style="padding-top:12px"><span>${i + 1} of ${s.length}</span>${eyeBtn()}</div><div class="story"><div class="story-p">${s.map((_, n) => `<i class="${n <= i ? 'on' : ''}"></i>`).join('')}</div>
    <div class="story-c" aria-live="polite"><span>${a}</span><b>${b}</b><span>${c}</span></div>
    <button class="story-l" data-gm="slide:-1" aria-label="Back"${i ? '' : ' disabled'}></button><button class="story-r" data-gm="slide:1" aria-label="Next"${i < s.length - 1 ? '' : ' disabled'}></button></div>`
}

// ---- net worth levels: badges on Net worth (things you own don't count, as for the target) ----
const levelText = (a) => a >= 1e7 ? `₹${a / 1e7} crore` : `₹${a / 1e5} lakh`
function levelWorth() {
  const pf = portfolio()
  if (pf.holdings.length && !hd.val) return null
  const n = netWorth(hd.val?.rows || [], pf.assets, todayIST(), rp.gold)
  return n.total - n.things
}
/** Hands out badges newly earned; the first look gives the ones already passed, without a fuss. */
function checkLevels() {
  const nw = levelWorth(), pf = portfolio()
  if (nw == null || sheetOn()) return
  const had = pf.levels, fresh = LEVELS.filter((a) => nw >= a && !had?.some((x) => x.a === a))
  if ((had && !fresh.length) || (!had && !pf.holdings.length && !pf.assets.length)) return
  if (!savePortfolio({ ...pf, levels: [...(had || []), ...fresh.map((a) => ({ a, on: had ? todayIST() : null }))] })) return
  if (current.name === 'holdings') renderHoldings()
  if (!had || pf.hideNw) return
  $('sheet').innerHTML = `<div class="lvl-up"><div class="lvl on">${levelText(fresh.at(-1)).replace(' ', '<br>')}</div><h3>You reached ${levelText(fresh.at(-1))}</h3><div class="mute">A new net worth badge</div></div><div class="btnrow fxbtns"><button class="btn primary" data-h="close">Nice</button></div>`
  $('sheet').classList.add('on', 'big')
}
function levelsHtml() {
  setTimeout(checkLevels)
  const had = portfolio().levels, nw = levelWorth()
  if (hidden() || !had) return '' // a badge says how much
  const next = LEVELS.find((a) => !had.some((x) => x.a === a)), from = Math.max(0, ...had.map((x) => x.a)), pct = next && nw != null ? Math.max(0, Math.min(100, (nw - from) / (next - from) * 100)) : 100
  return `<div class="sec" id="set-levels">Levels<span class="act mute">${had.length} of ${LEVELS.length}</span></div><div class="panel gx-panel"><div class="lvls">${LEVELS.map((a) => { const x = had.find((y) => y.a === a)
    return `<div class="lvl${x ? ' on' : ''}" role="img" aria-label="${levelText(a)}: ${x ? `reached${x.on ? ` ${dayText(x.on)}` : ''}` : 'not yet'}">${levelText(a).replace(' ', '<br>')}</div>` }).join('')}</div>
    ${next && nw != null ? `<div class="gx-bar"><i style="width:${pct}%"></i></div><div class="gx-sub">${nw >= next ? '' : `${inr(next - nw)} to ${levelText(next)}`}</div>` : ''}</div>`
}

// ---- payday split: salary into jars (a plan only) ----
const jarList = () => [{ k: 'bills', name: 'Bills' }, ...plan().goals.map((g) => ({ k: `g:${g.name}`, name: g.name })), { k: 'savings', name: 'Savings' }, { k: 'fun', name: 'Fun' }].filter((x, i, a) => a.findIndex((y) => y.k === x.k) === i && (x.k.startsWith('g:') || !a.some((y) => y.k.startsWith('g:') && y.name.trim().toLowerCase() === x.k))) // a goal called Savings is the Savings jar
function splitNow() {
  const s = portfolio().split || { salary: plan().income || 0, jars: [] }, jars = jarList().map((j) => ({ ...j, amt: s.jars.find((x) => x.k === j.k)?.amt || 0 }))
  const left = Math.round(s.salary - jars.reduce((t, j) => t + j.amt, 0))
  return { salary: s.salary, jars, left, note: Math.max(0, Math.min(left, Math.max(1, Math.round(s.salary * gm.size / 100)))) }
}
function splitHtml() {
  const s = splitNow(), pd = portfolio().payday
  return `<div class="panel hsum" style="margin-top:10px">${sumHead(s.left < 0 ? 'More than your salary' : 'Left to split')}<div class="fbig ${s.left < 0 ? 'down' : s.salary && !s.left ? 'up' : ''}">${!s.salary ? '—' : s.left === 0 ? 'All split' : inr(Math.abs(s.left))}</div>
      <div class="fxh">Salary (₹ a month)</div><input class="in hin" id="gmsal" inputmode="decimal" placeholder="${s.salary && hidden() ? '₹ •••• (unchanged)' : 'e.g. 60000'}" value="${s.salary && !hidden() ? s.salary : ''}"></div>
    ${s.salary ? `<div class="pile">${s.note > 0 ? `<div id="gmnote" class="money" aria-hidden="true">${inr(s.note)}</div>` : ''}<div class="grow"><div class="seg">${[10, 5, 1].map((n) => `<button data-gm="size:${n}" class="${gm.size === n ? 'on' : ''}">${n}%</button>`).join('')}</div></div></div>
    <div class="jars">${s.jars.map((j, i) => `<div class="jar" data-jar="${i}"><i style="transform:scaleY(${Math.min(1, j.amt / s.salary)})"></i><button class="jar-in" data-gm="jar:${i}" aria-label="Add ${inr(s.note)} to ${esc(j.name)}"><span class="gx-name">${esc(j.name)}</span><b>${inr(j.amt)}</b><span class="mute">${fmt(j.amt / s.salary * 100, 0)}%</span></button>
      ${j.amt ? `<button class="jar-less" data-gm="jarless:${i}" aria-label="Take some out of ${esc(j.name)}">−</button>` : ''}</div>`).join('')}</div>
    <div class="note">Drag the note into a jar, or tap a jar.</div>
    <div class="btnrow"><button class="btn" data-gm="jarclear">Empty the jars</button><button class="btn" data-p="payday">${pd ? `Payday: day ${pd.day}` : 'Remind me on payday'}</button></div>` : '<div class="note">Type your salary to start.</div>'}`
}
function setJar(i, by) {
  const s = splitNow(), amt = Math.max(0, s.jars[i].amt + by)
  const pf = portfolio()
  if (savePortfolio({ ...pf, split: { salary: s.salary, jars: s.jars.map((j, n) => ({ k: j.k, amt: n === i ? amt : j.amt })).filter((j) => j.amt > 0) } })) renderGames()
}
// the note follows the finger; dropped outside a jar it goes back
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest?.('#gmnote')
  if (!el || gm.drag) return
  e.preventDefault(); gm.drag = { el, id: e.pointerId, x: e.clientX, y: e.clientY }
  try { el.setPointerCapture(e.pointerId) } catch {}
  el.classList.add('held')
})
const jarUnder = (e) => document.elementFromPoint?.(e.clientX, e.clientY)?.closest('.jar')
document.addEventListener('pointermove', (e) => {
  const d = gm.drag
  if (!d || e.pointerId !== d.id) return
  d.el.style.transform = `translate(${e.clientX - d.x}px, ${e.clientY - d.y}px)`
  const j = jarUnder(e)
  for (const x of document.querySelectorAll('.jar')) x.classList.toggle('over', x === j)
})
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, (e) => {
  const d = gm.drag
  if (!d || e.pointerId !== d.id) return
  gm.drag = null
  const j = ev === 'pointerup' && d.el.isConnected ? jarUnder(e) : null
  d.el.classList.remove('held'); d.el.style.transform = ''
  for (const x of document.querySelectorAll('.jar')) x.classList.remove('over')
  if (j) setJar(+j.dataset.jar, splitNow().note)
})
document.addEventListener('input', (e) => {
  const id = e.target.id
  if (id === 'bamt') hitOut()
  else if (['hbamt', 'hbyrs', 'hbrate'].includes(id)) { gm.habit[id.slice(2)] = +e.target.value; habitOut() }
  else if (id === 'rcyr') { clearInterval(gm.play); gm.play = 0; gm.race = +e.target.value; raceOut() }
  else if (id === 'wkpay' || id === 'wkhrs') workOut()
})
document.addEventListener('change', (e) => {
  if (e.target.id !== 'gmsal') return
  const v = parseNum(e.target.value), pf = portfolio(), s = splitNow()
  if (!(v > 0)) return
  // after the tap that moved the focus here: redrawing at once would swallow it
  if (savePortfolio({ ...pf, split: { salary: v, jars: s.jars.filter((j) => j.amt > 0).map(({ k, amt }) => ({ k, amt })) } })) setTimeout(renderGames, 150)
})

function gmTap(el) {
  const [k, v] = el.dataset.gm.split(/:(.*)/s), pf = portfolio(), today = todayIST()
  const save = (patch) => { if (!savePortfolio({ ...pf, ...patch })) return false; closeSheet(); renderGames(); return true }
  const e = pf.envelopes || { seed: Math.floor(Math.random() * 1e9) + 1, open: [] }
  switch (k) {
    case 'env': case 'envany': {
      if (!pf.envelopes) savePortfolio({ ...pf, envelopes: e }) // the shuffle is fixed from the first tap
      const open = new Set(e.open.map((x) => x.n)), shut = envelopeOrder(e.seed).map((n, i) => open.has(n) ? -1 : i).filter((i) => i >= 0)
      return shut.length ? envSheet(k === 'env' ? +v : shut[Math.floor(Math.random() * shut.length)]) : undefined
    }
    case 'envto': gm.to = v || null; for (const b of el.parentNode.children) b.classList.toggle('on', b === el); return
    case 'envsave': {
      const n = gm.env
      if (e.open.some((x) => x.n === n)) return closeSheet()
      const open = [...e.open, { n, d: today, to: gm.to }]
      if (save({ envelopes: { ...e, open }, ...(gm.to ? { assets: pf.assets.map((a) => a.id === gm.to ? { ...a, adds: [...(a.adds || []), { d: today, amt: n * 10, sip: false }] } : a) } : {}) })) toast(open.length === 100 ? 'All 100 done: ₹50,500 saved!' : `₹${fmt(n * 10, 0)} saved`)
      return
    }
    case 'envopen': return envOpenSheet(+v)
    case 'envundo': {
      const x = e.open.find((y) => y.n === gm.env)
      return x && save({ envelopes: { ...e, open: e.open.filter((y) => y !== x) }, assets: pf.assets.map((a) => {
        if (!x.to || a.id !== x.to) return a
        const i = (a.adds || []).map((y) => !y.sip && y.d === x.d && y.amt === x.n * 10).lastIndexOf(true)
        return { ...a, adds: (a.adds || []).filter((_, j) => j !== i) }
      }) })
    }
    case 'envagain': return save({ envelopes: { seed: Math.floor(Math.random() * 1e9) + 1, open: [] } })
    case 'hit': return hitSheet(v)
    case 'hits': return hitsSheet(v)
    case 'hitsave': {
      const a = pf.assets.find((x) => x.id === gm.loan), amt = parseNum($('bamt').value)
      if (!a || !(amt > 0)) return toast('Type what you paid')
      if (amt > a.value + 0.5) return toast('That\'s more than the loan')
      const s = loanHit(a, amt), left = Math.max(0, a.value - s.amt)
      if (save({ hits: [...pf.hits, { id: `h${Date.now().toString(36)}`, a: a.id, d: today, amt: s.amt, saved: s.saved, hp: a.value }], assets: pf.assets.map((x) => x.id === a.id ? { ...x, value: left } : x) })) toast(left <= 0 ? `${a.name} is defeated!` : 'Hit!')
      return
    }
    case 'hitundo': { const h = pf.hits.find((x) => x.id === v); return h && save({ hits: pf.hits.filter((x) => x !== h), assets: pf.assets.map((x) => x.id === h.a ? { ...x, value: x.value + h.amt } : x) }) }
    case 'drill': gm.drill = { k: v, picks: [], ...drillStart() }; renderGames(); return window.scrollTo(0, 0)
    case 'pick': gm.drill.picks.push(v); return renderGames()
    case 'drillend': gm.drill = null; return renderGames()
    case 'guess': {
      const amt = parseNum($('gwamt').value), g = guessNow()
      if (!(amt > 0)) return toast('Type your guess')
      if (!g.open) return renderGames()
      if (save({ guess: { on: true, weeks: [...pf.guess.weeks.filter((x) => x.w !== g.week), { w: g.week, amt }] } })) toast('Guess saved. Revealed Sunday at 6 pm')
      return
    }
    case 'guessoff': return save({ guess: { ...pf.guess, on: false } })
    case 'race': return racePlay()
    case 'slide': gm.slide += +v; return renderGames()
    case 'size': gm.size = +v; return renderGames()
    case 'jar': { const n = splitNow().note; return n > 0 ? setJar(+v, n) : toast('Nothing left to split') }
    case 'jarless': return setJar(+v, -Math.max(1, Math.round(splitNow().salary * gm.size / 100)))
    case 'jarclear': return save({ split: { salary: splitNow().salary, jars: [] } })
  }
}
