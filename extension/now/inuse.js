// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// "Happening now" in Now: what apps are using right now (the screen being recorded
// or shared, the microphone, the camera, location), each as an amber card with Stop where GNOME can stop it. The
// same reading and stopping as the privacy lights beside the pill (focus/privacy.js): GNOME's own sources.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {VERTICAL} from '../compat.js';
import {readPrivacy, stopPrivacy} from '../focus/privacy.js';
import {lights} from '../lib/focus.js';
import {guard} from '../lib/guard.js';
import {N_, _, fmt} from '../lib/i18n.js';

// Translators: in Now's Happening now: what an app is using at this moment
const WORDS = {mic: N_('Microphone in use'), camera: N_('Camera in use'), location: N_('Location in use'), screen: N_('Screen')};

export const InUse = GObject.registerClass(
class StageInUse extends St.BoxLayout {
    _init() {
        super._init({style_class: 'stage-inuse', ...VERTICAL, visible: false, x_expand: true});
        this.read = readPrivacy;   // tests replace these: the headless session has no microphone or camera
        this.stop = stopPrivacy;
        this.list = [];
        const qs = Main.panel.statusArea.quickSettings;
        this._sources = [qs?._volumeInput, qs?._camera?._indicator, qs?._location?._indicator,
            Main.panel.statusArea.screenSharing, Main.panel.statusArea.screenRecording].filter(Boolean);
        for (const s of this._sources) s.connectObject('notify::visible', guard('now/inuse', () => this.sync()), this);
        this._control = qs?._volumeInput?._control;
        this._control?.connectObject('stream-added', guard('now/inuse', () => this.sync()), 'stream-removed', guard('now/inuse', () => this.sync()), this);
        this.connect('destroy', guard('now/inuse', () => {
            for (const s of this._sources) s.disconnectObject(this);
            this._control?.disconnectObject(this);
        }));
        this.sync();
    }

    sync() {
        let state = {};
        try {
            state = this.read();
        } catch {}
        this.list = lights(state);
        this.destroy_all_children();
        for (const l of this.list) {
            const row = new St.BoxLayout({style_class: 'stage-inuse-row'});
            row.add_child(new St.Icon({icon_name: l.icon, icon_size: 18, y_align: Clutter.ActorAlign.CENTER, style_class: 'stage-inuse-icon'}));
            const text = new St.BoxLayout({...VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
            const title = l.id === 'screen' ? (state.screen === 'recording' ? _('Recording the screen') : _('Sharing the screen'))
                : WORDS[l.id] ? _(WORDS[l.id]) : l.label;
            text.add_child(new St.Label({style_class: 'stage-inuse-title', text: title}));
            const who = new St.Label({style_class: 'stage-inuse-who', text: l.what});
            who.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            who.visible = l.what !== title && l.what !== _('In use');
            text.add_child(who);
            row.add_child(text);
            if (l.stop) {
                const b = new St.Button({style_class: 'stage-inuse-stop', label: l.stop, can_focus: true,
                    // Translators: a Stop button in Now's Happening now, read out: {action} (Stop) and {what} (Camera in use)
                    y_align: Clutter.ActorAlign.CENTER, accessible_name: fmt(_('{action}: {what}'), {action: l.stop, what: title})});
                b.privacyId = l.id;
                b.connect('clicked', guard('now/inuse', () => {this.stop(l.id); this.sync();}));
                row.add_child(b);
            }
            this.add_child(row);
        }
        this.visible = this.list.length > 0;
    }
});
