// The Algos tab: the algos Stoklore runs on the user's laptop (docs/algos.md), drawn by this app. Data comes from
// the laptop's /api/algos through MainActivity.laptopApi (its address and sign-in are LaptopActivity's), and is
// the laptop's: every string from it is escaped. Paper money only; nothing here can place a real order.
const al = { s: null, h: null, err: null, code: 0, view: 'now', busy: '', timer: 0 }
const AL_AWAKE = ['preparing', 'running', 'stopping']
const AL_VIEWS = [['now', 'Now'], ['positions', 'Positions'], ['trades', 'Trades'], ['activity', 'Activity'], ['server', 'Server']]

const lapi = (method, path, body) => new Promise((resolve) => {
  if (!window.Native?.laptopApi) return resolve({ status: 0, body: 'Open this inside the app.' })
  const id = String(++nextReq); pending.set(id, resolve); Native.laptopApi(id, method, path, body ? JSON.stringify(body) : '')
})
const alClock = (t) => new Date(t * 1000).toISOString().slice(11, 16)
const alMoney = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}₹${fmt(Math.abs(v), 0)}`
const alTone = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : 'mute')

// same words as the laptop's phone screen (frontend/src/lib/algos.ts badge)
function alBadge(a, now) {
  const l = a.live
  if (a.status === 'off') return a.error ? ["Didn't start", 'down'] : ['Off', 'mute']
  if (a.status === 'preparing') return ['Getting ready', 'mute']
  if (a.status === 'stopping') return ['Closing everything', 'warn']
  if (a.status === 'crashed') return ['Stopped by itself', 'down']
  if (a.status === 'done') return ['Finished for today', 'mute']
  if (l && now - l.t > 20) return ['Not responding', 'down']
  if (l?.halted) return ['Closed for today', 'mute']
  if (a.pausing) return ['Paused', 'warn']
  return now % 86400 < 9 * 3600 + 15 * 60 ? ['Waiting for 09:15', 'mute'] : ['Running', 'up']
}

async function alLoad() {
  const r = await lapi('GET', '/api/algos')
  al.code = r.status
  if (r.status === 200) { try { al.s = JSON.parse(r.body); al.err = null } catch { al.err = 'The laptop sent something unreadable' } }
  else al.err = r.status === -1 ? 'setup' : r.status === 401 ? 'signin' : r.status >= 502 ? 'Stoklore isn’t running on the laptop. On it, run ./scripts/run.sh --phone' : r.status ? `The laptop answered with error ${r.status}` : 'offline'
  if (al.view === 'server') { const h = await lapi('GET', '/api/algos/health'); if (h.status === 200) try { al.h = JSON.parse(h.body) } catch { /* next poll */ } }
  if (current.name === 'algos') renderAlgos()
}

async function alDo(label, path, body, ok) {
  al.busy = label; renderAlgos()
  const r = await lapi('POST', path, body)
  al.busy = ''
  if (r.status === 200) { try { al.s = JSON.parse(r.body) } catch { /* the next poll fixes it */ } if (ok) toast(ok) }
  else { let d = ''; try { d = JSON.parse(r.body).detail } catch { d = r.body } toast(String(d || `Error ${r.status}`).slice(0, 160)) }
  closeSheet(); renderAlgos(); alPoll() // what it does next shows within 2 s
}

function algosScreen() {
  setTop({ title: 'Algos', right: refreshBtn() })
  current.refresh = () => alLoad()
  renderAlgos(); alPoll()
}

// Every 2 s while one is getting ready or closing (it changes within seconds), else every 10 s. One timer only.
function alPoll() {
  clearTimeout(al.timer)
  if (current.name !== 'algos') return
  if (!document.hidden) alLoad() // a redraw touches the page and its own sheet only, never a form being typed in
  const quick = al.s?.algos.some((a) => a.status === 'preparing' || a.status === 'stopping')
  al.timer = setTimeout(alPoll, quick ? 2000 : 10000)
}

// What the open sheet holds, by its content: another screen's card can be open in the same sheet
const alSheetIs = (sel) => (sheetOn() ? $('sheet').querySelector(sel) : null)

function alState(icon, title, text, buttons) {
  return `<div class="al-state"><div class="al-ill">${icon}</div><h3>${title}</h3><p>${text}</p><div class="btnrow">${buttons}</div></div>`
}

function renderAlgos() {
  if (current.name !== 'algos') return
  const s = al.s
  if (!s && al.err === 'setup') { view.innerHTML = alState('💻', 'Run algos from your laptop', 'Stoklore on your laptop runs the strategies with pretend money. This tab watches and controls them over Tailscale.', '<button class="btn primary" data-al="address">Set laptop address</button>'); return }
  if (al.err === 'signin') { view.innerHTML = alState('🔑', 'Sign in to your laptop once', 'Sign in on the laptop’s page; this tab uses the same sign-in from then on.', '<button class="btn primary" data-al="signin">Sign in</button>'); return }
  if (!s && al.err) { view.innerHTML = alState('📡', 'Can’t reach your laptop', al.err === 'offline' ? 'Check that Tailscale is on, on this phone, and the laptop is awake with Stoklore running. Algos already running keep trading.' : esc(al.err), '<button class="btn" data-al="tailscale">Open Tailscale</button><button class="btn primary" data-al="retry">Retry</button>'); return }
  if (!s) { view.innerHTML = '<div class="state">Asking your laptop…</div>'; return }
  const pills = `<div class="al-pills">${AL_VIEWS.map(([k, l]) => `<button data-al="view" data-v="${k}" class="${al.view === k ? 'on' : ''}">${l}</button>`).join('')}</div>`
  const stale = al.err ? `<div class="err">Can’t reach the laptop right now: this may be old.</div>` : ''
  view.innerHTML = pills + stale + ({ now: alNow, positions: alPositions, trades: alTrades, activity: alActivity, server: alServer })[al.view](s)
  const open = alSheetIs('[data-alsheet]')
  if (open) alSheet(open.dataset.alsheet)
}

const alHeld = (s) => s.algos.flatMap((a) => (a.live?.positions ?? []).map(([sym, qty, avg, last, tin, stop, target]) => ({ algo: a.strategy, sym, qty, avg, last, tin, stop, target, pnl: qty * (last - avg) })))
const alDone = (s) => s.algos.flatMap((a) => (a.live?.trades ?? []).map(([sym, at, out, qty, pin, pout, pnl]) => ({ algo: a.strategy, sym, at, out, qty, pin, pout, pnl }))).sort((x, y) => y.out - x.out)

function alLine(done) {
  if (done.length < 2) return ''
  const pts = [...done].reverse().reduce((acc, r) => [...acc, acc[acc.length - 1] + r.pnl], [0])
  const lo = Math.min(...pts), span = Math.max(...pts) - lo || 1
  const d = 'M' + pts.map((v, i) => `${(i / (pts.length - 1)) * 300},${40 - ((v - lo) / span) * 36}`).join(' L')
  const c = pts[pts.length - 1] >= 0 ? 'var(--up)' : 'var(--down)'
  return `<svg viewBox="0 0 300 44" preserveAspectRatio="none" class="al-line" aria-hidden="true"><path d="${d} V44 H0Z" fill="${c}" opacity=".1"/><path d="${d}" fill="none" stroke="${c}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`
}

function alNow(s) {
  const lives = s.algos.map((a) => a.live).filter(Boolean)
  const pnl = lives.reduce((t, l) => t + l.pnl, 0), orders = lives.reduce((t, l) => t + l.orders, 0)
  const held = alHeld(s), done = alDone(s), wins = done.filter((r) => r.pnl > 0).length
  const on = s.algos.filter((a) => AL_AWAKE.includes(a.status)), running = on.filter((a) => a.status === 'running')
  const paused = running.length > 0 && running.every((a) => a.pausing)
  const free = on.some((a) => a.free)
  const notes = [
    s.battery && !s.battery.plugged ? `<div class="err">The laptop isn’t charging. If the battery runs out, the algos stop and nothing closes their trades.</div>` : '',
    free ? `<div class="al-note">🔑 <span><b>Free prices, ~5 s behind.</b> No valid Dhan login, so stops and targets may fill a little late.</span></div>` : '',
    s.auto_warning ? `<div class="al-note">⏰ <span>${esc(s.auto_warning)}</span></div>` : '',
  ].join('')
  return `${notes}<div class="al-hero">
      <div class="al-k"><span>Today · pretend money</span><span>${orders} orders</span></div>
      <div class="al-big ${lives.length ? alTone(pnl) : 'mute'}">${lives.length ? alMoney(pnl) : '₹0'}</div>
      ${s.closed ? `<div class="al-k">${esc(s.closed)}</div>` : ''}
      ${alLine(done)}
      <div class="al-stats"><div>Open<b>${held.length}</b></div><div>Won<b>${done.length ? `${wins} of ${done.length}` : '—'}</b></div><div>In use<b>${held.length ? '₹' + fmt(held.reduce((t, h) => t + Math.abs(h.qty * h.avg), 0), 0) : '—'}</b></div></div>
    </div>
    <div class="sec"><span>Algos</span><span class="act">${running.length} running</span></div>
    <div class="panel">${s.algos.map((a) => alRow(a, s)).join('') || '<div class="state">No strategies on the laptop</div>'}</div>
    ${on.length ? `<div class="btnrow" style="margin-top:10px"><button class="btn" data-al="pause-all" data-v="${paused ? '' : '1'}" ${running.length && !al.busy ? '' : 'disabled'}>${paused ? 'Allow all' : 'Pause all'}</button><button class="btn al-danger" data-al="stop-all-ask" ${al.busy ? 'disabled' : ''}>Stop all</button></div>` : ''}
    <div class="sec"><span>Laptop</span></div>
    <div class="panel"><div class="li"><div class="grow"><div class="t1">${al.err ? 'Can’t reach it' : s.awake ? 'Kept awake until 15:35' : 'On'}</div><div class="t2">${s.battery ? `${s.battery.plugged ? 'Plugged in' : 'On battery'} · ${s.battery.percent}%` : ''}</div></div></div></div>
    <p class="note" style="padding:8px 10px">Paper only: the laptop never sends an order to the broker. To set up an algo, change its stocks or drag its stop and target, use <button class="al-link" data-al="signin">the laptop’s screen</button>.</p>`
}

function alCan(a, s) { return !s.closed && a.settings && !AL_AWAKE.includes(a.status) && a.status !== 'done' }

function alRow(a, s) {
  const [b, t] = alBadge(a, s.now), held = (a.live?.positions ?? []).map((p) => p[0])
  const run = a.status === 'running' && !a.live?.halted
  const quick = run ? `<button class="al-q${a.pausing ? '' : ' pause'}" data-al="pause" data-v="${esc(a.strategy)}" aria-label="${a.pausing ? 'Allow new trades' : 'Pause new trades'}" ${al.busy ? 'disabled' : ''}>${a.pausing ? '▶' : '<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><rect x="2" y="1" width="3" height="10" rx="1"/><rect x="7" y="1" width="3" height="10" rx="1"/></svg>'}</button>`
    : alCan(a, s) ? `<button class="al-q" data-al="start" data-v="${esc(a.strategy)}" aria-label="Start" ${al.busy ? 'disabled' : ''}>▶</button>` : ''
  return `<div class="li al-row"><button class="al-open" data-al="open" data-v="${esc(a.strategy)}">
      <span class="al-av"><b>${esc(a.strategy.slice(0, 2).toUpperCase())}</b><i class="${t}"></i></span>
      <span class="grow"><span class="t1">${esc(a.strategy)} <span class="al-tag">PAPER</span>${a.free && AL_AWAKE.includes(a.status) ? ' <span class="al-tag free">FREE PRICES</span>' : ''}</span>
      <span class="t2">${b}${held.length ? ` · holds ${esc(held.join(', '))}` : ''}${a.auto ? ' · auto' : ''}</span></span>
      <span class="r"><span class="t1 ${a.live ? alTone(a.live.pnl) : 'mute'}">${a.live ? alMoney(a.live.pnl) : '—'}</span>${a.settings ? `<span class="t2">${esc(a.settings.interval)} · ${a.settings.symbols.length} stocks</span>` : ''}</span>
    </button>${quick}</div>`
}

function alPositions(s) {
  const h = alHeld(s)
  if (!h.length) return '<div class="state">Nothing held right now. Stocks an algo buys show here, with their profit or loss.</div>'
  const pnl = h.reduce((t, r) => t + r.pnl, 0)
  return `<div class="al-hero"><div class="al-k"><span>Open P&amp;L</span><span>${h.length} open</span></div><div class="al-big ${alTone(pnl)}">${alMoney(pnl)}</div></div>
    <div class="panel">${h.map((r) => `<div class="li"><div class="grow"><div class="t1">${esc(r.sym)} <span class="mute" style="font-weight:400">${esc(r.algo)}</span></div>
      <div class="t2">${r.qty > 0 ? 'Bought' : 'Sold short'} ${Math.abs(r.qty)} at ${fmt(r.avg, 2)} · now ${fmt(r.last, 2)}${r.tin ? ` · since ${alClock(r.tin)}` : ''}</div>
      <div class="t2">${r.stop ? `Stop ${fmt(r.stop, 2)}` : 'No stop'} · ${r.target ? `target ${fmt(r.target, 2)}` : 'no target'}</div></div>
      <div class="r"><div class="t1 ${alTone(r.pnl)}">${alMoney(r.pnl)}</div><div class="t2 ${alTone(r.pnl)}">${((r.pnl / Math.abs(r.qty * r.avg)) * 100).toFixed(2)}%</div></div></div>`).join('')}</div>`
}

function alTrades(s) {
  const t = alDone(s)
  if (!t.length) return '<div class="state">No finished trades today. A trade shows here once it’s closed, with what it made or lost.</div>'
  const pnl = t.reduce((x, r) => x + r.pnl, 0), wins = t.filter((r) => r.pnl > 0).length
  return `<div class="al-hero"><div class="al-k"><span>Made today</span><span>${wins} won · ${t.length - wins} lost</span></div><div class="al-big ${alTone(pnl)}">${alMoney(pnl)}</div>${alLine(t)}</div>
    <div class="panel">${t.map((r) => `<div class="li"><div class="grow"><div class="t1">${esc(r.sym)} <span class="mute" style="font-weight:400">${esc(r.algo)}</span></div>
      <div class="t2">${r.qty > 0 ? 'Long' : 'Short'} ${Math.abs(r.qty)} · ${fmt(r.pin, 2)} → ${fmt(r.pout, 2)} · ${r.at ? alClock(r.at) + '–' : 'until '}${alClock(r.out)}</div></div>
      <div class="r"><div class="t1 ${alTone(r.pnl)}">${alMoney(r.pnl)}</div></div></div>`).join('')}</div>`
}

// GET /api/algos/health (app/services/health.py): ok true = fine, false = a problem, null = just so you know
function alServer() {
  const h = al.h
  if (!h) return '<div class="state">Checking the server…</div>'
  const dot = (ok) => `<span class="al-dot ${ok === false ? 'down' : ok ? 'up' : 'mute'}"></span>`
  return `<div class="panel"><div class="li">${dot(h.ok)}<div class="grow"><div class="t1">${h.ok ? 'All good' : 'Something needs a look'}</div><div class="mute">${esc(h.host)}${h.uptime ? ` · up ${esc(h.uptime)}` : ''} · checked ${new Date(h.checked * 1000).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div></div></div></div>
  <div class="panel">${h.checks.map((c) => `<div class="li">${dot(c.ok)}<div class="grow" style="white-space:normal"><div class="t1">${esc(c.name)}</div><div class="mute">${esc(c.detail)}</div></div></div>`).join('')}</div>`
}

function alActivity(s) {
  const rows = [
    ...(s.actions ?? []).map((x) => ({ t: x.t, text: `${x.who === 'auto' ? 'Auto' : 'You'}: ${x.what}` })),
    ...alDone(s).map((r) => ({ t: r.out, text: `${r.algo} closed ${r.sym}`, pnl: r.pnl })),
    ...alHeld(s).filter((r) => r.tin).map((r) => ({ t: r.tin, text: `${r.algo} ${r.qty > 0 ? 'bought' : 'sold short'} ${Math.abs(r.qty)} ${r.sym}` })),
  ].sort((a, b) => b.t - a.t)
  if (!rows.length) return '<div class="state">Nothing has happened yet today. Every buy, sell and button press shows here, newest first.</div>'
  return `<div class="panel">${rows.map((x) => `<div class="li"><span class="mute" style="width:42px;flex:none">${alClock(x.t)}</span><div class="grow" style="white-space:normal">${esc(x.text)}</div>${x.pnl != null ? `<span class="${alTone(x.pnl)}">${alMoney(x.pnl)}</span>` : ''}</div>`).join('')}</div>`
}

function alSheet(name) {
  const s = al.s, a = s?.algos.find((x) => x.strategy === name)
  if (!a) return closeSheet()
  const [b, t] = alBadge(a, s.now), run = a.status === 'running', n = esc(a.strategy)
  const why = a.error || (a.status === 'preparing' ? a.step : a.status === 'crashed' ? 'It stopped unexpectedly. Start it again: it picks up where it was.' : a.live?.halted && a.live.why !== 'square-off time' ? `It stopped: ${a.live.why}.` : '')
  $('sheet').innerHTML = `<h3 data-alsheet="${n}">${n} <span class="al-tag">PAPER</span></h3>
    <div class="al-k" style="margin:2px 0 8px"><span class="${t}">${b}</span><span class="${a.live ? alTone(a.live.pnl) : 'mute'}">${a.live ? alMoney(a.live.pnl) : ''}</span></div>
    <div class="t2 mute">${a.settings ? `${esc(a.settings.symbols.join(', '))} · ${esc(a.settings.interval)} · loss limit ₹${fmt(a.settings.max_loss, 0)}` : 'Not set up yet: tap Set up to pick its stocks.'}</div>
    ${why ? `<p class="note" style="color:var(--${t === 'down' ? 'down' : 'muted-foreground'})">${esc(why)}</p>` : ''}
    ${a.settings ? `<button class="li" data-al="auto" data-v="${n}" style="padding:10px 0"><div class="grow"><div class="t1">Auto start every trading day</div><div class="t2">09:05 · restarts after a crash, never after you stop it</div></div><span class="al-sw${a.auto ? ' on' : ''}" role="switch" aria-checked="${a.auto}"></span></button>` : ''}
    <div class="btnrow fxbtns" style="padding:10px 0 0">
      ${run ? `<button class="btn" data-al="pause" data-v="${n}" ${al.busy || a.live?.halted ? 'disabled' : ''}>${a.pausing ? 'Allow new' : 'Pause new'}</button><button class="btn al-danger" data-al="stop-ask" data-v="${n}">Close &amp; stop</button>` : ''}
      ${alCan(a, s) ? `<button class="btn primary" data-al="start" data-v="${n}" ${al.busy ? 'disabled' : ''}>${a.status === 'crashed' ? 'Start again' : 'Start'}</button>` : ''}
      ${!AL_AWAKE.includes(a.status) ? `<button class="btn" data-al="edit" data-v="${n}">${a.settings ? 'Change settings' : 'Set up'}</button>` : ''}
    </div>
    ${AL_AWAKE.includes(a.status) ? '<p class="note">Its settings are fixed while it runs. To change them, close &amp; stop it (then it can start again on the next trading day).</p>' : ''}
    ${a.log?.length ? `<div class="al-log">${a.log.slice(-6).map(esc).join('<br>')}</div>` : ''}`
  $('sheet').classList.add('on', 'big') // big: taller than the screen scrolls inside (index.html #sheet.big)
}

// The settings form: starts it with what's typed (the laptop checks every value again)
function alEdit(name) {
  const a = al.s?.algos.find((x) => x.strategy === name)
  if (!a) return
  const st = a.settings, n = esc(name), today = alCan({ ...a, settings: true }, al.s)
  const num = (k, label, v) => `<label class="al-f"><span>${label}</span><input class="in" inputmode="decimal" data-f="${k}" value="${esc(v)}"></label>`
  const params = Object.entries(a.defaults || {}).filter(([k]) => k !== 'cost_bps')
  $('sheet').innerHTML = `<h3>${n} <span class="al-tag">PAPER</span></h3>
    <label class="al-f"><span>Stocks (NSE symbols, comma separated)</span><input class="in" autocapitalize="characters" data-f="symbols" value="${esc((st?.symbols ?? []).join(', '))}" placeholder="SBIN, INFY"></label>
    <div class="al-f"><span>Candles</span><div class="fchips">${['1m', '5m', '15m', '1H'].map((i) => `<button data-al="iv" data-v="${i}" class="${(st?.interval ?? '5m') === i ? 'on' : ''}">${i}</button>`).join('')}</div></div>
    ${num('max_loss', 'Stop for the day at a loss of ₹', st?.max_loss ?? 2000)}
    ${num('max_qty', 'Most shares per order', st?.max_qty ?? 100)}
    ${num('max_orders', 'Most orders per day', st?.max_orders ?? 40)}
    ${params.length ? `<details class="al-f"><summary>Strategy settings</summary>${params.map(([k, v]) => num('p.' + k, esc(k), st?.params?.[k] ?? v)).join('')}</details>` : ''}
    <div class="btnrow fxbtns" style="padding:10px 0 0"><button class="btn" data-al="open" data-v="${n}">Cancel</button><button class="btn${today ? '' : ' primary'}" data-al="save" data-v="${n}" ${al.busy ? 'disabled' : ''}>Save</button>${today ? `<button class="btn primary" data-al="save-start" data-v="${n}" ${al.busy ? 'disabled' : ''}>Start on paper</button>` : ''}</div>
    ${today ? '' : `<p class="note">${a.status === 'done' ? 'It was stopped for today' : esc(al.s.closed || 'It can\u2019t start today')}: these are used from its next start${a.auto ? ', the auto start at 09:05 on the next trading day' : ''}.</p>`}`
  $('sheet').classList.add('on', 'big') // big: taller than the screen scrolls inside (index.html #sheet.big)
}

function alSave(name, start) {
  const f = (k) => $('sheet').querySelector(`[data-f="${k}"]`)?.value.trim() ?? ''
  const symbols = [...new Set(f('symbols').toUpperCase().split(/[\s,]+/).filter(Boolean))]
  if (!symbols.length) return toast('Add at least one stock')
  const req = { symbols, interval: $('sheet').querySelector('[data-al="iv"].on')?.dataset.v || '5m', params: {} }
  for (const k of ['max_loss', 'max_qty', 'max_orders']) {
    const v = Number(f(k))
    if (!(v > 0)) return toast('Each limit must be a number above 0')
    req[k] = v
  }
  for (const el of $('sheet').querySelectorAll('[data-f^="p."]')) {
    const v = Number(el.value.trim())
    if (el.value.trim() === '' || Number.isNaN(v)) return toast(`${el.dataset.f.slice(2)} must be a number`)
    req.params[el.dataset.f.slice(2)] = v
  }
  return alDo('save', `/api/algos/${encodeURIComponent(name)}/${start ? 'start' : 'settings'}`, req, start ? '' : 'Saved')
}

function alConfirm(title, text, yes, act, v) {
  $('sheet').innerHTML = `<h3>${title}</h3><p class="note">${text}</p><div class="btnrow fxbtns" style="padding:10px 0 0"><button class="btn" data-al="close">Keep running</button><button class="btn al-danger" data-al="${act}" data-v="${v}">${yes}</button></div>`
  $('sheet').classList.add('on', 'big') // big: taller than the screen scrolls inside (index.html #sheet.big)
}

function algosTap(el) {
  const v = el.dataset.v, s = al.s, a = s?.algos.find((x) => x.strategy === v), p = `/api/algos/${encodeURIComponent(v || '')}`
  switch (el.dataset.al) {
    case 'view': al.view = v; renderAlgos(); return v === 'server' ? alLoad() : undefined
    case 'retry': al.err = null; renderAlgos(); return alLoad()
    case 'address': return Native.openLaptop(true)
    case 'signin': return Native.openLaptop(false)
    case 'tailscale': return Native.open('com.tailscale.ipn', 'https://play.google.com/store/apps/details?id=com.tailscale.ipn')
    case 'open': return alSheet(v)
    case 'edit': return alEdit(v)
    case 'iv': for (const b of el.parentNode.children) b.classList.toggle('on', b === el); return
    case 'save': return alSave(v, false)
    case 'save-start': return alSave(v, true)
    case 'close': return closeSheet()
    case 'start': { if (!a?.settings) return; const { day: _, ...req } = a.settings; return alDo('start', `${p}/start`, req) }
    case 'pause': return alDo('pause', `${p}/pause`, { paused: !a?.pausing })
    case 'auto': return alDo('auto', `${p}/auto`, { on: !a?.auto })
    case 'pause-all': return alDo('pause', '/api/algos/pause', { paused: v === '1' })
    case 'stop-ask': { const h = (a?.live?.positions ?? []).map((x) => x[0]); return alConfirm(`Stop ${esc(v)} for today?`, `${h.length ? `Closes ${esc(h.join(', '))} at the latest price. ` : ''}It can’t start again until the next trading day.`, 'Close and stop', 'stop', esc(v)) }
    case 'stop': return alDo('stop', `${p}/stop`)
    case 'stop-all-ask': { const h = alHeld(s).map((x) => x.sym); return alConfirm('Stop every algo for today?', `${h.length ? `Closes ${esc(h.join(', '))} at the latest price. ` : ''}None can start again until the next trading day. To only stop new trades, use Pause all.`, 'Close all and stop', 'stop-all', '') }
    case 'stop-all': return alDo('stop', '/api/algos/stop')
  }
}
