// The bottom bar, borrowing GNOME's panel contents and restoring them on disable. Since 12 Dec it is one bar (the user:
// "combine these together"): Mantiq's mark (Super), the ask field and the status sit on one surface, centred (A) or
// edge to edge (B, Settings › Bar and apps). The app strip floats on its own at the side.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {VERTICAL} from '../compat.js';
import {ONE_BAR, iconSizes, oneBarRects} from '../lib/bar.js';
import {guard} from '../lib/guard.js';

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
    bar.parts = {super:superPart,ask,status,apps};
    for (const part of [one, ...Object.values(bar.parts)]) part.stageOwnInput = true;
    for (const part of [one,divider,superPart,ask,status]) frame.add_child(part);
    // the time over the day at the bar's right end
    const clock = bar.clock;
    if (clock) {
        clock.stacked = true;
        u.push(() => {clock.stacked = false;}, 'the clock on one line');
    }
    lm.addChrome(apps, {affectsStruts:false, trackFullscreen:true});
    u.push(() => {lm.removeChrome(apps);apps.destroy();}, 'floating app strip');

    const boxes = [panel._leftBox,panel._centerBox,panel._rightBox];
    const saved = [...boxes,bar.mark,bar.ask].map(a => ({a,parent:a.get_parent(),index:a.get_parent().get_children().indexOf(a)}));
    // Restore the real panel boxes before their children; no borrowed actor is destroyed with a surface.
    u.push(() => {for (const {a,parent,index} of saved) move(a,parent,Math.min(index,parent.get_n_children()));}, 'split panel actors back');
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
    bar.dockScroll = appScroll;bar.statusScroll = statusScroll;
    for (const actor of [panel._centerBox,bar.apps]) for (const [key,value] of Object.entries(VERTICAL)) u.set(actor,key,value);
    bar.mark.add_style_class_name('stage-super-button');
    const markArt = bar.mark.get_child();bar.mark.set_child(null);
    const superContents = new St.BoxLayout({style_class:'stage-super-content',y_align:Clutter.ActorAlign.CENTER,x_align:Clutter.ActorAlign.CENTER,x_expand:true});
    // the mark alone; its name stays for screen readers
    superContents.add_child(markArt);
    bar.mark.set_child(superContents);bar.mark.accessible_name = 'Super: Stage home; double click for Applications';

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
    const filterIndicators=()=>{
        for(const [a,visible] of hidden)if(!boxes.includes(a.get_parent())||owned(a)) {
            a.disconnectObject(owner);hidden.delete(a);a.visible=visible;
        }
        for(const parent of boxes)for(const a of parent.get_children())if(!owned(a)) {
            if(!hidden.has(a)) {
                hidden.set(a,a.visible);
                a.connectObject('notify::visible',guard('takeover/split-bar', ()=>{if(a.visible)a.hide();}),'destroy',guard('takeover/split-bar', ()=>hidden.delete(a)),owner);
            }
            a.hide();
        }
    };
    u.push(()=>{for(const [a,visible] of hidden){a.disconnectObject(owner);a.visible=visible;}hidden.clear();},'legacy panel indicators');
    const setBox = (actor,r) => {actor.set_position(Math.round(r.x),Math.round(r.y));actor.set_size(Math.round(r.w),Math.round(r.h));};
    const layout = () => {
        const m = lm.primaryMonitor;if(!m)return;
        filterIndicators();
        const natural = statusNatural();measured = Math.round(natural);
        const statusWidth = Math.min(520,natural + 8);
        const appsHeight = panel._centerBox.get_preferred_height(42)[1] + 14;
        const layout = settings.get_string('bar-layout') === 'wide' ? 'wide' : 'centred';
        const z = iconSizes(settings.get_string('app-icon-size'));
        const r = oneBarRects(m,{statusWidth,appsHeight,side:settings.get_string('app-dock-side'),layout,stripW:z.stripW});
        for(const key of ['super','ask','status','apps']) setBox(bar.parts[key],r[key]);
        setBox(one,r.one);setBox(divider,r.divider);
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
        appScroll.set_size(z.button,r.apps.h-12);
        // no empty white pill (11 Dec: "show nothing if no app is running"): with Running only and nothing open,
        // the strip goes
        bar.parts.apps.visible = (bar.apps?.get_n_children?.() ?? 1) > 0;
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
