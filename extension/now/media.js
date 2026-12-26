// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// What is playing, in Now's right column: every media
// player GNOME knows (MPRIS: Firefox, Spotify, Rhythmbox, a video in Chrome...) with its cover, title, artist, and
// previous / play-pause / next. A click on the title brings the player forward. Hidden while nothing can play.
//
// The players are GNOME's own: the same MprisSource GNOME's notification list uses (its media cards are not in
// Stage OS's panels since notifications left Now), so nothing is watched twice. GNOME 46 has no MprisSource: there
// this stays hidden.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Mpris from 'resource:///org/gnome/shell/ui/mpris.js';

import {VERTICAL} from '../compat.js';
import {guard} from '../lib/guard.js';
import {_, pgettext} from '../lib/i18n.js';

const button = (icon_name, accessible_name, onClick) => {
    const b = new St.Button({style_class: 'stage-media-button', can_focus: true, accessible_name,
        child: new St.Icon({icon_name, icon_size: 16}), y_align: Clutter.ActorAlign.CENTER});
    b.connect('clicked', guard('now/media', onClick));
    return b;
};

export const NowMedia = GObject.registerClass(
class StageNowMedia extends St.BoxLayout {
    _init({onRaise = null} = {}) {
        super._init({style_class: 'stage-now-media', ...VERTICAL, visible: false, x_expand: true});
        this._onRaise = onRaise;
        // (no caption of its own: Now's "Happening now" heads it)
        this._list = new St.BoxLayout({...VERTICAL, style_class: 'stage-now-media-list'});
        this.add_child(this._list);
        this._rows = new Map();   // player -> row
        this.connect('destroy', guard('now/media', () => this._unwatch()));
        this.source = Main.panel.statusArea.dateMenu?._messageList?._messageView?._mediaSource ??
            (Mpris.MprisSource ? (this._own = new Mpris.MprisSource()) : null);
    }

    get rows() {
        return [...this._rows.values()];
    }

    // the player source (GNOME's own; the tests give a recorded one)
    set source(s) {
        this._unwatch();
        this._source = s;
        if (!s) return;
        s.connectObject('player-added', guard('now/media', (src, p) => this._add(p)), 'player-removed', guard('now/media', (src, p) => this._remove(p)), this);
        for (const p of s.players ?? []) this._add(p);
    }

    get source() {
        return this._source;
    }

    _unwatch() {
        this._source?.disconnectObject(this);
        for (const p of this._rows.keys()) p.disconnectObject?.(this);
        this._rows.clear();
        this._list?.destroy_all_children();
    }

    _add(player) {
        if (this._rows.has(player)) return;
        const row = new St.BoxLayout({style_class: 'stage-media-row'});
        row.cover = new St.Bin({style_class: 'stage-media-cover', y_align: Clutter.ActorAlign.CENTER});
        row.add_child(row.cover);
        const text = new St.Button({style_class: 'stage-media-text', can_focus: true, x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        const box = new St.BoxLayout({...VERTICAL, x_expand: true});
        row.title = new St.Label({style_class: 'stage-media-title'});
        row.artist = new St.Label({style_class: 'stage-media-artist'});
        box.add_child(row.title);
        box.add_child(row.artist);
        text.set_child(box);
        text.connect('clicked', guard('now/media', () => {
            player.raise();
            this._onRaise?.();
        }));
        row.add_child(text);
        // Translators: a media player's buttons in Now: the previous track, play, the next track
        row.prev = button('media-skip-backward-symbolic', pgettext('media', 'Previous'), () => player.previous());
        row.play = button('media-playback-start-symbolic', _('Play'), () => player.playPause());
        row.play.add_style_class_name('main');
        row.next = button('media-skip-forward-symbolic', pgettext('media', 'Next'), () => player.next());
        for (const b of [row.prev, row.play, row.next]) row.add_child(b);
        row.player = player;
        this._rows.set(player, row);
        this._list.add_child(row);
        player.connectObject('changed', guard('now/media', () => this._update(row)), this);
        this._update(row);
        this.visible = !this._off;
    }

    // Settings › Add-ons › Media controls off: the rows stay ready, unseen
    set off(on) {
        this._off = !!on;
        this.visible = !this._off && this._rows.size > 0;
    }

    _remove(player) {
        const row = this._rows.get(player);
        if (!row) return;
        player.disconnectObject?.(this);
        this._rows.delete(player);
        row.destroy();
        this.visible = !this._off && this._rows.size > 0;
    }

    _update(row) {
        const p = row.player;
        const app = p.app;
        // Translators: a media player's line in Now when it names no track and no app
        row.title.text = p.trackTitle || app?.get_name?.() || _('Playing');
        row.artist.text = [(p.trackArtists ?? []).join(', '), app?.get_name?.()].filter(Boolean).join(' · ');
        const playing = p.status === 'Playing';
        row.play.child.icon_name = playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        row.play.accessible_name = playing ? _('Pause') : _('Play');
        if (playing) row.add_style_class_name('playing'); else row.remove_style_class_name('playing');
        for (const [b, can] of [[row.prev, p.canGoPrevious], [row.next, p.canGoNext]]) {
            b.reactive = !!can;
            b.opacity = can ? 255 : 90;
        }
        // the cover, else the player's own icon, else a note
        let gicon = null;
        if (p.trackCoverUrl) {
            try {
                gicon = new Gio.FileIcon({file: Gio.File.new_for_uri(p.trackCoverUrl)});
            } catch {}
        }
        gicon ??= app?.get_icon?.() ?? new Gio.ThemedIcon({name: 'audio-x-generic-symbolic'});
        row.cover.set_child(new St.Icon({gicon, icon_size: p.trackCoverUrl ? 40 : 24}));
    }
});
