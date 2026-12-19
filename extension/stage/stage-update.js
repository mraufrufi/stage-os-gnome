// A newer Stage OS? (lib/stage-update.js has the rules.) About two minutes after log-in and then once a day, while
// "Check for Stage OS updates" is on (Settings › Privacy), Stage OS asks the shop GET /api/v1/latest/stage-os: no key,
// no name, nothing about the user. A newer one is shown, never installed: the user downloads and opens it.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup';

import {readLatest, updateToShow} from '../lib/stage-update.js';
import {shopBase} from '../lib/mantiq-install.js';
import {guard} from '../lib/guard.js';

Gio._promisify(Soup.Session.prototype, 'send_and_read_async');

const FIRST_S = 120, EVERY_S = 24 * 3600;

export class StageUpdate {
    constructor(settings, running, onChange) {
        this._settings = settings;
        this.running = running;
        this._onChange = onChange;
        this.available = null;   // {version, url, kind, quiet}
        this.line = null;        // what the last Check now found, in words
        this._session = new Soup.Session({timeout: 20, user_agent: 'Stage OS'});
        settings.connectObject('changed::check-stage-updates', guard('stage/stage-update', () => this._schedule()),
            'changed::stage-update-skip', guard('stage/stage-update', () => this._recompute()), this);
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

    // asked now (the timer, or Check now in Settings): the newest version the shop names. Offline or a broken answer:
    // nothing shown, nothing changed
    async check() {
        if (!this.on || this._busy || !this.running) return this.available;
        const base = shopBase(this._settings.get_string('mantiq-shop-url'));
        if (!base) return this.available;
        this._busy = true;
        this.upToDate = false;
        try {
            const msg = Soup.Message.new('GET', `${base}/api/v1/latest/stage-os`);
            const bytes = await this._session.send_and_read_async(msg, GLib.PRIORITY_LOW, null);
            if (msg.get_status() !== 200) {this.line = 'The shop did not answer. Try again later.'; return this.available;}
            let data = null;
            try {data = JSON.parse(new TextDecoder().decode(bytes.get_data() ?? new Uint8Array()));} catch {}
            const latest = readLatest(data, base);
            if (!latest) {this.line = 'The shop\'s answer could not be read. Try again later.'; return this.available;}
            this._latest = latest;
            this._recompute();
            this.line = this.available ? null : `Stage OS ${this.running} is the newest.`;
            this.upToDate = !this.available;
            return this.available;
        } catch {
            this.line = 'The shop is not reached. Check the internet connection.';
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

    // Not now: this version is not announced again (Settings still names it)
    skip() {
        if (this.available) this._settings.set_string('stage-update-skip', this.available.version);
    }

    destroy() {
        if (this._timer) GLib.source_remove(this._timer);
        this._timer = 0;
        this._settings.disconnectObject(this);
        this._session?.abort();
        this._onChange = null;
    }
}
