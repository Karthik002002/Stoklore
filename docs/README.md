# Feature Guide

How to use what's in the app, page by page. For *what* each feature is and
why it exists, see the main [README](../README.md) — these docs are the
"how do I actually do X" reference.

- [Login](authentication.md) — the account, the session, and what the gate covers
- [Installation](installation.md) — prerequisites, setup and per-OS commands
- [Running on a server](server.md) — Stoklore and the algos on a small Tailscale-only server, deployed from the laptop with scripts/deploy.sh
- [Trade mode](trade-app.md) — the phone app's own five-tab trading screens (paper orders), served by /api/trade
- [Docker](docker.md) — run with `docker compose`, optional Ollama/LiteLLM/Langfuse, publish the image
- [Dashboard & Watchlists](dashboard.md)
- [Chat Agent](chat-agent.md)
- [Voice Capture](voice.md) — hold a key, talk; local Whisper
- [Stock Detail](stock-detail.md)
- [Events Feed](events-feed.md)
- [Sentiment (`/sentiment`)](sentiment.md)
- [Model Settings](model-settings.md)
- [Laya Classifier](classifier.md) — guard rails, news tags, journal suggestions, `classify_text`
- [Watch Rules](watch-rules.md)
- [Top News](top-news.md)
- [Holdings](holdings.md)
- [Promoter shareholding](shareholding.md)
- [Microcap universe](microcaps.md)
- [Options](options.md) — index option chains, OI analysis and volatility (EOD)
- [Backtesting — Auto](backtesting-auto.md) *(currently disabled, see the doc)*
- [Backtesting — Manual (Trade Journal)](backtesting-manual.md)
- [Bar Replay](bar-replay.md)
- [Indicators](indicators.md) — every indicator and how it's calculated
- [Design system](design-system.md) — Storybook, themes, the color customizer, component rules
- [Paper Trading](paper-trading.md)
- [Live Trading (Dhan)](live-trading.md)
- [Engine (C++ algo trading)](engine.md) — backtest sweeps and paper/live runs of an external C++ engine
- [Algos on this machine](algos.md) — the engine's strategies on live prices with pretend money, run from your phone, with auto start each trading day
- [Auto-tune blueprint](autotune-blueprint.md) — design for walk-forward self-tuning of engine params per stock (not built)
- [Agent](agent.md)
- [Workflows](workflows.md) — triggers, notifications, per-workflow pages
- [Dashboards](dashboards.md) — panels over workflow data, arranged on a grid
- [Alerts](alerts.md)
- [Chart Scans](scans.md)
- [Trade Log Simulation & Stress Testing](trade-simulation.md)
- [Net Worth & Money Goals](finance.md) — monthly balances, CAS import, goals and the Focus list
- [Scraping & Anti-Block Transport](scraping.md)
- [Database Backups](backups.md)
