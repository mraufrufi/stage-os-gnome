import test from 'node:test';
import assert from 'node:assert/strict';
import {DENSITY_STEPS, quantize} from '../../extension/lib/textdensity.js';

// 13 Dec: ~375 distinct text sizes over 13 hours filled the shell's glyph cache and text went blank
test('canvas text uses a few fixed sizes, nearest by ratio, clamped to the zoom range', () => {
    assert.equal(DENSITY_STEPS.length, 13);
    assert.equal(quantize(1), 1);
    assert.equal(quantize(0.68), 0.63);
    assert.equal(quantize(0.72), 0.794);
    assert.equal(quantize(1.1), 1);
    assert.equal(quantize(3.9), 4);
    assert.equal(quantize(10), 4);
    assert.equal(quantize(0.01), 0.25);
    assert.equal(quantize(NaN), 1);
    // however the camera moves, only these sizes are ever drawn
    const seen = new Set();
    for (let d = 0.2; d < 5; d += 0.001) seen.add(quantize(d));
    assert.ok(seen.size <= 13, String(seen.size));
    // each step within 13% of what it stands for
    for (let d = 0.25; d <= 4; d += 0.01) assert.ok(Math.abs(quantize(d) / d - 1) < 0.13, String(d));
});
