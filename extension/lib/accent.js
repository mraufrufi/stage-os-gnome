// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The Stage's accent: amber as before,
// or another that reads on the dark and the light ground. The stylesheet's .stage-accent-<id> rules (tools/accent.py)
// do the colours; this is the list for Settings and the one colour code draws itself (a waiting dot).
// The names are shown with _(name).
import {N_} from './i18n.js';

// Translators: the accent colours in Settings › Look
export const ACCENTS = [
    {id: 'amber', name: N_('Amber'), main: '#FFB300'},
    {id: 'blue', name: N_('Blue'), main: '#5AB0FF'},
    {id: 'green', name: N_('Green'), main: '#3DD68C'},
    {id: 'violet', name: N_('Violet'), main: '#A78BFA'},
    {id: 'pink', name: N_('Pink'), main: '#F472B6'},
    {id: 'teal', name: N_('Teal'), main: '#2DD4BF'},
];
export const accentOf = id => ACCENTS.find(a => a.id === id) ?? ACCENTS[0];
// the class on the shell's UI group: none for amber (the stylesheet's own colours)
export const accentClass = id => (accentOf(id).id === 'amber' ? null : `stage-accent-${accentOf(id).id}`);
