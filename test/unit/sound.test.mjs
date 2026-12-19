import test from 'node:test';
import assert from 'node:assert/strict';

import {appStreams, toVolume} from '../../extension/lib/sound.js';

const MAX = 65536;

test('per-app volume: apps playing sound by name; event sounds, the shell and the sound settings left out', () => {
    const got = appStreams([
        {id: 3, appId: 'firefox', name: 'Firefox', description: 'AudioStream', icon: 'firefox', volume: MAX / 2},
        {id: 1, appId: 'org.gnome.Shell', name: 'GNOME Shell', volume: MAX},
        {id: 4, appId: '', name: 'Event sounds', volume: MAX, event: true},
        {id: 2, appId: 'spotify', name: 'Spotify', description: 'Spotify', volume: MAX * 2, muted: true},
        {id: 5, appId: 'org.gnome.VolumeControl', name: 'Settings test', volume: MAX},
        {id: 6, appId: 'x', name: '', description: '', volume: 0},
    ], MAX);
    assert.deepEqual(got, [
        {id: 6, name: 'An app', sub: '', icon: 'audio-x-generic-symbolic', level: 0, muted: false},
        {id: 3, name: 'Firefox', sub: 'AudioStream', icon: 'firefox', level: 0.5, muted: false},
        {id: 2, name: 'Spotify', sub: '', icon: 'audio-x-generic-symbolic', level: 1, muted: true},
    ]);
    assert.deepEqual(appStreams(null, MAX), []);
    assert.equal(appStreams([{id: 1, name: 'A', volume: 5}], 0)[0].level, 0);
});

test('per-app volume: a slider\'s place is the mixer\'s volume, 0 to 100 %', () => {
    assert.equal(toVolume(0.5, MAX), MAX / 2);
    assert.equal(toVolume(2, MAX), MAX);
    assert.equal(toVolume(-1, MAX), 0);
});
