#!/usr/bin/env bash
# Builds a numbered test build (tools/release.sh makes the release download): the extension as committed (HEAD), its
# schemas compiled, install.sh / uninstall.sh / README.txt / README.md / LICENSE / VERSION. Each zip gets the next build number, so the newest is plain:
#   /var/tmp/stage-os-build-07-7a4798c.zip   (build 7, commit 7a4798c)
# The number is kept in output/zip-build (not in git). Usage: tools/package.sh ["what is new, one line"]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MAIN="$(git -C "$ROOT" rev-parse --path-format=absolute --git-common-dir)/.."   # the main checkout (its output/)
OUT="$(cd "$MAIN" && pwd)/output"
mkdir -p "$OUT"
N=$(( $(cat "$OUT/zip-build" 2>/dev/null || echo 0) + 1 ))
REV="$(git -C "$ROOT" rev-parse --short HEAD)"
NAME="stage-os-build-$(printf '%02d' "$N")-$REV"
NOTE="${1:-$(git -C "$ROOT" log -1 --format=%s)}"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
P="$WORK/stage-os"; mkdir -p "$P/stage-world@invoxity.com"
git -C "$ROOT" archive HEAD extension | tar -x -C "$WORK"
cp -r "$WORK/extension/." "$P/stage-world@invoxity.com/"
glib-compile-schemas "$P/stage-world@invoxity.com/schemas"
cp "$ROOT/tools/package/install.sh" "$ROOT/tools/package/uninstall.sh" "$P/"
cp "$ROOT/LICENSE" "$P/LICENSE"; cp "$ROOT/docs/user-guide.md" "$P/README.md"; cp "$ROOT/docs/without-mantiq.md" "$ROOT/docs/troubleshooting.md" "$P/"
chmod 755 "$P/install.sh" "$P/uninstall.sh"
echo "Build $N · commit $REV ($(git -C "$ROOT" log -1 --format=%cd --date=format:'%d %b %Y %H:%M')) · $NOTE" > "$P/VERSION"
sed "s/@ZIP@/$NAME.zip/g; s/@VERSION@/$(sed 's/[\/&]/\\&/g' "$P/VERSION")/" "$ROOT/tools/package/README.txt" > "$P/README.txt"
(cd "$WORK" && zip -qr -X "$NAME.zip" stage-os)
cp "$WORK/$NAME.zip" /var/tmp/ && chmod 644 "/var/tmp/$NAME.zip"
cp "$WORK/$NAME.zip" "$OUT/"
echo "$N" > "$OUT/zip-build"
echo "/var/tmp/$NAME.zip"
cat "$P/VERSION"
