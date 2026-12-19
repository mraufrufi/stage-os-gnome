#!/usr/bin/env bash
# Puts Controxity's send-only key into a BUILT copy of errors.js (git keeps `const KEY = PENDING;`). The key is read
# from CONTROXITY_KEY_FILE (default ~/.config/controxity/stagos-gnome.pub, a line CONTROXITY_KEY=pub_…) and never
# printed. It must be a pub_ key: a dep_ (server) key never ships. Without the file the build keeps PENDING, and its
# error reports send nothing.
# Usage: tools/controxity-key.sh <path to the built errors.js>
set -euo pipefail
TARGET="$1"
KEYF="${CONTROXITY_KEY_FILE:-$HOME/.config/controxity/stagos-gnome.pub}"
grep -qxE "const KEY = PENDING;.*" "$TARGET" || { echo "$TARGET: expected the git placeholder (const KEY = PENDING;)" >&2; exit 1; }
if [ ! -r "$KEYF" ]; then
  echo "no Controxity key file ($KEYF): this build's error reports send nothing" >&2
  exit 0
fi
python3 - "$KEYF" "$TARGET" <<'PY'
import re, sys
keyf, target = sys.argv[1], sys.argv[2]
d = dict(l.strip().split('=', 1) for l in open(keyf) if '=' in l)
k = d.get('CONTROXITY_KEY', '').strip().strip('"\'')
if not re.fullmatch(r'pub_[A-Za-z0-9._-]+', k):
    sys.exit(f'{keyf}: CONTROXITY_KEY is not a send-only pub_ key; nothing was built')
s = open(target).read()
s, n = re.subn(r'^const KEY = PENDING;', "const KEY = '%s';" % k, s, count=1, flags=re.M)
if n != 1:
    sys.exit(f'{target}: no placeholder to fill')
open(target, 'w').write(s)
print('Controxity key: built in (pub_…, not shown)')
PY
