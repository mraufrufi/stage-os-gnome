// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The Mantiq chip in the top bar: what Mantiq is doing and how many things need the user, from the Stage on this computer
// (stage/client.js, shared with the world). A click opens the Stage. It sends nothing and touches no other app.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

import {cardLink, isLocalUrl, stageCommand} from './lib/stage.js';
import {guard} from './lib/guard.js';
import {_, ngettext, fmt} from './lib/i18n.js';


const STAGE_DESKTOP = 'assistant-stage.desktop';   // the user's own Stage launcher (a Chrome app window)
const STAGE_CLASS = 'AssistantStage';               // its window's class (the launcher's --class)
const DEFAULT_URL = 'http://127.0.0.1:8796';

// Open the Stage: the user's own launcher (a Chrome app window) for the usual address, else the browser. With a card,
// at that card (the Stage's own /#go=<id> link); when the Stage's window is already open, it comes forward instead
// (a second window would pile up). Only opens it: nothing is sent to the Stage.
// hash: a part of the Stage's settings ('settings/voice', from a card's `open` button).
export function openStage(settings, cardId = null, hash = null) {
    const u = settings.get_string('stage-url').replace(/\/+$/, '');
    const url = isLocalUrl(u) ? u : DEFAULT_URL;
    const ctx = () => global.create_app_launch_context(0, -1);
    try {
        const link = hash && /^settings\/[\w-]{1,40}$/.test(hash) ? `${url}/#${hash}` : cardId ? cardLink(url, cardId) : null;
        if (link) {
            const open = global.get_window_actors().map(a => a.meta_window).find(w => w?.get_wm_class() === STAGE_CLASS);
            if (open) {
                open.activate(global.get_current_time());
                return 'activated';
            }
        }
        const app = url === DEFAULT_URL ? GioUnix.DesktopAppInfo.new(STAGE_DESKTOP) : null;
        const cmd = app && link ? stageCommand(app.get_commandline(), DEFAULT_URL, link) : null;
        if (cmd) {
            Gio.AppInfo.create_from_commandline(cmd, 'Assistant', Gio.AppInfoCreateFlags.NONE).launch([], ctx());
            return 'card';
        }
        if (app) app.launch([], ctx());
        else Gio.AppInfo.launch_default_for_uri(link ?? url, ctx());
        return link && !app ? 'card' : 'stage';
    } catch (e) {
        console.warn(`stage-world: could not open the Stage: ${e.message}`);
        return null;
    }
}

// "needs you" in the ask bar is a raised hand and the number:
// the theme's outline hand (Yaru has one), else ours
const NEEDS_ICON = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('icons/needs-you-symbolic.svg');
const MANTIQ_ICON = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('icons/mantiq-symbolic.svg');

export const MantiqChip = GObject.registerClass(
class StageMantiqChip extends PanelMenu.Button {
    // client: the Stage (stage/client.js), shared with the world
    _init(settings, client) {
        super._init(0.5, 'Mantiq', true);
        this._settings = settings;
        this._client = client;
        this.add_style_class_name('stage-chip');
        const box = new St.BoxLayout({style_class: 'stage-chip-box', y_align: Clutter.ActorAlign.CENTER});
        this._dot = new St.Widget({style_class: 'stage-chip-dot offline', y_align: Clutter.ActorAlign.CENTER});
        this._label = new St.Label({style_class: 'stage-chip-label', text: 'Mantiq', y_align: Clutter.ActorAlign.CENTER});
        this._count = new St.Label({style_class: 'stage-chip-count', visible: false, y_align: Clutter.ActorAlign.CENTER});
        this._hand = new St.Icon({style_class: 'stage-chip-hand', gicon: new Gio.ThemedIcon({name: 'hand-open-symbolic'}),
            fallback_gicon: new Gio.FileIcon({file: NEEDS_ICON}), visible: false,
            y_align: Clutter.ActorAlign.CENTER});
        box.add_child(this._hand);
        box.add_child(this._dot);
        // Mantiq's mark before its name (shown and hidden with the name)
        this._mark = new St.Icon({style_class: 'stage-chip-mark', gicon: new Gio.FileIcon({file: MANTIQ_ICON}),
            y_align: Clutter.ActorAlign.CENTER});
        this._label.bind_property('visible', this._mark, 'visible', GObject.BindingFlags.SYNC_CREATE);
        box.add_child(this._mark);
        box.add_child(this._label);
        box.add_child(this._count);
        this.add_child(box);
        // hovering the hand says it in words, above the bar
        this._tip = new St.Label({style_class: 'stage-chip-tip', visible: false});
        Main.layoutManager.uiGroup.add_child(this._tip);
        this.connect('notify::hover', guard('chip', () => this._syncTip()));

        this.summary = client.summary;
        this.opener = () => this._openStage();   // tests replace it
        // (Mantiq's licence can take the chip away while the Stage tells its listeners something: not after that)
        this._unlisten = client.listen(() => {if (!this._gone) this._show();});
        this._show();
    }

    vfunc_event(event) {
        const t = event.type();
        if ((t === Clutter.EventType.BUTTON_RELEASE && event.get_button() === Clutter.BUTTON_PRIMARY) ||
            t === Clutter.EventType.TOUCH_END) {
            this.opener();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    vfunc_key_release_event(event) {
        const k = event.get_key_symbol();
        if (k === Clutter.KEY_Return || k === Clutter.KEY_KP_Enter || k === Clutter.KEY_space) {
            this.opener();
            return Clutter.EVENT_STOP;
        }
        return super.vfunc_key_release_event?.(event) ?? Clutter.EVENT_PROPAGATE;
    }

    // In Mantiq's ask bar the chip is only "N needs you" in amber, the number first, and only when something does
    set needsOnly(on) {
        this._needsOnly = !!on;
        const box = this._count.get_parent();
        box.set_child_at_index(this._count, on ? 1 : 3);
        if (on) this.add_style_class_name('stage-chip-needs');
        else this.remove_style_class_name('stage-chip-needs');
        this._show();
    }

    _show() {
        const v = this.summary.view();
        this._dot.style_class = `stage-chip-dot ${v.state}`;
        this._count.text = String(v.count);
        this._count.visible = v.count > 0;
        this._dot.visible = !this._needsOnly;
        // (in the ask bar this label is hidden: the words show on hover, as _needsWords)
        this._label.text = this._needsOnly ? (v.count === 1 ? 'needs you' : 'need you') : v.text;
        // the ask bar: the hand and the number, the words only on hover
        this._hand.visible = this._needsOnly;
        this._label.visible = !this._needsOnly;
        // Translators: shown on hover over the hand in the top bar: how many things wait for the user
        this._needsWords = fmt(ngettext('{n} needs you', '{n} need you', v.count), {n: v.count});
        this._syncTip();
        if (this.container) this.container.visible = !this._needsOnly || v.count > 0;
        // Translators: the Mantiq chip for screen readers; {name} is "Mantiq" or what Mantiq is doing, {n} how many
        // things wait for the user (English says "need you" for one too)
        this.accessible_name = v.count > 0 ? fmt(ngettext('{name}, {n} need you. Open the Stage', '{name}, {n} need you. Open the Stage', v.count), {name: v.text, n: v.count})
            : fmt(_('{name}. Open the Stage'), {name: v.text});
    }

    _syncTip() {
        const tip = this._tip;
        if (!tip) return;
        if (!this._needsOnly || !this.hover || !this.mapped) {
            tip.hide();
            return;
        }
        tip.text = this._needsWords ?? '';
        tip.show();
        const [x, y] = this.get_transformed_position(), [w] = this.get_transformed_size();
        const [, tw] = tip.get_preferred_width(-1), [, th] = tip.get_preferred_height(-1);
        tip.set_position(Math.round(x + w / 2 - tw / 2), Math.round(y - th - 8));
    }

    _openStage() {
        openStage(this._settings);
    }

    destroy() {
        this._gone = true;
        this._tip?.destroy();
        this._tip = null;
        this._unlisten?.();
        this._unlisten = null;
        super.destroy();
    }
});
