// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Everyday tools, without GNOME: clipboard history, the emoji picker's list and search, the keys sheet. Pure: no
// GNOME imports, tested in test/unit.
import {N_, pgettext} from './i18n.js';

// ---------- clipboard history ----------

export const CLIP_MAX = 50;

// Apps that copy a password say so (KeePassXC, KDE's password managers): such a copy is never kept.
export const SECRET_HINTS = ['x-kde-passwordManagerHint', 'application/x-kde-passwordManagerHint'];
export const looksSecret = (mimetypes = []) => mimetypes.some(m => SECRET_HINTS.includes(m));

// Keeps a copy at the top (a copy already there moves up and keeps its pin). Whitespace alone is not kept.
// history: [{text, at, pinned, source}] newest first. Unpinned ones past `max` fall off; pinned ones stay.
export function remember(history, text, {now = Date.now(), source = '', max = CLIP_MAX} = {}) {
    if (typeof text !== 'string' || !text.trim()) return history;
    const had = history.find(h => h.text === text);
    const item = {text, at: now, pinned: !!had?.pinned, source: source || had?.source || ''};
    const rest = history.filter(h => h.text !== text);
    const out = [item, ...rest];
    let unpinned = 0;
    return out.filter(h => h.pinned || ++unpinned <= max);
}

// What the list shows: pinned first, then the newest; words narrow it (every word, any case).
export function listClips(history, q = '') {
    const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
    const hit = h => words.every(w => h.text.toLowerCase().includes(w));
    return [...history.filter(h => h.pinned), ...history.filter(h => !h.pinned)].filter(hit);
}

export const pin = (history, text, on = true) => history.map(h => (h.text === text ? {...h, pinned: on} : h));
export const forget = (history, text) => history.filter(h => h.text !== text);

// One line for the list: spaces and line breaks folded, cut at `n`.
export function clipLine(text, n = 120) {
    const t = String(text).replace(/\s+/g, ' ').trim();
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

// ---------- emoji ----------

// Reads Unicode's emoji-test.txt: the fully-qualified emoji with their names and groups, skin tones left out (the
// plain one is there). Returns [{e, name, group}].
export function parseEmojiTest(text) {
    const out = [];
    let group = '';
    for (const line of String(text).split('\n')) {
        const g = line.match(/^# group: (.+)$/);
        if (g) {
            group = g[1].trim();
            continue;
        }
        const m = line.match(/^[0-9A-F ]+;\s*fully-qualified\s*#\s*(\S+)\s+E\d+\.\d+\s+(.+)$/);
        if (!m || /skin tone/.test(m[2]) || group === 'Component') continue;
        out.push({e: m[1], name: m[2].trim(), group});
    }
    return out;
}

// Emoji whose name has every word typed (a word may start a name's word: "thu up" finds thumbs up).
export function searchEmoji(list, q, limit = 64) {
    const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return list.slice(0, limit);
    const scored = [];
    for (const x of list) {
        const name = x.name.toLowerCase(), parts = name.split(/[\s:,-]+/);
        if (!words.every(w => parts.some(p => p.startsWith(w)))) continue;
        // whole name first, then names that start with the first word, then shorter names
        const score = (name === words.join(' ') ? 0 : 2) + (name.startsWith(words[0]) ? 0 : 1) + name.length / 100;
        scored.push([score, x]);
    }
    return scored.sort((a, b) => a[0] - b[0]).slice(0, limit).map(([, x]) => x);
}

// Recent emoji first, once each, at most `max`.
export const useEmoji = (recent, e, max = 24) => [e, ...recent.filter(x => x !== e)].slice(0, max);

// ---------- the keys sheet ----------

// GNOME's accelerator text as people read it: '<Super><Shift>v' -> 'Super+Shift+V', 'Above_Tab' -> '`'.
export function formatAccel(accel) {
    if (!accel) return '';
    const mods = [];
    // the keys' names in the user's language (the same "keyboard label" context as GTK's own)
    const ctrl = pgettext('keyboard label', 'Ctrl'), sup = pgettext('keyboard label', 'Super');
    let rest = String(accel).replace(/<([^>]+)>/g, (_x, m) => {
        const k = m.toLowerCase();
        mods.push({primary: ctrl, control: ctrl, ctrl, shift: pgettext('keyboard label', 'Shift'),
            alt: pgettext('keyboard label', 'Alt'), super: sup, mod4: sup, meta: sup}[k] ?? m);
        return '';
    });
    const names = {Above_Tab: '`', grave: '`', slash: '/', question: '?', period: '.', comma: ',',
        space: pgettext('keyboard label', 'Space'), Return: pgettext('keyboard label', 'Enter'),
        Escape: pgettext('keyboard label', 'Esc'), Print: pgettext('keyboard label', 'Print'),
        Page_Up: pgettext('keyboard label', 'Page Up'), Page_Down: pgettext('keyboard label', 'Page Down'), Left: '←',
        Right: '→', Up: '↑', Down: '↓', Tab: pgettext('keyboard label', 'Tab'),
        BackSpace: pgettext('keyboard label', 'Backspace'), Delete: pgettext('keyboard label', 'Delete'),
        Home: pgettext('keyboard label', 'Home'), End: pgettext('keyboard label', 'End')};
    rest = names[rest] ?? (rest.length === 1 ? rest.toUpperCase() : rest.replace(/^XF86/, ''));
    return [...new Set(mods), rest].join('+');
}

// The sheet's rows: [group, what, where the keys are] with where = {schema, key} (GNOME's own setting, read live),
// {ours: key} (our setting) or {fixed: 'text'} (keys that are not settings).
// The group, the words and the fixed keys are shown with _(…) (tools/tools.js keyRows()); Stage OS is a name.
export const KEY_ROWS = [
    // Translators: the keys sheet: what a key does, and the key (Super is the key with the logo on it)
    ['Stage OS', N_('Return to Stage home'), {fixed: N_('Super')}],
    // Translators: the keys sheet: press Super twice
    ['Stage OS', N_('Applications'), {fixed: N_('Super, Super')}],
    ['Stage OS', N_('Back from a card or place; home / whole canvas'), {fixed: N_('Esc')}],
    ['Stage OS', N_('Now: notifications, controls, time'), {ours: 'now-key'}],
    ['Stage OS', N_('Search: type in the world, or click the bar\'s field'), {fixed: N_('type anything in the world')}],
    ['Stage OS', N_('Clipboard history'), {ours: 'clipboard-key'}],
    ['Stage OS', N_('Emoji'), {ours: 'emoji-key'}],
    ['Stage OS', N_('This sheet'), {ours: 'keys-key'}],
    // Translators: the keys sheet: a group of keys for the windows on the screen (not Microsoft Windows)
    [N_('Windows'), N_('Window switcher (hold Alt)'), {schema: 'org.gnome.desktop.wm.keybindings', key: 'switch-group'}],
    [N_('Windows'), N_('Switch apps'), {schema: 'org.gnome.desktop.wm.keybindings', key: 'switch-applications'}],
    [N_('Windows'), N_('Snap layouts'), {ours: 'snap-layouts'}],
    [N_('Windows'), N_('Maximise'), {schema: 'org.gnome.desktop.wm.keybindings', key: 'maximize'}],
    [N_('Windows'), N_('Restore'), {schema: 'org.gnome.desktop.wm.keybindings', key: 'unmaximize'}],
    [N_('Windows'), N_('Minimise'), {schema: 'org.gnome.desktop.wm.keybindings', key: 'minimize'}],
    // Translators: the keys sheet: close the window (a verb)
    [N_('Windows'), N_('Close'), {schema: 'org.gnome.desktop.wm.keybindings', key: 'close'}],
    [N_('Windows'), N_('Full screen'), {schema: 'org.gnome.desktop.wm.keybindings', key: 'toggle-fullscreen'}],
    [N_('Windows'), N_('Window menu'), {schema: 'org.gnome.desktop.wm.keybindings', key: 'activate-window-menu'}],
    [N_('Windows'), N_('Left half'), {schema: 'org.gnome.mutter.keybindings', key: 'toggle-tiled-left'}],
    [N_('Windows'), N_('Right half'), {schema: 'org.gnome.mutter.keybindings', key: 'toggle-tiled-right'}],
    // Translators: the keys sheet: keys used in Stage OS's zoomable world (the tiles, the cards)
    [N_('In the world'), N_('Step through tiles'), {fixed: N_('Tab · Shift+Tab · F6')}],
    [N_('In the world'), N_('Move, open'), {fixed: N_('Arrows · Enter')}],
    // Translators: the keys sheet: + zooms in, − zooms out, 0 goes back home
    [N_('In the world'), N_('Zoom'), {fixed: N_('+ · − · 0 for home')}],
    [N_('System'), N_('All apps'), {schema: 'org.gnome.shell.keybindings', key: 'toggle-application-view'}],
    [N_('System'), N_('Lock the screen'), {schema: 'org.gnome.settings-daemon.plugins.media-keys', key: 'screensaver'}],
    [N_('System'), N_('Screenshot'), {schema: 'org.gnome.shell.keybindings', key: 'show-screenshot-ui'}],
    [N_('System'), N_('Screen recording'), {schema: 'org.gnome.shell.keybindings', key: 'show-screen-recording-ui'}],
    [N_('System'), N_('Run a command'), {schema: 'org.gnome.desktop.wm.keybindings', key: 'panel-run-dialog'}],
    [N_('System'), N_('Next input source'), {schema: 'org.gnome.desktop.wm.keybindings', key: 'switch-input-source'}],
];

// rows: [{group, what, keys: ['Super+A', ...]}] -> the sheet's groups, words narrowing them; a row without keys
// (unset in GNOME) is left out.
export function keySheet(rows, q = '') {
    const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
    const groups = new Map();
    for (const r of rows) {
        if (!r.keys?.length) continue;
        const text = `${r.group} ${r.what} ${r.keys.join(' ')}`.toLowerCase();
        if (!words.every(w => text.includes(w))) continue;
        if (!groups.has(r.group)) groups.set(r.group, []);
        groups.get(r.group).push(r);
    }
    return [...groups].map(([group, items]) => ({group, items}));
}
