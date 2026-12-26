// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Mantiq's licence in Stage OS. Mantiq becomes a
// product: its parts show in Stage OS only with a licence. Enforcement is Mantiq's own (an answer on this computer is
// easy to fake); this only decides what Stage OS shows. Behind the switch mantiq-licence, on since Mantiq's
// contract v1 (17 Dec). Pure: tested in test/unit.

import {_} from './i18n.js';

export const CONTRACT = 1;              // the contract version this Stage OS knows
export const KEEP_MS = 24 * 3600e3;     // the last answer counts for a day: a Stage restart does not hide Mantiq

// GET /api/licence -> {licensed, plan, until, contract}: the parts Stage OS keeps, or null for a malformed answer
export function readLicence(data, now = Date.now()) {
    if (!data || typeof data !== 'object' || typeof data.licensed !== 'boolean') return null;
    const until = data.until ? Date.parse(data.until) : null;
    return {licensed: data.licensed && !(Number.isFinite(until) && until < now), plan: typeof data.plan === 'string' ? data.plan : null,
        until: Number.isFinite(until) ? until : null, contract: Number(data.contract) || CONTRACT, at: now,
        // a Mantiq that takes its licence key here (contract 1.1: it answers a status): no key is "enter the key"
        keyFlow: typeof data.status === 'string',
        // a newer Mantiq in the shop (contract 1.2): licensed only, versions as plain words
        update: data.licensed ? readUpdate(data.update) : null,
        // the Mantiq that answers: its "version", or the update's "current"; null when it names none
        version: [data.version, data.update?.current].map(v => String(v ?? '')).find(v => VERSION_RE.test(v)) ?? null};
}

const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,39}$/;
export function readUpdate(u) {
    if (!u || typeof u !== 'object' || !VERSION_RE.test(String(u.version ?? ''))) return null;
    const current = VERSION_RE.test(String(u.current ?? '')) ? String(u.current) : null;
    return current === String(u.version) ? null : {version: String(u.version), current};
}

// Where Mantiq stands for Stage OS:
//   off          the switch is off: everything as before
//   licensed     Mantiq's parts as usual
//   unreachable  licensed (or not known yet) but the Stage does not answer: the quiet "not reached" line, as today
//   too-new      Mantiq speaks a newer contract: its parts read-only, "update needed"
//   needs-key    Mantiq is here and answers, but has no licence key on this computer: no Mantiq parts, the key goes
//                in Settings › Licence (contract 1.1)
//   unlicensed   not licensed, or no Mantiq here: no Mantiq parts, "Get Mantiq"
// answer: this moment's readLicence() (null when the read failed or the Stage is away); cached: the last one kept;
// snapContract: the snapshot's contract number
// starting: Stage OS has just come up and the Stage has not been reached yet (at login it may still be starting): not
// known is "not reached" then, never "Get Mantiq", so Mantiq's parts do not blink away at every login
// seen: Mantiq answered during this log-in. The kept answer bridges only a Mantiq that was here (a restart) or the
// first moments; one that never answered since log-in is no Mantiq on this computer, whatever an earlier day kept
// (18 Dec: a laptop that had run Mantiq the day before never offered to install it)
export function mantiqState({enabled = false, online = false, answer = null, cached = null, snapContract = null, now = Date.now(), starting = false, seen = true} = {}) {
    if (!enabled) return 'off';
    const keep = cached && now - (cached.at ?? 0) < KEEP_MS && (seen || starting);
    const known = answer ?? (keep ? cached : null);
    if (!known) return online || starting ? 'unreachable' : 'unlicensed';   // never answered: no Mantiq on this computer
    if (!known.licensed) return online && answer?.keyFlow ? 'needs-key' : 'unlicensed';
    if (Math.max(Number(known.contract) || 0, Number(snapContract) || 0) > CONTRACT) return 'too-new';
    return online && answer ? 'licensed' : 'unreachable';
}

// Mantiq's page: what it is and how to get it (Mantiq's session, 17 Dec)
// for now the shop's page; invoxity.com/mantiq/ once the website's page is live (Mantiq's session says when)
export const GET_MANTIQ = 'https://account.invoxity.com/app/mantiq';

// What each state means on screen: Mantiq's parts shown, buttons and words sent, and the world's line
export function mantiqView(state) {
    switch (state) {
    case 'unlicensed':
        return {shown: false, writes: false, line: _("Mantiq isn't set up on this computer"), link: GET_MANTIQ,
            refusal: _("Mantiq isn't set up on this computer.")};
    case 'needs-key':
        return {shown: false, writes: false, line: _('Mantiq needs its licence key'), action: 'licence',
            refusal: _('Mantiq needs its licence key: enter it in Settings › Licence.')};
    case 'too-new':
        return {shown: true, writes: false, line: _('Mantiq is newer than this Stage OS · update needed'),
            refusal: _('Mantiq is newer than this Stage OS: update Stage OS to answer here.')};
    default:
        return {shown: true, writes: true, line: null, refusal: null};
    }
}

// Writes that stay allowed whatever the state: none of them is the user's answer to Mantiq
export const ALWAYS_ALLOWED = new Set(['/presence', '/licence/activate']);
