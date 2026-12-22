// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Mantiq's licence for Stage OS (lib/licence.js has the rules): reads GET /api/licence when the Stage is there, keeps
// the last answer for a day (mantiq-licence-cache), and says when what Stage OS shows of Mantiq changes. Behind the
// switch mantiq-licence: off, nothing is read and everything is as before.
import GLib from 'gi://GLib';

import {mantiqState, mantiqView, readLicence} from '../lib/licence.js';
import {guard} from '../lib/guard.js';

export class MantiqGate {
    constructor(settings, client, onChange) {
        this._settings = settings;
        this._client = client;
        this._onChange = onChange;
        this._answer = null;
        this.state = 'off';
        this.view = mantiqView('off');
        // the first moments: until the Stage is first reached, or 30 s (60 s when an answer is kept: Mantiq was here
        // before and may still be starting), not known is "not reached" (lib/licence.js)
        this._starting = !client.online;
        this._seen = false;
        this._startTimer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, this._cached() ? 60 : 30, guard('stage/licence', () => {
            this._startTimer = 0;
            this._starting = false;
            this._sync();
            return GLib.SOURCE_REMOVE;
        }));
        this._stop = client.listen((name, data) => {
            if (name === 'online' && data) this._starting = false;
            // a key entered or removed: the Stage says 'licence' (and snapshot.licensed) at once
            if (name === 'online' || name === 'snapshot' || name === 'licence') this.refresh();
        });
        settings.connectObject('changed::mantiq-licence', guard('stage/licence', () => this.refresh()), this);
        // a licence can end while the Stage keeps running
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 300, guard('stage/licence', () => {this.refresh(); return GLib.SOURCE_CONTINUE;}));
        this.refresh();
    }

    // a newer Mantiq in the shop, while licensed (contract 1.2), and whether Mantiq answered at the last read
    get update() {
        return this.state === 'licensed' ? this._answer?.update ?? null : null;
    }

    get answered() {
        return !!this._answer;
    }

    get enabled() {
        return this._settings.get_boolean('mantiq-licence');
    }

    _cached() {
        try {
            const c = JSON.parse(this._settings.get_string('mantiq-licence-cache') || 'null');
            return c && typeof c === 'object' ? c : null;
        } catch {
            return null;
        }
    }

    async refresh() {
        const token = this._token = (this._token ?? 0) + 1;
        this._answer = null;
        if (this.enabled && this._client.online) {
            try {
                this._answer = readLicence(await this._client.getJson('/api/licence'));
            } catch {
                this._answer = null;
            }
            if (token !== this._token) return;
            if (this._answer) {
                this._seen = true;
                this._settings.set_string('mantiq-licence-cache', JSON.stringify(this._answer));
            }
        }
        this._sync();
    }

    _sync() {
        const state = mantiqState({enabled: this.enabled, online: this._client.online, answer: this._answer,
            cached: this._cached(), snapContract: this._client.summary?.snap?.contract ?? null, now: Date.now(), starting: this._starting, seen: this._seen});
        const upd = state === 'licensed' ? this._answer?.update?.version ?? null : null;
        const ver = state === 'licensed' ? this._answer?.version ?? null : null;
        if (state === this.state && upd === this._upd && ver === this.version) return;
        this._upd = upd;
        this.version = ver;
        if (state !== this.state) console.log(`stage-world: Mantiq for Stage OS: ${state}`);
        this.state = state;
        this.view = mantiqView(state);
        try {
            this._onChange?.(state, this.view);
        } catch (e) {
            console.warn(`stage-world: Mantiq's licence: ${e.message}`);
        }
    }

    destroy() {
        this._stop?.();
        this._settings.disconnectObject(this);
        if (this._timer) GLib.source_remove(this._timer);
        if (this._startTimer) GLib.source_remove(this._startTimer);
        this._startTimer = 0;
        this._timer = 0;
        this._token = -1;
    }
}
