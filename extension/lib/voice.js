// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Asking and hearing Mantiq, without GNOME (the Stage's page: index.html say() and the mic). Pure: tested in test/unit.

// The page's sentences for its voice (index.html:2231): up to . ! ? and Urdu's ۔ ؟
export function sentences(text) {
    const t = String(text ?? '');
    return (t.match(/[^.!?۔؟]+[.!?۔؟]*\s*/g) || [t]).map(p => p.trim()).filter(Boolean);
}

// The Stage's default voice rate (index.html:841)
export const RATE = 1.05;

// Raw 16 kHz mono 16-bit PCM out of a WAV file's bytes (what pw-record writes): the 'data' chunk. Raw input is
// returned as it is.
export function wavPcm(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const tag = (i, s) => String.fromCharCode(...b.subarray(i, i + 4)) === s;
    if (b.length < 12 || !tag(0, 'RIFF') || !tag(8, 'WAVE')) return b;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let i = 12;
    while (i + 8 <= b.length) {
        const size = dv.getUint32(i + 4, true);
        if (tag(i, 'data')) return b.subarray(i + 8, Math.min(b.length, i + 8 + size));
        i += 8 + size + (size % 2);
    }
    return new Uint8Array(0);
}

// Seconds of 16 kHz mono 16-bit PCM
export const pcmSeconds = pcm => pcm.length / 32000;

// What the world shows of an answer: {asked, say, details, at, go, view}; null when it is not for this screen
// (an answer to the browser or the phone stays there) or has nothing to say.
export function answerView(a, client) {
    if (!a || typeof a !== 'object' || a.client !== client) return null;
    const say = String(a.say ?? '').trim();
    const details = (Array.isArray(a.details) ? a.details : []).map(d => String(typeof d === 'string' ? d : d?.text ?? '')).filter(Boolean).slice(0, 8);
    if (!say && !details.length) return null;
    // what Mantiq checked for it ("plan doc read", "journal 11 Dec") and the whole answer, for Read all (as the Stage's page)
    const checked = (Array.isArray(a.checked) ? a.checked : []).map(c => String(c ?? '').trim()).filter(Boolean).slice(0, 6);
    return {asked: String(a.asked ?? ''), say, details, at: a.at || 0, quiet: !!a.quiet,
        go: a.go ? String(a.go) : null, view: a.view ?? null, checked, full: String(a.full ?? '').slice(0, 8000), wake: !!a.wake};
}
