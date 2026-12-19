import {test} from 'node:test';
import assert from 'node:assert/strict';
import {layoutWorld, previewSize, regionAt, shelf, SIZES} from '../../extension/lib/layout.js';
import {intersects} from '../../extension/lib/camera.js';

const win = (id, w = 1200, h = 800) => ({id, w, h});

test('previews keep the window shape and never grow', () => {
    const p = previewSize(1920, 1080);
    assert.ok(Math.abs(p.w / p.h - 1920 / 1080) < 1e-9);
    assert.ok(p.w <= SIZES.previewW + 1e-9 && p.h <= SIZES.previewH + 1e-9);
    const small = previewSize(200, 100);
    assert.equal(small.s, 1);
    const tall = previewSize(400, 2000);
    assert.ok(Math.abs(tall.h - SIZES.previewH) < 1e-9);
});

test('shelf wraps rows at the width', () => {
    const r = shelf([{w: 100, h: 50}, {w: 100, h: 60}, {w: 100, h: 40}], 230, 10);
    assert.deepEqual(r.pos, [{x: 0, y: 0}, {x: 110, y: 0}, {x: 0, y: 70}]);
    assert.equal(r.w, 210);
    assert.equal(r.h, 110);
});

test('every tile is placed inside its region, and nothing overlaps', () => {
    const regions = [
        {id: 'a', title: 'A', tiles: [win('1'), win('2', 800, 1400), win('3', 1920, 1080), win('4')]},
        {id: 'b', title: 'B', tiles: [win('5'), win('6', 600, 400)], dots: [{id: 'd1'}, {id: 'd2'}]},
        {id: 'c', title: 'C', tiles: [], dots: [{id: 'd3'}]},
    ];
    const L = layoutWorld(regions);
    const ids = ['1', '2', '3', '4', '5', '6'];
    for (const id of ids) {
        const t = L.tiles[id], r = L.regions[t.region];
        assert.ok(t.x >= r.x && t.y >= r.y && t.x + t.w <= r.x + r.w + 1e-6 && t.y + t.h <= r.y + r.h + 1e-6, id);
        assert.ok(t.preview.x > t.x && t.preview.y > t.y, `${id} picture inside the tile`);
    }
    for (let i = 0; i < ids.length; i++)
        for (let j = i + 1; j < ids.length; j++)
            assert.ok(!intersects(L.tiles[ids[i]], L.tiles[ids[j]]), `${ids[i]} overlaps ${ids[j]}`);
    const rs = Object.values(L.regions);
    for (let i = 0; i < rs.length; i++)
        for (let j = i + 1; j < rs.length; j++)
            assert.ok(!intersects(rs[i], rs[j]), 'regions overlap');
    for (const d of ['d1', 'd2', 'd3']) {
        const p = L.dots[d], r = L.regions[p.region];
        assert.ok(p.x >= r.x && p.y >= r.y && p.x + p.d <= r.x + r.w && p.y + p.d <= r.y + r.h, d);
    }
    assert.equal(regionAt(L, L.tiles['5'].x + 1, L.tiles['5'].y + 1), 'b');
    assert.equal(regionAt(L, -1e6, -1e6), null);
});

test('the world is wider than tall with many windows', () => {
    const tiles = Array.from({length: 30}, (_, i) => win(String(i)));
    const L = layoutWorld([{id: 'all', title: 'All', tiles}], {aspect: 16 / 9});
    assert.ok(L.bounds.w > L.bounds.h, `${L.bounds.w} x ${L.bounds.h}`);
});

test('Stage cards keep their own size beside window tiles, inside their place, without overlap', () => {
    const card = id => ({id, w: 560, h: 300, card: true});
    const L = layoutWorld([{id: 'needs', title: 'Needs you', tiles: [card('c1'), win('1'), card('c2')]}]);
    for (const id of ['c1', 'c2']) {
        const t = L.tiles[id], r = L.regions.needs;
        assert.equal(t.card, true);
        assert.deepEqual([t.w, t.h, t.s], [560, 300, 1]);
        assert.deepEqual(t.preview, {x: t.x, y: t.y, w: 560, h: 300});
        assert.ok(t.x >= r.x && t.y >= r.y && t.x + t.w <= r.x + r.w && t.y + t.h <= r.y + r.h, id);
    }
    assert.equal(L.tiles['1'].card, false);
    for (const [a, b] of [['c1', '1'], ['1', 'c2'], ['c1', 'c2']])
        assert.ok(!intersects(L.tiles[a], L.tiles[b]), `${a} overlaps ${b}`);
});

test('an empty world still has bounds', () => {
    const L = layoutWorld([]);
    assert.ok(L.bounds.w > 0 && L.bounds.h > 0);
});

test('many dots in a place without tiles: a block shaped like the screen, rows evened out (the owner, 18 Dec)', () => {
    const rows = n => {
        const L = layoutWorld([{id: 'needs', title: 'Needs you', tiles: [], dots: Array.from({length: n}, (_, i) => ({id: `d${i}`}))}]);
        const ys = [...new Set(Object.values(L.dots).map(d => d.y))];
        return {rows: ys.length, perRow: Math.max(...ys.map(y => Object.values(L.dots).filter(d => d.y === y).length))};
    };
    assert.deepEqual(rows(15), {rows: 3, perRow: 5});
    assert.deepEqual(rows(6), {rows: 2, perRow: 3});
    assert.deepEqual(rows(2), {rows: 1, perRow: 2});
    const r = rows(30);
    assert.ok(r.perRow > r.rows, JSON.stringify(r));
});
