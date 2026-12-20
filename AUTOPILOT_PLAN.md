# Autopilot: screen → strategy → daily summary - plan

Status: **plan only, nothing built.** Written 14 Dec 2026.

## The user, in one paragraph

An Indian retail trader with a day job. They open the laptop after work, read a summary, and
change configuration - never place orders by hand. They pick **what** to trade (a screener.in
screen), **how** to trade it (a strategy and its params) and **how much risk** (positions, size,
daily loss). Everything else runs on the server: pick today's stocks, trade them (paper first,
live later), and explain afterwards what happened and why. Target: 10-20 positions a day,
intraday, high-probability setups, modest risk. Not millisecond trading.

## What already exists (reused, not rebuilt)

| Piece | Where | Used for |
|---|---|---|
| Screen scraping with the user's own screener.in session | `app/core/scraper.py` (`screen_url`, `parse_screen_html`), Settings › Screener | Today's stock list |
| Scheduler: daily / market-anchored / cron, NSE holidays skipped, catch-up, one run at a time | `app/services/workflow_triggers.py`, `jobs.py` (minute tick) | Running each step on time without anyone present |
| C++ engine: backtest, sweeps, walk-forward, compounding, 1D/intraday | `~/Coding/hft`, `/engine`, `engine_jobs` queue | Backtests of the strategy on the picked stocks |
| Live/paper engine on Dhan with risk limits (`MAX_ORDERS`, `MAX_QTY`, `MAX_LOSS`), 15:15 square-off, crash-safe state, `PAPER=1` | `~/Coding/hft/src/live.cpp`, `algo@.service` + 09:05 timer | Actually trading the picked stocks |
| Sync live (rsync of the engine's paper/live reports) | `/engine` | Getting each day's trades back into Stoklore |
| Dhan scrip master (symbol → security id) | `app/core/dhan_orders.py` | The engine's `SYMBOLS=RELIANCE:2885,...` line |
| Notifications: inbox, quiet hours, Telegram | `app/services/workflow_notify.py` | The evening summary on the phone |
| Oracle VM (Mumbai, planned) | - | Where all of this runs, so the laptop can be closed |

So the plan is mostly **glue plus one new page**, not a new engine.

## The three things the research changed

1. **A screener.in screen can't be backtested honestly into the past.** A screen returns the
   stocks that match *today*. Running the strategy on today's list over the last two years
   assumes you knew in 2024 which stocks would match in 2026 - look-ahead and survivorship bias,
   strongest in small caps, which is exactly what screener screens tend to surface. The fix is
   not a data vendor; it is time: **store the screen's result every day from now on**. After a
   few months you own a point-in-time universe nobody can sell you. Until then, history-on-today's
   -list runs are shown, but labelled **"Optimistic: today's list applied to the past"**.
2. **Screener data is mostly fundamental and slow.** Prices refresh in real time, but the
   conditions people screen on (growth, ROCE, debt, promoter holding) change on results days.
   So the screen picks the **universe once a day, before the open**; the engine decides
   **entries and exits intraday** on 5-minute bars. The screen is never polled during the day.
3. **The rules are fine for this style.** From 1 Apr 2026 every API order needs a registered
   static IP (Dhan: primary + secondary, error DH-905 if not), orders are capped at
   **10/sec** (registration with the exchange only above that), market orders become MPP orders,
   and Dhan reports a ~7,000 orders/day ceiling. 10-20 positions a day is far below every limit.
   The Oracle VM's reserved IP is the one to register. Dhan Cloud is exempt from the static-IP
   rule, but it would mean running strategies inside Dhan, not this engine.

## How a day runs (all IST, trading days only)

| Time | Step | What happens |
|---|---|---|
| 08:30 | **Pick** | Fetch the screen. Keep NSE-listed rows, drop anything failing the liquidity floor (below). Rank by the screen's own sort, cap at the configured max (e.g. 20). Save the list as today's **universe snapshot**, with the screen's query text and every row's values. |
| 08:40 | **Check** | For each picked stock: bars cached up to yesterday, Dhan security id found, not in a ban / circuit / ASM list, price inside the configured band. Drops are kept with their reason. |
| 08:50 | **Hand over** | Write today's `SYMBOLS` and `PARAMS` for the strategy to the VM (`/etc/algo/<strategy>.env`, over ssh, the same way Sync already reaches it). If the pick failed, the engine keeps **yesterday's** list and the summary says so - it never trades an empty or half-built list. |
| 09:05 | **Trade** | Existing `algo@<strategy>.timer` starts the engine (paper or live). Its risk limits apply as today. |
| 15:15 / 15:30 | Square-off, stop | Existing engine behaviour. |
| 15:45 | **Collect** | Sync the day's report. Fetch NIFTY and India VIX for the day (regime tags, below). |
| 16:00 | **Shadow backtest** | Run the same strategy and params as a backtest on **today's bars for today's list**. Paper/live vs backtest for the same day shows slippage and missed fills - the honest check that the backtest can be trusted. |
| 16:15 | **Summarise** | Build the day's summary (below), store it, push a short version to Telegram / the inbox. |
| Sunday 18:00 | **Weekly review** | Week totals, best/worst stocks, which regime it worked in, and a nudge if the strategy is drifting (see "Is it still working"). |

Each step is a row in a run log with its inputs and outputs, so "why did it pick X" is always
answerable from the UI.

## What the user configures (one "Autopilot" = one of these)

```
name            "Quality momentum, 5m EMA"
screen          https://www.screener.in/screens/<id>/<slug>/   (query text shown read-only)
universe        max 20 stocks · min avg daily turnover ₹5 cr · price ₹50-₹5,000 · NSE only
strategy        ema_cross · params fast=9 slow=21 atr_stop=1.5 ...   (from the engine's --list)
bars            5m
mode            paper → live    (live needs the guard below)
risk            capital ₹1,00,000 · max 15 positions/day · max ₹2,000 loss/day ·
                max qty/order · one position per stock at a time
schedule        pick 08:30 · summary 16:15 · weekly Sunday 18:00
notify          Telegram summary yes · only-if-something-went-wrong for Pick/Check
```

Two or more Autopilots can run side by side (different screens, different strategies); each is
its own engine service and its own summary, and the weekly review compares them.

**Live guard.** Switching an Autopilot to live requires: at least 20 paper trading days, the
paper-vs-shadow-backtest gap inside a set tolerance, the static IP check passing (Dhan's
Get Static IP vs the VM's IP), and a typed confirmation. Going back to paper is one click.

## The daily summary (what the user reads after work)

Top to bottom, in the order the questions get asked:

1. **One line:** "+₹1,240 on 11 trades, 7 won. Market: NIFTY +0.4%, VIX 13 (calm, trending)."
2. **What it was told to do:** the screen (name + query), the strategy and params, the risk
   limits - so the summary is readable months later without remembering the config.
3. **What it picked and why:** the 20 stocks from the screen, the ones dropped and the reason
   (illiquid, no Dhan id, ASM), the ones that traded.
4. **What it did:** every trade - entry, exit, reason (signal / stop / target / 15:15 square-off),
   P&L after costs. Each opens on the existing executions-on-candles chart.
5. **Paper vs backtest:** today's paper result next to today's shadow backtest, and the gap.
6. **What would have happened:** the stocks it picked but didn't trade, and what the strategy
   would have needed to enter them (not a recommendation, an explanation).
7. **Anything wrong:** screen login expired, a stock dropped, an order rejected, the engine
   restarted, a limit hit. Empty on a good day.

## Is it still working (the review page)

The user's actual question - "does this strategy do well in some periods and not others?" - is
answered by tagging every day and slicing by the tags:

- **Calendar:** P&L per day as a heatmap (the profile's year graph, reused), and an equity curve.
- **Regime:** each day tagged from NIFTY and India VIX - trend (up / down / flat by NIFTY vs its
  20-day average) × volatility (VIX low / normal / high). A table: P&L, win rate, trades and
  average trade per regime. "Works in calm uptrends, loses money when VIX > 18" is the kind of
  sentence this page exists to produce.
- **By weekday, by hour of entry, by stock, by exit reason.**
- **Drift:** rolling 20-day win rate and profit factor against the walk-forward expectation; a
  warning when they fall outside its range. Optional automatic **pause** (back to paper) when
  the drawdown passes a set limit.
- **The universe over time:** how many of today's stocks were also in last week's list. A screen
  that turns over completely every day is a different thing from one that is stable.
- **Two Autopilots compared** on the same days: equity, drawdown, correlation of daily P&L (the
  Trade Simulation page's correlation method, reused - daily P&L, shared days only).

Backtests from the strategy research stay on `/engine`; this page is about what the configured
pipeline actually did, day by day.

## Pages (design follows the emil design-engineering rules)

| URL | Screen |
|---|---|
| `/autopilot` | All Autopilots as cards: mode (paper/live), today's P&L, status of today's steps as five dots (Pick, Check, Hand over, Trade, Summary), next run. |
| `/autopilot/new` | A four-step setup: Screen (paste URL → preview of today's result) · Strategy (engine params, with the existing ⓘ help) · Risk · Schedule & notify. Ends on a dry run: "If this ran now, it would trade these 18 stocks". |
| `/autopilot/<id>` | **Today** (the summary above), **Days** (one row per day, opens that day's summary), **Review** (regimes, drift, comparisons), **Config** (with a history of config changes - every summary links to the config it ran under), **Log** (every step run with inputs/outputs). |

Design rules for these screens:
- The summary is a **reading** surface: numbers large and monospaced, labels small, one accent
  colour for the one thing that matters (today's P&L), no chrome. It should read like a note,
  not a dashboard.
- Step status dots update without motion; a failed step is red with its reason inline, never a
  toast that disappears.
- Opening a day's summary or a trade's chart: a side sheet (the same one the profile's full
  history uses), 300ms drawer curve, page stays visible behind.
- No animation on anything repeated (switching days with ← →, table sorting). Hover states only
  behind `@media (hover: hover)`. Press feedback (`scale(0.97)`) on buttons.
- Mockups go in `design/web-autopilot/` before any code, as with the sidebar and profile.

## Data model (new tables)

| Table | Holds |
|---|---|
| `autopilots` | Config above; `mode`; `armed` |
| `autopilot_config_history` | Every config change, with timestamp - summaries point at the version they ran under |
| `autopilot_universe` | Per day: the screen's full result (every row and column), what was kept, dropped and why. **This is the point-in-time universe**; never deleted automatically. |
| `autopilot_runs` | Per day per step: status, started/ended, inputs, outputs, error |
| `autopilot_days` | Per day: summary numbers, regime tags, paper result, shadow-backtest result, gap |

Trades themselves stay where they already are (engine reports / journal rows tagged with the
Autopilot id); the summary reads them, it doesn't copy them.

## Phases (each one usable on its own)

1. **Universe recorder.** Autopilot with screen + filters only. Runs Pick and Check daily and
   stores the snapshot. No trading. *Starts the point-in-time history on day one, which is the
   thing that takes longest to get.*
2. **Daily backtest.** Add strategy + params; after the close, backtest today's list on today's
   bars and write the summary (no engine on the VM yet). The summary page exists from here on.
3. **Paper on the VM.** Hand-over step writes the engine's symbol list; engine runs `PAPER=1`;
   Collect + paper-vs-shadow comparison. Needs the Oracle VM up.
4. **Review page.** Regime tags, calendar, drift warnings, auto-pause, compare Autopilots.
5. **Live.** Live guard, static IP check, small capital first (the earlier practice ladder:
   backtest → paper → tiny live).

## Open questions for the user

1. **Screens:** one screen per Autopilot, or allow two combined (e.g. a quality screen ∩ a
   momentum screen)? One is simpler and I'd start there.
2. **Ranking when a screen returns more than the cap:** the screen's own sort order (you control
   it on screener.in), or a Stoklore-side rank (e.g. turnover, relative strength)?
3. **Direction:** long only to start? Intraday shorts are allowed in cash, but long-only is the
   lower-risk default for this profile.
4. **Strategy:** the engine today has `ema_cross`, `zscore_mr`, `kalman_pair`. "High win rate,
   low risk" usually means a mean-reversion or pullback-in-trend entry with a tight stop, not a
   crossover. Do you want a new strategy written for this, or start with the existing ones?
5. **Summary time:** 16:15 on the day, or a single digest at a fixed evening time (e.g. 19:00)
   when you're actually free?

## Not in scope (deliberately)

- Polling the screen intraday, or using it as an entry signal.
- Anything faster than 5-minute bars, or more than ~20 symbols per strategy (the engine
  subscribes to one websocket per strategy; plenty for 20).
- Buying point-in-time fundamentals data. The recorder builds it for free, forward.
- An LLM deciding trades. The agent may *write* the summary's prose; numbers and decisions come
  from the engine and the rules above.

## Sources

- SEBI retail algo framework, effective 1 Apr 2026: [FYERS notice](https://fyers.in/notice-board/new-sebi-framework-for-retail-algo-trading-from-april-01-2026), [Zerodha Varsity](https://inthemoneybyzerodha.substack.com/p/sebi-algo-trading-changes-april-2026), [Tradejini](https://www.tradejini.com/blogs/what-sebis-new-algo-trading-rules-mean-for-you)
- Dhan: [static IP setup](https://dhan.co/support/platforms/dhanhq-api/how-to-add-static-ip-on-dhan-for-placing-the-algo-order-s/), [rate limits](https://dhan.co/support/platforms/dhanhq-api/what-are-the-api-rate-limits-for-dhan/), [orders per day](https://dhan.co/support/platforms/dhanhq-api/how-many-orders-can-i-placed-using-dhan-api/), [DhanHQ regulatory update](https://madefortrade.in/t/dhanhq-update-safer-participation-of-retail-investors-in-algo-trading-static-ip-mpp-rate-limits/61689), [Dhan Cloud exemption](https://dhan.co/support/platforms/dhanhq-api/is-a-static-ip-required-for-dhan-cloud/)
- screener.in: [terms](https://www.screener.in/guides/terms), [real-time price changelog](https://www.screener.in/docs/changelog/real-time-price/)
- Backtest bias: [survivorship vs look-ahead](https://dev.to/tradevodata/survivorship-bias-vs-lookahead-bias-the-two-silent-backtest-killers-pmm), [point-in-time fundamentals](https://dev.to/tradevodata/point-in-time-fundamentals-data-what-it-is-why-it-matters-and-how-to-choose-a70), [survivorship in NIFTY Smallcap 250](https://arxiv.org/pdf/2603.19380)
