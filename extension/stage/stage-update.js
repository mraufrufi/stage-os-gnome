// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// A newer Stage OS? (lib/stage-update.js has the rules.) About two minutes after log-in and then once a day, while
// "Check for Stage OS updates" is on (Settings › Privacy), Stage OS asks the shop GET /api/v1/latest/stage-os: no key,
// no name, nothing about the user. With Beta testing on (update-channel 'staging'), it asks ?channel=staging: the build
// under test, or the release when there is none. A newer one is shown, never installed: the user downloads and opens it.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup';

import {fileName, latestUrl, readLatest, updateToShow} from '../lib/stage-update.js';
import {shopBase} from '../lib/mantiq-install.js';
import {guard} from '../lib/guard.js';
import {_, fmt} from '../lib/i18n.js';

Gio._promisify(Soup.Session.prototype, 'send_and_read_async');
Gio._promisify(Soup.Session.prototype, 'send_async');
Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async');
Gio._promisify(Gio.OutputStream.prototype, 'write_bytes_async');
Gio._promisify(Gio.OutputStream.prototype, 'close_async');
Gio._promisify(Gio.File.prototype, 'replace_async');

const FIRST_S = 120, EVERY_S = 24 * 3600;

export class StageUpdate {
    constructor(settings, running, onChange) {
        this._settings = settings;
        this.running = running;
        this._onChange = onChange;
        this.available = null;   // {version, url, kind, sha256, notes, quiet}
        this.dl = null;          // the download (19 Dec, the update bar): {version, state: downloading|done|failed, got, total, path, why}
        this.downloadDir = null; // tests put it elsewhere; else the user's Downloads
        this.line = null;        // what the last Check now found, in words
        this._session = new Soup.Session({timeout: 20, user_agent: 'Stage OS'});
        settings.connectObject('changed::check-stage-updates', guard('stage/stage-update', () => this._schedule()),
            'changed::stage-update-skip', guard('stage/stage-update', () => this._recompute()),
            'changed::update-channel', guard('stage/stage-update', () => this._channelChanged()), this);
        this._schedule();
    }

    get on() {
        return this._settings.get_boolean('check-stage-updates');
    }

    _schedule() {
        if (this._timer) {GLib.source_remove(this._timer); this._timer = 0;}
        if (!this.on) {this._latest = null; this._recompute(); return;}
        let first = true;
        const tick = () => {
            this.check().catch(() => {});
            if (first) {
                first = false;
                this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, EVERY_S, guard('stage/stage-update', () => {this.check().catch(() => {}); return GLib.SOURCE_CONTINUE;}));
            }
            return GLib.SOURCE_REMOVE;
        };
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, FIRST_S, guard('stage/stage-update', tick));
    }

    // Beta testing turned on or off: what the other channel said no longer counts (a beta newer than the release must
    // not stay on offer once it is off); ask again at once, then on the usual timer
    _channelChanged() {
        this._latest = null;
        this._recompute();
        this._schedule();
        this.check().catch(() => {});
    }

    // asked now (the timer, or Check now in Settings): the newest version the shop names. Offline or a broken answer:
    // nothing shown, nothing changed
    async check() {
        if (!this.on || this._busy || !this.running) return this.available;
        const base = shopBase(this._settings.get_string('mantiq-shop-url'));
        if (!base) return this.available;
        this._busy = true;
        this.upToDate = false;
        try {
            const msg = Soup.Message.new('GET', latestUrl(base, this._settings.get_string('update-channel')));
            const bytes = await this._session.send_and_read_async(msg, GLib.PRIORITY_LOW, null);
            if (msg.get_status() !== 200) {this.line = _('The shop did not answer. Try again later.'); return this.available;}
            let data = null;
            try {data = JSON.parse(new TextDecoder().decode(bytes.get_data() ?? new Uint8Array()));} catch {}
            const latest = readLatest(data, base);
            if (!latest) {this.line = _('The shop\'s answer could not be read. Try again later.'); return this.available;}
            this._latest = latest;
            this._recompute();
            this.line = this.available ? null : fmt(_('Stage OS {version} is the newest.'), {version: this.running});
            this.upToDate = !this.available;
            return this.available;
        } catch {
            this.line = _('The shop is not reached. Check the internet connection.');
            return this.available;
        } finally {
            this._busy = false;
            try {this._onChange?.(this.available, false);} catch {}
        }
    }

    _recompute() {
        const key = a => a ? `${a.version}${a.quiet ? ' quiet' : ''}` : null;
        const was = key(this.available);
        this.available = this._latest ? updateToShow(this._latest, this.running, this._settings.get_string('stage-update-skip')) : null;
        if (key(this.available) !== was) try {this._onChange?.(this.available, true);} catch {}
    }

    // Not now / the bar folded: this version is not announced again (Settings still names it; the bar keeps a line)
    skip() {
        if (this.available) this._settings.set_string('stage-update-skip', this.available.version);
    }

    // the folded line clicked: announced again
    unskip() {
        this._settings.set_string('stage-update-skip', '');
    }

    _dir() {
        const d = this.downloadDir ?? GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD) ?? GLib.get_home_dir();
        GLib.mkdir_with_parents(d, 0o755);
        return d;
    }

    _dlChanged() {
        try {this._onChange?.(this.available, false);} catch {}
    }

    // Download: the file into Downloads, its sha256 checked against the shop's; never opened or installed by itself
    async download() {
        const a = this.available;
        if (!a || this.dl?.state === 'downloading') return;
        if (this.dl?.state === 'done' && this.dl.version === a.version) return;
        const name = fileName(a.url, a.version, a.kind), dir = this._dir();
        const part = Gio.File.new_for_path(GLib.build_filenamev([dir, `.${name}.part`]));
        const dest = Gio.File.new_for_path(GLib.build_filenamev([dir, name]));
        const dl = this.dl = {version: a.version, state: 'downloading', got: 0, total: 0, path: dest.get_path(), why: null};
        const cancel = this._dlCancel = new Gio.Cancellable();
        this._dlChanged();
        let out = null;
        try {
            const msg = Soup.Message.new('GET', a.url);
            const input = await this._session.send_async(msg, GLib.PRIORITY_LOW, cancel);
            if (msg.get_status() !== 200) throw new Error(_('The shop did not give the file. Try again later.'));
            dl.total = Math.max(0, msg.get_response_headers().get_content_length());
            out = await part.replace_async(null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, GLib.PRIORITY_LOW, cancel);
            const sum = new GLib.Checksum(GLib.ChecksumType.SHA256);
            let shown = 0;
            for (;;) {
                const bytes = await input.read_bytes_async(65536, GLib.PRIORITY_LOW, cancel);
                const n = bytes.get_size();
                if (!n) break;
                sum.update(bytes.get_data());
                await out.write_bytes_async(bytes, GLib.PRIORITY_LOW, cancel);
                dl.got += n;
                const now = GLib.get_monotonic_time();
                if (now - shown > 250000) {shown = now; this._dlChanged();}
            }
            await out.close_async(GLib.PRIORITY_LOW, null);
            out = null;
            if (a.sha256 && sum.get_string() !== a.sha256) throw new Error(_('The download was damaged. Try again.'));
            part.move(dest, Gio.FileCopyFlags.OVERWRITE, null, null);
            dl.state = 'done';
        } catch (e) {
            try {out?.close(null);} catch {}
            try {part.delete(null);} catch {}
            if (this.dl !== dl) return;
            if (cancel.is_cancelled()) this.dl = null;
            else {dl.state = 'failed'; dl.why = e instanceof GLib.Error ? _('The shop is not reached. Check the internet connection.') : e.message;}
        } finally {
            if (this._dlCancel === cancel) this._dlCancel = null;
            this._dlChanged();
        }
    }

    cancelDownload() {
        this._dlCancel?.cancel();
    }

    // Open: the downloaded .deb with the computer's own installer; a .zip's folder
    openDownload() {
        if (this.dl?.state !== 'done') return;
        const f = Gio.File.new_for_path(this.dl.path);
        const uri = this.dl.path.endsWith('.deb') ? f.get_uri() : f.get_parent().get_uri();
        Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
    }

    destroy() {
        if (this._timer) GLib.source_remove(this._timer);
        this._timer = 0;
        this._settings.disconnectObject(this);
        this._dlCancel?.cancel();
        this._session?.abort();
        this._onChange = null;
    }
}
