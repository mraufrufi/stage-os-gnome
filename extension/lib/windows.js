// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Windows, without GNOME: what the switcher lists, snap layouts and their zones, and named views. Pure: no GNOME
// imports, tested in test/unit.

// ---------- the switcher (hold Alt, press `) ----------

// wins: [{id, app, title}] most recently used first. groups: [{ids: [...]}] snap groups (windows snapped together).
// Returns [{ids, label, sub, group}]: a snap group is one entry (at its most recent window's place) when all its
// windows are still there; every other window is an entry of its own.
export function switcherEntries(wins, groups = []) {
    const byId = new Map(wins.map(w => [w.id, w]));
    const live = groups.filter(g => g.ids.length > 1 && g.ids.every(id => byId.has(id)));
    const out = [], used = new Set();
    for (const w of wins) {
        if (used.has(w.id)) continue;
        const g = live.find(x => x.ids.includes(w.id) && !x.ids.some(id => used.has(id)));
        if (g) {
            // most recent first inside the group too
            const ids = [...g.ids].sort((a, b) => wins.indexOf(byId.get(a)) - wins.indexOf(byId.get(b)));
            ids.forEach(id => used.add(id));
            out.push({ids, group: true, label: ids.map(id => byId.get(id).app || byId.get(id).title).join(' + '),
                sub: `Snap group · ${ids.length} windows`});
        } else {
            used.add(w.id);
            out.push({ids: [w.id], group: false, label: w.app || w.title, sub: w.title && w.title !== w.app ? w.title : ''});
        }
    }
    return out;
}

// ---------- the world's reading order (Tab steps through it) ----------

// boxes: [{id, x, y, region: {x, y}}] -> ids, place by place (top to bottom, left to right), then inside a place
export function readingOrder(boxes) {
    const rowOf = (a, b, tol = 1) => Math.abs(a - b) <= tol;
    return [...boxes].sort((a, b) => {
        const ra = a.region ?? {x: 0, y: 0}, rb = b.region ?? {x: 0, y: 0};
        if (ra !== rb && !(ra.x === rb.x && ra.y === rb.y)) return rowOf(ra.y, rb.y) ? ra.x - rb.x : ra.y - rb.y;
        return rowOf(a.y, b.y) ? a.x - b.x : a.y - b.y;
    }).map(b => b.id);
}

// ---------- snap layouts (Super+Z) ----------

// zones as fractions of the work area: [x, y, w, h]; names say where, for the assist's question and screen readers
export const LAYOUTS = {
    halves: {label: 'Halves', zones: [[0, 0, .5, 1], [.5, 0, .5, 1]], names: ['left half', 'right half']},
    twothirds: {label: 'Two thirds and one third', zones: [[0, 0, 2 / 3, 1], [2 / 3, 0, 1 / 3, 1]],
        names: ['left two thirds', 'right third']},
    thirds: {label: 'Thirds', zones: [[0, 0, 1 / 3, 1], [1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 1 / 3, 1]],
        names: ['left third', 'middle third', 'right third']},
    mainstack: {label: 'One big, two stacked', zones: [[0, 0, .5, 1], [.5, 0, .5, .5], [.5, .5, .5, .5]],
        names: ['left half', 'top right', 'bottom right']},
    quarters: {label: 'Quarters', zones: [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]],
        names: ['top left', 'top right', 'bottom left', 'bottom right']},
};
export const SNAP_GAP = 8;   // pixels between snapped windows and around them

// The zone's rectangle in pixels inside a work area {x, y, w, h}: whole pixels, `gap` around and between zones.
export function zoneRect(layout, i, area, gap = SNAP_GAP) {
    const [zx, zy, zw, zh] = LAYOUTS[layout].zones[i];
    const W = area.w - gap, H = area.h - gap;   // each zone gets a gap on its left/top; the last edge gets one more
    const x0 = Math.round(area.x + gap + zx * W), y0 = Math.round(area.y + gap + zy * H);
    const x1 = Math.round(area.x + (zx + zw) * W), y1 = Math.round(area.y + (zy + zh) * H);
    return {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
}

// Every zone of every layout, in the picker's order (layout by layout, zone by zone): what the arrows step through.
export function allZones() {
    return Object.entries(LAYOUTS).flatMap(([layout, L]) => L.zones.map((_, zone) => ({layout, zone,
        label: `${L.label}: ${L.names[zone]}`})));
}

// zones: window ids per zone (null = empty). The first empty zone (snap assist asks for it), or -1.
export const nextEmpty = zones => zones.findIndex(z => z == null);

// A snap group: the windows of an arrangement, once two or more are in it. Adding one drops older groups that share
// a window with it (a window is in one group), and the same arrangement is not kept twice.
export function addGroup(groups, layout, zones, now = Date.now()) {
    const ids = zones.filter(z => z != null);
    if (ids.length < 2) return {groups, group: null};
    const group = {id: `snap-${layout}-${ids.join('-')}`, layout, zones: [...zones], ids, at: now};
    return {group, groups: [...groups.filter(g => !g.ids.some(id => ids.includes(id))), group]};
}

// A window that leaves its arrangement (closed, moved by hand, maximised) breaks its group.
export function leaveGroup(groups, winId) {
    return groups.filter(g => !g.ids.includes(winId));
}

// ---------- named views ("save this as morning") ----------

const NAME_MAX = 40;
const cleanName = s => String(s ?? '').trim().replace(/^["“'‘]+|["”'’]+$/g, '').replace(/\s+/g, ' ').trim()
    .slice(0, NAME_MAX);

// What the composer's words ask for: {save: name}, {forget: name} or null.
export function viewCommand(q) {
    const s = String(q ?? '').trim();
    let m = s.match(/^(?:save|keep)\s+(?:(?:this|these|the|my|all)\s+)?(?:windows?\s+|view\s+|places?\s+|layout\s+)?as\s+(.+)$/i);
    if (m && cleanName(m[1])) return {save: cleanName(m[1])};
    m = s.match(/^(?:forget|delete|remove)\s+(?:the\s+)?(?:view\s+)?(.+?)(?:\s+view)?$/i);
    if (m && cleanName(m[1])) return {forget: cleanName(m[1])};
    return null;
}

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
export const findView = (views, name) => views.find(v => same(v.name, name)) ?? null;

// Keeps a view (replacing one of the same name), newest first, at most `max`.
export function putView(views, view, max = 20) {
    return [view, ...views.filter(v => !same(v.name, view.name))].slice(0, max);
}

export const dropView = (views, name) => views.filter(v => !same(v.name, name));

// Which open window takes each saved one: the same app and title first, then the same app; each window once.
// saved: [{app, title}], open: [{id, app, title}] -> [id | null] per saved entry.
export function matchView(saved, open) {
    const used = new Set(), out = saved.map(() => null);
    for (const pass of [(s, o) => o.app === s.app && o.title === s.title, (s, o) => o.app === s.app]) {
        saved.forEach((s, i) => {
            if (out[i] != null || !s.app) return;
            const o = open.find(x => !used.has(x.id) && pass(s, x));
            if (o) {
                used.add(o.id);
                out[i] = o.id;
            }
        });
    }
    return out;
}

// Reads the saved views (a settings string); anything broken reads as none.
export function parseViews(json) {
    try {
        const v = JSON.parse(json);
        return Array.isArray(v) ? v.filter(x => x && typeof x.name === 'string' && Array.isArray(x.windows)) : [];
    } catch {
        return [];
    }
}
