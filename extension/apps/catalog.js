// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// What Applications knows: GNOME's own app list (Shell.AppSystem: the desktop entries of apt, snap, Flatpak and
// the user's own, NoDisplay and Hidden respected), installs and removals as they happen, the pinned apps (GNOME's
// favourite-apps, shared with the dock and the app grid), the running apps, the recent files, and the launches
// Stage OS has seen. Those launches stay on this laptop: ~/.local/state/stage-world/apps.json (setting apps-learn).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';

import {forNow, kindOf, lastLaunch, mostUsed, newToday, parseGroups, parseRecent, parseState, prune, quiet, seeInstalled,
    sourceOf, SOURCE_TEXT} from '../lib/apps.js';
import {isWorldWindow} from '../world/world.js';
import {guard} from '../lib/guard.js';

const SAVE_MS = 1500;

export class Catalog {
    constructor(settings) {
        this._settings = settings;
        this._sys = Shell.AppSystem.get_default();
        this.dir = GLib.build_filenamev([GLib.get_user_state_dir(), 'stage-world']);
        this.path = GLib.build_filenamev([this.dir, 'apps.json']);
        this._listeners = new Set();
        this._states = new Map();
        this._entries = null;
        this.clock = () => Date.now();   // tests move time
    }

    enable() {
        this.state = this._load();
        this._see();
        this._sys.connectObject(
            'installed-changed', guard('apps/catalog', () => {
                this._entries = null;
                this._see();
                this._emit('installed');
            }),
            'app-state-changed', guard('apps/catalog', (sys, app) => this._stateChanged(app)),
            this);
        for (const app of this._sys.get_running()) this._states.set(app.get_id(), app.state);
        this._favs = AppFavorites.getAppFavorites();
        this._favs.connectObject('changed', guard('apps/catalog', () => this._emit('pinned')), this);
        this._settings.connectObject('changed::app-groups', guard('apps/catalog', () => {
            this._entries = null;
            this._emit('groups');
        }), this);
        // running apps and their windows
        const tracker = Shell.WindowTracker.get_default();
        tracker.connectObject('tracked-windows-changed', guard('apps/catalog', () => this._emit('running')), this);
    }

    destroy() {
        this._sys.disconnectObject(this);
        this._favs?.disconnectObject(this);
        this._settings.disconnectObject(this);
        Shell.WindowTracker.get_default().disconnectObject(this);
        if (this._saveId) {
            GLib.source_remove(this._saveId);
            this._saveId = 0;
            this._save();
        }
        this._listeners.clear();
    }

    // fn(why): 'installed' | 'pinned' | 'groups' | 'running' | 'launched'
    listen(fn) {
        this._listeners.add(fn);
        return () => this._listeners.delete(fn);
    }

    _emit(why) {
        for (const fn of [...this._listeners]) {
            try {
                fn(why);
            } catch (e) {
                console.warn(`stage-world: apps (${why}): ${e.message}`);
            }
        }
    }

    // ---------- the apps ----------

    get groups() {
        return parseGroups(this._settings.get_string('app-groups'));
    }

    setGroup(id, group) {
        const g = this.groups;
        if (group) g[id] = group;
        else delete g[id];
        this._settings.set_string('app-groups', JSON.stringify(g));
    }

    // [{id, app, name, generic, words, kind, source, sourceText, path, info, isNew}]
    get entries() {
        if (this._entries) return this._entries;
        const groups = this.groups;
        const dataHome = GLib.get_user_data_dir();
        // what is installed now, also before GNOME says so (its list can change before installed-changed comes)
        const shown = this._installed();
        this._see(shown);
        const fresh = new Set(newToday(this.state.seen, this.state.since, this.clock()));
        const out = [];
        for (const info of shown) {
            try {
                const id = info.get_id();
                const app = this._sys.lookup_app(id);
                if (!app) continue;
                const name = app.get_name() ?? id;
                const categories = info.get_categories?.() ?? '';
                const path = info.get_filename?.() ?? '';
                const exec = info.get_commandline?.() ?? '';
                const source = sourceOf(path, {dataHome, exec});
                out.push({id, app, info, name, path, exec, source, sourceText: SOURCE_TEXT[source],
                    generic: info.get_generic_name?.() ?? '', description: info.get_description?.() ?? '',
                    kind: kindOf({id, name, categories}, groups),
                    words: [info.get_generic_name?.(), ...(info.get_keywords?.() ?? []), info.get_executable?.(), id]
                        .filter(Boolean).join(' '),
                    isNew: fresh.has(id)});
            } catch (e) {
                console.warn(`stage-world: an app entry: ${e.message}`);
            }
        }
        this._entries = out;
        this._byId = new Map(out.map(e => [e.id, e]));
        return out;
    }

    entry(id) {
        this.entries;
        return this._byId.get(id) ?? null;
    }

    get ids() {
        return new Set(this.entries.map(e => e.id));
    }

    // what was installed since the last look (the first look: everything is "there")
    _installed() {
        return this._sys.get_installed().filter(i => {
            try {
                return i.should_show();
            } catch {
                return false;
            }
        });
    }

    _see(shown = this._installed()) {
        const ids = shown.map(i => i.get_id());
        const {state, changed} = seeInstalled(this.state, ids, this.clock());
        this.state = state;
        if (changed) this._queueSave();
    }

    // ---------- pinned: GNOME's favourite-apps ----------

    get pinned() {
        return this._favs?.getFavorites().filter(a => this._sys.lookup_app(a.get_id())) ?? [];
    }

    isPinned(id) {
        return !!this._favs?.isFavorite(id);
    }

    // pinned in one place, pinned everywhere (the dock, the app grid, the bar)
    pin(id, on = !this.isPinned(id)) {
        const f = this._favs;
        if (!f) return false;
        if (on === f.isFavorite(id)) return on;
        // GNOME's own add/remove without its "pinned to the dash" note (it would show in the hidden overview)
        if (on) {
            if (f._addFavorite) f._addFavorite(id, -1);
            else f.addFavorite(id);
        } else if (f._removeFavorite) {
            f._removeFavorite(id);
        } else {
            f.removeFavorite(id);
        }
        return f.isFavorite(id);
    }

    // ---------- running ----------

    // [{id, app, name, windows: [MetaWindow], focused}] in the order of their newest window
    get running() {
        const focus = global.display.focus_window;
        return this._sys.get_running().map(app => {
            const windows = app.get_windows().filter(w => isWorldWindow(w));
            return {id: app.get_id(), app, name: app.get_name(), windows,
                focused: windows.includes(focus),
                t: Math.max(0, ...windows.map(w => w.get_user_time?.() ?? 0))};
        }).filter(r => r.windows.length).sort((a, b) => b.t - a.t);
    }

    // ---------- launches (learned on this laptop only) ----------

    get learning() {
        return this._settings.get_boolean('apps-learn');
    }

    _stateChanged(app) {
        const id = app.get_id(), was = this._states.get(id) ?? Shell.AppState.STOPPED;
        this._states.set(id, app.state);
        if (was === Shell.AppState.STOPPED && app.state !== Shell.AppState.STOPPED) this.recordLaunch(id);
        this._emit('running');
    }

    // An app opened from Stage OS while it was already running counts as a launch too (a start is counted when the
    // app's state changes)
    opened(app) {
        if (app.state === Shell.AppState.RUNNING) this.recordLaunch(app.get_id());
    }

    recordLaunch(id) {
        if (!this.learning || !id || !this.ids.has(id)) return;
        this.state.launches.push([id, this.clock()]);
        this._queueSave();
        this._emit('launched');
    }

    get launches() {
        return this.state.launches;
    }

    lastOpened(id) {
        return lastLaunch(this.state.launches).get(id) ?? 0;
    }

    rows(now = this.clock()) {
        const ids = this.ids;
        return {
            forNow: forNow(this.state.launches, now, ids),
            mostUsed: mostUsed(this.state.launches, now, ids),
            quiet: quiet([...ids], this.state.launches, this.state.since, now),
            newToday: newToday(this.state.seen, this.state.since, now).filter(id => ids.has(id)),
        };
    }

    // for the tests: the state as it would be after days of use
    setState(s) {
        this.state = parseState(JSON.stringify(s), this.clock());
        this._entries = null;
        this._save();
        this._emit('launched');
    }

    _load() {
        try {
            const [ok, bytes] = GLib.file_get_contents(this.path);
            if (ok) return parseState(new TextDecoder().decode(bytes), this.clock());
        } catch {}
        return parseState('', this.clock());
    }

    _queueSave() {
        if (this._saveId) return;
        this._saveId = GLib.timeout_add(GLib.PRIORITY_LOW, SAVE_MS, guard('apps/catalog', () => {
            this._saveId = 0;
            this._save();
            return GLib.SOURCE_REMOVE;
        }));
    }

    _save() {
        try {
            GLib.mkdir_with_parents(this.dir, 0o700);
            const s = {...this.state, launches: prune(this.state.launches, this.clock())};
            GLib.file_set_contents_full(this.path, new TextEncoder().encode(JSON.stringify(s)),
                GLib.FileSetContentsFlags.CONSISTENT, 0o600);
        } catch (e) {
            console.warn(`stage-world: apps state: ${e.message}`);
        }
    }

    // ---------- recent files (GTK's list, read only) ----------

    recentFiles(n = 4) {
        try {
            const path = GLib.build_filenamev([GLib.get_user_data_dir(), 'recently-used.xbel']);
            const file = Gio.File.new_for_path(path);
            const info = file.query_info('time::modified', Gio.FileQueryInfoFlags.NONE, null);
            const mtime = info.get_attribute_uint64('time::modified');
            if (this._recentAt !== mtime) {
                const [, bytes] = file.load_contents(null);
                this._recent = parseRecent(new TextDecoder().decode(bytes), 40);
                this._recentAt = mtime;
            }
            return this._recent.filter(f => GLib.file_test(f.path, GLib.FileTest.EXISTS)).slice(0, n);
        } catch {
            return [];
        }
    }

    // ---------- removing: who removes it ----------

    // the app's own uninstaller beside it (Wine and CrossOver make one), for Remove… on the user's own entries
    uninstallerFor(e) {
        if (!['own', 'wine'].includes(e.source)) return '';
        const dir = GLib.path_get_dirname(e.path);
        const word = e.name.split(/\s+/)[0].toLowerCase();
        for (const info of Gio.AppInfo.get_all()) {
            const p = info.get_filename?.() ?? '';
            if (GLib.path_get_dirname(p) !== dir || info.get_id() === e.id) continue;
            const n = `${info.get_name()} ${info.get_commandline?.() ?? ''}`.toLowerCase();
            if (/uninstall/.test(n) && n.includes(word)) return info.get_id();
        }
        return '';
    }
}
