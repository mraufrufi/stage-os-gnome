// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The natural backgrounds: soft layered
// shapes from nature, each in a dark and a light version. A scene is a list of plain shapes on a 640 × 360 canvas
// (world/stars.js scales it to cover the screen, as a picture's "cover"): no Cairo here, so the tests can check them.
//
// shapes: {fill: colour | gradient, rect: true} the whole canvas
//         {fill, poly: [[x, y], ...]}              a closed shape
//         {fill, circle: [x, y, r]}
//         {fill, ellipse: [cx, cy, rx, ry]}        (a radial gradient's ellipse)
// colour [r, g, b, a] in 0..1; gradient {linear: [x0, y0, x1, y1], stops: [[offset, r, g, b, a], ...]}
//                                     or {radial: true, stops} inside an ellipse (centre 1, edge 0)

export const W = 640, H = 360;

const hex = (h, a = 1) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255, a];
const vertical = (...stops) => ({linear: [0, 0, 0, H], stops: stops.map(([o, h, a = 1]) => [o, ...hex(h, a)])});
const glow = (h, a) => ({radial: true, stops: [[0, ...hex(h, a)], [1, ...hex(h, 0)]]});
const fade = (h, a, x0 = 0, y0 = 0, x1 = 0, y1 = H) => ({linear: [x0, y0, x1, y1], stops: [[0, ...hex(h, a)], [1, ...hex(h, 0)]]});
// a band of fog between y0 and y1: clear at its edges, thickest in the middle
const fog = (h, a, y0, y1) => ({fill: {linear: [0, y0, 0, y1], stops: [[0, ...hex(h, 0)], [0.5, ...hex(h, a)], [1, ...hex(h, 0)]]},
    poly: [[0, y0], [W, y0], [W, y1], [0, y1]]});

// a ridge line across the canvas, its foot at the bottom
function ridge(y, amp, seed, colour, a = 1) {
    const poly = [];
    for (let x = 0; x <= W; x += 20) poly.push([x, y - amp * (0.5 + 0.5 * Math.sin(x / 90 + seed) * Math.cos(x / 53 + seed * 1.7))]);
    return {fill: hex(colour, a), poly: [...poly, [W, H], [0, H]]};
}
function dune(y, amp, freq, seed, colour) {
    const poly = [];
    for (let x = 0; x <= W; x += 16) poly.push([x, y - amp * Math.sin(x / freq + seed)]);
    return {fill: hex(colour), poly: [...poly, [W, H], [0, H]]};
}
function pines(y, n, seed, colour, h0) {
    const out = [];
    for (let i = 0; i < n; i++) {
        const x = i * W / n + Math.sin(i * 7.1 + seed) * 18, h = h0 + 24 * Math.abs(Math.sin(i * 3.3 + seed));
        out.push({fill: hex(colour), poly: [[x, y - h], [x - h * 0.28, y + 1], [x + h * 0.28, y + 1]]});
    }
    out.push({fill: hex(colour), poly: [[0, y], [W, y], [W, H], [0, H]]});
    return out;
}
function stars(n, seed, colour, a) {
    const out = [];
    for (let i = 0; i < n; i++) {
        const x = Math.abs(Math.sin(i * 12.9 + seed)) * W, y = Math.abs(Math.sin(i * 78.2 + seed)) * 170;
        out.push({fill: hex(colour, a * (0.4 + 0.6 * Math.abs(Math.sin(i)))), circle: [x, y, i % 5 ? 0.7 : 1.1]});
    }
    return out;
}
// a band of light (the northern lights): soft glows along a wave
function band(y, amp, seed, colour, a) {
    const out = [];
    for (let x = -40; x <= W + 40; x += 24) {
        const cy = y + amp * Math.sin(x / 110 + seed);
        out.push({fill: glow(colour, a), ellipse: [x, cy, 46, 70 + 20 * Math.sin(x / 60 + seed)]});
    }
    return out;
}
const rect = fill => ({fill, rect: true});

const SCENES = {
    aurora: light => light ? [
        rect(hex('#F3F3F7')),
        {fill: glow('#786EE6', 0.22), ellipse: [115, 80, 384, 198], d: 0.35},
        {fill: glow('#28B4A0', 0.18), ellipse: [563, 288, 352, 216], d: 0.8},
        {fill: glow('#FFAA3C', 0.14), ellipse: [397, 29, 256, 144], d: 0.55},
    ] : [
        rect(hex('#09090D')),
        {fill: glow('#4A3CAA', 0.55), ellipse: [115, 80, 384, 198], d: 0.35},
        {fill: glow('#148278', 0.45), ellipse: [563, 288, 352, 216], d: 0.8},
        {fill: glow('#C8781E', 0.22), ellipse: [397, 29, 256, 144], d: 0.55},
    ],
    ridges: light => {
        const c = light ? ['#E9EEF5', '#DDE4EE', '#FFFFFF', '#C5D0DE', '#B3C0D1', '#A2B1C5', '#93A3B9', '#FFFFFF']
            : ['#18223A', '#0B0F1A', '#DCE3F0', '#1D2A44', '#16213A', '#111A2E', '#0C1222', '#2A3656'];
        return [rect(vertical([0, c[0]], [1, c[1]])),
            {fill: glow(c[2], light ? 0.7 : 0.10), ellipse: [470, 80, 48, 48]}, {fill: hex(c[2], light ? 0.9 : 0.5), circle: [470, 80, 15]},
            ridge(190, 60, 1, c[3], 0.9), ridge(235, 55, 2.4, c[4]), fog(c[7], light ? 0.6 : 0.35, 200, 270),
            ridge(275, 45, 4, c[5]), ridge(320, 35, 5.5, c[6])];
    },
    northern: light => light ? [
        rect(vertical([0, '#EAF3F2'], [1, '#E4EEF0'])),
        ...band(150, 40, 0.5, '#3CC896', 0.16), ...band(110, 35, 2.2, '#7A5CFF', 0.10),
        ridge(300, 40, 2, '#C9D6D9'),
    ] : [
        rect(vertical([0, '#070B14'], [1, '#0A1418'])), ...stars(40, 3, '#FFFFFF', 0.6),
        ...band(150, 40, 0.5, '#3CE0A0', 0.20), ...band(110, 35, 2.2, '#7A5CFF', 0.14),
        ridge(300, 40, 2, '#060A0E'),
    ],
    ocean: light => {
        const sky = light ? vertical([0, '#DDF2F5'], [0.55, '#CDE7EC'], [1, '#BCDCE3']) : vertical([0, '#0E3A46'], [0.55, '#082430'], [1, '#04121A']);
        const ray = light ? '#FFFFFF' : '#8FE6F0', ra = light ? 0.45 : 0.16;
        const rays = [[[200, 0], [250, 0], [180, 300], [130, 300]], [[320, 0], [350, 0], [330, 280], [300, 280]],
            [[420, 0], [480, 0], [560, 320], [500, 320]], [[90, 0], [110, 0], [40, 240], [20, 240]]];
        const specks = [...Array(14)].map((_, i) => ({fill: hex(light ? '#FFFFFF' : '#BFF4FF', light ? 0.5 : 0.18),
            circle: [(i * 47 + 30) % W, 120 + (i * 53) % 200, 1 + i % 3]}));
        return [rect(sky), ...rays.map(poly => ({fill: fade(ray, ra, 0, 0, 0, 300), poly, d: 0.3})), ...specks.map(x => ({...x, d: 0.9}))];
    },
    forest: light => {
        const c = light ? ['#EEF3EE', '#E2EAE3', '#FFF6DC', '#C7D4C9', '#B2C3B6', '#9EB2A3', '#FFFFFF']
            : ['#0E1A16', '#08100D', '#DDE8D8', '#12211B', '#0C1712', '#070E0B', '#9BB0A0'];
        return [rect(vertical([0, c[0]], [1, c[1]])), {fill: glow(c[2], light ? 0.8 : 0.22), ellipse: [460, 72, 192, 108]},
            ...pines(230, 26, 1, c[3], 50), fog(c[6], light ? 0.55 : 0.10, 170, 270),
            ...pines(285, 20, 4, c[4], 70), ...pines(340, 14, 7, c[5], 90)];
    },
    dunes: light => light ? [
        rect(vertical([0, '#F6E9E4'], [1, '#F1DCD3'])),
        dune(220, 22, 110, 0.5, '#E8CDBE'), dune(255, 26, 90, 2, '#DDBBA8'), dune(295, 22, 120, 4, '#D1A991'), dune(335, 16, 80, 1, '#C4987D'),
    ] : [
        rect(vertical([0, '#121433'], [0.6, '#2A1E36'], [1, '#3A2530'])), ...stars(30, 8, '#FFFFFF', 0.5),
        dune(220, 22, 110, 0.5, '#4A2E2C'), dune(255, 26, 90, 2, '#3A2426'), dune(295, 22, 120, 4, '#2A1B1F'), dune(335, 16, 80, 1, '#1C1316'),
    ],
    lake: light => {
        const c = light ? ['#EEF1F7', '#E6EBF3', '#DDE4EE', '#D2DAE6', '#FFFFFF', '#C2CCDA']
            : ['#0D1222', '#1A2238', '#0C1120', '#070A14', '#E8ECF6', '#0A0F1C'];
        const lines = [...Array(9)].map((_, i) => ({fill: hex(c[4], (light ? 0.8 : 0.32) - i * 0.03),
            poly: [[400 + (i % 3) * 8, 200 + i * 16], [460 - i * 4 + (i % 3) * 8, 200 + i * 16], [460 - i * 4 + (i % 3) * 8, 202 + i * 16], [400 + (i % 3) * 8, 202 + i * 16]]}));
        return [rect(vertical([0, c[0]], [0.52, c[1]], [0.52, c[2]], [1, c[3]])), ...(light ? [] : stars(26, 5, '#FFFFFF', 0.5)),
            {fill: glow(c[4], light ? 0.9 : 0.12), ellipse: [430, 80, 44, 44]}, {fill: hex(c[4], light ? 1 : 0.55), circle: [430, 80, 20]},
            ridge(190, 26, 3, c[5]), ...lines];
    },
    mist: light => {
        const c = light ? ['#F4F1EC', '#E6E9EE', '#FFE6B8', '#C9D2DC', '#B5C0CC', '#A3B0BE', '#93A1B1']
            : ['#1A1E26', '#12151B', '#E8C98A', '#2A303C', '#252B36', '#20252F', '#1B2029'];
        return [rect(vertical([0, c[0]], [1, c[1]])), {fill: glow(c[2], light ? 0.6 : 0.18), ellipse: [160, 80, 60, 60]},
            {fill: hex(c[2], light ? 0.6 : 0.35), circle: [160, 80, 28]},
            ridge(200, 50, 1, c[3], 0.75), ridge(245, 45, 3, c[4], 0.8), ridge(290, 40, 5, c[5], 0.85), ridge(335, 30, 6, c[6], 0.9)];
    },
    sand: light => light ? [
        rect(hex('#F3EBDF')),
        dune(190, 18, 120, 1, '#EBDCC6'), dune(235, 22, 95, 2.5, '#E3CFB3'), dune(280, 20, 130, 4, '#D9C1A0'), dune(325, 16, 85, 0.5, '#CDB28E'),
    ] : [
        rect(hex('#16130F')),
        dune(190, 18, 120, 1, '#211C16'), dune(235, 22, 95, 2.5, '#2A231B'), dune(280, 20, 130, 4, '#332A20'), dune(325, 16, 85, 0.5, '#3B3025'),
    ],
    glacier: light => {
        const c = light ? ['#EEF4F8', '#DCE8EF', '#CFDFEA', '#BCD3E2', '#FFFFFF'] : ['#0F1720', '#132030', '#1B2A3A', '#223447', '#3A5068'];
        return [rect(vertical([0, c[0]], [1, c[1]])),
            {fill: hex(c[2]), poly: [[0, 230], [80, 160], [140, 200], [230, 110], [300, 190], [380, 140], [470, 210], [560, 150], [640, 200], [640, 360], [0, 360]]},
            {fill: hex(c[4], light ? 0.7 : 0.5), poly: [[230, 110], [260, 150], [245, 150], [270, 185], [300, 190]], same: true},
            {fill: hex(c[4], light ? 0.7 : 0.5), poly: [[380, 140], [400, 165], [395, 165], [470, 210]], same: true},
            {fill: hex(c[3]), poly: [[0, 280], [100, 220], [190, 260], [290, 200], [390, 250], [500, 215], [640, 260], [640, 360], [0, 360]]}];
    },
};

export const SCENE_IDS = Object.keys(SCENES);
export const isScene = id => SCENE_IDS.includes(id);
export const scene = (id, light) => SCENES[id]?.(light) ?? [];

// How the 640 × 360 scene covers a w × h screen: scale and offset, the middle kept (a picture's "cover")
export function cover(w, h) {
    const k = Math.max(w / W, h / H);
    return {k, x: (w - W * k) / 2, y: (h - H * k) / 2};
}

// Depth: the sky stays nearly still, what is in it (moon,
// glows, stars) moves a little, and each layer of land in front moves more, the nearest most. A shape across the
// whole width starts a new layer; the shapes before it (trees, rays) go with it, `same` ones with the layer before.
export function depths(shapes) {
    const wide = s => s.poly && Math.min(...s.poly.map(p => p[0])) <= 0 && Math.max(...s.poly.map(p => p[0])) >= W;
    const total = shapes.filter(wide).length;
    let level = 0;
    return shapes.map(s => {
        let d;
        if (s.d !== undefined) return s.d;
        if (s.rect) d = 0;
        else if (s.same) d = level;
        else if (!s.poly && level === 0) d = 0.4;            // the moon, glows and stars in the sky
        else { d = level + 1; if (wide(s)) level++; }
        return total ? Math.min(1, d / total) : 0;
    });
}

// The layers to draw, back to front: shapes of one depth next to each other share a layer. Depths are rounded to
// quarters, so a scene has the still sky and at most four moving layers (each is a picture in graphics memory).
export function layers(id, light) {
    const shapes = scene(id, light), d = depths(shapes).map(v => (v ? Math.max(0.25, Math.round(v * 4) / 4) : 0)), out = [];
    shapes.forEach((s, i) => {
        if (out.length && out.at(-1).d === d[i]) out.at(-1).shapes.push(s);
        else out.push({d: d[i], shapes: [s]});
    });
    return out;
}

// How far a layer of depth d moves for the camera: {x, y, scale}, in screen pixels, never more than `room` (the
// margin it is drawn with) so no edge shows. cam: {x, y, k, homeX, homeY, homeK}; null: still
export function drift(cam, d, room) {
    if (!cam || !d) return {x: 0, y: 0, scale: 1};
    const soft = v => room * 0.6 * Math.tanh(v / (room * 0.6));
    const dx = -(cam.x - (cam.homeX ?? 0)) * cam.k * 0.09 * d, dy = -(cam.y - (cam.homeY ?? 0)) * cam.k * 0.05 * d;
    const zk = Math.log(cam.k / Math.max(0.01, cam.homeK || cam.k));
    const scale = Math.min(1.1, Math.max(0.97, Math.exp(zk * 0.06 * d)));
    return {x: soft(dx) || 0, y: soft(dy) || 0, scale};
}

// The part of the 640 × 360 canvas a layer's shapes cover: [x0, y0, x1, y1] (the whole canvas for the sky)
export function bounds(shapes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y) => {x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);};
    for (const s of shapes) {
        if (s.rect) return [0, 0, W, H];
        if (s.poly) s.poly.forEach(([x, y]) => add(x, y));
        if (s.circle) {const [x, y, r] = s.circle; add(x - r, y - r); add(x + r, y + r);}
        if (s.ellipse) {const [x, y, rx, ry] = s.ellipse; add(x - rx, y - ry); add(x + rx, y + ry);}
    }
    return [Math.max(0, x0), Math.max(0, y0), Math.min(W, x1), Math.min(H, y1)];
}
