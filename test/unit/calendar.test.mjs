import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dayEvents, dayHeading, monthGrid, monthRange, stepMonth, weekdayLetters} from '../../extension/lib/calendar.js';

const D = (m, d, h = 0, min = 0) => new Date(2026, m, d, h, min);

test('calendar: December 2026 from Monday is five weeks, 30 Nov to 3 Jan', () => {
    const [b, e] = monthRange(2026, 11, 1);
    assert.deepEqual([b, e], [D(10, 30), new Date(2027, 0, 4)]);
    const today = D(11, 19);
    const weeks = monthGrid({year: 2026, month: 11, firstDay: 1, today, selected: today,
        hasEvents: d => d.getDate() === 22 && d.getMonth() === 11});
    assert.equal(weeks.length, 5);
    assert.ok(weeks.every(w => w.length === 7));
    assert.equal(weeks[0][0].n, 30);
    assert.equal(weeks[0][0].other, true);
    assert.equal(weeks[0][1].n, 1);
    const flat = weeks.flat();
    const t = flat.find(c => c.today);
    assert.equal(t.n, 19);
    assert.equal(t.selected, true);
    assert.equal(t.label, 'Saturday 19 December');
    assert.deepEqual(flat.filter(c => c.dot).map(c => c.n), [22]);
});

test('calendar: weeks start where the locale says', () => {
    assert.deepEqual(weekdayLetters(1), ['M', 'T', 'W', 'T', 'F', 'S', 'S']);
    assert.deepEqual(weekdayLetters(0), ['S', 'M', 'T', 'W', 'T', 'F', 'S']);
    const [b] = monthRange(2026, 11, 0);
    assert.deepEqual(b, D(10, 29), 'Sunday 29 November');
    // a month that needs six rows: August 2026 from Monday (1st a Saturday, 31st a Monday)
    assert.equal(monthGrid({year: 2026, month: 7, firstDay: 1}).length, 6);
});

test('calendar: headings and stepping months over the year', () => {
    const today = D(11, 19, 14, 48);
    assert.equal(dayHeading(D(11, 19), today), 'Today');
    assert.equal(dayHeading(D(11, 20), today), 'Tomorrow');
    assert.equal(dayHeading(D(11, 22), today), 'Tuesday 22 December');
    assert.equal(dayHeading(new Date(2027, 0, 4), today), 'Monday 4 January 2027');
    assert.deepEqual(stepMonth({year: 2026, month: 11}, 1), {year: 2027, month: 0});
    assert.deepEqual(stepMonth({year: 2026, month: 0}, -1), {year: 2025, month: 11});
});

test('calendar: a day\'s events, all-day first, the one happening now marked', () => {
    const now = D(11, 19, 14, 48);
    const ev = [
        {date: D(11, 19, 19), end: D(11, 19, 19), summary: 'Dinner'},
        {date: D(11, 19, 14, 30), end: D(11, 19, 15, 15), summary: 'Call with the printer'},
        {date: D(11, 19), end: D(11, 20), summary: 'Invoices due'},
        {date: D(11, 19, 9, 30), end: D(11, 19, 11), summary: 'Football'},
        {date: D(11, 18, 22), end: D(11, 19, 1), summary: 'Late shift'},
        {date: D(11, 19, 23), end: D(11, 20, 2), summary: 'Night train'},
        {date: D(11, 20, 13), end: D(11, 20, 14), summary: 'Tomorrow lunch'},
        {date: D(11, 17), end: D(11, 21), summary: 'Conference'},
        {date: D(11, 19, 8), end: D(11, 19, 9), summary: ''},
    ];
    const list = dayEvents(ev, D(11, 19), now);
    assert.deepEqual(list.map(e => [e.time, e.summary]), [
        ['All day', 'Conference'],
        ['All day', 'Invoices due'],
        ['until 01:00', 'Late shift'],
        ['08:00 – 09:00', 'Untitled event'],
        ['09:30 – 11:00', 'Football'],
        ['14:30 – 15:15', 'Call with the printer'],
        ['19:00', 'Dinner'],
        ['from 23:00', 'Night train'],
    ]);
    assert.deepEqual(list.filter(e => e.now).map(e => e.summary), ['Call with the printer']);
    assert.equal(list.find(e => e.summary === 'Football').past, true);
    assert.equal(dayEvents(ev, D(11, 19), now, '12h').find(e => e.summary === 'Football').time, '9:30 AM – 11:00 AM');
    assert.deepEqual(dayEvents(ev, D(11, 25), now), []);
});
