// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// What Stage OS Settings lists (world/settings-panel.js): the places on the Stage and the add-ons. Pure: tested.

import {N_} from './i18n.js';

// Needs you, Running apps and Applications always show: Mantiq asks there, and your windows and Super land there.
export const PLACES = [
    {id: 'needs', name: N_('Needs you'), line: N_('Mantiq asks before acting: approvals and questions.'), locked: true},
    {id: 'today', name: N_('Today'), line: N_('What is due today and what got done.')},
    {id: 'motion', name: N_('In motion'), line: N_('What Mantiq is working on now.')},
    {id: 'projects', name: N_('Projects'), line: N_('One hub per project and product.')},
    {id: 'found', name: N_('Found for you'), line: N_('New things from the last day.')},
    {id: 'library', name: N_('Library'), line: N_('Everything kept, by topic.')},
    {id: 'memory', name: N_('Memory'), line: N_('The memory map and its search.')},
    {id: 'running-apps', name: N_('Running apps'), line: N_('Your open apps, side by side.'), locked: true},
    {id: 'apps', name: N_('Applications'), line: N_('Every app, pinned first.'), locked: true},
];
export const SWITCHABLE = new Set(PLACES.filter(p => !p.locked).map(p => p.id));
// the places the world leaves out, from the setting (anything else in it is ignored)
export const placesOff = list => new Set((list ?? []).filter(id => SWITCHABLE.has(id)));

// Add-ons: one shape for what comes later. Today's built-in parts are the first; the rest are marked LATER.
export const ADDONS = [
    {id: 'media', name: N_('Media controls'), line: N_('Play, pause and skip in Now.'), where: 'NOW', ready: true},
    {id: 'notifications', name: N_('Notifications'), line: N_('The bell and its panel.'), where: 'BAR', ready: true},
    {id: 'clipboard', name: N_('Clipboard history'), line: N_('Copied things kept for Super+V.'), where: 'KEYS', ready: true},
    {id: 'magnetic', name: N_('Magnetic tiling'), line: N_('Drop an app on another to tile them.'), where: 'WORLD', ready: true},
    {id: 'weather', name: N_('Weather'), line: N_('Today and tomorrow on Home.'), where: 'WIDGET', ready: false},
    {id: 'agenda', name: N_('Agenda'), line: N_('Your calendar as a place.'), where: 'PLACE', ready: false},
    {id: 'system', name: N_('System monitor'), line: N_('CPU, memory and battery.'), where: 'WIDGET', ready: false},
    {id: 'watchlist', name: N_('Watchlist'), line: N_('Prices you follow, as a place.'), where: 'PLACE', ready: false},
];
export const addonOn = (list, id) => !(list ?? []).includes(id);

// a list with id in it (add) or not, once, in order
export function toggled(list, id, add) {
    const rest = (list ?? []).filter(x => x !== id);
    return add ? [...rest, id] : rest;
}
