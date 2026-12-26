// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Mantiq's settings in Stage OS Settings (Stage contract 1.1, section 6b): GET /api/settings/schema lists Mantiq's
// sections and their fields; Stage OS draws them with its own controls and sends each change back. Mantiq owns them.
// The schema is data from the Stage on this computer: it never chooses code here. Everything is plain text, capped,
// and only the routes below are ever called from it. Pure: tested in test/unit.

import {_, N_} from './i18n.js';

export const TYPES = new Set(['toggle', 'choice', 'text', 'number', 'secret', 'action', 'info', 'time', 'form']);
// where a secret may be sent (contract 1.2): the licence key, a setting, the engine's sign-in code and token; (1.4) the
// calendar link and the off-site copy's
export const SECRET_ROUTES = new Set(['/licence/activate', '/settings/save', '/signin/code', '/secrets/engine-token',
    '/secrets/calendar', '/secrets/offsite']);
// where a form may be sent (contract 1.4): a mailbox, a routine, Invoverse, the Stage's login password
export const FORM_ROUTES = new Set(['/secrets/mailbox', '/routines/save', '/secrets/invoverse', '/secrets/stage-password', '/backup/import']);
export const INPUT_KINDS = new Set(['text', 'password', 'choice', 'time']);
const NAME_RE = /^[a-z][A-Za-z0-9_]{0,30}$/;
const ID_RE = /^[a-z0-9-]{1,40}$/;
// "HH:MM", 00:00 to 23:59
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const CAP = {sections: 12, fields: 40, options: 24, title: 60, label: 80, line: 240, value: 160, path: 80, id: 40, inputs: 8, actions: 3, args: 8};

const text = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
const plain = v => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const finite = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// the schema as Stage OS keeps it, or null when it is not one
export function cleanSchema(data) {
    if (!data || typeof data !== 'object' || !Array.isArray(data.sections)) return null;
    const sections = [];
    for (const sec of data.sections.slice(0, CAP.sections)) {
        const id = text(sec?.id, CAP.id);
        if (!/^[a-z0-9-]+$/.test(id) || sections.some(s => s.id === id)) continue;
        const fields = [];
        for (const f of (Array.isArray(sec.fields) ? sec.fields : []).slice(0, CAP.fields)) {
            const c = cleanField(f);
            if (c) fields.push(c);
        }
        sections.push({id, title: text(sec.title, CAP.title) || id, line: text(sec.line, CAP.line) || null,
            known: sec.known === true, fields});
    }
    return {contract: text(data.contract, 10), rev: text(data.rev, 64) || null, sections};
}

function cleanField(f) {
    if (!f || typeof f !== 'object' || !TYPES.has(f.type)) return null;
    const path = text(f.path, CAP.path);
    if (!path) return null;
    const c = {path, type: f.type, label: text(f.label, CAP.label) || path, line: text(f.line, CAP.line) || null};
    if (f.type === 'secret') c.set = f.set === true;   // a secret's value never comes here: only whether one is saved
    else if (f.type === 'info') c.value = text(f.value, CAP.value);
    else if (f.type === 'time') c.value = TIME_RE.test(String(f.value ?? '')) ? String(f.value) : null;
    else if (f.type !== 'action' && f.type !== 'form') c.value = plain(f.value) ? f.value : null;
    if (f.type === 'choice') {
        c.options = (Array.isArray(f.options) ? f.options : []).slice(0, CAP.options)
            .filter(o => Array.isArray(o) && plain(o[0])).map(o => [o[0], text(o[1] ?? o[0], CAP.label)]);
        if (!c.options.length) return null;
        // contract 1.5: drawn as tabs across the card; a draft one is only picked here (the rows under it follow
        // through `when`) and is saved by the section's own Use button, not on the pick
        c.look = f.look === 'tabs' ? 'tabs' : null;
        c.draft = f.draft === true;
    }
    if (f.type === 'number') for (const k of ['min', 'max', 'step']) c[k] = finite(f[k]);
    if (f.type === 'number') c.unit = text(f.unit, 12) || null;
    if (f.type === 'text' && typeof f.pattern === 'string' && f.pattern.length <= 200) {
        try {c.pattern = new RegExp(f.pattern);} catch {c.pattern = null;}
    }
    if (f.when && typeof f.when === 'object' && plain(f.when.equals)) c.when = {path: text(f.when.path, CAP.path), equals: f.when.equals};
    if (f.type === 'secret') c.save = SECRET_ROUTES.has(f.save) ? f.save : '/settings/save';
    if (f.type === 'action') {
        if (f.run === '/api/settings/run' && /^[a-z0-9-]{1,40}$/.test(String(f.id ?? ''))) c.run = String(f.id);
        else if (typeof f.opens === 'string') c.opens = opensTarget(f.opens);
        if (!c.run && !c.opens) return null;
    }
    // contract 1.4: an info row's buttons (Remove, Pause...), each run on Mantiq, a confirm asked first when it names one
    if (f.type === 'info') c.actions = (Array.isArray(f.actions) ? f.actions : []).map(cleanRowAction).filter(Boolean).slice(0, CAP.actions);
    if (f.type === 'form') {
        if (!FORM_ROUTES.has(f.submit?.save)) return null;
        const inputs = [];
        for (const i of (Array.isArray(f.inputs) ? f.inputs : []).slice(0, CAP.inputs)) {
            const x = cleanInput(i);
            if (x && !inputs.some(y => y.name === x.name)) inputs.push(x);
        }
        if (!inputs.length) return null;
        c.inputs = inputs;
        c.submit = {label: text(f.submit.label, CAP.label) || _('Save'), save: f.submit.save};
    }
    return c;
}

function cleanArgs(a) {
    const out = {};
    if (!a || typeof a !== 'object' || Array.isArray(a)) return out;
    for (const [k, v] of Object.entries(a).slice(0, CAP.args))
        if (NAME_RE.test(k) && plain(v) && v !== null) out[k] = typeof v === 'string' ? text(v, CAP.value) : v;
    return out;
}

function cleanRowAction(a) {
    if (!a || typeof a !== 'object' || !ID_RE.test(String(a.id ?? ''))) return null;
    const label = text(a.label, CAP.label);
    if (!label) return null;
    return {id: String(a.id), label, args: cleanArgs(a.args), confirm: text(a.confirm, CAP.line) || null};
}

function cleanInput(i) {
    if (!i || typeof i !== 'object' || !INPUT_KINDS.has(i.kind) || !NAME_RE.test(String(i.name ?? '')) || i.name === 'path') return null;
    const x = {name: String(i.name), kind: i.kind, label: text(i.label, CAP.label) || String(i.name), optional: i.optional === true,
        placeholder: text(i.placeholder, CAP.label) || ''};
    if (i.kind === 'choice') {
        x.options = (Array.isArray(i.options) ? i.options : []).slice(0, CAP.options)
            .filter(o => Array.isArray(o) && plain(o[0]) && o[0] !== null).map(o => [o[0], text(o[1] ?? o[0], CAP.label)]);
        if (!x.options.length) return null;
        x.value = x.options.some(o => o[0] === i.value) ? i.value : x.options[0][0];
    } else if (i.kind === 'time') {
        x.value = TIME_RE.test(String(i.value ?? '')) ? String(i.value) : '';
    } else {
        x.value = i.kind === 'text' && typeof i.value === 'string' ? text(i.value, CAP.value) : '';
        if (i.kind === 'text' && typeof i.pattern === 'string' && i.pattern.length <= 200) {
            try {x.pattern = new RegExp(i.pattern);} catch {x.pattern = null;}
        }
    }
    return x;
}

// a form's answers as they go to Mantiq: {path, <name>: value, ...}, or the first input that is not right yet
// (missing, not HH:MM, not in its pattern) as {bad: input}
export function formBody(f, values) {
    const body = {path: f.path};
    for (const i of f.inputs) {
        let v = values[i.name] ?? i.value ?? '';
        if (i.kind === 'choice') {
            if (!i.options.some(o => o[0] === v)) v = i.options[0][0];
            body[i.name] = v;
            continue;
        }
        v = i.kind === 'password' ? String(v) : String(v).trim();
        if (!v && !i.optional) return {bad: i, why: 'missing'};
        if (v && i.kind === 'time' && !TIME_RE.test(v)) return {bad: i, why: 'time'};
        if (v && i.pattern && !i.pattern.test(v)) return {bad: i, why: 'pattern'};
        body[i.name] = v;
    }
    return {body};
}

// where an action's page opens: a Stage page (its Settings at a section) or a web page over https; nothing else
export function opensTarget(s) {
    const t = String(s ?? '').trim();
    const stage = /^\/settings(?:#([a-z0-9-]{1,40}))?$/.exec(t);
    if (stage) return {stage: stage[1] ?? ''};
    if (/^https:\/\/[^\s"'<>]{1,300}$/.test(t)) return {uri: t};
    return null;
}

// a field shows when its `when` holds against the values as they are now (a Map path -> value)
// AI engines' "Answers through" (19 Dec, the user: "put the answer through also tabbed so three tabs subscription,
// api, custom api"): a choice drawn as tabs, with short names, as [[value, name]]; null when it is drawn otherwise.
// Mantiq up to 0.9.11 marks nothing, so its engine modes are known by path
const MODE_TABS = [['subscription', N_('Subscription')], ['apikey', N_('API')], ['custom', N_('Custom API')], ['local', N_('This computer')]];
export function tabsOf(f) {
    if (f?.type !== 'choice' || f.options.length > 4) return null;
    if (/^engines\.(main|second)\.mode$/.test(f.path)) {
        const known = MODE_TABS.filter(([v]) => f.options.some(o => o[0] === v)).map(([v, name]) => [v, _(name)]);
        return [...known, ...f.options.filter(o => !MODE_TABS.some(([v]) => v === o[0]))];
    }
    return f.look === 'tabs' ? f.options : null;
}

export function fieldShown(f, values) {
    return !f.when || values.get(f.when.path) === f.when.equals;
}

// a typed number: within min and max, on its step; null when it is not a number
export function readNumber(raw, f) {
    const v = typeof raw === 'number' ? raw : Number(String(raw ?? '').trim().replace(',', '.'));
    if (!Number.isFinite(v)) return null;
    let n = v;
    if (f.min !== null && f.min !== undefined) n = Math.max(f.min, n);
    if (f.max !== null && f.max !== undefined) n = Math.min(f.max, n);
    if (f.step) {
        const base = f.min ?? 0, places = (String(f.step).split('.')[1] ?? '').length;
        n = Number((base + Math.round((n - base) / f.step) * f.step).toFixed(places));
        if (f.max !== null && f.max !== undefined && n > f.max) n = Number((n - f.step).toFixed(places));
    }
    return n;
}

// a number as the field shows it
export function showNumber(v, f) {
    const places = f.step ? (String(f.step).split('.')[1] ?? '').length : null;
    return places === null ? String(v ?? '') : Number(v ?? 0).toFixed(places);
}
