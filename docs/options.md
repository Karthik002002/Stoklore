# Options

[← Back to index](README.md)

`/options` shows index option chains for **Nifty, Bank Nifty and Fin Nifty** from NSE's end-of-day
F&O files: the chain, open-interest analysis, volatility, a strategy builder, and an end-of-day strategy
backtester over open history you download on request. Live data is planned next.

## Using it

- **Pick the index** (Nifty / Bank Nifty / Fin Nifty) and an **expiry** chip (with days to expiry). Since
  Nov 2024 only Nifty has weekly expiries on NSE; Bank Nifty and Fin Nifty show monthlies.
- **End of day** picks the trading day. The latest is the default; the last ~6 weeks are kept.
- The **summary strip**:
  - spot;
  - the forward the options imply;
  - expiry, days to expiry and lot size;
  - ATM IV and the ATM straddle, with the ±% move it prices;
  - put-call ratio by OI (and by volume);
  - max pain;
  - total call and put OI.
- **Chain:**
  - Calls are on the left and puts on the right. The ATM strike is highlighted, in-the-money cells are tinted, and
    contracts that didn't trade that day are faded.
  - Columns: price, change, IV, OI (with a bar), change in OI, volume, and a buildup tag:
    - **LB** long buildup (price ↑, OI ↑);
    - **SB** short buildup (price ↓, OI ↑);
    - **SC** short covering (price ↑, OI ↓);
    - **LU** long unwinding (price ↓, OI ↓).
  - **Strikes** limits the ladder to ±10/15/25 around ATM, or All.
  - **Greeks** swaps in delta, gamma, theta (per day) and vega (per 1 IV point).
- **OI analysis:**
  - OI and change in OI by strike (calls vs puts, ±20 strikes);
  - for this expiry over the cached days: PCR, max pain vs spot, total OI;
  - a table of the biggest buildups near the money.
- **Volatility:**
  - the IV smile for the expiry (traded strikes only);
  - ATM IV over the cached days (the nearest expiry at least 2 days out);
  - the term structure (ATM IV per expiry).
- **Strategy builder:**
  - **Template…** fills a strategy around the ATM strike on the selected expiry:
    - long call / put;
    - bull and bear call/put spreads;
    - long/short straddle and strangle;
    - iron condor and iron butterfly;
    - call/put ratio spreads;
    - a call calendar, with its far leg on the next expiry.

    Or add calls, puts and futures one by one.
  - **Each leg:** buy/sell (click to flip), type, expiry, strike, lots, **entry** (defaults to that day's close
    or settlement price, so edit it to your own fill), and **IV** (used to value a leg before its expiry; editable).
  - **Summary:**
    - net credit/debit;
    - max profit and max loss at the first expiry ("Unlimited" when the payoff keeps sloping);
    - breakevens (with % from spot);
    - probability of profit;
    - P&L now or on the target date;
    - the combined Greeks: delta in ₹ per point, theta in ₹ per day, vega in ₹ per IV point.
  - **Payoff chart:**
    - a solid line at the first expiry, with profit shaded green and loss red;
    - a dashed line on the target date;
    - spot and breakeven markers, and hover for the P&L at any level.

    **Days forward**, **IV ±** and **Range** reshape it.
  - The legs are kept in the URL (`legs=…`), so a strategy survives a reload and can be shared as a link.
    Switching the index clears them.
  - No brokerage, taxes or margin.
- **Datasets** (in **Settings › Options**, below the rate; an old `/options?tab=datasets` link redirects there):
  history for the backtester, downloaded only when you ask:
  - **Open dataset** ([`rissin/nse-options-intraday`](https://huggingface.co/datasets/rissin/nse-options-intraday),
    its end-of-day part): every contract's close, settle price, volume and OI per day, from the exchange's F&O
    files. Nifty from 2001 and Bank Nifty from 2005, one file per index per year (about 150 MB for everything).
    Click years to select them (or **select missing**), then **Download** or **Delete**. A year re-published
    upstream shows **↻** and can be fetched again. There's no open Fin Nifty history.
  - **Exchange files:** the ~6 weeks the chain already caches, for all three indices.
  - **My sources:** any other dataset, added by link with **Add from URL**:
    - a Hugging Face dataset page (or a folder `…/tree/main/<path>`, or one file `…/blob/…` / `…/resolve/…`);
    - a Zenodo record (`zenodo.org/records/<id>`);
    - a GitHub repo, folder or file;
    - any direct `https://` link to a `.parquet`, `.csv` or `.csv.gz` file.

    **List files** shows the data files with sizes, the licence (amber when unknown, flagged when non-commercial)
    and whether the dataset is gated. Filter (e.g. `NIFTY 2024`), tick files, then **Preview** reads the first
    one: 20 rows and the columns, with the mapping guessed from the header names. Fix any wrong column; date,
    expiry, strike, CE/PE and close are required. Settle, volume, OI, spot and granularity are optional, and
    without an underlying column you pick the index. **Add** downloads the files, converts each to one row per
    contract per day (minute data is rolled up: last close, summed volume) and reports the rows kept and dropped.

    Each source then has **Check for updates** (upstream sizes and version), **Sync** (fetches changed files),
    **Edit mapping** (re-converts without downloading again), **Rename**, **Disable** (hidden from the backtester,
    files kept), **Export** (the definition as JSON, without the data) and **Delete**. **Import** adds an exported
    definition and downloads it again. Enabled sources appear in the backtest's **Data** picker.
- **Backtest:** one trade per expiry cycle.
  - **Data** (open dataset, exchange files or one of your sources; **Manage datasets** beside it opens Settings ›
    Options) and an optional **From / To** range; the default is everything installed.
  - **Expiry:** every listed expiry, or the last one in each month.
  - **Enter N days before:** the first trading day on or after expiry − N calendar days, at the close.
  - **Legs:** buy/sell, call/put, strikes from the ATM (+ is higher, so −2 is a put two strikes below), and lots.
    Templates: short straddle/strangle, iron condor/fly, long straddle, bull call and bear put spreads.
  - **Exits**, checked on each later close in this order:
    1. stop, as a % of the net premium;
    2. target, as a % of the net premium;
    3. max days held;
    4. otherwise, cash settlement at intrinsic value on expiry day.
  - **Costs:**
    - slippage % on every entry and early exit;
    - ₹ per order per leg (settlement is free);
    - lot size (one value for every year);
    - min volume (a cycle is skipped when a leg barely traded on the entry day).
  - **Results:**
    - trades and skipped cycles;
    - win rate, net P&L after costs, expectancy;
    - average win and loss, max drawdown, best and worst trade;
    - P&L by year;
    - an equity and drawdown chart;
    - every trade, with its legs, fills and worst daily mark.

    The form is remembered in this browser.
- **Settings › Options:** the **risk-free rate** used for IV and Greeks. Set it to the latest 91-day T-bill
  cut-off yield; the default is 5.5%. The same tab manages the datasets (above).

Everything is in the URL (`/options?u=BANKNIFTY&expiry=2026-12-29&tab=oi&date=2026-11-26`), so a reload or a
shared link lands on the same view. The command palette lists the page and each tab.

## How it works

- **Data:** NSE's daily F&O bhavcopy (`BhavCopy_NSE_FO_…_F_0000.csv.zip`, the UDiFF format), one file per
  trading day.
  - Only index options and futures for the three indices are kept, in `local_data/fo_bhavcopy/<date>.csv.gz`
    (gitignored, never the database).
  - The first visit fetches the last ~6 weeks in the background (about 30 requests, 2.5s apart; the page shows the
    progress). After that, a background loop fetches each evening's file after 7 pm IST.
  - A day with no file (a holiday) is remembered as empty and never asked for again.
  - Code: `app/core/fo_bhavcopy.py`.
- **Price of a contract:** its close if it traded that day. Otherwise it's NSE's settlement price: an
  untraded contract's "close" is its last trade, which can be weeks old.
- **Forward:** taken from put-call parity at the strike where the traded call and put are closest,
  `F = K + e^(rT)(C − P)` (the VIX method). This folds in dividends and carry the way the market prices them.
  Using plain spot would make call IV and put IV disagree at the same strike. It falls back to the same-expiry
  future, then to spot grown at the rate.
- **IV:** Black-76 on that forward, solved per contract (Newton's method, then bisection). Time is calendar days
  from the close to expiry ÷ 365. There's no IV on expiry day or for a price at or below intrinsic value.
- **Greeks:**
  - delta: spot delta, `N(d1)` for calls and `N(d1) − 1` for puts;
  - gamma: per point;
  - theta: per calendar day;
  - vega: per 1 IV point.
- **Max pain:** the expiry price at which the total intrinsic value of all open calls and puts is smallest.
- **OI:** NSE reports it in shares (contracts × lot). Divide by the lot size for contracts.
- **Strategy maths:** `frontend/src/lib/optionsMath.ts` holds the same Black-76 pricing as the backend, so a leg
  entered at the close and valued now shows about ₹0. Details:
  - **Valuation:** before the first expiry, legs are valued at their IV with the time left; at the first expiry, the
    near legs sit at intrinsic value and later legs keep their time value (so a calendar curves).
  - **Unlimited:** the payoff still slopes by more than 2% of the biggest leg's quantity far above spot. Otherwise max
    profit/loss is taken over spot ±60% plus every strike exactly.
  - **Probability of profit:** the lognormal chance that the first-expiry P&L is above 0, at the ATM IV. It's an
    estimate, because real moves have fatter tails.
  - **Self-check:** `node frontend/src/lib/optionsMath.selfcheck.ts`.
- **Backtest engine** (`app/core/options_backtest.py`, pure, run it for its self-check):
  - **No look-ahead:** the ATM comes from the entry day's own chain. That's spot when the file has it, else the
    put-call-parity forward of the traded strikes (the open dataset has no spot).
  - **Marks:** the close if the contract traded, else the settle price. On expiry day the settle column holds the
    index's settlement (or 0 in old files), so a leg settles at intrinsic value against that, falling back to parity.
  - **Missing data:** a day with no price carries the last one forward and is counted. A cycle whose data ends
    before its expiry is skipped as incomplete.
  - **Data:** `app/core/options_datasets.py` downloads to `local_data/options_data/rissin/<INDEX>/<YEAR>.parquet`
    (gitignored, size-checked) and reads it with DuckDB. Only huggingface.co is fetched.
  - **Custom sources** (`app/core/options_sources.py`, run it for its self-check):
    - Definitions are kept in `local_data/options_data/custom/sources.json`, and data in `custom/<id>/raw` and
      `custom/<id>/norm`. No database table is used.
    - Conversion is DuckDB SQL over the mapped columns. Dates can be ISO, `02-Jan-2025`, `20250102`, epoch
      seconds or ms, or tz-aware timestamps (all read as IST). CALL/PUT/C/P become CE/PE.
    - A row is dropped and counted when its date, expiry, strike or type is missing, its price is ≤ 0, its
      volume is negative, or its expiry is before its date.
    - **Safety**, since the server fetches the link: https only. Every host and redirect hop must resolve to a
      public address (private, loopback and link-local are refused). Caps are 2 GB per file and 10 GB per
      source. Files are only parsed, never executed.
- **Code:** `app/core/options_math.py` holds the pure functions; run it for its self-check.
  `app/routers/options.py` holds the endpoints:
  - `/api/options/status`;
  - `/api/options/underlyings`;
  - `/api/options/chain`;
  - `/api/options/history`;
  - `/api/options/term`;
  - `/api/options/datasets` (GET; `download` POST; `{index}/{year}` DELETE);
  - `/api/options/sources` (GET, POST; `resolve` and `preview` POST; `{id}` PATCH and DELETE; `{id}/check`
    and `{id}/sync` POST);
  - `/api/options/backtest` (POST);
  - `/api/settings/options`.

## Limits

- **End of day only:** no live chain yet.
- **History** on the chain pages is the last ~6 weeks. Longer history is for the backtester only, via Datasets.
- **The backtest is end of day:** a stop hit during the day and recovered by the close isn't seen, and every
  entry and exit is at a close. The open dataset ends mid-2026 and the exchange files start ~6 weeks back, so
  there's a gap between them; each run uses one source, never a silent mix.
- **The backtest uses one lot size for every year** (the open dataset has none), so ₹ figures for old years
  are at today's lot. Points per trade are exact.
- **Not in the backtester yet:**
  - file uploads and zip archives (links to .parquet / .csv / .csv.gz work);
  - tokens for gated Hugging Face datasets;
  - Hugging Face folders of more than 1000 files (only the first page is listed);
  - presets for layouts with the expiry in the file path or strikes written as "ATM+10";
  - the exchange's pre-July-2024 file layout;
  - strike selection by delta or premium;
  - parameter sweeps;
  - sending results to Monte Carlo;
  - "Backtest this" from the builder;
  - statutory charges itemised (one ₹-per-order figure stands in).
- **IV and Greeks won't match a broker's to the decimal.** Each picks its own rate, forward and time convention.
- **Stock options** aren't covered yet.
