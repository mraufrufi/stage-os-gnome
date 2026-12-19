# Magnetic tiling

Drag windows together to tile them directly. There is no named group, creation dialog, layout picker or
manager shortcut. The free canvas and native app input remain the same.

```mermaid
flowchart LR
    A[Separate app previews] -->|drag one onto another| H[Attachment highlight]
    H -->|release at a side| P[Two apps side by side]
    H -->|release above or below| V[Two apps stacked]
    P & V -->|drag in a third app| T[Three apps retile together]
    T -->|attach more apps| G[Growing tiled arrangement]
    G -->|pull one away| A
    G -->|enter a member| N[Real windows visible together]
    N -->|focus a companion| N
    N -->|Super| G
```

## Gestures

- On Stage, drag a window preview onto or near another preview. The highlight shows the attachment edge.
  Release to join them. Left/right drops use columns; top/bottom drops use rows.
- Drag a third app onto the arrangement to retile all three. Four apps form quarters; additional apps use a
  balanced grid. Client minimum window sizes determine what fits. A failed attachment restores the previous
  frames instead of overlapping or stretching windows.
- Pull a preview clear of its companions to detach it and restore its original native size and position.
  The remaining windows retile automatically. One remaining window returns to its ordinary app place.
- Clicking a member enters the whole arrangement. Clicking or selecting another member changes focus without
  moving the lens or hiding its companions. Native dialogs remain with their owning app.
- Attaching and separating keep the lens still; the previews reflow together. Enter an app to travel into it.
- Shared divider handles resize adjacent columns/rows. They also accept arrow keys when focused.
- Dragging a visible native window by its title bar uses the same edge feedback. A tiled window can be pulled
  out by its title bar; its original size returns at the drop position. Escape cancels an in-progress canvas drag.

## Implementation and restoration

`windows/magnetic.js` owns membership, native frame snapshots, resize fitting, native move tracking and shared
handles. `lib/magnetic.js` contains geometry, magnetic hit testing, layout growth and saved-state validation.
`world/world.js` supplies canvas feedback and direct pointer drops. Windows retain one owner and one preview;
each arrangement uses a common preview scale and therefore one landing camera for every member.

The target application's ordering anchors the arrangement near its prior canvas position. App counts remain
counts of applications, rather than counts of tiled clusters. Automatic arrangements are stored in
`magnetic-tiles`, matched to currently open windows by app/title after re-enable. No apps are launched to restore
missing members. Deprecated App sets schema keys remain disabled only so a previously loaded extension can be
updated safely; production code does not read or register them.

Wayland resize requests and restores are asynchronous. Fitting briefly wakes minimized clients, waits for
queued restoration to settle and retries a requested frame before inferring client minimum dimensions.
Canceled or impossible operations restore geometry and visibility. Disabling Stage removes previews, native
move listeners and grabs, then restores original window states after GNOME's work area returns.

Fitting also verifies native positions after resizing, with a separate move request when needed. Delayed
configure events during the settling period trigger another geometry check instead of being discarded.
The canvas listens for native position/size acknowledgements, so removing a member or resizing an arrangement
updates its previews without requiring a new visit to Stage.
Shell shutdown is tracked before windows are unmanaged, preserving saved membership across Xorg development
reloads; ordinary app closes still remove the closed member.

## Verification

All 152 pure tests pass. The 16 magnetic scenarios pass on GNOME 46 and 50 at 1680×1050 and 1366×768.

Pure tests cover horizontal/vertical geometry, growing grids, gaps, minimum sizes, common landing cameras,
magnetic distance/edge selection and malformed saved data. `test/e2e-magnetic.mjs` drives real pointer drags,
native typing and dialogs in isolated GNOME sessions. It covers two, three and five apps, detaching, stacked
attachment, same-place focus, shared resizing, restoration and re-enable. Regression coverage injects a late
native move during layout settling and checks the remaining previews immediately after detaching, without
reopening the canvas; both cases failed before the geometry synchronization fix.
