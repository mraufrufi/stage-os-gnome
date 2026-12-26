// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Privacy lights: whenever an app has the microphone, the camera, location or the screen, a light shows in the bar
// beside Now's pill; a click lists who has what, with Stop where GNOME can stop it. Never optional, as in the
// template. Everything is read from what GNOME already tracks (its own privacy indicators' sources): the sound
// server's recording streams, Shell's camera monitor, GNOME's GeoClue agent, its screen sharing and recording.
import {VERTICAL} from '../compat.js';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

import {lights} from '../lib/focus.js';
import {guard} from '../lib/guard.js';
import {_, fmt} from '../lib/i18n.js';

// apps that only show the input level (GNOME skips them too)
const LEVEL_ONLY = ['org.gnome.VolumeControl', 'org.PulseAudio.pavucontrol'];

// What is in use now, read from GNOME: {mic: [names], camera, location, screen}
export function readPrivacy() {
    const qs = Main.panel.statusArea.quickSettings;
    const state = {mic: [], camera: false, location: false, screen: null};
    try {
        const control = qs?._volumeInput?._control;
        state.mic = (control?.get_source_outputs() ?? [])
            .filter(o => !LEVEL_ONLY.includes(o.get_application_id()))
            .map(o => o.get_name() || o.get_application_id() || _('An app'));
    } catch {}
    try {
        const cm = qs?._camera?._cameraMonitor;
        state.camera = !!(cm?.cameras_in_use ?? cm?.camerasInUse);
    } catch {}
    try {
        state.location = !!qs?._location?._agent?.in_use;
    } catch {}
    try {
        if (Main.screenshotUI?.screencast_in_progress) state.screen = 'recording';
        else if (Main.panel.statusArea.screenSharing?.visible) state.screen = 'sharing';
    } catch {}
    return state;
}

// Stops one kind of use, the way GNOME's own controls do. Returns whether it could.
export function stopPrivacy(id) {
    const qs = Main.panel.statusArea.quickSettings;
    switch (id) {
    case 'mic': {
        const outs = qs?._volumeInput?._control?.get_source_outputs() ?? [];
        outs.filter(o => !LEVEL_ONLY.includes(o.get_application_id())).forEach(o => o.change_is_muted(true));
        return outs.length > 0;
    }
    case 'location': {
        const agent = qs?._location?._agent;
        if (!agent) return false;
        agent.enabled = false;   // GNOME's Location Services switch
        return true;
    }
    case 'screen':
        if (Main.screenshotUI?.screencast_in_progress) {
            Main.screenshotUI.stopScreencast();
            return true;
        }
        Main.panel.statusArea.screenSharing?._stopSharing?.();
        return true;
    }
    return false;
}

export const PrivacyLights = GObject.registerClass(
class StagePrivacyLights extends PanelMenu.Button {
    _init() {
        super._init(0.5, _('Privacy'), false);
        this.add_style_class_name('stage-privacy');
        this._box = new St.BoxLayout({style_class: 'stage-privacy-lights', y_align: Clutter.ActorAlign.CENTER});
        this.add_child(this._box);
        this.menu.box.add_style_class_name('stage-privacy-menu');
        this.read = readPrivacy;   // tests replace these: the headless session has no microphone or camera
        this.stop = stopPrivacy;
        this.list = [];
        this.sync();
    }

    sync() {
        this.list = lights(this.read());
        this.visible = this.list.length > 0;
        this._box.destroy_all_children();
        for (const l of this.list) {
            const i = new St.Icon({icon_name: l.icon, style_class: `system-status-icon stage-privacy-light ${l.id}`});
            this._box.add_child(i);
        }
        // Translators: the privacy lights' name for screen readers: {uses} is "Microphone, Firefox; Camera, In use"
        this.accessible_name = this.list.length ? fmt(_('In use: {uses}'), {uses: this.list.map(l => `${l.label}, ${l.what}`).join('; ')}) : '';
        this._fill();
        if (!this.visible && this.menu.isOpen) this.menu.close();
    }

    // GNOME's own privacy indicators already follow the sound server, the camera, GeoClue and the screen: the
    // lights follow them
    watch() {
        const qs = Main.panel.statusArea.quickSettings;
        const sources = [qs?._volumeInput, qs?._camera?._indicator, qs?._location?._indicator,
            Main.panel.statusArea.screenSharing, Main.panel.statusArea.screenRecording].filter(Boolean);
        for (const s of sources) s.connectObject('notify::visible', guard('focus/privacy', () => this.sync()), this);
        const control = qs?._volumeInput?._control;
        control?.connectObject('stream-added', guard('focus/privacy', () => this.sync()), 'stream-removed', guard('focus/privacy', () => this.sync()), this);
        this.connect('destroy', guard('focus/privacy', () => {
            for (const s of sources) s.disconnectObject(this);
            control?.disconnectObject(this);
        }));
        this.sync();
    }

    _fill() {
        this.menu.box.destroy_all_children();
        const head = new St.Label({style_class: 'stage-privacy-head', text: _('In use now')});
        this.menu.box.add_child(head);
        for (const l of this.list) {
            const row = new St.BoxLayout({style_class: 'stage-privacy-row'});
            row.add_child(new St.Icon({icon_name: l.icon, icon_size: 18, y_align: Clutter.ActorAlign.CENTER}));
            const text = new St.BoxLayout({...VERTICAL, x_expand: true,
                y_align: Clutter.ActorAlign.CENTER});
            const who = new St.Label({style_class: 'stage-privacy-who', text: l.what});
            who.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            text.add_child(who);
            text.add_child(new St.Label({style_class: 'stage-privacy-what', text: l.label}));
            row.add_child(text);
            if (l.stop) {
                const b = new St.Button({style_class: 'stage-privacy-stop', label: l.stop, can_focus: true,
                    y_align: Clutter.ActorAlign.CENTER, accessible_name: fmt(_('{action}: {what}'), {action: l.stop, what: l.label})});
                b.privacyId = l.id;
                b.connect('clicked', guard('focus/privacy', () => {
                    this.stop(l.id);
                    this.sync();
                }));
                row.add_child(b);
            } else {
                row.add_child(new St.Label({style_class: 'stage-privacy-what', text: _('Close the app to stop'),
                    y_align: Clutter.ActorAlign.CENTER}));
            }
            this.menu.box.add_child(row);
        }
    }
});
