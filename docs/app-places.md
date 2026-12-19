# Focused application places

Every running app owns a separate canvas place. Choosing a window enters that application's real,
interactive presentation at its existing size and position. Stage does not automatically maximize or resize it.

```mermaid
stateDiagram-v2
    [*] --> Stage
    Stage --> RunningApps: Running apps chip
    RunningApps --> Application: choose a window
    Stage --> Application: launch app
    Application --> Application: switch app or open a dialog
    Application --> Stage: Super or close/minimize its last visible window
    Stage --> Applications: double Super
    Applications --> Application: choose app
    Application --> Arrangement: snap or restore a view
    Arrangement --> Stage: Super
    Stage --> GNOME: disable
    Application --> GNOME: disable
    Arrangement --> GNOME: disable
```

## Behavior

The **Running apps** chip flies the lens to the combined running-app region, with a count of applications.
It stays available inside that region and updates when windows change. Application places are packed in
rows of up to three, using actual region widths and a small gap. This removes the large empty columns around
narrow apps and places the group nearer Stage home. The lens frames the whole group without changing home's
own camera or the installed Applications catalog.

Application regions have no heading above their previews. The window icon and title below each preview identify
it. Regions use 12 units of padding and 32 units between columns and rows, without reserving a heading band.

An app's windows share one place. Titles, working directories and attention do not move windows between app
places. An attention link appears in Needs you and leads back to the app. Old windows become dots in the same
place. Application places have no knowledge graph edges.

A selected window keeps its normal size and position. Other applications are temporarily minimized;
windows of the selected app stay together. Transient dialogs resolve to their owning app and retain their own
natural dimensions. Existing fullscreen windows stay fullscreen. The ask bar and its existing app icons remain
available outside native fullscreen, with no additional taskbar or workspace navigation.

Switching to another running app travels through the canvas. The lens starts with the current preview aligned
to its native window, lifts out and pans to the destination, then settles onto that window's existing frame.
The destination receives input after the flight. The app strip, Library and native focus changes use this path;
same-app dialogs stay with their owner. Super cancels a flight and returns home; another app choice retargets it.

During travel, the fully opaque canvas covers the native desktop while its live previews remain visible.
Stage's automatic minimize/restore operations skip GNOME's window effects. Once the lens reaches the selected
frame, the canvas hands over to that native window in one frame, without fading through the old desktop stack.
The old application's native windows are already minimized before this handover. Stage leaves GNOME's window
group visibility alone, preserving new-window previews, app input and restoration on disable.

Super restores live previews and returns home; double Super opens the Applications Library. App icons,
Applications, composer results and the Stage viewer use the same presentation path. A launch temporarily hides
the old window stack while waiting for its new or reused native window; Super cancels the wait, and a failed
launch returns to Stage after 12 seconds.

Explicit snapping and saved views restore hidden windows before applying their requested layout. Automatic focus following leaves that arrangement alone. Returning to Stage or explicitly selecting an
app resumes focused app places.

## State and restoration

`lib/appplaces.js` groups native descriptors by application identity. `Places` supplies real windows to these
groups, and `lib/lens.js` positions their independent regions below home. Stage knowledge/project hubs keep their
existing model. Previous project assignments remain stored but do not override application identity.

`windows/application-places.js` follows native focus, launches and window lifetime. It records which windows it
minimized and restores only those automatic changes. A previously minimized sibling stays minimized;
explicitly choosing it opens it. Window geometry, manual resizing and user-selected maximization are retained.
GNOME can clamp positions to its visible work area when its top panel returns. No application is closed,
reparented or moved into an artificial workspace.

The controller disconnects its signals and timers on disable. Restoration happens after GNOME's own panel and
work area return. All of this is local shell state; no new Stage API writes or automated typing in user apps are
introduced.

## Verification

The heading-free layout and lens switching pass **17 application-place checks**, **26 canvas checks**,
**14 composer checks** and **23 takeover checks** on both GNOME 46 and 50. The Library integration also passes
18 checks on each version. The pure suite passes all 146 tests. App-flight checks sample the camera path,
verify deferred native focus, and exercise Super cancellation and changing destinations during a flight.

`test/unit/appplaces.test.mjs` covers grouping, stable ordering, ageing and independent region layout.
`test/e2e-app-places.mjs` uses real GTK windows, virtual pointer/keyboard input and a private output file to check
separate apps, same-app siblings, focus and size, real typing, modal dialog ownership, launch and app icon paths,
camera samples during dock and native switching, flight cancellation, Super, user minimization, disable
restoration and explicit snap layouts. All test apps and clipboard interaction
run only in isolated sessions. The visible Ubuntu VM is used for the final desktop check.


The compact Running apps region passed **53 native checks on each GNOME version**: 13 application-place
checks, 14 v4 checks and 26 canvas checks. These cover the chip flight, persistent framing after updates, normal
geometry, manual resizing, typing, dialogs, launches, Super and cleanup. Pure checks passed 139 cases on the
host and 138 in the guest, with one host-source comparison skipped there. The earlier normal-size update also
passed 15 window/snap/view checks on each version.

The previous broad baseline at `4d6cce7` passed the following checks before automatic maximization was removed:

| Environment | Pure checks | Native integration checks |
| --- | --- | --- |
| GNOME 50.1 / Node 24 | 138 passed | 207 passed across 16 suites |
| Ubuntu 24.04.4 / GNOME 46.0 / Node 18 | 137 passed, one skipped | 207 passed across 16 suites |

The guest skip compares against Mantiq's host-only source, which is absent from the VM. That baseline included 11 dedicated
application-place checks on both versions, including dark/light chip colours. The broader matrix covers
v4, Applications, takeover and disable restoration, the window switcher, snapping and saved views, composer,
look, Now, Mantiq, focus, clipboard/emoji tools, modes, voice/asking, the real WebKit viewer and installation.
Applications was exercised at 1920×1080 on GNOME 50 and 1366×768 on GNOME 46.

Maximized windows are now eligible for snap assist: Mutter's `allows_resize()` reports false until they are
unmaximized. Compass chips use explicit themed labels so dynamically added app names remain readable.
Older fixtures now navigate to the app's own canvas region before clicking its preview, and wait for the full
camera transition when selecting an app icon after returning home. Clipboard fixture launches leave the canvas
before starting their private native interaction. The disable fingerprint waits for GNOME's workspace transition
to settle before capturing its baseline; restoration and timing assertions remain in place.

![Compact Running apps region and its chip](shots/running-apps.png)

These screenshots come from private GTK test apps in the Ubuntu VM. Its Stage connection is offline; no real
Stage data or user typing was used.

![Separate application destinations from Stage home](shots/app-places-canvas.png)

![Application keeps its chosen window size](shots/app-place-focused.png)
