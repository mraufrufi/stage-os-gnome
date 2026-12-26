// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Now's "Not usual": only the switches that differ from what the user usually has (or from what the mode on wants), each
// with Set back and Keep as usual. Hidden when everything is as usual. The switches are GNOME's own: Wi-Fi
// (NetworkManager), airplane mode (rfkill), Bluetooth, sound and microphone (the mixer), the power mode, Night
// Light and Dark Style. Wi-Fi, airplane mode, Bluetooth and the power mode are the system's: the headless session
// never writes them.
import {VERTICAL} from '../compat.js';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import Gvc from 'gi://Gvc';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Volume from 'resource:///org/gnome/shell/ui/status/volume.js';
import {getRfkillManager} from 'resource:///org/gnome/shell/ui/status/rfkill.js';

import {MODES, switchesOf} from '../lib/focus.js';
import {KNOB_IDS, firstUsual, notUsual, parseUsual} from '../lib/usual.js';
import {guard} from '../lib/guard.js';
import {_, fmt} from '../lib/i18n.js';

// GNOME's switches as plain values: read() (null: not on this computer) and write(v)
export function gnomeKnobs() {
    const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const color = new Gio.Settings({schema_id: 'org.gnome.settings-daemon.plugins.color'});
    const qs = () => Main.panel.statusArea.quickSettings;
    // NetworkManager's client as GNOME's network indicator holds it, when this computer has Wi-Fi
    const nm = () => {
        const c = qs()?._network?._client;
        return c?.get_devices?.().some(d => d.get_device_type?.() === 2 /* NM.DeviceType.WIFI */) ? c : null;
    };
    const bt = () => qs()?._bluetooth?.quickSettingsItems?.[0]?._client ?? null;
    const power = () => qs()?._powerProfiles?.quickSettingsItems?.[0]?._proxy ?? null;
    const mixer = () => {
        const c = Volume.getMixerControl();
        return c?.get_state?.() === Gvc.MixerControlState.READY ? c : null;
    };
    const headless = GLib.getenv('WAYLAND_DISPLAY') === 'stage-nested';
    const system = what => {
        if (headless) throw new Error(`the headless session does not change ${what}`);
    };
    return {
        wifi: {read: () => nm()?.wireless_enabled ?? null,
            write: v => {
                system('Wi-Fi');
                nm().wireless_enabled = v;
            }},
        airplane: {read: () => {
            const r = getRfkillManager();
            return r?.show_airplane_mode ? r.airplane_mode : null;
        }, write: v => {
            system('airplane mode');
            getRfkillManager().airplane_mode = v;
        }},
        bluetooth: {read: () => bt()?.default_adapter_powered ?? null, write: v => {
            system('Bluetooth');
            bt().default_adapter_powered = v;
        }},
        muted: {read: () => mixer()?.get_default_sink()?.is_muted ?? null,
            write: v => mixer()?.get_default_sink()?.change_is_muted(v)},
        micMuted: {read: () => mixer()?.get_default_source()?.is_muted ?? null,
            write: v => mixer()?.get_default_source()?.change_is_muted(v)},
        power: {read: () => power()?.ActiveProfile ?? null, write: v => {
            system('the power mode');
            power().ActiveProfile = v;
        }},
        nightLight: {read: () => color.get_boolean('night-light-enabled'),
            write: v => color.set_boolean('night-light-enabled', v)},
        dark: {read: () => iface.get_string('color-scheme') === 'prefer-dark',
            write: v => iface.set_string('color-scheme', v ? 'prefer-dark' : 'default')},
        nightAuto: () => color.get_boolean('night-light-schedule-automatic'),
    };
}

export const NotUsual = GObject.registerClass(
class StageNotUsual extends St.BoxLayout {
    // settings: ours (the usual state is kept in `usual`)
    _init(settings) {
        super._init({style_class: 'stage-usual', ...VERTICAL, visible: false,
            x_expand: true});
        this._settings = settings;
        // Translators: a section caption in Now: the switches that are not as the user usually has them
        this.add_child(new St.Label({style_class: 'stage-now-apps-title', text: _('NOT USUAL')}));
        // nothing out of the ordinary: one quiet line
        this._calm = new St.Label({style_class: 'stage-usual-calm', text: _('Everything as usual.')});
        this.add_child(this._calm);
        this._list = new St.BoxLayout({...VERTICAL, style_class: 'stage-usual-list'});
        this.add_child(this._list);
        this.knobs = gnomeKnobs();
        this.mode = () => 'off';
        this.rows = [];
    }

    _now() {
        const now = {};
        for (const k of KNOB_IDS) {
            try {
                now[k] = this.knobs[k]?.read() ?? null;
            } catch {
                now[k] = null;
            }
        }
        return now;
    }

    _usual(now) {
        let usual = parseUsual(this._settings.get_string('usual'));
        if (!Object.keys(usual).length && this.mode() === 'off') {
            // the first time: what the laptop looks like now is usual
            usual = firstUsual(now);
            this._settings.set_string('usual', JSON.stringify(usual));
        }
        return usual;
    }

    sync() {
        const now = this._now(), usual = this._usual(now), mode = this.mode();
        const rows = notUsual(now, usual, Object.fromEntries(switchesOf(mode)),
            {modeLabel: _(MODES[mode]?.label), nightAuto: this.knobs.nightAuto?.() ?? false});
        this._list.destroy_all_children();
        this.rows = rows;
        for (const r of rows) {
            const row = new St.BoxLayout({style_class: 'stage-usual-row', x_expand: true});
            row.knob = r.k;
            row.add_child(new St.Label({text: r.line, style_class: 'stage-usual-line', x_expand: true,
                y_align: Clutter.ActorAlign.CENTER}));
            // Translators: a button in Now's "Not usual": puts the switch back as usual
            const back = new St.Button({label: _('Set back'), style_class: 'stage-usual-button', can_focus: true,
                // Translators: {setting} like Wi-Fi, {state} like on
                accessible_name: fmt(_('Set {setting} back to {state}'), {setting: r.label, state: r.want})});
            back.connect('clicked', guard('now/usual', () => this.setBack(r.k)));
            row.add_child(back);
            row.back = back;
            if (!r.byMode) {
                // Translators: a button in Now's "Not usual": what the switch is now becomes the usual
                const keep = new St.Button({label: _('Keep as usual'), style_class: 'stage-usual-button', can_focus: true,
                    // Translators: {setting} like Wi-Fi, {state} like off
                    accessible_name: fmt(_('Keep {setting} {state} as usual'), {setting: r.label, state: r.now})});
                keep.connect('clicked', guard('now/usual', () => this.keep(r.k)));
                row.add_child(keep);
                row.keep = keep;
            }
            this._list.add_child(row);
        }
        this._calm.visible = rows.length === 0;
        this._list.visible = rows.length > 0;
        this.visible = rows.length > 0;
    }

    // a switch back to what is usual (or what the mode wants)
    setBack(k) {
        const now = this._now(), mode = this.mode();
        const want = Object.fromEntries(switchesOf(mode))[k] ?? parseUsual(this._settings.get_string('usual'))[k];
        if (want === undefined || now[k] === want) return this.sync();
        try {
            this.knobs[k].write(want);
        } catch (e) {
            console.warn(`stage-world: not usual: ${k} not set back: ${e.message}`);
        }
        // the switch's own change may come a moment later (a D-Bus round)
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, guard('now/usual', () => {
            if (this.get_stage()) this.sync();
            return GLib.SOURCE_REMOVE;
        }));
        return this.sync();
    }

    // what it is now becomes usual
    keep(k) {
        const now = this._now();
        if (now[k] === null) return;
        this._settings.set_string('usual', JSON.stringify({...parseUsual(this._settings.get_string('usual')), [k]: now[k]}));
        this.sync();
    }
});
