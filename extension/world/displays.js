// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// One canvas per logical display. Native apps on sibling displays remain interactive.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {World,isWorldWindow} from './world.js';
import {displayKey,monitorAt,moveFrame} from '../lib/displays.js';
import * as Cam from '../lib/camera.js';
import {placeWindow} from '../windows/views.js';
import {guard} from '../lib/guard.js';
import {_, fmt} from '../lib/i18n.js';

export const DisplayWorlds=GObject.registerClass({Signals:{
    opened:{},closed:{},'camera-changed':{},regrouped:{},'active-changed':{},'displays-changed':{},
}},class DisplayWorlds extends GObject.Object {
    _init(opts) {
        super._init();this._opts=opts;this.lenses=new Map();this._cache=new Map();this._homes=new Map();this._homeWatched=new WeakSet();
        this._activeIndex=Main.layoutManager.primaryIndex;this._gone=false;this._generation=0;
        this._build(Main.layoutManager.monitors.map(m=>({m,key:`display:${m.index}`})));
        Main.layoutManager.connectObject('monitors-changed',guard('world/displays', ()=>this.refresh()),this);
        global.display.connectObject('notify::focus-window',guard('world/displays', ()=>{
            const w=global.display.focus_window;if(w&&isWorldWindow(w)&&this.nativeFocusAllowed())this.activate(w.get_monitor());
        }),'window-created',guard('world/displays', (_d,w)=>{
            let attempts=0;
            const id=GLib.timeout_add(GLib.PRIORITY_DEFAULT,50,guard('world/displays', ()=>{
                const exists=global.get_window_actors().some(a=>a.meta_window===w),r=exists?w.get_frame_rect():null;
                if(!this._gone&&exists&&isWorldWindow(w)&&(!r.width||!r.height||this._reconfiguring)&&++attempts<40)return GLib.SOURCE_CONTINUE;
                this._createdIds.delete(id);if(!this._gone&&exists&&isWorldWindow(w))this.remember(w);return GLib.SOURCE_REMOVE;
            }));this._createdIds.add(id);
        }),'grab-op-end',guard('world/displays', (_d,w)=>{if(w&&isWorldWindow(w)&&!this._reconfiguring)this.remember(w);}),this);
        this._createdIds=new Set();
        global.stage.connectObject('captured-event',guard('world/displays', (_s,e)=>{
            if([Clutter.EventType.BUTTON_PRESS,Clutter.EventType.TOUCH_BEGIN].includes(e.type())) {
                this._focusTarget=null;
                const [x,y]=e.get_coords(),m=monitorAt(Main.layoutManager.monitors,x,y);if(m)this.activate(m.index);
            }
            return Clutter.EVENT_PROPAGATE;
        }),this);
        global.stage.connectObject('notify::key-focus',guard('world/displays', ()=>{
            const w=global.display.focus_window;if(w&&isWorldWindow(w)&&this.nativeFocusAllowed())this.activate(w.get_monitor());
        }),this);
        for(const a of global.get_window_actors())if(isWorldWindow(a.meta_window))this.remember(a.meta_window);
        this.refresh();
    }
    get activeLens(){return this.forMonitor(this._activeIndex);}
    get monitor(){return this.activeLens?._monitor()??Main.layoutManager.primaryMonitor;}
    get count(){return this.lenses.size;}
    get primaryLens(){return this.forMonitor(Main.layoutManager.primaryIndex);}
    nativeFocusAllowed() {
        if(this._gone||this._reconfiguring||this._opts.magnetic?.()?.busy||Main.modalCount>0)return false;
        const handoff=this._focusTarget;
        if(handoff) {
            if(Date.now()>handoff.until||!global.get_window_actors().some(a=>a.meta_window===handoff.window))this._focusTarget=null;
            else if(global.display.focus_window!==handoff.window||this.forMonitor(handoff.window.get_monitor()).state!=='closed')return false;
            else this._focusTarget=null;
        }
        for(let a=global.stage.get_key_focus();a&&a!==global.stage;a=a.get_parent()) {
            if(a===global.window_group)return true;
            if(a instanceof St.Widget)return false;
        }
        return true;
    }
    forMonitor(index){return this.lenses.get(index)??this.lenses.get(Main.layoutManager.primaryIndex)??this.lenses.values().next().value;}
    keyForMonitor(index){return this.forMonitor(index)?.displayKey;}
    indexForKey(key){return [...this.lenses].find(([,w])=>w.displayKey===key)?.[0]??null;}
    // a shortcut acts on the display under the pointer (the user, 17 Dec: "it works on the desktop where the mouse is, not
    // where the mouse clicked"); clicking still makes a display active
    activateAtPointer(){const [x,y]=global.get_pointer(),m=monitorAt(Main.layoutManager.monitors,x,y);if(m)this.activate(m.index);return m?.index??null;}
    activate(index) {
        if(!this.lenses.has(index)||index===this._activeIndex)return;
        this._activeIndex=index;this.emit('active-changed');
    }
    _build(displays) {
        const active=this.activeLens,before=[...this.lenses.values()],next=new Map(),resume=[];
        for(const {m,key} of displays) {
            let lens=before.find(w=>w.displayKey===key)||before.find(w=>w.displayKey.startsWith('display:')&&w.displayMonitor.index===m.index);
            if(!lens) {
                lens=new World({...this._opts,monitor:()=>lens.displayMonitor,
                    primaryStage:()=>lens.displayMonitor.index===Main.layoutManager.primaryIndex&&(this._opts.mantiqShown?.()??true),
                    openPrimary:async id=>{this.activate(Main.layoutManager.primaryIndex);const w=this.primaryLens;
                        if(!w.isOpen)await w.open();return id==='home'?w.flyHome():w.flyToRegion(id);},
                    nonModal:()=>this.count>1,activate:()=>this.activate(lens.displayMonitor.index),
                    beforeClose:()=>this.closeMenu(),
                    beforeHandoff:w=>this._guardFocus(w),
                    beforeOpen:()=>this._opts.beforeOpen?.(lens.displayMonitor.index),
                    appsPlace:vp=>this._opts.appsPlace?.(vp,lens),
                    focusRemote:w=>{if(w.get_monitor()===lens.displayMonitor.index)return false;this.focusWindow(w);return true;},
                    transfer:(w,point)=>this.transfer(w,lens,point),
                    moveMenu:(w,tile)=>this.moveMenu(w,tile,lens)});
                Main.layoutManager.uiGroup.insert_child_below(lens,Main.layoutManager.panelBox);
                for(const signal of ['opened','closed','camera-changed','regrouped'])lens.connectObject(signal,()=>{
                    this.eventLens=lens;
                    if(signal==='camera-changed'&&lens.layout)this._cache.set(lens.displayKey,{cam:{...lens.cam},place:lens._place});
                    this.emit(signal);this.eventLens=null;
                },this);
                // Existing controllers and private single-display tests keep their World API.
                for(const name of Object.keys(lens))if(!(name in this)&&!name.startsWith('_display'))
                    Object.defineProperty(this,name,{configurable:true,get:()=>this.activeLens?.[name],set:v=>{if(this.activeLens)this.activeLens[name]=v;}});
                const view=this._cache.get(key);if(view?.wasOpen)resume.push([lens,view]);
            }
            lens.displayMonitor=m;lens.displayKey=key;
            lens._syncGeometry();if(lens.isOpen)lens.relayout(0);
            next.set(m.index,lens);
        }
        this.lenses=next;
        for(const lens of before)if(![...next.values()].includes(lens)) {
            if(lens.layout)this._cache.set(lens.displayKey,{cam:{...lens.cam},place:lens._place,wasOpen:lens.isOpen});
            lens.closeNow('display-removed');lens.disconnectObject(this);lens.destroy();
        }
        this._activeIndex=[...next].find(([,lens])=>lens===active)?.[0]??Main.layoutManager.primaryIndex;
        for(const lens of next.values())if(lens.isOpen) {
            if(next.size>1&&lens._grab){Main.popModal(lens._grab);lens._grab=null;}
            else if(next.size===1&&!lens._grab){lens._grab=Main.pushModal(global.stage,{actionMode:Shell.ActionMode.OVERVIEW});lens.grab_key_focus();}
        }
        for(const [lens,view] of resume)lens.open({passive:true,from:null,resume:view});
        // Releasing the old single-display modal restores its pre-canvas native
        // focus. Keep keyboard ownership on the still-open lens after hotplug.
        if(this.activeLens?.isOpen)this.activeLens.grab_key_focus();
    }
    async refresh() {
        const generation=++this._generation;this._reconfiguring=true;this.closeMenu();this._opts.beforeDisplaysChange?.();
        let logical=[];
        try {
            const state=await new Promise((resolve,reject)=>Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig',
                '/org/gnome/Mutter/DisplayConfig','org.gnome.Mutter.DisplayConfig','GetCurrentState',null,null,
                Gio.DBusCallFlags.NONE,2000,null,(bus,r)=>{try{resolve(bus.call_finish(r).deep_unpack());}catch(e){reject(e);}}));
            logical=state[2];
        }catch(e){console.warn(`stage-world: display identity: ${e.message}`);}
        if(this._gone||generation!==this._generation)return;
        const displays=Main.layoutManager.monitors.map(m=>{
            const l=logical.find(r=>r[0]===m.x&&r[1]===m.y);
            return {m,key:l?displayKey(l[5]):this.lenses.get(m.index)?.displayKey??`display:${m.index}`};
        });
        // Adopt stable identities for windows recorded before DisplayConfig answered.
        for(const home of this._homes.values())if(home.key.startsWith('display:')) {
            const d=displays.find(d=>d.m.index===home.monitor.index);if(d)home.key=d.key;
        }
        this._build(displays);
        for(const [w,home] of this._homes) {
            if(!global.get_window_actors().some(a=>a.meta_window===w)){this._homes.delete(w);continue;}
            const wanted=this.indexForKey(home.key);
            if(wanted!==null&&w.get_monitor()!==wanted)this.moveWindow(w,wanted,{remember:false,rect:home.rect,detach:false});
            else if(wanted===null&&this.lenses.size) {
                const m=Main.layoutManager.primaryMonitor;
                const fullscreen=w.is_fullscreen();
                placeWindow(w,{monitor:m.index,rect:moveFrame(home.rect,home.monitor,m),minimized:w.minimized,maximized:home.maximized,fullscreen});
            }
        }
        this._reconfiguring=false;this.emit('displays-changed');
    }
    remember(w,{index=w?.get_monitor(),rect=null}={}) {
        if(this._gone||this._reconfiguring||!w||w.get_transient_for())return;
        const m=Main.layoutManager.monitors[index];if(!m)return;
        const r=w.get_frame_rect();if(!r.width||!r.height)return;this._homes.set(w,{key:this.keyForMonitor(m.index),monitor:{...m},rect:rect??{x:r.x,y:r.y,w:r.width,h:r.height},
            maximized:!!(w.is_maximized?.()||(w.maximized_horizontally&&w.maximized_vertically))});
        if(!this._homeWatched.has(w)){w.connectObject('unmanaged',guard('world/displays', ()=>this._homes.delete(w)),this);this._homeWatched.add(w);}
    }
    moveWindow(w,index,{remember=true,rect=null,detach=true}={}) {
        const to=Main.layoutManager.monitors[index];if(!to)return false;
        const group=this._opts.magnetic?.()?.forWindow(w);if(group&&detach)this._opts.magnetic().remove(w);
        const from=Main.layoutManager.monitors[w.get_monitor()],r=w.get_frame_rect();
        const fullscreen=w.is_fullscreen();
        const wanted=rect?moveFrame(rect,to,to):moveFrame({x:r.x,y:r.y,w:r.width,h:r.height},from,to);
        placeWindow(w,{monitor:index,rect:wanted,minimized:w.minimized,fullscreen,
            maximized:!!(w.is_maximized?.()||(w.maximized_horizontally&&w.maximized_vertically))});
        this._opts.windowMoved?.(w,from?.index,index);
        if(remember)this.remember(w,{index,rect:wanted});this._queueRelayout();return true;
    }
    transfer(w,source,point) {
        const m=monitorAt(Main.layoutManager.monitors,point.x,point.y);if(!m||m.index===source.displayMonitor.index)return false;
        const target=this.forMonitor(m.index),pt=Cam.toWorld(target.cam,target.vp,point.x-m.x,point.y-m.y);
        const hit=target.isOpen?target.magneticTargetAt(w,pt):null;
        this.moveWindow(w,m.index);this.activate(m.index);
        target._place='free';
        if(hit)this._opts.magnetic?.()?.attach(w,hit.window,hit.edge);
        else if(!target.isOpen)this.focusWindow(w);
        if(target.isOpen)target.grab_key_focus();
        this.relayout(240);return true;
    }
    moveMenu(w,tile,lens) {
        if(this.count<2)return false;this.closeMenu();
        const menu=this._moveMenu=new PopupMenu.PopupMenu(tile,.5,St.Side.TOP);
        menu.actor.connect('destroy',guard('world/displays', ()=>{if(this._moveMenu===menu)this._moveMenu=null;}));
        Main.uiGroup.add_child(menu.actor);menu.actor.hide();
        const manager=this._menuManager=new PopupMenu.PopupMenuManager(lens);manager.addMenu(menu);
        for(const [index] of this.lenses)if(index!==w.get_monitor())menu.addAction(index===lens.displayMonitor.index?_('Move to this display'):fmt(_('Move to display {n}'),{n:index+1}),()=>{
            const id=GLib.idle_add(GLib.PRIORITY_DEFAULT,guard('world/displays', ()=>{
                this._createdIds.delete(id);if(!this._gone){this.moveWindow(w,index);this.focusWindow(w);}return GLib.SOURCE_REMOVE;
            }));this._createdIds.add(id);
        });
        menu.open();return true;
    }
    closeMenu(){if(this._moveMenu){this._moveMenu.destroy();this._moveMenu=null;}this._menuManager=null;}
    _guardFocus(w){this._focusTarget={window:w,until:Date.now()+3000};}
    focusWindow(w,from=global.display.focus_window) {
        if(!w)return;this._guardFocus(w);const index=w.get_monitor();this.activate(index);
        return this.forMonitor(index).focusWindow(w,from?.get_monitor()===index?from:null);
    }
    close(w,how) {
        if(w&&w.get_monitor()!==this.monitor.index)return this.focusWindow(w);
        return this.activeLens.close(w,how);
    }
    relayout(ms=0){for(const lens of this.lenses.values())if(lens.isOpen)lens.relayout(ms);}
    _queueRelayout(){for(const lens of this.lenses.values())lens._queueRelayout();}
    _syncGeometry(){for(const lens of this.lenses.values())lens._syncGeometry();}
    stageChanged(){for(const lens of this.lenses.values())lens.stageChanged();}
    showAnswer(a){return this.primaryLens.showAnswer(a);}
    flyToCard(id){this.activate(Main.layoutManager.primaryIndex);return this.primaryLens.flyToCard(id);}
    closeAll(how='off'){for(const lens of this.lenses.values())lens.closeNow(how);}
    destroy() {
        this._gone=true;this._generation++;this.closeMenu();
        Main.layoutManager.disconnectObject(this);global.display.disconnectObject(this);global.stage.disconnectObject(this);
        for(const id of this._createdIds)GLib.source_remove(id);this._createdIds.clear();
        for(const w of this._homes.keys())w.disconnectObject(this);this._homes.clear();
        for(const lens of this.lenses.values()){lens.disconnectObject(this);lens.closeNow();lens.destroy();}this.lenses.clear();
    }
});

for(let prototype=World.prototype;prototype&&prototype!==GObject.Object.prototype;prototype=Object.getPrototypeOf(prototype))
for(const name of Object.getOwnPropertyNames(prototype)) {
    if(name==='constructor'||name==='_init'||name in DisplayWorlds.prototype)continue;
    const d=Object.getOwnPropertyDescriptor(prototype,name);
    if(typeof d.value==='function')Object.defineProperty(DisplayWorlds.prototype,name,{value:function(...args){return this.activeLens?.[name](...args);}});
    else if(d.get)Object.defineProperty(DisplayWorlds.prototype,name,{get(){return this.activeLens?.[name];}});
}
for(const name of ['_layoutDirty','_reflowUntil','_relayoutId','_detailId'])
    if(!(name in DisplayWorlds.prototype))Object.defineProperty(DisplayWorlds.prototype,name,{
        get(){return this.activeLens?.[name];},set(value){if(this.activeLens)this.activeLens[name]=value;}});
