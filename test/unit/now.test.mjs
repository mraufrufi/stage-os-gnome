import test from 'node:test';
import assert from 'node:assert/strict';

import {batteryPill, dayStrip, isAllDay, nowTitle, timeText, weekDays, weekRange} from '../../extension/lib/now.js';

const at = (d, h, m = 0) => new Date(2026, 11, d, h, m);   // December 2026; 2 Dec is a Wednesday
const ev = (d, h1, h2, summary, m1 = 0, m2 = 0) => ({date: at(d, h1, m1), end: at(d, h2, m2), summary});

test('the header line and times', () => {
    assert.equal(nowTitle(at(2, 14, 5)), 'Wednesday 2 December · 14:05');
    assert.equal(nowTitle(at(2, 0, 3), '12h'), 'Wednesday 2 December · 12:03 AM');
    assert.equal(timeText(at(2, 13, 0), '12h'), '1:00 PM');
    assert.equal(timeText(at(2, 9, 30)), '09:30');
});

test('the day strip: 08 to 22, the now mark, ticks every two hours', () => {
    const s = dayStrip({now: at(2, 15)});
    assert.equal(s.from, 8);
    assert.equal(s.to, 22);
    assert.equal(s.ticks.length, 8);
    assert.deepEqual(s.ticks.map(t => t.label), ['08', '10', '12', '14', '16', '18', '20', '22']);
    assert.equal(s.nowX, 0.5);
    assert.equal(s.nowLabel, '15:00');
});

test('the day strip widens for an early event or a late now', () => {
    assert.equal(dayStrip({now: at(2, 10), events: [ev(2, 6, 7, 'Run')]}).from, 6);
    assert.equal(dayStrip({now: at(2, 23, 10)}).to, 24);
    assert.equal(dayStrip({now: at(2, 7, 30)}).from, 6);
});

test('chips never cover each other: overlapping events go in lanes', () => {
    const s = dayStrip({now: at(2, 9), events: [ev(2, 14, 15, 'Invoverse sync'), ev(2, 14, 30, 'PSEB'),
        ev(2, 9, 10, 'Brief', 30, 0), ev(2, 21, 22, 'Weekly review')], width: 760});
    assert.equal(s.chips.length, 4);
    for (const a of s.chips) {
        for (const b of s.chips) {
            if (a === b || a.lane !== b.lane) continue;
            assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x, `${a.label} covers ${b.label}`);
        }
    }
    assert.equal(s.chips.find(c => c.summary === 'Brief').lane, 0);
    assert.notEqual(s.chips.find(c => c.summary === 'PSEB').lane, s.chips.find(c => c.summary === 'Invoverse sync').lane);
    assert.equal(s.chips[0].label, '09:30 Brief');
    for (const c of s.chips) assert.ok(c.x >= 0 && c.x + c.w <= 1 + 1e-9);
});

test('more events than lanes are counted, not drawn on top', () => {
    const many = [1, 2, 3, 4, 5].map(i => ev(2, 12, 13, `Meeting ${i}`));
    const s = dayStrip({now: at(2, 9), events: many, lanes: 3});
    assert.equal(s.chips.length, 3);
    assert.equal(s.more, 2);
});

test('only today counts; all-day events are listed apart', () => {
    const s = dayStrip({now: at(2, 9), events: [ev(1, 10, 11, 'Yesterday'), ev(3, 10, 11, 'Tomorrow'),
        {date: at(2, 0), end: at(3, 0), summary: 'Holiday'}]});
    assert.equal(s.chips.length, 0);
    assert.deepEqual(s.allDay, ['Holiday']);
    assert.ok(isAllDay({date: at(2, 0), end: at(3, 0)}));
    assert.ok(!isAllDay(ev(2, 9, 10)));
});

test('notifications become one dot per hour, only past ones from today', () => {
    const s = dayStrip({now: at(2, 15), notes: [at(2, 11, 2), at(2, 11, 40), at(2, 13), at(1, 11), at(2, 16)]});
    assert.deepEqual(s.dots.map(d => [d.h, d.n]), [[11, 2], [13, 1]]);
    assert.equal(s.dots[0].x, (11.5 - 8) / 14);
    // this hour's dot does not pass the now mark
    const t = dayStrip({now: at(2, 15, 10), notes: [at(2, 15, 2)]});
    assert.ok(t.dots[0].x <= t.nowX);
});

test('a late chip shifts left to stay whole', () => {
    const s = dayStrip({now: at(2, 9), events: [ev(2, 21, 22, 'Weekly review with the whole team')], width: 760});
    const c = s.chips[0];
    assert.ok(c.x + c.w <= 1 + 1e-9);
    assert.ok(c.w * 760 >= c.label.length * 7);
});

test('the week: Monday to Sunday with each day\'s events', () => {
    const w = weekDays({now: at(2, 9), events: [ev(2, 14, 15, 'Sync'), ev(4, 9, 10, 'Brief', 30),
        {date: at(5, 0), end: at(6, 0), summary: 'Trip'}, ev(8, 9, 10, 'Next week')]});
    assert.equal(w.length, 7);
    assert.deepEqual(w.map(d => d.label), ['Mon 30', 'Tue 1', 'Wed 2', 'Thu 3', 'Fri 4', 'Sat 5', 'Sun 6']);
    assert.ok(w[2].today);
    assert.ok(w[0].past && w[1].past && !w[2].past);
    assert.deepEqual(w[2].events, [{time: '14:00', summary: 'Sync'}]);
    assert.deepEqual(w[4].events, [{time: '09:30', summary: 'Brief'}]);
    assert.deepEqual(w[5].events, [{time: 'all day', summary: 'Trip'}]);
    assert.equal(w[6].events.length, 0);
    const [b, e] = weekRange(at(2, 9));
    assert.deepEqual([b, e], [new Date(2026, 10, 30), new Date(2026, 11, 7)]);
    assert.equal(weekDays({now: at(2, 9), firstDay: 0})[0].label, 'Sun 29');
});

test('the battery shows in the pill only when low and not charging', () => {
    assert.equal(batteryPill({present: true, percentage: 64, state: 2}), null);
    assert.equal(batteryPill({present: true, percentage: 18.4, state: 2}), '18%');
    assert.equal(batteryPill({present: true, percentage: 18, state: 1}), null);
    assert.equal(batteryPill({present: true, percentage: 18, state: 5}), null);
    assert.equal(batteryPill({present: false, percentage: 5, state: 2}), null);
    assert.equal(batteryPill({present: true, percentage: 20, state: 6}), '20%');
});
