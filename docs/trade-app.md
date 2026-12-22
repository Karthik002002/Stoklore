# Trade mode (phone app)

A separate five-tab app inside the Android app: **Home, Watch, Orders, Algos, Server**. Open it with the
green **Trade** button in the top bar; **Done** or Back returns to the normal app. Every screen is drawn
by the app (`mobile/assets/trade.js`); nothing is a web page. Design: `design/mobile/trading-app.html`.

| Tab | Shows | Server call |
|---|---|---|
| Home | P&L today (realised + open), available, in trades, balance, open positions | `GET /api/trade/home` |
| Watch | your Stoklore watchlists with live price and % change; tap a stock for its chart, Buy, Sell | `GET /api/trade/watch` (symbols only) |
| Stock | full chart: 1m–1D, candles / line / area, volume, EMA 20/50, VWAP, OHLC legend on the crosshair, your entry / SL / TP lines, day stats, Sell / Buy | `GET /api/trade/chart-template` (once) |
| Orders | open positions (Exit), waiting limit orders (Cancel), today's fills, Exit all | `POST /api/trade/positions/{id}/close`, `POST /api/trade/close-all` |
| Algos | the algos, as in the Algos tab | `/api/algos` |
| Server | health checks | `GET /api/algos/health` |

**Prices never go through the server.** The phone fetches chart bars and watchlist quotes itself, straight
from the price source the rest of the app already uses (`trBars`, `trQuotes` in trade.js), so a phone
polling every few seconds costs the server nothing. The server sends only the **chart template**:
intervals, default interval and style, colours and the indicator list with defaults
(`CHART_TEMPLATE` in `app/routers/trade.py`; override any key with the `trade_chart_template` setting, as
JSON, no APK needed). Your own picks of style and indicators are kept on the phone.

The chart is drawn with lightweight-charts 5.2 (Apache-2.0, `mobile/assets/vendor/`, licence beside
it; the chart shows its attribution logo as the licence asks).

Orders go through `POST /api/trade/order` (`app/routers/trade.py`) into the existing paper engine
(`app/core/paper.py`): market or limit, with an optional stop and target. Fills and exits land in the
journal tagged `paper`, like any paper trade.

**Paper only.** The ticket's Live switch is off, and the server refuses any `mode` but `paper` (403).
Real orders need, first: `routers/live_trading.py` wired in, a Lightsail static IP registered with Dhan
(SEBI), and server-side daily loss / quantity / order-count limits.

The phone reaches only `/api/algos*` and `/api/trade/*` on the server (`MainActivity.laptopApi`), with
the sign-in from Settings → laptop address. Test: `ONLY=trade node mobile/test/smoke.cjs assets`.
