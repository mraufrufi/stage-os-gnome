#!/usr/bin/env bash
# The release check: the unit tests, then every end-to-end suite one after another in the private headless GNOME
# session (never the real desktop, never the real Stage). Writes output/sweep/<date>/<suite>.log and summary.txt.
# Run it from a normal terminal (GNOME Terminal), not from inside VS Code's snap: see docs/gap.md.
# Usage: tools/sweep.sh [suite-name ...]     (no names: all of test/e2e*.mjs)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
D="$ROOT/output/sweep/$(date +%Y%m%d-%H%M)"; mkdir -p "$D"
if [ $# -gt 0 ]; then suites=("$@"); else mapfile -t suites < <(ls test/e2e*.mjs | xargs -n1 basename | sed 's/\.mjs$//' | sort); fi
{ echo "Stage OS sweep $(date '+%d %b %Y %H:%M') · commit $(git rev-parse --short HEAD)"
  echo "unit: $(npm test 2>&1 | grep -E '^ℹ (pass|fail)' | tr '\n' ' ')"; } > "$D/summary.txt"
for s in "${suites[@]}"; do
  timeout 900 node "test/$s.mjs" > "$D/$s.log" 2>&1
  line="$(grep -E '^[0-9]+ passed, [0-9]+ failed' "$D/$s.log" | tail -1)"
  echo "$s: ${line:-did not finish (see $s.log)}" >> "$D/summary.txt"
done
cat "$D/summary.txt"
echo "Logs: $D"
