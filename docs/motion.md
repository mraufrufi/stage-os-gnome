# Motion polish

Stage uses one motion rhythm across the canvas and its controls. Distance determines lens travel time;
direct manipulation follows the pointer immediately. GNOME's own popup menus retain their native behavior.

| Interaction | Timing | Behavior |
|---|---:|---|
| Button and attachment feedback | 100 ms | Short color/edge feedback; no moving hit targets |
| Library filters, view changes and Now detail navigation | 140 ms | Small translation and fade |
| Ask panel opening | 180 ms | Gentle reveal and 97% to 100% scale, keeping text readable |
| Ask panel closing | 120 ms | Release the modal immediately, then finish the exit |
| Canvas reflow | 240 ms | Preview, frame and caption resize together |
| Wheel and keyboard zoom | 140 ms | Preserve the pointer anchor and accumulate repeated input |
| Lens travel | 220–500 ms | Short trips are quicker; smooth start and landing; unchanged targets finish immediately |

```mermaid
stateDiagram-v2
    Still --> Reflow: arrangement changes
    Reflow --> Travel: finish reflow, then move lens
    Travel --> Travel: retarget from current camera
    Travel --> Reflow: queued geometry changes after landing
    Travel --> Native: align preview, then expose real app
    Travel --> Still: reduced motion finishes destination
    Native --> Still: Super returns to Stage
```

Magnetic drops keep the current lens position. Entering a member explicitly travels into the arrangement.
The Applications chip and Super mark land at the same Library scale, keeping text crisp and hiding the canvas heading.
Attachment hit testing follows the previews' displayed bounds during reflow. Native configure requests are
collected while fitting; the canvas paints the committed layout instead of each intermediate client frame.

`lib/motion.js` owns timing and the distance policy. `motion.js` supplies interruptible actor movement and
content reveals. Immediate geometry changes cancel earlier easing rather than allowing it to pull an actor
back on the next frame. The compass avoids repeated label measurement when camera frames leave its chips unchanged.

The camera remains opaque during app handoff. Final native positions are aligned before input returns, so
old windows do not fade or minimize through the lens. Interrupted camera promises resolve; reduced motion
also completes an in-progress handoff. Closing, locking and disabling release grabs and cancel owned motion.
Native activation follows modal release, so restoring the previous modal focus cannot steal a minimized app's focus.

Verification includes pure timing/easing tests and `test/e2e-motion.mjs` on real GNOME 46 and 50 sessions.
It covers retargeting, repeated zoom, reflow interruption, preview scaling, rapid Ask reopen, reduced motion
during handoff and disable during exit. Existing Library, Now, magnetic tiling, app-place and composer checks
exercise the same native actions. Private tests wait for Shell startup and virtual input delivery rather
than racing the login animation.
