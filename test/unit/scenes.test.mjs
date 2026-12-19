import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

import {GROUNDS} from '../../extension/lib/grounds.js';
import {SCENE_IDS, W, H, cover, isScene, scene} from '../../extension/lib/scenes.js';

const NATURAL = ['aurora', 'ridges', 'northern', 'ocean', 'forest', 'dunes', 'lake', 'mist', 'sand', 'glacier'];

test('natural backgrounds: all ten in Settings and in the schema, each a scene', () => {
    assert.deepEqual(SCENE_IDS, NATURAL);
    const schema = readFileSync(new URL('../../extension/schemas/org.gnome.shell.extensions.stage-world.gschema.xml', import.meta.url), 'utf8');
    for (const id of NATURAL) {
        assert.ok(GROUNDS.some(g => g.id === id), `${id} not in Settings`);
        assert.ok(schema.includes(`<choice value="${id}"/>`), `${id} not in the schema`);
        assert.ok(isScene(id));
    }
    assert.ok(!isScene('stars') && !isScene('wallpaper'));
    assert.deepEqual(scene('nope', false), []);
});

test('natural backgrounds: a dark and a light version, the first shape covers everything, colours in range', () => {
    const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const first = f => Array.isArray(f) ? f : f.stops[0].slice(1);
    for (const id of NATURAL) {
        const dark = scene(id, false), light = scene(id, true);
        for (const shapes of [dark, light]) {
            assert.ok(shapes.length >= 3, `${id}: too few shapes`);
            assert.ok(shapes[0].rect, `${id}: the first shape is not the whole canvas`);
            for (const s of shapes) {
                const cols = Array.isArray(s.fill) ? [s.fill] : s.fill.stops.map(st => st.slice(1));
                for (const c of cols) assert.ok(c.length === 4 && c.every(v => v >= 0 && v <= 1), `${id}: colour ${c}`);
                for (const [x, y] of s.poly ?? []) assert.ok(Number.isFinite(x) && Number.isFinite(y));
            }
        }
        // the light version's sky is lighter than the dark one's
        assert.ok(lum(first(light[0].fill)) > lum(first(dark[0].fill)) + 0.4, `${id}: light not lighter`);
    }
});

test('a scene covers any screen and keeps its middle', () => {
    for (const [w, h] of [[1920, 1080], [1366, 768], [2560, 1600], [1080, 1920], [120, 68]]) {
        const c = cover(w, h);
        assert.ok(W * c.k >= w - 0.01 && H * c.k >= h - 0.01, `${w}x${h} not covered`);
        assert.ok(Math.abs(c.x + W * c.k / 2 - w / 2) < 0.01 && Math.abs(c.y + H * c.k / 2 - h / 2) < 0.01);
    }
});

test('transparent panels: generated for dark, light and every accent; the bar keeps !important', () => {
    const css = readFileSync(new URL('../../extension/stylesheet.css', import.meta.url), 'utf8');
    const block = css.slice(css.indexOf('/* ===== transparent: generated'), css.indexOf('/* ===== transparent: end'));
    assert.ok(block.length > 1000, 'the transparent block is missing');
    assert.ok(css.trimEnd().endsWith('/* ===== transparent: end of the generated rules ===== */'), 'not at the very end');
    for (const root of ['.stage-clear .stage-card', '.stage-clear.stage-light .stage-card', '.stage-clear.stage-accent-blue .stage-card.amber',
        '.stage-clear.stage-light.stage-accent-teal .stage-card.amber', '.stage-clear .popup-menu-content.stage-now'])
        assert.ok(block.includes(root), `missing ${root}`);
    assert.match(block, /\.stage-clear #panel\.stage-bar\.stage-e\.stage-one[^{]*\{ background-color: rgba\(22, 22, 27, 0\.62\) !important; \}/);
    assert.match(block, /\.stage-clear \.popup-menu-content\.stage-now[^{]*\{ background-color: rgba\(22, 22, 27, 0\.80\); \}/);
});

import {depths, drift, layers} from '../../extension/lib/scenes.js';

test('drift: the sky still, the land in front moving more the nearer it is, never past its margin', () => {
    for (const id of NATURAL) {
        const ls = layers(id, false);
        assert.equal(ls[0].d, 0, `${id}: the sky moves`);
        assert.ok(ls.length >= 2 && ls.some(l => l.d > 0), `${id}: nothing drifts`);
        assert.equal(ls.reduce((n, l) => n + l.shapes.length, 0), scene(id, false).length, `${id}: shapes lost`);
        for (const d of depths(scene(id, true))) assert.ok(d >= 0 && d <= 1);
    }
    const ridges = layers('ridges', false).map(l => l.d);
    assert.deepEqual([...ridges].sort((a, b) => a - b), ridges, 'ridges: not back to front');
    const cam = {x: 5000, y: -3000, k: 0.6, homeX: 0, homeY: 0, homeK: 0.6}, room = 115;
    const far = drift(cam, 0.25, room), near = drift(cam, 1, room);
    assert.ok(Math.abs(near.x) > Math.abs(far.x) && Math.abs(far.x) > 0, JSON.stringify({far, near}));
    assert.ok(near.x < 0 && near.y > 0, 'moves against the camera');
    for (const x of [1e6, -1e6]) {
        const m = drift({...cam, x, y: x}, 1, room);
        assert.ok(Math.abs(m.x) <= room * 0.6 + 0.01 && Math.abs(m.y) <= room * 0.6 + 0.01, `past the margin: ${JSON.stringify(m)}`);
    }
    assert.deepEqual(drift(null, 1, room), {x: 0, y: 0, scale: 1});
    assert.deepEqual(drift({...cam, x: 0, y: 0}, 1, room), {x: 0, y: 0, scale: 1});
    // zooming: a little, and never so small an edge shows
    assert.ok(drift({...cam, x: 0, y: 0, k: 6}, 1, room).scale <= 1.1);
    assert.ok(drift({...cam, x: 0, y: 0, k: 0.01}, 1, room).scale >= 0.97);
});
