# Stage OS for GNOME: user guide

Stage OS 1.2 · for Ubuntu 26.04 with GNOME 50 · © Invoxity Inc. · GPL-3.0-or-later

Stage OS turns GNOME into one calm desktop. It adds a bar at the bottom, makes your apps places in one world you can
zoom through, and gives you **Now**, one panel for notifications, controls and your calendar. It is a GNOME Shell
extension: switching it off gives GNOME back exactly as it was, at once.

```mermaid
flowchart LR
  I["./install.sh"] --> L["Log out and in"] --> S["Stage OS is the desktop"]
  S -->|"Extensions app: switch off"| G["GNOME exactly as before"]
  G -->|"switch on"| S
  S -->|"./uninstall.sh"| R["Removed (settings kept)"]
  S -->|"./uninstall.sh --purge"| P["Removed with its settings"]
```

## Install

1. Unzip `stage-os-<version>.zip`. To check the download, compare `sha256sum stage-os-<version>.zip` with the
   `.sha256` file published beside it.
2. In a terminal: `cd stage-os && ./install.sh`
3. Log out and log in again. GNOME on Wayland loads a new extension only at log-in.

The installer:
- copies Stage OS into your own extensions folder;
- copies its fonts (IBM Plex) into your own fonts folder;
- switches it on for you.

It needs no admin password, installs nothing system-wide, and changes nothing for other users.

### Or with the .deb package (for every user of the computer)

1. Check the download: compare `sha256sum stage-os_<version>_all.deb` with the `.sha256` file beside it.
2. If Stage OS was installed from the zip before, run `./uninstall.sh` in that folder first (your settings stay).
   A copy in your own extensions folder would win over the package's.
3. Install: `sudo apt install ./stage-os_<version>_all.deb` (it needs an admin password).
4. Log out and log in again. Stage OS switches on once for each user at their next log-in. After that the
   Extensions app decides: a user who switches it off keeps it off. A user who had already switched it off stays off.

```mermaid
flowchart LR
  A["sudo apt install ./stage-os_…_all.deb"] --> L["Log out and in"] --> F{"This user's first log-in<br/>with the package?"}
  F -->|"yes, and not switched off before"| On["Stage OS on"]
  F -->|"no, or switched off before"| Same["As the user left it"]
  On -->|"sudo apt remove stage-os, log out and in"| G["GNOME as it was"]
```

Remove it with `sudo apt remove stage-os`, then log out and in: GNOME comes back as it was. Your settings and
Mantiq stay. The package writes in your home only `~/.local/state/stage-os/switched-on-once`, which
it doesn't remove when uninstalled.

## Turn it off, update, remove

| What | How |
| --- | --- |
| Off at once | The Extensions app: switch **Stage OS** off. Or `gnome-extensions disable stage-world@invoxity.com` |
| On again | The same switch |
| Update | `./uninstall.sh` in the old folder (your settings stay), then install the new version |
| Remove | `./uninstall.sh`: Stage OS and its fonts go; your Stage OS settings stay for a later install |
| Remove everything | `./uninstall.sh --purge`: also removes its settings (`/org/gnome/shell/extensions/stage-world/`) |

**When a newer Stage OS is ready**, a thin blue bar rises from behind the top of the ask bar. It shows the new version and
what's new, scrolling (point at it to stop it).
- **What's new** shows the whole list.
- **Download** saves the file in your Downloads folder and checks it is whole. **Open** then hands it to your computer's
  installer; log out and back in afterwards. Stage OS never installs anything by itself.
- The **arrow** folds the bar: a thin blue line stays along the bar's top. Click the line to open the bar again.
- Stage OS asks for a newer version once a day. Switch it off in Settings › Privacy › Check for Stage OS updates.
- **Beta testing** (Settings › Privacy, off at first): get new Stage OS versions before everyone else. They may have
  bugs. Turn it off and the next update is the newest release; nothing goes back to an older version. Mantiq has its
  own Beta testing switch in Settings › Licence.

## Finding your way

- **The bar** at the bottom has:
  - the Stage mark (it opens Applications);
  - the search field (apps, files, settings and a calculator);
  - your pinned and running apps: in a strip at the left or right edge of the screen, or in the bar itself, after the
    mark, with the search field in the bar's middle (Settings › Bar and apps › Apps › Where);
  - the bell, CPU and RAM as two small rings (the number inside), privacy lights, the time over the date, and Now's button at the right end.
- **Other extensions' icons** wait behind one button with a puzzle piece and how many there are, before the bell. Click
  it: a list opens above the bar, each with its icon, its name and a pin. The icon or the name opens its own menu;
  the pin puts it in the bar itself, up to 3. Pinned ones stay at the end of the list, where their pin takes them out.
- **On a second display**, the Invoxity button opens that display's running apps; with none open there, Applications.
- **A new notification** comes up out of the bell, just above the bar, and goes back into it after a few seconds
  (the pointer on it keeps it there). Click it to open the app, or ✕ to close it. Everything stays in the bell's
  list. Urgent ones, and Mantiq's needs-you in amber, stay until you close them. With Do Not Disturb on, only those
  come.
- **Super** shows the world: your running apps, each in its own place. Press **Super twice** for Applications.
- **The calendar** (click the time): the month, today in white, a dot under days with events. Below it, the day you
  pick, with Tomorrow under today. The events are your calendars in GNOME (Online Accounts: Google, Microsoft,
  Nextcloud). Click an event, or Open Calendar, to open your calendar app.
- **Now** (the button with two sliders at the bar's right end, Super+S or Alt+V) holds:
  - Wi-Fi, Bluetooth, sound and brightness;
  - modes (Work, Meeting, Focus, Presenting, Travel, Night);
  - screenshot, GNOME Settings, **Stage OS Settings** (the Invoxity mark), lock and power.
  The battery's percentage shows on the button below 20 %, in red below 10 %. Notifications are in the bell.
- **Settings** is at the top right of the world. Choose places, the look (dark or light, accent colour, solid or
  transparent panels, backgrounds), the bar and apps, touchpad swipes, displays and add-ons. With Mantiq, its own
  settings are there too (see Mantiq below).

## Shortcuts

| Keys | What |
| --- | --- |
| Super | The world; twice: Applications |
| Super+← / Super+→ | The previous or next app, in its number order |
| Alt+V | Now |
| Super+Z | Snap layouts for the window |
| Alt+` | Switch between windows |
| Super+Shift+V | Clipboard history |
| Super+Shift+E | Emoji |
| Super+/ | All shortcuts |
| Three fingers on the touchpad | Left and right: apps; up: the world; down: back to the app (Settings › Touchpad) |

With more than one display, shortcuts act on the display under the mouse pointer.

## Mantiq

Stage OS works on its own. **Mantiq**, the assistant, adds these when it is installed and licensed on this computer:
- asking from the bar, and voice;
- Stage home with what needs you;
- decisions;
- "While you were away";
- History and Memory.

Without Mantiq, its parts are hidden and a line says "Mantiq isn't set up on this computer". Everything else works
as usual.

### Installing Mantiq from Stage OS

Mantiq comes only through Stage OS. With a Mantiq key:

1. Click **Enter Mantiq key** beside that line (or open Settings › Mantiq).
2. Paste the key and press **Check**. Stage OS asks account.invoxity.com whether the key is valid.
3. It says "Mantiq <version> is ready to install (<size> MB)". Click **Install Mantiq**.
4. A bar shows how far it is; you can close Settings meanwhile.

```mermaid
flowchart LR
  K["Your Mantiq key"] -->|Check| R["Ready to install"]
  R -->|Install Mantiq| Shop["account.invoxity.com<br/>sends Mantiq for the key"]
  Shop --> C["Stage OS checks the download<br/>(its checksum, its files)"]
  C --> I["Mantiq's installer runs as you<br/>(no admin password)"]
  I --> On["Mantiq is on: its parts<br/>and settings appear"]
```

- The key goes only to account.invoxity.com (and to Mantiq's installer, which turns it on). Stage OS never shows it,
  and holds it in memory only from Check until the install ends.
- Every Mantiq package is signed with Mantiq's release key, which is never on the shop's server; Stage OS carries the
  public key. A download that isn't signed by it, doesn't match its checksum, or has files where they don't belong is
  refused before anything runs.
- If something goes wrong, the reason shows under the bar and you can try again. No key yet? **Get Mantiq ↗**. The full list is in [without-mantiq.md](without-mantiq.md).

### Mantiq's settings and its licence key

With Mantiq, Stage OS Settings is the only Settings window. Below Stage OS's own sections, under **MANTIQ**, are
Mantiq's: AI engines, Voice, Mail and accounts, Routines, Cards, Health and Licence. A change is saved at once. If
Mantiq can't take it, its reason shows under the setting and the old value comes back. A button marked ↗ opens a
web page, such as a mail sign-in or your account.

In AI engines, **Answers through** is a row of tabs: **Subscription** (the Claude or ChatGPT plan you pay for) or
**API** (a provider and its key). The second engine also has **This computer**, a model that runs on this laptop.

Mantiq needs a licence key on each computer. Stage OS itself is free and needs none.

```mermaid
flowchart LR
  A["Mantiq installed,<br/>no key yet"] --> B["The world says<br/>Mantiq needs its licence key"]
  B -->|Enter licence key| C["Settings › Licence"]
  C -->|paste the key, Enter| D{"Mantiq checks it"}
  D -->|valid| E["Mantiq is on at once:<br/>all its sections show"]
  D -->|not valid| F["Mantiq's reason<br/>under the field"]
```

1. Click **Enter licence key** beside the line in the world, or open Settings › Licence.
2. Paste the key from your account at account.invoxity.com and press Enter.
3. Mantiq turns on at once. The key is never shown again; Settings only says whether one is saved.

Settings › Licence also has **Check now**, **Remove the key from this computer** (your licence stays in your account)
and **Manage your licence ↗**.

## Privacy

- Stage OS sends nothing off this computer, except in two cases you choose:
  - when you enter a Mantiq key to install Mantiq: the key goes to account.invoxity.com, over https, and Mantiq
    comes back from there;
  - when you turn on **Settings › Privacy › Send error reports** (off until you do): when Stage OS fails, it sends
    the kind of error (for example `TypeError`) and where in Stage OS's own code it happened, to Invoxity's error
    service (controxity.invoxity.com), at most once a minute. Never the error's words, your files, messages, window
    titles or names. Also, once for each new version, "this copy runs version X" with a random number made for this
    copy (kept in `~/.local/share/controxity/`), so Invoxity can count how many copies run each version.

```mermaid
flowchart LR
  E["An error in Stage OS"] --> Q{"Send error reports on?"}
  Q -->|off, as shipped| L["Only the log on this computer"]
  Q -->|on| R["The kind of error and the place in<br/>Stage OS's code, e.g. world/world.js:120"]
  R --> C["controxity.invoxity.com"]
```

- It talks to Mantiq only at `127.0.0.1` (this computer).
- Clipboard history stays in memory. It never keeps what a password manager marks as secret.
- The web row in search sends nothing until you choose it.

## If something goes wrong

- Switch Stage OS off in the Extensions app: GNOME is back at once.
- If GNOME Shell stops an extension that fails, the worst case is plain GNOME.
- What Stage OS logged: `journalctl --user -b | grep stage-world`
- Step by step, with what each message means: [troubleshooting.md](troubleshooting.md)

## Licence

Stage OS for GNOME is free software under the GNU General Public License, version 3 or (at your option) any later
version (`LICENSE`). Versions before 1.2.29 were under version 2 or later. The IBM Plex fonts keep their SIL Open Font License (`fonts/*-OFL.txt`).
