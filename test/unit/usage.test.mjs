import {test} from 'node:test';
import assert from 'node:assert/strict';
import {usageLine} from '../../extension/lib/usage.js';

const t = Date.UTC(2026, 11, 2, 9, 0, 0);

test('known events keep only their own fields', () => {
    const l = JSON.parse(usageLine('close', {how: 'tile', app: 'org.gnome.Calculator.desktop', place: 'p:Voxity',
        ms: 4321.7, zooms: 2, pans: 1, title: 'secret plans.txt'}, t));
    assert.deepEqual(l, {t: '2026-12-02T09:00:00.000Z', e: 'close', how: 'tile', app: 'org.gnome.Calculator.desktop',
        place: 'p:Voxity', ms: 4322, zooms: 2, pans: 1});
});

test('titles cannot sneak in through other fields', () => {
    const l = JSON.parse(usageLine('regroup', {app: 'My Secret Doc — Text Editor', from: 'motion', to: 'p:Voxity'}, t));
    assert.equal(l.app, undefined);          // spaces and dashes of a title are not an app id
    assert.equal(l.to, 'p:Voxity');
    const g = JSON.parse(usageLine('place', {place: 'Inbox (3) - Gmail'}, t));
    assert.equal(g.place, undefined);
});

test('unknown events are not written', () => {
    assert.equal(usageLine('keystroke', {key: 'a'}, t), null);
});

test('open', () => {
    assert.deepEqual(JSON.parse(usageLine('open', {via: 'super', windows: 7, dots: 1, places: 3}, t)),
        {t: '2026-12-02T09:00:00.000Z', e: 'open', via: 'super', windows: 7, dots: 1, places: 3});
});
