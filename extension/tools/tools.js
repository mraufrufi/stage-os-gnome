// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Everyday tools: clipboard history (Super+Shift+V), emoji (Super+Shift+E) and the keys sheet (Super+/), each a
// picker in the Stage glass. What they pick goes into the app that had the keyboard: through the input method, as
// the on-screen keyboard types, or (an app without one) from the clipboard with the paste keys. Every change to GNOME
// goes through one undo stack, so off gives GNOME back at once; the history lives in memory only (pins are kept).
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ago} from '../lib/stage.js';
import {KEY_ROWS, clipLine, forget, formatAccel, keySheet, listClips, looksSecret, parseEmojiTest, pin, remember,
    searchEmoji, useEmoji} from '../lib/tools.js';
import {Undo} from '../lib/undo.js';
import {Picker} from './picker.js';
import {guard} from '../lib/guard.js';
import {_, fmt} from '../lib/i18n.js';

const EMOJI_FILE = '/usr/share/unicode/emoji/emoji-test.txt';
const TEXT_TYPES = ['text/plain;charset=utf-8', 'text/plain', 'UTF8_STRING', 'STRING', 'TEXT'];
const CLIP_LONGEST = 100000;
// a terminal pastes with Ctrl+Shift+V
const TERMINALS = /terminal|ptyxis|console|kgx|kitty|alacritty|wezterm|foot|tilix|konsole|xterm/i;

const label = (text, style, extra = {}) => new St.Label({text, style_class: style, ...extra});

export class Tools {
    constructor({settings}) {
        this._settings = settings;
        this._undo = new Undo((what, e) => console.warn(`stage-world: tools undo "${what}" failed: ${e.message}`));
        this.history = [];
        this.picker = null;
        this.kind = null;
        this.pasted = null;
        this._emoji = null;
    }

    enable() {
        const s = this._settings;
        // the pins come back; the rest of the history was never written down
        this.history = s.get_strv('clipboard-pins').map(text => ({text, at: 0, pinned: true, source: ''}));
        const sel = global.display.get_selection();
        sel.connectObject('owner-changed', guard('tools/tools', (o, type, owner) => {
            if (type === Meta.SelectionType.SELECTION_CLIPBOARD) this._copied(owner);
        }), this);
        this._undo.push(() => sel.disconnectObject(this), 'the clipboard watch');
        s.connectObject('changed::clipboard-history', guard('tools/tools', () => {
            if (!s.get_boolean('clipboard-history')) this.history = this.history.filter(h => h.pinned);
        }), this);
        this._undo.push(() => s.disconnectObject(this), 'the settings');

        const keys = {'clipboard-key': 'clipboard', 'emoji-key': 'emoji', 'keys-key': 'keys'};
        for (const [key, kind] of Object.entries(keys)) {
            Main.wm.addKeybinding(key, s, Meta.KeyBindingFlags.NONE, Shell.ActionMode.NORMAL, () => this.open(kind));
            this._undo.push(() => Main.wm.removeKeybinding(key), `the ${kind} key`);
        }
        this._undo.push(() => {
            this.close();
            this._vkbd?.run_dispose();
            this._vkbd = null;
            if (this._pasteId) GLib.source_remove(this._pasteId);
            this._pasteId = 0;
            if (this._keysId) GLib.source_remove(this._keysId);
            this._keysId = 0;
            this.history = [];
        }, 'the pickers');
    }

    // ---------- the clipboard ----------

    _copied(owner) {
        // When the app that copied goes, Mutter keeps a plain copy of the text (its clipboard manager) without the
        // password manager's mark: after a marked copy, that one is not kept either.
        if (!owner) return; // the app went; Mutter's copy follows
        const afterSecret = this._secret;
        this._secret = false;
        if (!this._settings.get_boolean('clipboard-history')) return;
        const types = global.display.get_selection().get_mimetypes(Meta.SelectionType.SELECTION_CLIPBOARD);
        if (looksSecret(types)) {
            this._secret = true;
            return;
        }
        if (afterSecret && owner instanceof Meta.SelectionSourceMemory) return;
        if (!types.some(t => TEXT_TYPES.includes(t))) return;
        // Mutter's own copy (or ours) keeps the app the text came from
        const source = owner instanceof Meta.SelectionSourceMemory ? ''
            : Shell.WindowTracker.get_default().focus_app?.get_name() ?? '';
        St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (c, text) => {
            if (!this._undo || typeof text !== 'string' || text.length > CLIP_LONGEST) return;
            this.history = remember(this.history, text, {source});
            if (this.kind === 'clipboard') this.picker?.refresh(true);
        });
    }

    _savePins() {
        this._settings.set_strv('clipboard-pins', this.history.filter(h => h.pinned).map(h => h.text));
    }

    pin(text, on = true) {
        this.history = pin(this.history, text, on);
        this._savePins();
    }

    forget(text) {
        const was = this.history.find(h => h.text === text)?.pinned;
        this.history = forget(this.history, text);
        if (was) this._savePins();
    }

    _clipItems(q) {
        if (!this._settings.get_boolean('clipboard-history') && !this.history.length) {
            // Translators: clipboard-history is the setting's name: keep it as it is
            this.picker?.setEmpty(_('Clipboard history is off (the setting clipboard-history)'));
            return [];
        }
        this.picker?.setEmpty(q ? _('Nothing copied has those words') : _('Nothing copied yet. Copy something and it shows here'));
        const now = Date.now();
        return listClips(this.history, q).map(h => {
            const b = new St.Button({style_class: 'stage-picker-row', x_expand: true, can_focus: false});
            const box = new St.BoxLayout({style_class: 'stage-picker-row-box', x_expand: true});
            box.add_child(label(clipLine(h.text, 90), 'stage-picker-title', {x_expand: true}));
            const sub = [h.source, h.at ? ago(h.at, now) : ''].filter(Boolean).join(' · ');
            if (sub) box.add_child(label(sub, 'stage-picker-sub'));
            if (h.pinned) box.add_child(new St.Icon({icon_name: 'view-pin-symbolic', style_class: 'stage-picker-pin'}));
            b.set_child(box);
            b.clipText = h.text;
            return {actor: b, text: h.text, pick: () => this._pickClip(h.text)};
        });
    }

    _pickClip(text) {
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
        this.close();
        this.paste(text, {copied: true});
    }

    _clipKey(e, picker) {
        const sym = e.get_key_symbol(), ctrl = e.get_state() & Clutter.ModifierType.CONTROL_MASK;
        const it = picker.selected;
        if (!it) return Clutter.EVENT_PROPAGATE;
        if (ctrl && (sym === Clutter.KEY_p || sym === Clutter.KEY_P)) {
            this.pin(it.text, !this.history.find(h => h.text === it.text)?.pinned);
            picker.refresh(true);
            return Clutter.EVENT_STOP;
        }
        if (sym === Clutter.KEY_Delete && (ctrl || !picker.text)) {
            this.forget(it.text);
            picker.refresh(true);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    // ---------- emoji ----------

    get emoji() {
        if (!this._emoji) {
            try {
                this._emoji = parseEmojiTest(new TextDecoder().decode(GLib.file_get_contents(EMOJI_FILE)[1]));
            } catch (e) {
                console.warn(`stage-world: no emoji list at ${EMOJI_FILE}: ${e.message}`);
                this._emoji = [];
            }
        }
        return this._emoji;
    }

    _emojiItems(q) {
        const list = this.emoji;
        this.picker?.setEmpty(list.length ? _('No emoji by that name') : fmt(_('No emoji list on this computer ({file})'), {file: EMOJI_FILE}));
        const byE = new Map(list.map(x => [x.e, x]));
        const button = x => {
            const b = new St.Button({style_class: 'stage-picker-emoji', label: x.e, can_focus: false});
            b.emoji = x.e;
            return {actor: b, emoji: x, pick: () => this._pickEmoji(x.e)};
        };
        const out = [];
        if (!q) {
            const recent = this._settings.get_strv('emoji-recent').map(e => byE.get(e) ?? {e, name: '', group: ''});
            if (recent.length) {
                // Translators: a heading in the emoji picker: the emoji used lately
                out.push({actor: label(_('Recent'), 'stage-picker-head')});
                out.push(...recent.map(button));
                out.push({actor: label(_('Smileys and people'), 'stage-picker-head')});
            }
        }
        out.push(...searchEmoji(list, q, q ? 80 : 60).map(button));
        return out;
    }

    _pickEmoji(e) {
        this._settings.set_strv('emoji-recent', useEmoji(this._settings.get_strv('emoji-recent'), e));
        this.close();
        this.paste(e);
    }

    // ---------- the keys sheet ----------

    // [{group, what, keys}] read now: GNOME's own settings, ours, and the keys that are not settings
    keyRows() {
        const source = Gio.SettingsSchemaSource.get_default();
        const cache = new Map();
        const gs = id => {
            if (!cache.has(id)) {
                const schema = source.lookup(id, true);
                cache.set(id, schema ? new Gio.Settings({settings_schema: schema}) : null);
            }
            return cache.get(id);
        };
        return KEY_ROWS.map(([group, what, where]) => {
            let keys = [];
            if (where.fixed) {
                keys = [_(where.fixed)];
            } else if (where.ours) {
                keys = this._settings.get_strv(where.ours).map(formatAccel);
            } else {
                const s = gs(where.schema);
                if (s?.settings_schema.has_key(where.key)) keys = s.get_strv(where.key).map(formatAccel);
            }
            return {group: _(group), what: _(what), keys: keys.filter(Boolean)};
        });
    }

    _keyItems(q) {
        this.picker?.setEmpty(_('No keys with those words'));
        const out = [];
        for (const g of keySheet(this.keyRows(), q)) {
            out.push({actor: label(g.group, 'stage-picker-head')});
            for (const r of g.items) {
                const b = new St.Button({style_class: 'stage-picker-row', x_expand: true, can_focus: false});
                const box = new St.BoxLayout({style_class: 'stage-picker-row-box', x_expand: true});
                box.add_child(label(r.what, 'stage-picker-title', {x_expand: true}));
                for (const k of r.keys) box.add_child(label(k, 'stage-composer-kbd'));
                b.set_child(box);
                out.push({actor: b, row: r, pick: () => this.close()});
            }
        }
        return out;
    }

    // ---------- the pickers ----------

    open(kind) {
        if (this.picker) {
            const was = this.kind;
            this.close();
            if (was === kind) return null;
        }
        if (Main.modalCount > 0 && !Main.overview.visible) return null;
        const opts = {
            clipboard: {name: 'stage-clipboard', title: _('Clipboard'), placeholder: _('Search what you copied'),
                // Translators: the clipboard history's hint: the keys and what they do (Ctrl+P pins the chosen copy)
                hint: _('Enter pastes · Ctrl+P pins · Delete forgets · Esc closes'), fill: q => this._clipItems(q),
                onKey: (e, p) => this._clipKey(e, p)},
            emoji: {name: 'stage-emoji', title: _('Emoji'),
                // Translators: the emoji picker's search field; emoji are found by their English names (Unicode's)
                placeholder: _('Search emoji: heart, thumbs up, moon'),
                cols: 10, width: 520, fill: q => this._emojiItems(q), describe: it => it?.emoji.name ?? ''},
            // Translators: the keys sheet: a list of the keyboard shortcuts
            keys: {name: 'stage-keys', title: _('Keys'), placeholder: _('Search the keys'), width: 620,
                // Translators: Settings → Keyboard is GNOME Settings' Keyboard page: use GNOME's own words for it
                hint: _('The keys as they are set now; change GNOME\'s in Settings → Keyboard'),
                fill: q => this._keyItems(q)},
        }[kind];
        if (!opts) return null;
        if (Main.overview.visible) Main.overview.hide();
        this.kind = kind;
        this.picker = new Picker(opts);
        this.picker.onClose = () => {
            this.picker = null;
            this.kind = null;
        };
        return this.picker;
    }

    close() {
        this.picker?.close();
        this.picker = null;
        this.kind = null;
    }

    // ---------- typing into the app ----------

    // Types text into the app that has the keyboard once the picker is gone: through the input method when the app
    // takes one (GTK and Qt apps on Wayland), else with the paste keys from the clipboard. Resolves to how: 'im' or
    // 'keys' ('' when the tools went off first).
    paste(text, {copied = false} = {}) {
        if (this._pasteId) GLib.source_remove(this._pasteId);
        const t0 = GLib.get_monotonic_time();
        return new Promise(resolve => {
            this._pasteId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 40, guard('tools/tools', () => {
                const im = Main.inputMethod;
                const waited = (GLib.get_monotonic_time() - t0) / 1000;
                if (im.currentFocus && !Main.modalCount) {
                    im.commit(text);
                    this.pasted = {how: 'im', text};
                } else if (waited < 600) {
                    return GLib.SOURCE_CONTINUE;
                } else {
                    if (!copied) St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
                    this._pasteKeys();
                    this.pasted = {how: 'keys', text};
                }
                this._pasteId = 0;
                resolve(this.pasted.how);
                return GLib.SOURCE_REMOVE;
            }));
        });
    }

    _pasteKeys() {
        if (!this._vkbd) {
            const seat = Clutter.get_default_backend().get_default_seat();
            this._vkbd = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        }
        const app = Shell.WindowTracker.get_default().focus_app;
        const shift = TERMINALS.test(`${app?.get_id() ?? ''} ${app?.get_name() ?? ''}`);
        const mods = [Clutter.KEY_Control_L, ...shift ? [Clutter.KEY_Shift_L] : []];
        // the modifiers down, then V, then the modifiers up: a step apart, as hands do
        const steps = [...mods.map(k => [k, true]), [Clutter.KEY_v, true], [Clutter.KEY_v, false],
            ...[...mods].reverse().map(k => [k, false])];
        const dev = this._vkbd;
        const next = () => {
            const [k, down] = steps.shift();
            dev.notify_keyval(GLib.get_monotonic_time(), k, down ? Clutter.KeyState.PRESSED : Clutter.KeyState.RELEASED);
            if (!steps.length) {
                this._keysId = 0;
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        };
        next();
        this._keysId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 15, guard('tools/tools', () => (this._vkbd ? next() : GLib.SOURCE_REMOVE)));
    }

    destroy() {
        const failed = this._undo.run();
        this._undo = null;
        return failed;
    }
}
