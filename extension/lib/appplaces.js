// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Applications own their places; windows and dialogs never change application identity when focus/age changes.
import {_} from './i18n.js';

export const applicationRegion = id => `app:${encodeURIComponent(String(id))}`;
export const isApplicationRegion = id => typeof id === 'string' && id.startsWith('app:');

export function applicationPlaces(windows, {now = Date.now(), dotMs = 10800e3, grown = new Set(), order = []} = {}) {
    const groups = new Map(), positions = new Map(order.map((id, i) => [id, i]));
    for (const w of [...windows].sort((a,b) => a.seq - b.seq)) {
        const app = w.app || `window:${w.id}`;
        // Translators: the name of an app's place in the world when neither the app nor its window has a name
        if (!groups.has(app)) groups.set(app, {id: applicationRegion(app), app, title: w.appName || w.title || _('Application'),
            application: true, kind: 'application', amber: false, windows: [], dots: [], order: positions.get(app) ?? positions.size});
        if (!positions.has(app)) positions.set(app, positions.size);
        const g = groups.get(app);
        g.amber ||= !!w.attention;
        const dot = dotMs > 0 && !w.attention && !grown.has(w.id) && now - (w.lastUsed ?? now) >= dotMs;
        g[dot ? 'dots' : 'windows'].push(w.id);
    }
    return [...groups.values()].sort((a,b) => a.order - b.order);
}


// the user, 16 Dec: "assign numbers to app according to position start from top left app": every window of Running apps
// gets a number in the order it stands, app by app from the left (an app's windows top to bottom), so the touchpad
// steps through all of them, whatever row they are on. A window arrangement (magnetic) is one number.
// regions: groupRegions() output in layout order; returns [{key, window}] (window: the one to bring forward).
export function numberedStops(regions, keyOf = w => w) {
    const out = [], seen = new Set();
    for (const r of regions) {
        if (r.magneticGroup) {
            const key = `tile:${r.magneticGroup.id}`;
            if (!seen.has(key) && r.windows.length) {seen.add(key); out.push({key, window: r.windows[0], region: r.id});}
            continue;
        }
        for (const w of [...(r.windows ?? []), ...(r.dots ?? [])]) {
            const key = keyOf(w);
            if (!seen.has(key)) {seen.add(key); out.push({key, window: w, region: r.id});}
        }
    }
    return out;
}

// "user drag app and want to put between some other app then other apps move to right": the app goes just before
// `beforeId` (null: to the end); the order of the others is kept.
export function moveInOrder(order, id, beforeId) {
    const out = order.filter(x => x !== id);
    const i = beforeId == null ? -1 : out.indexOf(beforeId);
    out.splice(i < 0 ? out.length : i, 0, id);
    return out;
}

// Where a dropped app lands among the others in the row: before the first one whose middle is right of the drop.
// places: [{app, x, w}] of the other apps in the row, any order. Returns the app to go before, or null (the end).
export function dropBefore(places, x) {
    const sorted = [...places].sort((a, b) => a.x - b.x);
    return sorted.find(p => x < p.x + p.w / 2)?.app ?? null;
}
