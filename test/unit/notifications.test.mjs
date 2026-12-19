import test from 'node:test';
import assert from 'node:assert/strict';

import {importance, notificationView, sectionOf, timeLabel} from '../../extension/lib/notifications.js';

const NOW = Date.parse('2026-12-11T18:44:00');
const H = 3600e3, D = 86400e3;
const n = (id, appId, at, extra = {}) => ({id, appId, app: {files: 'Files', fx: 'Firefox', upd: 'Software Updater', sys: 'System'}[appId],
    title: `T ${id}`, body: `B ${id}`, at, urgency: 1, unread: false, ...extra});

test('sections: high and critical in Needs attention; then today, this week, earlier', () => {
    assert.equal(sectionOf(n(1, 'sys', NOW - 2 * D, {urgency: 3}), NOW), 'needs');
    assert.equal(sectionOf(n(2, 'sys', NOW - H, {urgency: 2}), NOW), 'needs');
    assert.equal(sectionOf(n(3, 'fx', NOW - H), NOW), 'today');
    assert.equal(sectionOf(n(4, 'fx', NOW - 3 * D), NOW), 'week');
    assert.equal(sectionOf(n(5, 'fx', NOW - 9 * D), NOW), 'earlier');
});

test('times and importance read as the design shows them', () => {
    assert.equal(timeLabel(Date.parse('2026-12-11T10:24:00'), NOW), '10:24');
    assert.equal(timeLabel(Date.parse('2026-12-08T10:00:00'), NOW), 'Tue');
    assert.equal(timeLabel(Date.parse('2026-12-01T10:00:00'), NOW), '1 Dec');
    assert.deepEqual(importance(3), {label: 'Urgent', level: 'urgent'});
    assert.deepEqual(importance(0), {label: 'Low', level: 'low'});
    assert.deepEqual(importance(undefined), {label: 'Medium', level: 'medium'});
});

test('several from one app fold into one row with a count, and open when asked', () => {
    const items = [n(1, 'upd', NOW - H, {unread: true}), n(2, 'upd', NOW - 2 * H), n(3, 'upd', NOW - 3 * H), n(4, 'files', NOW - 4 * H)];
    let v = notificationView(items, {now: NOW});
    const today = v.sections.find(s => s.id === 'today');
    assert.equal(today.rows.length, 2);
    assert.deepEqual([today.rows[0].kind, today.rows[0].count, today.rows[0].unread, today.rows[0].sub], ['group', 3, true, 'Software Updater · 2 more']);
    v = notificationView(items, {now: NOW, expanded: new Set(['today:upd'])});
    assert.equal(v.sections.find(s => s.id === 'today').rows.length, 4);
});

test('filters by app with counts; search finds across sections and opens Earlier', () => {
    const items = [n(1, 'fx', NOW - H, {unread: true}), n(2, 'fx', NOW - 9 * D, {title: 'Download complete'}), n(3, 'files', NOW - 2 * H, {unread: true}),
        n(4, 'sys', NOW - 5 * H, {urgency: 3})];
    let v = notificationView(items, {now: NOW});
    assert.equal(v.unread, 2);
    assert.deepEqual(v.chips.map(c => `${c.label} ${c.n}`), ['All 4', 'Firefox 2', 'Files 1', 'System 1']);
    assert.deepEqual(v.sections.map(s => `${s.id}:${s.open}`), ['needs:true', 'today:true', 'earlier:false']);
    v = notificationView(items, {now: NOW, filter: 'fx'});
    assert.deepEqual(v.sections.map(s => s.id), ['today', 'earlier']);
    v = notificationView(items, {now: NOW, query: 'download'});
    assert.deepEqual(v.sections.map(s => `${s.id}:${s.open}:${s.rows.length}`), ['earlier:true:1']);
    v = notificationView(items, {now: NOW, filter: 'gone-app'});
    assert.equal(v.filter, 'all');
    assert.equal(notificationView([], {now: NOW}).empty, true);
});
