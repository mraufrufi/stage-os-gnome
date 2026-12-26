// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The Stage's top row over the world, as Mantiq's Stage v4 draws it (public/v4.html #top, #nowbar, #v3chips;
// css/next.css, stage.css; js/app.js, mind.js): on the right the three numbers (needs you · in motion · done
// today) and one piece of glass with the connection dot, New conversation, History and Settings; under it the NOW /
// NEXT strip in the middle and the World and Mantiq chips on the right. The Mantiq chip opens Mantiq's panel
// (promises, how he is doing, what he learned) and History a day of the conversation, both native and read from the
// Stage. Settings opens the Stage's own Settings in the Stage window. the user's taps go to the Stage as the page sends
// them; nothing here acts in other apps.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {VERTICAL} from '../compat.js';
import {mindChipText, nowStrip, stageCounts} from '../lib/topbar.js';
import {SettingsPanel} from './settings-panel.js';
import {HistoryPanel} from './history-panel.js';
import {guard} from '../lib/guard.js';
import {_, fmt, ngettext} from '../lib/i18n.js';

const label = (text, style_class, props = {}) => {
    const l = new St.Label({text, style_class, y_align: Clutter.ActorAlign.CENTER, ...props});
    l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;   // short words (times, names) are never cut
    return l;
};
const wrapped = (text, style_class) => {
    const l = new St.Label({text, style_class});
    l.clutter_text.line_wrap = true;
    l.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return l;
};
const button = (text, style_class, onClick) => {
    const b = new St.Button({style_class, can_focus: true, reactive: true, child: label(text, '')});
    b.stageOwnInput = true;
    b.connect('clicked', guard('world/topbar', () => onClick(b)));
    return b;
};

export const TopBar = GObject.registerClass(
class StageTopBar extends St.Widget {
    // opts: {summary() -> StageSummary | null, online() -> bool, fly(regionId), post(path, body), say(text),
    //        readMind() -> Promise<json>, readHistory(day) -> Promise<json>, openSettings(), ask(text)}
    _init(opts) {
        super._init({reactive: false});
        this._opts = opts;
        this.mind = null;   // the last /api/mind

        // ---- the first row, on the right: the three numbers, then the buttons in one glass ----
        this.right = new St.BoxLayout({style_class: 'stage-top-right'});
        this.counts = new St.BoxLayout({style_class: 'stage-top-counts'});
        this._count = {};
        // Translators: beside the Stage's three numbers over the world (3 needs you · 2 in motion · 5 done today)
        for (const [key, words, where] of [['needs', _('needs you'), 'needs'], ['motion', _('in motion'), 'motion'], ['done', _('done today'), 'motion']]) {
            const b = new St.Button({style_class: 'stage-top-count', can_focus: true, reactive: true});
            b.stageOwnInput = true;
            const row = new St.BoxLayout({style_class: 'stage-top-count-row'});
            b._num = label('0', 'stage-top-count-num');
            row.add_child(b._num);
            row.add_child(label(words, 'stage-top-count-words'));
            b.set_child(row);
            b.connect('clicked', guard('world/topbar', () => opts.fly(where)));
            this._count[key] = b;
            this.counts.add_child(b);
        }
        this.right.add_child(this.counts);
        this.tbar = new St.BoxLayout({style_class: 'stage-top-tbar'});
        this.conn = new St.Widget({style_class: 'stage-top-conn', y_align: Clutter.ActorAlign.CENTER});
        this.tbar.add_child(this.conn);
        // Translators: starts a new conversation with Mantiq (the cards stay)
        this.fresh = button(_('New conversation'), 'stage-top-btn', () => this._fresh());
        this.historyButton = button(_('History'), 'stage-top-btn', () => this.toggleHistory());
        // Settings: Stage OS's own panel (11 Dec); Mantiq's settings open from its last row, on the Stage
        this.settingsButton = button(_('Settings'), 'stage-top-btn', () => (this.settingsPanel ? this.toggleSettings() : opts.openSettings()));
        for (const b of [this.fresh, this.historyButton, this.settingsButton]) this.tbar.add_child(b);
        this.right.add_child(this.tbar);
        this.add_child(this.right);

        // ---- the second row: NOW / NEXT in the middle, World and Mantiq on the right ----
        this.now = new St.BoxLayout({style_class: 'stage-top-now', visible: false});
        this.add_child(this.now);
        this.chips = new St.BoxLayout({style_class: 'stage-top-chips'});
        this.mindButton = button('Mantiq', 'stage-top-chip', () => this.toggleMind());
        this.chips.add_child(this.mindButton);
        this.add_child(this.chips);

        // ---- the panels ----
        this.mindPanel = this._panel('stage-mind');
        // History: a window like Settings (18 Dec), the days beside the day's conversation
        this.historyPanel = new HistoryPanel({read: day => this._opts.readHistory(day), ask: text => this._opts.ask?.(text),
            flyToCard: id => this._opts.flyToCard?.(id)});
        this.add_child(this.historyPanel);
        if (opts.settings) {
            this.settingsPanel = new SettingsPanel({settings: opts.settings,
                openUri: uri => {this.closePanels(); Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));},
                // Mantiq's engines live on the Stage: Settings › Mantiq and AI reads and changes them there
                stage: {read: path => opts.readJson?.(path) ?? Promise.reject(new Error('no Stage')),
                    post: (path, body) => opts.post?.(path, body) ?? Promise.reject(new Error('no Stage'))},
                // Mantiq's licence: without a key its Licence section stays here; a key entered is read at once
                mantiqState: () => opts.mantiqState?.() ?? null,
                mantiqVersion: () => opts.mantiqVersion?.() ?? null,
                stageUpdate: () => opts.stageUpdate?.() ?? null,
                onStageDownload: () => {this.closePanels(); opts.onStageDownload?.();},
                mantiqInstall: () => opts.mantiqInstall?.() ?? null,
                mantiqReinstall: () => !!opts.mantiqReinstall?.(),
                mantiqUpdate: () => opts.mantiqUpdate?.() ?? null,
                onMantiqUpdate: () => opts.onMantiqUpdate?.(),
                onLicence: () => opts.onLicence?.()});
            this.add_child(this.settingsPanel);
        }
        this._freshArmed = 0;
        this._freshId = 0;
        this._mindId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 60, guard('world/topbar', () => {this.loadMind(); return GLib.SOURCE_CONTINUE;}));
        this.connect('destroy', guard('world/topbar', () => {
            if (this._mindId) GLib.source_remove(this._mindId);
            if (this._freshId) GLib.source_remove(this._freshId);
            this._mindId = this._freshId = 0;
        }));
        this.loadMind();
    }

    _panel(style_class) {
        const p = new St.BoxLayout({style_class: `stage-top-panel ${style_class}`, ...VERTICAL, reactive: true, visible: false});
        p.stageOwnInput = true;
        p._head = new St.BoxLayout({style_class: 'stage-top-panel-head'});
        p._title = label('', 'stage-top-panel-title', {x_expand: true});
        p._head.add_child(p._title);
        p._close = button(_('Close'), 'stage-top-btn', () => this.closePanels());
        p._head.add_child(p._close);
        p.add_child(p._head);
        p._scroll = new St.ScrollView({style_class: 'stage-top-panel-scroll', x_expand: true, y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC});
        p._body = new St.BoxLayout({style_class: 'stage-top-panel-body', ...VERTICAL, x_expand: true});
        p._scroll.set_child(p._body);
        p.add_child(p._scroll);
        this.add_child(p);
        return p;
    }

    // where the rows go: the monitor's width, its top inset (a bar on top), the side margin
    // primary: Stage home is here (the main display, with Mantiq); main: the main display, with or without Mantiq.
    // Stage OS's own Settings stays on the main display when Mantiq is hidden; the rest is Mantiq's
    place(width, height, top, primary, main = primary, side = {}) {
        this._geom = {width, height, top, primary, main};
        this.right.visible = primary || main;
        for (const a of [this.counts, this.conn, this.fresh, this.historyButton]) a.visible = primary;
        if (main) this.settingsPanel?.setMantiq?.(primary);
        this.mindButton.visible = primary;
        // Mantiq's panels go with it; Stage OS's own Settings stays open on the main display (21 Dec: the licence ending
        // closed it, from Settings › Licence, where its key goes)
        if (!primary) {
            this.now.hide();
            if (main) {this.mindPanel.hide(); this.historyPanel.hide();} else this.closePanels();
        }
        this._placeRows();
        // Mantiq's panel: under the chips on the right
        this.mindPanel.set_position(width - 16 - 360, top + 100);
        this.mindPanel.set_size(360, Math.max(200, height - top - 100 - 72));
        // Settings and History: in the middle, under the top row, clear of the bar
        // clear of the bar's app strip on its side (18 Dec: the strip's icons sat over Settings' side list)
        const left = side?.left || 0, room = width - left - (side?.right || 0);
        const w = Math.min(1040, room - 48), h = Math.max(320, Math.min(700, height - top - 58 - 60));
        for (const p of [this.settingsPanel, this.historyPanel].filter(Boolean)) {
            p.set_position(left + Math.round((room - w) / 2), top + 58);
            p.set_size(w, h);
        }
    }

    // Settings at a section (the world's "Enter licence key": Settings › Licence)
    showSettings(section) {
        if (!this.settingsPanel) return;
        this.mindPanel.hide();
        this.historyPanel.hide();
        this.settingsPanel.show(section);
    }

    // Settings at one of Mantiq's sections (a card's settings/<id>, contract 1.4)
    showMantiqSettings(id) {
        if (!this.settingsPanel) return false;
        this.mindPanel.hide();
        this.historyPanel.hide();
        this.settingsPanel.showMantiq(id);
        return true;
    }

    toggleSettings() {
        if (this.settingsPanel.visible) {this.settingsPanel.close(); return;}
        this.mindPanel.hide();
        this.historyPanel.hide();
        this.settingsPanel.show();
    }

    // flush right, 20 px from the edge, whatever the numbers and the chip's words now are
    _placeRows() {
        const g = this._geom;
        if (!g) return;
        const [, rw] = this.right.get_preferred_width(-1);
        this.right.set_position(Math.round(g.width - 6 - rw), g.top + 6);   // 6 px from the top and the side
        const [, cw] = this.chips.get_preferred_width(-1);
        this.chips.set_position(Math.round(g.width - 6 - cw), g.top + (g.primary ? 62 : 12));
        this._placeNow();
    }

    _placeNow() {
        const g = this._geom;
        if (!g || !this.now.visible) return;
        const max = Math.min(880, g.width * 0.64);
        const [, nw] = this.now.get_preferred_width(-1);
        const w = Math.min(nw, max);
        this.now.set_width(w);
        this.now.set_position(Math.round((g.width - w) / 2), g.top + 62);
    }

    // The Stage changed: the numbers, the connection, NOW / NEXT. view: the summary's {text, state, count}.
    sync(view) {
        const s = this._opts.summary(), online = !!this._opts.online();
        if (online) this.conn.add_style_class_name('on'); else this.conn.remove_style_class_name('on');
        const n = stageCounts(s?.cards, s?.decisions, Date.now(), s?.doneToday);
        for (const [key, v] of [['needs', n.needs], ['motion', n.motion], ['done', n.doneToday]]) {
            const b = this._count[key];
            b._num.text = String(v);
            // Translators: one of the Stage's three numbers over the world, read out; a click flies there
            b.accessible_name = key === 'needs' ? fmt(ngettext('{n} need you. Go there', '{n} need you. Go there', v), {n: v})
                : key === 'motion' ? fmt(ngettext('{n} in motion. Go there', '{n} in motion. Go there', v), {n: v})
                    : fmt(ngettext('{n} done today. Go there', '{n} done today. Go there', v), {n: v});
        }
        if (n.needs) this._count.needs.add_style_class_name('amber'); else this._count.needs.remove_style_class_name('amber');
        this.counts.visible = online && this._geom?.primary !== false;
        this._placeRows();
        let strip = online ? nowStrip(s?.nowBar) : null;
        // while Mantiq works and the Stage names nothing running, his own line is what runs now
        if (online && view?.state === 'working' && !strip?.items.some(i => i.run))
            strip = {label: _('Now'), items: [{run: true, text: view.text, step: ''}, ...(strip?.items ?? []).slice(0, 1)]};
        this._paintNow(strip);
    }

    _paintNow(strip) {
        const key = JSON.stringify(strip);
        if (key === this._nowKey) return;
        this._nowKey = key;
        this.now.destroy_all_children();
        if (!strip || !this._geom?.primary) {this.now.hide(); return;}
        this.now.add_child(label(strip.label.toUpperCase(), 'stage-top-now-label'));
        strip.items.forEach((it, i) => {
            if (it.run) {
                if (i) this.now.add_child(label('·', 'stage-top-now-arrow'));
                const c = new St.BoxLayout({style_class: 'stage-top-now-run'});
                c.add_child(label(it.text, 'stage-top-now-text'));
                if (it.progress) {
                    const bar = new St.Widget({style_class: 'stage-top-now-bar', y_align: Clutter.ActorAlign.CENTER});
                    bar.add_child(new St.Widget({style_class: 'stage-top-now-fill', width: Math.round(54 * it.progress / 100)}));
                    c.add_child(bar);
                }
                if (it.step) c.add_child(label(it.step, 'stage-top-now-step'));
                this.now.add_child(c);
            } else {
                this.now.add_child(label('→', 'stage-top-now-arrow'));
                const c = new St.BoxLayout({style_class: 'stage-top-now-next'});
                if (it.at) c.add_child(label(it.at, 'stage-top-now-at'));
                c.add_child(label(it.text, 'stage-top-now-text'));
                this.now.add_child(c);
            }
        });
        // the label and the arrows keep their size; a long step gives way first, ending in …
        for (const l of this.now.get_children()) for (const t of l.get_children?.() ?? [])
            if (t instanceof St.Label) t.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this.now.show();
        this._placeNow();
    }

    // New conversation: a second tap within 4 s starts it, as on the Stage (the cards stay)
    _fresh() {
        const l = this.fresh.get_child();
        if (Date.now() - this._freshArmed > 4000) {
            this._freshArmed = Date.now();
            l.text = _('Click again to start fresh');
            if (this._freshId) GLib.source_remove(this._freshId);
            this._freshId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 4000, guard('world/topbar', () => {
                this._freshId = 0;
                l.text = _('New conversation');
                return GLib.SOURCE_REMOVE;
            }));
            return;
        }
        this._freshArmed = 0;
        l.text = _('New conversation');
        this._opts.post('/fresh', {}).catch(e => console.warn(`stage-world: /fresh: ${e.message}`));
        this._opts.freshDone?.();
    }

    get panelOpen() {
        return this.mindPanel.visible || this.historyPanel.visible || !!this.settingsPanel?.visible;
    }

    closePanels() {
        this.mindPanel.hide();
        this.historyPanel.hide();
        this.settingsPanel?.hide();
    }

    // ---------- Mantiq: promises, how he is doing, what he learned (GET /api/mind) ----------

    async loadMind() {
        try {
            this.mind = await this._opts.readMind();
        } catch {
            return;   // offline: keep the last
        }
        if (!this.mindButton) return;
        this.mindButton.get_child().text = mindChipText(this.mind?.chip, (this._geom?.width ?? 1920) < 1100);
        this._placeRows();
        if (this.mindPanel.visible) this._paintMind();
    }

    toggleMind() {
        if (this.mindPanel.visible) {this.mindPanel.hide(); return;}
        this.historyPanel.hide();
        this.settingsPanel?.hide();
        this._paintMind();
        this.mindPanel.show();
        this.loadMind();
    }

    _section(body, title) {
        body.add_child(label(title.toUpperCase(), 'stage-top-panel-section'));
    }

    _paintMind() {
        const p = this.mindPanel, d = this.mind ?? {}, body = p._body;
        p._title.text = 'Mantiq';
        body.destroy_all_children();
        // Translators: sections of Mantiq's panel (Mantiq is a name: keep it)
        this._section(body, _('Promises'));
        if (!(d.promises ?? []).length) body.add_child(wrapped(_('Nothing promised right now.'), 'stage-top-panel-empty'));
        for (const it of d.promises ?? []) {
            // a promise that waits on the user, not on Mantiq (Mantiq names the user; Stage OS does not)
            const yours = !!it.who && it.who !== 'Mantiq';
            const row = new St.BoxLayout({style_class: `stage-mind-promise${yours ? ' yours' : ''}`});
            row.add_child(label(String(it.when ?? ''), 'stage-mind-when', {y_align: Clutter.ActorAlign.START}));
            const col = new St.BoxLayout({...VERTICAL, x_expand: true});
            col.add_child(wrapped(String(it.what ?? ''), 'stage-mind-what'));
            // Translators: under a promise in Mantiq's panel that waits on the user, not on Mantiq
            col.add_child(wrapped(yours ? _('waits on you') : String(it.state ?? ''), 'stage-mind-who'));
            row.add_child(col);
            body.add_child(row);
        }
        this._section(body, _('How Mantiq is doing · measured'));
        if (!(d.doing ?? []).length) body.add_child(wrapped(_('Not measured yet.'), 'stage-top-panel-empty'));
        for (const m of d.doing ?? []) {
            const box = new St.BoxLayout({style_class: 'stage-mind-meter', ...VERTICAL});
            const row = new St.BoxLayout();
            row.add_child(label(String(m.label ?? ''), 'stage-mind-meter-label', {x_expand: true}));
            row.add_child(label(String(m.value ?? ''), 'stage-mind-meter-value'));
            box.add_child(row);
            const track = new St.Widget({style_class: 'stage-mind-track', x_expand: true});
            const share = Math.max(0, Math.min(1, Number(m.share) || 0));
            const fill = new St.Widget({style_class: 'stage-mind-fill'});
            track.add_child(fill);
            track.connect('notify::width', guard('world/topbar', () => fill.set_width(Math.round(track.width * share))));
            box.add_child(track);
            if (m.note) box.add_child(wrapped(String(m.note), 'stage-mind-note'));
            body.add_child(box);
        }
        this._section(body, _('Learned about you'));
        if (!(d.learned ?? []).length) body.add_child(wrapped(_('Not enough yet.'), 'stage-top-panel-empty'));
        for (const it of d.learned ?? []) {
            const box = new St.BoxLayout({style_class: 'stage-mind-learn', ...VERTICAL});
            box.add_child(wrapped(String(it.text ?? ''), 'stage-mind-what'));
            if (it.evidence) box.add_child(wrapped(String(it.evidence), 'stage-mind-note'));
            const acts = new St.BoxLayout({style_class: 'stage-mind-acts'});
            // Translators: buttons under what Mantiq learned about the user: it is right, or correct it
            const ok = button(_("That's right"), 'stage-top-btn small', b => {
                this._opts.say(`That's right: "${it.text}" (confirmed by the user).`);   // Mantiq decides where it keeps it
                b.reactive = false; b.add_style_pseudo_class('insensitive');
            });
            // the page asks for the right words in a prompt; here the composer takes them
            const no = button(_('Correct it'), 'stage-top-btn small', () => {
                this.closePanels();
                this._opts.ask(`Correction to what you learned about me: "${it.text}". Right: `);
            });
            acts.add_child(ok);
            acts.add_child(no);
            box.add_child(acts);
            body.add_child(box);
        }
    }

    // ---------- History: a day of the conversation (GET /history) ----------

    toggleHistory(day = '') {
        if (this.historyPanel.visible && !day) {this.historyPanel.close(); return;}
        this.mindPanel.hide();
        this.settingsPanel?.hide();
        this.openHistory(day);
    }

    async openHistory(day = '') {
        await this.historyPanel.openAt(day);
    }

    // the day shown in History, as historyView() reads it (for the tests)
    get history() {return this.historyPanel.view;}
});
