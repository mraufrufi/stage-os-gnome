// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The week-of-use log: what the user does in the world, kept only on this laptop. Pure: tested in test/unit.
// Only these events and fields are ever written; window titles never are (apps are named by their app id).

const FIELDS = {
    open: ['via', 'windows', 'dots', 'places'],
    place: ['place'],                       // a place flown to (double-click): needs, motion, rest, or p:<project>
    close: ['how', 'app', 'place', 'ms', 'zooms', 'pans'],   // how: tile | back | search | off
    grow: ['app'],
    regroup: ['app', 'from', 'to'],
};

const PLACE_RE = /^(needs|motion|rest|windows|p:[^\n\r]{1,60})$/;
const APP_RE = /^[A-Za-z0-9._+-]{1,120}$/;

function clean(key, v) {
    switch (key) {
    case 'app':
        return typeof v === 'string' && APP_RE.test(v) ? v : undefined;
    case 'place': case 'from': case 'to':
        return typeof v === 'string' && PLACE_RE.test(v) ? v : undefined;
    case 'how': case 'via':
        return typeof v === 'string' && /^[a-z-]{1,20}$/.test(v) ? v : undefined;
    default:
        return Number.isFinite(v) ? Math.round(v) : undefined;
    }
}

// One JSON line for an event, or null for an unknown one. `t` is ms since 1970.
export function usageLine(type, data = {}, t = Date.now()) {
    const keys = FIELDS[type];
    if (!keys) return null;
    const out = {t: new Date(t).toISOString(), e: type};
    for (const k of keys) {
        const v = clean(k, data[k]);
        if (v !== undefined) out[k] = v;
    }
    return JSON.stringify(out);
}

export const MAX_BYTES = 4 * 1024 * 1024;   // then the log moves to usage.1.jsonl and starts again
