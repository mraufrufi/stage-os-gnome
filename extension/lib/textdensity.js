// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The sizes canvas text is drawn at (world/zoom-label.js). A few fixed steps, 25% apart, not any size: every distinct
// size of every glyph stays in the shell's glyph cache for good (Clutter never evicts it), and on 13 Dec, after
// 13 hours of zooming through ~375 sizes, the cache was full and new text came out blank across the whole shell.
// Thirteen steps (each ×1.26) keep the cache small however long the shell runs; text stays within 12% of its screen size.
export const DENSITY_STEPS = [0.25, 0.315, 0.397, 0.5, 0.63, 0.794, 1, 1.26, 1.587, 2, 2.52, 3.175, 4];   // 0.25 × 2^(k/3)
export const MIN_DENSITY = DENSITY_STEPS[0], MAX_DENSITY = DENSITY_STEPS.at(-1);

// the nearest step, by ratio (log distance)
export function quantize(d) {
    if (!Number.isFinite(d) || d <= 0) return 1;
    const c = Math.min(MAX_DENSITY, Math.max(MIN_DENSITY, d));
    let best = DENSITY_STEPS[0];
    for (const s of DENSITY_STEPS) if (Math.abs(Math.log(s / c)) < Math.abs(Math.log(best / c))) best = s;
    return best;
}
