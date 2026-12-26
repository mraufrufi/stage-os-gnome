// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Now: controls, modes and time, opened from the clock on the date pill, Alt+V, or GNOME's quick settings key
// (Super+S). Notifications left Now on 11 Dec: they have their own panel from the bell beside the clock
// (now/notifications.js), which GNOME's Super+V opens.
//
// Two columns, as the user's design of 11 Dec: on the left the mode, then GNOME's quick settings grid (sound,
// brightness, network, Bluetooth, power mode, night light, other extensions' toggles); on the right what is not
// usual, the apps playing sound, and time (Day, Week, Month with GNOME's calendar, the day's events, world clocks and
// weather). The pieces inside are GNOME's own, moved in while Stage OS is on, so everything is real. Every move
// registers the step that puts it back.
import {VERTICAL} from '../compat.js';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import {AppVolumes} from './apps-volume.js';
import {NowMedia} from './media.js';
import {InUse} from './inuse.js';
import {NotUsual} from './usual.js';
import {BalancedDevices} from './devices.js';
import {reveal} from '../motion.js';
import {displayUiRatio} from '../display-ui.js';
import {PopupAnimation} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as MessageList from 'resource:///org/gnome/shell/ui/messageList.js';

import {batteryPill, dayStrip, nowTitle, startOfDay, weekDays, weekRange} from '../lib/now.js';
import {CalendarButton, gnomeEvents} from './calendar.js';
import {NotificationsButton} from './notifications.js';
import {Banner} from './banner.js';
import {addonOn} from '../lib/settings.js';
import {MODES, MODE_IDS} from '../lib/focus.js';
import {guard} from '../lib/guard.js';
import {_, fmt, ngettext} from '../lib/i18n.js';

// GNOME's status icons that show what is usual (always there, or there most of the day). They stay out of the
// pill: Now shows only what is not usual (Stage OS design, "battery only when low"). Everything else GNOME or
// another extension puts there (camera, microphone, screen sharing, location, Do Not Disturb, airplane mode,
// unsafe mode, other extensions' icons) moves into the pill as it is.

// the one icon on Now's button (two sliders)
const NOW_ICON = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_child('icons/now-symbolic.svg');
const INVOXITY_MARK = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_child('icons/invoxity.svg');

// Shown elsewhere in the bar while Stage OS is on: the privacy lights (camera, microphone, location, screen) and
// the focus chip (Do Not Disturb). They stay out of the pill too.
const ELSEWHERE = ['_camera', '_volumeInput', '_location', '_remoteAccess', '_doNotDisturb'];
const USUAL = [...ELSEWHERE, '_system', '_volumeOutput', '_brightness', '_network', '_bluetooth', '_nightLight', '_darkMode',
    '_backlight', '_powerProfiles', '_thunderbolt', '_autoRotate'];

const STRIP_W = 352;   // the time strip's width (logical px): the right column
const BODY_MIN = 180;
const BODY_LEAST = 110;

const toDate = dt => new Date(dt.to_unix() * 1000);

export const NowButton = GObject.registerClass(
class StageNowButton extends PanelMenu.Button {
    _init() {
        // Translators: the name of Stage OS's panel of controls, modes and time (GNOME's quick settings and more)
        super._init(0.5, _('Now'), false);
        this.add_style_class_name('stage-now-button');
        this.accessible_name = _('Now: controls and modes');

        this.pill = new St.BoxLayout({style_class: 'stage-pill', y_align: Clutter.ActorAlign.CENTER});
        this.add_child(this.pill);
        this.lights = new St.BoxLayout({style_class: 'stage-pill-lights', y_align: Clutter.ActorAlign.CENTER});
        this.unseen = new St.Bin({style_class: 'stage-pill-unseen', y_align: Clutter.ActorAlign.CENTER});
        this.battery = new St.BoxLayout({style_class: 'stage-pill-battery', visible: false,
            y_align: Clutter.ActorAlign.CENTER});
        // the percentage, only when the battery is low (its icon is with Wi-Fi and sound)
        this.batteryLabel = new St.Label({y_align: Clutter.ActorAlign.CENTER});
        this.battery.add_child(this.batteryLabel);
        // one icon for Now (19 Dec 2026, the user's compact bar: Wi-Fi, sound and battery are inside Now, not three
        // icons on the bar); the time beside it opens the calendar
        this.status = new St.BoxLayout({style_class: 'stage-pill-status', y_align: Clutter.ActorAlign.CENTER});
        this.icon = new St.Icon({gicon: new Gio.FileIcon({file: NOW_ICON}), style_class: 'system-status-icon stage-now-icon'});
        this.status.add_child(this.icon);
        for (const a of [this.lights, this.unseen, this.status, this.battery]) this.pill.add_child(a);
        // only the one icon shows (19 Dec, the user: "this is taking more width, the icon should be in the centre"):
        // GNOME's other status lights and the unseen mark kept their places and gaps, empty or not; the bell shows
        // what is unseen
        this.lights.visible = false;
        this.unseen.visible = false;
        for (const a of [this.lights, this.unseen]) a.connect('notify::visible', () => {if (a.visible) a.visible = false;});

        this.menu.box.add_style_class_name('stage-now');
        this.panel = new NowPanel(this);
        this.panel._delegate = this;   // like GNOME's date menu: some PopupMenu code looks for it
        this.menu.box.add_child(this.panel);
    }

    vfunc_scroll_event(event) {
        // scroll on the pill: sound up or down, through GNOME's own volume indicator
        const v = Main.panel.statusArea.quickSettings?._volumeOutput;
        if (v?._handleScrollEvent && v._output) return v._handleScrollEvent(v._output, event);
        return Clutter.EVENT_PROPAGATE;
    }
});

const NowPanel = GObject.registerClass(
class StageNowPanel extends St.BoxLayout {
    _init(button) {
        super._init({style_class: 'stage-now-panel', ...VERTICAL,
            accessible_name: _('Now')});
        this._button = button;

        const head = new St.BoxLayout({style_class:'stage-now-head'});
        const heading = new St.BoxLayout({...VERTICAL,x_expand:true,style_class:'stage-now-heading'});
        heading.add_child(new St.Label({text:_('Now'),style_class:'stage-now-title'}));
        this.date = new St.Label({style_class:'stage-now-date'});heading.add_child(this.date);head.add_child(heading);
        const close = new St.Button({style_class:'stage-now-close',accessible_name:_('Close Now'),can_focus:true,
            y_align:Clutter.ActorAlign.CENTER,child:new St.Icon({icon_name:'window-close-symbolic',icon_size:16})});
        close.connect('clicked',guard('now/now', ()=>button.menu.close()));head.add_child(close);this.add_child(head);

        // ---- design C: happening now first, then the mode, then the device; no calendar ----
        const col = this.col = new St.BoxLayout({style_class: 'stage-now-col', ...VERTICAL, x_expand: true});
        // Translators: section captions in Now, in capitals where the language has them
        this.happeningTitle = new St.Label({text: _('HAPPENING NOW'), style_class: 'stage-now-section'});
        col.add_child(this.happeningTitle);
        // what apps are using right now: screen recording or sharing, microphone, camera, location (Stop)
        this.inUse = new InUse();
        col.add_child(this.inUse);
        // settings that are not as usual (filled when Stage OS comes on)
        this.notUsualSlot = new St.BoxLayout({...VERTICAL, style_class: 'stage-now-usual-slot'});
        col.add_child(this.notUsualSlot);
        // what is playing: each media player with previous / play-pause / next (a click on it brings it forward)
        this.media = new NowMedia({onRaise: () => button.menu.close()});
        col.add_child(this.media);
        // every app playing sound, with its own slider and mute
        this.appVolumes = new AppVolumes();
        col.add_child(this.appVolumes);
        // Translators: a section caption in Now (the focus mode: Normal, Do not disturb, Work, …)
        col.add_child(new St.Label({text: _('MODE'), style_class: 'stage-now-section'}));
        this.modesSlot = new St.BoxLayout({style_class: 'stage-now-modes', ...VERTICAL, x_expand: true});
        col.add_child(this.modesSlot);
        // Translators: a section caption in Now (sound, brightness, Wi-Fi, Bluetooth: this computer's controls)
        col.add_child(new St.Label({text: _('DEVICE'), style_class: 'stage-now-section'}));
        // GNOME's quick settings grid and the layer its menus open in (sliders, buttons, the system row last)
        this.controls = new St.Widget({style_class: 'quick-settings stage-now-qs', layout_manager: new Clutter.BinLayout(),
            x_expand: true});
        const inner = this._controlsInner = new St.BoxLayout({...VERTICAL});
        inner.add_child(this.controls);
        this.details = new St.BoxLayout({...VERTICAL,style_class:'quick-settings stage-device-details',visible:false});
        inner.add_child(this.details);
        col.add_child(inner);
        this.controlsScroll = new St.ScrollView({style_class: 'stage-now-controls vfade', child: col,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true, y_expand: true});
        const body = this.body = new St.BoxLayout({style_class: 'stage-now-body', ...VERTICAL});
        body.add_child(this.controlsScroll);
        this.add_child(body);
        // (the names of the two columns of 11 Dec morning, for code and tests that knew them)
        this.left = this.side = col;
        this.sideScroll = this.controlsScroll;
        // the caption shows only when something is happening
        this._syncHappening = () => {
            this.happeningTitle.visible = [this.inUse, this.notUsual, this.media, this.appVolumes].some(a => a?.visible);
        };
        for (const a of [this.inUse, this.media, this.appVolumes]) a.connect('notify::visible', guard('now/now', () => this._syncHappening()));
        this._syncHappening();
    }

    // The mode: Normal, Do not disturb and Work as chips, the current one if it is another, and More for all eight.
    // More opens them here, in Now, as chips of the same kind (11 Dec, the user: the floating "Choose a mode" popup did
    // not look good); a quiet line under them says what the current mode does. Returns its way back.
    addFocusRow(row) {
        this.modesSlot.add_child(row);
        this.focusRow = row;
        row.selector.visible = false;
        // rows of chips (a flow layout gave them no height): one row closed, three of three open
        const chips = this.modeChips = new St.BoxLayout({style_class: 'stage-mode-chip-rows', ...VERTICAL, x_expand: true});
        const rows = [0, 1, 2].map(() => {
            const r = new St.BoxLayout({style_class: 'stage-mode-chips'});
            chips.add_child(r);
            return r;
        });
        this.modesSlot.add_child(chips);
        const line = this.modeLine = new St.Label({style_class: 'stage-mode-line', x_expand: true});
        line.clutter_text.line_wrap = true;
        this.modesSlot.add_child(line);
        let chipsGone = false, open = false, lineGone = false;
        line.connect('destroy', guard('now/now', () => {lineGone = true;}));
        chips.connect('destroy', guard('now/now', () => {chipsGone = true;}));
        // Translators: the focus modes, on chips in Now
        const NAMES = {off: _('Normal'), dnd: _('Do not disturb'), work: _('Work'), meeting: _('Meeting'), presenting: _('Presenting'),
            travel: _('Travel'), sleep: _('Sleep'), prayer: _('Prayer')};
        const chip = (text, id) => {
            const b = new St.Button({label: text, style_class: 'stage-mode-chip', can_focus: true,
                // Translators: a mode's chip in Now, read out: {mode} (Work) and what it does, {description}
                accessible_name: id ? fmt(_('Mode: {mode}. {description}'), {mode: _(MODES[id]?.label) ?? text, description: _(MODES[id]?.sub ?? '')}) : text});
            b.focusMode = id;
            // a choice folds the list back: the chosen mode shows as its chip
            b.connect('clicked', guard('now/now', () => {row._focus?.()?.set(b.focusMode); if (open) {open = false; sync();}}));
            rows[0].add_child(b);
            return b;
        };
        const quick = [chip(NAMES.off, 'off'), chip(NAMES.dnd, 'dnd'), chip(NAMES.work, 'work')];
        const other = chip('', null);
        const rest = MODE_IDS.filter(id => !['off', 'dnd', 'work'].includes(id)).map(id => chip(NAMES[id] ?? id, id));
        // Translators: the chip after the modes in Now that shows them all (then Less folds them)
        const more = new St.Button({label: _('More'), style_class: 'stage-mode-chip more', can_focus: true,
            accessible_name: _('More modes')});
        more.connect('clicked', guard('now/now', () => {open = !open; sync();}));
        rows[0].add_child(more);
        this.modeMore = more;
        const sync = () => {
            if (chipsGone) return;
            const mode = row._focus?.()?.mode ?? 'off';
            for (const b of [...quick, ...rest]) {
                if (b.focusMode === mode) b.add_style_pseudo_class('checked'); else b.remove_style_pseudo_class('checked');
            }
            // where each chip goes: closed, the first row only; open, three rows of three, Less last
            const place = (b, r) => {
                if (b.get_parent() !== rows[r]) {b.get_parent()?.remove_child(b); rows[r].add_child(b);}
                else rows[r].set_child_at_index(b, rows[r].get_n_children() - 1);
            };
            const order = open ? [[...quick], rest.slice(0, 3), [...rest.slice(3), more]] : [[...quick, other, more], [], [...rest]];
            order.forEach((list, r) => list.forEach(b => place(b, r)));
            if (open) place(other, 0);
            for (const b of rest) b.visible = open;
            rows[1].visible = rows[2].visible = open;
            // closed: a mode beyond the three shows as its own chip, so the current one is always in sight
            other.visible = !open && !quick.some(b => b.focusMode === mode);
            other.focusMode = mode;
            other.label = NAMES[mode] ?? row.label.text;
            other.add_style_pseudo_class('checked');
            more.label = open ? _('Less') : _('More');
            // Now grows to hold the open modes (and shrinks back): Device moves down, nothing overlaps
            if (!this._fitId) this._fitId = GLib.idle_add(GLib.PRIORITY_DEFAULT, guard('now/now', () => {
                this._fitId = 0;
                if (!chipsGone && this._button.menu.isOpen) this.fit();
                return GLib.SOURCE_REMOVE;
            }));
            more.accessible_name = open ? _('Fewer modes') : _('More modes');
            if (!lineGone) line.text = _(MODES[mode]?.sub ?? '');
        };
        this.modesOpen = () => open;
        // one chip per mode, in the modes' order (the tests and keyboard reach them here)
        this.modeButtons = MODE_IDS.map(id => [...quick, ...rest].find(b => b.focusMode === id)).filter(Boolean);
        // Escape closes Now (GNOME's menu manager hears it first, on the menu itself); the modes fold with it
        this.closeModes = () => {if (open) {open = false; sync();}};
        const rowSync = row.sync.bind(row);
        row.sync = () => {rowSync(); sync();};
        sync();
        this._button.menu.connectObject('open-state-changed',guard('now/now', (m,isOpen)=>{if(!isOpen){row.menu.close(false);this.closeModes?.();}}),row);
        // Now goes with the bar when a setting rebuilds it, and the row with it
        let gone = false;
        row.connect('destroy', guard('now/now', () => {
            gone = true;
        }));
        return () => {
            this.focusRow = null;
            this.modeChips = null;
            this.modeLine = null;
            this.closeModes = null;
            if (!chipsGone) chips.destroy();
            if (!lineGone) line.destroy();
            if (!gone) row.destroy();
        };
    }

    // (Day / Week / Month left Now with design C; kept so older callers do no harm)
    show() {
        if (this._button.menu?.isOpen) this.fit();
    }

    // As tall as it needs (no scrolling), up to what the screen has room for (a 1366x768 screen too); then it
    // scrolls.
    fit() {
        const [, need] = this.col.get_preferred_height(388);
        const index=this._button._now?.monitorIndex??Main.layoutManager.primaryIndex;
        const monitor = Main.layoutManager.monitors[index];
        let room = need;
        if (monitor) {
            const area = Main.layoutManager.getWorkAreaForMonitor(index);
            const [, whole] = this.get_preferred_height(this.width || -1);
            room = area.height - 56 - (whole - this.body.height);   // the gap to the bar and the edge
        }
        this.body.height = Math.max(BODY_LEAST, Math.min(Math.ceil(need), room));
    }
});

// Puts Now in the bar and GNOME's pieces in Now. u: the takeover's undo stack.
export class Now {
    constructor({undo, settings, wallClock}) {
        this._u = undo;
        this._settings = settings;
        this._wallClock = wallClock;
        // where the strip's events come from (tests swap this): GNOME's calendar server, as GNOME's calendar shows
        this.getEvents = (b, e) => Main.panel.statusArea.dateMenu?._eventSource?.getEvents(b, e) ?? [];
    }

    // an actor's parent gets its children back in the same order (call before moving any of them out)
    // Design A (12 Dec): screenshot, settings, lock and power as one group beside the battery. GNOME's own buttons
    // move into it (their menus and actions stay theirs) and go back to their places when Now goes.
    _groupActions(sys, u) {
        const box = sys.get_first_child?.();
        if (!(box instanceof St.BoxLayout)) return;
        const buttons = box.get_children().filter(c => c.has_style_class_name?.('icon-button'));
        if (!buttons.length) return;
        const places = buttons.map(b => [b, box.get_children().indexOf(b)]);
        const group = new St.BoxLayout({style_class: 'stage-now-actions', y_align: Clutter.ActorAlign.CENTER});
        box.insert_child_at_index(group, places[0][1]);
        for (const b of buttons) {
            box.remove_child(b);
            group.add_child(b);
        }
        // Stage OS's own Settings, beside GNOME's (19 Dec, the user: "add that setting here so the user can open the
        // Stage OS settings window from here"): the Invoxity mark, so the two gears are not mistaken for each other
        const stage = this.stageSettingsButton = new St.Button({style_class: 'icon-button stage-now-stage-settings', can_focus: true,
            reactive: true, track_hover: true, accessible_name: _('Stage OS Settings'),
            child: new St.Icon({gicon: new Gio.FileIcon({file: INVOXITY_MARK}), icon_size: 16})});
        stage.connect('clicked', guard('now/now', () => {
            this.button?.menu?.close();
            this.onStageSettings?.();
        }));
        group.insert_child_at_index(stage, Math.min(2, group.get_n_children()));
        u.push(() => {
            const back = places.filter(([b]) => b.get_parent() === group);
            for (const [b] of back) group.remove_child(b);
            stage.destroy();
            this.stageSettingsButton = null;
            group.destroy();
            for (const [b, at] of back) box.insert_child_at_index(b, Math.min(at, box.get_n_children()));
        }, 'screenshot, settings, lock and power back in their row');
    }

    _keepOrder(parent) {
        if (!parent) return;
        const kids = parent.get_children();
        const gone = new Set();
        for (const k of kids) k.connectObject('destroy', guard('now/now', () => gone.add(k)), this);
        this._u.push(() => {
            kids.forEach((k, i) => {
                if (gone.has(k)) return;
                k.disconnectObject(this);
                const now = k.get_parent();
                if (now !== parent) {
                    now?.remove_child(k);
                    parent.insert_child_at_index(k, Math.min(i, parent.get_n_children()));
                } else if (parent.get_children().indexOf(k) !== i) {
                    parent.set_child_at_index(k, Math.min(i, parent.get_n_children() - 1));
                }
            });
        }, `order of ${parent.name || parent.style_class || parent.constructor.name}`);
    }

    // Keeps an actor shown (or hidden) while Stage OS is on, whoever else sets it. Off gives it the visibility the
    // others last asked for (so an extension that changed its mind meanwhile gets what it wanted).
    _hold(actor, visible, what) {
        let wanted = actor.visible, mine = false, gone = false;
        const set = () => {
            mine = true;
            actor.visible = visible;
            mine = false;
        };
        actor.connectObject(
            'notify::visible', guard('now/now', () => {
                if (mine) return;
                wanted = actor.visible;
                if (actor.visible !== visible) set();
            }),
            'destroy', guard('now/now', () => { gone = true; }),
            this);
        set();
        this._u.push(() => {
            if (gone) return;
            actor.disconnectObject(this);
            actor.visible = wanted;
        }, what);
    }

    _move(actor, to, index = -1) {
        actor.get_parent()?.remove_child(actor);
        if (index < 0) to.add_child(actor);
        else to.insert_child_at_index(actor, index);
    }

    apply() {
        const u = this._u, panel = Main.panel;
        const qs = panel.statusArea.quickSettings, dm = panel.statusArea.dateMenu;

        this._holdBanners(u);
        // GNOME places quick settings' submenus with two offsets it measures only when the grid moves while shown.
        // Now takes the grid while the menu is closed, so at off GNOME would measure a hidden grid (0): keep its
        // values and give them back (pushed first, so it runs last), again after GNOME's own late measure.
        const qsOffsets = (qs?.menu?._overlay?.get_constraints() ?? [])
            .filter(c => c instanceof Clutter.BindConstraint && c.coordinate <= Clutter.BindCoordinate.Y)
            .map(c => [c, c.offset]);
        if (qsOffsets.length) u.push(() => {
            const put = () => { for (const [c, o] of qsOffsets) c.offset = o; return GLib.SOURCE_REMOVE; };
            put();
            global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, put);
        }, 'quick settings submenu offsets');
        const button = this.button = new NowButton();
        button._now = this;
        panel.addToStatusArea('stage-now', button, panel._rightBox.get_n_children(), 'right');
        u.push(() => {
            button.menu.close(false);
            button.destroy();
        }, 'now');
        const p = button.panel;
        const pointer=button.menu._boxPointer,now=this;
        if(pointer?._reposition)u.patch(pointer,'_reposition',before=>function(box){
            before.call(this,box);now._fitDisplayPopup(this,box);
        },'Now fits the selected display');
        u.push(()=>pointer?.set_scale(1,1),'Now popup scale');
        // only what isn't usual, at the top of the controls (it goes with the panel); read again each time Now opens
        if (this._settings.settings_schema.has_key('usual')) {
            p.notUsual = new NotUsual(this._settings);
            p.notUsualSlot.add_child(p.notUsual);
            p.notUsual.connect('notify::visible', guard('now/now', () => p._syncHappening()));
            p._syncHappening();
            button.menu.connect('open-state-changed', guard('now/now', (m, open) => {
                if (open) p.notUsual?.sync();
            }));
            p.notUsual.sync();
        }
        // GNOME's two menus close before their insides move (one may be open as Stage OS comes on)
        qs?.menu?.close(false);
        dm?.menu?.close(false);

        // ---- notifications: their own panel from the bell beside the clock (GNOME's list stays in its menu) ----
        const bell = this.bell = new NotificationsButton(this);
        panel.addToStatusArea('stage-notifications', bell, Math.max(0, panel._rightBox.get_children().indexOf(button.container)), 'right');
        u.push(() => {
            bell.menu.close(false);
            bell.destroy();
        }, 'notifications');
        // ---- Stage OS's own banner, above the bar on the bell (18 Dec): GNOME's are held while it is on ----
        this._stageBanners = true;
        Main.messageTray.bannerBlocked = true;
        const banner = this.banner = new Banner({bell, blocked: () => !!this._bannersBlocked});
        u.push(() => {
            banner.destroy();
            this.banner = null;
            this._stageBanners = false;
            // what GNOME queued while held is old now (it is in the list): GNOME starts afresh, nothing pops up at off
            const tray = Main.messageTray;
            try {
                if (Array.isArray(tray._notificationQueue) && tray._notificationQueue.length) {
                    tray._notificationQueue.splice(0);
                    tray.emit('queue-changed');
                }
            } catch {}
            tray.bannerBlocked = !!this._bannersBlocked;
        }, 'Stage OS banners');
        // ---- the calendar, from the time just before Now's button (19 Dec 2026) ----
        const cal = this.calendar = new CalendarButton(this._wallClock, this.calendarSource ?? gnomeEvents());
        panel.addToStatusArea('stage-calendar', cal, Math.max(0, panel._rightBox.get_children().indexOf(button.container)), 'right');
        u.push(() => {
            cal.menu.close(false);
            cal.destroy();
            this.calendar = null;
        }, 'calendar');
        // one of them open at a time
        const menus = [bell.menu, button.menu, cal.menu];
        for (const m of menus) {
            m.connectObject('open-state-changed', guard('now/now', (o, open) => {
                if (open) for (const other of menus) if (other !== m) other.close(false);
            }), this);
        }
        u.push(() => {bell.menu.disconnectObject(this);cal.menu.disconnectObject(this);}, 'one panel at a time');
        // the bell stays right beside the clock, whatever chips are added to the bar later
        const right = panel._rightBox;
        const beside = () => {
            // bell, system monitor, time, Now: the time right before Now's button
            let last = button.container;
            if (cal.container.get_parent() === right && button.container.get_parent() === right) {
                const k = right.get_children();
                if (k[k.indexOf(button.container) - 1] !== cal.container) right.set_child_below_sibling(cal.container, button.container);
                last = cal.container;
            }
            // the system monitor on the bar sits between the bell and the time
            const sys = right.get_children().find(k => k.get_first_child?.()?.has_style_class_name?.('stage-sys-button'));
            if (sys && last.get_parent() === right) {
                const k = right.get_children();
                if (k[k.indexOf(last) - 1] !== sys) right.set_child_below_sibling(sys, last);
            }
            const kids = right.get_children(), next = sys ?? last;
            const i = kids.indexOf(next);
            if (i > 0 && kids[i - 1] !== bell.container && bell.container.get_parent() === right)
                right.set_child_below_sibling(bell.container, next);
        };
        let besideId = 0;
        this.placeBell = () => beside();
        right.connectObject('child-added', guard('now/now', () => {
            besideId ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, guard('now/now', () => {besideId = 0; beside(); return GLib.SOURCE_REMOVE;}));
        }), this);
        u.push(() => {right.disconnectObject(this); if (besideId) GLib.source_remove(besideId); besideId = 0;}, 'the bell beside the clock');

        // ---- controls: GNOME's quick settings grid with its menus' layer ----
        const qm = qs?.menu;
        if (qm?._grid && qm._overlay) {
            const grid = qm._grid, overlay = qm._overlay;
            const styled = new Set(), rowStates=[];
            // Restore as one batch after GNOME's grid has returned to its own menu, avoiding repeated restyles.
            u.push(()=>{
                for(const s of rowStates) {
                    if(s.gone())continue;
                    s.item.disconnect(s.destroyId);
                    if(s.item.get_parent()===grid)s.meta.column_span=s.span;
                    s.item.remove_style_class_name('stage-device-row');
                    s.item.remove_style_class_name('stage-device-menu');
                }
            },'device rows restored');
            const styleControl = item => {
                const menuRow=item.has_style_class_name?.('quick-toggle-has-menu')||item.has_style_class_name?.('quick-menu-toggle');
                if(styled.has(item)||!menuRow&&!item.has_style_class_name?.('quick-toggle'))return;
                styled.add(item);
                if(item.constructor.name==='DoNotDisturbToggle')this._hold(item,false,'DND in mode selector');
                let gone=false;const destroyId=item.connect('destroy',guard('now/now', ()=>{gone=true;}));
                const meta=grid.layout_manager.get_child_meta(grid,item), span=meta.column_span;
                // Keep native spans: compact toggles use two columns; sliders and system rows stay wide.
                item.add_style_class_name('stage-device-row');
                if(menuRow)item.add_style_class_name('stage-device-menu');
                rowStates.push({item,meta,span,destroyId,gone:()=>gone});
            };
            const pendingStyles=new Set();
            const queueStyleControl=item=>{
                const id=GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE,guard('now/now', ()=>{
                    pendingStyles.delete(id);
                    if(item.get_parent()===grid)styleControl(item);
                    return GLib.SOURCE_REMOVE;
                }));pendingStyles.add(id);
            };
            // GNOME 46 sets each item's span after emitting child-added; style it after construction finishes.
            grid.get_children().forEach(queueStyleControl);
            u.push(()=>{for(const id of pendingStyles)GLib.source_remove(id);pendingStyles.clear();},'pending device rows');
            for(const item of qs._doNotDisturb?.quickSettingsItems??[])this._hold(item,false,'DND in mode selector');
            // Remove added level labels only after the grid is home in GNOME's hidden menu.
            // Destroying them under Now would repeatedly measure and restyle the live panel.
            let devices;
            u.push(()=>devices?.destroy(),'balanced device controls');
            this._keepOrder(grid.get_parent());
            this._keepOrder(overlay.get_parent());
            // The layer follows GNOME's popup by two constraints (X and Y, to its box pointer); in Now two of ours
            // pin it on the grid itself. Off puts GNOME's back, in their order, with their offsets.
            const all = overlay.get_constraints();
            const saved = all.map(c => [c, c.offset]);
            const isXY = c => c instanceof Clutter.BindConstraint &&
                (c.coordinate === Clutter.BindCoordinate.X || c.coordinate === Clutter.BindCoordinate.Y);
            for (const c of all.filter(isXY)) overlay.remove_constraint(c);
            for (const coordinate of [Clutter.BindCoordinate.X, Clutter.BindCoordinate.Y])
                overlay.add_constraint(new Clutter.BindConstraint({coordinate, source: grid}));
            u.push(() => {
                for (const c of overlay.get_constraints()) overlay.remove_constraint(c);
                for (const [c, offset] of saved) {
                    c.offset = offset;
                    overlay.add_constraint(c);
                }
            }, 'controls layer');
            this._move(grid, p.controls);
            this._move(overlay, p.controls);
            devices=p.devices=new BalancedDevices(p,grid);
            const pendingDevices=new Set();
            const attachDevice=item=>{
                const id=GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE,guard('now/now', ()=>{
                    pendingDevices.delete(id);
                    if(item.get_parent()===grid&&item!==devices.unavailable)devices.attach(item);
                    return GLib.SOURCE_REMOVE;
                }));pendingDevices.add(id);
            };
            grid.get_children().forEach(attachDevice);
            u.push(()=>{for(const id of pendingDevices)GLib.source_remove(id);pendingDevices.clear();},'pending balanced controls');
            // the battery and the round buttons (screenshot, settings, lock, power) at the controls' end, as on the
            // design page; back at the top of GNOME's grid when Now goes
            // (GNOME adds it a moment after it starts, so also when it comes)
            let sys = null, sysAt = 0;
            const sysLast = () => {
                const kids = grid.get_children();
                const it = sys ?? kids.find(c => c.has_style_class_name?.('quick-settings-system-item'));
                if (!it) return;
                if (!sys) {
                    sys = it;
                    sysAt = kids.indexOf(it);
                    this._groupActions(sys, u);
                }
                if (kids.at(-1) !== sys) grid.set_child_above_sibling(sys, null);   // last (the menus' placeholder has no row)
            };
            sysLast();
            u.push(() => {
                if (sys?.get_parent() === grid) grid.set_child_at_index(sys, Math.min(sysAt, grid.get_n_children() - 1));
            }, 'the system row back at the top');
            this._qm = qm;
            // another notification list in the controls (Kiwi puts one there) would show them twice: Now has
            // them on the left
            const listTypes = [MessageList.MessageView, MessageList.MessageListSection].filter(Boolean);
            const isList = (a, depth = 0) => listTypes.some(type => a instanceof type) ||
                depth < 4 && a.get_children().some(c => isList(c, depth + 1));
            const hideList = a => { if (a !== qm._overlay && isList(a)) this._hold(a, false, 'second notification list'); };
            grid.get_children().forEach(hideList);
            grid.connectObject('child-added', guard('now/now', (g, a) => {
                hideList(a);queueStyleControl(a);attachDevice(a);
                sysLast();
            }), this);
            u.push(() => grid.disconnectObject(this), 'controls added later');
        } else {
            p.controlsScroll.hide();
        }
        // status icons that are not usual go in the pill, in GNOME's order
        if (qs?._indicators) {
            const box = qs._indicators;
            // Icons another extension adds while Stage OS is on go back where GNOME puts such icons (just before
            // the brightness one). Pushed before the snapshot below, so it runs after GNOME's own are back.
            const late = new Set();
            u.push(() => {
                box.disconnectObject(this);
                for (const a of late) {
                    a.disconnectObject(this);
                    a.get_parent()?.remove_child(a);
                    const sibling = qs._brightness?.get_parent() === box ? qs._brightness : null;
                    if (sibling) box.insert_child_below(a, sibling);
                    else box.add_child(a);
                }
                late.clear();
            }, 'status icons added later');
            const usual = a => USUAL.some(k => qs[k] === a);
            const take = a => {
                if (!usual(a) && a.get_parent() !== button.lights) this._move(a, button.lights);
            };
            // GNOME builds its status icons a moment after it starts (and extensions may be on before that):
            // the icons move once the last of GNOME's own (the system one) is there
            const ready = () => qs._system?.get_parent() === box;
            let captured = false;
            const capture = () => {
                captured = true;
                this._keepOrder(box);
                box.get_children().forEach(take);
                this._battery(qs, button);
            };
            if (ready()) capture();
            box.connectObject('child-added', guard('now/now', (b, a) => {
                if (!captured) {
                    if (ready()) capture();
                    return;
                }
                if (usual(a)) return;
                late.add(a);
                a.connectObject('destroy', guard('now/now', () => late.delete(a)), this);
                take(a);
            }), this);
            this.statusReady = () => captured;
        }


        // ---- opening and closing ----
        button.menu.connectObject('open-state-changed', guard('now/now', (m, open) => this._opened(open)), this);
        u.push(() => {
            button.menu.disconnectObject(this);
            const was = this._bannersBlocked;
            this._bannersBlocked = false;   // first: the hold lets go
            if (was) Main.messageTray.bannerBlocked = false;
        }, 'banners');
        this._wallClock?.connectObject('notify::clock', guard('now/now', () => {
            if (button.menu.isOpen) this._title();
        }), this);
        u.push(() => this._wallClock?.disconnectObject(this), 'now clock');

        // GNOME's keys for its calendar (Super+V) and quick settings (Super+S) open Now; so does Alt+V
        const toggle = () => this.toggle();
        u.patch(panel, 'toggleCalendar', orig => function () {
            if (bell.container.visible) bell.toggle(); else orig.call(this);   // the add-on off: GNOME's own
        }, 'Super+V');
        // Settings › Add-ons: media controls and the notifications bell can be switched off
        const addons = () => {
            const off = this._settings.get_strv('addons-off');
            p.media.off = !addonOn(off, 'media');
            bell.container.visible = addonOn(off, 'notifications');
            if (!bell.container.visible) bell.menu.close(false);
        };
        this._settings.connectObject('changed::addons-off', guard('now/now', addons), bell);
        u.push(() => this._settings.disconnectObject(bell), 'add-ons');
        addons();
        u.patch(panel, 'toggleQuickSettings', () => toggle, 'Super+S');
        u.patch(panel, 'closeCalendar', () => () => {button.menu.close();bell.menu.close();}, 'close calendar');
        u.patch(panel, 'closeQuickSettings', () => () => button.menu.close(), 'close quick settings');
        // anything else that opens GNOME's two menus (another extension, GNOME itself) opens ours: quick settings
        // opens Now, the date menu the calendar
        if (qs?.menu) u.patch(qs.menu, 'open', () => () => this.open(), 'menu opens Now');
        if (dm?.menu) u.patch(dm.menu, 'open', () => () => this.openCalendar(), 'menu opens the calendar');
        if (this._settings.settings_schema.has_key('now-key')) {
            Main.wm.addKeybinding('now-key', this._settings, Meta.KeyBindingFlags.NONE,
                Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP, toggle);
            u.push(() => Main.wm.removeKeybinding('now-key'), 'Alt+V');
        }
        // runs first on the way back: Now closes, and a control's menu that is out (it holds its own keyboard
        // grab) closes with it, before any piece moves home
        u.push(() => {
            p._closing=true;
            qs?.menu?._activeMenu?.close(PopupAnimation.NONE);   // (its close(false) still slides)
            button.menu.close(false);
            bell.menu.close(false);
            this.calendar?.menu.close(false);
        }, 'close Now');
        return button;
    }

    openCalendar() {
        const m = this.calendar?.menu;
        if (!m || m.isOpen || Main.sessionMode.isLocked || !this.calendar.visible) return;
        m.open();
        this.calendar.panel.focusPicked();
    }

    toggleCalendar() {
        if (this.calendar?.menu.isOpen) this.calendar.menu.close();
        else this.openCalendar();
    }

    // The battery percentage on Now's button, only when low; read from GNOME's own power toggle (its UPower
    // proxy), never set. Red below 10 %.
    _battery(qs, button) {
        const power = qs._system?._systemItem?.powerToggle;
        if (!power) return;
        const sync = () => {
            const pr = power._proxy;
            const text = this.batteryOverride !== undefined ? this.batteryOverride
                : batteryPill({present: pr?.IsPresent, percentage: pr?.Percentage, state: pr?.State});
            button.battery.visible = !!text;
            button.batteryLabel.text = text ?? '';
            const pct = parseFloat(text ?? '');
            if (pct < 10) button.battery.add_style_class_name('critical');
            else button.battery.remove_style_class_name('critical');
        };
        // GNOME's toggle re-reads UPower on every change and updates its title (the percentage) and icon
        power.connectObject('notify::title', guard('now/now', sync), 'notify::gicon', guard('now/now', sync), 'notify::visible', guard('now/now', sync), this);
        this._u.push(() => power.disconnectObject(this), 'battery');
        this.syncBattery = sync;
        sync();
    }

    // the containers GNOME's two buttons sit in: hidden while Now is there (the takeover keeps them)
    get replaced() {
        const s = Main.panel.statusArea;
        return [s.dateMenu?.container, s.quickSettings?.container].filter(Boolean);
    }

    toggle() {
        if (this.button?.menu.isOpen) this.button.menu.close();
        else this.open();
    }

    open(context=this.displayContext?.()) {
        const b = this.button;
        // like GNOME's panel menus: not while something else holds the screen (the lock screen, a dialog)
        if (!b || b.menu.isOpen || Main.sessionMode.isLocked || !b.reactive || !b.visible) return;
        if(context?.source){this._primarySource??=b.menu.sourceActor;this.monitorIndex=context.index;b.menu.sourceActor=context.source;}
        b.menu.open();
        b.menu.actor.navigate_focus(null, St.DirectionType.TAB_FORWARD, false);
    }
    openForMonitor(index,source) {
        const menu=this.button?.menu;if(!menu)return;
        index=Main.layoutManager.primaryIndex;source=this._primarySource??menu.sourceActor;
        if(menu.isOpen&&this.monitorIndex===index){menu.close();return;}
        if(menu.isOpen)menu.close(false);
        this._primarySource??=menu.sourceActor;
        this.monitorIndex=index;menu.sourceActor=source;this.open(null);
    }
    _fitDisplayPopup(pointer,box) {
        const m=Main.layoutManager.monitors[this.monitorIndex??Main.layoutManager.primaryIndex];
        if(!m)return;
        const w=box.get_width(),h=box.get_height();if(w<1||h<1)return;
        const scale=Math.max(.2,Math.min(displayUiRatio(m),(m.width-24)/w,(m.height-80)/h,1));
        pointer.set_pivot_point(0,0);pointer.set_scale(scale,scale);
        if(scale>=.999)return;
        const source=pointer._sourceActor??this.button.menu.sourceActor;
        const [sx,sy]=source.get_transformed_position(),[sw,sh]=source.get_transformed_size();
        const x=Math.max(m.x+12,Math.min(sx+sw-w*scale,m.x+m.width-12-w*scale));
        const y=Math.max(m.y+12,Math.min(sy<m.y+m.height/2?sy+sh+8:sy-h*scale-8,m.y+m.height-12-h*scale));
        const [ok,px,py]=pointer.get_parent().transform_stage_point(x,y);
        if(ok)box.set_origin(Math.round(px),Math.round(py));
        pointer.setArrowOrigin((sx+sw/2-x)/scale);
    }

    // While Now is open no banner shows over it, whoever else sets the tray's banner blocking meanwhile (GNOME's
    // calendar menu and Kiwi's moved list set it when their menus open or close). Off gives the tray its own back.
    _holdBanners(u) {
        const tray = Main.messageTray;
        const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(tray), 'bannerBlocked');
        if (!desc?.set) return;
        const now = this;
        Object.defineProperty(tray, 'bannerBlocked', {
            configurable: true,
            get() {
                return desc.get ? desc.get.call(this) : this._bannerBlocked;
            },
            set(v) {
                desc.set.call(this, !!v || !!now._bannersBlocked || !!now._stageBanners);
            },
        });
        u.push(() => {
            delete tray.bannerBlocked;
        }, 'banner hold');
    }

    _opened(open) {
        const dm = Main.panel.statusArea.dateMenu;
        // new notifications go straight into Now while it is open, no banner over it (held, see _holdBanners)
        this._bannersBlocked = open;
        Main.messageTray.bannerBlocked = open;
        this.banner?.nowOpened(open);
        if (!open) {
            if(this._primarySource)this.button.menu.sourceActor=this._primarySource;
            this._qm?._activeMenu?.close(PopupAnimation.NONE);
            this._watchEvents(null);
            return;
        }
        if(!this._primarySource||this.button.menu.sourceActor===this._primarySource)this.monitorIndex=Main.layoutManager.primaryIndex;
        this.button.panel.inUse.sync();
        this._title();
        this.button.panel.fit();
    }

    _watchEvents(source) {
        if (this._events === source) return;
        if (this._events && this._eventsId) {
            try {
                this._events.disconnect(this._eventsId);
            } catch {}   // GNOME may have destroyed it meanwhile
        }
        this._events = source;
        this._eventsId = source?.connect('changed', guard('now/now', () => this.render())) ?? 0;
    }

    _title() {
        this.button.panel.date.text = nowTitle(new Date(), this.clockFormat);
        this.render();
    }

    get clockFormat() {
        this._iface ??= new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        return this._iface.get_string('clock-format');
    }

    // today's past notifications (for the dots on the day strip)
    _notes() {
        const out = [];
        for (const s of Main.messageTray.getSources()) {
            for (const n of s.notifications ?? []) if (n.datetime) out.push(toDate(n.datetime));
        }
        return out;
    }

    render() {
        const p = this.button?.panel;
        if (!p?.day || !this.button.menu.isOpen) return;   // (no Day / Week strip since design C)
        const now = this.now?.() ?? new Date();
        if (p.view === 'day') this._renderDay(p, now);
        else if (p.view === 'week') this._renderWeek(p, now);
    }

    _renderDay(p, now) {
        const day0 = startOfDay(now);
        const events = this.getEvents(day0, new Date(day0.getTime() + 86400e3));
        const s = this.lastDay = dayStrip({now, events, notes: this._notes(), width: STRIP_W,
            format: this.clockFormat});
        const area = p.day;
        area.destroy_all_children();
        const lanes = s.chips.reduce((n, c) => Math.max(n, c.lane + 1), 0) + (s.more ? 1 : 0);
        const empty = !s.chips.length && !s.dots.length && !s.more;
        area.visible = p.view === 'day' && !empty;
        // Translators: over Now's day strip: today's whole-day events, {events} their titles
        p.allDay.text = s.allDay.length ? fmt(_('All day: {events}'), {events: s.allDay.join(' · ')}) : empty ? _('Nothing on the calendar today') : '';
        if (s.allDay.length || !empty) p.allDay.remove_style_class_name('quiet');
        else p.allDay.add_style_class_name('quiet');
        if (empty) return;
        const H = 44 + lanes * 28 + 6;
        area.height = H;
        const X = f => Math.round(f * (STRIP_W - 2)) + 1;
        const lineY = 30;
        area.add_child(new St.Widget({style_class: 'stage-strip-line', x: 0, y: lineY, width: STRIP_W, height: 1}));
        for (const t of s.ticks) {
            if (Math.abs(X(t.x) - X(s.nowX)) < 52) continue;   // the now label sits there
            const l = new St.Label({text: t.label, style_class: 'stage-strip-hour', y: 6});
            area.add_child(l);
            l.x = Math.max(0, Math.min(STRIP_W - 18, X(t.x) - 8));
        }
        for (const d of s.dots) {
            const r = Math.min(7, 3 + d.n);
            area.add_child(new St.Widget({style_class: 'stage-strip-dot', x: X(d.x) - r, y: lineY - r + 1,
                width: 2 * r, height: 2 * r, style: `border-radius: ${r}px;`,
                // Translators: a dot on Now's day strip: {n} notifications came in the hour {hour} (like 09)
                accessible_name: fmt(ngettext('{n} notification at {hour}', '{n} notifications at {hour}', d.n), {n: d.n, hour: String(d.h).padStart(2, '0')})}));
        }
        for (const c of s.chips) {
            const chip = new St.Label({text: c.label, style_class: `stage-strip-chip${c.past ? ' past' : ''}`,
                x: X(c.x), y: 44 + c.lane * 28, width: Math.max(24, Math.round(c.w * STRIP_W) - 4)});
            chip.clutter_text.ellipsize = 3;   // Pango.EllipsizeMode.END
            area.add_child(chip);
        }
        if (s.more) {
            // Translators: {n} more events than the day strip has room for
            area.add_child(new St.Label({text: fmt(ngettext('+{n} more', '+{n} more', s.more), {n: s.more}), style_class: 'stage-strip-more',
                x: STRIP_W - 80, y: 44 + (lanes - 1) * 28}));
        }
        area.add_child(new St.Widget({style_class: 'stage-strip-now', x: X(s.nowX), y: lineY - 12, width: 2,
            height: H - (lineY - 12)}));
        const nl = new St.Label({text: s.nowLabel, style_class: 'stage-strip-now-label', y: 6});
        area.add_child(nl);
        nl.x = Math.min(STRIP_W - 44, X(s.nowX) + 4);
    }

    _renderWeek(p, now) {
        // the week starts where GNOME's calendar starts it (the locale's first day)
        const firstDay = this.firstDay ?? Shell.util_get_week_start();
        const [b, e] = weekRange(now, firstDay);
        const days = this.lastWeek = weekDays({now, events: this.getEvents(b, e), firstDay, format: this.clockFormat});
        p.week.destroy_all_children();
        for (const d of days) {
            const col = new St.Button({style_class: `stage-week-day${d.today ? ' today' : ''}${d.past ? ' past' : ''}`,
                can_focus: true, x_expand: true, accessible_name: d.label});
            const box = new St.BoxLayout({...VERTICAL, x_expand: true, y_expand: true,
                y_align: Clutter.ActorAlign.START, x_align: Clutter.ActorAlign.FILL});
            // seven days in the right column: a long label gives way (ends in …) rather than push a day out
            const dayLabel = new St.Label({text: d.label, style_class: 'stage-week-label'});
            dayLabel.clutter_text.ellipsize = 3;   // Pango.EllipsizeMode.END
            box.add_child(dayLabel);
            for (const ev of d.events.slice(0, 3))
                box.add_child(new St.Label({text: `${ev.time} ${ev.summary}`, style_class: 'stage-week-event'}));
            if (d.events.length > 3)
                box.add_child(new St.Label({text: fmt(ngettext('+{n} more', '+{n} more', d.events.length - 3), {n: d.events.length - 3}), style_class: 'stage-week-more'}));
            if (!d.events.length) box.add_child(new St.Label({text: ' ', style_class: 'stage-week-event'}));
            col.set_child(box);
            // a day opens it: the month calendar on that day, with its events
            col.connect('clicked', guard('now/now', () => {
                p.show('month');
                Main.panel.statusArea.dateMenu?._calendar?.setDate(d.date);
            }));
            p.week.add_child(col);
        }
    }
}
