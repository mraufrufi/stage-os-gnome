// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// What Stage OS Settings lists (world/settings-panel.js): the places on the Stage and the add-ons. Pure: tested.

// Needs you, Running apps and Applications always show: Mantiq asks there, and your windows and Super land there.
export const PLACES = [
    {id: 'needs', name: 'Needs you', line: 'Mantiq asks before acting: approvals and questions.', locked: true},
    {id: 'today', name: 'Today', line: 'What is due today and what got done.'},
    {id: 'motion', name: 'In motion', line: 'What Mantiq is working on now.'},
    {id: 'projects', name: 'Projects', line: 'One hub per project and product.'},
    {id: 'found', name: 'Found for you', line: 'New things from the last day.'},
    {id: 'library', name: 'Library', line: 'Everything kept, by topic.'},
    {id: 'memory', name: 'Memory', line: 'The memory map and its search.'},
    {id: 'running-apps', name: 'Running apps', line: 'Your open apps, side by side.', locked: true},
    {id: 'apps', name: 'Applications', line: 'Every app, pinned first.', locked: true},
];
export const SWITCHABLE = new Set(PLACES.filter(p => !p.locked).map(p => p.id));
// the places the world leaves out, from the setting (anything else in it is ignored)
export const placesOff = list => new Set((list ?? []).filter(id => SWITCHABLE.has(id)));

// Add-ons: one shape for what comes later. Today's built-in parts are the first; the rest are marked LATER.
export const ADDONS = [
    {id: 'media', name: 'Media controls', line: 'Play, pause and skip in Now.', where: 'NOW', ready: true},
    {id: 'notifications', name: 'Notifications', line: 'The bell and its panel.', where: 'BAR', ready: true},
    {id: 'clipboard', name: 'Clipboard history', line: 'Copied things kept for Super+V.', where: 'KEYS', ready: true},
    {id: 'magnetic', name: 'Magnetic tiling', line: 'Drop an app on another to tile them.', where: 'WORLD', ready: true},
    {id: 'weather', name: 'Weather', line: 'Today and tomorrow on Home.', where: 'WIDGET', ready: false},
    {id: 'agenda', name: 'Agenda', line: 'Your calendar as a place.', where: 'PLACE', ready: false},
    {id: 'system', name: 'System monitor', line: 'CPU, memory and battery.', where: 'WIDGET', ready: false},
    {id: 'watchlist', name: 'Watchlist', line: 'Prices you follow, as a place.', where: 'PLACE', ready: false},
];
export const addonOn = (list, id) => !(list ?? []).includes(id);

// a list with id in it (add) or not, once, in order
export function toggled(list, id, add) {
    const rest = (list ?? []).filter(x => x !== id);
    return add ? [...rest, id] : rest;
}
