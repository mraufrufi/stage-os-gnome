// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Camera maths for the world. Pure functions, no GNOME imports, so Node can test them (test/unit).
//
// A camera is {x, y, k}: the world point shown at the centre of the free area (the monitor below the top bar),
// and k, screen pixels per world unit. A viewport is {x, y, w, h}: the free area in monitor coordinates.

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function centre(vp) {
    return {cx: vp.x + vp.w / 2, cy: vp.y + vp.h / 2};
}

// world point -> monitor point
export function toScreen(cam, vp, wx, wy) {
    const {cx, cy} = centre(vp);
    return {x: (wx - cam.x) * cam.k + cx, y: (wy - cam.y) * cam.k + cy};
}

// monitor point -> world point
export function toWorld(cam, vp, sx, sy) {
    const {cx, cy} = centre(vp);
    return {x: (sx - cx) / cam.k + cam.x, y: (sy - cy) / cam.k + cam.y};
}

// The world layer's transform for a camera: scale k about its (0, 0), then translate.
export function layerTransform(cam, vp) {
    const {cx, cy} = centre(vp);
    return {scale: cam.k, tx: cx - cam.x * cam.k, ty: cy - cam.y * cam.k};
}

// Zoom to k about a monitor point, keeping the world point under it in place (the scroll wheel, a pinch).
export function zoomAbout(cam, vp, k, sx, sy) {
    const p = toWorld(cam, vp, sx, sy);
    const {cx, cy} = centre(vp);
    return {x: p.x - (sx - cx) / k, y: p.y - (sy - cy) / k, k};
}

// Move the camera by a drag of (dx, dy) screen pixels.
export function pan(cam, dx, dy) {
    return {x: cam.x - dx / cam.k, y: cam.y - dy / cam.k, k: cam.k};
}

// A camera that shows the world box b inside the viewport, filling `fill` of it, never closer than kmax.
export function frameBox(b, vp, fill = 0.9, kmax = Infinity) {
    const k = Math.min(kmax, (vp.w * fill) / b.w, (vp.h * fill) / b.h);
    return {x: b.x + b.w / 2, y: b.y + b.h / 2, k};
}

// The camera at which the world rect r (a tile's window picture) lies exactly on the monitor rect f (the real
// window). Flying to it and then hiding the world shows the real window where its picture was.
export function cameraOnto(r, f, vp) {
    const k = f.w / r.w;
    const {cx, cy} = centre(vp);
    return {x: r.x - (f.x - cx) / k, y: r.y - (f.y - cy) / k, k};
}

// Smooth zoom and pan (van Wijk and Nuij, "Smooth and efficient zooming and panning", 2003), as in the Stage
// template's camera: far moves zoom out a little on the way. Returns t in [0, 1] -> camera.
// Switching apps: to a neighbour the lens slides at its zoom, no rise; to a far
// app it rises only enough to see both (kMid), then lands. Both are smooth in t (the animation eases t itself).
export function slidePath(from, to) {
    return t => ({x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, k: from.k * Math.pow(to.k / from.k, t)});
}

export function hopPath(from, to, kMid) {
    const line = t => from.k * Math.pow(to.k / from.k, t);
    const dip = Math.min(1, kMid / line(0.5));
    return t => {
        if (t >= 1) return {...to};
        return {x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, k: line(t) * Math.pow(dip, Math.sin(Math.PI * t))};
    };
}

export function flightPath(from, to, vp) {
    const rho = Math.SQRT2;
    const w0 = vp.w / from.k, w1 = vp.w / to.k;
    const dx = to.x - from.x, dy = to.y - from.y, d2 = dx * dx + dy * dy;
    if (d2 < 1e-6 || !isFinite(w0) || !isFinite(w1)) {
        // nothing to travel: zoom geometrically
        return t => ({x: from.x + t * dx, y: from.y + t * dy, k: from.k * Math.pow(to.k / from.k, t)});
    }
    const d1 = Math.sqrt(d2);
    const b0 = (w1 * w1 - w0 * w0 + rho ** 4 * d2) / (2 * w0 * rho * rho * d1);
    const b1 = (w1 * w1 - w0 * w0 - rho ** 4 * d2) / (2 * w1 * rho * rho * d1);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
    const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
    const S = (r1 - r0) / rho;
    if (!isFinite(S) || Math.abs(S) < 1e-9) {
        return t => ({x: from.x + t * dx, y: from.y + t * dy, k: from.k * Math.pow(to.k / from.k, t)});
    }
    return t => {
        if (t >= 1) return {...to};
        const s = t * S;
        const u = (w0 / (rho * rho * d1)) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0));
        const w = (w0 * Math.cosh(r0)) / Math.cosh(rho * s + r0);
        return {x: from.x + u * dx, y: from.y + u * dy, k: vp.w / w};
    };
}

// A zoom that keeps one monitor point fixed (wheel steps, +/- keys).
export function anchoredPath(from, k1, vp, sx, sy) {
    const p = toWorld(from, vp, sx, sy);
    return t => {
        const k = from.k * Math.pow(k1 / from.k, t);
        const {cx, cy} = centre(vp);
        return {x: p.x - (sx - cx) / k, y: p.y - (sy - cy) / k, k};
    };
}

export const easeInOutCubic = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutCubic = t => 1 - Math.pow(1 - t, 3);

// Union of boxes {x, y, w, h}; null for none.
export function union(a, b) {
    if (!a) return b ? {...b} : null;
    if (!b) return {...a};
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return {x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y};
}

export function inflate(b, m) {
    return {x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m};
}

export function intersects(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

// The world box the camera sees.
export function visibleBox(cam, vp) {
    return {x: cam.x - vp.w / 2 / cam.k, y: cam.y - vp.h / 2 / cam.k, w: vp.w / cam.k, h: vp.h / cam.k};
}
