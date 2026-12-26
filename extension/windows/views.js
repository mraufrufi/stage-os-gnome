// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Named views: "save this as morning" keeps where every window is (its app, title, place, size, workspace, and
// whether it was maximised or minimised); "morning" brings it back: open windows go to their places, and the apps
// that are not open are started and their new windows placed as they appear. Kept in our own settings only.
import {showOsd} from '../compat.js';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {dropView, findView, matchView, parseViews, putView} from '../lib/windows.js';
import {guard} from '../lib/guard.js';
import {_, ngettext, fmt} from '../lib/i18n.js';

const WAIT_NEW_MS = 15000;   // how long a started app's window is waited for

const appId = w => Shell.WindowTracker.get_default().get_window_app(w)?.get_id() ?? '';
const normal = () => global.display.get_tab_list(Meta.TabList.NORMAL_ALL, null)
    .filter(w => w.get_window_type() === Meta.WindowType.NORMAL && !w.skip_taskbar);

// Puts a window at a place: on its workspace and monitor, at its size, maximised or minimised as it was.
export function placeWindow(w, e) {
    const wm = global.workspace_manager;
    const maximized=()=>!!(w.is_maximized?.()||w.maximized_horizontally||w.maximized_vertically);
    const quiet=fn=>{const actor=w.get_compositor_private();if(actor)Main.wm.skipNextEffect(actor);fn();};
    const unmaximize=()=>{try{w.unmaximize();}catch{w.unmaximize(Meta.MaximizeFlags.BOTH);}};
    const maximize=()=>{try{w.maximize();}catch{w.maximize(Meta.MaximizeFlags.BOTH);}};
    if (e.workspace >= 0 && e.workspace < wm.n_workspaces && !w.is_on_all_workspaces())
        w.change_workspace_by_index(e.workspace, false);
    if(w.is_fullscreen()&&!e.fullscreen)quiet(()=>w.unmake_fullscreen());
    if(maximized()&&!e.maximized&&!e.fullscreen)quiet(unmaximize);
    if(e.monitor>=0&&e.monitor<global.display.get_n_monitors()&&w.get_monitor()!==e.monitor)
        quiet(()=>w.move_to_monitor(e.monitor));
    // A maximized/fullscreen client already follows its destination work area.
    // Unmaximizing and maximizing it again invokes Shell's paint_to_content()
    // snapshot while live clones and other window effects are attached.
    if(e.rect&&!e.fullscreen&&!(e.maximized&&maximized()))
        w.move_resize_frame(true,e.rect.x,e.rect.y,e.rect.w,e.rect.h);
    if(e.maximized&&!maximized()&&!e.fullscreen)quiet(maximize);
    if(e.fullscreen&&!w.is_fullscreen())quiet(()=>w.make_fullscreen());
    if(e.minimized&&!w.minimized)quiet(()=>w.minimize());
    else if(!e.minimized&&w.minimized)quiet(()=>w.unminimize());
}

export class Views {
    constructor(settings,onArrange=null) {
        this._settings = settings;
        this._onArrange = onArrange;
        this._pending = [];   // [{entry, until}] saved windows whose app was started, waiting for a window
        global.display.connectObject('window-created', guard('windows/views', (d, w) => this._created(w)), this);
    }

    get all() {
        return parseViews(this._settings.get_string('views'));
    }

    // for the composer: [{name, count}]
    list() {
        return this.all.map(v => ({name: v.name, count: v.windows.length}));
    }

    _store(views) {
        this._settings.set_string('views', JSON.stringify(views));
    }

    // Keeps every normal window's place under `name`, bottom of the stack first (so bringing it back stacks them
    // the same way). Returns the view.
    save(name) {
        const stack = global.display.sort_windows_by_stacking(normal());
        const windows = stack.map(w => {
            const r = w.get_frame_rect();
            return {app: appId(w), title: w.get_title() ?? '', workspace: w.get_workspace()?.index() ?? -1,
                monitor: w.get_monitor(), rect: {x: r.x, y: r.y, w: r.width, h: r.height},
                maximized: !!(w.is_maximized?.() || (w.maximized_horizontally && w.maximized_vertically)),
                minimized: w.minimized};
        }).filter(e => e.app);
        const view = {name, at: Date.now(), windows};
        this._store(putView(this.all, view));
        showOsd(Gio.ThemedIcon.new('view-grid-symbolic'),
            fmt(ngettext('Saved “{name}” · {n} window', 'Saved “{name}” · {n} windows', windows.length), {name, n: windows.length}), null, null);
        return view;
    }

    forget(name) {
        this._store(dropView(this.all, name));
        showOsd(Gio.ThemedIcon.new('edit-delete-symbolic'), fmt(_('Forgot “{name}”'), {name}), null, null);
    }

    // Brings a view back. Returns {placed, started}.
    restore(name) {
        const v = findView(this.all, name);
        if (!v) return {placed: 0, started: 0};
        this._onArrange?.();
        const open = normal();
        const ids = matchView(v.windows, open.map(w => ({id: w.get_id(), app: appId(w), title: w.get_title() ?? ''})));
        const byId = new Map(open.map(w => [w.get_id(), w]));
        let placed = 0, started = 0;
        const raise = [];
        v.windows.forEach((e, i) => {
            const w = ids[i] != null ? byId.get(ids[i]) : null;
            if (w) {
                placeWindow(w, e);
                if (!e.minimized) raise.push(w);
                placed++;
                return;
            }
            const app = Shell.AppSystem.get_default().lookup_app(e.app);
            if (!app) return;
            this._pending.push({entry: e, until: Date.now() + WAIT_NEW_MS});
            if (app.can_open_new_window()) app.open_new_window(-1);
            else app.activate();
            started++;
        });
        // the stack as it was: saved bottom first, so raising in that order leaves the top one on top
        raise.forEach(w => w.raise());
        const top = raise.at(-1);
        if (top) Main.activateWindow(top);
        // Translators: a saved window view being brought back: its name in quotation marks (use your language's own)
        showOsd(Gio.ThemedIcon.new('view-grid-symbolic'), fmt(_('“{name}”'), {name: v.name}), null, null);
        return {placed, started};
    }

    // A started app's window: placed once it is shown
    _created(w) {
        const now = Date.now();
        this._pending = this._pending.filter(p => p.until > now);
        if (!this._pending.length) return;
        const actor = w.get_compositor_private();
        const go = () => {
            const i = this._pending.findIndex(p => p.entry.app === appId(w));
            if (i < 0) return;
            const [p] = this._pending.splice(i, 1);
            placeWindow(w, p.entry);
        };
        if (actor) {
            this._actors ??= new Set();
            this._actors.add(actor);
            actor.connectObject('first-frame', guard('windows/views', () => {
                actor.disconnectObject(this);
                this._actors.delete(actor);
                GLib.idle_add(GLib.PRIORITY_DEFAULT, guard('windows/views', () => {
                    go();
                    return GLib.SOURCE_REMOVE;
                }));
            }), this);
        } else {
            go();
        }
    }

    destroy() {
        global.display.disconnectObject(this);
        for (const a of this._actors ?? []) a.disconnectObject(this);
        this._actors = null;
        this._pending = [];
    }
}
