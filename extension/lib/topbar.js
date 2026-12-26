// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The Stage's top row in Stage OS, as Mantiq's Stage v4 draws it (public/js/app.js, clean.js, mind.js; read only):
// the three numbers (needs you · in motion · done today), the NOW / NEXT strip, the Mantiq chip and History.
// Pure: no GNOME imports, unit-tested by Node.

import {_, dateText, fmt, monthName, ngettext, weekdayName} from './i18n.js';

const isBuild = c => !!c && c.kind === 'task' && /^build-/.test(String(c.id || ''));
const needsYou = c => !!c && (c.status === 'needs-you' || (c.kind === 'reminder' && !!c.fired));

// needs · working · waiting · done · reference, as clean.js statusOf
export function statusOf(c) {
    if (!c) return 'reference';
    if (needsYou(c)) return 'needs';
    const s = String(c.status || '');
    if (s === 'working' || s === 'running') return 'working';
    if (s === 'waiting' || s === 'paused' || s === 'blocked') return 'waiting';
    if (s === 'done') return 'done';
    return 'reference';
}

const stamp = c => Number.isFinite(c.updatedAt) ? c.updatedAt : Number.isFinite(c.createdAt) ? c.createdAt : NaN;
function sameDay(a, b) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    const x = new Date(a), y = new Date(b);
    return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

// clean.js counts: doneToday is the Stage's number (it also counts what already left the Stage today)
export function stageCounts(cards, decisions, now = Date.now(), doneToday = NaN) {
    const live = (cards || []).filter(c => c && c.id && !isBuild(c) && c.kind !== 'dot');
    const needs = live.filter(needsYou).length + (decisions || []).filter(d => d && d.id).length;
    const motion = live.filter(c => ['working', 'waiting'].includes(statusOf(c))).length;
    const here = live.filter(c => statusOf(c) === 'done' && sameDay(stamp(c), now)).length;
    return {needs, motion, doneToday: Number.isFinite(doneToday) ? Math.max(doneToday, here) : here};
}

// app.js renderNow: what runs this moment (two at most), then what comes next from Mantiq's promises (one when
// something runs, else three). null when there is nothing to show.
// -> {label: 'Now' | 'Next', items: [{run: true, text, step, progress} | {run: false, text, at}]}
export function nowStrip(n) {
    const run = Array.isArray(n?.running) ? n.running.filter(r => r && r.text) : [];
    const next = Array.isArray(n?.next) ? n.next.filter(x => x && x.text) : [];
    if (!run.length && !next.length) return null;
    const items = [
        ...run.slice(0, 2).map(r => ({run: true, text: String(r.text), step: r.step ? String(r.step) : '',
            progress: r.kind === 'install' && r.progress ? Math.max(4, Math.min(100, Number(r.progress) || 0)) : null})),
        ...next.slice(0, run.length ? 1 : 3).map(x => ({run: false, text: String(x.text), at: x.at ? String(x.at) : ''})),
    ];
    // Translators: the Stage's strip over the world: what Mantiq runs now, or what comes next
    return {label: run.length ? _('Now') : _('Next'), items};
}

// mind.js: "50/60 · 5 promises" (the score only on a narrow screen), else "Mantiq"
export function mindChipText(chip, narrow = false) {
    const c = chip || {};
    const n = Number(c.promises) || 0;
    // Translators: on the Mantiq chip over the world: how many promises Mantiq has open
    return [c.score, !narrow && n ? fmt(ngettext('{n} promise', '{n} promises', n), {n}) : ''].filter(Boolean).join(' · ') || 'Mantiq';
}

const pad = n => String(n).padStart(2, '0');
export const hhmm = t => {
    const d = new Date(t);
    return Number.isNaN(d.getTime()) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const localDay = (t = Date.now()) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// History (a window like Settings, 18 Dec): a day's conversation. data: GET /history[?day=] ->
// {day, days, items: [{role, text, at, refs}]} -> {day, days: [{day, label, note, group, on}] (fourteen at most),
// items: [{you, who, at, sep, text, raw, files, refs: [{id, title}]}]}
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const dateOf = day => {const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d);};
const daysAgo = (day, now) => Math.round((dateOf(localDay(now)) - dateOf(day)) / 864e5);

// a day in the side list: Today, Yesterday, this week's weekdays (with the date beside), then dates
export function dayLabel(day, now = Date.now()) {
    const d = dateOf(day), ago = daysAgo(day, now);
    const wd = weekdayName(d), short = dateText(d, {weekday: 'short', day: 'numeric'}, x => `${weekdayName(x, 'short')} ${x.getDate()}`);
    // Translators: History's list of days, grouped under This week and Earlier
    if (ago === 0) return {label: _('Today'), note: short, group: _('This week')};
    if (ago === 1) return {label: _('Yesterday'), note: short, group: _('This week')};
    if (ago > 1 && ago < 7) return {label: wd, note: String(d.getDate()), group: _('This week')};
    return {label: dateText(d, {weekday: 'long', day: 'numeric', month: 'short'}, x => `${wd} ${x.getDate()} ${monthName(x, 'short')}`),
        note: '', group: _('Earlier')};
}

// the window's title and the line under it: "Today", "Friday 18 December · 9 messages"
export function dayTitle(day, count, now = Date.now()) {
    if (!DAY_RE.test(String(day))) return {title: _('History'), line: ''};
    const d = dateOf(day), ago = daysAgo(day, now);
    const full = dateText(d, {weekday: 'long', day: 'numeric', month: 'long'}, x => `${weekdayName(x)} ${x.getDate()} ${monthName(x)}`);
    const title = ago === 0 ? _('Today') : ago === 1 ? _('Yesterday') : full;
    // Translators: under History's title: how many messages that day's conversation has
    const said = count ? fmt(ngettext('{n} message', '{n} messages', count), {n: count}) : _('Nothing said');
    // (the parts stay joined by " · ": the History window replaces the last one while it finds a word)
    return {title, line: `${ago <= 1 ? `${full} · ` : ''}${said}`};
}

const GAP_MS = 30 * 60e3;   // a pause this long gets a time mark
export function historyView(data, now = Date.now()) {
    const d = data && typeof data === 'object' ? data : {};
    const day = typeof d.day === 'string' && DAY_RE.test(d.day) ? d.day : '';
    const all = Array.isArray(d.days) && d.days.length ? d.days : day ? [day] : [];
    const days = all.filter(x => typeof x === 'string' && DAY_RE.test(x)).slice(0, 14).map(x => ({day: x, ...dayLabel(x, now), on: x === day}));
    let last = null;
    const items = (Array.isArray(d.items) ? d.items : []).filter(it => it && typeof it.text === 'string').map(it => {
        const you = !!it.role && !['mantiq', 'assistant', 'system'].includes(it.role);   // the user, whatever Mantiq calls them
        // "[Attached files: a/b-x.png, c.pdf]": the files by name, beside the words
        let files = [];
        const text = it.text.replace(/\s*\[Attached files: ([^\]]+)\]/, (m, p) => {
            files = p.split(', ').map(x => x.split('/').pop().replace(/^[a-z0-9]+-/, ''));
            return '';
        }).trim();
        const at = Number(it.at) || 0;
        const sep = at && (last === null || at - last >= GAP_MS) ? hhmm(at) : '';
        if (at) last = at;
        // Translators: who said it, over a message in History (You · 12:00; Mantiq · 12:01)
        return {you, at, sep, who: you ? fmt(_('You · {time}'), {time: hhmm(at)}) : `Mantiq · ${hhmm(at)}`, text, raw: text, files,
            refs: you && Array.isArray(it.refs) ? it.refs.map(r => ({id: String(r?.id ?? ''), title: String(r?.title || r?.id || '')})).filter(r => r.title) : []};
    });
    return {day, days, items};
}

// a word found in a text, case aside: the text in parts [[words, found], ...]; and how many times
export function findParts(text, word) {
    const t = String(text ?? ''), w = String(word ?? '').trim().toLowerCase();
    if (!w) return {parts: [[t, false]], count: 0};
    const parts = [], low = t.toLowerCase();
    let i = 0, count = 0;
    for (let j = low.indexOf(w); j >= 0; j = low.indexOf(w, j + w.length)) {
        if (j > i) parts.push([t.slice(i, j), false]);
        parts.push([t.slice(j, j + w.length), true]);
        i = j + w.length;
        count++;
    }
    if (i < t.length) parts.push([t.slice(i), false]);
    return {parts, count};
}

// Only a day the Stage named, as a query: /history or /history?day=YYYY-MM-DD
export function historyPath(day = '') {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(day)) ? `/history?day=${day}` : '/history';
}
