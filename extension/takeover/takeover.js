// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The takeover: with the extension on, Stage OS is the desktop. GNOME's top bar becomes the Stage's glass bar (at
// the bottom, as in the template), the wallpaper becomes the Stage's ground, and home is the world: it is there
// at login and when the last window closes.
//
// Every change goes through one undo stack, so turning the extension off (or locking the screen, which turns
// extensions off) puts GNOME back exactly as it was, at once: the same actors in the same places, the same methods.
import {ACCENTS, accentClass} from '../lib/accent.js';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Undo} from '../lib/undo.js';
import {barRect, iconSizes, processAge} from '../lib/bar.js';
import {isWorldWindow} from '../world/world.js';
import {Stars} from '../world/stars.js';
import {AskField, BarApps, ComposerField, StageMark} from './items.js';
import {splitBar} from './split-bar.js';
import {Now} from '../now/now.js';
import {guard} from '../lib/guard.js';
import {isJoinedScript} from '../lib/i18n.js';

const LOGIN_S = 30;   // enabled within this many seconds of the shell starting: a login
// The module stays loaded while the extension goes off and on (every lock and unlock does that): only the first
// takeover in this shell can be a login.
let firstTakeover = true;

function shellAge() {
    try {
        const read = p => new TextDecoder().decode(GLib.file_get_contents(p)[1]);
        return processAge(read('/proc/self/stat'), read('/proc/uptime'));
    } catch {
        return null;
    }
}

export class Takeover {
    // onSearch(text): the composer opens; onMic(): the mic; onClip(): a file for Mantiq (bar E's paperclip)
    // onMark(): classic mark opens Applications; onSuper(): floating corner follows the Super key
    constructor({world, settings, onSearch, onApplied = null, onMic = null, onClip = null, onMark = null,
        onAppWindow = null, onAppLaunch = null, onSuper = null, onReverted = null}) {
        this._appActions = {onWindow:onAppWindow,onLaunch:onAppLaunch,inWorld:()=>world.forMonitor(Main.layoutManager.primaryIndex).isOpen,
            monitor:()=>Main.layoutManager.primaryIndex,side:()=>settings.get_string('app-dock-side'),
            // in the bar the icons fit its 40 px (Settings' icon size, at most medium)
            icons:()=>{const z=iconSizes(settings.get_string('app-icon-size'));
                return settings.get_string('app-dock-side')==='bar'?{...z,strip:Math.min(z.strip,22),button:Math.min(z.button,36)}:z;},
            // Settings › Bar and apps: pinned and running, or running only
            get runningOnly(){return settings.get_string('strip-shows')==='running';}};
        this._onMark = onMark;
        this._onSuper = onSuper;
        this._onMic = onMic;
        this._onClip = onClip;
        this._world = world;
        this._onApplied = onApplied;
        this._onReverted = onReverted;
        this._settings = settings;
        this._onSearch = onSearch;
        this._undo = new Undo((what, e) => console.warn(`stage-world: takeover undo "${what}" failed: ${e.message}`));
        this.applied = false;
    }

    // Mantiq's ask bar (bar E, the default since 3 Dec) or the classic full-width bar
    get barStyle() {
        return this._settings.get_string('bar-style') === 'classic' ? 'classic' : 'e';
    }

    get barPosition() {
        if (this.barStyle === 'e') return 'bottom';
        return this._settings.get_string('bar-position') === 'top' ? 'top' : 'bottom';
    }

    apply() {
        if (this.applied) return;
        this.applied = true;
        try {
            this._applyWindowAnimationSafety();
            this._applyBar();
            this._applyTheme();
            if (this._settings.get_boolean('stage-ground')) this._applyGround();
            if (this._settings.get_boolean('hide-ubuntu-dock')) this._applyDock();
            this._applyHome();
        } catch (e) {
            // half a takeover is worse than none: put GNOME back
            console.error(`stage-world: takeover failed, GNOME stays: ${e.message}\n${e.stack}`);
            this.revert();
            return;
        }
        this._settings.connectObject(
            'changed::app-dock-side', guard('takeover/takeover', () => {this._world._syncGeometry();if(this._world.isOpen)this._world.relayout(0);this.bar?.apps?.resize?.();}),
            'changed::strip-shows', guard('takeover/takeover', () => this.bar?.apps?.sync?.()),
            'changed::bar-position', guard('takeover/takeover', () => this.reapply()),
            'changed::bar-style', guard('takeover/takeover', () => this.reapply()),
            'changed::stage-ground', guard('takeover/takeover', () => this.reapply()),
            'changed::hide-ubuntu-dock', guard('takeover/takeover', () => this.reapply()),
            this);
        // what hangs on the bar or Now from outside (the focus row) goes back on the new ones
        try {
            this._onApplied?.();
        } catch (e) {
            console.warn(`stage-world: after the takeover: ${e.message}`);
        }
    }

    reapply() {
        this.revert();
        this.apply();
    }

    _applyWindowAnimationSafety() {
        // GNOME captures the window actor synchronously for maximize/fullscreen/monitor animations.
        // On the laptop that paint re-enters window effects and aborts Clutter in native code, before
        // JavaScript can catch it. skipNextEffect covers our own changes, but not user/client changes.
        // Complete only the resize effect directly while Stage owns the desktop; lens flights and
        // other Shell animations keep working. Off (including failed takeover) restores the method.
        const wm=Main.wm;
        if(typeof wm._prepareAnimationInfo!=='function')return;
        for(const actor of global.get_window_actors())wm._sizeChangeWindowDone(global.window_manager,actor);
        this._undo.patch(wm,'_prepareAnimationInfo',()=>function(shellwm,actor) {
            shellwm.completed_size_change(actor);
        },'native resize capture');
    }

    // Returns the steps that failed to come back (empty when GNOME is exactly as before).
    revert() {
        this._settings.disconnectObject(this);
        const failed = this._undo.run();
        this.applied = false;
        this.bar = null;
        this.now = null;
        this._onReverted?.();
        return failed;
    }

    // ---------- the bar ----------

    _applyBar() {
        const u = this._undo;
        const panel = Main.panel, lm = Main.layoutManager, box = lm.panelBox;
        this.bar = {};

        // an actor moved or hidden comes back to the same parent, place and visibility
        const keep = actor => {
            if (!actor) return;
            const parent = actor.get_parent(), index = parent?.get_children().indexOf(actor) ?? -1;
            const visible = actor.visible;
            u.push(() => {
                if (parent && actor.get_parent() !== parent) {
                    actor.get_parent()?.remove_child(actor);
                    parent.insert_child_at_index(actor, Math.min(index, parent.get_n_children()));
                } else if (parent && parent.get_children().indexOf(actor) !== index) {
                    parent.set_child_at_index(actor, Math.min(index, parent.get_n_children() - 1));
                }
                actor.visible = visible;
            }, `keep ${actor.name || actor.constructor.name}`);
        };
        const add = (actor, parent, index, what) => {
            parent.insert_child_at_index(actor, index);
            u.push(() => actor.destroy(), what);
            return actor;
        };

        // pushed first so it runs last: GNOME's own placement and barrier, once our patches are out and the panel
        // has its own height again (GNOME only re-measures on a new allocation, which a quick on-off never makes)
        u.push(() => {
            lm._updateBoxes();
            lm._updatePanelBarrier();
        }, 'panel back to its place');
        // Mantiq's ask bar hides GNOME's panel: it shows again only at the very end of off, once everything is back
        // in it and its look is GNOME's again (so it is restyled once, not once per step)
        if (this.barStyle === 'e') {
            const shown = panel.visible;
            u.push(() => {
                panel.visible = shown;
            }, 'the panel shows again');
        }

        panel.add_style_class_name('stage-bar');
        u.push(() => panel.remove_style_class_name('stage-bar'), 'bar style');

        // GNOME's own pieces: Activities goes (the mark is home now). The clock and the status icons give way to
        // Now's pill at the right end; their insides (calendar, notifications, quick settings) move into Now.
        const activities = panel.statusArea.activities?.container;
        const dateMenu = panel.statusArea.dateMenu;
        keep(activities);
        this.now = new Now({undo: u, settings: this._settings, wallClock: dateMenu?._clock});
        const replaced = this.now.replaced;
        replaced.forEach(keep);
        const nowButton = this.now.apply();
        this.bar.now = nowButton;
        this.bar.calendar = this.now.calendar;
        this.bar.clock = this.now.calendar.clock;
        const place = () => {
            activities?.hide();
            for (const c of replaced) c.hide();
            const c = nowButton.container;
            if (c.get_parent() !== panel._rightBox) {
                c.get_parent()?.remove_child(c);
                panel._rightBox.add_child(c);
            } else {
                panel._rightBox.set_child_above_sibling(c, null);
            }
        };
        place();
        // GNOME puts its indicators back whenever the session mode changes: put ours back after it
        Main.sessionMode.connectObject('updated', guard('takeover/takeover', place), this);
        u.push(() => Main.sessionMode.disconnectObject(this), 'session mode');
        // Other extensions show or move GNOME's clock too (Kiwi moves it to the right end): it stays hidden, and
        // Now's pill stays last, a moment after any change to the right side of the bar
        let placeId = 0;
        const later = () => {
            placeId ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, guard('takeover/takeover', () => {
                placeId = 0;
                if (!this.applied) return GLib.SOURCE_REMOVE;
                if (replaced.some(c => c.visible) || panel._rightBox.get_last_child() !== nowButton.container)
                    place();
                return GLib.SOURCE_REMOVE;
            }));
        };
        panel._rightBox.connectObject('child-added', guard('takeover/takeover', later), this);
        for (const c of replaced) c.connectObject('notify::visible', guard('takeover/takeover', () => c.visible && later()), this);
        u.push(() => {
            panel._rightBox.disconnectObject(this);
            for (const c of replaced) c.disconnectObject(this);
            if (placeId) GLib.source_remove(placeId);
            placeId = 0;
        }, 'keep the pill last');

        // Build the existing controls before arranging them into classic panel boxes or four floating surfaces.
        this.bar.mark = add(new StageMark(() => (this.barStyle === 'e' && this._onSuper ? this._onSuper() : this._onMark ? this._onMark() : Main.overview.toggle())),
            panel._leftBox, 0, 'mark');
        if (this.barStyle === 'e') {
            this.bar.ask = add(new AskField({onOpen: () => this._onSearch?.(''), onClip: () => this._onClip?.(),
                onMic: () => this._onMic?.()}), panel._leftBox, 1, 'ask field');
            this.bar.composer = this.bar.ask.field;
            this.bar.apps = add(new BarApps(this._appActions), panel._centerBox, 0, 'apps');
            this.bar.clock.short = false;
            this._applyPill();
        } else {
            this.bar.apps = add(new BarApps(this._appActions), panel._leftBox, panel._leftBox.get_n_children(), 'apps');
            this.bar.composer = add(new ComposerField(() => this._onSearch?.('')), panel._centerBox, 0, 'composer');
        }

        // where it sits: GNOME puts the panel box at the top on every monitor change; we follow it
        const move = () => {
            const m = lm.primaryMonitor;
            if (!m) return;
            const r = barRect(m, box.height, this.barPosition);
            box.set_position(r.x, r.y);
        };
        u.patch(lm, '_updateBoxes', orig => function () {
            orig.call(this);
            move();
        }, 'panel place');
        // the pointer barrier at the bar's right end goes where the bar is
        u.patch(lm, '_updatePanelBarrier', orig => function () {
            orig.call(this);
            const b = this._rightPanelBarrier;
            const m = this.primaryMonitor;
            if (!b || !m || box.y === m.y) return;
            b.destroy();
            this._rightPanelBarrier = new (b.constructor)({
                backend: global.backend,
                x1: m.x + m.width, y1: box.y, x2: m.x + m.width, y2: box.y + box.height,
                directions: b.directions,
            });
        }, 'panel barrier');
        box.connectObject('notify::height', guard('takeover/takeover', () => {
            move();
            lm._updatePanelBarrier();
        }), 'notify::y', guard('takeover/takeover', () => {
            // another extension (or GNOME by a path we did not patch) put the panel back: the bar goes where it
            // belongs (only when it differs, so two of us cannot fight forever over one frame)
            const m = lm.primaryMonitor;
            if (m && box.y !== barRect(m, box.height, this.barPosition).y) move();
        }), this);
        u.push(() => box.disconnectObject(this), 'panel height');
        lm._updateBoxes();
        lm._updatePanelBarrier();
    }

    _applyPill() {
        splitBar({bar:this.bar,panel:Main.panel,undo:this._undo,settings:this._settings,now:this.now});
    }

    // ---------- the ground: the Stage's dark ground instead of the wallpaper ----------

    // The light look (the template's light tokens, the stylesheet's .stage-light rules) on the shell's UI group, by
    // the setting `theme`: dark, light, or follow GNOME's Dark Style switch. Its class goes with the takeover.
    _applyTheme() {
        const u = this._undo;
        const ui = Main.layoutManager.uiGroup;
        const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        const sync = () => {
            const t = this._settings.get_string('theme');
            const on = t === 'light' || (t === 'follow' && iface.get_string('color-scheme') !== 'prefer-dark');
            // a class on the UI group restyles the whole shell: only when it changes
            if (on !== ui.has_style_class_name('stage-light')) {
                if (on) ui.add_style_class_name('stage-light');
                else ui.remove_style_class_name('stage-light');
            }
            this.light = on;
            // transparent panels (17 Dec): the generated .stage-clear rules (tools/clear.py)
            const clear = this._settings.get_string('panels') === 'clear';
            if (clear !== ui.has_style_class_name('stage-clear')) {
                if (clear) ui.add_style_class_name('stage-clear');
                else ui.remove_style_class_name('stage-clear');
            }
            // the accent colour: one class on the UI group (tools/accent.py), none for amber
            const want = accentClass(this._settings.get_string('accent'));
            for (const a of ACCENTS) {
                const cls = accentClass(a.id);
                if (cls && cls !== want && ui.has_style_class_name(cls)) ui.remove_style_class_name(cls);
            }
            if (want && !ui.has_style_class_name(want)) ui.add_style_class_name(want);
            // a script whose letters join: no spaced-out captions (letter-spacing pulls them apart)
            const joined = isJoinedScript(GLib.get_language_names()[0]);
            if (joined !== ui.has_style_class_name('stage-joined')) {
                if (joined) ui.add_style_class_name('stage-joined');
                else ui.remove_style_class_name('stage-joined');
            }
            // Urdu in Nastaliq is in the stylesheet itself (on #uiGroup, gone with it); off only takes it out
            const plain = !this._settings.get_boolean('nastaliq');
            if (plain !== ui.has_style_class_name('stage-plain-urdu')) {
                if (plain) ui.add_style_class_name('stage-plain-urdu');
                else ui.remove_style_class_name('stage-plain-urdu');
            }
        };
        // Dark Style in Now (GNOME's color-scheme) is the switch the user reaches for: pressing it takes the Stage along,
        // even after a fixed light or dark look was chosen (11 Dec: "dark mode not working" with theme 'light')
        const pressed = () => {
            if (this._settings.get_string('theme') !== 'follow') this._settings.set_string('theme', 'follow');
            sync();
        };
        const ids = [iface.connect('changed::color-scheme', guard('takeover/takeover', pressed)), this._settings.connect('changed::theme', guard('takeover/takeover', sync)),
            this._settings.connect('changed::nastaliq', guard('takeover/takeover', sync)), this._settings.connect('changed::accent', guard('takeover/takeover', sync)),
            this._settings.connect('changed::panels', guard('takeover/takeover', sync))];
        sync();
        u.push(() => {
            iface.disconnect(ids[0]);
            ids.slice(1).forEach(id => this._settings.disconnect(id));
            if (ui.has_style_class_name('stage-light')) ui.remove_style_class_name('stage-light');
            if (ui.has_style_class_name('stage-clear')) ui.remove_style_class_name('stage-clear');
            if (ui.has_style_class_name('stage-plain-urdu')) ui.remove_style_class_name('stage-plain-urdu');
            if (ui.has_style_class_name('stage-joined')) ui.remove_style_class_name('stage-joined');
            for (const a of ACCENTS) {
                const cls = accentClass(a.id);
                if (cls && ui.has_style_class_name(cls)) ui.remove_style_class_name(cls);
            }
            this.light = false;
        }, 'the light look and the Urdu face');
    }

    _applyGround() {
        // It lives in GNOME's background group, above the wallpaper (Mutter restacks the window group itself and
        // would lift anything else there over the windows). GNOME adds new wallpaper actors when monitors change:
        // the ground goes back on top of them.
        const lm = Main.layoutManager, bg = lm._backgroundGroup;
        const grounds = [];
        const raise = () => {
            for (const g of grounds) bg.set_child_above_sibling(g, null);
        };
        const build = () => {
            for (const g of grounds.splice(0)) g.destroy();
            for (const m of lm.monitors) {
                const g = new St.Widget({style_class: 'stage-ground stage-desktop-ground', name: 'stage-ground',
                    x: m.x, y: m.y, width: m.width, height: m.height, reactive: false});
                // the Stage's stars, still (the desktop has no camera)
                const stars = new Stars();
                stars.set_size(m.width, m.height);
                g.add_child(stars);
                bg.add_child(g);
                grounds.push(g);
            }
        };
        build();
        lm.connectObject('monitors-changed', guard('takeover/takeover', build), this);
        bg.connectObject('child-added', guard('takeover/takeover', (p, child) => {
            if (!grounds.includes(child)) raise();
        }), this);
        this.grounds = grounds;
        this._undo.push(() => {
            lm.disconnectObject(this);
            bg.disconnectObject(this);
            for (const g of grounds.splice(0)) g.destroy();
        }, 'ground');
    }

    // ---------- Ubuntu Dock steps aside (the bar lists the apps, as in the template) ----------
    // Only its actors are hidden while Stage OS is on; its settings are never touched. The dock rebuilds its
    // containers now and then (monitors, its own settings): new ones are hidden too. Off shows exactly the ones
    // we hid.

    _applyDock() {
        const ui = Main.layoutManager.uiGroup;
        const hidden = new Map();   // actor -> was visible
        const isDock = a => a?.name === 'dashtodockContainer'||a?.has_style_class_name?.('wsbar');
        const hide = a => {
            if (!isDock(a)) return;
            if (!hidden.has(a)) {
                hidden.set(a, a.visible);
                a.connectObject(
                    'notify::visible', guard('takeover/takeover', () => { if (a.visible) a.hide(); }),
                    'destroy', guard('takeover/takeover', () => hidden.delete(a)),
                    this);
            }
            a.hide();
        };
        ui.get_children().forEach(hide);
        ui.connectObject('child-added', guard('takeover/takeover', (p, a) => hide(a)), this);
        this.dockHidden = hidden;
        this._undo.push(() => {
            ui.disconnectObject(this);
            for (const [a, was] of hidden) {
                a.disconnectObject(this);
                a.visible = was;
            }
            hidden.clear();
        }, 'ubuntu dock');
    }

    // ---------- home is the world ----------

    _applyHome() {
        const u = this._undo;
        const lm = Main.layoutManager;
        this._closing = new Set();
        // At login the world opens (GNOME would start in its overview, or on the bare wallpaper). GNOME enables
        // extensions while it starts or just after, so "the shell is young" is the sign; an unlock (the
        // extension comes back on after the lock screen) is not a login and leaves the user where he was.
        const login = firstTakeover && (lm._startingUp || (shellAge() ?? Infinity) < LOGIN_S);
        firstTakeover = false;
        const home = why => this._later(() => {
            if (!Main.overview.visible) {
                this.goHome(why);
                return;
            }
            // the world opens once GNOME's overview has let go of the keyboard
            // ('hidden' comes just before the overview lets go of its grab: so a moment later)
            Main.overview.connectObject('hidden', guard('takeover/takeover', () => {
                Main.overview.disconnectObject(this);
                this._later(() => this.goHome(why));
            }), this);
            Main.overview.hide();
        });
        u.push(() => Main.overview.disconnectObject(this), 'overview hidden');
        if (lm._startingUp) {
            lm.connectObject('startup-complete', guard('takeover/takeover', () => home('login')), this);
            u.push(() => lm.disconnectObject(this), 'login');
        } else if (login || Main.overview.visible) {
            // GNOME's window overview is not shown while Stage OS is the desktop: the world takes its place
            home(login ? 'login' : 'overview');
        }
        // the last window closed: home
        global.window_manager.connectObject('destroy', guard('takeover/takeover', (wm, actor) => {
            const w = actor.meta_window;
            if (!w || !isWorldWindow(w) || !this._settings.get_boolean('home-when-empty')) return;
            this._closing.add(w);
            this._later(() => {
                const left = this._windowsLeft();
                this._closing.clear();
                if (!left) this.goHome('empty');
            });
        }), this);
        u.push(() => {
            global.window_manager.disconnectObject(this);
            if (this._laterId) GLib.source_remove(this._laterId);
            this._laterId = 0;
        }, 'home when empty');
    }

    _later(fn) {
        if (this._laterId) GLib.source_remove(this._laterId);
        this._laterId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, guard('takeover/takeover', () => {
            this._laterId = 0;
            fn();
            return GLib.SOURCE_REMOVE;
        }));
    }

    // windows still open on this workspace (minimized ones count: they are still there)
    _windowsLeft() {
        const ws = global.workspace_manager.get_active_workspace();
        return global.get_window_actors().some(a => {
            const w = a.meta_window;
            return w && isWorldWindow(w) && !this._closing.has(w) &&
                (w.is_on_all_workspaces() || w.get_workspace() === ws);
        });
    }

    goHome(why) {
        if (Main.sessionMode.isLocked || !Main.sessionMode.hasOverview || Main.modalCount > 0) return false;
        if (this._world.state !== 'closed') return false;
        this.lastHome = why;
        this._world.open();
        return true;
    }
}
