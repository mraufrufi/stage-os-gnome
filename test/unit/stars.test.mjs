import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';

import {GROUND, LAYERS, PER_LAYER, STAR_RGB, placeStars, starField} from '../../extension/lib/stars.js';

test('the Stage\'s sky: three layers of 70, the same every time, sizes and strengths as the Stage draws them', () => {
    const a = starField(), b = starField();
    assert.equal(a.length, 3 * PER_LAYER);
    assert.deepEqual(a, b, 'not the same sky twice');
    for (const s of a) {
        const L = LAYERS[s.l];
        assert.ok(s.x >= 0 && s.x < 1 && s.y >= 0 && s.y < 1);
        assert.ok(s.r >= L.r * 0.6 - 1e-9 && s.r <= L.r * 1.4 + 1e-9, `${s.r}`);
    }
    const p = placeStars(a, 1920, 1080);
    assert.ok(p.every(s => s.x >= -100 && s.x < 1920 + 100 && s.y >= -100 && s.y < 1080 + 100));
    assert.deepEqual([...new Set(p.map(s => s.a))].sort(), [0.12, 0.2, 0.3]);
    assert.deepEqual([...new Set(placeStars(a, 100, 100, {light: true}).map(s => s.a))].sort(), [0.08, 0.12, 0.18]);
});

test('the sky drifts with the camera, the far layer least; still without a camera', () => {
    const a = starField();
    const home = placeStars(a, 1600, 900, {cam: {x: 0, y: 0, k: 1, homeK: 1}});
    const moved = placeStars(a, 1600, 900, {cam: {x: 100, y: 0, k: 1, homeK: 1}});
    const shift = l => {
        const i = a.findIndex(s => s.l === l);
        return Math.abs(moved[i].x - home[i].x);
    };
    assert.ok(shift(0) > 0 && shift(0) < shift(1) && shift(1) < shift(2), `${shift(0)} ${shift(1)} ${shift(2)}`);
    assert.deepEqual(placeStars(a, 1600, 900), placeStars(a, 1600, 900, {cam: null}));
    // closer in, stars grow (at most 3x)
    const near = placeStars(a, 1600, 900, {cam: {x: 0, y: 0, k: 8, homeK: 1}});
    assert.ok(near[200].r > home[200].r && near[200].r <= a[200].r * 3);
});

const STAGE = join(homedir(), 'Invo-Services/Assistant/stage/public/index.html');
test('the same ground and stars as Mantiq\'s Stage (read from its page)', {skip: !existsSync(STAGE)}, () => {
    // the page with its own styles and scripts (since 3 Dec the Stage keeps them in css/ and js/ beside index.html)
    const dir = join(STAGE, '..');
    const parts = [STAGE, ...['css', 'js'].flatMap(d => (existsSync(join(dir, d)) ? readdirSync(join(dir, d))
        .filter(f => /\.(css|js)$/.test(f)).map(f => join(dir, d, f)) : []))];
    const html = parts.map(f => readFileSync(f, 'utf8')).join('\n');
    // the ground that applies: the last one set for :root (dark) and for :root[data-theme=light]
    const last = sel => [...html.matchAll(new RegExp(`${sel}\\{[^}]*?--ground:(#[0-9A-Fa-f]{6})`, 'g'))].map(m => m[1].toUpperCase()).pop();
    assert.equal(last(':root'), GROUND.dark);
    assert.equal(last(':root\\[data-theme=light\\]'), GROUND.light);
    assert.match(html, /rgba\(237,237,240,\$\{\[0\.12, 0\.2, 0\.3\]\[s\.l\]\}\)/);
    assert.match(html, /rgba\(20,20,27,\$\{\[0\.08, 0\.12, 0\.18\]\[s\.l\]\}\)/);
    assert.match(html, /f: \[0\.05, 0\.12, 0\.25\]\[l\], x: Math\.random\(\), y: Math\.random\(\), r: \[0\.6, 0\.9, 1\.2\]\[l\] \* \(0\.6 \+ Math\.random\(\) \* 0\.8\)/);
    assert.match(html, /for \(let i = 0; i < 70; i\+\+\)/);
    assert.deepEqual(STAR_RGB, {dark: [237, 237, 240], light: [20, 20, 27]});
    // and our stylesheet's ground is the same, flat
    const css = readFileSync(new URL('../../extension/stylesheet.css', import.meta.url), 'utf8');
    assert.match(css, /\.stage-ground \{ background-color: #0A0A0D; \}/);
    assert.match(css, /\.stage-light \.stage-ground \{ background-color: #f6f6f8; \}/);
    assert.ok(!/stage-ground[^}]*gradient/.test(css), 'the ground has a gradient');
});
