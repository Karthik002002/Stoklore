# Options on the Stoklore webapp - plan

Status: **phases 1, 2 and 3 (first cut) built** (EOD chain, OI analysis, volatility, Settings › Options rate;
strategy builder; EOD backtester on the `rissin` daily files or the cached exchange files, with a Datasets tab
to download/delete years; see [docs/options.md](docs/options.md)). Custom URL sources built (Hugging Face / Zenodo / GitHub / direct,
preview + mapping, update checks, export/import; definitions in a JSON file, not a DB table). Still open from
2A/3: uploads, zip, gated-dataset token, path/relative-strike presets, legacy bhavcopy by range, Zenodo, delta/premium strike selection, sweeps, Send to Monte Carlo,
"Backtest this", itemised charges, saved strategies.

**Decisions (28 Nov 2026):**
- **Underlyings:** Nifty, Bank Nifty and Fin Nifty first. F&O stocks come later.
- **History:** no fixed backfill. History comes from **open datasets** the user picks and downloads on request,
  shown in a Datasets UI, plus **custom datasets** the user uploads (§2A).
- **Live data:** both paths. A **free** path (NSE public data, EOD + best-effort live) and **broker** paths: Dhan
  Data API (₹499/mo, live Greeks) plus other brokers already connected to Stoklore (Kite). The user picks the source
  per page; it falls back to free (§1A).
- **Risk-free rate:** the 91-day T-bill rate, an editable number in Settings.
- **Stock options and physical settlement:** deferred, because stocks are out of the first scope.
Scope: NSE index and stock options (F&O) on a new, separate page, `/options`. It should give the depth the
stock pages give (overview, chart, data, links), plus an **options strategy backtester**.

---

## 0. What already exists and gets reused

| Existing piece | Where | Reused for |
|---|---|---|
| NSE daily bhavcopy fetch + local cache (throttled backfill, holiday markers, gzip per day) | `app/core/bhavcopy.py` | The same pattern for the **F&O bhavcopy**, the base data source for everything below |
| Dhan scrip master + order building | `app/core/dhan_orders.py` | Instrument ids for F&O contracts; later paper/live option orders |
| Kite login (holdings today) | `app/core/kite.py`, `app/routers/kite_auth.py` | An optional live data source later (₹500/mo Kite Connect) |
| Paper trading, live trading | `app/core/paper.py`, `/paper`, `/live` | Option legs as paper trades (phase 4) |
| Trade journal + Monte Carlo simulation | `manual_trades`, `/backtesting`, `/simulation` (`tradeSimulation.js`) | Backtest results feed the existing Monte Carlo, with no new simulation engine |
| Stock price card, chart, `StockDetail` | `frontend/src/StockDetail.tsx`, `PriceChart.tsx` | The underlying's header on `/options`; an "Options" link from F&O stocks |
| Scans, alerts | `/scans`, `/alerts` | OI buildup / IV scans and OI/PCR/IV alerts (phase 4) |

---

## 1. Data sources

| Source | Gives | Cost | Use |
|---|---|---|---|
| **NSE F&O bhavcopy** (EOD archive, `nsearchives.nseindia.com`) | Every contract daily: OHLC, settle price, OI, change in OI, volume, value; also the expiry list and lot size per contract | Free, one file/day | **Foundation.** Chain (EOD), OI analysis, expiry/lot metadata, the **whole EOD backtester** |
| **NSE website option-chain JSON** (`/api/option-chain-indices`, `/api/option-chain-equities`) | Live chain: OI, ΔOI, IV, volume, bid/ask, LTP (no Greeks) | Free, unofficial | Phase 2 live view, best-effort. Needs a cookie warm-up; cloud IPs get blocked. Personal use from a home machine only. |
| **Dhan Data API** | Live chain *with* Greeks + IV; expired-options data | ₹499/mo | Optional upgrade (Settings), live Greeks; maybe intraday backtests (see §6.7) |
| **Kite Connect** | Live WebSocket, historical candles | ₹500/mo | Optional, already partly wired |
| Upstox / Angel One SmartAPI / ICICI Breeze | Option chain, reportedly free with an account | Free (unverified) | Later, only if needed |
| NSE Data & Analytics licence | Official feeds | ₹1,00,000+/yr | Only if Stoklore ever *serves* data to others; not needed for a self-hosted personal app |

**Rules to design around (SEBI, Nov 2024 to Feb 2025):**
- **Weekly expiries:** only **Nifty** keeps weekly expiries on NSE; Bank Nifty and other index weeklies are gone.
  Expiries always come from the bhavcopy, never from weekday arithmetic (exchanges move expiry days and shift for holidays).
- **Lot sizes:** raised and revised periodically, and long-dated contracts can carry odd lots. **Never hard-code;** read
  each contract's lot from that day's file.
- **Expiry-day margin:** no calendar-spread margin benefit on expiry day, and +2% extreme-loss margin. This matters
  only for margin estimates.

**Format note:** NSE moved its bhavcopies to the UDiFF format in July 2024. The F&O parser handles both the old
(`fo<DD><MON><YYYY>bhav.csv.zip`) and the new UDiFF columns, so history before mid-2024 can be backfilled.

---

## 1A. Data source selection: free and broker side by side

A small provider interface in `app/core/options_sources/`, with one module per source. All return the same chain
shape: `{ as_of, source, spot, expiry, rows:[{strike, ce:{ltp, oi, doi, vol, iv?, greeks?, bid?, ask?}, pe:{…}}] }`.

| Provider | Kind | Needs | Gives |
|---|---|---|---|
| `nse_eod` | free | nothing | EOD chain from the F&O bhavcopy (always available, the fallback) |
| `nse_live` | free | nothing (home IP) | Live chain, no Greeks (computed by §3); best-effort, 15s cache |
| `dhan` | broker, paid | Dhan Data API token (₹499/mo), set in Settings → Brokers | Live chain with IV + Greeks; expired-options data for history (§6.7) |
| `kite` | broker | the existing Kite Connect login (₹500/mo app) | Live quotes for chosen strikes (Kite has no chain endpoint, so we build the chain from instruments + batch quotes), plus historical candles |
| later: `upstox`, `angel`, `breeze` | broker, reportedly free | account + API key | Option chain; added only if needed |

**UI:**
- a **Source** picker on `/options`: Auto / Free (NSE) / Dhan / Kite;
- a badge showing what is actually in use;
- the reason when it falls back (e.g. "Dhan token expired, showing NSE live").

**Auto order:**
1. a connected paid broker;
2. free live;
3. EOD.

**Credentials:** stored the way the existing Kite/Dhan credentials already are, and never sent to the browser.

## 2. Data model

**Contract identity:** `(underlying, expiry, strike, CE|PE)`, plus `FUT` rows for futures. The lot size belongs
to the contract **on that day**, not to the underlying.

**Storage** (same approach as the equity bhavcopy: files, not the DB):
- `local_data/fo_bhavcopy/YYYY-MM-DD.csv.gz` holds the day's option + futures rows, trimmed to the needed columns
  (symbol, instrument, expiry, strike, type, open, high, low, close, settle, OI, ΔOI, volume, value, lot).
- `local_data/fo_bhavcopy/index/<UNDERLYING>.parquet` (or `.csv.gz`) is built from the daily files: one row per
  contract per day for fast chain/backtest reads. It is rebuilt incrementally each evening.
- Spot/underlying closes come from the existing equity bhavcopy (stocks) and index history (indices).
- `local_data/options_snapshots/` is phase 2: intraday chain snapshots we save ourselves (every N minutes during
  market hours). This is the only way to get intraday OI/straddle charts and, over time, our own intraday history.

**DB:** nothing for phases 1 to 3 except saved strategies/backtests (new tables, see §6.6). Journal changes in
phase 4 go through a migration, **tested on a scratch database only, never the live journal** (CLAUDE.md).

**Size check:** a full F&O day is roughly 40-90k rows. Trimmed and gzipped it is a few MB/day, so a few GB for
5 years of everything. To keep it small, either store only chosen underlyings (Nifty, Bank Nifty, Fin Nifty,
F&O stocks later) or drop zero-volume far-OTM rows.

---

## 2A. Datasets: open data on request, plus custom uploads

History doesn't come from a fixed backfill. The user picks datasets on a **Datasets** screen
(`/options?tab=datasets`, also linked from Settings → Options), downloads them on request, and the chain history,
volatility charts and backtester read whatever is installed. Users can also bring their own data.

### Catalogue (curated, shipped as `app/core/options_datasets/catalogue.json`)

| Dataset | Covers | Granularity | OI / IV | Size | Licence | Fetch |
|---|---|---|---|---|---|---|
| **Hugging Face `rissin/nse-options-intraday`** ([page](https://huggingface.co/datasets/rissin/nse-options-intraday)), **recommended default** | **EOD:** Nifty 2001→2026, Bank Nifty 2005→2026 (from NSE bhavcopy). **1-minute:** Nifty 2022→, Bank Nifty 2023→, Sensex 2024→ (collected via a broker's historical API) | 1d **and** 1-minute in one schema (`granularity` column) | EOD: OI ✓ + settle price. 1-min: OI empty. IV computed | ~2.5 GB, 62 parquet files, **one per underlying per year** (`historical_daily/NIFTY/NIFTY_2010.parquet`, `upstox_intraday/NIFTY/NIFTY_2025.parquet`) | "other": redistribute per the source providers' terms; personal use | Anonymous `resolve/main/<path>`, **per underlying per year**, so a user can take e.g. Nifty EOD 2015–2026 (~small) without the 1-minute files |
| **NSE F&O bhavcopy** (official archive) | All F&O; we keep Nifty, Bank Nifty, Fin Nifty | EOD, per contract | OI ✓, IV computed | ~MBs/day trimmed | NSE public reports, personal use | By date range, throttled. Legacy CSV until May 2024, UDiFF from Jul 2024 (both parsed). [Circular](https://nsearchives.nseindia.com/content/circulars/INVG61292.pdf) |
| **Zenodo: Nifty spot, futures and options 1-minute, 2017–2020** ([record](https://zenodo.org/records/10899828)) | Nifty only, expired strikes included | 1-minute OHLCV | no OI, IV computed | ~320 MB zip | **CC0** | Direct download, no account |
| Hugging Face `thetrademarkk/india-index-options-1m` ([page](https://huggingface.co/datasets/thetrademarkk/india-index-options-1m)) | Nifty, Bank Nifty (+ Sensex), ~May 2021 → 2026 | 1-minute OHLCV | OI listed but not in the shown schema (check on import) | ~4 GB, one parquet per expiry | **CC BY-NC 4.0** (non-commercial) | Anonymous `resolve/main/…parquet` URLs, **per underlying and per expiry**, so a user can fetch just one year or one expiry |
| GitHub `aeron7/nifty-banknifty-intraday-data` | Nifty / Bank Nifty, 2012–2023 (contents unclear) | 1-minute | OI mostly 0 | unknown | MIT (README) | **Not in v1.** Undocumented layout, gaps; reconsider after inspecting it |

Notes on the catalogue:
- **`rissin/nse-options-intraday`:**
  - Its card and files disagree slightly on date ranges and size. The importer reports **coverage actually found**,
    not the card's claims.
  - Its daily data has many zero-price rows for illiquid old strikes (treated as "no trade", not as zero).
  - It contains `FAKEIDX` and `kotak_live` files that aren't documented; these are hidden from the picker.
  - Since its EOD data is NSE-derived, it is the quickest way to get 20+ years of Nifty/Bank Nifty EOD history
    without hitting NSE's archive day by day.
- **Seen on Hugging Face but not in the catalogue** (they can still be added by URL, below):
  - `artist-23/nifty-options-data`: Nifty 1-minute 2020–2025 with IV and spot. No card or licence, and strikes are
    relative ("ATM+10").
  - `manishbaliii/nifty-options-data`: Nifty 1-minute 2024–2026. No card or licence.
  - `codepyx23/india-index-options-1m` and `Pavan2pk/nse-options-intraday`: mirrors of catalogue entries.
- **Fin Nifty options:** no open dataset was found anywhere on Hugging Face.

Not included:
- **Kaggle:** no relevant index-options dataset was found, and downloads need an account token.
- **Fin Nifty intraday:** no open dataset exists. It stays EOD-only unless a broker source (Dhan expired-options
  data, or Kite historical via the user's own login) fills it in; that is "broker history" in §1A.

Each catalogue entry records:
- the URL(s) and expected size/checksum where published;
- the licence text and a short licence badge;
- coverage (underlyings, date range, granularity, fields present);
- an **adapter**: the module that converts the dataset to our normalised format.

Updating the catalogue is a code change (reviewed), never something fetched and trusted at runtime.

### Normalised storage (`local_data/options_data/<dataset>/…`)
- **EOD:** `eod/<UNDERLYING>/<YYYY>.parquet`, one row per contract-day:
  `date, expiry, strike, type, open, high, low, close, settle?, oi?, doi?, volume, lot?`.
- **Intraday:** `min/<UNDERLYING>/<EXPIRY>.parquet`, one row per contract-minute:
  `ts, expiry, strike, type, open, high, low, close, volume, oi?`.
- **Spot:** the underlying series alongside, from the dataset if it has one, else from our index history.
- A `manifest.json` per installed dataset records: source, licence, version/date downloaded, coverage actually
  found (per underlying: first/last date, days present, minutes per day), row counts, and validation warnings.

### Datasets UI
- **Catalogue cards:** name, coverage, granularity, size, a licence badge (CC0 / CC BY-NC "non-commercial" /
  NSE "personal use"), and **Download**. Large datasets offer a picker (underlying, years or expiries) with an
  estimated size before starting.
- **Downloads:** a background job with a progress bar, resume after interruption, size/checksum check, then a
  convert-to-normalised step, then a validation report. Disk usage is shown, with a delete per dataset.
- **Coverage view:** per underlying, a calendar strip of which days and which granularity are installed, from which
  dataset. Gaps are highlighted.
- **Use:** the chain history, volatility and backtest screens have a **Data** picker (e.g. "NSE bhavcopy (EOD)",
  "Zenodo Nifty 1-min", "My upload: banknifty_2024.csv"). The backtester checks coverage for the chosen range before
  running, and says what's missing instead of silently using less.

### Custom dataset URLs (add any dataset by link, managed in the UI)

The user can add any other source by URL on the Datasets screen with **Add dataset → From URL**:

| URL kind | What happens |
|---|---|
| Hugging Face dataset page, e.g. `https://huggingface.co/datasets/<owner>/<name>` | The repo id is read and the file tree listed via the public API (`/api/datasets/<id>/tree/main`, recursive). The card's licence, `gated` flag, last-modified time and commit `sha` are shown. The user ticks which files/folders to fetch (grouped by folder; a filter box for "NIFTY", "2024", etc.). |
| Hugging Face file URL (`…/resolve/main/<path>` or `…/blob/main/<path>`) | Just that file (blob → resolve rewritten) |
| Zenodo record (`https://zenodo.org/records/<id>`) | Files listed via Zenodo's public records API, with sizes and checksums |
| GitHub repo / folder / raw file | Repo/folder: list via the GitHub contents API. Raw file: direct. |
| Any other direct `https://` file (`.parquet`, `.csv`, `.csv.gz`, `.zip`) | Downloaded as-is after a `HEAD` for size/type |

**Then, for every URL source:**
1. **Preview:** fetch only a sample (a parquet footer + first row group via HTTP range requests; the first ~200 CSV
   lines). Show the columns, dtypes and 20 rows.
2. **Mapping:** auto-detect with **schema presets** for known layouts, else by header name; the user confirms or edits:
   - preset `rissin`: `date, timestamp, underlying, expiry, strike, option_type, open…close, volume, oi,
     settle_price, source, granularity`;
   - preset `thetrademarkk`: `timestamp, symbol, strike, option_type, open_interest`, with the expiry taken from
     the file path `options/{SYMBOL}/{EXPIRY}.parquet` and spot rows in `index/{SYMBOL}.parquet`;
   - preset `trading_symbol`: parse strings like `NIFTY 23050 PE 03 OCT 24` or `NIFTY24DEC24000CE`;
   - preset `relative_strike`: `strike_type` "ATM+10" + `spot` → absolute strike, rounded to the underlying's strike
     step; needs an expiry column or an `expiry_type` + calendar, and is **flagged as reconstructed** in results.
3. **Normalisation rules** (from the schemas seen on Hugging Face):
   - **Timestamps:** tz-aware, naive, ISO strings with `+05:30`, or epoch seconds/ms all become IST.
   - **Daily rows:** stamped at the close.
   - **Option type:** `CE/PE/CALL/PUT/C/P` become `CE|PE`.
   - **Strike:** `strike`/`strike_price` become `strike`.
   - **OI:** `oi`/`open_interest` become `oi`. NaN stays NaN, never 0.
   - **Volume:** coerced to a number. Negatives are rejected and counted.
   - **Mixed granularity in one file:** split by the `granularity`/`source` column.
   - **Spot rows mixed with option rows:** go to the spot series.
   - **Absent rows** are "no data", never zero.
4. **Download → convert → validate → coverage**, the same pipeline as catalogue datasets.

**Managing sources (Datasets screen, "My sources" list):**
- **Each row shows:** name (editable), URL, kind, licence (as declared upstream; "unknown" when missing, shown in
  amber), files selected, size on disk, coverage, and the last synced time plus upstream `sha`/ETag.
- **Actions:**
  - Edit selection: add/remove files or years.
  - Edit mapping: re-runs the conversion only, no re-download.
  - **Check for updates:** compares the upstream `sha`/ETag/size and offers to fetch changed files only.
  - Pause/resume a running download.
  - Disable: hides it from pickers but keeps the files.
  - Delete: asks first and shows the size freed.
  - Export the source definition (URL + selection + mapping, as JSON) and import one, so a setup can be shared or
    restored without the data.
- **Duplicates:** two sources covering the same underlying/dates are both kept. Each chart/backtest picks one
  (no silent merging). A "prefer" order per underlying sets the default.

**Safety for user-supplied URLs (the backend fetches them):**
- `https://` only.
- Resolve the host and **refuse private, loopback or link-local addresses**, including after redirects (no SSRF into
  the home network).
- Size cap per source (default 10 GB, configurable) and per file.
- Content-type/extension check.
- Zip entries are checked for path traversal and zip bombs (a ratio cap).
- Files are written only inside `local_data/options_data/<source>/`.
- Nothing is executed from a dataset. Parquet/CSV are parsed as data only; no pickle and no loading scripts (Hugging
  Face "loading script" datasets aren't supported).
- **Gated Hugging Face datasets:** an optional Hugging Face read token in Settings, stored server-side like the broker
  keys and only sent to huggingface.co. Without it, gated repos show "needs access" with a link.

**Storage of definitions:** a small `option_data_sources` table, created via migration and tested on a scratch DB.
It holds: id, name, url, kind, selection JSON, mapping JSON, licence, upstream sha/etag, status, created and synced
times. The data itself stays in files.

**Dependency:** `pyarrow` (parquet read/write, range reads). It is not installed today; add it to `requirements.txt`.
It's the one new library; CSV/zip use the stdlib.

### Custom datasets (user uploads)
- Upload CSV / parquet / zip (several files) from the Datasets screen.
- **Column mapping:** we auto-detect by header name (like the mobile holdings import does), then the user confirms
  the mapping for: timestamp or date + time, underlying, expiry, strike, CE/PE, OHLC, volume, OI (optional), IV
  (optional). Symbols like `NIFTY24DEC24000CE` are parsed into the parts when there are no separate columns.
- **Validation:** rows with no expiry/strike/type, prices ≤ 0, high < low, duplicate timestamps, expiry before
  trade date, and timezone (IST assumed, configurable). The report shows counts, and bad rows are skipped, never guessed.
- Stored and used exactly like a catalogue dataset, labelled "custom" with the file name and upload date. Uploads
  stay local; nothing is sent anywhere.

### Licences shown to the user
- Each dataset's licence is displayed on its card and on every chart/backtest that uses it.
- Non-commercial data (CC BY-NC) gets a one-line "non-commercial use only" note.
- Stoklore's self-hosted personal use is fine. If Stoklore is ever offered as a hosted service to others, those
  datasets can't be bundled or served.

### Backend additions
- `POST /api/options/sources/resolve {url}`: kind, file tree, licence, gated, size (nothing downloaded).
- `POST /api/options/sources/preview {url, files}`: sample rows + detected preset/mapping.
- `POST /api/options/sources` (create with selection + mapping) → download job. `PATCH /api/options/sources/{id}`
  (rename, selection, mapping, disable). `POST …/{id}/check-updates`. `DELETE …/{id}`.
  `GET …/{id}/export`, `POST /api/options/sources/import`.
- `GET /api/options/datasets`: catalogue + installed state + coverage.
- `POST /api/options/datasets/{id}/download` (with selection): starts the job. `GET …/jobs/{job}` gives progress.
  `DELETE /api/options/datasets/{id}`.
- `POST /api/options/datasets/custom` (upload) → `POST …/custom/{id}/mapping` → validation report.
- Catalogue downloads use the catalogue's hosts. User URL sources follow the safety rules above. Both have size caps
  and unzip only into the dataset folder.

## 3. Options maths (`app/core/options_math.py`)

Pure functions, no I/O, with a `__main__` self-check (like `tradeSimulation.selfcheck.mjs`):
- Black-Scholes price for CE/PE.
- Greeks: delta, gamma, theta (per day), vega (per 1 vol point), rho.
- IV solver: Newton-Raphson with a bisection fallback, bounded 1%-300%; returns `None` when the price is below
  intrinsic or the contract is illiquid.
- Inputs:
  - risk-free rate: the 91-day T-bill yield, an **editable number in Settings → Options** (decided; default to the
    latest T-bill cut-off the user enters; Dhan documents using a T-bill-style rate);
  - dividend yield: default 0 for indices and per stock optional;
  - time to expiry: in trading days to the expiry date.
- Derived per chain:
  - ATM strike;
  - PCR (OI and volume);
  - max pain;
  - straddle premium;
  - OI buildup label per strike: price↑OI↑ long buildup, price↓OI↑ short buildup, price↑OI↓ short covering,
    price↓OI↓ long unwinding.

Caveat for the page: **our IV/Greeks will differ from broker apps** (rate, dividend and time conventions). Say
so in a small note.

---

## 4. Backend (`app/routers/options.py`)

| Endpoint | Returns |
|---|---|
| `GET /api/options/underlyings` | F&O underlyings (indices + stocks) with lot size and next expiries, from the latest file |
| `GET /api/options/expiries?u=NIFTY` | Expiry list |
| `GET /api/options/chain?u=&expiry=&date=` | Strike ladder for a day (EOD), with computed IV/Greeks, PCR, max pain, buildup |
| `GET /api/options/oi-history?u=&expiry=&days=` | OI/ΔOI by strike and PCR over days |
| `GET /api/options/contract?u=&expiry=&strike=&type=` | One contract's daily history (price, OI, IV) |
| `GET /api/options/live/chain?u=&expiry=` | Phase 2: the live chain (NSE JSON or Dhan), cached server-side 15s, with an `as_of` and a `source`, falling back to EOD |
| `POST /api/options/payoff` | Phase 3: payoff/Greeks for a set of legs (or do this client-side; see §5) |
| `POST /api/options/backtest` + `GET/DELETE /api/options/backtests[/id]` | §6 |
| `POST /api/options/sync` | Refresh the latest F&O day each evening (history comes from datasets, §2A) |

The evening job extends the existing bhavcopy refresh: fetch today's F&O file and update the per-underlying index.

---

## 5. Frontend: `/options` (its own page)

URL state: `/options?u=NIFTY&expiry=2026-12-04&tab=chain&date=…`

**Header:**
- underlying picker (search; indices first, then F&O stocks);
- spot price card + mini chart (reused from the stock pages);
- expiry chips with days to expiry and lot size;
- data badge: `EOD · 27 Nov` or `Live · 15s`.

**Tabs:**
1. **Chain:**
   - the CE | strike | PE ladder, with the ATM row highlighted and ITM shaded;
   - columns: LTP/settle, change, OI and ΔOI as bars, volume, IV, delta (toggle the other Greeks);
   - filters: strike range (±N strikes around ATM), show/hide columns;
   - summary strip: PCR, max pain, ATM IV, ATM straddle premium, total CE/PE OI.
2. **OI analysis:**
   - OI by strike (CE vs PE bars);
   - ΔOI by strike;
   - PCR over days;
   - max pain over days;
   - a buildup table per strike.
3. **Volatility:**
   - IV smile/skew for the expiry;
   - ATM IV over days;
   - IV rank/percentile, once enough of our own history exists (works as soon as an EOD dataset covering ~1 year is installed).
4. **Strategy builder:**
   - legs: buy/sell, CE/PE/FUT, strike, expiry, lots;
   - payoff chart at expiry plus a "today/target date" curve;
   - breakevens, max profit/loss, net premium, combined Greeks;
   - sliders for IV ± and days forward;
   - templates: long/short straddle and strangle, bull/bear call/put spreads, iron condor, iron butterfly,
     calendar, ratio spreads;
   - "Backtest this" sends the legs to the backtester tab;
   - payoff maths runs client-side in a pure `frontend/src/lib/optionsMath.ts` (a port of §3, with a self-check),
     so sliders are instant.
5. **Backtest:** §6.
6. **Contract:** one contract's price, OI and IV history (deep link from any chain cell).

**Wiring:**
- add a nav entry;
- add `CommandPalette.jsx` entries for the page and each tab (standing rule);
- add an "Options" button on `StockDetail` for F&O stocks;
- add a home-layout card later if wanted.

**Docs:** `docs/options.md` plus a README section (standing rule).

---

## 6. Options strategy backtester

### 6.1 What it answers
"If I had sold the Nifty weekly ATM straddle every expiry at N days before expiry, with a 30% stop and
exit at expiry, over the last 3 years, what would the P&L, drawdown and worst cycle have been?" The same for any
template or custom multi-leg structure.

### 6.2 Data granularity, and why it matters

| Mode | Data | Available | Can test |
|---|---|---|---|
| **EOD (phase A)** | F&O bhavcopy close/settle per contract per day | Free, years back | Entries/exits at day close; stops/targets checked on daily closes (and optionally the daily high/low of each leg, approximate); expiry settlement |
| **Intraday (phase B)** | Minute bars per option contract | **Not free.** Either our own snapshots going forward (§2) or a paid source (Dhan expired-options data / Kite historical; verify coverage and terms before building) | Entry at 09:20 / 10:00, intraday SL/target, re-entries, the typical "9:20 straddle" systems |

Build **EOD first**. It is free, honest about its limits, and covers positional and expiry-cycle strategies.
Label the results "daily resolution: intraday stop-outs aren't seen".

### 6.3 Strategy definition (JSON, saved and reusable)

```json
{
  "underlying": "NIFTY",
  "expiry": "weekly | monthly | next-monthly",
  "entry": { "when": "dte", "dte": 2, "time": "close" },
  "legs": [
    { "side": "sell", "type": "CE", "strike": { "by": "atm_offset", "value": 0 }, "lots": 1 },
    { "side": "sell", "type": "PE", "strike": { "by": "atm_offset", "value": 0 }, "lots": 1 },
    { "side": "buy",  "type": "CE", "strike": { "by": "delta", "value": 0.10 }, "lots": 1 }
  ],
  "exit": {
    "at_expiry": true,
    "profit_target_pct": 50,
    "stop_loss_pct": 30,
    "max_days_held": null,
    "per_leg_stop": false
  },
  "filters": { "min_volume": 100, "skip_if_iv_rank_below": null },
  "costs": "default",
  "slippage_pct": 0.5
}
```

**Strike selection:**
- `atm_offset` (±N strikes);
- `pct_otm`;
- `delta` (needs the IV/Greeks of §3 computed for that day);
- `premium` (closest to ₹X);
- fixed strike for single-period tests.

**Entry:**
- by DTE;
- on a weekday;
- every expiry cycle;
- optional filters: IV rank, VIX level, or spot above/below its 20-DMA, using existing indicators.

**Exit:**
- at expiry;
- profit target or stop as % of credit/debit;
- ₹ amounts;
- days held;
- DTE threshold;
- per-leg or combined.

### 6.4 Engine (`app/core/options_backtest.py`, pure, with a self-check)

For each cycle in the date range:
1. On the entry day, find the target expiry and ATM from the spot close. Resolve each leg's strike from that day's
   chain, and take its close price ± slippage. **Only use data known that day** (no look-ahead: the strike is chosen
   from that day's spot and chain, never from a later day).
2. Each following day, mark every leg to its close or settle price and check the exits in a fixed order:
   stop, then target, then days held.
3. Expiry:
   - **Index options:** cash-settled at intrinsic value against the final settlement price (the underlying close).
   - **Stock options:** physically settled. Phase A closes them at the close before expiry; physical delivery
     isn't modelled, and the result says so.
4. Each cycle becomes one trade record: legs, entry/exit prices, gross P&L, charges, net P&L, max adverse
   excursion (on daily marks), and days held.
5. Missing data: if a leg's strike has no row or zero volume on the entry day, skip that cycle and count it
   (reported as "skipped: illiquid"). Mid-trade gaps carry the last price forward, with a warning.

**Charges** (configurable table in Settings; verify the current rates before shipping):
- STT: 0.1% of premium on the sell side; on exercise, STT on intrinsic value.
- Exchange transaction charges on premium.
- SEBI turnover fee.
- Stamp duty: buy side.
- GST: 18% on brokerage + transaction charges.
- Brokerage: flat ₹/order, default ₹20.

### 6.5 Results
- **Summary:**
  - cycles traded and skipped;
  - win rate;
  - average win and loss;
  - expectancy;
  - total net P&L;
  - max drawdown;
  - worst and best cycle;
  - P&L by month and by year;
  - charges paid;
  - capital-normalised returns using a margin estimate (labelled approximate; true SPAN margin needs NSE SPAN files
    or a broker margin API).
- **Charts:**
  - equity curve;
  - drawdown;
  - P&L per cycle (bars);
  - P&L distribution histogram;
  - P&L vs entry IV / VIX scatter.
- **Trades table:** one row per cycle, expandable to legs, with each day's mark.
- **Into the existing tools:**
  - "Send to Monte Carlo": the cycles become a trade log for `/simulation`, reusing `tradeSimulation.js`.
  - "Save as paper strategy": phase 4.
- **Compare:** run 2 to 4 variants (e.g. SL 30/40/50%, or DTE 0/2/5) side by side as a small parameter sweep,
  with a table plus overlaid equity curves.

### 6.6 Storage
New tables (via migration, scratch-DB tested):
- `option_strategies`: id, name, definition JSON, created.
- `option_backtests`: id, strategy_id, params JSON, date range, summary JSON, trades JSON (or gzipped blob), created.

Run synchronously when fast (EOD over 3 years is roughly 150 weekly cycles, well under a second), with a background
job path for sweeps.

### 6.7 Phase B: intraday backtests
The data question is mostly answered by §2A:
- **Nifty:** 1-minute data from `rissin` (2022→), Zenodo (2017–2020, CC0) and `thetrademarkk` (2021→, non-commercial).
- **Bank Nifty:** 1-minute data from `rissin` (2023→) and `thetrademarkk` (2021→).
- **EOD history** for every underlying comes from `rissin` (Nifty 2001→, Bank Nifty 2005→), so EOD backtests can run
  across 20 years.
- **Fin Nifty:** no open intraday data. Use broker history (Dhan expired-options data, or Kite historical with the
  user's login), or EOD only.
- **Custom uploads:** any user minute data.
- **Our own snapshots** (§2) add live-collected data going forward.

Most open minute data has **no OI**, so OI-based entry filters fall back to EOD OI from the bhavcopy, and the result
says so.
- The engine stays the same with finer time steps; entry/exit times become clock times.

### 6.8 Pitfalls the backtester must handle
- Look-ahead bias: strikes and filters only from data up to that day's close.
- Lot size from the contract's own day, not today's.
- Expiry calendar from the files; the weekly → monthly changes in Nov 2024 mean Bank Nifty weeklies simply stop.
  Strategy "weekly" on Bank Nifty after that date has no cycles, so report it rather than silently using monthlies.
- Illiquid strikes: daily close may be stale (no trades). Use settle price + volume filter, and flag it.
- Survivorship: F&O stock list changes (stocks enter/exit F&O). Only trade what was in F&O that day.
- EOD stops are optimistic or pessimistic depending on gaps. Show "daily resolution" on every result.

---

## 7. Phases and order of work

| Phase | Deliverable | Data | Depends on |
|---|---|---|---|
| **1** | F&O bhavcopy daily fetch (latest days) + `options_math.py` + `/options` Chain, OI analysis, Volatility (EOD) | Free EOD | nothing |
| **2** | Strategy builder (client-side payoff, templates, sliders) | Uses phase 1 chain | 1 |
| **2A** | Datasets screen: catalogue (`rissin` default, NSE bhavcopy by range, Zenodo, Hugging Face), on-request download, normalise, coverage view; **custom URL sources** (Hugging Face / Zenodo / GitHub / direct) with preview, presets, mapping, update checks and management; file uploads | Open data | 1 |
| **3** | **EOD options backtester** (definition, engine, results, sweep, send to Monte Carlo), reading any installed dataset | Datasets | 1, 2A (+2 for "Backtest this") |
| **4** | Live chain (NSE JSON best-effort; Dhan optional), intraday snapshot collection, live straddle/OI-change charts | Free (fragile) / ₹499 | 1 |
| **5** | Paper-trade option strategies; options in the journal (`manual_trades` + option fields via migration); scans (OI buildup, IV spike); alerts (OI/PCR/IV) | | 1-4 |
| **6** | Intraday backtests (phase B) on minute datasets (Zenodo / Hugging Face / custom / broker history) | Datasets, broker | 2A, 3 |

Each phase ships with:
- the pure-function self-check;
- `docs/options.md` + README updates;
- command-palette entries.

---

## 8. Answered (28 Nov 2026)
1. Underlyings: **Nifty, Bank Nifty, Fin Nifty**. Since Nov 2024 only Nifty has weeklies; Bank Nifty and Fin Nifty
   are monthly, and the expiry picker shows what exists.
2. History: **open datasets on request, plus custom uploads** (§2A); no fixed backfill.
3. Live data: **both**, free and broker (Dhan paid, Kite, others later) behind one source picker (§1A).
4. Physical settlement for stock options: deferred (stocks are out of the first scope).
5. Risk-free rate: **editable in Settings**.

## Sources
- NSE data policy: https://www.nseindia.com/market-data/nse-data-policy
- NSE 2026 data pricing: https://nsearchives.nseindia.com//web/mediaattachment/2026-03/NSE_Pricing_file_-_Domestic_clients_20260309171343.pdf
- SEBI index derivative changes: https://zerodha.com/z-connect/business-updates/sebis-new-rules-for-index-derivatives-heres-whats-changing
- Business Standard on the six SEBI changes: https://www.business-standard.com/amp/markets/news/sebi-announces-six-key-changes-to-curb-speculation-in-derivatives-trading-124100101316_1.html
- Dhan Data API: https://dhan.co/support/platforms/dhanhq-api/is-a-data-api-subscription-required/
- Dhan risk-free rate: https://dhan.co/support/platforms/options-trader/what-is-the-risk-free-interest-rate-considered-for-the-black-scholes-model/
- Kite API charges: https://support.zerodha.com/category/trading-and-markets/kite-api/articles/what-are-the-charges-for-kite-apis
- Upstox option chain access: https://community.upstox.com/t/how-to-enable-api-access-for-fetching-fno-futures-options-data-option-chain-historical-live-data/14000
- Kite option chain features: https://support.zerodha.com/category/trading-and-markets/kite-web-and-mobile/articles/kite-option-chain
- Live straddle charts: https://blog.sensibull.com/2023/01/13/live-options-charts-multi-straddle-strangle-charts/
- Strategy builder payoff table: https://blog.sensibull.com/2023/07/06/payoff-table-on-strategy-builder-analyse-widgets/
- Free options backtesting landscape: https://algotest.in/blog/free-options-backtesting/
- Zenodo Nifty 1-minute options (CC0): https://zenodo.org/records/10899828
- Hugging Face NSE options EOD + intraday (recommended default): https://huggingface.co/datasets/rissin/nse-options-intraday
- Hugging Face dataset search: https://huggingface.co/datasets?search=options
- Other Hugging Face Nifty sets seen: https://huggingface.co/datasets/artist-23/nifty-options-data , https://huggingface.co/datasets/manishbaliii/nifty-options-data
- Hugging Face index options 1-minute (CC BY-NC 4.0): https://huggingface.co/datasets/thetrademarkk/india-index-options-1m
- GitHub intraday data (not in v1): https://github.com/aeron7/nifty-banknifty-intraday-data
- NSE bhavcopy format change circular: https://nsearchives.nseindia.com/content/circulars/INVG61292.pdf
- NSE free reports lack minute data: https://algotest.in/blog/nifty-option-historical-data/
