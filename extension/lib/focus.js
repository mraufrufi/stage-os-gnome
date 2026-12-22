// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Focus modes and privacy lights, without GNOME. Pure: no GNOME imports, tested in test/unit.
//
// A focus mode is Do Not Disturb with a purpose (the template's js/shell/focusmode.js): it holds banners back except
// from the apps it lets through; what was held back is counted, and when the mode ends one notification says what
// came ("While you were in Work: 4"). Critical notifications always come through, as in GNOME.
import {ago} from './stage.js';

// id -> label, what it does, which apps it lets through (null: everything; [] nothing; 'work': the work list),
// how long it lasts by itself (minutes, 0 = until turned off), and GNOME switches it sets while it is on (put back
// as they were when it ends: the template's modes with Undo). The template's Normal is Off, Focus is Do Not
// Disturb, Night is Sleep.
export const MODES = {
    off: {label: 'Off', sub: 'Banners show as usual', allow: null, minutes: 0},
    dnd: {label: 'Do Not Disturb', sub: 'No banners; critical ones still come through', allow: [], minutes: 0},
    work: {label: 'Work', sub: 'Only the apps on the work list', allow: 'work', minutes: 0},
    meeting: {label: 'Meeting', sub: 'No banners for an hour; microphone and sound on, sound at 50 %', allow: [],
        minutes: 60, switches: {micMuted: false, muted: false, volume: 50}},
    presenting: {label: 'Presenting', sub: 'Nothing pops up; the screen stays on, full bright, night light off',
        allow: [], minutes: 0, switches: {awake: true, brightness: 100, nightLight: false}},
    travel: {label: 'Travel', sub: 'Saves battery: Power Saver, dimmer, Bluetooth off; banners as usual', allow: null,
        minutes: 0, switches: {power: 'power-saver', brightness: 60, bluetooth: false}},
    sleep: {label: 'Sleep', sub: 'Nothing until you end it; dark, warm, quiet', allow: [], minutes: 0,
        switches: {dark: true, nightLight: true, volume: 25}},
    prayer: {label: 'Prayer', sub: 'Nothing for 20 minutes, then it ends by itself', allow: [], minutes: 20},
};

// Does the mode hold banners back? (Travel does not.)
export const quiet = mode => mode !== 'off' && !!MODES[mode] && MODES[mode].allow !== null;

// The switches a mode sets: [[name, value]] (value in plain terms: true, 50 for 50 %, 'power-saver').
export const switchesOf = mode => Object.entries(MODES[mode]?.switches ?? {});

// What the switches were before a mode, read back from settings: {name: value}; anything odd is nothing.
export function parseBefore(json) {
    try {
        const v = JSON.parse(json || '{}');
        return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch {
        return {};
    }
}
export const MODE_IDS = Object.keys(MODES);

// The apps Work lets through by default: calendars and their reminders, mail and the updater (app ids without .desktop, any case).
export const WORK_DEFAULT = ['org.gnome.Calendar', 'org.gnome.Evolution', 'org.gnome.Evolution-alarm-notify',
    'thunderbird', 'update-manager', 'org.gnome.Software'];

const bare = id => String(id ?? '').replace(/\.desktop$/i, '').toLowerCase();

// May a banner from this app show in this mode? critical: always.
export function lets(mode, appId, {critical = false, work = WORK_DEFAULT} = {}) {
    if (critical) return true;
    const m = MODES[mode] ?? MODES.off;
    if (m.allow === null) return true;
    const list = m.allow === 'work' ? work : m.allow;
    const id = bare(appId);
    return !!id && list.some(a => bare(a) === id);
}

// When a mode started now ends by itself (ms since the epoch), or 0.
export const endsAt = (mode, now = Date.now()) => (MODES[mode]?.minutes ? now + MODES[mode].minutes * 60e3 : 0);

// A mode read back from settings: unknown, or timed and already over, is off.
export function current(mode, until, now = Date.now()) {
    if (!MODES[mode]) return 'off';
    if (MODES[mode].minutes && (!until || until <= now)) return 'off';
    return mode;
}

// The bar's focus chip: "Work", "Work · 3", "Prayer · 12 min" (time left first, then the count).
export function chipText(mode, held = 0, until = 0, now = Date.now()) {
    if (!MODES[mode] || mode === 'off') return '';
    const parts = [MODES[mode].label];
    if (until > now) parts.push(`${Math.max(1, Math.ceil((until - now) / 60e3))} min`);
    if (held) parts.push(String(held));
    return parts.join(' · ');
}

// What came while the mode was on, as one notification: null when nothing came.
// held: [{app}] in the order they came.
export function summary(mode, held) {
    if (!held.length) return null;
    const apps = [];
    for (const h of held) if (h.app && !apps.includes(h.app)) apps.push(h.app);
    const label = (MODES[mode] ?? MODES.dnd).label;
    let body = apps.slice(0, 3).join(', ');
    if (apps.length > 3) body += ` and ${apps.length - 3} more`;
    return {title: `While you were in ${label}: ${held.length}`, body: body || 'Notifications'};
}

// ---------- critical notifications in Needs you ----------

// A critical notification as a card for the world's Needs you, like the Stage's: n: {key, app, title, body, at}.
// Its id starts with "n:" so a click opens the notification, not the Stage.
export function criticalCard(n, now = Date.now()) {
    const body = String(n.body ?? '').replace(/\s+/g, ' ').trim();
    return {id: `n:${n.key}`, kind: 'critical', title: n.title || 'Critical', lines: body ? [body] : [],
        eye: `Critical · ${n.app || 'System'}`, at: n.at, age: ago(n.at, now), important: true,
        open: 'Open the notification'};
}

// ---------- privacy lights ----------

// What is in use, in the bar's order, with words for the list: [{id, label, icon, what, stop}]
// state: {mic: [app names] | true, camera: bool, location: [app names] | true, screen: 'recording' | 'sharing' | null}
export function lights(state = {}) {
    const names = v => (Array.isArray(v) ? v.filter(Boolean) : []);
    const out = [];
    const use = (v, id, label, icon, stop) => {
        if (!v || (Array.isArray(v) && !v.length && v !== true)) return;
        const apps = names(v);
        out.push({id, label, icon, what: apps.length ? apps.join(', ') : 'In use', stop});
    };
    use(state.mic, 'mic', 'Microphone', 'microphone-sensitivity-high-symbolic', 'Mute');
    use(state.camera, 'camera', 'Camera', 'camera-web-symbolic', null);
    use(state.location, 'location', 'Location', 'location-services-active-symbolic', 'Turn off');
    if (state.screen) out.push({id: 'screen', label: state.screen === 'recording' ? 'Screen recording' : 'Screen sharing',
        icon: 'screen-shared-symbolic', what: state.screen === 'recording' ? 'Recording the screen' : 'Sharing the screen',
        stop: 'Stop'});
    return out;
}
