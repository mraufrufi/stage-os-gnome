// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Mantiq's Stage cards in the Stage OS world, by the Stage's own rules (Assistant/stage/public/lens.js layout and
// regionOf, aging.js, index.html's tiles). Pure: no GNOME imports, tested in test/unit.
//
// Which place a card belongs to, in the Stage's order: the Map (dots and linked cards), Needs you, Today (a
// reminder due today), Found for you (pictures, videos, documents, notes, tables), else In motion. Projects are the
// cards' project names. Old cards shrink to dots; pinned ones become headings.
import {ago, shorten} from './stage.js';
import {decisionFace} from './decisions.js';
import {_, N_, pgettext} from './i18n.js';

export const FOUND_KINDS = new Set(['gallery', 'video', 'image', 'pdf', 'doc', 'note', 'table', 'compare']);
const IMP_RANK = {urgent: 0, high: 1, medium: 2, low: 3};
const STATUS_RANK = {working: 0, running: 0, blocked: 1, waiting: 2, live: 3, set: 4, paused: 5, done: 9};
// the Stage's dot colours per category (aging.js CATS)
export const DOT_CATS = {video: '#6B8CAE', pictures: '#5E9C8F', docs: '#8E7CB0', people: '#B07C8E', work: '#7FA36B',
    web: '#8A8F99'};
// the Stage's importance borders (index.html:640-645); amber only for what needs the user
export const IMP_COLOURS = {urgent: '#C0504D', high: '#FFB300', medium: '#5B8DB8', low: '#8A8A96'};

const asText = v => (typeof v === 'string' ? v : v && typeof v === 'object' && typeof v.text === 'string' ? v.text : '');

// Mantiq's own build cards live in its corner, not in the world (lens.js:27).
export const inWorld = c => !!c && !!c.id && !(c.kind === 'task' && String(c.id).startsWith('build-'));

// Needs the user: needs-you, or a reminder that has rung.
export const needsYou = c => c.status === 'needs-you' || (c.kind === 'reminder' && !!c.fired);

export function impRank(c) {
    if (c.importance in IMP_RANK) return IMP_RANK[c.importance];
    if (needsYou(c)) return 1;
    if (c.priority === 'high') return 1;
    if (c.priority === 'low') return 3;
    return 2;
}

const pendingReminder = (c, now) => c.kind === 'reminder' && !c.fired && Date.parse(c.at) > now;
export function statusRank(c, now = Date.now()) {
    if (pendingReminder(c, now)) return 4;
    return STATUS_RANK[c.status] ?? 4;
}

const newest = c => c.createdAt || 0;
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const dueToday = (c, now = Date.now()) => c.kind === 'reminder' && !!c.at && !isNaN(Date.parse(c.at))
    && sameDay(new Date(Date.parse(c.at)), new Date(now));

// A card's dot colour category (aging.js catOf)
export function catOf(c) {
    if (!c) return '';
    if (c.cat && DOT_CATS[c.cat]) return c.cat;
    if (/^(person|people|contact)-/.test(String(c.id || ''))) return 'people';
    switch (c.kind) {
    case 'video': return 'video';
    case 'gallery': return 'pictures';
    case 'pdf': case 'doc': return 'docs';
    case 'image': return (c.lines || []).some(l => /https?:\/\//.test(String(l))) ? 'web' : 'docs';
    case 'table': case 'note': case 'compare': case 'list': return c.project ? 'work' : 'web';
    case 'dot': return '';
    default: return 'work';
    }
}

// The Map's members: every dot card and both ends of every link whose other end is on the Stage (lens.js:183-196).
export function mapMembers(cards) {
    const ids = new Set(cards.map(c => c.id)), out = new Set();
    for (const c of cards) {
        if (c.kind === 'dot') out.add(c.id);
        for (const l of Array.isArray(c.links) ? c.links : []) {
            if (l && ids.has(l.to)) {
                out.add(c.id);
                out.add(l.to);
            }
        }
    }
    return out;
}

export function regionOf(c, map, now = Date.now()) {
    if (c.kind === 'dot' || map.has(c.id)) return 'map';
    if (needsYou(c)) return 'needs';
    if (dueToday(c, now)) return 'today';
    if (FOUND_KINDS.has(c.kind)) return 'found';
    return 'motion';
}

// A card as a tile, a dot or a heading (aging.js mode): old cards (not touched for `hours`) become dots, except
// what needs the user, what is working, reminders still to come, In motion and the Map; pinned cards are headings.
export function ageMode(c, region, now = Date.now(), hours = 24) {
    if (c.pin) return 'heading';
    if (!hours || needsYou(c) || c.status === 'working' || pendingReminder(c, now) || region === 'motion'
        || region === 'map' || region === 'needs') return 'tile';
    return now - (c.updatedAt || c.createdAt || now) > hours * 3600e3 ? 'dot' : 'tile';
}

// A tile's size in world units (lens.js cardSize; the same scale as a window's tile)
export function cardSize(c) {
    const lines = Math.min(6, Array.isArray(c.lines) ? c.lines.length : 0);
    if (c.kind === 'image' || c.kind === 'pdf') return {w: 560, h: 450 + 90};
    if (c.kind === 'gallery' || c.kind === 'video') {
        const n = Array.isArray(c.media) ? c.media.length : 0;
        return {w: 1180, h: 170 + Math.max(1, Math.ceil(n / 3)) * (c.kind === 'video' ? 290 : 250)};
    }
    let h = 340 + 56 + 27 * lines;
    if (Array.isArray(c.steps) && c.steps.length) h += 90;
    if (Array.isArray(c.rows) && c.rows.length) h += Math.min(8, c.rows.length) * 34;
    if (Array.isArray(c.items) && c.items.length) h += Math.min(8, c.items.length) * 34;
    return {w: 560, h: Math.min(h, 820)};
}

// Translators: a card's importance
const IMP_LABEL = {urgent: N_('Urgent'), high: N_('High'), medium: N_('Medium'), low: N_('Low')};
// a card's state, in small letters on the card
function stateLabel(state) {
    switch (state) {
    // Translators: a card's state, in small letters on the card (Needs you, working, waiting, done, reference)
    case 'needs': return pgettext('card state', 'needs you');
    case 'working': return pgettext('card state', 'working');
    case 'waiting': return pgettext('card state', 'waiting');
    case 'done': return pgettext('card state', 'done');
    default: return pgettext('card state', 'reference');
    }
}

// What a card shows: eye (kind or status, project, importance), title, lines, steps, progress, buttons.
export function cardView(c, now = Date.now()) {
    const needs = needsYou(c);
    // Translators: the small line above a card's title: a reminder that has rung, or a card that needs the user
    const eye = [needs ? (c.kind === 'reminder' && c.fired ? _('Reminder') : _('Needs you')) : (c.status || c.kind || _('Card')),
        c.project].filter(Boolean).join(' · ');
    const at = c.updatedAt || c.createdAt || 0;
    const state=needs?'needs':['working','running'].includes(c.status)?'working':
        ['waiting','paused','blocked'].includes(c.status)?'waiting':c.status==='done'?'done':'reference';
    const source=typeof c.source==='string'&&c.source.trim()?c.source.trim().slice(0,40):
        // Translators: where a card comes from, on the card: the user's own files (Mantiq's memory)
        /^mail-/.test(String(c.id))?'Gmail':/^mem-/.test(String(c.id))?_('your files'):c.project||'Mantiq';
    return {
        id: String(c.id), kind: c.kind || 'card', title: shorten(c.title || _('Untitled'), 120),
        lines: (Array.isArray(c.lines) ? c.lines : []).map(asText).filter(Boolean).slice(-6).map(l => shorten(l, 200)),
        eye, at, age: ago(at, now), amber: needs, done: c.status === 'done',
        state,source,stateLabel:stateLabel(state),
        waiting:needs?ago(c.needsSince||at,now):null,
        importance: IMP_LABEL[c.importance] ? c.importance : null, impLabel: IMP_LABEL[c.importance] ? _(IMP_LABEL[c.importance]) : '',
        progress: Number.isFinite(c.progress) ? Math.max(0, Math.min(100, c.progress)) : null,
        steps: (Array.isArray(c.steps) ? c.steps : []).slice(0, 12).map(s => ({label: String(s.label ?? ''), state: s.state || 'next'})),
        actions: (Array.isArray(c.actions) ? c.actions : []).filter(a => a && a.label && (a.say || a.open)).slice(0, 3)
            .map(a => ({label: String(a.label), say: a.say ? String(a.say) : null, open: a.open ? String(a.open) : null})),
        src: c.src || null, cat: catOf(c), project: c.project || null, pic: picOf(c), viewer: VIEWER_KINDS.has(c.kind),
    };
}

// The whole Stage as places for the world:
// {needs, motion, found, today, map: {cards, links}, projects: [{name, n, amber}], headings, dots: {region: [...]}}
// each place a list of card views in the Stage's order; decisions lead Needs you.
// grown: ids of dots tapped to grow back into their cards (until the world closes)
export function stagePlaces(snapshot, {now = Date.now(), dotHours = 24, grown = new Set(), stageCards = null, shared = null, lang = 'en'} = {}) {
    const cards = (snapshot?.cards ?? []).filter(inWorld);
    const map = mapMembers(cards);
    const out = {needs: [], motion: [], found: [], today: [], map: {cards: [], links: []}, projects: [], headings: [],
        dots: {needs: [], motion: [], found: [], today: [], map: []}};
    const by = {needs: [], motion: [], found: [], today: [], map: []};
    for (const c of cards) by[regionOf(c, map, now)].push(c);
    by.needs.sort((a, b) => impRank(a) - impRank(b) || newest(b) - newest(a));
    by.motion.sort((a, b) => statusRank(a, now) - statusRank(b, now) || impRank(a) - impRank(b) || newest(b) - newest(a));
    by.found.sort((a, b) => newest(b) - newest(a));
    by.today.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    for (const [region, list] of Object.entries(by)) {
        for (const c of list) {
            const v = {...cardView(c, now), region, size: cardSize(c)};
            let mode = ageMode(c, region, now, dotHours);
            if (mode === 'dot' && grown.has(String(c.id))) mode = 'tile';
            if (mode === 'heading') out.headings.push(v);
            else if (mode === 'dot') out.dots[region].push(v);
            else if (region === 'map') out.map.cards.push(v);
            else out[region].push(v);
        }
    }
    // the map's lines, with their labels; a dot card sits between its two ends
    for (const c of by.map) {
        for (const l of Array.isArray(c.links) ? c.links : []) {
            if (l && map.has(l.to)) out.map.links.push({from: String(c.id), to: String(l.to), label: String(l.label ?? '')});
        }
        if (c.kind === 'dot' && Array.isArray(c.between) && c.between.length === 2)
            out.map.links.push({from: String(c.between[0]), to: String(c.between[1]), label: String(c.label ?? c.title ?? ''), dot: String(c.id)});
    }
    // decisions first in Needs you
    // 3 steps (lib/decisions.js): the plan card is looked for among all the Stage's cards
    const decisions = (snapshot?.decisions ?? []).filter(d => d && d.id).map(d => {
        const face = decisionFace(d, {cards: stageCards ?? snapshot?.cards ?? [], shared: shared ?? snapshot?.shared ?? null, lang,
            detail: [asText(d.detail)].filter(Boolean).map(l => shorten(l, 200))});
        return {
            id: `dec/${d.id}`, decision: String(d.id), kind: 'decision', title: shorten(d.title || _('A decision'), 120),
            lines: face.lines.map(l => shorten(l, 200)),
            eye: [_('Decision · needs you'), d.source === 'invoverse' ? 'Invoverse' : d.source === 'install' ? 'Mantiq' : ''].filter(Boolean).join(' · '),
            state:'needs',stateLabel:stateLabel('needs'),source:d.source==='invoverse'?'Invoverse':'Mantiq',
            amber: true, at: d.at || 0, age: ago(d.at || 0, now), importance: null, impLabel: '', progress: null,
            steps: face.steps, fullSteps: face.steps, ready: face.ready,
            actions: face.actions, region: 'needs', size: {w: 560, h: 340},
            // where its 3 steps stand: a change redraws the card, so a refusal's reason goes
            explained: !!d.explained, explainAsked: !!d.explainAsked, planSeen: !!d.planSeen,
        };
    });
    out.needs = [...decisions, ...out.needs];
    // projects: one per name, amber when one of its cards needs the user
    const projects = new Map();
    for (const c of cards) {
        if (!c.project) continue;
        const p = projects.get(c.project) ?? {name: c.project, n: 0, amber: false};
        p.n++;
        p.amber = p.amber || needsYou(c);
        projects.set(c.project, p);
    }
    out.projects = [...projects.values()];
    return out;
}

// A decision's buttons, as the Stage's page makes them (index.html:1420-1422): Invoverse's options (each its own
// choice), else Approve (Install for Mantiq's own builds); and always Not now. Each is the body for /decision.
export function decisionActions(d) {
    const id = String(d.id), out = [];
    const options = Array.isArray(d.options) ? d.options.filter(o => typeof o === 'string' && o) : [];
    if (d.source === 'invoverse' && options.length) options.forEach(o => out.push({label: o, decision: {id, choice: o}}));
    else out.push({label: d.source === 'install' ? _('Install') : _('Approve'), decision: {id, approve: true}});
    out.push({label: _('Not now'), decision: {id, approve: false}});
    return out;
}

// ---------- the Stage's own viewer ----------

// Cards a tap opens in the Stage's viewer (index.html: image, pdf, doc, gallery and video open the viewer)
export const VIEWER_KINDS = new Set(['image', 'pdf', 'doc', 'gallery', 'video']);
export const opensViewer = c => !!c && (VIEWER_KINDS.has(c.kind) || c.id === '@memory');

// The Stage's viewer-only page for one target (a card id, <id>:<k> for a gallery's or video's item, @memory),
// with a PDF's page. null for anything else.
// the viewer's targets (Stage contract v1, section 5): a card or one of its items, Memory, a decision, the away
// digest, Settings or one of its sections, History or one of its days
export const VIEWER_TARGET = /^(@memory|@away|@decision\/[\w-]{1,60}|@settings(\/[\w-]{1,40})?|@history(\/\d{4}-\d{2}-\d{2})?|[\w-]{1,40}(:\d{1,3})?)$/;
export function viewerUrl(base, target, page = null) {
    const b = String(base ?? '').replace(/\/+$/, '');
    if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(b) || !VIEWER_TARGET.test(String(target ?? ''))) return null;
    const p = Number.isInteger(Number(page)) && page !== null && page !== '' ? `&page=${Number(page)}` : '';
    return `${b}/?viewer=1#view=${target}${p}`;
}

// A video plays in the player (Now playing), anything else in the viewer: a video card or one of its videos
// (<id>:<k>), or the Stage's "@playing"
export function isVideoTarget(cards, target) {
    const t = String(target ?? '');
    if (t === '@playing' || t === 'playing') return true;
    const id = t.replace(/:\d+$/, '');
    return (cards ?? []).some(c => c && c.id === id && c.kind === 'video');
}

// The videos the Stage has just started (a card's autoplay, set when Mantiq plays one): [{target, at}] newer than
// `since`, at most `fresh` ms old. The Stage's page plays them in its Now playing; Stage OS opens its player.
export function autoplays(cards, since = 0, now = Date.now(), fresh = 120e3) {
    return (cards ?? []).filter(c => c && c.kind === 'video' && c.autoplay && Number.isFinite(c.autoplay.at) &&
        c.autoplay.at > since && now - c.autoplay.at <= fresh)
        .map(c => ({target: `${c.id}:${Math.max(0, Number(c.autoplay.index) || 0)}`, at: c.autoplay.at}))
        .sort((a, b) => b.at - a.at);
}

// A tile's picture, only from the Stage's own files (/media/...): an image, a PDF's first-page thumbnail, a gallery's
// or video's first picture. Nothing from outside the laptop.
export function picOf(c) {
    const local = v => (typeof v === 'string' && /^\/media\/[\w.-]+$/.test(v) ? v : null);
    if (c.kind === 'image') return local(c.src);
    if (c.kind === 'pdf') return local(typeof c.pdf === 'string' ? c.pdf.replace(/\.pdf$/i, '-thumb.png') : null) ?? local(c.src);
    if (c.kind === 'gallery' || c.kind === 'video') {
        for (const m of Array.isArray(c.media) ? c.media : []) {
            const v = local(m?.src);
            if (v) return v;
        }
    }
    return null;
}

// The page's way to send a card's button: its `say` goes to /say as the user's own words.
export const sayBody = (text, client) => ({text: String(text), client: String(client)});
