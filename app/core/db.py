"""Postgres + pgvector storage for scraped reports and chat history."""
import json
import os
from datetime import date, datetime, timedelta, timezone

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql:///crawler")

SCHEMA = """
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS scraped_items (
  id SERIAL PRIMARY KEY,
  symbol TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  embedding VECTOR(768),
  scraped_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT PRIMARY KEY,
  title TEXT,
  model TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS model TEXT;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id SERIAL PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One agent run: a single user turn, executed server-side so it survives the browser closing.
-- Separate from chat_messages because a run has a lifecycle (running -> done/failed) that a
-- stored message does not, and the Workflow tab groups tool calls by run, not by message.
CREATE TABLE IF NOT EXISTS chat_runs (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'running',
  prompt TEXT NOT NULL,
  reply TEXT,
  error TEXT,
  model TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS chat_runs_session_idx ON chat_runs (session_id, created_at DESC);
-- A workflow execution is a run too: same rows, same tool-call children, same flow diagram. Only
-- what pulled the trigger differs, so session_id becomes optional rather than a second table.
ALTER TABLE chat_runs ALTER COLUMN session_id DROP NOT NULL;
ALTER TABLE chat_runs ADD COLUMN IF NOT EXISTS workflow_id TEXT;
CREATE INDEX IF NOT EXISTS chat_runs_workflow_idx ON chat_runs (workflow_id, created_at DESC);

-- Every tool the agent called, which is what the Workflow tab draws. `round` is the agent loop's
-- iteration: tools sharing a round were requested by one model turn, so they are the DAG's
-- parallel branches (the fan-out in an n8n graph); `seq` only orders them within it.
-- A saved workflow: the graph you wired, and what sets it off. The graph is stored whole rather
-- than as node/edge tables - it is only ever read and written in one piece by the editor, and a
-- relational split would buy joins nobody needs.
CREATE TABLE IF NOT EXISTS workflows (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  graph JSONB NOT NULL DEFAULT '{"nodes": [], "edges": []}'::jsonb,
  -- {"kind": "manual" | "schedule" | "event_scan", "time": "09:15"} - see workflow_engine.py
  trigger JSONB NOT NULL DEFAULT '{"kind": "manual"}'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT false,
  last_run_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Added after `workflows` shipped, so these have to be ALTERs: CREATE TABLE IF NOT EXISTS is a
-- no-op on an existing table, and a column added only inside that body never reaches a database
-- that already has the table. Same additive pattern the alerts columns use.
--
-- retain_runs: how many runs' worth of collected rows to keep. Per workflow, because a daily scan
-- and an hourly one mean very different things by "the last 30".
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS retain_runs INTEGER NOT NULL DEFAULT 30;
-- fail_streak: consecutive failed runs, reset by any success - so a workflow that has been quietly
-- broken all week is a number on the row rather than an absence of alerts.
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS fail_streak INTEGER NOT NULL DEFAULT 0;
-- last_triggered_at: the exact moment the scheduler last started it. last_run_date could only say
-- "once a day"; an interval or a cron needs the time. See app/services/workflow_triggers.py.
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS last_triggered_at TIMESTAMPTZ;
-- notify: per-workflow delivery rules (failure/success/output, mute, snooze, quiet hours, digest,
-- Telegram). '{}' means the defaults in app/services/workflow_notify.py.
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS notify JSONB NOT NULL DEFAULT '{}'::jsonb;

-- What a workflow has gathered over time. One row per collected record per run, which is what
-- makes "TCS close across the last 30 morning runs" answerable at all - without it every run's
-- output dies inside that run and there is nothing to chart.
--
-- Rows are JSONB rather than columns because a series' shape is whatever the wired tool returns;
-- the table view reads the union of keys and the chart picks a numeric one.
CREATE TABLE IF NOT EXISTS workflow_series (
  id SERIAL PRIMARY KEY,
  workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  series TEXT NOT NULL,
  run_id TEXT,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  row JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS workflow_series_idx
  ON workflow_series (workflow_id, series, collected_at DESC);

-- A dashboard: panels on a 12-column grid, each a query against a source (app/services/dashboards.py)
-- plus how to draw it. Stored whole, like a workflow's graph - the page reads and writes it in one
-- piece, and panel/variable tables would buy joins nothing needs.
CREATE TABLE IF NOT EXISTS dashboards (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  panels JSONB NOT NULL DEFAULT '[]'::jsonb,
  variables JSONB NOT NULL DEFAULT '[]'::jsonb,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_tool_calls (
  id SERIAL PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES chat_runs(id) ON DELETE CASCADE,
  call_id TEXT NOT NULL,
  round INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  args JSONB,
  result JSONB,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS chat_tool_calls_run_idx ON chat_tool_calls (run_id, round, seq);

CREATE TABLE IF NOT EXISTS stock_news (
  id SERIAL PRIMARY KEY,
  symbol TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  url TEXT NOT NULL,
  published_at TIMESTAMPTZ,
  sentiment_label TEXT,
  sentiment_score REAL,
  source TEXT,
  origin TEXT,
  scraped_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_news_symbol_idx ON stock_news (symbol);
ALTER TABLE stock_news ADD COLUMN IF NOT EXISTS sentiment_label TEXT;
ALTER TABLE stock_news ADD COLUMN IF NOT EXISTS sentiment_score REAL;
ALTER TABLE stock_news ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE stock_news ADD COLUMN IF NOT EXISTS origin TEXT;

-- Cogencis's general "what's moving" feed (not scoped to one stock) - refetched wholesale at
-- most once a day (see api.py's top-news endpoint), independent of any single symbol's cache.
-- isins is the raw Cogencis field (comma-separated "ISIN TICKER.BS TICKER.NS" groups) kept as-is
-- so which watchlisted stocks a story affects can be recomputed at read time as the watchlist
-- changes, rather than baked in at scrape time.
CREATE TABLE IF NOT EXISTS top_news (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT,
  url TEXT NOT NULL UNIQUE,
  published_at TIMESTAMPTZ,
  source TEXT,
  isins TEXT,
  scraped_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS top_news_time_idx ON top_news (published_at DESC);

-- Permanent symbol->ISIN cache - an ISIN never changes for a listed security, so unlike the news
-- caches above this has no TTL; avoids a live yfinance call for every symbol on every top-news
-- page load.
CREATE TABLE IF NOT EXISTS symbol_isin (
  symbol TEXT PRIMARY KEY,
  isin TEXT NOT NULL
);
ALTER TABLE stock_news ADD COLUMN IF NOT EXISTS origin TEXT;

CREATE TABLE IF NOT EXISTS watchlist (
  symbol TEXT NOT NULL,
  list_name TEXT NOT NULL,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (symbol, list_name)
);

-- One-time migration from the old one-list-per-symbol schema (PK on symbol alone) to
-- many-to-many, so a stock can sit in multiple watchlists at once. Existing rows are already
-- unique per symbol, so they satisfy the new composite key with no data loss; never fires again
-- once the PK has 2 columns.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'watchlist'::regclass AND contype = 'p' AND array_length(conkey, 1) = 1
  ) THEN
    ALTER TABLE watchlist DROP CONSTRAINT watchlist_pkey;
    ALTER TABLE watchlist ADD CONSTRAINT watchlist_pkey PRIMARY KEY (symbol, list_name);
  END IF;
END $$;

-- Named lists, tracked independently of watchlist rows so an empty list (no stocks yet) still
-- shows up as a tab, and so tab order (position) is user-controlled via drag-and-drop rather
-- than always alphabetical. A list_name appearing in `watchlist` but not here (e.g. legacy data)
-- is still treated as a valid list, just ordered after the registered ones - see
-- list_watchlist_names.
CREATE TABLE IF NOT EXISTS watchlists (
  name TEXT PRIMARY KEY,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE watchlists ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0;

-- One-time fixup for rows inserted before `position` existed (all defaulted to 0, so order was
-- ambiguous) - orders them by creation time. Never fires again once positions are distinct.
DO $$ BEGIN
  IF (SELECT COUNT(*) FROM watchlists WHERE position = 0) > 1 THEN
    UPDATE watchlists w SET position = sub.rn
    FROM (SELECT name, ROW_NUMBER() OVER (ORDER BY created_at) AS rn FROM watchlists) sub
    WHERE w.name = sub.name;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS stock_events (
  id SERIAL PRIMARY KEY,
  symbol TEXT NOT NULL,
  event_type TEXT NOT NULL,
  dedup_key TEXT NOT NULL,
  headline TEXT NOT NULL,
  detail TEXT,
  url TEXT,
  event_time TIMESTAMPTZ,
  sentiment_label TEXT,
  sentiment_score REAL,
  scraped_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (symbol, event_type, dedup_key)
);
CREATE INDEX IF NOT EXISTS stock_events_symbol_idx ON stock_events (symbol);
CREATE INDEX IF NOT EXISTS stock_events_time_idx ON stock_events (event_time DESC);

-- Laya classifier tags on news (app/core/classifier.py tag_news): {event, event_confidence,
-- materiality 0-3, price_sensitive 0-1}. Filled in the background after a scrape, so NULL just means
-- "not tagged yet" (or the classifier is off) - on stock_events only news rows ever get tagged.
ALTER TABLE stock_news ADD COLUMN IF NOT EXISTS laya_tags JSONB;
ALTER TABLE top_news ADD COLUMN IF NOT EXISTS laya_tags JSONB;
ALTER TABLE stock_events ADD COLUMN IF NOT EXISTS laya_tags JSONB;

-- User-defined "should I act on this" criteria - bridges events/indicators to a decision without
-- the app itself giving advice: the user writes the bar in plain English (rule_text, e.g. "P/E
-- under 25 AND no negative events in last 14 days AND EMA20 above EMA50"), the LLM parses it once
-- into the structured columns below at creation time, and the app just checks whether it's
-- currently met - see llm.parse_watch_rule and rules.evaluate. Not tied to one stock: a rule is
-- defined once by name and can be checked against any symbol (or the whole watchlist) at check
-- time. All parsed criteria are optional (NULL = not checked).
CREATE TABLE IF NOT EXISTS watch_rules (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  rule_text TEXT NOT NULL DEFAULT '',
  max_pe REAL,
  ema_short INTEGER,
  ema_long INTEGER,
  no_negative_events_days INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE watch_rules ADD COLUMN IF NOT EXISTS rule_text TEXT NOT NULL DEFAULT '';

-- Migrates rules created before this was made stock-agnostic: drop the old per-symbol column and
-- its composite unique constraint, then enforce uniqueness on name alone.
ALTER TABLE watch_rules DROP COLUMN IF EXISTS symbol;
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'watch_rules'::regclass AND contype = 'u'
  ) THEN
    ALTER TABLE watch_rules ADD CONSTRAINT watch_rules_name_key UNIQUE (name);
  END IF;
END $$;

-- Fetch-once cache for live scraper calls (price/quote/chart/financials) that had no caching at
-- all before - avoids re-hitting Yahoo/NSE on every page view/poll. TTL-checked at read time,
-- same pattern as stock_news; cleared wholesale by the "Reload" button (POST /api/cache/clear).
CREATE TABLE IF NOT EXISTS stock_cache (
  symbol TEXT NOT NULL,
  kind TEXT NOT NULL,
  data JSONB NOT NULL,
  cached_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (symbol, kind)
);

-- Last known price per symbol for the paper-trading screens. Deliberately NOT stock_cache: that
-- one is a TTL cache that reads as "nothing" once expired and is truncated wholesale by the
-- "Reload" button, whereas this row's whole job is to still be there afterwards - it's what the
-- Holdings table marks positions to while a fresh quote is being fetched. Never expires; every
-- successful quote overwrites it (see services/quotes.paper_price).
-- `sector` rides along because the quote that carries the price carries it too (scraper's
-- QUOTE_FIELDS) - storing it here is free, and it's what the paper Overview's sector allocation
-- reads. It's a property of the listing rather than of this fetch, so an update never clears it.
CREATE TABLE IF NOT EXISTS paper_price_cache (
  symbol TEXT PRIMARY KEY,
  price REAL NOT NULL,
  sector TEXT,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE paper_price_cache ADD COLUMN IF NOT EXISTS sector TEXT;

-- Durable daily OHLCV time series, one row per symbol per trading day. Backfilled once (1y) per
-- symbol, then only the days after the latest stored date are ever fetched again - this is what
-- makes indicator computation (EMA crossover etc.) over many symbols cheap: read from here, no
-- live re-fetch per computation.
CREATE TABLE IF NOT EXISTS price_history (
  symbol TEXT NOT NULL,
  date DATE NOT NULL,
  open REAL NOT NULL,
  high REAL NOT NULL,
  low REAL NOT NULL,
  close REAL NOT NULL,
  volume BIGINT NOT NULL,
  PRIMARY KEY (symbol, date)
);
CREATE INDEX IF NOT EXISTS price_history_symbol_date_idx ON price_history (symbol, date DESC);

-- Full available history (yfinance period='max'), kept in its own table rather than mixed into
-- price_history - that one is a cheap 1y default window synced for every watchlisted symbol on
-- every scan; max history is a much bigger, explicitly user-triggered one-off per symbol, and
-- keeping the tables separate means the default sync never has to reason about "how much history
-- does this symbol already have" beyond its own 1y window.
CREATE TABLE IF NOT EXISTS price_history_max (
  symbol TEXT NOT NULL,
  date DATE NOT NULL,
  open REAL NOT NULL,
  high REAL NOT NULL,
  low REAL NOT NULL,
  close REAL NOT NULL,
  volume BIGINT NOT NULL,
  PRIMARY KEY (symbol, date)
);
CREATE INDEX IF NOT EXISTS price_history_max_symbol_date_idx ON price_history_max (symbol, date DESC);

-- Saved runs of the (currently single-strategy) EMA-crossover backtest - trades is the full
-- per-trade breakdown (JSONB, same shape backtest.run_ema_crossover returns), lessons is a
-- free-text note the user writes after reviewing a run so the "what did I learn" doesn't live
-- only in their head - shown alongside the stock's own page so it resurfaces next time they look
-- at that symbol instead of getting re-discovered (or re-forgotten) from scratch.
CREATE TABLE IF NOT EXISTS backtests (
  id SERIAL PRIMARY KEY,
  symbol TEXT NOT NULL,
  short_period INTEGER NOT NULL,
  long_period INTEGER NOT NULL,
  from_date DATE,
  to_date DATE,
  total_return_pct REAL,
  win_rate REAL,
  num_trades INTEGER,
  trades JSONB,
  lessons TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS backtests_symbol_idx ON backtests (symbol, created_at DESC);

-- Saved Pine Script templates for the Auto backtest tab - execution happens client-side (PineTS
-- in the browser) against OHLCV pulled from price_history, so this table only stores the script
-- text itself, nothing about any particular run.
CREATE TABLE IF NOT EXISTS auto_backtest_scripts (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  script TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Trading accounts the manual journal's trades belong to. One strategy per account by design -
-- comparing strategies means comparing accounts, so an account is always a single coherent
-- "this is the system I'm running with this money" unit, never a mixed bag.
-- max_position_size_type: 'currency' (absolute ₹) or 'percentage' (of the account's balance at
-- the time of the trade). Both caps are advisory - they surface a warning on the trade form
-- rather than rejecting the trade, since the journal records what you actually did, not what the
-- rules said you should have done.
CREATE TABLE IF NOT EXISTS trade_accounts (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  strategy TEXT,
  strategy_explanation TEXT,
  opening_balance REAL NOT NULL DEFAULT 0,
  max_position_size REAL,
  max_position_size_type TEXT NOT NULL DEFAULT 'currency',
  max_position_count INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 'journal' (hand-logged trades, the Manual Backtesting tab) or 'paper' (live-price simulation,
-- the Paper Trading page). A discriminator rather than a second accounts table: an account is the
-- same thing either way - a name, a strategy, a wallet, and position caps - and every balance and
-- cap function here already works per-account, so splitting the table would mean duplicating all
-- of it. Callers filter by kind; the two never share an account, so the balances stay separate.
ALTER TABLE trade_accounts ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'journal';

-- Per-account trading costs, charged on BOTH sides of a round trip (see lib/tradeCosts.js for the
-- arithmetic and where each field applies). Kept on the account, not the trade: the same broker and
-- the same fill quality apply to everything filed under one wallet, and a rate typed once is a rate
-- that stays right. Nothing derived from these is stored - net P&L is recomputed from the current
-- settings every time, the same rule P&L/R:R/return% already follow.
--   slippage_value + slippage_type - fill quality: rupees per share, or basis points of the fill.
--   brokerage_flat  - rupees per order (the flat ₹20-a-side plans).
--   brokerage_pct   - percent of turnover per side (percentage plans; both may apply, as brokers cap
--                     a percentage plan at a flat fee).
--   other_charges_pct - one combined percent of turnover per side standing in for STT, exchange
--                     transaction charges, SEBI fees, stamp duty and GST. Deliberately one number:
--                     the statutory rates differ by segment and change with every budget, and a
--                     wrong-but-current single rate beats six stale ones.
ALTER TABLE trade_accounts ADD COLUMN IF NOT EXISTS slippage_value REAL NOT NULL DEFAULT 0;
ALTER TABLE trade_accounts ADD COLUMN IF NOT EXISTS slippage_type TEXT NOT NULL DEFAULT 'per_share';
ALTER TABLE trade_accounts ADD COLUMN IF NOT EXISTS brokerage_flat REAL NOT NULL DEFAULT 0;
ALTER TABLE trade_accounts ADD COLUMN IF NOT EXISTS brokerage_pct REAL NOT NULL DEFAULT 0;
ALTER TABLE trade_accounts ADD COLUMN IF NOT EXISTS other_charges_pct REAL NOT NULL DEFAULT 0;

-- Per-account volume-spike scan (see trade_context.volume_spike). What counts as a spike is a
-- property of the strategy, not of the symbol: a breakout account wants 2x on the 10 bars before
-- entry, a mean-reversion one may want something else entirely. Read once, at trade creation, and
-- the values used are copied into the stored snapshot - retuning these changes what FUTURE trades
-- capture, never what past ones already recorded.
ALTER TABLE trade_accounts ADD COLUMN IF NOT EXISTS vol_spike_multiple REAL NOT NULL DEFAULT 2;
ALTER TABLE trade_accounts ADD COLUMN IF NOT EXISTS vol_spike_lookback INTEGER NOT NULL DEFAULT 10;

-- After this many losing trades in a row on this account, Bar Replay interrupts with a reminder
-- (see frontend/src/features/bar-replay/LossStreakDialog.jsx). NULL means off, which is what every
-- existing account gets - a nag nobody asked for is worse than no nag. Per account because the
-- number that should stop you depends on the strategy: a 40%-win-rate breakout system produces
-- four-loss runs as a matter of course, a mean-reversion one rarely does.
ALTER TABLE trade_accounts ADD COLUMN IF NOT EXISTS loss_streak_alert INTEGER;

-- One shareholding-pattern filing, as published by NSE. Keyed on NSE's own `record_id` so a sweep
-- that re-covers a date range already collected upserts the same rows instead of inventing extra
-- quarters - which is what makes the daily job and a 5-year backfill safe to run over each other.
--
-- The PERCENTAGE columns come from the master endpoint (one call covers every listed company). The
-- SHARE-COUNT columns come from the filing's own XBRL, fetched separately and only for filings that
-- actually moved (see app/core/shareholding.py). They are the ones that matter: percentages alone
-- cannot tell a promoter buying from the public apart from new shares being issued to them, because
-- every category sums to 100 either way. `detail_fetched_at` is the "already have it" marker - a
-- filing never changes, and a revision arrives as its own row with its own record_id.
CREATE TABLE IF NOT EXISTS shareholding_filings (
  record_id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  isin TEXT,
  company TEXT,
  -- The period the filing is FOR. A date that isn't a quarter end is an off-cycle filing, which
  -- SEBI only requires after a capital change over 2% - so the date itself is a corporate-action
  -- flag that costs nothing to read.
  period_date DATE NOT NULL,
  submission_date DATE,
  promoter_pct REAL,
  public_pct REAL,
  employee_trust_pct REAL,
  dr_pct REAL,
  is_revision BOOLEAN NOT NULL DEFAULT false,
  xbrl_url TEXT,
  promoter_shares BIGINT,
  public_shares BIGINT,
  total_shares BIGINT,
  promoter_holders INTEGER,
  public_holders INTEGER,
  allotment_date DATE,
  detail_fetched_at TIMESTAMPTZ,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shareholding_symbol_period_idx
  ON shareholding_filings (symbol, period_date);

-- Manually logged trades for the Manual backtest tab - a personal trade journal, not tied to
-- price_history/NSE at all (entry/exit/P&L are exactly what the user typed in, not computed from
-- market data). P&L, R:R, and return% are deliberately NOT stored here - they're derived from
-- entry/exit/stop/target/quantity and computed at read time (frontend) so editing a trade later
-- never leaves a stale derived value behind. `result` starts as that same auto-computed
-- profit/loss/neutral but is a real column since the user can override it by hand.
CREATE TABLE IF NOT EXISTS manual_trades (
  id SERIAL PRIMARY KEY,
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL,
  quantity REAL NOT NULL,
  entry_price REAL NOT NULL,
  exit_price REAL,
  stop_loss REAL,
  target REAL,
  is_open BOOLEAN NOT NULL DEFAULT false,
  result TEXT,
  emotion TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT,
  image_filename TEXT,
  traded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  setup TEXT,
  ideal_risk_amount REAL
);
CREATE INDEX IF NOT EXISTS manual_trades_traded_at_idx ON manual_trades (traded_at DESC);
ALTER TABLE manual_trades ADD COLUMN IF NOT EXISTS setup TEXT;
ALTER TABLE manual_trades ADD COLUMN IF NOT EXISTS ideal_risk_amount REAL;
ALTER TABLE manual_trades ADD COLUMN IF NOT EXISTS account_id INTEGER
  REFERENCES trade_accounts(id) ON DELETE SET NULL;
-- The ONE derived value this table does store, deliberately breaking the rule above: the account
-- wallet balance at the moment the trade was taken. It's a point-in-time fact, not a function of
-- this row - re-deriving it later would silently change every past trade's account-return% the
-- moment a deposit is backdated or an older trade is edited. Written once at trade creation and
-- never recomputed (see db.account_balance_at).
ALTER TABLE manual_trades ADD COLUMN IF NOT EXISTS account_balance_at_trade REAL;
CREATE INDEX IF NOT EXISTS manual_trades_account_idx ON manual_trades (account_id);
-- When the position was actually closed, as opposed to traded_at (when it was opened/journaled).
-- Optional: without it MAE/MFE can't be bounded, so those two metrics are simply not computed.
ALTER TABLE manual_trades ADD COLUMN IF NOT EXISTS exited_at TIMESTAMPTZ;
-- When the position was actually ENTERED, the exact counterpart of exited_at. Distinct from
-- traded_at because the two can genuinely differ: Bar Replay opens a position on a bar from years
-- ago, and traded_at also doubles as the journal's sort/grouping key. Defaults to traded_at on
-- insert, so a hand-logged trade (where the entry IS the traded_at the form asked for) needs to
-- supply nothing, and rows written before this column existed read as NULL - "not recorded",
-- which callers fall back to traded_at for.
ALTER TABLE manual_trades ADD COLUMN IF NOT EXISTS entried_at TIMESTAMPTZ;
-- The second point-in-time snapshot, for the same reason as account_balance_at_trade above: what
-- the chart looked like when this trade was taken (trend, volatility regime, how extended the
-- entry was) plus how far it ran either way. Bars get split-adjusted and revised, so re-deriving
-- this later would silently rewrite the history the user is trying to learn from. Written once at
-- creation, or once on the edit that first supplies an exit - never overwritten. One JSONB blob
-- rather than a column per feature: the feature set will change, and this way that costs no DDL.
-- See trade_context.py.
ALTER TABLE manual_trades ADD COLUMN IF NOT EXISTS trade_context JSONB;
-- The behaviour half of a trade review: WHY it went the way it did, as opposed to the numbers
-- above, which only say what happened. All nullable, and NULL means "not reviewed" - distinct
-- from an empty mistakes list, which is a reviewed trade with nothing wrong in it.
--   mistakes          one or more labels from the Settings list (seeded with 'Normal loss', so a
--                     loss that followed the plan isn't forced into a mistake bucket)
--   execution_checks  {entry_rules, position_size, stop_honored, exit_rules, no_impulse,
--                     followed_plan: bool}, ticked after the trade
--   execution_score   1-10; derived from the checks by the UI, overridable, stored as shown
--   pre_trade_checks  the same keys, ticked on the Bar Replay order ticket BEFORE the fill, so
--                     what you planned can be compared with what you did
ALTER TABLE manual_trades ADD COLUMN IF NOT EXISTS mistakes TEXT[];
ALTER TABLE manual_trades ADD COLUMN IF NOT EXISTS execution_checks JSONB;
ALTER TABLE manual_trades ADD COLUMN IF NOT EXISTS execution_score SMALLINT;
ALTER TABLE manual_trades ADD COLUMN IF NOT EXISTS pre_trade_checks JSONB;
-- The chart at entry. image_filename stays the exit/after shot it always was, so every existing
-- screenshot keeps its meaning.
ALTER TABLE manual_trades ADD COLUMN IF NOT EXISTS image_filename_entry TEXT;

-- Periodic reviews (Keep / Stop / Improve / Test) with the ONE rule change each commits to.
-- change_from is when that change took effect: the Reviews tab splits the account's trades there
-- and compares before with after, so a change is measured instead of remembered. Hand-typed and
-- irreplaceable, so deleting an account keeps its reviews (SET NULL) rather than cascading.
CREATE TABLE IF NOT EXISTS trade_reviews (
  id SERIAL PRIMARY KEY,
  account_id INTEGER REFERENCES trade_accounts(id) ON DELETE SET NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  keep TEXT,
  stop TEXT,
  improve TEXT,
  test TEXT,
  change TEXT,
  change_from DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- OPEN paper-trading positions only. A position leaves this table the moment it fully closes -
-- its realized outcome is written to manual_trades (tagged 'paper', under the paper account), so
-- closed paper trades are journal trades and every existing statistic - win rate, realized P&L,
-- equity curve, drawdown, R-multiples - applies to them with no parallel implementation.
--
-- stop_losses/targets are JSONB lists of {id, price, qty} legs, the exact shape Bar Replay's
-- orderEngine.js already uses, so partial/laddered exits mean the same thing in both places. A
-- leg triggering closes only its own slice; the position stays open at the reduced size.
CREATE TABLE IF NOT EXISTS paper_positions (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES trade_accounts(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL,          -- 'long' | 'short'
  order_type TEXT NOT NULL,         -- 'market' | 'limit'
  status TEXT NOT NULL,             -- 'pending' (resting limit) | 'open' (filled)
  quantity REAL NOT NULL,           -- remaining size; shrinks as ladder legs fill
  entry_price REAL NOT NULL,        -- limit price while pending, fill price once open
  stop_losses JSONB NOT NULL DEFAULT '[]'::jsonb,
  targets JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  opened_at TIMESTAMPTZ            -- when it actually filled; null while pending
);
CREATE INDEX IF NOT EXISTS paper_positions_account_idx ON paper_positions (account_id);
-- The nearest stop when the position was placed (or when its first stop was added). Journaled as
-- the trade's stop_loss instead of whatever stop was live at the close: a stop moved to breakeven
-- or trailed up would otherwise record ~zero risk and make every R figure on that trade
-- meaningless.
ALTER TABLE paper_positions ADD COLUMN IF NOT EXISTS initial_stop_loss REAL;

-- Deposits and withdrawals against an account's wallet, plus manual corrections to the running
-- balance curve (broker true-ups that aren't trades themselves).
CREATE TABLE IF NOT EXISTS balance_adjustments (
  id SERIAL PRIMARY KEY,
  amount REAL NOT NULL,
  type TEXT NOT NULL, -- 'add' (deposit) | 'subtract' (withdrawal)
  reason TEXT,
  notes TEXT,
  adjusted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE balance_adjustments ADD COLUMN IF NOT EXISTS account_id INTEGER
  REFERENCES trade_accounts(id) ON DELETE CASCADE;

-- Live login sessions (app/core/auth.py). Only the SHA-256 of each cookie token is here, so a
-- database dump hands over no usable session. Rows are deleted on logout, on expiry, and whenever
-- the credentials change; `last_seen` is what the idle timeout measures.
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  user_agent TEXT
);

-- Browsers that have completed a FULL login (password + PIN) and may therefore unlock with the PIN
-- alone until `expires_at`. Same storage rule as auth_sessions: only the hash of the cookie token.
-- `pin_failures` is what caps PIN guessing - a few wrong ones and the row is deleted, which demotes
-- that browser back to a full login.
CREATE TABLE IF NOT EXISTS auth_devices (
  token_hash TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  pin_failures INTEGER NOT NULL DEFAULT 0,
  user_agent TEXT
);

-- Daily usage-time + "did they analyze/review today" signals for the consistency/streak feature
-- (Profile modal). "traded" is deliberately NOT a column here - it's derived live from
-- manual_trades.created_at wherever needed, so it can never drift out of sync with the trade
-- journal itself.
CREATE TABLE IF NOT EXISTS daily_activity (
  date DATE PRIMARY KEY,
  seconds_active INTEGER NOT NULL DEFAULT 0,
  analyzed BOOLEAN NOT NULL DEFAULT false,
  reviewed BOOLEAN NOT NULL DEFAULT false
);

-- NSE's full listed-equity master (SYMBOL, NAME OF COMPANY, SERIES, DATE OF LISTING, ISIN NUMBER
-- from the exchange's EQUITY_L.csv) - independent of scraped_items/watchlist, which only ever
-- hold symbols the user has actually looked at. This is the reference list the "manage stocks"
-- settings tab searches/browses; re-importing a fresh CSV just upserts, so it stays current.
CREATE TABLE IF NOT EXISTS stocks_master (
  symbol TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  series TEXT,
  listing_date DATE,
  isin TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stocks_master_name_idx ON stocks_master (name);
-- The SME (EMERGE) board ships as its own EQUITY_L-shaped CSV from NSE, with the same columns and
-- its own series codes (SM/ST). `board` is derived from SERIES at import (see stocks_master.py) so
-- one importer covers both files. `market_lot` matters far more on SME than on the main board:
-- those scrips trade only in fixed lots, so a quantity that isn't a multiple of the lot is not a
-- real trade. Both are nullable/defaulted, so rows imported before this existed read as MAIN.
-- NSE's top gainers/losers table, one row per trading session. Keyed by the SESSION date parsed
-- out of NSE's own timestamp (not by when it was fetched): the table only moves after the close,
-- so re-fetching it during the day would spend requests to get the same numbers back. The whole
-- normalised payload (every index bucket, both directions) is stored as one blob because it
-- arrives as one - splitting it into rows would only be re-joined on the way out.
CREATE TABLE IF NOT EXISTS market_movers (
  trade_date DATE PRIMARY KEY,
  payload JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The microcap universe as of one weekly pull (see app/core/microcap.py): screener.in fundamentals
-- joined with bhavcopy strength and NSE shareholding, one blob per day like market_movers. Old
-- snapshots stay, so a later quarter can be diffed against an earlier one.
CREATE TABLE IF NOT EXISTS microcap_snapshots (
  as_of DATE PRIMARY KEY,
  payload JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every broker-tradebook fill already turned into a journal trade (app/core/tradebook.py), keyed by
-- the fill's fingerprint, so re-importing an overlapping date range adds nothing twice. Cascades
-- with its trade: delete the journal row and its fills become importable again.
CREATE TABLE IF NOT EXISTS tradebook_fills (
  fingerprint TEXT PRIMARY KEY,
  manual_trade_id INTEGER NOT NULL REFERENCES manual_trades(id) ON DELETE CASCADE,
  broker TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A long-term thesis on one microcap: why you're watching it, and the numbers that would break it.
-- Every weekly pull re-checks these against the fresh snapshot (microcap.thesis_breaches) and writes
-- an alert for a breach it hasn't reported yet. `key` is the NSE symbol, or the BSE code for a
-- BSE-only company. `baseline` is the stock's snapshot row when the thesis was written.
CREATE TABLE IF NOT EXISTS microcap_theses (
  key TEXT PRIMARY KEY,
  note TEXT NOT NULL DEFAULT '',
  min_roce REAL,
  max_pe REAL,
  max_promoter_drop REAL,
  baseline JSONB,
  last_breaches JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE stocks_master ADD COLUMN IF NOT EXISTS board TEXT NOT NULL DEFAULT 'MAIN';

-- Which exchange this row's `symbol` is a symbol ON, and its BSE scrip code when it has one.
--
-- ONE ROW PER COMPANY, not per listing. Most BSE names are the same companies already listed on
-- NSE, and a row each would double the master, split every watchlist and give one company two
-- stock pages. So a dual-listed company stays a single row under its NSE symbol and merely gains
-- `bse_code`; only BSE-EXCLUSIVE scrips get a row of their own, with exchange = 'BSE'. The join is
-- the ISIN, which both exchanges publish (see db.upsert_bse_master).
--
-- Everything downstream - watchlists, price history, events, the trade journal, Bar Replay - still
-- stores a bare symbol and needed no migration at all; `exchange` only decides which ticker suffix
-- price fetching uses (.NS vs .BO) and which badge the UI shows.
ALTER TABLE stocks_master ADD COLUMN IF NOT EXISTS exchange TEXT NOT NULL DEFAULT 'NSE';
ALTER TABLE stocks_master ADD COLUMN IF NOT EXISTS bse_code TEXT;
CREATE INDEX IF NOT EXISTS stocks_master_isin_idx ON stocks_master (isin);
ALTER TABLE stocks_master ADD COLUMN IF NOT EXISTS market_lot INTEGER;
ALTER TABLE stocks_master ADD COLUMN IF NOT EXISTS face_value REAL;

-- Alerts: levels the user asked to be told about, and things the broker did. One feed, two kinds
-- (see app/core/alerts.py). A fired alert is kept, not deleted - "what did I get told and when"
-- is the whole point of a feed.
CREATE TABLE IF NOT EXISTS alerts (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'price',  -- 'price' (armed by the user) | 'order' (written by the mirror)
  symbol TEXT,
  condition TEXT,                      -- 'above' | 'below', price alerts only
  price REAL,                          -- the level being watched
  note TEXT,
  recurring BOOLEAN NOT NULL DEFAULT false,  -- re-arms itself after firing
  active BOOLEAN NOT NULL DEFAULT true,
  triggered_at TIMESTAMPTZ,
  triggered_price REAL,
  message TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS alerts_active_idx ON alerts (active, kind);
-- A workflow's own inbox reads its notifications by the workflow id in meta.
CREATE INDEX IF NOT EXISTS alerts_workflow_idx ON alerts ((meta->>'workflow_id')) WHERE kind = 'workflow';
-- Added when alerts grew past "above/below a level" into the full condition set. All nullable and
-- all additive: a row written before this still reads correctly, because `recurring` remains the
-- fallback for trigger_mode (see alerts.trigger_of) and the conditions that need the extra columns
-- simply did not exist yet.
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS price2 REAL;              -- the channel's other bound
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS trigger_mode TEXT;        -- once | once_per_day | every_time
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;   -- disarms itself after this
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS reference_price REAL;     -- what moving_* measures from
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS last_price REAL;          -- previous observation, for crossings
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS fire_count INTEGER NOT NULL DEFAULT 0;

-- The broker's order book, mirrored. Dhan's own book is intraday-only, so this is also the record
-- of what was sent today after the day ends. Keyed on Dhan's order id: this table never invents a
-- row, it only ever copies one.
CREATE TABLE IF NOT EXISTS live_orders (
  order_id TEXT PRIMARY KEY,
  parent_order_id TEXT,
  correlation_id TEXT,
  status TEXT,
  symbol TEXT,
  security_id TEXT,
  side TEXT,
  product TEXT,
  order_type TEXT,
  leg TEXT,
  quantity REAL,
  filled_qty REAL,
  avg_price REAL,
  price REAL,
  trigger_price REAL,
  error TEXT,
  raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  first_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_orders_seen_idx ON live_orders (first_seen);

-- The broker's position book, mirrored. Replaced wholesale every sweep, because a position that
-- vanished from Dhan's book is flat and a leftover row would say otherwise.
CREATE TABLE IF NOT EXISTS live_positions (
  security_id TEXT PRIMARY KEY,
  symbol TEXT,
  product TEXT,
  position_type TEXT,
  net_qty REAL,
  buy_qty REAL,
  sell_qty REAL,
  buy_avg REAL,
  sell_avg REAL,
  realised REAL,
  unrealised REAL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every order this app tried to send, written BEFORE the request goes out. Its reason to exist is
-- the request that times out: the correlation id is here, so the order book can be searched for it
-- instead of the order being sent a second time.
CREATE TABLE IF NOT EXISTS live_intents (
  correlation_id TEXT PRIMARY KEY,
  symbol TEXT,
  payload JSONB NOT NULL,
  order_id TEXT,
  status TEXT,           -- null while in flight, then Dhan's answer, or 'unconfirmed'
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at TIMESTAMPTZ
);

-- Bookkeeping for the engine's bar cache (app/core/minute_data.py). The bars stay in parquet files
-- under MINUTE_DATA_DIR; this holds each stock's sliding expiry (every use pushes it 2 weeks out,
-- an expired stock's files are deleted) and its built 1D series, so a restart reloads the series
-- instead of rebuilding it. Nothing here is user data: losing a row only costs a re-fetch.
CREATE TABLE IF NOT EXISTS minute_cache (
  symbol TEXT PRIMARY KEY,
  last_used TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  daily_key TEXT,        -- the source files' mtimes the series was built from; a change rebuilds it
  daily JSONB            -- [days, events, patched, jumps] as _full_days returns them
);

-- The algo engine's background runs (app/services/engine_jobs.py). `request` is the same body the
-- run-now endpoint takes, so a job is replayable as-is. Results stay files under the engine folder;
-- a job only points at them.
CREATE TABLE IF NOT EXISTS engine_jobs (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL,                      -- 'backtest' | 'sweep' | 'autotune'
  request JSONB NOT NULL,
  label TEXT,
  status TEXT NOT NULL DEFAULT 'queued',   -- queued | running | done | failed | cancelled | interrupted
  priority INT NOT NULL DEFAULT 0,         -- higher first, then oldest first
  cancel BOOLEAN NOT NULL DEFAULT false,   -- asked to stop while running; the worker checks between stocks
  progress JSONB,                          -- {done, total} while it runs
  result JSONB,                            -- where the output is: {batch, ids} | {sweep} | {batch, ids, errors}
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS engine_jobs_queue ON engine_jobs (status, priority DESC, id);

-- Chart scans (the chart modal's slideshow, frontend components/ChartModal.tsx): a list of stocks
-- flipped through one chart at a time, and the A/B/C priority marked on each. `symbols` is the
-- list as it was when the scan started (a watchlist changes; the scan is a record), `position`
-- where it was left, so it can be resumed.
CREATE TABLE IF NOT EXISTS scans (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  source TEXT NOT NULL,            -- 'watchlist:<name>' or what table it came from
  symbols JSONB NOT NULL,
  position INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS scan_marks (
  scan_id BIGINT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  priority TEXT CHECK (priority IN ('A', 'B', 'C')),  -- null with a note = noted, not ranked
  note TEXT,
  price NUMERIC,                   -- the last price on the chart when it was marked
  marked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (scan_id, symbol)
);

-- Personal net worth + money goals (/finance). Balances, not transactions: a goal only needs to
-- know what each account is worth, so the user records one value per item per month
-- (fin_snapshots) instead of syncing every transaction - Indian banks offer no API to an
-- individual, and the Account Aggregator network needs a regulated FIU. The arithmetic is all in
-- frontend/src/lib/goalMath.ts.
--   kind: bank|fd|mf|stock|epf|ppf|nps|gold|property|cash|other|loan|credit_card - the last two are
--         liabilities. asset_class drives the allocation split; is_liquid the emergency-fund count.
--   source + external_key: 'manual', or an item kept in step with another feed - 'cas' (ISIN or
--         folio:scheme from a CAS PDF), 'trade_account' (the account id). The pair is unique so a
--         re-imported statement updates its item instead of duplicating it.
CREATE TABLE IF NOT EXISTS fin_items (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  asset_class TEXT NOT NULL DEFAULT 'other',
  is_liquid BOOLEAN NOT NULL DEFAULT false,
  interest_pct REAL,
  source TEXT NOT NULL DEFAULT 'manual',
  external_key TEXT,
  archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source, external_key)
);
-- holdings: a CAS item's positions from its latest statement - [{isin, name, units, price, symbol}]
-- - so /api/finance/live can reprice it between statements (app/core/fin_live.py). NULL for
-- anything without units (manual items, NPS, bonds).
ALTER TABLE fin_items ADD COLUMN IF NOT EXISTS holdings JSONB;
CREATE TABLE IF NOT EXISTS fin_snapshots (
  id SERIAL PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES fin_items(id) ON DELETE CASCADE,
  as_of DATE NOT NULL,
  value REAL NOT NULL,           -- always positive; a liability's kind makes it subtract
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (item_id, as_of)
);
-- funding: [{item_id, pct}] - which share of which item is earmarked for this goal. JSONB rather
-- than a join table: it is only ever read and written whole, with its goal.
CREATE TABLE IF NOT EXISTS fin_goals (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'savings',
  target_amount REAL NOT NULL,
  target_date DATE NOT NULL,
  priority INTEGER NOT NULL DEFAULT 3,
  expected_return_pct REAL NOT NULL DEFAULT 7,
  monthly_contribution REAL NOT NULL DEFAULT 0,
  funding JSONB NOT NULL DEFAULT '[]',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS fin_cashflow (
  month DATE PRIMARY KEY,        -- first of the month
  income REAL NOT NULL DEFAULT 0,
  expenses REAL NOT NULL DEFAULT 0
);

-- Autopilot (app/services/autopilot.py, app/core/autopilot.py): a screener.in screen -> a strategy
-- -> a daily summary. `config` is the whole validated config (autopilot.defaults() shape) - read and
-- written whole, so JSONB rather than columns. Every saved change lands in autopilot_config_history
-- with what changed, so a day's result can be read against the config that produced it.
CREATE TABLE IF NOT EXISTS autopilots (
  id BIGSERIAL PRIMARY KEY,
  config JSONB NOT NULL,
  paused BOOLEAN NOT NULL DEFAULT false,
  paused_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS autopilot_config_history (
  id BIGSERIAL PRIMARY KEY,
  autopilot_id BIGINT NOT NULL REFERENCES autopilots(id) ON DELETE CASCADE,
  config JSONB NOT NULL,
  changes JSONB NOT NULL DEFAULT '[]',
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One row per Autopilot per trading day - the point-in-time universe (what the screen said that
-- morning, which a screen re-run later can never reproduce), each step's outcome, both results and
-- the market tag. `steps` is {pick|check|handover|collect|backtest|summary: {status, at, note}}.
CREATE TABLE IF NOT EXISTS autopilot_days (
  autopilot_id BIGINT NOT NULL REFERENCES autopilots(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  config_id BIGINT,                 -- autopilot_config_history row in force that morning
  screen JSONB,                     -- {name, total, fetched}: what the screen returned
  universe JSONB,                   -- kept stocks [{symbol, name, rank, turnover_cr, close, security_id, note}]
  dropped JSONB,                    -- [{symbol, reason}]
  steps JSONB NOT NULL DEFAULT '{}',
  backtest JSONB,                   -- day_numbers() of the shadow backtest
  backtest_run TEXT,                -- its run id under <engine_dir>/runs/
  paper JSONB,                      -- day_numbers() of the engine's own paper/live report
  paper_report TEXT,                -- that report's file name
  regime JSONB,
  summary TEXT,
  PRIMARY KEY (autopilot_id, day)
);
"""


def connect():
    return psycopg.connect(DATABASE_URL, row_factory=dict_row, autocommit=True)


def init_schema():
    with connect() as conn:
        conn.execute(SCHEMA)


def purge_old(days=14):
    with connect() as conn:
        conn.execute("DELETE FROM scraped_items WHERE scraped_at < now() - interval '%s days'" % days)


def _vec(embedding):
    """pgvector has no Python-list adapter without the extra `pgvector` package; cast a literal
    instead. None passes through as NULL (embedding step failed but the report itself is still
    worth keeping) - NULL::vector is valid SQL, it just won't surface in similarity_search."""
    return None if embedding is None else "[" + ",".join(map(str, embedding)) + "]"


def insert_scraped_item(symbol, markdown, embedding):
    with connect() as conn:
        conn.execute(
            "INSERT INTO scraped_items (symbol, content_markdown, embedding) VALUES (%s, %s, %s::vector)",
            (symbol, markdown, _vec(embedding)),
        )


def list_recent_items(limit=20):
    with connect() as conn:
        return conn.execute(
            "SELECT id, symbol, content_markdown, scraped_at FROM scraped_items "
            "ORDER BY scraped_at DESC LIMIT %s",
            (limit,),
        ).fetchall()


def list_symbols():
    """Every tracked symbol: anything with a scraped report, plus anything on a watchlist. A price
    doesn't need a report, and a watchlisted stock that had never been scraped (or had its reports
    cleared) used to drop out of /api/stocks entirely - unpriced, and missing from its own watchlist
    tab. Watchlist-only symbols come back with report_count 0 and no last_scraped."""
    with connect() as conn:
        return conn.execute(
            "SELECT symbol, sum(reports)::int AS report_count, max(scraped_at) AS last_scraped FROM ("
            "  SELECT symbol, 1 AS reports, scraped_at FROM scraped_items"
            "  UNION ALL SELECT DISTINCT symbol, 0, NULL::timestamptz FROM watchlist"
            ") s GROUP BY symbol ORDER BY max(scraped_at) DESC NULLS LAST, symbol"
        ).fetchall()


def search_symbols(query="", limit=30):
    """Distinct scraped symbols matching a case-insensitive substring, most recent first."""
    with connect() as conn:
        return conn.execute(
            "SELECT symbol, max(scraped_at) AS last_scraped FROM scraped_items "
            "WHERE symbol ILIKE %s GROUP BY symbol ORDER BY last_scraped DESC LIMIT %s",
            (f"%{query}%", limit),
        ).fetchall()


def list_items_for_symbol(symbol):
    with connect() as conn:
        return conn.execute(
            "SELECT id, symbol, content_markdown, scraped_at FROM scraped_items "
            "WHERE symbol = %s ORDER BY scraped_at DESC",
            (symbol,),
        ).fetchall()


def has_recent_item(symbol, hours=24):
    """True if symbol has a scraped report from within the last `hours` - skip re-analyzing it."""
    with connect() as conn:
        row = conn.execute(
            "SELECT max(scraped_at) AS latest FROM scraped_items WHERE symbol = %s", (symbol,)
        ).fetchone()
    return bool(row and row["latest"] and row["latest"] > datetime.now(timezone.utc) - timedelta(hours=hours))


def latest_item_markdown(symbol):
    with connect() as conn:
        row = conn.execute(
            "SELECT content_markdown FROM scraped_items WHERE symbol = %s "
            "ORDER BY scraped_at DESC LIMIT 1",
            (symbol,),
        ).fetchone()
    return row["content_markdown"] if row else None


def delete_item(item_id):
    with connect() as conn:
        conn.execute("DELETE FROM scraped_items WHERE id = %s", (item_id,))


def delete_symbol(symbol):
    """Deletes every scraped/analyzed report for a symbol - removes it from the tracked list entirely."""
    with connect() as conn:
        conn.execute("DELETE FROM scraped_items WHERE symbol = %s", (symbol,))


def similarity_search(query_embedding, limit=5):
    with connect() as conn:
        return conn.execute(
            "SELECT id, symbol, content_markdown, scraped_at FROM scraped_items "
            "ORDER BY embedding <=> %s::vector LIMIT %s",
            (_vec(query_embedding), limit),
        ).fetchall()


def get_cached_news(symbol, max_age_hours=24):
    """Returns cached news for symbol if scraped within max_age_hours, else None (caller should re-scrape)."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT title, summary, url, published_at, sentiment_label, sentiment_score, source, origin, "
            "scraped_at, laya_tags FROM stock_news WHERE symbol = %s ORDER BY published_at DESC NULLS LAST",
            (symbol,),
        ).fetchall()
    if not rows:
        return None
    newest_scrape = max(r["scraped_at"] for r in rows)
    if newest_scrape < datetime.now(timezone.utc) - timedelta(hours=max_age_hours):
        return None
    return rows


def save_news(symbol, items):
    """Replaces the cached news for a symbol wholesale with a freshly scraped list."""
    with connect() as conn:
        conn.execute("DELETE FROM stock_news WHERE symbol = %s", (symbol,))
        for item in items:
            conn.execute(
                "INSERT INTO stock_news (symbol, title, summary, url, published_at, "
                "sentiment_label, sentiment_score, source, origin) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)",
                (
                    symbol, item["title"], item["summary"], item["url"], item.get("published_at"),
                    item.get("sentiment_label"), item.get("sentiment_score"), item.get("source"),
                    item.get("origin"),
                ),
            )


# The three places news lands, and how to read each row's text. Only news rows of stock_events
# are tagged - a price move or volume spike has no text worth classifying.
_NEWS_TABLES = {
    "stock_news": "SELECT id, title, summary FROM stock_news WHERE laya_tags IS NULL",
    "top_news": "SELECT id, title, summary FROM top_news WHERE laya_tags IS NULL",
    "stock_events": "SELECT id, headline AS title, detail AS summary FROM stock_events "
                    "WHERE laya_tags IS NULL AND event_type IN ('news', 'research')",
}


def untagged_news(limit=25):
    """News rows across every table that the classifier hasn't tagged yet, newest ids first."""
    rows = []
    with connect() as conn:
        for table, query in _NEWS_TABLES.items():
            rows += [{**r, "table": table} for r in
                     conn.execute(f"{query} ORDER BY id DESC LIMIT %s", (limit,)).fetchall()]
    return rows[:limit]


def set_news_tags(table, row_id, tags):
    if table not in _NEWS_TABLES:
        raise ValueError(f"{table} isn't a news table")
    with connect() as conn:
        conn.execute(f"UPDATE {table} SET laya_tags = %s WHERE id = %s", (Jsonb(tags), row_id))


def top_news_is_fresh(max_age_hours=24):
    """True if the top-news cache has been scraped within max_age_hours (caller should re-scrape
    the first page wholesale if not - see save_top_news)."""
    with connect() as conn:
        newest = conn.execute("SELECT max(scraped_at) AS t FROM top_news").fetchone()["t"]
    return bool(newest) and newest >= datetime.now(timezone.utc) - timedelta(hours=max_age_hours)


def count_top_news():
    with connect() as conn:
        return conn.execute("SELECT count(*) AS n FROM top_news").fetchone()["n"]


def get_top_news_page(offset, limit):
    """Paginated slice of the cached top-news feed, newest first."""
    with connect() as conn:
        return conn.execute(
            "SELECT title, summary, url, published_at, source, isins, laya_tags "
            "FROM top_news ORDER BY published_at DESC NULLS LAST OFFSET %s LIMIT %s",
            (offset, limit),
        ).fetchall()


def save_top_news(items):
    """Replaces the cached top-news wholesale with a freshly scraped list - used for the daily
    from-scratch refresh (force=true or a stale cache)."""
    with connect() as conn:
        conn.execute("DELETE FROM top_news")
        for item in items:
            conn.execute(
                "INSERT INTO top_news (title, summary, url, published_at, source, isins) "
                "VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (url) DO NOTHING",
                (item["title"], item["summary"], item["url"], item.get("published_at"),
                 item.get("source"), item.get("isins")),
            )


def append_top_news(items):
    """Adds more (older) pages to the existing cache without clearing it - used when a scroll
    request needs deeper pages than what's cached so far."""
    with connect() as conn:
        for item in items:
            conn.execute(
                "INSERT INTO top_news (title, summary, url, published_at, source, isins) "
                "VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (url) DO NOTHING",
                (item["title"], item["summary"], item["url"], item.get("published_at"),
                 item.get("source"), item.get("isins")),
            )


def get_isin_cache(symbol):
    with connect() as conn:
        row = conn.execute("SELECT isin FROM symbol_isin WHERE symbol = %s", (symbol,)).fetchone()
    return row["isin"] if row else None


def set_isin_cache(symbol, isin):
    with connect() as conn:
        conn.execute(
            "INSERT INTO symbol_isin (symbol, isin) VALUES (%s, %s) "
            "ON CONFLICT (symbol) DO UPDATE SET isin = excluded.isin",
            (symbol, isin),
        )


def list_watchlist():
    """Every watchlisted symbol with its list name(s) - one row per (symbol, list) membership,
    since a stock can now live in more than one list."""
    with connect() as conn:
        return conn.execute(
            "SELECT symbol, list_name FROM watchlist ORDER BY list_name, added_at"
        ).fetchall()


_NEXT_POSITION_INSERT = (
    "INSERT INTO watchlists (name, position) "
    "SELECT %s, COALESCE(MAX(position), 0) + 1 FROM watchlists "
    "ON CONFLICT (name) DO NOTHING"
)


def set_watchlist(symbol, list_name):
    """Adds symbol to a list (no-op if it's already there). Also registers the list name (appended
    after the current last tab) so it persists as a tab even if every symbol later leaves it."""
    with connect() as conn:
        conn.execute(_NEXT_POSITION_INSERT, (list_name,))
        conn.execute(
            "INSERT INTO watchlist (symbol, list_name) VALUES (%s, %s) "
            "ON CONFLICT (symbol, list_name) DO NOTHING",
            (symbol, list_name),
        )


def remove_from_watchlist(symbol, list_name=None):
    """Removes symbol from one list, or from every list it's in when list_name is omitted (used
    when the stock itself is deleted)."""
    with connect() as conn:
        if list_name is None:
            conn.execute("DELETE FROM watchlist WHERE symbol = %s", (symbol,))
        else:
            conn.execute(
                "DELETE FROM watchlist WHERE symbol = %s AND list_name = %s", (symbol, list_name)
            )


def list_watchlist_names():
    """All list names in user-chosen (drag-and-drop) order. Auto-registers any list_name still
    referenced by a watchlist row but never registered (e.g. data from before `watchlists`
    existed), appending them alphabetically, so every list becomes draggable from here on."""
    with connect() as conn:
        orphans = conn.execute(
            "SELECT DISTINCT list_name FROM watchlist WHERE list_name NOT IN (SELECT name FROM watchlists) "
            "ORDER BY list_name"
        ).fetchall()
        for row in orphans:
            conn.execute(_NEXT_POSITION_INSERT, (row["list_name"],))
        rows = conn.execute("SELECT name FROM watchlists ORDER BY position, name").fetchall()
    return [r["name"] for r in rows]


def create_watchlist(name):
    with connect() as conn:
        conn.execute(_NEXT_POSITION_INSERT, (name,))


def rename_watchlist(old_name, new_name):
    with connect() as conn:
        conn.execute("UPDATE watchlist SET list_name = %s WHERE list_name = %s", (new_name, old_name))
        renamed = conn.execute("UPDATE watchlists SET name = %s WHERE name = %s", (new_name, old_name))
        if renamed.rowcount == 0:
            conn.execute(_NEXT_POSITION_INSERT, (new_name,))


def delete_watchlist(name):
    """Deletes a list's own row - caller (API) must confirm it's empty first, since a nonempty
    list is really just implied by its symbols' list_name and would reappear on the next read."""
    with connect() as conn:
        conn.execute("DELETE FROM watchlists WHERE name = %s", (name,))


def reorder_watchlists(names):
    """Sets tab order from a full drag-and-drop-reordered name list - position = index."""
    with connect() as conn:
        for i, name in enumerate(names):
            conn.execute("UPDATE watchlists SET position = %s WHERE name = %s", (i, name))


def insert_event(symbol, event_type, dedup_key, headline, detail, url, event_time,
                 sentiment_label, sentiment_score):
    """Inserts one event; returns True if it was new, False if the dedup key already existed."""
    with connect() as conn:
        row = conn.execute(
            "INSERT INTO stock_events (symbol, event_type, dedup_key, headline, detail, url, "
            "event_time, sentiment_label, sentiment_score) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) "
            "ON CONFLICT (symbol, event_type, dedup_key) DO NOTHING RETURNING id",
            (symbol, event_type, dedup_key, headline, detail, url, event_time,
             sentiment_label, sentiment_score),
        ).fetchone()
    return row is not None


def list_events(list_name=None, symbol=None, from_date=None, to_date=None, limit=100):
    """Event feed, newest first. list_name scopes to one watchlist via join; symbol to one stock;
    from_date/to_date (inclusive, YYYY-MM-DD) filter on event_time - events with no event_time
    (shouldn't happen now that every scan path sets one, but defensively) are excluded once a
    date filter is applied, since they can't be placed in the range."""
    # A symbol can belong to more than one list now - filtered to one list_name, the composite
    # (symbol, list_name) key means a plain join can't fan out; unfiltered, joining every
    # membership would duplicate the event row per list, so pick one arbitrarily via LATERAL.
    if list_name:
        query = (
            "SELECT e.id, e.symbol, e.event_type, e.headline, e.detail, e.url, e.event_time, "
            "e.sentiment_label, e.sentiment_score, e.scraped_at, e.laya_tags, w.list_name "
            "FROM stock_events e JOIN watchlist w ON w.symbol = e.symbol AND w.list_name = %s"
        )
        params = [list_name]
    else:
        query = (
            "SELECT e.id, e.symbol, e.event_type, e.headline, e.detail, e.url, e.event_time, "
            "e.sentiment_label, e.sentiment_score, e.scraped_at, e.laya_tags, w.list_name "
            "FROM stock_events e LEFT JOIN LATERAL "
            "(SELECT list_name FROM watchlist w2 WHERE w2.symbol = e.symbol LIMIT 1) w ON true"
        )
        params = []
    conditions = []
    if symbol:
        conditions.append("e.symbol = %s")
        params.append(symbol)
    if from_date:
        conditions.append("e.event_time >= %s")
        params.append(from_date)
    if to_date:
        conditions.append("e.event_time < %s::date + interval '1 day'")
        params.append(to_date)
    if conditions:
        query += " WHERE " + " AND ".join(conditions)
    query += " ORDER BY e.event_time DESC NULLS LAST, e.scraped_at DESC LIMIT %s"
    params.append(limit)
    with connect() as conn:
        return conn.execute(query, params).fetchall()


def attention_scores(list_name=None, symbol=None, baseline_days=30, recent_days=3):
    """Attention (event-coverage volume) for each symbol relative to its own recent history -
    recent_count is stock_events in the last `recent_days`; baseline_avg is the avg events/day
    over the `baseline_days` before that (the recent window is excluded from the baseline so a
    spike doesn't dilute its own comparison point). ratio = recent_avg / baseline_avg, None when
    there's no baseline yet (a symbol with zero prior events - any activity there counts as brand
    new attention, not "N times normal"). This is "is this stock getting more coverage than
    usual right now", distinct from any single event's sentiment or size - see
    docs/events-feed.md."""
    now = datetime.now(timezone.utc)
    recent_cutoff = now - timedelta(days=recent_days)
    baseline_cutoff = now - timedelta(days=baseline_days)
    # A symbol can belong to more than one list now. Filtered, the WHERE clause below narrows the
    # plain join back down to one row per symbol same as before; unfiltered, LATERAL picks one
    # membership instead of duplicating the symbol once per list it's in.
    join = (
        "LEFT JOIN watchlist w ON w.symbol = e.symbol"
        if list_name
        else "LEFT JOIN LATERAL (SELECT list_name FROM watchlist w2 WHERE w2.symbol = e.symbol LIMIT 1) w ON true"
    )
    query = (
        "SELECT e.symbol, w.list_name, "
        "COUNT(*) FILTER (WHERE e.event_time >= %s) AS recent_count, "
        "COUNT(*) FILTER (WHERE e.event_time >= %s AND e.event_time < %s) AS baseline_count "
        f"FROM stock_events e {join} "
        "WHERE e.event_time >= %s"
    )
    params = [recent_cutoff, baseline_cutoff, recent_cutoff, baseline_cutoff]
    if list_name:
        query += " AND w.list_name = %s"
        params.append(list_name)
    if symbol:
        query += " AND e.symbol = %s"
        params.append(symbol)
    query += " GROUP BY e.symbol, w.list_name"
    with connect() as conn:
        rows = conn.execute(query, params).fetchall()

    baseline_window_days = max(baseline_days - recent_days, 1)
    results = []
    for r in rows:
        baseline_avg = r["baseline_count"] / baseline_window_days
        recent_avg = r["recent_count"] / recent_days
        ratio = round(recent_avg / baseline_avg, 2) if baseline_avg > 0 else None
        results.append({
            "symbol": r["symbol"],
            "list_name": r["list_name"],
            "recent_count": r["recent_count"],
            "baseline_count": r["baseline_count"],
            "baseline_avg": round(baseline_avg, 2),
            "ratio": ratio,
            "is_new_attention": baseline_avg == 0 and r["recent_count"] > 0,
        })
    # New-attention symbols (no baseline at all - can't express as "Nx normal") sort first, then
    # by ratio descending, then raw recent_count as a tiebreaker.
    results.sort(key=lambda r: (r["ratio"] is not None, -(r["ratio"] or 0), -r["recent_count"]))
    return results


def list_watch_rules():
    with connect() as conn:
        return conn.execute("SELECT * FROM watch_rules ORDER BY name").fetchall()


def get_watch_rule(name):
    with connect() as conn:
        return conn.execute("SELECT * FROM watch_rules WHERE name = %s", (name,)).fetchone()


def get_watch_rule_by_id(rule_id):
    with connect() as conn:
        return conn.execute("SELECT * FROM watch_rules WHERE id = %s", (rule_id,)).fetchone()


def create_watch_rule(name, rule_text, max_pe, ema_short, ema_long, no_negative_events_days):
    with connect() as conn:
        conn.execute(
            "INSERT INTO watch_rules (name, rule_text, max_pe, ema_short, ema_long, "
            "no_negative_events_days) VALUES (%s, %s, %s, %s, %s, %s) "
            "ON CONFLICT (name) DO UPDATE SET rule_text = excluded.rule_text, "
            "max_pe = excluded.max_pe, ema_short = excluded.ema_short, ema_long = excluded.ema_long, "
            "no_negative_events_days = excluded.no_negative_events_days",
            (name, rule_text, max_pe, ema_short, ema_long, no_negative_events_days),
        )


def delete_watch_rule(rule_id):
    with connect() as conn:
        conn.execute("DELETE FROM watch_rules WHERE id = %s", (rule_id,))


def get_cached(symbol, kind, max_age_minutes):
    """Returns cached data for (symbol, kind) if fresher than max_age_minutes, else None."""
    with connect() as conn:
        row = conn.execute(
            "SELECT data, cached_at FROM stock_cache WHERE symbol = %s AND kind = %s",
            (symbol, kind),
        ).fetchone()
    if not row or row["cached_at"] < datetime.now(timezone.utc) - timedelta(minutes=max_age_minutes):
        return None
    return row["data"]


def set_cached(symbol, kind, data):
    with connect() as conn:
        conn.execute(
            "INSERT INTO stock_cache (symbol, kind, data, cached_at) VALUES (%s, %s, %s, now()) "
            "ON CONFLICT (symbol, kind) DO UPDATE SET data = excluded.data, cached_at = excluded.cached_at",
            (symbol, kind, Jsonb(data)),
        )


def clear_cache():
    with connect() as conn:
        conn.execute("DELETE FROM stock_cache")


def get_paper_prices(symbols):
    """{symbol: {"price", "sector", "fetched_at"}} for the symbols that have ever been quoted,
    however long ago. No TTL check on purpose - the caller wants a last-known price to show
    *while* the fresh one is on its way, and decides for itself whether the timestamp is old
    enough to act on."""
    symbols = list(symbols)
    if not symbols:
        return {}
    with connect() as conn:
        rows = conn.execute(
            "SELECT symbol, price, sector, fetched_at FROM paper_price_cache WHERE symbol = ANY(%s)",
            (symbols,),
        ).fetchall()
    return {
        r["symbol"]: {"price": float(r["price"]), "sector": r["sector"], "fetched_at": r["fetched_at"]}
        for r in rows
    }


def set_paper_price(symbol, price, sector=None):
    # COALESCE, not overwrite: a quote that came back without a sector must not erase the one an
    # earlier quote already established.
    with connect() as conn:
        conn.execute(
            "INSERT INTO paper_price_cache (symbol, price, sector, fetched_at) VALUES (%s, %s, %s, now()) "
            "ON CONFLICT (symbol) DO UPDATE SET price = excluded.price, "
            "sector = COALESCE(excluded.sector, paper_price_cache.sector), fetched_at = excluded.fetched_at",
            (symbol, price, sector),
        )


def latest_price_date(symbol):
    """Latest stored trading date for symbol, or None if no history stored yet - tells the sync
    whether to backfill a full year or just fetch the gap since this date."""
    with connect() as conn:
        row = conn.execute(
            "SELECT max(date) AS latest FROM price_history WHERE symbol = %s", (symbol,)
        ).fetchone()
    return row["latest"] if row else None


def insert_price_bars(symbol, bars):
    """bars: list of {date, open, high, low, close, volume}. Upserts one connection/statement
    batch per call - safe to call repeatedly (e.g. re-running a sync overlaps by a day or two)."""
    if not bars:
        return
    with connect() as conn:
        conn.cursor().executemany(
            "INSERT INTO price_history (symbol, date, open, high, low, close, volume) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s) "
            "ON CONFLICT (symbol, date) DO UPDATE SET open = excluded.open, high = excluded.high, "
            "low = excluded.low, close = excluded.close, volume = excluded.volume",
            [(symbol, b["date"], b["open"], b["high"], b["low"], b["close"], b["volume"]) for b in bars],
        )


def earliest_price_date(symbol):
    with connect() as conn:
        row = conn.execute(
            "SELECT min(date) AS earliest FROM price_history WHERE symbol = %s", (symbol,)
        ).fetchone()
    return row["earliest"] if row else None


def price_history_since(symbol, start_date):
    """Ascending rows from start_date onward - the shape a chart wants (oldest bar first)."""
    with connect() as conn:
        return conn.execute(
            "SELECT date, open, high, low, close, volume FROM price_history "
            "WHERE symbol = %s AND date >= %s ORDER BY date",
            (symbol, start_date),
        ).fetchall()


def list_price_history(symbol, days=365):
    with connect() as conn:
        rows = conn.execute(
            "SELECT date, open, high, low, close, volume FROM price_history "
            "WHERE symbol = %s ORDER BY date DESC LIMIT %s",
            (symbol, days),
        ).fetchall()
    return list(reversed(rows))  # chronological order


def price_series(symbol, limit=100):
    """Chronological (date, close) pairs - the minimal input EMA computation needs, with dates
    so a crossover signal can also report when it happened."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT date, close FROM price_history WHERE symbol = %s ORDER BY date DESC LIMIT %s",
            (symbol, limit),
        ).fetchall()
    return list(reversed(rows))


def bars_before(symbol, date, limit=100):
    """The `limit` most recent bars strictly BEFORE `date`, oldest-first, plus which table they
    came from: ("price_history_max" | "price_history" | None).

    Every other reader here goes forward from a date (price_history_since) or takes the newest N
    (list_price_history, price_series) - trade_context needs the window ending just before an
    entry, which is neither. price_history_max is preferred because price_history is only a
    rolling 1y window and won't reach 100 bars back for an older trade; it exists only for symbols
    where the user ran "Collect max history", hence the fallback. Returns ([], None) for a symbol
    with no local bars at all, which is normal - price_history only covers synced symbols.
    """
    sql = (
        "SELECT date, open, high, low, close, volume FROM {table} "
        "WHERE symbol = %s AND date < %s ORDER BY date DESC LIMIT %s"
    )
    with connect() as conn:
        for table in ("price_history_max", "price_history"):
            rows = conn.execute(sql.format(table=table), (symbol, date, limit)).fetchall()
            if rows:
                return list(reversed(rows)), table
    return [], None


def bars_between(symbol, start, end):
    """Bars from `start` through `end` inclusive, oldest-first - the holding window MAE/MFE needs.
    Same table preference as bars_before."""
    sql = (
        "SELECT date, open, high, low, close, volume FROM {table} "
        "WHERE symbol = %s AND date >= %s AND date <= %s ORDER BY date"
    )
    with connect() as conn:
        for table in ("price_history_max", "price_history"):
            rows = conn.execute(sql.format(table=table), (symbol, start, end)).fetchall()
            if rows:
                return rows
    return []


def insert_max_bars(symbol, bars):
    """Same upsert shape as insert_price_bars, targeting price_history_max instead."""
    if not bars:
        return
    with connect() as conn:
        conn.cursor().executemany(
            "INSERT INTO price_history_max (symbol, date, open, high, low, close, volume) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s) "
            "ON CONFLICT (symbol, date) DO UPDATE SET open = excluded.open, high = excluded.high, "
            "low = excluded.low, close = excluded.close, volume = excluded.volume",
            [(symbol, b["date"], b["open"], b["high"], b["low"], b["close"], b["volume"]) for b in bars],
        )


def has_max_history(symbol):
    """Whether price_history_max has ever been collected for this symbol - the frontend uses
    this to decide whether to show the max-history section at all."""
    with connect() as conn:
        row = conn.execute(
            "SELECT 1 FROM price_history_max WHERE symbol = %s LIMIT 1", (symbol,)
        ).fetchone()
    return row is not None


def list_max_history(symbol):
    with connect() as conn:
        rows = conn.execute(
            "SELECT date, open, high, low, close, volume FROM price_history_max "
            "WHERE symbol = %s ORDER BY date",
            (symbol,),
        ).fetchall()
    return rows


def watchlist_symbols(list_name=None):
    """Symbols in list_name, or every distinct symbol across all lists when omitted - a symbol can
    belong to more than one list now, so the all-lists query must dedupe."""
    with connect() as conn:
        if list_name:
            rows = conn.execute(
                "SELECT symbol FROM watchlist WHERE list_name = %s", (list_name,)
            ).fetchall()
        else:
            rows = conn.execute("SELECT DISTINCT symbol FROM watchlist").fetchall()
    return [r["symbol"] for r in rows]


DEFAULT_MODEL = "ollama/hf.co/empero-ai/Qwythos-9B-Claude-Mythos-5-1M-GGUF:Q4_K_M"


def get_active_model():
    with connect() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key = 'active_model'").fetchone()
    return row["value"] if row else DEFAULT_MODEL


def set_active_model(model):
    with connect() as conn:
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('active_model', %s) "
            "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            (model,),
        )


def _get_setting(key, default=None):
    with connect() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key = %s", (key,)).fetchone()
    return row["value"] if row else default


def _set_setting(key, value):
    with connect() as conn:
        conn.execute(
            "INSERT INTO settings (key, value) VALUES (%s, %s) "
            "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            (key, value),
        )


def get_last_event_scan_date():
    """ISO date (Asia/Kolkata) the automatic daily event scan last ran, or None if never - lets
    the scan survive a server restart without firing twice in the same day."""
    return _get_setting("last_event_scan_date")


def set_last_event_scan_date(iso_date):
    _set_setting("last_event_scan_date", iso_date)


def get_litellm_base_url():
    return _get_setting("litellm_base_url") or os.environ.get("LITELLM_BASE_URL")


def get_litellm_api_key():
    return _get_setting("litellm_api_key") or os.environ.get("LITELLM_API_KEY")


def set_litellm_config(base_url, api_key=None):
    """api_key=None leaves the stored key untouched - lets the UI update the URL alone
    without forcing the user to re-paste an already-saved key."""
    _set_setting("litellm_base_url", base_url)
    if api_key is not None:
        _set_setting("litellm_api_key", api_key)


def get_omniroute_base_url():
    return _get_setting("omniroute_base_url")


def get_omniroute_api_key():
    return _get_setting("omniroute_api_key")


def set_omniroute_config(base_url, api_key=None):
    """Both optional: a local `omniroute serve` needs neither, so an empty base_url means "use the
    default localhost gateway". api_key=None leaves a stored key untouched, same as LiteLLM's."""
    _set_setting("omniroute_base_url", base_url or "")
    if api_key is not None:
        _set_setting("omniroute_api_key", api_key)


def get_last_digest_date():
    return _get_setting("last_workflow_digest_date")


def set_last_digest_date(iso_date):
    _set_setting("last_workflow_digest_date", iso_date)


def get_fallback_model():
    """The model an unattended run falls back to when the default one fails. '' = none, and a run
    that loses its model simply fails."""
    return _get_setting("fallback_model", "")


def set_fallback_model(model):
    _set_setting("fallback_model", model or "")


def get_screener_cookie():
    """The user's own screener.in session cookie, or ''. Screens are public only for the first few
    an anonymous visitor opens; after that screener answers with its register page."""
    return _get_setting("screener_session", "")


def set_screener_cookie(value):
    _set_setting("screener_session", (value or "").strip())


def get_cogencis_token():
    return _get_setting("cogencis_token")


def set_cogencis_token(token):
    _set_setting("cogencis_token", token)


DEFAULT_BROKER = "dhan"


def get_active_broker():
    return _get_setting("active_broker", DEFAULT_BROKER)


def set_active_broker(broker):
    _set_setting("active_broker", broker)


def get_dhan_credentials():
    """None if either half is missing - broker.py callers treat that as "not configured"."""
    client_id = _get_setting("dhan_client_id")
    access_token = _get_setting("dhan_access_token")
    if not client_id or not access_token:
        return None
    return {"client_id": client_id, "access_token": access_token}


def set_dhan_credentials(client_id, access_token):
    _set_setting("dhan_client_id", client_id)
    _set_setting("dhan_access_token", access_token)


def get_kite_credentials():
    """The registered app's api_key/api_secret - not a session, see get_kite_session for that."""
    api_key = _get_setting("kite_api_key")
    api_secret = _get_setting("kite_api_secret")
    if not api_key or not api_secret:
        return None
    return {"api_key": api_key, "api_secret": api_secret}


def set_kite_credentials(api_key, api_secret):
    _set_setting("kite_api_key", api_key)
    _set_setting("kite_api_secret", api_secret)


def get_kite_session():
    """None if there's no access_token, or it wasn't issued today - Kite's tokens expire at the
    next trading day's reset, so a token from a prior day is just as unusable as no token."""
    access_token = _get_setting("kite_access_token")
    issued_date = _get_setting("kite_access_token_date")
    if not access_token or issued_date != date.today().isoformat():
        return None
    return {"access_token": access_token}


def set_kite_session(access_token):
    _set_setting("kite_access_token", access_token)
    _set_setting("kite_access_token_date", date.today().isoformat())


def set_session_model(session_id, model):
    with connect() as conn:
        conn.execute("UPDATE chat_sessions SET model = %s WHERE id = %s", (model, session_id))


def get_session_model(session_id):
    with connect() as conn:
        row = conn.execute("SELECT model FROM chat_sessions WHERE id = %s", (session_id,)).fetchone()
    return row["model"] if row else None


def ensure_session(session_id):
    """Client generates the id (crypto.randomUUID()); insert it on first use."""
    with connect() as conn:
        conn.execute(
            "INSERT INTO chat_sessions (id) VALUES (%s) ON CONFLICT (id) DO NOTHING",
            (session_id,),
        )


def set_session_title(session_id, title):
    with connect() as conn:
        conn.execute("UPDATE chat_sessions SET title = %s WHERE id = %s", (title, session_id))


def list_sessions():
    with connect() as conn:
        return conn.execute(
            "SELECT id, title, model, created_at FROM chat_sessions ORDER BY created_at DESC"
        ).fetchall()

def delete_session(session_id):
    """chat_messages has ON DELETE CASCADE on session_id, so this drops the transcript too."""
    with connect() as conn:
        conn.execute("DELETE FROM chat_sessions WHERE id = %s", (session_id,))


def clear_messages(session_id):
    """Wipes a session's transcript (the /clear command) but keeps the session row itself - same
    chatId, title, and model, just an empty history."""
    with connect() as conn:
        conn.execute("DELETE FROM chat_messages WHERE session_id = %s", (session_id,))


def add_message(session_id, role, content):
    with connect() as conn:
        conn.execute(
            "INSERT INTO chat_messages (session_id, role, content) VALUES (%s, %s, %s)",
            (session_id, role, content),
        )


def create_run(run_id, session_id, prompt, model, workflow_id=None):
    with connect() as conn:
        conn.execute(
            "INSERT INTO chat_runs (id, session_id, prompt, model, workflow_id) "
            "VALUES (%s, %s, %s, %s, %s)",
            (run_id, session_id, prompt, model, workflow_id),
        )


# --- workflows ------------------------------------------------------------------------------------


def list_workflows():
    """Every workflow with its newest run joined on, so the list can show what each one is doing
    right now in one query - it is polled every few seconds, and a request per row would not be.
    The LATERAL pick is one index probe on chat_runs_workflow_idx per workflow."""
    with connect() as conn:
        return conn.execute(
            "SELECT w.*, r.id AS last_run_id, r.status AS last_run_status, "
            "r.created_at AS last_run_at, r.finished_at AS last_run_finished_at, "
            "r.error AS last_run_error "
            "FROM workflows w "
            "LEFT JOIN LATERAL (SELECT id, status, created_at, finished_at, error FROM chat_runs "
            "  WHERE workflow_id = w.id ORDER BY created_at DESC LIMIT 1) r ON true "
            "ORDER BY w.created_at DESC"
        ).fetchall()


def get_workflow(workflow_id):
    with connect() as conn:
        return conn.execute("SELECT * FROM workflows WHERE id = %s", (workflow_id,)).fetchone()


def save_workflow(workflow_id, name, description, graph, trigger, enabled, retain_runs=30):
    """Upsert - the editor saves the whole workflow every time, so there is no partial-update path
    to get wrong and no way for the graph and its trigger to be saved out of step."""
    with connect() as conn:
        conn.execute(
            "INSERT INTO workflows (id, name, description, graph, trigger, enabled, retain_runs) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s) "
            "ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, "
            "description = EXCLUDED.description, graph = EXCLUDED.graph, "
            "trigger = EXCLUDED.trigger, enabled = EXCLUDED.enabled, "
            "retain_runs = EXCLUDED.retain_runs, updated_at = now()",
            (workflow_id, name, description, Jsonb(graph), Jsonb(trigger), enabled, retain_runs),
        )


def append_series(workflow_id, series, run_id, rows):
    """Appends collected rows. One INSERT per row rather than a batch: a collect node handles
    single-digit-to-low-hundreds of rows per run, and executemany here would buy nothing but a
    second code path to get wrong."""
    with connect() as conn:
        for row in rows:
            conn.execute(
                "INSERT INTO workflow_series (workflow_id, series, run_id, row) "
                "VALUES (%s, %s, %s, %s)",
                (workflow_id, series, run_id, Jsonb(row)),
            )


def prune_series(workflow_id, retain_runs):
    """Drops everything older than the last `retain_runs` runs that actually collected something.

    Counts RUNS, not rows: a run that collected eight symbols and one that collected two are both
    one run, and pruning by row count would keep a ragged window that means nothing on a chart.
    """
    with connect() as conn:
        conn.execute(
            "DELETE FROM workflow_series WHERE workflow_id = %s AND run_id IS NOT NULL "
            "AND run_id NOT IN ("
            "  SELECT run_id FROM ("
            "    SELECT run_id, MAX(collected_at) AS last_at FROM workflow_series "
            "    WHERE workflow_id = %s AND run_id IS NOT NULL GROUP BY run_id "
            "    ORDER BY last_at DESC LIMIT %s"
            "  ) AS keep"
            ")",
            (workflow_id, workflow_id, max(1, retain_runs)),
        )


def list_series_names(workflow_id):
    with connect() as conn:
        rows = conn.execute(
            "SELECT DISTINCT series FROM workflow_series WHERE workflow_id = %s ORDER BY series",
            (workflow_id,),
        ).fetchall()
    return [r["series"] for r in rows]


def read_series(workflow_id, series, limit=1000, run_id=None, since=None, until=None):
    """`run_id` narrows to what one run collected - what a notification click shows. `since` /
    `until` bound it in time - a dashboard's range."""
    sql = "SELECT run_id, collected_at, row FROM workflow_series WHERE workflow_id = %s AND series = %s"
    params = [workflow_id, series]
    if run_id:
        sql += " AND run_id = %s"
        params.append(run_id)
    if since:
        sql += " AND collected_at >= %s"
        params.append(since)
    if until:
        sql += " AND collected_at <= %s"
        params.append(until)
    with connect() as conn:
        return conn.execute(sql + " ORDER BY collected_at DESC LIMIT %s", (*params, limit)).fetchall()


def workflow_health(workflow_id, limit=50):
    """The last `limit` runs with their duration, and every node that failed in them. Aggregated in
    SQL rather than in Python because the interesting question - which node fails most - is a GROUP
    BY over rows this process would otherwise have to pull in full."""
    with connect() as conn:
        runs = conn.execute(
            "SELECT id, status, created_at, finished_at, error, "
            "EXTRACT(EPOCH FROM (finished_at - created_at)) AS seconds "
            "FROM chat_runs WHERE workflow_id = %s ORDER BY created_at DESC LIMIT %s",
            (workflow_id, limit),
        ).fetchall()
        failures = conn.execute(
            "SELECT c.name, COUNT(*) AS failures FROM chat_tool_calls c "
            "JOIN chat_runs r ON r.id = c.run_id "
            "WHERE r.workflow_id = %s AND c.error IS NOT NULL "
            "GROUP BY c.name ORDER BY failures DESC LIMIT 10",
            (workflow_id,),
        ).fetchall()
    return {"runs": runs, "failing_nodes": failures}


def set_fail_streak(workflow_id, streak):
    with connect() as conn:
        conn.execute("UPDATE workflows SET fail_streak = %s WHERE id = %s", (streak, workflow_id))


def running_workflow_run(workflow_id):
    """The workflow's in-flight run, if any. A scheduled workflow whose last run is still going
    must not be started again - two copies of a scan would double every write it makes."""
    with connect() as conn:
        return conn.execute(
            "SELECT id FROM chat_runs WHERE workflow_id = %s AND status = 'running' LIMIT 1",
            (workflow_id,),
        ).fetchone()


def workflow_runs_between(workflow_id, since, until, limit=2000):
    """Workflow runs in a window, newest first - one workflow's, or every workflow's."""
    sql = ("SELECT id, workflow_id, status, created_at, finished_at, error, "
           "EXTRACT(EPOCH FROM (finished_at - created_at)) AS seconds "
           "FROM chat_runs WHERE workflow_id IS NOT NULL")
    params = []
    if workflow_id:
        sql += " AND workflow_id = %s"
        params.append(workflow_id)
    if since:
        sql += " AND created_at >= %s"
        params.append(since)
    if until:
        sql += " AND created_at <= %s"
        params.append(until)
    with connect() as conn:
        return conn.execute(sql + " ORDER BY created_at DESC LIMIT %s", (*params, limit)).fetchall()


def workflow_notifications_between(workflow_id, since, until, limit=1000):
    sql = "SELECT * FROM alerts WHERE kind = 'workflow' AND meta ? 'workflow_id'"
    params = []
    if workflow_id:
        sql += " AND meta->>'workflow_id' = %s"
        params.append(workflow_id)
    if since:
        sql += " AND triggered_at >= %s"
        params.append(since)
    if until:
        sql += " AND triggered_at <= %s"
        params.append(until)
    with connect() as conn:
        return conn.execute(sql + " ORDER BY triggered_at DESC LIMIT %s", (*params, limit)).fetchall()


# --- dashboards -------------------------------------------------------------------------------------


def watchlist_latest_prices(list_name=None):
    """Every watchlist membership with its latest stored bar, the close before it and a 20-day
    average volume. The window functions run over the symbol's whole history before LIMIT keeps the
    newest row, so the previous close and the average are real, not the edge of a one-row slice."""
    sql = (
        "SELECT w.symbol, w.list_name, p.date, p.close, p.volume, p.prev_close, p.avg_volume_20 "
        "FROM watchlist w LEFT JOIN LATERAL ("
        "  SELECT date, close, volume, LAG(close) OVER (ORDER BY date) AS prev_close, "
        "  AVG(volume) OVER (ORDER BY date ROWS BETWEEN 20 PRECEDING AND 1 PRECEDING) AS avg_volume_20 "
        "  FROM price_history WHERE symbol = w.symbol ORDER BY date DESC LIMIT 1"
        ") p ON true"
    )
    params = []
    if list_name:
        sql += " WHERE w.list_name = %s"
        params.append(list_name)
    with connect() as conn:
        return conn.execute(sql + " ORDER BY w.list_name, w.symbol", params).fetchall()


def price_bars_between(symbols, since=None, until=None, limit=5000):
    """Daily bars for these symbols, newest first, each with the close before it. The previous close
    is taken over the whole history before the window is applied, so a range's first bar still has
    its change."""
    if not symbols:
        return []
    sql = (
        "SELECT * FROM (SELECT symbol, date, open, high, low, close, volume, "
        "LAG(close) OVER (PARTITION BY symbol ORDER BY date) AS prev_close "
        "FROM price_history WHERE symbol = ANY(%s)) t WHERE true"
    )
    params = [list(symbols)]
    if since:
        sql += " AND date >= %s"
        params.append(since.date() if hasattr(since, "date") else since)
    if until:
        sql += " AND date <= %s"
        params.append(until.date() if hasattr(until, "date") else until)
    with connect() as conn:
        return conn.execute(sql + " ORDER BY date DESC LIMIT %s", (*params, limit)).fetchall()


def list_dashboards():
    with connect() as conn:
        return conn.execute(
            "SELECT id, name, description, jsonb_array_length(panels) AS panel_count, "
            "created_at, updated_at FROM dashboards ORDER BY updated_at DESC"
        ).fetchall()


def get_dashboard(dashboard_id):
    with connect() as conn:
        return conn.execute("SELECT * FROM dashboards WHERE id = %s", (dashboard_id,)).fetchone()


def save_dashboard(dashboard_id, name, description, panels, variables, settings):
    """Upsert, whole - the page saves everything at once, so a layout and its panels can't be
    saved out of step."""
    with connect() as conn:
        conn.execute(
            "INSERT INTO dashboards (id, name, description, panels, variables, settings) "
            "VALUES (%s, %s, %s, %s, %s, %s) "
            "ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, "
            "panels = EXCLUDED.panels, variables = EXCLUDED.variables, settings = EXCLUDED.settings, "
            "updated_at = now()",
            (dashboard_id, name, description, Jsonb(panels), Jsonb(variables), Jsonb(settings)),
        )


def delete_dashboard(dashboard_id):
    with connect() as conn:
        return conn.execute("DELETE FROM dashboards WHERE id = %s", (dashboard_id,)).rowcount


def delete_workflow(workflow_id):
    with connect() as conn:
        conn.execute("DELETE FROM workflows WHERE id = %s", (workflow_id,))


def mark_workflow_triggered(workflow_id, at):
    """Stamps the moment a trigger started a workflow - and the date, which older code still reads."""
    with connect() as conn:
        conn.execute(
            "UPDATE workflows SET last_triggered_at = %s, last_run_date = %s WHERE id = %s",
            (at, at.date(), workflow_id),
        )


def set_workflow_notify(workflow_id, notify):
    with connect() as conn:
        conn.execute("UPDATE workflows SET notify = %s WHERE id = %s", (Jsonb(notify), workflow_id))


# A workflow's notifications are alerts rows (kind 'workflow') tagged with its id. Every write below
# is scoped by BOTH the row id and that tag, so one workflow's page can never touch another's rows.
_WORKFLOW_ROWS = "kind = 'workflow' AND meta->>'workflow_id' = %s"
_DELIVERED = "meta->>'delivered' IS DISTINCT FROM 'false'"


def list_workflow_notifications(workflow_id, unread=False, limit=200):
    sql = f"SELECT * FROM alerts WHERE {_WORKFLOW_ROWS}"
    if unread:
        sql += " AND acknowledged_at IS NULL"
    with connect() as conn:
        return conn.execute(sql + " ORDER BY triggered_at DESC LIMIT %s", (workflow_id, limit)).fetchall()


def unread_workflow_notification_counts():
    """{workflow_id: unread delivered notifications} - the badges on the list."""
    with connect() as conn:
        rows = conn.execute(
            f"SELECT meta->>'workflow_id' AS workflow_id, COUNT(*) AS n FROM alerts "
            f"WHERE kind = 'workflow' AND meta ? 'workflow_id' AND acknowledged_at IS NULL AND {_DELIVERED} "
            "GROUP BY 1"
        ).fetchall()
    return {r["workflow_id"]: r["n"] for r in rows}


def mark_workflow_notifications_read(workflow_id, ids=None):
    sql = f"UPDATE alerts SET acknowledged_at = now() WHERE {_WORKFLOW_ROWS} AND acknowledged_at IS NULL"
    params = [workflow_id]
    if ids:
        sql += " AND id = ANY(%s)"
        params.append(list(ids))
    with connect() as conn:
        return conn.execute(sql, params).rowcount


def delete_workflow_notification(workflow_id, alert_id):
    with connect() as conn:
        return conn.execute(
            f"DELETE FROM alerts WHERE id = %s AND {_WORKFLOW_ROWS}", (alert_id, workflow_id)
        ).rowcount


def list_held_workflow_notifications(now):
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM alerts WHERE kind = 'workflow' AND meta->>'delivered' = 'false' "
            "AND meta->>'held_until' IS NOT NULL AND (meta->>'held_until')::timestamptz <= %s",
            (now,),
        ).fetchall()


def recent_workflow_notifications(since, limit=20):
    """Delivered after `since` - what the browser turns into desktop notifications."""
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM alerts WHERE kind = 'workflow' AND meta->>'delivered' = 'true' "
            "AND (meta->>'delivered_at')::timestamptz > %s ORDER BY triggered_at DESC LIMIT %s",
            (since, limit),
        ).fetchall()


def merge_alert_meta(alert_id, patch):
    with connect() as conn:
        conn.execute("UPDATE alerts SET meta = meta || %s WHERE id = %s", (Jsonb(patch), alert_id))


def mark_workflow_ran(workflow_id, on_date):
    """Stamps the IST date a scheduled workflow last fired. The scheduler ticks hourly and asks
    "has today's run happened", so a machine that was asleep at the target hour still runs when it
    wakes - the same reasoning as the event scan and shareholding loops."""
    with connect() as conn:
        conn.execute("UPDATE workflows SET last_run_date = %s WHERE id = %s", (on_date, workflow_id))


def finish_run(run_id, reply=None, error=None):
    with connect() as conn:
        conn.execute(
            "UPDATE chat_runs SET status = %s, reply = %s, error = %s, finished_at = now() "
            "WHERE id = %s",
            ("failed" if error else "done", reply, error, run_id),
        )


def get_run(run_id):
    with connect() as conn:
        return conn.execute("SELECT * FROM chat_runs WHERE id = %s", (run_id,)).fetchone()


def list_runs(session_id=None, status=None, limit=50):
    """Newest first. `status='running'` is how the sidebar knows which chats are still working -
    a run outlives the browser tab that started it, so the answer can't live in the client."""
    clauses, params = [], []
    if session_id:
        clauses.append("session_id = %s")
        params.append(session_id)
    if status:
        clauses.append("status = %s")
        params.append(status)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with connect() as conn:
        return conn.execute(
            f"SELECT * FROM chat_runs {where} ORDER BY created_at DESC LIMIT %s", (*params, limit)
        ).fetchall()


def start_tool_call(run_id, call_id, round_, seq, name, args):
    with connect() as conn:
        conn.execute(
            "INSERT INTO chat_tool_calls (run_id, call_id, round, seq, name, args) "
            "VALUES (%s, %s, %s, %s, %s, %s)",
            (run_id, call_id, round_, seq, name, Jsonb(args or {})),
        )


def finish_tool_call(run_id, call_id, result=None, error=None):
    with connect() as conn:
        conn.execute(
            "UPDATE chat_tool_calls SET result = %s, error = %s, finished_at = now() "
            "WHERE run_id = %s AND call_id = %s",
            (Jsonb(result), error, run_id, call_id),
        )


def list_tool_calls(run_id):
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM chat_tool_calls WHERE run_id = %s ORDER BY round, seq", (run_id,)
        ).fetchall()


def list_messages(session_id):
    with connect() as conn:
        return conn.execute(
            "SELECT role, content, created_at FROM chat_messages "
            "WHERE session_id = %s ORDER BY created_at",
            (session_id,),
        ).fetchall()


def create_backtest(symbol, short_period, long_period, from_date, to_date,
                     total_return_pct, win_rate, num_trades, trades, lessons):
    with connect() as conn:
        row = conn.execute(
            "INSERT INTO backtests (symbol, short_period, long_period, from_date, to_date, "
            "total_return_pct, win_rate, num_trades, trades, lessons) VALUES "
            "(%s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
            (symbol, short_period, long_period, from_date, to_date, total_return_pct, win_rate,
             num_trades, Jsonb(trades), lessons),
        ).fetchone()
    return row["id"]


def list_backtests(symbol=None):
    query = "SELECT * FROM backtests"
    params = []
    if symbol:
        query += " WHERE symbol = %s"
        params.append(symbol)
    query += " ORDER BY created_at DESC"
    with connect() as conn:
        return conn.execute(query, params).fetchall()


def latest_backtest(symbol):
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM backtests WHERE symbol = %s ORDER BY created_at DESC LIMIT 1", (symbol,)
        ).fetchone()


def delete_backtest(backtest_id):
    with connect() as conn:
        conn.execute("DELETE FROM backtests WHERE id = %s", (backtest_id,))


def update_backtest_lessons(backtest_id, lessons):
    with connect() as conn:
        conn.execute("UPDATE backtests SET lessons = %s WHERE id = %s", (lessons, backtest_id))


def create_auto_backtest_script(name, script):
    with connect() as conn:
        row = conn.execute(
            "INSERT INTO auto_backtest_scripts (name, script) VALUES (%s, %s) RETURNING id",
            (name, script),
        ).fetchone()
    return row["id"]


def list_auto_backtest_scripts():
    with connect() as conn:
        return conn.execute(
            "SELECT id, name, created_at, updated_at FROM auto_backtest_scripts ORDER BY created_at DESC"
        ).fetchall()


def get_auto_backtest_script(script_id):
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM auto_backtest_scripts WHERE id = %s", (script_id,)
        ).fetchone()


def update_auto_backtest_script(script_id, name, script):
    with connect() as conn:
        conn.execute(
            "UPDATE auto_backtest_scripts SET name = %s, script = %s, updated_at = now() WHERE id = %s",
            (name, script, script_id),
        )


def delete_auto_backtest_script(script_id):
    with connect() as conn:
        conn.execute("DELETE FROM auto_backtest_scripts WHERE id = %s", (script_id,))


def list_trade_accounts(kind="journal"):
    """Accounts of one kind - 'journal' (hand-logged) or 'paper' (live simulation). Defaults to
    journal so every existing caller keeps its current behaviour; pass kind=None for both."""
    sql = "SELECT * FROM trade_accounts"
    params = ()
    if kind is not None:
        sql += " WHERE kind = %s"
        params = (kind,)
    with connect() as conn:
        return conn.execute(sql + " ORDER BY created_at", params).fetchall()


# The cost fields are passed as one dict rather than five more positional arguments - the create
# signature was already at the limit of readable, and every caller has them together anyway.
COST_FIELDS = ("slippage_value", "slippage_type", "brokerage_flat", "brokerage_pct", "other_charges_pct")
# The volume-spike scan config rides the same dict, for the same reason.
SETTING_FIELDS = COST_FIELDS + ("vol_spike_multiple", "vol_spike_lookback", "loss_streak_alert")
SETTING_DEFAULTS = {"slippage_value": 0, "slippage_type": "per_share", "brokerage_flat": 0,
                    "brokerage_pct": 0, "other_charges_pct": 0,
                    "vol_spike_multiple": 2, "vol_spike_lookback": 10,
                    "loss_streak_alert": None}


def _settings(settings):
    merged = {**SETTING_DEFAULTS, **(settings or {})}
    return [merged[f] for f in SETTING_FIELDS]


def vol_spike_config(account_id):
    """The account's volume-spike settings as trade_context.compute kwargs, or {} for a trade
    with no account - an empty dict so the caller splats it and the module's own defaults apply."""
    if not account_id:
        return {}
    with connect() as conn:
        row = conn.execute(
            "SELECT vol_spike_multiple, vol_spike_lookback FROM trade_accounts WHERE id = %s",
            (account_id,),
        ).fetchone()
    if not row:
        return {}
    return {"spike_multiple": row["vol_spike_multiple"], "spike_lookback": row["vol_spike_lookback"]}


def create_trade_account(name, strategy, strategy_explanation, opening_balance,
                          max_position_size, max_position_size_type, max_position_count,
                          kind="journal", settings=None):
    with connect() as conn:
        row = conn.execute(
            "INSERT INTO trade_accounts (name, strategy, strategy_explanation, opening_balance, "
            "max_position_size, max_position_size_type, max_position_count, kind, "
            f"{', '.join(SETTING_FIELDS)}) "
            f"VALUES ({', '.join(['%s'] * (8 + len(SETTING_FIELDS)))}) RETURNING id",
            (name, strategy, strategy_explanation, opening_balance, max_position_size,
             max_position_size_type, max_position_count, kind, *_settings(settings)),
        ).fetchone()
    return row["id"]


def update_trade_account(account_id, name, strategy, strategy_explanation, opening_balance,
                          max_position_size, max_position_size_type, max_position_count,
                          settings=None):
    with connect() as conn:
        conn.execute(
            "UPDATE trade_accounts SET name = %s, strategy = %s, strategy_explanation = %s, "
            "opening_balance = %s, max_position_size = %s, max_position_size_type = %s, "
            "max_position_count = %s, "
            + ", ".join(f"{f} = %s" for f in SETTING_FIELDS)
            + " WHERE id = %s",
            (name, strategy, strategy_explanation, opening_balance, max_position_size,
             max_position_size_type, max_position_count, *_settings(settings), account_id),
        )


def delete_trade_account(account_id):
    """Trades survive - their account_id is nulled by the FK (ON DELETE SET NULL), so deleting an
    account never destroys journal history. Its deposits/withdrawals do cascade away, since they
    only ever meant anything relative to that account's wallet."""
    with connect() as conn:
        conn.execute("DELETE FROM trade_accounts WHERE id = %s", (account_id,))


# --- Paper trading positions ------------------------------------------------------------------
# Only OPEN (and resting-limit) positions live here. A fully closed one is deleted and its outcome
# written to manual_trades instead - see the paper_positions table comment.


def list_paper_positions(account_id=None):
    sql = "SELECT * FROM paper_positions"
    params = ()
    if account_id is not None:
        sql += " WHERE account_id = %s"
        params = (account_id,)
    with connect() as conn:
        return conn.execute(sql + " ORDER BY created_at DESC", params).fetchall()


def get_paper_position(position_id):
    with connect() as conn:
        return conn.execute("SELECT * FROM paper_positions WHERE id = %s", (position_id,)).fetchone()


def paper_position_symbols():
    """Distinct symbols with something to monitor - the engine's poll list. A query rather than a
    scan of every position, so an idle account costs one cheap round trip per tick."""
    with connect() as conn:
        rows = conn.execute("SELECT DISTINCT symbol FROM paper_positions").fetchall()
    return [r["symbol"] for r in rows]


def create_paper_position(account_id, symbol, direction, order_type, status, quantity, entry_price,
                          stop_losses, targets, notes=None, opened_at=None, initial_stop_loss=None):
    with connect() as conn:
        row = conn.execute(
            "INSERT INTO paper_positions (account_id, symbol, direction, order_type, status, "
            "quantity, entry_price, stop_losses, targets, notes, opened_at, initial_stop_loss) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
            (account_id, symbol, direction, order_type, status, quantity, entry_price,
             Jsonb(stop_losses or []), Jsonb(targets or []), notes, opened_at, initial_stop_loss),
        ).fetchone()
    return row["id"]


def update_paper_position(position_id, **fields):
    """Partial update - only the named columns are touched. The engine uses this to shrink a
    position after a partial exit and to fill a resting limit, both of which change two or three
    columns and must leave the rest alone."""
    allowed = {"status", "quantity", "entry_price", "stop_losses", "targets", "notes", "opened_at",
               "initial_stop_loss", "account_id"}
    sets, params = [], []
    for key, value in fields.items():
        if key not in allowed:
            raise ValueError(f"cannot update paper_positions.{key}")
        sets.append(f"{key} = %s")
        params.append(Jsonb(value) if key in ("stop_losses", "targets") else value)
    if not sets:
        return
    params.append(position_id)
    with connect() as conn:
        conn.execute(f"UPDATE paper_positions SET {', '.join(sets)} WHERE id = %s", params)


def delete_paper_position(position_id):
    with connect() as conn:
        conn.execute("DELETE FROM paper_positions WHERE id = %s", (position_id,))


def account_balance_at(account_id, at):
    """The account's wallet balance as of `at` (ISO string, or None for now): opening balance, plus
    every deposit/withdrawal, plus the realized P&L of every trade already closed by then.

    Called once per trade at creation time and snapshotted onto the row - see the
    account_balance_at_trade column comment for why this is never recomputed afterwards."""
    with connect() as conn:
        account = conn.execute(
            "SELECT opening_balance FROM trade_accounts WHERE id = %s", (account_id,)
        ).fetchone()
        if not account:
            return None
        row = conn.execute(
            "SELECT COALESCE(("
            "  SELECT SUM(CASE WHEN type = 'add' THEN amount ELSE -amount END) "
            "  FROM balance_adjustments WHERE account_id = %s AND adjusted_at <= COALESCE(%s, now())"
            "), 0) AS adjusted, COALESCE(("
            # Long: (exit - entry) * qty. Short: the same with the sign flipped - mirrors
            # tradePnl() in frontend/src/lib/manualTrades.js.
            "  SELECT SUM((CASE WHEN direction = 'short' THEN -1 ELSE 1 END) "
            "             * (exit_price - entry_price) * quantity) "
            "  FROM manual_trades WHERE account_id = %s AND exit_price IS NOT NULL "
            "    AND traded_at < COALESCE(%s, now())"
            "), 0) AS realized",
            (account_id, at, account_id, at),
        ).fetchone()
    return round(account["opening_balance"] + row["adjusted"] + row["realized"], 2)


def create_manual_trade(symbol, direction, quantity, entry_price, exit_price, stop_loss, target,
                         is_open, result, emotion, tags, notes, traded_at, image_filename=None,
                         setup=None, ideal_risk_amount=None, account_id=None,
                         account_balance_at_trade=None, exited_at=None, trade_context=None,
                         entried_at=None, mistakes=None, execution_checks=None,
                         execution_score=None, pre_trade_checks=None):
    with connect() as conn:
        row = conn.execute(
            "INSERT INTO manual_trades (symbol, direction, quantity, entry_price, exit_price, "
            "stop_loss, target, is_open, result, emotion, tags, notes, traded_at, image_filename, "
            "setup, ideal_risk_amount, account_id, account_balance_at_trade, exited_at, "
            "trade_context, entried_at, mistakes, execution_checks, execution_score, "
            "pre_trade_checks) VALUES "
            "(%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, COALESCE(%s, now()), %s, %s, %s, %s, "
            # entried_at falls back to traded_at (and then to now()) rather than being left NULL:
            # for every caller but Bar Replay the entry IS what traded_at means.
            "%s, %s, %s, COALESCE(%s, %s, now()), %s, %s, %s, %s) "
            "RETURNING id",
            (symbol, direction, quantity, entry_price, exit_price, stop_loss, target, is_open,
             result, emotion, tags, notes, traded_at, image_filename, setup, ideal_risk_amount,
             account_id, account_balance_at_trade, exited_at,
             Jsonb(trade_context) if trade_context is not None else None, entried_at, traded_at,
             mistakes, _jsonb_or_none(execution_checks), execution_score,
             _jsonb_or_none(pre_trade_checks)),
        ).fetchone()
    return row["id"]


def list_manual_trades():
    """Newest-journaled first (created_at), NOT by traded_at.

    traded_at is the market date the trade happened on, which for a Bar Replay trade is the
    replayed bar - a session practised on 2013 bars would file itself below every trade taken
    since, and the trade logged a minute ago would be nowhere near the top of the table. `id` is
    the tiebreaker so a bulk import (every row sharing one transaction's now()) still comes back
    in a stable order. Anything that needs market-date order sorts for itself - see
    tradeStats.chronological()."""
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM manual_trades ORDER BY created_at DESC, id DESC"
        ).fetchall()


def get_manual_trade(trade_id):
    with connect() as conn:
        return conn.execute("SELECT * FROM manual_trades WHERE id = %s", (trade_id,)).fetchone()


def set_manual_trade_account(trade_id, account_id):
    """Re-file one trade under another account - by primary key, nothing else on the row changes."""
    with connect() as conn:
        conn.execute("UPDATE manual_trades SET account_id = %s WHERE id = %s", (account_id, trade_id))


def update_manual_trade(trade_id, symbol, direction, quantity, entry_price, exit_price, stop_loss,
                         target, is_open, result, emotion, tags, notes, traded_at, setup=None,
                         ideal_risk_amount=None, account_id=None, account_balance_at_trade=None,
                         exited_at=None, trade_context=None, entried_at=None):
    """account_balance_at_trade is COALESCEd, not overwritten with None: an ordinary edit (fixing an
    exit price, adding a tag) must leave the original snapshot alone. The caller passes a fresh
    value only when the trade actually moves to a different account - see api.update_manual_trade.

    trade_context follows the same fill-once rule for the same reason, with one difference worth
    knowing: the caller passes a value only when the stored one is still NULL. Logging a trade open
    and closing it later is ordinary, and without that the whole open-then-close workflow would
    never get MAE/MFE. Filling a blank once is still "computed once", not "recomputed on edit"."""
    with connect() as conn:
        conn.execute(
            "UPDATE manual_trades SET symbol = %s, direction = %s, quantity = %s, entry_price = %s, "
            "exit_price = %s, stop_loss = %s, target = %s, is_open = %s, result = %s, emotion = %s, "
            "tags = %s, notes = %s, traded_at = COALESCE(%s, traded_at), setup = %s, "
            "ideal_risk_amount = %s, account_id = %s, "
            "account_balance_at_trade = COALESCE(%s, account_balance_at_trade), "
            "exited_at = %s, trade_context = COALESCE(%s, trade_context), "
            # COALESCEd like traded_at above: an edit that doesn't mention the entry time (the
            # journal's own form doesn't have a field for it) must not blank it out.
            "entried_at = COALESCE(%s, entried_at, traded_at) WHERE id = %s",
            (symbol, direction, quantity, entry_price, exit_price, stop_loss, target, is_open,
             result, emotion, tags, notes, traded_at, setup, ideal_risk_amount, account_id,
             account_balance_at_trade, exited_at,
             Jsonb(trade_context) if trade_context is not None else None, entried_at, trade_id),
        )


def delete_manual_trade(trade_id):
    with connect() as conn:
        conn.execute("DELETE FROM manual_trades WHERE id = %s", (trade_id,))


def update_manual_trade_image(trade_id, filename, entry=False):
    column = "image_filename_entry" if entry else "image_filename"
    with connect() as conn:
        conn.execute(f"UPDATE manual_trades SET {column} = %s WHERE id = %s", (filename, trade_id))


# The review fields are written only when the caller actually sent them (see the router's
# model_fields_set), unlike update_manual_trade's full-row replace: bulk edit and every other PUT
# that predates these columns would otherwise blank a review it never knew existed.
REVIEW_FIELDS = ("mistakes", "execution_checks", "execution_score", "pre_trade_checks")


def update_manual_trade_review(trade_id, fields):
    sets, params = [], []
    for key, value in fields.items():
        if key not in REVIEW_FIELDS:
            raise ValueError(f"cannot update manual_trades.{key} as a review field")
        sets.append(f"{key} = %s")
        params.append(_jsonb_or_none(value) if key.endswith("_checks") else value)
    if not sets:
        return
    with connect() as conn:
        conn.execute(f"UPDATE manual_trades SET {', '.join(sets)} WHERE id = %s", (*params, trade_id))


def _jsonb_or_none(value):
    return Jsonb(value) if value is not None else None


def list_trade_reviews():
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM trade_reviews ORDER BY period_end DESC, id DESC"
        ).fetchall()


TRADE_REVIEW_COLUMNS = ("account_id", "period_start", "period_end", "keep", "stop", "improve",
                        "test", "change", "change_from")


def create_trade_review(review):
    cols = ", ".join(TRADE_REVIEW_COLUMNS)
    marks = ", ".join(["%s"] * len(TRADE_REVIEW_COLUMNS))
    with connect() as conn:
        row = conn.execute(
            f"INSERT INTO trade_reviews ({cols}) VALUES ({marks}) RETURNING id",
            tuple(review.get(c) for c in TRADE_REVIEW_COLUMNS),
        ).fetchone()
    return row["id"]


def update_trade_review(review_id, review):
    sets = ", ".join(f"{c} = %s" for c in TRADE_REVIEW_COLUMNS)
    with connect() as conn:
        conn.execute(
            f"UPDATE trade_reviews SET {sets} WHERE id = %s",
            (*(review.get(c) for c in TRADE_REVIEW_COLUMNS), review_id),
        )


def delete_trade_review(review_id):
    with connect() as conn:
        conn.execute("DELETE FROM trade_reviews WHERE id = %s", (review_id,))


def add_activity_seconds(seconds, day=None):
    """Adds to (never replaces) a day's seconds_active, defaulting to today.

    `day` is passed explicitly by the sync endpoint because the browser is the one counting, and
    its local calendar day is the one the user lived - CURRENT_DATE is the database server's, which
    files an evening session under tomorrow whenever the two timezones disagree."""
    with connect() as conn:
        conn.execute(
            "INSERT INTO daily_activity (date, seconds_active) VALUES (COALESCE(%s::date, CURRENT_DATE), %s) "
            "ON CONFLICT (date) DO UPDATE SET seconds_active = daily_activity.seconds_active + excluded.seconds_active",
            (day, seconds),
        )


def ping_activity(kind):
    """kind: 'analyzed' or 'reviewed' - upserts today's row, setting that flag true. Idempotent -
    pinging twice in a day is a no-op past the first call."""
    column = "analyzed" if kind == "analyzed" else "reviewed"
    with connect() as conn:
        conn.execute(
            f"INSERT INTO daily_activity (date, {column}) VALUES (CURRENT_DATE, true) "
            f"ON CONFLICT (date) DO UPDATE SET {column} = true",
        )


def list_activity_days(days=371):
    """Ascending {date, seconds_active, analyzed, reviewed} rows for the last `days` days -
    doesn't backfill missing dates (no row = no activity that day), left to the caller."""
    with connect() as conn:
        return conn.execute(
            "SELECT date, seconds_active, analyzed, reviewed FROM daily_activity "
            "WHERE date >= CURRENT_DATE - %s::int ORDER BY date",
            (days,),
        ).fetchall()


def traded_dates(days=371):
    """Distinct dates a manual trade was logged (by creation time, not the editable traded_at) -
    the third "qualifying activity" signal, kept live off manual_trades rather than duplicated
    into daily_activity so it can never drift out of sync with the trade journal."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT DISTINCT created_at::date AS date FROM manual_trades "
            "WHERE created_at >= CURRENT_DATE - %s::int",
            (days,),
        ).fetchall()
    return {r["date"] for r in rows}


DEFAULT_ACTIVITY_QUALIFIERS = {"trade": True, "analyze": True, "review": True}
DEFAULT_ACTIVITY_DAILY_GOAL_MINUTES = 15


def get_activity_qualifiers():
    raw = _get_setting("activity_qualifiers")
    if not raw:
        return dict(DEFAULT_ACTIVITY_QUALIFIERS)
    try:
        return {**DEFAULT_ACTIVITY_QUALIFIERS, **json.loads(raw)}
    except (ValueError, TypeError):
        return dict(DEFAULT_ACTIVITY_QUALIFIERS)


def set_activity_qualifiers(qualifiers):
    _set_setting("activity_qualifiers", json.dumps(qualifiers))


def get_activity_daily_goal_minutes():
    raw = _get_setting("activity_daily_goal_minutes")
    return int(raw) if raw else DEFAULT_ACTIVITY_DAILY_GOAL_MINUTES


def set_activity_daily_goal_minutes(minutes):
    _set_setting("activity_daily_goal_minutes", str(minutes))


# --- Manual backtesting settings (setups list, risk discipline, opening balance) ---------------
# The mistake vocabulary a trade review picks from. 'Normal loss' is deliberately in it: a loss
# that followed the plan is the cost of the strategy, and without somewhere to put it every red
# trade reads as an error.
DEFAULT_MISTAKES = [
    "Setup", "Entry", "Position sizing", "Stop", "Exit", "Overtrading", "Chasing", "FOMO",
    "Revenge trading", "Rule violation", "Normal loss",
]

DEFAULT_MANUAL_BACKTEST_SETTINGS = {
    "setups": [],
    "mistakes": DEFAULT_MISTAKES,
    "risk_deviation_tolerance_pct": 10,
    "opening_balance": 0,
}


def get_manual_backtest_settings():
    raw = _get_setting("manual_backtest_settings")
    if not raw:
        return dict(DEFAULT_MANUAL_BACKTEST_SETTINGS)
    try:
        return {**DEFAULT_MANUAL_BACKTEST_SETTINGS, **json.loads(raw)}
    except (ValueError, TypeError):
        return dict(DEFAULT_MANUAL_BACKTEST_SETTINGS)


def set_manual_backtest_settings(settings):
    _set_setting("manual_backtest_settings", json.dumps(settings))


# --- Trading goals (targets and limits scored against the manual-trade journal) ----------------
# One JSON blob in `settings` rather than its own table: goals are a short user-defined list
# that's always read and written whole, never joined, filtered, or queried by column. Achievement
# is never stored - it's recomputed from the trades on every read, so editing a goal (or a trade)
# can't leave a stale score behind, the same reason manual_trades doesn't persist P&L.
def get_trading_goals():
    raw = _get_setting("trading_goals")
    if not raw:
        return []
    try:
        goals = json.loads(raw)
    except (ValueError, TypeError):
        return []
    return goals if isinstance(goals, list) else []


def set_trading_goals(goals):
    _set_setting("trading_goals", json.dumps(goals))


def create_balance_adjustment(amount, adj_type, reason, notes, adjusted_at, account_id=None):
    with connect() as conn:
        row = conn.execute(
            "INSERT INTO balance_adjustments (amount, type, reason, notes, adjusted_at, account_id) "
            "VALUES (%s, %s, %s, %s, COALESCE(%s, now()), %s) RETURNING id",
            (amount, adj_type, reason, notes, adjusted_at, account_id),
        ).fetchone()
    return row["id"]


def list_balance_adjustments():
    """Every account's, unfiltered - the frontend already holds the whole list to draw the balance
    curve and filters by the selected account there, same as it does for trades."""
    with connect() as conn:
        return conn.execute("SELECT * FROM balance_adjustments ORDER BY adjusted_at DESC").fetchall()


def delete_balance_adjustment(adjustment_id):
    with connect() as conn:
        conn.execute("DELETE FROM balance_adjustments WHERE id = %s", (adjustment_id,))


def get_latest_movers():
    """The most recent stored gainers/losers snapshot, or None. Returns {trade_date, payload,
    fetched_at} - callers need the date to decide whether to refresh and to label the panel."""
    with connect() as conn:
        return conn.execute(
            "SELECT trade_date, payload, fetched_at FROM market_movers ORDER BY trade_date DESC LIMIT 1"
        ).fetchone()


def save_movers(trade_date, payload):
    """Upsert one session's snapshot. Re-running on the same session date overwrites it, which is
    what a manual refresh during market hours should do - the row is 'the state of that session',
    not an append-only log."""
    with connect() as conn:
        conn.execute(
            "INSERT INTO market_movers (trade_date, payload, fetched_at) VALUES (%s, %s, now()) "
            "ON CONFLICT (trade_date) DO UPDATE SET payload = excluded.payload, "
            "fetched_at = excluded.fetched_at",
            (trade_date, Jsonb(payload)),
        )


def get_latest_microcaps():
    """The newest microcap snapshot as {as_of, payload, fetched_at}, or None."""
    with connect() as conn:
        return conn.execute(
            "SELECT as_of, payload, fetched_at FROM microcap_snapshots ORDER BY as_of DESC LIMIT 1"
        ).fetchone()


def save_microcaps(as_of, payload):
    """Upsert one day's snapshot - a second pull the same day replaces it."""
    with connect() as conn:
        conn.execute(
            "INSERT INTO microcap_snapshots (as_of, payload, fetched_at) VALUES (%s, %s, now()) "
            "ON CONFLICT (as_of) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at",
            (as_of, Jsonb(payload)),
        )


def imported_fill_fingerprints(fingerprints):
    """The subset of `fingerprints` already imported into the journal."""
    if not fingerprints:
        return set()
    with connect() as conn:
        rows = conn.execute(
            "SELECT fingerprint FROM tradebook_fills WHERE fingerprint = ANY(%s)", (list(fingerprints),)
        ).fetchall()
    return {r["fingerprint"] for r in rows}


def record_tradebook_fills(manual_trade_id, fingerprints, broker):
    with connect() as conn:
        conn.cursor().executemany(
            "INSERT INTO tradebook_fills (fingerprint, manual_trade_id, broker) VALUES (%s, %s, %s) "
            "ON CONFLICT (fingerprint) DO NOTHING",
            [(fp, manual_trade_id, broker) for fp in fingerprints],
        )


def list_microcap_theses():
    with connect() as conn:
        return conn.execute("SELECT * FROM microcap_theses ORDER BY created_at").fetchall()


def save_microcap_thesis(key, note, min_roce, max_pe, max_promoter_drop, baseline):
    """Create or edit a thesis. `baseline` is only written on create - editing the note or the limits
    keeps the numbers you started from."""
    with connect() as conn:
        return conn.execute(
            "INSERT INTO microcap_theses (key, note, min_roce, max_pe, max_promoter_drop, baseline) "
            "VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (key) DO UPDATE SET note = excluded.note, "
            "min_roce = excluded.min_roce, max_pe = excluded.max_pe, "
            "max_promoter_drop = excluded.max_promoter_drop, updated_at = now() RETURNING *",
            (key, note, min_roce, max_pe, max_promoter_drop, Jsonb(baseline) if baseline else None),
        ).fetchone()


def set_microcap_thesis_breaches(key, breaches):
    with connect() as conn:
        conn.execute("UPDATE microcap_theses SET last_breaches = %s WHERE key = %s", (Jsonb(breaches), key))


def delete_microcap_thesis(key):
    with connect() as conn:
        conn.execute("DELETE FROM microcap_theses WHERE key = %s", (key,))


def upsert_stocks_master(rows):
    """rows: list of {symbol, name, series, listing_date, isin, board, market_lot, face_value}.
    Bulk upsert - re-importing a fresh NSE CSV (main board or SME) just refreshes existing rows and
    adds new listings, never removes delisted ones."""
    if not rows:
        return
    with connect() as conn:
        conn.cursor().executemany(
            "INSERT INTO stocks_master "
            "(symbol, name, series, listing_date, isin, board, market_lot, face_value, updated_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, now()) ON CONFLICT (symbol) DO UPDATE SET "
            "name = excluded.name, series = excluded.series, listing_date = excluded.listing_date, "
            "isin = excluded.isin, board = excluded.board, market_lot = excluded.market_lot, "
            "face_value = excluded.face_value, updated_at = excluded.updated_at",
            [
                (
                    r["symbol"],
                    r["name"],
                    r["series"],
                    r["listing_date"],
                    r["isin"],
                    r.get("board") or "MAIN",
                    r.get("market_lot"),
                    r.get("face_value"),
                )
                for r in rows
            ],
        )


def stocks_master_names():
    """Every listing's symbol, name and exchange - what stocks_master.symbol_index matches names on."""
    with connect() as conn:
        return conn.execute("SELECT symbol, name, exchange FROM stocks_master").fetchall()


def search_stocks_master(query="", limit=30, board=None):
    """Case-insensitive substring match on symbol, company name, or ISIN, capped at `limit`.

    Exact-symbol and prefix matches sort first: on a universe that now includes the SME board, a
    plain alphabetical sort buried the ticker you typed under every SME name containing it.
    `board` ('MAIN'/'SME') narrows to one board; None (the default) searches both.
    """
    like = f"%{query}%"
    with connect() as conn:
        return conn.execute(
            "SELECT symbol, name, series, listing_date, isin, board, market_lot, face_value, "
            "exchange, bse_code FROM stocks_master "
            "WHERE (symbol ILIKE %s OR name ILIKE %s OR isin ILIKE %s) "
            "AND (%s::text IS NULL OR board = %s) "
            "ORDER BY (symbol ILIKE %s) DESC, (symbol ILIKE %s) DESC, symbol LIMIT %s",
            (like, like, like, board, board, query, f"{query}%", limit),
        ).fetchall()


def count_stocks_master():
    """Total rows, split by board AND by exchange - the settings tab reports both.

    The two splits answer different questions. Board ('how many SME names did that import actually
    add') is the only way to tell an SME CSV landed correctly. Exchange tells you what the BSE
    import did, and needs three buckets rather than two because a row is not simply one or the
    other: `both` is a company listed on NSE *and* BSE, held as one row carrying a scrip code, and
    counting it under each exchange would report more stocks than exist.

        nse_only + both + bse_only == total
    """
    with connect() as conn:
        row = conn.execute(
            "SELECT count(*) AS total, "
            "count(*) FILTER (WHERE board = 'MAIN') AS main, "
            "count(*) FILTER (WHERE board = 'SME') AS sme, "
            "count(*) FILTER (WHERE exchange = 'NSE') AS nse, "
            "count(*) FILTER (WHERE exchange = 'BSE') AS bse_only, "
            "count(*) FILTER (WHERE exchange = 'NSE' AND bse_code IS NOT NULL) AS both "
            "FROM stocks_master"
        ).fetchone()
    return {
        "total": row["total"],
        "main": row["main"],
        "sme": row["sme"],
        # Every NSE-listed row, dual-listed ones included - "how many stocks can I trade on NSE".
        "nse": row["nse"],
        "nse_only": row["nse"] - row["both"],
        "bse_only": row["bse_only"],
        # Tradable on BSE: its exclusives plus every dual listing.
        "bse": row["bse_only"] + row["both"],
        "both": row["both"],
    }


def delete_stock_master(symbol):
    with connect() as conn:
        conn.execute("DELETE FROM stocks_master WHERE symbol = %s", (symbol,))


# --- Shareholding pattern ------------------------------------------------------------------------

SHAREHOLDING_MASTER_FIELDS = (
    "record_id", "symbol", "isin", "company", "period_date", "submission_date",
    "promoter_pct", "public_pct", "employee_trust_pct", "dr_pct", "is_revision", "xbrl_url",
)


def upsert_shareholding_filings(rows):
    """Master-endpoint rows in, nothing derived. Returns how many were NEW, which is what the
    collector reports as progress.

    The update clause deliberately lists only the master fields: re-running a window must never
    blank the XBRL detail already fetched for those filings. Revisions are the reason it updates at
    all rather than DO NOTHING - NSE restates percentages under the same record on occasion.
    """
    if not rows:
        return 0
    columns = ", ".join(SHAREHOLDING_MASTER_FIELDS)
    placeholders = ", ".join(["%s"] * len(SHAREHOLDING_MASTER_FIELDS))
    updates = ", ".join(
        f"{f} = excluded.{f}" for f in SHAREHOLDING_MASTER_FIELDS if f != "record_id"
    )
    with connect() as conn:
        before = conn.execute("SELECT count(*) AS n FROM shareholding_filings").fetchone()["n"]
        conn.cursor().executemany(
            f"INSERT INTO shareholding_filings ({columns}) VALUES ({placeholders}) "
            f"ON CONFLICT (record_id) DO UPDATE SET {updates}",
            [tuple(r.get(f) for f in SHAREHOLDING_MASTER_FIELDS) for r in rows],
        )
        after = conn.execute("SELECT count(*) AS n FROM shareholding_filings").fetchone()["n"]
    return after - before


def set_shareholding_detail(record_id, detail):
    """The five numbers from a filing's XBRL, plus the timestamp that stops it being fetched twice.
    Stamped even when the parse found nothing usable - a filing whose XBRL is unreadable would
    otherwise be retried on every sweep, forever."""
    with connect() as conn:
        conn.execute(
            "UPDATE shareholding_filings SET promoter_shares = %s, public_shares = %s, "
            "total_shares = %s, promoter_holders = %s, public_holders = %s, allotment_date = %s, "
            "detail_fetched_at = now() WHERE record_id = %s",
            (
                detail.get("promoter_shares"), detail.get("public_shares"),
                detail.get("total_shares"), detail.get("promoter_holders"),
                detail.get("public_holders"), detail.get("allotment_date"), record_id,
            ),
        )


def list_shareholding_filings(symbols=None, since=None):
    """Filings oldest-first per symbol - the order every change calculation needs, so no caller has
    to re-sort. `symbols` filters to a watchlist; `since` trims the history depth."""
    sql = "SELECT * FROM shareholding_filings"
    where, params = [], []
    if symbols:
        where.append("symbol = ANY(%s)")
        params.append(list(symbols))
    if since:
        where.append("period_date >= %s")
        params.append(since)
    if where:
        sql += " WHERE " + " AND ".join(where)
    with connect() as conn:
        return conn.execute(sql + " ORDER BY symbol, period_date, submission_date", params).fetchall()


def shareholding_coverage():
    """What's in the table, for the page's own header: how many filings, symbols and the newest
    period held, plus how many still have no XBRL detail."""
    with connect() as conn:
        return conn.execute(
            "SELECT count(*) AS filings, count(DISTINCT symbol) AS symbols, "
            "max(period_date) AS latest_period, "
            "count(*) FILTER (WHERE detail_fetched_at IS NULL) AS without_detail "
            "FROM shareholding_filings"
        ).fetchone()


def get_last_shareholding_sync_date():
    """ISO date (Asia/Kolkata) the automatic daily shareholding sweep last ran - same
    survive-a-restart rule as the event scan above."""
    return _get_setting("last_shareholding_sync_date")


def set_last_shareholding_sync_date(iso_date):
    _set_setting("last_shareholding_sync_date", iso_date)


# --- BSE master ----------------------------------------------------------------------------------


def upsert_bse_master(rows):
    """BSE scrips in; returns {merged, added} - how many attached to an existing NSE row and how
    many were genuinely new listings.

    The merge is the whole point. A row whose ISIN is already in the master is the SAME COMPANY
    listed on both exchanges, so it only donates its scrip code; its symbol, name and listing date
    are left alone, because the NSE symbol is the one every watchlist, trade and URL in this app
    already uses and renaming it would orphan all of them.

    Symbol collisions across exchanges are handled by the same rule: a BSE scrip whose symbol
    already exists under a different ISIN is skipped rather than overwriting an NSE row - two
    different companies sharing a ticker is exactly the case where guessing does damage.
    """
    if not rows:
        return {"merged": 0, "added": 0}

    with connect() as conn:
        existing_isins = {
            r["isin"]: r["symbol"]
            for r in conn.execute(
                "SELECT symbol, isin FROM stocks_master WHERE isin IS NOT NULL"
            ).fetchall()
        }
        existing_symbols = {
            r["symbol"] for r in conn.execute("SELECT symbol FROM stocks_master").fetchall()
        }

        merges, inserts = [], []
        for row in rows:
            twin = existing_isins.get(row["isin"]) if row["isin"] else None
            if twin:
                merges.append((row["bse_code"], twin))
            elif row["symbol"] not in existing_symbols:
                inserts.append(row)

        if merges:
            conn.cursor().executemany(
                "UPDATE stocks_master SET bse_code = %s, updated_at = now() WHERE symbol = %s",
                merges,
            )
        if inserts:
            conn.cursor().executemany(
                "INSERT INTO stocks_master (symbol, name, series, listing_date, isin, board, "
                "market_lot, face_value, exchange, bse_code, updated_at) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now()) "
                "ON CONFLICT (symbol) DO UPDATE SET name = excluded.name, isin = excluded.isin, "
                "bse_code = excluded.bse_code, updated_at = now()",
                [
                    (
                        r["symbol"], r["name"], r["series"], r["listing_date"], r["isin"],
                        r["board"], r["market_lot"], r["face_value"], "BSE", r["bse_code"],
                    )
                    for r in inserts
                ],
            )
    return {"merged": len(merges), "added": len(inserts)}


def exchange_of(symbol):
    """('NSE' | 'BSE', 'MAIN' | 'SME') for a symbol - which exchange its prices should be fetched
    from, and which board. Defaults to NSE main board for anything not in the master at all, which
    is what every symbol did before BSE existed (and what a hand-typed journal symbol still does)."""
    with connect() as conn:
        row = conn.execute(
            "SELECT exchange, board FROM stocks_master WHERE symbol = %s", (symbol,)
        ).fetchone() or {}
    return row.get("exchange") or "NSE", row.get("board") or "MAIN"


# --- chart scans (scans, scan_marks) --------------------------------------------------------------
# Every write is by a scan's id, or by (scan_id, symbol) - the mark's own key.

SCAN_COLS = "id, name, source, symbols, position, created_at, finished_at"


def create_scan(name, source, symbols):
    with connect() as conn:
        return conn.execute(
            f"INSERT INTO scans (name, source, symbols) VALUES (%s, %s, %s) RETURNING {SCAN_COLS}",
            (name, source, json.dumps(symbols)),
        ).fetchone()


def list_scans(limit=100):
    """Newest first, each with how many stocks it got marked A, B and C."""
    with connect() as conn:
        return conn.execute(
            f"""SELECT {", ".join("s." + c for c in SCAN_COLS.split(", "))},
                   count(m.*) FILTER (WHERE m.priority = 'A') AS a,
                   count(m.*) FILTER (WHERE m.priority = 'B') AS b,
                   count(m.*) FILTER (WHERE m.priority = 'C') AS c
                FROM scans s LEFT JOIN scan_marks m ON m.scan_id = s.id
                GROUP BY s.id ORDER BY s.id DESC LIMIT %s""",
            (limit,),
        ).fetchall()


def get_scan(scan_id):
    with connect() as conn:
        scan = conn.execute(f"SELECT {SCAN_COLS} FROM scans WHERE id = %s", (scan_id,)).fetchone()
        if not scan:
            return None
        marks = conn.execute(
            "SELECT symbol, priority, note, price, marked_at FROM scan_marks WHERE scan_id = %s ORDER BY marked_at",
            (scan_id,),
        ).fetchall()
    return {**scan, "marks": [{**m, "price": float(m["price"]) if m["price"] is not None else None} for m in marks]}


def update_scan(scan_id, position=None, finished=None):
    with connect() as conn:
        if position is not None:
            conn.execute("UPDATE scans SET position = %s WHERE id = %s", (position, scan_id))
        if finished is not None:
            conn.execute(
                "UPDATE scans SET finished_at = CASE WHEN %s THEN coalesce(finished_at, now()) END WHERE id = %s",
                (finished, scan_id),
            )


def set_scan_mark(scan_id, symbol, priority, note, price):
    """A mark with neither a priority nor a note is no mark: its row goes, by its own key."""
    with connect() as conn:
        if priority is None and not note:
            conn.execute("DELETE FROM scan_marks WHERE scan_id = %s AND symbol = %s", (scan_id, symbol))
            return None
        return conn.execute(
            "INSERT INTO scan_marks (scan_id, symbol, priority, note, price) VALUES (%s, %s, %s, %s, %s) "
            "ON CONFLICT (scan_id, symbol) DO UPDATE SET priority = excluded.priority, note = excluded.note, "
            "price = coalesce(excluded.price, scan_marks.price), marked_at = now() "
            "RETURNING symbol, priority, note, price, marked_at",
            (scan_id, symbol, priority, note or None, price),
        ).fetchone()


def delete_scan(scan_id):
    """One scan by id; its marks go with it (ON DELETE CASCADE)."""
    with connect() as conn:
        return conn.execute("DELETE FROM scans WHERE id = %s", (scan_id,)).rowcount


# --- engine bar cache TTL (minute_cache) ---------------------------------------------------------

def touch_minute_cache(symbols, ttl_days):
    """Marks stocks used now: expiry slides to `ttl_days` from now. Registers ones never seen."""
    with connect() as conn:
        conn.cursor().executemany(
            "INSERT INTO minute_cache (symbol, last_used, expires_at) VALUES (%s, now(), now() + make_interval(days => %s)) "
            "ON CONFLICT (symbol) DO UPDATE SET last_used = now(), expires_at = excluded.expires_at",
            [(s, ttl_days) for s in symbols],
        )


def register_minute_cache(symbols, ttl_days):
    """Starts the clock for cached stocks with no row yet (files from before the TTL existed),
    without touching the expiry of ones already tracked."""
    with connect() as conn:
        conn.cursor().executemany(
            "INSERT INTO minute_cache (symbol, expires_at) VALUES (%s, now() + make_interval(days => %s)) "
            "ON CONFLICT (symbol) DO NOTHING",
            [(s, ttl_days) for s in symbols],
        )


def expired_minute_cache():
    with connect() as conn:
        return [r["symbol"] for r in conn.execute("SELECT symbol FROM minute_cache WHERE expires_at < now()").fetchall()]


def delete_minute_cache(symbol):
    """One stock's row, by its key - after its files are gone."""
    with connect() as conn:
        conn.execute("DELETE FROM minute_cache WHERE symbol = %s", (symbol,))


def get_minute_daily(symbol):
    """(daily_key, [days, events, patched, jumps]) or None."""
    with connect() as conn:
        row = conn.execute("SELECT daily_key, daily FROM minute_cache WHERE symbol = %s", (symbol,)).fetchone()
    return (row["daily_key"], row["daily"]) if row and row["daily"] is not None else None


def set_minute_daily(symbol, key, daily, ttl_days):
    with connect() as conn:
        conn.execute(
            "INSERT INTO minute_cache (symbol, expires_at, daily_key, daily) "
            "VALUES (%s, now() + make_interval(days => %s), %s, %s) "
            "ON CONFLICT (symbol) DO UPDATE SET daily_key = excluded.daily_key, daily = excluded.daily",
            (symbol, ttl_days, key, json.dumps(daily)),
        )


def list_minute_cache():
    with connect() as conn:
        return conn.execute(
            "SELECT symbol, last_used, expires_at, daily IS NOT NULL AS has_daily FROM minute_cache ORDER BY symbol"
        ).fetchall()


# --- engine background jobs (engine_jobs) --------------------------------------------------------
# Every write here is by primary key or by status transition on the job's own row.

ENGINE_JOB_COLS = "id, kind, request, label, status, priority, cancel, progress, result, error, created_at, started_at, finished_at"


def create_engine_job(kind, request, label=None, priority=0):
    with connect() as conn:
        return conn.execute(
            f"INSERT INTO engine_jobs (kind, request, label, priority) VALUES (%s, %s, %s, %s) RETURNING {ENGINE_JOB_COLS}",
            (kind, json.dumps(request), label, priority),
        ).fetchone()


def claim_engine_job():
    """The next queued job, marked running in the same statement - two workers never get one job."""
    with connect() as conn:
        return conn.execute(
            f"""UPDATE engine_jobs SET status = 'running', started_at = now()
                WHERE id = (SELECT id FROM engine_jobs WHERE status = 'queued'
                            ORDER BY priority DESC, id LIMIT 1 FOR UPDATE SKIP LOCKED)
                RETURNING {ENGINE_JOB_COLS}"""
        ).fetchone()


def update_engine_job(job_id, **fields):
    """progress/result are JSON; status/error as given. A final status stamps finished_at."""
    allowed = {"status", "progress", "result", "error"}
    assert set(fields) <= allowed, fields
    sets, vals = [], []
    for k, v in fields.items():
        sets.append(f"{k} = %s")
        vals.append(json.dumps(v) if k in ("progress", "result") and v is not None else v)
    if fields.get("status") in ("done", "failed", "cancelled", "interrupted"):
        sets.append("finished_at = now()")
    with connect() as conn:
        conn.execute(f"UPDATE engine_jobs SET {', '.join(sets)} WHERE id = %s", (*vals, job_id))


def get_engine_job(job_id):
    with connect() as conn:
        return conn.execute(f"SELECT {ENGINE_JOB_COLS} FROM engine_jobs WHERE id = %s", (job_id,)).fetchone()


def list_engine_jobs(limit=200):
    with connect() as conn:
        return conn.execute(f"SELECT {ENGINE_JOB_COLS} FROM engine_jobs ORDER BY id DESC LIMIT %s", (limit,)).fetchall()


def cancel_engine_job(job_id):
    """Queued: cancelled on the spot. Running: flagged, and the worker stops at its next check."""
    with connect() as conn:
        conn.execute(
            "UPDATE engine_jobs SET status = 'cancelled', finished_at = now() WHERE id = %s AND status = 'queued'",
            (job_id,),
        )
        conn.execute("UPDATE engine_jobs SET cancel = true WHERE id = %s AND status = 'running'", (job_id,))


def engine_job_cancelled(job_id):
    with connect() as conn:
        row = conn.execute("SELECT cancel FROM engine_jobs WHERE id = %s", (job_id,)).fetchone()
    return bool(row and row["cancel"])


def set_engine_job_priority(job_id, priority):
    with connect() as conn:
        conn.execute("UPDATE engine_jobs SET priority = %s WHERE id = %s AND status = 'queued'", (priority, job_id))


def delete_engine_job(job_id):
    """A finished job's row, by id. Its results are files the job only pointed at - they stay."""
    with connect() as conn:
        return conn.execute(
            "DELETE FROM engine_jobs WHERE id = %s AND status NOT IN ('queued', 'running')", (job_id,)
        ).rowcount


def interrupt_engine_jobs():
    """At startup: a job still marked running died with the last process. Queued ones just wait."""
    with connect() as conn:
        return conn.execute(
            "UPDATE engine_jobs SET status = 'interrupted', finished_at = now(), "
            "error = 'the server restarted while this ran - retry it' WHERE status = 'running'"
        ).rowcount


# --- alerts + live trading -----------------------------------------------------------------------
# The live tables are mirrors of Dhan's own books (see app/core/live.py) with one exception:
# live_intents, which is written before a request goes out and is the only record of an order this
# app tried to place but never heard back about.

# Public wrappers - the live module stores a handful of scalars (halt flag, halt reason) that need
# no dedicated accessor each, and reaching into _get_setting from another module would be worse.
def get_home_board():
    """The pins on the home page's board - see dashboards.validate_home."""
    raw = _get_setting("home_board")
    return json.loads(raw) if raw else {"items": []}


def set_home_board(board):
    _set_setting("home_board", json.dumps(board))


# --- login sessions (app/core/auth.py) -----------------------------------------------------------


def create_auth_session(token_hash, expires_at, user_agent=None):
    with connect() as conn:
        conn.execute(
            "INSERT INTO auth_sessions (token_hash, expires_at, user_agent) VALUES (%s, %s, %s)",
            (token_hash, expires_at, user_agent),
        )


def get_auth_session(token_hash):
    with connect() as conn:
        return conn.execute(
            "SELECT token_hash, created_at, last_seen, expires_at FROM auth_sessions WHERE token_hash = %s",
            (token_hash,),
        ).fetchone()


def touch_auth_session(token_hash, seen_at):
    with connect() as conn:
        conn.execute("UPDATE auth_sessions SET last_seen = %s WHERE token_hash = %s", (seen_at, token_hash))


def delete_auth_session(token_hash):
    with connect() as conn:
        conn.execute("DELETE FROM auth_sessions WHERE token_hash = %s", (token_hash,))


def delete_all_auth_sessions():
    with connect() as conn:
        conn.execute("DELETE FROM auth_sessions")


def purge_expired_auth_sessions():
    """Called at startup - dead rows otherwise accumulate for as long as the app lives."""
    with connect() as conn:
        conn.execute("DELETE FROM auth_sessions WHERE expires_at <= now()")


def create_auth_device(token_hash, expires_at, user_agent=None):
    with connect() as conn:
        conn.execute(
            "INSERT INTO auth_devices (token_hash, expires_at, user_agent) VALUES (%s, %s, %s)",
            (token_hash, expires_at, user_agent),
        )


def get_auth_device(token_hash):
    with connect() as conn:
        return conn.execute(
            "SELECT token_hash, created_at, last_seen, expires_at, pin_failures FROM auth_devices "
            "WHERE token_hash = %s",
            (token_hash,),
        ).fetchone()


def touch_auth_device(token_hash, seen_at):
    with connect() as conn:
        conn.execute("UPDATE auth_devices SET last_seen = %s WHERE token_hash = %s", (seen_at, token_hash))


def bump_auth_device_failures(token_hash):
    """Returns the new failure count, so the caller can revoke the device at the limit."""
    with connect() as conn:
        row = conn.execute(
            "UPDATE auth_devices SET pin_failures = pin_failures + 1 WHERE token_hash = %s "
            "RETURNING pin_failures",
            (token_hash,),
        ).fetchone()
    return row["pin_failures"] if row else 0


def clear_auth_device_failures(token_hash):
    with connect() as conn:
        conn.execute("UPDATE auth_devices SET pin_failures = 0 WHERE token_hash = %s", (token_hash,))


def delete_auth_device(token_hash):
    with connect() as conn:
        conn.execute("DELETE FROM auth_devices WHERE token_hash = %s", (token_hash,))


def delete_all_auth_devices():
    with connect() as conn:
        conn.execute("DELETE FROM auth_devices")


def count_auth_devices():
    with connect() as conn:
        return conn.execute("SELECT count(*) AS n FROM auth_devices WHERE expires_at > now()").fetchone()["n"]


def purge_expired_auth_devices():
    with connect() as conn:
        conn.execute("DELETE FROM auth_devices WHERE expires_at <= now()")


def get_setting_value(key, default=None):
    return _get_setting(key, default)


def set_setting_value(key, value):
    _set_setting(key, value)


LIVE_DEFAULTS = {
    # Off. A fresh install, a restored backup and a machine that just had its settings wiped all
    # land here, and all three should refuse to trade until somebody says otherwise.
    "enabled": False,
    "max_order_value": 25000.0,
    "max_orders_per_day": 20,
    "daily_loss_limit": 5000.0,
    # Advisory, not a refusal: the order ticket warns when one position would be more than this
    # share of the wallet. A rupee cap means different things on a 50k account and a 5L one; this
    # is the number a position-sizing rule is actually written in.
    "max_position_pct": 20.0,
    "product": "INTRADAY",
    "account_id": None,
}


def get_live_trading_settings():
    """The user's ceilings for real-money orders. Typed on the way out - settings are stored as
    text, and a limit that arrives as the string "25000" compares wrong against a number."""
    out = dict(LIVE_DEFAULTS)
    out["enabled"] = _get_setting("live_enabled") == "true"
    for key in ("max_order_value", "daily_loss_limit", "max_position_pct"):
        value = _get_setting(f"live_{key}")
        if value not in (None, ""):
            out[key] = float(value)
    for key in ("max_orders_per_day", "account_id"):
        value = _get_setting(f"live_{key}")
        if value not in (None, ""):
            out[key] = int(value)
    product = _get_setting("live_product")
    if product:
        out["product"] = product
    return out


def set_live_trading_settings(**fields):
    for key, value in fields.items():
        if key not in LIVE_DEFAULTS:
            raise ValueError(f"unknown live trading setting {key!r}")
        _set_setting(
            f"live_{key}", "" if value is None else ("true" if value is True else
                                                     "false" if value is False else str(value))
        )


def get_dhan_api_base_url():
    """Empty unless the user has pointed the app at Dhan's sandbox. Not defaulted to a guessed
    sandbox URL - an endpoint that receives orders is not something to infer."""
    return _get_setting("dhan_api_base_url") or None


def set_dhan_api_base_url(url):
    _set_setting("dhan_api_base_url", (url or "").strip())


def list_alerts(active=None, kind=None, limit=200, delivered_only=True):
    """`delivered_only` hides workflow notifications their rules kept quiet (muted, snoozed, held for
    quiet hours) - they live in that workflow's own inbox, not the global feed."""
    sql = "SELECT * FROM alerts"
    where, params = [], []
    if delivered_only:
        where.append(_DELIVERED)
    if active is not None:
        where.append("active = %s")
        params.append(active)
    if kind is not None:
        where.append("kind = %s")
        params.append(kind)
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY COALESCE(triggered_at, created_at) DESC LIMIT %s"
    params.append(limit)
    with connect() as conn:
        return conn.execute(sql, params).fetchall()


def create_alert(kind="price", symbol=None, condition=None, price=None, price2=None, note=None,
                 trigger_mode="once", active=True, triggered_at=None, message=None, meta=None,
                 expires_at=None, reference_price=None):
    """`recurring` is written alongside trigger_mode rather than dropped: it is the only thing
    rows written before trigger_mode existed have, and keeping the two in step means nothing has
    to guess which one is authoritative."""
    with connect() as conn:
        row = conn.execute(
            "INSERT INTO alerts (kind, symbol, condition, price, price2, note, recurring, "
            "trigger_mode, active, triggered_at, message, meta, expires_at, reference_price) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
            (kind, symbol, condition, price, price2, note, trigger_mode == "every_time",
             trigger_mode, active, triggered_at, message, Jsonb(meta or {}), expires_at,
             reference_price),
        ).fetchone()
    return row["id"]


def update_alert(alert_id, **fields):
    """Edit an armed alert in place. Only the columns actually passed are written, so pausing one
    (`active=False`) never quietly resets the level it was watching.

    Changing what is being watched clears the observation history: a crossing alert re-pointed at
    a new level must not "cross" it using a price remembered from the old one.
    """
    allowed = ("symbol", "condition", "price", "price2", "note", "trigger_mode", "active",
               "expires_at", "reference_price")
    sets = {k: v for k, v in fields.items() if k in allowed}
    if not sets:
        return
    if {"condition", "price", "price2", "symbol"} & sets.keys():
        sets["last_price"] = None
    if "trigger_mode" in sets:
        sets["recurring"] = sets["trigger_mode"] == "every_time"
    columns = ", ".join(f"{k} = %s" for k in sets)
    with connect() as conn:
        conn.execute(f"UPDATE alerts SET {columns} WHERE id = %s", (*sets.values(), alert_id))


def record_alert_price(alert_id, price):
    """Remember what this alert saw, so the next sweep can tell a crossing from a level."""
    with connect() as conn:
        conn.execute(
            "UPDATE alerts SET last_price = %s, last_checked_at = now() WHERE id = %s",
            (price, alert_id),
        )


def disarm_alert(alert_id):
    with connect() as conn:
        conn.execute("UPDATE alerts SET active = false WHERE id = %s", (alert_id,))


def fire_alert(alert_id, price, message, rearm=False, reference_price=None):
    """Stamp an alert as triggered. A one-shot alert disarms itself in the same statement, which is
    what stops the poller re-firing it every five seconds for the rest of the session.

    `reference_price` is only passed by the moving_* conditions, which measure from where they last
    fired - so "up 5%" repeating means another 5% from here, not 5% from where it was armed for the
    rest of the day.
    """
    with connect() as conn:
        conn.execute(
            "UPDATE alerts SET triggered_at = now(), triggered_price = %s, message = %s, "
            "active = %s, fire_count = fire_count + 1, "
            "reference_price = COALESCE(%s, reference_price) WHERE id = %s",
            (price, message, rearm, reference_price, alert_id),
        )


def acknowledge_alerts(ids=None):
    with connect() as conn:
        if ids:
            conn.execute("UPDATE alerts SET acknowledged_at = now() WHERE id = ANY(%s)", (list(ids),))
        else:
            conn.execute(
                "UPDATE alerts SET acknowledged_at = now() "
                "WHERE acknowledged_at IS NULL AND triggered_at IS NOT NULL"
            )


def delete_alert(alert_id):
    with connect() as conn:
        conn.execute("DELETE FROM alerts WHERE id = %s", (alert_id,))


def upsert_live_order(order):
    with connect() as conn:
        conn.execute(
            "INSERT INTO live_orders (order_id, parent_order_id, correlation_id, status, symbol, "
            "security_id, side, product, order_type, leg, quantity, filled_qty, avg_price, price, "
            "trigger_price, error, raw, updated_at) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, "
            "%s, %s, %s, %s, %s, %s, %s, %s, now()) "
            "ON CONFLICT (order_id) DO UPDATE SET status = EXCLUDED.status, "
            "filled_qty = EXCLUDED.filled_qty, avg_price = EXCLUDED.avg_price, "
            "price = EXCLUDED.price, trigger_price = EXCLUDED.trigger_price, "
            "quantity = EXCLUDED.quantity, order_type = EXCLUDED.order_type, "
            "error = EXCLUDED.error, raw = EXCLUDED.raw, updated_at = now()",
            (order["order_id"], order.get("parent_order_id"), order.get("correlation_id"),
             order.get("status"), order.get("symbol"), order.get("security_id"), order.get("side"),
             order.get("product"), order.get("order_type"), order.get("leg"), order.get("quantity"),
             order.get("filled_qty"), order.get("avg_price"), order.get("price"),
             order.get("trigger_price"), order.get("error"), Jsonb(order)),
        )


def list_live_orders(open_only=False, limit=200):
    sql = "SELECT * FROM live_orders"
    params = []
    if open_only:
        sql += " WHERE status = ANY(%s)"
        params.append(["TRANSIT", "PENDING", "PART_TRADED"])
    sql += " ORDER BY updated_at DESC LIMIT %s"
    params.append(limit)
    with connect() as conn:
        return conn.execute(sql, params).fetchall()


def count_live_orders_today():
    with connect() as conn:
        row = conn.execute(
            # Legs are rows too (see dhan_orders.super_order_book); a super order is one order
            # against the daily count, not three.
            "SELECT count(*) AS n FROM live_orders WHERE first_seen::date = current_date "
            "AND parent_order_id IS NULL"
        ).fetchone()
    return row["n"]


def list_live_positions():
    with connect() as conn:
        return conn.execute("SELECT * FROM live_positions ORDER BY symbol").fetchall()


def replace_live_positions(positions):
    """Wholesale replace, in one transaction: a position missing from the broker's book is flat,
    and merging would leave the old row asserting an exposure that no longer exists."""
    with connect() as conn:
        with conn.transaction():
            conn.execute("DELETE FROM live_positions")
            for p in positions:
                conn.execute(
                    "INSERT INTO live_positions (security_id, symbol, product, position_type, "
                    "net_qty, buy_qty, sell_qty, buy_avg, sell_avg, realised, unrealised, "
                    "updated_at) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now())",
                    (p["security_id"], p.get("symbol"), p.get("product"), p.get("position_type"),
                     p.get("net_qty"), p.get("buy_qty"), p.get("sell_qty"), p.get("buy_avg"),
                     p.get("sell_avg"), p.get("realised"), p.get("unrealised")),
                )


def live_realised_today():
    with connect() as conn:
        row = conn.execute("SELECT COALESCE(sum(realised), 0) AS pnl FROM live_positions").fetchone()
    return row["pnl"]


def record_live_intent(correlation_id, symbol, payload):
    with connect() as conn:
        conn.execute(
            "INSERT INTO live_intents (correlation_id, symbol, payload) VALUES (%s, %s, %s) "
            "ON CONFLICT (correlation_id) DO NOTHING",
            (correlation_id, symbol, Jsonb(payload)),
        )


def confirm_live_intent(correlation_id, order_id, status):
    with connect() as conn:
        conn.execute(
            "UPDATE live_intents SET order_id = %s, status = %s, settled_at = now() "
            "WHERE correlation_id = %s",
            (order_id, status, correlation_id),
        )


def mark_live_intent_unconfirmed(correlation_id, error):
    with connect() as conn:
        conn.execute(
            "UPDATE live_intents SET status = 'unconfirmed', error = %s WHERE correlation_id = %s",
            (error, correlation_id),
        )


def list_unconfirmed_intents():
    """Orders this app sent but never got an answer for. Anything here needs reconciling against
    the broker before another order in the same symbol is sensible."""
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM live_intents WHERE status = 'unconfirmed' ORDER BY created_at DESC"
        ).fetchall()


def create_manual_trade_from_live(account_id, symbol, direction, quantity, entry_price, exit_price,
                                  source_ref=None):
    """A finished real trade, filed in the journal like any other - same table, same statistics,
    same simulation input. Tagged 'live' so it can be told from one typed in by hand, and the
    result is left to the journal's own rule rather than computed here."""
    return create_manual_trade(
        symbol=symbol, direction=direction, quantity=quantity, entry_price=entry_price,
        exit_price=exit_price, stop_loss=None, target=None, is_open=False, result=None,
        emotion=None, tags=["live"], notes=f"Auto-journaled from Dhan ({source_ref})"
        if source_ref else "Auto-journaled from Dhan", traded_at=None, account_id=account_id,
    )


# --- Net worth + money goals (/finance) ---------------------------------------------------------

_FIN_ITEM_COLS = ("name", "kind", "asset_class", "is_liquid", "interest_pct", "archived")


def list_fin_items():
    with connect() as conn:
        return conn.execute("SELECT * FROM fin_items ORDER BY archived, kind, name").fetchall()


def create_fin_item(fields, source="manual", external_key=None):
    cols = ", ".join(_FIN_ITEM_COLS)
    with connect() as conn:
        return conn.execute(
            f"INSERT INTO fin_items ({cols}, source, external_key) "
            f"VALUES ({', '.join(['%s'] * len(_FIN_ITEM_COLS))}, %s, %s) RETURNING id",
            (*[fields[c] for c in _FIN_ITEM_COLS], source, external_key),
        ).fetchone()["id"]


def update_fin_item(item_id, fields):
    sets = ", ".join(f"{c} = %s" for c in _FIN_ITEM_COLS)
    with connect() as conn:
        conn.execute(f"UPDATE fin_items SET {sets} WHERE id = %s",
                     (*[fields[c] for c in _FIN_ITEM_COLS], item_id))


def delete_fin_item(item_id):
    with connect() as conn:
        conn.execute("DELETE FROM fin_items WHERE id = %s", (item_id,))


def set_fin_item_holdings(item_id, holdings):
    with connect() as conn:
        conn.execute("UPDATE fin_items SET holdings = %s WHERE id = %s", (Jsonb(holdings), item_id))


def find_fin_item(source, external_key):
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM fin_items WHERE source = %s AND external_key = %s", (source, external_key)
        ).fetchone()


def list_fin_snapshots():
    with connect() as conn:
        return conn.execute("SELECT * FROM fin_snapshots ORDER BY as_of, item_id").fetchall()


def upsert_fin_snapshots(rows):
    """rows: [(item_id, as_of, value)]. One value per item per date - re-saving a month overwrites
    it, so correcting a typo is just saving again."""
    with connect() as conn, conn.transaction():
        for item_id, as_of, value in rows:
            conn.execute(
                "INSERT INTO fin_snapshots (item_id, as_of, value) VALUES (%s, %s, %s) "
                "ON CONFLICT (item_id, as_of) DO UPDATE SET value = excluded.value",
                (item_id, as_of, value),
            )


def delete_fin_snapshot(snapshot_id):
    with connect() as conn:
        conn.execute("DELETE FROM fin_snapshots WHERE id = %s", (snapshot_id,))


_FIN_GOAL_COLS = ("name", "category", "target_amount", "target_date", "priority",
                  "expected_return_pct", "monthly_contribution", "funding", "notes")


def _goal_values(fields):
    return [Jsonb(fields[c]) if c == "funding" else fields[c] for c in _FIN_GOAL_COLS]


def list_fin_goals():
    with connect() as conn:
        return conn.execute("SELECT * FROM fin_goals ORDER BY priority, target_date").fetchall()


def create_fin_goal(fields):
    with connect() as conn:
        return conn.execute(
            f"INSERT INTO fin_goals ({', '.join(_FIN_GOAL_COLS)}) "
            f"VALUES ({', '.join(['%s'] * len(_FIN_GOAL_COLS))}) RETURNING id",
            _goal_values(fields),
        ).fetchone()["id"]


def update_fin_goal(goal_id, fields):
    sets = ", ".join(f"{c} = %s" for c in _FIN_GOAL_COLS)
    with connect() as conn:
        conn.execute(f"UPDATE fin_goals SET {sets} WHERE id = %s", (*_goal_values(fields), goal_id))


def delete_fin_goal(goal_id):
    with connect() as conn:
        conn.execute("DELETE FROM fin_goals WHERE id = %s", (goal_id,))


def list_fin_cashflow():
    with connect() as conn:
        return conn.execute("SELECT * FROM fin_cashflow ORDER BY month").fetchall()


def upsert_fin_cashflow(month, income, expenses):
    with connect() as conn:
        conn.execute(
            "INSERT INTO fin_cashflow (month, income, expenses) VALUES (%s, %s, %s) "
            "ON CONFLICT (month) DO UPDATE SET income = excluded.income, expenses = excluded.expenses",
            (month, income, expenses),
        )


def delete_fin_cashflow(month):
    with connect() as conn:
        conn.execute("DELETE FROM fin_cashflow WHERE month = %s", (month,))


FIN_SETTINGS_DEFAULT = {"emergency_months": 6, "target_equity_pct": 60, "target_debt_pct": 30,
                        "target_gold_pct": 10}


def get_fin_settings():
    try:
        saved = json.loads(_get_setting("finance", "{}"))
    except (ValueError, TypeError):
        saved = {}
    return {**FIN_SETTINGS_DEFAULT, **(saved if isinstance(saved, dict) else {})}


def set_fin_settings(values):
    _set_setting("finance", json.dumps(values))


# --- Autopilot -----------------------------------------------------------------------------------
# Deletes are by primary key only (an Autopilot's own id); its history and days cascade with it.

def list_autopilots():
    with connect() as conn:
        return conn.execute("SELECT * FROM autopilots ORDER BY id").fetchall()


def get_autopilot(autopilot_id):
    with connect() as conn:
        return conn.execute("SELECT * FROM autopilots WHERE id = %s", (autopilot_id,)).fetchone()


def create_autopilot(config):
    with connect() as conn:
        row = conn.execute("INSERT INTO autopilots (config) VALUES (%s) RETURNING *", (Jsonb(config),)).fetchone()
        conn.execute("INSERT INTO autopilot_config_history (autopilot_id, config, changes) VALUES (%s, %s, %s)",
                     (row["id"], Jsonb(config), Jsonb(["created"])))
        return row


def update_autopilot(autopilot_id, config, changes):
    with connect() as conn:
        row = conn.execute("UPDATE autopilots SET config = %s, updated_at = now() WHERE id = %s RETURNING *",
                           (Jsonb(config), autopilot_id)).fetchone()
        if row and changes:
            conn.execute("INSERT INTO autopilot_config_history (autopilot_id, config, changes) VALUES (%s, %s, %s)",
                         (autopilot_id, Jsonb(config), Jsonb(changes)))
        return row


def set_autopilot_paused(autopilot_id, paused, reason=None):
    with connect() as conn:
        return conn.execute("UPDATE autopilots SET paused = %s, paused_reason = %s, updated_at = now() "
                            "WHERE id = %s RETURNING *", (paused, reason if paused else None, autopilot_id)).fetchone()


def delete_autopilot(autopilot_id):
    with connect() as conn:
        return conn.execute("DELETE FROM autopilots WHERE id = %s", (autopilot_id,)).rowcount


def autopilot_history(autopilot_id):
    with connect() as conn:
        return conn.execute("SELECT * FROM autopilot_config_history WHERE autopilot_id = %s ORDER BY id DESC",
                            (autopilot_id,)).fetchall()


def latest_autopilot_config_id(autopilot_id):
    with connect() as conn:
        row = conn.execute("SELECT max(id) AS id FROM autopilot_config_history WHERE autopilot_id = %s",
                           (autopilot_id,)).fetchone()
        return row["id"] if row else None


AUTOPILOT_DAY_JSON = {"screen", "universe", "dropped", "steps", "backtest", "paper", "regime"}
AUTOPILOT_DAY_FIELDS = AUTOPILOT_DAY_JSON | {"config_id", "backtest_run", "paper_report", "summary"}


def save_autopilot_day(autopilot_id, day, **fields):
    """Upserts the day's row with just the fields given."""
    assert fields and set(fields) <= AUTOPILOT_DAY_FIELDS, fields
    cols = list(fields)
    vals = [Jsonb(fields[c]) if c in AUTOPILOT_DAY_JSON and fields[c] is not None else fields[c] for c in cols]
    sets = ", ".join(f"{c} = EXCLUDED.{c}" for c in cols)
    with connect() as conn:
        return conn.execute(
            f"INSERT INTO autopilot_days (autopilot_id, day, {', '.join(cols)}) "
            f"VALUES (%s, %s, {', '.join(['%s'] * len(cols))}) "
            f"ON CONFLICT (autopilot_id, day) DO UPDATE SET {sets} RETURNING *",
            (autopilot_id, day, *vals),
        ).fetchone()


def set_autopilot_step(autopilot_id, day, step, status, note=None):
    """One step's outcome, merged into the day's `steps` without touching the others."""
    entry = {"status": status, "at": datetime.now(timezone.utc).isoformat(), "note": note}
    with connect() as conn:
        conn.execute(
            "INSERT INTO autopilot_days (autopilot_id, day, steps) VALUES (%s, %s, %s) "
            "ON CONFLICT (autopilot_id, day) DO UPDATE SET steps = autopilot_days.steps || EXCLUDED.steps",
            (autopilot_id, day, Jsonb({step: entry})),
        )


def get_autopilot_day(autopilot_id, day):
    with connect() as conn:
        return conn.execute("SELECT * FROM autopilot_days WHERE autopilot_id = %s AND day = %s",
                            (autopilot_id, day)).fetchone()


def autopilot_of_run(run_id, label):
    """The Autopilot day an engine run belongs to, {id, name, day, summary}, or None. A run that a later
    re-run replaced is no longer on the day's row, so its label (services/autopilot.backtest) finds it."""
    with connect() as conn:
        return conn.execute(
            """SELECT a.id, a.config->>'name' AS name, d.day, d.summary
               FROM autopilot_days d JOIN autopilots a ON a.id = d.autopilot_id
               WHERE d.backtest_run = %(run)s OR d.paper_report = %(run)s || '.json'
                  OR 'Autopilot · ' || (a.config->>'name') || ' · ' || to_char(d.day, 'YYYY-MM-DD') = %(label)s
               ORDER BY (d.backtest_run = %(run)s OR d.paper_report = %(run)s || '.json') DESC NULLS LAST LIMIT 1""",
            {"run": run_id, "label": label},
        ).fetchone()


def list_autopilot_days(autopilot_id, limit=400):
    """Newest first."""
    with connect() as conn:
        return conn.execute("SELECT * FROM autopilot_days WHERE autopilot_id = %s ORDER BY day DESC LIMIT %s",
                            (autopilot_id, limit)).fetchall()
