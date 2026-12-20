# Autopilot

`/autopilot` (sidebar: **Automate › Autopilot**; the trading-day rail's Evening phase). Each
trading day, a screener.in screen, or your watchlists plus any stocks you pick by hand, picks the stocks, an engine strategy trades them, and an evening
summary says how it went. It is built for someone with a day job: everything runs on the server's
clock, and the page shows what happened.

## The day (IST)

| When | Step | What it does |
|---|---|---|
| `schedule.pick` (default 08:30) | **Pick** | Reads the source. A **screen** is re-run on screener.in with your login (Settings › Screener). **Watchlists & stocks** reads every watchlist picked as it stands that morning (so edits carry into the next pick), merges them in the order picked, then adds the hand-picked stocks - each stock once. A deleted list among others is skipped and named in the step's note; the step fails only when every list is gone and no stocks were picked by hand. A config saved with one watchlist loads as a one-list pick. |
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

- **List**: one row per Autopilot: the latest day's P&L, a bar per day for the last 30 days, and whether it is running normally or has things to fix.
- **New / Edit**: every setting on one page (Stocks, Strategy, Risk and mode, Schedule) with Save always in view. `?section=` opens at a section, `?json=true` opens the JSON view.
  - Beside the form, **What it will do** says the config in a sentence and **If it picked now** lists the stocks it would keep and why others are dropped. With watchlists it follows the form as you change it. A screen is only fetched from screener.in when you press **Check**.
  - **Stocks**: a screener.in screen, or any number of watchlists plus single stocks, then cap, ranking, turnover floor and price band.
  - **Strategy**: the engine's strategies, with their params grouped into when to buy, when to sell and how much (by name, `paramGroup`), and ⓘ help on each. `pullback_long` also gets a picture whose stop and target lines follow the settings.
  - **Risk and mode**: Live stays locked until there are 20 paper days.
  - **Form / JSON** (top right): the whole config as editable JSON. A valid edit applies to the form as you type (an invalid one says why and blocks saving). **Copy** and **Download** export it; **Load a file…** or pasting imports one. Keys a file lacks take the defaults, and the server checks every field on save.
- **Detail** tabs (`?tab=`, `?day=` for a specific day). **Pick stocks now**, **Sum up now**, copy as JSON and delete are under **More**.
  - **Today**: the day's P&L, its problems with the button that fixes each, and one timeline: when it picked and summed up, then every picked stock with its trades. In paper or live the solid bars are the engine's own fills and the outlined ones the backtest. ← → or the day bars move between days.
  - **Days**: a calendar with week totals and CSV export. Clicking a day shows it at the side without leaving the tab; ← → work here too.
  - **Review**: a plain verdict, which says "too early" until 20 days; the running total with config changes marked; the average day by market (NIFTY trend × VIX) and by weekday. A cell is coloured only from 3 days.
  - **Config**: the settings in words, each with an Edit link to its section, and every saved version with what the days it picked made. **Go back to this** saves an old version's settings as a new version. It keeps the name and never switches into live.
  - **Log**: one line per day that opens into its steps, with a **Problems only** filter.
  - **Tune**: tries many parameter values on past days - see below. `?run=` opens one run, `?run=new` the form.

A run opened from here (`/engine/runs/<id>`) has one back button, to its Autopilot day, with a plain Algo engine link beside it.

## Problems

A failed step is a problem, and so are three things the steps themselves report as "ok" or "skipped" (`day_alerts`):

- **A picked stock had no bars for the day**, so the backtest couldn't trade it. This is read from the run's coverage (`no_bars`). **Update bars and run again** repeats the evening: it tops up the bars, backtests and sends the summary again. It is also named in the Telegram summary, and counts as a problem for the "only problems" setting.
- **The summary never reached Telegram.**
- **The list never reached the engine**: too late for the 09:05 start, or no VM set.

Re-running an old day's evening uses the config that picked that day's stocks, not today's, so its result stays with the version that earned it. To try new settings on today's list, pick again first. Stocks are never re-picked for an older day, because a source read now can't say what it held then.

## Tune

Give the strategy's settings several values and see which would have worked better than the ones the Autopilot has now. It never changes the Autopilot by itself.

- **Values**: each setting starts at the Autopilot's value. Type `10, 15, 25` or a range `10:30:5` (from:to:step; minutes for a time, so `1330:1430:30` is 13:30, 14:00, 14:30). One value stays fixed. **Suggest** offers a few around the current one. `max_open` comes from Risk and can't be tuned.
- **Every combination** tests them all; **One at a time** changes one setting and keeps the rest as they are now. The side panel counts them before you run. The limit is the engine's 20,000. Sets where `fast` isn't below `slow` are left out, and the Autopilot's current values always run too.
- **Form / JSON**: the same run as JSON. A setting takes a number, a list or a range; `combine` is `every` or `one_at_a_time`:
  ```json
  { "name": "Stops", "strategy": "pullback_long", "combine": "every",
    "params": { "fast": [10, 15, 20], "slow": "40:60:10", "atr_stop": 2 },
    "test": { "days": 60, "keep_back": 10 } }
  ```
- **Days**: the last N complete trading days. The newest few are kept back: the winner is chosen without them, then every set is traded on them too. Earlier bars only warm the indicators up.
- **Stocks**: those the Autopilot would pick now, all traded together as one portfolio with one best set (for separate values per stock, use Auto-tune on `/engine`). Using today's list for past days is hindsight, so results look a little too good.
- **Result**: a verdict, a grid of the average result for each pair of settings, and the ranking by profit after costs with your current values marked. It only says "a better set was found" when the best one made money, traded at least 30 times, and made money and beat your values on the unseen days. Sets that never traded rank last.
- **Use…** saves a set into the Autopilot after a confirmation. It is a new version in Config, so you can go back.

With a fixed quantity, profit is in rupees per share count, so an expensive stock weighs more than a cheap one. Set `risk_rs` to give each trade the same risk.

Testing on every new evening's picks is not built yet.

## Why the universe is recorded, not re-run

This applies to both sources: a screen re-run today returns today's companies, and a watchlist is whatever it holds today. Backtesting last year on today's screen picks
stocks with hindsight (look-ahead and survivorship bias). Autopilot saves each morning's list in
`autopilot_days.universe`, so after a few months it has its own point-in-time history.

## Code

- `app/core/autopilot.py`: every decision, written as pure functions. It covers config validation, the stock filter and ranking, the engine env file, the regime tag, day numbers, the summary line, the day's problems, results per config version and the review. Check it with `.venv/bin/python tests/autopilot.selfcheck.py`.
- `app/services/autopilot.py`: the steps and `tick()`, called from the workflow scheduler's minute loop (`app/services/jobs.py`). Each half runs in its own thread.
- `app/routers/autopilot.py`: `/api/autopilots*`.
- Tune: `app/core/autopilot_tune.py` (rules, combinations, day split, ranking; `tests/autopilot_tune.selfcheck.py`), `app/services/autopilot_tune.py` (loads bars, one engine `--sweep` per stretch of days, on its own thread), `app/routers/autopilot_tune.py` (`/api/autopilots/{id}/tune*`), `frontend/src/autopilot/AutopilotTune.tsx` and `frontend/src/lib/autopilotTune.ts` (`autopilotTune.selfcheck.mjs`). Each run is a file, `<engine folder>/runs/autopilot/<autopilot id>/tn-*.json`, not a database row.
- Tables in `app/core/db.py`:
  - `autopilots` holds the config as JSONB.
  - `autopilot_config_history`
  - `autopilot_days` holds one row per day: universe, drops, steps, both results, regime and summary.
- Frontend in `frontend/src/autopilot/`: `Autopilot.tsx` (list and detail tabs), `AutopilotSetup.tsx` (new / edit), `parts.tsx` (what they share). Design mockup: `design/web-autopilot/redesign.html` (git-ignored).
- Strategy `pullback_long` (in the engine repo, `src/strategies/pullback_long.hpp`). It is long-only: it buys a dip to the fast EMA in an uptrend with an RSI floor, then exits on an ATR stop or an R-multiple target, at most `per_day` entries per stock, and is flat from 15:00. It has not been shown to be profitable yet. Sweep and auto-tune it on `/engine` before trusting it with paper.

## Not built yet

- The Sunday weekly review message.
- A static IP check against Dhan.
- A "Use in Autopilot" button on auto-tune results.
