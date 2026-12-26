// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Three fingers on the touchpad (11 Dec, the user: "left to right or right to left change apps, bottom to up show
// stage"): which way a swipe went, from the fingers' motion. Pure: tested in test/unit.

// the names and labels are shown with _(…) (Settings)
import {N_} from './i18n.js';

export const DIRECTIONS = [
    // Translators: Settings: which way three fingers swipe on the touchpad
    {key: 'swipe-right', name: N_('Left to right')},
    {key: 'swipe-left', name: N_('Right to left')},
    {key: 'swipe-up', name: N_('Bottom to top')},
    {key: 'swipe-down', name: N_('Top to bottom')},
];
export const ACTIONS = [
    // Translators: Settings: what a three-finger swipe does
    ['previous-app', N_('Previous app')], ['next-app', N_('Next app')], ['stage', N_('Show the Stage')], ['back', N_('Back to the app')],
    // Translators: Settings: what a three-finger swipe does: open Applications, Now (Stage OS's panel), the notifications, or nothing
    ['applications', N_('Applications')], ['now', N_('Now')], ['notifications', N_('Notifications')], ['nothing', N_('Nothing')],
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
