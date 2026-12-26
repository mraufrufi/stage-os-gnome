// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Focus modes: Do Not Disturb with a purpose. A mode turns on GNOME's own Do Not Disturb (show-banners), so GNOME
// holds the banners back and its switch in Now shows it; Work lets the apps on its list through. What was held back
// is counted on the bar's focus chip, and when the mode ends one notification says what came. GNOME's switch and
// the mode stay in step whichever one changes. Off: GNOME's switch goes back to what it was before the mode.
import Clutter from 'gi://Clutter';
import {activateNotification} from '../compat.js';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gvc from 'gi://Gvc';
import Gio from 'gi://Gio';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import * as Volume from 'resource:///org/gnome/shell/ui/status/volume.js';

import {MODES, chipText, criticalCard, current, endsAt, lets, parseBefore, quiet, summary, switchesOf} from '../lib/focus.js';
import {guard} from '../lib/guard.js';
import {_, ngettext, fmt} from '../lib/i18n.js';

const NOTIF = 'org.gnome.desktop.notifications';
export const FOCUS_ICON = 'weather-clear-night-symbolic';

// The chip in the bar while a mode is on: "Work · 3"; a click ends the mode.
export const FocusChip = GObject.registerClass(
class StageFocusChip extends St.Button {
    _init(onClick) {
        super._init({style_class: 'stage-focus-chip', can_focus: true, reactive: true, track_hover: true,
            y_align: Clutter.ActorAlign.CENTER, visible: false});
        const box = new St.BoxLayout({y_align: Clutter.ActorAlign.CENTER});
        box.add_child(new St.Icon({icon_name: FOCUS_ICON, style_class: 'stage-focus-chip-icon'}));
        this.text = new St.Label({y_align: Clutter.ActorAlign.CENTER});
        box.add_child(this.text);
        this.set_child(box);
        this.connect('clicked', guard('focus/focus', () => onClick()));
    }

    setText(text, held) {
        this.visible = !!text;
        this.text.text = text;
        const mode = text.split(' · ')[0];
        // Translators: the focus chip's name for screen readers: {mode} is the mode, {n} the notifications held back
        this.accessible_name = !text ? '' : held ? fmt(ngettext('{mode}: {n} held back. Click to end',
            '{mode}: {n} held back. Click to end', held), {mode, n: held}) : fmt(_('{mode}. Click to end'), {mode});
    }
});

export class Focus {
    constructor({settings, undo}) {
        this._settings = settings;
        this._undo = undo;
        this._notif = new Gio.Settings({schema_id: NOTIF});
        this.held = [];   // [{app, title}] what came while a mode was on and was held back
        this._timer = 0;
        this._tick = 0;
        this.onChanged = () => {};
        this.onCards = () => {};   // the critical notifications changed (the world's Needs you follows)
        this._keys = new WeakMap();
        this._nextKey = 1;
        this.switches = this._makeSwitches();
    }

    // GNOME switches a mode may set: read() as it is now (null: not on this computer), write(v) a value read
    // before, want(x) the value for the mode's plain one. The tests give recorders; the power mode and Bluetooth
    // are the system's, so the headless session never writes them.
    _makeSwitches() {
        const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        const color = new Gio.Settings({schema_id: 'org.gnome.settings-daemon.plugins.color'});
        const session = new Gio.Settings({schema_id: 'org.gnome.desktop.session'});
        const qs = () => Main.panel.statusArea.quickSettings;
        const power = () => qs()?._powerProfiles?.quickSettingsItems?.[0]?._proxy ?? null;
        const bt = () => qs()?._bluetooth?.quickSettingsItems?.[0]?._client ?? null;
        const mixer = () => {
            const c = Volume.getMixerControl();
            return c?.get_state?.() === Gvc.MixerControlState.READY ? c : null;
        };
        const sink = () => mixer()?.get_default_sink() ?? null;
        const source = () => mixer()?.get_default_source() ?? null;
        const scale = () => Main.brightnessManager?.globalScale ?? null;
        const headless = GLib.getenv('WAYLAND_DISPLAY') === 'stage-nested';
        const system = what => {
            if (headless) throw new Error(`the headless session does not change ${what}`);
        };
        const same = x => x;
        return {
            dark: {read: () => iface.get_string('color-scheme'), write: v => iface.set_string('color-scheme', v),
                want: on => (on ? 'prefer-dark' : 'default')},
            nightLight: {read: () => color.get_boolean('night-light-enabled'),
                write: v => color.set_boolean('night-light-enabled', v), want: same},
            awake: {read: () => session.get_uint('idle-delay'), write: v => session.set_uint('idle-delay', v),
                want: on => (on ? 0 : 300)},
            power: {read: () => power()?.ActiveProfile ?? null, want: same, write: v => {
                system('the power mode');
                const p = power();
                if (p) p.ActiveProfile = v;
            }},
            bluetooth: {read: () => bt()?.default_adapter_powered ?? null, want: same, write: v => {
                system('Bluetooth');
                const c = bt();
                if (c) c.default_adapter_powered = v;
            }},
            brightness: {read: () => scale()?.value ?? null, want: pct => pct / 100, write: v => {
                const s = scale();
                if (s) s.value = v;
            }},
            volume: {read: () => {
                const s = sink(), c = mixer();
                return s && c ? s.volume / c.get_vol_max_norm() : null;
            }, want: pct => pct / 100, write: v => {
                const s = sink(), c = mixer();
                if (!s || !c) return;
                s.volume = Math.round(v * c.get_vol_max_norm());
                s.push_volume();
            }},
            muted: {read: () => sink()?.is_muted ?? null, want: same, write: v => sink()?.change_is_muted(v)},
            micMuted: {read: () => source()?.is_muted ?? null, want: same, write: v => source()?.change_is_muted(v)},
        };
    }

    // Puts back the switches the last mode set, as they were before it.
    _restoreSwitches() {
        const before = parseBefore(this._settings.get_string('mode-switches-before'));
        for (const [k, v] of Object.entries(before)) {
            try {
                if (v !== null && v !== undefined) this.switches[k]?.write(v);
            } catch (e) {
                console.warn(`stage-world: focus: ${k} not put back: ${e.message}`);
            }
        }
        this._settings.set_string('mode-switches-before', '{}');
    }

    // Sets the switches this mode wants, keeping what they were.
    _applySwitches(mode) {
        this._restoreSwitches();
        const before = {};
        for (const [k, x] of switchesOf(mode)) {
            const sw = this.switches[k];
            try {
                const v = sw?.read();
                if (v === null || v === undefined) continue;
                before[k] = v;
                const want = sw.want(x);
                if (v !== want) sw.write(want);
            } catch (e) {
                console.warn(`stage-world: focus: ${k} not set: ${e.message}`);
            }
        }
        this._settings.set_string('mode-switches-before', JSON.stringify(before));
    }

    get mode() {
        return current(this._settings.get_string('focus-mode'), Number(this._settings.get_int64('focus-until')));
    }

    get until() {
        return Number(this._settings.get_int64('focus-until'));
    }

    get work() {
        return this._settings.get_strv('focus-work-apps');
    }

    enable() {
        const u = this._undo;
        // Work lets the apps on its list through, by GNOME's own per-app rule (the app's switch in Settings)
        const P = MessageTray.NotificationApplicationPolicy.prototype;
        const desc = Object.getOwnPropertyDescriptor(P, 'showBanners');
        const focus = this;
        if (desc?.get) {
            Object.defineProperty(P, 'showBanners', {
                configurable: true,
                get() {
                    const mode = focus.mode;
                    if (mode !== 'off' && MODES[mode].allow === 'work' && lets(mode, this.id, {work: focus.work}))
                        return this._settings.get_boolean('show-banners');
                    return desc.get.call(this);
                },
            });
            u.push(() => Object.defineProperty(P, 'showBanners', desc), 'the banner rule');
        }

        // count what is held back while a mode is on
        const watch = s => {
            if (s === this._source) return;
            s.connectObject('notification-added', guard('focus/focus', (src, n) => this._added(src, n)),
                'notification-removed', guard('focus/focus', () => this.onCards()), this);
        };
        Main.messageTray.getSources().forEach(watch);
        Main.messageTray.connectObject('source-added', guard('focus/focus', (t, s) => watch(s)), this);
        u.push(() => {
            Main.messageTray.disconnectObject(this);
            for (const s of Main.messageTray.getSources()) s.disconnectObject(this);
        }, 'held-back count');

        // GNOME's Do Not Disturb switch and the mode stay in step
        this._notif.connectObject('changed::show-banners', guard('focus/focus', () => {
            const on = this._notif.get_boolean('show-banners');
            if (on && quiet(this.mode) && !this._setting) this.set('off');
            else if (!on && this.mode === 'off' && !this._setting) this.set('dnd', {fromGnome: true});
        }), this);
        u.push(() => this._notif.disconnectObject(this), 'the Do Not Disturb switch');

        // a mode kept from before (a timed one only while its time is not over) comes back on
        const mode = this.mode;
        if (mode !== 'off') {
            this._apply(mode);
            this._applySwitches(mode);
        } else if (this._settings.get_string('focus-mode') !== 'off') {
            this._settings.set_string('focus-mode', 'off');   // a timed mode that ran out while off
        }
        u.push(() => {
            this._clearTimers();
            // GNOME's switch as it was before the mode; the mode itself is kept for the next time Stage OS is on
            if (this.mode !== 'off') this._setBanners(this._settings.get_boolean('focus-banners-before'));
            this._restoreSwitches();
            this._source?.destroy();
            this._source = null;
        }, 'focus mode');
    }

    // Turns a mode on (or 'off'). fromGnome: GNOME's own switch did it.
    set(mode, {fromGnome = false} = {}) {
        if (!MODES[mode]) return;
        const was = this.mode;
        if (was === 'off' && mode !== 'off')
            this._settings.set_boolean('focus-banners-before', fromGnome ? true : this._notif.get_boolean('show-banners'));
        this._settings.set_int64('focus-until', endsAt(mode));
        this._settings.set_string('focus-mode', mode);
        if (mode === 'off') {
            this._clearTimers();
            this._restoreSwitches();
            this._setBanners(true);
            const s = summary(was, this.held);
            this.held = [];
            if (s) this._notify(s);
        } else {
            this._apply(mode);
            this._applySwitches(mode);
        }
        this._changed();
    }

    _apply(mode) {
        // a quiet mode holds banners back; Travel leaves them as they were before any mode
        this._setBanners(quiet(mode) ? false : this._settings.get_boolean('focus-banners-before'));
        this._clearTimers();
        const until = this.until;
        if (until) {
            this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(0, until - Date.now()), guard('focus/focus', () => {
                this._timer = 0;
                this.set('off');
                return GLib.SOURCE_REMOVE;
            }));
            // the chip counts down
            this._tick = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 30, guard('focus/focus', () => {
                this._changed();
                return GLib.SOURCE_CONTINUE;
            }));
        }
        this._changed();
    }

    _setBanners(on) {
        if (this._notif.get_boolean('show-banners') === on) return;
        this._setting = true;
        try {
            this._notif.set_boolean('show-banners', on);
        } finally {
            this._setting = false;
        }
    }

    _clearTimers() {
        if (this._timer) GLib.source_remove(this._timer);
        if (this._tick) GLib.source_remove(this._tick);
        this._timer = this._tick = 0;
    }

    _added(source, n) {
        if (n.urgency === MessageTray.Urgency.CRITICAL) this.onCards();
        const mode = this.mode;
        if (mode === 'off' || n.urgency === MessageTray.Urgency.LOW || n.acknowledged) return;
        const critical = n.urgency === MessageTray.Urgency.CRITICAL;
        if (lets(mode, source.policy?.id ?? '', {critical, work: this.work})) return;
        this.held.push({app: source.title || _('An app'), title: n.title ?? ''});
        this._changed();
    }

    _notify({title, body}) {
        if (!this._source) {
            // Translators: the name focus modes' notifications come from
            this._source = new MessageTray.Source({title: _('Focus'), iconName: FOCUS_ICON});
            this._source.connect('destroy', guard('focus/focus', () => {
                this._source = null;
            }));
            Main.messageTray.add(this._source);
        }
        this._source.addNotification(new MessageTray.Notification({source: this._source, title, body}));
    }

    // ---------- critical notifications in Needs you ----------

    _critical() {
        const out = [];
        for (const s of Main.messageTray.getSources()) {
            for (const n of s.notifications ?? []) {
                if (n.urgency !== MessageTray.Urgency.CRITICAL) continue;
                if (!this._keys.has(n)) this._keys.set(n, this._nextKey++);
                out.push({n, key: this._keys.get(n), app: s.title, title: n.title, body: n.body,
                    at: n.datetime ? n.datetime.to_unix() * 1000 : Date.now()});
            }
        }
        return out;
    }

    // the cards for the world, newest first
    criticalCards() {
        return this._critical().sort((a, b) => b.at - a.at).map(x => criticalCard(x));
    }

    // a click on such a card opens the notification, as a click on its banner does
    openCritical(cardId) {
        const c = this._critical().find(x => `n:${x.key}` === cardId);
        if (c) activateNotification(c.n);
        return !!c;
    }

    // Dismiss on such a card: the notification goes, as its × in the list does (12 Dec)
    dismissCritical(cardId) {
        const c = this._critical().find(x => `n:${x.key}` === cardId);
        if (c) c.n.destroy(MessageTray.NotificationDestroyedReason.DISMISSED);
        return !!c;
    }

    get label() {
        return _(MODES[this.mode].label);
    }

    get chip() {
        return chipText(this.mode, this.held.length, this.until);
    }

    _changed() {
        this.onChanged();
    }
}
