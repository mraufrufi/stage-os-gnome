// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The composer: one search in the world. Typing in the world, a click on the bar's field, or typing in GNOME's app
// grid opens it over the bar: a field where the bar's field is and the results above it, in the template's groups
// (Top hit, Apps, Windows, Files, Settings, Actions, the other apps' providers, Calculator, Web, Mantiq).
//
// What it searches is real: the installed apps and the open windows (our fuzzy matching, lib/composer.js), and the
// search providers GNOME's overview asks (Files, Settings, Characters, Clocks, ...), its very objects, so the user's
// choice of which are on holds. Nothing leaves the laptop unless the web row is chosen; the Mantiq row
// sends the words to Mantiq's Stage (the answer shows in the world).
import {showOsd, VERTICAL} from '../compat.js';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {MOTION,move,reveal,enabled} from '../motion.js';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';
import {ensureActorVisibleInScrollView} from 'resource:///org/gnome/shell/misc/animationUtils.js';

import {compose, defaultRow, groupLabel, isHelp, oneLine, remoteGroup, searchable} from '../lib/composer.js';
import {_, N_, fmt} from '../lib/i18n.js';
import {Undo} from '../lib/undo.js';
import {isWorldWindow} from '../world/world.js';
import {openStage} from '../chip.js';
import {guard} from '../lib/guard.js';

const WIDTH = 640;
const GAP = 8;
const DOCK_W = 940;
const INLINE_MAX_H = 240;   // the bar's field grows upward to at most this (about nine lines), then its words scroll
const PARTIAL_MS = 1800;    // how often the recording so far is heard again while the user speaks     // Mantiq's panel (the Stage's #dock): at most this wide, 16 px from the screen's sides
const EARLIER = 5;      // the last questions shown as Earlier chips
// Translators: the key hints under Mantiq's panel: keys on the keyboard (Enter, Shift, Esc) and what they do
const HINTS = [[[N_('Enter')], N_('send')], [[N_('Shift'), '+', N_('Enter')], N_('new line')], [[N_('Esc')], N_('back out')],
    // Translators: the key hints under Mantiq's panel: drag or scroll (with the mouse) moves the panel's words
    [[N_('drag'), N_('scroll')], N_('move')]];
const REMOTE_DELAY_MS = 120;   // let a few letters arrive before asking the providers
const PER_PROVIDER = 5;
const PROVIDER_BUDGET_MS = 3000;   // a provider that has not answered by then is left out of this search

// the promise's value, or null when it takes longer than ms
function within(promise, ms) {
    return new Promise((resolve, reject) => {
        let id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, guard('composer/composer', () => {
            id = 0;
            resolve(null);
            return GLib.SOURCE_REMOVE;
        }));
        const done = () => {
            if (id) GLib.source_remove(id);
            id = 0;
        };
        promise.then(v => {
            done();
            resolve(v);
        }, e => {
            done();
            reject(e);
        });
    });
}

const ACTION_ICONS = {
    lock: 'system-lock-screen-symbolic', suspend: 'weather-clear-night-symbolic', restart: 'system-reboot-symbolic',
    poweroff: 'system-shutdown-symbolic', logout: 'system-log-out-symbolic', dark: 'dark-mode-symbolic',
    wifi: 'network-wireless-symbolic', dnd: 'notifications-disabled-symbolic', night: 'night-light-symbolic',
    screenshot: 'camera-photo-symbolic', now: 'preferences-system-notifications-symbolic',
    world: 'focus-windows-symbolic', apps: 'view-app-grid-symbolic', 'focus-work': 'weather-clear-night-symbolic',
    'focus-sleep': 'weather-clear-night-symbolic', 'focus-prayer': 'weather-clear-night-symbolic',
    'focus-meeting': 'weather-clear-night-symbolic', 'focus-presenting': 'video-display-symbolic',
    'focus-travel': 'power-profile-power-saver-symbolic',
    'focus-off': 'weather-clear-night-symbolic', clipboard: 'edit-paste-symbolic', emoji: 'face-smile-symbolic',
    keys: 'input-keyboard-symbolic', 'attach-shot': 'mail-attachment-symbolic',
};

export class Composer {
    // world: the World; settings: ours; now(): Now or null; field(): the bar's composer field or null
    // views(): the named views (Views) or null
    // ask(text): the user's words to Mantiq (true when sent); mic(): the microphone toggled (Mantiq hears him)
    // attach: the pictures for Mantiq (stage/attach.js Attachments) or null
    // listening(), level(), cancelMic(): the mic's state, loudness (0-1) and cancel; online(): the Stage is
    // reached; pill(): Mantiq's ask bar's pill (it grows into this panel)
    constructor({world, settings, now, field, views = () => null, focus = () => null, tools = () => null,
        ask = null, mic = null, attach = null, listening = () => false, level = () => 0, cancelMic = () => {},
        partial = () => null, online = () => true, pill = () => null, mantiq = () => true}) {
        this._listening = listening;
        this._partial = partial;
        this._level = level;
        this._cancelMic = cancelMic;
        this._online = online;
        this._mantiq = mantiq;   // a Mantiq licence (stage/licence.js): without one the field only searches
        this._pill = pill;
        this.earlier = [];             // the last questions asked here (Earlier chips), newest first
        this._note = '';
        this._world = world;
        this._attach = attach;
        this._ask = ask;
        this._mic = mic;
        this._focus = focus;
        this._tools = tools;
        this._views = views;
        this._settings = settings;
        this._now = now;
        this._field = field;
        this._undo = new Undo((what, e) => console.warn(`stage-world: composer undo "${what}" failed: ${e.message}`));
        this._rows = [];
        this._sel = -1;
        this._moved = false;
        this._remote = new Map();      // provider -> {group, items, metas}
        this._appsCache = null;
        this._serial = 0;
        this.waiting = new Set();      // the providers still answering the latest words (ids)
        this._grab = null;
        this.from = null;              // 'world', 'overview' or 'bar': what is under it
        // what Enter does outside the shell: replaceable by the tests, so nothing is opened or sent from them
        this.openUri = uri => Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
        this.openStage = () => openStage(this._settings);
        this._build();
    }

    _build() {
        this.actor = new St.Widget({name: 'stageComposer', style_class: 'stage-composer', reactive: true,
            visible: false});
        this.actor.connect('button-press-event', guard('composer/composer', (a, e) => {
            if (global.stage.get_event_actor(e) !== this.actor) return Clutter.EVENT_PROPAGATE;
            this.close();
            return Clutter.EVENT_STOP;
        }));
        this.actor.connect('key-press-event', guard('composer/composer', (a, e) => this._onKey(e)));
        // The exit is visual only; its fading result buttons must not run a
        // second action after the modal has already returned focus.
        this.actor.connect('captured-event',guard('composer/composer', ()=>this.isOpen?Clutter.EVENT_PROPAGATE:Clutter.EVENT_STOP));

        // the results: a column the height of the free space, the panel at its bar end
        this._column = new St.BoxLayout({...VERTICAL, width: WIDTH});
        this._spacer = new St.Widget({y_expand: true});
        this._panel = new St.BoxLayout({style_class: 'stage-composer-panel', ...VERTICAL,
            visible: false, reactive: true});
        this._scroll = new St.ScrollView({style_class: 'stage-composer-scroll', hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC, overlay_scrollbars: true});
        this._list = new St.BoxLayout({...VERTICAL, style_class: 'stage-composer-list'});
        this._scroll.set_child(this._list);
        this._panel.add_child(this._scroll);
        // the pictures going to Mantiq with the next question: small thumbnails, each with ×
        this._attachBox = new St.BoxLayout({style_class: 'stage-composer-attach', visible: false});
        if (this._attach) this._attach.onChanged = () => this._paintAttach();
        this.actor.add_child(this._column);

        this._entry = new St.Entry({style_class: 'stage-composer-entry', can_focus: true, width: WIDTH,
            hint_text: this._searchHint(),
            primary_icon: new St.Icon({icon_name: 'system-search-symbolic', style_class: 'stage-composer-icon'})});
        this._entry.clutter_text.connect('text-changed', guard('composer/composer', () => this._changed()));
        this._entry.clutter_text.connect('key-press-event', guard('composer/composer', (a, e) => this._onKey(e)));
        this._entry.clutter_text.connect('activate', guard('composer/composer', () => this.run()));
        // the microphone: Mantiq hears you (the Stage's own speech recognition)
        if (this._mic) {
            this._entry.set_secondary_icon(new St.Icon({icon_name: 'audio-input-microphone-symbolic',
                style_class: 'stage-composer-icon stage-composer-mic'}));
            this._entry.connect('secondary-icon-clicked', guard('composer/composer', () => this._mic()));
        }
        this.actor.add_child(this._entry);
        this._icons = {primary: this._entry.primary_icon, secondary: this._entry.secondary_icon};
        this._buildDock();
        this._buildInline();
    }

    // Mantiq's ask bar: the words are typed in the bar's own field, which grows
    // upward only when they wrap to a second line; while he speaks the field is the recording strip: the sound, what
    // is heard so far, the time, × (cancel) and Done (send)
    _buildInline() {
        const end = {y_align: Clutter.ActorAlign.END}, mid = {y_align: Clutter.ActorAlign.CENTER};
        const box = this._inline = new St.BoxLayout({style_class: 'stage-inline', visible: false, reactive: true});
        box.add_child(new St.Icon({icon_name: 'system-search-symbolic', style_class: 'stage-inline-icon', ...end}));
        this._inlineSlot = new St.Bin({x_expand: true, x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.FILL});
        box.add_child(this._inlineSlot);
        const round = (icon, name, fn) => {
            const b = new St.Button({style_class: 'stage-inline-round', can_focus: true, reactive: true, track_hover: true,
                accessible_name: name, ...end, child: new St.Icon({icon_name: icon, style_class: 'stage-inline-round-icon'})});
            b.connect('clicked', guard('composer/composer', () => fn()));
            return b;
        };
        const tools = new St.BoxLayout({style_class: 'stage-inline-tools', ...end});
        tools.add_child(round('mail-attachment-symbolic', _('Attach a picture or file for Mantiq'), () => this.pickFile()));
        this._imic = round('audio-input-microphone-symbolic', _('Talk to Mantiq'), () => this._talkToggle());
        tools.add_child(this._imic);
        box.add_child(tools);
        this.actor.add_child(box);

        const rec = this._rec = new St.BoxLayout({style_class: 'stage-rec', visible: false, reactive: true});
        rec.add_child(new St.Widget({style_class: 'stage-rec-dot', ...mid}));
        const wave = this._recWave = new St.DrawingArea({style_class: 'stage-rec-wave', ...mid});
        this._recLevels = [];
        wave.connect('repaint', guard('composer/composer', () => {
            const cr = wave.get_context();
            const [w, h] = wave.get_surface_size();
            const n = 22, step = w / n;
            for (let i = 0; i < n; i++) {
                // the newest sound at the right
                const v = this._recLevels[this._recLevels.length - n + i] ?? 0;
                const amp = Math.max(1.5, Math.min(h / 2 - 1, (0.12 + v) * (h / 2)));
                cr.setSourceRGBA(0xE5 / 255, 0x48 / 255, 0x4D / 255, 0.5 + 0.5 * (i / n));
                cr.rectangle(i * step + step / 2 - 1.25, h / 2 - amp, 2.5, 2 * amp);
            }
            cr.fill();
            cr.$dispose();
        }));
        rec.add_child(wave);
        this._recWords = new St.Label({style_class: 'stage-rec-words', x_expand: true, ...mid});
        this._recWords.clutter_text.ellipsize = Pango.EllipsizeMode.START;   // the newest words stay in sight
        rec.add_child(this._recWords);
        this._recTime = new St.Label({style_class: 'stage-rec-time', ...mid});
        rec.add_child(this._recTime);
        const cancel = new St.Button({style_class: 'stage-rec-cancel', can_focus: true, reactive: true, track_hover: true,
            accessible_name: _('Cancel: nothing is sent'), ...mid, child: new St.Icon({icon_name: 'window-close-symbolic', style_class: 'stage-rec-cancel-icon'})});
        cancel.connect('clicked', guard('composer/composer', () => this._stopListening()));
        rec.add_child(cancel);
        const doneBox = new St.BoxLayout({...mid});
        doneBox.add_child(new St.Widget({style_class: 'stage-rec-done-mark', ...mid}));
        // Translators: the button that ends the recording and sends what was heard to Mantiq
        doneBox.add_child(new St.Label({text: _('Done'), ...mid}));
        this._recDone = new St.Button({style_class: 'stage-rec-done', can_focus: true, reactive: true, track_hover: true,
            accessible_name: _('Done: send what was heard to Mantiq'), ...mid, child: doneBox});
        this._recDone.connect('clicked', guard('composer/composer', () => this._talkToggle()));
        rec.add_child(this._recDone);
        this.actor.add_child(rec);
    }

    // what is heard so far: the words, the last one still forming (grey, with …)
    _paintHeard() {
        const esc = t => GLib.markup_escape_text(t, -1);
        const words = this._heard.split(/\s+/).filter(Boolean);
        if (!words.length) {
            const listening = esc(_('Listening…'));
            this._recWords.clutter_text.set_markup(`<span fgalpha="55%">${listening}</span>`);
            return;
        }
        const last = words.pop();
        this._recWords.clutter_text.set_markup(`${esc(words.join(' '))}${words.length ? ' ' : ''}<span fgalpha="55%">${esc(last)}…</span>`);
    }

    // the field while it is open: the time and the sound while the user speaks, what is heard so far every ~2 s
    _syncInline() {
        if (this._kind !== 'inline') return;
        const listening = this._listening();
        if (listening) {
            if (!this._recAt) {
                this._recAt = Date.now();
                this._heard = '';
                this._recLevels = [];
                this._partialAt = Date.now();
                this._paintHeard();
            }
            this._recLevels.push(this._level());
            if (this._recLevels.length > 60) this._recLevels.splice(0, this._recLevels.length - 60);
            this._recWave.queue_repaint();
            const sec = Math.floor((Date.now() - this._recAt) / 1000);
            this._recTime.text = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
            if (Date.now() - this._partialAt >= PARTIAL_MS) {
                this._partialAt = Date.now();
                const at = this._recAt;
                Promise.resolve(this._partial()).then(t => {
                    if (t && at === this._recAt && this._listening()) {
                        this._heard = t;
                        this._paintHeard();
                    }
                }).catch(() => {});
            }
        } else {
            this._recAt = 0;
        }
        if (listening) this._imic.add_style_pseudo_class('checked');
        else this._imic.remove_style_pseudo_class('checked');
        // the bar's field may still move or change size (its chips come and go): follow it
        const f = this._field?.()?.get_parent?.();
        const key = f?.mapped ? [...f.get_transformed_position(), ...f.get_transformed_size()].map(Math.round).join(',') : '';
        if (listening !== this._rec.visible || key !== this._fieldKey) {
            this._fieldKey = key;
            this._placeInline();
        }
    }

    _sync() {
        if (this._kind === 'inline') this._syncInline();
        else this._syncDock();
    }

    // the field over the bar's field, its bottom on the bar's: taller only when the words wrap; the results above it
    _placeInline() {
        const m = this._world.monitor??Main.layoutManager.primaryMonitor;
        if (!m) return;
        const f = this._field?.();
        const field = f?.get_parent?.()?.has_style_class_name?.('stage-ask-field') ? f.get_parent() : f;
        let fx = m.x + (m.width - WIDTH) / 2, fy = m.y + m.height - 46, fw = WIDTH, fh = 36;
        if (field?.mapped) {
            [fx, fy] = field.get_transformed_position();
            [fw, fh] = field.get_transformed_size();
        }
        const x = Math.round(fx - m.x), bottom = Math.round(fy - m.y + fh);
        fw = Math.round(fw);
        fh = Math.round(fh);
        const listening = this._listening();
        this._rec.visible = listening;
        this._inline.visible = !listening;
        const a = listening ? this._rec : this._inline;
        a.set_width(fw);
        // St's row does not pass its width down for the height: measure the words at the width they will get
        let h = fh;
        if (!listening) {
            const node = a.get_theme_node();
            const kids = a.get_children().filter(c => c !== this._inlineSlot);
            const other = kids.reduce((n, c) => n + c.get_preferred_width(-1)[1], 0) + kids.length * 6
                + node.get_padding(St.Side.LEFT) + node.get_padding(St.Side.RIGHT);
            const words = this._entry.get_preferred_height(Math.max(40, fw - other))[1];
            h = Math.min(INLINE_MAX_H, Math.max(fh, Math.ceil(words + node.get_padding(St.Side.TOP) + node.get_padding(St.Side.BOTTOM))));
        }
        a.set_height(h);
        a.set_position(x, bottom - h);
        const cx = Math.round(Math.min(Math.max(fx + fw / 2 - WIDTH / 2, m.x + GAP), m.x + m.width - WIDTH - GAP)) - m.x;
        if (this._column.get_children()[0] !== this._spacer) {
            this._column.remove_all_children();
            this._column.add_child(this._spacer);
            this._column.add_child(this._panel);
            this._column.add_child(this._attachBox);
        }
        this._column.set_position(cx, GAP);
        this._column.set_height(Math.max(0, bottom - h - 2 * GAP));
    }

    // Mantiq's panel, as the Stage's own bottom panel (stage/public #dock): what is going on and Stop, the Earlier
    // chips, the words in large type, the paperclip, the round mic with the sound either side, the key hints
    _buildDock() {
        const d = this._dock = new St.BoxLayout({style_class: 'stage-dock', ...VERTICAL,
            reactive: true, visible: false});
        this.actor.add_child(d);
        const center = {x_align: Clutter.ActorAlign.CENTER};
        const mid = {y_align: Clutter.ActorAlign.CENTER};
        const work = new St.BoxLayout({style_class: 'stage-dock-work', ...center});
        const chip = new St.BoxLayout({style_class: 'stage-dock-wchip', ...mid});
        this._wdot = new St.Widget({style_class: 'stage-dock-wdot', ...mid});
        this._wname = new St.Label({style_class: 'stage-dock-wname', ...mid});
        chip.add_child(this._wdot);
        chip.add_child(this._wname);
        work.add_child(chip);
        this._wline = new St.Label({style_class: 'stage-dock-wline', ...mid});
        work.add_child(this._wline);
        // Translators: the button that stops the microphone
        this._stop = new St.Button({style_class: 'stage-dock-stop', label: _('Stop'), can_focus: true, ...mid,
            accessible_name: _('Stop listening')});
        this._stop.connect('clicked', guard('composer/composer', () => this._stopListening()));
        work.add_child(this._stop);
        d.add_child(work);
        this._earlierBox = new St.BoxLayout({style_class: 'stage-dock-earlier', ...center});
        d.add_child(this._earlierBox);
        this._qSlot = new St.Bin({x_expand: true, x_align: Clutter.ActorAlign.FILL});
        d.add_child(this._qSlot);
        const voice = new St.BoxLayout({style_class: 'stage-dock-voice', ...center});
        const round = (icon, cls, name, fn) => {
            const b = new St.Button({style_class: cls, can_focus: true, reactive: true, track_hover: true,
                accessible_name: name, ...mid, child: new St.Icon({icon_name: icon})});
            b.connect('clicked', guard('composer/composer', () => fn()));
            return b;
        };
        this._dclip = round('mail-attachment-symbolic', 'stage-dock-round', _('Attach a picture or file for Mantiq'),
            () => this.pickFile());
        this._dmic = round('audio-input-microphone-symbolic', 'stage-dock-mic', _('Talk to Mantiq'), () => this._talkToggle());
        this._waves = [-1, 1].map(side => this._wave(side));
        voice.add_child(this._dclip);
        voice.add_child(this._waves[0]);
        voice.add_child(this._dmic);
        voice.add_child(this._waves[1]);
        // the Stage's hand button (hand gestures) has no counterpart here: its place stays, so the mic is centred
        voice.add_child(new St.Widget({style_class: 'stage-dock-round', opacity: 0, ...mid}));
        d.add_child(voice);
        const hint = new St.BoxLayout({style_class: 'stage-dock-hint', ...center});
        for (const [keys, what] of HINTS) {
            const it = new St.BoxLayout({style_class: 'stage-dock-hint-item'});
            for (const k of keys)
                it.add_child(new St.Label({text: k === '+' ? k : _(k), style_class: k === '+' ? 'stage-dock-plus' : 'stage-dock-kbd', ...mid}));
            it.add_child(new St.Label({text: _(what), ...mid}));
            hint.add_child(it);
        }
        // Translators: the button that sends the words to Mantiq
        this._send = new St.Button({style_class: 'stage-dock-send', label: _('Send'), can_focus: true, visible: false, ...mid});
        this._send.connect('clicked', guard('composer/composer', () => this.run()));
        hint.add_child(this._send);
        d.add_child(hint);
    }

    // the sound either side of the mic: grey dots at rest; red bars from the mic's real loudness while it listens
    _wave(side) {
        const a = new St.DrawingArea({style_class: 'stage-dock-wave', y_align: Clutter.ActorAlign.CENTER});
        a._levels = [];
        a.connect('repaint', guard('composer/composer', () => {
            const cr = a.get_context();
            const [w, h] = a.get_surface_size();
            const grey = a.get_theme_node().get_foreground_color();
            const n = 32;
            for (let i = 0; i < n; i++) {
                const x = 4 + i * (w - 8) / (n - 1);
                // the newest sound next to the mic, older outwards
                const age = side < 0 ? n - 1 - i : i;
                const v = a._levels[age] ?? 0;
                const amp = Math.min(h / 2 - 2, v * (h / 2 - 2) * (1 - age / (n * 1.4)));
                if (amp > 2) {
                    cr.setSourceRGBA(0xE1 / 255, 0x1B / 255, 0x26 / 255, 0.45 + 0.55 * (1 - age / n));
                    cr.rectangle(x - 1.5, h / 2 - amp, 3, 2 * amp);
                } else {
                    cr.setSourceRGBA(grey.red / 255, grey.green / 255, grey.blue / 255, grey.alpha / 255);
                    cr.arc(x, h / 2, 1.5, 0, 2 * Math.PI);
                }
                cr.fill();
            }
            cr.$dispose();
        }));
        return a;
    }

    get eStyle() {
        return this._settings.get_string('bar-style') !== 'classic';
    }

    // the mic from the ask bar's pill: the panel opens and listens
    talk() {
        if (!this.isOpen) this.open('', 'bar');
        if (!this._listening()) this._talkToggle();
    }

    _talkToggle() {
        if (!this._mic) return;
        const was = this._listening();
        this._note = '';
        Promise.resolve(this._mic('dock')).then(r => {
            if (!was) return this._sync();
            // the words went to Mantiq: the panel shrinks back (the answer shows in the world)
            if (r) this.close();
            else {
                this._note = _('I did not hear anything. Tap the mic and try again.');
                if (this._kind === 'inline') this._entry.hint_text = this._note;
                this._sync();
            }
        }).catch(e => console.warn(`stage-world: the mic: ${e.message}`));
        this._sync();
    }

    _stopListening() {
        this._cancelMic();
        this._sync();
    }

    // a file for Mantiq: the chooser is a window of its own, so the panel steps away while it is open
    async pickFile() {
        if (!this._attach) return false;
        const text = this.isOpen ? this.text : '';
        this.close();
        let ok = false;
        try {
            ok = await this._attach.pickFile();
        } catch (e) {
            console.warn(`stage-world: attaching: ${e.message}`);
        }
        this.open(text, 'bar');
        return ok;
    }

    // what the panel shows now: listening or ready, the line beside it, Stop, Send, the Earlier chips
    _syncDock() {
        if (!this._dock.visible) return;
        const listening = this._listening();
        const online = this._online();
        const st = listening ? 'listen' : online ? 'ready' : 'offline';
        this._wdot.style_class = `stage-dock-wdot ${st}`;
        // Translators: Mantiq's panel while the microphone is on
        this._wname.text = listening ? _('Listening') : 'Mantiq';
        this._wline.text = listening ? _('Mantiq is writing down what you say')
            : this._note || (!online ? _('The Stage is not reached: your words wait here')
                : this.text.trim() ? _('Enter sends it to Mantiq') : _('ready · type, or tap the mic'));
        this._stop.visible = listening;
        if (listening) this._dmic.add_style_pseudo_class('checked');
        else this._dmic.remove_style_pseudo_class('checked');
        this._send.visible = !listening && !!this.text.trim();
        for (const w of this._waves) {
            if (listening) w._levels.unshift(this._level());
            else w._levels = [];
            w._levels.length = Math.min(w._levels.length, 40);
            w.queue_repaint();
        }
        this._placeDock();
    }

    _paintEarlier() {
        const box = this._earlierBox;
        box.destroy_all_children();
        box.visible = this.earlier.length > 0;
        if (!box.visible) return;
        // Translators: a heading over the questions asked before (shown in capitals)
        box.add_child(new St.Label({text: _('Earlier').toUpperCase(), style_class: 'stage-dock-earlier-label',
            y_align: Clutter.ActorAlign.CENTER}));
        for (const q of this.earlier) {
            const l = new St.Label({text: q, y_align: Clutter.ActorAlign.CENTER});
            l.clutter_text.ellipsize = 3;   // END
            const b = new St.Button({style_class: 'stage-dock-ech', child: l, can_focus: true,
                accessible_name: fmt(_('Earlier: {question}'), {question: q}), y_align: Clutter.ActorAlign.CENTER});
            b.connect('clicked', guard('composer/composer', () => {
                this.text = q;
                this._entry.grab_key_focus();
            }));
            box.add_child(b);
        }
    }

    _remember(q) {
        q = String(q ?? '').trim();
        if (!q) return;
        this.earlier = [q, ...this.earlier.filter(x => x !== q)].slice(0, EARLIER);
    }

    // ---------- on and off ----------

    enable() {
        const u = this._undo;
        Main.layoutManager.uiGroup.add_child(this.actor);
        u.push(() => {
            this.close();
            this.actor.get_parent()?.remove_child(this.actor);
        }, 'composer actor');
        // GNOME's app grid (Super+A) uses the same search: what is typed there moves into the composer
        const text = Main.overview.searchEntry?.clutter_text;
        if (text) {
            text.connectObject('text-changed', guard('composer/composer', () => {
                const t = text.get_text();
                if (!t || this.isOpen) return;
                Main.overview.searchEntry.set_text('');
                this.open(t, 'overview');
            }), this);
            u.push(() => text.disconnectObject(this), 'app grid search');
        }
        // the app list follows what is installed
        Shell.AppSystem.get_default().connectObject('installed-changed', guard('composer/composer', () => (this._appsCache = null)), this);
        u.push(() => Shell.AppSystem.get_default().disconnectObject(this), 'app list watch');
        Main.sessionMode.connectObject('updated',guard('composer/composer', ()=>{if(Main.sessionMode.isLocked)this.close(true);}),this);
        u.push(()=>Main.sessionMode.disconnectObject(this),'composer lock');
    }

    destroy() {
        this.close(true);
        this._undo.run();
        this._cancel?.cancel();
        if (this._remoteId) GLib.source_remove(this._remoteId);
        this._remoteId = 0;
        this.actor.destroy();
    }

    get isOpen() {
        return !!this._grab;
    }

    get pending() {
        return this.waiting.size;
    }

    get text() {
        return this._entry.get_text();
    }

    set text(t) {
        this._entry.set_text(t);
        this._entry.clutter_text.set_cursor_position(-1);
    }

    // ---------- open and close ----------

    open(text = '', from = 'bar') {
        if (Main.sessionMode.isLocked) return false;
        this._world.activate?.(Main.layoutManager.primaryIndex);
        if (!this.isOpen) {
            this._motionSerial=(this._motionSerial??0)+1;
            this.actor.reactive=true;
            this._mode(this.eStyle ? 'inline' : 'classic');
            this._place();
            this.actor.show();
            this._grab = Main.pushModal(this.actor, {actionMode: Shell.ActionMode.POPUP});
            this.from = from;
            reveal(this.actor,{dy:6,ms:MOTION.enter});
            if (this._dock.visible) {
                // the ask bar's pill grows into the panel
                this._note = '';
                this._paintEarlier();
                const pill = this._pill();
                if (pill) pill.opacity = 0;
                const d = this._dock;
                d.set_pivot_point(0.5, 1);
                d.remove_all_transitions();
                d.set_scale(enabled() ? .97 : 1,enabled() ? .97 : 1);
                move(d,{scale_x:1,scale_y:1},MOTION.enter);
                this._tick = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, guard('composer/composer', () => {
                    this._syncDock();
                    return GLib.SOURCE_CONTINUE;
                }));
            } else if (this._kind === 'inline') {
                this._recAt = 0;
                this._tick = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, guard('composer/composer', () => {
                    this._syncInline();
                    return GLib.SOURCE_CONTINUE;
                }));
            }
        }
        this._moved = false;
        this.text = text;
        this._changed();
        this._entry.grab_key_focus();
        return true;
    }

    close(immediate=false) {
        if (!this._grab) {
            if(immediate){this.actor.remove_all_transitions();this.actor.hide();}
            return;
        }
        const grab = this._grab;
        this._grab = null;
        this._cancel?.cancel();
        this._cancel = null;
        if (this._remoteId) GLib.source_remove(this._remoteId);
        this._remoteId = 0;
        this.actor.remove_all_transitions();
        this.actor.reactive=false;
        const serial=this._motionSerial=(this._motionSerial??0)+1;
        const finish=()=>{
            if(this._motionSerial!==serial)return;
            this.actor.hide();this.actor.set({opacity:255,translation_y:0});
            this._entry.set_text('');this._list.destroy_all_children();
        };
        if(immediate||Main.sessionMode.isLocked||!enabled())finish();
        else this.actor.ease({opacity:0,translation_y:6,duration:MOTION.exit,
            mode:Clutter.AnimationMode.EASE_OUT_CUBIC,onComplete:finish});
        Main.popModal(grab);
        if (this._tick) GLib.source_remove(this._tick);
        this._tick = 0;
        if (this._listening()) this._cancelMic();
        const pill = this._pill();
        if (pill) pill.opacity = 255;
        this._remote.clear();
        this._rows = [];
        this.from = null;
        // back to what was under it: the world or the app grid keep the keyboard
        if (this._world.isOpen) this._world.grab_key_focus();
    }

    // Mantiq's ask bar: the words in the panel (large, centred, no icons); the classic bar: a field over the bar's
    // field, with the search icon and the mic
    // kind: 'inline' (Mantiq's ask bar since 16 Dec: the words in the bar's own field), 'dock' (Mantiq's panel) or
    // 'classic' (a field over the classic bar's field)
    _mode(kind) {
        const e = this._entry;
        if (kind === this._kind && e.get_parent()) return;
        this._kind = kind;
        this._dock.visible = kind === 'dock';
        this._inline.visible = kind === 'inline';
        this._rec.visible = false;
        e.get_parent()?.remove_child(e);
        if (kind === 'inline') {
            this._inlineSlot.set_child(e);
            e.style_class = 'stage-composer-entry stage-inline-q';
            e.set_primary_icon(null);
            e.set_secondary_icon(null);
            e.set_position(0, 0);
            e.set_size(-1, -1);
            e.hint_text = this._askHint();
            e.clutter_text.single_line_mode = false;
            e.clutter_text.line_wrap = true;
            e.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
            e.clutter_text.line_alignment = Pango.Alignment.LEFT;
        } else if (kind === 'dock') {
            this._qSlot.set_child(e);
            e.style_class = 'stage-composer-entry stage-dock-q';
            e.set_primary_icon(null);
            e.set_secondary_icon(null);
            e.set_position(0, 0);
            e.set_size(-1, -1);
            e.hint_text = _('Type anywhere, or tap the mic');
            e.clutter_text.single_line_mode = false;
            e.clutter_text.line_wrap = true;
            e.clutter_text.line_alignment = Pango.Alignment.CENTER;
        } else {
            this.actor.add_child(e);
            e.style_class = 'stage-composer-entry';
            e.set_primary_icon(this._icons.primary);
            e.set_secondary_icon(this._icons.secondary);
            e.set_width(WIDTH);
            e.hint_text = this._searchHint();
            e.clutter_text.single_line_mode = true;
            e.clutter_text.line_wrap = false;
            e.clutter_text.line_alignment = Pango.Alignment.LEFT;
        }
    }

    // the panel at the bottom centre, the results above it
    _placeDock() {
        const m = this._world.monitor??Main.layoutManager.primaryMonitor;
        if (!m || !this._dock.visible) return;
        const w = Math.min(DOCK_W, m.width - 32);
        this._dock.set_width(w);
        const [, h] = this._dock.get_preferred_height(w);
        const top = Math.round(m.height - 8 - h);
        this._dock.set_position(Math.round((m.width - w) / 2), top);
        const x = Math.round((m.width - WIDTH) / 2);
        if (this._column.get_parent() && this._column.get_children()[0] !== this._spacer) {
            this._column.remove_all_children();
            this._column.add_child(this._spacer);
            this._column.add_child(this._panel);
            this._column.add_child(this._attachBox);
        }
        this._column.set_position(x, GAP);
        this._column.set_height(Math.max(0, top - 2 * GAP));
    }

    // the field where the bar's field is (wider), the results above it (or below a bar at the top)
    _place() {
        const m = this._world.monitor??Main.layoutManager.primaryMonitor;
        if (!m) return;
        this.actor.set_position(m.x, m.y);
        this.actor.set_size(m.width, m.height);
        if (this._dock.visible) {
            this._placeDock();
            return;
        }
        if (this._kind === 'inline') {
            this._placeInline();
            return;
        }
        const field = this._field?.();
        let fx = m.x + m.width / 2, fy = m.y + m.height - 46, fh = 38;
        if (field?.mapped) {
            const [x, y] = field.get_transformed_position();
            const [w, h] = field.get_transformed_size();
            fx = x + w / 2;
            fy = y;
            fh = h;
        }
        const x = Math.round(Math.min(Math.max(fx - WIDTH / 2, m.x + GAP), m.x + m.width - WIDTH - GAP)) - m.x;
        this._entry.set_position(x, Math.round(fy - m.y));
        this._entry.set_height(fh);
        const above = fy - m.y > m.height / 2;
        this._column.remove_all_children();
        if (above) {
            this._column.add_child(this._spacer);
            this._column.add_child(this._panel);
            this._column.add_child(this._attachBox);
            this._column.set_position(x, GAP);
            this._column.set_height(Math.max(0, fy - m.y - 2 * GAP));
        } else {
            this._column.add_child(this._attachBox);
            this._column.add_child(this._panel);
            this._column.add_child(this._spacer);
            this._column.set_position(x, fy - m.y + fh + GAP);
            this._column.set_height(Math.max(0, m.height - (fy - m.y + fh) - 2 * GAP));
        }
    }

    // ---------- searching ----------

    _changed() {
        if (!this.isOpen) return;
        this._note = '';
        this._sync();
        if (this._kind === 'inline') {
            this._entry.hint_text = this._askHint();
            this._placeInline();
        }
        this._moved = false;
        this._remote.clear();
        this._cancel?.cancel();
        this._cancel = null;
        if (this._remoteId) GLib.source_remove(this._remoteId);
        this._remoteId = 0;
        this._render();
        const q = this.text.trim();
        this.waiting = new Set();
        if (searchable(q) && !isHelp(q)) {
            this._remoteId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REMOTE_DELAY_MS, guard('composer/composer', () => {
                this._remoteId = 0;
                this._askProviders(q).catch(e => console.warn(`stage-world: composer search: ${e.message}`));
                return GLib.SOURCE_REMOVE;
            }));
        }
    }

    // GNOME's own search providers, as its overview holds them: started with the shell, in the user's order, and
    // kept in step with the user's search settings and what is installed. (A second set loaded here would have
    // its own D-Bus proxies, and their first calls can hang while the services start.)
    get providers() {
        return Main.overview.searchController?._searchResults?._providers?.filter(p => p.isRemoteProvider) ?? [];
    }

    async _askProviders(q) {
        const serial = ++this._serial;
        const cancel = new Gio.Cancellable();
        this._cancel = cancel;
        const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
        this.waiting = new Set(this.providers.map(p => p.id));
        await Promise.all(this.providers.map(async p => {
            try {
                const ids = await within(p.getInitialResultSet(terms, cancel), PROVIDER_BUDGET_MS);
                if (cancel.is_cancelled() || !ids?.length) return;
                const some = (p.filterResults ? p.filterResults(ids, PER_PROVIDER) : ids).slice(0, PER_PROVIDER);
                const metas = await within(p.getResultMetas(some, cancel), PROVIDER_BUDGET_MS);
                if (!metas || cancel.is_cancelled() || serial !== this._serial) return;
                this._remote.set(p, {terms, metas: new Map(metas.map(x => [x.id, x])),
                    group: remoteGroup(p.appInfo?.get_id() ?? p.id, p.appInfo?.get_name()),
                    items: metas.map(x => ({id: x.id, name: x.name, description: x.description}))});
                this._render();
            } catch (e) {
                if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    console.warn(`stage-world: provider ${p.id}: ${e.message}`);
            } finally {
                if (serial === this._serial) this.waiting.delete(p.id);
            }
        }));
    }

    _apps() {
        this._appsCache ??= Shell.AppSystem.get_default().get_installed().filter(a => a.should_show()).map(a => ({
            id: a.get_id(),
            name: a.get_display_name() ?? a.get_name(),
            words: [a.get_generic_name?.(), ...(a.get_keywords?.() ?? []), a.get_executable(), a.get_id()]
                .filter(Boolean).join(' '),
        }));
        return this._appsCache;
    }

    _windows() {
        const tracker = Shell.WindowTracker.get_default();
        return global.display.get_tab_list(Meta.TabList.NORMAL, null).filter(w => isWorldWindow(w)).map(w => ({
            id: w.get_id(), title: w.get_title() ?? '', app: tracker.get_window_app(w)?.get_name() ?? '', win: w,
        }));
    }

    get state() {
        const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        const notes = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        const color = new Gio.Settings({schema_id: 'org.gnome.settings-daemon.plugins.color'});
        const sys = SystemActions.getDefault();
        const nm = this._nm();
        return {
            dark: iface.get_string('color-scheme') === 'prefer-dark',
            dnd: !notes.get_boolean('show-banners'),
            night: color.get_boolean('night-light-enabled'),
            wifi: nm ? nm.wireless_enabled : undefined,
            can: {lock: sys.canLockScreen, suspend: sys.canSuspend, restart: sys.canRestart,
                poweroff: sys.canPowerOff, logout: sys.canLogout},
            focus: this._focus()?.mode,
            focusLabel: this._focus()?.label,
            tools: !!this._tools(),
            attach: !!this._attach,
        };
    }

    // NetworkManager's client as GNOME's own network indicator holds it, when this computer has Wi-Fi
    _nm() {
        const client = Main.panel.statusArea.quickSettings?._network?._client;
        const wifi = client?.get_devices?.().some(d => d.get_device_type?.() === 2 /* NM.DeviceType.WIFI */);
        return wifi ? client : null;
    }

    _render() {
        const q = this.text;
        const wins = this._windows();
        this._winById = new Map(wins.map(w => [w.id, w.win]));
        const remote = [...this._remote].map(([provider, r]) => ({...r, provider}));
        this._rows = compose(q, {apps: this._apps(), windows: wins, remote, state: this.state,
            web: this._settings.get_string('web-search'), views: this._views()?.list() ?? []})
            .filter(r => r.kind !== 'ask' || this._mantiq());
        if (!this._moved) this._sel = defaultRow(this._rows);
        else this._sel = Math.min(Math.max(this._sel, 0), this._rows.length - 1);
        this._draw();
    }

    _draw() {
        this._list.destroy_all_children();
        this._panel.visible = this._rows.length > 0;
        let group = null;
        this._rows.forEach((r, i) => {
            if (r.group !== group) {
                group = r.group;
                this._list.add_child(new St.Label({text: groupLabel(group).toUpperCase(), style_class: 'stage-composer-group'}));
            }
            this._list.add_child(this._row(r, i));
        });
        this._showSelection();
    }

    _row(r, i) {
        const b = new St.Button({style_class: 'stage-composer-row', x_expand: true, can_focus: false,
            // Translators: a result's name for screen readers: its group (Apps, Files, …) and its words
            reactive: true, track_hover: true, accessible_name: fmt(_('{group}: {label}'), {group: groupLabel(r.group), label: oneLine(r.label, 90)})});
        const box = new St.BoxLayout({x_expand: true, style_class: 'stage-composer-row-box'});
        const icon = new St.Bin({style_class: 'stage-composer-row-icon', y_align: Clutter.ActorAlign.CENTER});
        icon.set_child(this._icon(r));
        box.add_child(icon);
        const words = new St.BoxLayout({...VERTICAL, x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        const title = new St.Label({text: oneLine(r.label, 90), style_class: 'stage-composer-title'});
        const sub = new St.Label({text: oneLine(r.sub), style_class: 'stage-composer-sub', visible: !!oneLine(r.sub)});
        for (const l of [title, sub]) l.clutter_text.ellipsize = 3;   // END
        words.add_child(title);
        words.add_child(sub);
        box.add_child(words);
        // Translators: the Enter key, shown on the chosen result
        const kbd = new St.Label({text: _('Enter'), style_class: 'stage-composer-kbd', y_align: Clutter.ActorAlign.CENTER,
            visible: false});
        box.add_child(kbd);
        b.set_child(box);
        b._kbd = kbd;
        b._index = i;
        b.connect('clicked', guard('composer/composer', () => this.run(i)));
        return b;
    }

    _icon(r) {
        const app = id => Shell.AppSystem.get_default().lookup_app(id);
        try {
            switch (r.kind) {
            case 'app':
                return app(r.id)?.create_icon_texture(26) ?? null;
            case 'window': {
                const w = this._winById.get(r.id);
                return (w && Shell.WindowTracker.get_default().get_window_app(w)?.create_icon_texture(26)) ?? null;
            }
            case 'remote': {
                const meta = this._remote.get(r.provider)?.metas.get(r.id);
                return meta?.createIcon?.(26) ??
                    new St.Icon({gicon: r.provider.appInfo?.get_icon() ?? null, icon_size: 26});
            }
            case 'action':
                return new St.Icon({icon_name: ACTION_ICONS[r.id] ?? 'system-run-symbolic', icon_size: 18});
            case 'copy':
                return new St.Icon({icon_name: 'accessories-calculator-symbolic', icon_size: 18});
            case 'view': case 'view-save': case 'view-forget':
                return new St.Icon({icon_name: r.kind === 'view-forget' ? 'edit-delete-symbolic' : 'view-grid-symbolic',
                    icon_size: 18});
            case 'web':
                return new St.Icon({icon_name: 'web-browser-symbolic', icon_size: 18});
            case 'ask': case 'fill': {
                const stage = GioUnix.DesktopAppInfo.new('assistant-stage.desktop');
                return stage ? new St.Icon({gicon: stage.get_icon(), icon_size: 22})
                    : new St.Icon({icon_name: 'dialog-question-symbolic', icon_size: 18});
            }
            }
        } catch {}
        return new St.Icon({icon_name: 'system-search-symbolic', icon_size: 18});
    }

    _showSelection() {
        const rows = this._list.get_children().filter(c => c._index !== undefined);
        for (const b of rows) {
            const on = b._index === this._sel;
            b[on ? 'add_style_pseudo_class' : 'remove_style_pseudo_class']('selected');
            b._kbd.visible = on;
            if (on && this._panel.visible) ensureActorVisibleInScrollView(this._scroll, b);
        }
    }

    _move(d) {
        if (!this._rows.length) return;
        this._moved = true;
        this._sel = ((this._sel < 0 ? 0 : this._sel + d) + this._rows.length) % this._rows.length;
        this._showSelection();
    }

    // the thumbnails of what goes with the next question
    _paintAttach() {
        const box = this._attachBox;
        box.destroy_all_children();
        const list = this._attach?.list ?? [];
        list.forEach((a, i) => {
            const chip = new St.BoxLayout({style_class: 'stage-composer-attach-item'});
            const pic = new St.Widget({style_class: 'stage-composer-attach-pic',
                style: `background-image: url("file://${a.file}"); background-size: cover;`});
            chip.add_child(pic);
            chip.add_child(new St.Label({text: a.name, style_class: 'stage-composer-attach-name',
                y_align: Clutter.ActorAlign.CENTER}));
            const x = new St.Button({label: '×', style_class: 'stage-composer-attach-remove', can_focus: true,
                accessible_name: fmt(_('Remove {name}'), {name: a.name})});
            x.connect('clicked', guard('composer/composer', () => this._attach.remove(i)));
            chip.add_child(x);
            chip.removeButton = x;
            box.add_child(chip);
        });
        box.visible = list.length > 0;
        if (list.length && !this._entry.text) this._entry.hint_text = _('Say something about it, or press Enter to send');
        else this._entry.hint_text = this._searchHint();
    }

    get attachments() {
        return (this._attach?.list ?? []).map(a => ({name: a.name, path: a.path}));
    }

    _onKey(e) {
        if (!this.isOpen) return Clutter.EVENT_PROPAGATE;
        // Ctrl+V with a picture on the clipboard (GNOME's Print Screen copies one): it goes to Mantiq with the question
        const sym = e.get_key_symbol();
        if (this._attach && (sym === Clutter.KEY_v || sym === Clutter.KEY_V) &&
            (e.get_state() & Clutter.ModifierType.CONTROL_MASK) && this._attach.clipboardImage()) {
            this._attach.pasteImage().catch(err => console.warn(`stage-world: attaching: ${err.message}`));
            return Clutter.EVENT_STOP;
        }
        switch (e.get_key_symbol()) {
        case Clutter.KEY_Escape:
            // Mantiq's panel: the first Esc stops the mic or clears the words, the next one shrinks it back
            if ((this._dock.visible || this._kind === 'inline') && this._listening()) this._stopListening();
            else if ((this._dock.visible || this._kind === 'inline') && this.text) this.text = '';
            else this.close();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Down: case Clutter.KEY_Tab:
            this._move(1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Up: case Clutter.KEY_ISO_Left_Tab:
            this._move(-1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Return: case Clutter.KEY_KP_Enter:
            // Shift+Enter: a new line in Mantiq's panel
            if (this._dock.visible && (e.get_state() & Clutter.ModifierType.SHIFT_MASK)) return Clutter.EVENT_PROPAGATE;
            this.run();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    // ---------- what a row does ----------

    run(i = this._sel) {
        // with pictures attached, Enter is a question to Mantiq (the words, if any, go with them)
        if (this._attach?.list.length && this._ask && i === this._sel) {
            const text = this.text;
            this._remember(text);
            this.close();
            return this._ask(text);
        }
        const r = this._rows[i];
        if (!r) return false;
        if (r.kind === 'fill') {
            this.text = r.id;
            return true;
        }
        // asking Mantiq: the world stays (the answer shows at its centre)
        if (r.kind === 'ask' && this._ask) {
            this._remember(r.id);
            this.close();
            if (this._ask(r.id)) return true;
        }
        const from = this.from;
        const candidates=r.kind==='app'?Shell.AppSystem.get_default().lookup_app(r.id)?.get_windows().filter(w=>!w.get_transient_for())??[]:[];
        const win = r.kind === 'window' ? this._winById.get(r.id) :
            candidates.find(w=>w.get_monitor()===this._world.monitor.index)??candidates[0]??null;
        const remote = r.kind === 'remote' ? this._remote.get(r.provider) : null;
        if (r.kind === 'app'&&!win) this._world.prepareApplication(r.id);
        else if (r.kind === 'remote' || r.kind === 'web') this._world.prepareApplication();
        this.close();
        // leave what was under the composer: the world flies into a chosen window, else steps aside
        if (this._world.state !== 'closed') {
            if (win) {
                this._world.close(win, 'search');
                return true;
            }
            this._world.closeNow('search');
        }
        if (from === 'overview' || Main.overview.visible) Main.overview.hide();
        try {
            this._do(r, win, remote);
        } catch (e) {
            console.warn(`stage-world: composer: "${r.label}" failed: ${e.message}`);
        }
        return true;
    }

    _do(r, win, remote) {
        switch (r.kind) {
        case 'app':
            if(win)this._world.focusWindow(win);
            else Shell.AppSystem.get_default().lookup_app(r.id)?.activate();
            break;
        case 'window':
            if (win) this._world.focusWindow(win);
            break;
        case 'remote':
            r.provider.activateResult(r.id, remote?.terms ?? []);
            break;
        case 'copy':
            // Translators: a message on screen: {value} (a calculator's answer) is on the clipboard
            this._copy(r.id, fmt(_('Copied {value}'), {value: r.id}));
            break;
        case 'web':
            this.openUri(r.id);
            break;
        case 'ask':
            // read-only: the Stage opens and the question waits on the clipboard; nothing is typed for you
            this._copy(r.id, _('Your question is copied: paste it in the Stage'));
            this.openStage();
            break;
        case 'action':
            this._action(r.id);
            break;
        case 'view-save':
            this._views()?.save(r.id);
            break;
        case 'view':
            this._views()?.restore(r.id);
            break;
        case 'view-forget':
            this._views()?.forget(r.id);
            break;
        }
    }

    _copy(text, say) {
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
        showOsd(Gio.ThemedIcon.new('edit-copy-symbolic'), say, null, null);
    }

    _action(id) {
        if (id.startsWith('focus-')) {
            this._focus()?.set(id === 'focus-off' ? 'off' : id.slice(6));
            return;
        }
        if (['clipboard', 'emoji', 'keys'].includes(id)) {
            this._tools()?.open(id);
            return;
        }
        if (id === 'attach-shot') {
            this._attach?.attachLastScreenshot().then(ok => {
                if (ok) this.open('', 'bar');
            }).catch(e => console.warn(`stage-world: attaching: ${e.message}`));
            return;
        }
        const sys = SystemActions.getDefault();
        const toggle = (schema, key) => {
            const s = new Gio.Settings({schema_id: schema});
            s.set_boolean(key, !s.get_boolean(key));
        };
        switch (id) {
        case 'lock': sys.activateLockScreen(); break;
        case 'suspend': sys.activateSuspend(); break;
        case 'restart': sys.activateRestart(); break;
        case 'poweroff': sys.activatePowerOff(); break;
        case 'logout': sys.activateLogout(); break;
        case 'screenshot': sys.activateScreenshotUI(); break;
        case 'dark': {
            const s = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
            s.set_string('color-scheme', s.get_string('color-scheme') === 'prefer-dark' ? 'default' : 'prefer-dark');
            break;
        }
        case 'dnd': toggle('org.gnome.desktop.notifications', 'show-banners'); break;
        case 'night': toggle('org.gnome.settings-daemon.plugins.color', 'night-light-enabled'); break;
        case 'wifi': {
            const nm = this._nm();
            if (nm) nm.wireless_enabled = !nm.wireless_enabled;
            break;
        }
        case 'now': this._now?.()?.open(); break;
        case 'world': this._world.open(); break;
        case 'apps': Main.overview.showApps(); break;
        }
    }

    // what the panel shows, for the tests
    _askHint() {
        return this._mantiq() ? _('Ask Mantiq, or search apps and files') : _('Search apps and files');
    }

    _searchHint() {
        // Translators: the hint in the search field; typing ? shows the help
        return this._mantiq() ? _('Search apps, files, settings, or ask Mantiq  ( ? for help )') : _('Search apps, files and settings  ( ? for help )');
    }

    get rows() {
        return this._rows.map((r, i) => ({group: r.group, kind: r.kind, id: typeof r.id === 'string' ? r.id : String(r.id),
            label: r.label, sub: r.sub, selected: i === this._sel}));
    }
}
