// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// "Only what isn't usual", without GNOME (the template's js/shell/situations.js): the usual state is what the user normally
// has (taken once from the first state seen, then changed only by "Keep as usual"); Now shows the watched switches
// that differ from what the current mode expects, with Set back and Keep as usual. Pure: tested in test/unit.

const onOff = v => (v ? 'on' : 'off');
export const KNOBS = {
    wifi: {label: 'Wi-Fi', show: onOff},
    airplane: {label: 'Airplane mode', show: onOff},
    bluetooth: {label: 'Bluetooth', show: onOff},
    muted: {label: 'Sound', show: v => (v ? 'muted' : 'on')},
    micMuted: {label: 'Microphone', show: v => (v ? 'muted' : 'on')},
    power: {label: 'Power mode', show: v => ({'power-saver': 'Power Saver', balanced: 'Balanced',
        performance: 'Performance'})[v] ?? String(v)},
    nightLight: {label: 'Night Light', show: onOff},
    dark: {label: 'Dark style', show: onOff},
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
        const K = KNOBS[k], byMode = k in mode;
        out.push({k, label: K.label, now: K.show(v), want: K.show(e[k]), byMode,
            line: `${K.label} ${K.show(v)} · ${byMode ? `${modeLabel || 'the mode'} has it ${K.show(e[k])}` : `usually ${K.show(e[k])}`}`});
    }
    return out;
}
