#!/usr/bin/env bash
# Switches Stage OS off for this user and removes it. GNOME is back at once, as it was.
#   ./uninstall.sh           keeps your Stage OS settings, so a later install comes back as you left it
#   ./uninstall.sh --purge   also removes those settings (dconf /org/gnome/shell/extensions/stage-world/)
set -euo pipefail
UUID="stage-world@invoxity.com"
PURGE=0
case "${1:-}" in
  --purge) PURGE=1 ;;
  "") ;;
  *) sed -n '2,4p' "$0"; exit 1 ;;
esac
gnome-extensions disable "$UUID" >/dev/null 2>&1 || true
rm -rf "${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"
font_dir="${XDG_DATA_HOME:-$HOME/.local/share}/fonts/stage-world"
if [ -d "$font_dir" ]; then rm -rf "$font_dir"; fc-cache >/dev/null 2>&1 || true; fi
if [ "$PURGE" = 1 ]; then
  dconf reset -f /org/gnome/shell/extensions/stage-world/
  echo "Stage OS is off and removed, with its settings."
else
  echo "Stage OS is off and removed. Its settings stay (./uninstall.sh --purge removes them too)."
fi
