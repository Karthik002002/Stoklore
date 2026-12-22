#!/usr/bin/env bash
# scripts/deploy.sh - ships this checkout to the Stoklore server over Tailscale SSH (docs/server.md).
# Builds the website here; copies code only. The server's database, .env, uploads/, local_data/,
# backups/ and the engine's runs/ are never touched, so a deploy can't overwrite your data.
set -euo pipefail
cd "$(dirname "$0")/.."
host=${STOKLORE_SERVER:-stoklore}
engine=${ENGINE_DIR:-$HOME/Coding/hft}

(cd frontend && npm run build)

rsync -az --delete app simulator requirements.txt "$host:stoklore/"
rsync -az --delete frontend/dist/ "$host:stoklore/frontend/dist/"
rsync -az --delete --exclude build --exclude 'build-*' --exclude runs --exclude data --exclude .git \
  "$engine/" "$host:hft/"

ssh "$host" 'set -e
cd ~/stoklore
[ -d .venv ] || ~/.local/bin/uv venv -q -p 3.14 .venv
if ! cmp -s requirements.txt .venv/installed.txt; then
  # CPU-only torch first: the default wheel pulls ~3GB of CUDA a server without a GPU never uses
  ~/.local/bin/uv pip install -q -p .venv --index-url https://download.pytorch.org/whl/cpu "torch==$(grep -oP "^torch==\K.*" requirements.txt)"
  ~/.local/bin/uv pip install -q -p .venv -r requirements.txt
  cp requirements.txt .venv/installed.txt
fi
# ponytail: the engine compiles here (no Linux toolchain on the Mac); nice keeps it off running algos
nice make -s -C ~/hft
sudo systemctl restart stoklore
sleep 3; systemctl is-active stoklore'
echo "deployed: https://$(ssh "$host" tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
