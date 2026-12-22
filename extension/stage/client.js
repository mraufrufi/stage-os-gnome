// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Stage OS as one screen of Mantiq's Stage (127.0.0.1:8796), like the browser and the phone: one long read of its
// event stream (/events?screen=stage-os) keeps the whole Stage here (cards, decisions, Mantiq's line, answers), and
// what the user does in Stage OS (a card's button, Approve, his words) goes to the Stage as the Stage's own page sends
// it. Only a Stage on this computer; nothing leaves the laptop.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup?version=3.0';

import {EventStreamParser, StageSummary, isLocalUrl} from '../lib/stage.js';
import {historyPath} from '../lib/topbar.js';
import {guard} from '../lib/guard.js';

Gio._promisify(Soup.Session.prototype, 'send_async');
Gio._promisify(Soup.Session.prototype, 'send_and_read_async');
Gio._promisify(Gio.DataInputStream.prototype, 'read_line_async');

const RETRY_MIN_S = 2, RETRY_MAX_S = 60;
const MEDIA_POSTS = new Set(['/tts']);
export const SCREEN = 'stage-os';

export class StageClient {
    constructor(settings) {
        this._settings = settings;
        this.summary = new StageSummary();
        this.screen = SCREEN;
        this._listeners = new Set();
        this._session = new Soup.Session({timeout: 0, idle_timeout: 0});
        // three sessions, so one kind never waits for another (21 Dec: a session allows 2 connections to a host, and
        // the user's changes, reads and voice clips shared one: AI engines › API sent nothing while slow requests
        // held both, and Check now's presses went out together later): the user's writes, reads, and voice
        this._posts = new Soup.Session({timeout: 20, max_conns_per_host: 4});
        this._reads = new Soup.Session({timeout: 20, max_conns_per_host: 4});
        this._media = new Soup.Session({timeout: 60, max_conns_per_host: 2});
        this._cancel = null;
        this._retryS = RETRY_MIN_S;
        this._retryId = 0;
        this.posted = [];   // what was sent, for the tests: [{path, body}]
        this._settings.connectObject('changed::stage-url', guard('stage/client', () => this.reconnect()), this);
        this._connect();
    }

    get url() {
        const u = this._settings.get_string('stage-url').replace(/\/+$/, '');
        return isLocalUrl(u) ? u : null;
    }

    get online() {
        return this.summary.online;
    }

    // fn(name, data): every event; ('online', bool) when it comes or goes. Returns the way to stop listening.
    listen(fn) {
        this._listeners.add(fn);
        return () => this._listeners.delete(fn);
    }

    _emit(name, data) {
        for (const fn of [...this._listeners]) {
            try {
                fn(name, data);
            } catch (e) {
                console.warn(`stage-world: stage listener: ${e.message}`);
            }
        }
    }

    // reason: why it is not reached (shown in the world, and in the journal so a try can be read afterwards)
    _setOnline(on, reason = '') {
        if (!on) this.lastError = reason || this.lastError || 'not reached yet';
        if (this.summary.online === on) return;
        this.summary.online = on;
        if (on) {
            this.lastError = '';
            console.log(`stage-world: reading the Stage at ${this.url} as screen ${SCREEN}`);
        } else {
            console.log(`stage-world: the Stage at ${this.url ?? '(no address on this computer)'} is not reached: ${this.lastError}`);
        }
        this._emit('online', on);
    }

    async _connect() {
        const url = this.url;
        if (!url) {
            this._setOnline(false, `the setting stage-url is not an address on this computer: "${this._settings.get_string('stage-url')}"`);
            return;
        }
        const cancel = new Gio.Cancellable();
        this._cancel = cancel;
        try {
            const msg = Soup.Message.new('GET', `${url}/events?screen=${SCREEN}&visible=1`);
            msg.request_headers.append('Accept', 'text/event-stream');
            const stream = await this._session.send_async(msg, GLib.PRIORITY_DEFAULT, cancel);
            if (msg.get_status() !== Soup.Status.OK) throw new Error(`HTTP ${msg.get_status()}`);
            const lines = new Gio.DataInputStream({base_stream: stream, close_base_stream: true});
            const parser = new EventStreamParser((name, data) => {
                this._retryS = RETRY_MIN_S;
                this.summary.apply(name, data);
                this._setOnline(true);
                this._emit(name, data);
            });
            for (;;) {
                const [line] = await lines.read_line_async(GLib.PRIORITY_DEFAULT, cancel);
                if (line === null) break;
                parser.line(new TextDecoder().decode(line));
            }
            lines.close(null);
            this.lastError = 'the Stage closed the stream';
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)) return;
            this.lastError = e.message;
        }
        if (this._cancel !== cancel) return;
        this._setOnline(false, this.lastError);
        this._retryId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, this._retryS, guard('stage/client', () => {
            this._retryId = 0;
            this._connect();
            return GLib.SOURCE_REMOVE;
        }));
        this._retryS = Math.min(RETRY_MAX_S, this._retryS * 2);
    }

    reconnect() {
        this._cancel?.cancel();
        this._cancel = null;
        if (this._retryId) GLib.source_remove(this._retryId);
        this._retryId = 0;
        this._retryS = RETRY_MIN_S;
        this._setOnline(false);
        this._connect();
    }

    // A POST as the Stage's page sends it: JSON, with the page's Origin and x-stage (the Stage refuses others).
    // Resolves to the answer's JSON (or null).
    async post(path, body = {}) {
        const url = this.url;
        if (!url) throw new Error('no Stage on this computer');
        // Mantiq's licence (stage/licence.js): without one, or with a newer contract, the user's answers don't go out;
        // the reason is shown as a refusal is
        const refused = this.writeGate?.(path);
        if (refused) {
            const e = new Error(`${path}: ${refused}`);
            e.status = 403;
            e.reason = refused;
            throw e;
        }
        this.posted.push({path, body});
        const msg = Soup.Message.new('POST', `${url}${path}`);
        msg.request_headers.append('Origin', url);
        msg.request_headers.append('x-stage', '1');
        msg.set_request_body_from_bytes('application/json', new GLib.Bytes(new TextEncoder().encode(JSON.stringify(body))));
        // a voice clip (/tts) may take long: it never holds a user's change
        const session = MEDIA_POSTS.has(path) ? this._media : this._posts;
        const bytes = await session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null);
        const status = msg.get_status();
        const text = new TextDecoder().decode(bytes.get_data() ?? new Uint8Array());
        if (status < 200 || status >= 300) {
            const e = new Error(`${path}: HTTP ${status} ${text.slice(0, 120)}`);
            e.status = status;
            // a refusal written for the user (the Stage contract: 4xx with {error}): Stage OS shows it, never only logs it
            // (the licence key's refusal says it as {line})
            try {
                const j = JSON.parse(text);
                e.body = j;
                e.reason = status < 500 ? String(j?.error ?? j?.line ?? '').trim().slice(0, 200) || null : null;
            } catch {e.reason = null;}
            throw e;
        }
        try {
            return JSON.parse(text);
        } catch {
            return null;
        }
    }

    // A file the Stage serves (a voice clip under /media): its bytes
    async getJson(path) {
        if (!/^\/api\/[a-zA-Z0-9/_-]+(?:\?[^#\r\n]*)?$/.test(path)) throw new Error('Invalid Stage read path');
        const bytes = await this.getBytes(path);
        return JSON.parse(new TextDecoder().decode(bytes));
    }

    // "While you were away": GET /away (after the Stage's own marker, contract section 3)
    async getAway() {
        return JSON.parse(new TextDecoder().decode(await this.getBytes('/away')));
    }

    // A day of the conversation with Mantiq, as the Stage's History shows it: GET /history[?day=YYYY-MM-DD]
    async getHistory(day = '') {
        return JSON.parse(new TextDecoder().decode(await this.getBytes(historyPath(day))));
    }

    async getBytes(path) {
        const url = this.url;
        if (!url) throw new Error('no Stage on this computer');
        const msg = Soup.Message.new('GET', `${url}${path}`);
        const out = await (path.startsWith('/media/') ? this._media : this._reads).send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null);
        if (msg.get_status() !== Soup.Status.OK) throw new Error(`${path}: HTTP ${msg.get_status()}`);
        return out.get_data() ?? new Uint8Array();
    }

    // Raw bytes, as the page sends the microphone's sound to /stt (application/octet-stream)
    async postBytes(path, bytes) {
        const url = this.url;
        if (!url) throw new Error('no Stage on this computer');
        this.posted.push({path, bytes: bytes.length});
        const msg = Soup.Message.new('POST', `${url}${path}`);
        msg.request_headers.append('Origin', url);
        msg.request_headers.append('x-stage', '1');
        msg.set_request_body_from_bytes('application/octet-stream', new GLib.Bytes(bytes));
        const out = await this._media.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null);
        const status = msg.get_status();
        const text = new TextDecoder().decode(out.get_data() ?? new Uint8Array());
        if (status < 200 || status >= 300) throw new Error(`${path}: HTTP ${status} ${text.slice(0, 120)}`);
        return JSON.parse(text || 'null');
    }

    // the user's own words to Mantiq (a card's button, the composer): /say, as this screen
    // refs: Stage card ids that go with the words (the Stage adds those cards to Mantiq's context, as its page's
    // "Ask about this" does)
    say(text, refs = null) {
        this.lastAskAt = Date.now();   // Stage OS is the screen in use: a video Mantiq starts now plays here
        const body = {text: String(text), client: SCREEN};
        if (Array.isArray(refs) && refs.length) body.refs = refs.slice(0, 8).map(String);
        return this.post('/say', body);
    }

    destroy() {
        this._settings?.disconnectObject(this);
        this._cancel?.cancel();
        this._cancel = null;
        if (this._retryId) GLib.source_remove(this._retryId);
        this._retryId = 0;
        this._session?.abort();
        this._posts?.abort();
        this._reads?.abort();
        this._media?.abort();
        this._session = this._posts = this._reads = this._media = null;
        this._listeners.clear();
    }
}
