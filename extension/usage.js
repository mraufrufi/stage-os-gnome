// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Writes the week-of-use log to ~/.local/state/stage-world/usage.jsonl (XDG state folder). Local only: nothing
// here opens a network connection. Off with the `usage-log` setting.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {MAX_BYTES, usageLine} from './lib/usage.js';

export class UsageLog {
    constructor(settings) {
        this._settings = settings;
        this.dir = GLib.build_filenamev([GLib.get_user_state_dir(), 'stage-world']);
        this.path = GLib.build_filenamev([this.dir, 'usage.jsonl']);
        this._queue = [];
        this._writing = false;
    }

    record(type, data) {
        if (!this._settings.get_boolean('usage-log')) return;
        const line = usageLine(type, data);
        if (!line) return;
        this._queue.push(`${line}\n`);
        this._flush();
    }

    // one write at a time, in order; a failed write is dropped (the log must never disturb the desktop)
    async _flush() {
        if (this._writing) return;
        this._writing = true;
        try {
            while (this._queue.length) {
                const text = this._queue.splice(0).join('');
                try {
                    GLib.mkdir_with_parents(this.dir, 0o700);
                    const file = Gio.File.new_for_path(this.path);
                    this._rotate(file);
                    const out = await file.append_to_async(Gio.FileCreateFlags.PRIVATE, GLib.PRIORITY_LOW, null);
                    await out.write_bytes_async(new GLib.Bytes(new TextEncoder().encode(text)), GLib.PRIORITY_LOW, null);
                    await out.close_async(GLib.PRIORITY_LOW, null);
                } catch (e) {
                    console.warn(`stage-world: usage log: ${e.message}`);
                }
            }
        } finally {
            this._writing = false;
        }
    }

    _rotate(file) {
        try {
            const info = file.query_info('standard::size', Gio.FileQueryInfoFlags.NONE, null);
            if (info.get_size() < MAX_BYTES) return;
            file.move(Gio.File.new_for_path(GLib.build_filenamev([this.dir, 'usage.1.jsonl'])),
                Gio.FileCopyFlags.OVERWRITE, null, null);
        } catch {}
    }
}

Gio._promisify(Gio.File.prototype, 'append_to_async');
Gio._promisify(Gio.OutputStream.prototype, 'write_bytes_async');
Gio._promisify(Gio.OutputStream.prototype, 'close_async');
