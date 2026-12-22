Stage OS for GNOME
@VERSION@

Stage OS makes GNOME 50 on Ubuntu 26.04 one calm desktop: a bar at the bottom, your apps as places in one
zoomable world, Now for notifications and controls. Switching it off gives GNOME back exactly as it was.
Full guide: README.md in this folder.

Install (for your user only; no admin password, nothing system-wide)
  1. unzip @ZIP@
  2. cd stage-os && ./install.sh
  3. Log out and log in again. Stage OS is the desktop.

Turn it off at once
  The Extensions app: switch "Stage OS" off. Or: gnome-extensions disable stage-world@invoxity.com

Remove
  cd stage-os && ./uninstall.sh            (your Stage OS settings stay, for a later install)
  cd stage-os && ./uninstall.sh --purge    (removes the settings too)

Update
  Remove the old copy (./uninstall.sh, settings stay), then install the new one.

Mantiq
  Stage OS works on its own. Mantiq, the assistant, adds Ask, Stage home, decisions and Memory when it is
  installed and licensed on this computer. Stage OS only talks to Mantiq on this computer (127.0.0.1).

Licence: GPL-3.0-or-later (LICENSE). Fonts: IBM Plex, SIL Open Font License (fonts/*-OFL.txt).
© Invoxity Inc.
