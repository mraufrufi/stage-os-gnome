// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Three fingers on the touchpad (11 Dec, the user: "left to right or right to left change apps, bottom to up show
// stage"): which way a swipe went, from the fingers' motion. Pure: tested in test/unit.

export const DIRECTIONS = [
    {key: 'swipe-right', name: 'Left to right'},
    {key: 'swipe-left', name: 'Right to left'},
    {key: 'swipe-up', name: 'Bottom to top'},
    {key: 'swipe-down', name: 'Top to bottom'},
];
export const ACTIONS = [
    ['previous-app', 'Previous app'], ['next-app', 'Next app'], ['stage', 'Show the Stage'], ['back', 'Back to the app'],
    ['applications', 'Applications'], ['now', 'Now'], ['notifications', 'Notifications'], ['nothing', 'Nothing'],
];
// how far the fingers must travel (libinput's unaccelerated units, about a finger's width)
export const THRESHOLD = 50;
export const SWIPE_DEFAULTS = {'swipe-right':'previous-app','swipe-left':'next-app','swipe-up':'stage','swipe-down':'back'};

// Sums the motion of one swipe; end() names its direction's key, or null for a short or cancelled one.
export class SwipeReader {
    constructor(threshold = THRESHOLD) {this.threshold = threshold; this.reset();}
    reset() {this.dx = 0; this.dy = 0; this.active = false;}
    begin() {this.reset(); this.active = true;}
    update(dx, dy) {if (this.active) {this.dx += dx; this.dy += dy;}}
    end(cancelled = false) {
        const {dx, dy, active} = this;
        this.reset();
        if (!active || cancelled || Math.hypot(dx, dy) < this.threshold) return null;
        if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'swipe-right' : 'swipe-left';
        return dy < 0 ? 'swipe-up' : 'swipe-down';
    }
}
