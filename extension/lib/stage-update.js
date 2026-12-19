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
        return {version, url, kind};
    }
    return null;
}

// what to tell the user: the newer one, unless it is the one the user said Not now to
export function updateToShow(latest, running, skipped = '') {
    if (!latest || compareVersions(latest.version, running) !== 1) return null;
    return {...latest, quiet: latest.version === skipped};
}
