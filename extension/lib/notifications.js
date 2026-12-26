// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The Notifications panel.
// Pure: GNOME's notifications come in as plain items, the panel's rows go out. No GNOME imports; unit-tested.
//
// item: {id, appId, app, title, body, at (ms), urgency (GNOME's: 0 low, 1 normal, 2 high, 3 critical), unread}

import {N_, _, dateText, fmt, ngettext} from './i18n.js';

// (English here: the level's CSS class; the label shown is translated)
// Translators: a notification's importance, on a small badge in the Notifications panel
export const IMPORTANCE = [N_('Low'), N_('Medium'), N_('High'), N_('Urgent')];
// Translators: the Notifications panel's sections
export const SECTIONS = [['needs', N_('Needs attention')], ['today', N_('Today')], ['week', N_('This week')], ['earlier', N_('Earlier')]];
const DAY = 86400e3;

const startOfDay = t => {const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime();};

// high and critical lead in Needs attention; the rest by day
export function sectionOf(item, now = Date.now()) {
    if ((item.urgency ?? 1) >= 2) return 'needs';
    const day0 = startOfDay(now);
    if (item.at >= day0) return 'today';
    if (item.at >= day0 - 6 * DAY) return 'week';
    return 'earlier';
}

// 10:24 today, Tue this week, 5 Dec before
export function timeLabel(at, now = Date.now()) {
    if (!Number.isFinite(at)) return '';
    const d = new Date(at), day0 = startOfDay(now);
    if (at >= day0) return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (at >= day0 - 6 * DAY) return dateText(d, {weekday: 'short'}, x => x.toLocaleDateString('en-GB', {weekday: 'short'}));
    return dateText(d, {day: 'numeric', month: 'short'}, x => x.toLocaleDateString('en-GB', {day: 'numeric', month: 'short'}));
}

export const importance = urgency => {
    const i = Math.max(0, Math.min(3, Number.isFinite(urgency) ? urgency : 1));
    return {label: _(IMPORTANCE[i]), level: IMPORTANCE[i].toLowerCase()};
};

const oneLine = s => String(s ?? '').replace(/\s+/g, ' ').trim();

// opts: {now, filter ('all' or an appId), query, closed (Set of section ids folded by the user), opened (Set of
// section ids unfolded by the user), expanded (Set of group keys)}
export function notificationView(items, {now = Date.now(), filter = 'all', query = '', closed = new Set(),
    opened = new Set(), expanded = new Set(), chipsMax = 5} = {}) {
    const list = (items ?? []).filter(n => n && n.id !== undefined).slice().sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
    const unread = list.filter(n => n.unread).length;
    // the filters: All, then the apps with the most, each with its count
    const byApp = new Map();
    for (const n of list) {
        // Translators: a notification from an app with no name
        const e = byApp.get(n.appId) ?? {id: n.appId, label: n.app || _('App'), n: 0, newest: 0};
        e.n++; e.newest = Math.max(e.newest, n.at ?? 0);
        byApp.set(n.appId, e);
    }
    const apps = [...byApp.values()].sort((a, b) => b.n - a.n || b.newest - a.newest);
    // Translators: the first filter in the Notifications panel: every app's notifications
    const chips = [{id: 'all', label: _('All'), n: list.length}, ...apps.slice(0, chipsMax).map(({id, label, n}) => ({id, label, n}))];
    if (filter !== 'all' && !byApp.has(filter)) filter = 'all';
    const q = oneLine(query).toLowerCase();
    const shown = list.filter(n => (filter === 'all' || n.appId === filter) &&
        (!q || `${n.title} ${n.body} ${n.app}`.toLowerCase().includes(q)));
    const sections = SECTIONS.map(([id, title]) => {
        const members = shown.filter(n => sectionOf(n, now) === id);
        // several from one app fold into one row with a count, until it is opened
        const groups = new Map();
        for (const n of members) {
            const key = `${id}:${n.appId}`;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(n);
        }
        const rows = [];
        for (const [key, ns] of groups) {
            if (ns.length > 1 && !expanded.has(key) && !q) {
                const top = ns[0];
                rows.push({kind: 'group', key, ids: ns.map(n => n.id), appId: top.appId, app: top.app,
                    // Translators: under a row of several notifications from one app folded into one
                    title: oneLine(top.title), sub: fmt(ngettext('{app} · {n} more', '{app} · {n} more', ns.length - 1), {app: top.app, n: ns.length - 1}), time: timeLabel(top.at, now),
                    unread: ns.some(n => n.unread), count: ns.length, ...importance(Math.max(...ns.map(n => n.urgency ?? 1)))});
            } else {
                for (const n of ns) rows.push({kind: 'one', key: `${key}:${n.id}`, ids: [n.id], appId: n.appId, app: n.app,
                    title: oneLine(n.title), sub: `${n.app}${oneLine(n.body) ? ` · ${oneLine(n.body)}` : ''}`,
                    time: timeLabel(n.at, now), unread: !!n.unread, count: 1, group: ns.length > 1 ? key : null,
                    ...importance(n.urgency ?? 1)});
            }
        }
        // Earlier starts folded; a search opens everything it finds
        const open = !!q || (id === 'earlier' ? opened.has(id) : !closed.has(id));
        return {id, title: _(title), n: members.length, open, rows};
    }).filter(s => s.n);
    return {unread, total: list.length, filter, chips, sections, empty: !sections.length};
}
