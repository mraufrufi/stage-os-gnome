// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Stage world: the Activities overview (Super, the hot corner, the Activities button) opens the Stage world instead
// of GNOME's window overview. Typing searches in the composer (ours, over the bar); the app grid (Super+A) stays
// GNOME's own, and typing there moves into the composer too.
import {awayItems} from './lib/away.js';
import {SystemButton, sampler} from './sysmon.js';
import {placeOf} from './lib/sysmon.js';
import GLib from 'gi://GLib';
import {useGettext, setLanguage, _, fmt} from './lib/i18n.js';
import Shell from 'gi://Shell';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {ControlsState} from 'resource:///org/gnome/shell/ui/overviewControls.js';

import {MantiqChip, openStage} from './chip.js';
import {Composer} from './composer/composer.js';
import Meta from 'gi://Meta';
import {ApplicationPlaces} from './windows/application-places.js';
import {numberedStops} from './lib/appplaces.js';
import {showOsd} from './compat.js';
import {MantiqGate} from './stage/licence.js';
import {MantiqInstaller} from './stage/installer.js';
import {StageUpdate} from './stage/stage-update.js';
import {UpdateBar} from './now/update-bar.js';
import {ALWAYS_ALLOWED} from './lib/licence.js';
import {MagneticTiling} from './windows/magnetic.js';
import {Focus, FocusChip} from './focus/focus.js';
import {PrivacyLights} from './focus/privacy.js';
import {FocusRow} from './focus/row.js';
import {Tools} from './tools/tools.js';
import {Takeover} from './takeover/takeover.js';
import {Undo} from './lib/undo.js';
import {lensPlaces} from './lib/lens.js';
import {StageClient, SCREEN} from './stage/client.js';
import {Mic, Voice} from './stage/voice.js';
import {StageViewer} from './stage/viewer.js';
import {Attachments, withFiles} from './stage/attach.js';
import {answerView} from './lib/voice.js';
import {Places} from './places.js';
import {UsageLog} from './usage.js';
import {Windows} from './windows/windows.js';
import {Applications} from './apps/applications.js';
import {DisplayWorlds} from './world/displays.js';
import {isWorldWindow} from './world/world.js';
import {DisplayChrome} from './takeover/displays.js';
import {useGroundSettings} from './world/stars.js';
import {MOTION, setSmooth} from './motion.js';
import {addonOn} from './lib/settings.js';
import {autoplays, isVideoTarget} from './lib/stagecards.js';
import {Swipes} from './windows/gestures.js';
import {ONE_BAR, stripInset} from './lib/bar.js';
import {guard} from './lib/guard.js';
import {slidesFor, welcomeKind} from './lib/welcome.js';
import {WelcomeCard} from './takeover/welcome-card.js';
import {start as startErrors, stop as stopErrors, running as errorsRunning, captureError} from './errors.js';

// Stage OS's words in GNOME's language (lib/i18n.js; the catalogues are bound when GNOME constructs the extension)
useGettext(GLib);
setLanguage(GLib.get_language_names()[0]);

// the user's Stage launcher (a Chrome app window on the Stage's web page)
const STAGE_APP = 'assistant-stage.desktop';

const WELCOME_AFTER_MS = 1500;   // the welcome or what's-new card: this long after the takeover, then until the world is open
const REINSTALL_AFTER_S = 120;   // Mantiq not answering this long: Settings offers Reinstall

export default class StageWorldExtension extends Extension {
    // enable() and disable() report their own errors (errors.js), then fail as before
    enable() {
        this._settings = this.getSettings();
        this._syncErrors();
        this._settings.connectObject('changed::send-error-reports', guard('extension', () => this._syncErrors()), this);
        try {
            this._enable();
        } catch (e) {
            captureError(e, 'enable');
            stopErrors();
            throw e;
        }
    }

    disable() {
        try {
            this._disable();
        } catch (e) {
            captureError(e, 'disable');
            throw e;
        } finally {
            stopErrors();
        }
    }

    // Settings › Privacy › Send error reports, followed live
    _syncErrors() {
        if (!this._settings.get_boolean('send-error-reports')) stopErrors();
        else if (!errorsRunning()) startErrors(this, this._settings.get_string('error-reports-url'));
    }

    _enable() {
        // Settings › Look: every ground reads its background, and the motion switch, from here
        useGroundSettings(this._settings);
        setSmooth(this._settings.get_boolean('smooth-motion'));
        this.cardOpener = id => openStage(this._settings, id);   // tests replace it
        this.stageOpener = (id, hash) => openStage(this._settings, id, hash);   // tests replace it
        this.ringer = () => global.display.get_sound_player().play_from_theme('alarm-clock-elapsed', _('Reminder'), null);
        this._places = new Places(this._settings);
        this._usage = new UsageLog(this._settings);
        // Mantiq's Stage on this computer: Stage OS is one of its screens (the chip and the world read it; the user's taps,
        // buttons and words go to it as the Stage's own page sends them)
        this._stage = new StageClient(this._settings);
        // Mantiq's licence (behind mantiq-licence): what Stage OS shows of Mantiq, and whether the user's answers go out
        this._mantiq = new MantiqGate(this._settings, this._stage, () => this._applyMantiq());
        // no Mantiq on this computer: a Mantiq key entered in Settings installs it (stage/installer.js)
        this._installer = new MantiqInstaller(this._settings, {onChange: () => this._installChanged(),
            waitLicensed: () => this._waitLicensed()});
        // a newer Stage OS: said, never installed (stage/stage-update.js); off in Settings › Privacy
        this._stageUpdate = new StageUpdate(this._settings, this.metadata['version-name'] ?? null,
            (available, changed) => this._stageUpdateChanged(available, changed));
        this._stage.writeGate = path => (this._mantiq && !this._mantiq.view.writes && !ALWAYS_ALLOWED.has(path) ? this._mantiq.view.refusal : null);
        this._watchPresence();
        this._takeStageLauncher();
        this._voice = new Voice(this._stage);
        this._viewer = new StageViewer(this.path, this._stage, () => {
            this._applicationPlaces?.prepare();
            this._world?.closeNow('viewer');
        }, (w, from) => {
            // Now playing: the lens flies into the player, from wherever the user was. When the player takes focus, the
            // app switch already flies there (application-places); a player left behind (Wayland focus prevention,
            // the world opened meanwhile) is brought in here.
            const bring = (tries = 0) => {
                const W = this._world;
                if (!W || w.unmanaging) return;
                if (global.display.focus_window === w && W.state === 'closed') return;   // it is in front
                if (W.state === 'opening' || W.state === 'closing') {   // a flight is on its way: let it land first
                    if (tries < 12) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, guard('extension', () => {bring(tries + 1); return GLib.SOURCE_REMOVE;}));
                    return;
                }
                const index = w.get_monitor();
                if (index >= 0) W.activate?.(index);
                // the open world needs the player's picture to fly to
                if (W.state === 'open') W.activeLens?.relayout(0);
                W.focusWindow(w, from ?? undefined);
            };
            bring();
        });
        // a Mantiq page in the window asked to go somewhere (window.stageOS.go): its window has closed; the world
        // opens there, on a card or a place ("@home", "@memory", ...)
        this._viewer.onGo = target => this._goFromPage(target);
        this._attach = new Attachments(this._stage);
        this._pics = new Map();
        this._mic = new Mic(this._stage);
        this._stage.listen((name, data) => {
            if (name === 'alert') this._alert(data);
            // while Stage OS is the Stage's main screen (its alerts and notices say stageOs), it speaks them, once
            if ((name === 'alert' || name === 'notice') && data?.stageOs) this._speakStage(name, data);
            if (name === 'answer') this._answered(data);
            // the Stage moves its screens to a card (and may open it in the viewer)
            if (name === 'go' && data?.target) {
                if (data.view !== undefined && data.view !== null) this._viewer?.open(data.target, data.view);
                else if (this._world?.isOpen) this._world.flyToCard(data.target);
            }
            // Mantiq started a video (the Stage's autoplay): it plays here when Stage OS asked for it, in the last
            // ten minutes (11 Dec: "play ary live" played only on the Stage's page)
            if (name === 'cards' || name === 'snapshot') this._followAutoplay();
            // "While you were away": read again when the Stage comes (its snapshot), at most once a minute
            if (name === 'snapshot') this._refreshAway();
            // Mantiq's settings changed (contract 1.1): Settings reads its schema again, only when the rev moved
            if (name === 'settings' || name === 'snapshot') {
                const rev = name === 'settings' ? data?.rev : data?.settingsRev;
                if (rev) for (const p of this._settingsPanels()) p.settingsChanged(String(rev));
            }
            // the licence checked, entered, removed or ended: Mantiq's rows in Settings follow (unlicensed, only its
            // Licence section with the key box), also when Stage OS's own state stays the same
            if (name === 'licence') for (const p of this._settingsPanels()) p.licenceChanged?.();
            this._world?.stageChanged();
        });
        // new things happen while the Stage stays connected: read the away list again every five minutes
        this._awayTimer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 300, guard('extension', () => {this._refreshAway(); return GLib.SOURCE_CONTINUE;}));
        this._touched = new Map();
        this._world = new DisplayWorlds({
            places: this._places,
            barInsets:()=>this._takeover?.applied&&this._takeover.barStyle==='e'?{top:0,bottom:ONE_BAR.h+ONE_BAR.edge}:null,
            // the default home: with apps open, the world comes back to Running apps, after Super and
            // after anything closes; Settings › Bar and apps can make it Stage home
            homePlace: () => this._settings.get_string('super-opens') === 'home' ? 'home' : 'running-apps',
            // the strip's edge stays free for it; apps in the bar need no edge
            sideInsets: () => this._takeover?.applied && this._takeover.barStyle === 'e' && this._settings.get_string('app-dock-side') !== 'bar'
                ? {[this._settings.get_string('app-dock-side')]:stripInset(this._settings.get_string('app-icon-size'))} : {},
            beforeOpen: index => this._applicationPlaces?.canvas(index),
            presentWindow: w => this._applicationPlaces?.enter(w),
            prepareApplication: id => this._applicationPlaces?.prepare(id),
            windowMoved:(w,from,to)=>this._applicationPlaces?.moved(w,from,to),
            beforeDisplaysChange:()=>{this._composer?.close(true);this._apps?.closeMenu();this._takeover?.now?.button.menu.close(false);},
            magnetic: () => this._magnetic,
            usage: (type, data) => this._usage.record(type, data),
            onSearch: ch => this._composer?.open(ch, 'world'),
            // critical notifications lead Needs you; then the whole Stage in its places (none when it is not read)
            stageCards: () => this._focus?.criticalCards() ?? [],
            stage: (opts = {}) => (this._stage?.online ? lensPlaces(this._stage.summary, opts) : null),
            readJson: path => this._stage.getJson(path),
            onMemoryView: opts => this._viewer?.openMemory(opts),
            mantiqView: () => (this._stage ? {...this._stage.summary.view(), reason: this._stage.lastError ?? '',
                gateLine: this._mantiq?.view.line ?? null, gateLink: this._mantiq?.view.link ?? null,
                gateAction: this._installable() ? 'install' : this._mantiq?.view.action ?? null,
                ...(this._installer?.busy ? {gateLine: fmt(this._installer._updating ? _('Updating Mantiq · {progress}%') : _('Installing Mantiq · {progress}%'),
                    {progress: this._installer.state.progress})} : {})} : null),
            // Settings › Mantiq without Mantiq: the key field that installs it, its progress, its answer
            mantiqInstall: () => (this._installable() || this._reinstallable() || this._installer?.busy || this._installer?.state.phase === 'failed'
                ? this._installer : null),
            // Mantiq here before but silent: Settings › Mantiq is the key and Reinstall
            mantiqReinstall: () => this._reinstallable() || (!!this._installer?._reinstalling && this._installer.state.phase !== 'idle'),
            // Settings › Mantiq: a newer Mantiq in the shop (contract 1.2) and the update's progress
            mantiqUpdate: () => {
                const inst = this._installer;
                const update = this._mantiq?.update ?? null;
                // a finished update stays on show only until Mantiq offers a newer one than it installed: that one
                // is offered again at once, without a new session (22 Dec: 0.13.0 hidden behind 0.11.1's done line)
                const newer = !!update && update.version !== inst?._updateTarget;
                const mine = inst?._updating && (inst.busy || inst.state.phase === 'failed' || (inst.state.phase === 'done' && !newer));
                return update || mine ? {update, installer: inst, running: !!mine} : null;
            },
            onMantiqUpdate: () => this._updateMantiq(),
            // a newer Stage OS (Settings: its line in the side list, and Privacy's switch and Check now)
            stageUpdate: () => this._stageUpdate,
            onStageDownload: () => this.downloadStageUpdate(),
            // Settings: Mantiq's Licence section stays without a key; a key entered there is read at once
            mantiqState: () => this._mantiq?.state ?? null,
            // the Mantiq that answers, licensed, when it names its version (Settings: under Stage OS's)
            mantiqVersion: () => this._mantiq?.version ?? null,
            onLicence: () => this._mantiq?.refresh(),
            // without a Mantiq licence the world is Running apps and Applications only, on every display
            mantiqShown: () => this._mantiq?.view.shown ?? true,
            onCard: id => (id.startsWith('n:') ? this._focus?.openCritical(id) : this.cardOpener(id)),
            onCardOpen: id => this._cardOpened(id),
            onCardAction: (id, action) => this._cardAction(id, action),
            onCardTool: (id, tool, data) => this._cardTool(id, tool, data),
            // Keep on stage, on Mantiq's answer: a card with its words, as the Stage's page keeps one
            onAnswerKeep: a => this._stage?.post('/card/keep', {title: a.say, lines: a.details ?? []})
                .catch(e => console.warn(`stage-world: /card/keep: ${e.message}`)),
            stageRaw: () => this._stage?.summary?.cards ?? [],
            onCardView: id => this._viewer?.open(id),
            // the top row: History and Mantiq's panel read the Stage; Settings is the Stage's own, in the Stage window
            stageClient: () => this._stage,
            settings: this._settings,
            onStep: dir => this.stepApp(dir),
            // Settings is Stage OS's own (contract 1.4: never Mantiq's page)
            onSettings: section => {this.openSettingsAt(section ?? '').catch(() => {});},
            onAsk: text => this._composer?.open(text, 'bar'),
            picture: path => this._picture(path),
            // Applications: its place in the world, and typing there searches it
            appsPlace: (vp,lens) => this._apps?.place(vp,lens) ?? null,
            onType: ch => this._apps?.onType(ch) ?? false,
            debug: GLib.getenv('STAGE_WORLD_DEBUG') === '1',
        });
        this._applicationPlaces = new ApplicationPlaces(this._world);
        this._applicationPlaces.enable();
        // magnetic tiling is an add-on (Settings › Add-ons): on unless switched off
        this._syncMagnetic();
        this._settings.connectObject('changed::addons-off', guard('extension', () => this._syncMagnetic()),
            'changed::smooth-motion', guard('extension', () => setSmooth(this._settings.get_boolean('smooth-motion'))),
            'changed::places-off', guard('extension', () => {for (const lens of this._world?.lenses?.values() ?? []) if (lens.isOpen) lens.relayout(MOTION.reflow);}),
            this);

        // Applications Library, the device chip and the full-screen corner
        this._apps = new Applications({world: this._world, settings: this._settings, ask: text => this.ask(text)});
        this._apps.enable();
        // three fingers on the touchpad (Settings › Touchpad): apps left and right, the Stage up, back down
        this._swipes = new Swipes({settings: this._settings, actions: {
            'previous-app': () => this.stepApp(-1), 'next-app': () => this.stepApp(1),
            stage: () => this._showStageHome(), back: () => {if (this._world?.isOpen) this._world.close();},
            applications: () => this._apps?.toggle(), now: () => this._takeover?.now?.toggle(),
            notifications: () => this._takeover?.now?.bell?.toggle()},
        atPointer: () => this._world?.activateAtPointer?.()});

        // GNOME's window overview (Super, the hot corner, Activities) opens the world. Through an undo stack, so off
        // takes exactly our layer out, even if another extension wrapped these after us.
        this._overviewUndo = new Undo((what, e) => console.warn(`stage-world: undo "${what}" failed: ${e.message}`));
        const overview = Main.overview, world = this._world;
        this._overviewUndo.patch(overview, 'toggle', () => () => this._showStageHome());
        this._overviewUndo.patch(overview, 'show', orig => (state = ControlsState.WINDOW_PICKER) => {
            if (state === ControlsState.WINDOW_PICKER) {
                this._showStageHome();
                return;
            }
            if (world.state !== 'closed') world.closeNow();
            orig.call(overview, state);
        });
        // Own only GNOME's bare Super handler. Super combinations (Super+A, snapping, accessibility) keep
        // their bindings. Block rather than disconnect the original, so disabling restores the same handler.
        const originalSuper = GObject.signal_handler_find(global.display, {signalId: 'overlay-key'});
        if (originalSuper) {
            GObject.signal_handler_block(global.display, originalSuper);
            this._overviewUndo.push(() => GObject.signal_handler_unblock(global.display, originalSuper), 'GNOME Super handler');
        }
        const superId = global.display.connect('overlay-key', guard('extension', () => {this._world?.activateAtPointer?.(); this._superPressed();}));
        this._overviewUndo.push(() => global.display.disconnect(superId), 'Stage Super handler');
        // The lens's handover is the only animation (the user, 11 Dec: "two animations: ours, then GNOME's application
        // swap-in from the right"): for a moment around it GNOME animates nothing (its workspace slide, which another
        // extension's one-workspace-per-maximized-window triggers, and its map/unminimize effects).
        this._overviewUndo.patch(Main.wm, '_shouldAnimate', orig => function (...args) {
            if (Date.now() < (Main.wm._stageQuietUntil ?? 0)) return false;
            return orig.apply(this, args);
        }, 'no GNOME animation during a handover');
        this._overviewUndo.push(() => {delete Main.wm._stageQuietUntil;}, 'handover quiet');
        // Super+→ / Super+←: the next or previous app in the strip. GNOME's half-screen
        // tiling keys are borrowed (Stage OS tiles magnetically); no setting changes, off gives GNOME's back.
        for (const [name, dir] of [['toggle-tiled-left', -1], ['toggle-tiled-right', 1]]) {
            Main.wm.setCustomKeybindingHandler(name, Shell.ActionMode.NORMAL, () => {this._world?.activateAtPointer?.(); this.stepApp(dir);});
            this._overviewUndo.push(() => Meta.keybindings_set_custom_handler(name, null), `GNOME's ${name}`);
        }
        this._lastSuperTime = 0;

        // the world never stays over a lock screen or a closed session
        Main.sessionMode.connectObject('updated', guard('extension', () => {
            if (Main.sessionMode.isLocked || !Main.sessionMode.hasOverview) this._world.closeAll();
        }), this);
        this._world.connectObject('active-changed',guard('extension', ()=>{
            this._composer?.close(true);this._apps?.closeMenu();this._magnetic?.syncChrome();
            const now=this._takeover?.now;if(now?.button.menu.isOpen&&now.monitorIndex!==this._world.monitor.index)now.button.menu.close(false);
        }),this);

        // Stage OS is the desktop now: the glass bar, the ground, home is the world (all undone on disable)
        this._takeover = new Takeover({
            world: this._world,
            settings: this._settings,
            onSearch: ch => this._composer?.open(ch, 'bar'),
            onMic: () => this._composer?.talk(),
            onClip: () => this._composer?.pickFile(),
            onReverted:()=>{this._displayChrome?.rebuild();this._syncSysmon();},
            onApplied: () => {
                this._takeover?.bar?.ask?.setMantiq?.(this._mantiq?.view.shown ?? true);
                this._displayChrome?.rebuild();
                this._attachFocus();this._syncSysmon();this._world._syncGeometry();
                if(this._takeover?.now)this._takeover.now.displayContext=()=>({index:Main.layoutManager.primaryIndex,
                    source:this._takeover.bar.status??this._takeover.now.button});
                if(this._takeover?.now)this._takeover.now.onStageSettings=()=>{this.openSettingsAt('').catch(e=>console.warn(`stage-world: Settings: ${e.message}`));};
                this._magnetic?.refreshGeometry();
                if(this._world.isOpen)this._world.relayout(0);
                this._welcomeLater();
            },
            // the mark opens Applications in the last view (Super stays the world at home)
            onMark: () => this._apps?.toggle(),
            onSuper: () => this._superPressed(true),
            onAppWindow: w => this._world.focusWindow(w),
            onAppLaunch: app => {this._applicationPlaces?.prepare(app.get_id()); this._world.closeNow('apps');},
        });
        this._takeover.apply();
        // a newer Stage OS: the blue update bar behind the top of the ask bar (19 Dec 2026)
        this._updateBar = new UpdateBar(this._stageUpdate, {onDownload: () => this.downloadStageUpdate(),
            bar: () => this._takeover?.bar?.one ?? null});

        // one search in the world: typing in the world, the bar's field, typing in the app grid
        this._composer = new Composer({
            world: this._world,
            settings: this._settings,
            now: () => this._takeover?.now ?? null,
            field: () => this._displayChrome?.forMonitor(this._world.monitor.index)?.ask.field??this._takeover?.bar?.composer ?? null,
            views: () => this._windows?.views ?? null,
            focus: () => this._focus ?? null,
            tools: () => this._tools ?? null,
            attach: this._attach,
            mic: how => this.toggleMic(how),
            listening: () => !!this._mic?.listening,
            level: () => this._mic?.level?.() ?? 0,
            cancelMic: () => this._mic?.cancel?.(),
            mantiq: () => this._mantiq?.view.shown ?? true,
            partial: () => this._mic?.partial?.(),
            online: () => !!this._stage?.online,
            pill: () => this._displayChrome?.forMonitor(this._world.monitor.index)?.parts.ask??this._takeover?.bar?.pill ?? null,
            ask: text => this.ask(text),
        });
        this._composer.enable();
        this._displayChrome=new DisplayChrome({world:this._world,settings:this._settings,enabled:()=>!!this._takeover?.applied,now:()=>this._takeover?.now,
            onApplications:()=>this._apps.showing?this._world.activeLens?.flyToRegion('running-apps'):this._apps.open(),
            onRunning:index=>{const lens=this._world.forMonitor(index);return lens.isOpen?lens.flyToRegion('running-apps'):lens.open('running-apps');},onSuper:()=>this._superPressed(true),onAsk:()=>this._composer.open('','bar'),onMic:()=>this.toggleMic(),onClip:()=>this._composer.pickFile(),
            onLaunch:app=>{this._applicationPlaces.prepare(app.get_id());this._world.closeNow('apps');}});

        // windows: the switcher (Alt+`), snap layouts and groups, named views
        this._windows = new Windows({settings: this._settings,onArrange:()=>this._applicationPlaces?.arrange(),
            // Alt+Tab (one entry per app, most recent first) lands with the same slide or hop
            onPick: w => this._world?.focusWindow(w)});
        this._windows.enable();

        // clipboard history, emoji, the keys sheet
        this._tools = new Tools({settings: this._settings});
        this._tools.enable();

        // focus modes, the focus chip, Now's focus row, privacy lights; critical notifications in Needs you
        this._enableFocus();

        this._settings.connectObject('changed::show-chip', guard('extension', () => this._syncChip()), this);
        this._settings.connectObject('changed::system-monitor', guard('extension', () => {this._syncSysmon(); this._world?.stageChanged();}), this);
        this._syncSysmon();
        this._syncChip();
    }

    _syncMagnetic() {
        const on = addonOn(this._settings.get_strv('addons-off'), 'magnetic');
        if (on && !this._magnetic) {
            this._magnetic = new MagneticTiling({world: this._world, settings: this._settings, presenter: this._applicationPlaces});
            this._applicationPlaces.magnetic = this._magnetic; this._places.magnetic = this._magnetic;
            this._magnetic.enable();
        } else if (!on && this._magnetic) {
            // off gives every tiled window its own frame back, as switching Stage OS off does
            this._magnetic.destroy(); this._magnetic = null;
            this._applicationPlaces.magnetic = null; this._places.magnetic = null;
        }
    }

    _showStageHome() {
        if (Main.sessionMode.isLocked || !Main.sessionMode.hasOverview) return;
        this._world?.closeMenu();
        this._composer?.close();
        this._apps?.closeMenu();
        if (Main.overview.visible) Main.overview.hide();
        // With apps running, the world opens on them (the user, 11 Dec: "if there is any running app, the focus will be
        // there: like home when Super is pressed"); Super again in the world goes between them and Stage home.
        // Settings › Bar and apps › Super opens: running apps (the default) or Stage home first; again, the other
        const running = global.get_window_actors().some(a => isWorldWindow(a.meta_window));
        const first = running && this._settings.get_string('super-opens') !== 'home' ? 'running-apps' : 'home';
        const other = first === 'home' && running ? 'running-apps' : 'home';
        if (this._world?.isOpen) {
            const to = this._world._place === first ? other : first;
            if (to === 'running-apps') this._world.flyToRegion('running-apps');
            else this._world.flyHome();
            this._world.grab_key_focus();
        } else this._world?.open(first === 'running-apps' ? 'running-apps' : null);
    }

    // The next (1) or previous (-1) window by number: every window of Running apps has one, app by
    // app from the left in the row's order (dragging an app between others changes it), an app's windows in turn, a
    // window arrangement one number. The lens slides there; the ends do not wrap.
    stepApp(dir) {
        if (Main.sessionMode.isLocked) return;
        const index = this._world.monitor?.index ?? Main.layoutManager.primaryIndex;
        const recent = global.display.get_tab_list(Meta.TabList.NORMAL, null).filter(w => isWorldWindow(w) && w.get_monitor() === index);
        if (!this._places || recent.length < 2) return;
        const regions = this._places.groupRegions(recent);
        const stops = numberedStops(regions);
        if (stops.length < 2) return;
        const keyOf = w => {const g = this._magnetic?.forWindow(w); return g ? `tile:${g.id}` : w;};
        // the window in front on this display: the focused one if it is here, else this display's most recent one
        const focus = global.display.focus_window, front = focus?.get_monitor() === index ? focus : recent[0];
        const at = Math.max(0, front ? stops.findIndex(s => s.key === keyOf(front)) : 0);
        const next = Math.max(0, Math.min(stops.length - 1, at + dir));
        if (next === at) return;
        const target = stops[next].window, g = this._magnetic?.forWindow(target);
        // an arrangement comes forward by its most recent window
        const win = g ? recent.find(w => g.windows.includes(w)) ?? target : target;
        this._world.focusWindow(win, focus);
    }

    _superPressed(fromButton = false) {
        const a11y = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.keyboard'});
        if (!fromButton && a11y.get_boolean('stickykeys-enable')) return;
        const now = GLib.get_monotonic_time() / 1000;
        const monitor=this._world.monitor.index;
        if(this._lastSuperMonitor!==monitor)this._lastSuperTime=0;
        this._lastSuperMonitor=monitor;
        if (this._lastSuperTime && now - this._lastSuperTime < 350) {
            this._lastSuperTime = 0;
            this._apps?.open();
        } else {
            this._lastSuperTime = now;
            this._showStageHome();
        }
    }

    _enableFocus() {
        const u = this._focusUndo = new Undo((what, e) => console.warn(`stage-world: focus undo "${what}" failed: ${e.message}`));
        const focus = this._focus = new Focus({settings: this._settings, undo: u});
        u.push(() => {
            this._focus = null;
        }, 'the focus');
        const right = Main.panel._rightBox;
        const now = this._takeover?.bar?.now?.container ?? null;
        // beside Now's pill, as in the template: the focus chip, then the privacy lights
        const chip = this._focusChip = new FocusChip(() => this._focus?.set('off'));
        right.insert_child_at_index(chip, 0);
        u.push(() => {
            chip.destroy();
            this._focusChip = null;
        }, 'the focus chip');
        const lights = new PrivacyLights();
        const at = now?.get_parent() === right ? right.get_children().indexOf(now) : 0;
        Main.panel.addToStatusArea('stage-privacy', lights, Math.max(0, at), 'right');
        lights.watch();
        u.push(() => lights.destroy(), 'the privacy lights');
        u.push(() => {
            this._focusRowUndo?.();
            this._focusRowUndo = null;
            this._focusRow = null;
        }, 'the focus row');
        focus.onChanged = () => {
            chip.setText(focus.chip, focus.held.length);
            this._focusRow?.sync();
            this._takeover?.now?.button?.panel?.notUsual?.sync();
        };
        focus.onCards = () => this._world?.stageChanged();
        focus.enable();
        this._attachFocus();
    }

    // Now's focus row and the chip's place beside Now's pill; again whenever a setting rebuilds the bar
    _attachFocus() {
        if (!this._focus) return;
        this._focusRowUndo?.();
        this._focusRowUndo = null;
        this._focusRow = null;
        const right = Main.panel._rightBox;
        const now = this._takeover?.bar?.now?.container ?? null;
        const chip = this._focusChip;
        if (chip && now?.get_parent() === right && chip.get_parent() === right) right.set_child_below_sibling(chip, now);
        this._placeChip();
        const panel = this._takeover?.now?.button?.panel;
        if (panel?.addFocusRow) {
            this._focusRow = new FocusRow(() => this._focus);
            this._focusRowUndo = panel.addFocusRow(this._focusRow);
        }
        if (panel?.notUsual) panel.notUsual.mode = () => this._focus?.mode ?? 'off';
        this._focus.onChanged?.();
    }

    // A Stage card opened in the world: the Stage hears it, as from its page (at most once a minute a card)
    _cardOpened(id) {
        if (id === 'sysmon' || id.startsWith('project:') || id.startsWith('dec/')) return;
        const now = Date.now();
        if (now - (this._touched.get(id) ?? 0) < 60e3) return;
        this._touched.set(id, now);
        this._stage?.post('/card/touch', {id}).catch(e => console.warn(`stage-world: /card/touch: ${e.message}`));
    }

    async _goFromPage(target) {
        const W = this._world;
        if (!W || Main.sessionMode.isLocked) return;
        const place = target.startsWith('@') ? target.slice(1) : null;
        const home = place === 'home' || place === 'stage';
        try {
            if (!W.isOpen) await W.open(home ? 'home' : place === 'running-apps' ? 'running-apps' : null);
            if (home) await W.flyHome?.();
            else if (place) await W.flyToRegion?.(place);
            else W.flyToCard(target);
        } catch (e) {
            console.warn(`stage-world: the page's go: ${e.message}`);
        }
    }

    // A card's button, as the Stage's page does it: a `say` is the user's words to Mantiq; an `open` opens that part of
    // the Stage's settings
    async _refreshAway(force = false) {
        const stage = this._stage;
        if (!stage?.online || (!force && Date.now() - (this._awayAt ?? 0) < 60e3)) return;
        this._awayAt = Date.now();
        try {
            const data = await stage.getAway();
            if (this._stage !== stage) return;
            const items = awayItems(data, stage.summary.snap?.awaySeen);
            if (JSON.stringify(items) === JSON.stringify(stage.summary.away)) return;   // the same: nothing to redraw
            stage.summary.away = items;
            this._world?.stageChanged();
        } catch (e) {
            console.warn(`stage-world: /away: ${e.message}`);
        }
    }

    _cardAction(id, action) {
        // the card for a newer Stage OS: Stage OS's own, nothing goes to the Stage
        if (id === 'stage-os-update') {
            if (action?.open === '@stage-update:download') this.downloadStageUpdate();
            else if (action?.open === '@stage-update:skip') this._stageUpdate?.skip();
            return;
        }
        if (action?.decision) {
            // Approve, Not now or an option: the user's own answer, as the Stage's page sends it
            // a refused answer (16 Dec: Approve on a 3-step decision before its explanation was read gets 409) is shown
            // to the user on the card and on the screen, and the button comes back
            this._stage?.post('/decision', action.decision).catch(e => {
                console.warn(`stage-world: /decision: ${e.message}`);
                const why = e.reason ?? (e.status ? _('Mantiq did not take that answer. Try again on its page.') : _("Mantiq's Stage is not reached. Try again in a moment."));
                this._world?.actionRefused?.(id, action, why);
                showOsd(null, why, null, null);
            });
            return 'decision';
        }
        // a decision's 3 steps (lib/decisions.js): the user's own taps, as the Stage's page sends them
        const refused = what => e => {
            console.warn(`stage-world: ${what}: ${e.message}`);
            const why = e.reason ?? (e.status ? _('Mantiq did not take that. Try again on its page.') : _("Mantiq's Stage is not reached. Try again in a moment."));
            this._world?.actionRefused?.(id, action, why);
            showOsd(null, why, null, null);
        };
        if (action?.step) {
            this._stage?.post('/decision/step', action.step).catch(refused('/decision/step'));
            if (action.fly) this._world?.flyToCard?.(action.fly);
            return 'step';
        }
        if (action?.explain) {
            this._stage?.post('/decision/explain', action.explain).catch(refused('/decision/explain'));
            return 'explain';
        }
        if (action?.question) {
            this._composer?.open(action.question, 'card');
            return 'question';
        }
        if (typeof action?.open === 'string' && action.open.startsWith('@')) {
            this._viewer?.open(action.open);
            return 'open';
        }
        if (action?.away) {
            // "Got it": seen on every screen; gone here at once
            const at = Date.now();
            this._stage?.post('/away/seen', {at}).catch(refused('/away/seen'));
            if (this._stage) {
                this._stage.summary.away = [];
                this._stage.summary.snap = {...this._stage.summary.snap, awaySeen: at};
            }
            this._world?.stageChanged();
            return 'away';
        }
        if (action?.say) {
            this._stage?.say(action.say).catch(e => console.warn(`stage-world: /say: ${e.message}`));
            return 'say';
        }
        if (action?.open) {
            // one of Mantiq's settings: always Stage OS Settings (contract 1.4: Mantiq's settings page is gone); the
            // world opens first when it is closed; an unknown section is Mantiq's first
            const id = /^settings(?:\/([\w-]{1,40}))?$/.exec(action.open);
            if (id) {
                this.openSettingsAt(id[1] ?? '').catch(e => console.warn(`stage-world: Settings: ${e.message}`));
                return 'settings';
            }
            this.stageOpener(null, action.open);
            return 'open';
        }
        return null;
    }

    // What the user does with a card (12 Dec: "if I have to perform some action, how can I?"): Ask about it, go to the
    // app it is about, or remove it (with Undo). All of it is the user's own tap, sent as the Stage's page sends it;
    // Mantiq does nothing in the desktop.
    _cardTool(id, tool, data) {
        switch (tool?.id) {
        case 'ask': {
            const title = String(data?.title ?? 'this card').slice(0, 80);
            const prefix = `About “${title}”: `;
            this._askRefs = {ids: [id], at: Date.now(), prefix};
            this._composer?.open(prefix, 'card');
            return 'ask';
        }
        case 'app':
            try {
                if (tool.uri) Gio.AppInfo.launch_default_for_uri(tool.uri, global.create_app_launch_context(0, -1));
                else if (tool.app === 'mail') Gio.AppInfo.get_default_for_uri_scheme('mailto')?.launch([], global.create_app_launch_context(0, -1));
            } catch (e) {
                console.warn(`stage-world: ${tool.label}: ${e.message}`);
                this._world?.toast?.(fmt(_('Could not open: {reason}'), {reason: e.message}));
            }
            return 'app';
        case 'dismiss':   // a critical notification's card: the notification goes; Needs you follows
            if (this._focus?.dismissCritical(id)) this._world?.relayout?.(300);
            return 'dismiss';
        case 'remove': {
            // Translators: stands for a card with no title, in "Removed “the card”"
            const title = String(data?.title ?? _('the card')).slice(0, 60);
            this._stage?.post('/card/remove', {id}).then(r => {
                const undo = r?.undo;
                this._world?.toast?.(fmt(_('Removed “{title}”'), {title}), undo ? _('Undo') : null,
                    undo ? () => this._stage?.post('/card/restore', {undo}).catch(e => console.warn(`stage-world: undo: ${e.message}`)) : null);
            }).catch(e => {
                console.warn(`stage-world: /card/remove: ${e.message}`);
                this._world?.toast?.(_('The Stage did not take it. Try again in a moment.'));
            });
            return 'remove';
        }
        }
        return null;
    }

    // A Stage alert (a reminder that rang): a GNOME notification from Mantiq with GNOME's alarm sound, while Stage OS
    // is on (it is ours: off, the Stage alone tells). Opening it shows Needs you.
    _alert(data) {
        // Translators: the title of a reminder's notification when the reminder has none of its own
        const title = String(data?.title ?? _('Reminder')), body = String(data?.text ?? '');
        if (this._notifyMantiq(title, body, MessageTray.Urgency.HIGH, true)) {
            this.rang = {title, at: Date.now()};
            this.ringer();
        }
    }

    // a newer Stage OS: Settings names it; one notification for each version, with Download and Not now
    _stageUpdateChanged(available, changed) {
        for (const p of this._settingsPanels()) p.stageUpdateChanged?.();
        this._updateBar?.sync();
        // the world shows it as a card in This laptop (18 Dec: a card, not a GNOME pop-up)
        if (changed) for (const l of this._world?.lenses?.values?.() ?? []) l._queueRelayout?.();
    }

    // Download (the bar, the card, Settings): into Downloads, checked; the bar shows how far, then Open
    downloadStageUpdate() {
        this._stageUpdate?.download().catch(e => console.warn(`stage-world: the Stage OS download: ${e.message}`));
    }

    // A notification from Mantiq (opening it shows Needs you)
    _notifyMantiq(title, body, urgency, needs = false) {
        try {
            if (!this._mantiqSource) {
                this._mantiqSource = new MessageTray.Source({title: 'Mantiq', iconName: 'alarm-symbolic'});
                this._mantiqSource.connect('destroy', guard('extension', () => {
                    this._mantiqSource = null;
                }));
                Main.messageTray.add(this._mantiqSource);
            }
            const n = new MessageTray.Notification({source: this._mantiqSource, title, body, urgency});
            n._stageNeeds = needs;   // the banner's amber, and it comes in Focus too
            n.connect('activated', guard('extension', () => {
                this._world?.open('home');
                if (needs) this._world?.flyToRegion?.('needs');
                else if (this.lastAnswer) this._world?.showAnswer(this.lastAnswer);
            }));
            this._mantiqSource.addNotification(n);
            return true;
        } catch (e) {
            console.warn(`stage-world: a notification from Mantiq: ${e.message}`);
            return false;
        }
    }

    // ---------- one Stage: Stage OS is the main screen here ----------

    // The Stage hears when the user is away (idle for his GNOME idle delay, 5 minutes when it is never) and back, so the
    // phone and the browser speak and ring while he is away (/presence, as its pages report themselves).
    _watchPresence() {
        const idle = global.backend.get_core_idle_monitor();
        const session = new Gio.Settings({schema_id: 'org.gnome.desktop.session'});
        const ms = (session.get_uint('idle-delay') || 300) * 1000;
        this.visible = true;
        this._idleWatch = idle.add_idle_watch(ms, () => {
            this.presence(false);
            this._activeWatch = idle.add_user_active_watch(() => {
                this._activeWatch = 0;
                this.presence(true);
            });
        });
    }

    presence(visible) {
        if (this.visible === visible) return;
        this.visible = visible;
        this._stage?.post('/presence', {screen: SCREEN, visible}).catch(e => console.warn(`stage-world: /presence: ${e.message}`));
    }

    _unwatchPresence() {
        const idle = global.backend.get_core_idle_monitor();
        for (const w of [this._idleWatch, this._activeWatch]) if (w) idle.remove_watch(w);
        this._idleWatch = this._activeWatch = 0;
    }

    // The Stage's words for its main screen: a reminder ("Reminder. title", as its page says it) or a notice (unless quiet)
    _speakStage(name, data) {
        if (this._stage?.summary.snap?.tts === false) return;
        const text = name === 'alert' ? `Reminder. ${data.title ?? ''}` : data.quiet ? '' : String(data.text ?? '');
        if (text.trim()) this._speak(text);
    }

    // Speaking with the Stage's voice at the user's rate (the Stage's settings: voice {name, rate})
    _speak(text) {
        const v = this._stage?.summary.snap?.voice;
        if (this._voice && Number.isFinite(v?.rate)) this._voice.rate = Math.min(1.4, Math.max(0.8, v.rate));
        this._voice?.speak(text).catch(e => console.warn(`stage-world: speaking: ${e.message}`));
    }

    // the user's Stage launcher (its web app, pinned in the bar) opens the Stage here, in the world, while Stage OS is on
    _takeStageLauncher() {
        const u = this._launcherUndo = new Undo((what, e) => console.warn(`stage-world: launcher undo "${what}" failed: ${e.message}`));
        const ext = this;
        for (const name of ['activate', 'open_new_window', 'activate_full']) {
            if (typeof Shell.App.prototype[name] !== 'function') continue;
            u.patch(Shell.App.prototype, name, orig => function (...args) {
                if (this.get_id?.() === STAGE_APP && ext._world) {
                    ext.openStageHere();
                    return undefined;
                }
                return orig.apply(this, args);
            });
        }
    }

    // Mantiq's answer sits at Stage home: open the world there, or fly there when it is open on another place
    // (Running apps is the default home while apps run, 12 Dec)
    _showAtHome() {
        const w = this._world;
        if (!w) return;
        if (w.isOpen && w._place !== 'home') w.flyHome();
        else w.open('home');
    }

    // Stage OS Settings at one of Mantiq's sections, the world opened first when it is closed (contract 1.4)
    async openSettingsAt(id) {
        if (!this._world) return false;
        if (!this._world.isOpen) await this._world.open('home');
        return !!this._world.activeLens?._top?.showMantiqSettings(id);
    }

    // The Mantiq chip opens the Stage here, in the world (Needs you when something waits)
    async openStageHere() {
        await this._world?.open('home');
        if ((this._stage?.summary.needsYou() ?? 0) > 0 && this._world?.isOpen) this._world.flyToRegion?.('needs');
    }

    // ---------- asking and hearing ----------

    // the user's words to Mantiq (the composer's Ask Mantiq, the mic): /say as this screen; the world shows the question
    // at its centre until the answer comes. false when the Stage is not there.
    ask(text) {
        text = String(text ?? '').trim();
        const files = this._attach?.list ?? [];
        if ((!text && !files.length) || !this._stage) return false;
        if (!(this._mantiq?.view.shown ?? true)) return false;   // no Mantiq licence: the field only searches
        this._voice?.stop();
        this._showAtHome();   // the question and the answer show at Stage home
        if (!this._stage.online) {
            // Mantiq lives in Stage OS: never the web page; it says why the words did not go
            this._world?.showAnswer({asked: text, waiting: true,
                say: fmt(_("Not sent: Mantiq's Stage is not reached ({reason}). It is tried again by itself."), {reason: this._stage.lastError || _('no answer')})});
            return true;
        }
        // pictures go with the question as the Stage's page sends them: "[Attached files: …]"
        const names = files.map(a => a.name);
        const paths = this._attach?.take() ?? [];
        const asked = [text, names.length ? `📎 ${names.join(', ')}` : ''].filter(Boolean).join('  ');
        this._world?.showAnswer({asked, waiting: true});
        // a card asked about (its Ask): it goes with these words, if they come within ten minutes
        const r = this._askRefs;
        const refs = r && Date.now() - r.at < 600e3 && text.startsWith(r.prefix.trim()) ? r.ids : null;
        this._askRefs = null;
        this._stage.say(withFiles(text, paths), refs).catch(e => {
            console.warn(`stage-world: /say: ${e.message}`);
            this._world?.showAnswer({asked: text, waiting: true, say: _('The Stage did not take it. Try again in a moment.')});
        });
        return true;
    }

    _followAutoplay() {
        const cards = this._stage?.summary?.cards ?? [];
        const since = this._autoplayedAt ??= Date.now() - 1000;   // only what starts from now on
        const [latest] = autoplays(cards, since);
        if (!latest) return;
        this._autoplayedAt = latest.at;
        if (Date.now() - (this._stage.lastAskAt ?? 0) > 600e3) return;   // another screen asked
        if (this._viewer?.playing && this._viewer.playerTarget === latest.target) return;   // the answer already opened it
        this._viewer?.open(latest.target);
    }

    // Mantiq's answer: only one this screen asked for. Shown at the world's centre (a notification when the user has
    // gone back to his windows), spoken with the Stage's voice unless quiet or the Stage's voice is off.
    _answered(data) {
        const v = answerView(data, SCREEN);
        if (!v) return;
        this.lastAnswer = v;
        // an answer that goes to a video plays it in the player, once (its autoplay may have opened it already)
        const video = !!v.go && isVideoTarget(this._stage?.summary?.cards, v.go);
        if (video) {
            const card = id => String(id ?? '').replace(/:\d+$/, '');
            if (!(this._viewer?.playing && card(this._viewer.playerTarget) === card(v.go))) this._viewer?.open(v.go);
        } else if (v.go && v.view !== null && v.view !== undefined) this._viewer?.open(v.go, v.view);
        // the answer panel stays in front while the camera goes to what it is about (13 Dec: the answer stayed at Stage
        // home while the lens flew to its card, and only the voice came through)
        const asked = Date.now() - (this._stage?.lastAskAt ?? 0) < 600e3;
        if (this._world?.isOpen) {
            this._world.showAnswer(v);
            if (v.go && !video && (v.view === null || v.view === undefined)) this._world.flyToCard(v.go);
        } else if (asked && !video && !Main.sessionMode.isLocked) {
            // the user asked from here a moment ago and went back to an app: the world comes back with the answer
            this._world?.open('home').then(() => {
                this._world?.showAnswer(v);
                if (v.go && (v.view === null || v.view === undefined)) this._world?.flyToCard(v.go);
            }).catch(e => console.warn(`stage-world: the answer: ${e.message}`));
        } else {
            this._notifyMantiq(v.say || _('Mantiq answered'), v.details.join(' · '), MessageTray.Urgency.NORMAL);
        }
        if (!v.quiet && this._stage?.summary.snap?.tts !== false && v.say) this._speak(v.say);
    }

    // The mic: a first press listens, a second sends what the Stage heard as the user's question.
    // how: 'dock' from Mantiq's panel (it shows the listening itself), else the world shows it
    async toggleMic(how = 'world') {
        const m = this._mic;
        if (!m) return null;
        if (!m.listening) {
            this._voice?.stop();
            if (how !== 'dock') {
                this._showAtHome();
                this._world?.showAnswer({asked: '', waiting: true, say: _('Listening… press the mic again to send')});
            }
            await m.start().catch(e => console.warn(`stage-world: the mic: ${e.message}`));
            this._takeover?.bar?.ask && (this._takeover.bar.ask.listening = m.listening);
            return 'listening';
        }
        if (this._takeover?.bar?.ask) this._takeover.bar.ask.listening = false;
        let heard = null;
        try {
            heard = await m.stop();
        } catch (e) {
            console.warn(`stage-world: /stt: ${e.message}`);
        }
        const text = String(heard?.text ?? '').trim();
        if (text) this.ask(text);
        else this._world?.showAnswer({asked: '', waiting: true, say: _('I did not hear anything.')});
        return text;
    }

    // A tile's picture from the Stage's own files, kept in the runtime folder while Stage OS is on: its file path
    async _picture(path) {
        if (this._pics.has(path)) return this._pics.get(path);
        const dir = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'stage-os-pics']);
        GLib.mkdir_with_parents(dir, 0o700);
        const file = GLib.build_filenamev([dir, path.replace(/^\/media\//, '').replace(/[^\w.-]/g, '_')]);
        const p = this._stage.getBytes(path).then(bytes => {
            GLib.file_set_contents(file, bytes);
            return file;
        });
        this._pics.set(path, p);
        p.catch(() => this._pics.delete(path));
        return p;
    }

    get attach() {
        return this._attach;
    }

    get viewer() {
        return this._viewer;
    }

    get voice() {
        return this._voice;
    }

    get mic() {
        return this._mic;
    }

    get stage() {
        return this._stage;
    }

    // the chip's place: beside the Stage mark (classic bar), or just before the time as "N needs you" (ask bar)
    _placeChip() {
        const c = this._chip?.container;
        if (!c || !this._takeover?.applied) return;
        const e = this._takeover.barStyle === 'e';
        const want = e ? Main.panel._rightBox : Main.panel._leftBox;
        const now = this._takeover.bar?.now?.container;
        if (c.get_parent() !== want) {
            c.get_parent()?.remove_child(c);
            want.insert_child_at_index(c, e ? 0 : 1);
        }
        if (e && now?.get_parent() === want) {
            // before the bell and the system monitor too: "N need you", the bell, CPU and RAM, the time
            const kids = want.get_children();
            const first = kids.find(k => k !== c && (k === now || k === this._takeover.now?.bell?.container || k === this._sysmon?.container));
            want.set_child_below_sibling(c, first ?? now);
        }
        this._chip.needsOnly = e;
    }

    // The system monitor on the bar (Settings › Bar and apps › System monitor: On the bar), just before the battery and
    // the time; only while Stage OS has the bar. As a card it is the world's (world.js, kind 'sysmon').
    _syncSysmon() {
        const want = !!this._takeover?.applied && placeOf(this._settings.get_string('system-monitor')) === 'bar';
        if (want && !this._sysmon) {
            this._sysmon = new SystemButton();
            const right = Main.panel._rightBox, now = this._takeover.bar?.now?.container;
            const at = now?.get_parent() === right ? right.get_children().indexOf(now) : right.get_n_children();
            Main.panel.addToStatusArea('stage-sysmon', this._sysmon, Math.max(0, at), 'right');
            this._takeover.now?.placeBell?.();
            this._placeChip();
        } else if (!want && this._sysmon) {
            this._sysmon.destroy();
            this._sysmon = null;
        }
    }

    // Mantiq's licence changed what Stage OS shows of it: the chip, the world's places, the ask field and its row
    // no Mantiq answers on this computer and none is remembered: entering a key installs it
    _installable() {
        return !!this._installer && this._mantiq?.state === 'unlicensed' && !this._stage?.online;
    }

    // Mantiq was here but has not answered for two minutes: Settings › Mantiq offers Reinstall with the key
    _reinstallable() {
        return !!this._installer && this._mantiq?.state === 'unreachable' && !this._stage?.online
            && !!this._silentSince && Date.now() - this._silentSince >= REINSTALL_AFTER_S * 1000;
    }

    _installChanged() {
        for (const p of this._settingsPanels()) p.installChanged?.();
        for (const l of this._world?.lenses?.values?.() ?? []) l.syncMantiqLine?.();
    }

    // Update Mantiq (contract 1.2): Mantiq hands over the shop's answer for its own key; Stage OS installs it as for
    // Install, then waits until Mantiq answers again without that update
    _updateMantiq() {
        if (!this._installer || this._installer.busy || !this._mantiq?.update) return;
        this._installer._updating = true;
        this._installer._updateTarget = this._mantiq.update.version;
        this._installer.update(() => this._stage.post('/api/update/ticket', {}), target => this._waitUpdated(target))
            .finally(() => this._mantiq?.refresh());
    }

    async _waitUpdated(target) {
        const pause = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, guard('extension', () => {r(); return GLib.SOURCE_REMOVE;})));
        await pause(3000);   // Mantiq's installer restarts it: the old one first goes away
        for (let i = 0; i < 120 && this._mantiq; i++) {
            if (!this._stage?.online) {if (i % 5 === 0) this._stage?.reconnect();} else await this._mantiq.refresh();
            if (this._mantiq?.answered && this._mantiq.state === 'licensed' && this._mantiq.update?.version !== target) return true;
            await pause(1000);
        }
        return false;
    }

    // after Mantiq's installer: its Stage comes up as a user service; Stage OS reaches it and reads its licence
    async _waitLicensed() {
        const pause = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, guard('extension', () => {r(); return GLib.SOURCE_REMOVE;})));
        for (let i = 0; i < 120 && this._mantiq; i++) {
            if (this._mantiq.state === 'licensed') return true;
            if (!this._stage?.online) {if (i % 5 === 0) this._stage?.reconnect();} else await this._mantiq.refresh();
            await pause(1000);
        }
        return this._mantiq?.state === 'licensed';
    }

    _settingsPanels() {
        return [...(this._world?.lenses?.values?.() ?? [])].map(l => l._top?.settingsPanel).filter(Boolean);
    }

    _applyMantiq() {
        const shown = this._mantiq?.view.shown ?? true;
        // Mantiq not answering (18 Dec: a stopped Mantiq kept its sections in Settings for a day, from the kept answer):
        // after two minutes Settings › Mantiq offers the key and Reinstall
        const silent = this._mantiq?.state === 'unreachable';
        if (silent && !this._silentSince) {
            this._silentSince = Date.now();
            this._silentTimer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, REINSTALL_AFTER_S + 1, guard('extension', () => {
                this._silentTimer = 0;
                for (const p of this._settingsPanels()) p.mantiqChanged?.();
                return GLib.SOURCE_REMOVE;
            }));
        } else if (!silent && this._silentSince) {
            this._silentSince = 0;
            if (this._silentTimer) {GLib.source_remove(this._silentTimer); this._silentTimer = 0;}
        }
        for (const p of this._settingsPanels()) p.mantiqChanged?.();
        this._syncChip();
        this._takeover?.bar?.ask?.setMantiq?.(shown);
        for (const l of this._world?.lenses?.values?.() ?? []) {
            l._syncGeometry?.();
            if (l.isOpen) l.relayout(0);
            l.syncMantiqLine?.();
        }
    }

    _syncChip() {
        const want = this._settings.get_boolean('show-chip') && (this._mantiq?.view.shown ?? true);
        if (want && !this._chip) {
            this._chip = new MantiqChip(this._settings, this._stage);
            // Stage OS is the Stage here: the chip opens it in the world (never the web page; offline, the world
            // says so)
            this._chip.opener = () => this.openStageHere();
            // beside the Stage mark, as in the template; at the right end of GNOME's bar if the takeover is off
            if (this._takeover?.applied) Main.panel.addToStatusArea('stage-world-mantiq', this._chip, 1, 'left');
            else Main.panel.addToStatusArea('stage-world-mantiq', this._chip, 0, 'right');
            this._placeChip();
        } else if (!want && this._chip) {
            this._chip.destroy();
            this._chip = null;
            this._world?.stageChanged();
        }
    }

    // The welcome (first install) or what's new (an update): once per version, a moment after the takeover settles
    // (over the open world: at login it opens a moment later, and not while anything holds the keyboard, so the card
    // waits for it, ten seconds at most)
    _welcomeLater() {
        if (this._welcomeTimer || this._welcome) return;
        let waited = 0;
        this._welcomeTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, WELCOME_AFTER_MS, guard('extension', () => {
            waited += WELCOME_AFTER_MS;
            const settled = this._world?.state === 'open' && !this._world._anim;
            if (!settled && waited < 10000) return GLib.SOURCE_CONTINUE;
            this._welcomeTimer = 0;
            this.maybeWelcome();
            return GLib.SOURCE_REMOVE;
        }));
    }

    // kind: the tests' (and Settings' later) own choice; else lib/welcome.js decides from seen-version
    maybeWelcome(kind = null) {
        if (this._welcome || !this._takeover?.applied || Main.sessionMode.isLocked) return null;
        const current = String(this.metadata['version-name'] ?? '');
        const seen = this._settings.get_string('seen-version');
        const configured = this._settings.settings_schema.list_keys().some(k => k !== 'seen-version' && this._settings.get_user_value(k) !== null);
        kind ??= welcomeKind({seen, current, configured});
        if (!kind) {
            if (current && seen !== current) this._settings.set_string('seen-version', current);
            return null;
        }
        const slides = slidesFor(kind, current);
        if (!slides.length) return null;
        this._welcome = new WelcomeCard({kind, slides, version: current, dir: this.dir, onFinish: () => {
            this._welcome = null;
            this._settings.set_string('seen-version', current);
        }});
        this._welcome.open();
        return this._welcome;
    }

    _disable() {
        if (this._welcomeTimer) GLib.source_remove(this._welcomeTimer);
        this._welcomeTimer = 0;
        this._welcome?.destroy();
        this._welcome = null;
        if (this._silentTimer) GLib.source_remove(this._silentTimer);
        this._silentTimer = 0; this._silentSince = 0;
        if (this._awayTimer) GLib.source_remove(this._awayTimer);
        this._awayTimer = 0;
        const t0 = GLib.get_monotonic_time();
        this._settings?.disconnectObject(this);
        this._sysmon?.destroy();
        this._sysmon = null;
        sampler.stop();
        this._chip?.destroy();
        this._chip = null;
        this._displayChrome?.destroy();this._displayChrome=null;
        this._composer?.destroy();
        this._composer = null;
        this._apps?.destroy();
        this._apps = null;
        const focusFailed = this._focusUndo?.run() ?? [];
        this._focusUndo = null;
        try {this._updateBar?.destroy();} catch (e) {console.warn(`stage-world: the update bar: ${e.message}`);}
        this._updateBar = null;
        const toolsFailed = this._tools?.destroy() ?? [];
        this._tools = null;
        const winFailed = this._windows?.destroy() ?? [];
        this._windows = null;
        this.lastRevert = [...focusFailed, ...toolsFailed, ...winFailed, ...(this._takeover?.revert() ?? [])];
        this.lastTimings = this._takeover?._undo.timings ?? [];
        this._takeover = null;
        this._applicationPlaces?.destroy();
        this._applicationPlaces = null;
        this._settings.disconnectObject(this);
        this._swipes?.destroy();this._swipes=null;
        this._magnetic?.destroy();this._magnetic=null;this._places.magnetic=null;
        useGroundSettings(null);setSmooth(true);
        Main.sessionMode.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        this.lastRevert.push(...(this._overviewUndo?.run() ?? []));
        this._overviewUndo = null;
        this._world?.closeNow();
        this._world?.destroy();
        this._world = null;
        this._unwatchPresence();
        this._launcherUndo?.run();
        this._launcherUndo = null;
        this._voice?.destroy();
        this._voice = null;
        this._viewer?.destroy();
        this._viewer = null;
        this._attach?.destroy();
        this._attach = null;
        this._pics = null;
        this._mic?.cancel();
        this._mic = null;
        this._installer?.destroy();
        this._installer = null;
        this._stageUpdate?.destroy();
        this._stageUpdate = null;
        this._mantiq?.destroy();
        this._mantiq = null;
        this._stage?.destroy();
        this._stage = null;
        this._mantiqSource?.destroy();
        this._mantiqSource = null;
        this._places?.destroy();
        this._places = null;
        this._usage = null;
        this._settings = null;
        // our part of turning off (GNOME unloads the stylesheet after this; other extensions may react to that)
        this.lastOffMs = (GLib.get_monotonic_time() - t0) / 1000;
    }

    // for the test scripts (test/driver reaches it through the extension manager)
    get world() {
        return this._world?.activeLens;
    }
    get displays(){return this._world;}

    get places() {
        return this._places;
    }

    get usage() {
        return this._usage;
    }

    get chip() {
        return this._chip;
    }

    get composer() {
        return this._composer;
    }

    get focus() {
        return this._focus;
    }

    get tools() {
        return this._tools;
    }

    get focusChip() {
        return this._focusChip;
    }

    get windows() {
        return this._windows;
    }

    get takeover() {
        return this._takeover;
    }

    get apps() {
        return this._apps;
    }

    get applicationPlaces() {
        return this._applicationPlaces;
    }

    get magnetic() {return this._magnetic;}
}
