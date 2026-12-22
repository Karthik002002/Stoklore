# Stoklore Android — changelog

`release.sh` uses the section for the version being released as the GitHub release notes.
Not every build is released: builds go to the phone; a release is a deliberate `./release.sh`.

## 3.7
- **Trade mode:** a separate trading app inside the app: tap Trade in the top bar. Home (today's P&L, money, positions), Watch (your lists, live prices, charts), a Buy/Sell ticket with stop, target and risk/reward, Orders (exit, cancel, exit all), Algos and Server health. Paper orders only for now.
- **Trade chart:** a full trading chart on every stock: 1m to 1D, candles, line or area, volume, EMA 20/50 and VWAP, an OHLC readout that follows your finger, your entry, stop and target drawn on it, and the day's open, high, low and volume. The phone fetches the prices itself; your server only sends the chart's layout.
- **Algos tab:** the algos your own Stoklore runs at home, over your private Tailscale network, drawn by the app itself: today's P&L, each algo with one-tap start or pause, positions with their stop and target, finished trades, activity, and Server: a health check of the machine running it (database, prices, engine, backups, memory, disk). Close & stop asks first. Paper money only.
- **Money check-up** (Wealth → Goals → More): a score out of 100 and one thing to fix this month.
- **Insurance check:** your life and health cover against your loans and expenses.
- **Lent and borrowed:** who owes whom, with a reminder. It counts in net worth only if you choose.
- **Portfolio X-ray:** funds holding the same stocks, yearly fund fees in rupees, and too much in one stock.
- **Tax planner:** old or new regime, what's left under 80C, and advance tax amounts.
- **Big decisions:** rent or buy, new or used car, prepay the loan or invest, with your own numbers.
- **11 new themes.**
- **About, redesigned**, with a link to request a feature.
- **Settings, redesigned:** a short list showing what everything is set to, with a page for each topic and proper switches.

## 3.6
- **Search everything:** the magnifier is on every screen and finds stocks, mutual funds, your holdings, goals and net worth items, and any screen, setting or action in the app.
- **Mutual fund pages:** NAV, chart, returns, the fund's other plans and what you hold, with a button to add it to your holdings, ☆ to add it to your watchlists, and research links.
- **Things you own** on Net worth: add a phone, laptop, car, bike or furniture, and it counts at an estimate of what it would sell for today. Enter a real resale price any time. Goals and the projection leave these out.
- **Freedom days** (Wealth → Goals): how many days you could live without a salary. Saving adds days and spending removes them.
- **Wish freezer:** freeze something you want for 7 days. Then Stoklore asks if you still want it: buy or skip, and see how much you've skipped so far.
- **What if:** drag "Save more a month" or "Retire in" and watch a goal's date move.
- **Games** (Wealth → Goals → Games):
  - **100 envelopes:** open one, save 10× its number. All 100 come to ₹50,500.
  - **Loan boss fight:** every extra payment hits your loan's health bar and shows the interest saved.
  - **Crash drill:** replay 2008 or 2020 on your own holdings. Hold, sell or buy more, then see how it ended.
  - **Guess your week:** guess your spending, and find out on Sunday how much went unnoticed.
  - **Payday split:** drag your salary into jars for bills, goals and fun. Only a plan: no money moves.
- **Price in work hours:** Before you spend shows a price in hours of your work.
- **Small habit, big number:** see what a little a day becomes over the years.
- **Inflation race:** stocks, gold and your FD against rising prices, year by year.
- **Net worth levels:** a badge at ₹1 lakh, ₹5 lakh, ₹10 lakh and on.
- **Your year in money:** a December story with your best month, longest streak and total skipped.
- **Sector heatmap:** tap anywhere in a sector to open it, not just its header.
- **Money calendar** (Wealth → Goals → More): card bills, insurance, EMIs, FD maturities and advance tax on one screen, with a reminder before each.
- **Subscriptions:** what they cost a month, a year and in days of saving. Keep or cancel each, with a reminder before it renews.
- **Family file:** nominees, insurance, loans and who to call, with a warning when an account has no nominee. Export it as a locked PDF for your family.
- **Quick spend widget:** today's spending on the home screen; tap +50, +100, +500 or Other to add, Undo to take it back. Set a daily limit and the bar turns red past it.
- **Savings checklist widget:** this month's savings; tap ☐ once the money has gone in. It keeps your streak going.
- **Before you spend, from any app:** add the Stoklore tile to your pull-down panel, type the price, and see it in days of saving before you pay.
- **Evening question** (off until you turn it on): "How much did you spend today?" Type the answer in the notification.
- **Goals, redesigned:** simpler cards, nearest goal first; tap one for the details, its statement and Edit. Spending shows the week day by day.
- **Statements:** every time money went in, monthly or one-time, listed by month with totals and a CSV export. Find it on Net worth, on each item, on Goals and on each goal.
- **Goal widget:** your nearest goal on the home screen, "House 62%" and "₹400 to save today".
- **Before you spend** (Wealth → Goals): type a price and see it as days of saving for your goals.
- **Spend log:** enter one total a day; on Sunday, see the week against your usual one.
- **Goal reminders** (Settings → Notifications, off until you set them up): a daily one at the time you pick, and one on payday.
- **Two more check-ins:** what a goal will cost next year with inflation (monthly), and how much sooner a goal comes if you raise your SIP 10% (April; goal cards show it all year).
- **Savings streak** on Net worth: how many months in a row your monthly savings went in, your best run, and the last 12 months at a glance.
  - Skipping a month pauses the streak. A month left unconfirmed ends it; if the money did go in, add it to the item with that month's date and the streak comes back.
  - A check-in in the month's last days if a streak of 2 months or more is waiting (its own switch).
- **Goal deadline check-ins:** a notification 90, 30 and 7 days before a goal's date, and once after it, while the goal isn't reached ("House: 30 days left, 62% there"). Tap it for your goals. Its switch is in **Settings → Notifications → Check-ins**.

## 3.5
- **Wealth** (the Holdings tab, renamed) has three views: **Portfolio**, **Net worth** and **Goals**.
  - **Portfolio** is what you look at daily: value, today, P&L, movers, sectors and your holdings. Alerts open from the 🔔 button on the summary.
  - Your watchlists and your stocks' filings and coming-up events are on **Markets**.
  - Notification settings are in **Settings → Notifications**; importing and deleting holdings in **Settings → Data**.
- **Goals:** one card per goal, your net worth target and financial independence.
  - Each shows progress, 25 / 50 / 75 / 100% milestones, the chance of getting there by its date, and roughly how much more a month would do it. Tap a card to edit it.
  - **A date, not just a year,** and it's a soft deadline: from 90 days before, an unfinished goal shows a warning ("30 days left, 62% there"); after the date it says so and keeps going. Nothing is blocked.
  - **Paid from:** pick the net worth items and portfolios that pay for a goal (PPF and an FD for the house, say). That goal then counts only those; the rest share everything not earmarked.
- **Check-ins** (Settings → Notifications → Check-ins, each with its own switch): goal milestones, last month's net worth on the 1st, a Sunday recap of your holdings' week, balances due for an update, a mid-March year-end tax check, and a reminder after two weeks away. At most one a day and three a week, only 10:00-20:30; each opens the screen it's about.
- **No more sideways scrolling:** a page can no longer be pushed wider than the screen (it happened on Projection and Goals).
- **Net worth: everything in one honest number.**
  - Add what isn't in your demat: bank, FD, EPF, PPF, NPS, gold, property, cash, other, and loans and credit cards (which subtract).
  - FDs, EPF and PPF grow by their rate from the date you enter them; FDs stop at maturity. Gold moves with the gold ETF's price, so you enter it once. Other items stay as entered, with an "update?" mark after 4 months.
  - It shows your live holdings and those items together: the total, loans, the liquid amount, and the split across equity, debt, gold, cash and real estate. Mutual funds count as debt or gold when their name says so.
  - Net worth is a view on Wealth (the app remembers the one you used last) and the first tab in Reports. Nothing is linked and nothing leaves the phone.
  - **Monthly contributions** for PPF, NPS, EPF, gold savings and the rest: enter the current balance once, then the monthly amount and its day. On that day you get a notification and, in the app, a prompt to confirm what went in (change the amount, or skip the month). One-time additions work too, and every amount added after the balance date grows at the item's rate.
- **Ready for Android 16:**
  - The app draws edge to edge, with its colour behind the status and navigation bars.
  - Content, sheets and the keyboard keep clear of the bars, the camera cutout and the gesture area.
  - The back gesture uses Android's predictive back.
  - Screens are checked for large-screen and foldable sizes.
- **Projection** (Net worth → Projection ›): where your net worth could go.
  - **Starting point:** today's holdings, net worth items, their monthly contributions and your loans.
  - **Three views:**
    - **Range:** 2,000 simulated market paths; the middle path, with a 1-in-10 bad-to-good band.
    - **Simple:** one line at the expected returns.
    - **Crash test:** replays the real 2008 or 2020 Nifty years.
  - **New money:** none, your contributions plus a monthly SIP with a yearly step-up, or income minus expenses split between equity and debt.
  - **Goals:**
    - purchases spent in their year, with the chance there's enough;
    - a target amount by a year, with the SIP that would reach it;
    - financial independence (25, 30 or 33× a year's expenses);
    - loans paid down by their EMI, with the month each clears (a freed EMI can be invested).
  - **Retirement:** contributions stop, and a monthly amount rising with inflation is drawn; see how long it lasts.
  - **Shown:** today's money or future rupees. Every assumption is editable (return and swing per asset class, inflation).
  - **Realistic limits:** PPF stops at ₹1.5 lakh a year, and PPF / EPF pay for retirement, not goals along the way.
  - **Loans:** they take an interest rate and EMI.
  - Guidance, not a prediction.
- **Privacy you can check** (Settings → Privacy & widgets):
  - **What leaves this phone:** every site the app can talk to, what it's for and exactly what the request carries, plus a plain list of what is never sent.
  - **Network activity:** every request the app actually made (from the screens and the background check), with counts per site for today; host and time only. A host that isn't on the list would show up flagged.
  - **Erase everything on this phone:** a double-tap wipes holdings, history, settings, the backup passphrase and the broker token. Your backup folder's files stay.
  - The app no longer has permission for one website it never used.
- **Better-looking buttons:** tinted surfaces, an accent glow on main actions, a press effect and clearer selected chips. They follow every theme.
- **Watchlists, as many as you like, on Markets:**
  - Switch lists with chips and see each stock's live price and today's move.
  - The ☆ on a stock's page and the new "Watchlist" button on any stock card let you tick which lists a stock is in (one or several), or create a new list on the spot.
  - Rename or delete lists; deleting one keeps its stocks in your other lists.
  - Watched stocks still get price alerts, filings and the Watchlist widget.
- **Capital gains ready for your ITR** (Reports → Tax → Export for ITR):
  - **The export:** a CSV with the year's Schedule 112A rows (long-term, one per sale lot, in the form's column order) and the section 111A short-term totals.
  - **Grandfathering:** shares and equity funds bought before 1 Feb 2018 are taxed only on gains after 31 Jan 2018. The app bundles that day's real exchange prices for about 3,000 shares (by ISIN); funds use that day's NAV. Shares without an ISIN fall back to a price feed, and the app warns when it does. Any value can be corrected or typed.
  - **Bonus shares now cost ₹0 from their allotment date,** as the tax rules say. Quantity and average price stay what your broker shows.
  - **Equity only:** debt and gold funds / ETFs are kept out of the equity estimate and listed separately (slab rate or their own rules).
  - **Buys on a holding's card:** edit each buy's date, quantity and price, for example the original date of shares moved from another demat.
- **Re-importing a statement shows what changed:** new holdings, changed quantities, and ones the file no longer has, before you save. Holdings reminds you to re-import when the last import is over a month old.
- **Reports** (Wealth → Reports): returns, tax, dividends, and splits & bonuses, for one portfolio or all.
- **Returns:** your yearly return (XIRR) counted from when each rupee went in and came out. It's set against the same money put into the Nifty 50 on the same days, with ₹ in, ₹ out and worth now, and broken down per stock. Holdings without a buy date are listed as left out.
- **Sell and buy more:** record a sale from a holding's card. The gain is worked out from your oldest shares first, and a sale can be undone. Buying more of a stock keeps each buy separately, so later tax and returns are exact.
- **Tax view:**
  - estimated tax on this financial year's sales: short term 20%, long term 12.5% above the ₹1.25 lakh exemption, with the loss set-off rules;
  - what selling everything today would mean;
  - ideas: losses you could book, tax-free long-term room left, and holdings about to turn long term.
  - It's an estimate for listed shares and equity funds, not tax advice.
- **Splits and bonuses:** apply one to a holding (more shares, same money in, history kept, undo for the latest). Split, bonus and dividend filings for your stocks show up on Holdings under "Needs a look", with the ratio or amount read from the filing; one tap applies or logs it.
- **Dividends:** log what you received (per share × your shares fills in). See totals per financial year, the last 12 months, and yield on cost per stock.
- **Encrypted backups:** Settings → Data & backup → Encrypt backups. Exported and auto-backup files are locked with your passphrase (AES-256), which restoring asks for. A forgotten passphrase can't be recovered.
- **New alerts:** a new 52-week high or low, and a volume spike (for example 3× the 20-day average). Each can watch one stock or every holding and watched stock, and each stock is reported once a day.
- **Coming up:** board meetings, results, record dates and AGMs that your stocks' filings announce, listed by date on Markets, with a reminder the evening before.
- **Hide amounts, separately for Portfolio and Net worth:** each summary has its own labelled "Hide amounts" button (both are also in Settings → Privacy). Portfolio's also covers widgets and notifications. Your holdings value, P&L, quantities and buy prices show as ₹ •••• in the app, the widgets and notifications. Market prices and every % stay.
- **More home-screen widgets:**
  - Today (a small 1×1: today's %, plus ₹ unless hidden);
  - Movers (your five holdings that moved most today);
  - Watchlist (five watched stocks);
  - Indices (NIFTY 50, SENSEX, BANK NIFTY, INDIA VIX);
  - Sectors (today's best three and worst two);
  - Portfolios (each one's value and today's %);
  - Recent alerts.

  Tap a row to open what it shows.
- **Broker sync:** fetch your holdings from your broker's API with an access token you create (one broker so far). The token stays in the app's private storage, never in a backup, and is only sent to the broker. Sync opens the usual review and replaces that portfolio. Holdings whose quantity didn't change keep their buy history; this also applies to any "Replace" import.

## 3.4
- **Alerts, rebuilt:**
  - Watch holdings value, holdings today %, a stock's price or a stock's today %.
  - Fire when it **is above / is below**, **crosses up / down / either way**, or **enters / leaves a zone** (from–to). Crossing alerts need a real crossing: already past the line when you set it? It waits for the next cross.
  - No spam when a price hovers on the line: an alert fires again only after it moves clearly back (0.5%, or 0.1 points for % alerts). Each alert shows its last reading.
  - Alerts are also checked whenever you open Holdings, so a crossing you can see notifies right away instead of at the next background run.
  - The alert list shows when the last check ran and warns when the phone is holding background checks back.
  - **Test** button: replays a −15% … +15% price swing over your alerts and sends real notifications marked "Test"; your alerts are not changed.
  - Fix: a holding the price feed missed for one check no longer drops out of the total (which could fire a false "holdings below" alert).
- **Auto-backup to a folder:** Settings → Data & backup → choose a folder (for example Documents/Stoklore). A backup is written after every change, with daily copies kept for 7 days. Uninstalling the app doesn't delete it; after a reinstall, Stoklore asks once and restores everything from that folder.
- **Development builds:** the update card says when you're on a development build and how to switch to the stable release (back up, uninstall, install, restore). It's a suggestion, never forced.
- **About:** a new frosted-glass credit card.

## 3.3.2
- Tapping the update notification opens the update card in the app (what's new, Later or Download) instead of going straight to the download page.
- Download on the update card now uses the phone's download manager: no more downloads stuck at "Download pending" in the browser. Tap the "download complete" notification to install.

## 3.3.1
- **Update notifications:** the app checks the project's GitHub releases. A newer version shows an update card in the app (at most every 12 hours) and a phone notification (once a day, even with the app closed). Download opens in the browser; open the file to install over the current version, and your data stays. Settings → About has "Check for updates" and an on/off switch. Dev builds aren't offered their own version.
- Stock and index charts: dragging shows the bar's date, open / high / low / close and volume as a tooltip on the chart, next to the crosshair (it moves to the other side near the edge), instead of a line under the chart that was cut off on narrow screens.

## 3.3
- **Sector heatmap:** the 450 largest stocks as a treemap (area = market cap, colour = the day's move), grouped under sector headers. The sector sort works on it, with a size switch (market cap / equal).
- **Sectors full screen:** tap a sector on any chart to see all its stocks as a zoomable heatmap: pinch, double-tap or − / + / fit; drag to move. Tap a stock for its card.
- **More sector charts:** tiles, grid, bars, bubbles (move vs breadth) and breadth.
- **Imports:**
  - Excel workbooks (every sheet);
  - brokers' holdings exports in CSV, Excel or HTML-table form;
  - depository statements;
  - password-protected consolidated account statements, read on the phone;
  - JSON pasted into the paste box.
- **Holdings:**
  - multiple portfolios with an All view;
  - mutual funds valued at NAV, and ETFs;
  - a watchlist with price alerts;
  - filings alerts (results, board meetings, dividends …);
  - app lock (fingerprint / screen lock);
  - a home-screen widget.
- **Opening files:** files can be opened with or shared to the app.
- **Reopens the last screen.** The About page links to the project's repository.
- **Fixed:**
  - background notifications and alerts never ran: a permission was missing;
  - broken sector moves for REITs / InvITs;
  - saving holdings on some phones;
  - a crash at launch (crashes are now recorded and shown on the next launch).

## 1.7 and earlier
- Feed, Markets, Sectors, Search, stock and index screens, themes and the Sector Performance view; see `README.md`.
