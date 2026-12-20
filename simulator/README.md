# Simulator

A pretend Dhan on this Mac. Strategies from `playground/` run against it unchanged, on made-up prices
or on real past days. It has no code that can reach a broker, and it never writes to the database.

```bash
.venv/bin/python -m simulator.runner pullback_long --days 5 --seed 7      # 5 made-up days
.venv/bin/python -m simulator.runner pullback_long other --speed 60       # two at once, a day in ~6 minutes
.venv/bin/python -m simulator.runner pullback_long --mood momentum        # one mood all day
.venv/bin/python -m simulator.runner pullback_long --mood crash --tune '{"move": 2}'  # a scripted day, bent
.venv/bin/python -m simulator.runner pullback_long --replay 2026-12-18    # a real day
.venv/bin/python -m simulator.runner pullback_long --reject 10 --errors 2 # a bad day at Dhan
.venv/bin/python -m simulator.calibrate                                   # relearn the stocks
.venv/bin/python tests/simulator.selfcheck.py
```

| File | What it does |
|---|---|
| `stocks.json` | 15 stocks: 5 large, 5 mid, 5 small (NSE index lists, Dec 2026) |
| `moods.json` | the market moods; edit freely (`chance` 0 = not in the usual mix) |
| `days.json` | scripted whole-market days: crash, rally, gaps, squeeze, news, last-hour swing |
| `profile.json` | how each stock normally moves, written by `calibrate.py` |
| `feeds/` | `simulated.py` made-up bars, `replay.py` real past days |
| `exchange.py` | prices, orders, money, square-off |
| `host.py` | one strategy, sandboxed, with the simulator's clock |
| `runner.py` | runs strategies together, saves results to `local_data/simulator/` |

**A profit on made-up prices proves nothing.** Use them to see how a strategy copes; use replay and live
prices to judge it.

Not modelled: limit and stop orders, partial fills, circuit limits, market holidays, and your orders
moving the price.

## The page

`/simulator` in Stoklore. It starts `simulator/live.py` as its own process, so a run carries on when you leave
the page or the API restarts. One run at a time. The run writes what has happened so far to
`local_data/simulator/live/state.json` about four times a second, and reads speed, pause and stop from
`control.json` beside it. Finished runs are saved in `local_data/simulator/`, apart from the playground's.

Check: `.venv/bin/python tests/simulator_live.selfcheck.py`
