# Stage OS: when something goes wrong

What to do when Stage OS doesn't start, looks wrong, or you want plain GNOME back. Start at the top: the first step
fixes most things and never loses anything.

```mermaid
flowchart TD
  P["Something is wrong"] --> Q{"Can you use the desktop?"}
  Q -->|yes| Off["Switch Stage OS off in the Extensions app<br/>GNOME is back at once"]
  Q -->|no, it is stuck or blank| T["Text console: Ctrl+Alt+F3<br/>switch all extensions off"]
  Off --> R{"Gone after switching on again,<br/>or after logging out and in?"}
  T --> L["Log in again: plain GNOME"]
  R -->|yes| Done["Done"]
  R -->|no| Logs["Collect what Stage OS logged<br/>and send it with a short note"]
  L --> Logs
```

## 1. Get plain GNOME back

Stage OS only adds to GNOME. Switching it off gives you GNOME exactly as it was, at once, with your windows still open.

| Situation | What to do |
| --- | --- |
| The desktop works | Open the **Extensions** app and switch **Stage OS** off. Or, in a terminal: `gnome-extensions disable stage-world@invoxity.com` |
| The desktop is stuck or blank | Press **Ctrl+Alt+F3**, log in with your user name and password, and run `gsettings set org.gnome.shell disable-user-extensions true`. Press **Ctrl+Alt+F2** (or F1) to go back, and log out and in if needed. This switches every extension off, not only Stage OS |
| Back to normal after that | `gsettings set org.gnome.shell disable-user-extensions false`, then switch Stage OS off on its own in the Extensions app until it is fixed |
| Remove it | In the folder you installed from: `./uninstall.sh`. Your Stage OS settings stay for a later install |
| Remove it and its settings | `./uninstall.sh --purge` |

If GNOME Shell itself stops an extension that fails, you get plain GNOME. Stage OS never leaves you without a desktop.

## 2. Stage OS doesn't appear after installing

- **Log out and in once.** GNOME on Wayland loads a new extension only at log-in.
- **Check that it is on:** `gnome-extensions info stage-world@invoxity.com`. "State: ACTIVE" means it runs. "ERROR"
  means GNOME refused to load it: see section 6.
- **Check your GNOME version:** `gnome-shell --version`. Stage OS needs GNOME Shell 50.
- **Wayland or X11:** Stage OS is made for GNOME on Wayland, the default on Ubuntu 26.04.

## 3. Mantiq messages

Stage OS works on its own. Mantiq, the assistant, adds its parts when it is installed on this computer. The line in
the world tells you which case you are in:

| The line says | What it means | What to do |
| --- | --- | --- |
| "Mantiq isn't set up on this computer" | Mantiq has never answered here | Nothing, if you don't use Mantiq. With a key: **Enter Mantiq key**, paste it, **Check**, then **Install Mantiq**. Without one: Settings › Mantiq › **Get Mantiq ↗** |
| Installing Mantiq stops with a reason | The shop refused the key, the download was not as expected, or Mantiq's installer stopped | Read the line under the bar: it says which. Check the key in your account, then try again. Nothing half-installed is left by Stage OS |
| "Mantiq's Stage is not reached · tried again by itself" | Mantiq is set up but doesn't answer right now (for example, just after log-in) | Wait half a minute: Stage OS tries again by itself. If it stays, start Mantiq again |
| "Mantiq needs its licence key" | Mantiq is installed but has no licence key on this computer | **Enter licence key**, paste the key from your account and press Enter. Mantiq's reason shows if it is refused |
| "Mantiq is newer than this Stage OS · update needed" | Mantiq expects a newer Stage OS | Install the newest Stage OS |

Stage OS talks to Mantiq only at `127.0.0.1` (this computer). It never sends anything off the computer. Which parts
work without Mantiq: [without-mantiq.md](without-mantiq.md).

## 4. Displays and shortcuts

- With more than one display, shortcuts act on the **display under the mouse pointer**. Move the pointer to the
  display you want first.
- A shortcut does nothing: another app or extension may use the same keys. **Super+/** lists Stage OS's shortcuts;
  GNOME Settings › Keyboard › Shortcuts shows the others.
- Something sits in the wrong place after you plug in or unplug a display: switch Stage OS off and on again in the
  Extensions app.

## 5. Another extension looks wrong with Stage OS on

Stage OS takes over GNOME's bar, quick settings and overview while it is on. Extensions that change the same parts
(docks, panel stylers, blur) can disagree with it.

1. Switch the other extension off and see if the problem goes.
2. If it does, keep the one you prefer, or tell us which extension it was (section 6).

Your other extensions and their settings are never changed by Stage OS.

## 6. Collect what Stage OS logged

Stage OS writes only short warnings, each starting with `stage-world`. To save them for a report:

```bash
journalctl --user -b | grep -iE "stage-world|JS ERROR" > stage-os-log.txt
gnome-extensions info stage-world@invoxity.com >> stage-os-log.txt
gnome-shell --version >> stage-os-log.txt
```

- `-b` means since this start of the computer. If it went wrong before a restart, use `-b -1` instead.
- Read the file before you send it: it may contain window titles or file names from your session.
- Add one line on what you did and what you saw. A screenshot helps.

## 7. Updating

1. In the old folder: `./uninstall.sh` (your settings stay).
2. Unzip the new version and check it: compare `sha256sum stage-os-<version>.zip` with the published `.sha256` file.
3. `cd stage-os && ./install.sh`, then log out and in.

The bottom of Stage OS's Settings list shows the version and build you are running.
