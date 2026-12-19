#!/usr/bin/env bash
# Turns Stage OS on in YOUR REAL desktop. No admin password, nothing system-wide: it copies
# the extension into your own extensions folder and switches it on for you.
#
# Usage: tools/install.sh --real-desktop
# Off again: the Extensions app, switch "Stage OS" off (at once); or gnome-extensions disable stage-world@invoxity.com
set -euo pipefail
[ "${1:-}" = "--real-desktop" ] || { sed -n '2,6p' "$0"; exit 1; }
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UUID="stage-world@invoxity.com"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

reload_hint() {
  if [ "${XDG_SESSION_TYPE:-}" = x11 ]; then
    echo 'Press Alt+F2, type restart, and press Enter to load the new copy without logging out.'
  else
    echo 'Log out and in to load the new copy (Wayland needs a new GNOME Shell process).'
  fi
}

rm -rf "$DEST"
mkdir -p "$DEST"
# a copy, not a link: later work in this folder does not change the desktop until installed again
cp -r "$ROOT/extension/." "$DEST/"
# the schemas compiled in the copy (the source may be a folder this user can only read, as a try copy in /var/tmp)
glib-compile-schemas "$DEST/schemas"
if [ -d "$DEST/fonts" ]; then
  font_dir="${XDG_DATA_HOME:-$HOME/.local/share}/fonts/stage-world"
  mkdir -p "$font_dir"
  cp "$DEST/fonts/"*.ttf "$DEST/fonts/"*-OFL.txt "$font_dir/"
  fc-cache "$font_dir"
fi

# GNOME's two lists: an extension ever switched off with `gnome-extensions disable` (the Extensions app,
# tools/uninstall.sh) is in disabled-extensions, and that list wins over enabled-extensions. Out of the one,
# into the other.
python3 - "$UUID" <<'PY'
import ast, subprocess, sys
uuid = sys.argv[1]
def get(key):
    out = subprocess.run(['gsettings', 'get', 'org.gnome.shell', key], check=True, capture_output=True, text=True).stdout
    out = out.strip().removeprefix('@as ')
    return list(ast.literal_eval(out))
def put(key, items):
    subprocess.run(['gsettings', 'set', 'org.gnome.shell', key, str(items)], check=True)
disabled = get('disabled-extensions')
if uuid in disabled:
    put('disabled-extensions', [u for u in disabled if u != uuid])
enabled = get('enabled-extensions')
if uuid not in enabled:
    put('enabled-extensions', enabled + [uuid])
PY

# If GNOME Shell is running and already knows the extension (it was installed before this log-in), it goes on at
# once. A first install is only seen at the next log-in (GNOME on Wayland reads new extensions at log-in).
if gnome-extensions info "$UUID" >/dev/null 2>&1; then
  gnome-extensions enable "$UUID" 2>/dev/null || true
  # GNOME switches it on in the background (beside many extensions that takes seconds): wait up to 15 s
  for _ in $(seq 1 30); do
    state="$(gnome-extensions info "$UUID" 2>/dev/null | sed -n 's/^ *State: *//p')"
    [ "$state" = "ACTIVE" ] || [ "$state" = "ENABLED" ] && break
    sleep 0.5
  done
  if [ "$state" = "ACTIVE" ] || [ "$state" = "ENABLED" ]; then
    echo "Installed in $DEST and on now: Stage OS is your desktop (the glass bar, the world as home)."
    echo "This session still runs the copy GNOME loaded first."
    reload_hint
    exit 0
  fi
fi
echo "Installed in $DEST and switched on."
reload_hint
echo "Off at once: the Extensions app, or gnome-extensions disable $UUID"
