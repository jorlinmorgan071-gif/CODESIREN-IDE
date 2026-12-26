#!/usr/bin/env bash
# scripts/repro-ws-terminal.sh — 20-run reproduction loop for ws-terminal-gates.test.ts
# Captures pass/fail + duration per run and dumps the vitest output of every
# FAILING run to repro-logs/run-N.txt (fixture stdout/stderr is printed by the
# test itself on spawn failure and lands in that output).
set -u
cd "$(dirname "$0")/../server" || exit 1
mkdir -p ../repro-logs
PASS=0; FAIL=0
for i in $(seq 1 20); do
  START=$(date +%s)
  # tee captures everything; we grep the combined output afterwards.
  OUT=$(timeout 300 npx vitest run tests/integration/ws-terminal-gates.test.ts 2>&1)
  END=$(date +%s)
  DUR=$((END - START))
  if printf '%s' "$OUT" | grep -qE "Tests +[0-9]+ passed \([0-9]+\)$" && ! printf '%s' "$OUT" | grep -q "failed"; then
    PASS=$((PASS+1)); STATUS=PASS
  else
    FAIL=$((FAIL+1)); STATUS=FAIL
    printf '%s\n' "$OUT" > "../repro-logs/run-$i.txt"
  fi
  # Detect orphaned fixture processes (ports held by ws-terminal-server).
  ORPHANS=$(pgrep -af "ws-terminal-server" | grep -cv "grep" || true)
  echo "run $i: $STATUS (${DUR}s) orphan-fixtures=$ORPHANS"
done
echo "=== SUMMARY: $PASS passed, $FAIL failed out of 20 ==="
echo "=== leftover fixture processes ==="
pgrep -af "ws-terminal-server" || echo "(none)"
