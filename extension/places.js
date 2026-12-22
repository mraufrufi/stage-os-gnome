// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Keeps what the places need while the extension is on: when each window was last used, which windows the user
// grew back from dots, and which group he dragged a window to (remembered in the extension's settings).
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as P from './lib/places.js';
import {applicationPlaces, moveInOrder} from './lib/appplaces.js';
import {applicationOf} from './windows/application-places.js';
import {guard} from './lib/guard.js';

export class Places {
    constructor(settings) {
        this._settings = settings;
        this._lastUsed = new Map();    // MetaWindow -> ms
        this._grown = new Set();       // MetaWindow
        this._session = new Map();     // MetaWindow -> region id (dragged this session)
        this._folders = new Map();     // MetaWindow -> folder (read once)
        // the apps in the order they came, after the ones the user put in place by dragging (kept across log-ins)
        this._appOrder = [...settings.get_strv('app-order')];
        this._now = () => Date.now();  // the tests move time

        const t = this._now();
        for (const a of global.get_window_actors()) this._lastUsed.set(a.meta_window, t);
        global.display.connectObject(
            'notify::focus-window', guard('places', () => this._onFocus()),
            'window-created', guard('places', (d, w) => this._lastUsed.set(w, this._now())),
            this);
        this._focused = global.display.focus_window;
    }

    destroy() {
        global.display.disconnectObject(this);
        this._lastUsed.clear();
        this._grown.clear();
        this._session.clear();
        this._folders.clear();
        this._appOrder = [];
    }

    // The window losing focus was in use until now; the one gaining it is in use from now.
    _onFocus() {
        const t = this._now();
        if (this._focused) this._lastUsed.set(this._focused, t);
        this._focused = global.display.focus_window;
        if (this._focused) {
            this._lastUsed.set(this._focused, t);
            this._grown.delete(this._focused);
        }
    }

    lastUsed(w) {
        if (w === global.display.focus_window) return this._now();
        return this._lastUsed.get(w) ?? this._now();
    }

    // for tests: pretend a window was last used `ms` ago
    age(w, ms) {
        this._lastUsed.set(w, this._now() - ms);
    }

    grow(w) {
        this._grown.add(w);
    }

    _folder(w) {
        if (this._folders.has(w)) return this._folders.get(w);
        let folder = null;
        const pid = w.get_pid();
        if (pid > 0) {
            try {
                folder = GLib.file_read_link(`/proc/${pid}/cwd`);
            } catch {}
        }
        // a terminal's own process sits in the home folder: that says nothing
        if (folder === GLib.get_home_dir()) folder = null;
        this._folders.set(w, folder);
        return folder;
    }

    _projects() {
        const raw = this._settings.get_string('projects');
        if (raw) {
            try {
                const list = JSON.parse(raw);
                if (Array.isArray(list)) return list;
            } catch {}
        }
        return P.DEFAULT_PROJECTS;
    }

    _root() {
        const r = this._settings.get_string('projects-root');
        return r.startsWith('~') ? GLib.get_home_dir() + r.slice(1) : r;
    }

    _remembered() {
        try {
            const l = JSON.parse(this._settings.get_string('assignments'));
            return Array.isArray(l) ? l : [];
        } catch {
            return [];
        }
    }

    _appId(w) {
        return Shell.WindowTracker.get_default().get_window_app(w)?.get_id() ?? w.get_wm_class() ?? '';
    }

    // The places for these windows, for World.relayout: [{id, title, amber, windows: [MetaWindow], dots: [...]}]
    groupRegions(windows) {
        const byId = new Map(), wins = [], grown = new Set();
        for (const w of windows) {
            const id = `w${w.get_stable_sequence()}`, app = applicationOf(w);
            if (!this._appOrder.includes(app.id)) this._appOrder.push(app.id);
            byId.set(id,w);
            wins.push({id,app:app.id,appName:app.name,title:w.get_title()??'',seq:w.get_stable_sequence(),
                attention:w.demands_attention||w.urgent,lastUsed:this.lastUsed(w)});
            if (this._grown.has(w)) grown.add(id);
        }
        const groups=applicationPlaces(wins,{now:this._now(),dotMs:this._settings.get_double('dot-hours')*3600e3,
            grown,order:this._appOrder}).map(r=>({...r,windows:r.windows.map(id=>byId.get(id)),dots:r.dots.map(id=>byId.get(id))}));
        return this.magnetic?.regions(groups,windows)??groups;
    }

    // Previous project classification remains available for saved assignments and diagnostics; applications now
    // own the canvas places, so attention, aging and project names no longer split an app across regions.
    projectRegions(windows) {
        const byId = new Map(), wins = [], assigned = {}, grown = new Set();
        const remembered = this._remembered();
        for (const w of windows) {
            const id = `w${w.get_stable_sequence()}`;
            byId.set(id, w);
            wins.push({
                id,
                title: w.get_title() ?? '',
                folder: this._folder(w),
                attention: w.demands_attention || w.urgent,
                lastUsed: this.lastUsed(w),
                seq: w.get_stable_sequence(),
            });
            const a = this._session.get(w) ?? P.recallAssignment(remembered, this._appId(w), w.get_title() ?? '');
            if (a) assigned[id] = a;
            if (this._grown.has(w)) grown.add(id);
        }
        const regions = P.classify(wins, {
            now: this._now(),
            motionMs: this._settings.get_int('motion-minutes') * 60e3,
            dotMs: this._settings.get_double('dot-hours') * 3600e3,
            projects: this._projects(),
            assigned, grown,
            root: this._root(),
            home: GLib.get_home_dir(),
        });
        return regions.map(r => ({...r, windows: r.windows.map(i => byId.get(i)), dots: r.dots.map(i => byId.get(i))}));
    }

    // the user dragged an app between two others (null: to the end of the row); the others make room. Kept.
    moveApp(app, before) {
        if (!app || app === before) return false;
        const next = moveInOrder(this._appOrder, app, before);
        if (next.join('\n') === this._appOrder.join('\n')) return false;
        this._appOrder = next;
        this._settings.set_strv('app-order', next.slice(0, 200));
        return true;
    }

    // the user dropped a window on a place. Returns true when something changed.
    assign(w, regionId) {
        const a = P.assignmentFor(regionId);
        if (!a) return false;
        this._session.set(w, a);
        const list = P.rememberAssignment(this._remembered(),
            {app: this._appId(w), title: w.get_title() ?? '', region: a, at: Math.round(this._now() / 1000)});
        this._settings.set_string('assignments', JSON.stringify(list));
        return true;
    }
}

