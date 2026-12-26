// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Which place each window belongs to. Pure: no GNOME imports, tested in test/unit.
//
// Places, in this order (the order never changes, so places stay put):
//   Needs you   a window asking for attention (GNOME's demands-attention or urgent flag); it goes back when answered
//   In motion   used in the last hour, and not in a project
//   <projects>  windows of a project: the group the user dragged it to, else its folder, else its title; A to Z
//   Resting     everything else
// A window not used for `dotHours` shrinks to a dot at its place's edge, unless the user grew it back.

import {_} from './i18n.js';

export const DEFAULT_PROJECTS = [
    {name: 'Voxity', dirs: ['voxity'], words: ['voxity']},
    {name: 'Invoverse', dirs: ['invoverse'], words: ['invoverse']},
    {name: 'PSEB', dirs: ['pseb'], words: ['pseb']},
    {name: 'Mantiq', dirs: ['Assistant'], words: ['mantiq']},
];

export const NEEDS = 'needs', MOTION = 'motion', REST = 'rest';
export const projectRegion = name => `p:${name}`;
export const isProjectRegion = id => typeof id === 'string' && id.startsWith('p:');
export const projectOf = id => (isProjectRegion(id) ? id.slice(2) : null);

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRe = w => new RegExp(`(^|[^a-z0-9])${escapeRe(w.toLowerCase())}([^a-z0-9]|$)`);

// The project folder a path or title points into: "~/Invo-Services/voxity/src" -> "voxity".
export function dirUnderRoot(text, root, home) {
    if (!text || !root) return null;
    const roots = [root];
    if (home && root.startsWith(home + '/')) roots.push('~' + root.slice(home.length));
    for (const r of roots) {
        const i = text.indexOf(r + '/');
        if (i < 0) continue;
        const m = text.slice(i + r.length + 1).match(/^[^/\s:'"—–|·]+/);
        if (m) return m[0];
    }
    return null;
}

// The project a window belongs to by its folder, then its title. Returns a project name or null.
export function matchProject(win, projects, {root, home} = {}) {
    const title = (win.title || '').toLowerCase();
    // 1. the folder (the window's working folder, or a path in its title) under the projects root
    for (const src of [win.folder, win.title]) {
        const dir = dirUnderRoot(src, root, home);
        if (!dir) continue;
        const p = projects.find(p => (p.dirs || []).some(d => dir.toLowerCase().startsWith(d.toLowerCase())));
        if (p) return p.name;
        if (!dir.startsWith('.')) return dir;   // any other folder there is a project of its own
    }
    // 2. a project's word in the title ("main.rs — voxity — Visual Studio Code")
    let best = null, bestLen = 0;
    for (const p of projects) {
        for (const w of p.words || []) {
            if (w.length > bestLen && wordRe(w).test(title)) {
                best = p.name; bestLen = w.length;
            }
        }
    }
    return best;
}

// wins: [{id, title, folder, attention, lastUsed, seq, appName}]
// opts: {now, motionMs, dotMs, projects, assigned: {id: regionId}, grown: Set<id>, root, home}
// Returns [{id, title, kind, amber, windows: [id], dots: [id]}], empty places left out.
export function classify(wins, opts) {
    const {now, motionMs = 3600e3, dotMs = 3 * 3600e3, projects = DEFAULT_PROJECTS, assigned = {},
        grown = new Set()} = opts;
    const needs = [], motion = [], rest = [], byProject = new Map();
    const place = new Map();   // id -> region id (where it lives when it is not asking for attention)
    for (const w of wins) {
        let region = assigned[w.id];
        if (region === NEEDS) region = undefined;   // Needs you is not a place to keep a window in
        if (!region) {
            const p = matchProject(w, projects, opts);
            if (p) region = projectRegion(p);
        }
        if (!region || region === MOTION || region === REST)
            region = now - (w.lastUsed ?? now) < motionMs ? MOTION : REST;
        place.set(w.id, region);
    }
    const dotted = w => dotMs > 0 && !w.attention && !grown.has(w.id) && now - (w.lastUsed ?? now) >= dotMs;
    const sorted = [...wins].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    for (const w of sorted) {
        if (w.attention) {
            needs.push(w);
            continue;
        }
        const r = place.get(w.id);
        if (r === MOTION) motion.push(w);
        else if (r === REST) rest.push(w);
        else {
            if (!byProject.has(r)) byProject.set(r, []);
            byProject.get(r).push(w);
        }
    }
    const region = (id, title, kind, list, amber = false) => ({
        id, title, kind, amber,
        windows: list.filter(w => !dotted(w)).map(w => w.id),
        dots: list.filter(w => dotted(w)).map(w => w.id),
    });
    const out = [];
    // Translators: a place in the world: windows asking for the user's attention
    if (needs.length) out.push(region(NEEDS, _('Needs you'), 'needs', needs, true));
    // Translators: a place in the world: windows used in the last hour
    if (motion.length) out.push(region(MOTION, _('In motion'), 'motion', motion));
    for (const id of [...byProject.keys()].sort((a, b) => a.localeCompare(b, undefined, {sensitivity: 'base'})))
        out.push(region(id, projectOf(id), 'project', byProject.get(id)));
    // Translators: a place in the world: windows not used for a while
    if (rest.length) out.push(region(REST, _('Resting'), 'rest', rest));
    return out;
}

// Where a dropped window should be remembered: a project keeps it there; In motion or Resting forget the project.
export function assignmentFor(regionId) {
    if (isProjectRegion(regionId)) return regionId;
    if (regionId === MOTION || regionId === REST) return MOTION;
    return null;   // Needs you, or outside any place: nothing changes
}

// Remembered drags, kept across log-outs by app and title (in-session by window). Newest last; capped.
export function rememberAssignment(list, entry, cap = 300) {
    const out = list.filter(e => !(e.app === entry.app && e.title === entry.title));
    out.push(entry);
    return out.slice(-cap);
}

export function recallAssignment(list, app, title) {
    for (let i = list.length - 1; i >= 0; i--)
        if (list[i].app === app && list[i].title === title) return list[i].region;
    return null;
}
