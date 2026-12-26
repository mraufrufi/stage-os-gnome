// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The windows of one app, as small live pictures by its icon in the bar or the strip (the user, 26 Dec: "if application
// have multiple window open then show all in thumbnail when user hover on icon and user can select which window").
// One picture per window, its title above it and a close button; a click on a picture brings that window forward.
// It opens after a short rest of the pointer on the icon and goes when the pointer has left both.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {VERTICAL} from '../compat.js';
import {guard} from '../lib/guard.js';
import {_, fmt} from '../lib/i18n.js';

const G = 'takeover/previews';
export const OPEN_MS = 350, CLOSE_MS = 300;
const W = 220, H = 136, GAP = 8, EDGE = 8;

// a window's picture, as large as fits w × h, its proportions kept
export function fitSize(ww, wh, w = W, h = H) {
    if (!(ww > 0 && wh > 0)) return [w, h];
    const s = Math.min(w / ww, h / wh, 1);
    return [Math.max(1, Math.round(ww * s)), Math.max(1, Math.round(wh * s))];
}

// where the pictures go, beside the icon: above or below a bar, right or left of a strip, kept on the monitor
export function placePreviews({icon, size, monitor, vertical}) {
    const [w, h] = size;
    let x, y;
    if (vertical) {
        const right = icon.x + icon.w / 2 < monitor.x + monitor.w / 2;
        x = right ? icon.x + icon.w + GAP : icon.x - GAP - w;
        y = icon.y + icon.h / 2 - h / 2;
    } else {
        const above = icon.y + icon.h / 2 > monitor.y + monitor.h / 2;
        x = icon.x + icon.w / 2 - w / 2;
        y = above ? icon.y - GAP - h : icon.y + icon.h + GAP;
    }
    x = Math.max(monitor.x + EDGE, Math.min(x, monitor.x + monitor.w - EDGE - w));
    y = Math.max(monitor.y + EDGE, Math.min(y, monitor.y + monitor.h - EDGE - h));
    return {x: Math.round(x), y: Math.round(y)};
}

export class WindowPreviews {
    // onWindow(w): bring a window forward (Stage OS's own way, out of the world when it is open)
    constructor({onWindow} = {}) {
        this._onWindow = onWindow;
        this.actor = null;
        this.button = null;
        this._openId = 0;
        this._closeId = 0;
        this._watched = new Set();
    }

    get shown() {
        if (!this.actor) return null;
        return {app: this.button?._app?.get_id() ?? null,
            windows: this.actor.get_children().map(c => ({title: c._window.get_title(), on: c.has_style_class_name('on')}))};
    }

    // the pointer rests on an icon: its pictures after OPEN_MS (at once when pictures are already up)
    hover(button, windows) {
        this._clear('_closeId');
        if (this.actor && this.button === button) return;
        this._clear('_openId');
        if (windows().length < 2) {
            if (this.actor) this.later();
            return;
        }
        if (this.actor) {
            this.show(button, windows);
            return;
        }
        this._openId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, OPEN_MS, guard(G, () => {
            this._openId = 0;
            if (button.hover && windows().length >= 2) this.show(button, windows);
            return GLib.SOURCE_REMOVE;
        }));
    }

    // the pointer left the icon or the pictures: they go after CLOSE_MS unless it comes back to either
    later() {
        this._clear('_openId');
        if (!this.actor || this._closeId) return;
        this._closeId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, CLOSE_MS, guard(G, () => {
            this._closeId = 0;
            if (!this.actor?.hover && !this.button?.hover) this.hide();
            return GLib.SOURCE_REMOVE;
        }));
    }

    show(button, windows) {
        this.hide();
        const list = windows();
        if (!list.length) return;
        this.button = button;
        this._windows = windows;
        const vertical = button.get_parent()?.orientation === Clutter.Orientation.VERTICAL;
        const box = new St.BoxLayout({style_class: 'stage-win-previews', reactive: true, track_hover: true,
            ...(vertical ? VERTICAL : {}),
            accessible_name: fmt(_('Windows of {app}'), {app: button._app.get_name()})});
        box.connect('notify::hover', guard(G, () => (box.hover ? this._clear('_closeId') : this.later())));
        const focus = global.display.focus_window;
        for (const w of list) box.add_child(this._preview(w, w === focus));
        this.actor = box;
        Main.layoutManager.addTopChrome(box);
        this._place();
    }

    // the bar's apps changed (a window opened, closed, minimized): the pictures follow; none left, they go
    refresh() {
        if (!this.actor) return;
        const now = this._windows();
        if (!now.length) {
            this.hide();
            return;
        }
        const shown = this.actor.get_children();
        const f = global.display.focus_window;
        if (now.length === shown.length && now.every((w, i) => shown[i]._window === w && shown[i]._min === w.minimized)) {
            for (const c of shown) c[c._window === f ? 'add_style_class_name' : 'remove_style_class_name']('on');
            return;
        }
        this.actor.destroy_all_children();
        for (const w of now) this.actor.add_child(this._preview(w, w === f));
        this._place();
    }

    _titles() {
        for (const c of this.actor?.get_children() ?? []) c._title.text = c._window.get_title() ?? '';
    }

    _preview(w, focused) {
        const b = new St.Button({style_class: `stage-win-preview${focused ? ' on' : ''}`, can_focus: true, reactive: true,
            track_hover: true, accessible_name: w.get_title() ?? ''});
        b._window = w;
        b._min = w.minimized;
        if (!this._watched.has(w)) {
            this._watched.add(w);
            w.connectObject('notify::title', guard(G, () => this._titles()), this);
        }
        const col = new St.BoxLayout({...VERTICAL, x_expand: true});
        const head = new St.BoxLayout({style_class: 'stage-win-preview-head', x_expand: true});
        const app = Shell.WindowTracker.get_default().get_window_app(w);
        if (app) head.add_child(app.create_icon_texture(16));
        b._title = new St.Label({text: w.get_title() ?? '', style_class: 'stage-win-preview-title', x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        b._title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        head.add_child(b._title);
        const close = new St.Button({style_class: 'stage-win-preview-close', can_focus: true, reactive: true, track_hover: true,
            accessible_name: _('Close window'), y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 12})});
        close.connect('clicked', guard(G, () => w.delete(global.get_current_time())));
        head.add_child(close);
        col.add_child(head);
        // the window itself, live; a minimized one has no picture: its app's icon stands in
        const frame = new St.Widget({style_class: 'stage-win-preview-frame', layout_manager: new Clutter.BinLayout(),
            width: W, height: H});
        const actor = w.get_compositor_private();
        if (actor && !w.minimized) {
            const r = w.get_frame_rect();
            const [cw, ch] = fitSize(r.width, r.height);
            // the frame rectangle inside the actor (its invisible borders and shadow left out)
            const ar = w.get_buffer_rect();
            const sx = cw / r.width, sy = ch / r.height;
            const clone = new Clutter.Clone({source: actor, width: Math.round(actor.width * sx), height: Math.round(actor.height * sy)});
            const holder = new St.Widget({width: cw, height: ch, clip_to_allocation: true,
                x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
            clone.set_position(Math.round((ar.x - r.x) * sx), Math.round((ar.y - r.y) * sy));
            holder.add_child(clone);
            frame.add_child(holder);
        } else if (app) {
            const icon = app.create_icon_texture(48);
            icon.set({x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER, opacity: 160});
            frame.add_child(icon);
        }
        col.add_child(frame);
        b.set_child(col);
        b.connect('clicked', guard(G, () => {
            this.hide();
            if (this._onWindow) this._onWindow(w);
            else Main.activateWindow(w);
        }));
        return b;
    }

    _place() {
        const a = this.actor, b = this.button;
        if (!a || !b) return;
        const [bx, by] = b.get_transformed_position();
        const [bw, bh] = b.get_transformed_size();
        const m = Main.layoutManager.findMonitorForActor(b) ?? Main.layoutManager.primaryMonitor;
        const [, nw] = a.get_preferred_width(-1);
        const [, nh] = a.get_preferred_height(nw);
        const p = placePreviews({icon: {x: bx, y: by, w: bw, h: bh}, size: [nw, nh],
            monitor: {x: m.x, y: m.y, w: m.width, h: m.height}, vertical: b.get_parent()?.orientation === Clutter.Orientation.VERTICAL});
        a.set_position(p.x, p.y);
    }

    _clear(k) {
        if (this[k]) GLib.source_remove(this[k]);
        this[k] = 0;
    }

    hide() {
        this._clear('_openId');
        this._clear('_closeId');
        for (const w of this._watched) w.disconnectObject(this);
        this._watched.clear();
        if (this.actor) {
            Main.layoutManager.removeChrome(this.actor);
            this.actor.destroy();
        }
        this.actor = null;
        this.button = null;
    }

    destroy() {
        this.hide();
    }
}
