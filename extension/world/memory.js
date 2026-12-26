// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The frequently used Memory surface is native; the full map remains the Stage's own v4 viewer.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';
import {VERTICAL} from '../compat.js';
import {memorySummary} from '../lib/lens.js';
import {ZoomLabel} from './zoom-label.js';
import {guard} from '../lib/guard.js';
import {_, ngettext, fmt} from '../lib/i18n.js';

const label = (text, cls = 'stage-memory-note') => {
    const l = new ZoomLabel({text, style_class: cls});
    l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return l;
};
const button = (text, fn, cls = 'stage-memory-item') => {
    const b = new St.Button({child:new ZoomLabel({text}), style_class: cls, can_focus: true, reactive: true});
    b.stageOwnInput = true;
    b.connect('clicked', guard('world/memory', fn));
    return b;
};

export const MemoryPlace = GObject.registerClass(
class StageMemoryPlace extends St.BoxLayout {
    _init(opts) {
        super._init({...VERTICAL, style_class: 'stage-memory', reactive: true, width: 920});
        this.stageOwnInput = true;
        this._opts = opts;
        this._generation = 0;
        this._searchGeneration = 0;
        // Translators: the Memory place's heading, in capitals (what Mantiq remembers)
        this.add_child(label(_('MEMORY'), 'stage-memory-heading'));
        const form = new St.BoxLayout({style_class: 'stage-memory-form'});
        this.entry = new St.Entry({hint_text: _('Search what I remember'), accessible_name: _('Search what I remember'),
            can_focus: true, x_expand: true, style_class: 'stage-memory-search'});
        this.entry.clutter_text.connect('activate', guard('world/memory', () => this.search(this.entry.get_text())));
        // Keep typing in Memory; do not send the same keystrokes into the world's composer.
        this.entry.connect('key-press-event', guard('world/memory', (a, e) => {
            if (e.get_key_symbol() === Clutter.KEY_Escape) return Clutter.EVENT_PROPAGATE;
            return Clutter.EVENT_STOP;
        }));
        form.add_child(this.entry);
        // Translators: a button: search Mantiq's memory for the words typed
        form.add_child(button(_('Search'), () => this.search(this.entry.get_text()), 'stage-memory-go'));
        this.add_child(form);
        this.results = new St.BoxLayout({...VERTICAL, style_class: 'stage-memory-results'});
        this.add_child(this.results);
        const body = new St.BoxLayout({style_class: 'stage-memory-body'});
        this.map = new St.BoxLayout({...VERTICAL, style_class: 'stage-memory-zones', x_expand: true});
        this.lists = new St.BoxLayout({...VERTICAL, style_class: 'stage-memory-lists', x_expand: true});
        body.add_child(this.map); body.add_child(this.lists); this.add_child(body);
        this.status = label(_('Loading memory…')); this.add_child(this.status);
        this.connect('destroy', guard('world/memory', () => {this._gone = true; this._generation++; this._searchGeneration++;}));
        this.summary = memorySummary();
        this._paint();
    }

    async load() {
        const gen = ++this._generation;
        try {
            const [graph, mind] = await Promise.all([this._opts.read('/api/memory-graph'),
                this._opts.read('/api/mind').catch(() => null)]);
            if (this._gone || gen !== this._generation) return;
            this.summary = memorySummary(graph);
            this.mind = mind;
            const n = this.summary.nodes.length;
            this.status.text = graph.note || (n ? fmt(ngettext('{n} things remembered', '{n} things remembered', n), {n}) : _('Nothing remembered yet'));
            this._paint();
        } catch {
            if (this._gone || gen !== this._generation) return;
            this.summary = memorySummary();
            this.status.text = _('Memory is not reachable. Reopen this place to try again.');
            this._paint();
        }
        this._changed();
    }

    _paint() {
        this.map.destroy_all_children(); this.lists.destroy_all_children();
        // Translators: a heading in the Memory place, in capitals: a small map of what Mantiq remembers
        this.map.add_child(label(_('THE MAP'), 'stage-memory-heading'));
        const mini = new St.Widget({width: 360, height: 390, style_class: 'stage-memory-mini'});
        const at = {mind: [90, 60], work: [270, 60], docs: [90, 200], archive: [270, 200], talk: [180, 330]};
        const lines = new St.DrawingArea({width: 360, height: 390});
        lines.connect('repaint', guard('world/memory', area => {
            const cr = area.get_context();
            try {
                const color = mini.get_theme_node().get_foreground_color();
                cr.setSourceRGBA(color.red/255, color.green/255, color.blue/255, 0.22);
                cr.setLineWidth(1.5);
                for (const l of this.summary.zoneLinks) {
                    cr.moveTo(...at[l.from]); cr.lineTo(...at[l.to]); cr.stroke();
                }
            } finally {cr.$dispose();}
        }));
        mini.add_child(lines);
        this.zoneButtons = new Map();
        for (const z of this.summary.zones) {
            const [x,y] = at[z.id];
            const b = button('', () => this._opts.open({zone: z.id}), 'stage-memory-zone');
            const box = new St.BoxLayout({...VERTICAL, width: 160});
            const count = label(String(z.count), 'stage-memory-zone-count');
            count.x_align = Clutter.ActorAlign.CENTER;
            const name = label(z.label, 'stage-memory-zone-name');
            name.clutter_text.line_wrap = true; name.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            box.add_child(count); box.add_child(name); b.set_child(box); b.set_position(x - 80, y - 32);
            // Translators: a screen reader's name for an area of the memory map; {zone} is its name
            b.accessible_name = fmt(ngettext('{zone}: {n} things. Open the map', '{zone}: {n} things. Open the map', z.count), {zone: z.label, n: z.count});
            mini.add_child(b); this.zoneButtons.set(z.id, b);
        }
        this.map.add_child(mini);
        // Translators: headings in the Memory place, in capitals: what Mantiq learned lately, and the people it knows
        for (const [name, nodes, none] of [[_('LEARNED LATELY'), this.summary.learned, _('Nothing dated yet')],
            [_('PEOPLE'), this.summary.people, _('No people yet')]]) {
            this.lists.add_child(label(name, 'stage-memory-heading'));
            if (!nodes.length) this.lists.add_child(label(none));
            for (const n of nodes) this.lists.add_child(button(`${n.label}  ·  ${n.date || n.cat}`,
                () => this._opts.open({words: n.label})));
        }
        const stale = this.mind?.doing?.find(d => /facts with a date/i.test(d.label));
        if (stale) this.lists.add_child(label(`${stale.label}: ${stale.value}${stale.note ? ` · ${stale.note}` : ''}`));
    }

    async search(words) {
        const q = String(words).trim(), gen = ++this._searchGeneration;
        this.results.destroy_all_children();
        if (!q) {this._changed(); return;}
        this.results.add_child(label(_('Searching…')));
        let best = null, failed = false;
        try {best = await this._opts.read(`/api/memory/find?q=${encodeURIComponent(q)}`);} catch {failed = true;}
        if (this._gone || gen !== this._searchGeneration) return;
        const local = this.summary.nodes.filter(n => `${n.label} ${n.snippet || ''}`.toLowerCase().includes(q.toLowerCase()));
        const id = best?.id || best?.node?.id;
        const first = this.summary.nodes.find(n => n.id === id || (best?.src && n.src === best.src && String(n.loc) === String(best.loc)));
        const nodes = [...(first ? [first] : []), ...local.filter(n => n !== first)].slice(0, 8);
        this.results.destroy_all_children();
        // Translators: a heading in capitals over what a memory search found; {words} is what the user typed
        this.results.add_child(label(fmt(_('RESULTS · {words}'), {words: q}), 'stage-memory-heading'));
        for (const n of nodes) this.results.add_child(button(String(n.label), () => this._opts.open({words: n.label})));
        if (!nodes.length) this.results.add_child(label(failed ? _('Memory search is not reachable') : _('No matching memories')));
        this._changed();
    }

    _changed() {
        this._opts.changed?.();
    }

    size() {
        this.set_height(-1);
        const [, h] = this.get_preferred_height(920);
        return {w: 920, h: Math.max(560, h)};
    }

    setGeometry(g) {
        if (!g) return;
        this.geom = g;
        this.set_position(g.x, g.y); this.set_size(g.w, g.h);
    }
});
