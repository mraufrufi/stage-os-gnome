// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Windows in Stage OS: the switcher (Alt+`), snap layouts and snap groups (Super+Z), named views. Every change to
// GNOME goes through one undo stack, so off gives GNOME's own back at once.
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Undo} from '../lib/undo.js';
import {Snap} from './snap.js';
import {installSwitcher} from './switcher.js';
import {Views} from './views.js';

export class Windows {
    constructor({settings,onArrange=null,onPick=null}) {
        this._settings = settings;
        this._onArrange = onArrange;
        this._onPick = onPick;
        this._undo = new Undo((what, e) => console.warn(`stage-world: undo "${what}" failed: ${e.message}`));
    }

    enable() {
        this.snap = new Snap({onArrange:this._onArrange});
        this._undo.push(() => {
            this.snap?.destroy();
            this.snap = null;
        }, 'snap layouts');
        installSwitcher(this._undo, () => ({
            groups: this.snap?.groups ?? [],
            onGroup: (g, focusId) => {this._onArrange?.(); return this.snap?.restoreGroup(g, focusId);},
        }), () => ({perApp: true, onPick: this._onPick}));
        this.views = new Views(this._settings,this._onArrange);
        this._undo.push(() => {
            this.views?.destroy();
            this.views = null;
        }, 'named views');
        Main.wm.addKeybinding('snap-layouts', this._settings, Meta.KeyBindingFlags.NONE, Shell.ActionMode.NORMAL,
            () => this.snap?.open());
        this._undo.push(() => Main.wm.removeKeybinding('snap-layouts'), 'the snap layouts key');
    }

    get groups() {
        return this.snap?.groups ?? [];
    }

    destroy() {
        return this._undo.run();
    }
}
