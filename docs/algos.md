# Algos on this machine, from your phone

`/algos` runs the C++ engine's strategies on this machine, on live prices with **pretend money**, and is laid
out for a phone. Nothing on the page, in its API or in its settings can place a real order.

## Set it up once

1. In **Settings › Algo engine**, set the engine folder. In that folder, run `make`.
2. Optional: in **Settings › Broker** (or ⋯ › Dhan login on the phone), save your Dhan login for Dhan's tick-by-tick prices (its paid Data API plan). Without a valid login the algos still paper trade, on the free quotes the rest of Stoklore uses, polled every 5 seconds: stops and targets can fill a few seconds late, and bars carry no volume.
3. Install [Tailscale](https://tailscale.com/download) on this machine and on the phone, signed in to the same
   account. It is a private network between your own devices, so it works from any Wi-Fi or mobile data.
4. Let Tailscale pass Stoklore on. This is remembered, so once is enough:

   ```bash
   tailscale serve --bg 8010
   ```

   It prints an `https://….ts.net` address. The first time, it may ask you to turn on HTTPS for your account.

Never use `tailscale funnel`, and never open a port on your router: both put Stoklore on the public internet.

## Every trading day

1. Start Stoklore with its pages built in, on one port:

   ```bash
   ./scripts/run.sh --phone
   ```

2. Keep the machine plugged in with the **lid open**. Closing the lid puts a Mac to sleep.
3. Open the `ts.net` address on the phone and sign in. Dhan logins last 24 hours: the top of the page says
   whether today's lasts until the close.
4. Pick the stocks and limits, and press **Start on paper**. Before 09:15 it waits for the open.

## Auto start

Each algo has an **Auto start every trading day** switch (once it has been started one time, so it knows its
stocks and limits). It is off until you turn it on.

- At **09:05** on a trading day, Stoklore starts it with its last settings. If the laptop wakes late, it starts
  then, until **14:30**; after that it skips the day.
- If it **crashes**, it starts again by itself with what it held, until 15:10. After 3 crashes in a day it stops
  trying and the phone shows it in red.
- It is never started again after you press **Close all and stop**, after its loss limit stops it, or once it has
  finished for the day.
- While any algo has auto start on, the laptop is kept awake from **08:50 to 15:35** on trading days
  (`caffeinate -i -s`: plugged in, lid open). The phone says so.
- The phone warns when your Dhan login ends before the next close: renew it after 15:30.

Stoklore has to be running for this (`./scripts/run.sh --phone`), and the Mac has to be awake at 08:50. Have it wake
by itself on weekdays (run once; `sudo pmset repeat cancel` undoes it):

```bash
sudo pmset repeat wakeorpoweron MTWRF 08:45:00
```

## The phone app

A phone opens on `/m` (also from `/`, `/phone` and `/algos`, and inside the Stoklore Android app): an app of its
own, no desktop rail. Design: `design/mobile/algos-app.html`. Code: `frontend/src/mobile/`.

| Tab | Route | What it shows |
| --- | --- | --- |
| **Now** | `/m/now` | today's P&L, warnings (laptop offline, Dhan login, battery), every algo as a row with a one-tap ▶ Start (saved settings) or ⏸ Pause new trades, Start / Pause all / Stop all, the laptop. Every algo is tagged **Paper**: it trades pretend money only |
| **Positions** | `/m/positions` | every stock held, money in use and how it splits; tap one for its chart |
| **Trades** | `/m/trades` | finished trades for Today, Yesterday or the last 7 days, wins, losses, average, filter by algo |
| **Next** | `/m/next` | the day's times with the next one marked, and each open trade's stop and target |
| **Activity** | `/m/activity` | buys, sells, and what you and auto start did, newest first |
| More (⋯) | `/m/more` | Dhan login, laptop wake-up and sleep, links to the full Stoklore |

Sheets slide up from the bottom and live in the URL, so the phone's Back closes them:

- **An algo** (`?algo=<name>`): its stocks, auto start switch, Pause / Close and stop, Start or change settings, its log.
- **A position** (`?pos=<algo>:<SYM>`): today's candles (1m, 5m, 15m, 1H), the buy price, the price now, and its
  **stop and target as lines you drag** (or type). **Save levels** writes them to the algo's `levels` file; the engine
  (`LEVELS_FILE`) closes the position when the price reaches either, within a second. The stop has to stay below the
  price now and the target above (the other way round for a short), both within 20% of the buy. Levels last for the
  day. The algo's own rules still apply, and everything closes at 15:15.
- Confirmations (Stop all, Close and stop, laptop sleep) are sheets too.

The older one-page screen is still at `/phone` on a laptop.

## The full Stoklore on a phone

Pages outside the phone app open full width: a top bar with ☰ replaces the side rail (`frontend/src/nav/PhoneNav.tsx`),
☰ lists every page, and **Phone app** goes back to `/m`. Settings is a list, and each section opens at the whole width
(Back returns to the list). The daily reminder banner shows only on the home page. **Dhan login** can be renewed in the
phone app itself: ⋯ › Dhan login.

## In the Android app

The app has its own **Algos** tab (3.7 and later, `mobile/assets/algos.js`), drawn by the app, not a web page: Now (P&L, each algo with ▶ / ⏸, Pause all, Stop all), Positions (with stop and target), Trades and Activity, refreshed every 10 seconds. Tap an algo for its sheet: start, pause, close & stop (asks first), auto start, last log lines, and **Change settings** (stocks, candles, limits, strategy settings) whenever it isn't running: **Start on paper** when it can still start today, else **Save**, which keeps them for its next start or auto start (`POST /api/algos/{strategy}/settings`). A running engine keeps the settings it started with. While one is getting ready or closing, the tab refreshes every 2 seconds. Tested by `ONLY=algos node mobile/test/smoke.cjs assets` against a fake laptop. It talks to `/api/algos` only, through `MainActivity.laptopApi`, at the saved laptop address and with the sign-in from **Settings › Algos on your laptop** (the laptop's own page, in a screen of its own: setting up an algo, its stocks and dragging stop and target lines still happen there). Not signed in yet, no address, or the laptop unreachable each get their own screen with the next step. An algo running on the free prices shows a **Free prices** tag.

**Settings › Algos on your laptop** also still opens the laptop's own phone page. The first time,
enter the `ts.net` address. It is kept on the phone only. If the laptop can't be reached, or Stoklore isn't
started on it, the app says which. Code: `mobile/src/com/stoklore/app/LaptopActivity.java`.

## What the buttons do

- **Pause new trades**: open positions are still managed and closed; nothing new is bought.
- **Close all and stop**: closes everything at the latest price and stops for the day.

It also closes everything by itself at 15:15, and when the day's loss reaches your limit.

## Good to know

- Each algo is a process of its own. Closing the page, restarting Stoklore or stopping `run.sh` doesn't stop it.
- After a crash, it carries on with what it held (by itself with auto start, or **Start again**). It replays the
  day's candles first, so it knows the stop and target of each open trade.
- With no internet it can't trade or close anything. The page says "No prices" after a minute.
- Each day's report is also on the Algo engine page, named `local-<strategy>-paper-<date>`.
- At most four at once: Dhan allows five price connections per account.

## Code

- `app/services/algos.py`: start, pause, stop and state; `tick()` is auto start, crash restart and caffeinate. Check: `.venv/bin/python tests/algos.selfcheck.py`.
- `app/routers/algos.py`: `/api/algos*`, including `bars` (a position's candles), `history` (past days' trades from the
  saved reports) and `{strategy}/levels`.
- `frontend/src/Phone.tsx`: the phone screen; `lib/phone.ts` says what a phone is.
- `frontend/src/Algos.tsx`, with its rules in `frontend/src/lib/algos.ts` (`algos.selfcheck.mjs`).
- The engine's side is `src/live.cpp` in the engine folder: `WARM_FILE`, `STATUS_FILE`, `PAUSE_FILE` and `LEVELS_FILE`.
