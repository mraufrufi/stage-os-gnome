import test from 'node:test';
import assert from 'node:assert/strict';

import * as MODES_API from '../../extension/lib/focus.js';
import {MODES, chipText, criticalCard, current, endsAt, lets, lights, summary} from '../../extension/lib/focus.js';

test('who gets through: everything when off, nothing in DND, the work list in Work, critical always', () => {
    assert.ok(lets('off', 'org.gnome.Nautilus'));
    assert.ok(!lets('dnd', 'org.gnome.Nautilus'));
    assert.ok(lets('dnd', 'org.gnome.Nautilus', {critical: true}));
    assert.ok(lets('work', 'org.gnome.Calendar.desktop'));
    assert.ok(lets('work', 'ORG.GNOME.CALENDAR'));
    assert.ok(!lets('work', 'org.gnome.Nautilus'));
    assert.ok(lets('work', 'slack', {work: ['slack.desktop']}));
    assert.ok(!lets('work', '', {work: ['']}), 'no app is not on a list');
    assert.ok(!lets('sleep', 'org.gnome.Calendar'));
    assert.ok(!lets('prayer', 'org.gnome.Calendar'));
    assert.ok(lets('nonsense', 'x'), 'an unknown mode is off');
});

test('Prayer ends by itself after 20 minutes; a timed mode that is over reads as off', () => {
    const now = 1e12;
    assert.equal(endsAt('prayer', now), now + 20 * 60e3);
    assert.equal(endsAt('work', now), 0);
    assert.equal(current('prayer', now + 1000, now), 'prayer');
    assert.equal(current('prayer', now - 1, now), 'off');
    assert.equal(current('prayer', 0, now), 'off');
    assert.equal(current('work', 0, now), 'work');
    assert.equal(current('bogus', 0, now), 'off');
    assert.equal(MODES.prayer.minutes, 20);
});

test('the focus chip: the mode, time left, what was held back', () => {
    const now = 1e12;
    assert.equal(chipText('off', 3), '');
    assert.equal(chipText('work'), 'Work');
    assert.equal(chipText('work', 3), 'Work · 3');
    assert.equal(chipText('prayer', 0, now + 11.5 * 60e3, now), 'Prayer · 12 min');
    assert.equal(chipText('prayer', 2, now + 10e3, now), 'Prayer · 1 min · 2');
});

test('what came while the mode was on: one summary, apps once each, nothing when nothing came', () => {
    assert.equal(summary('work', []), null);
    assert.deepEqual(summary('work', [{app: 'Files'}, {app: 'Firefox'}, {app: 'Files'}]),
        {title: 'While you were in Work: 3', body: 'Files, Firefox'});
    assert.deepEqual(summary('dnd', ['A', 'B', 'C', 'D', 'E'].map(app => ({app}))),
        {title: 'While you were in Do Not Disturb: 5', body: 'A, B, C and 2 more'});
    assert.equal(summary('bogus', [{app: ''}]).body, 'Notifications');
});

test('a critical notification is a Needs you card that opens the notification', () => {
    const now = 1e12;
    const c = criticalCard({key: 7, app: 'Disks', title: 'Disk failing', body: ' Back up\nnow ', at: now - 5 * 60e3}, now);
    assert.deepEqual(c, {id: 'n:7', kind: 'critical', title: 'Disk failing', lines: ['Back up now'],
        eye: 'Critical · Disks', at: now - 5 * 60e3, age: '5 min', important: true, open: 'Open the notification'});
    assert.deepEqual(criticalCard({key: 1, at: now}, now).lines, []);
    assert.equal(criticalCard({key: 1, at: now}, now).eye, 'Critical · System');
});

test('privacy lights: only what is in use, in order, with who and how to stop it', () => {
    assert.deepEqual(lights({}), []);
    assert.deepEqual(lights({mic: [], camera: false, location: [], screen: null}), []);
    const l = lights({mic: ['Firefox', 'Zoom'], camera: true, location: true, screen: 'sharing'});
    assert.deepEqual(l.map(x => x.id), ['mic', 'camera', 'location', 'screen']);
    assert.equal(l[0].what, 'Firefox, Zoom');
    assert.equal(l[0].stop, 'Mute');
    assert.equal(l[1].stop, null, 'the camera has no Stop: GNOME does not say which app');
    assert.equal(l[2].what, 'In use');
    assert.equal(l[3].label, 'Screen sharing');
    assert.equal(lights({screen: 'recording'})[0].label, 'Screen recording');
});

test('the template\'s modes: Meeting ends after an hour, Presenting keeps the screen on, Travel lets banners through with power saver, Sleep is Night', () => {
    const {quiet, switchesOf, parseBefore, MODE_IDS} = MODES_API;
    assert.deepEqual(MODE_IDS, ['off', 'dnd', 'work', 'meeting', 'presenting', 'travel', 'sleep', 'prayer']);
    assert.equal(endsAt('meeting', 1000), 1000 + 60 * 60e3);
    assert.ok(quiet('meeting') && quiet('presenting') && quiet('sleep') && !quiet('travel') && !quiet('off'));
    assert.ok(lets('travel', 'org.gnome.Nautilus'), 'Travel holds nothing back');
    assert.deepEqual(switchesOf('presenting'), [['awake', true], ['brightness', 100], ['nightLight', false]]);
    assert.deepEqual(switchesOf('travel'), [['power', 'power-saver'], ['brightness', 60], ['bluetooth', false]]);
    assert.deepEqual(switchesOf('sleep'), [['dark', true], ['nightLight', true], ['volume', 25]]);
    assert.deepEqual(switchesOf('meeting'), [['micMuted', false], ['muted', false], ['volume', 50]]);
    assert.deepEqual(switchesOf('work'), []);
    assert.deepEqual(parseBefore('{"dark":"default","awake":300}'), {dark: 'default', awake: 300});
    assert.deepEqual(parseBefore('[1]'), {});
    assert.deepEqual(parseBefore('nonsense'), {});
    assert.equal(chipText('meeting', 0, 1000 + 30 * 60e3, 1000), 'Meeting · 30 min');
});
