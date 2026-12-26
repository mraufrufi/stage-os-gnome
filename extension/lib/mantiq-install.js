// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Installing Mantiq from Stage OS (the user's words: "download will be gnome extension. then when user enters mantiq
// key there should be an automatic system to download mantiq and install"). The rules, pure and tested in test/unit;
// stage/installer.js does the work. Contract with the shop (account.invoxity.com), kept by Mantiq's session:
//   POST <shop>/api/v1/download {key, product: 'mantiq', platform: 'ubuntu'}
//     200 {version, file, size, sha256, url, sig}   403/404 {error, line}
//   sig: base64 of the ed25519 signature over the .tar.gz bytes, made with Mantiq's release key, which is kept offline
//   (never on the shop). Stage OS carries the public key (keys/mantiq-release.pem) and runs nothing unsigned.
//   the url (on the shop, 15 minutes) gives one .tar.gz with one folder mantiq/; mantiq/install.sh runs without sudo
//   and prints one JSON line per step: {step, progress, line}; the last is {step: 'done'} or {step: 'failed', line}.

import {_, fmt} from './i18n.js';

export const SHOP = 'https://account.invoxity.com';
export const MAX_BYTES = 2 * 1024 ** 3;   // a package bigger than this is not Mantiq's

// The shop's address: https, or (only for the tests) a shop on this computer
export function shopBase(setting) {
    const s = String(setting || SHOP).trim().replace(/\/+$/, '');
    if (/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(s)) return s;
    if (/^http:\/\/127\.0\.0\.1:\d+$/.test(s)) return s;
    return null;
}

// The shop's answer to the download request: the package, or null when it is not one
export function readPackage(data, base) {
    if (!data || typeof data !== 'object') return null;
    const sha = String(data.sha256 ?? '').toLowerCase();
    const size = Number(data.size);
    const url = String(data.url ?? '');
    const sig = String(data.sig ?? '');
    if (!/^[0-9a-f]{64}$/.test(sha) || !Number.isInteger(size) || size <= 0 || size > MAX_BYTES) return null;
    if (!/^[A-Za-z0-9+/]{86}==$/.test(sig)) return null;   // 64 bytes: an ed25519 signature
    // the file comes from the shop itself, nowhere else
    // (no URL class here: GNOME Shell's JavaScript does not have one) the scheme, host and port must be the shop's
    const m = /^(https?:\/\/[^/?#\s]+)(\/[^\s]*)$/.exec(url);
    if (!m || m[1].toLowerCase() !== String(base).toLowerCase() || !m[2].startsWith('/dl/')) return null;
    return {version: String(data.version ?? '').slice(0, 40), file: String(data.file ?? '').slice(0, 120), size, sha256: sha, url, sig};
}

// A refusal from the shop, in words for the user
export function refusalLine(status, data) {
    const line = typeof data?.line === 'string' ? data.line.trim().slice(0, 240) : '';
    if (line) return line;
    if (status === 403) return _('This key is not valid for Mantiq.');
    if (status === 404) return _('Mantiq is not ready to download yet. Try again later.');
    return fmt(_('The shop did not answer as expected (HTTP {status}). Try again later.'), {status});
}

// The package's file names (tar -tzf): only inside mantiq/, never above it or absolute
export function safeNames(names) {
    if (!names.length) return false;
    return names.every(n => {
        const p = n.replace(/^\.\//, '');
        return (p === 'mantiq/' || p.startsWith('mantiq/')) && !p.split('/').includes('..') && !p.startsWith('/');
    }) && names.some(n => n.replace(/^\.\//, '') === 'mantiq/install.sh');
}

// One line from install.sh: {step, progress, line}, or null for anything else (it is not shown)
export function readStep(text) {
    let d;
    try { d = JSON.parse(String(text).trim()); } catch { return null; }
    if (!d || typeof d !== 'object' || typeof d.step !== 'string') return null;
    const p = Number(d.progress);
    return {step: d.step.slice(0, 40), progress: Number.isFinite(p) ? Math.max(0, Math.min(100, p)) : null,
        line: typeof d.line === 'string' ? d.line.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 240) : null};
}

// How far the whole install is, 0-100: asking 0-5, downloading 5-45, checking and unpacking 45-50, install.sh 50-100
export function overall(phase, part = 0) {
    const f = Math.max(0, Math.min(1, part));
    switch (phase) {
    case 'asking': return 2;
    case 'downloading': return Math.round(5 + 40 * f);
    case 'checking': return 46;
    case 'unpacking': return 48;
    case 'installing': return Math.round(50 + 50 * f);
    case 'starting': case 'done': return 100;
    default: return 0;
    }
}
