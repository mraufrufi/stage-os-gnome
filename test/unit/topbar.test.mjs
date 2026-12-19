import test from 'node:test';
import assert from 'node:assert/strict';

import {dayTitle, findParts, historyPath, historyView, localDay, mindChipText, nowStrip, stageCounts, statusOf} from '../../extension/lib/topbar.js';

const NOW = Date.parse('2026-12-11T12:00:00');

test('the three numbers count as the Stage page does', () => {
    const cards = [
        {id: 'a', status: 'needs-you'}, {id: 'b', kind: 'reminder', fired: true},
        {id: 'c', status: 'working'}, {id: 'd', status: 'paused'}, {id: 'e', status: 'running'},
        {id: 'f', status: 'done', updatedAt: NOW - 3600e3}, {id: 'g', status: 'done', updatedAt: NOW - 3 * 86400e3},
        {id: 'build-x', kind: 'task', status: 'needs-you'}, {id: 'dot1', kind: 'dot', status: 'needs-you'}, {status: 'needs-you'},
    ];
    assert.deepEqual(stageCounts(cards, [{id: 'q'}, {}], NOW), {needs: 3, motion: 3, doneToday: 1});
    // the Stage's own number wins when larger (it counts what already left today)
    assert.equal(stageCounts(cards, [], NOW, 9).doneToday, 9);
    assert.equal(stageCounts(cards, [], NOW, 0).doneToday, 1);
    assert.equal(statusOf({status: 'blocked'}), 'waiting');
    assert.equal(statusOf({status: 'live'}), 'reference');
});

test('NOW shows two running and the very next; NEXT shows three', () => {
    assert.equal(nowStrip(null), null);
    assert.equal(nowStrip({running: [], next: []}), null);
    const next = [{text: 'Put the link', at: '23:32'}, {text: 'Give the owner the link', at: '23:34'}, {text: 'Show the research', at: '23:52'}, {text: 'Fourth'}];
    assert.deepEqual(nowStrip({next}), {label: 'Next', items: next.slice(0, 3).map(x => ({run: false, text: x.text, at: x.at}))});
    const s = nowStrip({running: [{text: 'Build', step: 'tests'}, {text: 'Install', kind: 'install', progress: 140}, {text: 'Third'}], next});
    assert.equal(s.label, 'Now');
    assert.deepEqual(s.items.map(i => [i.run, i.text, i.step ?? i.at, i.progress ?? null]),
        [[true, 'Build', 'tests', null], [true, 'Install', '', 100], [false, 'Put the link', '23:32', null]]);
});

test('the Mantiq chip: score and promises, the score alone when narrow, else Mantiq', () => {
    assert.equal(mindChipText({score: '50/60', promises: 5}), '50/60 · 5 promises');
    assert.equal(mindChipText({score: '50/60', promises: 1}), '50/60 · 1 promise');
    assert.equal(mindChipText({score: '50/60', promises: 5}, true), '50/60');
    assert.equal(mindChipText({score: '', promises: 0}), 'Mantiq');
    assert.equal(mindChipText(null), 'Mantiq');
});

test('History: fourteen days at most, Today, Yesterday and weekdays by name, who and when, attached files by name', () => {
    const days = Array.from({length: 16}, (_, i) => localDay(NOW - i * 864e5));
    const v = historyView({day: days[0], days,
        items: [{role: 'user', text: 'Look [Attached files: /x/media/ab12-shot.png, /y/c.pdf]', at: NOW, refs: [{id: 'c1', title: 'Card one'}, {id: 'c2'}]},
            {role: 'mantiq', text: 'Done.', at: NOW + 60e3}, {role: 'user', text: 'Later', at: NOW + 60 * 60e3}, {role: 'mantiq'}]}, NOW);
    assert.equal(v.days.length, 14);
    assert.deepEqual([v.days[0].label, v.days[0].group, v.days[0].on], ['Today', 'This week', true]);
    assert.equal(v.days[1].label, 'Yesterday');
    assert.equal(v.days[2].group, 'This week');
    assert.equal(v.days[7].group, 'Earlier');
    assert.match(v.days[7].label, /^\w+day \d+ \w{3}$/);
    assert.equal(v.items.length, 3);
    assert.equal(v.items[0].who, 'You · 12:00');
    assert.equal(v.items[0].text, 'Look');
    assert.deepEqual(v.items[0].files, ['shot.png', 'c.pdf']);
    assert.deepEqual(v.items[0].refs, [{id: 'c1', title: 'Card one'}, {id: 'c2', title: 'c2'}]);
    assert.equal(v.items[1].who, 'Mantiq · 12:01');
    // a time mark first, and after a pause of half an hour or more
    assert.deepEqual(v.items.map(i => i.sep), ['12:00', '', '13:00']);
    assert.deepEqual(historyView(null, NOW), {day: '', days: [], items: []});
    assert.equal(historyPath('2026-12-10'), '/history?day=2026-12-10');
    assert.equal(historyPath('../x'), '/history');
});

test('History: the title and its line; a word found, case aside', () => {
    assert.deepEqual(dayTitle(localDay(NOW), 9, NOW).title, 'Today');
    assert.match(dayTitle(localDay(NOW), 9, NOW).line, /^\w+day \d+ \w+ · 9 messages$/);
    assert.equal(dayTitle(localDay(NOW - 3 * 864e5), 1, NOW).line, '1 message');
    assert.equal(dayTitle(localDay(NOW - 3 * 864e5), 0, NOW).line, 'Nothing said');
    assert.deepEqual(findParts('The Release and the release notes', 'release'),
        {parts: [['The ', false], ['Release', true], [' and the ', false], ['release', true], [' notes', false]], count: 2});
    assert.deepEqual(findParts('abc', ''), {parts: [['abc', false]], count: 0});
});
