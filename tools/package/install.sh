#!/usr/bin/env bash
# Installs Stage OS (the GNOME Shell extension stage-world@invoxity.com) for the user who runs it. No admin password,
# nothing system-wide: a copy in ~/.local/share/gnome-shell/extensions, the fonts in ~/.local/share/fonts.
# Run it inside that user's own desktop session (a terminal there), then log out and in once.
# Off at once later: the Extensions app, or ./uninstall.sh (removes it too).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
UUID="stage-world@invoxity.com"
SRC="$HERE/$UUID"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"
[ -f "$SRC/metadata.json" ] || { echo "Not found: $SRC (unzip the whole file, then run ./install.sh from its folder)"; exit 1; }
[ -n "${DBUS_SESSION_BUS_ADDRESS:-}" ] || { echo "Run this in a terminal inside your own desktop session (no session bus here)."; exit 1; }

echo "Installing Stage OS ($(cat "$HERE/VERSION" 2>/dev/null || echo unknown)) for $USER"
gnome-extensions disable "$UUID" >/dev/null 2>&1 || true
rm -rf "$DEST"
mkdir -p "$DEST"
cp -r "$SRC/." "$DEST/"
# the build line, for Settings ("Stage OS · Build 25 · …")
[ -f "$HERE/VERSION" ] && cp "$HERE/VERSION" "$DEST/VERSION"
glib-compile-schemas "$DEST/schemas"
if [ -d "$DEST/fonts" ]; then
  font_dir="${XDG_DATA_HOME:-$HOME/.local/share}/fonts/stage-world"
  mkdir -p "$font_dir"
  cp "$DEST/fonts/"*.ttf "$DEST/fonts/"*-OFL.txt "$font_dir/"
  fc-cache "$font_dir" >/dev/null 2>&1 || true
fi

# switched on for this user: out of disabled-extensions (it wins), into enabled-extensions; user extensions allowed
python3 - "$UUID" <<'PY'
import ast, subprocess, sys
uuid = sys.argv[1]
def get(key):
    out = subprocess.run(['gsettings', 'get', 'org.gnome.shell', key], check=True, capture_output=True, text=True).stdout
    return list(ast.literal_eval(out.strip().removeprefix('@as ')))
def put(key, items):
    subprocess.run(['gsettings', 'set', 'org.gnome.shell', key, str(items)], check=True)
disabled = get('disabled-extensions')
if uuid in disabled:
    put('disabled-extensions', [u for u in disabled if u != uuid])
enabled = get('enabled-extensions')
if uuid not in enabled:
    put('enabled-extensions', enabled + [uuid])
subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'disable-user-extensions', 'false'], check=True)
PY

echo "Installed in $DEST and switched on."
if [ "${XDG_SESSION_TYPE:-}" = x11 ]; then
  echo "Press Alt+F2, type r, Enter (or log out and in) to load it."
else
  echo "Now log out and log in again as $USER: GNOME on Wayland loads a new extension only at log-in."
fi
echo "Off at once: the Extensions app (switch \"Stage OS\" off), or ./uninstall.sh"
