import test from 'node:test';
import assert from 'node:assert/strict';
import {PLACES, ADDONS, placesOff, addonOn, toggled} from '../../extension/lib/settings.js';
import {GROUNDS, groundOf, groundSlide, patternOffset, wallpaperPath, SPEC} from '../../extension/lib/grounds.js';

test('places: Needs you, Running apps and Applications cannot be switched off', () => {
    assert.deepEqual(PLACES.filter(p => p.locked).map(p => p.id), ['needs', 'running-apps', 'apps']);
    assert.deepEqual([...placesOff(['today', 'needs', 'apps', 'memory', 'nonsense'])], ['today', 'memory']);
    assert.equal(placesOff(undefined).size, 0);
});

test('add-ons: four ready today, the rest later; on unless listed', () => {
    assert.deepEqual(ADDONS.filter(a => a.ready).map(a => a.id), ['media', 'notifications', 'clipboard', 'magnetic']);
    assert.equal(addonOn([], 'media'), true);
    assert.equal(addonOn(['media'], 'media'), false);
    assert.deepEqual(toggled(['a'], 'b', true), ['a', 'b']);
    assert.deepEqual(toggled(['a', 'b'], 'a', false), ['b']);
    assert.deepEqual(toggled(['a'], 'a', true), ['a']);
});

test('grounds: eight patterns and ten natural ones, unknown ones fall back to the stars', () => {
    assert.equal(GROUNDS.length, 18);
    assert.equal(groundOf('dots'), 'dots');
    assert.equal(groundOf('lava'), 'stars');
    assert.equal(groundOf(undefined), 'stars');
    // the marks are grey on either ground: no hue
    for (const light of [false, true]) {
        const c = SPEC.dots(light).color;
        assert.equal(c[0], c[1]); assert.equal(c[1], c[2]);
    }
});

test('grounds: patterns drift with the camera within one period, still without one', () => {
    assert.deepEqual(patternOffset(null, 24, 0.25), {x: 0, y: 0});
    const o = patternOffset({x: 1000, y: -500, k: 2}, 24, 0.25);
    assert.ok(o.x >= 0 && o.x < 24 && o.y >= 0 && o.y < 24);
    assert.notDeepEqual(o, patternOffset({x: 1010, y: -500, k: 2}, 24, 0.25));
});

test('grounds: dots, paper and contours slide on the GPU, covering the screen where they were drawn before', () => {
    const [w, h] = [1920, 1080];
    for (const ground of ['stars', 'plain', 'dusk', 'horizon', 'wallpaper']) assert.equal(groundSlide(ground, null, w, h), null);
    const cams = [null, {x: 0, y: 0, k: 1}, {x: 1234.5, y: -987, k: 2.3}, {x: -40000, y: 52000, k: 0.4}];
    for (const cam of cams) {
        for (const ground of ['dots', 'paper', 'contours']) {
            const sl = groundSlide(ground, cam, w, h);
            // the bigger canvas, moved, still covers the whole screen
            assert.ok(sl.tx <= 0 && sl.ty <= 0, `${ground} moves left/up only`);
            assert.ok(sl.tx + w + sl.pad[0] >= w && sl.ty + h + sl.pad[1] >= h, `${ground} covers the screen`);
        }
        // the marks land where the redrawn ground put them (within a pixel's rounding)
        const d = SPEC.dots(false), od = patternOffset(cam, d.step, d.f), sd = groundSlide('dots', cam, w, h);
        const rd = ((sd.tx - od.x) % d.step + d.step) % d.step;
        assert.ok(rd <= 0.5 || d.step - rd <= 0.5);
        const p = SPEC.paper(false), big = p.step * p.major, op = patternOffset(cam, big, p.f), sp = groundSlide('paper', cam, w, h);
        const r = ((sp.tx - op.x) % big + big) % big;
        assert.ok(r <= 0.5 || big - r <= 0.5);
        const c = SPEC.contours(false), oc = patternOffset(cam, w * 4, c.f), sc = groundSlide('contours', cam, w, h);
        assert.ok(Math.abs(sc.tx - -oc.x * 0.02) <= 0.5 && Math.abs(sc.ty - -oc.y * 0.02) <= 0.5);
    }
});

test('the wallpaper: a picture file only', () => {
    assert.equal(wallpaperPath('file:///usr/share/backgrounds/a%20b.jpg'), '/usr/share/backgrounds/a b.jpg');
    assert.equal(wallpaperPath('file:///usr/share/backgrounds/slides.xml'), null);
    assert.equal(wallpaperPath(''), null);
});
