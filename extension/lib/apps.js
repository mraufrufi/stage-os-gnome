// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Applications, without GNOME: kinds, the usage rows (For now, Most used this week, Quiet, New today), A-Z with its
// letter index, the Launcher's search, recent files, where an app came from and how it is removed, and which drives
// get a device chip. Pure: tested in test/unit/apps.test.mjs.
//
// Usage is learned only from launches seen on this laptop (apps/catalog.js keeps them in the XDG state folder).
// Until there is enough of it, a row says so or stays hidden: never a made-up order.

import {fuzzy} from './composer.js';
import {_, N_, fmt, weekdayName, monthName, dateText} from './i18n.js';

// The freedesktop main categories, in the order they decide an app's kind (as docs/design/apps/scan.py)
export const KINDS = [
    ['Development', 'Development'], ['Office', 'Office'], ['Graphics', 'Graphics'],
    ['AudioVideo', 'Sound & Video'], ['Audio', 'Sound & Video'], ['Video', 'Sound & Video'],
    ['Network', 'Internet'], ['Game', 'Games'], ['Education', 'Education'], ['Science', 'Education'],
    ['Settings', 'Settings'], ['System', 'System'], ['Utility', 'Utilities'],
];
// (the kinds stay English where they are kept and compared; shown, they are translated: _(kind))
// Translators: the groups apps are sorted into in Applications (their categories)
export const KIND_ORDER = [N_('Development'), N_('Internet'), N_('Trading'), N_('Office'), N_('Graphics'),
    N_('Sound & Video'), N_('Games'), N_('Education'), N_('Utilities'), N_('System'), N_('Settings'), N_('Other')];

// the user's own group (5 Dec): MetaTrader 5, MetaEditor and CrossOver are Trading until he moves one
export const DEFAULT_GROUPS = [{group: 'Trading', match: /^(metatrader|metaeditor|crossover)\b/i}];

// categories: 'A;B;' or ['A', 'B']; groups: the user's own choices {appId: group} (Move to another group)
export function kindOf({id = '', name = '', categories = []} = {}, groups = {}) {
    if (groups[id]) return groups[id];
    for (const g of DEFAULT_GROUPS) if (g.match.test(name)) return g.group;
    const cats = Array.isArray(categories) ? categories : String(categories ?? '').split(';').filter(Boolean);
    return KINDS.find(([c]) => cats.includes(c))?.[1] ?? 'Other';
}

export function kindsInOrder(names) {
    const known = KIND_ORDER.filter(k => names.includes(k));
    return [...known, ...[...new Set(names)].filter(k => !KIND_ORDER.includes(k)).sort((a, b) => a.localeCompare(b))];
}

export function parseGroups(json) {
    try {
        const g = JSON.parse(json || '{}');
        return g && typeof g === 'object' && !Array.isArray(g) ? Object.fromEntries(
            Object.entries(g).filter(([k, v]) => typeof k === 'string' && typeof v === 'string' && v.trim())) : {};
    } catch {
        return {};
    }
}

// ---------- the usage rows ----------

const HOUR = 3600e3, DAY = 24 * HOUR;
export const FOR_NOW = {spanH: 1.5, minDays: 3, minAppDays: 2, max: 4};
export const MOST_USED = {days: 7, minLaunches: 5, minDays: 2, max: 8};
export const QUIET_DAYS = 60;
export const NEW_MS = DAY;

const dayKey = t => {
    const d = new Date(t);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};
// hours apart on the clock (23:30 and 00:30 are one hour apart)
const clockGap = (a, b) => {
    const h = x => {
        const d = new Date(x);
        return d.getHours() + d.getMinutes() / 60;
    };
    const g = Math.abs(h(a) - h(b));
    return Math.min(g, 24 - g);
};

// launches: [[appId, ms]]; known: the app ids that are installed now (others are left out)
// For now: the apps opened around this hour on at least two different days; it needs three days of launches first.
export function forNow(launches, now, known = null, o = FOR_NOW) {
    const ok = launches.filter(([id]) => !known || known.has(id));
    const days = new Set(ok.map(([, t]) => dayKey(t)));
    if (days.size < o.minDays) return {ready: false, apps: [], days: days.size};
    const by = new Map();
    for (const [id, t] of ok) {
        if (t > now || clockGap(t, now) > o.spanH) continue;
        const e = by.get(id) ?? {id, count: 0, days: new Set(), last: 0};
        e.count++;
        e.days.add(dayKey(t));
        e.last = Math.max(e.last, t);
        by.set(id, e);
    }
    const apps = [...by.values()].filter(e => e.days.size >= o.minAppDays)
        .sort((a, b) => b.days.size - a.days.size || b.count - a.count || b.last - a.last)
        .slice(0, o.max).map(e => ({id: e.id, count: e.count, days: e.days.size, last: e.last}));
    return {ready: true, apps, days: days.size};
}

// Most used this week: by launches in the last seven days, once there are enough of them
export function mostUsed(launches, now, known = null, o = MOST_USED) {
    const week = launches.filter(([id, t]) => t <= now && now - t < o.days * DAY && (!known || known.has(id)));
    const days = new Set(week.map(([, t]) => dayKey(t)));
    if (week.length < o.minLaunches || days.size < o.minDays) return {ready: false, apps: [], launches: week.length};
    const by = new Map();
    for (const [id, t] of week) {
        const e = by.get(id) ?? {id, count: 0, last: 0};
        e.count++;
        e.last = Math.max(e.last, t);
        by.set(id, e);
    }
    return {ready: true, apps: [...by.values()].sort((a, b) => b.count - a.count || b.last - a.last).slice(0, o.max),
        launches: week.length};
}

// The last launch of each app
export function lastLaunch(launches) {
    const m = new Map();
    for (const [id, t] of launches) if (t > (m.get(id) ?? 0)) m.set(id, t);
    return m;
}

// Quiet: installed apps not opened for 60 days. Only once Stage OS has watched for 60 days (since: when it began).
export function quiet(ids, launches, since, now, days = QUIET_DAYS) {
    if (!since || now - since < days * DAY) return {ready: false, apps: [], watchedDays: Math.floor((now - (since || now)) / DAY)};
    const last = lastLaunch(launches);
    return {ready: true, apps: ids.filter(id => now - (last.get(id) ?? 0) >= days * DAY)};
}

// New today: first seen in the last day, after the first look (the apps there at the start carry its time: not new)
export function newToday(seen, since, now, ms = NEW_MS) {
    return Object.entries(seen ?? {}).filter(([, t]) => t > since && now - t < ms && t <= now)
        .sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

// The state file kept on the laptop: {since, seen: {id: ms}, launches: [[id, ms]]}
export const KEEP_DAYS = 120, KEEP_LAUNCHES = 20000;
export function parseState(text, now) {
    let s = {};
    try {
        s = JSON.parse(text || '{}') ?? {};
    } catch {}
    const launches = (Array.isArray(s.launches) ? s.launches : [])
        .filter(x => Array.isArray(x) && typeof x[0] === 'string' && Number.isFinite(x[1]));
    return {since: Number.isFinite(s.since) ? s.since : null, seen: s.seen && typeof s.seen === 'object' ? s.seen : {},
        launches: prune(launches, now)};
}
export function prune(launches, now) {
    return launches.filter(([, t]) => now - t < KEEP_DAYS * DAY).slice(-KEEP_LAUNCHES);
}

// What is installed now against what was seen: the new ids get now (all of them at the first look: since = now)
export function seeInstalled(state, ids, now) {
    const seen = {...state.seen};
    const since = state.since ?? now;
    let changed = state.since === null;
    for (const id of ids) {
        if (!(id in seen)) {
            seen[id] = state.since === null ? since : now;
            changed = true;
        }
    }
    // removed apps are forgotten here (an app installed again later is new again)
    for (const id of Object.keys(seen)) {
        if (!ids.includes(id)) {
            delete seen[id];
            changed = true;
        }
    }
    return {state: {...state, since, seen}, changed};
}

// ---------- A-Z, by kind, recent ----------

const collator = (a, b) => a.localeCompare(b, undefined, {sensitivity: 'base'});
// The letter an app files under: its first letter (Latin capitalised, accents off), any other script under its own
// first character, digits under #
export function letterOf(name) {
    const n = String(name ?? '').trim();
    const c = [...n][0] ?? '#';
    if (/[0-9]/.test(c)) return '#';
    return c.normalize('NFD')[0].toLocaleUpperCase();
}

// apps: [{id, name, kind}] -> [{key, apps}]
export function azGroups(apps) {
    const sorted = [...apps].sort((a, b) => collator(a.name, b.name));
    const out = [];
    for (const a of sorted) {
        const k = letterOf(a.name);
        if (out.at(-1)?.key !== k) out.push({key: k, apps: []});
        out.at(-1).apps.push(a);
    }
    return out;
}

export function kindGroups(apps) {
    const by = new Map();
    for (const a of apps) by.set(a.kind, [...(by.get(a.kind) ?? []), a]);
    return kindsInOrder([...by.keys()]).map(k => ({key: k, apps: by.get(k).sort((a, b) => collator(a.name, b.name))}));
}

// Recent: the apps launched lately, newest first; the rest (never launched here) under "Not opened yet"
export function recentGroups(apps, launches) {
    const last = lastLaunch(launches);
    const opened = apps.filter(a => last.has(a.id)).sort((a, b) => last.get(b.id) - last.get(a.id));
    const rest = apps.filter(a => !last.has(a.id)).sort((a, b) => collator(a.name, b.name));
    return [...(opened.length ? [{key: _('Opened lately'), apps: opened}] : []),
        ...(rest.length ? [{key: _('Not opened yet'), apps: rest}] : [])];
}

// the labels are shown with _(label)
// Translators: how the apps in Applications are sorted: by name (A to Z), by kind, by when they were last opened
export const SORTS = [['az', N_('A–Z')], ['kind', N_('By kind')], ['recent', N_('Recent')]];
export function allGroups(apps, sort, launches = []) {
    if (sort === 'kind') return kindGroups(apps);
    if (sort === 'recent') return recentGroups(apps, launches);
    return azGroups(apps);
}

// ---------- the Launcher's search ----------

// apps: [{id, name, words, kind}]; the best first, as the composer matches ("frfx" finds Firefox)
export function searchApps(q, apps, limit = 6) {
    q = String(q ?? '').trim();
    if (!q) return [];
    return apps.map(a => {
        const w = fuzzy(q, a.words ?? '');
        return {a, score: Math.max(fuzzy(q, a.name), w >= 0.7 ? w * 0.8 : 0, fuzzy(q, a.kind) >= 0.95 ? 0.5 : 0)};
    }).filter(x => x.score > 0.28).sort((x, y) => y.score - x.score || collator(x.a.name, y.a.name))
        .slice(0, limit).map(x => x.a);
}

// ---------- when, in words ----------

const pad = n => String(n).padStart(2, '0');
export function whenText(t, now) {
    const d = new Date(t), n = new Date(now);
    const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    // Translators: when an app was last opened ("last opened today 14:05"); {time} is the time of day
    if (dayKey(t) === dayKey(now)) return fmt(_('today {time}'), {time});
    // Translators: when an app was last opened ("last opened yesterday 14:05"); {time} is the time of day
    if (dayKey(t) === dayKey(now - DAY)) return fmt(_('yesterday {time}'), {time});
    // Translators: when an app was last opened ("last opened Monday 14:05"); {weekday} is a day's name
    if (now - t < 6 * DAY) return fmt(_('{weekday} {time}'), {weekday: weekdayName(d), time});
    const thisYear = d.getFullYear() === n.getFullYear();
    return dateText(d, {day: 'numeric', month: 'short', ...(thisYear ? {} : {year: 'numeric'})},
        x => `${x.getDate()} ${monthName(x, 'short')}` + (thisYear ? '' : ` ${x.getFullYear()}`));
}

// "Sat evening", for For now's caption
export function partOfDay(now) {
    const d = new Date(now), h = d.getHours(), day = weekdayName(d, 'short');
    // Translators: For now's caption in Applications: a short day name and a part of the day ("Sat night")
    if (h < 5 || h >= 22) return fmt(_('{day} night'), {day});
    // Translators: For now's caption in Applications: a short day name and a part of the day ("Sat morning")
    if (h < 12) return fmt(_('{day} morning'), {day});
    // Translators: For now's caption in Applications: a short day name and a part of the day ("Sat afternoon")
    if (h < 17) return fmt(_('{day} afternoon'), {day});
    // Translators: For now's caption in Applications: a short day name and a part of the day ("Sat evening")
    return fmt(_('{day} evening'), {day});
}

// ---------- recent files (GTK's recently-used.xbel, read only) ----------

const unxml = s => String(s).replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
export function parseRecent(xml, limit = 20) {
    const out = [];
    const re = /<bookmark\s+([^>]*)>([\s\S]*?)<\/bookmark>/g;
    let m;
    while ((m = re.exec(String(xml ?? '')))) {
        const attr = k => m[1].match(new RegExp(`\\b${k}="([^"]*)"`))?.[1];
        const href = unxml(attr('href') ?? '');
        if (!href.startsWith('file://')) continue;
        const modified = Date.parse(attr('visited') ?? attr('modified') ?? '') || Date.parse(attr('modified') ?? '') || 0;
        const apps = [...m[2].matchAll(/<bookmark:application\s+name="([^"]*)"[^>]*modified="([^"]*)"/g)]
            .map(x => ({name: unxml(x[1]), t: Date.parse(x[2]) || 0})).sort((a, b) => b.t - a.t);
        let path = href.slice(7);
        try {
            path = decodeURIComponent(path);
        } catch {}
        const name = path.split('/').pop();
        const ext = name.includes('.') ? name.split('.').pop().toUpperCase().slice(0, 4) : '';
        const app = apps[0]?.name ?? '';
        out.push({uri: href, path, name, ext, modified: Math.max(modified, apps[0]?.t ?? 0),
            app: /^(gnome-shell|org\.gnome\.Shell)$/i.test(app) ? '' : app});
    }
    return out.sort((a, b) => b.modified - a.modified).slice(0, limit);
}

// ---------- where an app came from, and how it is removed ----------

// path: the desktop entry's file; home: the user's data folder (~/.local/share)
export function sourceOf(path = '', {dataHome = '', exec = ''} = {}) {
    const p = String(path ?? '');
    if (/\/snapd\/desktop\/applications\//.test(p)) return 'snap';
    if (/\/flatpak\/exports\/share\/applications\//.test(p)) return 'flatpak';
    if (dataHome && p.startsWith(`${dataHome.replace(/\/$/, '')}/applications/`)) return /\bwine/i.test(exec) ? 'wine' : 'own';
    return 'apt';
}
export const SOURCE_TEXT = {snap: 'App Center (snap)', flatpak: 'Flatpak', apt: "Ubuntu's apt", own: 'your own entry',
    wine: 'your own entry (Wine)'};

// What Remove… opens, after the user says yes (Stage OS never removes software itself):
//   snap: App Center on the snap's page; flatpak and apt: App Center by the app's AppStream id;
//   own entries: the app's own uninstaller when it has one beside it, else its folder in Files
export function removeTarget({id = '', source = 'apt', snap = '', flatpak = '', uninstaller = '', folder = ''} = {}) {
    const bare = String(id).replace(/\.desktop$/, '');
    if (source === 'snap') return {how: 'app-center', uri: `snap://${snap || bare.split('_')[0]}`};
    if (source === 'flatpak') return {how: 'app-center', uri: `appstream://${flatpak || bare}`};
    if (source === 'apt') return {how: 'app-center', uri: `appstream://${bare}`};
    if (uninstaller) return {how: 'uninstaller', app: uninstaller};
    return {how: 'folder', uri: folder ? `file://${folder}` : ''};
}

// ---------- the device chip ----------

// mounts: [{name, removable, canEject, canUnmount, shadowed}] -> the ones that get a chip (a removable drive)
export function chipMounts(mounts) {
    return mounts.filter(m => !m.shadowed && (m.removable || m.canEject) && (m.canEject || m.canUnmount));
}

export function bytesText(n) {
    if (!Number.isFinite(n) || n < 0) return '';
    const u = ['bytes', 'kB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (n >= 1000 && i < u.length - 1) {
        n /= 1000;
        i++;
    }
    return `${i && n < 10 ? n.toFixed(1) : Math.round(n)} ${u[i]}`;
}
