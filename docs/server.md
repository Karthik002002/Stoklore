# Running Stoklore on a server

Stoklore (API, website, database, scraping) and the algo engine run on a small Linux server, a
2 GB AWS Lightsail instance in Mumbai, reached only over Tailscale. The laptop builds and deploys
but runs nothing during market hours.

- Address: `https://stoklore.<tailnet>.ts.net` (`tailscale serve` → `127.0.0.1:8010`). No port is open to the internet.
- Phone app: Settings → laptop address → that address.

## Deploying

```
scripts/deploy.sh
```

It builds the website on the laptop, copies `app/`, `simulator/`, `requirements.txt`,
`frontend/dist/` and the engine source (`~/Coding/hft`, or `ENGINE_DIR`) over SSH, installs Python
packages only when `requirements.txt` changed, compiles the engine on the server with `nice`
(the Mac has no Linux toolchain), and restarts the `stoklore` service. Host: `STOKLORE_SERVER`
(default `stoklore`, an `~/.ssh/config` entry).

It never copies the database, `.env`, `uploads/`, `local_data/`, `backups/` or the engine's
`runs/` and `data/`: those live on the server now.

## On the server

| What | Where |
|---|---|
| App | `~/stoklore`, service `stoklore` (`journalctl -u stoklore -f`) |
| Engine | `~/hft`, built into `~/hft/build`; the `engine_dir` setting points there |
| Database | Postgres 17 + pgvector, database `crawler`, local socket |
| Secrets | `~/stoklore/.env` (mode 600) |

`KillMode=process` in the service keeps running algos alive across a deploy's restart; they are
their own processes (see [algos.md](algos.md)). Swap is 2 GB, the clock is IST.

## Dhan

Free prices (Yahoo) work from the server, so paper trading needs no Dhan data plan. For live
orders, SEBI requires a registered static IP: attach a Lightsail static IP and add it in Dhan's
API settings.

## Don't run both

Only one machine may run Stoklore: two would each auto-start the same algos. After moving, run
`scripts/kill.sh` on the laptop and don't start `scripts/run.sh` there during market hours.

## Health

`GET /api/algos/health` (app/services/health.py) checks the API, database, free prices, engine, Dhan
login, backups, memory, disk and CPU load. The phone shows it in Algos → Server. On the server:
`cd ~/stoklore && .venv/bin/python -m app.services.health`.
