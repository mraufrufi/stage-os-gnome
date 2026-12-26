// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Secondary displays contain application controls only; the complete Stage stays on the primary.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {iconSizes, stripInset} from '../lib/bar.js';
import {BarApps} from './items.js';
import {displayUiRatio} from '../display-ui.js';
import {guard} from '../lib/guard.js';
import {_} from '../lib/i18n.js';

// the Invoxity mark, Applications on a secondary display
const INVOXITY=Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_child('icons/invoxity.svg');

export class DisplayChrome {
    constructor({world,settings,now,onSuper,onAsk,onMic,onClip,onLaunch,onApplications,onRunning,enabled=()=>true}) {
        this.world=world;this.settings=settings;this.now=now;this.enabled=enabled;this.actions={onSuper,onAsk,onMic,onClip,onLaunch,onApplications,onRunning};
        this.surfaces=new Map();this.spaces=new Map();this._queued=0;
        world.connectObject('displays-changed',guard('takeover/displays', ()=>this.rebuild()),this);
        settings.connectObject('changed::app-dock-side',guard('takeover/displays', ()=>{for(const s of this.surfaces.values())s.apps.sync();this.layout();}),
            'changed::app-icon-size',guard('takeover/displays', ()=>{for(const s of this.surfaces.values())s.apps.resize();this.layout();}),this);
        this.rebuild();
    }
    forMonitor(index){return this.surfaces.get(index)??null;}
    _select(index,fn){this.world.activate(index);fn?.();}
    rebuild() {
        this._clear();if(!this.enabled())return;
        for(const m of Main.layoutManager.monitors) {
            if(this.settings.get_string('bar-style')!=='classic'||m.index!==Main.layoutManager.primaryIndex) {
                const reserve=()=>{const a=new St.Widget({name:'stage-control-space',reactive:false,opacity:0});
                    Main.layoutManager.addChrome(a,{affectsStruts:true,trackFullscreen:true});return a;};
                // the primary keeps its side strip; a secondary display keeps only the bottom free, for its one bar
                const primary=m.index===Main.layoutManager.primaryIndex;
                this.spaces.set(m.index,{side:primary?reserve():null,bottom:primary?null:reserve()});
            }
            if(m.index===Main.layoutManager.primaryIndex)continue;
            // one bar at the bottom centre (17 Dec): the Invoxity mark (its open apps, else Applications) first, then this display's open apps
            const dock=new St.BoxLayout({name:'panel',style_class:'stage-bar stage-e stage-split stage-app-strip stage-display-dock',reactive:true});
            dock.stageOwnInput=true;Main.layoutManager.addChrome(dock,{affectsStruts:false,trackFullscreen:true});
            const launch=new St.Button({style_class:'stage-bar-app stage-display-launch',reactive:true,can_focus:true,accessible_name:_('Open apps on this display, or Applications'),
                y_align:Clutter.ActorAlign.CENTER});
            launch.set_child(new St.Icon({gicon:new Gio.FileIcon({file:INVOXITY}),style_class:'stage-display-launch-icon'}));
            // its open apps first (the user, 19 Dec: "it goes to running apps; if no running app, then to apps"); pressed again
            // on them, Applications
            launch.connect('clicked',guard('takeover/displays', ()=>{
                const lens=this.world.forMonitor(m.index),onRunning=lens?.isOpen&&lens._place==='running-apps';
                const running=this.surfaces.get(m.index)?.apps.get_n_children()>0;
                this._select(m.index,running&&!onRunning&&this.actions.onRunning?()=>this.actions.onRunning(m.index):this.actions.onApplications);
            }));dock.add_child(launch);
            const sep=new St.Widget({style_class:'stage-display-dock-sep',y_align:Clutter.ActorAlign.CENTER});dock.add_child(sep);
            const apps=new BarApps({runningOnly:true,monitor:()=>m.index,icons:()=>iconSizes(this.settings.get_string('app-icon-size')),side:()=>'bottom',inWorld:()=>this.world.forMonitor(m.index).isOpen,
                onWindow:w=>this.world.focusWindow(w),onLaunch:app=>this._select(m.index,()=>this.actions.onLaunch?.(app))});
            const scroll=new St.ScrollView({hscrollbar_policy:St.PolicyType.EXTERNAL,vscrollbar_policy:St.PolicyType.NEVER,overlay_scrollbars:true,
                y_align:Clutter.ActorAlign.CENTER});
            scroll.set_child(apps);dock.add_child(scroll);
            this.surfaces.set(m.index,{parts:{dock},launch,apps,scroll,sep});
            apps.connectObject('notify::width',guard('takeover/displays', ()=>this._queue()),'child-added',guard('takeover/displays', ()=>this._queue()),'child-removed',guard('takeover/displays', ()=>this._queue()),this);
        }
        this.layout();
    }
    _queue(){this._queued ||=GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE,guard('takeover/displays', ()=>{this._queued=0;this.layout();return GLib.SOURCE_REMOVE;}));}
    layout() {
        const side=this.settings.get_string('app-dock-side'),inset=stripInset(this.settings.get_string('app-icon-size'));
        for(const [index,s] of this.spaces) {
            const m=Main.layoutManager.monitors[index];if(!m)continue;
            // the strip (6 + 50) and a 6 px gap: windows sit 6 px from it, as every part sits from the edges (11 Dec)
            // apps in the bar: no strip, so no edge kept for it
            if(side==='bar')s.side?.set({x:m.x,y:m.y+1,width:0,height:0});
            else s.side?.set({x:side==='right'?m.x+m.width-inset:m.x,y:m.y+1,width:inset,height:m.height-2});
        }
        for(const [index,s] of this.surfaces) {
            const m=Main.layoutManager.monitors[index];if(!m)continue;
            const scale=displayUiRatio(m),edge=6,{parts:{dock},apps,scroll,sep}=s;
            dock.set_scale(scale,scale);
            // the apps scroll sideways only when they would not fit the display's width
            const open=apps.get_n_children()>0;sep.visible=scroll.visible=open;
            const appsW=open?apps.get_preferred_width(-1)[1]:0;
            const room=(m.width-2*edge)/scale-(dock.get_preferred_width(-1)[1]-(open?scroll.get_preferred_width(-1)[1]:0));
            if(open)scroll.set_width(Math.max(0,Math.min(appsW,room)));
            const [,w]=dock.get_preferred_width(-1),[,h]=dock.get_preferred_height(w);
            // its own natural size (a fixed size would keep the width it had before the apps came)
            dock.set_position(Math.round(m.x+(m.width-w*scale)/2),Math.round(m.y+m.height-edge-h*scale));
            // windows stop a gap above the bar
            this.spaces.get(index)?.bottom?.set({x:m.x,y:Math.round(m.y+m.height-h*scale-2*edge),width:m.width,height:Math.round(h*scale+2*edge)});
        }
    }
    _clear() {
        const n=this.now();if(n?.button?.menu.isOpen)n.button.menu.close(false);
        for(const s of this.surfaces.values())for(const a of Object.values(s.parts)){Main.layoutManager.removeChrome(a);a.destroy();}
        this.surfaces.clear();
        for(const s of this.spaces.values())for(const a of Object.values(s))if(a){Main.layoutManager.removeChrome(a);a.destroy();}
        this.spaces.clear();
    }
    destroy(){this.world.disconnectObject(this);this.settings.disconnectObject(this);if(this._queued)GLib.source_remove(this._queued);this._clear();}
}
