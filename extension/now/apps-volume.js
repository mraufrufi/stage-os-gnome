// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Per-app volume in Now's controls: every app playing sound, with its own slider and mute, from GNOME's own mixer
// (the sound server's playback streams). Hidden while nothing plays.
import {VERTICAL} from '../compat.js';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Volume from 'resource:///org/gnome/shell/ui/status/volume.js';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';

import {appStreams, toVolume} from '../lib/sound.js';
import {guard} from '../lib/guard.js';
import {_, fmt} from '../lib/i18n.js';

// A stream read out for lib/sound.js
const readStream = (s, event) => ({id: s.get_id(), appId: s.get_application_id?.() ?? '', name: s.get_name?.() ?? '',
    description: s.get_description?.() ?? '', icon: s.get_icon_name?.() ?? '', volume: s.volume, muted: s.is_muted,
    event: s === event});

export const AppVolumes = GObject.registerClass(
class StageAppVolumes extends St.BoxLayout {
    _init() {
        super._init({style_class: 'stage-now-apps', ...VERTICAL, visible: false,
            x_expand: true});
        this.add_child(new St.Label({style_class: 'stage-now-apps-title', text: _('APPS PLAYING SOUND')}));
        this._list = new St.BoxLayout({...VERTICAL, style_class: 'stage-now-apps-list'});
        this.add_child(this._list);
        this.rows = [];
        this._ids = [];
        this.control = Volume.getMixerControl();
        this.connect('destroy', guard('now/apps-volume', () => this._unwatch()));
    }

    // the mixer (GNOME's own; the tests give a recorded one)
    get control() {
        return this._control;
    }

    set control(c) {
        this._unwatch();
        this._control = c;
        if (c) {
            for (const sig of ['stream-added', 'stream-removed', 'state-changed'])
                this._ids.push([c, c.connect(sig, () => this.sync())]);
        }
        this.sync();
    }

    _unwatch() {
        for (const [o, id] of this._ids) {
            try {
                o.disconnect(id);
            } catch {}
        }
        this._ids = [];
        this._streamIds?.forEach(([o, id]) => {
            try {
                o.disconnect(id);
            } catch {}
        });
        this._streamIds = [];
    }

    sync() {
        this._streamIds?.forEach(([o, id]) => {
            try {
                o.disconnect(id);
            } catch {}
        });
        this._streamIds = [];
        this._list.destroy_all_children();
        this.rows = [];
        const c = this._control;
        let streams = [];
        try {
            streams = c ? c.get_sink_inputs() : [];
        } catch {}
        const max = c?.get_vol_max_norm?.() ?? 65536;
        const event = c?.get_event_sink_input?.() ?? null;
        const byId = new Map(streams.map(s => [s.get_id(), s]));
        for (const a of appStreams(streams.map(s => readStream(s, event)), max)) {
            const s = byId.get(a.id);
            const row = this._row(a, s, max);
            this._list.add_child(row);
            this.rows.push(row);
        }
        this.visible = this.rows.length > 0;
    }

    _row(a, stream, max) {
        const row = new St.BoxLayout({style_class: 'stage-now-app', x_expand: true});
        row.streamId = a.id;
        row.appName = a.name;
        row.add_child(new St.Icon({icon_name: a.icon, style_class: 'stage-now-app-icon', y_align: Clutter.ActorAlign.CENTER}));
        const names = new St.BoxLayout({...VERTICAL, style_class: 'stage-now-app-names',
            y_align: Clutter.ActorAlign.CENTER});
        names.add_child(new St.Label({text: a.name, style_class: 'stage-now-app-name'}));
        if (a.sub) names.add_child(new St.Label({text: a.sub, style_class: 'stage-now-app-sub'}));
        row.add_child(names);
        const slider = row.slider = new Slider(a.muted ? 0 : a.level);
        slider.x_expand = true;
        slider.y_align = Clutter.ActorAlign.CENTER;
        // Translators: an app's own volume slider in Now, {app} its name
        slider.accessible_name = fmt(_('{app} volume'), {app: a.name});
        row.add_child(slider);
        const mute = row.mute = new St.Button({style_class: 'stage-now-app-mute', toggle_mode: true, checked: a.muted,
            // Translators: an app's mute button in Now, {app} its name
            can_focus: true, accessible_name: fmt(_('Mute {app}'), {app: a.name}), y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({icon_name: a.muted ? 'audio-volume-muted-symbolic' : 'audio-volume-high-symbolic'})});
        row.add_child(mute);
        let quiet = false;   // changes we make ourselves do not come back into the slider
        slider.connect('notify::value', guard('now/apps-volume', () => {
            if (quiet) return;
            stream.volume = toVolume(slider.value, max);
            stream.push_volume();
            if (stream.is_muted && slider.value > 0) stream.change_is_muted(false);
        }));
        mute.connect('clicked', guard('now/apps-volume', () => stream.change_is_muted(mute.checked)));
        const follow = () => {
            quiet = true;
            slider.value = stream.is_muted ? 0 : Math.min(1, stream.volume / max);
            mute.checked = stream.is_muted;
            mute.child.icon_name = stream.is_muted ? 'audio-volume-muted-symbolic' : 'audio-volume-high-symbolic';
            quiet = false;
        };
        for (const sig of ['notify::volume', 'notify::is-muted'])
            this._streamIds.push([stream, stream.connect(sig, follow)]);
        return row;
    }
});
