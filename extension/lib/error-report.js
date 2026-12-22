// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// What one error report holds (Controxity's signals API, POST /api/v1/signals): the kind of error and where in Stage
// OS's own code it happened. Never the message, a file outside Stage OS beyond its last two path parts, or a name.
export const PENDING = 'pub_PENDING';
export const CONTROXITY = 'https://controxity.invoxity.com';
const LOCAL = /^http:\/\/127\.0\.0\.1:\d+$/;   // tests only (the fake endpoint)
const NAME = /[^\w.$<>\-[\]]/g;
const FRAME = /^(.*?)@(.+):(\d+):(\d+)$/;

// GJS stack lines (fn@file:line:col, innermost first) as 'file:line:col:fn', innermost LAST, at most 40
export function frames(stack, root, user = '') {
    const base = String(root ?? '').replace(/\/+$/, '');
    return String(stack ?? '').split('\n').map(l => l.trim().match(FRAME)).filter(Boolean).map(([, fn, file, line, col]) => {
        file = file.replace(/^(file|resource):\/\//, '');
        if (base && file.startsWith(`${base}/`)) file = file.slice(base.length + 1);
        else file = file.split('/').filter(Boolean).slice(-2).map(p => (user && p === user ? '~' : p)).join('/');
        return `${file}:${line}:${col}:${(fn || 'anonymous').replace(NAME, '_').slice(-120)}`;
    }).reverse().slice(-40);
}

export function signal(e, where, {root, user, os}) {
    return {type: 'error', exception: String(e?.name || 'Error').replace(NAME, '_').slice(0, 80),
        frames: frames(e?.stack, root, user), count: 1, ...(where ? {where: String(where).replace(/[^\w./$-]/g, '_').slice(0, 80)} : {}),
        runtime: 'gnome-shell 50', os: os || 'Linux'};
}

// where reports go, or null: nothing is sent with the pending key; a local address (tests) uses a test key
export function target(url, key) {
    if (url && LOCAL.test(url)) return {url: `${url}/api/v1/signals`, key: 'pub_local_test'};
    if (!key || key === PENDING || !/^pub_/.test(key)) return null;
    return {url: `${CONTROXITY}/api/v1/signals`, key};
}
