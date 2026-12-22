// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Every callback Stage OS gives GNOME runs through guard(area, fn) (tools/guard-callbacks.mjs adds it): an error is
// logged as before and, when Settings › Privacy › Send error reports is on, reported (errors.js sets the reporter).
// No GNOME imports here: lib/ also runs under Node for the unit tests.
let reporter = null;

export function setReporter(fn) {
    reporter = fn ?? null;
}

export function capture(e, area = '') {
    try {
        reporter?.(e, area);
    } catch {
        // a report never breaks Stage OS
    }
}

const log = (e, area) => (globalThis.logError ?? console.error)(e, `stage-world: ${area}`);

export function guard(area, fn) {
    if (typeof fn !== 'function') return fn;
    return function (...args) {
        try {
            const r = fn.apply(this, args);
            // an async callback: its rejection is reported too
            if (r && typeof r.then === 'function' && typeof r.catch === 'function')
                return r.catch(e => {capture(e, area); log(e, area);});
            return r;
        } catch (e) {
            capture(e, area);
            log(e, area);
            return undefined;
        }
    };
}
