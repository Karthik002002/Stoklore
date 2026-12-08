// node mobile/check.mjs - asserts on assets/lib.js (the app's pure data + maths). No network.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const L = createRequire(import.meta.url)('./assets/lib.js')

// heat: themed, deeper with the move, readable text on top
const dark = L.resolveTheme('terminal-dark'), mono = L.resolveTheme('mono-dark')
assert.notEqual(L.heat(3, dark.colors).bg, L.heat(-3, dark.colors).bg)
assert.notEqual(L.heat(1, dark.colors).bg, L.heat(4, dark.colors).bg)
assert.equal(L.heat(4, dark.colors).bg, L.heat(9, dark.colors).bg) // saturates at ±4%
assert.equal(L.heat(4, mono.colors).fg, '#0b0b0b') // near-white fill -> dark text
assert.ok(!/34, 197, 94|239, 68, 68/.test(L.heat(2, mono.colors).bg)) // no hard-coded green/red left

// themes: every preset has every token; custom overrides only valid hex over its base
for (const t of L.THEMES) for (const [k] of L.THEME_TOKENS) assert.ok(L.isHex(t.colors[k]), `${t.id}.${k}`)
{ // themes: readable - text 7:1 on the panel, muted text 3.5:1, gain / loss / accent 3:1 (the monochrome ones dim losses on purpose)
  const cr = (a, b) => { const lin = (h) => L.hexRgb(h).map((v) => v / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0), [x, y] = [lin(a), lin(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
  assert.equal(new Set(L.THEMES.map((t) => t.id)).size, L.THEMES.length)
  for (const { id, mode, colors: c } of L.THEMES.slice(9)) { for (const [k, min] of [['foreground', 7], ['muted-foreground', 3.5], ['up', 3], ['down', 3], ['accent', 3]]) assert.ok(cr(c[k], c.card) >= min, `${id} ${k} ${cr(c[k], c.card).toFixed(2)}`); assert.equal(L.luminance(L.hexRgb(c.background)) > 0.5, mode === 'light', id) }
}
const c = L.resolveTheme('custom', { base: 'mono-light', colors: { up: '#3b82f6', down: 'nope' } })
assert.equal(c.colors.up, '#3b82f6'); assert.equal(c.colors.down, L.resolveTheme('mono-light').colors.down); assert.equal(c.mode, 'light')
assert.equal(L.resolveTheme('missing').id, 'terminal-dark')

// movers: cap buckets by mcap rank, direction, size
const sectors = [{ members: Array.from({ length: 300 }, (_, i) => ({ id: i, mcap_cr: 1e6 - i, change_pct: (i % 7) - 3 })) }]
const all = L.allStocks(sectors)
assert.equal(all[99].cap, 'large'); assert.equal(all[100].cap, 'mid'); assert.equal(all[250].cap, 'small')
const g = L.movers(all, 'mid', 'gainers', 5)
assert.equal(g.length, 5); assert.ok(g.every((m) => m.cap === 'mid' && m.change_pct === 3))
assert.ok(L.movers(all, 'all', 'losers').every((m) => m.change_pct < 0))

// bars: bad rows dropped, 1D keeps the last IST session only
const day1 = Date.UTC(2026, 10, 25, 4) / 1000, day2 = Date.UTC(2026, 10, 26, 4) / 1000
const j = { s: 'ok', t: [day1, day2, day2 + 300, day2 + 600], o: [1, 2, 3, null], h: [1, 2, 3, 4], l: [1, 2, 3, 4], c: [1, 2, 3, 4], v: [1, 1, 1, 1] }
assert.equal(L.mcBars(j, '1M').length, 3)
assert.deepEqual(L.mcBars(j, '1D').map((b) => b.t), [day2, day2 + 300])
assert.deepEqual(L.mcBars({ s: 'no_data' }, '1D'), [])

// axis ticks: round steps inside the range
assert.deepEqual(L.ticks(101, 139, 4), [110, 120, 130])
assert.deepEqual(L.ticks(5, 5), [5])
// feed: 30 sectors x 40 stocks, moves spread both ways, sectors alternating up / down
const fsec = Array.from({ length: 30 }, (_, s) => {
  const members = Array.from({ length: 40 }, (_, i) => ({
    id: s * 100 + i, name: `S${s}M${i}`, sector: `Sec${s}`, sectorId: `sec${s}`, price: 100 + i,
    mcap_cr: 400 + ((s * 37 + i * 101) % 997) * 600, volume_k: i === 7 ? 0 : 50, change_pct: (((s * 13 + i * 7) % 21) - 10) / 2,
  }))
  const adv = members.filter((m) => m.change_pct > 0).length, dec = members.filter((m) => m.change_pct < 0).length
  return { id: `sec${s}`, name: `Sec${s}`, change_pct: s % 2 ? -0.6 - s / 50 : 0.4 + s / 40, advance: adv, decline: dec, members, mcap_cr: 1e5, mcap_change_cr: 1 }
})
assert.equal(L.FEED_PAGE1.length, 40)
const run = () => {
  const p = L.feedPools(fsec), seen = new Set(), pages = []
  for (let pg = 0; pg < 60; pg++) { const r = L.feedPage(p, pg, seen); pages.push(r); if (!r.cards.length && r.theme === 'rest') break }
  return { p, pages }
}
const { p: fp, pages } = run()
const ids = pages.flatMap((r) => r.cards.filter((c) => c.member).map((c) => c.id))
assert.equal(new Set(ids).size, ids.length, 'a stock repeats in the feed')
assert.ok(pages.at(-1).cards.length === 0 && pages.at(-1).theme === 'rest', 'feed never runs dry')
assert.equal(ids.length, fp.stocks.filter((m) => m.change_pct !== 0).length + fp.quiet.filter((m) => m.change_pct === 0).length, 'every moving stock is shown once')
assert.ok(fp.stocks.every((m) => m.mcap_cr >= 500 && m.volume_k > 0), 'pool not cleaned')
const p1 = pages[0].cards
assert.equal(p1.length, 41); assert.equal(p1.at(-1).kind, 'end'); assert.equal(p1[0].kind, 'index'); assert.equal(p1[1].kind, 'breadth')
for (const r of pages) {
  const per = {}
  for (const c of r.cards) if (c.member) per[c.member.sectorId] = (per[c.member.sectorId] || 0) + 1
  assert.ok(Object.values(per).every((n) => n <= 3), `page ${r.theme}: >3 from one sector`)
  for (const c of r.cards) if (c.kind === 'tide') assert.ok(c.member.change_pct * c.sector.change_pct < 0, 'tide card moves with its sector')
}
const mv1 = p1.filter((c) => c.kind === 'mover')
assert.ok(mv1.filter((c) => c.member.cap !== 'large').length >= 5, 'too few mid / small caps on page 1')
assert.ok(mv1.slice(0, 10).every((c, i) => (c.member.change_pct > 0) === (i % 2 === 0)), 'page 1 movers do not alternate gain / loss')
assert.equal(JSON.stringify(run().pages.map((r) => r.cards.map((c) => c.id))), JSON.stringify(pages.map((r) => r.cards.map((c) => c.id))), 'feed not deterministic')
const large = fp.stocks.filter((m) => m.cap === 'large')
assert.ok(Math.abs(fp.sizes[0].avg - large.reduce((t, m) => t + m.change_pct, 0) / large.length) < 1e-9)
// seen from earlier today is skipped
const seen2 = new Set(ids.slice(0, 20)), again = L.feedPage(L.feedPools(fsec), 0, seen2).cards
assert.ok(again.every((c) => !c.member || !ids.slice(0, 20).includes(c.id)))

// mover weight: a big company's smaller move outranks a small one's bigger move
const wp = L.feedPools([{ id: 'x', name: 'X', change_pct: 1, members: [
  { id: 1, sectorId: 'x', mcap_cr: 5e5, price: 1, volume_k: 1, change_pct: 4 }, { id: 2, sectorId: 'x', mcap_cr: 600, price: 1, volume_k: 1, change_pct: 9 }] }])
assert.equal(wp.movers[0].m.id, 1)
// a broken ET sector move (-100%) becomes the members' weighted move; tide needs a real stock move
const bad = L.saneSector({ change_pct: -100, members: [{ change_pct: 1, mcap_cr: 3 }, { change_pct: -1, mcap_cr: 1 }] })
assert.equal(bad.change_pct, 0.5)
assert.ok(fp.tide.every((x) => Math.abs(x.m.change_pct) >= 1))

// headlines: CDATA, entities, tags stripped, https only, newest first, one per story
const xml = `<rss><channel><item><title><![CDATA[Nifty &amp; Sensex <b>rise</b>]]></title><link>https://economictimes.indiatimes.com/a.cms</link>
  <enclosure url="https://img.etimg.com/a.jpg" type="image/jpeg"/><pubDate>Thu, 26 Nov 2026 07:35:38 +0530</pubDate><description><![CDATA[<img src="x"/>Up &#8377;5 &quot;today&quot;]]></description></item>
  <item><title>Old</title><link>https://economictimes.indiatimes.com/b.cms</link><pubDate>Wed, 25 Nov 2026 07:00:00 +0530</pubDate></item>
  <item><title>Bad link</title><link>javascript:alert(1)</link></item></channel></rss>`
const items = L.rssItems(xml, 'Markets')
assert.equal(items.length, 2)
assert.equal(items[0].title, 'Nifty & Sensex rise'); assert.equal(items[0].desc, 'Up ₹5 "today"')
assert.equal(items[0].img, 'https://img.etimg.com/a.jpg'); assert.equal(items[1].img, null)
assert.equal(items[0].time, Date.UTC(2026, 10, 26, 2, 5, 38))
const merged = L.mergeNews([[items[1]], items, [{ ...items[0], source: 'Stocks' }]])
assert.deepEqual(merged.map((n) => n.title), ['Nifty & Sensex rise', 'Old'])
// a headline after every 5th market card, none twice, the feed's other cards unchanged
const news = Array.from({ length: 12 }, (_, i) => ({ id: `n:${i}`, title: `H${i}`, link: `https://x/${i}`, time: i }))
const npools = L.feedPools(fsec, news), nseen = new Set()
const n1 = L.feedPage(npools, 0, nseen).cards, n2 = L.feedPage(npools, 1, nseen).cards
assert.deepEqual(n1.map((c, i) => c.kind === 'news' ? i : -1).filter((i) => i >= 0), [5, 11, 17, 23, 29, 35, 41, 47])
assert.equal(n1.at(-1).news, 8); assert.equal(n1.at(-1).shown, 40)
assert.deepEqual(n2.filter((c) => c.kind === 'news').map((c) => c.id), ['n:8', 'n:9', 'n:10', 'n:11'])
assert.deepEqual(n1.filter((c) => c.kind !== 'news').map((c) => c.id), pages[0].cards.map((c) => c.id))

// filter: only what was picked, rotating kinds, nothing twice, runs dry
const fall = (f) => { const seen = new Set(), out = []; for (let pg = 0; pg < 99; pg++) { const r = L.feedFiltered(npools, pg, seen, f); if (!r.cards.length) break; out.push(...r.cards) } return out }
assert.equal(L.filterOn({}), false); assert.equal(L.filterOn({ kinds: ['news'] }), true); assert.equal(L.filterOn({ minMove: 2 }), true)
const losers = fall({ kinds: ['losers'] }).filter((c) => c.kind !== 'end')
assert.ok(losers.length > 0 && losers.every((c) => c.member.change_pct < 0))
assert.equal(losers.length, fp.movers.filter((x) => x.m.change_pct < 0).length, 'not every loser')
const twoSec = fall({ sectors: ['sec1', 'sec2'], kinds: ['gainers', 'losers', 'sectors'] }).filter((c) => c.kind !== 'end')
assert.ok(twoSec.every((c) => c.member ? ['sec1', 'sec2'].includes(c.member.sectorId) : ['sec1', 'sec2'].includes(c.sector.id)))
assert.equal(twoSec.filter((c) => c.kind === 'sector').length, 2)
assert.ok(twoSec.slice(0, 3).map((c) => c.member ? (c.member.change_pct > 0 ? 'g' : 'l') : 's').join('') === 'gls', 'kinds do not rotate')
const big = fall({ caps: ['large'], minMove: 4 }).filter((c) => c.member && c.kind !== 'quiet')
assert.ok(big.length && big.every((c) => c.member.cap === 'large' && Math.abs(c.member.change_pct) >= 4))
const onlyNews = fall({ kinds: ['news'] })
assert.deepEqual(onlyNews.filter((c) => c.kind !== 'end').map((c) => c.id), news.map((n) => n.id))
const fids = fall({ kinds: ['gainers', 'tide'] }).filter((c) => c.member).map((c) => c.id)
assert.equal(new Set(fids).size, fids.length, 'filtered feed repeats a stock')
const ov = L.feedFiltered(npools, 0, new Set(), { kinds: ['overview', 'losers'] }).cards
assert.deepEqual(ov.slice(0, 3).map((c) => c.kind), ['index', 'breadth', 'size'])
assert.ok(!L.feedFiltered(npools, 1, new Set(), { kinds: ['overview'] }).cards.length, 'overview repeats after page 1')

// bar facts: 6M-high distance, streak, volume multiple
const fb = [10, 11, 12, 11, 12, 13, 14].map((c, i) => ({ t: i, o: c, h: c, l: c, c, v: 100 }))
const facts = L.barFacts(fb, 0.3)
assert.equal(facts.streak, 3); assert.equal(facts.fromHigh, 0); assert.equal(facts.volX, 3)
assert.equal(L.barFacts([...fb, { t: 9, o: 13, h: 13, l: 13, c: 13, v: 100 }], 0).streak, -1)
// fonts: only safe family names reach a URL / CSS; stacks fall back to the same kind
assert.ok(L.fontNameOk('Space Grotesk') && L.fontNameOk('Inter'))
for (const bad of ['', ' ', 'Inter"; } body { x', '../x', 'a'.repeat(60), 'Font<script>']) assert.ok(!L.fontNameOk(bad), bad)
assert.equal(L.fontStack('system-mono'), L.fontStack('nonsense"'))
assert.ok(L.fontStack('JetBrains Mono').startsWith('"JetBrains Mono", ui-monospace'))
assert.ok(L.fontStack('Playfair Display').includes('system-ui')); assert.equal(L.fontKind('Noto Serif'), 'serif'); assert.equal(L.fontKind('Ubuntu Mono'), 'mono')
assert.equal(L.googleFontUrl('Space Grotesk'), 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;700&display=swap')
assert.equal(L.googleFontUrl('Lobster', false), 'https://fonts.googleapis.com/css2?family=Lobster&display=swap')
assert.ok(L.FONTS.every(([f]) => f.startsWith('system-') || L.fontNameOk(f)))
// holdings: numbers, CSV with headers (broker style), headerless paste, merge, value, held-for, cleaning
assert.equal(L.parseNum('₹1,20,000.50'), 120000.5); assert.equal(L.parseNum('Rs. 3450'), 3450); assert.equal(L.parseNum('abc'), null); assert.equal(L.parseNum(''), null)
const zer = 'Instrument,Qty.,Avg. cost,LTP,Cur. val,P&L\nTCS,10,"3,450.50",3600,36000,1495\n"M&M",5,2800,2900,14500,500\nTotal,,,,50500,1995\n'
const pz = L.parseHoldings(zer)
assert.deepEqual(pz.rows.map((r) => [r.name, r.qty, r.avg]), [['TCS', 10, 3450.5], ['M&M', 5, 2800]]); assert.equal(pz.skipped, 1)
const groww = 'Stock Name\tISIN\tQuantity\tAverage buy price\tBuy date\nTata Motors\tINE155A01022\t20\t712.4\t10/01/2024\n'
const pg = L.parseHoldings(groww)
assert.deepEqual(pg.rows[0], { name: 'Tata Motors', qty: 20, avg: 712.4, date: '2024-01-10', line: 2, isin: 'INE155A01022' })
const exp = L.parseHoldings('Symbol,ISIN,Quantity,Average price,Name\nGINNIFILA,INE424C01010,22,,Ginni Filaments Ltd\n,INF204KC1FU1,5,,Nippon India Liquid ETF\n')
assert.deepEqual(exp.rows.map((r) => [r.name, r.isin, r.hint, r.qty]), [['GINNIFILA', 'INE424C01010', 'Ginni Filaments Ltd', 22], ['Nippon India Liquid ETF', 'INF204KC1FU1', undefined, 5]])
// odd files: CR-only line ends, UTF-16 with BOM, headers we don't know
const userCsv = 'Symbol,Quantity,Average price,Name\nGINNIFILA,22,,Ginni Filaments Ltd\nNIFTYBEES,163,,Nippon India ETF Nifty 50 BeES\nINF204KC1FU1,5,,Nippon India Nifty 1D Rate Liquid ETF\n'
assert.equal(L.parseHoldings(userCsv.replace(/\n/g, '\r')).rows.length, 3, 'CR line ends')
const u16 = new Uint8Array([0xff, 0xfe, ...[...userCsv].flatMap((ch) => [ch.charCodeAt(0), 0])])
assert.equal(L.parseHoldings(L.decodeText(u16)).rows.length, 3, 'UTF-16 file')
assert.equal(L.decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x41])), 'A')
assert.deepEqual(L.parseHoldings('Scrip,Units held,Rate\nGINNIFILA,22,40.5\nTCS,"10",\n').rows.map((r) => [r.name, r.qty, r.avg]), [['GINNIFILA', 22, null], ['TCS', 10, null]], 'a bare "Rate" is a market price, not the buy price')
assert.deepEqual(L.parseHoldings('Code,Units,Cost\nGINNIFILA,22,40.5\n').rows.map((r) => [r.name, r.qty, r.avg]), [['GINNIFILA', 22, 40.5]], 'headers we don\'t know: name, then numbers')
assert.deepEqual(L.parseHoldings('[{"symbol":"GINNIFILA","quantity":22},{"symbol":"INF204KC1FU1","quantity":5,"name":"Liquid ETF"},{"symbol":"X"}]').rows.map((r) => [r.name, r.qty, r.hint]),
  [['GINNIFILA', 22, undefined], ['INF204KC1FU1', 5, 'Liquid ETF']], 'JSON paste')
// Dhan's holdings exports (personal lines replaced): "Avg. Buy Rate", a totals line after the table, symbols in brackets
const dhanEq = L.parseHoldings(readFileSync(new URL('./test/fixtures/dhan-eq.csv', import.meta.url), 'utf8'))
assert.deepEqual(dhanEq.rows.map((r) => [r.name, r.qty, r.avg]), [['KRBL', 3, 400.4], ['Marico', 1, 874.35], ['Ginni Filaments', 22, 44.45]], 'Dhan equity export')
const dhanEtf = L.parseHoldings(readFileSync(new URL('./test/fixtures/dhan-etf.csv', import.meta.url), 'utf8'))
assert.deepEqual(dhanEtf.rows.map((r) => [r.name, r.qty, r.avg]), [['Nippon Nifty 50 ETF (NIFTYBEES)', 163, 274.07], ['Nippon India Nifty 1D Rate Liquid ETF', 5, 1058.58]], 'Dhan ETF export')
assert.equal(L.bracketSymbol('Nippon Nifty 50 ETF (NIFTYBEES)'), 'NIFTYBEES'); assert.equal(L.bracketSymbol('Marico'), null)
const paste = L.parseHoldings('TCS 10 3450\nTata Motors, 20, 712.40\nINFY 3\n\nnonsense\n')
assert.deepEqual(paste.rows.map((r) => [r.name, r.qty, r.avg]), [['TCS', 10, 3450], ['Tata Motors', 20, 712.4], ['INFY', 3, null]]); assert.equal(paste.skipped, 1)
assert.equal(L.normDate('10-Jan-2024'), '2024-01-10'); assert.equal(L.normDate('2024-01-10T00:00'), '2024-01-10'); assert.equal(L.normDate('soon'), null)
const mh = L.mergeHoldings([{ sym: 'TCS', qty: 10, avg: 100, date: '2024-02-01' }, { sym: 'TCS', qty: 30, avg: 200, date: '2023-05-01' }, { sym: 'INFY', qty: 1, avg: 5 }])
assert.deepEqual(mh[0], { sym: 'TCS', qty: 40, avg: 175, date: '2023-05-01', lots: [{ d: '2024-02-01', q: 10, p: 100 }, { d: '2023-05-01', q: 30, p: 200 }] }); assert.equal(mh.length, 2)
assert.deepEqual(L.mergeHoldings([{ sym: 'X', qty: 1, avg: null }, { sym: 'X', qty: 2, avg: 5 }])[0], { sym: 'X', qty: 3, avg: 5, lots: null }, 'an unpriced buy: plain average, no lots')
// lots: a holding is its lots; one lot collapses back to qty / avg / date
assert.deepEqual(L.withLots({ sym: 'A' }, [{ d: '2024-03-01', q: 4, p: 10 }, { d: null, q: 6, p: 20 }]), { sym: 'A', qty: 10, avg: 16, date: '2024-03-01', lots: [{ d: '2024-03-01', q: 4, p: 10 }, { d: null, q: 6, p: 20 }] })
assert.deepEqual(L.withLots({ sym: 'A' }, [{ d: null, q: 4, p: null }, { d: null, q: 0, p: 1 }]), { sym: 'A', qty: 4, avg: null, date: null, lots: null })
// splits and bonuses: more shares, same money in
assert.equal(L.actionFactor('bonus', 1, 1), 2); assert.equal(L.actionFactor('bonus', 1, 2), 1.5); assert.equal(L.actionFactor('split', 5, 1), 5); assert.equal(L.actionFactor('split', 0, 1), null); assert.equal(L.actionFactor('x', 1, 1), null)
const two = L.applyAction({ sym: 'T', qty: 15, avg: 3200, lots: [{ d: '2024-01-10', q: 10, p: 3000 }, { d: '2025-02-01', q: 5, p: 3600 }] }, 'bonus', 1, 1, '2025-09-01')
assert.deepEqual([two.qty, two.avg, two.lots.map((l) => [l.d, l.q, l.p, !!l.bonus])], [30, 1600, [['2024-01-10', 10, 3000, false], ['2025-02-01', 5, 3600, false], ['2025-09-01', 15, 0, true]]],
  'bonus: a zero-cost lot dated the allotment - same quantity and average as brokers show, right for tax')
const spl = L.applyAction({ sym: 'T', qty: 15, avg: 3200, lots: [{ d: '2024-01-10', q: 10, p: 3000 }, { d: '2025-02-01', q: 5, p: 3600 }] }, 'split', 5, 1, '2025-09-01')
assert.deepEqual(spl.lots.map((l) => [l.d, l.q, l.p]), [['2024-01-10', 50, 600], ['2025-02-01', 25, 720]], 'split: each lot keeps its date, price divides')
assert.equal(L.applyAction({ sym: 'T', qty: 3, avg: 90 }, 'split', 1, 1), null, '1:1 changes nothing')
// filings -> numbers
assert.deepEqual(L.parseAction('Recommended Bonus Issue in the ratio of 1:1'), { kind: 'bonus', a: 1, b: 1 })
assert.deepEqual(L.parseAction('Sub-division of shares from face value of Rs. 10/- each to Rs. 2/- each'), { kind: 'split', a: 5, b: 1 })
assert.deepEqual(L.parseAction('Stock split of ₹ 5 to ₹ 1'), { kind: 'split', a: 5, b: 1 })
assert.deepEqual(L.parseAction('Interim dividend of Rs. 11/- per equity share'), { kind: 'div', dps: 11 })
assert.deepEqual(L.parseAction('Final Dividend of ₹ 5.50 (55%) per share'), { kind: 'div', dps: 5.5 })
assert.deepEqual(L.parseAction('Board to consider dividend'), { kind: 'div', dps: null }); assert.equal(L.parseAction('Results Q2'), null)
// dividends: Indian financial years, yield on cost over 12 months
assert.equal(L.fyOf('2025-04-01'), 2025); assert.equal(L.fyOf('2026-03-31'), 2025); assert.equal(L.fyLabel(2025), 'FY 2025-26')
const ds = L.dividendSummary([{ sym: 'A', d: '2025-06-01', amt: 50 }, { sym: 'A', d: '2024-06-01', amt: 40 }, { sym: 'B', d: '2026-01-05', amt: 10 }],
  [{ sym: 'A', qty: 10, avg: 100 }, { sym: 'B', qty: 1, avg: null }], Date.parse('2026-02-01'))
assert.deepEqual(ds.years.map((y) => [y.label, y.total]), [['FY 2025-26', 60], ['FY 2024-25', 40]]); assert.equal(ds.year, 60)
assert.deepEqual(ds.stocks.map((x) => [x.sym, x.total, x.year, x.yoc]), [['A', 90, 50, 5], ['B', 10, 10, null]])
// the file keeps lots, actions and dividends - and only good ones
const cpl = L.cleanPortfolio({ holdings: [{ sym: 'T', qty: 1, avg: 1, lots: [{ d: '2024-01-10', q: 10, p: 3000 }, { d: '2025-02-01', q: 5, p: 3600 }, { q: -1, p: 1 }] }],
  divs: [{ sym: 'T', d: '2025-06-01', amt: 50 }, { sym: 'T', d: 'x', amt: 5 }, { sym: 'T', d: '2025-06-01', amt: -5 }],
  actions: [{ sym: 'T', kind: 'bonus', a: 1, b: 1, d: '2025-06-02', prev: { qty: 15, avg: 3200 } }, { sym: 'T', kind: 'merge', a: 1, b: 1, d: '2025-06-02' }] })
assert.deepEqual([cpl.holdings[0].qty, cpl.holdings[0].avg, cpl.holdings[0].lots.length], [15, 3200, 2], 'lots decide qty / avg')
assert.equal(cpl.divs.length, 1); assert.equal(cpl.actions.length, 1); assert.equal(cpl.actions[0].prev.qty, 15)
assert.deepEqual([L.cleanPortfolio({}).divs, L.cleanPortfolio({}).actions], [[], []])
const pv = L.valuePortfolio([{ sym: 'A', qty: 10, avg: 100 }, { sym: 'B', qty: 5, avg: null }, { sym: 'C', qty: 1, avg: 50 }],
  (h) => ({ A: { price: 120, prev: 110 }, B: { price: 40, prev: 50 } })[h.sym])
assert.deepEqual([pv.total.value, pv.total.pnl, pv.total.day, pv.total.priced, pv.total.missing], [1400, 200, 50, 2, 1])
assert.equal(pv.total.pnlPct, 20); assert.equal(+pv.total.dayPct.toFixed(4), +(50 / 1350 * 100).toFixed(4)); assert.equal(pv.total.invested, 1050)
assert.equal(pv.rows[0].dayPct.toFixed(4), (120 / 110 * 100 - 100).toFixed(4))
const hf = L.heldFor('2024-01-10', Date.parse('2025-04-20T12:00:00+05:30')); assert.ok(hf.long && hf.text === '1y 3m', JSON.stringify(hf))
assert.equal(L.heldFor('2026-11-01', Date.parse('2026-11-26T12:00:00+05:30')).long, false); assert.equal(L.heldFor(null), null)
const cp = L.cleanPortfolio({ holdings: [{ sym: 'TCS', qty: 10, avg: 1, et: '8345' }, { sym: 'bad sym!', qty: 1 }, { sym: 'X', qty: -1 }, { sym: 'Y', qty: 1, avg: 'x' }],
  alerts: [{ kind: 'below', value: 1000 }, { kind: 'pbelow', value: 5, sym: 'NOPE' }, { kind: 'pabove', value: 5, sym: 'TCS' }, { kind: 'rm -rf', value: 1 }, { kind: 'above', value: NaN }], notify: 'spam' })
assert.deepEqual(cp.holdings.map((h) => h.sym), ['TCS']); assert.deepEqual(cp.alerts.map((a) => a.kind), ['below', 'pabove']); assert.equal(cp.notify, 'hourly')
assert.deepEqual(L.cleanPortfolio(null), { v: 1, hide: false, hideNw: false, plan: L.cleanPlan(null), watchlists: [{ id: 'main', name: 'Watchlist' }], fmv: {}, fmvSrc: {}, imported: null, assets: [], updates: true, portfolios: [{ id: 'main', name: 'My portfolio' }], holdings: [], watch: [], alerts: [], actions: [], divs: [], sells: [], events: [], notify: 'hourly', filings: true,
  nudges: { goal: true, due: true, streak: true, sipup: true, infl: true, spend: true, month: true, week: true, stale: true, year: true, tax: true, away: true }, engage: { opened: null, rest: null, things: 0, cal: [], stale: [], streak: null, sip: null, goals: [] },
  daily: { on: false, at: '09:00' }, payday: null, spends: [], evening: { on: false, at: '21:00' }, dayLimit: null, tapSeen: 0, perDay: null, wishes: [], envelopes: null, hits: [], guess: { on: false, weeks: [] }, split: null, work: null, levels: null, dates: [], calendar: { remind: true, tax: false, done: {} }, subs: [], family: { exported: null, people: [], info: {}, policies: [] }, lent: [], me: { income: null, spend: null, family: true }, itr: { salary: null, other: null, tds: null, c80: null, d80: null, nps: null, home: null, hra: null }, fees: {} })
{ // check-in switches and the job's inputs: off stays off, junk dropped
  const p = L.cleanPortfolio({ nudges: { week: false, x: false }, engage: { opened: '2026-12-06', rest: 12345.6, stale: ['EPF', 7, 'x'.repeat(60)] } })
  assert.equal(p.nudges.week, false); assert.equal(p.nudges.goal, true); assert.equal('x' in p.nudges, false)
  assert.deepEqual(p.engage, { opened: '2026-12-06', rest: 12346, things: 0, cal: [], stale: ['EPF', 'x'.repeat(40)], streak: null, sip: null, goals: [] })
  assert.deepEqual(L.cleanPortfolio({ engage: { streak: { n: 3, through: '2026-11', day: 5, x: 1 } } }).engage.streak, { n: 3, through: '2026-11', day: 5 })
  assert.equal(L.cleanPortfolio({ engage: { streak: { n: 'x', through: '2026-11', day: 5 } } }).engage.streak, null)
  const dg = L.cleanPortfolio({ engage: { goals: [{ name: 'House', on: '2027-03-01', amount: 5e6, fixed: 100.4, pfs: ['main', 3] }, { name: 'T', on: '2027-01-01', amount: 9, whole: true },
    { name: 'No date', amount: 1 }, { name: 'Zero', on: '2027-01-01', amount: 0 }, { on: '2027-01-01', amount: 1 }] } }).engage.goals
  assert.deepEqual(dg, [{ name: 'House', on: '2027-03-01', amount: 5e6, fixed: 100, pfs: ['main'] }, { name: 'T', on: '2027-01-01', amount: 9, fixed: 0, pfs: [], whole: true }])
  assert.equal(L.cleanPortfolio({ engage: { opened: 'soon', rest: 'a' } }).engage.opened, null)
}
// portfolios: main always there, unknown / bad ids fold into main, same stock in two portfolios kept apart
const mp = L.cleanPortfolio({ portfolios: [{ id: 'fam', name: 'Family' }, { id: 'BAD ID', name: 'x' }, { id: 'main', name: 'Mine' }],
  holdings: [{ sym: 'TCS', qty: 1, pf: 'fam' }, { sym: 'TCS', qty: 2 }, { sym: 'INFY', qty: 3, pf: 'gone' }],
  alerts: [{ kind: 'below', value: 5, pf: 'fam' }, { kind: 'above', value: 5, pf: 'gone' }] })
assert.deepEqual(mp.portfolios, [{ id: 'main', name: 'Mine' }, { id: 'fam', name: 'Family' }])
assert.deepEqual(mp.holdings.map((h) => [h.id, h.pf]), [['hfam-TCS', 'fam'], ['hTCS', 'main'], ['hINFY', 'main']])
assert.deepEqual(mp.alerts.map((a) => a.pf), ['fam', null])
assert.deepEqual(L.inPortfolio(mp.holdings, 'fam').map((h) => h.sym), ['TCS']); assert.equal(L.inPortfolio(mp.holdings, 'all').length, 3)
assert.equal(L.mergeHoldings([{ sym: 'TCS', qty: 1, pf: 'fam' }, { sym: 'TCS', qty: 2 }]).length, 2, 'different portfolios not merged')
// funds, watchlist, Screener ids: kept when well-formed, dropped when not
const cp2 = L.cleanPortfolio({ holdings: [{ sym: 'MF153725', qty: 5, kind: 'mf', code: '153725', isin: 'INF204KC1FU1', avg: 1000 }, { sym: 'TCS', qty: 1, scr: 3365, kind: 'mf' }],
  watch: [{ sym: 'INFY', scr: '1234' }, { sym: 'INFY' }, { sym: 'bad!' }, { sym: 'MF1' }, { sym: 'MF122639', kind: 'mf', code: '122639', name: 'PPFC' }, { sym: 'MF5', kind: 'mf', code: '6' }, { sym: 'MFSL' }], alerts: [{ kind: 'pbelow', sym: 'INFY', value: 1000 }], filings: false })
assert.deepEqual(cp2.holdings.map((h) => [h.sym, h.kind, h.code, h.scr, h.isin]), [['MF153725', 'mf', '153725', null, 'INF204KC1FU1'], ['TCS', 'stock', null, '3365', null]])
assert.deepEqual(cp2.watch.map((w) => [w.sym, w.kind, w.code]), [['INFY', 'stock', null], ['MF122639', 'mf', '122639'], ['MFSL', 'stock', null]], 'funds need their code; MFSL is a stock'); assert.equal(cp2.alerts.length, 1, 'price alert on a watched stock'); assert.equal(cp2.filings, false)
// level / zone alerts: metric + mode; % levels may be 0 or negative, ₹ must be above 0, zones need two ends
const la = L.cleanPortfolio({ holdings: [{ sym: 'TCS', qty: 1, avg: 1 }], alerts: [
  { id: 'a', kind: 'price', sym: 'TCS', mode: 'up', value: 3500 }, { id: 'b', kind: 'sday', sym: 'TCS', mode: 'below', value: -3 },
  { id: 'c', kind: 'pday', mode: 'enter', value: -1, value2: 1, pf: 'main' }, { id: 'd', kind: 'value', mode: 'exit', value: 9e5, value2: 1.1e6 },
  { id: 'e', kind: 'value', mode: 'enter', value: 5, value2: 5 }, { id: 'f', kind: 'value', mode: 'sideways', value: 5 },
  { id: 'g', kind: 'price', sym: 'NOPE', mode: 'up', value: 5 }, { id: 'h', kind: 'value', mode: 'below', value: -5 },
  { id: 'i', kind: 'pday', mode: 'cross', value: 0 }, { id: 'j', kind: 'price', sym: 'TCS', mode: 'up', value: 5, pf: 'main' }] })
assert.deepEqual(la.alerts.map((x) => x.id), ['a', 'b', 'c', 'd', 'i', 'j'])
assert.deepEqual([la.alerts[2].mode, la.alerts[2].value2, la.alerts[2].pf], ['enter', 1, 'main'])
assert.equal(la.alerts[0].value2, null); assert.equal(la.alerts[5].pf, null, 'a stock alert is never scoped to a portfolio')
assert.equal(L.cleanPortfolio({ holdings: [{ sym: 'TCS', qty: 1 }], alerts: [{ kind: 'below', value: 5 }] }).alerts[0].mode, undefined, 'old kinds stay as they were')
// filter templates: cleaned, feed-ordered kinds, same-name replace, junk dropped; market hours
assert.deepEqual(L.cleanFilter({ kinds: ['news', 'gainers', 'evil'], caps: ['small', 'large', 'huge'], sectors: ['b', 'a', 'a', 5, 'x'.repeat(50)], minMove: 7 }),
  { kinds: ['gainers', 'news'], caps: ['large', 'small'], sectors: ['a', 'b'], minMove: 0 })
assert.deepEqual(L.cleanFilter(null), { kinds: [], caps: [], sectors: [], minMove: 0 })
assert.ok(L.sameFilter({ kinds: ['losers', 'gainers'] }, { kinds: ['gainers', 'losers'], caps: [] }))
assert.ok(L.FEED_TEMPLATES.length >= 5 && L.FEED_TEMPLATES.every((x) => L.filterOn(x.filter) && x.id.startsWith('b:')))
let tl = L.saveTemplate([], 'Banks down', { kinds: ['losers'], sectors: ['s1'] }, 'u:1')
tl = L.saveTemplate(tl, 'IT', { sectors: ['s2'] }, 'u:2')
tl = L.saveTemplate(tl, 'banks DOWN', { kinds: ['losers'], minMove: 2 }, 'u:3')
assert.deepEqual(tl.map((x) => x.name), ['banks DOWN', 'IT']); assert.equal(tl[0].filter.minMove, 2)
assert.equal(L.saveTemplate(tl, '   ', { kinds: ['news'] }, 'u:4').length, 2, 'blank name refused')
assert.equal(L.saveTemplate(tl, 'Nothing', {}, 'u:5').length, 2, 'empty filter refused')
assert.deepEqual(L.cleanTemplates([{ name: 'ok', id: 'u:abc', filter: { kinds: ['news'] } }, { name: '' }, null, { name: 'x', id: '<script>' }]).map((x) => x.id), ['u:abc', 'u:1'])
assert.equal(L.marketOpen(Date.parse('2026-11-26T10:00:00+05:30')), true)   // Thursday
assert.equal(L.marketOpen(Date.parse('2026-11-26T09:10:00+05:30')), false)
assert.equal(L.marketOpen(Date.parse('2026-11-26T15:31:00+05:30')), false)
assert.equal(L.marketOpen(Date.parse('2026-11-28T11:00:00+05:30')), false)  // Saturday
// latest results: YoY against 4 quarters back, QoQ against the one before, margins in points
const rq = { periods: ['Sep 2025', 'Dec 2025', 'Mar 2026', 'Jun 2026', 'Sep 2026'], rows: [
  { label: 'Sales', values: ['1,000', '1,050', '1,100', '1,150', '1,200'] }, { label: 'Net Profit', values: ['100', '90', '110', '-20', '150'] },
  { label: 'OPM %', values: ['20%', '21%', '22%', '23%', '25%'] }, { label: 'EPS in Rs', values: ['5', '', '', '', '6'] }] }
const rs = L.resultsSummary(rq)
assert.equal(rs.period, 'Sep 2026')
assert.deepEqual(rs.items.map((x) => [x.label, x.value, Math.round(x.yoy * 10) / 10, x.qoq == null ? null : Math.round(x.qoq * 10) / 10]),
  [['Sales', 1200, 20, 4.3], ['Net profit', 150, 50, 850], ['EPS (₹)', 6, 20, null], ['OPM %', 25, 5, 2]])
assert.equal(L.resultsSummary({ periods: ['Sep 2026 (S)'], rows: [{ label: 'Revenue', values: ['10'] }] }).standalone, true)
assert.equal(L.resultsSummary(null), null)
assert.equal(L.resultsSummary({ periods: ['Sep 2025 (S)', 'Dec 2025', 'Mar 2026', 'Jun 2026', 'Sep 2026'], rows: rq.rows }).mixed, true)
assert.equal(rs.mixed, false)
assert.equal(L.screenerUrl('M&M'), 'https://www.screener.in/company/M%26M/consolidated/')
// CAS statements: CDSL / NSDL / CAMS rows by units x price = value, a zero balance dropped, CAMS cost
const casLines = [
  'ISIN Security Current Bal Free Bal Lent Bal Market Price Value',
  'INE424C01010 GINNI FILAMENTS LIMITED - EQUITY SHARES 22.000 22.000 0.000 40.64 894.08',
  'INF204KB14I2 NIPPON INDIA ETF NIFTY 50 BEES 163.000 163.000 0.000 262.92 42,855.96',
  'INE000X01999 SOLD OUT COMPANY LTD 0.000 0.000 0.000 15.00 0.00',
  'INE009A01021 INFY INFOSYS LIMITED 5.00 12 1,480.25 17,763.00',
  'Folio No: 12345678 / 01',
  'PPFAS Flexi Cap Fund - Direct Plan Growth - ISIN: INF879O01027 (Advisor: DIRECT) Registrar : CAMS',
  'Closing Unit Balance: 1,234.567 NAV on 31-Oct-2026: INR 85.4321 Total Cost Value: 90,000.00 Market Value on 31-Oct-2026: INR 1,05,471.33',
]
const ch = L.casHoldings(casLines)
assert.deepEqual(ch.map((h) => [h.isin, h.units, h.price, h.kind]), [['INE424C01010', 22, 40.64, 'stock'], ['INF204KB14I2', 163, 262.92, 'mf'], ['INE009A01021', 12, 1480.25, 'stock'], ['INF879O01027', 1234.567, 85.4321, 'mf']])
assert.equal(ch[0].name, 'GINNI FILAMENTS LIMITED'); assert.equal(ch[1].name, 'NIPPON INDIA ETF NIFTY 50 BEES'); assert.equal(ch[2].name, 'INFY INFOSYS LIMITED'); assert.equal(ch[3].name, 'PPFAS Flexi Cap Fund - Direct Plan Growth')
assert.ok(Math.abs(ch[3].avg - 90000 / 1234.567) < 1e-9 && ch[0].avg === null)
assert.deepEqual(L.casHoldings(['INE424C01010 X 1 2 3', 'INE424C01010 X 2 2 4']).map((h) => h.units), [3], 'same ISIN twice adds up')
assert.deepEqual(L.pdfLines([[{ str: 'b', x: 50, y: 700 }, { str: 'a', x: 10, y: 701 }, { str: 'top', x: 0, y: 760 }, { str: ' ', x: 0, y: 650 }]]), ['top', 'a b'])
// AMFI NAV file: both formats, both ISIN columns
const nav = L.parseAmfiNav('Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date\n\nOpen Ended Schemes(Equity)\n153725;INF204KC1FU1;-;Nippon India Nifty 1D Rate Liquid ETF- Growth;Direct Plan;;1066.1175;26-Nov-2026\n100033;INF209K01165;INF209K01CE5;Aditya Birla Equity Advantage;81.2;26-Nov-2026\n')
assert.deepEqual(nav.get('INF204KC1FU1'), { code: '153725', name: 'Nippon India Nifty 1D Rate Liquid ETF- Growth - Direct Plan', nav: 1066.1175, date: '26-Nov-2026' })
assert.equal(nav.get('INF209K01CE5').code, '100033'); assert.equal(nav.size, 3)
// filings worth a notification
assert.equal(L.filingKind('Board Meeting Intimation for Financial Results for Q3'), 'Results')
assert.equal(L.filingKind('Corporate Action-Board approves Dividend'), 'Dividend')
assert.equal(L.filingKind('Announcement under Regulation 30 (LODR)-Newspaper Publication of results'), null)
assert.equal(L.filingKind('Closure of Trading Window'), null); assert.equal(L.filingKind('Change in Director'), null)
// .xlsx (Zerodha-style workbook: preamble rows, an Equity and a Mutual Funds sheet) and file kinds
const xbytes = new Uint8Array(readFileSync(new URL('./test/fixtures/holdings-sample.xlsx', import.meta.url)))
assert.equal(L.fileKind(xbytes), 'zip'); assert.equal(L.fileKind(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1])), 'ole'); assert.equal(L.fileKind(new TextEncoder().encode('%PDF-1.4')), 'pdf')
const sheets = await L.xlsxSheets(xbytes)
assert.deepEqual(sheets.map((x) => x.name), ['Equity', 'Mutual Funds'])
const xrows = sheets.flatMap((x) => L.parseHoldings(x.csv).rows)
assert.deepEqual(xrows.map((r) => [r.name, r.qty, r.avg, r.isin]), [['TCS', 10, 3450.5, 'INE467B01029'], ['M&M', 5, 2800, 'INE101A01026'], ['NIFTYBEES', 100, 250, 'INF204KB14I2'],
  ['Parag Parikh Flexi Cap Fund - Direct Plan Growth', 1234.567, 72.9, 'INF879O01027']])
// every broker shape (headers as they export them; values made up)
const broker = (csv) => L.parseHoldings(csv).rows.map((r) => [r.name, r.qty, r.avg == null ? null : Math.round(r.avg * 100) / 100])
assert.deepEqual(broker('Instrument,Qty.,Avg. cost,LTP,Cur. val,P&L,Net chg.,Day chg.\nTCS,10,3450.5,3600,36000,1495,4.3,-0.2'), [['TCS', 10, 3450.5]], 'Zerodha Kite')
assert.deepEqual(broker('Stock Name,ISIN,Quantity,Average buy price,Buy value,Closing price,Closing value,Unrealised P&L\nTata Motors,INE155A01022,20,712.4,14248,720,14400,152'), [['Tata Motors', 20, 712.4]], 'Groww stocks')
assert.deepEqual(broker('Scheme Name,AMC,Category,Sub-category,Folio No.,Source,Units,Invested Value,Current Value,Returns,XIRR\nParag Parikh Flexi Cap Fund Direct Growth,PPFAS,Equity,Flexi Cap,123/45,Groww,1234.567,90000,105471,15471,12.5%'),
  [['Parag Parikh Flexi Cap Fund Direct Growth', 1234.567, 72.9]], 'Groww mutual funds (invested / units)')
assert.deepEqual(broker('Instrument,Net Qty,Avg Price,LTP,Current Value,P&L\nINFY,12,1480.25,1500,18000,237'), [['INFY', 12, 1480.25]], 'Upstox')
assert.deepEqual(broker('Symbol,ISIN,Quantity,Average Price (₹),LTP (₹),P&L (₹)\nHDFCBANK,INE040A01034,7,1550,1600,350'), [['HDFCBANK', 7, 1550]], 'Angel One (₹ in headings)')
assert.deepEqual(broker('Stock Symbol,Company Name,ISIN Code,Qty,Average Cost Price,Current Market Price,Unrealized Profit/Loss\nRELIND,Reliance Industries,INE002A01018,4,2400,2500,400'), [['RELIND', 4, 2400]], 'ICICI Direct')
assert.deepEqual(broker('Stock Name,ISIN,Quantity,Avg Cost Price,Current Price,Market Value\nITC Ltd,INE154A01025,50,410.2,440,22000'), [['ITC Ltd', 50, 410.2]], 'HDFC Securities')
assert.deepEqual(broker('Scrip Name,ISIN,Holding Qty,Avg Rate,Market Rate,Market Value\nSBIN,INE062A01020,15,600,800,12000'), [['SBIN', 15, 600]], 'Motilal Oswal / 5paisa')
assert.deepEqual(broker('Symbol,Qty,Avg Price,LTP,P&L\nNSE:TCS-EQ,3,3000,3600,1800\nBSE:INFY-EQ,1,1400,1500,100'), [['TCS', 3, 3000], ['INFY', 1, 1400]], 'Fyers')
assert.deepEqual(broker('Stock Name,Quantity,Avg. Price,LTP,Invested Value\nWipro,8,410,450,3280'), [['Wipro', 8, 410]], 'Paytm Money')
assert.deepEqual(broker('ISIN,Security Name,Current Bal,Free Bal,Pledge Bal,Rate,Value\nINE424C01010,GINNI FILAMENTS LTD,22,22,0,40.64,894.08'), [['GINNI FILAMENTS LTD', 22, null]], 'CDSL demat CSV')
assert.deepEqual(broker(L.htmlTableCsv('<table><tr><th>Stock Symbol</th><th>Qty</th><th>Average Cost Price</th></tr><tr><td>TCS</td><td>2</td><td>3,100.00</td></tr><tr><td>Total</td><td>2</td><td></td></tr></table>')),
  [['TCS', 2, 3100]], 'an HTML table saved as .xls')
assert.equal(L.cleanSymbol('NSE:M&M-EQ'), 'M&M'); assert.equal(L.cleanSymbol('TCS-BE'), 'TCS')
// treemap layout: fills the box exactly, stays inside it, one rectangle per positive value, near-square
const sq = L.squarify([500, 300, 120, 50, 20, 8, 2, 0, -5], 10, 20, 300, 200)
assert.equal(sq.length, 7); assert.ok(Math.abs(sq.reduce((t, r) => t + r.w * r.h, 0) - 300 * 200) < 1e-6)
assert.ok(sq.every((r) => r.x >= 10 - 1e-9 && r.y >= 20 - 1e-9 && r.x + r.w <= 310 + 1e-9 && r.y + r.h <= 220 + 1e-9))
const sqBig = sq.find((r) => r.i === 0); assert.ok(Math.abs(sqBig.w * sqBig.h / 60000 - 500 / 1000) < 1e-9)
assert.ok(sq.filter((r) => r.i < 4).every((r) => Math.max(r.w / r.h, r.h / r.w) < 3), 'big tiles stay close to square')
assert.deepEqual(L.squarify([0, 0], 0, 0, 10, 10), [])
const ko = L.squarify([1, 5, 2], 0, 0, 90, 30, true)
assert.deepEqual(ko.map((r) => r.i), [0, 1, 2], 'keepOrder lays out in the given order'); assert.ok(Math.abs(ko.reduce((t, r) => t + r.w * r.h, 0) - 2700) < 1e-6)
// app updates: main versions only, dev builds don't "update" to their own main version, only this repo's releases
assert.equal(L.newerVersion('3.4', '3.3-dev.2'), true); assert.equal(L.newerVersion('3.3', '3.3-dev.2'), false); assert.equal(L.newerVersion('3.10', '3.9'), true)
assert.equal(L.newerVersion('3.3.1', '3.3-dev.4'), true); assert.equal(L.newerVersion('3.3.1', '3.3.1'), false); assert.equal(L.newerVersion('3.4', '3.3.9'), true)
assert.equal(L.newerVersion('3.3.2', '3.3.10'), false)
assert.equal(L.newerVersion('4.0', '3.12'), true); assert.equal(L.newerVersion('3.3', '3.4'), false); assert.equal(L.newerVersion('x', '3.3'), false); assert.equal(L.newerVersion('3.4', ''), true)
const rel = (tag, extra = {}) => ({ tag_name: tag, draft: false, prerelease: false, html_url: `https://github.com/Karthik002002/Stoklore/releases/tag/${tag}`, body: 'notes',
  assets: [{ browser_download_url: `https://github.com/Karthik002002/Stoklore/releases/download/${tag}/stoklore.apk` }], ...extra })
const lr = L.latestRelease([rel('mobile-v3.3'), rel('mobile-v3.10'), rel('mobile-v3.9'), rel('v9.9'), rel('mobile-v9.0', { draft: true }), rel('mobile-v8.0', { prerelease: true }),
  rel('mobile-v7.0', { html_url: 'https://evil.example/releases/tag/mobile-v7.0' })])
assert.equal(L.latestRelease([rel('mobile-v3.3'), rel('mobile-v3.3.1')]).version, '3.3.1', 'patch releases count')
assert.equal(lr.version, '3.10'); assert.ok(lr.apk.endsWith('/mobile-v3.10/stoklore.apk'))
assert.equal(L.latestRelease([rel('mobile-v3.4', { assets: [{ browser_download_url: 'https://evil.example/x.apk' }] })]).apk, null, 'downloads only from this repo')
assert.equal(L.latestRelease(null), null); assert.equal(L.cleanPortfolio({ updates: false }).updates, false)
// v3.6 sells: first in, first out; what's left keeps its own buys
const lotted = L.withLots({ sym: 'A', pf: 'main' }, [{ d: '2025-02-01', q: 5, p: 160 }, { d: '2024-01-10', q: 10, p: 100 }])
const sold = L.sellHolding(lotted, 12, 200, '2025-06-01')
assert.deepEqual(sold.sale.buys, [{ d: '2024-01-10', q: 10, p: 100 }, { d: '2025-02-01', q: 2, p: 160 }], 'oldest first')
assert.deepEqual([sold.holding.qty, sold.holding.avg, sold.holding.date], [3, 160, '2025-02-01'])
assert.equal(L.sellHolding(lotted, 15, 1, '2025-06-01').holding, null, 'all sold'); assert.equal(L.sellHolding(lotted, 16, 1, '2025-06-01'), null, 'more than held')
// XIRR: 10% over a 365-day year, a loss, flows that can't be solved
assert.ok(Math.abs(L.xirr([{ d: '2025-01-01', a: -100 }, { d: '2026-01-01', a: 110 }]) - 0.10) < 1e-6)
assert.ok(Math.abs(L.xirr([{ d: '2025-01-01', a: -100 }, { d: '2025-07-02', a: -100 }, { d: '2026-01-01', a: 180 }]) - -0.13166) < 1e-4, 'loss with two buys (NPV 0 checked by hand)')
assert.equal(L.xirr([{ d: '2025-01-01', a: -100 }]), null); assert.equal(L.xirr([]), null)
// flows: buys out, sales and dividends in, today's value; undated holdings left out whole
const fl = L.portfolioFlows([{ sym: 'A', qty: 10, avg: 100, date: '2025-01-01' }, { sym: 'B', qty: 1, avg: 5 }], [sold.sale], [{ sym: 'A', d: '2025-08-01', amt: 20 }], (h) => h.qty * 120, '2026-01-01')
assert.deepEqual(fl.flows.map((f) => [f.d, f.a]), [['2024-01-10', -1000], ['2025-01-01', -1000], ['2025-02-01', -320], ['2025-06-01', 2400], ['2025-08-01', 20], ['2026-01-01', 1200]]); assert.deepEqual(fl.left, ['B'])
// the same money through the index: units at each day's close, worth the last close
const nb = [{ t: Date.parse('2024-01-10T10:00:00Z') / 1000, c: 100 }, { t: Date.parse('2025-06-01T10:00:00Z') / 1000, c: 200 }, { t: Date.parse('2026-01-01T10:00:00Z') / 1000, c: 250 }]
const bm = L.benchmark([{ d: '2024-01-10', a: -1000 }, { d: '2025-06-01', a: 1000 }, { d: '2025-07-01', a: 50, div: true }, { d: '2026-01-01', a: 9, now: true }], nb, '2026-01-01')
assert.equal(bm.value, (10 - 5) * 250, '10 units bought, 5 sold, dividends and today\'s own value ignored'); assert.ok(bm.xirr > 0); assert.equal(bm.from, '2024-01-10')
// tax: long term after 12 months; set-off order; the exemption
assert.equal(L.isLong('2024-06-01', '2025-06-01'), false); assert.equal(L.isLong('2024-06-01', '2025-06-02'), true); assert.equal(L.isLong(null, '2025-06-02'), false)
assert.deepEqual(L.realised([sold.sale], 2025).map((r) => [r.q, r.gain, r.long]), [[10, 1000, true], [2, 80, false]]); assert.deepEqual(L.realised([sold.sale], 2024), [])
assert.deepEqual(L.taxOn(-50000, 300000), { st: 0, lt: 250000, carry: 0, exemptUsed: 125000, exemptLeft: 0, ltTaxable: 125000, tax: 15625 }, 'a short-term loss eats long-term gains')
assert.deepEqual([L.taxOn(200000, -10000).tax, L.taxOn(200000, -10000).carry], [40000, 10000], 'a long-term loss never offsets short-term gains')
assert.deepEqual([L.taxOn(0, 100000).tax, L.taxOn(0, 100000).exemptLeft], [0, 25000])
// open lots and ideas
const ol = L.openLots([{ id: 'hA', sym: 'A', qty: 10, avg: 100, date: '2025-11-01' }, { id: 'hB', sym: 'B', qty: 5, avg: 300, date: '2023-01-01' }, { id: 'hC', sym: 'C', qty: 2, avg: 50, date: '2022-01-01' }],
  (h) => ({ A: { price: 150 }, B: { price: 200 }, C: { price: 90 } })[h.sym], '2026-10-15')
assert.deepEqual(ol.map((l) => [l.sym, l.gain, l.long, l.toLong]), [['A', 500, false, 18], ['B', -500, true, null], ['C', 80, true, null]])
const hv = L.harvest(ol, L.taxOn(0, 100000))
assert.deepEqual([hv.losses.map((l) => l.sym), hv.ltGain, hv.soon.map((l) => l.sym), hv.exemptLeft], [['B'], 80, ['A'], 25000])
assert.equal(L.cleanPortfolio({ holdings: [], sells: [sold.sale, { sym: 'A', q: 0, p: 1, d: '2025-01-01' }] }).sells.length, 1)
// v3.7 events: the date a filing names, on or after the day it was filed
assert.equal(L.eventDate('Board Meeting Intimation for considering results on 14/11/2025', '2025-11-01T10:00'), '2025-11-14')
assert.equal(L.eventDate('Record date is 21st November, 2025 for the dividend', '2025-11-02'), '2025-11-21')
assert.equal(L.eventDate('meeting held on November 5, 2025; next meeting on December 12, 2025', '2025-11-06'), '2025-12-12', 'past dates skipped')
assert.equal(L.eventDate('quarter ended 30.09.2025 to be held on 7 Nov 2025', '2025-10-20'), '2025-11-07')
assert.equal(L.eventDate('31/02/2025 nonsense', ''), null); assert.equal(L.eventDate('no date here', ''), null)
const ev = L.upcomingEvents([{ sym: 'A', kind: 'Board meeting', title: 'Board meeting on 14/12/2026', date: '2026-11-20' }, { sym: 'A', kind: 'Board meeting', title: 'Intimation: 14-12-2026', date: '2026-11-21' },
  { sym: 'B', kind: 'Record date', title: 'Record date 05/12/2026', date: '2026-11-25' }, { sym: 'C', kind: 'Results', title: 'Results 01/11/2026', date: '2026-10-25' }, { sym: 'D', kind: 'Credit rating', title: 'on 20/12/2026' }], '2026-12-01')
assert.deepEqual(ev.map((e) => [e.sym, e.d]), [['B', '2026-12-05'], ['A', '2026-12-14']], 'upcoming only, one each, soonest first')
assert.equal(L.cleanPortfolio({ events: [{ sym: 'A', kind: 'AGM', d: '2026-12-05' }, { sym: 'A', kind: 'AGM', d: 'soon' }] }).events.length, 1)
// broker sync: Dhan's holdings shape -> review rows
assert.deepEqual(L.dhanRows([{ exchange: 'ALL', tradingSymbol: 'TCS', isin: 'INE467B01029', totalQty: 10, dpQty: 10, t1Qty: 0, avgCostPrice: 3450.5 },
  { tradingSymbol: 'IDEA', totalQty: 0, avgCostPrice: 8 }, { tradingSymbol: 'NIFTYBEES', dpQty: 5, t1Qty: '2', avgCostPrice: 0 }]),
  [{ name: 'TCS', sym: 'TCS', isin: 'INE467B01029', qty: 10, avg: 3450.5 }, { name: 'NIFTYBEES', sym: 'NIFTYBEES', isin: null, qty: 7, avg: null }])
assert.deepEqual(L.dhanRows({ errorCode: 'DH-901' }), []); assert.deepEqual(L.dhanRows(null), [])
// hide amounts: the flag survives the file; messages masked like the job does
assert.equal(L.cleanPortfolio({ hide: true }).hide, true); assert.equal(L.cleanPortfolio({ hide: 'yes' }).hide, false)
assert.equal(L.maskMsg('Holdings ₹1,07,900 — below your ₹1,08,000 (−1.2%)', true), 'Holdings ₹ •••• — below your ₹ •••• (−1.2%)')
assert.equal(L.maskMsg('Down −₹5,000.50', true), 'Down ₹ ••••'); assert.equal(L.maskMsg('₹5', false), '₹5')
// v3.6 net worth: items grow by their rate (stopping at maturity), gold follows the ETF, loans subtract
const fd = { kind: 'fd', value: 100000, d: '2025-12-03', rate: 7, maturity: '2026-06-03' }
assert.ok(Math.abs(L.assetValue(fd, '2026-12-03') - 100000 * Math.pow(1.07, 182 / 365)) < 1, 'FD stops at maturity')
assert.equal(Math.round(L.assetValue({ ...fd, maturity: null }, '2026-12-03')), 107000, 'a year at 7%')
assert.equal(L.assetValue({ kind: 'property', value: 5e6, d: '2020-01-01', rate: 9 }, '2026-12-03'), 5e6, 'property does not grow by a rate')
assert.equal(L.assetValue({ kind: 'gold', value: 100000, ref: 50 }, '2026-12-03', 60), 120000); assert.equal(L.assetValue({ kind: 'gold', value: 100000, ref: null }, '2026-12-03', 60), 100000)
assert.deepEqual(['GOLDBEES', 'MF1|HDFC Liquid Fund - Direct', 'MF2|ICICI Pru Gilt Fund', 'TCS|Tata Consultancy', 'X|Parag Parikh Flexi Cap'].map((x) => { const [sym, name] = x.split('|'); return L.holdingClass({ sym, name }) }),
  ['gold', 'debt', 'debt', 'equity', 'equity'])
assert.equal(L.holdingClass({ sym: 'TCS', cls: 'other' }), 'other', 'own choice wins')
const nwt = L.netWorth([{ sym: 'TCS', value: 500000 }, { sym: 'GOLDBEES', value: 50000 }, { sym: 'X', value: null }],
  [{ kind: 'epf', value: 300000, d: '2026-04-01', rate: 8.25 }, { kind: 'loan', value: 200000, d: '2026-11-01' }, { kind: 'bank', value: 80000, d: '2026-01-01', liquid: true }, { kind: 'gold', value: 100000, ref: 50, d: '2026-01-01' }], '2026-12-03', 60)
assert.equal(Math.round(nwt.total), Math.round(550000 + 300000 * Math.pow(1.0825, 246 / 365) + 80000 + 120000 - 200000))
assert.deepEqual([nwt.owed, nwt.liquid, nwt.split.map((x) => x.cls).join()], [200000, 80000, 'equity,debt,gold,cash'], 'loans out of the split')
assert.deepEqual(nwt.items.map((i) => i.stale), [false, false, true, false], 'a bank balance untouched for 120+ days is stale; growing items and gold never')
// an import against what's already there
assert.deepEqual(L.importDiff([{ sym: 'A', qty: 1 }, { sym: 'B', qty: 2 }, { sym: 'C', qty: 3 }], [{ sym: 'A', qty: 1 }, { sym: 'B', qty: 5 }, { sym: 'D', qty: 1 }, { sym: null, qty: 9 }]),
  { added: ['D'], changed: [{ sym: 'B', from: 2, to: 5 }], gone: ['C'], same: 1 })
const cpa = L.cleanPortfolio({ assets: [{ kind: 'fd', value: 1000, rate: 7, d: '2026-01-01' }, { kind: 'yacht', value: 1 }, { kind: 'loan', value: -5 }, { kind: 'epf', value: 5, rate: 90 }], imported: 123,
  holdings: [{ sym: 'TCS', qty: 1, cls: 'debt' }, { sym: 'INFY', qty: 1, cls: 'crypto' }] })
assert.deepEqual([cpa.assets.length, cpa.assets[1].rate, cpa.imported, cpa.holdings[0].cls, cpa.holdings[1].cls], [2, null, 123, 'debt', undefined])
// contributions: each grows from its own day; ones before the balance date are already in it; due once a month
const ppf = { kind: 'ppf', value: 100000, d: '2026-01-01', rate: 7.1, sip: { amt: 5000, day: 5, from: '2026-01' },
  adds: [{ d: '2025-12-05', amt: 5000, sip: true }, { d: '2026-02-05', amt: 5000, sip: true }, { d: '2026-03-05', amt: 0, sip: true }, { d: '2026-06-10', amt: 20000 }] }
const gr = (amt, from) => amt * Math.pow(1.071, (Date.parse('2026-12-03') - Date.parse(from)) / 864e5 / 365)
assert.ok(Math.abs(L.assetValue(ppf, '2026-12-03') - (gr(100000, '2026-01-01') + gr(5000, '2026-02-05') + gr(20000, '2026-06-10'))) < 0.01, 'balance + later adds, each compounding')
assert.equal(L.assetValue({ kind: 'nps', value: 1000, d: '2026-01-01', adds: [{ d: '2026-02-01', amt: 500 }, { d: '2027-01-01', amt: 500 }] }, '2026-12-03'), 1500, 'no rate: plain sum, future adds out')
assert.equal(L.assetValue({ kind: 'gold', value: 1000, ref: 50, adds: [{ d: '2026-05-01', amt: 1000, ref: 40 }] }, '2026-12-03', 60), 1200 + 1500, 'gold: each amount at its own price')
const due = (today, a) => L.dueContributions([a], today).length
assert.equal(due('2026-12-04', ppf), 0, 'before the day'); assert.equal(due('2026-12-05', ppf), 1, 'on the day'); assert.equal(due('2026-03-20', ppf), 0, 'skipped this month')
assert.equal(due('2026-02-20', ppf), 0, 'done this month (sip entry)'); assert.equal(due('2026-06-20', ppf), 1, 'a one-time add does not count as the month\'s')
assert.equal(due('2025-12-20', ppf), 0, 'before it was set up')
assert.equal(due('2026-02-28', { ...ppf, sip: { amt: 1, day: 31, from: '2026-01' }, adds: [] }), 1, 'day 31 in February = the 28th')
assert.equal(due('2026-12-20', { kind: 'loan', value: 1, sip: { amt: 1, day: 1, from: '2026-01' } }), 0, 'loans: no contributions')
const cps = L.cleanPortfolio({ assets: [{ kind: 'ppf', value: 1, sip: { amt: 500, day: 5, from: '2026-01' }, adds: [{ d: '2026-01-05', amt: 500, sip: true }, { d: 'x', amt: 1 }] }, { kind: 'epf', value: 1, sip: { amt: 0, day: 5, from: '2026-01' } }] })
assert.deepEqual([cps.assets[0].sip, cps.assets[0].adds.length, cps.assets[1].sip], [{ amt: 500, day: 5, from: '2026-01' }, 1, null])
{ // savings streak: saved grows it, a skip pauses it, a month with no entry breaks it, the current month only waits
  const add = (d, amt = 100, sip = true) => ({ d, amt, sip }), it = (from, ...adds) => ({ kind: 'ppf', sip: { amt: 100, day: 5, from }, adds })
  const st = (...a) => { const k = L.savingsStreak(a, '2026-12-07'); return k && [k.n, k.best, k.through, k.months.map((x) => x.s[0]).join('')] }
  assert.equal(st({ kind: 'bank', adds: [add('2026-11-01', 5, false)] }), null, 'no monthly savings')
  assert.deepEqual(st(it('2026-10', add('2026-10-05'), add('2026-11-05'))), [2, 2, '2026-11', 'ssp'], 'this month waits')
  assert.deepEqual(st(it('2026-10', add('2026-10-05'), add('2026-11-05'), add('2026-12-05'))), [3, 3, '2026-12', 'sss'])
  assert.deepEqual(st(it('2026-09', add('2026-09-05'), add('2026-10-05'), add('2026-12-05'))), [1, 2, '2026-12', 'ssms'], 'a missed month breaks it')
  assert.deepEqual(st(it('2026-09', add('2026-09-05'), add('2026-10-05'), add('2026-11-20', 50, false), add('2026-12-05'))), [4, 4, '2026-12', 'ssss'], 'a one-time add repairs a month')
  assert.deepEqual(L.savingsStreak([it('2026-10', add('2026-10-05'), add('2026-11-05', 0), add('2026-12-05'))], '2026-12-07').months.map((x) => x.s), ['saved', 'skipped', 'saved'])
  assert.equal(st(it('2026-10', add('2026-10-05'), add('2026-11-05', 0), add('2026-12-05')))[0], 2, 'a skip pauses')
  assert.deepEqual(st(it('2026-11', add('2026-11-05'), add('2026-12-05')), it('2026-12')), [1, 1, '2026-11', 'sp'], 'every item counts, from its own first month')
  assert.deepEqual(st({ kind: 'ppf', sip: null, adds: [add('2025-12-05'), add('2026-01-05')] }).slice(0, 2), [2, 2], 'turned off: keeps its months, across a year end')
}
{ // things you own: lose value every year, in net worth, out of goals and the projection
  const ph = { id: 't', kind: 'thing', name: 'Phone', type: 'phone', value: 10000, d: '2023-12-07', cost: 10000, bought: '2023-12-07', dep: 35 }, at = (o, d) => Math.round(L.assetValue({ ...ph, ...o }, d))
  assert.deepEqual(['2023-12-07', '2024-12-07', '2025-12-07', '2040-01-01', '2020-01-01'].map((d) => at({}, d)), [10000, 6500, 4225, 1000, 10000], 'by the calendar (2024 is a leap year), floor, nothing before it')
  assert.equal(at({ dep: 0 }, '2040-01-01'), 10000); assert.equal(at({ dep: 100 }, '2030-01-01'), 1000); assert.equal(at({ value: 600, d: '2025-12-07' }, '2040-01-01'), 600, 'a resale price under the floor stays')
  assert.equal(at({ value: 8000, d: '2025-12-07' }, '2026-12-07'), 5200, 'goes on from a resale price'); assert.equal(at({ value: 0 }, '2026-12-07'), 0); assert.equal(L.yearsSince('2024-02-29', '2025-03-01'), 1)
  const bad = L.cleanPortfolio({ assets: [{ ...ph, type: 'yacht', cost: -1, bought: 'x', dep: 400, rate: 9, cls: 'cash', liquid: true, sip: { amt: 1, day: 1, from: '2026-01' }, adds: [{ d: '2026-01-01', amt: 5, sip: true }], emi: 3, maturity: '2027-01-01' },
    { kind: 'thing', value: 'x' }, { kind: 'thing', value: -1 }, { kind: 'bank', value: 5, cls: 'things' }], holdings: [{ sym: 'TCS', qty: 1, cls: 'things' }] })
  assert.deepEqual(bad.assets.map((a) => a.kind), ['thing', 'bank']); assert.equal(bad.assets[1].cls, null); assert.equal(bad.holdings[0].cls, undefined)
  const b = bad.assets[0]; assert.deepEqual([b.type, b.cost, b.bought, b.dep, b.rate, b.cls, b.liquid, b.sip, b.adds, b.emi, b.maturity], ['other', 10000, '2023-12-07', 20, null, null, false, null, [], null, null])
  assert.deepEqual(L.cleanPortfolio({ assets: [ph] }).assets.map(({ type, cost, bought, dep, value, d }) => ({ type, cost, bought, dep, value, d })), [{ type: 'phone', cost: 10000, bought: '2023-12-07', dep: 35, value: 10000, d: '2023-12-07' }])
  const round = L.cleanPortfolio({ assets: [ph, { kind: 'ppf', value: 5, d: '2026-01-01' }] }); assert.deepEqual(L.cleanPortfolio(JSON.parse(JSON.stringify(round))), round, 'a backup comes back the same')
  assert.deepEqual(Object.keys(round.assets[1]).filter((k) => ['type', 'cost', 'bought', 'dep'].includes(k)), [], 'older items gain no fields')
  const bank = { id: 'b', kind: 'bank', name: 'Bank', value: 50000, d: '2025-11-01', liquid: true }, loan = { kind: 'loan', name: 'Car loan', value: 3000, d: '2025-11-01' }
  const n = L.netWorth([], [bank, ph, loan], '2025-12-07')
  assert.deepEqual([n.total, n.things, n.gross, n.liquid, n.owed, n.split.map((x) => x.cls).join()], [51225, 4225, 54225, 50000, 3000, 'cash,things']); assert.equal(L.netWorth([], [ph], '2030-01-01').items[0].stale, false)
  assert.deepEqual(L.projectionStart([], [bank, ph, loan], '2025-12-07'), L.projectionStart([], [bank, loan], '2025-12-07')); assert.equal(L.moneyIn([ph], [], null).length, 0)
  assert.deepEqual(L.cleanPortfolio({ engage: { things: 4225.4 } }).engage.things, 4225); assert.equal(L.THING_TYPES.length, 7)
}
{ // freedom days, the wish freezer, what-if
  const pf = (o) => L.cleanPortfolio({ perDay: 1500, ...o }), fd = (o, rows = []) => L.freedom(rows, pf(o), '2026-12-07'), bank = { id: 'b', kind: 'bank', value: 600000, d: '2026-12-01' }
  assert.equal(fd({ assets: [bank] }).days, 400, '6 lakh at 1,500 a day'); assert.equal(fd({ assets: [{ ...bank, value: 615000 }] }).days, 410)
  assert.equal(fd({ assets: [bank], spends: [{ d: '2026-11-30', amt: 9000 }, { d: '2026-12-01', amt: 1500 }, { d: '2026-12-07', amt: 3000 }] }).days, 397, 'spending since the balance comes off')
  assert.equal(fd({ assets: [{ ...bank, d: '2026-01-01' }], spends: [{ d: '2026-11-01', amt: 9000 }] }).days, 400, '30 days at most'); assert.equal(fd({ spends: [{ d: '2026-12-07', amt: 9000 }] }).days, 0)
  assert.equal(fd({ assets: [bank, { kind: 'epf', value: 1e6 }, { kind: 'thing', value: 1e5, d: '2026-12-01' }, { kind: 'property', value: 1e7 }, { kind: 'fd', value: 30000, liquid: true }, { kind: 'card', value: 15000 }, { kind: 'loan', value: 1e6 }] }).days, 410, 'liquid in, cards off, the rest out')
  assert.equal(fd({}, [{ value: 150000 , sym: 'X', name: 'X' }]).days, 100); assert.equal(fd({ perDay: 0, assets: [bank] }).days, null); assert.equal(fd({ perDay: null, assets: [bank], plan: { fi: { monthly: 36500 } } }).days, 500)
  assert.deepEqual(L.cleanPortfolio({ wishes: [{ id: 'a', name: ' Watch ', amt: 30000, until: '2026-12-14' }, { id: 'a', name: 'dup', amt: 1, until: '2026-12-14' }, { id: 'b', name: 'x', amt: -1, until: '2026-12-14' }, { id: 'c', name: 'x', amt: 1, until: 'soon' }, 7, { id: 'd', name: 'y', amt: 5, until: '2026-12-01', done: 'skip', on: '2026-12-02' }] }).wishes,
    [{ id: 'a', name: 'Watch', amt: 30000, until: '2026-12-14', done: null, on: null }, { id: 'd', name: 'y', amt: 5, until: '2026-12-01', done: 'skip', on: '2026-12-02' }])
  const at = (o, amt = 120000, pots = [{ value: 0, rate: 0, add: 1000 }]) => L.goalMonth(pots, amt, 0, o)
  assert.equal(at().month, 120); assert.equal(at({}, 0).month, 0); assert.equal(at({ step: 100 }).month, 41, '84k in 3 years, then 8k a month'); assert.equal(at({ retire: { month: 60, monthly: 0 } }).month, null, 'retiring stops the saving')
  assert.deepEqual(at({ retire: { month: 60, monthly: 10000 } }), { month: null, empty: 67 }, '60,000 lasts 6 months'); assert.equal(at({ loans: [{ value: 5000, rate: 0, emi: 50 }] }).month, 120, 'a loan cleared by then')
  assert.equal(at({}, 1000, [{ value: 5000, rate: 0, counts: false }, { value: 0, rate: 0, add: 100 }]).month, 10)
}
{ // money check-up
  const pf = L.cleanPortfolio({ me: { income: 100000, spend: 50000 }, assets: [{ id: 'b', kind: 'bank', name: 'Bank', value: 150000 }, { id: 'l', kind: 'loan', name: 'Home', value: 2000000, rate: 9, emi: 20000 }, { id: 'lent:old', kind: 'other', name: 'stale', value: 9 }, { id: 'e', kind: 'epf', name: 'EPF', value: 1, d: '2026-04-01', adds: [{ d: '2026-05-01', amt: 60000 }, { d: '2026-03-01', amt: 9 }] }],
    lent: [{ id: 'r', dir: 'to', name: 'Ravi', amt: 5000, d: '2026-03-05', by: '2026-12-20', nw: true, paid: [{ d: '2026-04-01', amt: 1000 }] }, { id: 'q', dir: 'from', name: 'Asha', amt: 700, d: '2026-03-05' }, { id: 'bad', name: 'x', amt: -1, d: '2026-01-01' }],
    family: { policies: [{ id: 'p', name: 'Term', type: 'life', cover: 2600000, amt: 12000 }, { id: 'h', name: 'Health', type: 'health', cover: 500000 }] } })
  assert.deepEqual(pf.assets.map((a) => [a.id, a.value]), [['b', 150000], ['l', 2000000], ['e', 1], ['lent:r', 4000]], 'only what counts in net worth'); assert.deepEqual(L.cleanPortfolio(JSON.parse(JSON.stringify(pf))), pf)
  assert.deepEqual(L.calendarItems(pf, '2026-12-07').map((x) => [x.key, x.kind, x.name, x.amt]), [['lent:r', 'lent', 'Ravi owes you', 4000]])
  const rows = [{ sym: 'TCS', name: 'TCS', value: 150000 }, { sym: 'MF1', kind: 'mf', name: 'Fund', value: 0 }], f = L.moneyFacts(pf, rows, '2026-12-07', null)
  assert.deepEqual([f.income, f.spend, f.safe, f.emi, f.owed, f.life, f.health], [100000, 50000, 150000, 20000, 2000000, 2600000, 500000])
  const c = L.coverCheck(f); assert.deepEqual([c.need, c.left, c.years, c.lifeGap, c.healthGap], [8000000, 600000, 1, 5400000, 500000], 'pays off the loan, leaves 1 year')
  const h = L.healthScore(f); assert.deepEqual(h.parts.map((p) => p.pts), [10, 20, 8, 20, 0]); assert.deepEqual([h.score, h.known, h.fix.k], [58, 5, 'spread'])
  assert.equal(L.healthScore(L.moneyFacts(L.cleanPortfolio(null), [], '2026-12-07', null)).score, null)
  // X-ray: names matched loosely, overlap = the common part, fees
  const hold = { A: L.parseFundHoldings({ data: [['', 'HDFC Bank Limited', '', 'Equity', 1, 10], ['', 'ITC Limited', '', 'Equity', 1, 30], ['', 'TREPS', '', 'Treps/Reverse Repo', 0, 60]] }), B: [{ name: 'HDFC Bank Ltd.', pct: 25 }, { name: 'ITC Ltd', pct: 12 }] }
  assert.deepEqual(hold.A.map((x) => x.name), ['ITC Limited', 'HDFC Bank Limited'])
  const x = L.xray([{ sym: 'A', code: '1', kind: 'mf', name: 'FA', value: 400 }, { sym: 'A', code: '1', kind: 'mf', name: 'FA', value: 600 }, { sym: 'B', code: '2', kind: 'mf', name: 'FB', value: 1000 }, { sym: 'HDFCBANK', name: 'HDFC Bank', value: 2000 }], hold, { 1: { fee: 2, direct: 0.5 } }, { 2: 1 })
  assert.deepEqual([x.funds.length, x.fees, x.save, x.feeKnown], [2, 30, 15, 2]); assert.deepEqual([x.stocks[0].value, x.stocks[0].own, x.stocks[0].via.length, x.stocks[0].pct], [2350, 2000, 2, 58.75]); assert.deepEqual([x.pairs[0].pct, x.pairs[0].same], [22, 2])
  const names = Array.from({ length: 97 }, (_, i) => `Fund ${String(i).padStart(3, '0')}`), asked = [], page = async (p) => { asked.push(p); return { meta: { pageCount: 10 }, data: names.slice((p - 1) * 10, p * 10).map((n, i) => ({ Scheme_Name: n, R_TER: '1.5000', D_TER: '0.5000' })) } }
  for (const n of ['Fund 000', 'FUND 042', 'Fund 096']) assert.deepEqual(await L.findFee(page, n), { regular: 1.5, direct: 0.5 }, n)
  assert.equal(await L.findFee(page, 'Fund 0425'), null); assert.equal(await L.findFee(page, 'Zzz'), null); assert.equal(await L.findFee(async () => null, 'x'), null)
  // tax, FY 2026-27
  assert.deepEqual([1200000, 1210000, 1425000, 2400000, 2500000].map((t) => L.slabTax(t, 'now')), [0, 10000, 93750, 300000, 330000]); assert.deepEqual([500000, 510000, 1300000].map((t) => L.slabTax(t, 'old')), [0, 14500, 202500]); assert.equal(L.slabTax(1150000, 'now', 100000), 55000, 'gains past the limit end the rebate')
  const none = L.taxOn(0, 0), tp = L.taxPlan({ salary: 1500000, c80: 100000, tds: 50000 }, [{ name: 'EPF', amt: 60000 }], none, '2026-12-07')
  assert.deepEqual([tp.now.total, tp.old.total, tp.better, tp.used80c, tp.left80c, tp.due], [97500, 210600, 'now', 150000, 0, 47500]); assert.deepEqual(tp.advance.map((a) => [a.d, a.amt]), [['2026-06-15', 7125], ['2026-09-15', 21375], ['2026-12-15', 35625], ['2027-03-15', 47500]])
  assert.equal(L.taxPlan({ salary: 1275000 }, [], none, '2026-12-07').now.total, 0); assert.deepEqual(L.auto80c(pf, '2026-12-07'), [{ name: 'EPF', amt: 60000 }, { name: 'Term', amt: 12000 }])
  // decisions
  const pr = { bal: 1000000, rate: 9, emi: 20000, extra: 100000 }, lo = L.prepayOrInvest({ ...pr, inv: 4 }), hi = L.prepayOrInvest({ ...pr, inv: 20 }); assert.ok(lo.prepay > lo.invest && hi.invest > hi.prepay && lo.saved > 0 && lo.months > 5); assert.equal(L.prepayOrInvest({ ...pr, emi: 100, inv: 9 }), null)
  const same = L.prepayOrInvest({ ...pr, inv: (Math.pow(1.0075, 12) - 1) * 100 }); assert.ok(Math.abs(same.prepay - same.invest) / same.invest < 0.06, 'at the loan\'s own rate: about even')
  const rb = { price: 8000000, down: 20, rate: 8.5, rent: 20000, stay: 10, grow: 5, up: 6, inv: 12 }; assert.ok(L.rentOrBuy(rb).rent > L.rentOrBuy(rb).buy); const b2 = L.rentOrBuy({ ...rb, rent: 70000, grow: 9 }); assert.ok(b2.buy > b2.rent && b2.even <= 10); assert.equal(Math.round(L.rentOrBuy(rb).emi), 55541)
  const car = L.newOrUsed({ nw: 1200000, used: 700000, keep: 6, nup: 25000, uup: 45000, inv: 10 }); assert.ok(car.used < car.fresh && car.freshSale > car.usedSale)
}
{ // money calendar, subscriptions, family file
  assert.deepEqual([0, 1, 2, 13].map((n) => L.nthDate('2026-01-31', 1, n)), ['2026-01-31', '2026-02-28', '2026-03-31', '2027-02-28']); assert.equal(L.nthDate('2024-02-29', 12, 1), '2025-02-28')
  const e = { d: '2026-01-05', every: 'month' }, due = (o, t = '2026-03-10') => L.nextDue({ ...e, ...o }, t)
  assert.deepEqual([due({}), due({ auto: true }), due({ done: '2026-03-05' }), due({ every: 'once', done: '2026-01-05' }), due({ every: 'once' }), due({ auto: true }, '2026-03-05')], ['2026-01-05', '2026-04-05', '2026-04-05', null, '2026-01-05', '2026-03-05'])
  assert.deepEqual([L.doneDate(e, '2026-03-10'), L.doneDate({ ...e, done: '2026-03-05' }, '2026-03-10'), L.doneDate({ ...e, every: 'once' }, '2026-03-10')], ['2026-03-05', '2026-04-05', '2026-01-05'], 'one Done settles every missed one')
  const pf = L.cleanPortfolio({ assets: [{ id: 'f', kind: 'fd', name: 'SBI', value: 100000, rate: 7, d: '2025-12-20', maturity: '2026-12-20' }, { id: 'b', kind: 'bank', name: 'Bank', value: 5, d: '2026-01-01' }, { id: 'l', kind: 'loan', name: 'Loan', value: 9 }, { kind: 'thing', name: 'Phone', value: 9, d: '2026-01-01' }], holdings: [{ sym: 'TCS', qty: 1 }], calendar: { tax: true },
    dates: [{ id: 'c', kind: 'card', name: 'Card', d: '2026-12-10', every: 'month', amt: 500 }, { id: 'x', name: 'bad', d: 'soon' }], subs: [{ id: 's', name: 'OTT', amt: 600, every: 'month', d: '2026-11-12', mark: 'cancel' }, { id: 'y', name: 'Cloud', amt: 1200, every: 'year', mark: 'gone', d: '2026-12-08' }, { id: 'z', name: 'Gym', amt: 5400, every: 'quarter' }, { id: 'n', name: 'neg', amt: -1 }],
    family: { policies: [{ id: 'p', name: 'Term', type: 'life', d: '2026-12-30', amt: 900, nominee: 'Asha', number: 'P1' }, { id: 'q', name: 'LIC', type: 'life' }], people: [{ id: 'm', name: 'Ravi', phone: '98' }], info: { b: { nominee: 'Asha', note: 'ends 1234' } } } })
  assert.deepEqual(L.calendarItems(pf, '2026-12-07').map((x) => [x.key, x.d, x.amt]), [['date:c', '2026-12-10', 500], ['sub:s', '2026-12-12', 600], ['tax:2', '2026-12-15', null], ['fd:f', '2026-12-20', 107000], ['ins:p', '2026-12-30', 900], ['tax:3', '2027-03-15', null], ['tax:0', '2027-06-15', null], ['tax:1', '2027-09-15', null]])
  assert.equal(L.calendarItems(pf, '2026-12-18').find((x) => x.key === 'tax:2').d, '2026-12-15', 'a missed one shows'); assert.equal(L.calendarItems(pf, '2026-12-18', { 'tax:2': '2026-12-15' }).find((x) => x.key === 'tax:2').d, '2027-12-15'); assert.equal(L.calendarItems(pf, '2027-01-20').find((x) => x.key === 'tax:2').d, '2027-12-15', 'for a month')
  assert.ok(!L.calendarItems(pf, '2026-12-25', { 'fd:f': '2026-12-20' }).some((x) => x.src === 'fd'))
  const ah = L.calendarAhead(pf, '2026-12-07'); assert.equal(ah.filter((x) => x.key === 'date:c').length, 14); assert.equal(ah.filter((x) => x.key === 'fd:f').length, 1); assert.ok(ah.find((x) => x.key === 'sub:s').cancel); assert.equal(L.calendarAhead({ ...pf, calendar: { ...pf.calendar, remind: false } }, '2026-12-07').length, 0)
  assert.deepEqual(L.cleanPortfolio({ engage: { cal: ah } }).engage.cal, ah); assert.deepEqual(L.cleanPortfolio(JSON.parse(JSON.stringify(pf))), pf, 'a backup comes back the same')
  assert.deepEqual(L.subTotals(pf.subs), { month: 2400, year: 28800, cancel: 7200, saved: 1200 })
  assert.deepEqual(L.familyRows(pf).filter((x) => x.needs && !x.nominee).map((x) => x.name), ['My portfolio', 'SBI', 'LIC'])
  for (const t of ['Password: abc', 'my passwords', 'ATM pin 1234', 'pin: 4321', 'my OTP', 'cvv 123', '4111 1111 1111 1111', 'UPI PIN']) assert.ok(L.hasSecret(t), t)
  for (const t of ['PIN code 560001', 'Pin code: 560001', 'ends 1234', 'Policy 123456789012', '', null, 'Asha', 'locker key with Ravi', '2026-12-30']) assert.ok(!L.hasSecret(t), String(t))
  const doc = L.familyDoc(pf, [{ pf: 'main', value: 5000, sym: 'TCS', name: 'TCS' }], '2026-12-07', null, true), txt = doc.map((x) => x[1]).join('|')
  assert.ok(/Who to call\|Ravi\|Phone: 98/.test(txt) && /SBI \(Fixed deposit\)\|Nominee: none added/.test(txt) && /Bank \(.*?\)\|Nominee: Asha/.test(txt) && /Worth about: ₹5,000/.test(txt) && /Policy number: P1/.test(txt) && /Owed: ₹9/.test(txt) && !/Phone \(/.test(txt), txt); assert.ok(!doc.slice(2).some((x) => L.hasSecret(x[1])))
  assert.ok(!/₹/.test(L.familyDoc(pf, [], '2026-12-07', null, false).map((x) => x[1]).join()))
}
{ // eye-openers and rewards
  assert.equal(Math.round(L.hourly({ pay: 52000, hours: 40 })), 300); assert.equal(L.hourly(null), null)
  assert.deepEqual([[6000, 300], [450, 300], [300, 300], [150, 300], [1, 300], [600000, 300]].map((x) => L.hoursText(...x)), ['20 hours', '1.5 hours', '1 hour', '30 minutes', 'Less than a minute', '2,000 hours'])
  const h = L.habit(100, 20, 10); assert.ok(h.worth > 2.3e6 && h.worth < 2.32e6 && Math.round(h.put) === 730000, JSON.stringify(h)); assert.equal(Math.round(L.habit(100, 1, 0).worth), 36500)
  assert.ok(L.RACE.stocks.length === L.RACE.cpi.length + 1 && L.RACE.gold.length === L.RACE.cpi.length + 1)
  const r = L.raceAt(1, 7); assert.deepEqual([r.year, r.prices.pct, Math.round(r.stocks.pct * 10) / 10, Math.round(r.gold.now), r.fd.now], [2016, 4.95, 3.0, 113, 107]); assert.equal(L.raceAt(0, 7).stocks.pct, null); assert.ok(L.raceAt(0, 7).prices.now === 100)
  const java = readFileSync(new URL('./src/com/stoklore/app/Portfolio.java', import.meta.url), 'utf8').match(/LEVELS = \{([^}]*)\}/)[1].split(',').map(Number); assert.deepEqual(java, L.LEVELS)
  const p = L.cleanPortfolio({ work: { pay: 5, hours: 0 }, levels: [{ a: 500000, on: '2026-01-01' }, { a: 7 }, { a: 100000 }, null] }); assert.deepEqual([p.work, p.levels], [null, [{ a: 100000, on: null }, { a: 500000, on: '2026-01-01' }]])
  const y = L.yearStory(L.cleanPortfolio({ assets: [{ id: 'b', kind: 'bank', value: 1, d: '2025-01-01', sip: { amt: 100, day: 1, from: '2026-03' }, adds: [['2025-12-01', 999], ['2026-03-01', 100], ['2026-04-01', 100], ['2026-06-01', 100]].map(([d, amt]) => ({ d, amt, sip: true })).concat({ d: '2026-04-09', amt: 500 }) }],
    wishes: [{ id: 'a', name: 'x', amt: 30, until: '2026-02-01', done: 'skip', on: '2026-02-01' }, { id: 'c', name: 'x', amt: 70, until: '2025-02-01', done: 'skip', on: '2025-02-01' }] }), 2026, '2026-12-07', { '2025-11': 1, '2025-12': 100, '2026-12': 150 })
  assert.deepEqual(y, { year: 2026, saved: 800, best: { m: '2026-04', amt: 600 }, streak: 2, skipped: 30, skips: 1, envelopes: 0, interest: 0, worth: { from: 100, to: 150, since: '2025-12' } })
  assert.deepEqual(L.yearStory(L.cleanPortfolio(null), 2026, '2026-12-07').best, null)
}
{ // games
  const o = L.envelopeOrder(7); assert.equal(o.reduce((t, n) => t + n * 10, 0), 50500); assert.equal(new Set(o).size, 100); assert.deepEqual(L.envelopeOrder(7), o); assert.notDeepEqual(L.envelopeOrder(8), o)
  const c = L.loanCost(1000000, 9, 20276); assert.ok(Math.abs(c.months - 62) <= 1 && Math.abs(c.interest - 245000) < 10000, JSON.stringify(c)) // PMT: 10 lakh at 9%
  assert.equal(L.loanCost(1000000, 9, 7000), null, 'the EMI is under its interest'); assert.equal(L.loanCost(5000, 9, null), null); assert.deepEqual(L.loanCost(0, 9, 100), { months: 0, interest: 0 })
  const h = L.loanHit({ value: 1000000, rate: 9, emi: 20276 }, 100000); assert.ok(h.saved > 40000 && h.saved < 70000 && h.months >= 6 && h.months <= 9, JSON.stringify(h))
  assert.equal(L.loanHit({ value: 5000, rate: 9, emi: 500 }, 9999).amt, 5000); assert.equal(L.loanHit({ value: 5000 }, 100).saved, null)
  for (const [k, yr] of [['gfc2008', [0, 12, 24]], ['covid2020', null]]) { const x = L.DRILLS[k]; assert.ok(x.at.every((i, n) => i > 0 && i < x.px.length - 1 && (!n || i > x.at[n - 1])))
    if (yr) assert.deepEqual([1, 2].map((n) => Math.round((x.px[yr[n]] / x.px[yr[n - 1]] - 1) * 1000) / 10), L.CRASHES[k].years.map((y) => y.equity), 'month ends agree with the yearly returns')
    const hold = L.drillRun(x, x.at.map(() => 'hold'), 1000); assert.ok(hold.done && hold.i === x.px.length - 1 && Math.abs(hold.now - hold.hold) < 1e-6) }
  const d = { px: [100, 50, 25, 100], at: [1, 2] }, run = (...p) => { const r = L.drillRun(d, p, 1000); return [r.i, Math.round(r.now), r.out, r.added, r.done] }
  assert.deepEqual(run(), [1, 500, false, 0, false]); assert.deepEqual(run('sell'), [2, 500, true, 0, false]); assert.deepEqual(run('sell', 'hold'), [3, 500, true, 0, true], 'sold at the bottom'); assert.deepEqual(run('sell', 'buy'), [3, 2000, false, 0, true]); assert.deepEqual(run('hold', 'buy'), [3, 1400, false, 100, true])
  const gs = (d2, hr, weeks = [{ w: '2026-11-30', amt: 4000 }, { w: '2026-12-07', amt: 5000 }]) => L.guessState({ weeks }, [{ d: '2026-11-29', amt: 99 }, { d: '2026-11-30', amt: 6000 }, { d: '2026-12-06', amt: 200 }, { d: '2026-12-07', amt: 1 }], d2, hr)
  assert.deepEqual(gs('2026-12-09', 20), { week: '2026-12-07', open: true, mine: 5000, last: { w: '2026-11-30', amt: 4000, actual: 6200, days: 2, miss: 2200 } })
  assert.equal(gs('2026-12-13', 17).open, true); assert.deepEqual([gs('2026-12-13', 18).open, gs('2026-12-13', 18).last.w], [false, '2026-12-07']); assert.equal(gs('2026-12-09', 1, []).last, null)
  const p = L.cleanPortfolio({ envelopes: { seed: 3, open: [{ n: 5, d: '2026-12-01' }, { n: 5, d: '2026-12-01' }, { n: 101, d: '2026-12-01' }, null] }, hits: [{ id: 'h', a: 'l', d: '2026-12-01', amt: 5, hp: 10, saved: -1 }, { id: 'x' }], guess: { on: 1, weeks: [{ w: 'x', amt: 1 }, { w: '2026-12-07', amt: 2 }] }, split: { salary: 100, jars: [{ k: 'bills', amt: 50 }, { k: 'bills', amt: 1 }, { k: 'hack', amt: 1 }, { k: 'g:House', amt: 20 }] } })
  assert.deepEqual([p.envelopes, p.hits, p.guess, p.split], [{ seed: 3, open: [{ n: 5, d: '2026-12-01', to: null }] }, [{ id: 'h', a: 'l', d: '2026-12-01', amt: 5, saved: null, hp: 10 }], { on: false, weeks: [{ w: '2026-12-07', amt: 2 }] }, { salary: 100, jars: [{ k: 'bills', amt: 50 }, { k: 'g:House', amt: 20 }] }])
}
{ // entries from widgets, the tile and the evening notification
  const pf = L.cleanPortfolio({ assets: [{ id: 'p', kind: 'ppf', name: 'PPF', value: 1, sip: { amt: 5000, day: 5, from: '2026-01' } }], spends: [{ d: '2026-12-06', amt: 10 }], dayLimit: 800 }), d = '2026-12-07'
  const t = [{ id: 2, k: 'spend', d, amt: 100 }, { id: 1, k: 'spend', d, amt: 50, first: true }, { id: 3, k: 'sip', a: 'p', d, amt: 5000 }, { id: 4, k: 'sip', a: 'p', d, amt: 5000 }, { id: 5, k: 'sip', a: 'gone', d, amt: 1 }]
  const a = L.cleanPortfolio(L.applyTaps(pf, t))
  assert.deepEqual([a.spends, a.assets[0].adds, a.tapSeen, a.dayLimit], [[{ d: '2026-12-06', amt: 10 }, { d, amt: 150 }], [{ d, amt: 5000, sip: true }], 5, 800], 'once a month, unknown items ignored')
  assert.equal(L.applyTaps(a, t), a, 'applied once')
  const u = L.applyTaps(a, [...t, { id: 6, k: 'spend', d, amt: -100, clear: false }, { id: 7, k: 'unsip', a: 'p', d, amt: 5000 }])
  assert.deepEqual([u.spends.at(-1).amt, u.assets[0].adds], [50, []], 'undo'); assert.equal(L.applyTaps(u, [{ id: 8, k: 'spend', d, amt: -50, clear: true }]).spends.length, 1, 'undoing the first leaves the day unlogged')
  assert.deepEqual(L.applyTaps(pf, [{ id: 1, k: 'spend', d, amt: 0 }]).spends.at(-1), { d, amt: 0 }, 'a no-spend day'); assert.equal(L.applyTaps(pf, [{ id: 1, k: 'unsip', a: 'p', d, amt: 5 }]).assets[0].adds.length, 0)
  assert.ok(L.fundLinks('A & B').every((l) => l.url.startsWith('https://www.google.com/search?q=') && l.url.includes('A%20%26%20B')))
}
{ // search: fund list, ranking, plan choice; history and returns; places
  const txt = ['Scheme Code;ISIN;ISIN2;Scheme Name;Plan;Option;Net Asset Value;Date', '', 'Open Ended Schemes(Equity Scheme - Flexi Cap Fund)', '', 'PPFAS Mutual Fund', '',
    '1;INF879O01019;-;Parag Parikh Flexi Cap Fund;Regular Plan;Growth;87.6;04-Dec-2026', '2;-;-;Parag Parikh Flexi Cap Fund;Direct Plan;Monthly IDCW Payout;96.3;04-Dec-2026', '3;-;-;Parag Parikh Flexi Cap Fund;Direct Plan;Growth;96.3;04-Dec-2026',
    '4;-;-;Parag Parikh Old Fund;Direct Plan;Growth;10;04-Jan-2020', 'x;bad', '5;-;-;Parag Parikh Liquid Fund;Direct Plan;Growth;N.A.;04-Dec-2026', 'HDFC Mutual Fund', '6;-;-;HDFC Flexi Cap Fund;Direct Plan;Growth Option;5;03-Dec-2026'].join('\r\n')
  const fs = L.parseFunds(txt), top = (q) => { const g = L.searchFunds(fs, q)[0]; return g && [g.name.split(' ')[0], g.plans[0].code] }
  assert.deepEqual(fs.map((g) => [g.name, g.house, g.cat, g.plans.length]), [['Parag Parikh Flexi Cap Fund', 'PPFAS Mutual Fund', 'Flexi Cap Fund', 3], ['HDFC Flexi Cap Fund', 'HDFC Mutual Fund', 'Flexi Cap Fund', 1]], 'closed and unpriced plans out')
  assert.deepEqual(top('parag flexi'), ['Parag', '3'], 'direct growth first'); assert.deepEqual(top('parag regular'), ['Parag', '1']); assert.deepEqual(top('ppfas mutual fund'), ['Parag', '3'], 'by fund house')
  assert.equal(top('zzz'), undefined); assert.equal(L.searchFunds(fs, 'flexi cap').length, 2); assert.equal(L.planText(fs[1].plans[0]), 'Direct · Growth')
  const navs = L.fundNavs([{ date: '04-12-2026', nav: '121' }, { date: '04-12-2025', nav: '110' }, { date: '04-12-2024', nav: '100' }, { date: '03-12-2023', nav: '0' }])
  assert.deepEqual(navs.map((x) => x.d), ['2024-12-04', '2025-12-04', '2026-12-04']); assert.equal(L.fundBars(navs, '1Y').length, 2); assert.equal(L.fundBars(navs, 'Max').length, 3)
  const rt = Object.fromEntries(L.fundReturns(navs)); assert.ok(Math.abs(rt['1 year'] - 10) < 1e-9); assert.equal(rt['3 years, a year'], null)
  assert.ok(Math.abs(Object.fromEntries(L.fundReturns(L.fundNavs([{ date: '29-02-2028', nav: '133.1' }, { date: '28-02-2025', nav: '100' }])))['3 years, a year'] - 10) < 1e-9, 'leap day, per year')
  const go = (q) => L.findPlaces(L.PLACES, q)[0]?.id
  assert.deepEqual(['tax', 'ltcg', 'net wor', 'theme', 'backup', 'add goal', 'xirr', 'a', 'reliance'].map(go), ['tax', 'tax', 'networth', 'appearance', 'data', 'addgoal', 'returns', undefined, undefined])
  assert.equal(new Set(L.PLACES.map((p) => p.id)).size, L.PLACES.length)
  const app = readFileSync(new URL('./assets/app.js', import.meta.url), 'utf8') + readFileSync(new URL('./assets/reports.js', import.meta.url), 'utf8') + readFileSync(new URL('./assets/projection.js', import.meta.url), 'utf8') + ['games.js', 'life.js', 'money.js', 'settings.js'].map((f) => readFileSync(new URL(`./assets/${f}`, import.meta.url), 'utf8')).join('')
  for (const p of L.PLACES) {
    if (p.then) assert.ok(app.includes(p.then[0] === '#' ? `id="${p.then.slice(1)}"` : p.then.slice(1, -1).replace(/^data-h="hide:.*/, 'data-h="hide:')), `search: nothing matches ${p.then}`)
    assert.ok(app.includes(`  ${p.icon}: svg(`), `search: no icon ${p.icon}`)
  }
}
{ // statements: monthly, one-time, skipped and buys; a typed balance isn't money put in; loans and other keys out
  const as = [{ id: 'p', kind: 'ppf', name: 'PPF, main', value: 1000, d: '2026-02-01', adds: [{ d: '2026-01-05', amt: 50, sip: true }, { d: '2026-03-05', amt: 100, sip: true }, { d: '2026-04-05', amt: 0, sip: true }, { d: '2026-03-20', amt: 30, sip: false }] },
    { id: 'l', kind: 'loan', name: 'Loan', value: 5, d: '2026-01-01' }]
  const hs = [{ sym: 'TCS', pf: 'main', qty: 3, lots: [{ d: '2026-05-01', q: 2, p: 10 }, { d: '2026-05-02', q: 1, p: 0, bonus: true }] }, { sym: 'X', qty: 1, avg: 5 }]
  const r = L.moneyIn(as, hs, null)
  assert.deepEqual(r.map((x) => x.kind), ['buy', 'skipped', 'once', 'monthly', 'balance', 'monthly']); assert.equal(r.at(-1).inBalance, true)
  assert.deepEqual(L.moneyTotals(r), { total: 200, monthly: 150, once: 50 })
  assert.deepEqual(L.moneyIn(as, hs, new Set(['pf:main'])).map((x) => x.kind), ['buy'])
  assert.equal(L.moneyCsv(r).split('\n')[3], '2026-03-20,"PPF, main",One-time,30')
}
{ // goal pace, weekly spending, a SIP increase, and their saved settings
  assert.deepEqual(L.goalPace(60000, 100000, '2027-03-17', '2026-12-07'), { days: 100, perDay: 400, pct: 60 })
  assert.equal(L.goalPace(100000, 100000, '2027-03-17', '2026-12-07'), null); assert.equal(L.goalPace(0, 1, '2026-12-07', '2026-12-07'), null)
  const d = (n) => new Date(Date.parse('2026-12-07') + n * 864e5).toISOString().slice(0, 10) // a Monday
  const sp = [...Array.from({ length: 14 }, (_, i) => ({ d: d(-1 - i), amt: 500 })), ...[0, 1, 2].map((i) => ({ d: d(i), amt: 100 }))]
  assert.deepEqual(L.spendWeek(sp, d(6)), { total: 300, days: 3, diff: -1200 }, 'only the logged days are compared')
  assert.equal(L.spendWeek(sp, d(1)).diff, null); assert.equal(L.spendWeek(sp.slice(8), d(6)).diff, null)
  assert.equal(L.sipSooner([{ value: 0, rate: 0, sip: 1000 }], 110000, 0), 10, '110 months -> 100 months')
  assert.equal(L.sipSooner([{ value: 0, rate: 0, sip: 0, other: 1000 }], 110000, 0), null); assert.equal(L.sipSooner([{ value: 2e5, rate: 0, sip: 1 }], 110000, 0), null)
  assert.equal(L.sipSooner([{ value: 0, rate: 0, sip: 1 }], 1e9, 6), null, 'never reached')
  const p = L.cleanPortfolio({ plan: { goals: [{ name: 'House', amount: 1e6, on: '2032-06-30' }] }, daily: { on: true, at: '23:59' }, payday: { day: 1, amt: 15000, goal: 'House' },
    spends: [{ d: '2026-12-02', amt: 5 }, { d: '2026-12-01', amt: 1 }, { d: '2026-12-01', amt: 2 }, { d: 'x', amt: 1 }, { d: '2026-12-03', amt: -1 }] })
  assert.deepEqual([p.daily, p.payday, p.spends], [{ on: true, at: '23:30' }, { day: 1, amt: 15000, goal: 'House' }, [{ d: '2026-12-01', amt: 2 }, { d: '2026-12-02', amt: 5 }]])
  assert.equal(L.cleanPortfolio({ payday: { day: 1, amt: 5, goal: 'Gone' } }).payday.goal, null); assert.equal(L.cleanPortfolio({ payday: { day: 40, amt: 5 } }).payday, null)
}
// tax filing: grandfathering, bonus at zero cost, equity only, Schedule 112A
assert.equal(L.taxCost({ d: '2017-06-01', p: 100 }, 300, true, 250), 250, 'pre-2018 long term: the 31 Jan 2018 value when higher')
assert.equal(L.taxCost({ d: '2017-06-01', p: 100 }, 200, true, 250), 200, 'FMV capped at the sale price (no loss made up)')
assert.equal(L.taxCost({ d: '2017-06-01', p: 300 }, 400, true, 250), 300, 'actual cost when higher')
assert.equal(L.taxCost({ d: '2018-02-01', p: 100 }, 400, true, 250), 100, 'bought on 1 Feb 2018: no grandfathering')
assert.equal(L.taxCost({ d: '2017-06-01', p: 100 }, 400, true, null), 100, 'no FMV known: actual cost')
assert.deepEqual(['TCS|Tata Consultancy', 'MF1|HDFC Liquid Fund', 'GOLDBEES|Nippon Gold ETF'].map((x) => { const [sym, name] = x.split('|'); return L.equityTaxed({ sym, name }) }), [true, false, false])
const gfH = L.withLots({ sym: 'TCS', name: 'Tata Consultancy', isin: 'INE467B01029', pf: 'main' }, [{ d: '2017-05-02', q: 10, p: 1200 }, { d: '2025-09-01', q: 10, p: 0, bonus: true }])
const gfS = L.sellHolding(gfH, 15, 3000, '2025-11-10').sale
assert.deepEqual(gfS.buys.map((b) => [b.q, b.p, !!b.bonus]), [[10, 1200, false], [5, 0, true]], 'FIFO: the 2017 lot first, then bonus shares')
const gfR = L.realised([gfS], 2025, { TCS: 2700 })
assert.deepEqual(gfR.map((r) => [r.long, r.cost, r.gain, r.grandfathered]), [[true, 2700, 3000, true], [false, 0, 15000, false]], 'grandfathered 2017 lot; bonus shares short term at zero cost')
assert.equal(L.realised([gfS], 2025, {})[0].needsFmv, true, 'flags a pre-2018 lot with no 31 Jan 2018 value')
const sch = L.schedule112A(gfR, 2025)
const ltLine = sch.csv.split('\n').find((l) => l.startsWith('On or before'))
assert.equal(ltLine, 'On or before 31st January 2018,INE467B01029,Tata Consultancy,10,3000.00,30000.00,27000.00,12000.00,27000.00,2700.00,27000.00,0.00,27000.00,3000.00,2025-11-10,2017-05-02')
assert.ok(/SECTION 111A[\s\S]*\n15000\.00,0\.00,15000\.00\n/.test(sch.csv), '111A totals: the bonus shares sold'); assert.deepEqual([sch.rows, sch.missingIsin, sch.needsFmv], [1, 0, 0])
const debtS = L.sellHolding({ sym: 'MF9', name: 'XYZ Liquid Fund', kind: 'mf', qty: 10, avg: 10, date: '2024-01-01', pf: 'main' }, 10, 12, '2025-08-01').sale
assert.equal(L.schedule112A(L.realised([debtS], 2025), 2025).rows, 0, 'debt funds stay out of 112A')
assert.deepEqual(L.cleanPortfolio({ fmv: { TCS: 2700, 'bad sym!': 5, INFY: -1 } }).fmv, { TCS: 2700 })
// watchlists: named lists, a stock in several, old files land in the main one
const wl = L.cleanPortfolio({ watchlists: [{ id: 'main', name: 'Core' }, { id: 'it', name: 'IT' }, { id: 'it', name: 'dup' }, { id: 'BAD!', name: 'x' }],
  watch: [{ sym: 'TCS', lists: ['main', 'it', 'it', 'gone'] }, { sym: 'INFY' }, { sym: 'WIPRO', lists: ['gone'] }] })
assert.deepEqual(wl.watchlists, [{ id: 'main', name: 'Core' }, { id: 'it', name: 'IT' }])
assert.deepEqual(wl.watch.map((w) => [w.sym, w.lists]), [['TCS', ['main', 'it']], ['INFY', ['main']], ['WIPRO', ['main']]])
assert.deepEqual(L.inWatchlist(wl.watch, 'it').map((w) => w.sym), ['TCS']); assert.equal(L.inWatchlist(wl.watch, 'all').length, 3)
// privacy: the screen's list of hosts the app fetches is exactly Http.java's allowlist
const javaHosts = readFileSync(new URL('./src/com/stoklore/app/Http.java', import.meta.url), 'utf8').match(/HOSTS = Arrays\.asList\(([\s\S]*?)\);/)[1].match(/"([^"]+)"/g).map((x) => x.slice(1, -1)).sort()
assert.deepEqual(L.NETWORK.filter((n) => n[4] === 'fetch').map((n) => n[0]).sort(), javaHosts, 'What leaves this phone = the Java allowlist')
const ist = (d, hh) => Date.parse(`${d}T${hh}:00:00+05:30`)
assert.deepEqual(L.netByHost([{ t: ist('2026-12-03', '10'), host: 'api.mfapi.in', status: 200, src: 'background' }, { t: ist('2026-12-03', '11'), host: 'api.mfapi.in', status: 0, src: 'app' },
  { t: ist('2026-12-03', '12'), host: 'evil.example', status: -1, src: 'app' }, { t: ist('2026-12-02', '23'), host: 'api.mfapi.in', status: 200, src: 'app' }], '2026-12-03'),
  [{ host: 'api.mfapi.in', n: 2, failed: 1, refused: 0, background: 1, known: true }, { host: 'evil.example', n: 1, failed: 0, refused: 1, background: 0, known: false }])
// projection engine - each expectation worked out by hand
const P = (plan, start) => L.projectPlan({ years: 3, inflation: 6, mode: 'fixed', flow: 'none', ...plan }, { classes: {}, classMonthly: {}, fixed: [], loans: [], ...start })
const near = (a, b, msg, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`)
near(P({}, { classes: { equity: 100 } }).years[0].p50, 111, 'equity 11% a year')
near(P({}, { classes: { equity: 100 } }).years[2].p50, 100 * 1.11 ** 3, 'compounds')
near(P({ flow: 'sip', sip: 1000 }, {}).years[0].p50, 12000 * 1.055, 'a year of SIP earns about half the year')
near(P({ flow: 'sip', sip: 1000, stepUp: 10 }, {}).years[1].invested, 12000 + 13200, 'step-up raises the second year by 10%')
near(P({ flow: 'none', sip: 1000 }, { classMonthly: { equity: 500 }, fixed: [{ value: 0, rate: 7, monthly: 100 }] }).years[0].p50, 0, 'no new money means none at all')
near(P({ flow: 'sip' }, { fixed: [{ value: 1000, rate: 7.1, monthly: 100 }] }).years[0].p50, 1000 * 1.071 + 1200 * 1.0355, 'PPF: balance + contributions at its own rate')
near(P({ flow: 'sip' }, { classMonthly: { equity: 100 } }).years[0].p50, 1200 * 1.055, 'an NPS-style item contributes into its class')
const cf = P({ flow: 'cashflow', income: 100, expenses: 60, investShare: 75, incomeGrowth: 10, expenseGrowth: 0 }, {})
near(cf.years[0].invested, 480, 'cash flow: (100 - 60) x 12'); near(cf.years[1].invested, 480 + (110 - 60) * 12, 'income grows 10%, surplus follows (no double inflation)')
near(cf.years[0].p50, 360 * 1.055 + 120 * 1.035, 'surplus split 75% equity / 25% debt')
// loans: the month a loan clears; EMIs not paid from savings; a freed EMI invested
assert.deepEqual(L.loanAfter(1000, 0, 100, 12), { balance: 0, cleared: 10 })
const ln = P({ freedEmi: true, flow: 'sip', years: 3 }, { loans: [{ name: 'Car', value: 1000, rate: 0, emi: 100 }] })
assert.deepEqual(ln.loansCleared, [{ name: 'Car', year: 1, month: 10 }]); near(ln.years[0].owed, 0, 'cleared in year 1')
near(ln.years[1].invested, 1200, 'year 2: its EMI goes into equity'); near(P({ freedEmi: false, flow: 'sip', years: 3 }, { loans: [{ value: 1000, rate: 0, emi: 100 }] }).years[1].invested, 0, '... only when asked')
near(P({}, { classes: { equity: 1000 }, loans: [{ value: 500, rate: 0, emi: 0 }] }).years[0].p50, 1110 - 500, 'a loan subtracts')
// crash replay: real 2008 / 2009 Nifty years, then the expectation
const cr = P({ mode: 'crash', crash: 'gfc2008', crashYear: 1 }, { classes: { equity: 100 } })
near(cr.path[0], 48.2, '2008: -51.8%'); near(cr.path[1], 48.2 * 1.758, '2009: +75.8%'); near(cr.path[2], 48.2 * 1.758 * 1.11, 'then 11%')
near(P({ mode: 'crash', crash: 'gfc2008', crashYear: 2 }, { classes: { equity: 100 } }).path[1], 111 * 0.482, 'crash in year 2')
// bands: seeded (same every time), ordered, median near the expectation over many paths
const b1 = P({ mode: 'bands', years: 10 }, { classes: { equity: 100 } }), b2 = P({ mode: 'bands', years: 10 }, { classes: { equity: 100 } })
assert.equal(b1.years[9].p50, b2.years[9].p50, 'seeded'); assert.ok(b1.years[9].p10 < b1.years[9].p50 && b1.years[9].p50 < b1.years[9].p90)
const meanTen = 100 * 1.11 ** 10, med = meanTen * Math.exp(-0.5 * 0.18 ** 2 * 10) // lognormal median = mean x e^(-sigma^2 t / 2)
assert.ok(Math.abs(b1.years[9].p50 / med - 1) < 0.05, `median ${b1.years[9].p50} vs theory ${med}`)
// goals: spent from spendable money; chance judged before spending; property never sold
const gl = P({ years: 3, goals: [{ name: 'House', amount: 50, year: 2, spend: true }] }, { classes: { equity: 100, realestate: 1000 } })
near(gl.years[1].p50, 1000 * 1.06 ** 2 + 111 * 1.11 - 50 * 1.06 ** 2, 'goal amount (inflated) taken from equity, not property')
assert.equal(gl.goals[0].chance, 1); assert.equal(P({ goals: [{ name: 'Big', amount: 1e6, year: 2, spend: true }] }, { classes: { equity: 100 } }).goals[0].chance, 0)
assert.equal(P({ goals: [{ name: 'Late', amount: 1, year: 9, spend: true }] }, {}).goals[0].chance, null, 'beyond the horizon')
// target and the SIP that reaches it
const tg = P({ years: 10, target: { amount: 100, year: 10 } }, { classes: { equity: 100 } })
assert.equal(tg.target.chance, 1); near(tg.target.need, 100 * 1.06 ** 10, 'target in future rupees')
const pplan = { years: 15, inflation: 6, stepUp: 10, returns: {} }, st = { classes: { equity: 1e5 }, classMonthly: {}, fixed: [], loans: [] }
const need = L.sipFor(pplan, st, 1e7, 15)
near(L.projectPlan({ ...pplan, mode: 'fixed', flow: 'sip', sip: need }, st, 1).years[14].p50, 1e7 * 1.06 ** 15, 'sipFor reaches the target', 1)
// financial independence on spendable money only (a house doesn't pay expenses)
assert.equal(P({ years: 5, fi: { monthly: 1, multiple: 25 } }, { classes: { realestate: 1e6 } }).fiYear, null)
assert.equal(P({ years: 5, fi: { monthly: 1, multiple: 25 } }, { classes: { debt: 400 } }).fiYear, 1, '400 x 1.07 >= 25 x 12 x 1.06')
// retirement: draws stop contributions and empty the pot (0% returns, 1,000 a month, no inflation -> 10,000 lasts ~10 months)
const rt = L.projectPlan({ years: 5, inflation: 0, mode: 'fixed', flow: 'sip', sip: 1000, retire: { year: 1, monthly: 1000 }, returns: { equity: [0, 0], debt: [0, 0], cash: [0, 0] } }, { classes: { equity: 10000 }, classMonthly: {}, fixed: [], loans: [] })
near(rt.years[0].invested, 12000, 'contributions until retiring'); near(rt.years[1].invested, 12000, '... none after')
near(rt.years[1].p50, 22000 - 12000, 'a year of draws'); assert.equal(rt.retirement.emptyYear, 3); assert.equal(rt.retirement.lasts, 0)
// start: holdings by class, rate items apart, NPS-style monthly into its class, loans with EMI
const ps = L.projectionStart([{ sym: 'TCS', value: 100 }, { sym: 'GOLDBEES', value: 50 }, { sym: 'X', value: null }],
  [{ kind: 'ppf', value: 1000, d: '2026-12-03', rate: 7.1, sip: { amt: 100, day: 5, from: '2026-12' } }, { kind: 'nps', value: 500, d: '2026-12-03', sip: { amt: 50, day: 1, from: '2026-12' } },
   { kind: 'loan', name: 'Car', value: 300, d: '2026-12-03', rate: 9, emi: 20 }], '2026-12-03', null)
assert.deepEqual([ps.fixed[0].cap, ps.fixed[0].locked], [150000, true], 'PPF: 1.5 lakh a year, retirement money')
assert.deepEqual([ps.classes.equity, ps.classes.gold, ps.classMonthly, ps.fixed.map((f) => [f.value, f.rate, f.monthly]), ps.loans], [600, 50, { equity: 50 }, [[1000, 7.1, 100]], [{ name: 'Car', value: 300, rate: 9, emi: 20 }]])
const NOW_Y = new Date(Date.now() + 19800e3).getUTCFullYear()
const cpl2 = L.cleanPlan({ years: 99, mode: 'weird', returns: { equity: [12, 20], gold: 'x' }, goals: [{ name: ' House ', amount: 5e6, year: 7 }, { name: '', amount: 1 }], retire: { year: 25, monthly: 50000 } })
assert.deepEqual([cpl2.years, cpl2.mode, cpl2.returns.equity, cpl2.returns.gold, cpl2.goals, cpl2.retire, cpl2.fi], [20, 'bands', [12, 20], [8, 15], [{ name: 'House', amount: 5e6, on: `${NOW_Y + 7}-12-31`, by: NOW_Y + 7, year: 7, spend: true, from: [] }], { on: `${NOW_Y + 25}-12-31`, by: NOW_Y + 25, year: 25, monthly: 50000 }, null])
{ // calendar years: a goal keeps its year as time passes; earmarks kept, junk dropped
  const g = L.cleanPlan({ goals: [{ name: 'Car', amount: 1, by: NOW_Y + 3, year: 9, from: ['n1', 'pf:main', 'n1', 7] }], target: { amount: 9, by: NOW_Y - 1 } })
  assert.deepEqual([g.goals[0].by, g.goals[0].year, g.goals[0].from], [NOW_Y + 3, 3, ['n1', 'pf:main']])
  assert.deepEqual([g.target.by, g.target.year], [NOW_Y - 1, 1]) // passed: the engine sees next year
  // a real date (a soft deadline): kept as given, the engine's whole years rounded from it
  const d = L.cleanPlan({ goals: [{ name: 'Trip', amount: 1, on: `${NOW_Y + 2}-03-15` }, { name: 'Bad', amount: 1, on: '2026-02-31x', by: NOW_Y + 4 }] })
  assert.deepEqual([d.goals[0].on, d.goals[0].by], [`${NOW_Y + 2}-03-15`, NOW_Y + 2]); assert.ok(d.goals[0].year >= 1 && d.goals[0].year <= 2)
  assert.equal(d.goals[1].on, `${NOW_Y + 4}-12-31`) // a broken date falls back to its year
}
assert.equal(L.cleanPortfolio({ assets: [{ kind: 'loan', value: 100, rate: 9, emi: 20 }, { kind: 'fd', value: 1, emi: 5 }] }).assets.map((a) => a.emi).join(), '20,', 'only loans keep an EMI')
// PPF cap: above 1.5 lakh a year the money goes to debt; locked money is never spent on goals, but retirement uses it
const cap = P({ flow: 'sip', years: 1 }, { fixed: [{ value: 0, rate: 0, monthly: 15000, cap: 150000, locked: true }] })
near(cap.years[0].invested, 180000, 'everything still invested'); near(cap.years[0].p50, 150000 + 30000 * 1.035, '1.5 lakh in PPF, the rest in debt')
const lk = P({ years: 2, goals: [{ name: 'Car', amount: 100, year: 1, spend: true }], returns: { equity: [0, 0] } }, { classes: { equity: 50 }, fixed: [{ value: 1000, rate: 0, locked: true }] })
assert.equal(lk.goals[0].chance, 0, 'PPF / EPF do not pay for a car'); near(lk.years[0].p50, 1000, 'the car took only the 50 of equity')
const rl = L.projectPlan({ years: 3, inflation: 0, mode: 'fixed', retire: { year: 1, monthly: 10 }, returns: {} }, { classes: {}, classMonthly: {}, fixed: [{ value: 1000, rate: 0, locked: true }], loans: [] })
near(rl.years[1].p50, 1000 - 120, 'retirement draws from EPF / PPF')
// the public privacy policy names every service the app contacts (GitHub only serves the sideloaded build's updates)
const policy = readFileSync(new URL('./PRIVACY.md', import.meta.url), 'utf8')
for (const [host] of L.NETWORK.filter((n) => !/github\.com$/.test(n[0]))) assert.ok(policy.includes(host.replace(/^www\./, '')) || policy.includes(host), `PRIVACY.md misses ${host}`)
// iOS: the Swift allowlist is Android's minus GitHub (the App Store build has no update check)
const swiftHosts = readFileSync(new URL('../ios/Stoklore/Http.swift', import.meta.url), 'utf8').match(/static let hosts: Set<String> = \[([\s\S]*?)\]/)[1].match(/"([^"]+)"/g).map((x) => x.slice(1, -1)).sort()
assert.deepEqual(swiftHosts, javaHosts.filter((h) => !/github\.com$/.test(h)), 'iOS Http.swift hosts = Android Http.java hosts minus GitHub')
console.log('mobile/check.mjs: all passed')

{ // layout guard: an element with side margins (.panel, .chartbox, .tscroll) plus full width (.li, width:100%) is wider
  // than the screen and shifts every page sideways. Scans every template in the app's own files.
  const MARGINED = ['panel', 'chartbox', 'tscroll'], FULL = ['li', 'hin', 'in']
  const bad = []
  for (const f of ['app.js', 'reports.js', 'projection.js', 'games.js', 'life.js', 'money.js', 'settings.js', 'watchlists.js', 'index.html']) {
    const src = readFileSync(new URL(`./assets/${f}`, import.meta.url), 'utf8')
    for (const m of src.matchAll(/<[a-z]+\b[^<>]*\bclass="([^"$]*)"[^<>]*>/g)) {
      const cls = m[1].split(/\s+/), style = (m[0].match(/style="([^"]*)"/) || [])[1] || ''
      if (cls.some((c) => MARGINED.includes(c)) && (cls.some((c) => FULL.includes(c)) || /(^|;)\s*width:\s*100%/.test(style)))
        bad.push(`${f}: ${m[0].slice(0, 90)}`)
    }
  }
  assert.deepEqual(bad, [], 'margined element at full width overflows the screen')
  const css = readFileSync(new URL('./assets/index.html', import.meta.url), 'utf8')
  assert.match(css, /html, body, #view \{ overflow-x: hidden; overflow-x: clip;/, 'the page-wide sideways-scroll guard is in place')
}
console.log('layout guard: passed')
