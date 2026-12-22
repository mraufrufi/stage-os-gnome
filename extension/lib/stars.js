// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The Stage's ground, as Mantiq's Stage draws it (Assistant/stage/public/index.html, drawStars): a flat ground with
// three layers of 70 faint stars that drift with the camera (the far ones least). Pure: tested in test/unit.

// The Stage's numbers: per layer how much it follows the camera, the star size, and how strong it is.
export const LAYERS = [
    {f: 0.05, r: 0.6, dark: 0.12, light: 0.08},
    {f: 0.12, r: 0.9, dark: 0.2, light: 0.12},
    {f: 0.25, r: 1.2, dark: 0.3, light: 0.18},
];
export const PER_LAYER = 70;
export const STAR_RGB = {dark: [237, 237, 240], light: [20, 20, 27]};
// the ground as the Stage shows it: its "Calm" tokens (28 Nov) give the dark one #0A0A0D
export const GROUND = {dark: '#0A0A0D', light: '#F6F6F8'};

// A small seeded random (mulberry32), so the sky is the same every time Stage OS starts.
function random(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// [{l, f, x, y, r}] x, y in 0..1
export function starField(seed = 0x5743) {
    const rnd = random(seed), out = [];
    LAYERS.forEach((L, l) => {
        for (let i = 0; i < PER_LAYER; i++) {
            const x = rnd(), y = rnd();
            out.push({l, f: L.f, x, y, r: L.r * (0.6 + rnd() * 0.8)});
        }
    });
    return out;
}

const mod = (a, b) => ((a % b) + b) % b;

// Where each star is on a w x h ground: [{x, y, r, a}] (a: its alpha). cam: {x, y, k, homeK} in the world's units
// (null: still, as the Stage with reduced motion and the desktop's ground).
export function placeStars(stars, w, h, {cam = null, light = false} = {}) {
    const zk = cam ? Math.log(cam.k / Math.max(0.01, cam.homeK || cam.k)) : 0;
    const cx = cam ? cam.x : 0, cy = cam ? cam.y : 0, k = cam ? cam.k : 1;
    const P = w + 200, Q = h + 200;
    return stars.map(s => {
        const sL = Math.exp(zk * s.f * 1.4);
        const x = mod((s.x - 0.5) * P * sL - cx * k * s.f * 0.35 + P / 2, P) - 100;
        const y = mod((s.y - 0.5) * Q * sL - cy * k * s.f * 0.35 + Q / 2, Q) - 100;
        return {x, y, r: s.r * Math.min(3, Math.pow(sL, 0.35)), a: LAYERS[s.l][light ? 'light' : 'dark']};
    });
}
