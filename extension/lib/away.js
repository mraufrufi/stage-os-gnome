// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// "While you were away" on Stage OS (Stage contract v1, section 3): what happened since the user last said "Got it" on
// any screen. The Stage keeps one marker for every screen (awaySeen): GET /away without since reads after it, and
// "Got it" here (POST /away/seen) clears it on the page too; a `seen` event from another screen clears it here.
// Pure: tested in test/unit.
import {_, ngettext, fmt} from './i18n.js';

export const AWAY_MAX = 8;   // as the page: the last eight

// the items still unseen: GET /away's answer, after the Stage's marker
export function awayItems(data, awaySeen = 0) {
    const seen = Math.max(Number(data?.seen) || 0, Number(awaySeen) || 0);
    return (Array.isArray(data?.items) ? data.items : [])
        .filter(it => it && Number.isFinite(it.at) && it.at > seen && typeof it.text === 'string' && it.text.trim())
        .sort((a, b) => a.at - b.at);
}

const hhmm = at => {
    const d = new Date(at);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

// The card on Home: null when there is nothing new. Not amber: nothing here needs the user.
export function awayCard(items, now = Date.now()) {
    if (!items?.length) return null;
    const last = items.slice(-AWAY_MAX);
    const n = items.length;
    // Translators: the card on Home with what happened while the user was away (the items come from Mantiq)
    return {id: '@away', kind: 'away', title: _('While you were away'),
        eye: fmt(ngettext('{n} thing happened', '{n} things happened', n), {n}), lines: last.map(it => `${hhmm(it.at)}  ${it.text.trim().slice(0, 160)}`),
        state: 'done', stateLabel: '', source: 'Mantiq', amber: false, at: last[last.length - 1].at, age: '',
        importance: null, impLabel: '', progress: null, steps: [], region: 'today', size: {w: 560, h: 340},
        // Translators: the button on the "While you were away" card: the user has seen it
        upTo: items[items.length - 1].at, actions: [{label: _('Got it'), away: true}]};
}
