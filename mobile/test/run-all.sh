#!/bin/sh
# Every headless suite at once: boot.cjs, each ONLY= suite of smoke.cjs and the main flow, in parallel.
# Prints only failures and a one-line summary per suite; full logs in $OUT. Exit 1 on any FAIL / script error.
#   NODE_PATH=/tmp/stoklore-smoke/node_modules mobile/test/run-all.sh
# Live responses are cached for the day (smoke.cjs), so a second run the same day doesn't touch the network.
cd "$(dirname "$0")/.."
OUT="${OUT:-/tmp/stoklore-smoke/logs}"; mkdir -p "$OUT"; rm -f "$OUT"/*.log
SUITES="main $(grep -o "process.env.ONLY === '[a-z0-9]*'" test/smoke.cjs | sed "s/.*'\(.*\)'/\1/" | sort -u)"
node test/boot.cjs assets > "$OUT/boot.log" 2>&1 &
for s in $SUITES; do
  if [ "$s" = main ]; then node test/smoke.cjs assets > "$OUT/main.log" 2>&1 &
  else ONLY=$s node test/smoke.cjs assets > "$OUT/$s.log" 2>&1 & fi
done
wait
bad=0
for f in "$OUT"/*.log; do
  n=$(basename "$f" .log); pass=$(grep -c '^PASS' "$f"); fail=$(grep -cE '^(FAIL|HARNESS FAIL)' "$f")
  errs=$(grep -q '^no script errors' "$f" || [ "$n" = boot ] && echo "" || echo " · script errors")
  printf '%-12s %3s pass %3s fail%s\n' "$n" "$pass" "$fail" "$errs"
  grep -E '^(FAIL|HARNESS FAIL)' "$f" | cut -c1-200 | sed 's/^/    /'
  [ "$fail" -gt 0 ] || [ -n "$errs" ] && bad=1
done
exit $bad
