// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// What the user can do with any card in the world (the user, 12 Dec: "if I have to perform some action, how can I? No way to
// move forward or dismiss or go into detail or go to the application; it should be for everything: Needs you, Found
// for you, all the things"). Pure: no GNOME imports, so Node tests it.
//
//   Details / Less   the card opens to its full content, or folds back
//   Ask              the composer opens about this card; the card goes with the words (the Stage's "Ask about this")
//   Open …           the app or page the card is about: Gmail at that email, a GitHub run, any link it carries
//   ×                the card leaves the Stage (POST /card/remove), with Undo for a few seconds (/card/restore)
// plus the card's own actions (the Stage's buttons), which stay first.
import {_, fmt} from './i18n.js';

const URL_RE = /\bhttps?:\/\/[^\s<>"'`)\]]+/i;

const hostLabel = host => {
    const h = host.replace(/^www\./, '');
    if (/(^|\.)mail\.google\.com$/.test(h)) return _('Open Gmail');
    if (/(^|\.)github\.com$/.test(h)) return _('Open GitHub');
    if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(h)) return _('Open YouTube');
    if (/(^|\.)google\.com$/.test(h) && /calendar/.test(h)) return _('Open Calendar');
    // the site's own name: example.com, but fbr.gov.pk and bbc.co.uk (a two-letter country after a short suffix)
    const parts = h.split('.'), n = parts.length >= 3 && parts.at(-1).length === 2 && parts.at(-2).length <= 3 ? 3 : 2;
    // Translators: a card's button that opens a web site; {site} is its address, e.g. bbc.co.uk
    return fmt(_('Open {site}'), {site: parts.slice(-n).join('.')});
};

const asText = v => typeof v === 'string' ? v : v && typeof v === 'object' ? String(v.text ?? v.label ?? '') : '';

// The first web address a card carries: its own url/link/href, a link to a page, or one in its words.
export function cardUrl(c) {
    for (const v of [c?.url, c?.link, c?.href, c?.open?.url])
        if (typeof v === 'string' && /^https?:\/\//i.test(v)) return v;
    for (const l of Array.isArray(c?.links) ? c.links : [])
        if (typeof l?.to === 'string' && /^https?:\/\//i.test(l.to)) return l.to;
    for (const line of [c?.title, ...(Array.isArray(c?.lines) ? c.lines : [])].map(asText)) {
        const m = URL_RE.exec(line);
        if (m) return m[0].replace(/[.,;:]+$/, '');
    }
    return null;
}

const isMail = c => /^mail-/.test(String(c?.id ?? '')) || /gmail|(^|\s)mail\b/i.test(String(c?.source ?? ''));

// Where "Open …" goes: {label, uri} for a page, {label, app: 'mail'} for the mail app, or null.
// A Gmail card opens Gmail at a search for its subject (the card's title is "who · subject").
export function appLink(c) {
    const url = cardUrl(c);
    if (url) {
        // (GNOME Shell's JavaScript has no URL parser)
        const host = /^https?:\/\/([^/?#:]+)/i.exec(url)?.[1] ?? '';
        return {label: host ? hostLabel(host) : _('Open link'), uri: url};
    }
    if (isMail(c)) {
        // Gmail, or the mail check's own summary ("mail check": the checker reads Gmail); another mailbox's domain
        // ("invoxity.com mail") opens the mail app
        const gmail = /gmail|^mail check$/i.test(String(c?.source ?? '')) || !c?.source;
        const subject = String(c?.title ?? '').split(' · ').slice(1).join(' · ').trim();
        if (gmail) return {label: _('Open Gmail'), uri: subject
            ? `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(subject)}` : 'https://mail.google.com/mail/u/0/#inbox'};
        // Translators: a card's button that opens the mail app
        return {label: _('Open mail'), app: 'mail'};
    }
    return null;
}

// The tools of a card, in order. Decisions keep Approve / Not now only (as on the Stage's page); a member dot or a
// hub's face has none until it is opened (Library, Found for you and Projects open their members first).
// app: the card's app link when it is already known (a card view carries it as appLink), else read from the card.
// A critical notification (id "n:…") opens or goes; a project's details (Projects) fold back or are asked about.
export function cardTools(c, {expanded = false, app: known} = {}) {
    if (!c || c.kind === 'decision' || c.kind === 'away' || c.kind === 'hub' || c.kind === 'sysmon' || c.kind === 'stage-update' || c.member || c.appPlace) return [];
    // Translators: a notification card's buttons: open it, or let it go
    if (String(c.id ?? '').startsWith('n:')) return [{id: 'open', label: _('Open')}, {id: 'dismiss', label: _('Dismiss')}];
    // Translators: a card's buttons: Less folds its details back; Ask asks Mantiq about the card
    if (c.kind === 'product-detail') return [{id: 'less', label: _('Less')}, {id: 'ask', label: _('Ask')}];
    // Translators: a card's buttons: Details opens its full content, Less folds it back; Ask asks Mantiq about it
    const tools = [{id: expanded ? 'less' : 'details', label: expanded ? _('Less') : _('Details')}, {id: 'ask', label: _('Ask')}];
    const app = known !== undefined ? known : appLink(c);
    if (app) tools.push({id: 'app', ...app});
    // Translators: a card's button: the card leaves the Stage (Undo brings it back)
    tools.push({id: 'remove', label: _('Remove')});
    return tools;
}

// The cards a summary card lists (its items): cards that link to it, newest first, each matched to an item by the
// start of its title ("Apple · Your App Store Connect…" for the item "Apple"). -> [{item index, card}]
export function itemCards(hub, cards) {
    const items = Array.isArray(hub?.items) ? hub.items : [];
    const linked = (Array.isArray(cards) ? cards : [])
        .filter(c => c && c.id !== hub.id && Array.isArray(c.links) && c.links.some(l => l?.to === hub.id))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const used = new Set();
    return items.map((item, i) => {
        const label = asText(item).trim();
        const card = linked.find(c => !used.has(c.id) && (String(c.title ?? '').split(' · ')[0].trim() === label ||
            String(c.title ?? '').startsWith(label))) ?? null;
        if (card) used.add(card.id);
        return {index: i, label, card};
    });
}
