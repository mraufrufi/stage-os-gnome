#!/usr/bin/env bash
# Builds the Debian package output/release/stage-os_<version>_all.deb (and .sha256) from the release zip of the same
# version (tools/release.sh), so the .deb holds the very files of the download. Nothing is installed or uploaded.
#   /usr/share/gnome-shell/extensions/stage-world@invoxity.com   the extension, schemas compiled
#   /usr/share/fonts/truetype/stage-os                           IBM Plex (OFL), as install.sh puts them per user
#   /usr/libexec/stage-os/enable-once + /etc/xdg/autostart/stage-os.desktop   on once per user, at log-in
# Usage: tools/deb.sh          (DEB_MAINTAINER overrides the Maintainer line)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
VER="$(git show HEAD:extension/metadata.json | python3 -c 'import json,sys;print(json.load(sys.stdin)["version-name"])')"
OUT="$ROOT/output/release"; ZIP="$OUT/stage-os-$VER.zip"; DEB="stage-os_${VER}_all.deb"
MAINTAINER="${DEB_MAINTAINER:-Invoxity Inc. <support@invoxity.com>}"
[ -f "$ZIP" ] || { echo "$ZIP is missing: run tools/release.sh first" >&2; exit 1; }
(cd "$OUT" && sha256sum -c --quiet "stage-os-$VER.zip.sha256") || { echo "$ZIP does not match its .sha256" >&2; exit 1; }
[ -e "$OUT/$DEB" ] && { echo "$OUT/$DEB exists: a published version never changes. Raise version-name." >&2; exit 1; }
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
unzip -q "$ZIP" -d "$WORK/zip"
P="$WORK/pkg"; EXT="$P/usr/share/gnome-shell/extensions/stage-world@invoxity.com"
mkdir -p "$EXT" "$P/usr/share/fonts/truetype/stage-os" "$P/usr/libexec/stage-os" "$P/etc/xdg/autostart" \
  "$P/usr/share/doc/stage-os" "$P/DEBIAN"
cp -r "$WORK/zip/stage-os/stage-world@invoxity.com/." "$EXT/"
[ -s "$EXT/VERSION" ] || { echo "the zip's extension folder has no VERSION: rebuild it with tools/release.sh" >&2; exit 1; }
cp "$EXT/fonts/"*.ttf "$P/usr/share/fonts/truetype/stage-os/"
install -m 755 tools/deb/enable-once "$P/usr/libexec/stage-os/enable-once"
install -m 644 tools/deb/stage-os.desktop "$P/etc/xdg/autostart/stage-os.desktop"
cp tools/deb/copyright "$P/usr/share/doc/stage-os/copyright"
for f in README.md without-mantiq.md troubleshooting.md; do cp "$WORK/zip/stage-os/$f" "$P/usr/share/doc/stage-os/"; done
DATE="$(git log -1 --format=%cD)"
printf 'stage-os (%s) unstable; urgency=medium\n\n  * Stage OS %s. See /usr/share/doc/stage-os/README.md.\n\n -- %s  %s\n' \
  "$VER" "$VER" "$MAINTAINER" "$DATE" | gzip -9n > "$P/usr/share/doc/stage-os/changelog.gz"
install -m 755 tools/deb/postinst tools/deb/prerm "$P/DEBIAN/"
echo /etc/xdg/autostart/stage-os.desktop > "$P/DEBIAN/conffiles"
# plain modes: folders 755, files 644, the scripts 755
find "$P" -type d -exec chmod 755 {} +
find "$P" -type f ! -path "$P/DEBIAN/*" ! -path "$P/usr/libexec/*" -exec chmod 644 {} +
SIZE="$(du -sk --exclude=DEBIAN "$P" | cut -f1)"
cat > "$P/DEBIAN/control" <<CTL
Package: stage-os
Version: $VER
Architecture: all
Maintainer: $MAINTAINER
Installed-Size: $SIZE
Depends: gnome-shell (>= 50), openssl, tar
Section: gnome
Priority: optional
Homepage: https://invoxity.com/stage-os/
Description: Stage OS, a calm desktop on GNOME
 Stage OS is a GNOME Shell 50 extension that makes the desktop one calm, zoomable
 world: a bar at the bottom, your apps as places, Now, and one search. Switched
 off in the Extensions app, GNOME is back at once, exactly as it was.
 .
 It switches on once for each user at their next log-in; afterwards the
 Extensions app decides. Mantiq, the assistant, is separate and optional.
CTL
(cd "$P" && find . -type f ! -path './DEBIAN/*' -printf '%P\0' | LC_ALL=C sort -z | xargs -0 md5sum > DEBIAN/md5sums)
chmod 644 "$P/DEBIAN/control" "$P/DEBIAN/conffiles" "$P/DEBIAN/md5sums"
# the same bytes every time for the same commit
export SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)"
find "$P" -exec touch -h -d "@$SOURCE_DATE_EPOCH" {} +
if [ -n "${PERSON_NAMES:-}" ] && grep -rliE "$PERSON_NAMES" "$P"; then echo "the files above name a person" >&2; exit 1; fi
dpkg-deb --root-owner-group -Zxz --build "$P" "$OUT/$DEB" >/dev/null
(cd "$OUT" && sha256sum "$DEB" > "$DEB.sha256")
echo "$OUT/$DEB ($(stat -c %s "$OUT/$DEB") bytes)"
cat "$OUT/$DEB.sha256"
