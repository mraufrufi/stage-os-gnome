// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The welcome or what's-new card (lib/welcome.js says which, and its slides): over the world, the screen dimmed, in
// the middle of the primary monitor. A picture, the slide's title and words, its place as dots; Back and Next, and on
// the last slide Finish (Start using Stage OS on the welcome), which closes it for good. It holds the keyboard while it
// is up: ← and → move, Enter goes on. No skip: the user asked that it be gone through to the end.
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {VERTICAL} from '../compat.js';
import {guard} from '../lib/guard.js';
import {_, fmt, pgettext} from '../lib/i18n.js';

const G = 'takeover/welcome-card';
const PIC_W = 680, PIC_H = 300;

export class WelcomeCard {
    // kind 'welcome' | 'news'; slides from lib/welcome.js; dir the extension's folder (its welcome/ pictures)
    constructor({kind, slides, version, dir, onFinish}) {
        this.kind = kind;
        this._slides = slides;
        this._version = version;
        this._dir = dir;
        this._onFinish = onFinish;
        this.index = 0;
        this._grab = null;
        this._build();
    }

    get shown() {
        if (!this.actor) return null;
        return {kind: this.kind, index: this.index, count: this._slides.length, tag: this._tag.text, title: this._title.text,
            text: this._text.text, back: this._back.visible, next: this._next.label, picture: this._slides[this.index].picture};
    }

    _build() {
        // the whole screen, dimmed; it takes the pointer, so nothing under it is clicked by mistake
        this.actor = new St.Widget({style_class: 'stage-welcome-shade', reactive: true, layout_manager: new Clutter.BinLayout()});
        this.card = new St.BoxLayout({style_class: 'stage-welcome', ...VERTICAL, reactive: true,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
            accessible_name: this.kind === 'welcome' ? _('Welcome to Stage OS') : fmt(_('What’s new in Stage OS {version}'), {version: this._version})});
        this.actor.add_child(this.card);
        // the picture, with the card's place written over its corner
        const top = new St.Widget({style_class: 'stage-welcome-top', width: PIC_W, height: PIC_H});
        this._pic = new St.Widget({style_class: 'stage-welcome-pic', width: PIC_W, height: PIC_H});
        top.add_child(this._pic);
        this._tag = new St.Label({style_class: 'stage-welcome-tag'});
        this._tag.set_position(16, 14);
        top.add_child(this._tag);
        this.card.add_child(top);
        const words = new St.BoxLayout({style_class: 'stage-welcome-words', ...VERTICAL});
        this._title = new St.Label({style_class: 'stage-welcome-title'});
        this._title.clutter_text.line_wrap = true;
        this._text = new St.Label({style_class: 'stage-welcome-text'});
        this._text.clutter_text.line_wrap = true;
        this._text.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        words.add_child(this._title);
        words.add_child(this._text);
        this.card.add_child(words);
        const foot = new St.BoxLayout({style_class: 'stage-welcome-foot', x_expand: true});
        this._dots = new St.BoxLayout({style_class: 'stage-welcome-dots', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        for (let i = 0; i < this._slides.length; i++) this._dots.add_child(new St.Widget({style_class: 'stage-welcome-dot', y_align: Clutter.ActorAlign.CENTER}));
        foot.add_child(this._dots);
        // Translators: the welcome or what's-new card: the previous slide
        this._back = new St.Button({style_class: 'stage-welcome-button', label: _('Back'), can_focus: true, reactive: true, track_hover: true});
        this._back.connect('clicked', guard(G, () => this.go(-1)));
        this._next = new St.Button({style_class: 'stage-welcome-button primary', can_focus: true, reactive: true, track_hover: true});
        this._next.connect('clicked', guard(G, () => this.go(1)));
        foot.add_child(this._back);
        foot.add_child(this._next);
        this.card.add_child(foot);
        this.actor.connect('key-press-event', guard(G, (a, e) => {
            const k = e.get_key_symbol();
            const rtl = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL;
            if (k === Clutter.KEY_Left || k === Clutter.KEY_Right) {
                this.go((k === Clutter.KEY_Right) !== rtl ? 1 : -1);
                return Clutter.EVENT_STOP;
            }
            if (k === Clutter.KEY_Return || k === Clutter.KEY_KP_Enter) {
                // the focused button (Back or Next) does what it says; nothing focused, Enter goes on
                const f = global.stage.get_key_focus();
                if (f === this._back) this.go(-1);
                else this.go(1);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        }));
        this._show();
    }

    // one step back or on; on past the last slide: finished
    go(d) {
        const i = this.index + d;
        if (i < 0) return;
        if (i >= this._slides.length) {
            this.finish();
            return;
        }
        this.index = i;
        this._show();
    }

    _show() {
        const s = this._slides[this.index], n = this._slides.length, last = this.index === n - 1;
        const file = this._dir?.get_child('welcome')?.get_child(s.picture);
        this._pic.set_style(file?.query_exists(null) ? `background-image: url("${file.get_uri()}");` : '');
        this._tag.text = (this.kind === 'welcome'
            // Translators: over the welcome card's picture: which slide this is ("Welcome · 2 of 6"), in capitals as shown
            ? fmt(_('Welcome · {n} of {total}'), {n: this.index + 1, total: n})
            // Translators: over the what's-new card's picture ("What's new in 1.2.30 · 2 of 4"), in capitals as shown
            : fmt(_('What’s new in {version} · {n} of {total}'), {version: this._version, n: this.index + 1, total: n})).toUpperCase();
        this._title.text = _(s.title);
        this._text.text = _(s.text);
        this._dots.get_children().forEach((d, i) => d[i === this.index ? 'add_style_class_name' : 'remove_style_class_name']('on'));
        this._back.visible = this.index > 0;
        this._next.label = last
            // Translators: the welcome card's last button (after the first install, after an update): it closes the card for good
            ? (this.kind === 'welcome' ? _('Start using Stage OS') : _('Finish'))
            // Translators: the welcome card's button to the next slide
            : pgettext('button', 'Next');
        this._next.accessible_name = this._next.label;
        if (this.actor.mapped) this._next.grab_key_focus();
    }

    open() {
        Main.layoutManager.addTopChrome(this.actor);
        this._place();
        Main.layoutManager.connectObject('monitors-changed', guard(G, () => this._place()), this);
        this._grab = Main.pushModal(this.actor);
        this.actor.opacity = 0;
        this.actor.ease({opacity: 255, duration: 200, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        this._next.grab_key_focus();
    }

    _place() {
        const m = Main.layoutManager.primaryMonitor;
        if (!m) return;
        this.actor.set_position(m.x, m.y);
        this.actor.set_size(m.width, m.height);
    }

    finish() {
        const done = this._onFinish;
        this.destroy();
        done?.();
    }

    destroy() {
        if (!this.actor) return;
        Main.layoutManager.disconnectObject(this);
        if (this._grab) Main.popModal(this._grab);
        this._grab = null;
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
        this.actor = null;
    }
}
