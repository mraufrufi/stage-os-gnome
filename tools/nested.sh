#!/usr/bin/env bash
# Runs a headless GNOME Shell that is fully separate from your own desktop: its own HOME, config, data, cache,
# runtime dir and D-Bus session bus, so it can never read or change your real settings or extensions.
# Needs nothing installed: mutter's headless backend ships with gnome-shell (the devkit is only for a window).
#
# Usage: tools/nested.sh start [WxH]   start it in the background (default 1920x1080)
#        tools/nested.sh run <cmd...>   run a command inside it (gdbus, gsettings, apps)
#        tools/nested.sh stop           stop it
#        tools/nested.sh log            the shell's log
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUN="${STAGE_NESTED_DIR:-$ROOT/.nested}"
UUID="stage-world@invoxity.com"
DRIVER="stage-test-driver@invoxity.com"
ENVF="$RUN/env"
REAL_EXT="$HOME/.local/share/gnome-shell/extensions"   # read before isolate() moves HOME
# STAGE_WITH_OWNER=1: your own extensions run beside ours (copied in; your folders are only read). Left out: the
# ones that go online or read mail (BingWallpaper, weather-prime, gmail-indicator, mailwatch).
OWNER_USER_EXT="user-theme@gnome-shell-extensions.gcampax.github.com system-monitor-panel@naimur kiwi@kemma
  MaximizeWindowIntoNewWorkspace@kyleross.com ddterm@amezin.github.com rounded-windows@marcosgt.github.io
  vm-dropdown@local window-thumbnails@G-dH.github.com workspace-islands@danielbernalo.github.io blur-my-shell@aunetx
  floating-workspace-bar@example.com"
OWNER_SYSTEM_EXT="ding@rastersoft.com tiling-assistant@ubuntu.com ubuntu-dock@ubuntu.com"
# their settings, read from your dconf (only these sections: never the mail, weather or stocks ones)
OWNER_DCONF_KEEP="blur-my-shell dash-to-dock ding floating-workspace-bar kiwi libpanel rounded-windows
  system-monitor-panel tiling-assistant user-theme vm-dropdown window-thumbnails workspace-islands"
owner_dconf() {
  dconf dump /org/gnome/shell/extensions/ 2>/dev/null | awk -v keep=" $(echo $OWNER_DCONF_KEEP) " '
    /^\[/ { top = substr($0, 2); sub(/[\]\/].*/, "", top); on = index(keep, " " top " ") > 0 }
    on'
}

isolate() {
  # started from VS Code's snap (its terminal, or a session it runs): its own schemas, GIO modules and data dirs would
  # stand in for the system's, and GNOME Shell stops at a missing key
  if [ -n "${XDG_DATA_DIRS_VSCODE_SNAP_ORIG:-}" ]; then
    export XDG_DATA_DIRS="$XDG_DATA_DIRS_VSCODE_SNAP_ORIG"
    [ -n "${XDG_CONFIG_DIRS_VSCODE_SNAP_ORIG:-}" ] && export XDG_CONFIG_DIRS="$XDG_CONFIG_DIRS_VSCODE_SNAP_ORIG"
    unset GSETTINGS_SCHEMA_DIR GIO_MODULE_DIR GTK_PATH GTK_EXE_PREFIX GTK_IM_MODULE_FILE GDK_PIXBUF_MODULE_FILE \
      GDK_PIXBUF_MODULEDIR LOCPATH GIO_LAUNCHED_DESKTOP_FILE
  fi
  mkdir -p "$RUN"/{home,config,data,cache,runtime} "$RUN/home/Desktop"
  chmod 700 "$RUN/runtime"
  export HOME="$RUN/home" XDG_CONFIG_HOME="$RUN/config" XDG_DATA_HOME="$RUN/data" XDG_CACHE_HOME="$RUN/cache"
  export XDG_RUNTIME_DIR="$RUN/runtime" XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME
  unset DISPLAY DBUS_SESSION_BUS_ADDRESS GNOME_SETUP_DISPLAY SESSION_MANAGER
  export WAYLAND_DISPLAY=stage-nested GDK_BACKEND=wayland NO_AT_BRIDGE=1 GSK_RENDERER=cairo
}

alive() { gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.freedesktop.DBus.Peer.Ping >/dev/null 2>&1; }

case "${1:-}" in
  start)
    size="${2:-1920x1080}"
    owner_settings=""
    [ "${STAGE_WITH_OWNER:-}" = 1 ] && owner_settings="$(owner_dconf)"   # read while HOME and dconf are still yours
    "$0" stop >/dev/null 2>&1 || true
    # every run starts from fresh settings and an empty home (STAGE_NESTED_KEEP=1 keeps them)
    [ "${STAGE_NESTED_KEEP:-}" = 1 ] || rm -rf "$RUN/config" "$RUN/home" "$RUN/cache"
    isolate
    # left by a shell that was stopped right after starting; it would keep every extension off
    rm -f "$XDG_RUNTIME_DIR/gnome-shell-disable-extensions"
    mkdir -p "$XDG_DATA_HOME/gnome-shell/extensions"
    # always the worktree's extension, linked: a copy left there (tools/install.sh run inside this session by
    # test/e2e-install.mjs) would be run instead, and ln -sfn onto a folder links inside it
    ours="$XDG_DATA_HOME/gnome-shell/extensions/$UUID"
    [ -L "$ours" ] || rm -rf "$ours"
    ln -sfn "$ROOT/extension" "$ours"
    # the languages, as a release carries them (extension/locale is built, not kept in git)
    rm -rf "$ROOT/extension/locale"; python3 "$ROOT/tools/i18n/po.py" compile "$ROOT/extension/locale" >/dev/null || echo "languages: not compiled (po.py)" >&2
    if [ -d "$ROOT/extension/fonts" ]; then
      mkdir -p "$XDG_DATA_HOME/fonts"
      ln -sfn "$ROOT/extension/fonts" "$XDG_DATA_HOME/fonts/stage-world"
    fi
    ln -sfn "$ROOT/test/driver" "$XDG_DATA_HOME/gnome-shell/extensions/$DRIVER"
    owner=""
    if [ "${STAGE_WITH_OWNER:-}" = 1 ]; then
      for e in $OWNER_USER_EXT; do
        rm -rf "$XDG_DATA_HOME/gnome-shell/extensions/$e"
        [ -d "$REAL_EXT/$e" ] && cp -r "$REAL_EXT/$e" "$XDG_DATA_HOME/gnome-shell/extensions/$e" && owner="$owner, '$e'"
      done
      for e in $OWNER_SYSTEM_EXT; do owner="$owner, '$e'"; done
    fi
    # a private session bus, so nothing here talks to your session
    dbus-daemon --session --fork --print-address=3 --print-pid=4 3>"$RUN/bus.addr" 4>"$RUN/bus.pid"
    DBUS_SESSION_BUS_ADDRESS="$(head -1 "$RUN/bus.addr")"; export DBUS_SESSION_BUS_ADDRESS
    {
      for v in HOME XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME XDG_RUNTIME_DIR XDG_SESSION_TYPE XDG_CURRENT_DESKTOP \
               WAYLAND_DISPLAY GDK_BACKEND NO_AT_BRIDGE GSK_RENDERER DBUS_SESSION_BUS_ADDRESS; do
        printf 'export %s=%q\n' "$v" "${!v}"
      done
      echo 'unset DISPLAY SESSION_MANAGER'
      if [ -n "${XDG_DATA_DIRS_VSCODE_SNAP_ORIG:-}" ]; then
        printf 'export XDG_DATA_DIRS=%q\n' "$XDG_DATA_DIRS"
        echo 'unset GSETTINGS_SCHEMA_DIR GIO_MODULE_DIR GTK_PATH GTK_EXE_PREFIX GTK_IM_MODULE_FILE GDK_PIXBUF_MODULE_FILE GDK_PIXBUF_MODULEDIR LOCPATH GIO_LAUNCHED_DESKTOP_FILE'
      fi
    } > "$ENVF"
    # STAGE_WITH_UBUNTU=1 also runs Ubuntu's own dock and tiling (as on a usual Ubuntu desktop), to check they get along
    extra=""
    [ "${STAGE_WITH_UBUNTU:-}" = 1 ] && extra=", 'ubuntu-dock@ubuntu.com', 'tiling-assistant@ubuntu.com'"
    # ours last, as when you turn it on (GNOME appends it): turning an extension off or on also cycles every
    # extension after it in this list
    gsettings set org.gnome.shell enabled-extensions "['$DRIVER'$extra$owner, '$UUID']"
    gsettings set org.gnome.shell disable-user-extensions false
    [ -n "$owner_settings" ] && printf '%s\n' "$owner_settings" | dconf load /org/gnome/shell/extensions/
    gsettings set org.gnome.shell welcome-dialog-last-shown-version '999'
    gsettings set org.gnome.desktop.interface enable-animations true
    # the Stage now follows GNOME's Dark Style by default: the tests keep the template's dark look unless they ask
    gsettings set org.gnome.desktop.interface color-scheme prefer-dark
    # the test's virtual pointer starts in the top-left corner and would trip it
    gsettings set org.gnome.desktop.interface enable-hot-corners false
    # the Mantiq chip here reads a fake Stage (test/fake-stage.mjs), never a real one on 8796
    glib-compile-schemas "$ROOT/extension/schemas"
    gsettings --schemadir "$ROOT/extension/schemas" set org.gnome.shell.extensions.stage-world stage-url \
      "http://127.0.0.1:${STAGE_FAKE_PORT:-18796}"
    # as on a computer where Mantiq is installed: its licence answer from a moment ago is remembered, so a suite without
    # a Stage sees "not reached", not "no Mantiq here" once the 30 s login grace is over (slow under load).
    # STAGE_NO_MANTIQ=1 (test/e2e-no-mantiq.mjs): nothing remembered, a computer that never had Mantiq.
    if [ "${STAGE_NO_MANTIQ:-}" = 1 ]; then
      gsettings --schemadir "$ROOT/extension/schemas" set org.gnome.shell.extensions.stage-world mantiq-licence-cache ''
    else
      gsettings --schemadir "$ROOT/extension/schemas" set org.gnome.shell.extensions.stage-world mantiq-licence-cache \
        "{\"licensed\":true,\"plan\":\"owner\",\"until\":null,\"contract\":1,\"at\":$(date +%s%3N)}"
    fi
    # never the real shop from a test: no Stage OS update check, and the shop is a closed port here unless a suite
    # names its own fake one (STAGE_SETTINGS below)
    gsettings --schemadir "$ROOT/extension/schemas" set org.gnome.shell.extensions.stage-world check-stage-updates false
    gsettings --schemadir "$ROOT/extension/schemas" set org.gnome.shell.extensions.stage-world mantiq-shop-url 'http://127.0.0.1:9'
    # the welcome or what's-new card (lib/welcome.js) holds the keyboard: tests see it only when they ask for it
    # (test/e2e-welcome.mjs resets this through STAGE_SETTINGS)
    gsettings --schemadir "$ROOT/extension/schemas" set org.gnome.shell.extensions.stage-world seen-version \
      "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version-name"])' "$ROOT/extension/metadata.json")"
    [ -n "${STAGE_SETTINGS:-}" ] && eval "$STAGE_SETTINGS"
    # STAGE_SHELL_MODE=ubuntu: Ubuntu's session (its Yaru theme, orange accent and own extensions), as a usual Ubuntu login
    mode=""
    [ -n "${STAGE_SHELL_MODE:-}" ] && mode="--mode=$STAGE_SHELL_MODE"
    IFS=',' read -r -a monitor_sizes <<< "$size"
    virtual_monitors=()
    for monitor_size in "${monitor_sizes[@]}"; do virtual_monitors+=(--virtual-monitor "$monitor_size"); done
    debugger=()
    [ "${STAGE_SHELL_GDB:-}" = 1 ] && debugger=(gdb --batch -ex run -ex 'call (void)gjs_dumpstack()' -ex bt --args)
    # STAGE_X11=1: XWayland on, for X11 clients (Chrome, VS Code and the like answer resizes later than Wayland apps)
    x11=--no-x11; [ "${STAGE_X11:-}" = 1 ] && x11=
    STAGE_WORLD_DEBUG=1 "${debugger[@]}" gnome-shell $mode --wayland --headless $x11 "${virtual_monitors[@]}" --wayland-display "$WAYLAND_DISPLAY" \
      --force-animations > "$RUN/shell.log" 2>&1 &
    echo $! > "$RUN/shell.pid"
    for _ in $(seq 1 60); do alive && break; sleep 0.5; done
    alive || { echo "shell did not come up; see $RUN/shell.log" >&2; tail -30 "$RUN/shell.log" >&2; exit 1; }
    echo "started: $RUN" ;;
  run)
    shift; [ -f "$ENVF" ] || { echo "not started" >&2; exit 1; }
    # shellcheck disable=SC1090
    source "$ENVF"
    # with XWayland on, X11 clients find the shell's display in its log ("Using public X11 display :N")
    d="$(sed -n 's/.*Using public X11 display \(:[0-9]*\).*/\1/p' "$RUN/shell.log" | head -1)"
    if [ -n "$d" ]; then
      export DISPLAY="$d"
      auth="$(ls -t "$XDG_RUNTIME_DIR"/.mutter-Xwaylandauth.* 2>/dev/null | head -1)"
      [ -n "$auth" ] && export XAUTHORITY="$auth"
    fi
    exec "$@" ;;
  stop)
    for p in shell bus; do
      [ -f "$RUN/$p.pid" ] || continue
      pid="$(head -1 "$RUN/$p.pid")"
      kill "$pid" 2>/dev/null || true
      # wait for it to go (its Wayland socket lock must be free before the next start)
      for _ in $(seq 1 50); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
      kill -9 "$pid" 2>/dev/null || true
      rm -f "$RUN/$p.pid"
    done ;;
  log) cat "$RUN/shell.log" ;;
  *) sed -n '2,10p' "$0"; exit 1 ;;
esac
