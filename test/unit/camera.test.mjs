import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../extension/lib/camera.js';

const vp = {x: 24, y: 56, w: 1872, h: 1000};
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const nearCam = (a, b, eps = 1e-6) => { near(a.x, b.x, eps); near(a.y, b.y, eps); near(a.k, b.k, eps); };

test('toScreen and toWorld are inverses', () => {
    const cam = {x: 300, y: -40, k: 0.37};
    const s = C.toScreen(cam, vp, 1234, 567);
    const w = C.toWorld(cam, vp, s.x, s.y);
    near(w.x, 1234); near(w.y, 567);
});

test('the camera point sits at the centre of the free area', () => {
    const cam = {x: 10, y: 20, k: 2};
    const s = C.toScreen(cam, vp, 10, 20);
    near(s.x, vp.x + vp.w / 2); near(s.y, vp.y + vp.h / 2);
});

test('layerTransform agrees with toScreen', () => {
    const cam = {x: 700, y: 300, k: 0.6};
    const t = C.layerTransform(cam, vp);
    const s = C.toScreen(cam, vp, 50, 80);
    near(50 * t.scale + t.tx, s.x); near(80 * t.scale + t.ty, s.y);
});

test('zoomAbout keeps the world point under the pointer still', () => {
    const cam = {x: 500, y: 400, k: 0.5};
    const before = C.toWorld(cam, vp, 333, 777);
    const z = C.zoomAbout(cam, vp, 1.7, 333, 777);
    const after = C.toWorld(z, vp, 333, 777);
    near(before.x, after.x); near(before.y, after.y); near(z.k, 1.7);
});

test('pan moves the world with the pointer', () => {
    const cam = {x: 0, y: 0, k: 0.5};
    const p = C.toScreen(cam, vp, 100, 100);
    const moved = C.pan(cam, 40, -20);
    const q = C.toScreen(moved, vp, 100, 100);
    near(q.x - p.x, 40); near(q.y - p.y, -20);
});

test('frameBox fits the box and respects kmax', () => {
    const b = {x: 0, y: 0, w: 4000, h: 1000};
    const cam = C.frameBox(b, vp, 1);
    near(cam.k, vp.w / 4000); near(cam.x, 2000); near(cam.y, 500);
    assert.equal(C.frameBox({x: 0, y: 0, w: 10, h: 10}, vp, 1, 1).k, 1);
});

test('cameraOnto puts a tile picture exactly on its window', () => {
    const r = {x: 900, y: 1200, w: 300, h: 200};   // the picture in the world
    const f = {x: 200, y: 150, w: 1200, h: 800};    // the real window on the monitor
    const cam = C.cameraOnto(r, f, vp);
    const tl = C.toScreen(cam, vp, r.x, r.y);
    const br = C.toScreen(cam, vp, r.x + r.w, r.y + r.h);
    near(tl.x, f.x); near(tl.y, f.y); near(br.x, f.x + f.w); near(br.y, f.y + f.h);
});

test('flightPath starts and ends where asked', () => {
    const a = {x: 0, y: 0, k: 0.3}, b = {x: 5000, y: 2000, k: 2.5};
    const path = C.flightPath(a, b, vp);
    nearCam(path(0), a, 1e-6);
    nearCam(path(1), b, 1e-9);
    // it zooms out on the way for a far move (van Wijk): k in the middle is below both ends' geometric mean
    const mid = path(0.5);
    assert.ok(mid.k < Math.sqrt(a.k * b.k), `mid k ${mid.k}`);
    for (let t = 0; t <= 1; t += 0.05) {
        const c = path(t);
        assert.ok(Number.isFinite(c.x) && Number.isFinite(c.y) && c.k > 0, `t=${t}`);
    }
});

test('flightPath with no travel zooms geometrically', () => {
    const a = {x: 10, y: 10, k: 0.5}, b = {x: 10, y: 10, k: 2};
    const mid = C.flightPath(a, b, vp)(0.5);
    near(mid.k, 1); near(mid.x, 10);
});

test('anchoredPath keeps its anchor', () => {
    const a = {x: 100, y: 100, k: 0.5};
    const path = C.anchoredPath(a, 2, vp, 400, 300);
    const w0 = C.toWorld(a, vp, 400, 300);
    for (const t of [0, 0.3, 0.7, 1]) {
        const w = C.toWorld(path(t), vp, 400, 300);
        near(w.x, w0.x, 1e-6); near(w.y, w0.y, 1e-6);
    }
    near(path(1).k, 2);
});

test('eases run from 0 to 1', () => {
    for (const e of [C.easeInOutCubic, C.easeOutCubic]) {
        near(e(0), 0); near(e(1), 1);
        assert.ok(e(0.5) > 0 && e(0.5) < 1);
    }
});

test('union, inflate, intersects, visibleBox', () => {
    assert.deepEqual(C.union(null, {x: 1, y: 2, w: 3, h: 4}), {x: 1, y: 2, w: 3, h: 4});
    assert.deepEqual(C.union({x: 0, y: 0, w: 10, h: 10}, {x: 5, y: -5, w: 10, h: 10}), {x: 0, y: -5, w: 15, h: 15});
    assert.deepEqual(C.inflate({x: 0, y: 0, w: 10, h: 10}, 5), {x: -5, y: -5, w: 20, h: 20});
    assert.ok(C.intersects({x: 0, y: 0, w: 10, h: 10}, {x: 9, y: 9, w: 5, h: 5}));
    assert.ok(!C.intersects({x: 0, y: 0, w: 10, h: 10}, {x: 10, y: 0, w: 5, h: 5}));
    const v = C.visibleBox({x: 0, y: 0, k: 2}, vp);
    near(v.w, vp.w / 2); near(v.x, -vp.w / 4);
});

test('switching apps: a slide keeps its zoom; a hop rises only to see both, then lands', async () => {
    const {slidePath, hopPath} = await import('../../extension/lib/camera.js');
    const a = {x: 0, y: 0, k: 1}, b = {x: 1200, y: 0, k: 1};
    const s = slidePath(a, b);
    assert.deepEqual([s(0), s(0.5), s(1)].map(c => [Math.round(c.x), c.k]), [[0, 1], [600, 1], [1200, 1]]);
    const h = hopPath(a, b, 0.4);
    assert.ok(Math.abs(h(0).k - 1) < 1e-9 && Math.abs(h(0.5).k - 0.4) < 1e-9 && h(1).k === 1);
    assert.ok(h(0.25).k < 1 && h(0.25).k > 0.4);
    // no rise when both already fit
    assert.equal(hopPath(a, b, 2)(0.5).k, 1);
});
