// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// What the installed copy says about itself (its VERSION file, written by tools/package.sh or tools/release.sh)
// A release:      "Stage OS 1.0.0 · commit ab06be7 (17 Dec 2026 13:00)"
// A test build:   "Build 24 · commit ab06be7 (13 Dec 2026 01:00) · what is new"
import {_, fmt} from './i18n.js';

export function buildVersion(text) {
    const t = String(text ?? '').trim();
    const r = /^Stage OS (\d+\.\d+\.\d+) · commit ([0-9a-f]{4,40}) \(([^)]{1,40})\)/.exec(t);
    if (r) return {version: r[1], build: null, commit: r[2], date: r[3], line: `${r[1]} · ${r[3]} · ${r[2]}`};
    const m = /^Build (\d+) · commit ([0-9a-f]{4,40}) \(([^)]{1,40})\)/.exec(t);
    if (!m) return null;
    // Translators: Settings › About: a test build of Stage OS; {n} is its number, {date} when it was built, {commit} its git commit
    return {version: null, build: Number(m[1]), commit: m[2], date: m[3], line: fmt(_('Build {n} · {date} · {commit}'), {n: m[1], date: m[3], commit: m[2]})};
}
