// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The window switcher in the Stage look: hold Alt and press ` to step through recent windows and snap groups; let go
// of Alt to go there. Shift+` steps back, the arrows move too, Esc cancels, a click picks. GNOME's own switcher
// machinery (the grab, letting go of Alt, the mouse) does the work; this gives it the Stage's list.
import {VERTICAL} from '../compat.js';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as SwitcherPopup from 'resource:///org/gnome/shell/ui/switcherPopup.js';

import {switcherEntries} from '../lib/windows.js';
import {monitorAt} from '../lib/displays.js';
import {guard} from '../lib/guard.js';

const ICON = 48;

// The windows the switcher lists, most recently used first (like GNOME's Alt+Tab, it keeps to this workspace when
// the user asked GNOME for that).
export function recentWindows() {
    const s = new Gio.Settings({schema_id: 'org.gnome.shell.window-switcher'});
    const ws = s.get_boolean('current-workspace-only') ? global.workspace_manager.get_active_workspace() : null;
    return global.display.get_tab_list(Meta.TabList.NORMAL_ALL, ws);
}

const Entry = GObject.registerClass(
class StageSwitcherEntry extends St.BoxLayout {
    _init(entry, wins) {
        super._init({style_class: 'stage-switcher-entry', ...VERTICAL,
            x_align: Clutter.ActorAlign.CENTER});
        this.entry = entry;
        this.windows = wins;
        const icons = new St.BoxLayout({style_class: 'stage-switcher-icons', x_align: Clutter.ActorAlign.CENTER});
        const tracker = Shell.WindowTracker.get_default();
        for (const w of wins) {
            const app = tracker.get_window_app(w);
            icons.add_child(app?.create_icon_texture(ICON) ??
                new St.Icon({icon_name: 'application-x-executable', icon_size: ICON}));
        }
        this.add_child(icons);
        for (const [text, cls] of [[entry.label, 'stage-switcher-label'], [entry.sub, 'stage-switcher-sub']]) {
            const l = new St.Label({text: text || ' ', style_class: cls, x_align: Clutter.ActorAlign.CENTER});
            l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            this.add_child(l);
        }
    }
});

export const StageSwitcher = GObject.registerClass(
class StageSwitcher extends SwitcherPopup.SwitcherPopup {
    // GNOME's own placement (switcherPopup.js), on this display
    vfunc_allocate(box) {
        this.set_allocation(box);
        const m = this._monitor ?? Main.layoutManager.primaryMonitor, node = this.get_theme_node();
        const left = node.get_padding(St.Side.LEFT), right = node.get_padding(St.Side.RIGHT);
        const [, h] = this._switcherList.get_preferred_height(m.width - left - right);
        const [, w] = this._switcherList.get_preferred_width(h);
        const child = new Clutter.ActorBox();
        child.x1 = Math.max(m.x + left, m.x + Math.floor((m.width - w) / 2));
        child.x2 = Math.min(m.x + m.width - right, child.x1 + w);
        child.y1 = m.y + Math.floor((m.height - h) / 2);
        child.y2 = child.y1 + h;
        this._switcherList.allocate(child);
    }

    // groups: [{ids: [window ids], ...}] snap groups; onGroup(group): bring one back; current: the focused window
    // perApp: one entry per app, its most recent window (Alt+Tab); onPick(window): where the choice goes (the lens
    // slides or hops there) instead of GNOME's plain activation
    _init({groups = [], onGroup = null, perApp = false, onPick = null} = {}) {
        super._init();
        this.add_style_class_name('stage-switcher');
        // on the display under the pointer, not always the main one
        const [px, py] = global.get_pointer();
        this._monitor = monitorAt(Main.layoutManager.monitors, px, py) ?? Main.layoutManager.primaryMonitor;
        this._onPick = onPick;
        let wins = recentWindows();
        if (perApp) {
            const tracker = Shell.WindowTracker.get_default(), seen = new Set();
            wins = wins.filter(w => {
                const key = tracker.get_window_app(w)?.get_id() ?? `w${w.get_id()}`;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
            groups = [];
        }
        const byId = new Map(wins.map(w => [w.get_id(), w]));
        const tracker = Shell.WindowTracker.get_default();
        const entries = switcherEntries(wins.map(w => ({id: w.get_id(), app: tracker.get_window_app(w)?.get_name() ?? '',
            title: w.get_title() ?? ''})), groups.map(g => ({...g, ids: g.ids})));
        this._groups = groups;
        this._onGroup = onGroup;
        this._switcherList = new SwitcherPopup.SwitcherList(false);
        this._switcherList.add_style_class_name('stage-switcher-list');
        this._items = entries.map(e => {
            const item = new Entry(e, e.ids.map(id => byId.get(id)));
            this._switcherList.addItem(item, new St.Label({text: e.label}));
            return item;
        });
    }

    // Like the template: start on the next entry when the first holds the focused window, else on the first.
    _initialSelection(backward) {
        const focus = global.display.focus_window;
        const first = this._items[0]?.windows.includes(focus);
        if (this._items.length === 1) this._select(0);
        else if (!first) this._select(0);
        else this._select(backward ? this._items.length - 1 : 1);
    }

    _keyPressHandler(keysym, action) {
        const rtl = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL;
        if (action === Meta.KeyBindingAction.SWITCH_GROUP)
            this._select(this._next());
        else if (action === Meta.KeyBindingAction.SWITCH_GROUP_BACKWARD)
            this._select(this._previous());
        else if (keysym === Clutter.KEY_grave || keysym === Clutter.KEY_dead_grave)
            this._select(this._next());
        else if (keysym === Clutter.KEY_asciitilde)
            this._select(this._previous());
        else if (keysym === Clutter.KEY_Left)
            this._select(rtl ? this._next() : this._previous());
        else if (keysym === Clutter.KEY_Right)
            this._select(rtl ? this._previous() : this._next());
        else
            return Clutter.EVENT_PROPAGATE;
        return Clutter.EVENT_STOP;
    }

    get entries() {
        return this._items.map(i => i.entry);
    }

    get selected() {
        return this._selectedIndex;
    }

    _finish() {
        const item = this._items[this._selectedIndex];
        if (item) {
            const g = item.entry.group && this._groups.find(x => x.ids.length === item.entry.ids.length &&
                x.ids.every(id => item.entry.ids.includes(id)));
            if (g && this._onGroup) this._onGroup(g, item.entry.ids[0]);
            else if (this._onPick && item.windows[0]) this._onPick(item.windows[0]);
            else
                // a group's windows come up together, its most recent one last (on top, with the focus)
                [...item.windows].reverse().forEach(w => Main.activateWindow(w));
        }
        super._finish();
    }
});

// Puts the Stage switcher on Alt+` (and Shift+Alt+`) through the undo stack; off gives GNOME's back.
export function installSwitcher(undo, opts, appOpts = null) {
    const wm = Main.wm;
    const starter = make => (...args) => {
        // GNOME 48 added the event before the binding; the binding is last on both versions.
        const binding = args.at(-1);
        if (wm._workspaceSwitcherPopup) wm._workspaceSwitcherPopup.destroy();
        const popup = new StageSwitcher(make());
        installSwitcher.last = popup;
        popup.connect('destroy', guard('windows/switcher', () => {
            if (installSwitcher.last === popup) installSwitcher.last = null;
        }));
        if (!popup.show(binding.is_reversed(), binding.get_name(), binding.get_mask())) popup.destroy();
    };
    const start = starter(opts);
    // Alt+Tab: the apps, most recent first
    if (appOpts) {
        for (const name of ['switch-applications', 'switch-applications-backward']) {
            wm.setCustomKeybindingHandler(name, Shell.ActionMode.NORMAL, starter(appOpts));
            undo.push(() => wm.setCustomKeybindingHandler(name, Shell.ActionMode.NORMAL, wm._startSwitcher.bind(wm)),
                `GNOME's ${name}`);
        }
    }
    for (const name of ['switch-group', 'switch-group-backward']) {
        wm.setCustomKeybindingHandler(name, Shell.ActionMode.NORMAL, start);
        undo.push(() => wm.setCustomKeybindingHandler(name, Shell.ActionMode.NORMAL, wm._startSwitcher.bind(wm)),
            `GNOME's ${name}`);
    }
    undo.push(() => installSwitcher.last?.destroy(), 'an open switcher');
}
