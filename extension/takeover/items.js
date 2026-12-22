// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The things Stage OS puts in the bar: the Stage mark (home), the open apps, the composer field and the clock.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {barApps, barClick, clockLines, clockText} from '../lib/bar.js';
import {isWorldWindow} from '../world/world.js';
import {guard} from '../lib/guard.js';

// The mark's drawing on a drawing area (also the Ask Mantiq row's icon in Applications)
export function drawMark(area) {
    const cr = area.get_context();
    const [w, h] = area.get_surface_size();
    const s = Math.min(w, h) / 74;
    cr.scale(s, s);
    cr.translate(40, 40);
    cr.rotate(-Math.PI / 4);
    cr.translate(-40, -40);
    const dot = (x, y, r, [R, G, B]) => {
        cr.setSourceRGB(R, G, B);
        cr.arc(x, y, r, 0, 2 * Math.PI);
        cr.fill();
    };
    const red = [0xE1 / 255, 0x1B / 255, 0x26 / 255];
    for (const [x, y] of [[20, 20], [40, 20], [60, 20], [40, 40], [60, 40]]) dot(x, y, 8, red);
    dot(40, 64.5, 12, [1, 0xB3 / 255, 0]);
    cr.$dispose();
}

// The Stage mark: five red dots and the amber one, turned 45 degrees (the template's mark, drawn, so no files).
export const StageMark = GObject.registerClass(
class StageMark extends St.Button {
    _init(onClick) {
        super._init({style_class: 'stage-mark', can_focus: true, accessible_name: 'Stage: Applications',
            y_align: Clutter.ActorAlign.CENTER, reactive: true, track_hover: true});
        this._area = new St.DrawingArea({style_class: 'stage-mark-art'});
        this._area.connect('repaint', guard('takeover/items', a => this._draw(a)));
        this.set_child(this._area);
        this.connect('clicked', guard('takeover/items', () => onClick()));
    }

    _draw(area) {
        drawMark(area);
    }
});

// The open apps of this workspace, one button each: the focused one underlined, minimized ones faint.
// A click brings the app forward (or minimizes it when it is in front); the middle button opens a new window.
export const BarApps = GObject.registerClass(
class StageBarApps extends St.BoxLayout {
    _init(actions = {}) {
        super._init({style_class: 'stage-bar-apps', y_align: Clutter.ActorAlign.CENTER});
        this._actions = actions;
        this._tracker = Shell.WindowTracker.get_default();
        this._queued = 0;
        const q = () => this._queue();
        global.display.connectObject('notify::focus-window', guard('takeover/items', q), 'window-created', guard('takeover/items', q),'window-entered-monitor',guard('takeover/items', q),'window-left-monitor',guard('takeover/items', q), this);
        global.window_manager.connectObject('minimize', guard('takeover/items', q), 'unminimize', guard('takeover/items', q), 'destroy', guard('takeover/items', q), 'map', guard('takeover/items', q), this);
        global.workspace_manager.connectObject('active-workspace-changed', guard('takeover/items', q), this);
        this._tracker.connectObject('tracked-windows-changed', guard('takeover/items', q), this);
        // the user's pinned favourites (GNOME's favorite-apps, only read): they lead the bar, as they led the dock
        this._favorites = AppFavorites.getAppFavorites();
        this._favorites.connectObject('changed', guard('takeover/items', q), this);
        global.settings.connectObject('changed::favorite-apps', guard('takeover/items', q), this);
        this.connect('destroy', guard('takeover/items', () => {
            if (this._queued) GLib.source_remove(this._queued);
            this._queued = 0;
        }));
        this.sync();
    }

    _queue() {
        if (this._queued) return;
        this._queued = GLib.idle_add(GLib.PRIORITY_DEFAULT, guard('takeover/items', () => {
            this._queued = 0;
            this.sync();
            return GLib.SOURCE_REMOVE;
        }));
    }

    _windows() {
        const ws = global.workspace_manager.get_active_workspace();
        const focus = global.display.focus_window;
        return global.display.get_tab_list(Meta.TabList.NORMAL, ws)
            .filter(w => isWorldWindow(w)&&(this._actions.monitor?.()===undefined||w.get_monitor()===this._actions.monitor()))
            .map(w => ({w, app: this._tracker.get_window_app(w), seq: w.get_stable_sequence(),
                focused: w === focus, minimized: w.minimized}));
    }

    // what the buttons show, for the tests
    get apps() {
        return this.get_children().map(b => ({app: b._app.get_id(), on: b.has_style_class_name('on'),
            min: b.has_style_class_name('min'), pinned: !!b._state?.pinned, open: !!b._state?.windows}));
    }

    // the icon size changed: every button again
    resize() {
        this.destroy_all_children();
        this.sync();
    }

    sync() {
        const wins = this._windows();
        const favs = this._actions.runningOnly?[]:this._favorites.getFavorites();
        const apps = barApps(wins.map(x => ({...x, app: x.app?.get_id() ?? ''})), favs.map(a => a.get_id()));
        const byId = new Map([...favs.map(a => [a.get_id(), a]),
            ...wins.filter(x => x.app).map(x => [x.app.get_id(), x.app])]);
        const old = new Map(this.get_children().map(b => [b._app.get_id(), b]));
        apps.forEach((a, i) => {
            let b = old.get(a.app);
            old.delete(a.app);
            if (!b) {
                b = this._button(byId.get(a.app));
                this.insert_child_at_index(b, i);
            } else if (this.get_child_at_index(i) !== b) {
                this.set_child_at_index(b, i);
            }
            b._state = a;
            b[a.focused && !a.minimized ? 'add_style_class_name' : 'remove_style_class_name']('on');
            b[a.minimized && a.windows ? 'add_style_class_name' : 'remove_style_class_name']('min');
            b[a.windows ? 'add_style_class_name' : 'remove_style_class_name']('open');
            // the mark sits on the screen-edge side of a vertical strip, under the icon in a row
            const vertical = this.orientation === Clutter.Orientation.VERTICAL;
            const end = vertical && this._actions.side?.() === 'right';
            b._mark.set({x_align: vertical ? (end ? Clutter.ActorAlign.END : Clutter.ActorAlign.START) : Clutter.ActorAlign.CENTER,
                y_align: vertical ? Clutter.ActorAlign.CENTER : Clutter.ActorAlign.END});
            b._mark[vertical ? 'add_style_class_name' : 'remove_style_class_name']('vertical');
            b._mark.visible = !!a.windows;
        });
        for (const b of old.values()) b.destroy();
    }

    _button(app) {
        const b = new St.Button({style_class: 'stage-bar-app', can_focus: true, reactive: true, track_hover: true,
            button_mask: St.ButtonMask.ONE | St.ButtonMask.TWO, accessible_name: app.get_name(),
            y_align: Clutter.ActorAlign.CENTER});
        b._app = app;
        // the icon, and a running mark beside it (11 Dec: with pinned apps in the strip, open ones must stand out)
        const face = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true, y_expand: true});
        // Settings › Bar and apps › Icon size: the icon and its button (lib/bar.js ICON_SIZES)
        const z = this._actions.icons?.();
        const icon = app.create_icon_texture(z?.strip ?? 22);
        if (z) b.set_style(`width: ${z.button}px; min-width: ${z.button}px; height: ${z.button}px;`);
        icon.set({x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        face.add_child(icon);
        b._mark = new St.Widget({style_class: 'stage-bar-app-mark', x_expand: true, y_expand: true});
        face.add_child(b._mark);
        b.set_child(face);
        b.connect('clicked', guard('takeover/items', (btn, button) => this._click(b, button)));
        return b;
    }

    _click(b, button) {
        const app = b._app;
        if (button === 2) {
            this._actions.onLaunch?.(app);
            app.open_new_window(-1);
            return;
        }
        const ws = global.workspace_manager.get_active_workspace();
        const mine = app.get_windows().filter(w => w.get_workspace() === ws && isWorldWindow(w)&&
            (this._actions.monitor?.()===undefined||w.get_monitor()===this._actions.monitor()));
        const what = barClick({...b._state, focused:this._actions.inWorld?.()?false:b._state.focused, windows: mine.length});
        if (what === 'launch') {
            const elsewhere=app.get_windows().find(isWorldWindow);
            if(elsewhere&&this._actions.onWindow){this._actions.onWindow(elsewhere);return;}
            // a pinned app with no window here: as GNOME's dock does (starts it, or goes to its window elsewhere)
            this._actions.onLaunch?.(app);
            app.activate();
            return;
        }
        if (what === 'minimize') {
            for (const w of mine) w.minimize();
        } else {
            // the most recently used of its windows (get_windows is in stacking order, newest first)
            if (this._actions.onWindow) this._actions.onWindow(mine[0]);
            else Main.activateWindow(mine[0]);
        }
    }
});

// The composer's place in the bar: a quiet field; a click opens the composer (composer/composer.js) right over it.
export const ComposerField = GObject.registerClass(
class StageComposerField extends St.Button {
    _init(onOpen) {
        super._init({style_class: 'stage-composer-field', can_focus: true, reactive: true, track_hover: true,
            accessible_name: 'Search apps, files, settings, or ask Mantiq', y_align: Clutter.ActorAlign.CENTER});
        const box = new St.BoxLayout({y_align: Clutter.ActorAlign.CENTER, x_expand: true});
        box.add_child(new St.Icon({icon_name: 'system-search-symbolic', style_class: 'stage-composer-icon'}));
        box.add_child(new St.Label({text: 'Search apps, files, settings', style_class: 'stage-composer-hint',
            y_align: Clutter.ActorAlign.CENTER}));
        this.set_child(box);
        this.connect('clicked', guard('takeover/items', () => onOpen()));
    }
});

// Mantiq's ask field in the one bar (the user, 12 Dec: "give me better design for this"; the dotted lines read as empty or
// loading): words that say what it is for, then attach and the mic. Mantiq's mark is the bar's own Super button at
// its left. A click on the words opens the composer grown into Mantiq's panel (typing anywhere does too); the
// paperclip attaches a file for Mantiq; the mic listens (red while it does).
export const AskField = GObject.registerClass(
class StageAskField extends St.BoxLayout {
    _init({onOpen, onClip, onMic}) {
        super._init({style_class: 'stage-ask-field', y_align: Clutter.ActorAlign.CENTER, x_expand: true});
        const round = (icon, name, fn, cls) => {
            const b = new St.Button({style_class: cls, can_focus: true, reactive: true, track_hover: true,
                accessible_name: name, y_align: Clutter.ActorAlign.CENTER,
                child: new St.Icon({icon_name: icon, style_class: 'stage-ask-round-icon'})});
            b.connect('clicked', guard('takeover/items', () => fn()));
            return b;
        };
        this.hint = new St.Label({text: 'Ask Mantiq, or search apps and files', style_class: 'stage-ask-hint',
            y_align: Clutter.ActorAlign.CENTER, x_expand: true});
        this.hint.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this.field = new St.Button({style_class: 'stage-ask-words', can_focus: true, reactive: true, track_hover: true,
            x_expand: true, x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.CENTER,
            accessible_name: 'Ask Mantiq, or search apps, files and settings; or just start typing', child: this.hint});
        this.field.connect('clicked', guard('takeover/items', () => onOpen()));
        this.clip = round('mail-attachment-symbolic', 'Attach a picture or file for Mantiq', onClip, 'stage-ask-round stage-ask-clip');
        this.mic = round('audio-input-microphone-symbolic', 'Talk to Mantiq', onMic, 'stage-ask-round stage-ask-mic');
        // the user's ask bar (16 Dec): a rounded field with the search mark first, the paperclip and mic inside it
        this.add_child(new St.Icon({icon_name: 'system-search-symbolic', style_class: 'stage-ask-search',
            y_align: Clutter.ActorAlign.CENTER}));
        for (const a of [this.field, this.clip, this.mic]) this.add_child(a);
    }

    // a Mantiq licence (stage/licence.js): without one the field only searches; the paperclip and mic are Mantiq's
    setMantiq(on) {
        this.hint.text = on ? 'Ask Mantiq, or search apps and files' : 'Search apps and files';
        this.field.accessible_name = on ? 'Ask Mantiq, or search apps, files and settings; or just start typing' : 'Search apps, files and settings';
        this.clip.visible = on;
        this.mic.visible = on;
    }

    // the words take what the search mark, the attach and mic buttons and the gaps leave of the bar's middle part
    setWidth(w) {
        this.field.width = Math.max(40, Math.floor(w - 2 * 30 - 30 - 3 * 4 - 12));
    }

    set listening(on) {
        if (on) this.mic.add_style_pseudo_class('checked');
        else this.mic.remove_style_pseudo_class('checked');
    }
});

// The time in the template's words ("Mon 30 Nov 10:43"), following GNOME's 12/24-hour switch; ticks with GNOME's
// own wall clock.
export const BarClock = GObject.registerClass(
class StageBarClock extends St.Label {
    _init(wallClock) {
        super._init({style_class: 'stage-bar-clock', y_align: Clutter.ActorAlign.CENTER});
        this._iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        wallClock?.connectObject('notify::clock', guard('takeover/items', () => this.sync()), this);
        this._iface.connectObject('changed::clock-format', guard('takeover/items', () => this.sync()), this);
        this.connect('destroy', guard('takeover/items', () => this._iface.disconnectObject(this)));
        this._short = false;
        this.sync();
    }

    // only the time ("10:43"): Mantiq's ask bar
    set short(v) {
        this._short = !!v;
        this.sync();
    }

    // the time over the day, right-aligned (the one bar's right end, 12 Dec)
    set stacked(v) {
        this._stacked = !!v;
        this.clutter_text.line_alignment = this._stacked ? Pango.Alignment.RIGHT : Pango.Alignment.LEFT;
        if (this._stacked) this.add_style_class_name('stacked');
        else this.remove_style_class_name('stacked');
        this.sync();
    }

    sync() {
        const d = GLib.DateTime.new_now_local();
        const t = {weekday: d.get_day_of_week() % 7, day: d.get_day_of_month(), month: d.get_month(),
            hour: d.get_hour(), minute: d.get_minute()}, format = this._iface.get_string('clock-format');
        if (this._stacked) {
            const {time, date} = clockLines(t, format);
            this.clutter_text.set_markup(`<span weight="600">${time}</span>\n<span size="small" weight="normal" fgalpha="66%">${date}</span>`);
            this.accessible_name = `${time}, ${date}`;
            return;
        }
        this.text = clockText(t, format, this._short);
    }
});
