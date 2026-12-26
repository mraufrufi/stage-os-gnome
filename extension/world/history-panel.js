// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// History as a window like Settings (18 Dec, docs/design/history-window.html): the days in a side list (Today,
// Yesterday, this week's weekdays, then dates), the chosen day's conversation beside it, Find in this day and Search
// every day, Copy and Ask again on a message, a card's tag flies to the card, and Continue in the Ask bar. It reads
// only Mantiq's GET /history (the last 14 days) and sends nothing: Ask again and Continue only put words in the Ask
// bar, where nothing goes until Enter.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {VERTICAL} from '../compat.js';
import {guard} from '../lib/guard.js';
import {_, ngettext, fmt} from '../lib/i18n.js';
import {dayTitle, findParts, historyView} from '../lib/topbar.js';
import {withArrows} from './scroll-arrows.js';

const W = 'world/history-panel';
const MANTIQ_ICON = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_child('icons/mantiq.svg');
const label = (text, style_class, props = {}) => {
    const l = new St.Label({text, style_class, y_align: Clutter.ActorAlign.CENTER, ...props});
    l.clutter_text.ellipsize = 0;   // times and names are short: never cut
    return l;
};
const wrapped = (text, style_class, props = {}) => {
    const l = label(text, style_class, props);
    l.clutter_text.line_wrap = true;
    l.clutter_text.ellipsize = 0;
    return l;
};
const MARK = '<span background="#FFE08A" foreground="#14141B">';
const marked = parts => parts.map(([t, hit]) => (hit ? `${MARK}${GLib.markup_escape_text(t, -1)}</span>` : GLib.markup_escape_text(t, -1))).join('');

export const HistoryPanel = GObject.registerClass(
class StageHistoryPanel extends St.BoxLayout {
    // opts: {read(day) -> Promise<GET /history answer>, ask(text), flyToCard(id), close()}
    _init(opts) {
        super._init({style_class: 'stage-settings stage-history-window', reactive: true, visible: false, clip_to_allocation: true});
        this.stageOwnInput = true;
        this._opts = opts;
        this.view = null;          // the day shown, as historyView() reads it (for the tests)
        this._days = [];           // the side list's days, as the first answer named them
        this._cache = new Map();   // day -> answer, while the window is open
        this._find = '';           // the word found in the day shown
        this._search = '';         // the word looked for in every day
        this._hits = null;         // day -> how many times, while searching every day

        // ---- the side list ----
        const navCol = new St.BoxLayout({style_class: 'stage-settings-nav', ...VERTICAL, y_expand: true, x_expand: false});
        navCol.add_child(label('MANTIQ', 'stage-settings-eyebrow'));
        // Translators: the History window's title: the conversations with Mantiq, day by day
        navCol.add_child(label(_('History'), 'stage-settings-title'));
        this._searchEntry = new St.Entry({style_class: 'stage-settings-search', hint_text: _('Search every day'), can_focus: true, x_expand: true,
            accessible_name: _('Search every day'), primary_icon: new St.Icon({icon_name: 'system-search-symbolic', icon_size: 14})});
        this._searchEntry.clutter_text.connect('text-changed', guard(W, () => this._searchSoon()));
        navCol.add_child(this._searchEntry);
        this._navScroll = new St.ScrollView({style_class: 'stage-settings-navscroll', y_expand: true, x_expand: false,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.EXTERNAL, overlay_scrollbars: true});
        this._nav = new St.BoxLayout({style_class: 'stage-settings-navlist', ...VERTICAL, x_expand: true});
        this._navScroll.set_child(this._nav);
        const arrows = withArrows(this._navScroll, W);
        arrows.up.accessible_name = _('More days above');
        arrows.down.accessible_name = _('More days below');
        navCol.add_child(arrows.wrap);
        // Translators: two lines under History's list of days
        const foot = label(_('Kept by Mantiq on this computer\nLast 14 days'), 'stage-settings-version stage-history-foot');
        foot.clutter_text.line_wrap = true;
        navCol.add_child(foot);
        this.add_child(navCol);

        // ---- the day ----
        const main = new St.BoxLayout({style_class: 'stage-settings-main', ...VERTICAL, x_expand: true, y_expand: true});
        const head = new St.BoxLayout({style_class: 'stage-settings-head'});
        const words = new St.BoxLayout({...VERTICAL, x_expand: true});
        this._title = label(_('History'), 'stage-settings-h2');
        this._line = label('', 'stage-settings-line');
        words.add_child(this._title);
        words.add_child(this._line);
        head.add_child(words);
        this._findEntry = new St.Entry({style_class: 'stage-settings-search stage-history-find', hint_text: _('Find in this day'), can_focus: true,
            accessible_name: _('Find in this day'), y_align: Clutter.ActorAlign.START,
            primary_icon: new St.Icon({icon_name: 'edit-find-symbolic', icon_size: 14})});
        this._findEntry.clutter_text.connect('text-changed', guard(W, () => {this._find = this._findEntry.text.trim(); this._paintDay(true);}));
        head.add_child(this._findEntry);
        const from = new St.BoxLayout({style_class: 'stage-settings-from', y_align: Clutter.ActorAlign.START});
        from.add_child(new St.Icon({style_class: 'stage-settings-mantiq-mark', gicon: new Gio.FileIcon({file: MANTIQ_ICON})}));
        const fromName = label('MANTIQ', 'stage-settings-fromname');
        fromName.clutter_text.ellipsize = 0;
        from.add_child(fromName);
        head.add_child(from);
        const close = new St.Button({style_class: 'stage-settings-close', can_focus: true, reactive: true, accessible_name: _('Close History'),
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 16}), y_align: Clutter.ActorAlign.START});
        close.connect('clicked', guard(W, () => this.close()));
        head.add_child(close);
        main.add_child(head);
        this._scroll = new St.ScrollView({style_class: 'stage-settings-scroll', x_expand: true, y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC, overlay_scrollbars: true});
        this._body = new St.BoxLayout({style_class: 'stage-history-body', ...VERTICAL, x_expand: true});
        this._scroll.set_child(this._body);
        main.add_child(this._scroll);
        this._tail = new St.BoxLayout({style_class: 'stage-history-tail', x_expand: true});
        this._tail.add_child(label(_('Carry on where you left off:'), 'stage-history-hint'));
        this._tail.add_child(this._button(_('Continue in the Ask bar'), () => this._continue(), _('Continue in the Ask bar')));
        this._tail.add_child(new St.Widget({x_expand: true}));
        // Translators: History's keys: the arrow keys change the day, Ctrl F finds, Esc closes; keep the key names
        this._tail.add_child(label(_('↑ ↓ days · Ctrl F find · Esc close'), 'stage-history-hint'));
        main.add_child(this._tail);
        this.add_child(main);

        this.connect('key-press-event', guard(W, (a, e) => this._onKey(e)));
        this.connect('destroy', guard(W, () => {
            if (this._searchId) GLib.source_remove(this._searchId);
            this._searchId = 0;
            this._token = -1;
        }));
    }

    get open() {return this.visible;}

    // opened from the History button: Today (or the day named), newest message in view
    async openAt(day = '') {
        this._cache = new Map();
        this._days = [];
        this._hits = null;
        this._search = this._find = '';
        this._searchEntry.text = '';
        this._findEntry.text = '';
        this.show();
        this.grab_key_focus();
        await this.showDay(day);
    }

    close() {
        if (!this.visible) return;
        this.hide();
        this._opts.close?.();
    }

    async _read(day) {
        if (this._cache.has(day)) return this._cache.get(day);
        const data = await this._opts.read(day);
        this._cache.set(day, data);
        if (!day && data?.day) this._cache.set(data.day, data);
        return data;
    }

    async showDay(day = '') {
        const token = this._token = (this._token ?? 0) + 1;
        let data = null;
        try {
            data = await this._read(day);
        } catch (e) {
            console.warn(`stage-world: /history: ${e.message}`);
        }
        if (token !== this._token || !this.visible) return;
        this._reached = !!data;
        this.view = historyView(data);
        if (!this._days.length || !this._days.some(d => d.day === this.view.day)) this._days = this.view.days;
        this._paintNav();
        this._paintDay(false);
    }

    _paintNav() {
        this._nav.destroy_all_children();
        const days = this._hits ? this._days.filter(d => this._hits.get(d.day)) : this._days;
        let group = null;
        // Translators: Search every day found nothing; {words} is what the user typed
        if (this._hits && !days.length) this._nav.add_child(wrapped(this._searching ? _('Looking…') : fmt(_('No day has “{words}”.'), {words: this._search}), 'stage-settings-navnote'));
        for (const d of days) {
            if (d.group !== group && !this._hits) {
                group = d.group;
                this._nav.add_child(label(group.toUpperCase(), 'stage-settings-eyebrow stage-history-group'));
            }
            const b = new St.Button({style_class: 'stage-settings-navitem', can_focus: true, reactive: true, x_expand: true,
                accessible_name: `${d.label}${d.note ? ` ${d.note}` : ''}`});
            const row = new St.BoxLayout({x_expand: true});
            row.add_child(label(d.label, 'stage-settings-navname', {x_expand: true}));
            // Translators: beside a day in History's list while searching every day: how many times the words are in it
            row.add_child(label(this._hits ? fmt(ngettext('{n} found', '{n} found', this._hits.get(d.day)), {n: this._hits.get(d.day)}) : d.note, 'stage-settings-navcount'));
            b.set_child(row);
            if (d.day === this.view?.day) b.add_style_pseudo_class('checked');
            b.connect('clicked', guard(W, () => {
                // a day found by Search every day: the word is marked in it
                if (this._hits) {this._findEntry.text = this._search; this._find = this._search;}
                this.showDay(d.day);
            }));
            this._nav.add_child(b);
        }
    }

    _paintDay(keepScroll) {
        const v = this.view;
        if (!v) return;
        const found = this._find ? v.items.reduce((n, it) => n + findParts(it.text, this._find).count, 0) : 0;
        const t = dayTitle(v.day, v.items.length);
        this._title.text = t.title;
        // Translators: under the day's title while finding in it: how many times {words} (what the user typed) is there
        this._line.text = this._find ? `${t.line.split(' · ').slice(0, -1).concat(fmt(ngettext('{n} found for “{words}”', '{n} found for “{words}”', found), {n: found, words: this._find})).join(' · ')}` : t.line;
        this._body.destroy_all_children();
        this._tail.visible = v.items.length > 0;
        if (!v.items.length) {
            const box = new St.BoxLayout({...VERTICAL, x_expand: true, y_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'stage-history-empty'});
            box.add_child(wrapped(this._reached ? _('Nothing said on this day.') : _('Mantiq\'s Stage is not reached.'), 'stage-history-hint', {x_align: Clutter.ActorAlign.CENTER}));
            const today = this._days[0];
            if (this._reached && today && today.day !== v.day)
                box.add_child(this._button(_('Go to Today'), () => this.showDay(today.day), _('Go to Today'), {x_align: Clutter.ActorAlign.CENTER}));
            this._body.add_child(box);
            return;
        }
        let first = null;
        for (const it of v.items) {
            if (it.sep) this._body.add_child(label(it.sep, 'stage-history-sep', {x_align: Clutter.ActorAlign.CENTER}));
            const hit = this._find ? findParts(it.text, this._find) : null;
            const msg = this._message(it, hit);
            if (hit?.count && !first) first = msg;
            this._body.add_child(msg);
        }
        // newest at the bottom, in view; a word found: its first message
        GLib.idle_add(GLib.PRIORITY_LOW, guard(W, () => {
            const adj = this._scroll.vadjustment;
            if (first) adj.set_value(Math.max(0, Math.min(first.y - 24, adj.upper - adj.page_size)));
            else if (!keepScroll || !this._find) adj.set_value(adj.upper);
            return GLib.SOURCE_REMOVE;
        }));
    }

    _message(it, hit) {
        const align = it.you ? Clutter.ActorAlign.END : Clutter.ActorAlign.START;
        const msg = new St.BoxLayout({style_class: `stage-history-msg${it.you ? ' you' : ''}`, ...VERTICAL, x_align: align,
            reactive: true, track_hover: true});
        msg.add_child(label(it.who.toUpperCase(), 'stage-history-who', {x_align: align}));
        if (it.refs.length) {
            const refs = new St.BoxLayout({style_class: 'stage-history-refs', x_align: align});
            for (const r of it.refs) {
                const b = this._button(`↗ ${r.title}`, () => {this.close(); this._opts.flyToCard?.(r.id);}, fmt(_('Go to the card {title}'), {title: r.title}), {}, 'stage-history-ref');
                b.reactive = !!r.id;
                refs.add_child(b);
            }
            msg.add_child(refs);
        }
        if (it.files.length) {
            const files = new St.BoxLayout({style_class: 'stage-history-refs', x_align: align});
            for (const f of it.files) files.add_child(label(`📎 ${f}`, 'stage-history-file'));
            msg.add_child(files);
        }
        if (it.text) {
            const t = wrapped(it.text, 'stage-history-text', {x_align: align});
            if (hit?.count) t.clutter_text.set_markup(marked(hit.parts));
            msg.add_child(t);
        }
        // on the message, while pointed at: Copy, and for your own words Ask again
        const acts = new St.BoxLayout({style_class: 'stage-history-acts', x_align: align, opacity: 0});
        // Translators: a button on a message in History: copy its words
        const copy = this._button(_('Copy'), () => {
            St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, [it.text, ...it.files].filter(Boolean).join('\n'));
            copy.label = _('Copied');
        }, _('Copy this message'), {}, 'stage-history-act');
        acts.add_child(copy);
        if (it.you && it.text) acts.add_child(this._button(_('Ask again'), () => {this.close(); this._opts.ask?.(it.text);}, _('Ask this again'), {}, 'stage-history-act'));
        msg.add_child(acts);
        msg.connect('notify::hover', guard(W, () => {acts.opacity = msg.hover ? 255 : 0; if (!msg.hover) copy.label = _('Copy');}));
        return msg;
    }

    _button(text, onClick, name = text, props = {}, cls = 'stage-settings-choice') {
        const b = new St.Button({style_class: cls, label: text, can_focus: true, reactive: true, accessible_name: name,
            y_align: Clutter.ActorAlign.CENTER, ...props});
        b.connect('clicked', guard(W, onClick));
        return b;
    }

    _continue() {
        this.close();
        this._opts.ask?.('');
    }

    // Search every day: each of the 14 days read once while the window is open, the side list keeps those with the word
    _searchSoon() {
        if (this._searchId) GLib.source_remove(this._searchId);
        this._searchId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, guard(W, () => {
            this._searchId = 0;
            this._searchAll(this._searchEntry.text.trim()).catch(e => console.warn(`stage-world: History search: ${e.message}`));
            return GLib.SOURCE_REMOVE;
        }));
    }

    async _searchAll(word) {
        this._search = word;
        if (!word) {this._hits = null; this._paintNav(); return;}
        const token = this._searchToken = (this._searchToken ?? 0) + 1;
        this._hits = new Map();
        this._searching = true;
        this._paintNav();
        for (const d of this._days) {
            let data = null;
            try {
                data = await this._read(d.day);
            } catch {}
            if (token !== this._searchToken || !this.visible) return;
            const n = historyView(data).items.reduce((c, it) => c + findParts(it.text, word).count, 0);
            if (n) {this._hits.set(d.day, n); this._paintNav();}
        }
        this._searching = false;
        this._paintNav();
    }

    _onKey(e) {
        const sym = e.get_key_symbol(), ctrl = (e.get_state() & Clutter.ModifierType.CONTROL_MASK) !== 0;
        if (sym === Clutter.KEY_Escape) {this.close(); return Clutter.EVENT_STOP;}
        if (ctrl && (sym === Clutter.KEY_f || sym === Clutter.KEY_F)) {this._findEntry.grab_key_focus(); return Clutter.EVENT_STOP;}
        if ((sym === Clutter.KEY_Up || sym === Clutter.KEY_Down) && this.view) {
            // the side list runs newest first: up is a newer day, down an older one
            const days = this._hits ? this._days.filter(d => this._hits.get(d.day)) : this._days;
            const i = days.findIndex(d => d.day === this.view.day);
            const next = days[i + (sym === Clutter.KEY_Up ? -1 : 1)];
            if (next) this.showDay(next.day);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }
});
