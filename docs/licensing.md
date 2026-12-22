# Licensing

Stage OS on GNOME is made by **Invoxity Inc. (Canada)**.

| Part | Licence |
| --- | --- |
| This repository: the extension in `extension/`, its tools and tests | **GPL-2.0-or-later** (`LICENSE` holds the GPL 2 text; "or later" lets anyone use version 3). It is GNOME Shell's own licence and the usual one for GNOME extensions. |
| Fonts in `extension/fonts/` | SIL Open Font License 1.1 (IBM Plex, unchanged; their own licence files are beside them) |
| Mantiq, the assistant Stage OS can work with | Not part of this repository. Stage OS talks to it over its local API on the same computer. |

```mermaid
flowchart LR
  G[Stage OS on GNOME<br/>this repository] -->|GPL-2.0-or-later| O[Open source]
  F[IBM Plex fonts] -->|OFL-1.1| O
  M[Mantiq] -.->|local API, separate product| G
```

Every source file in `extension/` carries `SPDX-License-Identifier: GPL-2.0-or-later` and `Copyright (C) 2026 Invoxity
Inc.` in its first lines; a new file starts with the same two. `extension/lib/decide.js` is the exception: Mantiq's
shared rule file under the MIT licence, kept byte for byte.
