// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// "Only what isn't usual", without GNOME (the template's js/shell/situations.js): the usual state is what the user normally
// has (taken once from the first state seen, then changed only by "Keep as usual"); Now shows the watched switches
// that differ from what the current mode expects, with Set back and Keep as usual. Pure: tested in test/unit.

import {N_, _, fmt, pgettext} from './i18n.js';

// (the labels are marked here and translated where they are shown; the states are words for Now, made when shown)
// Translators: a switch's state in Now's "Not usual" (Wi-Fi off · usually on)
const onOff = v => (v ? pgettext('switch', 'on') : pgettext('switch', 'off'));
// Translators: the sound's or the microphone's state in Now's "Not usual" (Sound muted · usually on)
const mutedOn = v => (v ? pgettext('switch', 'muted') : pgettext('switch', 'on'));
export const KNOBS = {
    wifi: {label: N_('Wi-Fi'), show: onOff},
    airplane: {label: N_('Airplane mode'), show: onOff},
    bluetooth: {label: N_('Bluetooth'), show: onOff},
    muted: {label: N_('Sound'), show: mutedOn},
    micMuted: {label: N_('Microphone'), show: mutedOn},
    // Translators: GNOME's power modes, as GNOME's quick settings name them
    power: {label: N_('Power mode'), show: v => ({'power-saver': _('Power Saver'), balanced: _('Balanced'),
        performance: _('Performance')})[v] ?? String(v)},
    nightLight: {label: N_('Night Light'), show: onOff},
    dark: {label: N_('Dark style'), show: onOff},
};
export const KNOB_IDS = Object.keys(KNOBS);

// What is usual when nothing was kept yet.
export const DEFAULT_USUAL = {wifi: true, airplane: false, bluetooth: true, muted: false, micMuted: false,
    power: 'balanced', nightLight: false, dark: false};

export function parseUsual(json) {
    try {
        const v = JSON.parse(json || '{}');
        return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch {
        return {};
    }
}

// The first usual: what the switches are now (those this computer has).
export const firstUsual = now => Object.fromEntries(KNOB_IDS.filter(k => now[k] !== null && now[k] !== undefined)
    .map(k => [k, now[k]]));

// What the mode expects for each watched switch: the mode's own value, else the usual one.
// mode: {name: plain value} (lib/focus.js switchesOf as an object)
export function expected(usual, mode = {}) {
    const e = {};
    for (const k of KNOB_IDS) e[k] = k in mode ? mode[k] : (k in usual ? usual[k] : DEFAULT_USUAL[k]);
    return e;
}

// The rows for Now: the switches that differ from what the mode expects. Night Light on its own schedule and a
// switch this computer does not have are left out.
// -> [{k, label, now, want, byMode, line}]
export function notUsual(now, usual, mode = {}, {modeLabel = '', nightAuto = false} = {}) {
    const e = expected(usual, mode), out = [];
    for (const k of KNOB_IDS) {
        const v = now[k];
        if (v === null || v === undefined) continue;
        if (k === 'nightLight' && nightAuto && !(k in mode)) continue;
        if (v === e[k]) continue;
        const K = KNOBS[k], byMode = k in mode, label = _(K.label), state = K.show(v), want = K.show(e[k]);
        // Translators: a row in Now's "Not usual": {setting} (Night Light) is {state} (off) though the mode on, {mode}
        // (Sleep), has it {wanted} (on)
        const line = byMode ? fmt(_('{setting} {state} · {mode} has it {wanted}'), {setting: label, state, mode: modeLabel || _('the mode'), wanted: want})
            // Translators: a row in Now's "Not usual": {setting} (Wi-Fi) is {state} (off), and usually {wanted} (on)
            : fmt(_('{setting} {state} · usually {wanted}'), {setting: label, state, wanted: want});
        out.push({k, label, now: state, want, byMode, line});
    }
    return out;
}
