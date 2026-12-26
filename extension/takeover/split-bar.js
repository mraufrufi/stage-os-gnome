// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The bottom bar, borrowing GNOME's panel contents and restoring them on disable. Since 12 Dec it is one bar (the user:
// "combine these together"): Mantiq's mark (Super), the ask field and the status sit on one surface, centred (A) or
// edge to edge (B, Settings › Bar and apps). The app strip floats on its own at the side.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {VERTICAL} from '../compat.js';
import {ONE_BAR, appsBarRects, iconSizes, oneBarRects} from '../lib/bar.js';
import {guard} from '../lib/guard.js';
import {_, ngettext, fmt} from '../lib/i18n.js';
import {otherIndicators} from './others.js';
import {PIN_MAX, pinKey, togglePin} from '../lib/indicators.js';
import Gio from 'gi://Gio';

// the Extensions button's icon (a puzzle piece)
const ICONS = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_child('icons');
const EXT_ICON = ICONS.get_child('extensions-symbolic.svg'), PIN_ICON = ICONS.get_child('pin-symbolic.svg');

const move = (actor, parent, index = -1) => {
    actor.get_parent()?.remove_child(actor);
    parent.insert_child_at_index(actor, index < 0 ? parent.get_n_children() : index);
};

export function splitBar({bar, panel, undo: u, settings, now}) {
    const lm = Main.layoutManager, box = lm.panelBox;
    const frame = bar.frame = new St.Widget({name: 'stage-bar-parts', height: ONE_BAR.h + ONE_BAR.edge,
        x_expand: true, layout_manager: new Clutter.FixedLayout()});
    const marks = box.get_children().filter(c => c instanceof St.Widget).map(c => [c,c.get_style_pseudo_class()]);
    u.push(() => {for (const [c,was] of marks) if(c.get_parent() === box) c.set_style_pseudo_class(was);}, 'panel box marks');
    box.add_child(frame);
    u.push(() => frame.destroy(), 'floating bottom surfaces');
    const surface = name => new St.BoxLayout({name: 'panel', style_class: `stage-bar stage-e stage-split stage-edge-${settings.get_string('app-dock-side')} ${name}`,
        reactive: true, y_align: Clutter.ActorAlign.CENTER});
    // the one surface the three parts sit on, and the hairline before the status
    const one = bar.one = new St.Widget({name: 'panel', style_class: 'stage-bar stage-e stage-one', reactive: true});
    const divider = bar.divider = new St.Widget({style_class: 'stage-one-divider'});
    const superPart = bar.super = surface('stage-super-part stage-in-one');
    const ask = bar.pill = surface('stage-ask-part stage-in-one');
    const status = bar.status = surface('stage-status-part stage-in-one');
    const apps = bar.dock = surface('stage-app-strip');
    // Settings › Bar and apps › Apps: In the bar (19 Dec): the open apps after the mark, on the one surface
    const inBar = bar.inBar = surface('stage-apps-part stage-in-one');
    const hair = bar.hair = new St.Widget({style_class: 'stage-one-divider'});
    bar.parts = {super:superPart,ask,status,apps};
    for (const part of [one, ...Object.values(bar.parts)]) part.stageOwnInput = true;
    inBar.stageOwnInput = true;
    for (const part of [one,divider,hair,superPart,inBar,ask,status]) frame.add_child(part);
    // the time over the day at the bar's right end
    const clock = bar.clock;
    if (clock) {
        clock.stacked = true;
        u.push(() => {clock.stacked = false;}, 'the clock on one line');
    }
    // The strip is on screen only while it shows something: GNOME shows every fullscreen-tracked chrome actor again
    // when the overview or a fullscreen window changes, so a hidden strip came back empty. Off screen, it can't.
    let stripOn = false;
    const strip = want => {
        if (want === stripOn) return;
        stripOn = want;
        if (want) lm.addChrome(apps, {affectsStruts:false, trackFullscreen:true});
        else lm.removeChrome(apps);
        apps.visible = want;
    };
    strip(true);
    u.push(() => {strip(false);apps.destroy();}, 'floating app strip');

    const boxes = [panel._leftBox,panel._centerBox,panel._rightBox];
    const saved = [...boxes,bar.mark,bar.ask].map(a => ({a,parent:a.get_parent(),index:a.get_parent().get_children().indexOf(a)}));
    // Restore the real panel boxes before their children; no borrowed actor is destroyed with a surface.
    u.push(() => {for (const {a,parent,index} of saved) move(a,parent,Math.min(index,parent.get_n_children()));}, 'split panel actors back');
    u.push(() => {if (appsMode === 'bar') {inScroll.set_child(null);appScroll.set_child(panel._centerBox);appsMode = 'strip';}}, 'apps out of the bar');
    move(bar.mark,superPart);move(bar.ask,ask);
    const statusScroll = new St.ScrollView({hscrollbar_policy:St.PolicyType.NEVER,
        vscrollbar_policy:St.PolicyType.NEVER,overlay_scrollbars:true});
    const statusContent = new St.BoxLayout({y_align:Clutter.ActorAlign.CENTER});
    statusScroll.set_child(statusContent);status.add_child(statusScroll);
    move(panel._leftBox,statusContent);move(panel._rightBox,statusContent);
    const appScroll = new St.ScrollView({hscrollbar_policy:St.PolicyType.NEVER,
        vscrollbar_policy:St.PolicyType.AUTOMATIC,overlay_scrollbars:true});
    apps.add_child(appScroll);
    panel._centerBox.get_parent().remove_child(panel._centerBox);appScroll.set_child(panel._centerBox);
    // in the bar: a row that scrolls sideways when too many apps are open, with no scroll bar drawn (a wheel turn
    // moves it; the ends fade)
    const inScroll = new St.ScrollView({style_class: 'stage-apps-scroll', hscrollbar_policy: St.PolicyType.AUTOMATIC,
        vscrollbar_policy: St.PolicyType.NEVER, overlay_scrollbars: true, y_align: Clutter.ActorAlign.CENTER});
    // never drawn: the scroll view's overlay bar is hidden, and kept hidden if anything shows it again (its fade
    // animates opacity, so a clear bar came back)
    // (GNOME 50 has no get_hscroll_bar: the bars are the view's St.ScrollBar children)
    for (const sb of inScroll.get_children().filter(c => c instanceof St.ScrollBar)) {
        sb.reactive = false;
        sb.hide();
        sb.connect('notify::visible', guard('takeover/split-bar', () => {if (sb.visible) sb.hide();}));
    }
    inScroll.connect('scroll-event', guard('takeover/split-bar', (a, e) => {
        const adj = inScroll.get_hadjustment?.() ?? inScroll.get_hscroll_bar().get_adjustment();
        const d = e.get_scroll_direction();
        let step = d === Clutter.ScrollDirection.UP || d === Clutter.ScrollDirection.LEFT ? -1 : d === Clutter.ScrollDirection.SMOOTH ? 0 : 1;
        if (d === Clutter.ScrollDirection.SMOOTH) {const [dx, dy] = e.get_scroll_delta(); step = dx || dy;}
        adj.value = Math.max(adj.lower, Math.min(adj.upper - adj.page_size, adj.value + step * 40));
        return Clutter.EVENT_STOP;
    }));
    inBar.add_child(inScroll);
    bar.inScroll = inScroll;
    // which of the two holds the apps; the row lies flat in the bar, upright in the strip
    let appsMode = 'strip';
    const flat = actor => {for (const key of Object.keys(VERTICAL)) actor[key] = key === 'orientation' ? Clutter.Orientation.HORIZONTAL : false;};
    const upright = actor => {for (const [key, value] of Object.entries(VERTICAL)) actor[key] = value;};
    const placeApps = mode => {
        if (mode === appsMode) return;
        appsMode = mode;
        const from = mode === 'bar' ? appScroll : inScroll, to = mode === 'bar' ? inScroll : appScroll;
        from.set_child(null);
        to.set_child(panel._centerBox);
        for (const actor of [panel._centerBox, bar.apps]) (mode === 'bar' ? flat : upright)(actor);
        bar.apps?.resize?.();   // the icons to the size of where they are
    };
    bar.appsMode = () => appsMode;
    bar.dockScroll = appScroll;bar.statusScroll = statusScroll;
    for (const actor of [panel._centerBox,bar.apps]) for (const [key,value] of Object.entries(VERTICAL)) u.set(actor,key,value);
    bar.mark.add_style_class_name('stage-super-button');
    const markArt = bar.mark.get_child();bar.mark.set_child(null);
    const superContents = new St.BoxLayout({style_class:'stage-super-content',y_align:Clutter.ActorAlign.CENTER,x_align:Clutter.ActorAlign.CENTER,x_expand:true});
    // the mark alone; its name stays for screen readers
    superContents.add_child(markArt);
    bar.mark.set_child(superContents);bar.mark.accessible_name = _('Super: Stage home; double click for Applications');

    // Now and the bell's panel open above the status, their right edges on the bar's right end (12 Dec: with the bar
    // centred, a panel centred on the status stood out past the bar)
    const rightAligned = m => {
        if (!('_arrowAlignment' in m) || !m._boxPointer?.setSourceAlignment) return;
        const was = m._arrowAlignment, wasSource = m._boxPointer._sourceAlignment ?? 0.5;
        m._arrowAlignment = 1;m._boxPointer.setSourceAlignment(1);
        u.push(() => {m._arrowAlignment = was;m._boxPointer?.setSourceAlignment(wasSource);}, 'panel alignment');
    };
    const menu = now.button.menu, previous = menu.sourceActor;
    menu.sourceActor = status;
    u.push(() => {menu.sourceActor = previous;}, 'Now at bottom right');
    rightAligned(menu);
    // GNOME's panel menus switch on hover, like a menu bar: with Now and the bell both opening from this pill, a
    // panel opened by a click gave way to Now as soon as the pointer crossed the pill. The floating
    // parts are not a menu bar: a panel changes only when another is clicked (or opened by its key).
    const mm = Main.panel.menuManager;
    u.patch(mm, '_changeMenu', () => () => {}, 'no hover switching between panels');
    // ...and a click on another panel's button opens that one at once (GNOME's press outside only closes the open
    // menu: under its grab the button never sees the click). Runs after GNOME's own handler, which closes first.
    const switcher = {};
    // the panel button clicked: its own menu (both Now and the bell open from the pill, so not by source actor)
    const menuOf = target => {
        for (let a = target; a; a = a.get_parent()) if (a.menu && mm._menus?.includes(a.menu)) return a.menu;
        return null;
    };
    const clickSwitch = menu => menu.actor?.connectObject('captured-event', guard('takeover/split-bar', (actor, event) => {
        const t = event.type();
        if (t !== Clutter.EventType.BUTTON_PRESS && t !== Clutter.EventType.TOUCH_BEGIN) return Clutter.EVENT_PROPAGATE;
        const target = global.stage.get_event_actor(event);
        if (!target || actor.contains(target)) return Clutter.EVENT_PROPAGATE;
        const other = menuOf(target);
        if (!other || other === menu) return Clutter.EVENT_PROPAGATE;
        menu.close(false);
        other.open();
        return Clutter.EVENT_STOP;
    }), switcher);
    for (const m of mm._menus ?? []) clickSwitch(m);
    u.patch(mm, 'addMenu', add => function (menu, position) {
        add.call(this, menu, position);
        clickSwitch(menu);
    }, 'click switches panels');
    u.push(() => {for (const m of mm._menus ?? []) m.actor?.disconnectObject(switcher);}, 'click switching');
    // the bell's panel opens from the same pill, as Now does
    if (now.bell) {
        const bellMenu = now.bell.menu, bellPrevious = bellMenu.sourceActor;
        bellMenu.sourceActor = status;
        u.push(() => {bellMenu.sourceActor = bellPrevious;}, 'Notifications at bottom right');
        rightAligned(bellMenu);
    }
    let queued = 0;
    const owner = {};
    // The floating controls are not a second copy of every third-party panel
    // indicator. Keep those actors alive in their boxes and restore visibility
    // on disable; only Stage's date, focus, privacy and needs-you chips show here.
    const hidden=new Map();
    const owned=a=>[bar.mark,bar.ask,bar.apps,bar.now.container].includes(a)||
        (a.get_style_class_name?.()??'').split(/\s+/).some(c=>c.startsWith('stage-'))||
        a.get_children().some(c=>[bar.mark,bar.ask,bar.apps,bar.now].includes(c)||
            (c.get_style_class_name?.()??'').split(/\s+/).some(k=>k.startsWith('stage-')));
    // Other extensions' icons (19 Dec): pinned ones (Settings › Bar and apps, at most 3) show in place; the rest wait
    // behind the Extensions button. "hidden" keeps what each one wants (an extension may hide its own icon); only
    // Stage OS's forced hiding is not taken for that.
    const pinnedRoles = () => new Set(settings.get_strv('pinned-indicators').map(r => pinKey(r)));
    let forcing = false;
    const force = a => {forcing = true;a.hide();forcing = false;};
    const pinnedHere = (a, others, pinned) => others.some(o => o.container === a && pinned.has(o.key));
    const watched = new Set();
    const filterIndicators=()=>{
        for(const [a,visible] of hidden)if(!boxes.includes(a.get_parent())||owned(a)) {
            a.disconnectObject(owner);hidden.delete(a);a.visible=visible;
        }
        const others = otherIndicators(), pinned = pinnedRoles();
        // an extension showing or hiding its own button changes what waits
        for (const o of others) if (!watched.has(o.indicator)) {
            watched.add(o.indicator);
            o.indicator.connectObject('notify::visible', guard('takeover/split-bar', () => syncExt()), owner);
        }
        for(const parent of boxes)for(const a of parent.get_children())if(!owned(a)) {
            if(!hidden.has(a)) {
                hidden.set(a,a.visible);
                a.connectObject('notify::visible',guard('takeover/split-bar', ()=>{
                    if (forcing) return;
                    hidden.set(a,a.visible);
                    if (a.visible && boxes.includes(a.get_parent()) && !pinnedHere(a, otherIndicators(), pinnedRoles())) force(a);
                    syncExt();
                }),'destroy',guard('takeover/split-bar', ()=>{hidden.delete(a);syncExt();}),owner);
            }
            if (pinnedHere(a, others, pinned)) a.visible = hidden.get(a);
            else force(a);
        }
        syncExt();
    };
    u.push(()=>{for(const [a,visible] of hidden){a.disconnectObject(owner);a.visible=visible;}hidden.clear();},'legacy panel indicators');
    // the Extensions button, before the bell: a puzzle piece and how many are waiting; only when some are
    let extGone = false;
    const extCount = new St.Label({style_class: 'stage-ext-count', y_align: Clutter.ActorAlign.CENTER});
    const extBox = new St.BoxLayout({style_class: 'stage-ext-box', y_align: Clutter.ActorAlign.CENTER});
    extBox.add_child(new St.Icon({gicon: new Gio.FileIcon({file: EXT_ICON}), style_class: 'system-status-icon stage-ext-icon'}));
    extBox.add_child(extCount);
    const extBtn = bar.extensions = new St.Button({style_class: 'panel-button stage-ext-button', can_focus: true, reactive: true,
        track_hover: true, visible: false, accessible_name: _('Other extensions'), y_expand: true, y_align: Clutter.ActorAlign.FILL, child: extBox});
    // the Shell quitting destroys it without disable: nothing updates it after that
    extBtn.connect('destroy', () => {extGone = true;});
    {
        const bell = now.bell?.container, i = bell ? panel._rightBox.get_children().indexOf(bell) : -1;
        panel._rightBox.insert_child_at_index(extBtn, Math.max(0, i));
    }
    // what is waiting: the others not pinned, that want to show and are in the bar's boxes (or in the open panel)
    const waiting = () => {
        const pinned = pinnedRoles();
        // (GNOME's container does not follow the button: an extension hides its button, the container stays)
        return otherIndicators().filter(o => !pinned.has(o.key) && boxes.includes(o.container.get_parent())
            && (hidden.get(o.container) ?? o.container.visible) && o.indicator.visible);
    };
    let popOpen = false, moved = [], extras = [];
    const syncExt = () => {
        // an indicator that goes after the button did (at disable) finds nothing to update
        if (extGone) return;
        const n = popOpen ? moved.length : waiting().length;
        const pinned = pinnedRoles(), anyPinned = otherIndicators().some(o => pinned.has(o.key));
        // the number is kept for the accessible name only: no counter on the bar (19 Dec, the user: "no need to show counter")
        extCount.text = String(n);
        extCount.visible = false;
        // with every one pinned it stays, without a count: the way to unpin them
        extBtn.visible = popOpen || n > 0 || anyPinned;
        extBtn.accessible_name = fmt(_('Other extensions: {n}'), {n});
    };
    // the panel above the bar: their own icons (each opens its own menu) with their names; on screen only while open
    const pop = bar.extensionsPanel = new St.BoxLayout({style_class: 'stage-ext-pop', ...VERTICAL, reactive: true, can_focus: true});
    pop.add_child(new St.Label({text: _('Other extensions'), style_class: 'stage-ext-head'}));
    // one row each (19 Dec, the user: "show extensions properly"; pinning is done here, not in Settings): its own icon,
    // its whole name, and a pin that puts it in the bar
    const popRow = new St.BoxLayout({style_class: 'stage-ext-list', ...VERTICAL});
    pop.add_child(popRow);
    const popFoot = new St.Label({style_class: 'stage-ext-foot'});
    pop.add_child(popFoot);
    const placePop = () => {
        const m = lm.primaryMonitor;if (!m || !popOpen) return;
        const [, pw] = pop.get_preferred_width(-1), [, ph] = pop.get_preferred_height(pw);
        const [bx] = extBtn.get_transformed_position(), [bw] = extBtn.get_transformed_size(), [, oy] = one.get_transformed_position();
        pop.set_position(Math.round(Math.max(m.x + 6, Math.min(m.x + m.width - 6 - pw, bx + bw - pw))), Math.round(oy - ph - 8));
    };
    const closePop = () => {
        if (!popOpen) return;
        popOpen = false;
        global.stage.disconnectObject(pop);
        for (const o of moved) {
            o.indicator.menu?.disconnectObject?.(pop);
            if (o.indicator.menu?.isOpen) o.indicator.menu.close?.();
            if (o.container.get_parent() === o.icon) o.icon.set_child(null);
            if (!o.container.get_parent()) o.parent.insert_child_at_index(o.container, Math.min(o.index, o.parent.get_n_children()));
            o.cell.destroy();
        }
        moved = [];
        for (const c of extras) c.destroy();
        extras = [];
        lm.removeChrome(pop);
        extBtn.remove_style_pseudo_class('checked');
        filterIndicators();
    };
    const pinButton = (o, on, full) => {
        const b = new St.Button({style_class: 'stage-ext-pin', can_focus: !full, reactive: !full, toggle_mode: false,
            accessible_name: on ? fmt(_('Unpin {name} from the bar'), {name: o.name}) : fmt(_('Pin {name} to the bar'), {name: o.name}), y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({gicon: new Gio.FileIcon({file: PIN_ICON}), style_class: 'stage-ext-pin-icon'})});
        if (on) b.add_style_pseudo_class('checked');
        if (full) b.add_style_pseudo_class('insensitive');
        b.connect('clicked', guard('takeover/split-bar', () => {
            reopen = true;
            const present = new Set(otherIndicators().map(x => x.key));
            settings.set_strv('pinned-indicators', togglePin(settings.get_strv('pinned-indicators').map(r => pinKey(r)), o.key, !on, PIN_MAX, present));
        }));
        return b;
    };
    let reopen = false;
    const openPop = () => {
        const list = waiting(), pinned = pinnedRoles();
        const pinnedOnes = otherIndicators().filter(o => pinned.has(o.key));
        if (popOpen || (!list.length && !pinnedOnes.length)) return;
        popOpen = true;
        const full = pinnedOnes.length >= PIN_MAX;
        for (const o of list) {
            const parent = o.container.get_parent(), index = parent.get_children().indexOf(o.container), wanted = hidden.get(o.container) ?? true;
            const cell = new St.BoxLayout({style_class: 'stage-ext-item', reactive: true, track_hover: true});
            parent.remove_child(o.container);
            const icon = new St.Bin({style_class: 'stage-ext-icons', child: o.container, y_align: Clutter.ActorAlign.CENTER});
            cell.add_child(icon);
            o.container.visible = wanted;
            // the name opens its menu too, as its icon does
            const name = new St.Button({style_class: 'stage-ext-name-button', x_expand: true, can_focus: false, reactive: true,
                x_align: Clutter.ActorAlign.FILL,
                child: new St.Label({text: o.name, style_class: 'stage-ext-name', x_expand: true, x_align: Clutter.ActorAlign.START, y_align: Clutter.ActorAlign.CENTER})});
            name.connect('clicked', guard('takeover/split-bar', () => o.indicator.menu?.toggle?.()));
            cell.add_child(name);
            cell.add_child(pinButton(o, false, full));
            popRow.add_child(cell);
            moved.push({...o, parent, index, cell, icon});
            // used: when its own menu closes, the panel goes too
            o.indicator.menu?.connectObject?.('open-state-changed', guard('takeover/split-bar', (mnu, open) => {if (!open) closePop();}), pop);
        }
        // the pinned ones last: their icons are in the bar, here only their names and the pin to take them out
        for (const o of pinnedOnes) {
            const cell = new St.BoxLayout({style_class: 'stage-ext-item pinned', reactive: true, track_hover: true});
            cell.add_child(new St.Bin({style_class: 'stage-ext-icons', y_align: Clutter.ActorAlign.CENTER,
                child: new St.Icon({gicon: new Gio.FileIcon({file: PIN_ICON}), style_class: 'stage-ext-pinned-mark', x_align: Clutter.ActorAlign.CENTER})}));
            cell.add_child(new St.Label({text: o.name, style_class: 'stage-ext-name', x_expand: true, y_align: Clutter.ActorAlign.CENTER}));
            cell.add_child(pinButton(o, true, false));
            popRow.add_child(cell);
            extras.push(cell);
        }
        popFoot.text = full ? fmt(ngettext('{n} pinned to the bar: unpin one to pin another', '{n} pinned to the bar: unpin one to pin another', PIN_MAX), {n: PIN_MAX})
            : fmt(ngettext('Pin up to {n} to sit in the bar', 'Pin up to {n} to sit in the bar', PIN_MAX), {n: PIN_MAX});
        lm.addTopChrome(pop);
        extBtn.add_style_pseudo_class('checked');
        syncExt();
        placePop();
        pop.grab_key_focus();
        // a click anywhere else closes it (a menu of one of them handles its own clicks)
        global.stage.connectObject('captured-event', guard('takeover/split-bar', (st, e) => {
            const t = e.type();
            if (t !== Clutter.EventType.BUTTON_PRESS && t !== Clutter.EventType.TOUCH_BEGIN) return Clutter.EVENT_PROPAGATE;
            const src = global.stage.get_event_actor?.(e) ?? e.get_source?.() ?? null;   // (GNOME 50: no get_source)
            if (src && (pop.contains(src) || extBtn.contains(src))) return Clutter.EVENT_PROPAGATE;
            if (moved.some(o => o.indicator.menu?.isOpen)) return Clutter.EVENT_PROPAGATE;
            closePop();
            return Clutter.EVENT_PROPAGATE;
        }), pop);
    };
    // its size is known only once it is styled on screen: placed again whenever it changes
    pop.connect('notify::height', guard('takeover/split-bar', placePop));
    pop.connect('notify::width', guard('takeover/split-bar', placePop));
    bar.openExtensions = openPop;bar.closeExtensions = closePop;
    extBtn.connect('clicked', guard('takeover/split-bar', () => (popOpen ? closePop() : openPop())));
    pop.connect('key-press-event', guard('takeover/split-bar', (a, e) => {
        if (e.get_key_symbol() !== Clutter.KEY_Escape) return Clutter.EVENT_PROPAGATE;
        closePop();
        return Clutter.EVENT_STOP;
    }));
    // a pin pressed in the panel keeps it open, drawn again with the new pins
    settings.connectObject('changed::pinned-indicators', guard('takeover/split-bar', () => {
        const again = reopen && popOpen;
        reopen = false;
        closePop();filterIndicators();queue();
        if (again) openPop();
    }), owner);
    // runs before the hiding is undone: every icon back in its box first
    u.push(() => {closePop();for (const i of watched) i.disconnectObject?.(owner);watched.clear();extGone = true;extBtn.destroy();pop.destroy();}, 'the Extensions button');
    const setBox = (actor,r) => {actor.set_position(Math.round(r.x),Math.round(r.y));actor.set_size(Math.round(r.w),Math.round(r.h));};
    const layout = () => {
        const m = lm.primaryMonitor;if(!m)return;
        filterIndicators();
        const natural = statusNatural();measured = Math.round(natural);
        const statusWidth = Math.min(520,natural + 8);
        const appsHeight = panel._centerBox.get_preferred_height(42)[1] + 14;
        const layout = settings.get_string('bar-layout') === 'wide' ? 'wide' : 'centred';
        const z = iconSizes(settings.get_string('app-icon-size'));
        const inTheBar = settings.get_string('app-dock-side') === 'bar';
        placeApps(inTheBar ? 'bar' : 'strip');
        const count = bar.apps?.get_n_children?.() ?? 0;
        let r;
        if (inTheBar) {
            const appsWidth = count ? Math.ceil(panel._centerBox.get_preferred_width(-1)[1]) : 0;
            r = appsBarRects(m,{statusWidth,appsWidth,layout});
            for(const key of ['super','ask','status']) setBox(bar.parts[key],r[key]);
            setBox(inBar,r.apps);setBox(hair,r.divider);
            inScroll.set_size(Math.round(r.apps.w),Math.round(r.apps.h));
            inBar.visible = hair.visible = r.hasApps;
            divider.visible = false;
            strip(false);
        } else {
            r = oneBarRects(m,{statusWidth,appsHeight,side:settings.get_string('app-dock-side'),layout,stripW:z.stripW});
            for(const key of ['super','ask','status','apps']) setBox(bar.parts[key],r[key]);
            setBox(divider,r.divider);
            inBar.visible = hair.visible = false;
            divider.visible = true;
        }
        setBox(one,r.one);
        // B: the field is a soft box of its own in the middle of the long bar
        if (layout === 'wide') {one.add_style_class_name('stage-one-wide');ask.add_style_class_name('stage-one-field');}
        else {one.remove_style_class_name('stage-one-wide');ask.remove_style_class_name('stage-one-field');}
        bar.layout = layout;
        if (bar.ask.setWidth) bar.ask.setWidth(r.ask.w); else bar.ask.field.width = Math.max(16,r.ask.w - 94);
        const overflow = statusWidth > r.status.w;
        statusScroll.hscrollbar_policy = overflow ? St.PolicyType.EXTERNAL : St.PolicyType.NEVER;
        // GNOME 46 can retain the old scrollbar allocation after its policy changes.
        const horizontalBar = statusScroll.get_hscroll_bar?.();
        if (horizontalBar) horizontalBar.visible = overflow;
        statusScroll.set_size(r.status.w,r.status.h);
        if (!inTheBar) {
            appScroll.set_size(z.button,r.apps.h-12);
            // no empty white pill (11 Dec: "show nothing if no app is running"): with Running only and nothing open,
            // the strip goes
            strip(count > 0);
        }
        // Keep the time visible if many device/status indicators require scrolling.
        const adj = statusScroll.get_hadjustment?.() ?? statusScroll.get_hscroll_bar().get_adjustment();adj.value = Math.max(adj.lower,adj.upper-adj.page_size);
    };
    const queue = () => {queued ||= GLib.idle_add(GLib.PRIORITY_DEFAULT,guard('takeover/split-bar', ()=>{queued=0;layout();return GLib.SOURCE_REMOVE;}));};
    // An icon or label deep inside the status (Now's Wi-Fi, sound and battery, the system monitor) that appears or
    // grows changes no width the signals below see: the status kept its old width and the time was squeezed to "15:…"
    // (19 Dec). Any relayout inside it is checked once, on idle; only a new natural width lays the bar out again.
    let measured = -1, checking = 0;
    const statusNatural = () => panel._leftBox.get_preferred_width(-1)[1] + panel._rightBox.get_preferred_width(-1)[1];
    const check = () => {checking ||= GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE,guard('takeover/split-bar', ()=>{
        checking=0;
        const w = Math.round(statusNatural());
        if (w !== measured) {measured = w;queue();}
        return GLib.SOURCE_REMOVE;
    }));};
    statusContent.connectObject('queue-relayout',guard('takeover/split-bar', check),owner);
    u.push(() => {statusContent.disconnectObject(owner);if(checking)GLib.source_remove(checking);checking=0;}, 'status size watch');
    for(const actor of [box,panel._leftBox,panel._rightBox,panel._centerBox,bar.apps])
        actor.connectObject('notify::width',guard('takeover/split-bar', queue),'notify::height',guard('takeover/split-bar', queue),owner);
    for(const actor of [panel._leftBox,panel._rightBox,panel._centerBox,bar.apps])
        actor.connectObject('child-added',guard('takeover/split-bar', queue),'child-removed',guard('takeover/split-bar', queue),owner);
    lm.connectObject('monitors-changed',guard('takeover/split-bar', queue),owner);
    settings.connectObject('changed::app-dock-side',guard('takeover/split-bar', queue),'changed::bar-layout',guard('takeover/split-bar', queue),'changed::app-icon-size',guard('takeover/split-bar', ()=>{bar.apps?.resize?.();queue();}),owner);
    u.push(() => {
        for(const actor of [box,panel._leftBox,panel._rightBox,panel._centerBox,bar.apps]) actor.disconnectObject(owner);
        lm.disconnectObject(owner);settings.disconnectObject(owner);if(queued)GLib.source_remove(queued);
    }, 'split bar layout signals');
    panel.hide();
    panel.connectObject('notify::visible',guard('takeover/split-bar', ()=>{if(panel.visible)panel.hide();}),owner);
    u.push(()=>panel.disconnectObject(owner),'the panel stays hidden');
    queue();
}
