// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The card on the first run of each version (the user, 26 Dec: "first run card of every version with slider to show
// whats new ... user go through all and the finish to close update card"; "if first installation then there should be
// introduction card with major information"). After a first install: the welcome, Stage OS's main things. After an
// update: what is new in that version, one slide per change. Each slide: a picture, a title and a few words. Finish
// on the last slide closes it, and it does not come back for that version (the setting seen-version).
import {N_} from './i18n.js';

// pictures are in the extension's welcome/ folder (tools/welcome/pictures.py makes them from the test screenshots)
export const WELCOME = [
    {picture: 'welcome-home.jpg', title: N_('Welcome to Stage OS'),
        text: N_('Your whole desktop as one world: your apps, your files and what Mantiq is working on, each in its own place. Zoom out to see everything, zoom in to work.')},
    {picture: 'welcome-bar.jpg', title: N_('One bar for everything'),
        text: N_('Type to search apps, files and settings, or ask Mantiq. Your open apps sit beside it; right-click one to pin or close it. The time and Now are at its end.')},
    {picture: 'welcome-world.jpg', title: N_('The world is home'),
        text: N_('Press Super to fly home. Running apps, Applications, Memory and Projects each have a place around it; scroll or pinch to move between them.')},
    {picture: 'welcome-now.jpg', title: N_('Now'),
        text: N_('Wi-Fi, sound, brightness, focus modes and notifications in one panel. Choose Work or Do not disturb when you need quiet.')},
    {picture: 'welcome-mantiq.jpg', title: N_('Mantiq, when you want it'),
        text: N_('Stage OS is free and works on its own. With a Mantiq key your assistant joins in: enter it in Settings › Mantiq.')},
    {picture: 'welcome-gnome.jpg', title: N_('GNOME is one switch away'),
        text: N_('Turn Stage OS off in Extensions and GNOME comes back exactly as it was, at once. Turn it on again whenever you like.')},
];

// what is new, by version: only versions with something to show have a card
export const NEWS = {
    '1.2.30': [
        {picture: 'new-1.2.30-drives.jpg', title: N_('Drives, as an icon'),
            text: N_('A drive now shows as one icon in the bar, without its long name. Click it for the Drives panel: open a drive in Files, or eject it safely.')},
        {picture: 'new-1.2.30-languages.jpg', title: N_('Stage OS speaks your language'),
            text: N_('Stage OS follows GNOME’s language: 95 languages, with dates and day names to match. Urdu, Arabic, Persian and Hebrew turn the layout right to left.')},
        {picture: 'new-1.2.30-windows.jpg', title: N_('Every window, at a glance'),
            text: N_('Rest the pointer on an app with several windows to see them all; click the one you want. Right-click an app to pin it, unpin it or close its windows.')},
        {picture: 'new-1.2.30-mantiq.jpg', title: N_('Mantiq updates, one after another'),
            text: N_('After a Mantiq update, Settings offers the next one straight away, without logging out.')},
    ],
};

// 1.2.30 > 1.2.9; anything that is not numbers compares as equal
export function newer(a, b) {
    const pa = String(a ?? '').split('.').map(Number), pb = String(b ?? '').split('.').map(Number);
    if (pa.some(Number.isNaN) || pb.some(Number.isNaN)) return false;
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const x = pa[i] ?? 0, y = pb[i] ?? 0;
        if (x !== y) return x > y;
    }
    return false;
}

// Which card, if any: 'welcome' on a first install (nothing seen, nothing set by the user yet: an update from a
// version before the card has settings of its own); 'news' when this version is newer than the one seen and has
// slides; else none (then this version counts as seen, so the next one's news still comes).
export function welcomeKind({seen, current, configured, news = NEWS}) {
    if (!current || seen === current) return null;
    if (!seen) return configured ? (news[current]?.length ? 'news' : null) : 'welcome';
    return newer(current, seen) && news[current]?.length ? 'news' : null;
}

export function slidesFor(kind, version, news = NEWS) {
    return kind === 'welcome' ? WELCOME : kind === 'news' ? news[version] ?? [] : [];
}
