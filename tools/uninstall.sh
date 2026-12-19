#!/usr/bin/env bash
# Turns Stage OS off in your real desktop and removes it. GNOME's own overview is back at once.
# Usage: tools/uninstall.sh --real-desktop [--purge]   (--purge also removes its settings from dconf)
set -euo pipefail
[ "${1:-}" = "--real-desktop" ] || { sed -n '2,3p' "$0"; exit 1; }
PURGE=0; [ "${2:-}" = "--purge" ] && PURGE=1
UUID="stage-world@invoxity.com"
gnome-extensions disable "$UUID" 2>/dev/null || true
rm -rf "${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"
font_dir="${XDG_DATA_HOME:-$HOME/.local/share}/fonts/stage-world"
if [ -d "$font_dir" ]; then
  rm -rf "$font_dir"
  fc-cache
fi
if [ "$PURGE" = 1 ]; then dconf reset -f /org/gnome/shell/extensions/stage-world/; echo "Stage OS is off and removed, with its settings.";
else echo "Stage OS is off and removed. Its settings stay (--purge removes them too)."; fi
