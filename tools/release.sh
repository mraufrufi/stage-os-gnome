#!/usr/bin/env bash
# Builds the release download: output/release/stage-os-<version>.zip and stage-os-<version>.zip.sha256, from the
# committed HEAD only. The version is "version-name" in extension/metadata.json; one file name per version, so the
# download page can link it with its checksum beside it. Nothing is uploaded: publishing needs the owner's OK.
# Usage: tools/release.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
[ -z "$(git status --porcelain -- extension tools/package docs/user-guide.md docs/without-mantiq.md docs/troubleshooting.md LICENSE)" ] \
  || { echo "Commit first: the release is built from HEAD only." >&2; exit 1; }
# git keeps Controxity's key as PENDING; tools/controxity-key.sh builds the send-only pub_ key into the zip's copy
grep -qE "^const KEY = PENDING;" extension/errors.js \
  || { echo "extension/errors.js: git keeps const KEY = PENDING; the key is built in by tools/controxity-key.sh" >&2; exit 1; }
VER="$(python3 -c 'import json;print(json.load(open("extension/metadata.json"))["version-name"])')"
[[ "$VER" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "version-name is not x.y.z: $VER" >&2; exit 1; }
# the user guide (the zip's README) names the same version (x.y), so the download and its guide agree
grep -q "^Stage OS ${VER%.*} ·" docs/user-guide.md \
  || { echo "docs/user-guide.md line 3 does not say \"Stage OS ${VER%.*} ·\": bring it in line with version-name" >&2; exit 1; }
OUT="$ROOT/output/release"; NAME="stage-os-$VER"
mkdir -p "$OUT"
[ -e "$OUT/$NAME.zip" ] && { echo "$OUT/$NAME.zip exists: a published version never changes. Raise version-name." >&2; exit 1; }
REV="$(git rev-parse --short HEAD)"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
P="$WORK/stage-os"; mkdir -p "$P/stage-world@invoxity.com"
git archive HEAD extension | tar -x -C "$WORK"
cp -r "$WORK/extension/." "$P/stage-world@invoxity.com/"
glib-compile-schemas "$P/stage-world@invoxity.com/schemas"
# every language (docs/languages.md): the strings list must match the code, the catalogues must be sound
node "$ROOT/tools/i18n/extract.mjs" --check || { echo "po/stage-world.pot does not match the code: node tools/i18n/extract.mjs, then po.py update" >&2; exit 1; }
git archive HEAD po tools/i18n | tar -x -C "$WORK"
python3 "$WORK/tools/i18n/po.py" check >/dev/null || { echo "a translation breaks the rules: python3 tools/i18n/po.py check" >&2; exit 1; }
python3 "$WORK/tools/i18n/po.py" compile "$P/stage-world@invoxity.com/locale"
"$ROOT/tools/controxity-key.sh" "$P/stage-world@invoxity.com/errors.js"
grep -qE "^const KEY = (PENDING|'pub_[A-Za-z0-9._-]+');" "$P/stage-world@invoxity.com/errors.js" \
  || { echo "the built errors.js holds something other than PENDING or a pub_ key" >&2; exit 1; }
git show HEAD:tools/package/install.sh > "$P/install.sh"
git show HEAD:tools/package/uninstall.sh > "$P/uninstall.sh"
chmod 755 "$P/install.sh" "$P/uninstall.sh"
git show HEAD:LICENSE > "$P/LICENSE"
git show HEAD:docs/user-guide.md > "$P/README.md"
git show HEAD:docs/without-mantiq.md > "$P/without-mantiq.md"
git show HEAD:docs/troubleshooting.md > "$P/troubleshooting.md"
LINE="Stage OS $VER · commit $REV ($(git log -1 --format=%cd --date=format:'%d %b %Y %H:%M'))"
echo "$LINE" > "$P/VERSION"
# inside the extension too: Settings shows it, also when installed from the .deb (no install.sh there)
cp "$P/VERSION" "$P/stage-world@invoxity.com/VERSION"
git show HEAD:tools/package/README.txt | sed "s/@ZIP@/$NAME.zip/g; s/@VERSION@/$(sed 's/[\/&]/\\&/g' <<<"$LINE")/" > "$P/README.txt"
# nothing personal ships: no owner's or tester's name anywhere in the download
if [ -n "${PERSON_NAMES:-}" ] && grep -rliE "$PERSON_NAMES" "$P"; then echo "the files above name a person: make them neutral before a release" >&2; exit 1; fi
# the same bytes every time for the same commit: fixed dates, sorted names
find "$WORK/stage-os" -exec touch -h -d "$(git log -1 --format=%cI)" {} +
(cd "$WORK" && find stage-os | LC_ALL=C sort | zip -qX -@ "$NAME.zip")
cp "$WORK/$NAME.zip" "$OUT/"
(cd "$OUT" && sha256sum "$NAME.zip" > "$NAME.zip.sha256")
echo "$OUT/$NAME.zip"
cat "$OUT/$NAME.zip.sha256"
