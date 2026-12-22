// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// A picker in the Stage glass: a search field, and a list or a grid under it. Typing narrows it; the arrows move
// the choice, Enter or a click picks, Esc or a click outside closes. Clipboard history, emoji and the keys sheet
// are pickers.
import {VERTICAL} from '../compat.js';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ensureActorVisibleInScrollView} from 'resource:///org/gnome/shell/misc/animationUtils.js';
import {monitorAt} from '../lib/displays.js';
import {guard} from '../lib/guard.js';

// the display under the pointer: a shortcut's sheet opens there
function pointerMonitor() {
    const [x, y] = global.get_pointer();
    return monitorAt(Main.layoutManager.monitors, x, y) ?? Main.layoutManager.primaryMonitor;
}

export const Picker = GObject.registerClass(
class StagePicker extends St.Widget {
    // fill(q): [{actor, pick?}] the items for the words (actor may be a header: no pick); cols: a grid's columns;
    // describe(item): a line under the list about the chosen one (an emoji's name)
    _init({name, title, hint, placeholder, fill, cols = 1, width = 560, onKey = null, describe = null}) {
        super._init({reactive: true, name, layout_manager: new Clutter.BinLayout()});
        const m = pointerMonitor();
        this.set_position(m.x, m.y);
        this.set_size(m.width, m.height);
        this._fill = fill;
        this._cols = cols;
        this._onKeyExtra = onKey;
        this._describe = describe;
        this.items = [];
        this.sel = -1;
        this.onClose = null;

        this.box = new St.BoxLayout({style_class: 'stage-sheet stage-picker', ...VERTICAL,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER, reactive: true, width});
        this.add_child(this.box);
        this.box.add_child(new St.Label({style_class: 'stage-sheet-title', text: title}));
        this.entry = new St.Entry({style_class: 'stage-picker-entry', hint_text: placeholder, can_focus: true,
            x_expand: true});
        this.box.add_child(this.entry);
        this.list = new St.BoxLayout({style_class: 'stage-picker-list', ...VERTICAL,
            x_expand: true});
        this.scroll = new St.ScrollView({style_class: 'stage-picker-scroll vfade', child: this.list,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true});
        this.box.add_child(this.scroll);
        this.empty = new St.Label({style_class: 'stage-sheet-text', visible: false});
        this.box.add_child(this.empty);
        this.status = new St.Label({style_class: 'stage-picker-status', visible: !!describe});
        this.box.add_child(this.status);
        if (hint) this.box.add_child(new St.Label({style_class: 'stage-sheet-hint', text: hint}));

        this.entry.clutter_text.connect('text-changed', guard('tools/picker', () => this.refresh()));
        this.entry.clutter_text.connect('key-press-event', guard('tools/picker', (a, e) => this._onKey(e)));
        this.connect('button-press-event', guard('tools/picker', (a, e) => {
            if (global.stage.get_event_actor(e) !== this) return Clutter.EVENT_PROPAGATE;
            this.close();
            return Clutter.EVENT_STOP;
        }));
        Main.layoutManager.addTopChrome(this);
        this._grab = Main.pushModal(this, {actionMode: Shell.ActionMode.POPUP});
        this.refresh();
        this.entry.grab_key_focus();
    }

    get text() {
        return this.entry.text;
    }

    set text(t) {
        this.entry.text = t;
    }

    // what the words find now
    refresh(keep = false) {
        const was = this.sel;
        this.list.destroy_all_children();
        const got = this._fill(this.entry.text);
        this.items = got.filter(x => x.pick);
        if (this._cols > 1) {
            let row = null;
            got.forEach(x => {
                if (!x.pick) {
                    this.list.add_child(x.actor);
                    row = null;
                    return;
                }
                if (!row || row.get_n_children() >= this._cols) {
                    row = new St.BoxLayout({style_class: 'stage-picker-grid-row'});
                    this.list.add_child(row);
                }
                row.add_child(x.actor);
            });
        } else {
            got.forEach(x => this.list.add_child(x.actor));
        }
        this.items.forEach((x, i) => x.actor.connect('clicked', guard('tools/picker', () => this.pick(i))));
        this.empty.visible = !this.items.length && !got.length;
        this.sel = !this.items.length ? -1 : keep ? Math.min(Math.max(0, was), this.items.length - 1) : 0;
        this._show();
    }

    setEmpty(text) {
        this.empty.text = text;
    }

    _show() {
        this.items.forEach((x, i) => {
            if (i === this.sel) x.actor.add_style_pseudo_class('selected');
            else x.actor.remove_style_pseudo_class('selected');
        });
        if (this._describe) this.status.text = this._describe(this.selected) ?? '';
        const cur = this.items[this.sel]?.actor;
        if (cur) ensureActorVisibleInScrollView(this.scroll, cur);
    }

    move(d) {
        if (!this.items.length) return;
        const n = this.items.length;
        this.sel = this.sel < 0 ? 0 : Math.min(n - 1, Math.max(0, this.sel + d));
        this._show();
    }

    pick(i = this.sel) {
        const x = this.items[i];
        if (!x) return;
        this.sel = i;
        x.pick();
    }

    get selected() {
        return this.items[this.sel] ?? null;
    }

    _onKey(e) {
        const sym = e.get_key_symbol();
        if (this._onKeyExtra?.(e, this) === Clutter.EVENT_STOP) return Clutter.EVENT_STOP;
        const grid = this._cols > 1;
        switch (sym) {
        case Clutter.KEY_Escape:
            this.close();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Return: case Clutter.KEY_KP_Enter:
            this.pick();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Down:
            this.move(grid ? this._cols : 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Up:
            this.move(grid ? -this._cols : -1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Tab:
            this.move(1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_ISO_Left_Tab:
            this.move(-1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Right:
            if (grid) {
                this.move(1);
                return Clutter.EVENT_STOP;
            }
            break;
        case Clutter.KEY_Left:
            if (grid) {
                this.move(-1);
                return Clutter.EVENT_STOP;
            }
            break;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    close() {
        if (this._closed) return;
        this._closed = true;
        if (this._grab) Main.popModal(this._grab);
        this._grab = null;
        const cb = this.onClose;
        this.onClose = null;
        this.destroy();
        cb?.();
    }
});
