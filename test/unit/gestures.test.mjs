import test from 'node:test';
import assert from 'node:assert/strict';
import {SwipeReader, DIRECTIONS, ACTIONS, THRESHOLD} from '../../extension/lib/gestures.js';

const swipe = (...moves) => {
    const r = new SwipeReader();
    r.begin();
    for (const [dx, dy] of moves) r.update(dx, dy);
    return r.end();
};

test('three-finger swipes: the fingers\' way names the direction', () => {
    assert.equal(swipe([30, 2], [40, -3]), 'swipe-right');   // left to right
    assert.equal(swipe([-30, 2], [-40, 5]), 'swipe-left');
    assert.equal(swipe([3, -40], [-2, -30]), 'swipe-up');    // bottom to top
    assert.equal(swipe([3, 40], [-2, 30]), 'swipe-down');
});

test('a short or cancelled swipe does nothing; nothing before begin counts', () => {
    assert.equal(swipe([10, 5]), null);
    const r = new SwipeReader();
    r.update(200, 0);
    assert.equal(r.end(), null);
    r.begin(); r.update(200, 0);
    assert.equal(r.end(true), null);
    assert.ok(THRESHOLD >= 30);
});

test('four directions, each with the same choices; the defaults are the owner\'s', () => {
    assert.deepEqual(DIRECTIONS.map(d => d.key), ['swipe-right', 'swipe-left', 'swipe-up', 'swipe-down']);
    assert.ok(['previous-app', 'next-app', 'stage', 'back', 'nothing'].every(a => ACTIONS.some(([v]) => v === a)));
});
