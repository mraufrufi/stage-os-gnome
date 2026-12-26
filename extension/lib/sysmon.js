// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The system monitor's arithmetic (the user, 16 Dec: "add system monitor widget", on the bar in his B style or as a card
// in the world): what /proc and /sys say, turned into the figures shown. No GNOME imports, so the unit tests run it.
import {_, fmt} from './i18n.js';

// /proc/stat's first line: the CPU's time so far, busy and in all
export function parseStat(text) {
    const line = String(text).split('\n').find(l => l.startsWith('cpu '));
    if (!line) return null;
    const n = line.trim().split(/\s+/).slice(1).map(Number);
    const idle = (n[3] ?? 0) + (n[4] ?? 0);   // idle + iowait
    const total = n.slice(0, 8).reduce((a, b) => a + (b || 0), 0);   // without guest time (counted in user already)
    return {idle, total};
}

// busy share between two readings, 0..100
export function cpuPercent(prev, cur) {
    if (!prev || !cur) return 0;
    const dt = cur.total - prev.total, di = cur.idle - prev.idle;
    if (dt <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round(100 * (dt - di) / dt)));
}

// /proc/meminfo: total and used (what is not available), in bytes
export function parseMeminfo(text) {
    const kb = k => Number((new RegExp(`^${k}:\\s+(\\d+)`, 'm').exec(text) ?? [])[1] ?? NaN) * 1024;
    const total = kb('MemTotal'), avail = kb('MemAvailable');
    if (!(total > 0) || !(avail >= 0)) return null;
    return {total, used: total - avail};
}

// /proc/net/dev: bytes received and sent by all devices but the loopback and virtual bridges
export function parseNetDev(text) {
    let rx = 0, tx = 0;
    for (const line of String(text).split('\n').slice(2)) {
        const m = /^\s*([^:]+):\s*(.*)$/.exec(line);
        if (!m) continue;
        const dev = m[1].trim();
        if (dev === 'lo' || /^(docker|veth|br-|virbr)/.test(dev)) continue;
        const f = m[2].trim().split(/\s+/).map(Number);
        rx += f[0] || 0;
        tx += f[8] || 0;
    }
    return {rx, tx};
}

// bytes a second between two readings ms apart
export function rate(prev, cur, ms) {
    if (!prev || !cur || !(ms > 0)) return {rx: 0, tx: 0};
    return {rx: Math.max(0, (cur.rx - prev.rx) * 1000 / ms), tx: Math.max(0, (cur.tx - prev.tx) * 1000 / ms)};
}

// the processor's temperature from the thermal zones (type, temp in m°C): the package if there is one
export function pickTemp(zones) {
    const ok = zones.filter(z => Number.isFinite(z.temp) && z.temp > 0);
    const z = ok.find(x => x.type === 'x86_pkg_temp') ?? ok.find(x => /cpu|k10temp|coretemp|soc/i.test(x.type)) ?? ok[0];
    return z ? Math.round(z.temp / 1000) : null;
}

// "20.1" GB style: one decimal under 100, none above
export function gb(bytes) {
    const g = bytes / 1e9;
    return g >= 100 ? String(Math.round(g)) : g.toFixed(1);
}

// "1.2M", "40K", "0": short, for a rate a second
export function shortRate(bps) {
    if (bps >= 1e9) return `${(bps / 1e9).toFixed(1)}G`;
    if (bps >= 1e6) return `${(bps / 1e6).toFixed(1)}M`;
    if (bps >= 1e3) return `${Math.round(bps / 1e3)}K`;
    return '0';
}

// running out: the same red as the low battery (amber stays for needs-you)
export const DISK_LOW = 90;   // % used
export const MEM_LOW = 90;

// what is shown, from one sample
export function view(s) {
    const memPct = s.mem ? Math.round(100 * s.mem.used / s.mem.total) : null;
    const diskPct = s.disk ? Math.round(100 * (s.disk.size - s.disk.free) / s.disk.size) : null;
    return {
        cpu: s.cpu ?? 0,
        temp: s.temp ?? null,
        memPct,
        mem: s.mem ? `${gb(s.mem.used)} / ${gb(s.mem.total)} GB` : '—',
        memLow: memPct !== null && memPct >= MEM_LOW,
        diskPct,
        // Translators: the system monitor: the free space on the disk; {size} is a number ("20.1"), GB gigabytes
        disk: s.disk ? fmt(_('{size} GB left'), {size: gb(s.disk.free)}) : '—',
        diskLow: diskPct !== null && diskPct >= DISK_LOW,
        down: shortRate(s.net?.rx ?? 0),
        up: shortRate(s.net?.tx ?? 0),
    };
}

// where it shows: off, on the bar or as a card in the world
export const PLACES = ['off', 'bar', 'card'];
export const placeOf = v => (PLACES.includes(v) ? v : 'off');
