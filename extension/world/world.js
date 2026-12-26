// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The Stage world: shown instead of GNOME's window overview. Every open window is a live tile on one big canvas;
// a camera (scale and position of the canvas) zooms and pans; clicking a tile flies into its window.
import {placeOf} from '../lib/sysmon.js';
import {VERTICAL,showOsd} from '../compat.js';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Stars} from './stars.js';
import * as Cam from '../lib/camera.js';
import {barInsets} from '../lib/bar.js';
import {regionAt, SIZES} from '../lib/layout.js';
import {readingOrder} from '../lib/windows.js';
import {Card, CardDot, CARD_W, CARD_H} from './card.js';
import {MapLines} from './maplines.js';
import {Dot} from './dot.js';
import {Tile} from './tile.js';
import {Compass} from './compass.js';
import {MemoryPlace} from './memory.js';
import {ZoomLabel,syncTextDensity} from './zoom-label.js';
import {TopBar} from './topbar.js';
import {layoutLens, fullCard} from '../lib/lens.js';
import {itemCards} from '../lib/cardtools.js';
import {placesOff} from '../lib/settings.js';
import {isAppPlace,magneticTarget,magneticZone} from '../lib/magnetic.js';
import {dropBefore} from '../lib/appplaces.js';
import {drawMark} from '../takeover/items.js';
import {MOTION,move,enabled as animationsOn} from '../motion.js';
import {flightDuration,smooth,SWITCH_MS,switchStyle} from '../lib/motion.js';
import {guard} from '../lib/guard.js';
import {_, fmt} from '../lib/i18n.js';

export const FLIGHT_MS = MOTION.flight;
const STEP_MS = MOTION.step;
const RELAYOUT_MS = MOTION.reflow;
const CLICK_SLOP = 6;               // px a press may move and still be a click
const DOUBLE_MS = 400;
const K_MAX = 4;
// Far tiles are still pictures once the world holds more than LIVE_ALL windows: live from LIVE_PX wide on screen,
// still below STILL_PX (the gap keeps a tile from flickering between the two at one zoom).
const LIVE_ALL = 8, LIVE_PX = 260, STILL_PX = 200, STILLS_PER_FRAME = 3;

const OVERVIEW_TYPES = new Set([
    Meta.WindowType.NORMAL, Meta.WindowType.DIALOG, Meta.WindowType.MODAL_DIALOG, Meta.WindowType.UTILITY,
]);

export function isWorldWindow(w) {
    return !w.skip_taskbar && OVERVIEW_TYPES.has(w.get_window_type()) && !w.is_attached_dialog() &&
        !w.is_override_redirect();
}

export const winId = w => `w${w.get_stable_sequence()}`;
export const appIdOf = w => Shell.WindowTracker.get_default().get_window_app(w)?.get_id() ?? w.get_wm_class() ?? '';

export const World = GObject.registerClass({
    Signals: {
        'opened': {},
        'closed': {},
        'camera-changed': {},
        'regrouped': {},
    },
}, class StageWorld extends St.Widget {
    _init(opts = {}) {
        super._init({style_class: 'stage-world', reactive: true, visible: false, clip_to_allocation: true});
        this._opts = opts;
        this._ground = new St.Widget({style_class: 'stage-ground', x_expand: true, y_expand: true});
        this.add_child(this._ground);
        // the Stage's stars, drifting with the camera as on Mantiq's Stage (still with reduced motion)
        this._stars = new Stars(() => (animationsOn() && this.layout
            ? (h => ({...this.cam, homeK: h.k, homeX: h.x, homeY: h.y}))(this.homeCamera()) : null));
        this._ground.add_child(this._stars);
        this._graphLayer=new Clutter.Actor();this.add_child(this._graphLayer);
        this.connect('camera-changed', guard('world/world', () => this._stars.cameraMoved()));
        this._layer = new Clutter.Actor({name: 'stage-world-layer'});
        this._layer.set_pivot_point(0, 0);
        this.add_child(this._layer);
        this._regionLayer = new Clutter.Actor();
        this._tileLayer = new Clutter.Actor();
        this._magneticHint=new St.Widget({style_class:'stage-magnetic-preview',visible:false,reactive:false});
        this._tileLayer.add_child(this._magneticHint);
        this._layer.add_child(this._regionLayer);
        this._layer.add_child(this._tileLayer);
        this._homeMark = new St.BoxLayout({...VERTICAL, style_class: 'stage-home-mark', width: 1300});
        const mark = new St.DrawingArea({width: 240, height: 240, x_align: Clutter.ActorAlign.CENTER});
        mark.connect('repaint', guard('world/world', drawMark));
        this._homeMark.add_child(mark);
        this._homePrompt = new ZoomLabel({text: _('Say or type anything.'), style_class: 'stage-home-prompt'});
        this._homeMark.add_child(this._homePrompt);
        this._layer.add_child(this._homeMark);
        this._compass = new Compass(id => this.flyToRegion(id));
        this.add_child(this._compass);
        this._nav = new St.BoxLayout({style_class:'stage-world-nav'});
        //
        const crumb=new St.Button({style_class:'stage-world-crumb',can_focus:true,reactive:true,accessible_name:_('Stage: return Home')});
        crumb.stageOwnInput=true;crumb.connect('clicked',guard('world/world', ()=>this.flyHome()));
        const trail=new St.BoxLayout({style_class:'stage-world-trail',y_align:Clutter.ActorAlign.CENTER});
        trail.add_child(new St.Label({text:'Stage',style_class:'stage-world-brand'}));
        trail.add_child(new St.Label({text:'›',style_class:'stage-world-brand'}));
        // Translators: where the view is, after "Stage ›" at the top left: Stage's home view
        this._crumbLabel=new St.Label({text:_('Home'),style_class:'stage-world-current'});trail.add_child(this._crumbLabel);crumb.set_child(trail);
        this._nav.add_child(crumb);this.add_child(this._nav);
        // Translators: a chip at the top: the whole world (every place) at once
        this._worldButton=new St.Button({label:_('World'),style_class:'stage-compass-chip',can_focus:true,reactive:true});
        this._worldButton.stageOwnInput=true;this._worldButton.connect('clicked',guard('world/world', ()=>this.flyToRegion(this.primaryStage?'projects':'apps')));
        // the Stage's top row (v4): the three numbers, New conversation · History · Settings, NOW / NEXT, World and Mantiq
        const stage=()=>this._opts.stageClient?.()??null;
        this._top=new TopBar({summary:()=>stage()?.summary??null,online:()=>!!stage()?.online,fly:id=>this.flyToRegion(id),
            post:(path,body)=>stage()?stage().post(path,body):Promise.reject(new Error('no Stage')),
            say:text=>stage()?.post('/say',{text,via:'button'}).catch(e=>console.warn(`stage-world: /say: ${e.message}`)),
            readMind:()=>stage()?stage().getJson('/api/mind'):Promise.reject(new Error('no Stage')),
            readJson:path=>stage()?stage().getJson(path):Promise.reject(new Error('no Stage')),
            readHistory:day=>stage()?stage().getHistory(day):Promise.reject(new Error('no Stage')),
            openSettings:section=>this._opts.onSettings?.(section),ask:text=>this._opts.onAsk?.(text),settings:this._opts.settings??null,flyToCard:id=>this.flyToCard(id),
            mantiqState:()=>this._opts.mantiqState?.()??null,mantiqVersion:()=>this._opts.mantiqVersion?.()??null,onLicence:()=>this._opts.onLicence?.(),
            stageUpdate:()=>this._opts.stageUpdate?.()??null, onStageDownload:()=>this._opts.onStageDownload?.(),
            mantiqInstall:()=>this._opts.mantiqInstall?.()??null, mantiqReinstall:()=>!!this._opts.mantiqReinstall?.(),
            mantiqUpdate:()=>this._opts.mantiqUpdate?.()??null, onMantiqUpdate:()=>this._opts.onMantiqUpdate?.(),
            freshDone:()=>{if(this.answer)this.showAnswer(null);}});
        this._top.chips.insert_child_at_index(this._worldButton,0);
        this.add_child(this._top);
        this._top.settingsPanel?.connect('notify::visible', guard('world/world', () => this.syncMantiqLine()));
        // what Mantiq is doing, at the top of the screen over the world (not part of the zoomed canvas)
        this._mantiq = new St.Label({style_class: 'stage-world-mantiq', visible: false, reactive: false});
        this.add_child(this._mantiq);
        // without Mantiq: Get Mantiq, beside the line, with Mantiq's own mark; opens its page in the browser
        this._getButton = new St.Button({style_class: 'stage-world-getmantiq', visible: false, reactive: true, can_focus: true,
            accessible_name: _('Get Mantiq')});
        const getRow = new St.BoxLayout({style_class: 'stage-world-getmantiq-row'});
        getRow.add_child(new St.Icon({style_class: 'stage-world-getmantiq-icon', icon_size: 18,
            gicon: new Gio.FileIcon({file: Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_child('icons/mantiq.svg')})}));
        this._getLabel = new St.Label({text: _('Get Mantiq'), y_align: Clutter.ActorAlign.CENTER});
        getRow.add_child(this._getLabel);
        this._getButton.set_child(getRow);
        this._getButton.stageOwnInput = true;   // a real click reaches it (the world takes the others)
        this._getButton.connect('clicked', guard('world/world', () => {
            // Mantiq is here without its key: the key goes in Settings › Licence, in this window
            if (this._getAction === 'licence') {this._top.showSettings('m:licence'); return;}
            // no Mantiq here: a key entered in Settings › Mantiq installs it
            if (this._getAction === 'install') {this._top.showSettings('install'); return;}
            const uri = this._getLink;
            if (!uri) return;
            try {(this._opts.openUri ?? (u => Gio.AppInfo.launch_default_for_uri(u, null)))(uri);}
            catch (e) {console.warn(`stage-world: get mantiq: ${e.message}`);}
        }));
        this.add_child(this._getButton);
        // Mantiq's answer (13 Dec, the user: "the response is like hidden, I hear the voice after some time; it should be
        // like Mantiq web"): a fixed panel over the world, at reading size whatever the zoom and wherever the camera
        // flies, laid out as the Stage's page: the question, the answer, its details, what Mantiq checked, then
        // Keep on stage, Read all and Dismiss.
        this._answer = new St.BoxLayout({style_class: 'stage-answer', ...VERTICAL, visible: false, reactive: true});
        this._answer.stageOwnInput = true;
        // (centred as a box too: a one-line label is as wide as its words, so the text alignment alone leaves it left)
        const words = cls => {
            const l = new St.Label({style_class: cls, x_expand: true, x_align: cls === 'stage-answer-full' ? Clutter.ActorAlign.FILL : Clutter.ActorAlign.CENTER});
            l.clutter_text.line_wrap = true;
            l.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
            l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            return l;
        };
        this._answerWords = words;
        this._answerAsked = words('stage-answer-asked');
        this._answerSay = words('stage-answer-say');
        this._answerDetails = new St.BoxLayout({style_class: 'stage-answer-details', ...VERTICAL});
        this._answerFull = words('stage-answer-full');
        const fullBox = new St.BoxLayout({...VERTICAL});
        fullBox.add_child(this._answerFull);
        this._answerFullScroll = new St.ScrollView({style_class: 'stage-answer-full-scroll', visible: false,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC, overlay_scrollbars: true});
        this._answerFullScroll.set_child(fullBox);
        this._answerChecked = new St.Label({style_class: 'stage-answer-checked', x_align: Clutter.ActorAlign.CENTER});
        this._answerActions = new St.BoxLayout({style_class: 'stage-answer-actions', x_align: Clutter.ActorAlign.CENTER});
        for (const a of [this._answerAsked, this._answerSay, this._answerDetails, this._answerFullScroll, this._answerChecked, this._answerActions])
            this._answer.add_child(a);
        this.add_child(this._answer);

        this.cam = {x: 0, y: 0, k: 1};
        this.vp = {x: 0, y: 0, w: 1, h: 1};
        this._wins = new Set();     // MetaWindow: every window in the world
        this.tiles = new Map();     // MetaWindow -> Tile
        this.dots = new Map();      // MetaWindow -> Dot
        this.cards = new Map();     // Stage card id -> Card (opts.stage and opts.stageCards give them)
        this.cardDots = new Map();  // Stage card id -> CardDot (an old card)
        this._grown = new Set();    // dots tapped to grow back, until the world closes
        this._expandedHubs = new Set();
        this._expandedSizes = new Map();
        this._place = 'home';
        this.groups = [];
        this.regions = new Map();   // id -> St.Widget
        this.layout = null;
        this.isOpen = false;
        this._state = 'closed';     // closed | opening | open | closing
        this._anim = null;
        this._press = null;
        this._selected = null;
        this._grab = null;
        this._pinch = null;
        St.Settings.get().connectObject('notify::enable-animations',guard('world/world', ()=>{
            if(animationsOn())return;
            const a=this._anim;this._anim=null;
            if(a) {a.timeline.stop();a.timeline.run_dispose?.();this.setCamera(a.path(1));a.resolve(true);}
            if(this.isOpen)this.relayout(0);
        }),this);

        this.connect('scroll-event', guard('world/world', (a, e) => this._onScroll(e)));
        this.connect('button-press-event', guard('world/world', (a, e) => this._onPress(e)));
        this.connect('motion-event', guard('world/world', (a, e) => this._onMotion(e)));
        this.connect('button-release-event', guard('world/world', (a, e) => this._onRelease(e)));
        this.connect('event', guard('world/world', (a, e) => this._onEvent(e)));
        this.connect('key-press-event', guard('world/world', (a, e) => this._onKey(e)));
        this.connect('destroy', guard('world/world', () => this._teardown()));
    }

    // ---------- geometry ----------

    _monitor() {
        return this._opts.monitor?.()??Main.layoutManager.primaryMonitor;
    }
    get primaryStage(){return this._opts.primaryStage?.()??true;}

    _syncGeometry() {
        const m = this._monitor();
        this.set_position(m.x, m.y);
        this.set_size(m.width, m.height);
        this._ground.set_size(m.width, m.height);
        this._stars.fit(m.width, m.height);
        if (this._answer?.visible) this._placeAnswer();
        // the free area: the monitor less the bar (top or bottom), with a margin
        const box = Main.layoutManager.panelBox;
        const bar = box?.visible && box.height > 0 ? {x: box.x, y: box.y, w: box.width, h: box.height} : null;
        const {top, bottom} = this.primaryStage?(this._opts.barInsets?.()??barInsets(m, bar)):{top:0,bottom:48};
        const pad = 24;
        // Reserved compass bands and Mantiq's status line are outside the reading area.
        const side = this._opts.sideInsets?.() ?? {};
        // the primary keeps the Stage's two top rows (12 and 62 px) and the compass band under them, as v4
        const band=this.primaryStage?136:48;
        this.vp = {x: pad + (side.left || 0), y: top + pad + band,
            w: m.width - 2 * pad - (side.left || 0) - (side.right || 0),
            h: Math.max(100, m.height - top - bottom - 2 * pad - band - (this.primaryStage?56:32))};
        this._compass.set_size(m.width, m.height);
        this._nav.set_position(6,top+6);   // 6 px from the top and the side, as every part
        // a second display has no Stage trail and no World chip: its Applications tile is at the bottom (11 Dec)
        this._worldButton.label=_('World');this._worldButton.visible=this.primaryStage;this._nav.visible=this.primaryStage;
        this._top.set_size(m.width,m.height);
        this._top.place(m.width,m.height,top,this.primaryStage,m.index===Main.layoutManager.primaryIndex,side);

        for(const a of this._crumbLabel.get_parent().get_children().slice(0,2))a.visible=this.primaryStage;
        // Mantiq hidden (no licence, or not here): a Stage place becomes Running apps; when Mantiq comes back, the place
        // the user was on comes back too, unless he has gone somewhere else meanwhile
        if(!this.primaryStage&&!['apps','running-apps','free'].includes(this._place)){this._placeBeforeHidden=this._place;this._place='running-apps';}
        else if(this.primaryStage&&this._placeBeforeHidden){
            if(this._place==='running-apps')this._place=this._placeBeforeHidden;
            this._placeBeforeHidden=null;
        }
    }

    homeCamera() {
        const b = this.layout ? Cam.inflate(this.primaryStage?(this.layout.home??this.layout.bounds):
            (this.layout.runningApps??this.layout.tiles['apps:place']??this.layout.bounds),40) : {x: 0, y: 0, w: 1600, h: 900};
        return Cam.frameBox(b, this.vp, 1, 1.0);
    }

    // How far in the user may zoom at a screen point. Cards redraw their words sharp at any size (ZoomLabel); the
    // Applications page is drawn once at its real size, so past 1:1 it would only stretch like a picture (11 Dec,
    // the user: "when I zoom in the text looks bad, it works like an image"): it stops at 1:1.
    kMax(sx, sy, cam = this.cam) {
        const t = this.layout?.tiles['apps:place'];
        if (t && sx !== undefined) {
            const p = Cam.toWorld(cam, this.vp, sx, sy);
            if (p.x >= t.x && p.x <= t.x + t.w && p.y >= t.y && p.y <= t.y + t.h) return Math.max(1, Math.min(K_MAX, cam.k));
        }
        return K_MAX;
    }

    kMin() {
        return this.layout ? Cam.frameBox(Cam.inflate(this.layout.bounds, 60), this.vp, 0.8, 1).k * 0.6 : 0.01;
    }

    setCamera(cam) {
        this.cam = {x: cam.x, y: cam.y, k: Cam.clamp(cam.k, 0.01, 50)};
        const t = Cam.layerTransform(this.cam, this.vp);
        this._layer.set_scale(t.scale, t.scale);
        // whole pixels: a free area of odd width
        // put everything half a pixel off the screen's grid, every glyph and icon resampled
        this._layer.set_translation(Math.round(t.tx), Math.round(t.ty), 0);
        for(const lines of this._graphLines?.values()??[])lines.setCamera(this.cam,this.vp,this.width,this.height);
        this._queueDetail();
        const onApps = this.atApps();
        for (const r of this.regions.values()) {
            // one size on screen at any zoom (v4: 15 px), centred over its place
            const s = 1 / this.cam.k;
            r._head.set_scale(s, s);
            const [, hw] = r._head.get_preferred_width(-1), [, hh] = r._head.get_preferred_height(-1);
            r._head.x = Math.round((r.width - hw * s) / 2);
            // its bottom 14 px on screen above the region's first card, as v4's labels sit
            r._head.y = Math.round((r._contentTop ?? SIZES.regionPad) - (hh + 14) * s);
            r._head.visible = !isAppPlace(r.regionId) && r.regionId !== 'orbit' && !(r.regionId === 'apps' && (onApps||!this.primaryStage)) &&
                (this.cam.k >= 0.12 || !['needs', 'motion'].includes(r.regionId));
        }
        // a second display has no compass chips: its tile opens Applications, its strip holds its running apps
        this._compass.update(this.layout, this.cam, this.vp, this.groups, !!this._expandedCard||!this.primaryStage);
        this._queueTextDensity();
        // Mantiq's line at the top stays off the Applications place (its search sits there)
        if (onApps !== !!this._onApps) {
            this._onApps = onApps;
            // ("Get Mantiq" without a licence stays: the world is only apps then, the line sits above the search)
            move(this._mantiq,{opacity:onApps&&!this._getMantiq?0:255},MOTION.content);
            move(this._getButton,{opacity:onApps&&!this._getMantiq?0:255},MOTION.content);
        }
        const crumb=this._place==='home'?_('Home'):this._place==='all'||this._place==='free'?_('World'):
            this._place==='apps'?_('Applications'):this._place==='running-apps'?_('Running apps'):this.groups.find(g=>g.id===this._place)?.title??'Stage';
        if(this._crumbLabel.text!==crumb)this._crumbLabel.text=crumb;
        this.emit('camera-changed');
    }

    // ---------- text drawn at its size on screen (world/zoom-label.js) ----------

    // While the camera moves, text keeps its last density; once it rests (a flight ends, or a pinch or drag
    // pauses), every label is laid out again at its real scale.
    _queueTextDensity() {
        if (this._anim) return;
        if (this._textId) GLib.source_remove(this._textId);
        this._textId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 90, guard('world/world', () => {
            this._textId = 0;
            this.syncTextDensity();
            return GLib.SOURCE_REMOVE;
        }));
    }

    syncTextDensity() {
        if (this._textId) GLib.source_remove(this._textId);
        this._textId = 0;
        const changed = syncTextDensity(this._layer, this.get_resource_scale?.() || 1);
        // Pango rounds line heights to whole pixels at the new size, so an opened card's text can grow or shrink
        // by a pixel a line: measure it again so long content never runs past its frame.
        const id = this._expandedCard, card = id && this.cards.get(id), before = id && this._expandedSizes.get(id);
        // (measuring sets its size at once: never while it is still growing or moving, or it would snap)
        if (changed && card && before && ['x', 'y', 'width', 'height'].some(k => card.get_transition(k))) {
            this._textId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, guard('world/world', () => {this._textId = 0; this._remeasure(); return GLib.SOURCE_REMOVE;}));
            return changed;
        }
        return this._remeasure(changed);
    }

    _remeasure(changed = 1) {
        const id = this._expandedCard, card = id && this.cards.get(id), before = id && this._expandedSizes.get(id);
        if (card && before && ['x', 'y', 'width', 'height'].some(k => card.get_transition(k))) {
            this._textId ||= GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, guard('world/world', () => {this._textId = 0; this._remeasure(); return GLib.SOURCE_REMOVE;}));
            return changed;
        }
        if (changed && card && before) {
            const now = card.measureExpanded();
            if (Math.abs(now.h - before.h) > 1) {
                this._expandedSizes.set(id, now);
                this.relayout(RELAYOUT_MS, {reframe: false});
            } else if (card.geom) {
                card.setGeometry(card.geom, 0);
            }
        }
        return changed;
    }

    // ---------- detail: live tiles near, still pictures far ----------

    _queueDetail() {
        if (this._detailId || !this.isOpen) return;
        this._detailId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._detailId = 0;
            this.updateDetail();
            return GLib.SOURCE_REMOVE;
        });
    }

    updateDetail() {
        if (!this.isOpen) return;
        const many = this.lod !== false && this.tiles.size > LIVE_ALL;
        const vis = Cam.visibleBox(this.cam, this.vp);
        // taking a picture costs a little: a few per frame, so a zoom out never stalls on thirty at once
        let shots = 0, more = false;
        for (const t of this.tiles.values()) {
            if (!t.geom) continue;
            if (!many) {
                t.setLive(true);
                continue;
            }
            if (!Cam.intersects(t.geom, vis)) continue;   // off screen: not drawn either way
            const px = t.geom.preview.w * this.cam.k;
            if (px >= LIVE_PX) {
                t.setLive(true);
            } else if (px < STILL_PX && t.live && t.canSnapshot) {
                if (shots < STILLS_PER_FRAME) {
                    t.setLive(false);
                    shots++;
                } else {
                    more = true;
                }
            }
        }
        if (more) this._queueDetail();
    }

    // ---------- animation ----------

    _stopAnim() {
        if (!this._anim) return;
        const a = this._anim;
        this._anim = null;
        a.timeline.stop();
        a.resolve(false);
        a.timeline.run_dispose?.();
    }

    // Moves the camera along path(t) over ms, eased; resolves when done (or false when cut short).
    animate(path, ms, ease = smooth) {
        this._stopAnim();
        // A new lens gesture owns the motion. Finish an earlier reflow before
        // travelling so previews cannot slide independently under the camera.
        // (cards growing, a hub fanning out or a dot becoming its card ease together with the lens: _withLens)
        if(this.layout&&Date.now()<(this._reflowUntil??0)&&Date.now()>=(this._withLensUntil??0))this.relayout(0,{reframe:false});
        if (!animationsOn() || ms <= 1) {
            this.setCamera(path(1));
            this.syncTextDensity();
            return Promise.resolve(true);
        }
        // GNOME's slow-motion setting (Looking Glass, recordings) slows the lens too, as it slows every eased actor
        ms *= St.Settings.get().slow_down_factor || 1;
        return new Promise(resolve => {
            const timeline = new Clutter.Timeline({actor: this, duration: ms});
            const a = {timeline, resolve, path};
            timeline.connect('new-frame', guard('world/world', () => {
                const t = Math.min(1, timeline.get_elapsed_time() / ms);
                this.setCamera(path(ease(t)));
            }));
            timeline.connect('completed', guard('world/world', () => {
                if (this._anim !== a) return;
                this._anim = null;
                this.setCamera(path(1));
                this.syncTextDensity();
                resolve(true);
                this._flushRelayout();
            }));
            this._anim = a;
            timeline.start();
        });
    }

    // A layout change that eases while the lens flies to it (the user, 11 Dec: "some just jump: I click a dot, it
    // opens the card in a snap"): the cards move to their places as the camera travels.
    _withLens(fn) {
        const ms = Math.round(MOTION.flight * 0.72);   // about as long as the lens's own flight, so both land together
        this._withLensUntil = Date.now() + ms + 60;
        this.relayout(ms, {reframe: false});
        return fn?.();
    }

    // The app places left to right: the strip (region ids)
    stripOrder() {
        return Object.entries(this.layout?.regions ?? {}).filter(([id]) => isAppPlace(id))
            .sort((a, b) => a[1].x - b[1].x).map(([id]) => id);
    }

    placeOf(w) {
        return w ? this.layout?.tiles[winId(w)]?.region ?? null : null;
    }

    // Switching apps: to the next or previous app the lens slides at its zoom
    // (about 0.3 s, no rise); to a far one it rises only enough to see both, then lands (about 0.55 s).
    // Settings › Look › App switch: fly (the camera eases out to show both apps, travels, eases into the next),
    // slide (a sideways glide) or instant (no world at all: focusWindow hands the window over at once)
    get switchStyle() {return switchStyle(this._opts.settings?.get_string('app-switch'));}

    // The travel starts once the world's first frame is on screen: building it (every window's preview, the cards,
    // Applications) can hold that frame long enough to eat a short slide, which then looked like a snap (16 Dec)
    _firstFrame() {
        return new Promise(resolve => {
            let id = 0, done = false;
            const end = () => {if (done) return; done = true; if (id) global.stage.disconnect(id); resolve();};
            try {id = global.stage.connect('after-paint', guard('world/world', end));} catch {id = 0;}
            global.stage.queue_redraw();
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, guard('world/world', () => {end(); return GLib.SOURCE_REMOVE;}));
        });
    }

    async _switchTo(onto, from, to) {
        await this._firstFrame();
        if (this._state !== 'closing') return false;
        if (this.switchStyle === 'slide') return this.animate(Cam.slidePath(this.cam, onto), SWITCH_MS.slide);
        const pa = this.tiles.get(from)?.previewBox(), pb = this.tiles.get(to)?.previewBox();
        const mid = pa && pb ? Cam.frameBox(Cam.inflate(Cam.union(pa, pb), 80), this.vp, 1, 1).k : Math.min(this.cam.k, onto.k) * 0.6;
        return this.animate(Cam.hopPath(this.cam, onto, mid), SWITCH_MS.fly);
    }

    flyTo(target, ms = FLIGHT_MS) {
        return this.animate(Cam.flightPath(this.cam, target, this.vp),flightDuration(this.cam,target,this.vp,ms));
    }

    zoomBy(factor, sx, sy, ms = STEP_MS) {
        this._resumeCanvas();
        this._place = 'free';
        if (this._visit) this._visit.zooms++;
        const base = this._anim?.target ?? this.cam;
        if (sx === undefined) ({cx: sx, cy: sy} = Cam.centre(this.vp));
        const k1 = Cam.clamp(base.k * factor, this.kMin(), this.kMax(sx, sy, base));
        const path = Cam.anchoredPath(this.cam, k1, this.vp, sx, sy);
        const p = this.animate(path, ms, Cam.easeOutCubic);
        if (this._anim) this._anim.target = path(1);
        return p;
    }

    // The default home: Running apps while apps are open (unless Settings says Stage home), else
    // Stage home. The world comes back here when it opens without a destination: after an app's last window
    // closes, a launch that never showed, the full-screen corner.
    defaultPlace() {
        return this._opts.homePlace?.() === 'running-apps' && this.layout?.runningApps ? 'running-apps' : 'home';
    }

    flyDefault(ms = FLIGHT_MS) {
        return this.defaultPlace() === 'running-apps' ? this.flyToRegion('running-apps', ms) : this.flyHome(ms);
    }

    flyHome(ms = FLIGHT_MS) {
        this._resumeCanvas();
        this.collapseCard(false);
        this._place = this.primaryStage?'home':'running-apps';
        return this.flyTo(this.homeCamera(), ms);
    }

    flyAll(ms = FLIGHT_MS) {
        this._resumeCanvas();
        this.collapseCard(false);
        this._place = 'all';
        return this.flyTo(Cam.frameBox(Cam.inflate(this.layout.bounds, 60), this.vp, 0.9, 1), ms);
    }

    // the camera exactly on the Applications place (it is the size of the free screen: 1:1)
    appsCamera() {
        const t = this.layout?.tiles['apps:place'];
        if (!t) return null;
        // Applications is a page at its real size: exactly 1:1 when it nearly is, never larger
        const c = Cam.frameBox(t, this.vp, 1, 1);
        if (c.k > 0.97) c.k = 1;
        return c;
    }

    flyToApps(ms = FLIGHT_MS) {
        this._resumeCanvas();
        this.collapseCard(false);
        this._place = 'apps';
        const c = this.appsCamera();
        return c ? this.flyTo(c, ms) : Promise.resolve(false);
    }

    // the camera is on the Applications place (it fills most of the screen)
    atApps() {
        const t = this.layout?.tiles['apps:place'];
        if (!t || !this.isOpen) return false;
        const vis = Cam.visibleBox(this.cam, this.vp);
        const x0 = Math.max(vis.x, t.x), y0 = Math.max(vis.y, t.y);
        const x1 = Math.min(vis.x + vis.w, t.x + t.w), y1 = Math.min(vis.y + vis.h, t.y + t.h);
        const shared = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
        return shared > 0.6 * vis.w * vis.h;
    }

    flyToRegion(id, ms = FLIGHT_MS) {
        if(!this.primaryStage&&!['apps','running-apps'].includes(id)&&!isAppPlace(id))return this._opts.openPrimary?.(id)??Promise.resolve(false);
        if(id==='apps')return this.flyToApps(ms);
        this._resumeCanvas();
        this.collapseCard(false);
        this._place = id;
        if (id === 'memory') this._memoryActor?.load();
        const b = id === 'running-apps' ? this.layout?.runningApps :
            id === 'memory' ? this.layout?.tiles['memory:place'] : this.layout?.regions[id];
        if (!b) return Promise.resolve(false);
        return this.flyTo(Cam.frameBox(Cam.inflate(b, 40), this.vp, 0.95, 1), ms);
    }

    // The camera at which a tile's picture lies exactly on its real window.
    cameraOntoWindow(tile) {
        const r = tile.previewBox();
        const f = tile.metaWindow.get_frame_rect();
        const m = this._monitor();
        if (!r || f.width < 1) return null;
        return Cam.cameraOnto(r, {x: f.x - m.x, y: f.y - m.y, w: f.width, h: f.height}, this.vp);
    }

    // ---------- tiles, dots and regions ----------

    _windows() {
        return global.get_window_actors()
            .map(a => a.meta_window)
            .filter(w => w && isWorldWindow(w));
    }

    // A window joins the world; whether it shows as a tile or a dot is decided by relayout().
    _addWindow(w) {
        if (this._wins.has(w)) return;
        this._wins.add(w);
        w.get_compositor_private()?.connectObject('destroy', guard('world/world', () => this._removeWindow(w)), this);
        w.connectObject(
            'notify::demands-attention', guard('world/world', () => this._queueRelayout()),
            'notify::urgent', guard('world/world', () => this._queueRelayout()),
            // Native clients acknowledge moves/resizes asynchronously, including while
            // Stage is already open. Keep the shared preview geometry current without
            // requiring another visit to the canvas to rebuild it.
            'position-changed', guard('world/world', () => {if(!this._press?.moved)this._queueRelayout();}),
            'size-changed', guard('world/world', () => {if(!this._press?.moved)this._queueRelayout();}),
            this);
    }

    _removeWindow(w) {
        if (!this._wins.delete(w)) return;
        w.get_compositor_private()?.disconnectObject(this);
        w.disconnectObject(this);
        this._dropTile(w);
        this._dropDot(w);
        if (this.isOpen) this._queueRelayout();
    }

    _ensureTile(w) {
        let t = this.tiles.get(w);
        if (!t) {
            t = new Tile(w, SIZES);
            this.tiles.set(w, t);
            this._tileLayer.add_child(t);
        }
        return t;
    }

    _dropTile(w) {
        const t = this.tiles.get(w);
        if (!t) return;
        this.tiles.delete(w);
        if (this._selected === t) this._selected = null;
        t.destroy();
    }

    _ensureDot(w) {
        let d = this.dots.get(w);
        if (!d) {
            d = new Dot(w);
            this.dots.set(w, d);
            this._tileLayer.add_child(d);
        }
        return d;
    }

    _dropDot(w) {
        const d = this.dots.get(w);
        if (!d) return;
        this.dots.delete(w);
        d.destroy();
    }

    // The places. Without a places keeper (tests of the bare world): one region, oldest window first.
    groupRegions(windows) {
        if (this._opts.places) return this._opts.places.groupRegions(windows);
        const sorted = [...windows].sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence());
        return [{id: 'windows', title: _('Windows'), windows: sorted, dots: []}];
    }

    // The Stage's cards that need the user (read only), from opts.stageCards: [{id, title, lines, eye, age, ...}]
    _stageCards() {
        if(!this.primaryStage)return [];
        try {
            return this._opts.stageCards?.() ?? [];
        } catch {
            return [];
        }
    }

    // The Stage as places (lib/stagecards.js stagePlaces), or null when the Stage is not read
    _stagePlaces() {
        if(!this.primaryStage)return null;
        try {
            return this._opts.stage?.({grown: this._grown, expanded: this._expandedHubs, world: this._worldData}) ?? null;
        } catch (e) {
            console.warn(`stage-world: the Stage's places: ${e.message}`);
            return null;
        }
    }

    relayout(ms = 0,{reframe=true}={}) {
        this._layoutDirty=false;
        this._reflowUntil=Date.now()+(animationsOn()?ms:0);
        const local=[...this._wins].filter(w=>w.get_monitor()===this._monitor().index);
        // Remove migrated previews immediately, including those belonging to a collapsed app place.
        for(const w of this.tiles.keys())if(!local.includes(w))this._dropTile(w);
        for(const w of this.dots.keys())if(!local.includes(w))this._dropDot(w);
        const groups = this.groupRegions(local);
        // Mantiq's Stage in the world, by the Stage's own places: critical notifications and the Stage's decisions
        // and cards lead Needs you; its In motion joins the windows'; Today, Found for you, the Map, Projects and the
        // pinned headings are places of their own (they appear when they have something)
        const crit = this._stageCards();
        const P = this._stagePlaces();
        this._cardsKey = JSON.stringify([crit, P, this._opts.settings?.get_string('system-monitor'), this._updateCard()]);
        const place = (id, title, amber = false) => {
            let g = groups.find(x => x.id === id);
            if (!g) {
                g = {id, title, kind: id, amber, windows: [], dots: []};
                if (id === 'needs') groups.unshift(g);
                else groups.push(g);
            }
            return g;
        };
        const appAttention = groups.filter(g=>this.primaryStage&&g.application&&g.amber).map(g=>({id:`attention:${g.id}`,kind:'app-place',
            // Translators: a card in Needs you: an app's window asks for attention; {app} is the app's name
            appPlace:g.id,title:fmt(_('{app} needs you'),{app:g.title}),eye:_('Application'),amber:true,
            lines:[_('Open its place to see the window asking for you.')],actions:[],steps:[],size:{w:560,h:230}}));
        const needsCards = [...crit, ...appAttention, ...(P?.needs ?? [])];
        // Translators: a place in the world: what waits for the user (Mantiq's questions, windows asking for attention)
        if (needsCards.length) place('needs', _('Needs you'), true).cards = needsCards;
        // Settings › Places: what the user switched off is left out (Needs you, Running apps and Applications never are)
        const off = placesOff(this._opts.settings?.get_strv('places-off'));
        if (P) {
            const add = (id, title, cards, dots = []) => {
                if (off.has(id)) return;
                if (!cards.length && !dots.length) return;
                const g = place(id, title);
                g.cards = [...(g.cards ?? []), ...cards];
                g.cardDots = dots;
            };
            // Translators: places in the world: what Mantiq is working on, today's reminders, what it found for the
            // user, the library of documents and the user's projects
            add('motion', _('In motion'), P.motion, P.dots.motion);
            add('today', _('Today'), P.today, P.dots.today);
            add('found', _('Found for you'), P.found, P.dots.found);
            add('library', _('Library'), P.library ?? []);
            add('projects', _('Projects'), P.projects);
            // what has waited more than a day: amber dots under Needs you's cards, so everything its count says is
            // under its heading; a tap grows a dot to its card
            if (P.orbit?.length) {
                const n = place('needs', _('Needs you'), true);
                n.cardDots = [...(n.cardDots ?? []), ...P.orbit];
            }
            this._lensPlaces = P;
        }
        // the system monitor as a card (Settings › Bar and apps › System monitor: A card in the world), in a place of
        // its own: This laptop
        if (this.primaryStage && placeOf(this._opts.settings?.get_string('system-monitor')) === 'card')
            // Translators: a place in the world for this computer (its system monitor card); the card's title
            place('laptop', _('This laptop')).cards = [{id: 'sysmon', kind: 'sysmon', title: _('System'), eye: '',
                // Translators: the system monitor card's state, small at its top right: its numbers are live
                status: 'live', state: 'reference', stateLabel: _('live'), lines: [], actions: [], steps: [], size: {w: 560, h: 300}}];
        // a newer Stage OS (18 Dec, the user: "a card on Stage OS that a new update is available"): a quiet card in
        // This laptop, with Download and Not now; Not now hides it until a newer one comes
        const upd = this._updateCard();
        if (upd) {
            const g = place('laptop', _('This laptop'));
            g.cards = [...(g.cards ?? []), upd];
        }
        // Always offer the Memory place; when its service is offline it says so explicitly.
        if((!this.primaryStage||off.has('memory'))&&this._memoryActor){this._memoryActor.destroy();this._memoryActor=null;}
        if (this.primaryStage&&this._opts.readJson&&!off.has('memory')) {
            if (!this._memoryActor) {
                this._memoryActor = new MemoryPlace({read: path => this._opts.readJson(path),
                    open: opts => this._opts.onMemoryView?.(opts), changed: () => this._queueRelayout()});
                this._tileLayer.add_child(this._memoryActor);
                this._memoryActor.load();
            }
            // Translators: a place in the world: what Mantiq remembers
            place('memory', _('Memory')).memory = this._memoryActor.size();
        }
        // Applications: its own place, the size of the free screen (opts.appsPlace)
        let apps = null;
        try {
            apps = this._opts.appsPlace?.(this.vp) ?? null;
        } catch (e) {
            console.warn(`stage-world: the Applications place: ${e.message}`);
        }
        if (apps) groups.push({id: 'apps', title: _('Applications'), kind: 'apps', windows: [], dots: [], apps});
        const cards = groups.flatMap(g => g.cards ?? []);
        if (this._expandedCard && this._productDetails?.has(this._expandedCard)) {
            const i = cards.findIndex(c => c.id === this._expandedCard);
            if (i >= 0) cards[i] = this._productDetails.get(this._expandedCard);
        }
        const cardDots = groups.flatMap(g => g.cardDots ?? []);
        const size = w => {
            const r = w.get_frame_rect();
            return {w: r.width, h: r.height};
        };
        const input = groups.map(g => ({
            id: g.id, title: g.title,
            set:g.magneticGroup?{area:g.magneticGroup.area,frames:g.windows.map(w=>{
                const r=w.get_frame_rect();return {x:r.x,y:r.y,w:r.width,h:r.height};
            })}:undefined,
            tiles: [...(g.cards ?? []).map(c => ({id: `card:${c.id}`,
                ...(this._expandedSizes.get(c.id) ?? c.size ?? {w: CARD_W, h: CARD_H}),
                diameter:c.diameter,member:c.member,fan:c.fan,expanded:this._expandedSizes.has(c.id),
                parentHub: c.parentHub ? `card:${c.parentHub}` : null, card: true})),
            ...(g.apps ? [{id: 'apps:place', w: g.apps.w, h: g.apps.h, card: true}] : []),
            ...(g.memory ? [{id: 'memory:place', ...g.memory, card: true}] : []),
            ...g.windows.map(w => ({id: winId(w), ...size(w)}))],
            dots: [...(g.dots ?? []).map(w => ({id: winId(w)})), ...(g.cardDots ?? []).map(c => ({id: `cdot:${c.id}`}))],
        }));
        this.layout = layoutLens(input, {aspect: this.vp.w / this.vp.h, answer: this._answerBox,applicationsOnly:!this.primaryStage});
        if (this.answer && this._answerBox) this.layout.home = Cam.union(this.layout.home, this._answerBox);
        this._homeMark.set_position(this.layout.mark.x - 650, this.layout.mark.y - 170);
        this._homeMark.visible = this.primaryStage&&!this._expandedCard;
        if(!this.primaryStage){this._answer.hide();this.answer=null;this._answerBox=null;}
        this._memoryActor?.setGeometry(this.layout.tiles['memory:place']);
        this.groups = groups;
        // regions
        const seen = new Set();
        for (const g of groups) {
            seen.add(g.id);
            let r = this.regions.get(g.id);
            if (!r) {
                r = this._makeRegion(g);
                this.regions.set(g.id, r);
                this._regionLayer.add_child(r);
            }
            const b = this.layout.regions[g.id];
            r._label.text = g.title.toUpperCase();
            g.count = g.apps ? g.apps.count : g.memory ? this._memoryActor.summary.nodes.length :
                g.id === 'projects' ? g.cards.filter(c => !c.parentHub).length :
                g.windows.length + (g.dots?.length ?? 0) +
                (g.cards?.filter(c => !c.parentHub).reduce((n, c) => n + (c.count ?? 1), 0) ?? 0) + (g.cardDots?.length ?? 0);
            r._count.text = String(g.count);
            r._dot.visible = false;   // v4: the count's badge carries the amber, no dot
            if (g.amber) r.add_style_class_name('amber');
            else r.remove_style_class_name('amber');
            const props = {x: b.x, y: b.y, width: b.w, height: b.h};
            move(r,props,ms);
            // where its first card or window starts, in the region: the label sits just above it
            const tops = Object.values(this.layout.tiles).filter(t => t?.region === g.id && Number.isFinite(t.y)).map(t => t.y - b.y);
            r._contentTop = tops.length ? Math.min(...tops) : SIZES.regionPad;
        }
        for (const [id, r] of this.regions) {
            if (!seen.has(id)) {
                r.destroy();
                this.regions.delete(id);
            }
        }
        // tiles and dots: each window is one or the other
        const asTile = new Set(), asDot = new Set();
        for (const g of groups) {
            for (const w of g.windows) {
                asTile.add(w);
                this._dropDot(w);
                const t = this._ensureTile(w);
                // Translators: a tag on a window shown from another screen; {n} is the screen's number
                t.setDisplay(w.get_monitor()===this._monitor().index?null:fmt(_('Display {n}'),{n:w.get_monitor()+1}));
                t.setGeometry(this.layout.tiles[winId(w)], t.geom ? ms : 0);
                if (g.amber) t.add_style_class_name('amber');
                else t.remove_style_class_name('amber');
            }
            for (const w of g.dots ?? []) {
                asDot.add(w);
                this._dropTile(w);
                const d = this._ensureDot(w);
                d.setGeometry(this.layout.dots[winId(w)], SIZES.dotGap - 10, ms);
            }
        }
        for (const w of [...this.tiles.keys()]) if (!asTile.has(w)) this._dropTile(w);
        for (const w of [...this.dots.keys()]) if (!asDot.has(w)) this._dropDot(w);
        // the Stage's cards
        const shown = new Set();
        for (const c of cards) {
            shown.add(c.id);
            let card = this.cards.get(c.id);
            if (!card) {
                card = new Card(c);
                card.onAction = action => this.cardAction(card, action);
                card.onTool = tool => this.cardTool(card, tool);
                card.onItem = index => this.cardItem(card, index);
                card.wasSent = action => this.actionSent(card, action);
                this.cards.set(c.id, card);
                this._tileLayer.add_child(card);
                card._fresh = true;
            } else {
                card.update(c);
            }
            if (c.pic && card.picFor !== c.pic && this._opts.picture) {
                card.picFor = c.pic;
                this._opts.picture(c.pic).then(f => card.setPic?.(f)).catch(() => {});
            }
            if (card._fresh) {
                card._fresh = false;
                const grow = this._growFrom?.id === c.id ? this._growFrom.box : null;
                if (grow) {
                    // from the dot: at its ball, then to its place
                    card.set({x: grow.x, y: grow.y, width: grow.w, height: grow.h, opacity: 0});
                    card.geom = null;
                    card.setGeometry(this.layout.tiles[`card:${c.id}`], Math.max(ms, RELAYOUT_MS));
                    move(card, {opacity: 255}, MOTION.enter);
                } else {
                    card.setGeometry(this.layout.tiles[`card:${c.id}`], 0);
                    if (this.isOpen && this._state === 'open') {
                        card.set_pivot_point(0.5, 0.5);
                        card.set({opacity: 0, scale_x: 0.94, scale_y: 0.94});
                        move(card, {opacity: 255, scale_x: 1, scale_y: 1}, MOTION.enter);
                    }
                }
            } else {
                card.setGeometry(this.layout.tiles[`card:${c.id}`], ms);
            }
        }
        for (const id of [...this.cards.keys()]) if (!shown.has(id)) this._dropCard(id);
        // old cards as dots
        const dotShown = new Set();
        for (const c of cardDots) {
            dotShown.add(c.id);
            let d = this.cardDots.get(c.id);
            if (!d) {
                d = new CardDot(c);
                this.cardDots.set(c.id, d);
                this._tileLayer.add_child(d);
            } else {
                d.update(c);
            }
            d.setGeometry(this.layout.dots[`cdot:${c.id}`], SIZES.dotGap + 40, ms);
        }
        for (const [id, d] of [...this.cardDots]) {
            if (!dotShown.has(id)) {
                this.cardDots.delete(id);
                this._fadeAway(d);
            }
        }
        // the Applications place
        this._appsActor = apps?.actor ?? null;
        if (this._appsActor) {
            if (this._appsActor.get_parent() !== this._tileLayer) {
                this._appsActor.get_parent()?.remove_child(this._appsActor);
                this._tileLayer.add_child(this._appsActor);
            }
            this._appsActor.setGeometry(this.layout.tiles['apps:place']);
        }
        // the Map's lines, with their labels
        this._graphLines ??= new Map();
        for (const id of ['library', 'found', 'projects']) {
            let lines = this._graphLines.get(id);
            if (!lines) {lines = new MapLines(); this._graphLines.set(id, lines); this._graphLayer.add_child(lines);}
            const links = (P?.links ?? []).filter(l => this.layout.tiles[`card:${l.from}`]?.region === id &&
                this.layout.tiles[`card:${l.to}`]?.region === id);
            lines.setCamera(this.cam,this.vp,this.width,this.height);lines.show_lines(links, this.layout);
        }
        this._mapLines = this._graphLines.get('library');
        if (this._expandedCard) {
            const card = this.cards.get(this._expandedCard);
            if (card) this._tileLayer.set_child_above_sibling(card, null);
            else this._expandedCard = null;
        }
        this._syncMantiq();
        this._queueDetail();
        this._compass.update(this.layout, this.cam, this.vp, groups, !!this._expandedCard||!this.primaryStage);
        this._queueTextDensity();   // new cards and dots start at the camera's scale
        if (this._bareOn) this._applyBare();
        if (reframe && this.isOpen && this._state === 'open' && !this._press) {
            const b = this._expandedCard ? this.cards.get(this._expandedCard)?.geom :
                this._place === 'home' ? this.layout.home : this._place === 'all' ? this.layout.bounds :
                this._place === 'running-apps' ? this.layout.runningApps??this.layout.tiles['apps:place'] :
                    this._place === 'memory' ? this.layout.tiles['memory:place'] : this.layout.regions[this._place];
            if (b) this.flyTo(this._place === 'home' && !this._expandedCard ? this.homeCamera()
                : this._place === 'apps' && !this._expandedCard ? this.appsCamera()
                    : Cam.frameBox(Cam.inflate(b, 40), this.vp, 0.95, 1), ms);
        }
    }

    _dropCard(id) {
        const c = this.cards.get(id);
        if (!c) return;
        this.cards.delete(id);
        if (this._selected === c) this._selected = null;
        this._fadeAway(c);
    }

    // gone from the world: a short fade (at once while closed or with animations off)
    _fadeAway(actor) {
        if (!actor.mapped || !animationsOn()) {actor.destroy(); return;}
        actor.reactive = false;
        actor.remove_all_transitions();
        actor.ease({opacity: 0, duration: MOTION.exit, mode: Clutter.AnimationMode.EASE_OUT_CUBIC, onStopped: () => actor.destroy()});
    }

    // The Stage changed (the chip read something new): the cards and Mantiq's line follow while the world is open.
    // (Mantiq's live line changes often: only a change in the cards moves anything)
    stageChanged() {
        if (!this.isOpen) return;
        this._syncMantiq();
        if (JSON.stringify([this._stageCards(), this._stagePlaces(), this._opts.settings?.get_string('system-monitor'), this._updateCard()]) !== this._cardsKey) this._queueRelayout();
    }

    // What Mantiq is doing, read from the Stage: {text, state, count} or null when the Stage is not read
    syncMantiqLine() {
        if (this.isOpen) this._syncMantiq();
    }

    _syncMantiq() {
        this._syncMantiqLine();
        // Settings open over it: the line waits, its words kept (18 Dec: "Mantiq's Stage is not reached" sat on
        // Settings' heading); closing Settings shows it again
        if (this._top?.settingsPanel?.visible) {this._mantiq.hide(); this._getButton.hide();}
    }

    _syncMantiqLine() {
        let v = null;
        try {
            v = this._opts.mantiqView?.() ?? null;
        } catch {}
        const l = this._mantiq;
        this._getButton.hide();
        this._getLink = null;
        this._getAction = null;
        const line = (text, cls) => {
            l.text = text;
            l.style_class = cls;
            l.show();
            l.set_width(-1);   // measured for these words, not the last ones
            const [, w0] = l.get_preferred_width(-1);
            const w = Math.min(w0, this.width * 0.64);
            // on screen also in the apps-only world (no Mantiq licence), whose view starts near the top
            l.set_position(Math.round((this.width - w) / 2), Math.max(16, Math.round(this.vp.y - 98)));
            l.set_width(w);
        };
        // Mantiq's licence (stage/licence.js) says something: "Get Mantiq", or "update needed"; on the main display
        this._getMantiq = !!v?.gateLine && !this.primaryStage;
        if (this._getMantiq) {this._mantiq.remove_transition('opacity'); this._mantiq.opacity = 255;}
        if (v?.gateLine && this._monitor().index === Main.layoutManager.primaryIndex) {
            if (this.primaryStage) this._top.sync(v);
            line(v.gateLine, 'stage-world-mantiq offline gate');
            if (v.gateLink || v.gateAction) {
                // the line and Get Mantiq (or Enter licence key) side by side, centred together
                this._getLink = v.gateLink ?? null;
                this._getAction = v.gateAction ?? null;
                const b = this._getButton;
                this._getLabel.text = this._getAction === 'licence' ? _('Enter licence key')
                    : this._getAction === 'install' ? _('Enter Mantiq key') : _('Get Mantiq');
                b.accessible_name = this._getLabel.text;
                b.show();
                const [, bw] = b.get_preferred_width(-1);
                const total = l.width + 10 + bw;
                const x = Math.round((this.width - total) / 2);
                l.set_position(x, l.y);
                b.set_position(x + l.width + 10, Math.round(l.y + (l.height - b.get_preferred_height(-1)[1]) / 2));
                if (this._getMantiq) {b.remove_transition('opacity'); b.opacity = 255;}
            }
            return;
        }
        if(!this.primaryStage){this._mantiq.hide();return;}
        this._top.sync(v);
        if (!v) {
            l.hide();
            return;
        }
        if (v.state === 'offline') {
            // Mantiq lives here: when the Stage is not reached the world says so (and why), it never opens the web page
            // Translators: a line at the top of the screen; {reason} says why (from the system); Stage OS tries again by itself
            l.text = v.reason ? fmt(_('Mantiq\'s Stage is not reached: {reason} · tried again by itself'), {reason: v.reason})
                : _('Mantiq\'s Stage is not reached · tried again by itself');
            l.style_class = 'stage-world-mantiq offline';
            l.show();
            const [, w0] = l.get_preferred_width(-1);
            const w = Math.min(w0, this.width * 0.64);
            l.set_position(Math.round((this.width - w) / 2), Math.round(this.vp.y - 98));
            l.set_width(w);
            return;
        }
        // reached: the top row says it (the numbers, NOW / NEXT), as on the Stage
        l.hide();
    }

    // a: {asked, say, details, waiting} or null (hidden)
    showAnswer(a) {
        if(!this.primaryStage)return;
        const p = this._answer;
        if (!a) {
            p.hide();
            this.answer = null;
            this._answerBox = null;
            this._answerOpen = false;
            this._homePrompt.show();
            if (this.isOpen && this.layout) this.relayout(RELAYOUT_MS);
            return;
        }
        if (this.answer?.at !== a.at || this.answer?.say !== a.say) this._answerOpen = false;   // a new answer starts short
        this.answer = a;
        // Translators: the user's question over Mantiq's answer, in quotation marks; use the language's own marks
        this._answerAsked.text = a.asked ? (a.wake ? a.asked : fmt(_('“{words}”'), {words: a.asked})) : '';
        this._answerAsked.visible = !!a.asked;
        this._answerSay.text = a.waiting ? (a.say || _('Mantiq is thinking…')) : a.say;
        this._answerSay.set_style_class_name(`stage-answer-say${a.waiting ? ' waiting' : ''}`);
        this._answerDetails.destroy_all_children();
        for (const d of a.details ?? []) {
            const l = this._answerWords('stage-answer-detail');
            l.text = String(d).replace(/^\s*[-*•]\s+/, '');
            this._answerDetails.add_child(l);
        }
        this._answerDetails.visible = !!a.details?.length;
        const longer = !a.waiting && !!a.full && a.full.length > (a.say || '').length + 40;
        this._answerFull.text = longer ? a.full : '';
        this._answerFullScroll.visible = longer && !!this._answerOpen;
        // what Mantiq checked for it, and when it said it (as the Stage's page: "Checked: plan doc read · 00:10")
        if (a.at && !a.waiting) {
            const t = new Date(a.at), hm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
            const esc = x => GLib.markup_escape_text(String(x), -1);
            this._answerChecked.clutter_text.set_markup(a.checked?.length
                // Translators: under Mantiq's answer: what it checked for it ({what}: a list), and the time ({time}) it
                // answered
                ? fmt(esc(_('Checked: {what} · {time}')), {what: a.checked.map(c => `<span weight="600" foreground="#2E9E5B">${esc(c)}</span>`).join(' · '), time: hm})
                // Translators: under Mantiq's answer: the time ({time}) it answered
                : fmt(esc(_('Said {time}')), {time: hm}));
            this._answerChecked.show();
        } else this._answerChecked.hide();
        this._answerActions.destroy_all_children();
        const button = (label, fn, quiet = false) => {
            const b = new St.Button({style_class: `stage-answer-btn${quiet ? ' quiet' : ''}`, label, can_focus: true, reactive: true});
            b.stageOwnInput = true;
            b.connect('clicked', guard('world/world', fn));
            this._answerActions.add_child(b);
            return b;
        };
        if (!a.waiting) {
            // Translators: buttons under Mantiq's answer: keep it as a card in the world; show more or less of it
            button(_('Keep on stage'), () => {
                try {this._opts.onAnswerKeep?.(a);} catch (e) {console.warn(`stage-world: keep on stage: ${e.message}`);}
                this.showAnswer(null);
            });
            if (longer) button(this._answerOpen ? _('Less') : _('Read all'), () => {this._answerOpen = !this._answerOpen; this.showAnswer(a);});
        }
        button(_('Dismiss'), () => this.showAnswer(null), true);
        this._homePrompt.hide();
        this._answerBox = null;   // a panel over the world: the world keeps its own layout
        this._placeAnswer();
        p.show();
        this.set_child_above_sibling(p, null);
    }

    // the answer panel: centred under the top row, at most 820 px wide; a long full answer scrolls inside it
    _placeAnswer() {
        const p = this._answer;
        if (!p || !this.width) return;
        const w = Math.min(820, Math.max(320, this.width - 160));
        this._answerFullScroll.style = `max-height: ${Math.round(Math.max(160, this.height * 0.4))}px;`;
        p.set_width(w);
        p.set_position(Math.round((this.width - w) / 2), 104);
    }

    // the camera onto a Stage card (an answer's "go")
    flyToCard(id) {
        id = String(id);
        if (!this.cards.has(id) && this._lensPlaces) {
            const hubs = [...this._lensPlaces.hubs.values()];
            let parent = hubs.find(h => h.members.some(m => m.id === id));
            this._expandedHubs.clear();
            while (parent) {
                this._expandedHubs.add(parent.id);
                parent = hubs.find(h => h.members.some(m => m.id === parent.id));
            }
            this._withLens();
        }
        const c = this.cards.get(id);
        if (c?.geom) this.openCard(c);
        return !!c?.geom;
    }

    _makeRegion(g) {
        // as the template's region label: its name in spaced capitals, how many in a fainter grey, and for
        // Needs you an amber dot first; no frame around it
        const r = new St.Widget({style_class: 'stage-region'});
        const head = new St.BoxLayout({style_class: 'stage-region-head', x: SIZES.regionPad, y: SIZES.regionPad - 6});
        r._dot = new St.Widget({style_class: 'stage-region-dot', y_align: Clutter.ActorAlign.CENTER, visible: false});
        r._label = new St.Label({style_class: 'stage-region-label', y_align: Clutter.ActorAlign.CENTER});
        r._label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        r._count = new St.Label({style_class: 'stage-region-count', y_align: Clutter.ActorAlign.CENTER});
        r._count.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        head.add_child(r._dot);
        head.add_child(r._label);
        head.add_child(r._count);
        r.add_child(head);
        r._head = head;
        r.regionId = g.id;
        return r;
    }

    // the card for a newer Stage OS, or null (on the main display only; not after Not now)
    _updateCard() {
        const u = this.primaryStage ? this._opts.stageUpdate?.()?.available : null;
        if (!u || u.quiet) return null;
        // Translators: a card for a newer Stage OS; {version} is its number ("1.2.31")
        return {id: 'stage-os-update', kind: 'stage-update', title: fmt(_('Stage OS {version} is available'), {version: u.version}), eye: 'Stage OS',
            // Translators: the state of the card for a newer Stage OS, small at its top right
            source: 'Stage OS', status: 'live', state: 'reference', stateLabel: _('update'),
            lines: [_('Open the downloaded file to install it.'), _('Then log out and back in.')],
            actions: [{label: _('Download'), open: '@stage-update:download'}, {label: _('Not now'), open: '@stage-update:skip'}],
            steps: [], size: {w: 560, h: 310}};
    }

    _queueRelayout() {
        this._layoutDirty=true;
        if(this._anim||this._press?.moved||this._opts.magnetic?.()?.busy)return;
        if (this._relayoutId || !this.isOpen) return;
        this._relayoutId = GLib.idle_add(GLib.PRIORITY_DEFAULT, guard('world/world', () => {
            this._relayoutId = 0;
            this._flushRelayout();
            return GLib.SOURCE_REMOVE;
        }));
    }
    _flushRelayout() {
        if(!this._layoutDirty||!this.isOpen||this._anim||this._press?.moved||this._opts.magnetic?.()?.busy)return;
        this._layoutDirty=false;this.relayout(this._state==='closing'?0:RELAYOUT_MS);
    }

    _buildWorld() {
        for (const w of this._windows()) this._addWindow(w);
        global.display.connectObject('window-created', guard('world/world', (d, w) => {
            // wait for its first frame so the layout knows its size
            const actor = w.get_compositor_private();
            const add = () => {
                if (!this.isOpen || !isWorldWindow(w)) return;
                this._addWindow(w);
                this._queueRelayout();
            };
            if (actor) actor.connectObject('first-frame', guard('world/world', add), this);
            else GLib.idle_add(GLib.PRIORITY_DEFAULT, guard('world/world', () => { add(); return GLib.SOURCE_REMOVE; }));
        }), this);
    }

    _clearWorld() {
        global.display.disconnectObject(this);
        for (const w of [...this._wins]) this._removeWindow(w);
        for (const w of [...this.tiles.keys()]) this._dropTile(w);
        for (const w of [...this.dots.keys()]) this._dropDot(w);
        for (const r of this.regions.values()) r.destroy();
        this.regions.clear();
        for (const id of [...this.cards.keys()]) this._dropCard(id);
        for (const d of this.cardDots.values()) d.destroy();
        this.cardDots.clear();
        this._grown.clear();
        this._expandedHubs.clear();
        this._expandedSizes.clear();
        this._expandedCard = null;
        this._productDetails?.clear();
        this._place = 'home';
        this._memoryActor?.destroy();
        this._memoryActor = null;
        this._compass.update(null, this.cam, this.vp, []);
        for (const lines of this._graphLines?.values() ?? []) lines.destroy();
        this._graphLines = null;
        this._mapLines = null;
        // the Applications place is kept by its owner: only taken out
        this._appsActor?.get_parent()?.remove_child(this._appsActor);
        this._appsActor = null;
        this._mantiq.hide();
        this._getButton.hide();
        this.answer = null;
        this._answerBox = null;
        this._answer.hide();
        this._homePrompt.show();
        this._selected = null;
        this.layout = null;
        this.groups = [];
    }

    tileAt(actor) {
        for (let a = actor; a && a !== this; a = a.get_parent())
            if (a instanceof Tile) return a;
        return null;
    }

    cardDotAt(actor) {
        for (let a = actor; a && a !== this; a = a.get_parent())
            if (a instanceof CardDot) return a;
        return null;
    }

    // An old card's dot tapped: it grows back into its card where it is (as on the Stage)
    growCardDot(id) {
        this._usage('grow', {card: true});
        this._grown.add(String(id));
        const dot = this.cardDots.get(String(id));
        // the card starts at the dot's ball and grows from there
        if (dot) this._growFrom = {id: String(id), box: {x: dot.x + dot.width / 2 - 20, y: dot.y, w: 40, h: 40}};
        this._withLens();
        this._growFrom = null;
        const card = this.cards.get(String(id));
        if (card) this.openCard(card);
    }

    // A card's button: the Stage's action
    // Once, with feedback (11 Dec: Mantiq saw "It was me" go out seven times in six seconds): the same button on the
    // same card goes out once in 15 s, and says "Sent" at once; a tap and the button's own click are one action.
    _actionKey(card, action) {return `${card.data?.sourceId ?? card.cardId}|${JSON.stringify(action ?? {})}`;}
    actionSent(card, action) {
        const at = this._sentActions?.get(this._actionKey(card, action));
        return !!at && Date.now() - at < 15e3;
    }
    // The Stage refused a card's button (a decision's Approve before its explanation, 16 Dec): the card says why and
    // the button can be pressed again
    actionRefused(id, action, why) {
        const card = [...this.cards.values()].find(c => (c.data?.sourceId ?? c.cardId) === id);
        if (card) this._sentActions?.delete(this._actionKey(card, action));
        card?.markRefused?.(why);
    }

    cardAction(card, action) {
        // the words line or the Stage's viewer: nothing goes out, the button stays as it is
        if (action?.question || (typeof action?.open === 'string' && action.open.startsWith('@'))) {
            try {
                this._opts.onCardAction?.(card.data?.sourceId ?? card.cardId, action);
            } catch (e) {
                console.warn(`stage-world: a card's button: ${e.message}`);
            }
            return;
        }
        if (this.actionSent(card, action)) return;
        (this._sentActions ??= new Map()).set(this._actionKey(card, action), Date.now());
        if (card._refusal) card._refusal.visible = false;   // pressed again: a new answer comes
        const same = JSON.stringify(action ?? {});
        for (const b of card.buttons ?? []) if (JSON.stringify(b.cardAction ?? {}) === same) card.markSent?.(b);
        this._usage('card-action', {});
        try {
            this._opts.onCardAction?.(card.data?.sourceId ?? card.cardId, action);
        } catch (e) {
            console.warn(`stage-world: a card's button: ${e.message}`);
        }
    }

    // A card's tools (12 Dec): Details and Less here; Back from a listed card; Ask, the app and Remove go to the
    // extension with the Stage card's id (the listed card's own id while it is shown inside its summary)
    cardTool(card, tool) {
        switch (tool?.id) {
        case 'details': this.openCard(card); return;
        case 'less': card.undrill(); this.collapseCard(); return;
        case 'back': card.undrill(); this._refitCard(card); return;
        case 'open': this.openCard(card); return;   // a critical notification: it opens, as a click on its banner does
        }
        const id = card.data?.sourceId ?? card.cardId;
        try {
            this._opts.onCardTool?.(id, tool, card.data);
        } catch (e) {
            console.warn(`stage-world: a card's ${tool?.id}: ${e.message}`);
        }
        if (tool?.id === 'remove' && card.drilled) {card.undrill(); this._refitCard(card);}
    }

    // An item of a summary card (each email in "Mail that needs you"): that card, shown inside the summary with its
    // own actions and tools, and Back
    cardItem(card, index) {
        const hubId = (card.drilled ? card._hubData : card.data)?.sourceId ?? card.cardId;
        const all = this._opts.stageRaw?.() ?? [];
        const hub = all.find(c => c.id === hubId);
        const hit = hub && itemCards(hub, all)[index]?.card;
        if (!hit) return;
        card.drill({...fullCard(hit), id: hit.id, sourceId: hit.id, drilled: true});
        try {this._opts.onCardOpen?.(hit.id);} catch {}
        this._refitCard(card);
    }

    // an open card's size again after its content changed (as openProduct does)
    _refitCard(card) {
        if (this._expandedCard !== card.cardId) return;
        const was = card.geom ? {...card.geom} : null;
        this._expandedSizes.set(card.cardId, card.measureExpanded());
        if (was) card.set({x: was.x, y: was.y, width: was.w, height: was.h});
        this.relayout(RELAYOUT_MS);
    }

    // A short note with one action at the bottom of the world ("Removed · Undo"), gone after a few seconds
    toast(text, actionLabel = null, action = null, ms = 8000) {
        this._toastActor?.destroy();
        if (this._toastId) GLib.source_remove(this._toastId);
        this._toastId = 0;
        const t = this._toastActor = new St.BoxLayout({style_class: 'stage-toast', reactive: true});
        t.stageOwnInput = true;
        const l = new St.Label({text, style_class: 'stage-toast-text', y_align: Clutter.ActorAlign.CENTER});
        l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        t.add_child(l);
        if (actionLabel && action) {
            const b = new St.Button({label: actionLabel, style_class: 'stage-toast-action', can_focus: true});
            b.stageOwnInput = true;
            b.connect('clicked', guard('world/world', () => {t.destroy(); action();}));
            t.add_child(b);
        }
        t.connect('destroy', guard('world/world', () => {
            if (this._toastActor === t) this._toastActor = null;
            if (this._toastId) {GLib.source_remove(this._toastId); this._toastId = 0;}
        }));
        this.add_child(t);
        const [, nat] = t.get_preferred_width(-1), w = Math.min(560, nat);
        const bottom = this._opts.barInsets?.()?.bottom ?? 58;
        t.set_position(Math.round((this.width - w) / 2), Math.round(this.height - bottom - 64));
        t.width = w;
        this._toastId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, guard('world/world', () => {this._toastId = 0; t.destroy(); return GLib.SOURCE_REMOVE;}));
        return t;
    }

    cardAt(actor) {
        for (let a = actor; a && a !== this; a = a.get_parent())
            if (a instanceof Card) return a;
        return null;
    }

    // A card chosen. A Stage card: the camera flies to it (as on the Stage) and the Stage hears it was opened. A
    // critical notification opens itself, and the world steps aside.
    openCard(card) {
        if (!card || this._state === 'closed' || this._state === 'closing') return;
        if (card.data?.appPlace) {this.flyToRegion(card.data.appPlace); return;}
        if (card.data?.kind === 'hub') {
            if (card.data.product) {this.openProduct(card); return;}
            this.collapseCard(false);
            if (!card.data.parentHub && !this._expandedHubs.has(card.cardId)) this._expandedHubs.clear();
            if (this._expandedHubs.has(card.cardId)) this._expandedHubs.delete(card.cardId);
            else this._expandedHubs.add(card.cardId);
            this._place = card.data.region;
            this._withLens();
            const box = [...this.cards.values()].filter(c=>c===card||c.data.parentHub===card.cardId)
                .reduce((b,c)=>Cam.union(b,c.geom),null);
            if (box) this.flyTo(Cam.frameBox(Cam.inflate(box, 60), this.vp, 0.9, 1));
            return;
        }
        // documents, PDFs, pictures, galleries, videos and the memory map open in the Stage's own viewer
        if (card.data?.viewer && this._opts.onCardView) {
            this._usage('card-view', {});
            try {
                this._opts.onCardView(card.data?.sourceId ?? card.cardId);
                this._opts.onCardOpen?.(card.data?.sourceId ?? card.cardId);
            } catch (e) {
                console.warn(`stage-world: the Stage's viewer: ${e.message}`);
            }
            return;
        }
        if (!String(card.cardId).startsWith('n:') && card.geom) {
            this._usage('card', {});
            this.collapseCard(false);
            this._expandedCard = card.cardId;
            // where it is this moment (it may still be growing out of its dot): it grows on from there
            const from = {x: card.x, y: card.y, width: card.width, height: card.height, opacity: card.opacity};
            card.setExpanded(true);
            this._expandedSizes.set(card.cardId, card.measureExpanded());
            card.remove_all_transitions();
            card._stageMotionTargets = {};
            card.set(from);
            if (from.opacity < 255) move(card, {opacity: 255}, MOTION.enter);
            this._tileLayer.set_child_above_sibling(card, null);
            this._withLens();
            this.flyTo(Cam.frameBox(Cam.inflate(card.geom, 30), this.vp, 0.95, 1));
            try {
                this._opts.onCardOpen?.(card.data?.sourceId ?? card.cardId);
            } catch {}
            return;
        }
        this._usage('card', {});
        try {
            this._opts.onCard?.(card.cardId);
        } catch (e) {
            console.warn(`stage-world: could not open the Stage at a card: ${e.message}`);
        }
        // (the motion refactor removed _finishClose and FADE_MS; close at once, as a search result does)
        this.closeNow('card');
    }

    collapseCard(reframe = true) {
        if (!this._expandedCard) return false;
        const id = this._expandedCard;
        this._expandedCard = null;
        this._expandedSizes.delete(id);
        this.cards.get(id)?.undrill?.();
        this.cards.get(id)?.setExpanded(false);
        if (this.isOpen) {
            this._withLens();
            if (reframe) this.flyToRegion(this._place);
        }
        return true;
    }

    async openProduct(card) {
        if (!this._opts.readJson) return;
        const id = card.cardId, token = this._loadToken;
        const data = {...card.data, kind: 'product-detail', fullLines: [_('Loading project…')]};
        card.update(data); this.openCard(card);
        try {
            const a = await this._opts.readJson(`/api/world/about?id=${encodeURIComponent(data.product)}`);
            if (token !== this._loadToken || !this.isOpen || this._expandedCard !== id) return;
            // Translators: lines in a project's card: an email ({subject}), a card ({title}) and a promise ({words}) of it
            const lines = [...(a.lines ?? []), ...(a.mail ?? []).map(x => fmt(_('Mail: {subject}'), {subject: x.subject || x})),
                ...(a.cards ?? []).map(x => fmt(_('Card: {title}'), {title: x})), ...(a.promises ?? []).map(x => fmt(_('Promise: {words}'), {words: x}))];
            this._productDetails ??= new Map();
            this._productDetails.set(id, {...data, fullLines: lines, lines: lines.slice(0, 4)});
        } catch {
            if (token !== this._loadToken || !this.isOpen || this._expandedCard !== id) return;
            this._productDetails ??= new Map();
            this._productDetails.set(id, {...data, fullLines: [_('Project details are not reachable right now.')]});
        }
        const detail = this._productDetails.get(id);
        this.cards.get(id)?.update(detail);
        const current = this.cards.get(id);
        const was = current?.geom ? {...current.geom} : null;
        if (current) this._expandedSizes.set(id, current.measureExpanded());
        if (current && was) current.set({x: was.x, y: was.y, width: was.w, height: was.h});
        this.relayout(RELAYOUT_MS);
    }

    dotAt(actor) {
        for (let a = actor; a && a !== this; a = a.get_parent())
            if (a instanceof Dot) return a;
        return null;
    }

    // ---------- open and close ----------

    toggle() {
        if (this._state === 'open' || this._state === 'opening') this.close();
        else this.open();
    }

    // Rebuild the same canvas over the current native window, then travel directly to the next app.
    // The starting preview matches its real frame; neither window is moved or resized.
    focusWindow(win, from = global.display.focus_window) {
        if (!win) return;
        if (this._state === 'closed' && this.switchStyle === 'instant') {this.presentWindow(win); activate(win); return;}
        const sets=this._opts.magnetic?.();
        if(this._state==='closed'&&sets?.forWindow(win)&&sets.forWindow(win)===sets.forWindow(from)) {
            this.presentWindow(win);activate(win);return;
        }
        if (win === from && this._state === 'closed') {
            this.presentWindow(win);
            return;
        }
        this._opts.places?.grow(win);
        if (this.dots.has(win)) this.relayout(RELAYOUT_MS);
        this._resumeCanvas();
        if (this._state === 'open' || this._state === 'opening') return this.close(win, 'apps');
        return this.open({window: win, from});
    }

    _resumeCanvas() {
        if (this._state !== 'closing') return;
        this._state = 'open';
        this._bare(false);
        this.remove_all_transitions();
        this.opacity = 255;
        this._opts.beforeOpen?.();
        if (!this._grab&&!this._opts.nonModal?.()) this._grab = Main.pushModal(global.stage, {actionMode: Shell.ActionMode.OVERVIEW});
    }

    // target 'apps': the camera flies to the Applications place instead of the whole world
    async open(target = null) {
        if (this._state === 'open' || this._state === 'opening') return;
        const destination = target?.window;
        const candidate = target&&typeof target==='object'&&'from' in target?target.from:global.display.focus_window;
        const focus=candidate?.get_monitor()===this._monitor().index?candidate:null;
        this._opts.beforeOpen?.();
        this._stopAnim();
        this.remove_all_transitions();
        this._syncGeometry();
        this._clearWorld();
        this._buildWorld();
        this.isOpen = true;
        this._state = 'opening';
        this.relayout(0);
        const token = this._loadToken = (this._loadToken ?? 0) + 1;
        if(this.primaryStage)this._opts.readJson?.('/api/world').then(data => {
            if (this.isOpen && token === this._loadToken) {this._worldData = data; this._queueRelayout();}
        }).catch(() => {});

        const from = focus && this.tiles.get(focus) ? this.cameraOntoWindow(this.tiles.get(focus)) : null;
        this._switchFrom = destination && from ? focus : null;
        this._bare(!!destination);   // a switch: the lens starts on this window
        const home = this.homeCamera();
        this.setCamera(from ?? {...home, k: home.k * 1.25});
        this._selectTile(focus ? this.tiles.get(focus) : null);

        if(!this._opts.nonModal?.())this._grab = Main.pushModal(global.stage, {actionMode: Shell.ActionMode.OVERVIEW});
        this.show();
        if(!target?.passive)this.grab_key_focus();
        this.opacity = 255;
        this.emit('opened');
        this._visit = {t0: Date.now(), zooms: 0, pans: 0};
        this._usage('open', {via: target === 'apps' ? 'apps' : 'super', windows: this.tiles.size, dots: this.dots.size,
            places: this.groups.length});
        // open once the opening flight ends, also when another flight cut it short (a card, Needs you, an answer)
        if (destination) {
            this._state = 'open';
            await this.close(destination, 'apps');
        } else if(target?.resume) {this._place=target.resume.place;this.setCamera(target.resume.cam);}
        else if (target === 'apps' && this.layout?.tiles['apps:place']) await this.flyToApps(FLIGHT_MS);
        else if (target === 'running-apps' && this.layout?.runningApps) await this.flyToRegion('running-apps', FLIGHT_MS);
        else if (target === 'home') await this.flyHome(FLIGHT_MS);
        else await this.flyDefault(FLIGHT_MS);
        if (this._state === 'opening') this._state = 'open';
    }

    // An app switch (the strip, a window chosen from the bar): only the windows fly. The world's pills, crumb, top row,
    // place names, cards and Applications fade out and each tile loses its frame and title, so the app never shows
    // inside a card on a board.
    _bare(on) {
        if (!on && !this._bareOn) return;
        this._bareOn = on;
        this._applyBare();
    }

    _applyBare() {
        const o = this._bareOn ? 0 : 255;
        for (const a of [this._compass, this._nav, this._top, this._mantiq, this._getButton, this._answer, this._regionLayer, this._homeMark, this._graphLayer])
            if (a) a.opacity = o;
        for (const a of this._tileLayer.get_children()) {
            if (!(a instanceof Tile)) {a.opacity = o; continue;}
            a.opacity = 255;
            for (const part of [a._frame, a._label, a._displayTag, a._close]) if (part) part.opacity = o;
        }
    }

    // Close by flying into a window (the focused one if none is given) and handing it focus.
    async close(target, how = target ? 'tile' : 'back') {
        if(target&&this._opts.focusRemote?.(target))return;
        if (this._state === 'closed' || this._state === 'closing') return;
        if (this._opts.debug) console.log(`stage-world: close\n${new Error().stack}`);
        this._state = 'closing';
        this._endDrag();
        if (how === 'apps' && target) this._bare(true);
        const win = target ?? (global.display.focus_window && this.tiles.has(global.display.focus_window)
            ? global.display.focus_window : null);
        const tile = win ? this.tiles.get(win) : null;
        this._endVisit(how, win);
        const onto = tile ? this.cameraOntoWindow(tile) : null;
        // from one app to another: slide to a neighbour in the strip, hop to a far one; else the usual flight
        const from = this._switchFrom;
        this._switchFrom = null;
        const travel = onto && from && win && from !== win && how === 'apps' ? this._switchTo(onto, from, win) : onto ? this.flyTo(onto, FLIGHT_MS) : null;
        if (travel && !await travel) return;
        if (this._state !== 'closing') return;
        // A late client configure must not move the real window away from its
        // preview at handoff. Finish layout easing before revealing native input.
        this.relayout(0);
        if(tile?.geom)this.setCamera(this.cameraOntoWindow(tile));
        if (win) {this._opts.beforeHandoff?.(win);this._opts.presentWindow?.(win);}
        // The matching preview becomes its native window in one frame. A crossfade exposes
        // the old desktop stack and makes the previous app appear to swap or shrink away.
        this.closeNow(how);
        // Popping the canvas modal restores its previous focus. Activate only
        // afterward, so that restoration cannot steal the chosen native window.
        if (win) activate(win);
    }

    // Close at once (the extension is turned off, the screen locks, a search result is chosen).
    closeNow(how = 'off') {
        if (this._state === 'closed') return;
        this._opts.beforeClose?.();
        this._state='closing';
        this._endVisit(how, null);
        if (this._opts.debug) console.log(`stage-world: closeNow\n${new Error().stack}`);
        this._stopAnim();
        this._endDrag();
        this.remove_all_transitions();
        // Detach the canvas contents before focus returns to the previous actor. Restoring
        // focus with the full Applications tree still attached forces a costly restyle.
        this.isOpen = false;
        this._layoutDirty=false;
        this.hide();
        this._bare(false);
        this._clearWorld();
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        this._state = 'closed';
        this.emit('closed');
    }

    get state() {
        return this._state;
    }

    prepareApplication(id = null) {
        this._opts.prepareApplication?.(id);
    }

    presentWindow(win) {
        this._opts.presentWindow?.(win);
    }

    // ---------- the week-of-use log (local only; app ids, never titles) ----------

    _usage(type, data) {
        try {
            this._opts.usage?.(type, data);
        } catch {}
    }

    _endVisit(how, win) {
        const v = this._visit;
        if (!v) return;
        this._visit = null;
        this._usage('close', {
            how, ms: Date.now() - v.t0, zooms: v.zooms, pans: v.pans,
            app: win ? appIdOf(win) : undefined,
            place: win ? this.layout?.tiles[winId(win)]?.region : undefined,
        });
    }

    // ---------- input ----------

    // an actor that handles its own input (marked stageOwnInput: the Applications place, the Launcher)
    _ownInput(hit) {
        for (let a = hit; a && a !== this; a = a.get_parent())
            if (a.stageOwnInput) return true;
        return false;
    }

    _onScroll(e) {
        if (!this.isOpen) return Clutter.EVENT_PROPAGATE;
        if (this._ownInput(global.stage.get_event_actor(e))) return Clutter.EVENT_STOP;
        this._resumeCanvas();
        const [sx, sy] = this._local(e);
        const dir = e.get_scroll_direction();
        if (dir === Clutter.ScrollDirection.SMOOTH) {
            const [dx, dy] = e.get_scroll_delta();
            // vertical zooms (as promised: "scroll to zoom"), sideways pans
            if (Math.abs(dy) >= Math.abs(dx)) {
                this._stopAnim();
                const k = Cam.clamp(this.cam.k * Math.pow(1.0018, -dy * 40), this.kMin(), this.kMax(sx, sy));
                this.setCamera(Cam.zoomAbout(this.cam, this.vp, k, sx, sy));
            } else {
                this._stopAnim();
                this.setCamera(Cam.pan(this.cam, -dx * 30, 0));
            }
            return Clutter.EVENT_STOP;
        }
        if (dir === Clutter.ScrollDirection.UP) this.zoomBy(1.25, sx, sy);
        else if (dir === Clutter.ScrollDirection.DOWN) this.zoomBy(1 / 1.25, sx, sy);
        else if (dir === Clutter.ScrollDirection.LEFT) this.flyTo(Cam.pan(this.cam, 160, 0), STEP_MS);
        else if (dir === Clutter.ScrollDirection.RIGHT) this.flyTo(Cam.pan(this.cam, -160, 0), STEP_MS);
        return Clutter.EVENT_STOP;
    }

    _onEvent(e) {
        if (!this.isOpen || e.type() !== Clutter.EventType.TOUCHPAD_PINCH)
            return Clutter.EVENT_PROPAGATE;
        const phase = e.get_gesture_phase();
        if (phase === Clutter.TouchpadGesturePhase.BEGIN) {
            this._resumeCanvas();
            this._place = 'free';
            const [sx, sy] = this._local(e);
            this._stopAnim();
            this._pinch = {cam: {...this.cam}, sx, sy, dx: 0, dy: 0};
            if (this._visit) this._visit.zooms++;
        } else if (phase === Clutter.TouchpadGesturePhase.UPDATE && this._pinch) {
            // zoom about where the fingers started, and follow them as they move
            const p = this._pinch;
            const [dx, dy] = e.get_gesture_motion_delta_unaccelerated();
            p.dx += dx; p.dy += dy;
            const k = Cam.clamp(p.cam.k * e.get_gesture_pinch_scale(), this.kMin(), this.kMax(p.sx, p.sy, p.cam));
            this.setCamera(Cam.pan(Cam.zoomAbout(p.cam, this.vp, k, p.sx, p.sy), p.dx, p.dy));
        } else {
            this._pinch = null;
        }
        return Clutter.EVENT_STOP;
    }

    _local(e) {
        const [x, y] = e.get_coords();
        const [ok, lx, ly] = this.transform_stage_point(x, y);
        return ok ? [lx, ly] : [x, y];
    }

    _onPress(e) {
        if (!this.isOpen || this._state === 'closing') return Clutter.EVENT_PROPAGATE;
        const button = e.get_button();
        this._opts.activate?.();
        if(button===Clutter.BUTTON_SECONDARY) {
            const tile=this.tileAt(global.stage.get_event_actor(e));
            if(tile&&this._opts.moveMenu?.(tile.metaWindow,tile))return Clutter.EVENT_STOP;
        }
        if (button !== Clutter.BUTTON_PRIMARY && button !== Clutter.BUTTON_MIDDLE) return Clutter.EVENT_PROPAGATE;
        const [sx, sy] = this._local(e);
        const hit = global.stage.get_event_actor(e);
        // the Applications place's and the Launcher's own buttons, fields and lists take their clicks (a stop here
        // would cancel their click gestures)
        if (this._ownInput(hit)) return Clutter.EVENT_PROPAGATE;
        this.grab_key_focus();
        const tile = this.tileAt(hit), dot = tile ? null : this.dotAt(hit), card = tile || dot ? null : this.cardAt(hit);
        const cardDot = tile || dot || card ? null : this.cardDotAt(hit);
        // Clutter no longer counts clicks: a second press soon and near the first is a double click
        const now = e.get_time(), last = this._lastPress;
        const double = last && now - last.time < DOUBLE_MS && Math.hypot(sx - last.sx, sy - last.sy) < CLICK_SLOP * 2;
        this._lastPress = double ? null : {time: now, sx, sy};
        if (double && !tile && !dot && !card && !cardDot && button === Clutter.BUTTON_PRIMARY) {
            const p = Cam.toWorld(this.cam, this.vp, sx, sy);
            const id = this.layout && regionAt(this.layout, p.x, p.y);
            if (id) {
                this.flyToRegion(id);
                this._usage('place', {place: id});
            } else {
                this.flyDefault();
            }
            return Clutter.EVENT_STOP;
        }
        this._stopAnim();
        // the primary button on a tile drags the tile (to another place); anywhere else, or the middle button, pans
        const mode = tile && button === Clutter.BUTTON_PRIMARY ? 'tile' : 'pan';
        this._press = {sx, sy, lx: sx, ly: sy, tile, dot, card, cardDot, hit, moved: false, button, mode};
        this._dragGrab = global.stage.grab(this);
        return Clutter.EVENT_STOP;
    }

    _onMotion(e) {
        const p = this._press;
        if (!p) return Clutter.EVENT_PROPAGATE;
        const [sx, sy] = this._local(e);
        if (!p.moved && Math.hypot(sx - p.sx, sy - p.sy) > CLICK_SLOP) {
            p.moved = true;
            this._place = 'free';
            if (p.mode === 'pan' && this._visit) this._visit.pans++;
            if (p.mode === 'tile') {
                p.tile.remove_all_transitions();
                this._tileLayer.set_child_above_sibling(p.tile, null);
                p.tile.add_style_pseudo_class('dragged');p.tile._syncClose?.();
                p.origin = {x: p.tile.x, y: p.tile.y};
            }
        }
        if (p.moved) {
            if (p.mode === 'tile') {
                p.tile.set_position(p.tile.x + (sx - p.lx) / this.cam.k, p.tile.y + (sy - p.ly) / this.cam.k);
                const hit=this.magneticTargetAt(p.tile.metaWindow,Cam.toWorld(this.cam,this.vp,sx,sy));
                if(hit) {
                    const r=magneticZone(hit.box,hit.edge,12);
                    move(this._magneticHint,{x:r.x,y:r.y,width:r.w,height:r.h},MOTION.feedback);
                    if(!this._magneticHint.visible)this._magneticHint.opacity=0;
                    this._magneticHint.show();move(this._magneticHint,{opacity:255},MOTION.feedback);
                    this._tileLayer.set_child_above_sibling(this._magneticHint,null);
                }else {
                    // between two apps of Running apps: a thin mark where it will go (the others make room on drop)
                    const spot=this._reorderSpot(p.tile.metaWindow,Cam.toWorld(this.cam,this.vp,sx,sy));
                    if(spot) {
                        move(this._magneticHint,{x:spot.x,y:spot.y,width:spot.w,height:spot.h},MOTION.feedback);
                        if(!this._magneticHint.visible)this._magneticHint.opacity=0;
                        this._magneticHint.show();move(this._magneticHint,{opacity:255},MOTION.feedback);
                        this._tileLayer.set_child_above_sibling(this._magneticHint,null);
                    }else this._magneticHint.hide();
                }
            }
            else this.setCamera(Cam.pan(this.cam, sx - p.lx, sy - p.ly));
            p.lx = sx; p.ly = sy;
        }
        return Clutter.EVENT_STOP;
    }

    _onRelease(e) {
        const p = this._press;
        if (!p) return Clutter.EVENT_PROPAGATE;
        this._endDrag();
        const [sx, sy] = this._local(e);
        if (p.moved && p.mode === 'tile') {
            p.tile.remove_style_pseudo_class('dragged');
            const [x,y]=e.get_coords();
            if(!this._opts.transfer?.(p.tile.metaWindow,{x,y}))this.dropTileAt(p.tile, Cam.toWorld(this.cam, this.vp, sx, sy));
        } else if (!p.moved && p.button === Clutter.BUTTON_PRIMARY) {
            if (p.tile) this.close(p.tile.metaWindow);
            else if (p.dot) this.growDot(p.dot.metaWindow);
            else if (p.card) {
                const b = p.card.buttonAt(p.hit);
                if (b) this.cardAction(p.card, b.cardAction);
                else this.openCard(p.card);
            } else if (p.cardDot) {
                this.growCardDot(p.cardDot.cardId);
            }
        }
        if(p.mode!=='tile')this._flushRelayout();
        return Clutter.EVENT_STOP;
    }

    magneticTargetAt(w,point) {
        if(!this._opts.magnetic)return null;
        const available=new Set(this._opts.magnetic()?.windows()??[]);
        if(!available.has(w))return null;
        const targets=[];
        for(const g of this.groups) {
            if(g.magneticGroup) {
                const other=g.windows.find(x=>x!==w&&available.has(x));
                const box=g.windows.filter(x=>x!==w).reduce((b,x)=>Cam.union(b,this.tiles.get(x)?.visualBox()),null);
                if(other&&box)targets.push({window:other,box});
            }else for(const other of g.windows) {
                const box=this.tiles.get(other)?.visualBox();
                if(other!==w&&box&&available.has(other))targets.push({window:other,box});
            }
        }
        return magneticTarget(point,targets,24/this.cam.k);
    }

    // Attach on a magnetic target; dropping away from companions separates a member.
    dropTileAt(tile, pt) {
        const w = tile.metaWindow;
        const to = this.layout && regionAt(this.layout, pt.x, pt.y);
        const from = this.layout?.tiles[winId(w)]?.region;
        const sets=this._opts.magnetic?.(),group=sets?.forWindow(w);
        const target=this.magneticTargetAt(w,pt);
        if(this._opts.debug)console.log(`stage-world: magnetic: canvas drop of ${JSON.stringify(w.get_title()?.slice(0,40))} ${target?`onto ${JSON.stringify(target.window.get_title()?.slice(0,40))} ${target.edge}`:`on no target (${from} -> ${to})`}`);
        if(target&&sets) {
            sets.attach(w,target.window,target.edge).catch(e=>{
                showOsd(null,e.message,null,null);this.relayout(0);
            });
            return;
        }
        const spot=this._reorderSpot(w,pt);
        if(spot&&this._opts.places?.moveApp?.(spot.app,spot.before)) {
            this._usage('reorder', {app: spot.app, before: spot.before});
            this.emit('regrouped');
            this.relayout(RELAYOUT_MS);
            return;
        }
        if(group&&to!==from) sets.remove(w,{why:'dropped away from its companions'});
        if (to && to !== from && this._opts.places?.assign(w, to)) {
            this._usage('regroup', {app: appIdOf(w), from, to});
            this.emit('regrouped');
        }
        this.relayout(RELAYOUT_MS);
    }

    // the user, 16 Dec: "user drag app and want to put between some other app then other apps move to right then apps
    // number update". A window of an app place dropped in the Running apps row, outside its own place, takes its
    // app there: {app, before (null: the end), x, y, w, h (the mark in the gap)}, or null.
    _reorderSpot(w,pt) {
        const L=this.layout,R=L?.runningApps,from=L?.tiles[winId(w)]?.region;
        if(!R||!from||!from.startsWith('app:'))return null;
        if(pt.y<R.y-160||pt.y>R.y+R.h+160||pt.x<R.x-600||pt.x>R.x+R.w+600)return null;
        const own=L.regions[from];
        if(own&&pt.x>=own.x&&pt.x<=own.x+own.w)return null;   // still over its own place: nothing moves
        const appOf=g=>g.magneticGroup?(g.magneticGroup.anchor??g.appIds?.[0]):g.app;
        const me=this.groups.find(g=>g.id===from),app=me&&appOf(me);
        const others=this.groups.filter(g=>isAppPlace(g.id)&&g.id!==from&&L.regions[g.id])
            .map(g=>({app:appOf(g),...L.regions[g.id]})).filter(o=>o.app&&o.app!==app);
        if(!app||!others.length)return null;
        const before=dropBefore(others,pt.x),sorted=[...others].sort((a,b)=>a.x-b.x);
        const i=before==null?sorted.length:sorted.findIndex(o=>o.app===before);
        const left=sorted[i-1],right=sorted[i];
        const gx=left&&right?(left.x+left.w+right.x)/2:right?right.x-60:left.x+left.w+60;
        const k=Math.max(this.cam?.k??1,0.05),bw=6/k;
        return {app,before,x:gx-bw/2,y:R.y,w:bw,h:R.h};
    }

    // A dot grows back into a tile where it is.
    growDot(w) {
        this._usage('grow', {app: appIdOf(w)});
        this._opts.places?.grow(w);
        this.relayout(RELAYOUT_MS);
    }

    _endDrag() {
        this._magneticHint.hide();
        if (this._press?.moved && this._press.mode === 'tile') this._press.tile.remove_style_pseudo_class('dragged');
        this._press = null;
        if (this._dragGrab) {
            this._dragGrab.dismiss();
            this._dragGrab = null;
        }
    }

    _selectTile(t) {
        this._selected?.setSelected(false);
        this._selected = t ?? null;
        this._selected?.setSelected(true);
    }

    // Arrow keys move the selection to the nearest tile that way; the camera follows when it leaves the view.
    _moveSelection(dx, dy) {
        const tiles = [...this.cards.values(), ...this.tiles.values()].filter(t => t.geom);
        if (!tiles.length) return;
        const cur = this._selected?.geom;
        if (!cur) {
            this._selectTile(tiles[0]);
            return;
        }
        const c = g => ({x: g.x + g.w / 2, y: g.y + g.h / 2});
        const o = c(cur);
        let best = null, bestScore = Infinity;
        for (const t of tiles) {
            if (t === this._selected) continue;
            const p = c(t.geom), vx = p.x - o.x, vy = p.y - o.y;
            const along = vx * dx + vy * dy;
            if (along <= 1) continue;
            const across = Math.abs(vx * dy - vy * dx);
            const score = along + 2 * across;
            if (score < bestScore) { bestScore = score; best = t; }
        }
        if (!best) return;
        this._selectTile(best);
        this._follow(best);
    }

    // Tab and Shift+Tab step through everything in reading order (place by place), the camera flying to each.
    _stepSelection(dir) {
        const all = [...this.cards.values(), ...this.tiles.values()].filter(t => t.geom);
        if (!all.length) return;
        const regions = this.layout?.regions ?? {};
        const ids = readingOrder(all.map((t, i) => ({id: i, x: t.geom.x, y: t.geom.y, region: regions[t.geom.region]})));
        const order = ids.map(i => all[i]);
        const at = order.indexOf(this._selected);
        const next = order[at < 0 ? (dir > 0 ? 0 : order.length - 1) : (at + dir + order.length) % order.length];
        this._selectTile(next);
        this._follow(next, true);
    }

    // The camera follows the selection when it leaves the view (or always, for Tab: it flies to each).
    _follow(t, always = false) {
        const vis = Cam.visibleBox(this.cam, this.vp);
        const g = t.geom;
        if (always || g.x < vis.x || g.y < vis.y || g.x + g.w > vis.x + vis.w || g.y + g.h > vis.y + vis.h)
            this.flyTo({...this.cam, x: g.x + g.w / 2, y: g.y + g.h / 2}, FLIGHT_MS * 0.6);
    }

    _onKey(e) {
        if (!this.isOpen) return Clutter.EVENT_PROPAGATE;
        const sym = e.get_key_symbol();
        if(sym===Clutter.KEY_Escape&&this._press) {
            const tile=this._press.tile;this._endDrag();
            if(tile?.geom)tile.setGeometry(tile.geom);
            return Clutter.EVENT_STOP;
        }
        const superHeld = (e.get_state() & (Clutter.ModifierType.MOD4_MASK | Clutter.ModifierType.SUPER_MASK)) !== 0;
        if (superHeld && (sym === Clutter.KEY_Left || sym === Clutter.KEY_Right) && this._opts.onStep) {
            this._opts.onStep(sym === Clutter.KEY_Right ? 1 : -1);
            return Clutter.EVENT_STOP;
        }
        switch (sym) {
        case Clutter.KEY_Escape:
            if (this._top.panelOpen) {this._top.closePanels(); return Clutter.EVENT_STOP;}
            if (this.collapseCard()) return Clutter.EVENT_STOP;
            if (this.answer) {this.showAnswer(null); return Clutter.EVENT_STOP;}
            // back to the default home; from there Stage home, then the whole world
            if (this._place === this.defaultPlace() && this._place !== 'home') this.flyHome();
            else if (this._place === 'home') this.flyAll();
            else this.flyDefault();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Return: case Clutter.KEY_KP_Enter: case Clutter.KEY_space:
            if (this._selected?.cardId) this.openCard(this._selected);
            else if (this._selected) this.close(this._selected.metaWindow);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Left: this._moveSelection(-1, 0); return Clutter.EVENT_STOP;
        case Clutter.KEY_Right: this._moveSelection(1, 0); return Clutter.EVENT_STOP;
        case Clutter.KEY_Up: this._moveSelection(0, -1); return Clutter.EVENT_STOP;
        case Clutter.KEY_Down: this._moveSelection(0, 1); return Clutter.EVENT_STOP;
        case Clutter.KEY_Tab: case Clutter.KEY_KP_Tab: case Clutter.KEY_ISO_Left_Tab: case Clutter.KEY_F6:
            if (e.get_state() & (Clutter.ModifierType.MOD1_MASK | Clutter.ModifierType.SUPER_MASK |
                Clutter.ModifierType.CONTROL_MASK)) return Clutter.EVENT_PROPAGATE;
            this._stepSelection(sym === Clutter.KEY_ISO_Left_Tab || e.get_state() & Clutter.ModifierType.SHIFT_MASK ? -1 : 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_plus: case Clutter.KEY_equal: case Clutter.KEY_KP_Add:
            this.zoomBy(1.25); return Clutter.EVENT_STOP;
        case Clutter.KEY_minus: case Clutter.KEY_KP_Subtract:
            this.zoomBy(1 / 1.25); return Clutter.EVENT_STOP;
        case Clutter.KEY_Home: case Clutter.KEY_0:
            this.flyHome(); return Clutter.EVENT_STOP;
        }
        // typing searches: the composer opens over the world with the letter (the world stays until a result
        // is chosen)
        const ch = e.get_key_unicode();
        const mods = e.get_state() & (Clutter.ModifierType.CONTROL_MASK | Clutter.ModifierType.MOD1_MASK |
            Clutter.ModifierType.SUPER_MASK | Clutter.ModifierType.MOD4_MASK);
        if (ch && !mods && GLib.unichar_isprint(ch) && this._opts.onType?.(ch))
            return Clutter.EVENT_STOP;
        if (ch && !mods && GLib.unichar_isprint(ch) && this._opts.onSearch) {
            this._opts.onSearch(ch);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _teardown() {
        St.Settings.get().disconnectObject(this);
        this._stopAnim();
        if (this._detailId) global.compositor.get_laters().remove(this._detailId);
        this._detailId = 0;
        if (this._relayoutId) GLib.source_remove(this._relayoutId);
        this._relayoutId = 0;
        if (this._textId) GLib.source_remove(this._textId);
        this._textId = 0;
        if (this._grab) Main.popModal(this._grab);
        this._grab = null;
        this._endDrag();
        global.display.disconnectObject(this);
    }
});

// Focus a window like GNOME's overview does (switching workspace when needed).
export function activate(win) {
    Main.wm._stageQuietUntil = Date.now() + 600;   // the lens has landed on it: no second animation from GNOME
    const time = global.get_current_time();
    const ws = win.get_workspace();
    if (ws && ws !== global.workspace_manager.get_active_workspace()) ws.activate_with_focus(win, time);
    else win.activate(time);
}
