#!/bin/bash
# Copy Mantiq's shared decision rules (Stage contract v1, section 6) into the extension, checked against the
# Stage's own x-sha256. Run when Mantiq bumps /shared/decide.mjs; then update DECIDE_SHA256 in lib/decisions.js.
# Reads only the Stage on this computer.
set -euo pipefail
cd "$(dirname "$0")/.."
BASE=${STAGE_URL:-http://127.0.0.1:8796}
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
curl -fsS -D "$T/h" -o "$T/decide.mjs" "$BASE/shared/decide.mjs"
want=$(grep -i '^x-sha256:' "$T/h" | tr -d '\r' | awk '{print $2}')
ver=$(grep -i '^x-version:' "$T/h" | tr -d '\r' | awk '{print $2}')
got=$(sha256sum "$T/decide.mjs" | awk '{print $1}')
[ "$want" = "$got" ] || { echo "sha256 differs: Stage says $want, file is $got" >&2; exit 1; }
cp "$T/decide.mjs" extension/lib/decide.js
echo "decide.mjs $ver $got -> extension/lib/decide.js"
