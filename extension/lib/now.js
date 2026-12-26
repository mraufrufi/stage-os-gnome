// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Now's plain logic (no GNOME imports, so the unit tests can run it): the time strip (day and week), the header
// line, and when the battery shows in the bar's pill.

import {_, dateText, fmt, monthName, weekdayName} from './i18n.js';

const HOUR = 3600e3, DAY = 24 * HOUR;

export function timeText(d, format = '24h') {
    const mm = String(d.getMinutes()).padStart(2, '0');
    if (format === '12h') {
        const time = `${d.getHours() % 12 || 12}:${mm}`;
        // Translators: a time on the 12-hour clock (GNOME's clock set to AM/PM), {time} is like 9:30
        return d.getHours() < 12 ? fmt(_('{time} AM'), {time}) : fmt(_('{time} PM'), {time});
    }
    return `${String(d.getHours()).padStart(2, '0')}:${mm}`;
}

// "Wednesday 2 December · 14:05", the line at the top of Now
export function nowTitle(d, format = '24h') {
    const date = dateText(d, {weekday: 'long', day: 'numeric', month: 'long'},
        x => `${weekdayName(x)} ${x.getDate()} ${monthName(x)}`);
    return `${date} · ${timeText(d, format)}`;
}

export function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d, n) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

// an event that covers whole days (GNOME's calendar server marks them as midnight to midnight)
export function isAllDay(e) {
    const s = new Date(e.date), t = new Date(e.end);
    return t - s >= DAY - 60e3 && s.getHours() === 0 && s.getMinutes() === 0;
}

// The day strip: hours along a line, the now mark, events as chips in lanes below it (a chip never covers
// another), and past notifications as dots on the line (one per hour, bigger for more).
//   now: Date; events: [{date, end, summary}] (Dates); notes: [Date]
//   width: the strip's width in px; charPx: the average width of a letter in the chips
// Returns positions as fractions of the width (0 to 1).
export function dayStrip({now, events = [], notes = [], width = 760, charPx = 7, format = '24h', lanes = 3}) {
    const day0 = startOfDay(now), day1 = addDays(day0, 1);
    const today = events.filter(e => new Date(e.end) > day0 && new Date(e.date) < day1 ||
        +new Date(e.date) === +day0 && +new Date(e.end) === +day0);
    const timed = today.filter(e => !isAllDay(e));
    const hourOf = d => (new Date(d) - day0) / HOUR;

    // the hours shown: 08 to 22, wider when an event or now falls outside
    let from = 8, to = 22;
    const nowH = hourOf(now);
    for (const h of [nowH, ...timed.map(e => Math.max(0, hourOf(e.date)))]) from = Math.min(from, Math.floor(h));
    for (const h of [nowH, ...timed.map(e => Math.min(24, hourOf(e.end)))]) to = Math.max(to, Math.ceil(h));
    if (from % 2) from--;
    to = Math.min(24, to + (to % 2));
    const x = h => (h - from) / (to - from);

    const ticks = [];
    for (let h = from; h <= to; h += 2) ticks.push({h, x: x(h), label: String(h % 24).padStart(2, '0')});

    // chips, in start order; each goes in the first lane where it fits
    const ends = [];
    const chips = [];
    let more = 0;
    const gap = 6 / width;
    for (const e of [...timed].sort((a, b) => new Date(a.date) - new Date(b.date))) {
        const s = Math.max(0, hourOf(e.date)), t = Math.min(24, hourOf(e.end));
        const label = `${timeText(new Date(e.date), format)} ${e.summary ?? ''}`.trim();
        // as long as its label (or its time, if longer); near the right end it shifts left to stay whole
        const w = Math.min(1, Math.max(x(t) - x(s), (label.length * charPx + 20) / width));
        const cx = Math.min(x(s), 1 - w);
        let lane = ends.findIndex(end => end + gap <= cx);
        if (lane < 0) lane = ends.length;
        if (lane >= lanes) {
            more++;
            continue;
        }
        ends[lane] = cx + w;
        chips.push({x: cx, w, lane, label, summary: e.summary ?? '', past: new Date(e.end) <= now});
    }

    // notifications from today, one dot per hour
    const perHour = new Map();
    for (const n of notes) {
        const h = hourOf(n);
        if (h < 0 || h >= 24 || new Date(n) > now) continue;
        perHour.set(Math.floor(h), (perHour.get(Math.floor(h)) ?? 0) + 1);
    }
    const dots = [...perHour].sort((a, b) => a[0] - b[0])
        .filter(([h]) => h >= from && h < to)
        .map(([h, n]) => ({h, n, x: x(Math.min(h + 0.5, nowH))}));   // this hour's dot: not past the now mark

    const allDay = today.filter(isAllDay).map(e => e.summary ?? '');
    return {from, to, ticks, nowX: x(nowH), nowLabel: timeText(now, format), chips, more, dots, allDay};
}

// The week: seven days from the week's first day (Monday unless told otherwise), each with its events.
export function weekDays({now, events = [], firstDay = 1, format = '24h'}) {
    const d0 = startOfDay(now);
    const start = addDays(d0, -((d0.getDay() - firstDay + 7) % 7));
    const days = [];
    for (let i = 0; i < 7; i++) {
        const b = addDays(start, i), e = addDays(start, i + 1);
        const list = events
            .filter(ev => new Date(ev.end) > b && new Date(ev.date) < e ||
                +new Date(ev.date) === +b && +new Date(ev.end) === +b)
            .sort((p, q) => new Date(p.date) - new Date(q.date))
            .map(ev => ({
                // Translators: in Now's week, instead of a time beside an event that lasts the whole day
                time: isAllDay(ev) || new Date(ev.date) < b ? _('all day') : timeText(new Date(ev.date), format),
                summary: ev.summary ?? '',
            }));
        const label = dateText(b, {weekday: 'short', day: 'numeric'}, x => `${weekdayName(x, 'short')} ${x.getDate()}`);
        days.push({date: b, label, today: +b === +d0,
            past: e <= d0, events: list});
    }
    return days;
}

// The range of days the week shows (for asking the calendar), [begin, end)
export function weekRange(now, firstDay = 1) {
    const d0 = startOfDay(now);
    const start = addDays(d0, -((d0.getDay() - firstDay + 7) % 7));
    return [start, addDays(start, 7)];
}

// UPower's display device -> the battery text for the pill, or null when it should not show (Now's rule: only
// when low and not charging). state: UPower's (1 charging, 2 discharging, 3 empty, 4 full, 5 pending charge,
// 6 pending discharge)
export function batteryPill({present, percentage, state}, low = 20) {
    if (!present || !(percentage >= 0)) return null;
    if (state === 1 || state === 4 || state === 5) return null;
    if (percentage > low) return null;
    return `${Math.round(percentage)}%`;
}
