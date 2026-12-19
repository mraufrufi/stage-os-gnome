# Multiple displays

The primary display contains the complete Stage. Other logical displays contain only their local running apps and
Applications. Super returns the display under the pointer to Home on the primary, or local running apps elsewhere;
double Super opens Applications on that display. Shortcuts act on the display under the pointer, not the one last
clicked: Super, Super+← and →, three-finger swipes, snap layouts (on that display's window), the
clipboard, emoji and keys sheets, and the window switcher. Now and Ask stay on the primary. Clicking still makes a display
active; moving the pointer alone changes nothing until a shortcut is pressed. A canvas can remain open while a native application on another display accepts input.

```mermaid
flowchart TB
  Data[Shared app catalog] --> Primary[Primary: full Stage and local apps]
  Data --> Secondary[Every secondary: local apps and Applications]
  Mantiq[Mantiq, Library, Projects, Memory] --> Primary
  Primary --> Panels[Ask and Now on primary only]
  Primary <-->|Drag app or arrangement| Secondary
```

## Everyday behavior

- The primary keeps Super, Ask, date/Now, and its app strip. Each secondary has one bar at the bottom centre
  (18 Dec): the Invoxity mark first (it opens Applications, and again returns to the display's running apps), a
  hairline, then the apps open on that display. No pinned favorites, Mantiq cards, Home mark, Library, Projects, or
  Memory. Only the bar's height is kept free at the bottom, so windows on a secondary use the display's full width.
  Many apps scroll sideways inside the bar.
- Entering an app hides only other apps on that display. Solo applications keep their normal window size.
- Opening a new app from a display sends its window there. Selecting an existing app prefers its local window;
  if it only exists elsewhere, Stage focuses it on that display and leaves the source lens in place.
- Window previews and the Applications panel’s Running section show only windows on that display. Right-click
  a local preview to move that window to a chosen display. Moving a single member out of magnetic tiles detaches that member.
- Drag a preview across displays to move it. Drop onto an app or arrangement to join its magnetic tiles.
  The shared grip above a native arrangement moves all its members together. Arrangements stay within one display.
- Now uses one native notification inbox on the primary. Ask also opens on the primary, including when invoked
  while a secondary display is active. Portrait displays and mixed scaling use each display's own geometry and available space.
- Disconnecting a display moves affected windows into reach on the remaining display. Reconnecting during the
  session restores remembered display ownership and the saved open lens. Moving a recovered window yourself
  replaces its old destination. Arrangements remain together where their minimum sizes fit; an arrangement that
  cannot fit falls back to normal windows.

Mirrored physical outputs form one logical display and therefore share a lens. Display and lens memory is
session-local; it is not a saved arrangement manager. The primary display retains the existing classic-bar option;
secondary displays use only application controls. Changing the primary transfers the full Stage instead of copying it.

## Implementation

`world/displays.js` owns a `World` actor per logical display, routes focus and explicit moves, and reconciles monitor
changes by stable display identity. The public `extension.world` remains the active `World` actor; `extension.displays`
exposes the coordinator. Window ownership, isolation, pending launches, and magnetic activation are scoped by lens.
The coordinator closes shared popups before topology changes and releases every lens, signal, timer, and menu on disable.

A single-display canvas keeps the existing Shell modal behavior. With multiple displays the canvases are non-modal,
so a sibling display's native windows remain usable. Input handling still belongs to the clicked canvas and its controls.

Display identity and topology come from Mutter's
[DisplayConfig interface](https://raw.githubusercontent.com/GNOME/mutter/gnome-46/data/dbus-interfaces/org.gnome.Mutter.DisplayConfig.xml).
The implementation handles GNOME 46's physical coordinate layout and GNOME 50's logical layout. Secondary application controls
and the primary Now popup compensate when the session-wide theme scale differs from the selected display scale.
No user's display configuration is written by the extension.

## Verification

`test/e2e-displays.mjs` runs real GTK windows on two private virtual outputs. It covers local isolation and late app
identity changes, simultaneous canvases, real typing on a sibling display, Super routing, separate Library actors,
launch placement, local magnetic geometry, cross-display focus, pointer-driven cross-display attachment, moving a whole
arrangement with its grip, Now and Ask placement, the preview move menu, disconnect/reconnect, and disable cleanup.

`test/e2e-display-roles.mjs` adds three-display coverage: Stage data reads and content exist only on the primary,
secondary docks have no pinned favorites, app lists are local, changing primary transfers ownership, and unplugging
the primary keeps one Stage with all native windows reachable.

The two-display suite runs on GNOME 46 and 50 with landscape, portrait, and mixed 100%/200% scaling. Disconnect tests use
temporary configuration only, inside the private test compositor. The development VM's live display hardware and
the host desktop configuration are left intact. Existing motion, magnetic, Library, Now, app-place, takeover,
world, and composer suites provide single-display regression coverage. Pure tests cover display edges, offset
coordinates, window placement, and stable identity helpers.

Run the native coverage from a normal user shell (the harness creates its own bus, settings, home, and outputs):

```sh
node test/e2e-displays.mjs
STAGE_DISPLAYS_SIZE=1366x768,900x1200 node test/e2e-displays.mjs
STAGE_DISPLAYS_SIZE=1366x768,2560x1440 STAGE_DISPLAYS_SCALE=2 node test/e2e-displays.mjs
```

Launch recovery also covers Wayland clients that map without obtaining focus. Only windows created after the
request can satisfy a pending launch. During the handoff, restored focus to an older app behind a sibling canvas
is ignored; the chosen app receives native focus after its destination lens closes. On reconnect, dropping the old
single-display modal preserves keyboard ownership on the surviving open lens.

```mermaid
sequenceDiagram
  participant U as User
  participant D as Display coordinator
  participant L as Source lens
  participant R as Target lens
  participant W as Native window
  U->>L: Drag preview to another display
  L->>D: Release at stage coordinates
  D->>W: Move into target bounds
  alt Drop over an app
    D->>R: Attach to magnetic arrangement
  else Free drop
    D->>R: Show moved window or preview
  end
  D->>L: Refresh source previews
```
