// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Opens the Stage's own viewer in a borderless Stage OS window (viewer/app.js, WebKitGTK), one at a time: a new
// target closes the one before. Nothing is rebuilt: it is the Stage's page in its viewer-only mode.
// Videos play in a window of their own, the player ("Now playing", 11 Dec): 16:9, in the world as a place, the lens
// flying into it; it keeps playing when the viewer opens something else, and a new video replaces it.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {isVideoTarget, viewerUrl} from '../lib/stagecards.js';
import {readGoLine} from '../lib/viewerbridge.js';
import {guard} from '../lib/guard.js';

export const PLAYER_CLASS = 'stage-os-player';
export const isPlayerWindow = w => !!w && (w.get_wm_class?.() === PLAYER_CLASS || w.get_gtk_application_id?.() === PLAYER_CLASS);

export class StageViewer {
    // dir: the extension's folder; client: stage/client.js; beforeSpawn(): before the viewer opens (the world
    // closes); onPlayer(window): the player's window is on screen (the lens flies to it)
    constructor(dir, client, beforeSpawn = null, onPlayer = null) {
        this._beforeSpawn = beforeSpawn;
        this._onPlayer = onPlayer;
        this._app = GLib.build_filenamev([dir, 'viewer', 'app.js']);
        this._client = client;
        this._proc = null;
        this._player = null;
        this.opened = [];   // the addresses opened, for the tests
        this.onGo = null;   // the page asked Stage OS to fly to a card or a place (window.stageOS.go)
        // starts the window; the tests give a recorder
        this.launch = (url, {player = false} = {}) => this._spawn(url, player);
    }

    // target: a card id, <id>:<k>, or @memory; page: a PDF's page. Returns the address, or null.
    open(target, page = null) {
        const player = isVideoTarget(this._client.summary?.cards, target);
        const url = viewerUrl(this._client.url, target === '@playing' ? 'playing' : target, page);
        if (!url) return null;
        if (player) {
            this.closePlayer();
            this.playerTarget = /:\d+$/.test(target) ? target : `${target}:0`;   // what plays (one video, once)
        } else this.close();
        this.opened.push(url);
        this.launch(url, {player});
        return url;
    }

    openMemory({zone = '', words = ''} = {}) {
        const base = viewerUrl(this._client.url, '@memory');
        if (!base || (zone && !['mind', 'work', 'docs', 'archive', 'talk'].includes(zone))) return null;
        const query = zone ? `memory-zone=${zone}` : `memory-words=${encodeURIComponent(String(words).slice(0, 200))}`;
        const url = base.replace('/?viewer=1', `/?viewer=1&${query}`);
        this.close(); this.opened.push(url); this.launch(url);
        return url;
    }

    _spawn(url, player = false) {
        try {
            if (player) this._awaitPlayer(global.display.focus_window); else this._beforeSpawn?.();
            const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDOUT_PIPE});
            launcher.setenv('STAGE_VIEWER_THEME', Main.layoutManager.uiGroup.has_style_class_name('stage-light') ? 'light' : 'dark', true);
            if (player) launcher.setenv('STAGE_VIEWER_MODE', 'player', true);
            const p = launcher.spawnv(['gjs', '-m', this._app, url]);
            if (player) this._player = p; else this._proc = p;
            this._readLines(p);
            p.wait_async(null, () => {
                if (this._proc === p) this._proc = null;
                if (this._player === p) {this._player = null; this.playerTarget = null;}
            });
        } catch (e) {
            console.warn(`stage-world: the Stage's viewer: ${e.message}`);
        }
    }

    // the window's lines: "stageos-go <target>" when its page called window.stageOS.go (lib/viewerbridge.js)
    _readLines(p) {
        const input = new Gio.DataInputStream({base_stream: p.get_stdout_pipe(), close_base_stream: true});
        const next = () => input.read_line_async(GLib.PRIORITY_LOW, null, (s, res) => {
            let line = null;
            try {
                [line] = s.read_line_finish_utf8(res);
            } catch {
                return;
            }
            if (line === null) return;   // the window closed
            const target = readGoLine(line);
            if (target) {
                try {
                    this.onGo?.(target);
                } catch (e) {
                    console.warn(`stage-world: the viewer's go: ${e.message}`);
                }
            }
            next();
        });
        next();
    }

    // the player's window, once it shows: Stage OS gives it to the world (the lens flies in). 20 s at most.
    // from: the window in front before the player started (GNOME focuses the player as it maps; the lens flies from here)
    _awaitPlayer(from = null) {
        this._stopAwait();
        this._watching = new Set();
        const found = w => {
            if (!isPlayerWindow(w)) return false;
            this._stopAwait();
            const go = () => {
                try {
                    this._onPlayer?.(w, from && from !== w && !from.unmanaging ? from : null);
                } catch (e) {
                    console.warn(`stage-world: Now playing: ${e.message}`);
                }
            };
            // its first frame: before it the window has no picture to fly to (the frame may already have come:
            // then a short wait at most)
            const actor = w.get_compositor_private();
            let done = false;
            const once = () => {
                if (done) return GLib.SOURCE_REMOVE;
                done = true;
                actor?.disconnectObject(this);
                go();
                return GLib.SOURCE_REMOVE;
            };
            if (actor?.mapped) GLib.idle_add(GLib.PRIORITY_DEFAULT, guard('stage/viewer', once));
            else {
                actor?.connectObject('first-frame', guard('stage/viewer', once), this);
                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 800, guard('stage/viewer', once));
            }
            return true;
        };
        global.display.connectObject('window-created', guard('stage/viewer', (_d, w) => {
            // a Wayland client names itself just after it is created
            if (found(w)) return;
            this._watching.add(w);
            w.connectObject('notify::wm-class', guard('stage/viewer', () => found(w)), 'unmanaged', guard('stage/viewer', () => this._watching.delete(w)), this);
        }), this);
        this._awaitId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 20, guard('stage/viewer', () => {
            this._awaitId = 0;
            this._stopAwait();
            return GLib.SOURCE_REMOVE;
        }));
    }

    _stopAwait() {
        global.display.disconnectObject(this);
        for (const w of this._watching ?? []) w.disconnectObject(this);
        this._watching = new Set();
        if (this._awaitId) GLib.source_remove(this._awaitId);
        this._awaitId = 0;
    }

    get open_() {
        return !!this._proc;
    }

    get playing() {
        return !!this._player;
    }

    close() {
        this._proc?.force_exit();
        this._proc = null;
    }

    closePlayer() {
        this._player?.force_exit();
        this._player = null;
        this.playerTarget = null;
    }

    destroy() {
        this._stopAwait();
        this.close();
        this.closePlayer();
    }
}
