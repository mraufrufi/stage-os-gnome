// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Focus modes and privacy lights, without GNOME. Pure: no GNOME imports, tested in test/unit.
//
// A focus mode is Do Not Disturb with a purpose (the template's js/shell/focusmode.js): it holds banners back except
// from the apps it lets through; what was held back is counted, and when the mode ends one notification says what
// came ("While you were in Work: 4"). Critical notifications always come through, as in GNOME.
import {ago} from './stage.js';
import {_, ngettext, N_, fmt} from './i18n.js';

// id -> label, what it does, which apps it lets through (null: everything; [] nothing; 'work': the work list),
// how long it lasts by itself (minutes, 0 = until turned off), and GNOME switches it sets while it is on (put back
// as they were when it ends: the template's modes with Undo). The template's Normal is Off, Focus is Do Not
// Disturb, Night is Sleep. label and sub are shown with _(…).
export const MODES = {
    // Translators: a focus mode: none is on (banners show as usual)
    off: {label: N_('Off'), sub: N_('Banners show as usual'), allow: null, minutes: 0},
    dnd: {label: N_('Do Not Disturb'), sub: N_('No banners; critical ones still come through'), allow: [], minutes: 0},
    // Translators: a focus mode's name: working (only the work apps' banners come through)
    work: {label: N_('Work'), sub: N_('Only the apps on the work list'), allow: 'work', minutes: 0},
    // Translators: a focus mode's name: in a meeting
    meeting: {label: N_('Meeting'), sub: N_('No banners for an hour; microphone and sound on, sound at 50 %'), allow: [],
        minutes: 60, switches: {micMuted: false, muted: false, volume: 50}},
    // Translators: a focus mode's name: showing the screen to others
    presenting: {label: N_('Presenting'), sub: N_('Nothing pops up; the screen stays on, full bright, night light off'),
        allow: [], minutes: 0, switches: {awake: true, brightness: 100, nightLight: false}},
    // Translators: a focus mode's name: travelling (saves battery)
    travel: {label: N_('Travel'), sub: N_('Saves battery: Power Saver, dimmer, Bluetooth off; banners as usual'), allow: null,
        minutes: 0, switches: {power: 'power-saver', brightness: 60, bluetooth: false}},
    // Translators: a focus mode's name: sleeping (nothing comes through)
    sleep: {label: N_('Sleep'), sub: N_('Nothing until you end it; dark, warm, quiet'), allow: [], minutes: 0,
        switches: {dark: true, nightLight: true, volume: 25}},
    // Translators: a focus mode's name: praying (20 minutes without notifications)
    prayer: {label: N_('Prayer'), sub: N_('Nothing for 20 minutes, then it ends by itself'), allow: [], minutes: 20},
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
    const parts = [_(MODES[mode].label)];
    const left = Math.max(1, Math.ceil((until - now) / 60e3));
    // Translators: the time a focus mode has left, on the bar's focus chip ("Prayer · 12 min"); min is minutes
    if (until > now) parts.push(fmt(ngettext('{n} min', '{n} min', left), {n: left}));
    if (held) parts.push(String(held));
    return parts.join(' · ');
}

// What came while the mode was on, as one notification: null when nothing came.
// held: [{app}] in the order they came.
export function summary(mode, held) {
    if (!held.length) return null;
    const apps = [];
    for (const h of held) if (h.app && !apps.includes(h.app)) apps.push(h.app);
    const label = _((MODES[mode] ?? MODES.dnd).label);
    let body = apps.slice(0, 3).join(', ');
    // Translators: who sent notifications during a focus mode: {apps} are up to three app names, {n} how many more
    if (apps.length > 3) body = fmt(ngettext('{apps} and {n} more', '{apps} and {n} more', apps.length - 3), {apps: body, n: apps.length - 3});
    // Translators: a notification when a focus mode ends: {mode} is the mode's name, {n} how many notifications came
    return {title: fmt(_('While you were in {mode}: {n}'), {mode: label, n: held.length}), body: body || _('Notifications')};
}

// ---------- critical notifications in Needs you ----------

// A critical notification as a card for the world's Needs you, like the Stage's: n: {key, app, title, body, at}.
// Its id starts with "n:" so a click opens the notification, not the Stage.
export function criticalCard(n, now = Date.now()) {
    const body = String(n.body ?? '').replace(/\s+/g, ' ').trim();
    // Translators: a critical notification shown as a card in Needs you: its title when it has none, and the line
    // above it ("Critical · Battery"); {app} is who sent it, System when nobody is named
    return {id: `n:${n.key}`, kind: 'critical', title: n.title || _('Critical'), lines: body ? [body] : [],
        eye: fmt(_('Critical · {app}'), {app: n.app || _('System')}), at: n.at, age: ago(n.at, now), important: true,
        open: _('Open the notification')};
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
        // Translators: a privacy light's list: the microphone, camera or location is in use, by an app not named
        out.push({id, label, icon, what: apps.length ? apps.join(', ') : _('In use'), stop});
    };
    // Translators: a privacy light's button: mute the microphone (a verb)
    use(state.mic, 'mic', _('Microphone'), 'microphone-sensitivity-high-symbolic', _('Mute'));
    use(state.camera, 'camera', _('Camera'), 'camera-web-symbolic', null);
    // Translators: a privacy light's button: turn location services off
    use(state.location, 'location', _('Location'), 'location-services-active-symbolic', _('Turn off'));
    if (state.screen) out.push({id: 'screen', label: state.screen === 'recording' ? _('Screen recording') : _('Screen sharing'),
        icon: 'screen-shared-symbolic', what: state.screen === 'recording' ? _('Recording the screen') : _('Sharing the screen'),
        // Translators: a privacy light's button: stop recording or sharing the screen (a verb)
        stop: _('Stop')});
    return out;
}
