// Headless run of the real app (assets/index.html + lib.js + app.js) against the live ET / Moneycontrol feeds,
// with a JS stand-in for the Java bridge: boots the Feed, imports holdings by paste (symbol matching, an ETF,
// an ISIN), saves, values them live, adds alerts, exports and re-imports a backup, then opens every screen.
// Needs jsdom (24-26), kept out of the repo:  npm i --prefix /tmp/stoklore-smoke jsdom@24.1.3
// All suites in parallel (~45 s): mobile/test/run-all.sh. Waits end once the app is idle; GETs cached for the day.
//   NODE_PATH=/tmp/stoklore-smoke/node_modules node mobile/test/smoke.cjs mobile/assets
// Canvas, IntersectionObserver and fonts are stubbed, so it checks behaviour and script errors, not looks.
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom')
const path = require('path')
const ASSETS = process.argv[2]
const errors = [], files = {}, nap = (ms) => new Promise((r) => setTimeout(r, ms))
// Waits end early once the app is idle: no request in flight and no short timer (debounce, toast, backup) pending
// for 120 ms. `ms` stays the cap, so a step never waits longer than before. busy() is set once the page exists.
let busy = () => false
const sleep = async (ms) => {
  if (ms < 300) return nap(ms)
  const end = Date.now() + ms
  for (let quiet = 0; Date.now() < end && quiet < 120;) { await nap(20); quiet = busy() ? 0 : quiet + 20 }
}
let exported = null, folder = '', folderFiles = {} // the auto-backup folder stand-in
// served from a made-up https origin so localStorage works (jsdom gives file: pages none)
const fs = require('fs'), ORIGIN = 'https://app.local/'
class Local extends ResourceLoader { fetch(url) { return url.startsWith(ORIGIN) ? Promise.resolve(fs.readFileSync(path.join(ASSETS, url.slice(ORIGIN.length)))) : Promise.reject(new Error('offline: ' + url)) } }
const vc = new VirtualConsole()
vc.on('jsdomError', (e) => { if (!/Could not load (link|img)|offline:|Not implemented: (HTMLCanvasElement|window.scrollTo)/.test(e.message)) errors.push('jsdomError: ' + e.message + (e.detail ? ' ' + (e.detail.stack || e.detail) : '')) })
vc.on('error', (e) => errors.push('console.error: ' + e))
// Live responses are kept for the day in /tmp (SMOKE_FRESH=1 skips it): a second run the same day needs no network.
const crypto = require('crypto'), CACHE = '/tmp/stoklore-smoke/cache/' + new Date().toISOString().slice(0, 10)
async function cachedGet(url, opt) {
  const f = path.join(CACHE, crypto.createHash('sha1').update(url).digest('hex'))
  if (!process.env.SMOKE_FRESH) try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch {}
  const r = await fetch(url, opt), out = { status: r.status, body: r.status === 200 ? await r.text() : '' }
  if (r.status === 200) try { fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(f, JSON.stringify(out)) } catch {}
  return out
}
const UA = 'Mozilla/5.0 (Linux; Android) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'
;(async () => {
  const dom = await JSDOM.fromFile(path.join(ASSETS, 'index.html'), { url: ORIGIN + 'index.html',
    runScripts: 'dangerously', resources: new Local(), pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      // idle tracking for sleep(): requests in flight + timeouts of 1 s or less not yet fired (toasts and the 3 s backup debounce don't hold a step)
      let inflight = 0
      const timers = new Set(), st = w.setTimeout.bind(w), ct = w.clearTimeout.bind(w)
      w.setTimeout = (fn, ms, ...a) => { const id = st((...x) => { timers.delete(id); if (typeof fn === 'function') fn(...x) }, ms, ...a); if ((ms || 0) <= 1000) timers.add(id); return id }
      w.clearTimeout = (id) => { timers.delete(id); ct(id) }
      busy = () => inflight > 0 || timers.size > 0
      w.__req = (d) => { inflight += d }
      w.IntersectionObserver = class { observe() {} disconnect() {} }
      try { w.localStorage.setItem('update.checked', String(Date.now())) } catch {} // no update card over the other steps
      w.ReadableStream = require('stream/web').ReadableStream // pdf.js streams text; WebView has it, jsdom doesn't
      w.TextDecoder = TextDecoder
      w.DecompressionStream = DecompressionStream // .xlsx unzipping; WebView has it
      w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (t, k) => k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}, set: () => true })
      w.Element.prototype.scrollIntoView = () => {}
      w.Element.prototype.scrollTo = () => {}
      w.scrollTo = () => {}
      w.document.fonts = { load: async () => [] }
      w.addEventListener('error', (e) => errors.push('window.error: ' + e.message + ' @' + e.lineno))
      w.Native = {
        get(id, url) {
          const site = url.includes('moneycontrol') ? 'https://www.moneycontrol.com' : 'https://economictimes.indiatimes.com'
          w.__req(1)
          cachedGet(url, { headers: { Accept: 'application/json, text/javascript, */*; q=0.01', Origin: site, Referer: site + '/', 'User-Agent': UA } })
            .then(({ status, body }) => w.onNative(id, status, body), (e) => w.onNative(id, 0, String(e))).finally(() => w.__req(-1))
        },
        // the laptop, for the Algos tab: ONLY=algos sets w.__laptop; without it, no address is saved
        laptopApi(id, m, p, b) { setTimeout(() => { const r = w.__laptop ? w.__laptop(m, p, b) : { status: -1, body: '' }; w.onNative(id, r.status, r.body) }, 5) },
        openLaptop() {}, laptop: () => '',
        open() {}, openDhan() {}, setBars() {}, setTextZoom() {}, version: () => '2.0',
        readFile: (n) => files[n] || '{}',
        savePortfolio: (j) => { JSON.parse(j); files['portfolio.json'] = j; return '' },
        checkNow() {}, notifyState: () => 'off', requestNotify() {}, openBattery() {}, lockState: () => 'off', setLock() {},
        exportPdf: (n, t, p) => { exported = { n, doc: JSON.parse(t), p }; w.onExported(true); return '' },
        exportFile: (n, t) => { exported = t; w.onExported(true) },
        backupFolder: () => folder, backupAt: () => 0, forgetBackupFolder() { folder = '' },
        pickBackupFolder() { folder = 'Documents/Stoklore'; setTimeout(() => w.onBackupFolder(folder, folderFiles['stoklore-backup.json'] || null), 10) },
        writeBackup: (t, day) => { JSON.parse(t); folderFiles['stoklore-backup.json'] = t; folderFiles[`stoklore-backup-${day}.json`] = t; return '' },
        // backup encryption stand-in (the real one is AES-GCM in Seal.java, checked by test/PortfolioCheck)
        setBackupPass(p) { this._p = p || null; return '' }, backupSealed() { return !!this._p },
        sealBackup(t) { return this._p ? JSON.stringify({ app: 'stoklore', kind: 'backup-enc', v: 1, data: Buffer.from(this._p + '\n' + t).toString('base64') }) : t },
        setBroker(t) { this._tok = t || null }, brokerState() { return this._tok ? 'dhan' : '' },
        brokerHoldings(id) { setTimeout(() => w.onNative(id, this._tok === 'expired-token-xxxxxxxxxxxx' ? 401 : 200, JSON.stringify([{ tradingSymbol: 'TCS', isin: 'INE467B01029', totalQty: 10, avgCostPrice: 3450 }, { tradingSymbol: 'INFY', totalQty: 4, avgCostPrice: 1500 }])), 20) },
        openBackup(sl, p) { const x = Buffer.from(JSON.parse(sl).data, 'base64').toString(); return x.startsWith(p + '\n') ? x.slice(p.length + 1) : '' },
      }
    },
  })
  const w = dom.window, d = w.document, $ = (s) => d.querySelector(s)
  const click = (s) => { const el = typeof s === 'string' ? $(s) : s; if (!el) throw new Error('no element ' + s); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })) }
  const go = async (h, ms = 2500) => { w.location.hash = h; await sleep(ms) }
  // polls a condition (every 50 ms, up to ms): for flows the idle check can't see end to end
  const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (fn()) return } catch {} await nap(50) } }
  const matched = () => w.eval("!!hd.review && hd.review.rows.length > 0 && hd.review.rows.every((r) => r.status !== 'wait')")
  const step = (name, ok, extra = '') => console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  · ' + extra : ''}`)

  await sleep(6000)
  if (process.env.ONLY === 'play') { // the Google Play build: no update check, no APK download, no GitHub
    await go('#/settings/about', 800)
    const gh = !!$('[data-act="upd-check"]') && /api\.github\.com/.test((() => { w.eval('leavesSheet()'); return $('#sheet').textContent })())
    w.eval('closeSheet()'); w.Native.store = () => 'play'
    await go('#/feed', 300); await go('#/settings/about', 800)
    const play = !$('[data-act="upd-check"]') && /Updates come from Google Play/.test($('#view').textContent)
    w.eval('leavesSheet()'); const noGh = !/api\.github\.com|downloading an update/.test($('#sheet').textContent) && /priceapi\.moneycontrol\.com/.test($('#sheet').textContent)
    w.eval('closeSheet()'); w.__toasts = []; w.eval("{ const t0 = toast; toast = (m) => { window.__toasts.push(m); t0(m) } }"); w.eval('checkUpdate(true)'); await sleep(200)
    step('GitHub build keeps its update check; the Play build has none and never lists GitHub', gh && play && noGh && w.__toasts.some((m) => /Google Play/.test(m)) && !$('#sheet').classList.contains('on'), `gh=${gh} play=${play} noGh=${noGh} toasts=${w.__toasts}`)
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'projection') { // the Projection page: modes, goals, target, FI, retirement, inputs, hide
    files['portfolio.json'] = JSON.stringify({ holdings: [{ sym: 'TCS', name: 'Tata Consultancy Services', et: '8345', qty: 100, avg: 3000 }],
      assets: [{ id: 'n1', kind: 'ppf', name: 'PPF', value: 500000, d: w.eval('todayIST()'), rate: 7.1, sip: { amt: 12500, day: 5, from: '2026-01' } },
        { id: 'n2', kind: 'loan', name: 'Car loan', value: 400000, d: w.eval('todayIST()'), rate: 9, emi: 12000 }] }); w.eval('hd.pf = null')
    await go('#/holdings', 6000); click('[data-h="hview:nw"]'); await sleep(200)
    click('[data-push="projection"]'); await sleep(4000)
    const txt = () => $('#view').textContent.replace(/\s+/g, ' ')
    step('Projection opens from Net worth: range, chart, years, loans', w.eval('current.name') === 'projection' && /Bad markets/.test(txt()) && !!$('#pjchart') && /Year by year/.test(txt()) && /Car loan paid off/.test(txt()), txt().slice(0, 160))
    const pr = w.eval('JSON.stringify({ n: pj.res.runs, last: pj.res.years.at(-1) })'), last = JSON.parse(pr).last
    step('2,000 paths, bands ordered, PPF contributions and SIP counted', JSON.parse(pr).n === 2000 && last.p10 < last.p50 && last.p50 < last.p90 && last.invested > 0, pr.slice(0, 160))
    click('[data-p="mode:fixed"]'); await sleep(300)
    const simple = !/Bad markets/.test(txt()) && w.eval('pj.res.runs') === 1
    click('[data-p="mode:crash"]'); await sleep(300); click('[data-p="crash:covid2020"]'); await sleep(300)
    step('Simple and Crash test modes', simple && /2020 crash/.test(txt()) && /FY2020/.test(txt()) && w.eval('portfolio().plan.crash') === 'covid2020')
    click('[data-p="mode:bands"]'); await sleep(300)
    click('[data-p="goaladd"]'); await sleep(100); $('#pgname').value = 'House'; $('#pgamt').value = '3000000'; $('#pgdate').value = `${new Date().getFullYear() + 6}-06-30`; click('[data-p="goalsave"]'); await sleep(500)
    click('[data-p="targetadd"]'); await sleep(100); $('#pgamt').value = '20000000'; $('#pgdate').value = `${new Date().getFullYear() + 15}-12-31`; click('[data-p="targetsave"]'); await sleep(800)
    step('a goal (spent) and a target with a chance and the SIP needed', /House/.test(txt()) && /\d+%/.test(txt()) && /Needs about ₹[\d,]+ a month/.test(txt()), (txt().match(/Goals.{0,200}/) || [''])[0])
    click('[data-p="fi"]'); await sleep(100); $('#pfim').value = '80000'; click('[data-p="fimult:30"]'); click('[data-p="fisave"]'); await sleep(500)
    click('[data-p="retire"]'); await sleep(100); $('#prty').value = String(new Date().getFullYear() + 20); $('#prtm').value = '100000'; click('[data-p="retsave"]'); await sleep(800)
    const plan = w.eval('JSON.stringify(portfolio().plan)')
    step('FI and retirement saved; years stretch past retirement', /"fi":\{"monthly":80000,"multiple":30\}/.test(plan) && /"retire":\{"on":"\d{4}-12-31","by":\d{4},"year":20,"monthly":100000\}/.test(plan) && JSON.parse(plan).years >= 45 && /Financial independence/.test(txt()) && /Retirement/.test(txt()), plan.slice(0, 200))
    const sipIn = $('[data-pf="sip"]'); sipIn.value = '25000'; sipIn.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(1500)
    step('typing an input saves and redraws', w.eval('portfolio().plan.sip') === 25000 && JSON.parse(files['portfolio.json']).plan.sip === 25000)
    click('[data-h="hide:nw"]'); await sleep(800)
    step('net worth hide switch covers the projection', /₹ ••••/.test($('.hsum').textContent) && !/₹\d/.test($('.hsum').textContent))
    click('[data-h="hide:nw"]'); await sleep(300)
    await go('#/holdings/goals', 3000)
    step('Goals view: target, FI and the goal as cards with progress and milestones', w.eval('hd.view') === 'goals' && /Reach ₹/.test(txt()) && /Financial independence/.test(txt()) && /House/.test(txt()) && /25/.test(txt()) && /chance|On track|Falls short/.test(txt()), txt().slice(0, 300))
    const openGoal = (n) => { click([...d.querySelectorAll('[data-p^="gopen:"]')].find((b) => b.textContent.includes(n))); return $('#sheet').textContent }
    openGoal('House'); click('[data-p="gedit:0"]'); await sleep(200); click('[data-p="gfrom:n1"]'); click('[data-p="goalsave"]'); await sleep(1500)
    const g0 = JSON.parse(files['portfolio.json']).plan.goals[0]
    step('a goal paid from PPF: earmark saved, card says so, year kept as a calendar year', g0.from.join() === 'n1' && g0.by === new Date().getFullYear() + 6 && /Paid from PPF/.test(openGoal('House')), JSON.stringify(g0))
    click('[data-p="goaladd"]'); await sleep(200)
    step('an earmarked item is taken for other goals', !!d.querySelector('#sheet button[disabled]') && /PPF → House/.test($('#sheet').textContent))
    click('[data-h="close"]'); await sleep(100)
    // a soft deadline: a goal 30 days out and far from its amount warns on its card, and still saves and shows
    w.eval(`setPlan({ goals: [...portfolio().plan.goals, { name: 'Trip', amount: 99000000, on: new Date(Date.now() + 19800e3 + 30 * 864e5).toISOString().slice(0, 10) }] })`); await sleep(500)
    step('soft deadline: a near date warns on the card, nothing blocked', /Trip/.test(txt()) && /⚠ (29|30|31) days left/.test(txt()) && /30 Jun/.test(txt()), (txt().match(/Trip.{0,200}/) || [''])[0])
    const eg = JSON.parse(files['portfolio.json']).engage.goals, egh = eg.find((g) => g.name === 'House'), egt = eg.find((g) => g.name === 'Trip')
    step('deadline check-in inputs: earmarked goal counts only its item, the rest share what is left, target on net worth',
      egh?.fixed > 0 && !egh.pfs.length && egt?.pfs.includes('main') && eg.some((g) => g.whole), JSON.stringify(eg))
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'search') { // one box: places, yours, stocks, funds; the fund page
    files['portfolio.json'] = JSON.stringify({ holdings: [{ sym: 'TCS', name: 'Tata Consultancy Services', et: '8345', qty: 10, avg: 3000 }], assets: [{ id: 'b1', kind: 'ppf', name: 'PPF', value: 60000, d: '2026-12-01' }], plan: { goals: [{ name: 'House', amount: 100000, on: '2030-01-01' }] } }); w.eval('hd.pf = null')
    const txt = () => $('#view').textContent.replace(/\s+/g, ' '), type = async (v, ms = 100) => { $('#q').value = v; $('#q').dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(ms) }
    const enter = () => $('#q').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    const every = []
    for (const t of ['feed', 'markets', 'sectors', 'holdings', 'settings', 'reports/tax', 'stock/INFY']) { await go(`#/${t}`, 300); every.push(d.querySelectorAll('#top [data-push="search"]').length) }
    step('search is on every screen, once', every.every((n) => n === 1), every.join())
    click('#top [data-push="search"]'); await sleep(400)
    step('search opens ready to type, with places to go', w.eval('current.name') === 'search' && d.activeElement?.id === 'q' && /Go to/.test(txt()) && /Net worth/.test(txt()))
    $('#q').value = 'tax'; $('#q').dispatchEvent(new w.Event('input', { bubbles: true })); const now = txt(); enter(); await sleep(800)
    step('a place answers at once and Enter opens it', /In the app/.test(now) && w.location.hash === '#/reports/tax', w.location.hash)
    click('#top [data-push="search"]'); await sleep(300); const fresh = $('#q').value; await type('goal'); click('[data-go="addgoal"]'); await sleep(600)
    step('an action opens its form; the next search starts empty', fresh === '' && w.eval('hd.view') === 'goals' && !!$('#sheet #pgname') && w.eval('sheetOn()'))
    w.eval("closeSheet(); push('search')"); await sleep(300); await type('ppf'); click('[data-go="nw:b1"]'); await sleep(600)
    step('a net worth item opens', w.eval('hd.view') === 'nw' && $('#sheet #naname, #sheet #naval') != null && w.eval('sheetOn()'))
    w.eval("closeSheet(); push('search')"); await sleep(300); await type('tata', 6000)
    step('yours first, then stocks and funds, nothing twice', /Yours/.test(txt()) && /Stocks/.test(txt()) && /Mutual funds/.test(txt()) && d.querySelectorAll('[data-push="stock/TCS"]').length === 1, txt().slice(0, 300))
    await type('parag parikh flexi', 8000); click('[data-sf="funds"]'); await sleep(100)
    const hit = d.querySelector('[data-push^="fund/"]')
    step('funds: one row per fund, direct growth first', hit?.dataset.push === 'fund/122639' && !d.querySelector('[data-push^="stock/"]'), hit?.textContent)
    click(hit); await sleep(6000); await until(() => /3 years/.test(txt()) && d.querySelector('[data-fplan]'), 8000)
    step('fund page: NAV, plans, returns, about', /Parag Parikh Flexi Cap Fund/.test(txt()) && /NAV on/.test(txt()) && d.querySelectorAll('[data-fplan]').length >= 2 && /PPFAS/.test(txt()) && /1 year[^A-Za-z]*%/.test(txt()), txt().slice(0, 400))
    click('[data-h="addmf:122639"]'); await sleep(100); $('#hqty').value = '10'; $('#havg').value = '50'; click('[data-h="save"]'); await sleep(1000)
    const h = JSON.parse(files['portfolio.json']).holdings.find((x) => x.code === '122639')
    step('a fund is added from its page', h?.kind === 'mf' && h.qty === 10 && /Direct/.test(h.name) && /You hold/.test(txt()) && /Add more units/.test(txt()), JSON.stringify(h))
    const links = [...d.querySelectorAll('#rl [data-ext]')].length
    click('#wbtn'); await sleep(100); click('[data-w="toggle:main"]'); await sleep(100); const star = $('#wbtn').classList.contains('on'), wf = JSON.parse(files['portfolio.json']).watch.find((x) => x.sym === 'MF122639')
    w.eval('closeSheet()'); step('a fund is watched from its page, and has research links', links === 6 && star && wf?.kind === 'mf' && wf.code === '122639' && /Parag/.test(wf.name), JSON.stringify(wf))
    click('[data-fplan="122640"]'); await sleep(3000)
    step('another plan of the fund', w.location.hash === '#/fund/122640' && /Regular/.test($('[data-fplan].on')?.textContent || '') && !/You hold/.test(txt()))
    w.eval('history.back()'); await sleep(800)
    step('back returns to the results', w.eval('current.name') === 'search' && $('#q').value === 'parag parikh flexi' && /You hold|Parag Parikh/.test(txt()))
    await type(''); step('recent picks: funds and places', /Recent/.test(txt()) && /Parag Parikh/.test(txt()) && /Tax/.test(txt()), txt().slice(0, 200))
    await type('qzxv', 4000); step('nothing found says so', /Nothing for/.test(txt()), txt())
    await go('#/markets', 4000); await until(() => /₹/.test($('#mwatch')?.textContent || ''), 6000)
    step('a watched fund is on Markets with its NAV, and opens its page', !!$('#mwatch [data-push="fund/122639"]') && /Mutual fund · NAV/.test($('#mwatch').textContent) && /₹\d/.test($('#mwatch').textContent), $('#mwatch')?.textContent)
    await go('#/search', 300); w.eval('cache.clear()'); w.Native.get = (id) => setTimeout(() => w.onNative(id, 0, 'offline'), 5)
    await type('tata go', 2000); await type('goals', 2000)
    step('offline: places still work, stocks and funds say why not', /In the app/.test(txt()) && /Couldn't search stocks/.test(txt()) && /Couldn't search mutual funds/.test(txt()), txt())
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'money') { // the money check-up
    const saved = () => JSON.parse(files['portfolio.json']), txt = () => $('#view').textContent.replace(/\s+/g, ' '), day = (n) => w.eval(`new Date(Date.now() + 19800e3 + ${n} * 864e5).toISOString().slice(0, 10)`)
    const g0 = w.Native.get, eq = (n, p) => ['Crores', n, '', 'Equity', 1, p, 1, '']
    w.Native.get = (id, url) => { const r = /scheme-portfolio\/INF000000011/.test(url) ? { data: [eq('Infosys Limited', 40), eq('ITC Limited', 30)] } : /scheme-portfolio/.test(url) ? { data: [eq('Infosys Ltd', 35), eq('ITC Ltd', 10)] } : /NAVAll/.test(url) ? 'Open Ended Schemes(Equity Scheme - Flexi Cap Fund)\nA Mutual Fund\n11;INF000000011;-;Alpha Fund;Regular Plan;Growth;100;07-Dec-2026\n12;INF000000012;-;Beta Fund;Direct Plan;Growth;100;07-Dec-2026'
      : /te-rdata/.test(url) ? { meta: { pageCount: 1 }, data: [{ Scheme_Name: 'Alpha Fund', R_TER: '2.0000', D_TER: '0.5000' }, { Scheme_Name: 'Beta Fund', R_TER: '2.0000', D_TER: '1.0000' }] } : /api\.mfapi\.in\/mf\//.test(url) ? { data: [{ date: '07-12-2026', nav: '100' }, { date: '04-12-2026', nav: '99' }] } : null
      if (!r) return g0.call(w.Native, id, url); w.setTimeout(() => w.onNative(id, 200, typeof r === 'string' ? r : JSON.stringify(r)), 5) }
    files['portfolio.json'] = JSON.stringify({ assets: [{ id: 'b', kind: 'bank', name: 'Bank', value: 100000 }, { id: 'l', kind: 'loan', name: 'Home loan', value: 2000000, rate: 9, emi: 20000 }], holdings: [{ sym: 'MF11', kind: 'mf', code: '11', name: 'Alpha Fund', qty: 1000, avg: 90 }, { sym: 'MF12', kind: 'mf', code: '12', name: 'Beta Fund', qty: 1000, avg: 90 }] })
    w.eval("hd.pf = null; hd.val = null; cache.clear(); store.set('backup.asked', '1'); closeSheet()"); await go('#/money', 800); const ask = /Add your pay and spending to get a score/.test(txt())
    click('[data-mn="me"]'); await sleep(50); $('#mninc').value = '100000'; $('#mnsp').value = '50000'; click('[data-mn="mesave"]'); await sleep(150)
    step('health: a score and one thing to fix', ask && /\d+ \/ 100/.test(txt()) && /Fix this month/.test(txt()) && /2 months of spending set aside/.test(txt()) && /EMIs take 20%/.test(txt()), txt())
    await go('#/money/cover', 400); click('[data-lf="policy"]'); await sleep(50); $('#lfname').value = 'Term'; $('#lfcover').value = '2600000'; click('[data-lf="policysave"]'); await sleep(150)
    step('insurance: pays off the loans, leaves a year', /pays off the loans, and leaves 1 year of expenses/.test(txt()) && /₹54,00,000 short/.test(txt()), txt())
    await go('#/money/lent', 400); click('[data-mn="lentadd:to"]'); await sleep(50); $('#mnname').value = 'Ravi'; $('#mnamt').value = '5000'; $('#mnby').value = day(2); click('[data-mn="lentnw:1"]'); click('[data-mn="lentsave"]'); await sleep(150); const x = saved().lent[0], inNw = saved().assets.some((a) => a.id === `lent:${x.id}` && a.value === 5000), cal = saved().engage.cal.some((c) => c.name === 'Ravi owes you')
    click(`[data-mn="lent:${x.id}"]`); await sleep(50); $('#mnback').value = '2000'; click('[data-mn="lentback"]'); await sleep(150); const part = /₹3,000/.test(txt()) && saved().assets.find((a) => a.id === `lent:${x.id}`).value === 3000; click(`[data-mn="lent:${x.id}"]`); await sleep(50); click('[data-mn="lentall"]'); await sleep(150)
    step('lent: in net worth if chosen, a reminder, paid back', inNw && cal && part && /Settled/.test(txt()) && !saved().assets.some((a) => a.id.startsWith('lent:')) && !saved().engage.cal.length, txt())
    await go('#/money/xray', 1500); await until(() => /2\.00% a year/.test(txt()), 20000); step('x-ray: fees, overlap, biggest bet', /₹3,000/.test(txt()) && /Direct plans would cost ₹1,500 a year less/.test(txt()) && /45%/.test(txt()) && /Infosys Limitedin 2 funds ?37\.5%/.test(txt()), txt())
    click('[data-mn="fee:11"]'); await sleep(50); $('#mnfee').value = '1'; click('[data-mn="feesave"]'); await sleep(150); step('x-ray: a fee typed in wins', /1\.00% a year/.test(txt()) && /₹2,000/.test(txt()), txt())
    await go('#/money/tax', 400); click('[data-mn="itr"]'); await sleep(50); $('#mn_salary').value = '1500000'; $('#mn_tds').value = '50000'; click('[data-mn="itrsave"]'); await sleep(150); const tx = txt(); click('[data-mn="taxcal"]'); await sleep(100)
    step('tax: regimes, 80C, advance tax', /₹97,500/.test(tx) && /new regime saves you/.test(tx) && /₹1,50,000 left/.test(tx) && /₹35,625/.test(tx) && saved().calendar.tax, tx)
    await go('#/money/decide', 400); const first = $('#mnv_bal').value === '2000000' && $('#mnv_emi').value === '20000', o1 = $('#mnout').textContent; $('#mnv_inv').value = '3'; $('#mnv_inv').dispatchEvent(new w.Event('input', { bubbles: true })); const o2 = $('#mnout').textContent; let others = ''; for (const k of ['rent', 'car']) { click(`[data-mn="dec:${k}"]`); await sleep(50); others += $('#mnout').textContent }
    step('decisions: your loan, live answers', first && /Prepay the loan/.test(o2) && o1 !== o2 && /better off after 10 years/.test(others) && /a month less to own/.test(others), o1 + o2 + others)
    for (const p of ['', '/cover', '/lent', '/tax', '/decide']) { await go(`#/money${p}`, 200); if (p === '') { w.eval('savePortfolio({ ...portfolio(), hideNw: true })'); w.eval('renderMoney()') } step(`hidden amounts: ${p || 'score'}`, !/₹\d/.test(txt().replace(/₹10 lakh|₹1\.5 lakh|₹50 lakh|₹10,000/g, '')) && (p !== '/decide' || $('#mnv_nw, #mnv_bal').value === ''), txt()) }
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'life') { // money calendar, subscriptions, family file
    const saved = () => JSON.parse(files['portfolio.json']), txt = () => $('#view').textContent.replace(/\s+/g, ' '), day = (n) => w.eval(`new Date(Date.now() + 19800e3 + ${n} * 864e5).toISOString().slice(0, 10)`)
    files['portfolio.json'] = JSON.stringify({ assets: [{ id: 'b', kind: 'bank', name: 'Bank', value: 60000, d: day(0) }, { id: 'f', kind: 'fd', name: 'SBI FD', value: 1000, rate: 7, d: day(0), maturity: day(5) }, { id: 'l', kind: 'loan', name: 'Car loan', value: 500000, rate: 9, emi: 12000 }], plan: { goals: [{ name: 'House', amount: 100000, on: day(100), from: ['b'] }] } })
    w.eval("hd.pf = null; store.set('backup.asked', '1'); closeSheet()"); await go('#/holdings/goals', 800); const links = w.document.querySelectorAll('#view [data-push^="life/"]').length
    await go('#/life/calendar', 400); const fd = /SBI FD ?Matures in 5 days/.test(txt()); click('[data-lf="hint:l"]'); await sleep(50); const pre = $('#lfname').value + $('#lfamt').value; click('[data-lf="set:auto:"]'); await sleep(30); $('#lfd').value = day(-2); click('[data-lf="datesave"]'); await sleep(150); const late = /Missed.*Car loan ?2 days late/.test(txt()), cal = saved().engage.cal
    step('calendar: FD maturity by itself, a loan EMI from its hint, missed until done', links === 3 && fd && pre === 'Car loan12000' && late && cal.some((x) => x.key === 'fd:f' && x.d === day(5)) && cal.filter((x) => x.name === 'Car loan').length > 12, txt())
    click('[data-lf^="done:date"]'); await sleep(150); step('calendar: done moves to the next one', !/Missed/.test(txt()) && saved().dates[0].done === day(-2) && /To pay in the next 30 days/.test(txt()), txt())
    click('[data-lf="tax"]'); await sleep(100); const tax = /Advance tax/.test(txt()); click('[data-lf="remind"]'); await sleep(100); step('calendar: advance tax and reminders switch', tax && saved().calendar.tax && saved().engage.cal.length === 0); click('[data-lf="remind"]'); await sleep(100)
    await go('#/life/subs', 400); const add = async (n, amt, d) => { click('[data-lf="sub"]'); await sleep(50); $('#lfname').value = n; $('#lfamt').value = amt; $('#lfd').value = d; click('[data-lf="subsave"]'); await sleep(150) }
    await add('Movies', '649', day(4)); await nap(5); await add('Gym', '1751', ''); const t1 = txt(); const id = saved().subs[0].id; click(`[data-lf="cancel:${id}"]`); await sleep(100); const t2 = txt()
    step('subscriptions: month, year, days of saving for a goal', /₹2,400 ?= ₹28,800 a year, or 72 days of saving for House/.test(t1) && /Cancelling the marked ones saves ₹7,788/.test(t2) && saved().engage.cal.some((x) => x.name === 'Movies' && x.cancel), t1 + t2)
    click(`[data-lf="gone:${id}"]`); await sleep(100); step('subscriptions: cancelled adds up', /₹7,788 a year saved/.test(txt()) && /₹1,751/.test(txt()) && !saved().engage.cal.some((x) => x.name === 'Movies'), txt())
    await go('#/life/family', 400); const warn = /No nominee on 2 accounts/.test(txt()); click('[data-lf="info:b"]'); await sleep(50); $('#lfnom').value = 'Asha'; $('#lfnote').value = 'ATM pin 1234'; click('[data-lf="infosave"]'); await sleep(50); const blocked = !saved().family.info.b; $('#lfnote').value = 'Papers in the locker'; click('[data-lf="infosave"]'); await sleep(150)
    step('family file: nominee warning, no PINs allowed', warn && blocked && saved().family.info.b.nominee === 'Asha' && /No nominee on 1 account/.test(txt()), txt())
    click('[data-lf="policy"]'); await sleep(50); $('#lfname').value = 'Term plan'; $('#lfd').value = day(20); $('#lfprem').value = '9000'; click('[data-lf="set:type:health"]'); await sleep(50); const kept = $('#lfname').value === 'Term plan' && $('#lfprem').value === '9000'; click('[data-lf="policysave"]'); await sleep(150)
    click('[data-lf="person"]'); await sleep(50); $('#lfname').value = 'Ravi'; $('#lfph').value = '98765'; click('[data-lf="personsave"]'); await sleep(150); step('family file: policies and people', kept && saved().family.policies[0].type === 'health' && saved().family.people[0].name === 'Ravi' && saved().engage.cal.some((x) => x.name === 'Term plan'))
    click('[data-lf="export"]'); await sleep(50); $('#lfp1').value = 'short'; click('[data-lf="exportgo"]'); await sleep(50); const refused = !saved().family.exported; $('#lfp1').value = $('#lfp2').value = 'long enough 1'; click('[data-lf="set:amounts:"]'); click('[data-lf="exportgo"]'); await sleep(150)
    const d = JSON.stringify(exported?.doc); step('family file: locked PDF, without amounts', refused && exported.p === 'long enough 1' && /Ravi/.test(d) && /Term plan/.test(d) && /Papers in the locker/.test(d) && !/₹/.test(d) && saved().family.exported === day(0) && !/long enough/.test(files['portfolio.json']), d)
    await go('#/life/calendar', 400); click('[data-h="hide:nw"]'); await sleep(100); step('hidden amounts stay hidden', !/₹\d/.test(txt().replace('₹10,000 or more', ''))); click('[data-h="hide:nw"]')
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'eyes') { // price in work hours, small habit, inflation race, net worth levels, the year's story
    const saved = () => JSON.parse(files['portfolio.json']), txt = () => $('#view').textContent.replace(/\s+/g, ' '), day = w.eval('todayIST()'), type = (id, v) => { $(id).value = v; $(id).dispatchEvent(new w.Event('input', { bubbles: true })) }
    const y = w.eval('storyYear()')
    files['portfolio.json'] = JSON.stringify({ assets: [{ id: 'b', kind: 'bank', name: 'Bank', value: 480000, d: '2020-01-01', adds: [{ d: `${y}-01-05`, amt: 10000, sip: true }] }, { id: 'f', kind: 'fd', name: 'FD', value: 1000, rate: 6.5, d: day }], wishes: [{ id: 'a', name: 'Watch', amt: 30000, until: `${y}-01-20`, done: 'skip', on: `${y}-01-20` }] })
    w.eval("hd.pf = null; store.set('backup.asked', '1'); closeSheet()"); await go('#/holdings/goals', 800)
    click('[data-p="spendask"]'); await sleep(50); type('#spask', '6000'); click('[data-p="work"]'); await sleep(50); type('#wkpay', '52000'); type('#wkhrs', '40'); const hr = $('#wkout').textContent; click('[data-p="worksave"]'); await sleep(100)
    step('6,000 is 20 hours at 300 an hour', /₹300 an hour/.test(hr) && $('#spask').value === '6000' && /20 hours of your work/.test($('#spout').textContent) && saved().work.pay === 52000, hr + $('#spout').textContent); w.eval('closeSheet()')
    await go('#/games/habit', 300); const h = $('#hbout').textContent; type('#hbamt', '200'); step('100 a day is about 23 lakh', /₹23\.1 lakh/.test(h) && /₹46\.2 lakh/.test($('#hbout').textContent), h)
    await go('#/games/race', 300); const end = $('#rc-gold').textContent; type('#rcyr', '3'); const at = [txt(), $('#rc-stocks').className]; click('[data-gm="race"]'); await nap(1100); const go1 = $('#rcyear').textContent; click('[data-gm="race"]'); await sleep(50)
    step('inflation race: your FD, the year behind, play and stop', /₹483/.test(end) && /Your FD at 6\.5%/.test(at[0]) && /End of 2018/.test(at[0]) && at[1] === 'behind' && /End of 2016/.test(go1) && $('#rcplay').textContent === 'Race', JSON.stringify([end, at, go1]))
    await go('#/holdings/nw', 800); await sleep(200); const l1 = JSON.stringify(saved().levels), quiet = !$('#sheet').classList.contains('on'); w.eval("savePortfolio({ ...portfolio(), assets: portfolio().assets.map((a) => a.id === 'b' ? { ...a, value: 520000 } : a) }); renderHoldings()"); await sleep(200)
    step('levels: earned ones quietly, a new one with a badge', l1 === '[{"a":100000,"on":null}]' && quiet && /You reached ₹5 lakh/.test($('#sheet').textContent) && saved().levels[1]?.on === day, l1 + $('#sheet').textContent); w.eval('closeSheet()')
    click('[data-h="hide:nw"]'); await sleep(100); const none = !$('#set-levels'); click('[data-h="hide:nw"]'); await sleep(100); step('levels hide with the amounts', none && /2 of 9/.test(txt()))
    await go('#/games/year', 300); let all = txt(); for (let i = 0; i < 4; i++) { click('[data-gm="slide:1"]'); await sleep(30); all += txt() }
    step('your year: put away, best month, streak, skipped', /₹10,000/.test(all) && /Your best month ?January/.test(all) && /1 month/.test(all) && /You skipped ?₹30,000/.test(all) && $('[data-gm="slide:1"]').disabled, all)
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'games') { // envelopes, loan boss, crash drill, guess your week, payday split
    const saved = () => JSON.parse(files['portfolio.json']), txt = () => $('#view').textContent.replace(/\s+/g, ' '), day = w.eval('todayIST()'), type = (id, v) => { $(id).value = v; $(id).dispatchEvent(new w.Event('input', { bubbles: true })) }
    files['portfolio.json'] = JSON.stringify({ assets: [{ id: 'b', kind: 'bank', name: 'Bank', value: 5000, d: '2026-01-01' }, { id: 'l', kind: 'loan', name: 'Car loan', value: 500000, d: day, rate: 9, emi: 12000 }], spends: [{ d: day, amt: 700 }],
      plan: { goals: [{ name: 'A "big" house', amount: 100000, on: '2040-01-01' }] } })
    w.eval("hd.pf = null; store.set('backup.asked', '1'); closeSheet()"); await go('#/games', 500); step('games hub lists everything', w.document.querySelectorAll('#view [data-push^="games/"]').length === 8)
    await go('#/games/envelopes', 400); click('[data-gm="env:0"]'); await sleep(50); const n = +$('.env-n').lastChild.textContent; click('[data-gm="envto:b"]'); click('[data-gm="envsave"]'); await sleep(200); let s = saved()
    step('an envelope saves 10x its number, to an item', n >= 1 && n <= 100 && s.envelopes.open[0]?.n === n && s.assets[0].adds[0]?.amt === n * 10 && /1 of 100/.test(txt()), JSON.stringify(s.envelopes))
    click('[data-gm^="envopen:"]'); await sleep(50); click('[data-gm="envundo"]'); await sleep(200); s = saved(); step('an envelope can be undone', !s.envelopes.open.length && !s.assets[0].adds.length)
    await go('#/games/boss', 400); click('[data-gm="hit:l"]'); await sleep(50); type('#bamt', '50000'); const b = $('#bout').textContent; click('[data-gm="hitsave"]'); await sleep(200); s = saved()
    step('a hit shows the interest saved and lowers the loan', /₹[\d,]+interest saved, and done \d+ months? sooner/.test(b) && s.assets[1].value === 450000 && s.hits[0].saved > 1000 && $('.boss i').dataset.hp === '0.9', b)
    click('[data-gm="hits:l"]'); await sleep(50); click('[data-gm^="hitundo:"]'); await sleep(200); step('a hit can be undone', saved().assets[1].value === 500000 && !saved().hits.length)
    click('[data-gm="hit:l"]'); await sleep(50); type('#bamt', '500000'); click('[data-gm="hitsave"]'); await sleep(200); step('a loan can be defeated', /Defeated/.test(txt()) && saved().assets[1].value === 0)
    await go('#/games/crash', 600); click('[data-gm="drill:gfc2008"]'); await sleep(50); click('[data-gm="pick:sell"]'); await sleep(50); const out = /in cash/.test(txt()) && !!$('[data-gm="pick:buy"]') && !$('[data-gm="pick:sell"]')
    for (let i = 0; i < 7; i++) { click('[data-gm="pick:hold"]'); await sleep(30) } step('crash drill: sold early, stayed out', out && /How it ended/.test(txt()) && /₹83,691/.test(txt()) && /₹1,03[0-9] worse|worse than just holding/.test(txt()), txt())
    click('[data-gm="drill:gfc2008"]'); await sleep(50); for (let i = 0; i < 8; i++) { click('[data-gm="pick:hold"]'); await sleep(30) } step('crash drill: held all the way', /The same as holding/.test(txt()) && /−15%/.test(txt()), txt())
    w.eval('guessWas = guessState; guessState = (g, sp, t) => guessWas(g, sp, t, 10)'); await go('#/games/guess', 400); $('#gwamt').value = '500'; click('[data-gm="guess"]'); await sleep(200); const on = saved().guess.on && saved().guess.weeks[0]?.amt === 500
    await go('#/holdings/goals', 800); const cover = /This week\?/.test(txt()) && /Covered until Sunday/.test(txt()); w.eval('guessState = (g, sp) => guessWas(g, sp, new Date(dayMs(guessWas(g, sp, todayIST(), 0).week) + 6 * DAY).toISOString().slice(0, 10), 18)')
    await go('#/games/guess', 400); step('guess your week: covered, then the miss', on && cover && /₹200 went unnoticed/.test(txt()), txt())
    await go('#/games/split', 400); $('#gmsal').value = '60000'; $('#gmsal').dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(300); click('[data-gm="jar:0"]'); await sleep(50); click('[data-gm="jar:0"]'); await sleep(50)
    const ev = (t, el) => { const e = new w.MouseEvent(t, { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }); Object.defineProperty(e, 'pointerId', { value: 1 }); el.dispatchEvent(e) }
    w.document.elementFromPoint = () => $('[data-jar="1"] button'); ev('pointerdown', $('#gmnote')); ev('pointermove', w.document); ev('pointerup', w.document); await sleep(100); s = saved().split
    step('payday split: tap a jar, or drag the note into one', JSON.stringify(s) === JSON.stringify({ salary: 60000, jars: [{ k: 'bills', amt: 12000 }, { k: 'g:A "big" house', amt: 6000 }] }) && /₹42,000/.test(txt()), JSON.stringify(s))
    click('[data-gm="jarless:0"]'); await sleep(50); for (let i = 0; i < 9; i++) { click('[data-gm="jar:3"]'); await sleep(20) } step('a jar gives back; the rest fills up', /All split/.test(txt()) && saved().split.jars.reduce((t, j) => t + j.amt, 0) === 60000, txt())
    w.eval("hd.pf.plan.goals[0].name = 'Savings'; renderGames()"); step('a goal called Savings is the only Savings jar', [...w.document.querySelectorAll('.jar .gx-name')].map((x) => x.textContent).join() === 'Bills,Savings,Fun')
    click('[data-h="hide:nw"]'); await sleep(100); step('hidden amounts stay hidden', !/₹\d/.test(txt()) && $('#gmsal').value === '', txt())
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'freedom') { // freedom days, the wish freezer, what-if sliders
    const day = (n) => w.eval(`new Date(Date.now() + 19800e3 + ${n} * 864e5).toISOString().slice(0, 10)`), saved = () => JSON.parse(files['portfolio.json']), txt = () => $('#view').textContent.replace(/\s+/g, ' ')
    const type = (id, v) => { $(id).value = v; $(id).dispatchEvent(new w.Event('input', { bubbles: true })) }
    files['portfolio.json'] = JSON.stringify({ assets: [{ id: 'b', kind: 'bank', name: 'Bank', value: 600000, d: day(0) }], plan: { sip: 5000, goals: [{ name: 'House', amount: 3000000, on: day(4000) }], target: { amount: 9000000, on: day(5000) } },
      wishes: [{ id: 'old', name: 'Camera', amt: 45000, until: day(0) }] })
    w.eval("hd.pf = null; store.set('backup.asked', '1'); closeSheet()"); await go('#/holdings/goals', 1500)
    const ask = /How long could you live without a salary/.test(txt()); click('[data-p="freedom"]'); await sleep(50); $('#fdday').value = '1500'; click('[data-p="fdsave"]'); await sleep(200)
    step('freedom days: 6 lakh at 1,500 a day', ask && saved().perDay === 1500 && /400days/.test(txt()) && /about 1 year 1 month without/.test(txt()), txt().slice(0, 300))
    click('[data-p="spendask"]'); await sleep(50); type('#spask', '30000'); const cost = $('#spout').textContent; click('[data-p="wishadd:ask"]'); await sleep(50); const pre = $('#wamt').value
    $('#wname').value = 'Watch'; click('[data-p="wishsave"]'); await sleep(200); const x = saved().wishes[1]
    step('freeze a wish from Before you spend', /20 days of freedom/.test(cost) && pre === '30000' && x.name === 'Watch' && x.until === day(7) && /Frozen · 7 days left/.test(txt()), cost)
    const due = /Still want it\?Camera|Still want it\? ?Camera/.test(txt()) && /30 days of freedom/.test(txt()); click('[data-p="wishskip:old"]'); await sleep(200)
    step('its days up, it asks; skipped adds up', due && saved().wishes[0].done === 'skip' && /₹45,000 skipped so far/.test(txt()) && !/Still want it/.test(txt()), txt().slice(0, 200))
    click(`[data-p="wishopen:${x.id}"]`); await sleep(50); click(`[data-p="wishbuy:${x.id}"]`); await sleep(50); click(`[data-p="wishspent:${x.id}"]`); await sleep(200)
    step('bought: spending removes freedom days', saved().wishes[1].done === 'buy' && saved().spends[0]?.amt === 30000 && /380days/.test(txt()), txt().slice(0, 200))
    click('[data-p="wishlog"]'); await sleep(50); click('[data-p="wishundo:old"]'); await sleep(200); step('an answer can be undone', saved().wishes[0].done === null && /Still want it/.test(txt()))
    click('[data-p="whatif"]'); await sleep(100); const a = $('#wiout b').textContent, before = files['portfolio.json']; type('#wiextra', '10000'); const b = $('#wiout').textContent
    type('#wiret', '2'); const c = $('#wiout').textContent, lbl = $('#wirett').textContent
    step('what-if: saving more is sooner, retiring early is later', /\d{4}/.test(a) && /sooner than/.test(b) && b.slice(0, 8) !== a && /later than|Not in 50 years/.test(c) && /runs out|lasts/.test(c) && /2 yrs/.test(lbl) && files['portfolio.json'] === before, [a, b, c, lbl].join(' | '))
    click('[data-p="whatif:targetadd"]'); await sleep(50); const kept = $('#wiextra').value; step('what-if: another goal keeps the sliders', kept === '10000' && $('#wiret').value === '2' && /\S/.test($('#wiout').textContent))
    w.eval('closeSheet()'); w.eval("hd.pf.hideNw = true; renderHoldings()"); const mask = !/₹\d/.test(txt()) && !/380/.test(txt()) && /••••\s*days/.test(txt()); step('hidden amounts hide the days too', mask, txt().slice(0, 400))
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'things') { // a phone: net worth rises, goals don't; edit, resale price, sold
    const day = w.eval('todayIST()'), ago = (n) => `${day.slice(0, 4) - n}-${day.slice(5) === '02-29' ? '02-28' : day.slice(5)}`, saved = () => JSON.parse(files['portfolio.json']), txt = () => $('#view').textContent.replace(/\s+/g, ' ')
    files['portfolio.json'] = JSON.stringify({ assets: [{ id: 'b', kind: 'bank', name: 'Bank', value: 50000, d: day }], plan: { target: { amount: 100000, on: '2040-01-01' }, fi: { monthly: 10000, multiple: 25 }, goals: [{ name: 'House', amount: 100000, on: '2040-01-01' }] } })
    w.eval("hd.pf = null; store.set('backup.asked', '1'); closeSheet()")
    const goals = async () => { await go('#/holdings/goals', 800); return w.eval('JSON.stringify([pj.cards.map((c) => [c.have, c.chance]), goalPaces().map((g) => g.have), goalSources().map((x) => x.key), projectionStartNow()])') }
    const g0 = await goals(); await go('#/holdings/nw', 800); const none = !/hings you own/.test(txt())
    click('[data-r="nwadd"]'); await sleep(100); click('[data-r="nakind:thing"]'); await sleep(50); const dep0 = $('#tdep').value
    click('[data-r="ttype:car"]'); await sleep(50); const dep1 = $('#tdep').value; click('[data-r="ttype:phone"]'); await sleep(50)
    const lean = !$('#narate') && !$('#nasamt') && !$('[data-r^="nasip"]') && !$('[data-r^="nacls"]') && !$('[data-r^="naliq"]') && !!$('#tsell')
    $('#naname').value = 'My phone'; $('#tcost').value = '10000'; $('#tbought').value = ago(2); click('[data-r="nasave"]'); await sleep(300)
    const t = saved().assets[1], nw = w.eval('netWorthNow().total')
    step('a phone adds its value today to net worth', none && dep0 === '35' && dep1 === '15' && lean && t?.kind === 'thing' && t.value === 10000 && t.d === ago(2) && Math.round(nw) === 54225 && /Without things you own: ₹50,000/.test(txt()) && /Paid ₹10,000 · 2 yrs · lost 58%/.test(txt()) && /Value lost ?₹5,775/.test(txt()), txt())
    step('the job gets it apart', saved().engage.rest === 54225 && saved().engage.things === 4225 && !saved().engage.stale.length && saved().engage.goals.find((g) => g.name === 'House')?.fixed === 50000, JSON.stringify(saved().engage))
    const g1 = await goals(); step('goals, target, FI and the projection do not move', g0 === g1 && /Counts your whole net worth, without things/.test(w.eval('JSON.stringify(pj.cards)')), g1)
    await go('#/holdings/nw', 600); click('[data-h="hide:nw"]'); await sleep(200); click(`[data-r="nwedit:${t.id}"]`); await sleep(100)
    const masked = !/₹\d/.test(txt()) && /lost 58%/.test(txt()) && $('#tcost').value === '' && !/₹\d/.test($('#sheet').textContent); $('#tdep').value = '20'; click('[data-r="nasave"]'); await sleep(200); click('[data-h="hide:nw"]'); await sleep(200)
    step('hidden amounts stay hidden, and an edit keeps the price', masked && saved().assets[1].cost === 10000 && saved().assets[1].dep === 20 && /₹6,400/.test(txt()), JSON.stringify(saved().assets[1]))
    click(`[data-r="nwedit:${t.id}"]`); await sleep(100); click('[data-r="tprice"]'); await sleep(50); $('#tnow').value = '7000'; click('[data-r="tpricesave"]'); await sleep(200)
    const p = saved().assets[1]; click(`[data-r="nwedit:${t.id}"]`); await sleep(50); $('#naname').value = 'Old phone'; click('[data-r="nasave"]'); await sleep(200); const p2 = saved().assets[1]
    step('a resale price sets the value, and editing keeps it', p.value === 7000 && p.d === day && p.cost === 10000 && p.bought === ago(2) && p2.value === 7000 && p2.name === 'Old phone')
    click(`[data-r="nwedit:${t.id}"]`); await sleep(50); click('[data-r="tsold"]'); await sleep(50); const still = saved().assets.length === 2 && /bank balance/.test($('#sheet').textContent); click('[data-r="tsoldyes"]'); await sleep(200)
    step('sold asks first, then leaves net worth', still && saved().assets.length === 1 && saved().engage.things === 0 && !/hings you own/.test(txt()))
    click('[data-r="nwadd"]'); await sleep(50); click('[data-r="nakind:thing"]'); await sleep(50); $('#tcost').value = '10000'; $('#tbought').value = ago(1); $('#tsell').value = '3000'; click('[data-r="nasave"]'); await sleep(200)
    step('"Sells for now" starts from today', saved().assets[1]?.value === 3000 && saved().assets[1].d === day && saved().assets[1].cost === 10000 && saved().assets[1].name === 'Phone')
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'taps') { // what widgets, the tile and the evening notification saved, and their settings
    const day = w.eval('todayIST()'), saved = () => JSON.parse(files['portfolio.json']), txt = () => $('#view').textContent.replace(/\s+/g, ' ')
    files['portfolio.json'] = JSON.stringify({ assets: [{ id: 'p', kind: 'ppf', name: 'PPF', value: 1000, d: '2026-01-01', sip: { amt: 5000, day: 1, from: day.slice(0, 7) } }] }); w.eval("hd.pf = null; store.set('sip.prompted', todayIST()); store.set('backup.asked', '1'); closeSheet()")
    let q = []
    w.Native.taps = () => JSON.stringify(q); w.Native.tapsDone = (id) => { q = q.filter((t) => t.id > +id) }
    await go('#/holdings/goals', 1500)
    q = [{ id: 1001, k: 'spend', d: day, amt: 340, first: true }, { id: 1002, k: 'sip', a: 'p', d: day, amt: 5000 }]; w.onTaps(); await sleep(300)
    step('taps are saved, shown and cleared', saved().spends[0]?.amt === 340 && saved().assets[0].adds.length === 1 && saved().engage.streak?.n === 1 && q.length === 0 && /Today ?₹340/.test(txt()), txt().slice(-300))
    await go('#/holdings/nw', 600); click('[data-r="nwedit:p"]'); await sleep(100)
    q = [{ id: 1003, k: 'unsip', a: 'p', d: day, amt: 5000 }, { id: 1004, k: 'spend', d: day, amt: 50 }]; w.onTaps(); const held = q.length
    $('#naname').value = 'My PPF'; click('[data-r="nasave"]'); await sleep(400)
    step('a tap made under an open form survives saving it', held === 2 && q.length === 0 && saved().assets[0].name === 'My PPF' && saved().assets[0].adds.length === 0 && saved().spends[0].amt === 390, JSON.stringify(saved().assets))
    const save = w.Native.savePortfolio; w.Native.savePortfolio = () => 'disk full'; q = [{ id: 1005, k: 'spend', d: day, amt: 10 }]; w.onTaps(); const kept = q.length; w.Native.savePortfolio = save; w.onTaps(); await sleep(100)
    step('a failed save keeps the tap, and counts it once', kept === 1 && q.length === 0 && saved().spends[0].amt === 400, JSON.stringify(saved().spends))
    await go('#/settings/notify', 600); const off = saved().evening.on; click('[data-p="evening"]'); await sleep(100); $('#eveningat').value = '20:15'; $('#eveningat').dispatchEvent(new w.Event('change', { bubbles: true }))
    click('[data-p="limit"]'); await sleep(100); $('#dlim').value = '300'; click('[data-p="limsave"]'); await sleep(200)
    step('evening question (off at first) and daily limit', off === false && saved().evening.on && saved().evening.at === '20:15' && saved().dayLimit === 300)
    await go('#/holdings/goals', 800); step('over the limit is red', /₹400 of ₹300/.test(txt()) && !!d.querySelector('.gx-top .b.down'), txt().slice(-300))
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'hooks') { // before you spend, the spend log, the SIP line, the daily and payday reminders
    const day = (n) => w.eval(`new Date(Date.now() + 19800e3 + ${n} * 864e5).toISOString().slice(0, 10)`), saved = () => JSON.parse(files['portfolio.json'])
    files['portfolio.json'] = JSON.stringify({ assets: [{ id: 'b1', kind: 'bank', name: 'Bank', value: 60000, d: day(0), sip: { amt: 1000, day: 28, from: '2026-01' } }],
      plan: { goals: [{ name: 'House', amount: 100000, on: day(100), from: ['b1'] }] } }); w.eval('hd.pf = null')
    await go('#/holdings/goals', 2000)
    const txt = () => $('#view').textContent.replace(/\s+/g, ' ')
    click('[data-p="gopen:0"]'); await sleep(100)
    step('goal details: a 10% higher SIP and how much sooner', /Raise your SIP 10%: it comes \d+ months? sooner/.test($('#sheet').textContent), $('#sheet').textContent)
    click('[data-p="gedit:0"]'); await sleep(50); w.eval('closeSheet()')
    click('[data-p="spendask"]'); await sleep(100); $('#spask').value = '2000'; $('#spask').dispatchEvent(new w.Event('input', { bubbles: true }))
    step('before you spend: 2,000 at 400 a day', /^5 days of saving for House/.test($('#spout').textContent), $('#spout').textContent)
    click('[data-p="spendtook"]'); await sleep(200)
    click('[data-p="spendlog"]'); await sleep(100); const pre = $('#slamt').value; $('#slamt').value = '2500'; click('[data-p="spendsave"]'); await sleep(200)
    step('spend log: added to today, then replaced by a new total', pre === '2000' && JSON.stringify(saved().spends) === JSON.stringify([{ d: day(0), amt: 2500 }]) && /Today ?₹2,500/.test(txt()), JSON.stringify(saved().spends))
    step('the job gets the SIP increase', saved().engage.sip?.name === 'House' && saved().engage.sip.amt === 1000, JSON.stringify(saved().engage.sip))
    w.eval("addTo('b1', 5000, todayIST(), false)"); await sleep(200); w.eval("addTo('b1', 1000, todayIST(), true)"); await sleep(200)
    await go('#/feed', 100); await go('#/holdings/goals', 800)
    click('[data-p="gopen:0"]'); await sleep(100); click('[data-r="st:g:0"]'); await sleep(400); const all = txt(), where = $('#top').textContent
    click('[data-r="stf:monthly"]'); await sleep(50); const mon = $('#stlist').textContent; click('[data-r="stcsv"]'); const csv = exported
    step('goal statement: monthly and one-time money, totals, filter, CSV', /Statement\s*House/.test(where) && /₹6,000/.test(all) && /\+₹5,000/.test(all) && /\+₹1,000/.test(all) && /Balance entered/.test(all)
      && !/\+₹5,000/.test(mon) && /Bank,One-time,5000/.test(csv) && /Bank,Monthly,1000/.test(csv), all.slice(0, 300))
    await go('#/holdings/nw', 800); click('[data-r="st:nw"]'); await sleep(400); const nwS = $('#top').textContent + txt(); click('[data-h="hide:nw"]'); await sleep(100); const masked = !/₹\d/.test(txt()); click('[data-h="hide:nw"]')
    await go('#/holdings/nw', 800); click('[data-r="nwedit:b1"]'); await sleep(100); click('[data-r="st:a:b1"]'); await sleep(400)
    step('net worth and item statements', /Statement\s*Net worth/.test(nwS) && /\+₹5,000/.test(nwS) && masked && /Statement\s*Bank/.test($('#top').textContent), nwS.slice(0, 200))
    await go('#/statement/g%3A99', 400); step('a statement for a deleted goal falls back to everything', /Statement\s*Everything/.test($('#top').textContent))
    await go('#/settings/notify', 800); const off = saved().daily.on
    click('[data-p="daily"]'); await sleep(100); $('#dailyat').value = '07:30'; $('#dailyat').dispatchEvent(new w.Event('change', { bubbles: true }))
    step('daily reminder: off until turned on, at the chosen time', off === false && saved().daily.on && saved().daily.at === '07:30')
    click('[data-p="payday"]'); await sleep(100); $('#pdday').value = '1'; $('#pdamt').value = '15000'; click('[data-p="pdsave"]'); await sleep(200)
    step('payday reminder saved for the goal', JSON.stringify(saved().payday) === '{"day":1,"amt":15000,"goal":"House"}' && /Day 1: ₹15,000 to House/.test(txt()), JSON.stringify(saved().payday))
    await go('#/holdings/goals', 800); click('[data-p="gopen:0"]'); await sleep(50); click('[data-p="gedit:0"]'); await sleep(100); $('#pgname').value = 'Flat'; click('[data-p="goalsave"]'); await sleep(300)
    step('renaming the goal keeps its payday reminder', saved().payday.goal === 'Flat', JSON.stringify(saved().payday))
    click('[data-h="hide:nw"]'); await sleep(200)
    step('hide amounts covers spending', !/₹\d/.test(txt().split('Spending')[1].split('Progress')[0]), txt().slice(-500))
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'privacy') { // What leaves this phone, Network activity, Erase everything
    const t = Date.now()
    w.Native.netLog = () => JSON.stringify([{ t: t - 5000, host: 'priceapi.moneycontrol.com', status: 200, src: 'background' }, { t: t - 4000, host: 'api.mfapi.in', status: 0, src: 'app' },
      { t: t - 3000, host: 'evil.example', status: -1, src: 'app' }, { t: t - 2000, host: 'fonts.googleapis.com', status: -2, src: 'app' }])
    let erased = 0; w.Native.eraseAll = () => { erased++; return '' }
    files['portfolio.json'] = JSON.stringify({ holdings: [{ sym: 'TCS', qty: 1, avg: 1 }] }); w.eval('hd.pf = null')
    await go('#/settings/privacy', 800)
    click('[data-act="pv-leaves"]'); await sleep(100)
    const leaves = $('#sheet').textContent
    step('What leaves this phone: every host, what it carries, what never leaves', /Never sent anywhere/.test(leaves) && /priceapi\.moneycontrol\.com/.test(leaves) && /api\.dhan\.co/.test(leaves) && /fonts\.googleapis\.com/.test(leaves) && /quantities, buy prices/.test(leaves))
    w.eval('closeSheet()'); click('[data-act="pv-log"]'); await sleep(100)
    const log = $('#sheet').textContent.replace(/\s+/g, ' ')
    step('Network activity: per host today, an unknown host flagged, refused / failed shown', /evil\.example not on the list/.test(log) && /1 refused/.test(log) && /1 failed/.test(log) && /1 by the background check/.test(log), log.slice(0, 160))
    w.eval('closeSheet()'); w.localStorage.setItem('theme.id', 'mono-dark'); await go('#/settings/data', 400)
    click('[data-act="pv-erase"]'); await sleep(200)
    const armed = erased === 0 && /Tap again: erase everything/.test($('#view').textContent)
    click('[data-act="pv-erase"]'); await sleep(200)
    step('Erase everything: needs a second tap, then the phone side and the page storage are wiped', armed && erased === 1 && w.localStorage.getItem('theme.id') === null)
    console.log(errors.filter((e) => !/navigation|reload/i.test(e)).join('\n') || 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'watch') { // watchlists: Markets block, ☆ picker with a new list, chips, stock card, manage / delete
    files['portfolio.json'] = JSON.stringify({ watch: [{ sym: 'TCS', name: 'Tata Consultancy Services', et: '8345' }] }); w.eval('hd.pf = null')
    await go('#/markets', 9000)
    const m1 = $('#mwatch').textContent.replace(/\s+/g, ' ')
    step('Markets shows the watchlist with a live price', /Watchlists/.test(m1) && /TCS/.test(m1) && /₹\d/.test(m1), m1.slice(0, 120))
    await go('#/stock/INFY', 3000)
    click('[data-act="watch"]'); await sleep(200)
    $('#wlnew').value = 'IT'; click('[data-w="newfor"]'); await sleep(300)
    let pf = JSON.parse(files['portfolio.json']), infy = pf.watch.find((x) => x.sym === 'INFY'), it = pf.watchlists.find((l) => l.name === 'IT')
    step('☆ picker: new list created and the stock put in it', !!it && infy?.lists.join() === it.id && $('#wbtn').classList.contains('on'))
    click('[data-w="toggle:main"]'); await sleep(200)
    infy = JSON.parse(files['portfolio.json']).watch.find((x) => x.sym === 'INFY')
    step('a stock in two lists', infy.lists.length === 2)
    w.eval('closeSheet()'); await go('#/markets', 6000)
    click(`[data-w="sel:${it.id}"]`); await sleep(200)
    const itRows = [...d.querySelectorAll('#mwatch [data-push^="stock/"] .t1')].map((x) => x.textContent)
    click('[data-w="sel:main"]'); await sleep(200)
    const mainRows = [...d.querySelectorAll('#mwatch [data-push^="stock/"] .t1')].map((x) => x.textContent)
    step('chips split the lists', itRows.join() === 'INFY' && mainRows.join() === 'TCS,INFY', `IT: ${itRows} · main: ${mainRows}`)
    await go('#/sectors', 5000)
    w.eval('showMember(sx.data.rows[0], sx.data.rows[0].members[0])'); await sleep(6000)
    step('stock card has the Watchlist button', !!$('#sheet [data-w^="pickm:"]'), $('#sheet [data-w^="pickm:"]')?.textContent.trim())
    w.eval('closeSheet()'); await go('#/markets', 2000)
    click('[data-w="manage"]'); await sleep(100); click(`[data-w="del:${it.id}"]`); await sleep(50); click(`[data-w="del:${it.id}"]`); await sleep(200)
    pf = JSON.parse(files['portfolio.json'])
    step('delete a list: its stocks stay in their other lists', !pf.watchlists.some((l) => l.id === it.id) && pf.watch.find((x) => x.sym === 'INFY')?.lists.join() === 'main')
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'fmv2018') { // the bundled 31 Jan 2018 table against the live price feed's (adjusted) high that day
    w.eval(`(() => { const s = document.createElement('script'); s.src = 'fmv2018.js'; document.head.appendChild(s) })()`); await sleep(1500)
    // [symbol, ISIN, the factor later splits / bonuses put between the real price and the adjusted feed]
    const known = [['SBIN', 'INE062A01020', 1, 'none since'], ['HINDUNILVR', 'INE030A01027', 1, 'none since'], ['RELIANCE', 'INE002A01018', 2, 'bonus 1:1 Oct 2024'],
      ['TCS', 'INE467B01029', 2, 'bonus 1:1 Jun 2018'], ['INFY', 'INE009A01021', 2, 'bonus 1:1 Sep 2018'], ['ITC', 'INE154A01025', 1, 'its 1:2 bonus was Jul 2016, before'], ['HDFCBANK', 'INE040A01026', 4, 'split 2:1 Sep 2019 + bonus 1:1 Aug 2025']]
    const from = Date.UTC(2018, 0, 29) / 1000, to = Date.UTC(2018, 1, 3) / 1000
    for (const [sym, isin, factor, why] of known) {
      const j = await w.eval(`getJson('https://priceapi.moneycontrol.com/techCharts/indianMarket/stock/history?symbol=${sym}&resolution=1D&from=${from}&to=${to}&countback=6&currencyCode=INR')`)
      const i = j.t.findIndex((t) => new Date((t + 19800) * 1000).toISOString().slice(0, 10) === '2018-01-31'), feed = j.h[i], table = w.FMV2018[isin]
      const ratio = table / feed
      step(`31 Jan 2018 ${sym}: table / feed = ${factor} (${why})`, Math.abs(ratio / factor - 1) < 0.02, `table ${table} · feed ${feed} · ratio ${ratio.toFixed(3)}`)
    }
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'algos') { // the Algos tab against a fake laptop: pause, stop, edit after stopping
    const now = Math.floor(Date.now() / 1000) + 19800, day = new Date(now * 1000).toISOString().slice(0, 10)
    const set = { symbols: ['SBIN'], interval: '5m', params: { qty: 1 }, max_loss: 2000, max_qty: 100, max_orders: 40, day }
    const algo = { strategy: 'toy', defaults: { qty: 1, cost_bps: 3 }, status: 'running', pausing: false, auto: false, free: true, settings: set, log: ['started'],
      live: { t: now, pnl: 0, costs: 0, orders: 0, positions: [['SBIN', 10, 800, 805, now - 60, 790, 0]], trades: [], halted: false, why: '' } }
    const S = { now, closed: null, algos: [algo], battery: { plugged: true, percent: 90 }, awake: false, auto_warning: null, actions: [] }
    const calls = []
    w.__laptop = (m, p, b) => {
      calls.push(`${m} ${p}`); S.now = Math.floor(Date.now() / 1000) + 19800; algo.live.t = S.now
      if (p === '/api/algos/toy/pause') algo.pausing = JSON.parse(b).paused
      if (p === '/api/algos/toy/stop') { algo.status = 'stopping'; setTimeout(() => { algo.status = 'done'; Object.assign(algo.live, { halted: true, why: 'stop signal', positions: [] }) }, 300) }
      if (p === '/api/algos/toy/settings') { if (algo.status !== 'done') return { status: 409, body: '{"detail":"running"}' }; const q = JSON.parse(b); Object.assign(algo.settings, q) }
      if (p === '/api/algos/health') return { status: 200, body: JSON.stringify({ ok: false, host: 'stoklore', uptime: '2h 5m', checked: S.now - 19800, checks: [{ name: 'Database', ok: true, detail: 'answers in 3 ms' }, { name: 'Disk', ok: false, detail: '<b>1 GB</b> free' }] }) }
      return { status: 200, body: JSON.stringify(S) }
    }
    await go('#/algos', 400)
    step('algos: refreshes under another screen\'s card without drawing over it', (w.eval("$('sheet').innerHTML = '<h3>other</h3>'; $('sheet').classList.add('on'); renderAlgos(); $('sheet').textContent") === 'other'))
    w.eval('closeSheet()')
    step('algos: tab, a row with its pause button, free prices tag', /toy/.test($('#view').textContent) && !!$('[data-al="pause"][data-v="toy"]') && /FREE PRICES/.test($('#view').textContent))
    click('[data-al="open"][data-v="toy"]'); await sleep(50)
    click('#sheet [data-al="pause"]'); await sleep(100)
    step('algos: Pause new in the sheet reaches the laptop', calls.includes('POST /api/algos/toy/pause') && algo.pausing === true, calls.join(' | '))
    click('[data-al="open"][data-v="toy"]'); await sleep(50)
    click('#sheet [data-al="stop-ask"]'); await sleep(50)
    click('#sheet [data-al="stop"]'); await sleep(100)
    step('algos: Close & stop asks, then reaches the laptop', calls.includes('POST /api/algos/toy/stop'))
    await new Promise((r) => setTimeout(r, 2600)) // real time: the tab's 2 s refresh while it closes
    step('algos: shows it finished within seconds, not stuck on closing', /Finished for today/.test($('#view').textContent), $('#view').textContent.slice(0, 200))
    click('[data-al="open"][data-v="toy"]'); await sleep(50)
    step('algos: Change settings offered after a stop', !!$('#sheet [data-al="edit"]'))
    click('#sheet [data-al="edit"]'); await sleep(50)
    step('algos: the settings form scrolls when taller than the screen', $('#sheet').classList.contains('big'))
    $('#sheet [data-f="symbols"]').value = 'infy, tcs'; click('#sheet [data-al="iv"][data-v="15m"]'); $('#sheet [data-f="max_loss"]').value = '900'
    step('algos: only Save after a stop (no start today)', !!$('#sheet [data-al="save"]') && !$('#sheet [data-al="save-start"]'))
    click('#sheet [data-al="save"]'); await sleep(100)
    step('algos: saved settings reach the laptop', algo.settings.symbols.join() === 'INFY,TCS' && algo.settings.interval === '15m' && algo.settings.max_loss === 900 && algo.settings.params.qty === 1, JSON.stringify(algo.settings))
    click('[data-al="view"][data-v="server"]'); await sleep(100)
    step('algos: Server shows each health check, a problem flagged, server text escaped', calls.includes('GET /api/algos/health') && /Something needs a look/.test($('#view').textContent) && /answers in 3 ms/.test($('#view').textContent) && !!$('#view .al-dot.down') && !$('#view b'), $('#view').textContent.slice(0, 200))
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'trade') { // Trade mode against a fake server: open, watch, ticket, place, exit, live refused
    const pos = { id: 7, symbol: 'SBIN', direction: 'long', status: 'open', quantity: 10, entry_price: 800, current_price: 812.4, pnl: 124, stop_losses: [{ id: 'l1', price: 790, qty: 10 }], targets: [] }
    const home = { accounts: [{ id: 3, name: 'Paper 1' }], account: { id: 3, name: 'Paper 1' }, balance: 100000, used: 8000, available: 92000, realised: 0, unrealised: 124, pnl: 124, positions: [pos], pending: [], fills: [], live: false }
    const calls = [], bodies = {}
    w.__laptop = (m, p, b) => {
      calls.push(`${m} ${p}`); if (b) bodies[p] = JSON.parse(b)
      if (p.startsWith('/api/trade/home')) return { status: 200, body: JSON.stringify(home) }
      if (p.startsWith('/api/trade/watch')) return { status: 200, body: JSON.stringify({ lists: ['Swing', 'Banks'], list: 'Swing', symbols: ['SBIN', '<b>X</b>'] }) }
      if (p === '/api/trade/chart-template') return { status: 200, body: JSON.stringify({ intervals: ['1m', '5m', '15m', '1H', '1D'], interval: '5m', type: 'candles', colors: {}, indicators: [{ id: 'vol', name: 'Volume', kind: 'volume', on: true, color: '#5d606b' }, { id: 'vwap', name: 'VWAP', kind: 'vwap', on: false, color: '#b45cf2' }] }) }
      if (p === '/api/trade/order') return { status: 200, body: JSON.stringify({ id: 9, entry_price: 812.4, status: 'open' }) }
      if (p === '/api/trade/positions/7/close') return { status: 200, body: JSON.stringify({ closed_at: 812.4, trade_ids: [1] }) }
      if (p === '/api/algos/health') return { status: 200, body: JSON.stringify({ ok: true, host: 'stoklore', uptime: '1h 0m', checked: 1, checks: [{ name: 'Database', ok: true, detail: 'answers in 3 ms' }] }) }
      if (p === '/api/algos') return { status: 200, body: JSON.stringify({ now: 0, closed: null, algos: [], actions: [] }) }
      return { status: 404, body: '{"detail":"nope"}' }
    }
    await go('#/feed', 300)
    click('[data-act="trade"]'); await sleep(150)
    step('trade: the Trade button opens Trade mode on Home with P&L and the position', w.document.body.classList.contains('trade-on') && /Today/.test($('#tr-view').textContent) && /SBIN/.test($('#tr-view').textContent) && /₹92,000/.test($('#tr-view').textContent), $('#tr-view').textContent.slice(0, 160))
    click('#tr-tabs [data-v="watch"]'); await sleep(150)
    for (let i = 0; i < 40 && !/\d\.\d\d/.test($('#tr-view').textContent); i++) await new Promise((r) => setTimeout(r, 250)) // real time: the phone's own price requests
    step('trade: Watch lists the stocks with prices the phone fetched itself, server text escaped', /SBIN[\s\S]*\d,?\d+\.\d\d/.test($('#tr-view').textContent) && !$('#tr-view b') && /<b>X<\/b>/.test($('#tr-view').textContent) && !calls.some((c) => c.includes('/api/trade/stock')), $('#tr-view').textContent.slice(0, 160))
    click('#tr-view [data-tr="stock"][data-v="SBIN"]')
    for (let i = 0; i < 40 && !$('#tr-lwc'); i++) await new Promise((r) => setTimeout(r, 250)) // real time: the phone's own price request
    step('trade: a stock shows its chart, intervals, day stats and Sell/Buy with the price', !!$('#tr-lwc') && $('#tr-view .tv-ivs button.on')?.textContent === '5m' && /SELL/.test($('#tr-view .tv-sell').textContent) && /\d\.\d\d/.test($('#tr-view .tv-buy').textContent) && calls.includes('GET /api/trade/chart-template'), $('#tr-view').textContent.slice(0, 200))
    click('#tr-view [data-tr="iv"][data-v="15m"]'); await new Promise((r) => setTimeout(r, 1200))
    step('trade: changing the interval redraws on 15m bars, still without asking the server', $('#tr-view .tv-ivs button.on')?.textContent === '15m' && !!$('#tr-lwc svg, #tr-lwc canvas') && !calls.some((c) => c.includes('/api/trade/stock')))
    click('#tr-view [data-tr="ind"]'); await sleep(50); click('#tr-sheet [data-tr="ind-t"][data-v="vwap"]'); await sleep(50)
    step('trade: indicators sheet toggles VWAP and remembers it', /vwap/.test(w.eval("store.get('trade.ind','')")) && !!$('#tr-sheet .tr-sw.on')); click('#tr-sheet [data-tr="close"]'); await sleep(50)
    click('#tr-view [data-tr="ticket"][data-v="buy"]'); await sleep(80)
    click('#tr-sheet [data-tr="qty"][data-v="1"]'); click('#tr-sheet [data-tr="qty"][data-v="1"]'); await sleep(30)
    $('#tr-stop').value = '800'; $('#tr-tgt').value = '840'; $('#tr-stop').dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(30)
    step('trade: the ticket shows quantity 3 and the risk/reward bar', /\b3\b/.test($('#tr-sheet .tr-qty strong').textContent) && !!$('#tr-sheet .tr-rr'))
    click('#tr-sheet [data-tr="live-off"]'); await sleep(30)
    step('trade: Live stays off (paper only)', !!$('#tr-sheet .tr-mode button.on') && /Paper/.test($('#tr-sheet .tr-mode button.on').textContent))
    click('#tr-sheet [data-tr="place"]'); await sleep(120)
    const o = bodies['/api/trade/order'] || {}
    step('trade: Buy reaches the server as a paper order with stop and target', o.side === 'buy' && o.quantity === 3 && o.stop === 800 && o.target === 840 && o.mode === 'paper' && o.account_id === 3, JSON.stringify(o))
    step('trade: the ticket closes after placing', !$('#tr-sheet').classList.contains('on'))
    click('#tr-tabs [data-v="orders"]'); await sleep(150)
    click('#tr-view [data-tr="exit-ask"][data-v="7"]'); await sleep(50)
    step('trade: Exit asks first', /Exit SBIN\?/.test($('#tr-sheet').textContent) && !calls.includes('POST /api/trade/positions/7/close'))
    click('#tr-sheet [data-tr="exit"]'); await sleep(120)
    step('trade: confirming exits through the server', calls.includes('POST /api/trade/positions/7/close'))
    click('#tr-tabs [data-v="server"]'); await sleep(150)
    step('trade: Server shows the health checks', /All systems normal/.test($('#tr-view').textContent) && /answers in 3 ms/.test($('#tr-view').textContent))
    step('trade: Back leaves Trade mode', w.onBack() === true && !w.document.body.classList.contains('trade-on'))
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'tax') { // ITR export: grandfathering fetched live, bonus at zero cost, the buys editor
    files['portfolio.json'] = JSON.stringify({ holdings: [{ sym: 'TCS', name: 'Tata Consultancy Services', isin: 'INE467B01029', et: '8345', qty: 30, avg: 1000,
      lots: [{ d: '2017-05-02', q: 20, p: 1200 }, { d: '2024-06-03', q: 10, p: 3800 }] }],
      sells: [{ id: 's1', sym: 'TCS', name: 'Tata Consultancy Services', isin: 'INE467B01029', d: w.eval('todayIST()'), q: 5, p: 3200, buys: [{ d: '2017-05-02', q: 5, p: 1200 }] }] }); w.eval('hd.pf = null')
    await go('#/reports/tax', 15000)
    const fmv = JSON.parse(files['portfolio.json']).fmv || {}
    step('grandfathering: 31 Jan 2018 value fetched for a 2017 buy', fmv.TCS > 1000 && fmv.TCS < 4000, `TCS 31 Jan 2018 = ${fmv.TCS}`)
    click(`[data-r="taxcsv:${w.eval('fyOf(todayIST())')}"]`); await sleep(300)
    const lt = (exported || '').split('\n').find((l) => l.startsWith('On or before'))
    step('ITR export: Schedule 112A row, grandfathered cost', /SCHEDULE 112A/.test(exported || '') && !!lt && lt.includes('INE467B01029') && (!fmv.TCS || lt.includes((5 * Math.max(1200, Math.min(fmv.TCS, 3200))).toFixed(2))), lt)
    w.eval(`actionSheet('hTCS', { kind: 'bonus', a: 1, b: 1, d: '2026-11-20' })`); await sleep(100); click('[data-r="asave"]'); await sleep(300)
    const tcs = JSON.parse(files['portfolio.json']).holdings[0]
    step('bonus: a zero-cost lot, same average as halving', tcs.qty === 60 && Math.abs(tcs.avg - (20 * 1200 + 10 * 3800) / 60) < 1e-9 && tcs.lots.at(-1).p === 0 && tcs.lots.at(-1).bonus && tcs.lots.at(-1).d === '2026-11-20', JSON.stringify(tcs.lots))
    w.eval(`lotsSheet('hTCS')`); await sleep(100); $('#ld-1').value = '2019-03-01'; click('[data-r="lotsave"]'); await sleep(300)
    step('buys editor: a lot\'s date changed (transfer from another demat)', JSON.parse(files['portfolio.json']).holdings[0].lots[1].d === '2019-03-01')
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'networth') { // net worth on a seeded portfolio: add, totals, card, delete, import diff
    files['portfolio.json'] = JSON.stringify({ holdings: [{ sym: 'TCS', qty: 10, avg: 3000, et: '8345' }, { sym: 'INFY', qty: 5, avg: 1400 }],
      assets: [{ id: 'n1', kind: 'loan', name: 'Car loan', value: 200000, d: '2026-11-01' }], imported: Date.now() - 40 * 864e5 }); w.eval('hd.pf = null')
    await go('#/reports/networth', 9000)
    click('[data-r="nwadd"]'); await sleep(100); click('[data-r="nakind:epf"]'); await sleep(50)
    $('#naname').value = 'My EPF'; $('#naval').value = '300000'; $('#nad').value = '2026-04-01'; $('#narate').value = '8.25'; click('[data-r="nasave"]'); await sleep(600)
    const saved = JSON.parse(files['portfolio.json']).assets
    const n = w.eval('JSON.stringify(netWorthNow())'), nw = JSON.parse(n)
    step('net worth: EPF added, grows, loan subtracts', saved.length === 2 && saved[1].kind === 'epf' && saved[1].rate === 8.25 && nw.owed === 200000 && nw.other > 300000 && Math.abs(nw.total - (nw.holdings + nw.other - 200000)) < 1 && /Net worth/.test($('#view').textContent),
      `total ${Math.round(nw.total)} = holdings ${Math.round(nw.holdings)} + other ${Math.round(nw.other)} - owed ${nw.owed} · split ${nw.split.map((x) => x.cls).join(',')}`)
    await go('#/holdings', 3000)
    const seg = [...d.querySelectorAll('[data-h^="hview:"]')].map((b) => b.textContent).join('|')
    step('Wealth: Portfolio / Net worth / Goals buttons and the re-import nudge', seg === 'Portfolio|Net worth|Goals' && /Re-import/.test($('#view').textContent), seg)
    click('[data-h="hview:nw"]'); await sleep(200)
    const nwView = /Everything else you own or owe/.test($('#view').textContent) && /Car loan/.test($('#view').textContent) && !$('[data-h^="hold:"]')
    click('[data-h="hview:pf"]'); await sleep(200)
    step('Net worth button shows net worth on Holdings; Portfolio goes back', nwView && !!$('[data-h^="hold:"]') && w.localStorage.getItem('holdings.view') === 'pf')
    // each view hides on its own
    click('[data-h="hide:pf"]'); await sleep(300)
    const pfHidden = /₹ ••••/.test($('.hsum').textContent)
    click('[data-h="hview:nw"]'); await sleep(200)
    const nwStillShown = !/₹ ••••/.test($('.hsum').textContent) && $('.hsum [data-h="hide:nw"]')?.textContent.trim() === 'Hide amounts'
    click('[data-h="hide:nw"]'); await sleep(300)
    const nwHidden = /₹ ••••/.test($('.hsum').textContent)
    click('[data-h="hview:pf"]'); await sleep(100); click('[data-h="hide:pf"]'); await sleep(300)
    const pfBack = !/₹ ••••/.test($('.hsum').textContent)
    const savedH = JSON.parse(files['portfolio.json'])
    step('hide amounts: Portfolio and Net worth each have their own switch', pfHidden && nwStillShown && nwHidden && pfBack && savedH.hide === false && savedH.hideNw === true, `${pfHidden} ${nwStillShown} ${nwHidden} ${pfBack}`)
    click('[data-h="hview:nw"]'); await sleep(100); click('[data-h="hide:nw"]'); await sleep(200); click('[data-h="hview:pf"]'); await sleep(200)
    await go('#/settings/data', 800); click('[data-h="paste"]'); await sleep(100); $('#hpaste').value = 'TCS 12 3000\nINFY 5 1400\nHDFCBANK 3 1600'; click('[data-h="pasted"]'); await until(matched, 15000); await sleep(300)
    step('import review shows what changed', /1 new/.test($('#view').textContent) && /1 changed/.test($('#view').textContent) && /TCS 10 → 12/.test($('#view').textContent), $('#view .panel .t2')?.textContent.replace(/\s+/g, ' ').trim())
    click('[data-h="rcancel"]'); await sleep(200)
    await go('#/reports/networth', 1500)
    click(`[data-r="nwedit:${saved[1].id}"]`); await sleep(100); click('[data-r="nadel"]'); await sleep(50); click('[data-r="nadel"]'); await sleep(300)
    step('net worth: delete', JSON.parse(files['portfolio.json']).assets.length === 1)
    // monthly contribution: set up with day 1 (so it's due today), the reminder route opens the prompt, done adds it
    click('[data-r="nwadd"]'); await sleep(100); click('[data-r="nakind:ppf"]'); await sleep(50)
    $('#naval').value = '100000'; $('#nad').value = '2026-01-01'; $('#narate').value = '7.1'; click('[data-r="nasip:1"]'); await sleep(50)
    $('#nasamt').value = '5000'; $('#nasday').value = '1'; click('[data-r="nasave"]'); await sleep(600)
    const ppfA = JSON.parse(files['portfolio.json']).assets.find((a) => a.kind === 'ppf'), before = w.eval(`assetValue(portfolio().assets.find(a => a.kind === 'ppf'), todayIST(), null)`)
    await go('#/reports/networth/due', 1500)
    const prompted = /Monthly savings due/.test($('#sheet').textContent) && !!$(`#sipamt-${ppfA.id}`)
    $(`#sipamt-${ppfA.id}`).value = '6000'; click(`[data-r="sipdone:${ppfA.id}"]`); await sleep(800)
    const ppfB = JSON.parse(files['portfolio.json']).assets.find((a) => a.kind === 'ppf'), after = w.eval(`assetValue(portfolio().assets.find(a => a.kind === 'ppf'), todayIST(), null)`)
    step('monthly contribution: due prompt from the reminder, changed amount saved, value up', ppfA.sip.amt === 5000 && ppfA.sip.day === 1 && prompted
      && ppfB.adds.length === 1 && ppfB.adds[0].amt === 6000 && ppfB.adds[0].sip && Math.round(after - before) === 6000 && w.eval('dueContributions(portfolio().assets, todayIST()).length') === 0,
      `${Math.round(before)} -> ${Math.round(after)}`)
    const skPf = JSON.parse(files['portfolio.json']).engage.streak
    await go('#/holdings/nw', 1500)
    step('savings streak: shown on Net worth after confirming, given to the job', /🔥 1 month in a row/.test($('#view').textContent) && /This month is in/.test($('#view').textContent) && skPf?.n === 1 && skPf.day === 1, JSON.stringify(skPf))
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'hide') { // "Hide amounts" on a seeded portfolio: Holdings, the card, Reports
    files['portfolio.json'] = JSON.stringify({ holdings: [{ sym: 'TCS', qty: 10, avg: 3000, date: '2024-06-03', et: '8345' }] }); w.eval('hd.pf = null')
    await go('#/holdings', 8000)
    const shown = /₹\d/.test($('#view').textContent)
    const label0 = $('.hsum [data-h="hide:pf"]')?.textContent.trim()
    click('[data-h="hide:pf"]'); await sleep(800)
    step('hide switch: labelled, on the summary, label flips', label0 === 'Hide amounts' && $('.hsum [data-h="hide:pf"]')?.textContent.trim() === 'Show amounts' && !$('#top [data-h^="hide"]'), `${label0} -> ${$('.hsum [data-h="hide:pf"]')?.textContent.trim()}`)
    const txt = () => $('#view').textContent.replace(/No alerts. Add one:[^<]*?today"./, '') + ($('#sheet').classList.contains('on') ? $('#sheet').textContent : '')
    const txt0 = txt()
    const hid = JSON.parse(files['portfolio.json']).hide === true && !/₹\s?\d/.test(txt()) && /₹ ••••/.test(txt()) && /%/.test(txt())
    click('[data-h^="hold:"]'); await sleep(200)
    const card = !/₹\s?[0-9]{2,}/.test($('#sheet').textContent.replace(/Price₹[0-9,.]+/, '')) // the live price is public
    w.eval('closeSheet()'); await go('#/reports/returns', 6000)
    const rep = !/₹\s?\d/.test($('#view').textContent) && /%/.test($('#view').textContent)
    step('hide amounts: Holdings, the card and Reports show percentages only', shown && hid && card && rep, `${shown} ${hid} ${card} ${rep} · ${$('#view .fbig')?.textContent} · leak: ${(txt0.match(/.{30}₹\s?\d.{20}/g) || []).join(' | ')}`)
    await go('#/settings/privacy', 500); click('[data-h="hide:pf"]'); await sleep(300)
    step('shown again from Settings', JSON.parse(files['portfolio.json']).hide === false)
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  if (process.env.ONLY === 'reports') { // just the Returns tab on a seeded portfolio
    files['portfolio.json'] = JSON.stringify({ holdings: [{ sym: 'TCS', qty: 10, avg: 3000, date: '2024-06-03', et: '8345' }] }); w.eval('hd.pf = null')
    await go('#/reports/returns', 12000)
    step('Returns (seeded)', /would be worth/.test($('#view').textContent), $('#view').textContent.replace(/\s+/g, ' ').slice(0, 500) + ' || nifty=' + w.eval('JSON.stringify(rp.nifty === undefined ? "undef" : rp.nifty === null ? null : rp.nifty.length)'))
    console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0)
  }
  // app updates: the real releases list (the stand-in bridge reports version 2.0, so the published 3.x is newer)
  await go('#/settings/about', 600)
  click('[data-act="upd-check"]'); await sleep(6000)
  w.Native.version = () => '99.0-dev.3'; w.eval('closeSheet()')
  click('[data-act="upd-check"]'); await sleep(6000)
  step('dev build: suggests the stable release, not forced', /development build/.test($('#sheet').textContent) && /Stay on this build/.test($('#sheet').textContent) && /Export a backup/.test($('#sheet').textContent), $('#sheet h3')?.textContent)
  w.Native.version = () => '2.0'; w.eval('closeSheet()')
  click('[data-act="upd-check"]'); await sleep(6000)
  step('update check offers the newer release', /Stoklore \d+\.\d+(\.\d+)? is available/.test($('#sheet').textContent) && !!$('#sheet [data-ext*="github.com/Karthik002002/Stoklore/releases/"]'), $('#sheet h3')?.textContent)
  const offered = $('#sheet [data-act="upd-later"]')?.dataset.v; click('[data-act="upd-later"]'); await sleep(100)
  step('"Later" skips that version', w.localStorage.getItem('update.skip') === offered && !$('#sheet').classList.contains('on'))
  // Settings → About (ONLY=about runs just this)
  await go('#/settings/about', 800)
  step('About: name, version, repo; nobody\'s name', $('.abt h2')?.textContent === 'Stoklore' && /\d/.test($('.abt-v')?.textContent) && !!$('[data-ext="https://github.com/Karthik002002/Stoklore"]') && !!$('[data-act="pv-leaves"]') && !!$('[data-act="upd-auto"]') && !!$('[data-ext*="/issues/new?title=Feature"]')
    && !/karthik/i.test($('#view').textContent) && !d.querySelector('[data-ext^="mailto:"]') && !/linkedin/i.test($('#view').innerHTML), $('#view').textContent)
  if (process.env.ONLY === 'about') { console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0) }
  await go('#/feed', 300)
  // Dhan's holdings exports (test/fixtures, personal lines replaced), shared to the app; ONLY=dhan runs just this
  const dhan = async (file, expect) => {
    w.onSharedFile(file, fs.readFileSync(path.join(ASSETS, '..', 'test', 'fixtures', file)).toString('base64'), null); await until(matched, 21000); await sleep(300)
    const got = w.eval('hd.review ? hd.review.rows.map(r => r.name + "=" + (r.sym || "-") + ":" + r.status + ":" + r.qty + "@" + r.avg).join(" | ") : "no review"')
    step(`Dhan export ${file}`, expect.every((re) => re.test(got)) && !/Investment/.test(got), got)
    w.eval('hd.review = null'); await go('#/feed', 300)
  }
  await dhan('dhan-eq.csv', [/KRBL=KRBL:ok:3@400.4/, /Marico=MARICO:ok:1@874.35/, /Ginni Filaments=GINNIFILA:ok:22@44.45/])
  await dhan('dhan-etf.csv', [/\(NIFTYBEES\)=NIFTYBEES:ok:163@274.07/, /Liquid ETF=MF153725:ok:5@1058.58/])
  // .xlsx (Zerodha Console shape, two sheets) and an HTML table saved as .xls, shared to the app
  w.onSharedFile('holdings.xlsx', fs.readFileSync(path.join(ASSETS, '..', 'test', 'fixtures', 'holdings-sample.xlsx')).toString('base64'), null); await until(matched, 21000); await sleep(300)
  const xl = w.eval('hd.review ? hd.review.rows.map(r => r.name + "=" + (r.sym || "-") + ":" + r.status + ":" + r.qty + "@" + r.avg).join(" | ") : "no review"')
  step('Excel workbook: every sheet imported', /TCS=TCS:ok:10@3450.5/.test(xl) && /NIFTYBEES=NIFTYBEES:ok:100@250/.test(xl) && /Parag Parikh[^|]*=MF\d+:ok:1234.567@72.9/.test(xl), xl)
  w.eval('hd.review = null'); await go('#/feed', 300)
  w.onSharedFile('export.xls', Buffer.from('<html><table><tr><th>Stock Symbol</th><th>Qty</th><th>Average Cost Price</th></tr><tr><td>INFY</td><td>2</td><td>1,400.00</td></tr></table></html>').toString('base64'), null); await until(matched, 15000); await sleep(300)
  const hx = w.eval('hd.review ? hd.review.rows.map(r => r.name + "=" + (r.sym || "-") + ":" + r.status + ":" + r.qty + "@" + r.avg).join(" | ") : "no review"')
  step('HTML ".xls" export', /INFY=INFY:ok:2@1400/.test(hx), hx)
  w.eval('hd.review = null'); await go('#/feed', 300)
  if (process.env.ONLY === 'dhan') { console.log(errors.length ? errors.join('\n') : 'no script errors'); w.close(); process.exit(0) }
  step('boot: Feed built from live ET data', $('#feed')?.children.length > 40, `${$('#feed')?.children.length} card slots, first: ${$('#feed .fk')?.textContent}`)
  step('tabs', [...d.querySelectorAll('#tabs button')].map((b) => b.textContent).join(',') === 'Feed,Wealth,Markets,Sectors,Algos,Settings')

  await go('#/holdings', 800)
  step('holdings: empty state', /Your holdings, live/.test($('#view').textContent))
  await go('#/settings/data', 800); click('[data-h="paste"]'); await sleep(100)
  $('#hpaste').value = 'TCS 10 3450\nTata Motors, 20, 712.40\nNIFTYBEES 100 250\nINE009A01021 5 1400\nHDFC Bank 7\n'
  click('[data-h="pasted"]'); await until(matched, 13000); await sleep(300)
  const rv = w.eval('hd.review.rows.map(r => r.name + "=" + (r.sym || "-") + ":" + r.status).join(" | ")')
  step('import review matched rows', /TCS=TCS:ok/.test(rv) && /HDFC Bank=HDFCBANK/.test(rv) && /INE009A01021=-:pick/.test(rv), rv)
  click('[data-h="rsave"]'); await sleep(9000)
  const pf = JSON.parse(files['portfolio.json'] || '{}')
  step('saved portfolio.json', pf.holdings?.length === 4, pf.holdings?.map((h) => `${h.sym}×${h.qty}@${h.avg}`).join(', '))
  const tot = w.eval('JSON.stringify(hd.val && hd.val.total)')
  step('valued live', JSON.parse(tot)?.priced >= 3, tot)
  step('holdings screen rendered', /Current value/.test($('#view').textContent) && d.querySelectorAll('[data-h^="hold:"]').length === JSON.parse(files['portfolio.json']).holdings.length)

  click('[data-h="alerts"]'); await sleep(50); click('[data-h="alert"]'); await sleep(100)
  const suggested = $('#aval')?.value
  click('[data-h="asave"]'); await sleep(100)
  click('[data-h="alerts"]'); await sleep(50); click('[data-h="alert"]'); await sleep(100); click('[data-h="akind:price"]'); await sleep(100); click('[data-h="amode:up"]'); await sleep(100); click('[data-h="asave"]'); await sleep(100)
  click('[data-h="alerts"]'); await sleep(50); click('[data-h="alert"]'); await sleep(100); click('[data-h="akind:sday"]'); await sleep(100); click('[data-h="amode:exit"]'); await sleep(100)
  const zone = [$('#aval')?.value, $('#aval2')?.value]
  click('[data-h="asave"]'); await sleep(100)
  click('[data-h="alerts"]'); await sleep(50); click('[data-h="alert"]'); await sleep(100); click('[data-h="akind:trail"]'); await sleep(100); click('[data-h="asave"]'); await sleep(100)
  const al = JSON.parse(files['portfolio.json']).alerts
  step('alerts saved', al.length === 4 && al[0].kind === 'value' && al[0].mode === 'below' && al[1].kind === 'price' && al[1].mode === 'up' && al[1].sym
    && al[2].kind === 'sday' && al[2].mode === 'exit' && al[2].value < al[2].value2 && al[3].kind === 'trail',
    `suggested ${suggested}, zone ${zone}; ${al.map((a) => a.kind + '/' + (a.mode || '') + ':' + (a.sym || '') + ':' + a.value + (a.value2 != null ? '..' + a.value2 : '')).join(', ')}`)
  click('[data-h="alerts"]'); await sleep(100)
  step('alert lines read', /crosses above ₹/.test($('#sheet').textContent) && /today leaves/.test($('#sheet').textContent), [...d.querySelectorAll('#sheet .t1')].map((x) => x.textContent).filter((x) => /above|below|leaves|Protect/.test(x)).join(' | '))
  click('[data-h="close"]'); await go('#/settings/notify', 1500); click('[data-h="notify:2h"]'); await sleep(100)
  step('notify setting saved (Settings → Notifications)', JSON.parse(files['portfolio.json']).notify === '2h')
  await go('#/holdings', 3000)

  click(d.querySelector('[data-h^="hold:"]')); await sleep(200)
  step('holding card opens', $('#sheet').classList.contains('on') && /Chart/.test($('#sheet').textContent))
  w.eval('closeSheet()')

  await go('#/settings/data', 800); click('[data-h="export"]'); await sleep(200)
  const bk = JSON.parse(exported || '{}')
  step('backup export', bk.app === 'stoklore' && bk.portfolio.holdings.length === 4 && bk.portfolio.alerts.length === 4, Object.keys(bk.settings || {}).join(','))
  files['portfolio.json'] = '{}'; w.eval('hd.pf = null')
  w.eval(`importBackup(${JSON.stringify(exported)})`); await sleep(2000)
  step('backup import', JSON.parse(files['portfolio.json']).holdings.length === 4)

  // auto-backup: pick a folder, a save writes it; a "reinstall" (phone emptied, folder access lost) restores from it
  await go('#/settings/data', 800)
  click('[data-act="bk-pick"]'); await sleep(300)
  const bk1 = folderFiles['stoklore-backup.json'] && JSON.parse(folderFiles['stoklore-backup.json'])
  step('auto-backup written to the folder', bk1?.portfolio?.holdings.length === 4 && Object.keys(folderFiles).length === 2 && /Auto-backup/.test($('#view').textContent), Object.keys(folderFiles).join(','))
  const before = files['portfolio.json']
  files['portfolio.json'] = JSON.stringify({ holdings: [], watch: [], alerts: [] }); w.eval('hd.pf = null'); folder = ''
  w.eval('autoBackup()'); await sleep(50)
  step('an empty phone never overwrites the backup', JSON.parse(folderFiles['stoklore-backup.json']).portfolio.holdings.length === 4)
  click('[data-act="bk-pick"]'); await sleep(300)
  step('reinstall: the folder offers its backup', /Backup found in Documents\/Stoklore/.test($('#sheet').textContent) && /4 holdings/.test($('#sheet').textContent), $('#sheet h3')?.textContent)
  click('[data-act="bk-restore"]'); await sleep(800)
  step('reinstall: restored from the folder', JSON.parse(files['portfolio.json']).holdings.length === 4 && JSON.parse(files['portfolio.json']).alerts.length === JSON.parse(before).alerts.length)

  // v3.5: encrypted backups - export sealed, restore asks for the passphrase
  await go('#/settings/data', 800)
  click('[data-act="bk-pass"]'); await sleep(100)
  $('#bkp1').value = 'hunter22pass'; $('#bkp2').value = 'hunter22pass'; click('[data-act="bk-setpass"]'); await sleep(300)
  click('[data-h="export"]'); await sleep(200)
  const sealedBk = JSON.parse(exported || '{}')
  step('encrypted export hides the holdings', sealedBk.kind === 'backup-enc' && !/TCS/.test(exported) && JSON.parse(folderFiles['stoklore-backup.json']).kind === 'backup-enc')
  files['portfolio.json'] = '{}'; w.eval('hd.pf = null')
  w.eval(`importBackup(${JSON.stringify(exported)})`); await sleep(200)
  $('#bkpass').value = 'wrong'; click('[data-act="bk-unlock"]'); await sleep(100)
  const stillAsks = !!$('#bkpass') && $('#sheet').classList.contains('on')
  $('#bkpass').value = 'hunter22pass'; click('[data-act="bk-unlock"]'); await sleep(1500)
  step('encrypted restore: wrong passphrase refused, right one restores', stillAsks && JSON.parse(files['portfolio.json']).holdings.length === 4)
  w.Native.setBackupPass('')

  // v3.5: split / bonus, undo, dividends, the Reports screen
  const tcs0 = JSON.parse(files['portfolio.json']).holdings.find((h) => h.sym === 'TCS')
  await go('#/holdings', 1500)
  w.eval(`actionSheet(${JSON.stringify(tcs0.id)}, { kind: 'bonus', a: 1, b: 1 })`); await sleep(100)
  const pre = $('#rapre')?.textContent
  click('[data-r="asave"]'); await sleep(300)
  const tcs1 = JSON.parse(files['portfolio.json']).holdings.find((h) => h.sym === 'TCS')
  step('bonus 1:1 doubles the shares, halves the price', tcs1.qty === tcs0.qty * 2 && Math.abs(tcs1.avg - tcs0.avg / 2) < 1e-9, `${pre} | ${tcs0.qty}@${tcs0.avg} -> ${tcs1.qty}@${tcs1.avg}`)
  await go('#/reports/actions', 300)
  click('[data-r^="undo:"]'); await sleep(50); click('[data-r^="undo:"]'); await sleep(200)
  const tcs2 = JSON.parse(files['portfolio.json']).holdings.find((h) => h.sym === 'TCS')
  step('undo puts it back', tcs2.qty === tcs0.qty && tcs2.avg === tcs0.avg && JSON.parse(files['portfolio.json']).actions.length === 0)
  click('[data-r="tab:dividends"]'); await sleep(100)
  click('[data-r="pick:div"]'); await sleep(100); click(`[data-r="div:${tcs0.id}"]`); await sleep(100)
  $('#rdps').value = '11'; $('#rdps').dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(50)
  const filled = $('#ramt').value
  click('[data-r="dsave"]'); await sleep(300)
  const dv = JSON.parse(files['portfolio.json']).divs
  step('dividend logged from per-share × shares', +filled === 11 * tcs0.qty && dv.length === 1 && dv[0].amt === 11 * tcs0.qty && /last 12 months/.test($('#view').textContent), `${filled} · ${$('#view .fbig')?.textContent}`)

  // v3.6: a sale (oldest shares first), the Tax tab, Returns vs the Nifty 50
  await go('#/holdings', 1500)
  w.eval(`sellSheet(${JSON.stringify(tcs0.id)})`); await sleep(100)
  $('#sq').value = '4'; $('#sp').value = String(tcs0.avg + 100); $('#sd').value = w.eval('todayIST()'); $('#sq').dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(50)
  const spre = $('#spre').textContent
  click('[data-r="ssave"]'); await sleep(300)
  const pfS = JSON.parse(files['portfolio.json'])
  step('sale recorded, shares reduced', pfS.sells.length === 1 && pfS.holdings.find((h) => h.sym === 'TCS').qty === tcs0.qty - 4 && /Gain/.test(spre), spre)
  await go('#/reports/tax', 2500)
  step('Tax tab: estimate and the sale', /Estimated tax on sales/.test($('#view').textContent) && /TCS · 4 @/.test($('#view').textContent) && /Not tax advice/.test($('#view').textContent), $('#view .fbig')?.textContent)
  click('[data-r^="sundo:"]'); await sleep(50); click('[data-r^="sundo:"]'); await sleep(2500)
  step('undo a sale puts the shares back', JSON.parse(files['portfolio.json']).holdings.find((h) => h.sym === 'TCS').qty === tcs0.qty && JSON.parse(files['portfolio.json']).sells.length === 0)
  w.eval(`{ const p = portfolio(); savePortfolio({ ...p, holdings: p.holdings.map((h) => h.sym === 'TCS' ? { ...h, date: '2024-06-03', lots: null } : h) }) }`)
  await go('#/reports/returns', 20000)
  step('Returns: XIRR and the Nifty 50 on the same days', /Your yearly return/.test($('#view').textContent) && /would be worth/.test($('#view').textContent), $('#view').textContent.replace(/\s+/g, ' ').slice(0, 400) + ' || nifty=' + w.eval('JSON.stringify(rp.nifty === undefined ? "undef" : rp.nifty === null ? null : rp.nifty.length)'))

  // v3.7: 52-week / volume alerts, Dhan sync (stand-in API), upcoming events
  await go('#/holdings', 1500)
  click('[data-h="alerts"]'); await sleep(50); click('[data-h="alert"]'); await sleep(100); click('[data-h="akind:hi52"]'); await sleep(100); click('[data-h="asave"]'); await sleep(100)
  click('[data-h="alerts"]'); await sleep(50); click('[data-h="alert"]'); await sleep(100); click('[data-h="akind:volx"]'); await sleep(100); click('[data-h="asave"]'); await sleep(100)
  const ma = JSON.parse(files['portfolio.json']).alerts.filter((a) => ['hi52', 'volx'].includes(a.kind))
  click('[data-h="alerts"]'); await sleep(100)
  step('52-week high and volume spike alerts', ma.length === 2 && ma[0].sym === null && ma[1].value === 3 && /new 52-week high/.test($('#sheet').textContent), ma.map((a) => `${a.kind}:${a.sym}:${a.value}`).join(' '))
  w.eval('closeSheet()'); await go('#/settings/data', 800); click('[data-r="broker"]'); await sleep(100)
  $('#bktok').value = 'expired-token-xxxxxxxxxxxx'; w.__toasts = []; w.eval("{ const t0 = toast; toast = (m) => { (window.__toasts = window.__toasts || []).push(m); t0(m) } }")
  click('[data-r="bksave"]'); await sleep(300)
  const refused = (w.__toasts || []).some((m) => /expired/.test(m))
  w.Native.setBroker('good-token-xxxxxxxxxxxxxxxx'); await go('#/settings/data', 800); click('[data-r="broker"]'); await sleep(100); click('[data-r="bksync"]'); await sleep(6000)
  const dr = w.eval('hd.review ? hd.review.from + ":" + hd.review.mode + ":" + hd.review.rows.map(r => r.sym + "=" + r.status + ":" + r.qty).join(",") : "no review"')
  step('Dhan sync: expired token explained, holdings into the review (replace)', refused && /^Dhan:replace:/.test(dr) && /TCS=ok:10/.test(dr) && /INFY=ok:4/.test(dr), dr)
  click('[data-h="rcancel"]'); await sleep(200)
  w.eval(`loadFilings(true)`); await sleep(8000)
  step('events: upcoming dates saved for the reminder', Array.isArray(JSON.parse(files['portfolio.json']).events), `${JSON.parse(files['portfolio.json']).events.length} upcoming · ${(JSON.parse(files['portfolio.json']).events[0] || {}).d || ''}`)

  w.eval('feedReset(); fd.cards = []'); await go('#/feed', 6000)
  step('feed: holdings card second', w.eval('fd.cards[1] && fd.cards[1].kind') === 'holdings')

  // filter templates: a ready-made one, then one of your own, then used from Settings
  await go('#/feed', 1500)
  click('[data-act="feed-filter"]'); await sleep(300)
  click('[data-fx="tpl:b:Losers only"]'); await sleep(50); click('[data-fx="apply"]'); await sleep(500)
  const losers = w.eval('fd.cards.filter(c => c.member).every(c => c.member.change_pct < 0) && fd.cards.length > 5')
  step('template "Losers only" applied', losers && /Losers only/.test($('#top').textContent), $('#top small')?.textContent)
  click('[data-act="feed-filter"]'); await sleep(300)
  click('[data-fx="kinds:news"]'); click('[data-fx="caps:large"]'); await sleep(50)
  $('#ftname').value = 'Big news'; click('[data-fx="tsave"]'); await sleep(100)
  const saved = JSON.parse(w.localStorage.getItem('feed.templates') || '[]')
  step('own template saved', saved[0]?.name === 'Big news' && saved[0].filter.kinds.join() === 'losers,news' && saved[0].filter.caps.join() === 'large', JSON.stringify(saved[0]))
  w.eval('closeSheet()')
  await go('#/settings/feed', 800)
  click(`[data-act="tpl-use"][data-v="${saved[0].id}"]`); await sleep(300)
  step('template used from Settings', w.eval('JSON.stringify(fd.filter)') === JSON.stringify(saved[0].filter) && /in use/.test($('#view').textContent))
  click('[data-act="tpl-use"][data-v="b:Gainers only"]'); await sleep(200)
  click(`[data-act="tpl-del"][data-v="${saved[0].id}"]`); await sleep(200)
  step('own template removed', JSON.parse(w.localStorage.getItem('feed.templates')).length === 0)
  // the top bar's beat label opens the picker and sets the interval
  await go('#/markets', 1500)
  step('top bar shows the beat', $('#rbeat')?.textContent === '5m', $('#rbeat')?.textContent)
  click('[data-act="beat-menu"]'); await sleep(100)
  click('[data-beat="30"]'); await sleep(100)
  step('beat picked from the top bar', w.localStorage.getItem('refresh.every') === '30' && $('#rbeat').textContent === '30s' && !$('#sheet').classList.contains('on'))
  await go('#/stock/TCS', 1500)
  step('stock screen has the control', !!$('#rbeat') && $('#rbeat').textContent === '30s')
  // auto-refresh: 15s beat (market hours faked open) reloads the screen on its own
  click('[data-act="beat-menu"]'); await sleep(100); click('[data-beat="15"]'); await sleep(100)
  w.marketOpen = () => true
  await go('#/markets', 3000)
  const at0 = w.eval('current.at'); await until(() => w.eval('current.at') > at0, 16500)
  step('auto-refresh every 15s', w.localStorage.getItem('refresh.every') === '15' && w.eval('current.at') > at0, `${(w.eval('current.at') - at0) / 1000}s later`)
  w.marketOpen = () => false; const at1 = w.eval('current.at'); await sleep(16000)
  step('15s beat sleeps while the market is shut', w.eval('current.at') === at1)
  await go('#/settings/chart', 500); click('[data-act="refresh-every"][data-v="0"]'); await sleep(100)

  // fundamentals from screener.in: results, ratios, growth, every tab
  await go('#/stock/TCS', 9000)
  const txt = (id) => (d.getElementById(id)?.textContent || '').replace(/\s+/g, ' ')
  step('stock: latest results', /Latest results · \w{3} \d{4}/.test(txt('results')) && /Net profit/.test(txt('results')), txt('results').slice(0, 120))
  step('stock: fundamentals + growth + pros/cons', /Stock P\/E/.test(txt('fund')) && /Compounded Sales Growth/.test(txt('fund')) && /Pros/.test(txt('fund')))
  click('[data-stab="financials"]'); await sleep(200)
  const fin = (k) => { click(`[data-fin="${k}"]`); return d.querySelectorAll('#tab-financials .ftable tbody tr').length }
  const counts = ['quarters', 'annual', 'balance', 'cashflow', 'ratiosTable'].map(fin)
  step('stock: every financial statement', counts.every((n) => n > 3) && !d.getElementById('tab-financials').hidden, counts.join('/') + ' rows')
  click('[data-stab="holding"]'); await sleep(100)
  step('stock: shareholding', /Promoters/.test(txt('tab-holding')) && /vs year/.test(txt('tab-holding')), txt('tab-holding').slice(0, 90))
  click('[data-stab="filings"]'); await sleep(100)
  step('stock: filings', d.querySelectorAll('#tab-filings [data-ext]').length > 10, `${d.querySelectorAll('#tab-filings [data-ext]').length} links`)
  click('[data-stab="about"]'); await sleep(100)
  step('stock: about', /Tata Consultancy Services/.test(txt('tab-about')))
  click('[data-stab="overview"]'); await sleep(100)
  await go('#/stock/AVROIND', 9000)
  click('[data-stab="financials"]'); click('[data-fin="quarters"]'); await sleep(100)
  step('stock: mixed standalone / consolidated history', /S = standalone/.test(txt('tab-financials')) && /\(S\)/.test(txt('tab-financials')), txt('results').slice(0, 70))
  click('[data-stab="overview"]')

  // v2.4: a CSV opened with / shared to the app (the user's own file shape: ISIN in the symbol column)
  await go('#/feed', 500)
  const csv = 'Symbol,Quantity,Average price,Name\nGINNIFILA,22,,Ginni Filaments Ltd\nNIFTYBEES,163,,Nippon India ETF Nifty 50 BeES\nINF204KC1FU1,5,,Nippon India Nifty 1D Rate Liquid ETF\n'
  w.onSharedFile('stoklore-holdings.csv', Buffer.from(csv).toString('base64'), null); await sleep(12000)
  const sh = w.eval('hd.review ? hd.review.rows.map(r => r.name + "=" + (r.sym || "-") + ":" + r.status).join(" | ") : "no review"')
  step('shared CSV opens the review on Holdings', w.eval('current.name') === 'holdings' && /GINNIFILA=GINNIFILA:ok/.test(sh) && /NIFTYBEES=NIFTYBEES:ok/.test(sh) && /INF204KC1FU1=MF153725:ok/.test(sh), sh)
  click('[data-h="rcancel"]'); await sleep(200)

  // v2.3: CAS PDF (encrypted fixture), ETF + fund search, watchlist, filings, paste colour, privacy
  await go('#/holdings', 800)
  const pdf = fs.readFileSync(path.join(ASSETS, '..', 'test', 'fixtures', 'cas-sample.pdf'))
  w.__casBuf = w.Uint8Array.from(pdf).buffer
  w.__toasts = []; w.eval("{ const t0 = toast; toast = (m) => { window.__toasts.push(m); t0(m) } }")
  w.eval("casFile = { buf: window.__casBuf, name: 'cas-sample.pdf' }; casSheet()")
  $('#caspw').value = 'WRONG'; click('[data-h="casopen"]'); await sleep(6000)
  step('CAS: wrong password asks again', /Wrong password/.test($('#sheet').textContent), $('#sheet .down')?.textContent)
  $('#caspw').value = 'ABCDE1234F'; click('[data-h="casopen"]'); await sleep(15000)
  const cas = w.eval('hd.review ? hd.review.rows.map(r => (r.name || "").slice(0, 20) + "=" + (r.sym || "-") + ":" + r.status + ":" + r.qty).join(" | ") : "no review"')
  if (/no review/.test(cas)) console.log('  messages:', w.__toasts.join(' | '))
  step('CAS: holdings read and matched', /=GINNIFILA:ok:22/.test(cas) && /=MF140084:ok:163/.test(cas) && /=INFY:ok:12/.test(cas) && /PPFAS[^|]*=MF\d+:ok:1234.567/.test(cas) && !/SOLD OUT/.test(cas), cas)
  click('[data-h="rcancel"]'); await sleep(200)
  w.eval('holdForm(null)'); await sleep(100)
  $('#hq').value = 'NIFTYBEES'; $('#hq').dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(5000)
  step('add: ETF by symbol', /ETF \/ exchange symbol/.test($('#hres').textContent))
  $('#hq').value = 'parag parikh flexi'; $('#hq').dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(12000)
  step('add: mutual funds', d.querySelectorAll('#hres [data-h^="pickmf:"]').length > 0, $('#hres [data-h^="pickmf:"]')?.textContent.trim().slice(0, 60))
  click('#hres [data-h^="pickmf:"]'); await sleep(200)
  step('add: picking a fund asks for units', /Units/.test($('#sheet').textContent) && /Average NAV/.test($('#sheet').textContent))
  w.eval('closeSheet()')
  await go('#/settings/data', 800); click('[data-h="paste"]'); await sleep(100)
  step('paste box uses the theme text colour', w.getComputedStyle($('#hpaste')).color !== 'rgb(0, 0, 0)' && w.getComputedStyle($('#hpaste')).color !== '', w.getComputedStyle($('#hpaste')).color)
  w.eval('closeSheet()')
  await go('#/stock/INFY', 3000); await until(() => $('[data-act="watch"]'), 8000)
  click('[data-act="watch"]'); await sleep(200); click('[data-w="toggle:main"]'); await sleep(200); w.eval('closeSheet()')
  step('watchlist: star adds the stock', JSON.parse(files['portfolio.json']).watch.some((x) => x.sym === 'INFY') && $('#wbtn').classList.contains('on'))
  await go('#/holdings', 12000)
  step('Wealth: three views, settings moved off', ['pf', 'nw', 'goals'].every((k) => d.querySelector(`[data-h="hview:${k}"]`)) && !d.querySelector('[data-h="nudge:goal"]') && !d.querySelector('[data-h="unwatch:INFY"]'))
  await go('#/markets', 3000); await until(() => /Filings & events/.test($('#view').textContent) && w.eval('hdF.list !== null'), 12000)
  const pf2 = JSON.parse(files['portfolio.json'])
  step('filings: Screener ids resolved and listed on Markets', pf2.holdings.some((h) => h.scr) && /Filings & events/.test($('#view').textContent) && w.eval('hdF.list !== null'), `${pf2.holdings.filter((h) => h.scr).length} ids · ${w.eval('hdF.list && hdF.list.length')} filings`)
  await go('#/holdings', 1500)
  click('[data-h="alerts"]'); await sleep(50); click('[data-h="alert"]'); await sleep(100); click('[data-h="akind:price"]'); await sleep(100); click('[data-h="asym:INFY"]'); await sleep(100)
  click('[data-h="asave"]'); await sleep(200)
  step('price alert on a watched stock', JSON.parse(files['portfolio.json']).alerts.some((a) => a.sym === 'INFY'))
  // portfolios: a second one, a stock in both kept apart, views and a portfolio-only alert
  click('[data-h="pfmanage"]'); await sleep(100)
  $('#pfnew').value = 'Family'; click('[data-h="pfadd"]'); await sleep(200)
  const fam = JSON.parse(files['portfolio.json']).portfolios.find((x) => x.name === 'Family')
  step('portfolio added and selected', !!fam && w.eval('hd.sel') === fam.id, JSON.stringify(fam))
  w.eval('closeSheet()')
  await go('#/settings/data', 800); click('[data-h="paste"]'); await sleep(100); $('#hpaste').value = 'TCS 3 3000'; click('[data-h="pasted"]'); await until(matched, 12000); await sleep(300)
  click('[data-h="rsave"]'); await sleep(4000)
  const hs = JSON.parse(files['portfolio.json']).holdings.filter((h) => h.sym === 'TCS')
  step('same stock in two portfolios kept apart', hs.length === 2 && hs.some((h) => h.pf === fam.id && h.qty === 3) && hs.some((h) => h.pf === 'main' && h.qty === 10), hs.map((h) => `${h.pf}:${h.qty}`).join(' '))
  step('portfolio view shows only its holdings', d.querySelectorAll('[data-h^="hold:"]').length === 1 && /Family/.test($('.pfbar').textContent))
  click('[data-h="pfsel:all"]'); await sleep(200)
  step('All adds them up', d.querySelectorAll('[data-h^="hold:"]').length === JSON.parse(files['portfolio.json']).holdings.length)
  click('[data-h="alerts"]'); await sleep(50); click('[data-h="alert"]'); await sleep(100); click(`[data-h="apf:${fam.id}"]`); await sleep(100); click('[data-h="asave"]'); await sleep(200)
  step('alert on one portfolio', JSON.parse(files['portfolio.json']).alerts.some((x) => x.pf === fam.id && x.kind === 'value'))

  await go('#/settings/privacy', 800)
  step('settings: privacy + widget', /App lock/.test($('#view').textContent) && !!d.querySelector('[data-act="lock"][data-v="1"][aria-checked="false"]'))
  await go('#/settings', 400); const hub = [...d.querySelectorAll('#view [data-push^="settings/"]')].map((x) => x.dataset.push), blank = []
  for (const h of [...hub, 'settings/colours']) { await go(`#/${h}`, 200); if (!$('#top [data-back]') || $('#view').textContent.trim().length < 60) blank.push(h) }
  step('settings: a hub and a page for each topic', hub.length === 9 && !blank.length, hub.join() + ' blank: ' + blank)
  await go('#/settings/notify', 300); const sw0 = $('[data-h="filings"]').getAttribute('aria-checked'); click('[data-h="filings"]'); await sleep(100); const sw1 = $('[data-h="filings"]').getAttribute('aria-checked'); click('[data-h="filings"]'); await sleep(100)
  click('[data-lf="remind"]'); await sleep(100); const calOff = $('[data-lf="remind"]').getAttribute('aria-checked') === 'false'; click('[data-lf="remind"]'); await sleep(100); step('settings: switches flip where they are', sw0 !== sw1 && calOff && $('#top h1').textContent.includes('Notifications'))

  // the sector map as each chart; a tap on a bar / bubble opens that sector
  await go('#/sectors', 4000)
  for (const [k, sel] of [['heat', '.tvcell'], ['grid', '.hcell'], ['bars', '.sbar'], ['breadth', '.sbar .stack'], ['bubbles', '#sbub'], ['tiles', '.tile']]) {
    click(`[data-act="schart"][data-v="${k}"]`); await sleep(300)
    step(`sector chart: ${k}`, d.querySelectorAll(sel).length > 0 && $(`[data-act="schart"][data-v="${k}"]`).classList.contains('on'), `${d.querySelectorAll(sel).length} parts`)
  }
  click('[data-act="schart"][data-v="heat"]'); await sleep(300)
  const cell = $('#tvmap .tvcell'); click(cell); await sleep(300)
  step('heatmap: a stock inside a sector opens the sector', $('#zoom').classList.contains('on') && w.eval('zm.sid') === cell.dataset.open && !$('#sheet').classList.contains('on'))
  click('[data-z="close"]'); await sleep(200)
  click('[data-act="schart"][data-v="bars"]'); await sleep(300)
  const firstBar = $('.sbar'); click(firstBar); await sleep(400)
  const cells0 = d.querySelectorAll('#zmap .tvcell').length, w0 = parseFloat($('#zmap').style.width)
  step('a bar opens the sector full screen', $('#zoom').classList.contains('on') && cells0 > 0, `${cells0} stocks`)
  click('[data-z="in"]'); await sleep(200)
  step('zoom in enlarges the map', w.eval('zm.z') > 1 && parseFloat($('#zmap').style.width) > w0, `z=${w.eval('zm.z')}`)
  click($('#zmap .tvcell')); await sleep(300)
  step('a stock in the zoomed sector opens its card', $('#sheet').classList.contains('on'))
  w.eval('closeSheet()'); click('[data-z="close"]'); await sleep(200)
  w.eval('sx.open.clear(); bubbleHits = [{ s: sx.data.rows[0], x: 50, y: 50, r: 20 }]')
  click('[data-act="schart"][data-v="bubbles"]'); await sleep(300)
  w.eval('bubbleHits = [{ s: sx.data.rows[0], x: 50, y: 50, r: 20 }]; bubbleTap({ clientX: 50, clientY: 50 })'); await sleep(300)
  step('a bubble tap opens its sector full screen', $('#zoom').classList.contains('on') && w.eval('zm.sid') === String(w.eval('sx.data.rows[0].id')))
  w.eval('closeZoom()')
  click('[data-act="schart"][data-v="tiles"]')

  for (const [h, re] of [['#/reports/dividends', /Dividends · last 12 months/], ['#/reports/actions', /Apply a split/], ['#/markets', /Market breadth/], ['#/sectors', /Heatmap/], ['#/settings', /Data & backup|Export backup/], ['#/search', /Type a company|Recent/], ['#/stock/TCS', /Key stats/], ['#/index/in%3BNSX', /Returns/]]) {
    await go(h, 5000)
    step(`screen ${h}`, re.test($('#view').textContent), $('#top h1')?.textContent.trim().slice(0, 40))
  }
  console.log(errors.length ? `\n${errors.length} ERRORS:\n` + errors.join('\n') : '\nno script errors')
  w.close(); process.exit(0)
})().catch((e) => { console.log('HARNESS FAIL', e); console.log(errors.join('\n')); process.exit(1) })
