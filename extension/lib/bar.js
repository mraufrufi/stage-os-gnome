// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The bar's plain logic (no GNOME imports, so the unit tests can run it): where the bar goes, the clock text, and
// which apps the bar shows.

import {_, dateText, fmt, monthName, weekdayName} from './i18n.js';

// Where the bar sits on a monitor: along the bottom (as in the Stage OS template) or the top.
export function barRect(monitor, height, position = 'bottom') {
    const y = position === 'top' ? monitor.y : monitor.y + monitor.height - height;
    return {x: monitor.x, y, w: monitor.width, h: height};
}

// What the bar takes from a monitor's free area: {top, bottom} in px.
export function barInsets(monitor, bar) {
    if (!bar || bar.h <= 0) return {top: 0, bottom: 0};
    const atTop = bar.y <= monitor.y;
    const atBottom = bar.y + bar.h >= monitor.y + monitor.height;
    return {top: atTop ? bar.h : 0, bottom: !atTop && atBottom ? bar.h : 0};
}

// t's day as a Date, for the day and month names: t.year when given, else a year in which that day falls on t's
// weekday (the names, the order and the grammar are all a language needs)
function dateOf(t) {
    if (Number.isFinite(t.year)) return new Date(t.year, t.month - 1, t.day);
    for (let y = 2024; y < 2052; y++) {
        const d = new Date(y, t.month - 1, t.day);
        if (d.getDate() === t.day && d.getDay() === t.weekday) return d;
    }
    return new Date(2026, t.month - 1, t.day);
}

// "Mon 30 Nov" in English; Mo., 30. Nov. in German; 11月30日(月) in Japanese
const shortDate = t => dateText(dateOf(t), {weekday: 'short', day: 'numeric', month: 'short'},
    d => `${weekdayName(d, 'short')} ${d.getDate()} ${monthName(d, 'short')}`);

// "Mon 30 Nov 10:43" (or "Mon 30 Nov 10:43 AM" when GNOME's clock is set to 12 hours); short: "10:43" only
// (Mantiq's ask bar).
// t: {weekday 0-6 (Sunday 0), day, month 1-12, hour 0-23, minute}
export function clockText(t, format = '24h', short = false) {
    const mm = String(t.minute).padStart(2, '0');
    let time;
    if (format === '12h') {
        const h = t.hour % 12 || 12;
        // Translators: a time on the 12-hour clock (GNOME's clock set to AM/PM), {time} is like 9:30
        time = t.hour < 12 ? fmt(_('{time} AM'), {time: `${h}:${mm}`}) : fmt(_('{time} PM'), {time: `${h}:${mm}`});
    } else {
        time = `${String(t.hour).padStart(2, '0')}:${mm}`;
    }
    return short ? time : `${shortDate(t)} ${time}`;
}

// One button per app: the user's pinned favourites first, in his order (GNOME's favorite-apps, as the dock showed
// them, open or not), then the other apps with windows on this workspace, in the order they were first opened.
// wins: [{app, seq, focused, minimized}], favorites: [app id]
//   -> [{app, windows, focused, minimized (all of them), first, pinned}]
export function barApps(wins, favorites = []) {
    const byApp = new Map();
    for (const w of wins) {
        if (!w.app) continue;
        let a = byApp.get(w.app);
        if (!a) {
            a = {app: w.app, windows: 0, focused: false, minimized: true, first: w.seq, pinned: false};
            byApp.set(w.app, a);
        }
        a.windows++;
        a.focused ||= !!w.focused;
        a.minimized &&= !!w.minimized;
        a.first = Math.min(a.first, w.seq);
    }
    const pinned = [...new Set(favorites.filter(Boolean))].map(id => {
        const a = byApp.get(id) ?? {app: id, windows: 0, focused: false, minimized: false, first: Infinity};
        byApp.delete(id);
        return {...a, pinned: true};
    });
    return [...pinned, ...[...byApp.values()].sort((a, b) => a.first - b.first)];
}

// How long this process has run, in seconds, from /proc/self/stat and /proc/uptime (null if unreadable). The
// takeover uses it to tell a login (the shell just started) from an unlock (it ran for a while).
export function processAge(statText, uptimeText, hz = 100) {
    // the command name may hold spaces and brackets: the fields start after the last ')'
    const rest = statText?.slice(statText.lastIndexOf(')') + 2).split(' ');
    const start = Number(rest?.[19]);          // field 22, starttime, in clock ticks since boot
    const up = parseFloat(uptimeText);
    if (!Number.isFinite(start) || !Number.isFinite(up)) return null;
    return Math.max(0, up - start / hz);
}

// What a click on an app's button does: a pinned app with no window here starts (or goes to its window
// elsewhere, as GNOME's dock does), the focused app minimizes, any other comes forward.
export function barClick(app) {
    if (!app.windows) return 'launch';
    return app.focused && !app.minimized ? 'minimize' : 'activate';
}

// App icon size:
// Settings › Bar and apps › Icon size. The strip: the icon, its button, the strip's width and what windows keep clear
// of (the strip, 6 px from the edge, and a 6 px gap). Applications: the icon in a grid tile and in a list row, and the
// grid tile's height (the name under the icon keeps its two lines).
export const ICON_SIZES = {
    small: {strip: 20, button: 32, stripW: 44, library: 32, list: 24, tileH: 100},
    medium: {strip: 24, button: 38, stripW: 50, library: 40, list: 30, tileH: 110},
    large: {strip: 32, button: 48, stripW: 60, library: 56, list: 38, tileH: 128},
};
export const iconSizes = level => ICON_SIZES[level] ?? ICON_SIZES.medium;
export const stripInset = level => iconSizes(level).stripW + 12;

// Four independent surfaces. Bottom geometry is local to panelBox; the app strip uses monitor coordinates.
// Every part close to the screen's edge (the user, 11 Dec: first "attach every panel to the border", then "complete
// attached also does not look good, make some gap"): a small even 6 px from the edges, the bottom parts 42 px tall.
export function splitBarRects(monitor, {superWidth = 104, statusWidth = 240, appsHeight = 300, side = 'left', stripW = 50} = {}) {
    const edge = 6, gap = 16, h = 42;
    const superW = Math.min(superWidth, monitor.width * 0.18);
    const statusW = Math.min(statusWidth, monitor.width * 0.35);
    const askW = Math.max(100, Math.min(400, monitor.width - 2 * (Math.max(superW, statusW) + edge + gap)));
    const dockH = Math.min(appsHeight, Math.max(60, monitor.height - 180));
    return {super: {x: edge, y: 0, w: superW, h}, ask: {x: (monitor.width - askW) / 2, y: 0, w: askW, h},
        status: {x: monitor.width - edge - statusW, y: 0, w: statusW, h},
        apps: {x: monitor.x + (side === 'right' ? monitor.width - edge - stripW : edge),
            y: monitor.y + (monitor.height - dockH) / 2, w: stripW, h: dockH}};
}

// The time and the date on two lines, for the one bar's right end: {time: "09:41", date: "Sat 12 Dec"}.
export function clockLines(t, format = '24h') {
    return {time: clockText(t, format, true), date: shortDate(t)};
}

// One bar: Mantiq's mark (Super) at the left, the ask field in the middle,
// a hairline, then the status (needs you, the bell, the time) at the right end, on one surface.
//   centred (A, the default): a floating bar at most 940 px wide (860 before the system monitor, 16 Dec) in the middle of the bottom edge; the field fills it.
//   wide (B): edge to edge, 6 px from each side; the field is at most 620 px and sits in the screen's middle.
// Bottom geometry is local to panelBox (0 = the monitor's left edge); the app strip uses monitor coordinates.
export const ONE_BAR = {h: 52, edge: 6, inner: 40, pad: 6, gap: 6, centredMax: 940, fieldMax: 620};

// Apps in the bar (the user, 19 Dec: Settings › Bar and apps › Apps: In the bar). The mark, a hairline and the open apps on
// the left; Ask in the exact centre; the status at the right end. Both sides take the room of the wider one, so Ask
// stays centred: the bar grows past its usual width for many apps, up to the screen; past that the field narrows to
// askMin, and then the apps are held to what is left (they scroll). Wide: edge to edge, Ask in the screen's middle.
export const APPS_BAR = {askMax: 440, askMin: 240, gap: 10, hair: 6};
export function appsBarRects(monitor, {statusWidth = 240, appsWidth = 0, layout = 'centred'} = {}) {
    const {h, edge, inner, pad} = ONE_BAR, {askMin, gap, hair} = APPS_BAR;
    const wide = layout === 'wide', askMax = wide ? ONE_BAR.fieldMax : APPS_BAR.askMax;
    const maxW = monitor.width - 2 * edge, top = (h - inner) / 2;
    const leftW = inner + (appsWidth > 0 ? hair + 1 + hair + appsWidth : 0);
    const side = Math.max(leftW, statusWidth);
    const W = wide ? maxW : Math.min(maxW, Math.max(ONE_BAR.centredMax, askMax + 2 * side + 2 * gap + 2 * pad));
    const x = wide ? edge : Math.round((monitor.width - W) / 2);
    const askW = Math.max(Math.min(askMin, W - 2 * pad), Math.min(askMax, W - 2 * pad - 2 * gap - 2 * side));
    const ask = {x: Math.round(x + (W - askW) / 2), y: top, w: Math.round(askW), h: inner};
    const superR = {x: x + pad, y: top, w: inner, h: inner};
    const divider = {x: superR.x + inner + hair, y: (h - 24) / 2, w: 1, h: 24};
    const appsX = divider.x + 1 + hair;
    const apps = {x: appsX, y: top, w: Math.max(0, Math.min(appsWidth, ask.x - gap - appsX)), h: inner};
    const right = x + W - pad, statusW = Math.max(0, Math.min(statusWidth, right - (ask.x + ask.w + gap)));
    const status = {x: right - statusW, y: top, w: statusW, h: inner};
    return {one: {x, y: 0, w: W, h}, super: superR, divider, apps, ask, status, hasApps: appsWidth > 0};
}

export function oneBarRects(monitor, {statusWidth = 240, appsHeight = 300, side = 'left', layout = 'centred', stripW = 50} = {}) {
    const {h, edge, inner, pad, gap} = ONE_BAR;
    const wide = layout === 'wide';
    const W = wide ? monitor.width - 2 * edge : Math.min(ONE_BAR.centredMax, monitor.width - 2 * edge);
    const x = wide ? edge : Math.round((monitor.width - W) / 2);
    const top = (h - inner) / 2;
    const superR = {x: x + pad, y: top, w: inner, h: inner};
    const statusW = Math.round(Math.min(statusWidth, W * 0.56));   // room for the system monitor too (16 Dec)
    const status = {x: x + W - pad - statusW, y: top, w: statusW, h: inner};
    const divider = {x: status.x - gap, y: (h - 24) / 2, w: 1, h: 24};
    const left = superR.x + inner + gap, right = divider.x - gap;
    let ask;
    if (wide) {
        // centred on the screen: narrower when the status is wide (the system monitor on a small screen, 16 Dec)
        const mid = monitor.width / 2;
        const w = Math.max(0, Math.floor(Math.min(ONE_BAR.fieldMax, right - left, 2 * Math.min(mid - left, right - mid))));
        const cx = Math.round(monitor.width / 2 - w / 2);
        ask = {x: Math.max(left, Math.min(right - w, cx)), y: top, w, h: inner};
    } else {
        ask = {x: left, y: top, w: Math.max(0, right - left), h: inner};
    }
    const dockH = Math.min(appsHeight, Math.max(60, monitor.height - 180));
    return {one: {x, y: 0, w: W, h}, super: superR, ask, status, divider,
        apps: {x: monitor.x + (side === 'right' ? monitor.width - edge - stripW : edge),
            y: monitor.y + (monitor.height - dockH) / 2, w: stripW, h: dockH}};
}
