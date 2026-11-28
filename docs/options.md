# Options

[← Back to index](README.md)

`/options` shows index option chains for **Nifty, Bank Nifty and Fin Nifty** from NSE's end-of-day
F&O files: the chain, open-interest analysis and volatility. A strategy builder, downloadable datasets,
a strategy backtester and live data are planned next.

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
- **Settings › Options:** the **risk-free rate** used for IV and Greeks. Set it to the latest 91-day T-bill
  cut-off yield; the default is 5.5%.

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
- **Code:** `app/core/options_math.py` holds the pure functions; run it for its self-check.
  `app/routers/options.py` holds the endpoints:
  - `/api/options/status`;
  - `/api/options/underlyings`;
  - `/api/options/chain`;
  - `/api/options/history`;
  - `/api/options/term`;
  - `/api/settings/options`.

## Limits

- **End of day only:** no live chain yet.
- **History** is the last ~6 weeks. Longer history will come from downloadable datasets.
- **IV and Greeks won't match a broker's to the decimal.** Each picks its own rate, forward and time convention.
- **Stock options** aren't covered yet.
