// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Is there a newer Stage OS? (18 Dec: "the only need is to show the user an update is available"). Pure rules, tested
// in test/unit: the shop's answer read safely, versions compared. Stage OS never installs itself: the user downloads
// the file the shop names, opens it, then logs out and in.

const VERSION_RE = /^[0-9]+(?:\.[0-9]+){0,3}(?:-[0-9A-Za-z.]{1,20})?$/;

// "1.2.10" > "1.2.9"; a release is newer than its own pre-release ("1.3.0" > "1.3.0-beta"); null when not a version
export function compareVersions(a, b) {
    a = String(a ?? '').trim(); b = String(b ?? '').trim();
    if (!VERSION_RE.test(a) || !VERSION_RE.test(b)) return null;
    const [an, ap = ''] = a.split(/-(.*)/s), [bn, bp = ''] = b.split(/-(.*)/s);
    const x = an.split('.').map(Number), y = bn.split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const d = (x[i] ?? 0) - (y[i] ?? 0);
        if (d) return Math.sign(d);
    }
    if (ap === bp) return 0;
    if (!ap) return 1;
    if (!bp) return -1;
    return ap < bp ? -1 : 1;
}

// GET <shop>/api/v1/latest/stage-os: {product, version, deb: {version, url, sha256}, zip: {...}}. The file to download:
// the .deb when there is one, else the zip; only from the shop itself, under /download/. Null for anything else.
export function readLatest(data, base) {
    if (!data || typeof data !== 'object' || data.product !== 'stage-os' || !base) return null;
    for (const kind of ['deb', 'zip']) {
        const f = data[kind];
        if (!f || typeof f !== 'object') continue;
        const version = String(f.version ?? data.version ?? '');
        const url = String(f.url ?? '');
        if (!VERSION_RE.test(version)) continue;
        if (!url.toLowerCase().startsWith(`${String(base).toLowerCase()}/download/`) || /[\s"'<>]/.test(url) || url.length > 300) continue;
        const sha256 = /^[0-9a-f]{64}$/i.test(String(f.sha256 ?? '')) ? String(f.sha256).toLowerCase() : null;
        return {version, url, kind, sha256, notes: readNotes(data.notes)};
    }
    return null;
}

// Where to ask (21 Dec): the update-channel key, Settings › Privacy › Beta testing. 'staging' asks for the build under
// test before everyone else (the shop answers the release when staging is empty); anything else, the normal release.
export function latestUrl(base, channel = '') {
    const url = `${base}/api/v1/latest/stage-os`;
    return String(channel ?? '').trim() === 'staging' ? `${url}?channel=staging` : url;
}

// what to tell the user: the newer one, unless it is the one the user said Not now to
export function updateToShow(latest, running, skipped = '') {
    if (!latest || compareVersions(latest.version, running) !== 1) return null;
    return {...latest, quiet: latest.version === skipped};
}

// What's new (19 Dec: the update bar scrolls them): 1 to 6 short plain lines from the shop's answer; anything else, none.
export function readNotes(notes) {
    if (!Array.isArray(notes)) return [];
    return notes.filter(n => typeof n === 'string')
        .map(n => n.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim())
        .filter(n => n.length > 0 && n.length <= 90).slice(0, 6);
}

// The file name the download is saved as, from its url: "stage-os_1.2.23_all.deb"; never a path
export function fileName(url, version, kind) {
    const last = String(url ?? '').split('?')[0].split('/').pop() ?? '';
    const safe = /^[A-Za-z0-9._-]{1,80}$/.test(last) && !last.startsWith('.') ? last : 'stage-os';
    const ext = kind === 'deb' ? '.deb' : '.zip';
    if (safe.endsWith(ext)) return safe;
    return `${safe.replace(/\.(deb|zip)$/, '')}-${version}${ext}`;
}

// Where the update bar sits: as wide as the bar less `inset` each side, its lower `overlap` px behind the bar's top
// edge (or under a bar at the top of the screen, behind its bottom edge). bar, monitor: {x, y, w, h} / {y, h}
export function stripRect({bar, monitor, h = 40, inset = 18, overlap = 8, folded = false, line = 8}) {
    const x = Math.round(bar.x + inset), w = Math.max(0, Math.round(bar.w - 2 * inset));
    const top = bar.y - monitor.y < monitor.h / 2;   // the bar at the top of the screen
    const show = folded ? line + overlap : h;
    const y = top ? Math.round(bar.y + bar.h - overlap) : Math.round(bar.y - show + overlap);
    return {x, y, w, h: show, below: top};
}
