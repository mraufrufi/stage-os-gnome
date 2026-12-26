// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Other extensions' icons on the bar (19 Dec 2026, the user: "how to show other extensions if there?"): pure rules, tested
// in test/unit. GNOME's own panel items are never "other"; up to PIN_MAX of the others sit in the bar itself, the rest
// behind the Extensions button.
import {_} from './i18n.js';

export const GNOME_ROLES = new Set(['activities', 'quickSettings', 'dateMenu', 'a11y', 'keyboard', 'dwellClick',
    'screenRecording', 'screenSharing']);
export const PIN_MAX = 3;

// a readable name from a panel role when the extension gives none: "vpn-indicator@someone.org" → "Vpn indicator",
// "clipboardIndicator" → "Clipboard indicator"
export function prettyRole(role) {
    const s = String(role ?? '').replace(/@.*$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').trim().toLowerCase();
    // Translators: the name shown for another extension's icon when it gives no name at all
    return s ? s[0].toUpperCase() + s.slice(1) : _('Extension');
}

// what a pin is kept by: the same icon after a log-in. Ubuntu's app indicators are named after the D-Bus connection
// ("appindicator-:1.43@/org/ayatana/NotificationItem/livepatch"), a number that changes every session; their app's own
// id is used when known (key), else the role without that number
export function pinKey(role, appId = null) {
    if (appId) return `app:${appId}`;
    const m = /^appindicator-:[\d.]+@(.*)$/.exec(String(role ?? ''));
    return m ? `appindicator-${m[1]}` : String(role ?? '');
}

// the pinned list after one is switched on or off: kept in order, never past PIN_MAX, no repeats. When it is full,
// pins of icons not here now (an app closed, or a pin from an old session) give their place first (19 Dec: three
// pins from icons gone since filled it, and nothing more could be pinned)
export function togglePin(pinned, role, on, max = PIN_MAX, present = null) {
    let rest = (pinned ?? []).filter(r => r !== role);
    if (!on) return rest;
    if (rest.length >= max && present) rest = rest.filter(r => present.has(r));
    return rest.length >= max ? rest : [...rest, role];
}
