# Autopilot

`/autopilot` (sidebar: **Automate › Autopilot**; the trading-day rail's Evening phase). Each
trading day, a screener.in screen or one of your watchlists picks the stocks, an engine strategy trades them, and an evening
summary says how it went. It is built for someone with a day job: everything runs on the server's
clock, and the page shows what happened.

## The day (IST)

| When | Step | What it does |
|---|---|---|
| `schedule.pick` (default 08:30) | **Pick** | Reads the source. A **screen** is re-run on screener.in with your login (Settings › Screener). A **watchlist** is read as it stands that morning, so edits to the list carry into the next pick. A watchlist that has been deleted fails the step. |
| right after | **Check** | Keeps NSE stocks only. Drops anything under the turnover floor (20-session average from NSE's bhavcopy) or outside the price band, and, in paper or live, anything without a Dhan security id. Ranks by the source's own order (the screen's, or the watchlist's) or by turnover, then caps. Every drop is saved with its reason. |
| right after, before 09:00 | **Hand over** | Paper or live only. Over ssh it writes `/var/lib/algo/<strategy>/autopilot.env` (SYMBOLS, PARAMS, BAR_SECONDS, PAPER, MAX_LOSS, MAX_QTY, MAX_ORDERS) on the VM in Settings › Algo engine. The engine's `algo@.service` reads it after its base env and starts at 09:05. A failed hand-over leaves yesterday's file in place, and the day says so. |
| 09:05–15:15 | Trade | The engine on the VM (not Stoklore). |
| `schedule.summary` (default 16:15) | **Collect** | Paper or live only. Syncs the VM's reports and reads `<strategy>-paper|live-<day>.json`. |
| right after | **Backtest** | Runs the shadow backtest: today's list on today's bars. It loads the week before as warm-up and passes `--trade-from=<09:15 today>`, so only today's entries count. The bars are topped up first. The run is a normal engine run (`/engine/runs/<id>`). |
| right after | **Summary** | Tags the market (NIFTY against its 20-day average × India VIX: <13 calm, >18 nervous), writes one paragraph, files it in Alerts and sends it to Telegram (per the Autopilot's setting). |

- It only runs on NSE trading days, using the same holiday master as workflows.
- If the server was asleep at the pick time, the step catches up when it wakes. A hand-over after 09:00 is skipped, because the engine has already started.
- A step that has run, even one that failed, is not retried by the clock. **Pick now** and **Sum up now** re-run a half on purpose.

## Modes

- **Backtest only** (the default): pick and an evening backtest. Nothing is sent to the VM.
- **Paper**: the list goes to the engine, which paper trades it. The summary compares paper with the backtest of the same list. The gap is the cost of real fills.
- **Live**: only from an existing Autopilot, and only with:
  - 20 recorded paper days, and
  - typing `GO LIVE`.

  Dhan also needs the server's static IP registered (SEBI rule from April 2026). Stoklore can't check that, so do it before going live.

Only one Autopilot per strategy can be in paper or live at a time, because they would overwrite each other's file on the VM.

**Auto-pause** (Risk): once the running drawdown passes the limit, the Autopilot pauses and an empty list goes to the VM, so the 09:05 start trades nothing. Pausing by hand does the same.

## Pages

- **List**: one card per Autopilot. It shows the latest day's P&L, step dots, the next pick time and a cumulative sparkline.
- **New / Edit** (4 steps):
  - **Stocks**: a screener.in screen URL or a watchlist, then cap, ranking, turnover floor and price band. **Try it** runs the source through the filters without saving anything.
  - **Strategy**: the engine's strategies, with ⓘ help per param.
  - **Risk**
  - **Schedule**: includes a dry-run sentence.
- **Detail** tabs (`?tab=`, `?day=` for a specific day):
  - **Today**: P&L, step strip, trades from the shadow backtest, paper vs backtest, failures, and picked and dropped stocks. Use ← → to move between days.
  - **Days**: one row per day.
  - **Review**:
    - totals and drawdown
    - best and worst market conditions (cells with 3+ days)
    - a trend × VIX grid and weekday bars
    - rolling 20-day win rate
    - the average paper/backtest gap and day-to-day list overlap
  - **Config**: the current config, plus a history of every saved change.
  - **Log**: every step with its outcome.

## Why the universe is recorded, not re-run

This applies to both sources: a screen re-run today returns today's companies, and a watchlist is whatever it holds today. Backtesting last year on today's screen picks
stocks with hindsight (look-ahead and survivorship bias). Autopilot saves each morning's list in
`autopilot_days.universe`, so after a few months it has its own point-in-time history.

## Code

- `app/core/autopilot.py`: every decision, written as pure functions. It covers config validation, the stock filter and ranking, the engine env file, the regime tag, day numbers, the summary line and the review. Check it with `.venv/bin/python tests/autopilot.selfcheck.py`.
- `app/services/autopilot.py`: the steps and `tick()`, called from the workflow scheduler's minute loop (`app/services/jobs.py`). Each half runs in its own thread.
- `app/routers/autopilot.py`: `/api/autopilots*`.
- Tables in `app/core/db.py`:
  - `autopilots` holds the config as JSONB.
  - `autopilot_config_history`
  - `autopilot_days` holds one row per day: universe, drops, steps, both results, regime and summary.
- Frontend: `frontend/src/autopilot/Autopilot.tsx` (list, setup, detail). Design mockup: `design/web-autopilot/autopilot.html` (git-ignored).
- Strategy `pullback_long` (in the engine repo, `src/strategies/pullback_long.hpp`). It is long-only: it buys a dip to the fast EMA in an uptrend with an RSI floor, then exits on an ATR stop or an R-multiple target, at most `per_day` entries per stock, and is flat from 15:00. It has not been shown to be profitable yet. Sweep and auto-tune it on `/engine` before trusting it with paper.

## Not built yet

- The Sunday weekly review message.
- A static IP check against Dhan.
- A "Use in Autopilot" button on auto-tune results.
