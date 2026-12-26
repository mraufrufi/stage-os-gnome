// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Stage OS's words in the user's language (22 Dec 2026: "now add languages … all language"). The language is
// GNOME's own (the session's locale); the translations are gettext catalogues in locale/<lang>/LC_MESSAGES/
// stage-world.mo, bound by GNOME Shell from metadata.json's gettext-domain when the extension is constructed (after
// its modules are imported: so nothing is translated at import time, only when shown). This file has no GNOME imports, so the
// pure lib/ modules and their unit tests (node) use it too: until extension.js hands it GJS's gettext, every
// string is its English source.
//
// The rules for code (docs/languages.md has them in full):
// - _('Open in Files') for a string the user sees; never for what goes to Mantiq, the Stage, logs or settings keys.
// - fmt(_('{name} can be unplugged'), {name}) for a string with values: named holes, whole sentences.
// - ngettext('{n} window', '{n} windows', n) for counts, then fmt(…, {n}).
// - pgettext('verb', 'Open') where one English word means two things.
// - N_('…') marks a string in a table built at import time; translate it with _() where it is shown.
export const DOMAIN = 'stage-world';

let backend = null;
// strings asked for before extension.js handed over gettext: translated at import time, so never translated
// (rule 4 in docs/languages.md); test/e2e-languages.mjs checks it stays empty in the shell
export const early = new Set();

// extension.js calls this once with GLib (dgettext, dngettext, dpgettext2), as GNOME's own extension gettext does
let handed = false;
export function useGettext(gettext) {
    backend = gettext ?? null;
    handed = true;
}

export function _(s) {
    if (!backend || !s) {
        if (s && !handed) early.add(s);
        return s;
    }
    try {
        return backend.dgettext(DOMAIN, s);
    } catch {
        return s;
    }
}

export function ngettext(one, many, n) {
    if (!backend) return n === 1 ? one : many;
    try {
        return backend.dngettext(DOMAIN, one, many, n);
    } catch {
        return n === 1 ? one : many;
    }
}

// a context for words that mean two things in English; the catalogue key is context\u0004msgid, as gettext's
export function pgettext(context, s) {
    if (!backend) return s;
    try {
        if (backend.dpgettext2) return backend.dpgettext2(DOMAIN, context, s);
        const key = `${context}\u0004${s}`, t = backend.dgettext(DOMAIN, key);
        return t === key ? s : t;
    } catch {
        return s;
    }
}

export const N_ = s => s;

// named holes: fmt('{name} can be unplugged', {name: 'SANDISK'}); a hole with no value stays as written
export function fmt(s, values = {}) {
    return String(s).replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(values, k) ? String(values[k]) : m));
}

// right-to-left languages (Urdu, Arabic, Persian, Hebrew, …): GNOME mirrors its own layouts by itself
export function isRtlLocale(lang) {
    return /^(ar|ur|fa|he|ug|ckb|ps|sd|yi|dv)(?:[_@.]|$)/.test(lang ?? '');
}

// Scripts whose letters join or stack (Arabic, the Indic scripts, Thai, Lao, Khmer, …): spaced-out small caps
// (letter-spacing) pull them apart, so the stylesheet drops it under .stage-joined
export function isJoinedScript(lang) {
    return isRtlLocale(lang) || /^(hi|bn|mr|ne|gu|pa|ta|te|kn|ml|or|as|si|sat|th|lo|km|my|bo|dz|mai|kok|sa)(?:[_@.]|$)/.test(lang ?? '');
}

// Dates in the user's language. English keeps Stage OS's own British wording (Tuesday 22 December), exactly as
// before; other languages use Intl (GJS and node both have it) with the session's language.
const EN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
    'November', 'December'];
let locale = 'en-GB';

// GNOME's language name (de_DE.UTF-8, sr@latin, pt_BR) as a BCP 47 tag for Intl (de-DE, sr-Latn, pt-BR)
export function bcp47(name) {
    const m = /^([a-z]{2,3})(?:_([A-Z]{2}))?(?:\.[^@]*)?(?:@(\w+))?$/.exec(name ?? '');
    if (!m || m[1] === 'C' || m[1] === 'en') return 'en-GB';
    const script = {latin: 'Latn', cyrillic: 'Cyrl'}[m[3]];
    return [m[1], script, m[2]].filter(Boolean).join('-') + (m[3] === 'valencia' ? '-valencia' : '');
}

// extension.js: setLanguage(GLib.get_language_names()[0]); the tests may set one too
export function setLanguage(name) {
    locale = bcp47(name);
}

export const isEnglish = () => locale.startsWith('en');
export const dateLocale = () => locale;

function intl(d, options) {
    try {
        return new Intl.DateTimeFormat(locale, options).format(d);
    } catch {
        return new Intl.DateTimeFormat('en-GB', options).format(d);
    }
}

// 'long' Tuesday, 'short' Tue
export function weekdayName(d, width = 'long') {
    if (isEnglish()) return width === 'long' ? EN_DAYS[d.getDay()] : EN_DAYS[d.getDay()].slice(0, 3);
    return intl(d, {weekday: width});
}

// 'long' December, 'short' Dec: the month on its own (a date with a day in it: dateText)
export function monthName(d, width = 'long') {
    if (isEnglish()) return width === 'long' ? EN_MONTHS[d.getMonth()] : EN_MONTHS[d.getMonth()].slice(0, 3);
    return intl(d, {month: width});
}

// a whole date in the language's own order and grammar (Dienstag, 22. Dezember); english() gives Stage OS's own
// English wording, so English stays exactly as it was
export function dateText(d, options, english) {
    if (isEnglish() && english) return english(d);
    return intl(d, options);
}
