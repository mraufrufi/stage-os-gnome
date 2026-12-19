import test from 'node:test';
import assert from 'node:assert/strict';

import {DEFAULT_USUAL, expected, firstUsual, notUsual, parseUsual} from '../../extension/lib/usual.js';

const USUAL = {wifi: true, airplane: false, bluetooth: true, muted: false, micMuted: false, power: 'balanced',
    nightLight: false, dark: true};

test('not usual: only the switches that differ from what is usual, with words for Now', () => {
    assert.deepEqual(notUsual({...USUAL}, USUAL), []);
    const r = notUsual({...USUAL, wifi: false, muted: true}, USUAL);
    assert.deepEqual(r.map(x => [x.k, x.line, x.byMode]), [
        ['wifi', 'Wi-Fi off · usually on', false],
        ['muted', 'Sound muted · usually on', false],
    ]);
});

test('not usual: what the mode on sets is expected; a mode switch turned back is the mode\'s row', () => {
    const sleep = {dark: true, nightLight: true, volume: 25};
    assert.deepEqual(notUsual({...USUAL, nightLight: true}, USUAL, sleep, {modeLabel: 'Sleep'}), []);
    const r = notUsual({...USUAL, nightLight: false}, USUAL, sleep, {modeLabel: 'Sleep'});
    assert.deepEqual(r.map(x => [x.k, x.line, x.byMode]), [['nightLight', 'Night Light off · Sleep has it on', true]]);
    assert.equal(expected(USUAL, sleep).nightLight, true);
    assert.equal(expected({}, {}).power, DEFAULT_USUAL.power);
});

test('not usual: Night Light on its schedule and switches this computer lacks are left out; the first usual is now', () => {
    assert.deepEqual(notUsual({...USUAL, nightLight: true}, USUAL, {}, {nightAuto: true}), []);
    assert.deepEqual(notUsual({...USUAL, wifi: null, bluetooth: undefined}, USUAL), []);
    assert.deepEqual(firstUsual({wifi: null, dark: false, power: 'performance'}), {dark: false, power: 'performance'});
    assert.equal(notUsual({...USUAL, power: 'power-saver'}, USUAL)[0].line, 'Power mode Power Saver · usually Balanced');
    assert.deepEqual(parseUsual('x'), {});
    assert.deepEqual(parseUsual('{"wifi":false}'), {wifi: false});
});
