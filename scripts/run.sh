#!/bin/bash
set -e
# Repo root, not this script's own dir - uvicorn resolves `app.main:app` from the working
# directory, and app/routers/system.py writes local_data/scraped.json relative to it.
cd "$(dirname "$0")/.."

brew services start postgresql@17

# brew services start returns as soon as it's *launched* Postgres, not once it's actually ready
# to accept connections - starting uvicorn immediately after races that gap. db.init_schema()
# then fails at import time, and uvicorn's --reload supervisor gets stuck spinning at high CPU
# afterwards instead of cleanly retrying or exiting (observed directly: process alive, no
# listening socket, no new log output). Waiting here avoids hitting that failure mode at all.
echo "Waiting for Postgres..."
for i in $(seq 1 30); do
  pg_isready >/dev/null 2>&1 && break
  sleep 1
done
pg_isready >/dev/null 2>&1 || { echo "Postgres didn't come up after 30s" >&2; exit 1; }

# curl -s -o /dev/null http://localhost:11434 || { echo "ollama is not running - start it with 'ollama serve'" >&2; exit 1; }

# ./scripts/run.sh --phone: one port, :8010, with the built pages on it, for opening from a phone over
# Tailscale (docs/algos.md). No reload and no Vite, so editing code can't interrupt an algo, and the Mac
# stays awake while this runs and is plugged in.
PHONE=
[ "${1:-}" = "--phone" ] && PHONE=1
if [ -n "$PHONE" ]; then
  (cd frontend && npm run build)
  if command -v caffeinate >/dev/null; then caffeinate -s -w $$ & fi
fi

# app/main.py runs the movers scan itself in a background thread on startup (see _startup()
# there) so the server and frontend come up immediately instead of blocking here.

trap 'kill $(jobs -p) 2>/dev/null' EXIT
if [ -n "$PHONE" ]; then
  .venv/bin/uvicorn app.main:app --port 8010 &
else
  # Watch only the API's own code. Plain --reload re-checks every .py under the repo, .venv included
  # (20,000+), four times a second: that alone held a core at ~80% all day. Like this it is under 1%.
  .venv/bin/uvicorn app.main:app --port 8010 --reload --reload-dir app --reload-dir simulator --reload-delay 2 &
  (cd frontend && npm run dev -- --port 5180) &
  # :8010 serves frontend/dist (the phone over Tailscale opens it), so rebuild it on every change too.
  (cd frontend && npx vite build --watch --logLevel warn) &
fi

# Always the same fixed port - litellm.config.example.yaml documents Proxy URL as
# http://localhost:4000, and a stale process from a previous run silently squatting on a
# different port (instead of failing loudly) is what caused this to drift before. Run kill.sh
# first if this port is still held by an old run.
if [ -f config/litellm.config.yaml ]; then
  .venv/bin/litellm --config config/litellm.config.yaml --port 4000 &
else
  echo "config/litellm.config.yaml not found - skipping LiteLLM proxy (cp config/litellm.config.example.yaml config/litellm.config.yaml to set it up)" >&2
fi

# Langfuse (self-hosted, see config/docker-compose.langfuse.yml) - the LLM tracing backend the
# litellm/langfuse callback above sends to. Runs as containers, not a job for this script's
# `wait` below - `up -d` starts them detached and returns immediately. First boot pulls several
# images and runs DB migrations, so the web UI (http://localhost:3000) takes a minute to answer.
if command -v docker >/dev/null && docker info >/dev/null 2>&1; then
  docker compose -f config/docker-compose.langfuse.yml up -d
else
  echo "Docker not available - skipping Langfuse (start Docker Desktop, or see config/docker-compose.langfuse.yml)" >&2
fi

wait

