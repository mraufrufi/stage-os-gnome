// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The calendar that opens from the time on the bar (19 Dec 2026, the user's design): the month, and the picked
// day's events from GNOME's calendar server. Plain logic, no GNOME imports, so the unit tests can run it.

import {isAllDay, startOfDay, timeText} from './now.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
    'November', 'December'];

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

export const monthName = m => MONTHS[m];
export const weekdayName = d => WEEKDAYS[d.getDay()];

// the letters over the columns, from the week's first day (0 Sunday, 1 Monday, as GNOME's locale says)
export function weekdayLetters(firstDay = 1) {
    return Array.from({length: 7}, (_, i) => WEEKDAYS[(firstDay + i) % 7][0]);
}

// The weeks the month shows: whole weeks from the one holding the 1st to the one holding the last day (4 to 6).
// [begin, end) for asking the calendar server.
export function monthRange(year, month, firstDay = 1) {
    const first = new Date(year, month, 1), last = new Date(year, month + 1, 0);
    const begin = addDays(first, -((first.getDay() - firstDay + 7) % 7));
    const end = addDays(last, 7 - ((last.getDay() - firstDay + 7) % 7));
    return [begin, end];
}

// The month's days as rows of 7 cells.
//   hasEvents(date) -> bool: a small dot under the day
export function monthGrid({year, month, firstDay = 1, today, selected, hasEvents = () => false}) {
    const [begin, end] = monthRange(year, month, firstDay);
    const weeks = [];
    for (let d = begin; d < end; d = addDays(d, 1)) {
        if (!weeks.length || weeks[weeks.length - 1].length === 7) weeks.push([]);
        weeks[weeks.length - 1].push({
            date: d, n: d.getDate(), other: d.getMonth() !== month,
            today: !!today && sameDay(d, today), selected: !!selected && sameDay(d, selected),
            dot: hasEvents(d),
            label: `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`,
        });
    }
    return weeks;
}

// "Today", "Tomorrow", or "Tuesday 22 December" (with the year when it is not this year's)
export function dayHeading(day, today) {
    if (sameDay(day, today)) return 'Today';
    if (sameDay(day, addDays(startOfDay(today), 1))) return 'Tomorrow';
    const year = day.getFullYear() === today.getFullYear() ? '' : ` ${day.getFullYear()}`;
    return `${WEEKDAYS[day.getDay()]} ${day.getDate()} ${MONTHS[day.getMonth()]}${year}`;
}

// One day's events for the list: all-day ones first, then by start. Each:
//   {time: 'All day' | '09:30 – 10:00' | '19:00', summary, allDay, now (happening at `now`), past}
// An event that began on an earlier day shows from 00:00 ("until 10:00"); one that ends after the day, "from 22:00".
export function dayEvents(events, day, now, format = '24h') {
    const b = startOfDay(day), e = addDays(b, 1);
    const list = events.filter(ev => {
        const s = new Date(ev.date), t = new Date(ev.end);
        return t > b && s < e || +s === +b && +t === +b;
    }).map(ev => {
        const s = new Date(ev.date), t = new Date(ev.end);
        const allDay = isAllDay(ev) || s <= b && t >= e;
        let time;
        if (allDay) time = 'All day';
        else if (s < b) time = `until ${timeText(t, format)}`;
        else if (t > e) time = `from ${timeText(s, format)}`;
        else if (+t - +s < 60e3) time = timeText(s, format);
        else time = `${timeText(s, format)} – ${timeText(t, format)}`;
        return {time, summary: ev.summary || 'Untitled event', allDay, start: s,
            now: !allDay && s <= now && now < t, past: t <= now};
    });
    list.sort((p, q) => (q.allDay - p.allDay) || (p.start - q.start));
    return list.map(({start, ...rest}) => rest);
}

// the month after (+1) or before (-1)
export function stepMonth({year, month}, by) {
    const d = new Date(year, month + by, 1);
    return {year: d.getFullYear(), month: d.getMonth()};
}
