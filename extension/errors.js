// controxity-sdk
// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Error reports to Controxity (Invoxity's error service), only while Settings › Privacy › Send error reports is on
// (send-error-reports, off by default). What goes: lib/error-report.js. Queued, sent every 60 s or at 50; a failed
// send is dropped. The key below can only post errors. Once per version it also says "this copy is up on version X"
// (sayUp, Controxity 1.187: installed copies counted per version): the version and a random install id, nothing else.
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {setReporter} from './lib/guard.js';
import {signal, target, PENDING} from './lib/error-report.js';

const KEY = PENDING;   // git keeps PENDING (sends nothing); tools/controxity-key.sh builds the send-only pub_ key in

let session = null, queue = [], timer = 0, to = null, version = '', ctx = null;

export function start(extension, url = '') {
    if (session) return;
    to = target(url, KEY);
    if (!to) return;
    version = String(extension.metadata['version-name'] ?? extension.metadata.version ?? '');
    ctx = {root: extension.path, user: GLib.get_user_name(), os: GLib.get_os_info('PRETTY_NAME') || 'Linux'};
    session = new Soup.Session({timeout: 10});
    timer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 60, () => {flush(); return GLib.SOURCE_CONTINUE;});
    setReporter(captureError);
    sayUp();
}

// "I'm up on this version": POST /api/v1/started {version, install}, once per version. The install id is random, made
// here once and kept in the user's data folder (it survives updates); Controxity keeps only a one-way hash of it.
// The version is remembered only after a 200, so a failed send is tried again at the next start.
function sayUp() {
    if (!session || !version) return;
    const file = GLib.build_filenamev([GLib.get_user_data_dir(), 'controxity',
        `${GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, to.key, -1).slice(0, 16)}.json`]);
    let seen = {};
    try {
        seen = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(file)[1])) || {};
    } catch {}
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(String(seen.install || ''))) seen = {install: GLib.uuid_string_random().replaceAll('-', '')};
    if (seen.version === version) return;   // said already
    const msg = Soup.Message.new('POST', to.url.replace(/\/api\/v1\/signals$/, '/api/v1/started'));
    msg.request_headers.append('Authorization', `Bearer ${to.key}`);
    msg.set_request_body_from_bytes('application/json',
        new GLib.Bytes(new TextEncoder().encode(JSON.stringify({version, install: seen.install}))));
    session.send_and_read_async(msg, GLib.PRIORITY_LOW, null, (s, r) => {
        try {
            s.send_and_read_finish(r);
            if (msg.get_status() !== 200) return;   // tried again at the next start
            GLib.mkdir_with_parents(GLib.path_get_dirname(file), 0o700);
            GLib.file_set_contents(file, JSON.stringify({install: seen.install, version}));
        } catch {}
    });
}

export function stop() {
    setReporter(null);
    flush();
    if (timer) GLib.source_remove(timer);
    timer = 0;
    session = null;
    queue = [];
}

export const running = () => !!session;

export function captureError(e, where = '') {
    if (!session) return;
    queue.push(signal(e, where, ctx));
    if (queue.length >= 50) flush();
}

export function flush() {
    if (!session || !queue.length) return;
    const msg = Soup.Message.new('POST', to.url);
    msg.request_headers.append('Authorization', `Bearer ${to.key}`);
    msg.set_request_body_from_bytes('application/json',
        new GLib.Bytes(new TextEncoder().encode(JSON.stringify({version, signals: queue.splice(0)}))));
    session.send_and_read_async(msg, GLib.PRIORITY_LOW, null, (s, r) => {
        try {
            s.send_and_read_finish(r);
        } catch {
            // dropped
        }
    });
}
