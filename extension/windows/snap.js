// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Snap layouts, snap assist and snap groups. Super+Z on a window opens the layouts (halves, thirds, quarters...);
// pick a zone and the window goes there; then snap assist asks which window takes each other zone (Esc leaves it
// empty). Two or more windows arranged this way are a snap group, which the switcher brings back in one step.
// Moving and sizing windows is all it does: through Mutter, like dragging them by hand.
import {showOsd, VERTICAL} from '../compat.js';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {LAYOUTS, addGroup, leaveGroup, nextEmpty, zoneLabel, zoneRect} from '../lib/windows.js';
import {monitorAt} from '../lib/displays.js';
import {guard} from '../lib/guard.js';
import {_, fmt} from '../lib/i18n.js';

// the display under the pointer: a shortcut's sheet opens there
function pointerMonitor() {
    const [x, y] = global.get_pointer();
    return monitorAt(Main.layoutManager.monitors, x, y) ?? Main.layoutManager.primaryMonitor;
}

const SETTLE_MS = 600;    // after a placement, how long windows have to reach their zones (Wayland sizes later)
const MOVED_PX = 40;      // a window this far from where it was snapped has left its group

// A sheet in the Stage glass over everything: the arrows step through its buttons, Enter or a click picks one,
// Esc or a click outside closes it.
const Sheet = GObject.registerClass(
class StageSheet extends St.Widget {
    _init({title, text = '', hint = '', name}) {
        super._init({reactive: true, name, layout_manager: new Clutter.BinLayout()});
        this.onClose = null;
        const m = pointerMonitor();
        this.set_position(m.x, m.y);
        this.set_size(m.width, m.height);
        this.box = new St.BoxLayout({style_class: 'stage-sheet', ...VERTICAL,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER, reactive: true});
        this.add_child(this.box);
        this.box.add_child(new St.Label({style_class: 'stage-sheet-title', text: title}));
        if (text) this.box.add_child(new St.Label({style_class: 'stage-sheet-text', text}));
        this.body = new St.BoxLayout({style_class: 'stage-sheet-body'});
        this.box.add_child(this.body);
        if (hint) this.box.add_child(new St.Label({style_class: 'stage-sheet-hint', text: hint}));
        this.buttons = [];
        // a click outside closes it; a press inside goes on (stopping it here would cancel the buttons' clicks)
        this.connect('button-press-event', guard('windows/snap', (a, e) => {
            if (global.stage.get_event_actor(e) !== this) return Clutter.EVENT_PROPAGATE;
            this.close();
            return Clutter.EVENT_STOP;
        }));
        this.connect('key-press-event', guard('windows/snap', (a, e) => this._onKey(e)));
        Main.layoutManager.addTopChrome(this);
        this._grab = Main.pushModal(this, {actionMode: Shell.ActionMode.POPUP});
    }

    // a button that the arrows reach, in the order added
    button(props, onPick) {
        const b = new St.Button({can_focus: true, reactive: true, track_hover: true, ...props});
        b.connect('clicked', guard('windows/snap', () => onPick()));
        this.buttons.push(b);
        return b;
    }

    focusFirst() {
        this.buttons[0]?.grab_key_focus();
    }

    get focused() {
        return this.buttons.findIndex(b => b.has_key_focus());
    }

    _onKey(e) {
        const sym = e.get_key_symbol();
        if (sym === Clutter.KEY_Escape) {
            this.close();
            return Clutter.EVENT_STOP;
        }
        const step = {[Clutter.KEY_Right]: 1, [Clutter.KEY_Down]: 1, [Clutter.KEY_Tab]: 1,
            [Clutter.KEY_Left]: -1, [Clutter.KEY_Up]: -1, [Clutter.KEY_ISO_Left_Tab]: -1}[sym];
        if (step && this.buttons.length) {
            const n = this.buttons.length, i = this.focused;
            this.buttons[i < 0 ? (step > 0 ? 0 : n - 1) : (i + step + n) % n].grab_key_focus();
            return Clutter.EVENT_STOP;
        }
        if ([Clutter.KEY_Return, Clutter.KEY_KP_Enter, Clutter.KEY_space].includes(sym)) {
            const i = this.focused;
            if (i >= 0) this.buttons[i].emit('clicked', 1);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_STOP;   // nothing else gets past the sheet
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

const appOf = w => Shell.WindowTracker.get_default().get_window_app(w);
// Translators: stands for a window with no name, in "Snap “this window”"
const nameOf = w => appOf(w)?.get_name() || w.get_title() || _('this window');

// The windows that can be snapped: normal windows on this workspace, most recent first.
function snappable(ws = global.workspace_manager.get_active_workspace()) {
    // Mutter reports maximized windows as non-resizable. They can still take a snap zone after unmaximize.
    return global.display.get_tab_list(Meta.TabList.NORMAL, ws).filter(w => w.allows_resize?.() !== false ||
        w.is_maximized?.() || w.maximized_horizontally || w.maximized_vertically || w.is_fullscreen());
}

function windowById(id) {
    return global.display.get_tab_list(Meta.TabList.NORMAL_ALL, null).find(w => w.get_id() === id) ?? null;
}

export class Snap {
    constructor({onGroups = () => {},onArrange=null} = {}) {
        this._onArrange = onArrange;
        this.groups = [];
        this.sheet = null;
        this._onGroups = onGroups;
        this._watched = new Map();   // window -> group id
        this._timers = new Set();
    }

    // ---------- the picker and assist ----------

    open(win = null) {
        // the window to snap is on the display under the pointer: the focused one if it is there, else that display's
        // most recent window
        if (!win) {
            const here = pointerMonitor().index, focus = global.display.focus_window;
            win = focus?.get_monitor() === here ? focus
                : global.display.get_tab_list(Meta.TabList.NORMAL, null).find(w => w.get_monitor() === here) ?? focus;
        }
        this._onArrange?.();
        this.closeSheet();
        if (!win || win.get_window_type() !== Meta.WindowType.NORMAL) {
            showOsd(null, _('Focus a window first, then snap it'), null, null);
            return false;
        }
        const sheet = this.sheet = new Sheet({name: 'stageSnap', title: fmt(_('Snap “{name}”'), {name: nameOf(win)}),
            text: _('Pick where it goes. The other places are filled next.')});
        sheet.add_style_class_name('stage-snap');
        sheet.body.add_style_class_name('stage-snap-layouts');
        for (const [layout, L] of Object.entries(LAYOUTS)) {
            const lay = new St.Widget({style_class: 'stage-snap-layout', layout_manager: new Clutter.FixedLayout(),
                width: 120, height: 76, accessible_name: _(L.label)});
            L.zones.forEach(([x, y, w, h], zone) => {
                const b = sheet.button({style_class: 'stage-snap-zone', accessible_name: zoneLabel(layout, zone),
                    x: Math.round(x * 120) + 3, y: Math.round(y * 76) + 3,
                    width: Math.round(w * 120) - 6, height: Math.round(h * 76) - 6}, () => this.pick(win, layout, zone));
                b.snap = {layout, zone};
                lay.add_child(b);
            });
            sheet.body.add_child(lay);
        }
        sheet.onClose = () => {
            if (this.sheet === sheet) this.sheet = null;
        };
        sheet.focusFirst();
        return true;
    }

    pick(win, layout, zone) {
        this.closeSheet();
        const zones = LAYOUTS[layout].zones.map(() => null);
        zones[zone] = win.get_id();
        this.arrange(layout, zones, win.get_monitor());
        this.assist(layout, zones, win.get_monitor());
    }

    // snap assist: a window for each empty zone in turn; Esc leaves the rest empty
    assist(layout, zones, monitor) {
        const empty = nextEmpty(zones);
        const others = snappable().filter(w => !zones.includes(w.get_id()));
        if (empty < 0 || !others.length) {
            this._done(zones);
            return;
        }
        const sheet = this.sheet = new Sheet({name: 'stageSnapAssist',
            // Translators: snap assist's question; {zone} is where the window goes (left half, top right, …)
            title: fmt(_('Choose a window for the {zone}'), {zone: _(LAYOUTS[layout].names[empty])}), hint: _('Esc leaves it empty')});
        sheet.add_style_class_name('stage-snap-assist');
        sheet.body.orientation = Clutter.Orientation.VERTICAL;
        for (const w of others) {
            const row = new St.BoxLayout({style_class: 'stage-snap-assist-row', x_expand: true,
                x_align: Clutter.ActorAlign.START});
            row.add_child(appOf(w)?.create_icon_texture(30) ?? new St.Icon({icon_name: 'application-x-executable', icon_size: 30}));
            const text = new St.BoxLayout({...VERTICAL, y_align: Clutter.ActorAlign.CENTER});
            const name = new St.Label({style_class: 'stage-snap-assist-name', text: nameOf(w)});
            const t = w.get_title() ?? '';
            const title = new St.Label({style_class: 'stage-snap-assist-title', text: t, visible: !!t && t !== nameOf(w)});
            for (const l of [name, title]) l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            text.add_child(name);
            text.add_child(title);
            row.add_child(text);
            const b = sheet.button({style_class: 'stage-snap-assist-window', child: row, x_expand: true,
                accessible_name: `${nameOf(w)}: ${w.get_title() ?? ''}`}, () => {
                sheet.onClose = null;
                sheet.close();
                if (this.sheet === sheet) this.sheet = null;
                zones[empty] = w.get_id();
                this.arrange(layout, zones, monitor);
                this.assist(layout, zones, monitor);
            });
            b.snapWindow = w.get_id();
            sheet.body.add_child(b);
        }
        sheet.onClose = () => {
            if (this.sheet === sheet) this.sheet = null;
            this._done(zones);
        };
        sheet.focusFirst();
    }

    closeSheet() {
        const s = this.sheet;
        this.sheet = null;
        if (s) {
            s.onClose = null;
            s.close();
        }
    }

    // the arrangement is finished: the first window snapped has the focus, the others just under it
    _done(zones) {
        const wins = zones.filter(id => id != null).map(windowById).filter(Boolean);
        [...wins].reverse().forEach(w => Main.activateWindow(w));
    }

    // ---------- placing windows ----------

    // Puts each window in its zone on `monitor`'s work area, and keeps the arrangement as a snap group.
    arrange(layout, zones, monitor = global.display.get_primary_monitor()) {
        this._onArrange?.();
        const ws = global.workspace_manager.get_active_workspace();
        const area = ws.get_work_area_for_monitor(monitor);
        const box = {x: area.x, y: area.y, w: area.width, h: area.height};
        this._placing = true;
        try {
            zones.forEach((id, i) => {
                const w = id != null && windowById(id);
                if (!w) return;
                if (w.minimized) w.unminimize();
                if (w.is_fullscreen()) w.unmake_fullscreen();
                if (w.is_maximized?.() || w.maximized_horizontally || w.maximized_vertically) {
                    try {
                        w.unmaximize();
                    } catch {
                        w.unmaximize(Meta.MaximizeFlags.BOTH);
                    }
                }
                if (w.get_workspace() !== ws && !w.is_on_all_workspaces()) w.change_workspace(ws);
                if (w.get_monitor() !== monitor) w.move_to_monitor(monitor);
                const r = zoneRect(layout, i, box);
                w.move_resize_frame(true, r.x, r.y, r.w, r.h);
            });
        } finally {
            this._placing = false;
        }
        const {groups, group} = addGroup(this.groups, layout, zones);
        this._setGroups(groups);
        if (group) this._settle(group);
        return group;
    }

    // Brings a snap group back: its windows in their zones, on top, `focusId` (or the first) with the focus.
    restoreGroup(g, focusId = g.ids[0]) {
        const first = windowById(g.ids[0]);
        if (!first) return;
        this.arrange(g.layout, g.zones, first.get_monitor());
        const wins = g.ids.map(windowById).filter(Boolean);
        const focus = wins.find(w => w.get_id() === focusId) ?? wins[0];
        wins.filter(w => w !== focus).forEach(w => Main.activateWindow(w));
        Main.activateWindow(focus);
    }

    // Once the windows have reached their zones, remember where they are; a window that later leaves (moved or
    // sized by hand, maximised, closed) breaks the group.
    _settle(group) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE_MS, guard('windows/snap', () => {
            this._timers.delete(id);
            if (!this.groups.includes(group)) return GLib.SOURCE_REMOVE;
            group.rects = new Map();
            for (const wid of group.ids) {
                const w = windowById(wid);
                if (!w) {
                    this._leave(wid);
                    return GLib.SOURCE_REMOVE;
                }
                const r = w.get_frame_rect();
                group.rects.set(wid, {x: r.x, y: r.y, w: r.width, h: r.height});
                this._watch(w);
            }
            return GLib.SOURCE_REMOVE;
        }));
        this._timers.add(id);
    }

    _watch(w) {
        if (this._watched.has(w)) return;
        this._watched.set(w, true);
        const check = () => {
            if (this._placing) return;
            const g = this.groups.find(x => x.ids.includes(w.get_id()));
            const was = g?.rects?.get(w.get_id());
            if (!was) return;
            const r = w.get_frame_rect();
            if (Math.abs(r.x - was.x) > MOVED_PX || Math.abs(r.y - was.y) > MOVED_PX ||
                Math.abs(r.width - was.w) > MOVED_PX || Math.abs(r.height - was.h) > MOVED_PX)
                this._leave(w.get_id());
        };
        w.connectObject('position-changed', guard('windows/snap', check), 'size-changed', guard('windows/snap', check),
            'unmanaged', guard('windows/snap', () => {
                this._watched.delete(w);
                this._leave(w.get_id());
            }), this);
    }

    _leave(winId) {
        const next = leaveGroup(this.groups, winId);
        if (next.length !== this.groups.length) this._setGroups(next);
    }

    _setGroups(groups) {
        this.groups = groups;
        this._onGroups(groups);
    }

    destroy() {
        this.closeSheet();
        for (const id of this._timers) GLib.source_remove(id);
        this._timers.clear();
        for (const w of this._watched.keys()) w.disconnectObject(this);
        this._watched.clear();
        this.groups = [];
    }
}
