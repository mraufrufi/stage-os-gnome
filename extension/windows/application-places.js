// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// A focused app keeps its native window size. Other applications are temporarily minimized, so their
// invisible windows cannot receive input. The canvas and off restore them for live previews.
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {isWorldWindow} from '../world/world.js';
import {guard} from '../lib/guard.js';
import {_} from '../lib/i18n.js';

export function ownerWindow(w) {
    const seen = new Set();
    while (w && !seen.has(w)) {
        seen.add(w);
        const parent = w.get_transient_for();
        if (!parent) return w;
        w = parent;
    }
    return w;
}

// one app's windows: the app GNOME tracks, and the window class it gives its windows (two apps behind one launcher,
// or tracked as one by a sandbox, stay apart)
const appKey = w => `${applicationOf(w).id}|${w.get_wm_class?.() ?? ''}`;

export function applicationOf(w) {
    const owner = ownerWindow(w);
    // the Stage's video player is its own place, "Now playing" (11 Dec), whatever GNOME makes of a window-backed app
    if (owner?.get_wm_class?.() === 'stage-os-player' || owner?.get_gtk_application_id?.() === 'stage-os-player')
        // Translators: the name of the video player's place in the world (a video from Mantiq's Stage plays there)
        return {id: 'stage-os-player', name: _('Now playing')};
    const app = owner && Shell.WindowTracker.get_default().get_window_app(owner);
    return {id: app?.get_id() || owner?.get_gtk_application_id?.() || owner?.get_wm_class() ||
        `window:${owner?.get_stable_sequence()}`, name: app?.get_name() || owner?.get_wm_class() || _('Application')};
}

export class ApplicationPlaces {
    constructor(world) {
        this.world = world;
        this._states = new Map();
        this._watched = new Set();
        this.scopes=new Map();this._newWindows=new WeakSet();this._createdAt=new WeakMap();
        for(const [name,key] of Object.entries({active:'active',pending:'pending',_arranged:'arranged',_focusedWindow:'focused',_launchId:'launchId'}))
            Object.defineProperty(this,name,{get:()=>this.scope()[key],set:v=>{this.scope()[key]=v;}});
        this._queueId = 0;
        this._launchId = 0;
        this._changing = false;
        this._arranged = false;
        this._gone = false;
        // at logout GNOME takes the actors down itself and runs a last main loop for its 'shutdown' handler: from
        // then on nothing queued here may touch the world (it was found doing so in the journal, 17 Dec)
        global.connectObject('shutdown', guard('windows/application-places', () => this._stop()), this);
        Main.layoutManager.uiGroup.connectObject('destroy', guard('windows/application-places', () => this._stop()), this);
        this.active = null;
        this.pending = null;
    }

    enable() {
        this._tracker = Shell.WindowTracker.get_default();
        this._tracker.connectObject('tracked-windows-changed',guard('windows/application-places', ()=>this._queue()),this);
        global.display.connectObject('notify::focus-window', guard('windows/application-places', () => this._queue()), 'window-created', guard('windows/application-places', (d,w) => {
            this._newWindows.add(w);
            this._createdAt.set(w,Date.now());
            this._watch(w); this._queue();
        }), this);
        global.stage.connectObject('notify::key-focus',guard('windows/application-places', ()=>this._queue()),this);
        global.window_manager.connectObject('map',guard('windows/application-places', ()=>this._queue()),this);
        this.world.connectObject('displays-changed',guard('windows/application-places', ()=>{
            for(const [lens,s] of this.scopes)if(![...this.world.lenses.values()].includes(lens)) {
                if(s.launchId)GLib.source_remove(s.launchId);this.scopes.delete(lens);
            }
            this._queue();
        }),this);
        for (const a of global.get_window_actors()) this._watch(a.meta_window);
    }

    _watch(w) {
        if (this._watched.has(w)) return;
        this._watched.add(w);
        // what the window was while it lived: its app, its display, and whether it was in a magnetic pair
        const facts = () => {
            try {return {id: appKey(w), monitor: w.get_monitor(), paired: !!this.magnetic?.forWindow(w),
                world: isWorldWindow(w) && !w.get_transient_for?.()};}
            catch {return null;}
        };
        let known = null;
        w.connectObject('notify::minimized', guard('windows/application-places', () => this._queue()), 'focus', guard('windows/application-places', () => {known = facts();}), 'unmanaging', guard('windows/application-places', () => {
            known = facts() ?? known;
        }), 'unmanaged', guard('windows/application-places', () => {
            // Closing the app in front (its last window; not a dialog, not one of several windows, not half of a
            // magnetic pair) brings the world back to its default home, Running apps (the user, 12 Dec: "if I close
            // anything it goes to running apps"), instead of following GNOME to the next app.
            const front = this.scope(known?.monitor ?? 0).focused === w || this._lastFocus === w;
            if (front && known?.world && !known.paired &&
                !this._windows().some(o => o !== w && o.get_monitor() === known.monitor && appKey(o) === known.id))
                this._closedApp = {at: Date.now(), monitor: known.monitor};
            this._states.delete(w); this._watched.delete(w); this._queue();
        }), this);
    }

    _windows() {
        return global.get_window_actors().map(a => a.meta_window).filter(w => isWorldWindow(w));
    }
    scope(index=this.world.monitor?.index??0) {
        const lens=this.world.forMonitor?.(index)??this.world;
        if(!this.scopes.has(lens))this.scopes.set(lens,{active:null,pending:null,arranged:false,focused:null,launchId:0});
        return this.scopes.get(lens);
    }
    moved(w) {
        const state=this._states.get(w);
        if(state?.hidden){state.hidden=false;this._setMinimized(w,false);}
        this._queue();
    }
    _hasVisible(scope,lens) {
        const wins=this._windows().filter(w=>w.get_monitor()===lens.displayMonitor.index&&!w.minimized);
        const identity=w=>this.magnetic?.identity(w)??applicationOf(w).id;
        if(wins.some(w=>identity(w)===scope.active))return true;
        // WindowTracker can replace a temporary window ID with its desktop app
        // after the first frame. The window itself still owns this visible place.
        if(this._watched.has(scope.focused)) {
            const owner=ownerWindow(scope.focused),id=identity(owner);
            if(wins.some(w=>identity(w)===id)&&owner.get_monitor()===lens.displayMonitor.index){scope.active=id;return true;}
        }
        return false;
    }

    _state(w) {
        if (!this._states.has(w)) this._states.set(w, {hidden: false});
        return this._states.get(w);
    }

    // These are presentation changes behind the canvas, not user minimize gestures.
    _setMinimized(w, minimized) {
        if (w.minimized === minimized) return;
        const actor = w.get_compositor_private();
        if (actor) Main.wm.skipNextEffect(actor);
        if (minimized) w.minimize();
        else w.unminimize();
    }

    _queue() {
        if (this._gone || this._changing || this._queueId) return;
        this._queueId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, guard('windows/application-places', () => {
            this._queueId = 0;
            this._syncFocus();
            return GLib.SOURCE_REMOVE;
        }));
    }

    _syncLaunches() {
        for(const [lens,s] of this.scopes)if(s.pending) {
            const match=w=>!s.pending.app||applicationOf(w).id===s.pending.app||
                w.get_gtk_application_id?.()===s.pending.app.replace(/\.desktop$/,'');
            const w=this._windows().find(w=>this._newWindows.has(w)&&!w.minimized&&
                w.get_frame_rect().width>0&&(this._createdAt.get(w)??0)>=s.pending.at&&Date.now()-(this._createdAt.get(w)??0)<5000&&match(w));
            if(!w)continue;
            this._newWindows.delete(w);
            if(w.get_monitor()!==lens.displayMonitor.index)this.world.moveWindow(w,lens.displayMonitor.index);
            this.world.focusWindow(w,null);
            return true;
        }
        return false;
    }

    _syncFocus() {
        if (this._gone || this._changing || this.magnetic?.busy || this.magnetic?._nativeDrag ||
            Main.overview.visible || Main.sessionMode.isLocked || Main.modalCount>0) return;
        const closed = this._closedApp;
        this._closedApp = null;
        if (closed && Date.now() - closed.at < 2000 && ![...this.scopes.values()].some(s => s.pending)) {
            const lens = this.world.forMonitor?.(closed.monitor) ?? this.world;
            const scope = this.scope(closed.monitor);
            scope.active = null; scope.focused = null;
            this.world.activate?.(closed.monitor);
            if (lens.state === 'closed') lens.open();
            this._lastFocus = null;
            return;
        }
        this._lastFocus = global.display.focus_window ?? this._lastFocus;
        // A requested window can map without receiving focus (Wayland focus
        // prevention). Match the new window itself, before inspecting stale focus.
        if(this._syncLaunches()||!this.world.nativeFocusAllowed())return;
        const w = global.display.focus_window;
        const owner = w && ownerWindow(w);
        if (owner && isWorldWindow(owner) && !owner.minimized) {
            // Hiding the launching canvas may restore a native window behind a
            // sibling canvas. It is not a request to dismiss that sibling.
            if([...this.scopes.values()].some(s=>s.pending)&&this.world.forMonitor(owner.get_monitor()).isOpen)return;
            if(this._newWindows.has(owner)&&![...this.scopes.values()].some(s=>s.pending))this._newWindows.delete(owner);
            this.world.activate?.(owner.get_monitor());
            if(this._arranged)return;
            if(this.world.state!=='closed'){this.world.focusWindow(w,null);return;}
            const id = this.magnetic?.identity(owner)??applicationOf(owner).id;
            if (this.active && this.active !== id && !this.pending && this._focusedWindow &&
                this._watched.has(this._focusedWindow)) {
                this.world.focusWindow(w, this._focusedWindow);
                return;
            }
            if (!this.pending || !this.pending.app || this.pending.app === applicationOf(owner).id) this.enter(w,{explicit:false});
            for(const [lens,s] of this.scopes)if(lens!==this.world.activeLens&&lens.state==='closed'&&s.active&&!s.pending&&
                !this._hasVisible(s,lens))lens.open({passive:true,from:null});
        } else if (this.active && !this.pending && !this._hasVisible(this.scope(),this.world.activeLens)) {
            this.world.open();
        }
    }

    // Called before a launch, including launches that reuse an existing window. Keep the old desktop stack
    // covered while the app starts; Super can always cancel this and return to the canvas.
    prepare(app = null,index=this.world.monitor?.index??0) {
        this.world.activate?.(index);
        this._cancelLaunch();
        this.magnetic?.suspend();
        this._arranged = false;
        this.active = null;
        this.pending = {app,at:Date.now()};
        this._changing = true;
        try {
            for (const w of this._windows()) if (w.get_monitor()===index&&!w.minimized && w.can_minimize()) {
                this._state(w).hidden = true;
                this._setMinimized(w, true);
            }
        } finally {this._changing = false;}
        const scope=this.scope(index),lens=this.world.forMonitor(index);
        this._launchId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 12, guard('windows/application-places', () => {
            scope.launchId = 0;
            if (scope.pending) lens.open();
            return GLib.SOURCE_REMOVE;
        }));
    }

    enter(w,{explicit=true}={}) {
        const owner = ownerWindow(w);
        if (!owner || !isWorldWindow(owner) || this._gone || Main.sessionMode.isLocked) return false;
        const index=owner.get_monitor();this.world.activate?.(index);
        if (this._arranged && !explicit) return false;
        this._arranged = false;
        this._cancelLaunch();
        const group=this.magnetic?.forWindow(owner);
        const app = group?this.magnetic.identity(owner):applicationOf(owner).id;
        this.magnetic?.present(owner);
        this._changing = true;
        try {
            for (const other of this._windows()) {
                if(other.get_monitor()!==index)continue;
                const s = this._state(other);
                if ((this.magnetic?.identity(other)??applicationOf(other).id) === app) {
                    if (s.hidden || group&&explicit) {
                        s.hidden = false;
                        this._setMinimized(other, false);
                    }
                } else if (!other.minimized && other.can_minimize()) {
                    s.hidden = true;
                    this._setMinimized(other, true);
                }
            }
            this._setMinimized(owner, false);
            this.active = app;
            this._focusedWindow = w;
        } finally {this._changing = false;}
        return true;
    }

    // The world needs all live previews, not a collection of artificially minimized thumbnails.
    canvas(index=this.world.monitor?.index??0) {
        const s=this.scope(index);if(s.launchId)GLib.source_remove(s.launchId);
        s.launchId=0;s.pending=null;s.arranged=false;s.active=null;
        this._releaseHidden(index);
        this.magnetic?.canvas(index);
    }

    // Explicit user snapping/saved views keep their layout until the next visit to Stage.
    arrange() {
        this._cancelLaunch();
        this._arranged = true;
        this.active = null;
        this._releaseHidden(this.world.monitor.index);
        this.magnetic?.suspend();
    }

    _releaseHidden(index=null) {
        this._changing = true;
        try {
            for (const [w,s] of this._states) if (s.hidden&&(index===null||w.get_monitor()===index)) {
                s.hidden = false;
                this._setMinimized(w, false);
            }
        } finally {this._changing = false;}
    }

    _cancelLaunch() {
        if (this._launchId) GLib.source_remove(this._launchId);
        this._launchId = 0;
        this.pending = null;
    }

    _stop() {
        this._gone = true;
        if (this._queueId) GLib.source_remove(this._queueId);
        this._queueId = 0;
    }

    destroy() {
        this._gone = true;
        global.disconnectObject(this);
        Main.layoutManager.uiGroup.disconnectObject(this);
        for(const s of this.scopes.values())if(s.launchId)GLib.source_remove(s.launchId);
        if (this._queueId) GLib.source_remove(this._queueId);
        this._queueId = 0;
        global.display.disconnectObject(this);
        global.stage.disconnectObject(this);
        global.window_manager.disconnectObject(this);
        this.world.disconnectObject(this);
        this._tracker?.disconnectObject(this);
        for (const w of this._watched) w.disconnectObject(this);
        this._releaseHidden();
        this._watched.clear(); this._states.clear();
        this.active = null;
        this.scopes.clear();
    }
}
