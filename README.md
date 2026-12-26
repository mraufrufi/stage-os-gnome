# Stage OS for GNOME

A calm desktop for Ubuntu, built as a GNOME Shell extension. When it is on, it *is* the desktop: your apps become
places in one world you can zoom through, one bar at the bottom holds search, your apps and the status, and **Now**
gathers notifications, controls and your calendar in one panel. Switch it off and GNOME is back exactly as it was, at
once.

![A notification comes up out of the bell, above the bar](docs/shots/banner.png)

Made by [Invoxity Inc.](https://invoxity.com) · open source under GPL-3.0-or-later · current release **1.2.30**

## What it does

- **One world.** Every running app has its own place on a zoomable canvas; Super shows them all, a click flies to one.
  Windows tile magnetically when you drag them together.
- **One bar.** Search apps, files and settings (with a calculator), your pinned and running apps, CPU and RAM, privacy
  lights, the bell and the clock. Right-click an app to pin, unpin or close it; point at one with several windows to
  see them all and pick one. A removable drive shows as one icon, with a panel to open or eject it.
- **Now.** Wi-Fi, Bluetooth, sound and brightness, modes (Work, Meeting, Focus, Presenting, Travel, Night) and a Day,
  Week and Month calendar, in one panel.
- **Notifications.** A list of their own from the bell, grouped by app. A new one comes up out of the bell just above
  the bar and goes back into it after a few seconds.
- **Settings in one window.** Places, the look (dark or light, accent colours, solid or transparent panels,
  backgrounds), the bar and apps, touchpad swipes, displays, add-ons and privacy.
- **Tools.** Clipboard history, an emoji picker, a keyboard shortcuts sheet, snap layouts and named views.
- **Several displays.** The primary display has the whole Stage; the others show their own running apps.
- **Your language.** 95 languages, following GNOME's language setting; right-to-left languages turn the layout
  around ([docs/languages.md](docs/languages.md)). A short welcome on the first run, and what's new after each update.
- **Mantiq, if you have it.** Stage OS can show [Mantiq](https://account.invoxity.com/app/mantiq), Invoxity's
  assistant, in the world: what needs you, what is in motion, an ask bar and its settings. Without Mantiq every Mantiq
  part stays hidden and the rest works on its own ([docs/without-mantiq.md](docs/without-mantiq.md)).

| | |
| --- | --- |
| ![Running apps, each in its own place](docs/shots/running-apps.png) | ![Settings](docs/shots/settings.png) |
| ![Notifications from the bell](docs/shots/notifications-light.png) | ![Mantiq's memory in the world](docs/shots/library.png) |

## Install

Needs **Ubuntu 26.04** with **GNOME Shell 50** on Wayland.

```mermaid
flowchart LR
  D[Download the .deb] --> I["sudo apt install ./stage-os_*.deb"] --> L[Log out and in] --> S[Stage OS is the desktop]
  S -->|Extensions app: switch off| G[GNOME exactly as before]
  G -->|switch on| S
```

1. Download the package: [stage-os.deb](https://account.invoxity.com/download/stage-os.deb)
   (or the [zip](https://account.invoxity.com/download/stage-os), which installs for your user only with `./install.sh`).
2. Install it: `sudo apt install ./stage-os_*_all.deb`
3. Log out and back in.

To switch it off, use the Extensions app (or `gnome-extensions disable stage-world@invoxity.com`). To remove it:
`sudo apt remove stage-os`. The [user guide](docs/user-guide.md) has the rest, and
[troubleshooting](docs/troubleshooting.md) helps when something looks wrong.

## Privacy

Stage OS works on your computer. When it fails it can send the kind of error and where in Stage OS's own code it
happened, and once per version which version runs here (no files, messages or names); you can switch error reports
off in Settings › Privacy. Details are in the [user guide](docs/user-guide.md#privacy).

## Build and test from source

The extension is plain GJS in `extension/` (UUID `stage-world@invoxity.com`); no build step is needed to run it.

```bash
npm test                       # unit tests (Node 20 or newer), no GNOME needed
node test/e2e-settings.mjs     # an end-to-end test: it starts a private headless GNOME Shell with the extension
                               # (tools/nested.sh), separate from your desktop; every test/e2e-*.mjs runs the same way
tools/install.sh --real-desktop   # copy it into your own extensions folder and switch it on (no admin password)
tools/release.sh               # the release zip and checksum in output/release; tools/deb.sh makes the .deb
```

The end-to-end tests start their own headless GNOME Shell with its own home folder, settings and session bus, and a
fake Mantiq, so they never read or change your desktop. More on how parts work: [app places](docs/app-places.md),
[magnetic tiling](docs/magnetic-tiling.md), [motion](docs/motion.md), [multiple displays](docs/multi-display.md).

```mermaid
flowchart TB
  E[extension.js] --> T[takeover/: the bar, GNOME's panel and dock]
  E --> W[world/: the zoomable world, Settings, History]
  E --> N[now/: Now, notifications, the banner]
  E --> X[windows/, tools/, focus/: tiling, switcher, clipboard, modes]
  E --> M[stage/: Mantiq's local API, when Mantiq is here]
  L[lib/: logic without GNOME, unit-tested] --- T & W & N & X & M
```

## Support

Email [support@invoxity.com](mailto:support@invoxity.com) or open an issue here.

## Licence

GPL-3.0-or-later ([LICENSE](LICENSE)), © Invoxity Inc. Versions before 1.2.29 were under
GPL-2.0-or-later. The bundled IBM Plex fonts are under the SIL Open Font License
1.1. Each source file in `extension/` starts with its notice (`SPDX-License-Identifier: GPL-3.0-or-later` and
`Copyright (C) 2026 Invoxity Inc.`). `extension/lib/decide.js` is Mantiq's shared rule file under the MIT licence, kept
unchanged. See [docs/licensing.md](docs/licensing.md).
