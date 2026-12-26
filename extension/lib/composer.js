// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The composer's thinking, without GNOME: fuzzy matching, the calculator, unit conversion, the quick actions and how
// results are grouped and ranked. As in the template (js/shell/search.js): matching is fuzzy from the first letter
// ("frfx" finds Firefox), the clearly strongest match leads as "Top hit", a sentence goes to Mantiq, and nothing
// leaves the laptop until the web row is chosen.

import {findView, viewCommand} from './windows.js';
import {_, N_, ngettext, fmt} from './i18n.js';

// 0..1: exact > prefix > word start > substring > in-order letters (better when they start a word and sit close)
export function fuzzy(q, s) {
    q = String(q ?? '').toLowerCase().trim();
    // punctuation in a name does not count: "focus work" is "Focus: Work"
    s = String(s ?? '').toLowerCase().replace(/[:,()]/g, '').replace(/\s+/g, ' ').trim();
    if (!q || !s) return 0;
    if (s === q) return 1;
    if (s.startsWith(q)) return 0.95;
    const words = s.split(/[\s\-_.›/·]+/);
    if (words.some(w => w.startsWith(q))) return 0.85;
    if (s.includes(q)) return 0.7;
    let i = 0, start = -1, end = -1;
    for (let j = 0; j < s.length && i < q.length; j++) {
        if (s[j] === q[i]) {
            if (start < 0) start = j;
            end = j;
            i++;
        }
    }
    if (i < q.length) return 0;
    // letters spread over a long name are chance, not a match ("dark" in "Advanced Network")
    if (end - start + 1 > q.length * 2.5 + 2) return 0;
    const atWord = start === 0 || /[\s\-_.]/.test(s[start - 1]);
    return (atWord ? 0.45 : 0.3) + 0.25 * q.length / (end - start + 1);
}

// + - * / % ^ and brackets; × and ÷ too. No eval: a small parser. null when it is not a sum.
export function calc(src) {
    const s = String(src).replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '').replace(/\s+/g, '');
    if (!/^[\d.+\-*/%^()]+$/.test(s) || !/\d/.test(s) || !/[+\-*/%^]/.test(s.replace(/^-/, ''))) return null;
    let i = 0;
    const peek = () => s[i], take = () => s[i++];
    const num = () => {
        let t = '';
        while (/[\d.]/.test(peek() ?? '')) t += take();
        if (!t || isNaN(+t)) throw new Error('number');
        return +t;
    };
    let expr;
    const atom = () => {
        if (peek() === '(') {
            take();
            const v = expr();
            if (take() !== ')') throw new Error('bracket');
            return v;
        }
        if (peek() === '-') {
            take();
            return -atom();
        }
        return num();
    };
    const pow = () => {
        let v = atom();
        if (peek() === '^') {
            take();
            v = Math.pow(v, pow());
        }
        return v;
    };
    const term = () => {
        let v = pow();
        while (/[*/%]/.test(peek() ?? '')) {
            const o = take(), r = pow();
            v = o === '*' ? v * r : o === '/' ? v / r : v % r;
        }
        return v;
    };
    expr = () => {
        let v = term();
        while (/[+-]/.test(peek() ?? '')) {
            const o = take(), r = term();
            v = o === '+' ? v + r : v - r;
        }
        return v;
    };
    try {
        const v = expr();
        if (i !== s.length || !isFinite(v)) return null;
        return +v.toPrecision(12);
    } catch {
        return null;
    }
}

const UNITS = {
    length: {m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, mile: 1609.344, miles: 1609.344, ft: 0.3048,
        feet: 0.3048, foot: 0.3048, in: 0.0254, inch: 0.0254, inches: 0.0254, yd: 0.9144},
    mass: {kg: 1, g: 0.001, gram: 0.001, grams: 0.001, lb: 0.45359237, lbs: 0.45359237, pound: 0.45359237,
        pounds: 0.45359237, oz: 0.028349523},
    time: {s: 1, sec: 1, seconds: 1, min: 60, minute: 60, minutes: 60, h: 3600, hour: 3600, hours: 3600, day: 86400,
        days: 86400, week: 604800, weeks: 604800},
    data: {b: 1, byte: 1, bytes: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1048576, gib: 1073741824},
};
const TEMP = {c: 'C', celsius: 'C', f: 'F', fahrenheit: 'F', k: 'K', kelvin: 'K'};

// "5 km in miles", "30 c to f", "2 gb as mb": {value, text} or null
export function convert(src) {
    const m = String(src).trim().toLowerCase().match(/^(-?[\d.]+)\s*([a-z°]+)\s+(?:in|to|as)\s+([a-z°]+)$/);
    if (!m || isNaN(+m[1])) return null;
    const v = +m[1], a = m[2].replace('°', ''), b = m[3].replace('°', '');
    if (TEMP[a] && TEMP[b]) {
        const c = TEMP[a] === 'C' ? v : TEMP[a] === 'F' ? (v - 32) * 5 / 9 : v - 273.15;
        const r = +(TEMP[b] === 'C' ? c : TEMP[b] === 'F' ? c * 9 / 5 + 32 : c + 273.15).toFixed(2);
        return {value: r, text: `${v} °${TEMP[a]} = ${r} °${TEMP[b]}`};
    }
    for (const t of Object.values(UNITS)) {
        if (t[a] && t[b]) {
            const n = +(v * t[a] / t[b]).toPrecision(6);
            return {value: n, text: `${v} ${m[2]} = ${n} ${m[3]}`};
        }
    }
    return null;
}

// 1234567.5 -> "1,234,567.5" (the template's en-GB look, without Intl)
export function formatNumber(v) {
    const s = String(Math.abs(v));
    if (!isFinite(v) || s.includes('e')) return String(v);
    const [int, frac] = s.split('.');
    return `${v < 0 ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac ? `.${frac}` : ''}`;
}

// The quick actions: [id, label (or a function of the state), words]. Only those the state says are there show:
// the system ones follow GNOME's lockdown (state.can), Wi-Fi only with a Wi-Fi device.
// (the labels are N_: compose() translates them when it shows them; the words stay English, for matching)
export const ACTIONS = [
    // Translators: quick actions in the composer (Stage OS's search); short, as a menu item
    ['lock', N_('Lock the screen'), 'lock screen away'],
    ['suspend', N_('Suspend'), 'sleep suspend'],
    ['restart', N_('Restart…'), 'restart reboot'],
    ['poweroff', N_('Power off…'), 'power off shut down shutdown'],
    ['logout', N_('Log out…'), 'log out sign out logout'],
    ['dark', s => s.dark ? _('Turn off dark style') : _('Turn on dark style'), 'dark light style theme mode'],
    ['wifi', s => s.wifi ? _('Turn off Wi-Fi') : _('Turn on Wi-Fi'), 'wifi wi-fi wireless network internet'],
    ['dnd', s => s.dnd ? _('Turn off Do Not Disturb') : _('Turn on Do Not Disturb'),
        'do not disturb dnd quiet notifications banners'],
    ['night', s => s.night ? _('Turn off night light') : _('Turn on night light'), 'night light warm'],
    ['screenshot', N_('Take a screenshot'), 'screenshot print screen capture'],
    // Translators: a quick action: opens Now (Stage OS's panel of notifications, calendar and controls)
    ['now', N_('Open Now'), 'now notifications calendar controls quick settings'],
    // Translators: a quick action: shows the world (Stage OS's zoomable view of everything)
    ['world', N_('Show the world'), 'world overview windows home stage'],
    ['apps', N_('Show all apps'), 'apps grid all applications show apps'],
    // focus modes (with the Focus there: state.focus is the mode)
    // Translators: quick actions that turn on a focus mode
    ['focus-work', N_('Focus: Work'), 'focus work mode concentrate'],
    ['focus-sleep', N_('Focus: Sleep'), 'focus sleep night bed'],
    ['focus-meeting', N_('Focus: Meeting (1 hour)'), 'focus meeting call'],
    ['focus-presenting', N_('Focus: Presenting'), 'focus presenting presentation slides screen on'],
    ['focus-travel', N_('Mode: Travel (power saver)'), 'mode travel trip battery power saver'],
    ['focus-prayer', N_('Focus: Prayer (20 min)'), 'focus prayer salah namaz'],
    // Translators: a quick action that ends the focus mode; {focus} is its name (Work, Sleep, …) or the word "focus"
    ['focus-off', s => fmt(_('End {focus}'), {focus: s.focusLabel ?? _('focus')}), 'focus end off stop'],
    // the tools (with the Tools there: state.tools)
    ['clipboard', N_('Clipboard history'), 'clipboard history paste copied'],
    ['emoji', N_('Emoji'), 'emoji smiley emoticon'],
    ['keys', N_('Keys: every shortcut'), 'keys keyboard shortcuts hotkeys'],
    // a picture for Mantiq (with the Attachments there: state.attach)
    ['attach-shot', N_('Attach the last screenshot (for Mantiq)'), 'attach screenshot picture image photo last screenshot paperclip'],
];

export function actionAvailable(id, state = {}) {
    if (state.can && state.can[id] === false) return false;
    if (id === 'wifi') return typeof state.wifi === 'boolean';
    if (['clipboard', 'emoji', 'keys'].includes(id)) return !!state.tools;
    if (id === 'attach-shot') return !!state.attach;
    if (id.startsWith('focus-')) {
        if (typeof state.focus !== 'string') return false;
        if (id === 'focus-off') return state.focus !== 'off';
        return state.focus !== id.slice(6);
    }
    return true;
}

// [what to type (as typed: not translated), what it does]
export const HELP = [
    // Translators: the composer's help (typing ? shows it): what each example does
    ['frfx', N_('Open an app by a few of its letters')],
    ['notes', N_('Files, settings and open windows by name')],
    ['dark', N_('Light or dark style')],
    ['wifi', N_('Wi-Fi, night light, Do Not Disturb')],
    ['12*7', N_('A calculator (Enter copies the answer)')],
    ['5 km in miles', N_('Unit conversion')],
    ['lock', N_('Lock, suspend, restart, power off (restart and power off ask first)')],
    ['screenshot', N_('Take a screenshot')],
    ['save this as morning', N_('Keep where every window is, by name; type the name to bring it back')],
];

export const isHelp = q => /^(\?|help|what can you do\??)$/i.test(String(q).trim());

// Where a web search goes: the setting's address with %s replaced by the words. Nothing is sent before it is chosen.
export function webUrl(q, template = 'https://duckduckgo.com/?q=%s') {
    const t = String(template || '').includes('%s') ? template : 'https://duckduckgo.com/?q=%s';
    return t.replace('%s', encodeURIComponent(String(q).trim()));
}

export const GROUPS = ['Calculator', 'Top hit', 'Apps', 'Windows', 'Files', 'Settings', 'Actions', '*', 'Web', 'Mantiq'];
// the groups' headings in the user's language (a group is compared in code, so it stays English; another app's
// providers are grouped under the app's own name, which stays as it is)
// Translators: headings of the composer's (Stage OS's search) groups of results
const GROUP_NAMES = {Calculator: N_('Calculator'), 'Top hit': N_('Top hit'), Apps: N_('Apps'), Windows: N_('Windows'),
    // Translators: headings of the composer's groups of results: files, GNOME Settings, quick actions, the web, help
    Files: N_('Files'), Settings: N_('Settings'), Actions: N_('Actions'), Web: N_('Web'), Help: N_('Help')};
export const groupLabel = g => (Object.hasOwn(GROUP_NAMES, g) ? _(GROUP_NAMES[g]) : g);
const groupOrder = g => {
    const i = GROUPS.indexOf(g);
    return i >= 0 ? i : GROUPS.indexOf('*');
};

// All the rows for one query. Sources (everything optional):
//   apps:    [{id, name, words}]            installed apps (words: generic name, keywords, command)
//   windows: [{id, title, app}]             open windows (app: the app's name)
//   remote:  [{group, items: [{id, name, description}]}]  GNOME's search providers, in their order
//   state:   {dark, wifi, dnd, night, can}  for the actions' words and which are there
// Each row: {group, kind, id, label, sub, score}; kind says what Enter does (app, window, remote, action, copy,
// web, ask, fill).
// views: [{name, count}] the named views kept so far
export function compose(query, {apps = [], windows = [], remote = [], state = {}, limit = 5, web, views = []} = {}) {
    const q = String(query ?? '').trim();
    if (!q) return [];
    if (isHelp(q))
        return HELP.map(([ex, what]) => ({group: 'Help', kind: 'fill', id: ex, label: ex, sub: _(what), score: 0.5}));
    const out = [];
    const c = calc(q);
    if (c !== null) {
        out.push({group: 'Calculator', kind: 'copy', id: String(c), label: `= ${formatNumber(c)}`,
            // Translators: under a calculator's answer in the composer; {sum} is what was typed
            sub: fmt(_('{sum} · Enter copies it'), {sum: q}), score: 1.2});
    }
    const u = convert(q);
    if (u) {
        out.push({group: 'Calculator', kind: 'copy', id: String(u.value), label: `= ${formatNumber(u.value)}`,
            sub: fmt(_('{sum} · Enter copies it'), {sum: u.text}), score: 1.2});
    }
    const add = (group, items) => out.push(...items.filter(x => x.score > 0.28)
        .sort((a, b) => b.score - a.score).slice(0, limit).map(x => ({...x, group})));

    // letters scattered through a name count ("frfx"); in the other words (keywords, command) only a word that
    // starts or holds what was typed does, or long keyword lists would match anything
    const inWords = (w, k) => {
        const f = fuzzy(q, w);
        return f >= 0.7 ? f * k : 0;
    };
    // Translators: under an app's name in the composer's results
    add('Apps', apps.map(a => ({kind: 'app', id: a.id, label: a.name, sub: _('App'),
        score: Math.max(fuzzy(q, a.name), inWords(a.words, 0.8))})));
    // Translators: under a window's title in the composer's results; {app} is the app's name
    add('Windows', windows.map(w => ({kind: 'window', id: w.id, label: w.title || w.app, sub: w.app ? fmt(_('{app} · open window'), {app: w.app}) : _('Open window'),
        score: Math.max(fuzzy(q, w.app) * 0.92, fuzzy(q, w.title) * 0.8)})));
    // GNOME's providers already matched by their own rules: their order counts, our matching only lifts
    for (const r of remote) {
        if (r.group === 'Calculator' && c !== null) continue;   // ours answered already
        add(r.group, r.items.map((it, i) => ({kind: 'remote', id: it.id, provider: r.provider, label: it.name,
            sub: it.description || groupLabel(r.group), score: Math.max(fuzzy(q, it.name) * 0.9, 0.5 - i * 0.02)})));
    }
    add('Actions', ACTIONS.filter(([id]) => actionAvailable(id, state)).map(([id, label, words]) => {
        const l = typeof label === 'function' ? label(state) : _(label);
        // Translators: under a quick action in the composer's results
        return {kind: 'action', id, label: l, sub: _('Action'), score: Math.max(fuzzy(q, l), inWords(words, 0.85))};
    }));
    // named views: "save this as morning" keeps where the windows are; "morning" brings it back
    const vc = viewCommand(q);
    if (vc?.save) {
        const had = findView(views, vc.save);
        // Translators: a composer row: keeps where every window is, under the name the user typed ({name})
        out.push({group: 'Actions', kind: 'view-save', id: vc.save, label: fmt(_('Save these windows as “{name}”'), {name: vc.save}),
            sub: had ? _('Named view · replaces the one kept before') : _('Named view · where every window is now'), score: 1.1});
    } else if (vc?.forget && findView(views, vc.forget)) {
        const v = findView(views, vc.forget);
        out.push({group: 'Actions', kind: 'view-forget', id: v.name, label: fmt(_('Forget the view “{name}”'), {name: v.name}),
            sub: _('Named view · the windows stay where they are'), score: 1.05});
    } else {
        add('Actions', views.map(v => ({kind: 'view', id: v.name, label: fmt(_('Bring back “{name}”'), {name: v.name}),
            sub: fmt(ngettext('Named view · {n} window', 'Named view · {n} windows', v.count), {n: v.count}),
            score: Math.max(fuzzy(q, v.name), inWords(`view ${v.name}`, 0.85))})));
    }
    if (q.length > 1) {
        out.push({group: 'Web', kind: 'web', id: webUrl(q, web), label: fmt(_('Search the web for “{words}”'), {words: q}),
            sub: _('Opens your browser · nothing is sent before you choose this'), score: 0.2});
    }
    // Translators: the composer's row that sends the typed words ({words}) to Mantiq
    out.push({group: 'Mantiq', kind: 'ask', id: q, label: fmt(_('Ask Mantiq: {words}'), {words: q}),
        sub: _('Mantiq answers here, in the world'), score: 0.25});

    // the strongest match leads as "Top hit" when it is clearly the one (one word that matches one thing well
    // counts too: "frfx" is Firefox; a sentence goes to Mantiq)
    const ranked = out.filter(r => !['ask', 'web', 'copy'].includes(r.kind)).sort((a, b) => b.score - a.score);
    const top = ranked[0];
    const second = top && ranked.find(r => r !== top && r.label !== top.label && !r.label.includes(top.label));
    const clear = top && (top.score >= 0.85 ||
        (!/\s/.test(q) && top.score >= 0.5 && (!second || second.score < top.score - 0.1)));
    if (clear) {
        out.splice(out.indexOf(top), 1);
        out.unshift({...top, group: 'Top hit', from: top.group});
    }
    // stable: within a group the order stays as added
    return out.map((r, i) => [r, i]).sort((a, b) => groupOrder(a[0].group) - groupOrder(b[0].group) || a[1] - b[1])
        .map(([r]) => r);
}

// Which row Enter runs before the arrows move: a top hit or an answer, else asking Mantiq.
export function defaultRow(rows) {
    if (!rows.length) return -1;
    if (['Top hit', 'Calculator'].includes(rows[0].group) || rows[0].kind === 'fill') return 0;
    const ask = rows.findIndex(r => r.kind === 'ask');
    return ask >= 0 ? ask : 0;
}

// Which provider's results go in which group (by the provider's app id); the rest by the app's own name.
export function remoteGroup(appId, appName) {
    if (/^org\.gnome\.Nautilus\b/.test(appId)) return 'Files';
    if (/^(org\.gnome\.Settings|gnome-control-center)\b/.test(appId)) return 'Settings';
    if (/^org\.gnome\.Calculator\b/.test(appId)) return 'Calculator';
    return appName || appId;
}

// One line for a result row (12 Dec: App Center's descriptions came as whole paragraphs, line breaks and all, and
// spilled over the rows below): every run of spaces and line breaks becomes one space, the first sentence-ish part
// is kept, at most `max` characters with an ellipsis.
export function oneLine(text, max = 140) {
    const s = String(text ?? '').replace(/\s+/g, ' ').trim();
    return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

// Words worth searching apps, files and settings for. A question about a card ("About “…”: …", from a card's Ask)
// or a long sentence is for Mantiq, not a search: on 13 Dec every key of such a question went to App Center's search,
// which refused it ("bad query") again and again.
export function searchable(q) {
    const s = String(q ?? '').trim();
    return s.length > 0 && s.length <= 80 && !/^About “/.test(s);
}
