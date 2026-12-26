// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The Stage's backgrounds (Settings › Look, 11 Dec): what each is called and how it is drawn, in plain numbers so
// world/stars.js paints them with Cairo and the tests can check them. Calm greys only; amber stays for needs-you.
import {N_} from './i18n.js';

// name and line are shown with _(…) (Settings › Look)
// Translators: the Stage's backgrounds in Settings › Look: each one's name and a line about it
export const GROUNDS = [
    {id: 'stars', name: N_('Stars'), line: N_('Today\'s ground; they drift a little with the lens.')},
    {id: 'plain', name: N_('Plain'), line: N_('Nothing but the ground colour.')},
    {id: 'dots', name: N_('Dot grid'), line: N_('A quiet grid, like a cutting mat.')},
    {id: 'paper', name: N_('Graph paper'), line: N_('Fine lines, a stronger one every fifth.')},
    {id: 'dusk', name: N_('Dusk'), line: N_('A cool sky fading into the ground.')},
    {id: 'contours', name: N_('Contours'), line: N_('Height lines, as on a map.')},
    {id: 'horizon', name: N_('Horizon'), line: N_('A soft light under the bar.')},
    {id: 'wallpaper', name: N_('Your wallpaper'), line: N_('GNOME\'s picture, blurred and dimmed.')},
    // natural: drawn shapes, a dark and a light version each (lib/scenes.js)
    {id: 'aurora', name: N_('Aurora'), line: N_('Soft glows of indigo, teal and a little warmth.')},
    {id: 'ridges', name: N_('Misty ridges'), line: N_('Blue mountains fading into fog, a pale moon.')},
    {id: 'northern', name: N_('Northern lights'), line: N_('Bands of green and violet light over a dark ridge.')},
    {id: 'ocean', name: N_('Deep ocean'), line: N_('Teal depth with soft rays from above.')},
    {id: 'forest', name: N_('Night forest'), line: N_('Rows of pines, mist between them, a moon glow.')},
    {id: 'dunes', name: N_('Dunes'), line: N_('Sand curves in layers under the sky.')},
    {id: 'lake', name: N_('Moonlit lake'), line: N_('Still water, a low shore, the moon\'s line on it.')},
    {id: 'mist', name: N_('Morning mist'), line: N_('Pale ridges in fog and a low warm sun.')},
    {id: 'sand', name: N_('Sand'), line: N_('Soft dune layers in warm beige.')},
    {id: 'glacier', name: N_('Glacier'), line: N_('Ice blue peaks and snow.')},
];
export const groundIds = GROUNDS.map(g => g.id);
export const groundOf = id => (groundIds.includes(id) ? id : 'stars');

// [r, g, b, a] in 0..1 for the marks of a pattern on the dark or light ground
const ink = (light, a) => (light ? [0, 0, 0, a] : [1, 1, 1, a]);
export const SPEC = {
    dots: light => ({step: 24, r: 1.1, color: ink(light, light ? 0.16 : 0.12), f: 0.25}),
    paper: light => ({step: 32, major: 5, minor: ink(light, light ? 0.05 : 0.045), strong: ink(light, light ? 0.1 : 0.08), f: 0.25}),
    contours: light => ({step: 23, cx: 0.18, cy: 1.15, color: ink(light, light ? 0.08 : 0.07), f: 0.12}),
    dusk: light => ({top: light ? [0.902, 0.918, 0.941] : [0.086, 0.102, 0.133], end: 0.65}),
    horizon: light => ({glow: light ? [0.886, 0.886, 0.886] : [0.118, 0.125, 0.149], rx: 0.7, ry: 0.4, cy: 1.1}),
    wallpaper: light => ({dim: light ? [0.96, 0.96, 0.96, 0.55] : [0.043, 0.043, 0.043, 0.55], blur: 60}),
};

const mod = (a, b) => ((a % b) + b) % b;
// How far a pattern of period `step` is shifted by the camera: f of the stars' drift (0: still)
export function patternOffset(cam, step, f) {
    if (!cam) return {x: 0, y: 0};
    return {x: mod(-cam.x * cam.k * f * 0.35, step), y: mod(-cam.y * cam.k * f * 0.35, step)};
}

// Grounds that only slide with the camera (dots, paper, contours) are drawn once on a canvas `pad` bigger than the
// screen (w × h) and moved by (tx, ty) on the GPU: no new drawing while the camera flies (contours took ~50 ms a frame
// at 1920×1080 when redrawn). null: the ground is redrawn as before (stars, each at its own depth) or never moves.
export function groundSlide(ground, cam, w, h, light = false) {
    if (ground === 'dots' || ground === 'paper') {
        const s = SPEC[ground](light), period = ground === 'paper' ? s.step * s.major : s.step;
        const o = patternOffset(cam, period, s.f);
        return {pad: [period, period], tx: Math.round(o.x - period), ty: Math.round(o.y - period)};
    }
    if (ground === 'contours') {
        // as drawn before: the rings' centre shifts by 0.02 of the offset, which repeats every 4 screen widths
        const s = SPEC.contours(light), o = patternOffset(cam, w * 4, s.f), pad = Math.ceil(w * 4 * 0.02) + 2;
        return {pad: [pad, pad], tx: Math.round(-o.x * 0.02), ty: Math.round(-o.y * 0.02)};
    }
    return null;
}

// The wallpaper's file from GNOME's background settings, or null (a slideshow or none: the ground stays plain)
export function wallpaperPath(uri) {
    if (!uri || !uri.startsWith('file://')) return null;
    const path = decodeURIComponent(uri.slice(7));
    return /\.(png|jpe?g|webp|svg)$/i.test(path) ? path : null;
}
