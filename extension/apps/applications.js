// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Applications has one view: the Library place in the world. The device chip and fullscreen corner
// continue to use the same catalog and world controller.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {KIND_ORDER, kindsInOrder, removeTarget} from '../lib/apps.js';
import {Catalog} from './catalog.js';
import {FullscreenCorner} from './corner.js';
import {Devices} from './devices.js';
import {AppsOverview} from './overview.js';
import {askRemove} from './widgets.js';
import {guard} from '../lib/guard.js';

export class Applications {
    // world: the World; settings: ours; ask(text): the user's words to Mantiq (true when sent)
    constructor({world, settings, ask = null}) {
        this.world = world;
        this._settings = settings;
        this._ask = ask;
        this.menu = null;
        this.lastDialog = null;
        // what opens outside the shell (App Center, Files, an uninstaller): replaceable by the tests
        this.openUri = uri => Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
        this.launchApp = id => Shell.AppSystem.get_default().lookup_app(id)?.activate();
    }

    enable() {
        this.catalog = new Catalog(this._settings);
        this.catalog.enable();
        this._overviews=new Map();this._overviewFor(this.world.activeLens);
        this._unlisten = this.catalog.listen(why => {
            for(const overview of this._overviews.values())overview.changed(why);
        });
        const moved=()=>{for(const overview of this._overviews.values())overview.changed('running');};
        global.display.connectObject('window-entered-monitor',guard('apps/applications', moved),'window-left-monitor',guard('apps/applications', moved),this);
        // Settings › Bar and apps › Icon size: the tiles again
        this._settings?.connectObject('changed::app-icon-size',guard('apps/applications', ()=>{for(const overview of this._overviews.values())overview.resizeIcons();}),this);
        this.world.connectObject('closed', guard('apps/applications', () => {
            this._overviewFor(this.world.eventLens).clearSearch();
        }), 'opened', guard('apps/applications', () => this._overviewFor(this.world.eventLens).refreshIfDirty()),
        'displays-changed',guard('apps/applications', ()=>{
            this.closeMenu();
            for(const [lens,overview] of this._overviews)if(![...this.world.lenses.values()].includes(lens)) {
                overview.get_parent()?.remove_child(overview);overview.destroy();this._overviews.delete(lens);
            }
        }),this);
        this.devices = new Devices();
        this.devices.enable();
        this.corner = new FullscreenCorner(this._settings, index => {this.world.activate(index);this.world.open();});
        this.corner.enable();
    }

    destroy() {
        // the world lets go of the place first (it would reach for it while closing)
        this.world.closeAll();
        this.closeMenu();
        this.lastDialog?.close?.();
        this.world.disconnectObject(this);
        global.display.disconnectObject(this);
        this._settings?.disconnectObject(this);
        this._unlisten?.();
        this.corner?.destroy();
        this.corner = null;
        this.devices?.destroy();
        this.devices = null;
        for(const overview of this._overviews.values()){overview.get_parent()?.remove_child(overview);overview.destroy();}
        this._overviews.clear();
        this.catalog?.destroy();
        this.catalog = null;
    }

    // the world asks for its place: the overview, as big as the free screen (so the camera shows it 1:1)
    get overview(){return this._overviewFor(this.world.activeLens);}
    _overviewFor(lens) {
        lens??=this.world.activeLens;
        if(!this._overviews.has(lens)){const overview=new AppsOverview(this);overview.displayLens=lens;this._overviews.set(lens,overview);}
        return this._overviews.get(lens);
    }
    place(vp,lens) {
        return {actor: this._overviewFor(lens), w: Math.round(vp.w), h: Math.round(vp.h), count: this.catalog.entries.length};
    }

    get showing() {
        return this.world.isOpen && !!this.world.atApps?.();
    }

    toggle() {
        if (this.showing && this.world.state === 'open') this.world.close();
        else this.open();
    }

    async open() {
        if (Main.sessionMode.isLocked) return false;
        this.overview.refreshIfDirty();
        if (this.world.state === 'closed') await this.world.open('apps');
        else await this.world.flyToApps();
        return true;
    }

    // the world's keys: typing while the camera is on the place searches there
    onType(ch) {
        if (!this.world.atApps?.()) return false;
        this.overview.type(ch);
        return true;
    }

    // ---------- what the rows do ----------

    _leave() {
        this.closeMenu();
        if (this.world.state !== 'closed') this.world.closeNow('apps');
    }

    launch(e, {newWindow = false} = {}) {
        const app = e.app ?? Shell.AppSystem.get_default().lookup_app(e.id);
        if (!app) return false;
        this.catalog.opened(app);
        const windows=app.get_windows().filter(w=>!w.get_transient_for());
        const existing = !newWindow && (windows.find(w=>w.get_monitor()===this.world.monitor.index)??windows[0]);
        if (existing) {
            this.closeMenu();
            this.world.focusWindow(existing);
            return true;
        }
        this.world.prepareApplication(e.id);
        this._leave();
        try {
            if (newWindow && app.can_open_new_window?.()) app.open_new_window(-1);
            else app.activate();
        } catch (err) {
            console.warn(`stage-world: opening ${e.id}: ${err.message}`);
        }
        return true;
    }

    // a running app chosen: the world flies into its newest window
    switchTo(r) {
        this.closeMenu();
        const w = r.windows.find(w=>w.get_monitor()===this.world.monitor.index)??r.windows[0];
        if (!w) return;
        this.world.focusWindow(w);
    }

    openFile(uri) {
        this.world.prepareApplication();
        this._leave();
        try {
            this.openUri(uri);
        } catch (e) {
            console.warn(`stage-world: opening a recent file: ${e.message}`);
        }
    }

    runRow(r) {
        if (r.kind === 'app') return this.launch(r.entry);
        if (r.kind === 'ask') {
            this.closeMenu();
            this.overview.clearSearch();
            if (this._ask?.(r.id)) return true;
            return false;
        }
        // a file or a setting: GNOME's provider opens it, as in its own search
        this.world.prepareApplication();
        this._leave();
        try {
            r.provider.activateResult(r.id, r.terms ?? []);
        } catch (e) {
            console.warn(`stage-world: a search result: ${e.message}`);
        }
        return true;
    }

    // ---------- the groups ----------

    groupNames() {
        const have = this.catalog.entries.map(e => e.kind);
        return kindsInOrder([...new Set([...KIND_ORDER.filter(k => k !== 'Other'), ...have])]);
    }

    moveTo(e, group) {
        this.catalog.setGroup(e.id, group);
    }

    // ---------- Remove… ----------

    askRemove(e) {
        this.closeMenu();
        const t = removeTarget({id: e.id, source: e.source, snap: e.info?.get_string?.('X-SnapInstanceName') ?? '',
            flatpak: e.info?.get_string?.('X-Flatpak') ?? '', uninstaller: this.catalog.uninstallerFor(e),
            folder: e.path ? GLib.path_get_dirname(e.path) : ''});
        this.lastRemove = {id: e.id, target: t, done: false};
        this.lastDialog = askRemove(e, t, () => {
            this.lastRemove.done = true;
            this._leave();
            if (t.how === 'uninstaller') this.launchApp(t.app);
            else if (t.uri) this.openUri(t.uri);
        });
        return this.lastDialog;
    }

    // ---------- menus ----------

    closeMenu() {
        const m = this.menu;
        this.menu = null;
        if (!m || m.menu._gone) return;
        m.menu._gone = true;
        m.menu.close?.();
        m.menu.destroy?.();
    }

    menuClosed(menu) {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, guard('apps/applications', () => {
            if (this.menu?.menu === menu) this.menu = null;
            if (!menu._gone) {
                menu._gone = true;
                menu.destroy();
            }
            return GLib.SOURCE_REMOVE;
        }));
    }
}
