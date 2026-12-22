// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The host bridge for Mantiq's pages in Stage OS's window (the Stage contract, section 5; Mantiq's session, 16 Dec):
// the page calls window.stageOS.go(target), .close() or .openExternal(url) and falls back to its own behaviour when
// stageOS is missing. Pure: what the page may ask, checked here (the page is local, still nothing else gets through).

export const BRIDGE_VERSION = 1;
// a card (id, or id:k for one item of a gallery or video), or a place: @home, @needs, @memory, ...
const CARD = /^[\w-]{1,40}(:\d{1,3})?$/;
const PLACE = /^@[a-z][a-z-]{0,23}$/;

// The script the window puts in the page before its own: window.stageOS, and window.close() through it.
export const BRIDGE_SCRIPT = `(() => {
    const post = m => { try { window.webkit.messageHandlers.stageos.postMessage(JSON.stringify(m)); } catch {} };
    const api = Object.freeze({
        version: ${BRIDGE_VERSION},
        go: target => post({go: String(target ?? '')}),
        close: () => post({close: true}),
        openExternal: url => post({open: String(url ?? '')}),
    });
    Object.defineProperty(window, 'stageOS', {value: api, writable: false, configurable: false});
    window.close = () => api.close();
})();`;

// A message from the page: {kind: 'close'} | {kind: 'go', target} | {kind: 'open', url} | null (refused).
// 'close' (a bare string) is what window.close() sent before the bridge.
export function readBridgeMessage(raw) {
    if (raw === 'close') return {kind: 'close'};
    let m;
    try {
        m = JSON.parse(String(raw ?? ''));
    } catch {
        return null;
    }
    if (!m || typeof m !== 'object') return null;
    if (m.close === true) return {kind: 'close'};
    if (typeof m.go === 'string') {
        const target = m.go.trim();
        return CARD.test(target) || PLACE.test(target) ? {kind: 'go', target} : null;
    }
    if (typeof m.open === 'string') {
        const url = m.open.trim();
        // the web only, never this Stage (it opens in the window itself) or files, scripts and other schemes
        if (url.length > 2000 || !/^https?:\/\/[^\s/]+/i.test(url)) return null;
        if (/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(url)) return null;
        return {kind: 'open', url};
    }
    return null;
}

// What the window prints for Stage OS to act on (one line on its standard output), and how Stage OS reads it.
export const goLine = target => `stageos-go ${target}`;
export function readGoLine(line) {
    const m = /^stageos-go (\S+)$/.exec(String(line ?? '').trim());
    return m && (CARD.test(m[1]) || PLACE.test(m[1])) ? m[1] : null;
}
