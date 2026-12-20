// Other extensions' icons on the bar (19 Dec 2026): names and pinning
import test from 'node:test';
import assert from 'node:assert/strict';
import {GNOME_ROLES, PIN_MAX, prettyRole, togglePin, pinKey} from '../../extension/lib/indicators.js';

test('GNOME\'s own panel items are never another extension\'s', () => {
    for (const r of ['activities', 'quickSettings', 'dateMenu', 'a11y', 'keyboard', 'dwellClick', 'screenRecording', 'screenSharing'])
        assert.ok(GNOME_ROLES.has(r), r);
    assert.ok(!GNOME_ROLES.has('vpn-indicator@example.org'));
});

test('a readable name from a role', () => {
    assert.equal(prettyRole('vpn-indicator@example.org'), 'Vpn indicator');
    assert.equal(prettyRole('clipboardIndicator'), 'Clipboard indicator');
    assert.equal(prettyRole('weather_extension'), 'Weather extension');
    assert.equal(prettyRole(''), 'Extension');
    assert.equal(prettyRole(undefined), 'Extension');
});

test('pinning: in order, no repeats, never more than three', () => {
    assert.deepEqual(togglePin([], 'a', true), ['a']);
    assert.deepEqual(togglePin(['a'], 'a', true), ['a']);
    assert.deepEqual(togglePin(['a', 'b', 'c'], 'd', true), ['a', 'b', 'c']);
    assert.equal(PIN_MAX, 3);
    assert.deepEqual(togglePin(['a', 'b', 'c'], 'b', false), ['a', 'c']);
    assert.deepEqual(togglePin(null, 'x', false), []);
});

test('pins are kept by a key that lasts past a log-in: an app indicator by its app id, else without the D-Bus number', () => {
    assert.equal(pinKey('appindicator-:1.43@/org/ayatana/NotificationItem/livepatch'), 'appindicator-/org/ayatana/NotificationItem/livepatch');
    assert.equal(pinKey('appindicator-:1.43@/org/ayatana/NotificationItem/livepatch', 'livepatch'), 'app:livepatch');
    assert.equal(pinKey('clipboardIndicator'), 'clipboardIndicator');
});

test('a full pin list makes room by dropping pins of icons not here now', () => {
    const old = ['a', 'b', 'c'];
    assert.deepEqual(togglePin(old, 'd', true, 3, new Set(['b', 'd'])), ['b', 'd']);
    assert.deepEqual(togglePin(old, 'd', true, 3, new Set(['a', 'b', 'c', 'd'])), old);
    assert.deepEqual(togglePin(old, 'd', true, 3), old);
});
