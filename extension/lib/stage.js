// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Reading the Stage (Mantiq's Stage on this computer) for Stage OS: the chip and the world. Pure: no GNOME imports,
// tested in test/unit. What the user sends goes through stage/client.js.
import {_, ngettext, fmt} from './i18n.js';

// What needs the user, as lib/stagecards.js says it (not imported: stagecards imports this file)
const needsYou = c => c.status === 'needs-you' || (c.kind === 'reminder' && !!c.fired);
const inWorld = c => !!c && !!c.id && !(c.kind === 'task' && String(c.id).startsWith('build-'));

// Server-sent events, fed line by line. Calls onEvent(name, data) for each complete event.
export class EventStreamParser {
    constructor(onEvent) {
        this._onEvent = onEvent;
        this._name = 'message';
        this._data = [];
    }

    line(l) {
        if (l === null || l === undefined) return;
        l = l.replace(/\r$/, '');
        if (l === '') {
            if (this._data.length) {
                let data = this._data.join('\n');
                try {
                    data = JSON.parse(data);
                } catch {}
                this._onEvent(this._name, data);
            }
            this._name = 'message';
            this._data = [];
            return;
        }
        if (l.startsWith(':')) return;   // a keep-alive comment
        const i = l.indexOf(':');
        const field = i < 0 ? l : l.slice(0, i);
        const value = i < 0 ? '' : l.slice(i + 1).replace(/^ /, '');
        if (field === 'event') this._name = value;
        else if (field === 'data') this._data.push(value);
    }
}

// What the chip shows, kept up to date from the stream's events.
export class StageSummary {
    constructor() {
        this.cards = [];
        this.decisions = [];
        this.busy = false;
        this.line = '';
        this.lineAt = 0;
        this.online = false;
        this.snap = {};        // the Stage as its snapshot gave it, kept up to date (cards, decisions, day, tts, ...)
        this.answer = null;    // Mantiq's last answer {asked, say, details, at, client, ...}
        this.nowBar = null;    // {running: [{text, step, kind, progress}], next: [{text, at}]}
        this.doneToday = NaN;  // the Stage's count of what was done today
        this.away = [];        // "While you were away": GET /away's unseen items (lib/away.js)
    }

    // returns true when something the chip shows changed
    apply(name, data) {
        const before = JSON.stringify(this.view());
        if (name === 'snapshot' && data && typeof data === 'object') {
            this.snap = {...data};
            if (data.lastAnswer) this.answer = data.lastAnswer;
            this.cards = Array.isArray(data.cards) ? data.cards : [];
            this.decisions = Array.isArray(data.decisions) ? data.decisions : [];
            this.busy = !!data.busy;
            if (data.nowBar && typeof data.nowBar === 'object') this.nowBar = data.nowBar;
            if (Number.isFinite(data.doneToday)) this.doneToday = data.doneToday;
        } else if (name === 'now' && data && typeof data === 'object') {
            this.nowBar = data;   // what runs now and what comes next (the Stage's NOW / NEXT strip)
        } else if (name === 'done' && data && Number.isFinite(data.today)) {
            this.doneToday = data.today;
        } else if (name === 'cards' && Array.isArray(data)) {
            this.cards = data;
        } else if (name === 'decisions' && Array.isArray(data)) {
            this.decisions = data;
        } else if (name === 'seen' && data && Number.isFinite(data.at)) {
            // "Got it" on some screen: the one marker moves, and what it covers is seen here too
            const at = Math.max(Number(this.snap.awaySeen) || 0, data.at);
            this.snap = {...this.snap, awaySeen: at};
            this.away = this.away.filter(it => it.at > at);
        } else if (name === 'answer' && data && typeof data === 'object') {
            this.answer = data;
        } else if (['day', 'self', 'fillers', 'tidy', 'voice'].includes(name)) {
            this.snap = {...this.snap, [name]: data};
        } else if (name === 'busy' && data && typeof data === 'object') {
            this.busy = !!data.busy;
            if (!this.busy) this.line = '';
        } else if (name === 'live' && data && typeof data.text === 'string') {
            this.line = data.text;
            this.lineAt = data.at || 0;
        }
        return JSON.stringify(this.view()) !== before;
    }

    needsYou() {
        // the same rule as the world's Needs you and the top row: every card
        // that needs him (fired reminders too, builds and dots never, as the Stage page) and every decision
        const cards = this.cards.filter(c => inWorld(c) && c.kind !== 'dot' && needsYou(c)).length;
        return cards + this.decisions.filter(d => d && d.id).length;
    }

    // {text, state: 'offline' | 'working' | 'ready', count}
    view() {
        if (!this.online) return {text: 'Mantiq', state: 'offline', count: 0};
        const count = this.needsYou();
        // Translators: the Mantiq chip in the top bar while Mantiq works
        if (this.busy) return {text: shorten(this.line ? `Mantiq · ${this.line}` : _('Mantiq · working'), 40), state: 'working', count};
        return {text: 'Mantiq', state: 'ready', count};
    }
}

export function shorten(s, n) {
    s = String(s).replace(/\s+/g, ' ').trim();
    return s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;
}

// Only a Stage on this computer may be read.
export function isLocalUrl(url) {
    return /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(String(url));
}

// ---------- Mantiq in the world: the Stage's cards that need the user, as the world shows them ----------

const IMPORTANT = new Set(['high', 'urgent']);

// "5 min", "2 h", "3 d" since a time in ms
export function ago(at, now = Date.now()) {
    if (!at || !isFinite(at)) return '';
    const m = Math.max(0, Math.round((now - at) / 60000));
    // Translators: how long ago, on a card: just now
    if (m < 1) return _('now');
    // Translators: how long ago, on a card: minutes (short)
    if (m < 60) return fmt(ngettext('{n} min', '{n} min', m), {n: m});
    const h = Math.round(m / 60), d = Math.round(m / 1440);
    // Translators: how long ago, on a card: hours (short)
    if (m < 48 * 60) return fmt(ngettext('{n} h', '{n} h', h), {n: h});
    // Translators: how long ago, on a card: days (short)
    return fmt(ngettext('{n} d', '{n} d', d), {n: d});
}

const asText = v => typeof v === 'string' ? v : v && typeof v === 'object' && typeof v.text === 'string' ? v.text : '';

// The cards and decisions waiting for the user: [{id, kind, title, lines, eye, at, age, important}], the important
// ones first, then the newest. Read only: nothing here can answer them.
export function needsCards(summary, now = Date.now()) {
    const cards = (summary?.cards ?? []).filter(c => c && c.status === 'needs-you' && c.id).map(c => ({
        id: String(c.id), kind: 'card',
        title: shorten(c.title || _('Needs you'), 90),
        lines: (Array.isArray(c.lines) ? c.lines : []).map(asText).filter(Boolean).slice(0, 2).map(l => shorten(l, 160)),
        eye: IMPORTANT.has(c.importance) ? _('Needs you · important') : _('Needs you'),
        at: c.updatedAt || c.createdAt || 0,
        important: IMPORTANT.has(c.importance),
    }));
    const decisions = (summary?.decisions ?? []).filter(d => d && d.id).map(d => ({
        id: String(d.id), kind: 'decision',
        title: shorten(d.title || d.name || _('A decision'), 90),
        lines: [asText(d.detail) || asText(d.question)].filter(Boolean).map(l => shorten(l, 160)),
        eye: _('Decision'), at: d.at || d.createdAt || 0, important: true,
    }));
    return [...cards, ...decisions]
        .sort((a, b) => Number(b.important) - Number(a.important) || b.at - a.at)
        .map(c => ({...c, age: ago(c.at, now)}));
}

// the user's Stage launcher's command, opening at a link instead of its usual address: the one --app=<base> swapped,
// everything else (starting the Stage's service first) kept. null when the command has no such address.
export function stageCommand(cmd, base, link) {
    const from = `--app=${base}`;
    const i = String(cmd ?? '').indexOf(from);
    if (i < 0 || !link || /['"\\\s%]/.test(link)) return null;
    const after = cmd[i + from.length];
    if (after !== undefined && !/[\s'"]/.test(after)) return null;   // a longer address, not this one
    return `${cmd.slice(0, i)}--app=${link}${cmd.slice(i + from.length)}`;
}

// The Stage's own deep link to a card (/#go=<id>, which the Stage flies to). Only ids the Stage reads that way.
export function cardLink(base, id) {
    const b = String(base ?? '').replace(/\/+$/, '');
    if (!isLocalUrl(b) || !/^[\w:/-]{1,120}$/.test(String(id ?? ''))) return null;
    return `${b}/#go=${id}`;
}
