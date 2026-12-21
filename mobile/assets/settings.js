// Settings: a short hub (#/settings) and a page per topic (#/settings/<page>). Loaded before app.js, functions only. Taps are
// the app's own data-act / data-h / data-p / data-push ones.

let selTok = 'up'
const st = { at: '', slot: 'body' }
const SET_PAGES = { appearance: 'Theme', colours: 'Custom colours', fonts: 'Fonts & text size', chart: 'Charts & refresh', feed: 'Feed', notify: 'Notifications', privacy: 'Privacy', widgets: 'Widgets', data: 'Data & backup', about: 'About' }
const SET_WIDGETS = [['Holdings', 'Value, today and P&L'], ['Today', 'A small 1×1: today\'s % and ₹'], ['Movers', 'Your five holdings that moved most'], ['Watchlist', 'Five watched stocks'], ['Indices', 'NIFTY 50, SENSEX, BANK NIFTY, INDIA VIX'], ['Sectors', 'Today\'s best three and worst two'], ['Portfolios', 'Each one\'s value and today\'s %'],
  ['Recent alerts', 'The last ones sent'], ['Goal', 'Your nearest goal, and what to save today'], ['Quick spend', 'Tap +50, +100 or +500 to add to today\'s spending'], ['Savings checklist', 'Tick this month\'s savings as they go in']]

function settingsScreen(arg = '') {
  st.at = arg in SET_PAGES ? arg : ''
  hd.del = null
  setTop(st.at ? { title: SET_PAGES[st.at], small: 'Settings', back: true } : { title: 'Settings', small: `Stoklore ${esc(appVersion())}` })
  renderSettings(); endIntro()
  if (st.at === 'fonts') { for (const [f] of FONTS) loadFont(f); for (const f of customFonts()) loadFont(f) } // each font shows in its own face
}
function renderSettings() {
  if (current.name !== 'settings') return
  const top = window.scrollY, was = {}, focus = document.activeElement?.dataset?.sw
  for (const el of view.querySelectorAll('[data-sw]')) was[el.dataset.sw] = el.getAttribute('aria-checked')
  view.innerHTML = `<div class="set">${({ '': setHub, appearance: setTheme, colours: setColours, fonts: setFonts, chart: setChart, feed: setFeed, notify: setNotify, privacy: setPrivacy, widgets: setWidgets, data: setData, about: setAbout })[st.at]()}</div>`
  // a switch that just changed starts from where it was, so it slides though the page was redrawn
  for (const el of view.querySelectorAll('[data-sw]')) {
    const now = el.getAttribute('aria-checked'), old = was[el.dataset.sw]
    if (old && old !== now) { el.setAttribute('aria-checked', old); void el.offsetWidth; el.setAttribute('aria-checked', now) }
    if (focus === el.dataset.sw) el.focus({ preventScroll: true })
  }
  window.scrollTo(0, top)
}

// ---- pieces ----
const setSec = (title, rows, note = '') => `${title ? `<h2 class="set-h">${title}</h2>` : ''}<div class="panel">${rows}</div>${note ? `<p class="note set-n">${note}</p>` : ''}`
const setText = (title, sub) => `<div class="grow"><div class="t1">${title}</div>${sub ? `<div class="t2">${sub}</div>` : ''}</div>`
/** A row that opens something. value: what it's set to now; warn: worth a look. */
const setRow = (attr, title, sub = '', { value = '', warn = false, icon = '', danger = false } = {}) => `<button class="li set-r${danger ? ' danger' : ''}" ${attr}>${icon ? `<span class="set-i" aria-hidden="true">${icon}</span>` : ''}${setText(title, sub)}${value ? `<span class="set-v${warn ? ' warn' : ''}">${value}</span>` : ''}${danger ? '' : '<span class="chev" aria-hidden="true">›</span>'}</button>`
/** A switch; the whole row is the target. */
const setSwitch = (attr, title, sub, on) => `<button class="li set-r" role="switch" aria-checked="${!!on}" data-sw="${title}" ${attr}>${setText(title, sub)}<span class="set-sw" aria-hidden="true"></span></button>`
const setTime = (id, label, at) => `<label class="li set-r">${setText(label)}<input class="in set-t" type="time" id="${id}" max="23:30" value="${at}"></label>`
const setSeg = (label, seg, sub = '') => `<div class="li set-r set-stack">${setText(label, sub)}${seg}</div>`
const notifyOn = () => window.Native ? Native.notifyState() === 'on' : false
const lockNow = () => { try { return window.Native?.lockState?.() || 'unavailable' } catch { return 'unavailable' } }
const themePv = (t) => `<div class="pv" style="background:${t.colors.background}"><i style="background:${t.colors.card};width:80%"></i><i style="background:${t.colors.accent};width:45%"></i>
    <div class="sw"><i style="background:${t.colors.up}"></i><i style="background:${t.colors.down}"></i><i style="background:${t.colors.foreground}"></i></div></div>`

// ---- pages ----
function setHub() {
  const pf = portfolio(), on = notifyOn(), folder = window.Native?.pickBackupFolder ? backupFolder() : null, at = folder ? +Native.backupAt() : 0, lock = lockNow()
  const go = (page, icon, sub, o) => setRow(`data-push="settings/${page}"`, SET_PAGES[page].replace('&', '&amp;'), sub, { icon, ...o })
  return setSec('Look', go('appearance', I.palette, '', { value: esc(resolveTheme(themeId(), customTheme()).label) }) + go('fonts', I.type, '', { value: esc(fontLabel(fontPick('body'))) })
      + go('chart', I.markets, '', { value: `${chartType() === 'candle' ? 'Candles' : 'Line'} · ${chartRange()}` }) + go('feed', I.feed, '', { value: filterOn(fd.filter) ? esc(filterName(fd.filter)) : 'Everything' }))
    + setSec('Alerts', go('notify', I.bell, '', { value: on ? 'On' : 'Off', warn: !on }) + go('widgets', I.widgets, ''))
    + setSec('Your data', go('privacy', I.lock, '', { value: lock === 'on' ? 'Locked' : lock === 'off' ? 'No lock' : '' }) + go('data', I.save, '', folder === null ? {} : { value: folder ? (at ? `Backed up ${ago(at)}` : 'Backup on') : 'No backup', warn: !folder && !emptyPortfolio(pf) }))
    + (window.Native?.openLaptop ? setSec('Your laptop', setRow('data-act="laptop" data-v=""', 'Algos on your laptop', Native.laptop() ? '' : 'Watch, pause and stop them from here', { icon: I.trend, value: Native.laptop() ? 'Open' : 'Set up' })
      + (Native.laptop() ? setRow('data-act="laptop" data-v="change"', 'Change address', esc(Native.laptop())) : '')) : '')
    + setSec('', go('about', I.info, ''))
}
function setTheme() {
  const custom = customTheme(), cur = resolveTheme(themeId(), custom), list = [...THEMES, ...(custom ? [resolveTheme('custom', custom)] : [])]
  return `<div class="themes">${list.map((t) => `<button class="theme${t.id === cur.id ? ' on' : ''}" aria-pressed="${t.id === cur.id}" data-theme="${t.id}">${themePv(t)}<div class="nm">${esc(t.label)}</div></button>`).join('')}</div>
    ${setSec('', setRow('data-push="settings/colours"', 'Custom colours', cur.id === 'custom' ? 'Change your theme' : `Start from ${esc(cur.label)}`))}`
}
function setColours() {
  const custom = customTheme(), cur = resolveTheme(themeId(), custom)
  return `${setSec('Preview', `<div class="tiles" style="padding:8px">${[-4, -2, -0.5, 0, 0.5, 2, 4].map((p) => `<div class="tile" style="flex:1;min-width:0;${tileStyle(p)}"><p>${pctText(p, 1)}</p></div>`).join('')}</div>`)}
    ${setSec('Colours', THEME_TOKENS.map(([k, l]) => `<div class="tok${k === selTok ? ' on' : ''}" data-tok="${k}"><i class="cur" style="display:inline-block;background:${cur.colors[k]}"></i><span class="lbl">${l}</span>
      <input class="in hex" data-hex="${k}" aria-label="${l}, hex" value="${cur.colors[k]}" maxlength="7" autocomplete="off" spellcheck="false"><input type="color" data-color="${k}" aria-label="${l}" value="${cur.colors[k]}"></div>`).join(''))}
    <h2 class="set-h">Quick colours <span class="mute" id="toklbl">for ${esc(THEME_TOKENS.find(([k]) => k === selTok)?.[1])}</span></h2>
    <div class="swatches">${SWATCHES.map((c) => `<button data-swatch="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div>
    ${custom ? setSec('', setRow('data-act="custom-reset"', 'Delete custom theme', '', { danger: true })) : ''}`
}
function setFonts() {
  const zoom = +store.get('font.zoom', '100'), slot = st.slot, pick = fontPick(slot)
  return `<div class="panel fontprev"><div class="fph">NIFTY 50 · Reliance Industries</div><div>25,884.50 <span class="up">+65.25 (+0.25%)</span> · ₹1,412.30 <span class="down">−1.08%</span></div></div>
    ${setSec('', setSeg('Text size', `<div class="seg full">${[90, 100, 110, 120].map((z) => `<button data-act="font-zoom" data-v="${z}" class="${zoom === z ? 'on' : ''}" aria-pressed="${zoom === z}">${z}%</button>`).join('')}</div>`))}
    <h2 class="set-h">Font</h2><div class="btnrow"><div class="seg full">${[['body', 'Text & numbers'], ['head', 'Headings']].map(([k, l]) => `<button data-act="font-slot" data-v="${k}" class="${slot === k ? 'on' : ''}" aria-pressed="${slot === k}">${l}</button>`).join('')}</div></div>
    <div class="panel">${[...FONTS.map(([f]) => f), ...customFonts()].map((n) => `<button class="li set-r" data-font="${slot}:${esc(n)}" aria-pressed="${pick === n}"><div class="grow t1" style="font-family:${esc(fontStack(n))}">${esc(fontLabel(n))}</div>${pick === n ? '<span class="set-tick" aria-hidden="true">✓</span>' : ''}</button>`).join('')}</div>
    <h2 class="set-h">Any Google Font</h2><div class="set-add"><input class="in" id="fontname" aria-label="Font name" placeholder="e.g. Lexend" autocomplete="off" autocapitalize="words" spellcheck="false"><button class="btn" data-act="font-add" data-v="${slot}">Use it</button></div>
    <p class="note set-n">Type its name as on fonts.google.com. It downloads once.</p>
    ${customFonts().length ? setSec('', setRow('data-act="font-forget"', 'Forget my added fonts', '', { danger: true })) : ''}`
}
const setChart = () => setSec('Charts', setSeg('Type', typeSeg().replace('class="seg"', 'class="seg full"')) + setSeg('Range', `<div class="chips" id="ranges">${Object.keys(RANGES).map((r) => `<button data-range="${r}" class="${r === chartRange() ? 'on' : ''}">${r}</button>`).join('')}</div>`))
  + setSec('Refresh', setSeg('Reload every', `<div class="seg full">${REFRESH.map(([sec, l]) => `<button data-act="refresh-every" data-v="${sec}" class="${refreshEvery() === sec ? 'on' : ''}" aria-pressed="${refreshEvery() === sec}">${l}</button>`).join('')}</div>`) + setRow('data-act="clear-cache"', 'Reload all data now'), '15s, 30s and 1m run only while NSE is open.')
function setFeed() {
  return setSec('', setRow('data-act="feed-filter"', 'Filter', esc(filterLabel(fd.filter))) + (filterOn(fd.filter) ? setRow('data-act="feed-clear"', 'Clear filter') : '') + setRow('data-act="feed-unsee"', 'Show today\'s seen cards again'))
    + setSec('Templates', allTemplates().map((t) => `<div class="li set-r">${setText(`${t.builtin ? '' : '★ '}${esc(t.name)}`, esc(filterLabel(t.filter)))}${fd.filter && sameFilter(fd.filter, t.filter) ? '<span class="set-v on">in use</span>' : `<button class="pill set-p" data-act="tpl-use" data-v="${esc(t.id)}">use</button>`}${t.builtin ? '' : `<button class="pill set-p" data-act="tpl-del" data-v="${esc(t.id)}">remove</button>`}</div>`).join(''), '★ = yours. Save one from the filter on Feed.')
}
function setNotify() {
  const pf = portfolio(), { notify, daily, evening, payday, dayLimit } = pf, seg = `<div class="seg full set-wrap">${NOTIFY.map(([k, l]) => `<button data-h="notify:${k}" class="${notify === k ? 'on' : ''}" aria-pressed="${notify === k}">${l}</button>`).join('')}</div>`
  return `${notifyOn() ? '' : `<div class="panel set-ask"><div class="t1">Notifications are off</div><div class="t2">Android is blocking them, so nothing below can reach you.</div><button class="btn primary" data-h="perm">Allow notifications</button></div>`}
    ${setSec('Holdings', setSeg('Updates', seg, notify === 'off' ? 'Only your alerts' : `At 09:20${notify === 'hourly' ? ', every hour' : notify === '2h' ? ', every 2 hours' : ''} and 15:35 on trading days`) + setSwitch('data-h="filings"', 'Filings &amp; results', 'For stocks you hold or watch', pf.filings), 'Price alerts are under the bell on Wealth → Portfolio.')}
    ${setSec('Goals', setSwitch('data-p="daily"', 'Daily goal reminder', 'What to save today', daily.on) + (daily.on ? setTime('dailyat', 'Remind me at', daily.at) : '')
      + setRow('data-p="payday"', 'Payday reminder', payday ? `Day ${payday.day}: ${withMask('nw', () => inr(payday.amt))} to ${esc(payday.goal || 'savings')}` : 'Save before you spend', { value: payday ? '' : 'Off' })
      + setSwitch('data-lf="remind"', 'Money calendar', 'Before bills, renewals and EMIs', pf.calendar.remind))}
    <div id="set-spend">${setSec('Spending', setSwitch('data-p="evening"', 'Evening question', 'How much did you spend today?', evening.on) + (evening.on ? setTime('eveningat', 'Ask me at', evening.at) : '')
      + setRow('data-p="limit"', 'Daily limit', 'The Quick spend widget turns red past it', { value: dayLimit ? withMask('nw', () => inr(dayLimit)) : 'None' }) + setRow('data-p="tile"', 'Add the pull-down tile', 'Check a price from any app'))}</div>
    ${setSec('Check-ins', NUDGES.map(([k, l, d]) => setSwitch(`data-h="nudge:${k}"`, l, d, pf.nudges[k])).join(''), 'At most 1 a day and 3 a week.')}
    ${setSec('Not arriving?', setRow('data-h="now"', 'Send one now') + setRow('data-h="battery"', 'Run on time', 'Set Stoklore to Unrestricted in battery settings'), 'Android checks every 15 minutes at best, so an alert is not a stop-loss.')}`
}
function setPrivacy() {
  const lock = lockNow()
  return setSec('', lock === 'unavailable' ? `<div class="li set-r">${setText('App lock', 'Set a screen lock on the phone first')}</div>` : setSwitch(`data-act="lock" data-v="${lock === 'on' ? '0' : '1'}"`, 'App lock', 'Fingerprint, face or screen lock to open', lock === 'on'))
    + setSec('Hide amounts', setSwitch(`data-h="hide:pf"`, 'Hide portfolio amounts', 'Also in widgets and notifications', hidden()) + setSwitch(`data-h="hide:nw"`, 'Hide net worth amounts', 'Total, items and loans', withMask('nw', hidden)), 'Hidden amounts show as ₹ ••••. Percentages stay.')
    + setSec('Network', setRow('data-act="pv-leaves"', 'What leaves this phone', 'Every site, and what it\'s sent') + setRow('data-act="pv-log"', 'Network activity', 'Every request made today'), 'No account, no tracking. Your holdings stay on this phone.')
}
const setWidgets = () => `<p class="note set-n" style="padding-top:12px">Long-press an empty spot on your home screen → Widgets → Stoklore.</p>${setSec('', SET_WIDGETS.map(([t, d]) => `<div class="li set-r">${setText(t, d.replace('&', '&amp;'))}</div>`).join(''), 'They refresh about every 15 minutes in market hours.')}`
function setData() {
  const native = window.Native?.pickBackupFolder, f = native ? backupFolder() : '', at = f ? +Native.backupAt() : 0, seal = native && Native.setBackupPass && sealOn(), n = portfolio().holdings.length
  return setSec('Backup', (native ? setSwitch(`data-act="${f ? 'bk-off' : 'bk-pick'}"`, 'Auto-backup', f ? (at ? `Last backup ${ago(at)}` : 'Nothing written yet') : 'To a folder you pick, after every change', f) + (f ? setRow('data-act="bk-pick"', 'Folder', esc(f)) : '') : '')
      + (native && Native.setBackupPass ? setSwitch(`data-act="${seal ? 'bk-passoff' : 'bk-pass'}"`, 'Encrypt backups', hd.del === 'seal' ? '<span class="warn-t">Tap again to turn off</span>' : seal ? 'Locked with your passphrase' : 'Lock them with a passphrase', seal) + (seal ? setRow('data-act="bk-pass"', 'Change passphrase') : '') : '')
      + setRow('data-h="export"', 'Export backup', 'One file with everything') + setRow('data-h="restore"', 'Restore backup'), 'Auto-backups survive uninstalling the app.')
    + setSec('Import holdings', setRow('data-h="upload"', 'CSV or Excel file') + setRow('data-h="cas"', 'CAS PDF') + setRow('data-h="paste"', 'Paste rows') + setRow('data-r="broker"', 'Sync from Dhan'))
    + setSec('Delete', setRow('data-act="clear-recent"', 'Clear recent searches', '', { danger: true }) + (n ? setRow('data-h="clear"', hd.del === 'all' ? `Tap again: delete all ${n} holdings` : 'Delete all holdings', '', { danger: true }) : '')
      + (window.Native?.eraseAll ? setRow('data-act="pv-erase"', Date.now() - eraseArmed < 8000 ? 'Tap again: erase everything' : 'Erase everything on this phone', 'No undo. Files in your backup folder stay', { danger: true }) : ''))
}
function setAbout() {
  const ext = (path, title, sub) => setRow(`data-ext="${CREDIT.repo}${path}" data-pkg=""`, title, sub), play = playBuild()
  return `<div class="abt"><div class="logo"><img src="logo.svg" alt=""></div><h2>Stoklore</h2><div class="abt-v">${esc(appVersion())}</div><p>Markets and your money, in one place.</p></div>`
    + setSec('Updates', play ? `<div class="li set-r">${setText('Updates', `Updates come from ${storeLabel()}`)}</div>` : setRow('data-act="upd-check"', 'Check for updates') + setSwitch('data-act="upd-auto"', 'Check daily', 'Asks GitHub once a day', portfolio().updates) + ext('/releases', 'What\'s new', 'Every version\'s changes'))
    + setSec('Privacy', setRow('data-act="pv-leaves"', 'What leaves this phone', 'Every site, and what it\'s sent'), 'No account, no tracking. Your holdings stay on this phone.')
    + setSec('Open source', ext('', 'Source code', 'On GitHub') + ext('/issues/new?title=Feature%20request:%20', 'Request a feature') + ext('/issues', 'Report a problem'))
    + `<p class="note abt-src">Quotes and charts from Moneycontrol.<br>Sectors, movers and headlines from ET Markets.</p>`
}
