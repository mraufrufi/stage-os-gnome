// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Stage OS's notification banner (18 Dec 2026, the design "Stage OS notification banner": with the ask bar, at the
// bottom in the middle, on the bell, gone after a few seconds).
//
// While Stage OS is on, GNOME's own banners are held (now.js, the tray's banner hold) and this one shows instead: just
// above the bar, in the middle, its little point on the bell. It comes out of the bell, stays SHOW_MS (the pointer on
// it holds it; a thin line shows the time left) and goes back into the bell. Everything stays in the bell's list, as
// before. One at a time; more from the same app fold into the one shown (+N more); others wait their turn. Mantiq's
// needs-you is the only amber one. The notifications, their actions and Do Not Disturb are GNOME's own.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {VERTICAL} from '../compat.js';
import {SHOW_MS, enqueue, placeBanner, staysOpen, wantsBanner, whenLabel} from '../lib/banner.js';
import {guard} from '../lib/guard.js';
import {_, fmt, ngettext} from '../lib/i18n.js';

const G = 'now/banner';
const IN_MS = 220, OUT_MS = 200, NEXT_MS = 350;

// critical ones and Mantiq's needs-you stay until closed
const stays = n => staysOpen({urgency: n.urgency, needs: !!n._stageNeeds});
const label = (text, style_class, wrap = false) => {
    const l = new St.Label({text, style_class, x_expand: true});
    if (wrap) {
        l.clutter_text.line_wrap = true;
        l.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    } else {
        l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    }
    return l;
};
const rectOf = a => {
    const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
    return {x, y, w, h};
};
// a notification's body as plain words (GNOME's may carry markup)
const plain = s => String(s ?? '').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();

export class Banner {
    // bell: the bell's panel button (its menu and its place); blocked(): true while Now or the bell's panel is open
    constructor({bell, blocked}) {
        this._bell = bell;
        this._blocked = blocked ?? (() => false);
        this._queue = [];
        this.shown = null;
        this._folded = [];
        this._sources = new Set();
        this._timer = 0;
        this._nextId = 0;
        this._left = SHOW_MS;

        // the frame: the card and its little point (on the bell)
        this.actor = new St.Widget({style_class: 'stage-banner-frame', reactive: true, track_hover: true, visible: false,
            accessible_name: _('Notification')});
        this.card = new St.BoxLayout({style_class: 'stage-banner', ...VERTICAL});
        this.point = new St.Widget({style_class: 'stage-banner-point', width: 14, height: 14, rotation_angle_z: 45});
        this.point.set_pivot_point(0.5, 0.5);
        this.actor.add_child(this.card);
        this.actor.add_child(this.point);

        const row = new St.BoxLayout({style_class: 'stage-banner-row'});
        this.card.add_child(row);
        this.icon = new St.Icon({style_class: 'stage-banner-icon', icon_size: 18, y_align: Clutter.ActorAlign.START});
        this.iconBox = new St.Bin({style_class: 'stage-banner-iconbox', child: this.icon, y_align: Clutter.ActorAlign.START});
        row.add_child(this.iconBox);
        const col = new St.BoxLayout({...VERTICAL, x_expand: true, style_class: 'stage-banner-col'});
        row.add_child(col);

        const head = new St.BoxLayout({style_class: 'stage-banner-head'});
        this.app = label('', 'stage-banner-app');
        this.app.x_expand = false;
        this.more = new St.Button({style_class: 'stage-banner-more', can_focus: true, visible: false, y_align: Clutter.ActorAlign.CENTER});
        this.more.connect('clicked', guard(G, () => this._openList()));
        this.place = label('', 'stage-banner-place');
        this.place.x_expand = false;
        this.place.y_align = Clutter.ActorAlign.CENTER;
        const close = new St.Button({style_class: 'stage-banner-close', can_focus: true, accessible_name: _('Close'),
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 14}), x_expand: true, x_align: Clutter.ActorAlign.END});
        close.connect('clicked', guard(G, () => this.close()));
        this.closeButton = close;
        for (const a of [this.app, this.more, this.place, close]) head.add_child(a);
        col.add_child(head);

        // the words: a click opens the app (GNOME's activate)
        this.words = new St.Button({style_class: 'stage-banner-words', can_focus: true, x_expand: true, x_align: Clutter.ActorAlign.FILL});
        const wbox = new St.BoxLayout({...VERTICAL, x_expand: true});
        this.title = label('', 'stage-banner-title');
        this.body = label('', 'stage-banner-body', true);
        wbox.add_child(this.title);
        wbox.add_child(this.body);
        this.words.set_child(wbox);
        this.words.connect('clicked', guard(G, () => this._activate()));
        col.add_child(this.words);

        this.acts = new St.BoxLayout({style_class: 'stage-banner-acts', visible: false});
        col.add_child(this.acts);

        // the time left: a thin line that runs down
        this.track = new St.Widget({style_class: 'stage-banner-track', x_expand: true, layout_manager: new Clutter.BinLayout()});
        this.time = new St.Widget({style_class: 'stage-banner-time', x_expand: true, y_expand: true});
        this.time.set_pivot_point(0, 0.5);
        this.track.add_child(this.time);
        this.card.add_child(this.track);

        this.actor.connect('notify::hover', guard(G, () => this._hover()));
        // new words change its height: it stays just above the bar, its point on the bell
        this.card.connect('notify::allocation', guard(G, () => {
            if (this.actor.visible && !this._leaving && !this._placing) this._placeLater();
        }));
        this.actor.connect('key-press-event', guard(G, (a, e) => {
            if (e.get_key_symbol() !== Clutter.KEY_Escape) return Clutter.EVENT_PROPAGATE;
            this.close();
            return Clutter.EVENT_STOP;
        }));
        Main.layoutManager.addTopChrome(this.actor);

        // every app's notifications, through GNOME's tray
        const tray = Main.messageTray;
        tray.connectObject('source-added', guard(G, (t, s) => this._watch(s)), this);
        for (const s of tray.getSources()) this._watch(s);
        Main.sessionMode.connectObject('updated', guard(G, () => {
            if (Main.sessionMode.isLocked) this._hideNow();
        }), this);
        for (const m of [bell?.menu].filter(Boolean)) {
            m.connectObject('open-state-changed', guard(G, (mm, open) => {
                if (open) this._hideNow(); else this._soon();
            }), this);
        }
    }

    destroy() {
        this._clearTimer();
        if (this._nextId) GLib.source_remove(this._nextId);
        if (this._laterId) GLib.source_remove(this._laterId);
        this._nextId = this._laterId = 0;
        Main.messageTray.disconnectObject(this);
        Main.sessionMode.disconnectObject(this);
        this._bell?.menu?.disconnectObject(this);
        for (const s of this._sources) {
            try {
                s.disconnectObject(this);
            } catch {}
        }
        this._sources.clear();
        this._unwatchShown();
        this.shown = null;
        this._queue = [];
        this.actor.destroy();
    }

    // Now or the bell's panel opened (no banner over them): the shown one goes at once, the rest wait
    nowOpened(open) {
        if (open) this._hideNow(); else this._soon();
    }

    _watch(s) {
        if (this._sources.has(s)) return;
        this._sources.add(s);
        s.connectObject('notification-request-banner', guard(G, (src, n) => this._request(n)),
            'notification-removed', guard(G, (src, n) => this._removed(n)),
            'destroy', guard(G, () => this._sources.delete(s)), this);
    }

    _wants(n) {
        const mon = Main.layoutManager.primaryMonitor;
        return wantsBanner({acknowledged: n.acknowledged, urgency: n.urgency, needs: !!n._stageNeeds,
            showBanners: n.source?.policy?.showBanners ?? true, locked: Main.sessionMode.isLocked || !Main.sessionMode.hasNotifications,
            fullscreen: !!mon?.inFullscreen && !n.forFeedback});
    }

    _request(n) {
        if (n === this.shown) {   // updated while shown: new words, the time starts again
            this._fill();
            this._restart();
            return;
        }
        if (!this._wants(n)) return;
        const s = this.shown;
        if (s && n.source === s.source && !stays(s) && !stays(n)) {
            // more from the same app: it folds into the one shown
            this._folded.push(s);
            this._unwatchShown();
            this.shown = n;
            this._watchShown();
            n.acknowledged = true;
            this._fill();
            this._restart();
            return;
        }
        this._queue = enqueue(this._queue, n);
        this._sync();
        this._soon();
    }

    _removed(n) {
        if (n === this.shown) {
            this._unwatchShown();
            this.shown = null;
            this._hide();
            return;
        }
        this._queue = this._queue.filter(x => x !== n);
        this._folded = this._folded.filter(x => x !== n);
        if (this.shown) this._sync();
    }

    _soon() {
        if (this._nextId) return;
        this._nextId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, NEXT_MS, guard(G, () => {
            this._nextId = 0;
            this._next();
            return GLib.SOURCE_REMOVE;
        }));
    }

    _next() {
        if (this.shown || this._leaving || this._blocked() || this._bell?.menu?.isOpen) return;
        this._queue = this._queue.filter(n => this._wants(n));
        const n = this._queue.shift();
        if (!n) return;
        this.shown = n;
        this._folded = [];
        this._watchShown();
        // seen, as GNOME marks one whose banner shows (the bell's list keeps its own "new")
        n.acknowledged = true;
        this._fill();
        this._show();
    }

    _watchShown() {
        this.shown?.connectObject('destroy', guard(G, () => this._removed(this.shown)), this);
    }

    _unwatchShown() {
        try {
            this.shown?.disconnectObject(this);
        } catch {}
    }

    // the shown notification's words, icon, buttons and counts
    _fill() {
        const n = this.shown;
        if (!n) return;
        const needs = !!n._stageNeeds;
        this.card.set_style_class_name(needs ? 'stage-banner needs' : 'stage-banner');
        this.point.set_style_class_name(needs ? 'stage-banner-point needs' : 'stage-banner-point');
        this.icon.gicon = n.gicon ?? n.source?.icon ?? null;
        if (!this.icon.gicon) this.icon.icon_name = 'preferences-system-notifications-symbolic';
        // Translators: the top line of Mantiq's amber banner when it needs the user (Mantiq is a name: keep it)
        const app = needs ? _('Mantiq · needs you') : (n.source?.title || _('Notification'));
        const at = n.datetime ? n.datetime.to_unix() * 1000 : Date.now();
        this.app.text = `${app} · ${whenLabel(at)}`.toUpperCase();
        this.title.text = plain(n.title) || app;
        const body = plain(n.body);
        this.body.text = body;
        this.body.visible = !!body;
        this.actor.accessible_name = `${n.source?.title || _('Notification')}: ${this.title.text}`;

        this.acts.destroy_all_children();
        const acts = (n.actions ?? []).slice(0, 3);
        acts.forEach((a, i) => {
            const b = new St.Button({style_class: i === 0 ? 'stage-banner-act first' : 'stage-banner-act', label: a.label, can_focus: true});
            b.connect('clicked', guard(G, () => {
                this._hideNow();
                a.activate();
                this._soon();
            }));
            this.acts.add_child(b);
        });
        this.acts.visible = acts.length > 0;
        this.track.visible = !stays(n);
        this._sync();
        if (this.actor.visible && !this._leaving) this._place();
    }

    // "+2 more" (folded from the same app) and "1 of 3" (others waiting)
    _sync() {
        const more = this._folded.length;
        // Translators: on the banner: {n} more notifications from the same app are folded into it
        this.more.label = fmt(ngettext('+{n} more', '+{n} more', more), {n: more});
        const from = this.shown?.source?.title;
        this.more.accessible_name = from != null ? fmt(ngettext('{n} more from {app}: open the list', '{n} more from {app}: open the list', more), {n: more, app: from})
            : fmt(ngettext('{n} more from this app: open the list', '{n} more from this app: open the list', more), {n: more});
        this.more.visible = more > 0;
        const waiting = this._queue.length;
        // Translators: on the banner: this is the first of {total} notifications waiting their turn
        this.place.text = waiting ? fmt(_('1 of {total}'), {total: waiting + 1}) : '';
        this.place.visible = waiting > 0;
    }

    _place() {
        // the bar: the row the bell sits in, under the shell's UI group (the ask bar's row, or GNOME's panel)
        const bellA = this._bell?.container ?? this._bell;
        const bell = bellA?.mapped && bellA.visible ? rectOf(bellA) : null;
        let row = bell ? bellA : null;
        while (row?.get_parent() && row.get_parent() !== Main.layoutManager.uiGroup) row = row.get_parent();
        const bar = row?.mapped ? rectOf(row) : Main.panel?.mapped ? rectOf(Main.panel) : null;
        const mon = Main.layoutManager.primaryMonitor;
        if (!mon) return null;
        // its own size once laid out; before that, what it asks for
        const box = this.card.get_allocation_box();
        let w = box.get_width(), h = box.get_height();
        if (!(w > 1 && h > 1)) {
            [, w] = this.card.get_preferred_width(-1);
            [, h] = this.card.get_preferred_height(w);
        }
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const p = placeBanner({bar: bar ?? {x: mon.x, y: mon.y + mon.height, w: mon.width, h: 0}, bell,
            monitor: {x: mon.x, y: mon.y, w: mon.width, h: mon.height}, w, h, gap: 14 * scale, margin: 12 * scale});
        this.card.set_position(0, 0);
        this.point.visible = p.point !== null;
        const ps = 14 * scale;
        if (p.point !== null) this.point.set_position(Math.round(p.point - ps / 2), Math.round(p.above ? h - ps / 2 : -ps / 2));
        this.point.set_size(ps, ps);
        if (p.above) this.point.remove_style_class_name('below'); else this.point.add_style_class_name('below');
        this.actor.set_size(w, h);
        this.actor.set_position(p.x, p.y);
        // it grows out of the point (the bell)
        const px = p.point ?? w / 2;
        this.actor.set_pivot_point(px / w, p.above ? 1 : 0);
        return p;
    }

    _placeLater() {
        if (this._laterId) return;
        this._laterId = GLib.idle_add(GLib.PRIORITY_DEFAULT, guard(G, () => {
            this._laterId = 0;
            this._placing = true;
            try {
                if (this.actor.visible && !this._leaving) this._place();
            } finally {
                this._placing = false;
            }
            return GLib.SOURCE_REMOVE;
        }));
    }

    _show() {
        this.actor.remove_all_transitions();
        this.actor.show();
        this._place();
        this.actor.opacity = 0;
        this.actor.scale_x = this.actor.scale_y = 0.2;
        this.actor.ease({opacity: 255, scale_x: 1, scale_y: 1, duration: IN_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        this._restart();
    }

    _restart() {
        this._clearTimer();
        this._left = SHOW_MS;
        this.time.remove_all_transitions();
        this.time.scale_x = 1;
        if (!this.shown || stays(this.shown)) return;
        if (!this.actor.hover) this._run();
    }

    _run() {
        this._clearTimer();
        const ms = Math.max(400, this._left);
        this._started = GLib.get_monotonic_time();
        this.time.ease({scale_x: 0, duration: ms, mode: Clutter.AnimationMode.LINEAR});
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, guard(G, () => {
            this._timer = 0;
            this.close();
            return GLib.SOURCE_REMOVE;
        }));
    }

    _clearTimer() {
        if (this._timer) GLib.source_remove(this._timer);
        this._timer = 0;
    }

    // the pointer on it holds it; off again, the rest of its time runs
    _hover() {
        if (!this.shown || stays(this.shown) || this._leaving) return;
        if (this.actor.hover) {
            if (!this._timer) return;
            this._clearTimer();
            this._left = Math.max(0, this._left - (GLib.get_monotonic_time() - this._started) / 1000);
            this.time.remove_all_transitions();
        } else {
            this._left = Math.max(this._left, 1500);
            this._run();
        }
    }

    _activate() {
        const n = this.shown;
        this._hideNow();
        try {
            n?.activate();
        } catch (e) {
            console.warn(`stage-world: a notification's banner: ${e.message}`);
        }
        this._soon();
    }

    _openList() {
        this._hideNow();
        this._bell?.toggle?.();
    }

    // ✕, Esc or the time ran out: back into the bell; it stays in the bell's list
    close() {
        const n = this.shown;
        this._unwatchShown();
        this.shown = null;
        this._folded = [];
        this._hide(n);
    }

    _hide(n = null) {
        this._clearTimer();
        this.time.remove_all_transitions();
        if (!this.actor.visible) {
            this._soon();
            return;
        }
        this._leaving = true;
        this.actor.remove_all_transitions();
        this.actor.ease({opacity: 0, scale_x: 0.2, scale_y: 0.2, duration: OUT_MS, mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onStopped: () => {
                this._leaving = false;
                this.actor.hide();
                this.actor.scale_x = this.actor.scale_y = 1;
                this.actor.opacity = 255;
                // a passing one (GNOME's "transient") goes with its banner, as in GNOME
                try {
                    if (n?.isTransient && n.source?.notifications?.includes(n)) n.destroy(MessageTray.NotificationDestroyedReason.EXPIRED);
                } catch {}
                this._soon();
            }});
    }

    // at once, no animation (the screen locks, Now or the list opens, a button was used)
    _hideNow() {
        this._clearTimer();
        this.time.remove_all_transitions();
        this.actor.remove_all_transitions();
        this._unwatchShown();
        this.shown = null;
        this._folded = [];
        this._leaving = false;
        this.actor.hide();
        this.actor.scale_x = this.actor.scale_y = 1;
        this.actor.opacity = 255;
    }
}
