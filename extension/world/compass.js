// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
import GObject from 'gi://GObject';
import St from 'gi://St';
import {compassItems} from '../lib/lens.js';
import {guard} from '../lib/guard.js';
import {_, ngettext, fmt} from '../lib/i18n.js';

export const Compass = GObject.registerClass(
class StageCompass extends St.Widget {
    _init(fly) {
        super._init({reactive: false});
        this._fly = fly;
        this.chips = new Map();
    }

    update(layout, cam, vp, groups, hidden = false) {
        this.visible = !hidden;
        if (hidden) return;
        const items = compassItems(layout, cam, vp, groups);
        // Camera frames often leave the destinations and their arrows unchanged.
        // Avoid measuring and restyling every chip on those frames.
        const key=JSON.stringify([items,vp.x,vp.y,vp.w,vp.h]);
        if(key===this._key)return;this._key=key;
        const seen = new Set();
        for (const it of items) {
            seen.add(it.id);
            let b = this.chips.get(it.id);
            if (!b) {
                b = new St.Button({style_class: 'stage-compass-chip', reactive: true, can_focus: true, child: new St.Label()});
                b.stageOwnInput = true;
                b.connect('clicked', guard('world/compass', () => this._fly(it.id)));
                this.add_child(b);
                this.chips.set(it.id, b);
            }
            b.get_child().text = `${it.arrow} ${it.title}${it.count ? ` · ${it.count}` : ''}`;
            // Translators: a chip at the screen's edge that flies the view to a place; {place} is its name
            b.accessible_name = it.count ? fmt(ngettext('Fly to {place}, {n} items', 'Fly to {place}, {n} items', it.count), {place: it.title, n: it.count})
                : fmt(_('Fly to {place}'), {place: it.title});
            if (it.amber) b.add_style_class_name('amber'); else b.remove_style_class_name('amber');
            b._bottom = it.bottom;
            b._arrow = it.arrow;
            b._dx = it.dx ?? 0;
            b.show();
        }
        for (const [id, b] of this.chips) if (!seen.has(id)) {b.destroy(); this.chips.delete(id);}
        // v4's bands (compass.js): in each, places to the left start at its left end, places to the right at its
        // right end, and places above or below sit in their direction, a quarter of the way out; no two overlap.
        // A chip that finds no room waits (the farthest first), as on the Stage.
        const cx = vp.x + vp.w / 2;
        for (const bottom of [false, true]) {
            const list = [...this.chips.values()].filter(b => b._bottom === bottom).map(b => {
                const [, w] = b.get_preferred_width(-1);
                return {b, w: Math.min(w, vp.w), side: b._arrow === '→' ? 'r' : b._arrow === '↑' || b._arrow === '↓' ? 'm' : 'l', dx: b._dx};
            });
            const need = () => list.reduce((a, it) => a + it.w + 8, -8);
            while (list.length && need() > vp.w) list.pop().b.hide();
            const y = bottom ? vp.y + vp.h + 10 : vp.y - 44;
            let xl = vp.x, xr = vp.x + vp.w;
            for (const it of list.filter(i => i.side === 'l')) {it.x = xl; xl += it.w + 8;}
            for (const it of list.filter(i => i.side === 'r')) {xr -= it.w; it.x = xr; xr -= 8;}
            const mids = list.filter(i => i.side === 'm').sort((a, b) => a.dx - b.dx);
            for (const it of mids) it.x = Math.max(xl, Math.min(xr - it.w, cx + it.dx * 0.25 - it.w / 2));
            for (let i = 1; i < mids.length; i++) if (mids[i].x < mids[i - 1].x + mids[i - 1].w + 8) mids[i].x = mids[i - 1].x + mids[i - 1].w + 8;
            for (let i = mids.length - 1; i >= 0; i--) {
                const lim = (i === mids.length - 1 ? xr : mids[i + 1].x - 8) - mids[i].w;
                if (mids[i].x > lim) mids[i].x = Math.max(xl, lim);
            }
            for (const it of list) {it.b.set_width(it.w); it.b.set_position(Math.round(it.x), Math.round(y));}
        }
    }
});
