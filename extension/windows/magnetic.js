// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Magnetic tiling of real windows, formed and separated by dragging.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {showOsd} from '../compat.js';
import {fitTileRatios,parseTiles,tileLayout,tileRects,tileRegion,magneticTarget,magneticZone} from '../lib/magnetic.js';
import {matchView} from '../lib/windows.js';
import {ownerWindow,applicationOf} from './application-places.js';
import {placeWindow} from './views.js';
import {MOTION,move} from '../motion.js';
import {moveFrame} from '../lib/displays.js';
import {guard} from '../lib/guard.js';
import {_, ngettext, fmt} from '../lib/i18n.js';

const frame = w => {const r=w.get_frame_rect();return {x:r.x,y:r.y,w:r.width,h:r.height};};
const snapshot = w => ({app:applicationOf(w).id,title:w.get_title()??'',rect:frame(w),
    maximized:!!(w.is_maximized?.()||(w.maximized_horizontally&&w.maximized_vertically)),
    minimized:w.minimized,monitor:w.get_monitor(),workspace:w.get_workspace()?.index()??0});
// Always-on-top windows float: picture-in-picture
// windows keep themselves on top, and GNOME's "Always on Top" lets anyone keep a window out of tiling.
const usable = w => w.get_window_type()===Meta.WindowType.NORMAL&&!w.skip_taskbar&&!w.get_transient_for()&&!w.is_above?.()&&
    !w.is_fullscreen()&&(w.allows_resize?.()!==false||w.is_maximized?.()||w.maximized_horizontally);
const title = w => JSON.stringify(String(w?.get_title?.() ?? '?').slice(0, 40));
// what tiling did, with window titles: only in the test session (STAGE_WORLD_DEBUG=1, tools/nested.sh), never in daily use
const DEBUG = GLib.getenv('STAGE_WORLD_DEBUG') === '1';
const note = (...words) => {if (DEBUG) console.log(`stage-world: magnetic: ${words.join(' ')}`);};
const validOriginal = e => e?.rect&&['x','y','w','h'].every(k=>Number.isFinite(e.rect[k]))&&e.rect.w>0&&e.rect.h>0;

export class MagneticTiling {
    constructor({world,settings,presenter}) {
        this.world=world;this.settings=settings;this.presenter=presenter;
        this.groups=[];this._activeScopes=new Map();this._suspendedScopes=new Set();this.busy=false;this._gone=false;
        this._stored=parseTiles(settings.get_string('magnetic-tiles'));
        this._watched=new Set();this._timers=new Map();this._settleIds=new Map();this._chrome=[];
        this._recentRestores=new WeakMap();this._joinChain=Promise.resolve();
    }
    enable() {
        // Xorg's development reload unmanages every window before re-executing
        // Shell. Those are not app closes and must not erase saved membership.
        global.connectObject('shutdown',guard('windows/magnetic', ()=>{this._shuttingDown=true;}),this);
        this._context=global.context??global.stage.context;
        this._context.connectObject('prepare-shutdown',guard('windows/magnetic', ()=>{this._shuttingDown=true;}),this);
        global.display.connectObject('closing',guard('windows/magnetic', ()=>{this._shuttingDown=true;}),this);
        this.world.connectObject('opened',guard('windows/magnetic', ()=>this.hideChrome()),'closed',guard('windows/magnetic', ()=>this.syncChrome()),this);
        this.world.connectObject('displays-changed',guard('windows/magnetic', ()=>this._monitorsChanged()),this);
        Main.sessionMode.connectObject('updated',guard('windows/magnetic', ()=>{
            if(Main.sessionMode.isLocked) {this._stopNativeDrag();this.hideChrome();}
        }),this);
        Shell.WindowTracker.get_default().connectObject('tracked-windows-changed',guard('windows/magnetic', ()=>this._restore()),this);
        global.display.connectObject('grab-op-begin',guard('windows/magnetic', (d,w,op)=>this._nativeBegin(w,op)),
            'grab-op-end',guard('windows/magnetic', ()=>this._nativeEnd()),this);
        this._restore();
    }
    windows() {return global.get_window_actors().map(a=>a.meta_window).filter(usable);}
    get active(){return this._activeScopes.get(this.world.monitor.index)??null;}
    set active(g){if(g)this._activeScopes.set(this.world.monitor.index,g);else this._activeScopes.delete(this.world.monitor.index);}
    get _suspended(){return this._suspendedScopes.has(this.world.monitor.index);}
    set _suspended(on){if(on)this._suspendedScopes.add(this.world.monitor.index);else this._suspendedScopes.delete(this.world.monitor.index);}
    monitorFor(g){return this.world.indexForKey(g.monitorKey)??g.windows[0]?.get_monitor()??Main.layoutManager.primaryIndex;}
    forWindow(w) {const owner=ownerWindow(w);return this.groups.find(g=>g.windows.includes(owner))??null;}
    identity(w) {return this.forWindow(w)?tileRegion(this.forWindow(w).id):applicationOf(w).id;}
    attach(w,target,edge='right') {
        const join=async()=>{
            while(this.busy&&!this._gone)await this._sleep(25);
            if(this._gone||w===target||!this.windows().includes(w)||!this.windows().includes(target)) {
                note('attach refused:',title(w),'onto',title(target),this._gone?'(off)':w===target?'(same window)':'(a window cannot be tiled: fullscreen, fixed size, a dialog or skips the taskbar)');
                return null;
            }
            note('attach',title(w),'onto',title(target),edge,`(${w.get_client_type?.()===1?'X11':'Wayland'} / ${target.get_client_type?.()===1?'X11':'Wayland'})`);
            const source=this.forWindow(w),destination=this.forWindow(target);
            if(source&&source!==destination)this.remove(w,{why:'moving to another arrangement'});
            const windows=(destination?[...destination.windows]:[target]).filter(x=>x!==w);
            if(edge==='left'||edge==='top')windows.unshift(w);else windows.push(w);
            let g;
            try {
                g=await this.configure(windows,destination,{axis:['top','bottom'].includes(edge)?'vertical':'horizontal',
                    monitor:target.get_monitor(),
                    anchor:destination?.anchor??applicationOf(target).id});
            } catch(e) {
                note('attach failed:',e.message,JSON.stringify(this.lastFit??null));
                throw e;
            }
            note('tiled',g.windows.length,'apps',JSON.stringify(g.rects),'actual',JSON.stringify(g.windows.map(frame)));
            // Direct manipulation keeps the lens still. Entering a member is the
            // explicit gesture that travels into the completed arrangement.
            if(!this.world.isOpen)this.world.focusWindow(w);
            return g;
        };
        this._joinChain=this._joinChain.catch(()=>{}).then(join);return this._joinChain;
    }
    _nativeBegin(w,op) {
        if((op&~1024)!==Meta.GrabOp.MOVING||!w||!this.windows().includes(w)||this.world.isOpen||this.busy)return;
        // how it was before the drag (GNOME un-maximizes a window as its title bar is pulled): a pair that breaks
        // later gives it back this size, not the size where it was dropped
        this._stopNativeDrag();this._nativeDrag={w,before:frame(w),original:{...snapshot(w),monitorKey:this.world.keyForMonitor(w.get_monitor()),
            monitorBox:{...Main.layoutManager.monitors[w.get_monitor()]}}};
        this._nativeTick=GLib.timeout_add(GLib.PRIORITY_DEFAULT,32,guard('windows/magnetic', ()=>{this._nativeHint();return GLib.SOURCE_CONTINUE;}));
    }
    _nativeTarget() {
        const drag=this._nativeDrag;if(!drag)return null;
        const [x,y]=global.get_pointer(),targets=[];
        for(const w of global.display.sort_windows_by_stacking(this.windows()).reverse()) {
            if(w===drag.w||w.minimized)continue;
            targets.push({window:w,box:frame(w)});
        }
        // A background arrangement must not steal a drop from a visible window in front of it.
        const front=targets.find(({box:b})=>x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h);
        return magneticTarget({x,y},front?[front]:targets,24);
    }
    _nativeHint() {
        const hit=this._nativeTarget();
        if(!hit) {this._nativePreview?.hide();return;}
        if(!this._nativePreview) {
            this._nativePreview=new St.Widget({style_class:'stage-magnetic-preview',name:'stage-magnetic-preview',reactive:false});
            Main.layoutManager.addTopChrome(this._nativePreview);
        }
        const r=magneticZone(hit.box,hit.edge,12);
        move(this._nativePreview,{x:r.x,y:r.y,width:r.w,height:r.h},MOTION.feedback);
        if(!this._nativePreview.visible)this._nativePreview.opacity=0;
        this._nativePreview.show();move(this._nativePreview,{opacity:255},MOTION.feedback);
    }
    _stopNativeDrag() {
        if(this._nativeTick)GLib.source_remove(this._nativeTick);this._nativeTick=0;
        this._nativePreview?.destroy();this._nativePreview=null;this._nativeDrag=null;
    }
    _nativeEnd() {
        const drag=this._nativeDrag;if(!drag)return;
        const target=this._nativeTarget();this._stopNativeDrag();
        if(!this.windows().includes(drag.w))return;
        const r=frame(drag.w);
        if(Math.hypot(r.x-drag.before.x,r.y-drag.before.y)<6)return;
        note('title-bar drag ended:',title(drag.w),target?`onto ${title(target.window)} ${target.edge}`:'on no target');
        if(target) {
            if(!this.forWindow(drag.w))this._dragOriginal={w:drag.w,entry:drag.original};
            this.attach(drag.w,target.window,target.edge).catch(e=>showOsd(null,e.message,null,null))
                .finally(()=>{if(this._dragOriginal?.w===drag.w)this._dragOriginal=null;});
        }
        else if(this.forWindow(drag.w))this.remove(drag.w,{at:{x:r.x,y:r.y},why:'title bar pulled clear'});
        this.presenter._queue();
    }
    // Tiled windows are real windows on the desktop: they share the whole screen, less the floating bar, the app
    // strip and a 12 px margin. (Until 11 Dec this was the canvas's reading area, 30% shorter: an app needing
    // 600 px, ChatGPT on another user's screen, was offered 544 and the pair broke apart.)
    _area(index=this.world.monitor.index) {
        const lens=this.world.forMonitor(index);lens._syncGeometry();
        const m=lens._monitor(),gap=6;
        const bar=lens.primaryStage?(lens._opts.barInsets?.()??{top:0,bottom:0}):{top:0,bottom:48};
        const side=lens.primaryStage?(lens._opts.sideInsets?.()??{}):{};
        const x=m.x+gap+(side.left||0),y=m.y+gap+(bar.top||0);
        return {x:Math.round(x),y:Math.round(y),w:Math.round(m.width-2*gap-(side.left||0)-(side.right||0)),
            h:Math.round(m.height-2*gap-(bar.top||0)-(bar.bottom||0))};
    }
    _sleep(ms) {return new Promise(resolve=>{
        const id=GLib.timeout_add(GLib.PRIORITY_DEFAULT,ms,guard('windows/magnetic', ()=>{
            this._timers.delete(id);resolve(true);return GLib.SOURCE_REMOVE;
        }));this._timers.set(id,resolve);
    });}
    _apply(g) {
        if(this._gone) return;
        const rects=tileRects(g.layout,g.area,g.split,g.stack);
        g.until=Date.now()+800;g.rects=rects;
        g.windows.forEach((w,i)=>{
            if(!this.windows().includes(w)) return;
            placeWindow(w,{rect:rects[i],minimized:w.minimized,maximized:false,
                workspace:global.workspace_manager.get_active_workspace_index(),monitor:this.monitorFor(g)});
        });
        this.syncChrome();
    }
    async _fit(g) {
        const failure=()=>{this.lastFit={layout:g.layout,area:g.area,wanted:g.rects,
            actual:g.windows.map(w=>({title:w.get_title(),...frame(w),min:w.minimized,usable:this.windows().includes(w)}))};return false;};
        // Suspended Wayland clients do not acknowledge resizes while minimized. Wake the
        // selected members under the picker/canvas, then restore their prior visibility.
        const minimized=new Map(g.windows.map(w=>[w,w.minimized]));
        const visibility=(w,min)=>{
            if(w.minimized===min)return;
            const actor=w.get_compositor_private();if(actor)Main.wm.skipNextEffect(actor);
            if(min)w.minimize();else w.unminimize();
        };
        for(const w of g.windows) visibility(w,false);
        try {
        g.minima=g.windows.map(()=>({w:0,h:0}));
        for(let attempt=0;attempt<4;attempt++) {
            this._apply(g);
            for(let settle=0;settle<8;settle++) {
                if(!await this._sleep(100)||this._gone) return false;
                if(!g.windows.every(w=>this.windows().includes(w))) return failure();
                if(g.windows.every((w,i)=>{const r=frame(w),want=g.rects[i];return Math.abs(r.w-want.w)<=3&&Math.abs(r.h-want.h)<=3;}))break;
            }
            if(!g.windows.every(w=>this.windows().includes(w))) return failure();
            let fits=true;
            g.windows.forEach((w,i)=>{
                const actual=frame(w),r=g.rects[i];
                if(actual.w>r.w+3) {g.minima[i].w=actual.w;fits=false;}
                if(actual.h>r.h+3) {g.minima[i].h=actual.h;fits=false;}
            });
            if(fits) {
                // X11 clients can accept the new size while their frame still has
                // its earlier position. A valid fit includes placement, not just size.
                let stable=0;
                for(let settle=0;settle<8;settle++) {
                    if(!g.windows.every(w=>this.windows().includes(w)))return failure();
                    const aligned=g.windows.every((w,i)=>{
                        const r=frame(w),e=g.rects[i];
                        return Math.abs(r.x-e.x)<=3&&Math.abs(r.y-e.y)<=3&&r.w<=e.w+3&&r.h<=e.h+3;
                    });
                    if(aligned&&++stable>=2) {g.until=Date.now()+800;return true;}
                    if(!aligned) {
                        stable=0;
                        g.windows.forEach((w,i)=>w.move_frame(true,g.rects[i].x,g.rects[i].y));
                    }
                    if(!await this._sleep(100)||this._gone)return false;
                }
                continue;
            }
            // An earlier restore/configure can still be acknowledged after the first request.
            // Retry the requested frame once before treating the observed dimensions as minima.
            if(attempt===0)continue;
            const ratios=fitTileRatios(g.layout,g.area,g.minima,g.split,g.stack);
            if(!ratios) return failure();
            Object.assign(g,ratios);
        }
        return failure();
        } finally {
            if(!this._gone) for(const [w,min] of minimized) if(this.windows().includes(w)) visibility(w,min);
        }
    }
    async configure(windows,existing=null,{axis=existing?.axis??'horizontal',anchor=existing?.anchor,monitor=existing?this.monitorFor(existing):windows[0]?.get_monitor()}={}) {
        if(this.busy||this._gone) throw new Error(_('The tiles are still arranging.'));
        windows=[...new Set(windows)];
        if(windows.length<2||windows.length>32)throw new Error(_('No room for more tiles.'));
        if(windows.some(w=>!this.windows().includes(w))) throw new Error(_('One of those windows is no longer available.'));
        if(windows.some(w=>this.forWindow(w)&&this.forWindow(w)!==existing)) throw new Error(_('Separate this window before attaching it elsewhere.'));
        // Wayland applies frame changes asynchronously. Re-grouping just after Ungroup must
        // retain the requested original frame, rather than snapshotting a stale tiled frame.
        const original=w=>{
            if(this._dragOriginal?.w===w&&validOriginal(this._dragOriginal.entry))return this._dragOriginal.entry;
            const recent=this._recentRestores.get(w);
            return recent&&Date.now()-recent.at<800?recent.entry:{...snapshot(w),monitorKey:this.world.keyForMonitor(w.get_monitor()),
                monitorBox:{...Main.layoutManager.monitors[w.get_monitor()]}};
        };
        const before=new Map(windows.map(w=>[w,original(w)]));
        const g={id:existing?.id??GLib.uuid_string_random(),name:fmt(ngettext('{n} app','{n} apps',windows.length),{n:windows.length}),axis,anchor:anchor??applicationOf(windows[0]).id,windows,layout:tileLayout(windows.length,axis),
            monitorKey:this.world.keyForMonitor(monitor),
            split:existing?.split??.5,stack:existing?.stack??.5,area:this._area(monitor),
            originals:new Map(windows.map(w=>[w,existing?.originals.get(w)??original(w)]))};
        this.busy=true;this._candidate=g;
        try {
            for(let settle=0;settle<10;settle++) {
                const pending=windows.some(w=>{
                    const recent=this._recentRestores.get(w);
                    if(!recent||Date.now()-recent.at>1500)return false;
                    const r=frame(w);return ['x','y','w','h'].some(k=>Math.abs(r[k]-recent.entry.rect[k])>3);
                });
                if(!pending)break;
                if(!await this._sleep(100)||this._gone)throw new Error(_('The drag was canceled.'));
            }
            if(!await this._fit(g)||Main.sessionMode.isLocked) {
                if(!this._gone) for(const [w,e] of before) if(this.windows().includes(w)) placeWindow(w,e);
                throw new Error(_('These apps need more room to tile together.'));
            }
            if(existing) {
                for(const w of existing.windows) if(!windows.includes(w)) this._restoreWindow(w,existing.originals.get(w));
                this.groups=this.groups.filter(x=>x!==existing);
            }
            this.groups.push(g);windows.forEach(w=>{this._watch(w);this.world.remember(w);});
            this._save();this._changed();return g;
        } finally {
            this.busy=false;this._candidate=null;this.presenter._queue();
            if(this._refreshPending&&!this._gone) {this._refreshPending=false;this.refreshGeometry(true);}
        }
    }
    _watch(w) {
        if(this._watched.has(w)) return;this._watched.add(w);
        w.connectObject('unmanaged',guard('windows/magnetic', ()=>{
            if(this._shuttingDown)return;
            this._watched.delete(w);this.remove(w,{restore:false,why:'closed'});
        }),'position-changed',guard('windows/magnetic', ()=>this._checkMoved(w)),'size-changed',guard('windows/magnetic', ()=>this._checkMoved(w)),
        // made Always on Top while tiled: it leaves its group, where it was, and floats
        'notify::above',guard('windows/magnetic', ()=>{if(w.is_above?.()&&this.forWindow(w))this.remove(w,{restore:false,why:'always on top'});}),this);
    }
    _checkMoved(w) {
        const g=this.forWindow(w);
        if(!g||this._shuttingDown||this._drag||this._nativeDrag||this._suspendedScopes.has(w.get_monitor())) return;
        // Do not discard configure events during the grace period. Some arrive
        // after fitting has finished; verify them once the client has settled.
        if(this.busy||Date.now()<g.until||this.world.forMonitor(w.get_monitor()).isOpen) {this._settleGeometry(g);return;}
        const r=frame(w),expected=g.rects?.[g.windows.indexOf(w)];
        if(expected&&['x','y','w','h'].some(k=>Math.abs(r[k]-expected[k])>24))
            this.remove(w,{restore:false,why:`it moved by itself: ${JSON.stringify(r)}, its place ${JSON.stringify(expected)}`});
    }
    _settleGeometry(g) {
        if(this._settleIds.has(g))GLib.source_remove(this._settleIds.get(g));
        const id=GLib.timeout_add(GLib.PRIORITY_DEFAULT,Math.max(120,(g.until??0)-Date.now()+30),guard('windows/magnetic', ()=>{
            this._settleIds.delete(g);
            if(this._gone||this._shuttingDown||!this.groups.includes(g)||this._suspended)return GLib.SOURCE_REMOVE;
            if(this.busy||this._drag||this._nativeDrag||Date.now()<g.until) {
                this._settleGeometry(g);return GLib.SOURCE_REMOVE;
            }
            const drift=g.windows.some((w,i)=>{
                const r=frame(w),e=g.rects?.[i];
                return e&&(Math.abs(r.x-e.x)>3||Math.abs(r.y-e.y)>3||r.w>e.w+3||r.h>e.h+3);
            });
            if(drift)this.refreshGeometry(true);
            else if(this.world.isOpen)this.world._queueRelayout();
            return GLib.SOURCE_REMOVE;
        }));
        this._settleIds.set(g,id);
    }
    _restoreWindow(w,e) {
        if(this.windows().includes(w)&&validOriginal(e)) {
            const index=e.monitorKey?(this.world.indexForKey(e.monitorKey)??w.get_monitor()):e.monitor;
            const m=Main.layoutManager.monitors[index];
            if(m) e={...e,monitor:index,rect:e.monitorBox&&['x','y','width','height'].some(k=>e.monitorBox[k]!==m[k])?
                moveFrame(e.rect,e.monitorBox,m):e.rect};
            this._recentRestores.set(w,{entry:e,at:Date.now()});placeWindow(w,e);
        }
    }
    remove(w,{restore=true,at=null,why='asked'}={}) {
        const g=this.forWindow(w);if(!g) return false;
        note('separate',title(w),'from',g.windows.length,'apps:',why);
        g.until=Date.now()+800;
        const original=g.originals.get(w);
        const restored=at&&original?{...original,minimized:false,rect:{...original.rect,x:at.x,y:at.y}}:original;
        w.disconnectObject(this);this._watched.delete(w);
        g.windows=g.windows.filter(x=>x!==w);g.originals.delete(w);
        if(restore) this._restoreWindow(w,restored);
        if(g.windows.length<2) {
            for(const member of g.windows) this._restoreWindow(member,g.originals.get(member));
            this.groups=this.groups.filter(x=>x!==g);
            this._stored=this._stored.filter(x=>x.id!==g.id);
            if(this.active===g) this.active=null;
        } else {
            g.layout=tileLayout(g.windows.length,g.axis);g.name=fmt(ngettext('{n} app','{n} apps',g.windows.length),{n:g.windows.length});this._apply(g);
        }
        this._save();this._changed();this.presenter._queue();return true;
    }
    dissolve(g) {
        if(!this.groups.includes(g)) return;
        g.until=Date.now()+800;
        for(const w of g.windows) {
            this._restoreWindow(w,g.originals.get(w));w.disconnectObject(this);this._watched.delete(w);
        }
        this.groups=this.groups.filter(x=>x!==g);this._stored=this._stored.filter(x=>x.id!==g.id);
        if(this.active===g) this.active=null;
        this._save();this._changed();this.presenter._queue();
    }
    enter(g) {if(this.groups.includes(g)) this.world.focusWindow(g.windows[0]);}
    present(w) {
        const g=this.forWindow(w),previous=this.active;this.active=g;this._suspended=false;
        if(g&&g!==previous) this._apply(g);else if(!g) this.hideChrome();
    }
    canvas(index=this.world.monitor.index) {
        this._activeScopes.delete(index);this._suspendedScopes.delete(index);this.hideChrome();
        for(const g of this.groups) if(this.monitorFor(g)===index)this._apply(g);
    }
    suspend() {this.active=null;this._suspended=true;this.hideChrome();}
    async moveGroup(g,index) {
        while(this.busy&&!this._gone)await this._sleep(25);
        if(this._gone||!this.groups.includes(g)||!Main.layoutManager.monitors[index])return false;
        const old=this.monitorFor(g);if(index===old)return true;
        const previous={key:g.monitorKey,area:g.area,originals:g.originals};
        const from=Main.layoutManager.monitors[old],to=Main.layoutManager.monitors[index];
        this.busy=true;
        try {
            g.monitorKey=this.world.keyForMonitor(index);g.area=this._area(index);
            g.originals=new Map([...g.originals].map(([w,e])=>[w,{...e,monitor:index,monitorKey:g.monitorKey,monitorBox:{...to},rect:moveFrame(e.rect,from,to)}]));
            if(!await this._fit(g)) {
                g.monitorKey=previous.key;g.area=previous.area;g.originals=previous.originals;await this._fit(g);return false;
            }
            this._activeScopes.delete(old);this._activeScopes.set(index,g);
            this.presenter.scope(old).active=null;
            for(const w of g.windows)this.world.remember(w);
            this.world.activate(index);this._save();this._changed();
        } finally {this.busy=false;this.presenter._queue();}
        const source=this.world.forMonitor(old),target=this.world.forMonitor(index);
        if(!source.isOpen)source.open({passive:true,from:null});
        if(!target.isOpen)this.world.focusWindow(g.windows[0]);
        else target.grab_key_focus();
        return true;
    }
    regions(regions,windows=this.windows()) {
        const allowed=new Set(windows),groups=this.groups.filter(g=>g.windows.every(w=>allowed.has(w)));
        const members=new Set(groups.flatMap(g=>g.windows));
        const emitted=new Set(),out=[];
        const add=g=>{if(emitted.has(g))return;emitted.add(g);out.push({id:tileRegion(g.id),title:g.name,kind:'magnetic',
            application:true,magneticGroup:g,appIds:[...new Set(g.windows.map(w=>applicationOf(w).id))],
            amber:g.windows.some(w=>w.demands_attention||w.urgent),windows:[...g.windows],dots:[]});};
        for(const r of regions) {
            for(const g of groups)if(g.anchor===r.app)add(g);
            const remaining={...r,windows:r.windows.filter(w=>!members.has(w)),dots:r.dots.filter(w=>!members.has(w))};
            if(remaining.windows.length||remaining.dots.length)out.push(remaining);
        }
        for(const g of groups)add(g);
        return out;
    }
    _changed() {
        if(this.world.isOpen) this.world.relayout(MOTION.reflow);
        this.syncChrome();
    }
    _save() {
        if(this._shuttingDown)return;
        const ids=new Set(this.groups.map(g=>g.id));
        this._stored=[...this._stored.filter(g=>!ids.has(g.id)),...this.groups.map(g=>({id:g.id,
            layout:g.layout,axis:g.axis,anchor:g.anchor,monitorKey:g.monitorKey,split:g.split,stack:g.stack,members:g.windows.map(w=>({app:applicationOf(w).id,
                title:w.get_title()??'',original:g.originals.get(w)}))}))];
        this.settings.set_string('magnetic-tiles',JSON.stringify(this._stored));
    }
    _restore() {
        if(this._gone||this.busy) return;
        const available=this.windows().filter(w=>!this.forWindow(w));
        let restored=false;
        for(const saved of this._stored) {
            if(this.groups.some(g=>g.id===saved.id)) continue;
            const open=available.map((w,id)=>({id,app:applicationOf(w).id,title:w.get_title()??''}));
            const indices=matchView(saved.members,open);
            if(indices.some(i=>i===null)) continue;
            const windows=indices.map(i=>available[i]);
            const g={id:saved.id,name:fmt(ngettext('{n} app','{n} apps',saved.members.length),{n:saved.members.length}),axis:saved.axis,anchor:saved.anchor,layout:saved.layout,split:saved.split,stack:saved.stack,
                monitorKey:saved.monitorKey??this.world.keyForMonitor(windows[0].get_monitor()),
                area:this._area(this.world.indexForKey(saved.monitorKey)??windows[0].get_monitor()),windows,originals:new Map(windows.map((w,i)=>[w,
                    validOriginal(saved.members[i].original)?saved.members[i].original:snapshot(w)]))};
            this.groups.push(g);windows.forEach(w=>{this._watch(w);available.splice(available.indexOf(w),1);});
            this._apply(g);
            restored=true;
        }
        if(restored) {this._changed();this.refreshGeometry(true);}
    }
    _monitorsChanged() {
        this._stopNativeDrag();this.hideChrome();
        for(const g of this.groups)if(g.monitorKey?.startsWith('display:'))g.monitorKey=this.world.keyForMonitor(g.windows[0].get_monitor());
        this._activeScopes=new Map([...this._activeScopes.values()].filter(g=>this.groups.includes(g)).map(g=>[this.monitorFor(g),g]));
        this._suspendedScopes.clear();
        this.refreshGeometry(true);
    }
    async refreshGeometry(force=false) {
        if(this._gone) return;
        if(this.busy) {this._refreshPending=true;return;}
        const groups=this.groups.filter(g=>force||['x','y','w','h'].some(k=>g.area[k]!==this._area(this.monitorFor(g))[k]));
        if(!groups.length) return;
        this.busy=true;
        try {
            for(const g of groups) {
                g.area=this._area(this.monitorFor(g));
                if(!await this._fit(g)&&!this._gone) {
                    this.dissolve(g);showOsd(null,fmt(_('{name} needs more room; its windows were restored'),{name:g.name}),null,null);
                }
            }
        } finally {
            this.busy=false;
            if(!this._gone) {this._changed();this.presenter._queue();}
            if(this._refreshPending&&!this._gone) {this._refreshPending=false;this.refreshGeometry();}
        }
    }
    hideChrome() {
        if(this._dragGrab) {this._dragGrab.dismiss();this._dragGrab=null;this._drag=null;}
        this._groupDrag=null;this._groupGrip=null;
        for(const actor of this._chrome) actor.destroy();this._chrome=[];this._chromeGroup=null;
    }
    _dividerRects(g) {
        const a=g.area,r=g.rects[0],out=[];
        if(['pair','trio','quad'].includes(g.layout))out.push({axis:'split',r:{x:r.x+r.w,y:a.y,w:12,h:a.h}});
        if(['stacked','trio-stacked','quad'].includes(g.layout))out.push({axis:'stack',r:{x:a.x,y:r.y+r.h,w:a.w,h:12}});
        if(g.layout==='trio') {const q=g.rects[1];out.push({axis:'stack',r:{x:q.x,y:q.y+q.h,w:q.w,h:12}});}
        if(g.layout==='trio-stacked') {const q=g.rects[1];out.push({axis:'split',r:{x:q.x+q.w,y:q.y,w:12,h:q.h}});}
        return out;
    }
    syncChrome() {
        const g=this.active;
        if(!g||this.world.state!=='closed'||this._gone||Main.sessionMode.isLocked||this._suspended) {this.hideChrome();return;}
        if(this._chromeGroup===g&&this._chromeLayout===g.layout) {this._positionChrome(g);return;}
        this.hideChrome();
        for(const divider of this._dividerRects(g))this._divider(g,divider.axis,divider.r);
        if(this.world.count>1)this._moveGrip(g);
        this._chromeGroup=g;this._chromeLayout=g.layout;
    }
    _positionChrome(g) {
        this._dividerRects(g).forEach(({r},i)=>{const b=this._chrome[i];if(!b)return;b.set_position(r.x,r.y);b.set_size(r.w,r.h);});
        this._groupGrip?.set_position(g.area.x+g.area.w/2-22,g.area.y-24);
    }
    _moveGrip(g) {
        const b=this._groupGrip=new St.Button({style_class:'stage-tile-move-grip',reactive:true,can_focus:true,
            accessible_name:_('Drag tiled apps to another display'),x:g.area.x+g.area.w/2-22,y:g.area.y-24,width:44,height:20,
            child:new St.Icon({icon_name:'view-grid-symbolic',icon_size:14})});
        b.connect('button-press-event',guard('windows/magnetic', (_a,e)=>{
            if(e.get_button()!==1)return Clutter.EVENT_PROPAGATE;
            this._groupDrag=g;this._dragGrab=global.stage.grab(b);return Clutter.EVENT_STOP;
        }));
        b.connect('motion-event',guard('windows/magnetic', (_a,e)=>{
            if(!this._groupDrag)return Clutter.EVENT_PROPAGATE;
            const [x,y]=e.get_coords(),m=Main.layoutManager.monitors.find(m=>x>=m.x&&y>=m.y&&x<m.x+m.width&&y<m.y+m.height);
            if(m&&m.index!==this.monitorFor(g)) {
                if(!this._nativePreview){this._nativePreview=new St.Widget({style_class:'stage-magnetic-preview'});Main.layoutManager.addTopChrome(this._nativePreview);}
                const r=this._area(m.index);this._nativePreview.set({x:r.x,y:r.y,width:r.w,height:r.h});this._nativePreview.show();
            }else this._nativePreview?.hide();return Clutter.EVENT_STOP;
        }));
        b.connect('button-release-event',guard('windows/magnetic', (_a,e)=>{
            const [x,y]=e.get_coords(),m=Main.layoutManager.monitors.find(m=>x>=m.x&&y>=m.y&&x<m.x+m.width&&y<m.y+m.height);
            this._dragGrab?.dismiss();this._dragGrab=null;this._groupDrag=null;this._nativePreview?.destroy();this._nativePreview=null;
            if(m)this.moveGroup(g,m.index);return Clutter.EVENT_STOP;
        }));
        Main.layoutManager.addTopChrome(b);this._chrome.push(b);
    }
    _divider(g,axis,r) {
        const b=new St.Button({style_class:`stage-magnetic-divider ${axis}`,reactive:true,can_focus:true,track_hover:true,
            accessible_name:axis==='split'?_('Resize columns between tiled apps; use arrow keys'):_('Resize rows between tiled apps; use arrow keys'),
            x:r.x,y:r.y,width:r.w,height:r.h});
        b.set_child(new St.Widget({style_class:`stage-magnetic-handle ${axis}`,
            x_align:Clutter.ActorAlign.CENTER,y_align:Clutter.ActorAlign.CENTER}));
        const move=ratio=>{
            const ratios=fitTileRatios(g.layout,g.area,g.minima??g.windows.map(()=>({w:0,h:0})),
                axis==='split'?ratio:g.split,axis==='stack'?ratio:g.stack);
            if(ratios) {Object.assign(g,ratios);this._apply(g);}
        };
        b.connect('button-press-event',guard('windows/magnetic', (_a,e)=>{
            if(e.get_button()!==1) return Clutter.EVENT_PROPAGATE;
            b.grab_key_focus();
            this._drag={g,axis,split:g.split,stack:g.stack};this._dragGrab=global.stage.grab(b);
            return Clutter.EVENT_STOP;
        }));
        b.connect('motion-event',guard('windows/magnetic', (_a,e)=>{
            if(!this._drag) return Clutter.EVENT_PROPAGATE;
            const [x,y]=e.get_coords();move(axis==='split'?(x-g.area.x)/g.area.w:(y-g.area.y)/g.area.h);
            return Clutter.EVENT_STOP;
        }));
        b.connect('button-release-event',guard('windows/magnetic', ()=>{this._finishResize(g);return Clutter.EVENT_STOP;}));
        b.connect('key-press-event',guard('windows/magnetic', (_a,e)=>{
            const sym=e.get_key_symbol();
            const step=[Clutter.KEY_Left,Clutter.KEY_Up].includes(sym)?-.02:
                [Clutter.KEY_Right,Clutter.KEY_Down].includes(sym)?.02:0;
            if(!step) return Clutter.EVENT_PROPAGATE;
            move(g[axis]+step);this._save();return Clutter.EVENT_STOP;
        }));
        Main.layoutManager.addTopChrome(b);this._chrome.push(b);
    }
    async _finishResize(g) {
        const previous=this._drag;
        this._dragGrab?.dismiss();this._dragGrab=null;this._drag=null;
        this.busy=true;
        try {
            if(!await this._fit(g)&&previous&&!this._gone) {
                g.split=previous.split;g.stack=previous.stack;this._apply(g);
                showOsd(null,_('These apps need more room'),null,null);
            }
            if(!this._gone) this._save();
        } finally {
            this.busy=false;if(!this._gone)this.syncChrome();
            if(this._refreshPending&&!this._gone) {this._refreshPending=false;this.refreshGeometry(true);}
        }
    }
    destroy() {
        this._gone=true;this._stopNativeDrag();this.hideChrome();
        global.disconnectObject(this);this._context.disconnectObject(this);
        for(const id of this._settleIds.values())GLib.source_remove(id);this._settleIds.clear();
        global.display.disconnectObject(this);
        this.world.disconnectObject(this);Main.layoutManager.disconnectObject(this);Main.sessionMode.disconnectObject(this);
        Shell.WindowTracker.get_default().disconnectObject(this);
        for(const [id,resolve] of this._timers) {GLib.source_remove(id);resolve(false);}this._timers.clear();
        const restore=new Map();
        for(const g of [...this.groups,...(this._candidate?[this._candidate]:[])]) for(const entry of g.originals) restore.set(...entry);
        for(const w of this._watched) w.disconnectObject(this);this._watched.clear();
        for(const [w,e] of restore) this._restoreWindow(w,e);
        this.groups=[];this.active=null;
    }
}
