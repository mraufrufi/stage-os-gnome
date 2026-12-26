// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Installs Mantiq when the user enters a Mantiq key in Stage OS (lib/mantiq-install.js has the rules and the shop's
// contract). The only time Stage OS talks to anything outside this computer: the key goes to the shop over https,
// and the package comes back from it. The key is never logged, shown or written down: it goes to the shop and, as
// MANTIQ_LICENCE_KEY, to Mantiq's own installer, which activates it. Everything happens as the user, no sudo, in
// a folder of the user's cache that is removed afterwards.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup?version=3.0';

import {overall, readPackage, readStep, refusalLine, safeNames, shopBase} from '../lib/mantiq-install.js';
import {guard} from '../lib/guard.js';
import {_, fmt} from '../lib/i18n.js';

Gio._promisify(Soup.Session.prototype, 'send_async');
Gio._promisify(Soup.Session.prototype, 'send_and_read_async');
Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async');
Gio._promisify(Gio.OutputStream.prototype, 'write_bytes_async');
Gio._promisify(Gio.DataInputStream.prototype, 'read_line_async');
Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');
Gio._promisify(Gio.Subprocess.prototype, 'wait_async');

const INSTALL_MAX_S = 30 * 60;   // Mantiq's installer gets half an hour
const CHUNK = 256 * 1024;

class Stop extends Error {}

export class MantiqInstaller {
    // waitLicensed(): resolves true once Mantiq answers licensed on this computer (or false after a while)
    constructor(settings, {onChange = null, waitLicensed = null} = {}) {
        this._settings = settings;
        this._onChange = onChange;
        this._waitLicensed = waitLicensed;
        this.state = {phase: 'idle', progress: 0, line: null, bad: false};
        this._session = new Soup.Session({timeout: 60, user_agent: 'Stage OS'});
    }

    get busy() {
        return !['idle', 'ready', 'done', 'failed'].includes(this.state.phase);
    }

    // the shop's answer for a key: the package it would send (version, size), or a refusal line. Asked twice: once to
    // check the key (Check), then for a fresh link when the user chooses Install (the user's words: "when user enters
    // key then the install button appears, user clicks it, download and install")
    async _ask(key, base) {
        const msg = Soup.Message.new('POST', `${base}/api/v1/download`);
        msg.set_request_body_from_bytes('application/json',
            new GLib.Bytes(new TextEncoder().encode(JSON.stringify({key, product: 'mantiq', platform: 'ubuntu'}))));
        let bytes;
        try {
            bytes = await this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, this._cancel);
        } catch (e) {
            // Translators: Mantiq's install was stopped by the user
            this._fail(this._cancel?.is_cancelled() ? _('Stopped.') : _('The shop is not reached. Check the internet connection and try again.'));
        }
        let data = null;
        try {data = JSON.parse(new TextDecoder().decode(bytes.get_data() ?? new Uint8Array()));} catch {}
        const status = msg.get_status();
        if (status !== 200) this._fail(refusalLine(status, data));
        const pkg = readPackage(data, base);
        if (!pkg) this._fail(_('The shop\'s answer could not be used (no signature, or not as expected). Nothing was installed.'));
        return pkg;
    }

    _base() {
        const base = shopBase(this._settings.get_string('mantiq-shop-url'));
        if (!base) this._fail(_('The shop address in Stage OS\'s settings is not allowed.'));
        return base;
    }

    // Check: the key against the shop; on yes, Install appears. The key stays in memory only, until the install ends
    async check(key) {
        key = String(key ?? '').trim();
        if (this.busy || !key) return false;
        this._key = null;
        this._updating = false;
        this._cancel = new Gio.Cancellable();
        try {
            this._set('asking', _('Checking the key…'));
            const pkg = await this._ask(key, this._base());
            this._key = key;
            const mb = Math.max(1, Math.round(pkg.size / 1024 ** 2));
            this.state = {phase: 'ready', progress: 0, bad: false, version: pkg.version, mb,
                line: pkg.version ? fmt(_('Mantiq {version} is ready to install ({mb} MB).'), {version: pkg.version, mb})
                    : fmt(_('Mantiq is ready to install ({mb} MB).'), {mb})};
            this._onChange?.(this.state);
            return true;
        } catch (e) {
            if (!(e instanceof Stop)) this._set('failed', _('The key could not be checked. Try again.'), 0, true);
            return false;
        } finally {
            this._cancel = null;
        }
    }

    // another key: the one kept is forgotten
    reset() {
        if (this.busy) return;
        this._key = null;
        this._set('idle', null);
    }

    _set(phase, line, part = 0, bad = false) {
        this.state = {phase, progress: overall(phase, part), line, bad};
        try {this._onChange?.(this.state);} catch (e) {console.warn(`stage-world: Mantiq install: ${e.message}`);}
    }

    _fail(line) {
        this.state = {phase: 'failed', progress: this.state.phase === 'asking' ? 0 : this.state.progress ?? 0, line, bad: true};
        try {this._onChange?.(this.state);} catch {}
        throw new Stop(line);
    }

    // Install, after Check: a fresh link for the same key, then the download, checked, unpacked and installed
    async install() {
        const key = this._key;
        if (this.busy || this.state.phase !== 'ready' || !key) return false;
        return this._installFrom(async base => {
            this._set('asking', _('Asking the shop for Mantiq…'));
            return this._ask(key, base);   // its link lasts 15 minutes: asked now, not at Check
        }, key, () => this._waitLicensed?.() ?? Promise.resolve(false),
        {done: _('Mantiq is on.'), late: _('Mantiq is installed but has not answered yet. It may need a moment, or a log out and in.')});
    }

    // Update (contract 1.2): Mantiq asks the shop with its own key and hands over the shop's answer (ticket()); Stage OS
    // checks and installs it as for Install, without a key: Mantiq's installer keeps its licence, its memory and settings
    async update(ticket, waitUpdated) {
        if (this.busy || typeof ticket !== 'function') return false;
        this._key = null;
        return this._installFrom(async base => {
            this._set('asking', _('Asking Mantiq for the update…'));
            let data;
            try {
                data = await ticket();
            } catch (e) {
                this._fail(e?.reason ?? e?.body?.line ?? _('Mantiq could not get the update from the shop. Try again later.'));
            }
            const pkg = readPackage(data, base);
            if (!pkg) this._fail(_('The update could not be used (no signature, or not as expected). Nothing was changed.'));
            return pkg;
        }, null, () => waitUpdated?.(this._target) ?? Promise.resolve(false),
        {done: _('Mantiq is updated.'), late: _('Mantiq is updated but has not answered yet. It may need a moment.'), update: true});
    }

    async _installFrom(getPkg, key, waitOn, words) {
        this._cancel = new Gio.Cancellable();
        let dir = null;
        try {
            const base = this._base();
            // 1. the package
            const pkg = await getPkg(base);
            this._target = pkg.version;

            // 2. the download, checked
            dir = GLib.build_filenamev([GLib.get_user_cache_dir(), 'stage-os', `mantiq-install-${GLib.get_real_time()}`]);
            GLib.mkdir_with_parents(dir, 0o700);
            const file = GLib.build_filenamev([dir, 'mantiq.tar.gz']);
            await this._download(pkg, file);
            await this._verify(pkg, file, dir, base);

            // 3. unpacked: only one folder, mantiq/, and nothing outside it
            this._set('unpacking', _('Unpacking…'));
            const names = (await this._run(['tar', '-tzf', file], dir)).split('\n').filter(Boolean);
            if (!safeNames(names)) this._fail(_('The package is not as expected: nothing was installed.'));
            await this._run(['tar', '-xzf', file, '-C', dir, '--no-same-owner'], dir);

            // 4. Mantiq's own installer, as the user (an update: no key, Mantiq keeps its own)
            await this._installScript(GLib.build_filenamev([dir, 'mantiq']), key);
            key = null;

            // 5. Mantiq answers again: Stage OS switches to it
            this._set('starting', words.update ? _('Mantiq is updated. Starting it…') : _('Mantiq is installed. Starting it…'));
            const on = await waitOn();
            if (on) this._set('done', words.update && pkg.version ? fmt(_('Mantiq is updated to {version}.'), {version: pkg.version}) : words.done);
            else this._set('failed', words.late, 0, true);
            return on;
        } catch (e) {
            if (!(e instanceof Stop)) {
                console.warn(`stage-world: Mantiq install: ${e.message}`);   // never the key: it is in no message here
                this._set('failed', words.update ? _('The update stopped. Try again.') : _('The install stopped. Nothing more was changed. Try again.'), 0, true);
            }
            return false;
        } finally {
            key = null;
            this._key = null;   // the key goes when the install ends, whatever the end
            if (dir) this._run(['rm', '-rf', '--', dir], GLib.get_user_cache_dir(), null).catch(() => {});
            this._cancel = null;
        }
    }

    async _download(pkg, path) {
        this._set('downloading', pkg.version ? fmt(_('Downloading Mantiq {version}…'), {version: pkg.version}) : _('Downloading Mantiq…'));
        const msg = Soup.Message.new('GET', pkg.url);
        let input;
        try {
            input = await this._session.send_async(msg, GLib.PRIORITY_DEFAULT, this._cancel);
        } catch {
            this._fail(_('The download did not start. Try again.'));
        }
        if (msg.get_status() !== 200) this._fail(msg.get_status() === 403 || msg.get_status() === 410
            ? _('The download link ran out. Try again.') : fmt(_('The download did not start (HTTP {status}). Try again.'), {status: msg.get_status()}));
        const out = Gio.File.new_for_path(path).replace(null, false, Gio.FileCreateFlags.PRIVATE, null);
        const sum = new GLib.Checksum(GLib.ChecksumType.SHA256);
        let got = 0, shown = -1;
        try {
            for (;;) {
                const chunk = await input.read_bytes_async(CHUNK, GLib.PRIORITY_DEFAULT, this._cancel);
                const n = chunk.get_size();
                if (!n) break;
                got += n;
                if (got > pkg.size) this._fail(_('The download is bigger than the shop said: nothing was installed.'));
                sum.update(chunk.get_data());
                await out.write_bytes_async(chunk, GLib.PRIORITY_DEFAULT, this._cancel);
                const pct = Math.floor(got / pkg.size * 100);
                if (pct !== shown) {
                    shown = pct;
                    this._set('downloading', fmt(_('Downloading Mantiq… {pct}%'), {pct}), got / pkg.size);
                }
            }
        } finally {
            out.close(null);
            input.close(null);
        }
        this._set('checking', _('Checking the download…'));
        if (got !== pkg.size || sum.get_string() !== pkg.sha256)
            this._fail(_('The download did not match its checksum: nothing was installed. Try again.'));
    }

    // Mantiq's signature over the download, with the public key Stage OS carries: nothing unsigned runs. A shop on this
    // computer (the tests) may name its own test key in mantiq-shop-key; the real shop never can
    async _verify(pkg, file, dir, base) {
        this._set('checking', _('Checking Mantiq\'s signature…'));
        let pub = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_child('keys').get_child('mantiq-release.pem').get_path();
        const testKey = this._settings.get_string('mantiq-shop-key');
        if (testKey && base.startsWith('http://127.0.0.1:')) pub = testKey;
        if (!GLib.file_test(pub, GLib.FileTest.IS_REGULAR)) this._fail(_('Stage OS has no key to check Mantiq\'s signature: nothing was installed.'));
        const sigFile = GLib.build_filenamev([dir, 'mantiq.sig']);
        GLib.file_set_contents(sigFile, GLib.base64_decode(pkg.sig));
        let ok = false;
        try {
            ok = /Signature Verified Successfully/.test(await this._run(['openssl', 'pkeyutl', '-verify', '-pubin', '-inkey', pub,
                '-rawin', '-in', file, '-sigfile', sigFile], dir));
        } catch {
            ok = false;
        }
        if (!ok) this._fail(_('Mantiq\'s signature did not check out: nothing was installed.'));
    }

    async _installScript(cwd, key) {
        if (!GLib.file_test(GLib.build_filenamev([cwd, 'install.sh']), GLib.FileTest.IS_REGULAR))
            this._fail(_('The package has no installer: nothing was installed.'));
        this._set('installing', _('Installing Mantiq…'));
        const l = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE});
        l.set_cwd(cwd);
        if (key) l.setenv('MANTIQ_LICENCE_KEY', key, true);
        l.setenv('MANTIQ_OWNER', GLib.get_real_name() || GLib.get_user_name(), true);
        l.setenv('MANTIQ_PROGRESS', 'json', true);
        // Mantiq's Stage where Stage OS will look for it (stage-url on this computer): its port, when not the usual one
        const port = /^http:\/\/127\.0\.0\.1:(\d{2,5})\/?$/.exec(this._settings.get_string('stage-url'))?.[1];
        if (port && port !== '8796') l.setenv('MANTIQ_PORT', port, true);
        const p = l.spawnv(['bash', 'install.sh']);
        const timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, INSTALL_MAX_S, guard('stage/installer', () => {p.force_exit(); return GLib.SOURCE_REMOVE;}));
        const stopOnCancel = this._cancel.connect(() => p.force_exit());
        let last = null, failed = null, done = false;
        try {
            const lines = new Gio.DataInputStream({base_stream: p.get_stdout_pipe(), close_base_stream: true});
            for (;;) {
                const [raw] = await lines.read_line_async(GLib.PRIORITY_DEFAULT, null);
                if (raw === null) break;
                const s = readStep(new TextDecoder().decode(raw));
                if (!s) continue;
                if (s.step === 'done') {done = true; continue;}
                if (s.step === 'failed') {failed = s.line ?? _('Mantiq\'s installer stopped.'); continue;}
                last = s.line ?? last;
                this._set('installing', last ?? _('Installing Mantiq…'), (s.progress ?? 0) / 100);
            }
            await p.wait_async(null);
        } finally {
            GLib.source_remove(timer);
            this._cancel.disconnect(stopOnCancel);
        }
        if (failed) this._fail(failed);
        if (!done || !p.get_if_exited() || p.get_exit_status() !== 0)
            this._fail(this._cancel.is_cancelled() ? _('Stopped.') : _('Mantiq\'s installer stopped before the end. Try again.'));
    }

    // a short program (tar, rm): its output, or an error when it fails
    async _run(argv, cwd, cancel = this._cancel ?? null) {
        const l = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE});
        l.set_cwd(cwd);
        const p = l.spawnv(argv);
        const [out] = await p.communicate_utf8_async(null, cancel);
        if (!p.get_successful()) throw new Error(`${argv[0]} failed`);
        return out ?? '';
    }

    cancel() {
        this._cancel?.cancel();
    }

    destroy() {
        this.cancel();
        this._key = null;
        this._onChange = null;
        this._session.abort();
    }
}
