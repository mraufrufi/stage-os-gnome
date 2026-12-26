// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// From a full-screen app, the world comes back with Super (GNOME's overlay key, as always) and with the top-left
// screen corner: GNOME's own hot corner does nothing over a full-screen window, so this one is there only then
// (setting fullscreen-corner).
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {guard} from '../lib/guard.js';
import {_} from '../lib/i18n.js';

export class FullscreenCorner {
    constructor(settings, onCorner) {
        this._settings = settings;
        this._onCorner = onCorner;
        this._actors=new Map();
    }

    enable() {
        const sync = () => this.sync();
        global.display.connectObject('in-fullscreen-changed', guard('apps/corner', sync), this);
        Main.layoutManager.connectObject('monitors-changed', guard('apps/corner', sync), this);
        this._settings.connectObject('changed::fullscreen-corner', guard('apps/corner', sync), this);
        this.sync();
    }

    get active() {
        return this._actors.size>0;
    }
    get actor(){return this._actors.get(Main.layoutManager.primaryIndex)??this._actors.values().next().value??null;}

    sync() {
        const wanted=new Set();
        for(const m of Main.layoutManager.monitors) {
        const want = this._settings.get_boolean('fullscreen-corner') && m.inFullscreen;
        if(!want)continue;wanted.add(m.index);
        let actor=this._actors.get(m.index);
        if (!actor) {
            actor = new St.Widget({name: 'stage-fullscreen-corner', reactive: true, width: 2, height: 2,
                x: m.x, y: m.y, accessible_name: _('Stage: the world')});
            actor.connect('enter-event', guard('apps/corner', () => {
                this._onCorner(m.index);
            }));
            Main.layoutManager.addTopChrome(actor, {trackFullscreen: false, affectsStruts: false});
            this._actors.set(m.index,actor);
        } else if (want) {
            actor.set_position(m.x, m.y);
        }
        }
        for(const index of this._actors.keys())if(!wanted.has(index))this._drop(index);
    }

    _drop(index) {
        const actor=this._actors.get(index);Main.layoutManager.removeChrome(actor);actor.destroy();this._actors.delete(index);
    }

    destroy() {
        global.display.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        this._settings.disconnectObject(this);
        for(const index of this._actors.keys())this._drop(index);
    }
}
