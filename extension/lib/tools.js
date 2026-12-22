// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Everyday tools, without GNOME: clipboard history, the emoji picker's list and search, the keys sheet. Pure: no
// GNOME imports, tested in test/unit.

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
    let rest = String(accel).replace(/<([^>]+)>/g, (_, m) => {
        const k = m.toLowerCase();
        mods.push({primary: 'Ctrl', control: 'Ctrl', ctrl: 'Ctrl', shift: 'Shift', alt: 'Alt', super: 'Super',
            mod4: 'Super', meta: 'Super'}[k] ?? m);
        return '';
    });
    const names = {Above_Tab: '`', grave: '`', slash: '/', question: '?', period: '.', comma: ',', space: 'Space',
        Return: 'Enter', Escape: 'Esc', Print: 'Print', Page_Up: 'Page Up', Page_Down: 'Page Down', Left: '←',
        Right: '→', Up: '↑', Down: '↓', Tab: 'Tab', BackSpace: 'Backspace', Delete: 'Delete', Home: 'Home', End: 'End'};
    rest = names[rest] ?? (rest.length === 1 ? rest.toUpperCase() : rest.replace(/^XF86/, ''));
    return [...new Set(mods), rest].join('+');
}

// The sheet's rows: [group, what, where the keys are] with where = {schema, key} (GNOME's own setting, read live),
// {ours: key} (our setting) or {fixed: 'text'} (keys that are not settings).
export const KEY_ROWS = [
    ['Stage OS', 'Return to Stage home', {fixed: 'Super'}],
    ['Stage OS', 'Applications', {fixed: 'Super, Super'}],
    ['Stage OS', 'Back from a card or place; home / whole canvas', {fixed: 'Esc'}],
    ['Stage OS', 'Now: notifications, controls, time', {ours: 'now-key'}],
    ['Stage OS', 'Search: type in the world, or click the bar\'s field', {fixed: 'type anything in the world'}],
    ['Stage OS', 'Clipboard history', {ours: 'clipboard-key'}],
    ['Stage OS', 'Emoji', {ours: 'emoji-key'}],
    ['Stage OS', 'This sheet', {ours: 'keys-key'}],
    ['Windows', 'Window switcher (hold Alt)', {schema: 'org.gnome.desktop.wm.keybindings', key: 'switch-group'}],
    ['Windows', 'Switch apps', {schema: 'org.gnome.desktop.wm.keybindings', key: 'switch-applications'}],
    ['Windows', 'Snap layouts', {ours: 'snap-layouts'}],
    ['Windows', 'Maximise', {schema: 'org.gnome.desktop.wm.keybindings', key: 'maximize'}],
    ['Windows', 'Restore', {schema: 'org.gnome.desktop.wm.keybindings', key: 'unmaximize'}],
    ['Windows', 'Minimise', {schema: 'org.gnome.desktop.wm.keybindings', key: 'minimize'}],
    ['Windows', 'Close', {schema: 'org.gnome.desktop.wm.keybindings', key: 'close'}],
    ['Windows', 'Full screen', {schema: 'org.gnome.desktop.wm.keybindings', key: 'toggle-fullscreen'}],
    ['Windows', 'Window menu', {schema: 'org.gnome.desktop.wm.keybindings', key: 'activate-window-menu'}],
    ['Windows', 'Left half', {schema: 'org.gnome.mutter.keybindings', key: 'toggle-tiled-left'}],
    ['Windows', 'Right half', {schema: 'org.gnome.mutter.keybindings', key: 'toggle-tiled-right'}],
    ['In the world', 'Step through tiles', {fixed: 'Tab · Shift+Tab · F6'}],
    ['In the world', 'Move, open', {fixed: 'Arrows · Enter'}],
    ['In the world', 'Zoom', {fixed: '+ · − · 0 for home'}],
    ['System', 'All apps', {schema: 'org.gnome.shell.keybindings', key: 'toggle-application-view'}],
    ['System', 'Lock the screen', {schema: 'org.gnome.settings-daemon.plugins.media-keys', key: 'screensaver'}],
    ['System', 'Screenshot', {schema: 'org.gnome.shell.keybindings', key: 'show-screenshot-ui'}],
    ['System', 'Screen recording', {schema: 'org.gnome.shell.keybindings', key: 'show-screen-recording-ui'}],
    ['System', 'Run a command', {schema: 'org.gnome.desktop.wm.keybindings', key: 'panel-run-dialog'}],
    ['System', 'Next input source', {schema: 'org.gnome.desktop.wm.keybindings', key: 'switch-input-source'}],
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
