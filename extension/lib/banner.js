// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Stage OS's notification banner, the parts without GNOME: which notifications get one, where it sits, how long it
// stays. The banner itself is now/banner.js. Design: the canvas "Stage OS notification banner", agreed 18 Dec 2026
// (just above the ask bar, in the middle, its point on the bell; it comes out of the bell and goes back in).

import {_, fmt, ngettext} from './i18n.js';

export const URGENCY = {LOW: 0, NORMAL: 1, HIGH: 2, CRITICAL: 3};
export const SHOW_MS = 6000;   // how long a banner stays (the pointer on it holds it)
export const QUEUE_MAX = 5;    // waiting behind the shown one; more stay in the bell's list only

// Does a notification get a banner? GNOME's own rules (no banner once seen, none for low urgency, none when the app's
// or Do Not Disturb's banners are off, unless critical), plus Mantiq's needs-you, which comes in Focus too.
export function wantsBanner({acknowledged, urgency, showBanners, needs, locked, fullscreen}) {
    if (locked || acknowledged) return false;
    if (urgency === URGENCY.LOW) return false;
    const urgent = urgency === URGENCY.CRITICAL || needs;
    if (!showBanners && !urgent) return false;
    if (fullscreen && !urgent) return false;
    return true;
}

// Critical ones and Mantiq's needs-you stay until closed or answered; the rest go after SHOW_MS.
export function staysOpen({urgency, needs}) {
    return urgency === URGENCY.CRITICAL || !!needs;
}

// Into the waiting line: most urgent first, then oldest; past QUEUE_MAX the least urgent newest drops (it stays in
// the bell's list).
export function enqueue(queue, item) {
    if (queue.includes(item)) return queue;
    const q = [...queue, item].map((it, i) => ({it, i}));
    q.sort((a, b) => (b.it.urgency ?? 1) - (a.it.urgency ?? 1) || a.i - b.i);
    return q.slice(0, QUEUE_MAX).map(x => x.it);
}

// Where the banner goes, all in stage pixels: centred on the bar, just above it (below when the bar is at the top),
// kept on the monitor; `point` is where its little point sits, over the bell, measured from the banner's left edge
// (null with no bell to point at).
export function placeBanner({bar, bell, monitor, w, h, gap = 14, margin = 12}) {
    const above = bar.y + bar.h / 2 > monitor.y + monitor.h / 2;
    let x = Math.round(bar.x + bar.w / 2 - w / 2);
    x = Math.max(monitor.x + margin, Math.min(x, monitor.x + monitor.w - margin - w));
    const y = Math.round(above ? bar.y - gap - h : bar.y + bar.h + gap);
    let point = null;
    if (bell && bell.w > 0) {
        const bx = bell.x + bell.w / 2 - x;
        if (bx >= 0 && bx <= w) point = Math.round(Math.max(22, Math.min(bx, w - 22)));
    }
    return {x, y, above, point};
}

// "now", "2 min", "14:05": when it came, short, for the banner's top line
export function whenLabel(at, now = Date.now()) {
    const s = Math.max(0, Math.round((now - at) / 1000));
    // Translators: on a notification banner's top line: it came just now
    if (s < 60) return _('now');
    // Translators: on a notification banner's top line: it came {n} minutes ago (short)
    if (s < 3600) return fmt(ngettext('{n} min', '{n} min', Math.floor(s / 60)), {n: Math.floor(s / 60)});
    const d = new Date(at);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
