import {test} from 'node:test';
import assert from 'node:assert/strict';
import {URGENCY, enqueue, placeBanner, staysOpen, wantsBanner, whenLabel, QUEUE_MAX} from '../../extension/lib/banner.js';

test('banner: GNOME\'s rules, plus Mantiq\'s needs-you in Focus', () => {
    const n = {acknowledged: false, urgency: URGENCY.NORMAL, showBanners: true};
    assert.equal(wantsBanner(n), true);
    assert.equal(wantsBanner({...n, acknowledged: true}), false);
    assert.equal(wantsBanner({...n, urgency: URGENCY.LOW}), false);
    assert.equal(wantsBanner({...n, showBanners: false}), false, 'Do Not Disturb');
    assert.equal(wantsBanner({...n, showBanners: false, urgency: URGENCY.CRITICAL}), true);
    assert.equal(wantsBanner({...n, showBanners: false, needs: true}), true);
    assert.equal(wantsBanner({...n, locked: true, needs: true}), false);
    assert.equal(wantsBanner({...n, fullscreen: true}), false);
    assert.equal(staysOpen({urgency: URGENCY.CRITICAL}) && staysOpen({urgency: 1, needs: true}) && !staysOpen({urgency: 2}), true);
});

test('banner: the line waits most urgent first, then oldest, and keeps a few', () => {
    const a = {urgency: 1}, b = {urgency: 3}, c = {urgency: 1}, d = {urgency: 2};
    let q = [];
    for (const x of [a, b, c, d]) q = enqueue(q, x);
    assert.deepEqual(q, [b, d, a, c]);
    assert.equal(enqueue(q, a), q);
    for (let i = 0; i < 9; i++) q = enqueue(q, {urgency: 1});
    assert.equal(q.length, QUEUE_MAX);
    assert.equal(q[0], b);
});

test('banner: centred above a bottom bar, its point on the bell, kept on the monitor', () => {
    const monitor = {x: 0, y: 0, w: 1920, h: 1080};
    const bar = {x: 490, y: 1022, w: 940, h: 52}, bell = {x: 1063, y: 1030, w: 32, h: 36};
    const p = placeBanner({bar, bell, monitor, w: 440, h: 170});
    assert.deepEqual(p, {x: 740, y: 1022 - 14 - 170, above: true, point: 1079 - 740});
    const top = placeBanner({bar: {x: 0, y: 0, w: 1920, h: 40}, bell: null, monitor, w: 440, h: 170});
    assert.equal(top.above, false); assert.equal(top.y, 54); assert.equal(top.point, null);
    const edge = placeBanner({bar: {x: 1700, y: 1022, w: 200, h: 52}, bell: {x: 1880, w: 20}, monitor, w: 440, h: 100});
    assert.equal(edge.x, 1920 - 12 - 440); assert.equal(edge.point, 440 - 22);
});

test('banner: when it came, short', () => {
    const t = new Date(2026, 11, 18, 14, 5).getTime();
    assert.equal(whenLabel(t, t + 20000), 'now');
    assert.equal(whenLabel(t, t + 125000), '2 min');
    assert.equal(whenLabel(t, t + 2 * 3600000), '14:05');
});
