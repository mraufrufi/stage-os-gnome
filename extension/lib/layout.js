// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Where regions, tiles and dots sit in the world. Pure: no GNOME imports, tested in test/unit.
//
// World units are screen pixels at zoom 1. A tile shows its window at scale s (about a third of its size), so
// the whole world fits on the screen at home and a click flies in by about 3x.

export const SIZES = {
    previewH: 330,      // a tile's window picture height (tall windows)
    previewW: 560,      // and widest width
    pad: 10,            // glass around the picture
    labelH: 60,         // app icon and title under the picture
    gap: 44,            // between tiles
    regionPad: 56,      // inside a region
    regionLabelH: 84,   // the region's name at its top
    regionGap: 140,     // between regions
    dot: 64,            // a dot's diameter
    dotGap: 150,        // dot to dot, room for the name under it
    dotRowH: 150,       // the strip of dots at a region's bottom edge
};

// The picture's scale and size for a window of w x h pixels.
export function previewSize(w, h, S = SIZES) {
    w = Math.max(w, 1); h = Math.max(h, 1);
    const s = Math.min(S.previewH / h, S.previewW / w, 1);
    return {s, w: w * s, h: h * s};
}

export function tileSize(w, h, S = SIZES) {
    const p = previewSize(w, h, S);
    return {...p, tw: p.w + 2 * S.pad, th: p.h + 2 * S.pad + S.labelH};
}

// Shelf packing: items {w, h} in order, rows no wider than maxW. Returns positions relative to (0, 0) and the
// size used.
export function shelf(items, maxW, gap) {
    const pos = [];
    let x = 0, y = 0, rowH = 0, usedW = 0;
    for (const it of items) {
        if (x > 0 && x + it.w > maxW) {
            y += rowH + gap; x = 0; rowH = 0;
        }
        pos.push({x, y});
        x += it.w + gap;
        rowH = Math.max(rowH, it.h);
        usedW = Math.max(usedW, x - gap);
    }
    return {pos, w: usedW, h: items.length ? y + rowH : 0};
}

// A row width that makes a block of these items roughly `aspect` wide for its height.
function rowWidth(items, gap, aspect) {
    if (!items.length) return 0;
    let area = 0, widest = 0;
    for (const it of items) {
        area += (it.w + gap) * (it.h + gap);
        widest = Math.max(widest, it.w);
    }
    return Math.max(widest, Math.sqrt(area * aspect));
}

// regions: [{id, title, tiles: [{id, w, h, card}], dots: [{id}]}] (w, h: the window's frame size in pixels, or for a
// card (card: true) its own size in world units)
// Returns {regions: {id: box}, tiles: {id: {x, y, w, h, s, preview: box}}, dots: {id: {x, y, d}}, bounds}.
export function layoutWorld(regions, {aspect = 16 / 9, sizes = SIZES} = {}) {
    const out = {regions: {}, tiles: {}, dots: {}, bounds: null};
    const blocks = [];
    for (const r of regions) {
        const compact = r.id.startsWith('app:') || r.id.startsWith('tile:');
        const S = compact ? {...sizes, regionPad: 12, regionLabelH: 0} : sizes;
        // a card (a Stage card) has its own size in world units; a window's tile follows the window
        const tiles = r.tiles.map(t => t.card
            ? {id: t.id, s: 1, w: t.w, h: t.h, tw: t.w, th: t.h, card: true}
            : {id: t.id, ...tileSize(t.w, t.h, S)});
        const items = tiles.map(t => ({w: t.tw, h: t.th}));
        const maxW = Math.max(rowWidth(items, S.gap, aspect * 1.15), 3 * S.dotGap);
        const packed = shelf(items, maxW, S.gap);
        const dots = r.dots || [];
        // dots fill the width the tiles give, and when they are many, a block shaped like the screen (wide and tall
        // together, 18 Dec), its rows evened out so no dot sits alone on the last one
        const byTiles = Math.max(1, Math.floor(Math.max(packed.w, S.dotGap) / S.dotGap));
        let dotsPerRow = byTiles;
        if (dots.length > byTiles) {
            const fit = Math.min(dots.length, Math.ceil(Math.sqrt(dots.length * aspect * S.dotRowH / S.dotGap)));
            if (fit > byTiles) dotsPerRow = Math.max(byTiles, Math.ceil(dots.length / Math.ceil(dots.length / fit)));
        }
        const dotRows = Math.ceil(dots.length / dotsPerRow);
        const innerW = Math.max(packed.w, Math.min(dots.length, dotsPerRow) * S.dotGap, compact ? 0 : 2 * S.dotGap);
        const tilesH = packed.h;
        const dotsH = dotRows * S.dotRowH;
        const w = innerW + 2 * S.regionPad;
        const h = S.regionLabelH + tilesH + (tilesH && dotsH ? S.gap : 0) + dotsH + 2 * S.regionPad;
        blocks.push({r, tiles, packed, dots, dotsPerRow, w,
            h: compact ? h : Math.max(h, S.regionLabelH + 2 * S.regionPad + S.dotRowH), tilesH, sizes: S});
    }
    // regions themselves are packed the same way, wider than tall like the screen
    const placed = shelf(blocks, rowWidth(blocks, sizes.regionGap, aspect), sizes.regionGap);
    blocks.forEach((b, i) => {
        const S = b.sizes;
        const rx = placed.pos[i].x, ry = placed.pos[i].y;
        const box = {x: rx, y: ry, w: b.w, h: b.h};
        out.regions[b.r.id] = box;
        out.bounds = unionBox(out.bounds, box);
        const ix = rx + S.regionPad, iy = ry + S.regionPad + S.regionLabelH;
        b.tiles.forEach((t, j) => {
            const x = ix + b.packed.pos[j].x, y = iy + b.packed.pos[j].y;
            out.tiles[t.id] = {
                x, y, w: t.tw, h: t.th, s: t.s,
                preview: t.card ? {x, y, w: t.w, h: t.h} : {x: x + S.pad, y: y + S.pad, w: t.w, h: t.h},
                region: b.r.id, card: !!t.card,
            };
        });
        const dy0 = iy + b.tilesH + (b.tilesH ? S.gap : 0);
        b.dots.forEach((d, j) => {
            const col = j % b.dotsPerRow, row = Math.floor(j / b.dotsPerRow);
            out.dots[d.id] = {
                x: ix + col * S.dotGap + (S.dotGap - S.dot) / 2,
                y: dy0 + row * S.dotRowH,
                d: S.dot,
                region: b.r.id,
            };
        });
    });
    if (!out.bounds) out.bounds = {x: 0, y: 0, w: 1600, h: 900};
    return out;
}

function unionBox(a, b) {
    if (!a) return {...b};
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return {x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y};
}

// Which region holds a world point (dropping a dragged tile).
export function regionAt(layout, x, y) {
    for (const [id, b] of Object.entries(layout.regions))
        if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return id;
    return null;
}
