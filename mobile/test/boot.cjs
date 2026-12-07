// Cold start on every tab: the app opens on the last tab used, so each must boot without a script error and
// lift the intro on its own (not at the 8 s fallback). Live feeds, seeded holdings; ~1 minute.
//   NODE_PATH=/tmp/stoklore-smoke/node_modules node mobile/test/boot.cjs mobile/assets
// (v3.5-dev: reports.js loaded after app.js made a Holdings start throw and wait 8 s - this catches that.)
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom')
const fs = require('fs'), path = require('path')
const ASSETS = process.argv[2], ORIGIN = 'https://app.local/', LIMIT = 4000
class Local extends ResourceLoader { fetch(u) { return u.startsWith(ORIGIN) ? Promise.resolve(fs.readFileSync(path.join(ASSETS, u.slice(ORIGIN.length)))) : Promise.reject(new Error('offline')) } }
const PF = JSON.stringify({ holdings: ['TCS', 'INFY', 'HDFCBANK', 'RELIANCE', 'NIFTYBEES'].map((s, i) => ({ sym: s, qty: 5 + i, avg: 100 + i, date: '2024-01-0' + (1 + i) })), watch: [{ sym: 'WIPRO' }], alerts: [] })
const site = (u) => u.includes('moneycontrol') ? 'https://www.moneycontrol.com' : u.includes('screener') ? 'https://www.screener.in' : 'https://economictimes.indiatimes.com'

function boot(tab) {
  return new Promise(async (done) => {
    const errors = [], t0 = Date.now(), vc = new VirtualConsole(), files = { 'portfolio.json': PF }
    vc.on('jsdomError', (e) => { if (!/Could not load|offline|Not implemented/.test(e.message)) errors.push(e.message) })
    const dom = await JSDOM.fromFile(path.join(ASSETS, 'index.html'), { url: `${ORIGIN}index.html#/${tab}`, runScripts: 'dangerously', resources: new Local(), pretendToBeVisual: true, virtualConsole: vc,
      beforeParse(w) {
        w.addEventListener('error', (e) => errors.push(`${e.message} @${e.filename?.split('/').pop()}:${e.lineno}`))
        w.IntersectionObserver = class { observe() {} disconnect() {} }
        w.localStorage.setItem('update.checked', String(Date.now())); w.localStorage.setItem('backup.asked', '1')
        w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (t, k) => k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}, set: () => true })
        w.Element.prototype.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; w.scrollTo = () => {}; w.document.fonts = { load: async () => [] }
        w.Native = new Proxy({
          get: (id, url) => fetch(url, { headers: { Accept: 'application/json, text/javascript, */*; q=0.01', Origin: site(url), Referer: site(url) + '/', 'User-Agent': 'Mozilla/5.0 (Linux; Android) Chrome/120 Mobile' } })
            .then(async (r) => w.onNative(id, r.status, r.status === 200 ? await r.text() : ''), (e) => w.onNative(id, 0, String(e))),
          readFile: (f) => files[f] || '{}', savePortfolio: (j) => { files['portfolio.json'] = j; return '' },
          notifyState: () => 'on', version: () => '3.5', lockState: () => 'off', backupFolder: () => '', backupSealed: () => false, sealBackup: (t) => t, lastCrash: () => '',
        }, { get: (t, k) => k in t ? t[k] : () => '' })
      } })
    const iv = setInterval(() => {
      const lifted = dom.window.document.getElementById('intro')?.classList.contains('done'), ms = Date.now() - t0
      if (!lifted && ms < 9000) return
      clearInterval(iv) // the window stays open: background loads (filings, prices) still finish into it
      const ok = lifted && ms < LIMIT && !errors.length
      console.log(`${ok ? 'PASS' : 'FAIL'}  start on ${tab}: intro lifted after ${ms} ms${errors.length ? ' · ' + errors.join(' | ') : ''}`)
      done(ok)
    }, 20)
  })
}
;(async () => {
  let ok = true
  for (const tab of ['feed', 'holdings', 'markets', 'sectors', 'settings', 'reports', 'projection', 'statement', 'search', 'fund']) ok = (await boot(tab)) && ok
  process.exit(ok ? 0 : 1)
})()
