// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Three-finger swipes do Stage OS's actions (Settings › Touchpad). GNOME's own two three-finger trackers (workspaces
// left and right, the overview up and down) are quieted while this is on, by allowing them no mode; off, and when
// Stage OS goes off, they get their modes back exactly. The swipe is read on the stage, before any app sees it.
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SwipeReader} from '../lib/gestures.js';
import {guard} from '../lib/guard.js';

export class Swipes {
    // actions: {'previous-app'(), 'next-app'(), stage(), back(), applications(), now(), notifications()}
    // atPointer(): the swipe acts on the display under the pointer, not the one
    // clicked last; it is called as the fingers land, before the action runs.
    constructor({settings, actions, atPointer = null}) {
        this._settings = settings;
        this._actions = actions;
        this._atPointer = atPointer;
        this._reader = new SwipeReader();
        this._quieted = [];
        settings.connectObject('changed::swipes', guard('windows/gestures', () => this._sync()), this);
        this._sync();
    }

    // GNOME's touchpad gestures: the workspace one and the overview one
    _gnomeGestures() {
        return [Main.wm?._workspaceAnimation?._swipeTracker?._touchpadGesture,
            Main.overview?._swipeTracker?._touchpadGesture].filter(g => g && '_allowedModes' in g);
    }

    _sync() {
        const on = this._settings.get_boolean('swipes');
        if (on && !this._eventId) {
            for (const g of this._gnomeGestures()) {
                this._quieted.push([g, g._allowedModes]);
                g._allowedModes = 0;
            }
            this._eventId = global.stage.connect('captured-event', guard('windows/gestures', (_a, e) => this.onEvent(e)));
        } else if (!on && this._eventId) {
            this._off();
        }
    }

    _off() {
        if (this._eventId) global.stage.disconnect(this._eventId);
        this._eventId = 0;
        for (const [g, modes] of this._quieted.splice(0)) g._allowedModes = modes;
        this._reader.reset();
    }

    // one touchpad event (tests pass a plain object with the same methods)
    onEvent(e) {
        if (e.type() !== Clutter.EventType.TOUCHPAD_SWIPE) return Clutter.EVENT_PROPAGATE;
        if (e.get_touchpad_gesture_finger_count() !== 3) return Clutter.EVENT_PROPAGATE;
        // on the desktop and in the world (it runs in the overview's mode); never on the lock screen or in dialogs
        if (Main.sessionMode.isLocked || !(Main.actionMode & (Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW)))
            return Clutter.EVENT_PROPAGATE;
        const phase = e.get_gesture_phase(), P = Clutter.TouchpadGesturePhase;
        if (phase === P.BEGIN) this._reader.begin();
        const [dx, dy] = e.get_gesture_motion_delta_unaccelerated();
        this._reader.update(dx, dy);
        if (phase === P.END || phase === P.CANCEL) {
            const key = this._reader.end(phase === P.CANCEL);
            if (key) this.run(key);
        }
        return Clutter.EVENT_STOP;
    }

    run(key) {
        const action = this._settings.get_string(key);
        this.last = {key, action};
        try {
            this._atPointer?.();
            this._actions[action]?.();
        } catch (err) {
            console.warn(`stage-world: swipe ${key} (${action}): ${err.message}`);
        }
    }

    destroy() {
        this._off();
        this._settings.disconnectObject(this);
    }
}
