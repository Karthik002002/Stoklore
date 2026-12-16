<div align="center"><a name="readme-top"></a>

<img src="frontend/public/favicon.svg" width="72" height="69" alt="Stoklore logo" />

# Stoklore

## **It watches. You decide.**

Your own market terminal for Indian markets. It runs as a **web app** on your machine and an **Android app** on your phone.
Neither has an account or a cloud server, and your data stays with you.

**[Web app details →](docs/WEB.md)** · **[Android app details →](mobile/README.md)** · **[Docs index →](docs/README.md)**

</div>

> [!IMPORTANT]
> **Personal, non-commercial use only.** Read the [Disclaimer and Terms of Use](docs/WEB.md#%EF%B8%8F-disclaimer-and-terms-of-use) first. Stoklore is a tool, not investment advice.

## 🖥️ Web app

A local React and FastAPI app backed by Postgres with pgvector and a local LLM.
- **Data:** it scrapes NSE market data, news and filings, analyses them, and only alerts you when something actually happened.
- **Analysis:** stock pages with 30+ indicators; sentiment analysis.
- **Research:** a chat agent with tool calling and visible guard rails; watchlist events.
- **Practice and testing:** backtesting, Bar Replay from 1 minute to 1 month, paper trading, and a C++ algo engine whose run page sums a run up as an overview, scorecard, grades, checklist or radar ([docs/engine.md](docs/engine.md)). Trade and position charts outside Bar Replay are slim: arrows and entry→exit lines on records, a template's indicators on open positions, each switchable from one ▦ menu ([docs/WEB.md](docs/WEB.md)).
- **Autopilot:** a screener.in screen, or any of your watchlists plus hand-picked stocks, picks each day's stocks before the open, an engine strategy trades them (backtest, paper or live), and an evening summary reaches Telegram. Its Tune tab tests many parameter values on past days - [docs/autopilot.md](docs/autopilot.md).
- **Tracking:** broker-synced holdings, a trade journal with Monte Carlo simulation, and net worth with goals.
- **Navigation:** a sidebar ordered by the trading day (default; collapses to a slim rail; click its empty space to peek the full rail open), or an icon rail or a radial menu (Settings › Appearance).
- **Themes:** 40 colour themes (34 dark, including 5 easy on the eyes; 6 light), the same set as the Android app, each editable in the theme customizer.

| | |
|---|---|
| ![Home: indices, watchlist, events, movers](docs/screenshots/home.png) | ![Trading journal dashboard](docs/screenshots/dashboard-trading-journal.png) |
| **Home**: indices, watchlist, events, NSE movers | **Trading journal**: P&L after costs, win rate, equity by account |
| ![Market pulse: sector heatmap](docs/screenshots/dashboard-market-pulse.png) | ![Bar Replay mid-replay](docs/screenshots/bar-replay-coforge.png) |
| **Market pulse**: every NSE sector, breadth, 30-day and 1-year moves | **Bar Replay**: real NSE history bar by bar; buy and sell from the toolbar |
| ![Trade journal overview](docs/screenshots/journal.png) | ![Algo Engine backtest run](docs/screenshots/engine-run.png) |
| **Trade journal**: P&L, win rate, profit factor, balance curve | **Algo Engine**: a C++ strategy on Stoklore's bars, net of costs |

Setup, every feature, the stack, the CLI and the CI pipeline are in **[docs/WEB.md](docs/WEB.md)**.

## 📱 Android app

A WebView app that reads public market feeds straight from the phone. It has no login and no backend.
- **Search:** one box for stocks, mutual funds, your own items and anything in the app.
- **Market screens:** a swipeable market feed, Markets with named watchlists, sectors, and stock and index screens.
- **Wealth:** Portfolio, Net worth and Goals in one tab. Holdings come in from a CAS PDF, CSV or broker sync, with price, portfolio and filings alerts plus home-screen widgets.
- **Net worth:** EPF, PPF, NPS, FDs, gold, property and loans, with monthly contribution reminders.
- **Tax:** an ITR capital-gains report (Schedule 112A, with grandfathering).
- **Goals:** one card per goal with progress, milestones, the chance by its year and the SIP it needs; earmark what pays for each. A Monte Carlo projection behind it.
- **Everyday goals:** goal, quick-spend and savings-checklist widgets, a "before you spend" pull-down tile, daily and payday reminders, and what a purchase costs in days of saving.
- **Freedom days, a wish freezer and what-if sliders:** how long you could live without a salary, a 7-day wait before buying, and how saving more moves a goal's date.
- **Games:** 100 envelopes, a loan boss fight, a crash drill, guess your week and a payday split.
- **Eye-openers and rewards:** a price in work hours, what a daily habit becomes, an inflation race, net worth badges and your year in money.
- **Money check-up:** a health score, insurance check, portfolio X-ray, tax planner, target mix, retirement income, a tax check before you sell, and help with big decisions.
- **Money calendar, subscriptions and a family file:** reminders before every bill and renewal, what subscriptions really cost, and a locked PDF for your family.
- **Money habits:** net worth for your age, the behaviour gap (what your timing cost), spend triggers, a joy check a month after a purchase, streaks that forgive one missed month, a daily 2-minute task, identity votes, fresh-start nudges and small celebrations.
- **Check-ins:** goal milestones and deadlines, savings streaks, spending, inflation, monthly net worth, a weekly recap, and the March tax check.
- **Privacy:** an app lock, encrypted backups, hide-amounts switches, and a "What leaves this phone" screen.

<table>
<tr>
<td width="33%"><img src="docs/screenshots/mobile/feed.png" alt="Feed: today's market one card at a time" /></td>
<td width="33%"><img src="docs/screenshots/mobile/markets.png" alt="Markets: indices, watchlists, breadth, movers" /></td>
<td width="33%"><img src="docs/screenshots/mobile/sectors.png" alt="Sectors: every NSE stock as a heatmap grouped by sector" /></td>
</tr>
<tr>
<td><b>Feed</b>: today's market, one swipeable card at a time</td>
<td><b>Markets</b>: indices, named watchlists, breadth, movers</td>
<td><b>Sectors</b>: every NSE stock by market cap, grouped by sector</td>
</tr>
<tr>
<td><img src="docs/screenshots/mobile/holdings.png" alt="Holdings with amounts hidden" /></td>
<td><img src="docs/screenshots/mobile/networth.png" alt="Net worth with amounts hidden" /></td>
<td><img src="docs/screenshots/mobile/projection.png" alt="Projection: range of outcomes over 20 years" /></td>
</tr>
<tr>
<td><b>Holdings</b>: live value, P&amp;L, alerts (amounts hidden here)</td>
<td><b>Net worth</b>: holdings + everything else you own or owe</td>
<td><b>Projection</b>: 1-in-10 bad to good markets, in today's money</td>
</tr>
</table>

Install from the [releases](https://github.com/Karthik002002/Stoklore/releases) (APK); a Google Play build is in progress ([plan](mobile/PLAY_STORE_PLAN.md)). Screens, the background job, the bridge, the build and the tests are covered in **[mobile/README.md](mobile/README.md)**.

## 📄 License

See [LICENSE](LICENSE). Credits and the AI collaboration disclosure are in [docs/WEB.md](docs/WEB.md#-credits).
