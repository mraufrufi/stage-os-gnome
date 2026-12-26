// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The update bar (19 Dec 2026, the design "Stage OS update bar"): when a newer Stage OS is ready, a thin blue strip
// rises from behind the top of the ask bar, as wide as the bar: "Stage OS 1.2.23 is ready", what's new scrolling
// slowly (the pointer on it stops it), What's new, Download and an arrow that folds it. Folded, a thin blue line stays
// along the top of the bar; a click opens the strip again. Download saves the file in Downloads and checks it; Open
// hands it to the computer's own installer. Stage OS never installs anything by itself.
// Blue, never the accent: amber is only for Mantiq's needs-you.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {VERTICAL} from '../compat.js';
import {stripRect} from '../lib/stage-update.js';
import {guard} from '../lib/guard.js';
import {_, fmt} from '../lib/i18n.js';

const G = 'now/update-bar';
const SPEED = 40;   // px a second, the scrolling notes

const rectOf = a => {
    const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
    return {x, y, w, h};
};
// Translators: a download's size in megabytes, e.g. "12.5 MB"
const mb = n => fmt(_('{size} MB'), {size: (n / 1048576).toFixed(n < 10485760 ? 1 : 0)});

export class UpdateBar {
    // update: the StageUpdate; onDownload(): what Download does (the extension's downloadStageUpdate); bar(): the ask
    // bar's surface (the takeover's one bar), else GNOME's panel
    constructor(update, {onDownload, bar} = {}) {
        this._update = update;
        this._barActor = bar ?? (() => null);
        this._onDownload = onDownload ?? (() => update.download());
        const lm = Main.layoutManager;

        // the strip
        this.actor = new St.BoxLayout({style_class: 'stage-upbar', reactive: true, visible: false, accessible_name: _('Stage OS update')});
        this.actor.connect('destroy', () => {this._destroyed = true;});   // the Shell quitting, without disable
        this.icon = new St.Icon({icon_name: 'software-update-available-symbolic', icon_size: 14, style_class: 'stage-upbar-icon',
            y_align: Clutter.ActorAlign.CENTER});
        this.title = new St.Label({style_class: 'stage-upbar-title', y_align: Clutter.ActorAlign.CENTER});
        // what's new, scrolling in a clipped box
        this.ticker = new St.Widget({style_class: 'stage-upbar-ticker', x_expand: true, clip_to_allocation: true, reactive: true,
            track_hover: true, y_align: Clutter.ActorAlign.CENTER});
        // it takes what is left of the strip, never the notes' own length
        this.ticker.min_width = 0;
        this.ticker.natural_width = 1;
        this.notesLine = new St.Label({style_class: 'stage-upbar-notes-line'});
        this.ticker.add_child(this.notesLine);
        this.ticker.connect('notify::hover', guard(G, () => this._hover()));
        this.ticker.connect('notify::allocation', guard(G, () => this._scrollLater()));
        // downloading / downloaded / failed, in place of the notes
        this.state = new St.Label({style_class: 'stage-upbar-state', x_expand: true, visible: false, y_align: Clutter.ActorAlign.CENTER});
        this.track = new St.Widget({style_class: 'stage-upbar-track', visible: false, y_align: Clutter.ActorAlign.CENTER,
            layout_manager: new Clutter.BinLayout()});
        this.fill = new St.Widget({style_class: 'stage-upbar-fill', x_align: Clutter.ActorAlign.START, y_expand: true});
        this.track.add_child(this.fill);

        const button = (label, name, fn, primary = false) => {
            const b = new St.Button({label, style_class: `stage-upbar-button${primary ? ' primary' : ''}`, can_focus: true,
                accessible_name: name, y_align: Clutter.ActorAlign.CENTER});
            b.connect('clicked', guard(G, fn));
            return b;
        };
        // Translators: a button on the update bar; it lists what is new in the newer Stage OS
        this.newsButton = button(_("What's new"), _("What's new in this Stage OS"), () => this.toggleNotes());
        // Translators: a button on the update bar; it downloads the newer Stage OS
        this.downloadButton = button(_('Download'), _('Download the new Stage OS'), () => this._onDownload(), true);
        // Translators: a button on the update bar; it stops the download
        this.cancelButton = button(_('Cancel'), _('Cancel the download'), () => update.cancelDownload());
        // Translators: a button on the update bar; it opens the downloaded file to install it
        this.openButton = button(_('Open'), _('Open the downloaded Stage OS to install it'), () => {
            update.openDownload();
            this.closeNotes();
        }, true);
        this.retryButton = button(_('Try again'), _('Download the new Stage OS again'), () => this._onDownload(), true);
        this.foldButton = new St.Button({style_class: 'stage-upbar-fold', can_focus: true, accessible_name: _('Fold the update bar'),
            child: new St.Icon({icon_name: 'pan-down-symbolic', icon_size: 14}), y_align: Clutter.ActorAlign.CENTER});
        this.foldButton.connect('clicked', guard(G, () => this.fold()));
        for (const a of [this.icon, this.title, this.ticker, this.state, this.track, this.newsButton, this.downloadButton,
            this.cancelButton, this.openButton, this.retryButton, this.foldButton])
            this.actor.add_child(a);

        // folded: the thin line along the bar's top
        this.line = new St.Button({style_class: 'stage-upbar-line', reactive: true, can_focus: true, visible: false,
            accessible_name: _('A new Stage OS is ready: open the update bar')});
        this.line.connect('clicked', guard(G, () => update.unskip()));

        // What's new, the whole list, just above the strip
        this.notes = new St.BoxLayout({style_class: 'stage-upbar-panel', ...VERTICAL, visible: false, reactive: true});
        this.notesHead = new St.Label({style_class: 'stage-upbar-panel-head'});
        this.notesList = new St.BoxLayout({...VERTICAL, style_class: 'stage-upbar-panel-list'});
        this.notes.add_child(this.notesHead);
        this.notes.add_child(this.notesList);
        this.notes.connect('key-press-event', guard(G, (a, e) => {
            if (e.get_key_symbol() !== Clutter.KEY_Escape) return Clutter.EVENT_PROPAGATE;
            this.closeNotes();
            return Clutter.EVENT_STOP;
        }));

        // behind the bar: its lower edge hidden under the bar's top. Not trackFullscreen: GNOME shows every such actor
        // again when the overview or a fullscreen window changes, which brought up an empty strip with all its buttons
        // when nothing was newer. sync() follows the panel's own visibility, so a fullscreen window hides it anyway.
        for (const a of [this.actor, this.line]) {
            lm.addChrome(a, {trackFullscreen: false});
            lm.uiGroup.set_child_below_sibling(a, lm.panelBox);
        }
        lm.addTopChrome(this.notes, {trackFullscreen: false});

        this._gone = new WeakSet();
        this._watched = [lm.panelBox, Main.panel];
        for (const a of this._watched)
            a.connectObject('notify::allocation', guard(G, () => this._placeLater()), 'notify::visible', guard(G, () => this.sync()),
                'notify::mapped', guard(G, () => this.sync()), this);
        lm.connectObject('monitors-changed', guard(G, () => this.sync()), this);
        Main.sessionMode.connectObject('updated', guard(G, () => this.sync()), this);
        St.Settings.get().connectObject('notify::enable-animations', guard(G, () => this._scrollLater()), this);
        this.sync();
    }

    get shown() {
        return this.actor.visible ? 'bar' : this.line.visible ? 'line' : null;
    }

    fold() {
        this.closeNotes();
        this._update.skip();
    }

    toggleNotes() {
        if (this.notes.visible) this.closeNotes(); else this.openNotes();
    }

    openNotes() {
        const a = this._update.available;
        if (!a?.notes?.length || !this.actor.visible) return;
        this.notesHead.text = fmt(_("What's new in Stage OS {version}"), {version: a.version});
        this.notesList.destroy_all_children();
        for (const n of a.notes) {
            const row = new St.BoxLayout({style_class: 'stage-upbar-panel-row'});
            row.add_child(new St.Label({text: '•', style_class: 'stage-upbar-panel-dot'}));
            const l = new St.Label({text: n, style_class: 'stage-upbar-panel-text', x_expand: true});
            l.clutter_text.line_wrap = true;
            row.add_child(l);
            this.notesList.add_child(row);
        }
        this.notes.show();
        this.newsButton.add_style_class_name('open');
        this._placeNotes();
        this.notes.grab_key_focus();
    }

    closeNotes() {
        this.notes.hide();
        this.newsButton.remove_style_class_name('open');
    }

    // everything from the update's state: called on each change (the extension's _stageUpdateChanged)
    sync() {
        const u = this._update, a = u.available;
        const anchor = this._anchor();
        const barUp = !!anchor?.visible && anchor.mapped && Main.layoutManager.panelBox.visible && !Main.sessionMode.isLocked;
        const dl = a && u.dl?.version === a.version ? u.dl : null;
        const open = !!a && barUp && (!a.quiet || dl?.state === 'downloading');
        this.actor.visible = open;
        this.line.visible = !!a && barUp && !open;
        if (!open) this.closeNotes();
        if (!a) return;
        const notes = a.notes ?? [];
        this.title.text = fmt(_('Stage OS {version} is ready'), {version: a.version});
        const text = notes.join('     ·     ');
        if (this.notesLine.text !== text) {
            this.notesLine.text = text;
            this._scrollLater();
        }
        const st = dl?.state ?? null;
        this.ticker.visible = !st && notes.length > 0;
        this.state.visible = !!st || !notes.length;
        this.newsButton.visible = notes.length > 0;
        this.downloadButton.visible = !st;
        this.cancelButton.visible = st === 'downloading';
        this.openButton.visible = st === 'done';
        this.retryButton.visible = st === 'failed';
        this.track.visible = st === 'downloading';
        this.actor.remove_style_class_name('failed');
        if (st === 'downloading') {
            this.state.text = dl.total ? fmt(_('Downloading… {got} of {total}'), {got: mb(dl.got), total: mb(dl.total)})
                : fmt(_('Downloading… {got}'), {got: mb(dl.got)});
            const f = dl.total ? Math.min(1, dl.got / dl.total) : 0;
            this.fill.set_width(Math.round(f * (this.track.width || 120)));
        } else if (st === 'done') {
            this.state.text = _('Downloaded. Open it to install, then log out and back in.');
        } else if (st === 'failed') {
            this.state.text = dl.why ?? _('The download did not finish. Try again.');
            this.actor.add_style_class_name('failed');
        } else if (!notes.length) {
            this.state.text = _('A newer Stage OS is ready to download.');
        }
        this._placeLater();
    }

    // the bar's surface while it lives (the takeover builds it again on some changes: a gone one is never touched)
    _anchor() {
        const one = this._barActor();
        if (!one || this._gone.has(one)) return Main.panel;
        if (!this._watched.includes(one)) {
            this._watched.push(one);
            one.connectObject('notify::allocation', guard(G, () => this._placeLater()), 'notify::mapped', guard(G, () => this.sync()),
                'destroy', () => {
                    this._gone.add(one);
                    this._watched = this._watched.filter(a => a !== one);
                    this._placeLater();
                }, this);
        }
        return one;
    }

    _bar() {
        const a = this._anchor();
        return a?.mapped ? rectOf(a) : null;
    }

    _place() {
        const bar = this._bar(), mon = Main.layoutManager.primaryMonitor;
        if (!bar || !mon) return;
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const monitor = {y: mon.y, h: mon.height};
        for (const [a, folded] of [[this.actor, false], [this.line, true]]) {
            const r = stripRect({bar, monitor, folded, h: 40 * scale, inset: 18 * scale, overlap: 8 * scale, line: 3 * scale});
            a.set_position(r.x, r.y);
            a.set_size(r.w, r.h);
            if (r.below) a.add_style_class_name('below'); else a.remove_style_class_name('below');
        }
        if (this.notes.visible) this._placeNotes();
    }

    _placeNotes() {
        const s = rectOf(this.actor);
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const w = Math.min(420 * scale, s.w);
        this.notes.set_width(w);
        const [, h] = this.notes.get_preferred_height(w);
        const below = this.actor.has_style_class_name('below');
        this.notes.set_position(Math.round(s.x + s.w - w), Math.round(below ? s.y + s.h + 8 * scale : s.y - h - 8 * scale));
    }

    _placeLater() {
        if (this._placeId) return;
        if (this._destroyed) return;
        this._placeId = GLib.idle_add(GLib.PRIORITY_DEFAULT, guard(G, () => {
            this._placeId = 0;
            if (!this._destroyed) this._place();
            return GLib.SOURCE_REMOVE;
        }));
    }

    // the notes scroll right to left, round and round; still when they fit, or with animations off
    _scrollLater() {
        if (this._scrollId) return;
        this._scrollId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, guard(G, () => {
            this._scrollId = 0;
            this._scroll();
            return GLib.SOURCE_REMOVE;
        }));
    }

    _scroll() {
        const l = this.notesLine;
        l.remove_all_transitions();
        l.set_width(-1);
        l.clutter_text.ellipsize = 0;
        const W = this.ticker.width, [, T] = l.get_preferred_width(-1);
        const [, H] = l.get_preferred_height(-1);
        l.set_position(0, Math.round(Math.max(0, (this.ticker.height - H) / 2)));
        this.scrolling = false;
        if (!(W > 0) || !this.ticker.visible || !this.actor.visible) {l.translation_x = 0; return;}
        if (T <= W || !St.Settings.get().enable_animations) {
            l.translation_x = 0;
            l.set_width(T <= W ? -1 : W);
            l.clutter_text.ellipsize = T <= W ? 0 : 3;
            return;
        }
        this.scrolling = true;
        const round = from => {
            l.translation_x = from;
            l.ease({translation_x: -T, duration: Math.round((from + T) / SPEED * 1000), mode: Clutter.AnimationMode.LINEAR,
                onComplete: () => {
                    if (this.scrolling && l.get_transition('translation-x') === null) round(W);
                }});
            if (this.ticker.hover) l.get_transition('translation-x')?.pause();
        };
        round(Math.min(W * 0.25, 80));
    }

    _hover() {
        const t = this.notesLine.get_transition('translation-x');
        if (!t) return;
        if (this.ticker.hover) t.pause(); else t.start();
        this.paused = this.ticker.hover;
    }

    destroy() {
        for (const id of [this._placeId, this._scrollId]) if (id) GLib.source_remove(id);
        this._destroyed = true;
        this._placeId = this._scrollId = 0;
        this.scrolling = false;
        const lm = Main.layoutManager;
        for (const a of this._watched) a.disconnectObject(this);
        this._watched = [];
        lm.disconnectObject(this);
        Main.sessionMode.disconnectObject(this);
        St.Settings.get().disconnectObject(this);
        this.notesLine.remove_all_transitions();
        for (const a of [this.actor, this.line, this.notes]) a.destroy();
    }
}
