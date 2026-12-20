# Stoklore — Android app

Stoklore's public market screens on the phone. Everything reads public feeds (ET Markets, Moneycontrol)
straight from the phone — no login, no Stoklore backend, works anywhere there is internet.

**Screens** (bottom tabs; stock and index screens slide in on top, Android back goes back):

- **Feed** (the first tab) — today's market one full-screen card at a time, swipe up for the next:
  index cards, market breadth, top gainers/losers (alternating, ranked by move × market cap, at most 3
  per sector, at least 5 mid/small caps), stocks moving against their sector, sector cards, small vs
  large caps, and after every 5th card a **headline** from ET Markets' public RSS (Markets, Stocks,
  Earnings: title, summary, time, image; tap to read it in the browser). Stock cards show a 6M chart, distance from the 6M high, the up/down streak and volume vs
  usual, with **Chart & research**, **TradingView** and **Dhan**. After 40 cards a "You're caught up"
  summary; **Show more** goes on with themed pages (sector deep dive, mid and small caps, big and
  quiet, everything else) until every stock that moved has been shown. Cards that reached the screen
  are skipped for the rest of the day. **Filter** (funnel on the Feed's top bar): show only some of
  indices & breadth, gainers, losers, against the tide, sector cards, big and quiet, headlines; only
  large / mid / small caps; only moves of 2%+ / 5%+ / 10%+; only one or several sectors. A filtered
  feed rotates through the picked kinds and shows everything that matches (not skipping today's
  seen cards); it is remembered until cleared. **Filter templates**: 7 ready-made (Gainers only,
  Losers only, Big moves 5%+, Headlines, Against the tide, Large caps, Small-cap movers) plus your own —
  "Save these choices as a template" in the filter, one tap to apply from the filter or Settings → Feed. Picked in `lib.js` (`feedPools`, `feedPage`) from the ET
  sector feed alone — no randomness, no tracking; design in [FEED_PLAN.md](FEED_PLAN.md).
- **Wealth** (second tab, route `#/holdings`, `#/holdings/pf|nw|goals` for a view) — three views: **Portfolio**, **Net worth**
  and **Goals** (below). Portfolio is what you look at daily: the summary (a 🔔 button opens the alerts sheet; a re-import
  button after 35 days), movers, sectors, the holdings list, Reports and filings that need an action. The watchlist and
  filings live on **Markets**; notification settings (holdings updates, filings, check-ins) and importing / deleting
  holdings live in **Settings → Notifications / Data** (an import started there lands on Wealth for the review).
  Your holdings, kept on the phone only (no login; an optional broker sync uses your own token). Add them by
  hand (search, quantity, average buy price, optional buy date), **upload a CSV** from any broker
  (columns found by name: Zerodha's `Instrument / Qty. / Avg. cost`, Groww's `Stock Name / Quantity /
  Average buy price`, …), or **paste rows** (`TCS 10 3450`). Every row is matched to an NSE symbol
  through ET search and shown for review (✓ matched, ? best guess, ✕ pick) before anything is saved;
  ETFs ET doesn't list are accepted when Moneycontrol has prices for the symbol; ISIN-only rows ask you
  to pick once. Live value, today's change, P&L, invested, today's movers in ₹, allocation by sector,
  holding period with a long-term marker; add to or replace what's there.
  **Notifications** (open 09:20, every hour or every 2 hours at :15, close 15:35, trading days only;
  "Send one now" to try it) and **alerts** (v3.4): holdings value, holdings today %, a stock's price or
  a stock's today % that **is above / is below**, **crosses up / down / either way**, or **enters / leaves a
  zone**; plus **protect profit** (give back no more than ₹X from the high since the alert was set), down
  more than ₹X today, any holding down X% today. Crossing modes need a real crossing (seen on the other side
  first); each fires once and re-arms 0.5% (0.1 points for %) back past its line ("every time") or only once;
  the notification lists what moved since the last check. Opening Holdings also runs the check; a **test**
  button replays a ±15% swing with real notifications. Rules: `Portfolio.java` (`test/PortfolioCheck.java`,
  and `test/AlertSim.java` replays 10 days of dummy prices against an independent model).
  Runs in a 15-minute Android job (`PortfolioJob`) even with the app closed; Android can delay it when
  the phone is idle ("Run on time" opens battery settings). Quantities and prices never leave the
  phone. Plan and choices: [HOLDINGS_PLAN.md](HOLDINGS_PLAN.md).
  v2.3: **CAS PDF import** — the password-protected consolidated account statement (CDSL, NSDL, CAMS,
  KFintech) opened on the phone with pdf.js (`assets/vendor`, Apache-2.0); the password (usually your
  PAN) is used once and dropped, the file is never stored or sent; holdings are read wherever units ×
  price = value, then matched in the same review. **Mutual funds** (by ISIN through AMFI's daily file,
  or search) priced at NAV from mfapi.in; **ETFs** found by exchange symbol everywhere (add, review,
  Search). **Watchlist** (☆ on a stock's page) with price alerts. **Filings & events** — results, board
  meetings, dividends, splits… for stocks you hold or watch, listed on Holdings and notified by the job
  every 2 hours (07:00–23:00). **App lock** (Settings → Privacy: fingerprint / face / screen lock) and a
  **home-screen widget** (value, today, P&L); v3.5 adds more widgets (`Widgets.java`; a row tap opens what it shows):
  - **Today** (1×1).
  - **Movers** (top 5 holdings by today's move).
  - **Watchlist** (5 watched stocks). While it is placed, the job prices every watched stock.
  - **Indices** and **Sectors**. While one is placed, the job fetches them in market hours (`marketWidgets`).
  - **Portfolios** (per-portfolio totals, `pfTotals`).
  - **Recent alerts**.
  - **Goal**: the nearest goal still ahead, "House 62%" and "₹400 to save today" (hidden by either hide switch).
  - **Quick spend**: today's spending against the daily limit (`dayLimit`); `+50` `+100` `+500` `Other` `Undo`.
  - **Savings checklist**: this month's contributions; ☐ confirms one, as the in-app prompt does, with the streak and Undo.

  **Entries made outside the app** (`Taps.java`: those two widgets, the pull-down tile, the evening question) never write
  `portfolio.json`, which the page may save at any moment. Each is its own file in `files/taps/`; the page applies them
  (`applyTaps` in `lib.js`) at start, when told (`window.onTaps`) and on every save, then deletes them. `tapSeen` is the last
  one applied, so none counts twice. Until then `Taps.read` lays them over the file for widgets and the job. Undo is an
  opposite entry.

  **Hide amounts** has two switches: `hide` (portfolio, plus widgets and notifications) and `hideNw` (the net worth view,
  rendered under `withMask('nw', …)`). Each switches to percentages
  only: rupee figures become ₹ •••• (`Portfolio.mask` / `maskMsg`).
  v2.4–2.9: **multiple portfolios** (yours, family's, a strategy's: a switcher on Holdings with an
  **All** view, add / rename / delete under "+ / manage", imports and additions go into the chosen one,
  the same stock in two portfolios stays two holdings, a portfolio alert can watch one portfolio);
  files are read natively and can be **opened with / shared to Stoklore** (CSV, CAS PDF, backup);
  **JSON** in the paste box; broker exports like Dhan's (`Avg. Buy Rate`, totals lines after the
  table, `Name (SYMBOL)`, ETFs matched to their fund by name) — fixtures in `test/fixtures`; a
  "No holdings found" panel shows what the file contained; a crash is recorded and shown on the next
  launch, which runs in safe mode (no background job).
  v3.5: **Net worth**: live holdings plus manual items, minus loans. The items cover bank, FD, EPF, PPF, NPS, gold,
  property, cash, other, loans and cards, kept in `portfolio.json` `assets`.
  - FD, EPF and PPF compound yearly by their rate from their date; FDs stop at maturity.
  - Gold is pegged to the gold ETF's close at entry (`ref`).
  - The view gives an asset-class split, and mutual funds are classed by name (`holdingClass`). It includes the liquid total, and
    "update?" marks a stale balance after 120 days (`netWorth`, `assetValue` in `lib.js`).
  - **Things you own** (kind `thing`, class `things`: phones, cars, furniture…) count at an estimated resale value. It loses
    `dep`% a year (default by type, `THING_TYPES`) from the last known `value` / `d`, and stops at the lower of a tenth of
    `cost` and that value. A resale price resets `value` and `d`. They are in net worth, but not in goals, the target, FI,
    milestones or the projection; they have no contributions, statement or "update?".
  - A **Portfolio | Net worth | Goals** switch at the top of Wealth (`holdings.view`), and the first Reports tab.
  - Monthly contributions (`sip: { amt, day, from }`) and one-time ones (`adds`). Each amount after the balance date
    compounds from its own day, and gold keeps its own reference price (`dueContributions`).
  - The job posts one "Monthly savings due" notification on the day, once a month per item, between 09:00 and 21:00
    (`PortfolioJob.savings`, rule `Portfolio.sipDue`). A tap opens `#/reports/networth/due`, where the confirm prompt
    lets you mark it done (amount editable) or skip it. The same prompt also shows once a day on launch.
  - **Statements** (`moneyIn` in `lib.js`, `statementScreen`, `#/statement/<all | nw | a:item | g:goal index>`): every time money went in, monthly or one-time, by month with
    totals and a CSV export. On Net worth, on each item, on Goals and on each goal (what it's paid from). Includes dated buys
    of holdings you still own; a typed-in balance is listed but not counted as money put in.
  - **Savings streak** on Net worth (`savingsStreak` in `lib.js`, across all portfolios): months in a row where every
    monthly contribution was confirmed, the best run, and the last 12 months as squares. Skipping a month pauses it; a month
    left unconfirmed breaks it, and a one-time addition dated in that month repairs it.

  **Check-ins** (Settings → Notifications → Check-ins, one switch each, `nudges` in portfolio.json): notifications
  that bring you back, sent by the job between 10:00 and 20:30, **one a day and three a week at most**
  (`Portfolio.nudgeRoom`). On days when more than one is due, the first in this list goes out. Each one opens the screen it's about, on the "Goals & check-ins" channel:
  1. **Goal milestones** — net worth passes 25 / 50 / 75 / 100% of the Projection target or the FI number (`Portfolio.milestone`) → Goals.
  2. **Goal deadlines** — 90, 30 and 7 days before a goal's (or the target's) date, and once after it, while it isn't
     reached (`Portfolio.dueStage`) → Goals. Progress matches the goal's card: the page writes each dated goal to
     `engage.goals`, and the job adds its live value of the portfolios that count (`pfVals`).
  3. **Savings streak** — the last 5 days of a month, when a streak of 2+ months is waiting for this month's savings
     (`engage.streak`, `Portfolio.streakRisk`) → the confirm prompt.
  4. **Yearly SIP increase** — 5-20 April: how many months sooner the nearest goal it helps comes with 10% more a month
     (`sipBoost`, `engage.sip`). Goal cards show it all year → Goals.
  5. **Monthly net worth** — days 1-3: where net worth ended last month and the change (the job keeps its own
     month-end history, `nwHist`) → Net worth.
  6. **Year-end tax check** — 10-25 March, once a year, with holdings → Tax.
  7. **Weekly recap** — Sunday from 18:00: the week's holdings change from the job's snapshots (`Portfolio.weekChange`) → Holdings.
     With logged spending it also says how the week compares with your usual one (`Portfolio.spendWeek`); without holdings
     that goes out on its own → Goals.
  8. **Inflation check** — days 8-14: what a goal at least a year off will cost next year at the plan's inflation, a
     different goal each month → Goals.
  9. **Balances to update** — from the 15th: items not updated for 4 months → Net worth.
  10. **While you're away** — 14 and 30 days after the app was last opened (`Portfolio.awayStep`), once each.

  **Goal reminders** (Settings → Notifications) are ones you set up, outside that limit (`PortfolioJob.goalReminders`):
  - **Daily** (`daily`, off by default): "House: ₹400 to save today" at about the time you pick, up to 3 hours late.
  - **Payday** (`payday`): "Salary day: move ₹15,000 to House first". A reminder only; the app can't move money.

  **Spending** (Wealth → Goals): one total a day (`spends`), and **Before you spend**, which turns a price into days of
  saving for each goal. A day of saving = what's left of the goal / the days to its date, without growth or inflation
  (`goalPace` in `lib.js`, `Portfolio.perDay`). The **pull-down tile** (`SpendTile`) opens the same question over any app
  (`SpendActivity`), and the **evening question** (`evening`, off by default) takes the day's total as a reply in the notification; the goal widget and the daily reminder use the same number.

  **Freedom days** (top of Wealth → Goals, `freedom` in `lib.js`): money you can use / what you spend a day. Money = holdings +
  bank, cash and items marked liquid - card dues - spending logged since the newest bank / cash balance (30 days back at
  most, never more than that balance). A day = `perDay`, else the plan's monthly expenses, else the average of 14+ logged days.

  **Wish freezer** (`wishes`): freeze something you want for 7 days. Then the top of Goals asks "Still want it?", and the job
  sends one notification (`PortfolioJob.wishes`, 09:00-21:00, outside the check-in limit). Skipped prices add up; Buy can go
  into today's spending.

  **What if** (`whatIfSheet`): sliders for saving more a month and the retirement year move the goal's date live
  (`goalMonth`, monthly steps at the plan's expected returns, no swings). Nothing is saved.

  **Games** (`assets/games.js`, `#/games`, from Goals → More; rules in `lib.js`). No money moves.
  - **100 envelopes** (`envelopes`): a seeded shuffle of 1-100, face down; each saves 10× its number (₹50,500 in all),
    optionally as a one-time addition to a net worth item.
  - **Loan boss fight** (`hits`): an extra payment lowers the loan's balance; interest saved = `loanCost` before and after, at
    the same EMI. Full health is the highest balance since the first hit.
  - **Crash drill** (`DRILLS`, `drillRun`): Nifty 50 month-ends of 2008-09 and 2020-21 on your equity. Hold, sell or buy more;
    nothing is saved.
  - **Guess your week** (`guess`): while playing, Goals covers the week's total until Sunday 18:00. The Sunday spending
    check-in then says what you guessed and what it was.
  - **Payday split** (`split`): drag or tap your salary into jars (bills, each goal, savings, fun). The payday reminder lists it.

  **Money check-up** (`assets/money.js`, `#/money`, from Goals → More; the sums are in `lib.js`):
  - **Score** (`healthScore`): emergency fund, loans, insurance, savings rate and spread, 20 each. Parts it can't know are left out.
  - **Insurance check** (`coverCheck`): life cover against loans plus 10 years of spending, health against ₹10 lakh.
  - **Lent and borrowed** (`lent`): one that counts in net worth becomes an item there (`lent:<id>`), kept in step by `cleanPortfolio`.
  - **Portfolio X-ray** (`xray`): fund holdings by ISIN from `staticassets.zerodha.com`; fees from AMFI's alphabetical list, found by
    halving its pages (`findFee`) so no fund name is sent. A fee can also be typed in (`fees`).
  - **Tax planner** (`taxPlan`): FY 2026-27 slabs (`REGIMES`: update each Budget), this year's share gains, 80C found by itself (`auto80c`).
  - **Big decisions** (`prepayOrInvest`, `rentOrBuy`, `newOrUsed`), starting from your own loans, goals and expected returns.

  **Money calendar** (`assets/life.js`, `#/life/calendar`, from Goals → More): dates you add (`dates`: card bills, insurance,
  EMIs, anything), FD maturities, policy renewals, subscriptions and, if switched on, advance tax (`calendarItems`). One missed
  stays until it's marked done, unless it's paid automatically (`nextDue`). On each save the page writes the next 13 months
  to `engage.cal`; the job (`PortfolioJob.dates`, 09:00-21:00, its own channel) reminds within each date's notice, on the
  day, and once after a missed one.

  **Subscriptions** (`subs`, `#/life/subs`): the cost a month, a year and in days of saving for your nearest goal; Keep or
  Cancel each, with a reminder 3 days before it renews.

  **Family file** (`family`, `#/life/family`): nominees, insurance, loans and who to call, with a warning for accounts without
  a nominee. Exports as a PDF locked with a password (`LockedPdf.java`: AES-256, PDF revision 6). The password isn't
  kept, and text that looks like a password, PIN or card number is refused (`hasSecret`).

  **Eye-openers:**
  - **Price in work hours** (`work`): Before you spend and the pull-down tile show a price in hours of your work, from
    take-home pay and weekly hours (`hourly`, `hoursText`).
  - **Small habit, big number** (`habit`, `#/games/habit`): a daily amount invested monthly, for years.
  - **Inflation race** (`RACE`, `raceAt`, `#/games/race`): ₹100 in the Nifty 50, a gold ETF and an FD against prices,
    2016-2025. Built-in year-end figures (World Bank CPI): add a year to `RACE` once it's out. The FD runs at your average rate.

  **Rewards:**
  - **Net worth levels** (`levels`, `LEVELS`): badges from ₹1 lakh to ₹10 crore on Net worth, kept once earned. Things you own
    don't count. The job notifies on a new one, under the Goal milestones switch.
  - **Your year in money** (`yearStory`, `#/games/year`): a story of the year. Goals links to it in December and January,
    with one check-in from 20 December (`nudges.year`).

  Net worth in a check-in = the job's live holdings value + `engage.rest` (everything else minus loans), which the page
  writes on every save. Target and FI progress subtract `engage.things` (things you own), as the Goals cards do (`Portfolio.towardGoals`). Opening the app writes `engage.opened` once a day. Net worth figures follow the net worth hide
  switch, and holdings figures follow the portfolio one. Why it's capped and why each one has its own switch: generic daily
  pushes drive opt-outs, while relevant, event-based ones with a deep link keep people
  ([fintech push practice](https://www.plotline.so/blog/push-notification-best-practices-fintech-apps),
  [an Indian broker's opt-outs](https://productgrowth.in/resources/playbooks/retention/event-based-push/),
  [opt-out survey](https://www.braze.com/blog/opt-out-of-push-notifications-why-users-do-it/)).

  The import review shows the diff against the portfolio (`importDiff`). A re-import nudge appears after 35 days
  (`imported`).
  **Goals** (Wealth → Goals, `goalsHtml` in `assets/projection.js`): one card per goal - the net worth target, financial
  independence and every goal - with progress (today's value against the amount in today's money), 25 / 50 / 75 / 100%
  notches on the bar, what it needs a day and the chance by its date, nearest goal first. Tap a card for the details (the extra
  monthly SIP that would get it there, `sipFor`; what pays for it), its statement and Edit.
  Goals and the target have a **date** (`on`, a native date picker), a **soft deadline**: from 90 days before it, and after
  it passes, an unfinished goal's card shows a warning ("⚠ 30 days left, 62% there" / "the date passed at 80% - keep going,
  or move the date"); nothing is blocked or removed (`dueWarn`). `by` (its year) and `year` (whole years from now, what the
  yearly engine counts in) follow from the date, so a goal doesn't drift; older plans' years become 31 Dec (`cleanPlan`). **Paid from** (`from`): a goal can be earmarked to net worth items and
  portfolios (each item to one goal at most); its progress and chance then count only those (with their monthly
  contributions), run as a target on that pot. Goals with nothing earmarked share everything that isn't earmarked; the
  target and financial independence use the whole net worth. Goal milestone and deadline check-ins open this view.

  **Projection** (`assets/projection.js`, engine `projectPlan` in `lib.js`, `#/projection` from Net worth): yearly
  steps from `projectionStart` (holdings by class, rate items apart, loans with rate and EMI).
  - **Growth:** each class compounds at its expected return. In Range mode the yearly return is lognormal around the
    expectation (seeded mulberry32, 2,000 paths, 10th / 50th / 90th percentiles; classes are independent - no
    correlation). Crash test replays the real Nifty years (`CRASHES`).
  - **Contributions:** they rise by the step-up and earn half the year's return in their first year. PPF is capped at
    ₹1.5 lakh a year, with the excess going to debt.
  - **Spending:** goals are spent from free money (PPF / EPF are locked for retirement). Retirement draws from everything
    spendable, and property is never sold.
  - **Outputs:** FI is judged on spendable money; `sipFor` bisects the SIP that reaches a target. The plan is saved in
    `portfolio.json` `plan` (`cleanPlan`).
  - `check.mjs` hand-checks each rule, including the lognormal median against theory.
  **Privacy** (Settings → Privacy): **What leaves this phone** renders `NETWORK` in `lib.js` (host, purpose,
  what the request carries, and how: fetched / loaded by the web view / only on a tap) plus `NEVER_SENT`. `check.mjs`
  asserts that its fetched hosts equal `Http.HOSTS`, from which the unused `dhan.co` was dropped. **Network activity**
  reads `netlog.tsv` (via `Native.netLog`). `Http.note` logs host, time, status and source for every request:
  the screens, the job, and web-view loads through `shouldInterceptRequest`. It keeps the newest 400 and never
  records a path or query. **Erase everything** (`Native.eraseAll`, with a second tap within 8 s) deletes the app's
  files and prefs and cancels the job; the page clears its storage and reloads.
  **Watchlists** (`assets/watchlists.js`): named lists live in `portfolio.json` `watchlists`, and each `watch` entry has
  `lists` (a stock can be in several; old files land in the main list). Markets shows them at the top with chips
  and live prices: ET's feed, plus Moneycontrol daily closes for ETFs (`priceWatch`). The stock page's ☆ and the
  stock card's **Watchlist** button open the list picker; lists are created, renamed or deleted under "+ / manage".
  **Tax filing**: `schedule112A` writes the ITR's Schedule 112A rows (the form's columns) plus the 111A totals as a
  CSV. `realised` and `openLots` apply grandfathering (`taxCost`: the higher of the cost and the 31 Jan 2018 value,
  capped at the sale price, for long-term buys before 1 Feb 2018). The `fmv` per symbol comes first from
  `assets/fmv2018.js`, BSE's bhavcopy of 31 Jan 2018 (2,984 ordinary shares by ISIN, real highs, built by
  `tools/make_fmv2018.py`). It was checked against the price feed: the ratio is 1 where nothing happened after Jan
  2018, and exactly the later split / bonus factor elsewhere (`ONLY=fmv2018` in the smoke test). Funds use mfapi
  NAVs. Shares without an ISIN fall back to the feed's adjusted high, and a typed value always wins (`fmvSrc`). A bonus is a zero-cost lot dated the allotment (`applyAction`), while a split still
  scales the lots. `equityTaxed` keeps debt and gold funds out of the equity numbers. The holding card has a **Buys**
  editor.
  **Reports** (Holdings → Reports, `assets/reports.js`).
  - **Returns:** XIRR from the dated buys, sales and dividends, against the same rupees in the Nifty 50 on the
    same days (Moneycontrol daily closes), plus a per-stock XIRR.
  - **Tax:**
    - this financial year's realised short- and long-term gains, matched first in first out;
    - the estimate at the Budget 2024 rates, with set-off and the ₹1.25 lakh exemption;
    - unrealised gains, losses to book, tax-free room left, and lots turning long term within 60 days.
  - **Dividends:** a log with per-FY totals and yield on cost.
  - **Splits & bonuses:** applied to the holding's lots, with undo.

  Holdings can carry `lots` (each buy) and get **Sell** / **Buy more** on their card. Split, bonus and dividend
  filings show under **Needs a look**, with the ratio or amount read from the filing (`parseAction`).
  **Coming up:** event dates found in filings (`eventDate`), with a day-before reminder from the job
  (18:00–22:00). **Alerts:** new 52-week high or low, and a volume spike of N× the 20-day average, on one stock
  or all; the job caches a year of daily bars per stock once a day (`Portfolio.stats`). **Sync from Dhan**
  works with the user's own access token, which `MainActivity.setBroker` keeps in private prefs. The page
  never reads it back, backups leave it out, and it is only sent to `api.dhan.co`. Sync opens the review in
  Replace mode; holdings with an unchanged quantity keep their buys. **Encrypted backups**: AES-256-GCM
  with a PBKDF2-SHA256 key (`Seal.java`), for both export and auto-backup, and restore asks for the passphrase.
  v3.0: **Excel (.xlsx)** read on the phone (every sheet; unzipped with the platform's
  DecompressionStream, no library) and **every Indian broker's holdings export**: Zerodha Kite / Console,
  Groww (stocks; funds' average = invested ÷ units), Dhan, Upstox, Angel One, ICICI Direct, HDFC Securities,
  Kotak, Motilal Oswal, 5paisa, Fyers (`NSE:TCS-EQ`), Paytm Money, IIFL, Sharekhan, CDSL / NSDL demat CSVs;
  headings with ₹ / Rs. units; an ".xls" that is really an HTML table; a broker PDF without a password
  opens straight away (a CAS asks). A password-protected Excel file (or an old binary .xls) gets a clear
  "save it without the password as .xlsx or CSV" message. ETFs given by exchange symbol keep the live
  exchange price. **Sector map charts**: Tiles, Heatmap, Bars (diverging), Bubbles (move vs breadth, sized
  by market cap) and Breadth (advancing / unchanged / declining), switchable and remembered; tapping any
  of them opens the sector.
  Settings → About: the logo, version, updates, privacy and links to the GitHub repo (source, feature requests, problems); no personal details.
  v3.1–3.2: the **Heatmap** is now TradingView-style — the 450 largest stocks as a squarified treemap (area
  = market cap, colour = the day's move) inside their sectors' blocks, with the sort and a size switch
  (market cap / equal); the old equal grid is **Grid**. Tapping a sector on any chart (on the heatmap, its header or any stock in it) opens it **full
  screen**: every member as a zoomable heatmap (pinch, double-tap or − / + / fit; drag to move; names and
  prices appear as blocks grow), a stock opens its card. The app **reopens the last screen** (a stock or
  index screen on top of its tab). Fixed: the background job needed `ACCESS_NETWORK_STATE` to be scheduled
  (notifications and alerts never ran before 3.1); ET's broken REIT / InvIT sector moves are corrected on
  every screen.
- **Markets** — NIFTY 50, SENSEX, BANK NIFTY and INDIA VIX cards (quote + today's sparkline; tap for the
  index screen); market breadth (advances/declines, sectors up, best/worst sector); **movers** — top 15
  gainers/losers, all or by size (large = top 100 by market cap, mid = 101–250, small = the rest, the
  SEBI cut over every stock in ET's NSE sector feed); **all indices** for NSE or BSE with filter and sort.
- **Sectors** — the home page's Sector Performance panel: summary line, sector map (size = mcap, colour
  = the day's move), each sector's move bar, five-way breadth bar, member strip and best/worst; tap a
  sector for member tiles, tap a member for its card (price, change, mcap, share of sector, volume) with
  **Chart & research**, **TradingView** and **Dhan**. Filter, NSE/BSE, three sort menus (remembered).
- **Search** (magnifier on every top bar) — one box for everything, like a command palette:
  - **In the app:** every screen, settings section and common action (`PLACES` in `lib.js`), plus indices, your goals and net
    worth items. They match as you type; the keyboard's Go opens the first result. **A new screen or tab needs a `PLACES` row.**
  - **Yours:** your holdings. **Stocks:** NSE companies by name or symbol (ET search), ETFs by symbol.
  - **Mutual funds:** by fund, house or category from AMFI's daily list, searched on the phone (`parseFunds`, `searchFunds`;
    mfapi.in's search if that list can't be read). One row per fund, opening its direct growth plan or the one you hold.
  - All / Stocks / Funds / App chips; recent picks are remembered.
- **Mutual fund** (`#/fund/<AMFI code>`, `fundScreen`) — NAV and its day's change, chart (1M to Max), returns (per year from
  3 years up), its other plans, what you hold, **Add to holdings**, ☆ for your watchlists (a `watch` entry with `kind: 'mf'`), and research links (`fundLinks`:
  site searches, because Screener and TradingView don't list Indian funds).
- **Stock** (`#/stock/<NSE symbol>`) — quote, chart (1D 5D 1M 6M 1Y 5Y, line or candles, volume, drag
  for the crosshair's OHLC), key stats (prev close, day range, 52W range, volume, 20-day average,
  market cap, 1Y change), its sector and peers, and research links: Screener, TradingView, ET Markets,
  Moneycontrol, NSE, Google Finance, Dhan. Below the chart, tabs with the web app's fundamentals, read
  from screener.in's public company page (the same source as the web's Screener block):
  **Overview** — latest quarterly results (Sales, Operating profit, Net profit, EPS, OPM with YoY and
  QoQ; flags a switch between standalone and consolidated figures), Screener's key ratios (market cap,
  P/E, book value, dividend yield, ROCE, ROE, …), compounded growth (10Y/5Y/3Y/TTM sales, profit, stock
  price, ROE) and pros & cons; **Financials** — quarterly, annual P&L, balance sheet, cash flow and
  ratios as tables (label column pinned, scroll sideways, newest first in view) with Sales / Net profit
  (or borrowings / reserves, operating / free cash) bars; **Shareholding** — the latest split
  (promoters, FIIs, DIIs, government, public), change over a quarter and a year, every quarter;
  **Filings** — recent announcements (and all on BSE), earnings-call transcripts / presentations /
  recordings, annual reports, credit ratings, each opening in the browser; **About** — the company's
  description and key points. One fetch per stock, cached 6 hours (⟳ re-reads it).
- **Index** (`#/index/<code>`) — the four card indices: quote, the same chart, day stats, returns 1W–5Y.
- **Settings** (last tab, `assets/settings.js`): a short hub showing what each topic is set to, and a page per topic
  (`#/settings/<page>`), with a switch for anything that is on or off:
  - **Appearance** — templates: the web app's Terminal Dark / Terminal Light / Midnight / Amber
    Terminal, plus Monochrome Black, Monochrome White, Ocean (blue up / orange down, colour-blind safe),
    Dusk, Paper and 11 more (Nordic, Forest, Rosé, Ember, Neon, Graphite, Navy & Gold, Mint, Sky, Blossom, Solar Sand). **Custom**: edit any of the 12 colours (hex, the colour picker, or a quick swatch);
    the first edit starts a custom theme from the template in use. Up/down colours drive every chart,
    heat tile, breadth bar and price change; the status and navigation bars follow the theme.
  - **Fonts** — separate fonts for body text & numbers and for headings & big numbers: system mono /
    sans / serif, or 18 Google Fonts (JetBrains Mono, IBM Plex Mono, Roboto Mono, Fira Code, Space Mono,
    Source Code Pro, Inter, Roboto, Manrope, IBM Plex Sans, Space Grotesk, DM Sans, Poppins, Outfit,
    Nunito, Merriweather, Lora, IBM Plex Serif), each chip shown in its own face. **Any Google Font**:
    type a family name; the app checks it exists on Google Fonts before using it and keeps it in the
    list. Loaded from `fonts.googleapis.com` on demand and cached; offline falls back to a system font
    of the same kind. Charts use the body font. **Text size** 90–120% (WebView text zoom).
  - **Charts & refresh** — default chart type and range, and auto-refresh. **Feed** — the filter, clear it, show today's seen cards again,
    filter templates (use / remove). **Data & backup** — export / restore a backup, **auto-backup to a folder** you pick (survives an
    uninstall; a reinstall offers to restore from it), importing and deleting holdings. **Auto-refresh** (also on
    every top bar: ⟳ reloads now, the label next to it — e.g. `5m` — opens the picker; struck through
    while a short beat waits for the market to open)
    (Off, 15s, 30s, 1m, 5m — the default — or 15m; 15s–1m run only while NSE is open, and nothing
    reloads behind an open card or in the background; charts and headlines stay on screen while they
    reload). **Widgets** — what each one shows. **About** — version, updates, source code and data sources.

**Not on the phone:** the journal, watchlists and anything else behind Stoklore's login; earnings, events,
news, leaders, microcaps, scans and shareholding (they need Stoklore's own server or NSE/BSE's feeds,
which refuse apps outside a browser).

**Dhan / TradingView:** TradingView opens in its app (`com.tradingview.tradingviewapp`) when installed,
else in the browser. Dhan has no link that opens one stock in its app (its site's own "open app" link
is `dhan://Login`; `dhan.co/stocks/...` inside the app is a 404), so the Dhan button copies the NSE
symbol and opens the Dhan app — paste it in Dhan's search. Without the app it opens the stock's dhan.co
page. ET's sector feed has no NSE symbol; it is looked up in ET's search, matched on ET's company id.

**Data:** ET Markets `ET_Stats/sectorperformance` (sectors, movers, breadth — the feed `/api/sectors`
uses), `ET_Stats/getAllIndices`, `etsearch` (search, symbols); Moneycontrol `priceapi` (index quotes,
chart bars for stocks and indices); ET Markets RSS on `economictimes.indiatimes.com` (Feed headlines); screener.in company pages
(stock fundamentals, parsed with DOMParser — only text and https links are taken). Requests are made natively in `MainActivity.java` (each site's
Origin/Referer, no CORS) and only to those hosts. Auto-refresh every 5 minutes on screen, and on coming
back to the app.

**Code:** `assets/index.html` (shell + CSS, colours are CSS variables), `assets/lib.js` (pure data,
maths, themes, feed picking, holdings parsing/valuation), `assets/app.js` (routing, screens, canvas
chart, settings, holdings), `assets/reports.js` (Reports, sells, splits / bonuses, dividends, broker sync), `src/.../MainActivity.java` (WebView + bridge: `get`, `open`, `openDhan`,
`setBars`, `setTextZoom`, `version`, `readFile` / `savePortfolio`, `checkNow`, `notifyState` /
`requestNotify`, `openBattery`, `exportFile`, the file picker, backup folder and encryption,
broker sync, back), `Seal.java` (backup encryption), `Http.java` (the one network
path, host allowlist), `PortfolioJob.java` (the 15-minute job: prices, alerts, notifications;
`portfolio.json` is the page's, `portfolio_state.json` the job's) and `Portfolio.java` (its maths and
alert rules, no Android).

**iOS:** [`../ios`](../ios/README.md) wraps these same `assets/` in a Swift shell with the same `Native` bridge.

**Google Play** ([PLAY_STORE_PLAN.md](PLAY_STORE_PLAN.md), [PRIVACY.md](PRIVACY.md), [PLAY_DATA_SAFETY.md](PLAY_DATA_SAFETY.md)):
- **Target and layout:** the app targets API 36. `MainActivity.edgeToEdge` pads the WebView's frame by the system bars,
  the cutout and the keyboard, and the frame's colour shows behind the bars (`setBars`).
- **Back:** goes through `OnBackInvokedCallback` on Android 13+, and `onBackPressed` below that.
- **Play build:** `STORE=play ./build.sh` generates `Store.PLAY`, which means no update check, no APK download and no
  GitHub contact (Play's no-self-update rule). It also builds `build/android/stoklore.aab`: a `--proto-format` link, the base
  module, then bundletool (`brew install bundletool`, or `BUNDLETOOL=bundletool-all.jar`), signed with your upload key.
  `./play-key.sh` makes the key once, at `~/.android/stoklore-upload.jks`, kept out of the repo.
- **Upload:** use `RELEASE=1 STORE=play ./build.sh`. `check.mjs` fails if PRIVACY.md misses a host the app contacts.

**Checks:** `node mobile/check.mjs` (lib.js), `mobile/test/check-java.sh` (Portfolio.java on a desktop
JDK), `mobile/test/smoke.cjs` (the real app headless against live feeds; needs jsdom, see its header), and
`mobile/test/boot.cjs` (a cold start on every tab: no script error, intro lifts in under 4 s).
`mobile/test/run-all.sh` runs boot and every smoke suite in parallel (~45 s; was 5-15 minutes): a wait ends as soon
as the app is idle (no request in flight, no timer of 1 s or less pending) and live responses are cached for the day
in /tmp, so a second run doesn't touch the network (`SMOKE_FRESH=1` refetches).
**No sideways scrolling:** `html, body, #view` clip horizontal overflow (inner strips keep their own scroll), and
check.mjs fails on any template that gives a side-margined element (`.panel`, `.chartbox`, `.tscroll`) full width
(`.li`, `.in`, `.hin` or `width:100%`) - the cause of the Goals and Projection overflows.

**Branding:** named Stoklore, with the website's logo (`frontend/public/favicon.svg`, copied to
`assets/logo.svg`) on the sidebar's drifting purple → blue tile. The launcher icon is
`res/drawable-xxxhdpi/ic_fg.png` (gradient to the edges, no inset tile; the mark sits inside Android's
66dp safe circle so round masks don't clip it), rendered from `icon/launcher.svg` with
`qlmanage -t -s 432 -o . icon/launcher.svg` (macOS). On open: the system splash, then an intro
(logo pops in, wordmark rises, loading bar) that lifts away once the first data arrives — at least
1.3 s, at most 8 s.

**Build:** `./build.sh` → `build/android/stoklore.apk`. SDK command-line tools only (aapt2 — which also
writes `R.java` — javac, d8, zipalign, apksigner; a compile error stops the build) — no Gradle, no Android Studio. Needs JDK 17 (`brew install openjdk@17`)
and the SDK at `$ANDROID_HOME` (default `~/Library/Android/sdk`). Signed with `~/.android/debug.keystore`
(created on first build). With a phone connected over USB, every build also copies the APK to the phone's
**Stoklore** folder (`/sdcard/Stoklore/stoklore-v<version>.apk`, e.g. `stoklore-v3.3-dev.2.apk`) and keeps the newest 5 there.
**Update notifications:** the app checks the newest published `mobile-vX.Y` release of this repo (`api.github.com`)
and offers it when its main version is newer than the one installed: an in-app card (at most every 12 hours,
"Later" hides that version) and a daily notification from the background job (each version once; a tap opens the card). Download hands
the release APK to Android's download manager (the browser only as a fallback; Chrome's custom tabs could sit at
"Download pending"); tapping its "download complete" notification opens Android's installer, and installing over the
app keeps all data. The app never installs anything itself: an in-app installer (`REQUEST_INSTALL_PACKAGES`) was
tried and Play Protect blocked the build as harmful, so it was taken out. Settings → About: "Check for
updates" and an automatic on/off switch. A `3.3-dev.N` build is never offered `3.3`, only `3.4` and later.
**Versions — two tracks that never mix:** `AndroidManifest.xml` holds the **main** version, the one GitHub releases
carry: `major.minor` or `major.minor.patch`, with `versionCode` = major×1000000 + minor×10000 + patch×100 (3.3 =
3030000, 3.3.1 = 3030100; `build.sh` refuses a code that doesn't match the name). **Fixes and small changes are
patch releases** (3.3 → 3.3.1 → 3.3.2); **new features or big updates move the second number** (3.3.x → 3.4).
Every local `./build.sh` is stamped `<main>-dev.<n>` with code main + n (3.3-dev.4 = 3030004 …), counted in the
untracked `.devbuild` and restarted when the main version changes. So dev builds sit between releases, and any
next release installs over them. To release: set the manifest to the new main version, add its changelog section
(`## 3.3.1`), commit, push, run `./release.sh`.
**Release:** `./release.sh` publishes the current version as a GitHub release (`mobile-v<versionName>`, the APK
attached, notes from [CHANGELOG.md](CHANGELOG.md)); only when you run it - most builds aren't released.
Install: `adb install -r build/android/stoklore.apk`, or send the APK
and open it on the phone (allow "install unknown apps").
