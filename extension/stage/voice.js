// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Hearing and speaking with Mantiq in Stage OS, as the Stage's page does: Mantiq's answers spoken with the Stage's
// own voice (its /tts, Piper, sentence by sentence, at the page's rate with the pitch kept), and the user's words heard
// by the Stage's own speech recognition (/stt, local faster-whisper) from the microphone (pw-record, 16 kHz mono).
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Gst from 'gi://Gst?version=1.0';

import {RATE, sentences, wavPcm} from '../lib/voice.js';
import {guard} from '../lib/guard.js';

Gio._promisify(Gio.Subprocess.prototype, 'wait_async');
Gio._promisify(Gio.File.prototype, 'load_contents_async');

let gstReady = false;
function initGst() {
    if (!gstReady) {
        Gst.init(null);
        gstReady = true;
    }
}

export class Voice {
    // client: stage/client.js; rate: the page's playback rate
    constructor(client, {rate = RATE} = {}) {
        this._client = client;
        this.rate = rate;
        this.speaking = false;
        this._run = 0;
        this._pipe = null;
        this.spoken = [];   // the sentences sent to /tts, for the tests
        // plays one clip (the Stage's URL) to its end; the tests give a recorder
        this.play = uri => this._playClip(uri);
    }

    // Speaks text with the Stage's voice: every sentence's clip asked for at once, played in order.
    async speak(text) {
        const run = ++this._run;
        this.stop(false);
        const parts = sentences(text);
        if (!parts.length) return;
        this.spoken.push(...parts);
        const clips = parts.map(p => this._client.post('/tts', {text: p}).catch(() => null));
        this.speaking = true;
        try {
            for (const c of clips) {
                const r = await c;
                if (run !== this._run) return;
                if (!r?.src) continue;
                await this.play(`${this._client.url}${r.src}`);
                if (run !== this._run) return;
            }
        } finally {
            if (run === this._run) this.speaking = false;
        }
    }

    stop(bump = true) {
        if (bump) this._run++;
        this.speaking = false;
        if (this._pipe) {
            this._pipe.set_state(Gst.State.NULL);
            this._pipe = null;
        }
        this._done?.();
        this._done = null;
    }

    // The clip fetched with the Stage client's own HTTP session (as every other request to the Stage), played from a
    // file in the runtime folder, then removed.
    async _playClip(uri) {
        const base = this._client.url;
        const path = uri.startsWith(base) ? uri.slice(base.length) : uri;
        let bytes;
        try {
            bytes = await this._client.getBytes(path);
        } catch {
            return;
        }
        const file = GLib.build_filenamev([GLib.get_user_runtime_dir(), `stage-os-voice-${GLib.get_monotonic_time()}.wav`]);
        try {
            GLib.file_set_contents(file, bytes);
            await this._playGst(Gst.filename_to_uri(file));
        } finally {
            GLib.unlink(file);
        }
    }

    _playGst(uri) {
        initGst();
        return new Promise(resolve => {
            const pipe = Gst.ElementFactory.make('playbin', null);
            if (!pipe) {
                resolve();
                return;
            }
            pipe.uri = uri;
            // the page's rate with the pitch kept (HTMLMediaElement preservesPitch)
            const tempo = Gst.ElementFactory.make('scaletempo', null);
            if (tempo) pipe.audio_filter = tempo;
            this._pipe = pipe;
            let rated = false;
            let finish = () => {
                bus.remove_signal_watch();
                pipe.set_state(Gst.State.NULL);
                if (this._pipe === pipe) this._pipe = null;
                if (this._done === finish) this._done = null;
                resolve();
            };
            this._done = finish;
            const bus = pipe.get_bus();
            bus.add_signal_watch();
            bus.connect('message', guard('stage/voice', (b, m) => {
                if (m.type === Gst.MessageType.ASYNC_DONE && !rated && this.rate !== 1) {
                    rated = true;
                    pipe.seek(this.rate, Gst.Format.TIME, Gst.SeekFlags.FLUSH | Gst.SeekFlags.ACCURATE,
                        Gst.SeekType.SET, 0, Gst.SeekType.NONE, -1);
                } else if (m.type === Gst.MessageType.EOS || m.type === Gst.MessageType.ERROR) {
                    finish();
                }
            }));
            // no sound device, a clip that will not load: it ends instead of waiting for ever
            const watchdog = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 60, guard('stage/voice', () => {
                finish();
                return GLib.SOURCE_REMOVE;
            }));
            const end = finish;
            finish = () => {
                GLib.source_remove(watchdog);
                end();
            };
            this._done = finish;
            if (pipe.set_state(Gst.State.PLAYING) === Gst.StateChangeReturn.FAILURE) finish();
        });
    }

    destroy() {
        this.stop();
    }
}

// The microphone, as the page records it for /stt: 16 kHz, mono, 16-bit. start() listens; stop() gives the words
// the Stage heard ({text, seconds}).
export class Mic {
    constructor(client, {lang = 'en', hint = 'Mantiq'} = {}) {
        this._client = client;
        this.lang = lang;
        this.hint = hint;
        this.listening = false;
        this._proc = null;
        this._file = null;
        // the recording: start() and stop() -> PCM bytes; the tests give a recorder
        this.recorder = {start: () => this._startRecord(), stop: () => this._stopRecord()};
    }

    async start() {
        if (this.listening) return;
        this.listening = true;
        this._partialLen = 0;
        await this.recorder.start();
    }

    async stop() {
        if (!this.listening) return null;
        this.listening = false;
        const pcm = await this.recorder.stop();
        if (!pcm || pcm.length < 8000) return {text: '', seconds: (pcm?.length ?? 0) / 32000};   // under 0.25 s
        const q = `lang=${encodeURIComponent(this.lang)}&hint=${encodeURIComponent(this.hint)}`;
        return this._client.postBytes(`/stt?${q}`, pcm);
    }

    _startRecord() {
        const dir = GLib.get_user_runtime_dir();
        this._file = GLib.build_filenamev([dir, `stage-os-mic-${GLib.get_monotonic_time()}.wav`]);
        this._proc = Gio.Subprocess.new(['pw-record', '--rate', '16000', '--channels', '1', '--format', 's16', this._file],
            Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
    }

    async _stopRecord() {
        const p = this._proc, path = this._file;
        this._proc = null;
        this._file = null;
        if (!p) return null;
        p.send_signal(2);   // SIGINT: pw-record finishes its file
        try {
            await p.wait_async(null);
            const file = Gio.File.new_for_path(path);
            const [bytes] = await file.load_contents_async(null);
            file.delete(null);
            return wavPcm(bytes);
        } catch {
            return null;
        }
    }

    // What the Stage hears so far, while the user still speaks (the bar's recording strip shows it; 16 Dec): the recording
    // up to now goes to the Stage's own /stt (on this computer). null: nothing new yet, or one is still being heard.
    // The tests give their own (partialOf).
    async partial() {
        if (this.partialOf) return this.partialOf();
        if (!this.listening || !this._file || this._partialBusy) return null;
        let bytes;
        try {
            [bytes] = Gio.File.new_for_path(this._file).load_contents(null);
        } catch {
            return null;
        }
        // a recording still being written may say its sound is 0 bytes long: then everything after the header
        let pcm = wavPcm(bytes);
        if (!pcm?.length && bytes.length > 44) pcm = bytes.subarray(44);
        if (pcm.length % 2) pcm = pcm.subarray(0, pcm.length - 1);
        if (!pcm || pcm.length < 16000 || pcm.length === this._partialLen) return null;   // under half a second, or no more
        this._partialLen = pcm.length;
        this._partialBusy = true;
        try {
            const q = `lang=${encodeURIComponent(this.lang)}&hint=${encodeURIComponent(this.hint)}`;
            const r = await this._client.postBytes(`/stt?${q}`, pcm);
            return this.listening ? String(r?.text ?? '').trim() : null;
        } catch {
            return null;
        } finally {
            this._partialBusy = false;
        }
    }

    // How loud the last tenth of a second was, 0 to 1, read from the end of the recording as it grows (the waves
    // either side of the mic in Mantiq's panel); the tests give their own
    level() {
        if (this.levelOf) return this.levelOf();
        if (!this.listening || !this._file) return 0;
        try {
            const f = Gio.File.new_for_path(this._file);
            const size = f.query_info('standard::size', Gio.FileQueryInfoFlags.NONE, null).get_size();
            if (size < 3244) return 0;
            const s = f.read(null);
            s.seek(size - 3200, GLib.SeekType.SET, null);
            const b = s.read_bytes(3200, null).get_data();
            s.close(null);
            let sum = 0;
            const n = Math.floor(b.length / 2);
            for (let i = 0; i < n; i++) {
                const v = (b[2 * i] | b[2 * i + 1] << 8) << 16 >> 16;
                sum += v * v;
            }
            return Math.min(1, Math.sqrt(sum / Math.max(1, n)) / 6000);
        } catch {
            return 0;
        }
    }

    cancel() {
        this.listening = false;
        this._proc?.force_exit();
        this._proc = null;
        if (this._file) GLib.unlink(this._file);
        this._file = null;
    }
}
