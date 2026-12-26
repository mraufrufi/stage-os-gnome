// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Balanced's device presentation. System controls and their actions remain GNOME's;
// submenu actors temporarily occupy the device column rather than a clipped overlay.
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';
import {PopupAnimation} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import {Undo} from '../lib/undo.js';
import {reveal} from '../motion.js';
import {guard} from '../lib/guard.js';
import {_} from '../lib/i18n.js';

export class BalancedDevices {
    constructor(panel, grid) {
        this.panel = panel;
        this.grid = grid;
        this.undo = new Undo();
        this.items = new Set();
        this.active = null;
        this.levels = [];
        this.brightness = null;
        const unavailable = this.unavailable = new St.BoxLayout({style_class:'stage-brightness-unavailable',
            accessible_name:_('Brightness unavailable: this display does not expose a brightness control')});
        unavailable.add_child(new St.Icon({icon_name:'display-brightness-symbolic',icon_size:16,
            y_align:Clutter.ActorAlign.CENTER}));
        const slider = new Slider(0);
        slider.reactive=false;slider.can_focus=false;slider.x_expand=true;
        slider.y_align=Clutter.ActorAlign.CENTER;slider.accessible_name=_('Brightness unavailable');
        unavailable.add_child(slider);
        unavailable.add_child(new St.Widget({style_class:'stage-level-more-space'}));
        unavailable.add_child(new St.Label({text:'—',style_class:'stage-level-value',y_align:Clutter.ActorAlign.CENTER}));
        grid.add_child(unavailable);
        grid.layout_manager.child_set_property(grid,unavailable,'column-span',2);
        this.undo.push(()=>unavailable.destroy(),'brightness placeholder');
        panel._button.menu.connectObject('open-state-changed',guard('now/devices', (m,open)=>{if(!open)this.close();}),panel);
    }

    attach(item) {
        if(this.items.has(item)||item===this.unavailable)return;
        this.items.add(item);
        let gone=false;
        const destroyed=item.connect('destroy',guard('now/devices', ()=>{gone=true;}));
        this.undo.push(()=>{if(!gone)item.disconnect(destroyed);},'device lifetime');
        if(item.slider) {
            const box=item.get_child();
            const value=new St.Label({style_class:'stage-level-value',y_align:Clutter.ActorAlign.CENTER});
            box.add_child(value);
            // every slider the same length (12 Dec): the output arrow as a small round button, or a space as wide
            const more=item._menuButton??null;
            const space=new St.Widget({style_class:'stage-level-more-space'});
            box.insert_child_below(space,value);
            const spaced=()=>{space.visible=!more?.visible;};
            const moreId=more?.connect('notify::visible',guard('now/devices', spaced));spaced();
            more?.add_style_class_name('stage-level-more');
            const wasAlign=more?.y_align;if(more)more.y_align=Clutter.ActorAlign.CENTER;
            this.undo.push(()=>{
                if(gone)return;
                if(moreId)more.disconnect(moreId);
                more?.remove_style_class_name('stage-level-more');if(more)more.y_align=wasAlign;
                space.destroy();
            },'slider rows the same length');
            const sync=()=>{value.text=`${Math.round(item.slider.value*100)}%`;};
            const id=item.slider.connect('notify::value',guard('now/devices', sync));sync();
            item.add_style_class_name('stage-balanced-level');
            this.undo.push(()=>{
                if(gone)return;
                item.slider.disconnect(id);value.destroy();item.remove_style_class_name('stage-balanced-level');
            },'level percentage');
            this.levels.push(item);
            if(item.constructor.name==='BrightnessItem') {
                this.brightness=item;
                const follow=()=>{this.unavailable.visible=!item.visible;this.panel.fit();};
                const visible=item.connect('notify::visible',guard('now/devices', follow));follow();
                this.undo.push(()=>{if(!gone)item.disconnect(visible);},'brightness availability');
            }
        }
        const menu=item.menu;
        if(menu) {
            this.undo.patch(menu,'open',before=>function(...args) {
                // The actor moves before GNOME takes its normal modal grab. Its keyboard,
                // activation and accessibility behavior therefore continues to work.
                if(this.isOpen)return;
                devices._enter(item);
                before.call(this,PopupAnimation.NONE);
                devices.panel.fit();
                reveal(this.box,{dx:8,dy:0});
            },'device details open');
            this.undo.patch(menu,'close',before=>function(...args) {
                before.call(this,PopupAnimation.NONE);
                if(devices.active?.item===item)devices._leave();
            },'device details close');
            const devices=this;
            // Network/power tiles navigate on a click, like the approved sample. An
            // unavailable radio still keeps its native enable action.
            if(!item.slider) {
                const captured=item.connect('captured-event',guard('now/devices', (_actor,event)=>{
                    if(!item.menuEnabled&&item.constructor.name!=='PowerProfilesToggle')return Clutter.EVENT_PROPAGATE;
                    const type=event.type();
                    if(type===Clutter.EventType.BUTTON_PRESS||type===Clutter.EventType.TOUCH_BEGIN)return Clutter.EVENT_STOP;
                    if(type===Clutter.EventType.BUTTON_RELEASE||type===Clutter.EventType.TOUCH_END) {
                        menu.open(PopupAnimation.NONE);return Clutter.EVENT_STOP;
                    }
                    if(type===Clutter.EventType.KEY_PRESS&&[Clutter.KEY_Return,Clutter.KEY_space,Clutter.KEY_KP_Enter].includes(event.get_key_symbol())) {
                        menu.open(PopupAnimation.NONE);return Clutter.EVENT_STOP;
                    }
                    return Clutter.EVENT_PROPAGATE;
                }));
                this.undo.push(()=>{if(!gone)item.disconnect(captured);},'device tile navigation');
            }
            this.undo.push(()=>{if(!gone&&this.active?.item===item)menu.close(PopupAnimation.NONE);},'close device details');
        }
        this.arrange();
    }

    arrange() {
        // Sliders occupy the first two full-width rows, followed by the compact tiles.
        const live=this.grid.get_children();
        const levels=this.levels.filter(i=>live.includes(i));
        levels.sort((a,b)=>(a===this.brightness)-(b===this.brightness));
        if(!this.brightness)levels.push(this.unavailable);
        else levels.splice(levels.indexOf(this.brightness)+1,0,this.unavailable);
        levels.forEach((item,index)=>this.grid.set_child_at_index(item,index));
    }

    _enter(item) {
        this.close();
        const menu=item.menu,actor=menu.actor;
        actor.remove_all_transitions();menu.box.remove_all_transitions();
        menu.box.set({opacity:255,translation_x:0,translation_y:0});
        const state=this.active={item,parent:actor.get_parent(),constraints:actor.get_constraints(),
            index:actor.get_parent()?.get_children().indexOf(actor)??0};
        for(const constraint of state.constraints)actor.remove_constraint(constraint);
        state.parent?.remove_child(actor);
        this.panel.details.add_child(actor);
        menu.box.add_style_class_name('stage-balanced-detail-box');
        const content=new St.BoxLayout({style_class:'stage-device-back-content'});
        content.add_child(new St.Icon({icon_name:'go-previous-symbolic',icon_size:16}));
        // Translators: the back button over a quick setting's menu in Now (back to Now's Device section)
        content.add_child(new St.Label({text:_('Device')}));
        state.back=new St.Button({style_class:'stage-device-back',child:content,can_focus:true,x_align:Clutter.ActorAlign.START,
            accessible_name:_('Back to device controls')});
        state.back.connect('clicked',guard('now/devices', ()=>menu.close(PopupAnimation.NONE)));
        menu.box.insert_child_at_index(state.back,0);
        this.panel.controls.hide();this.panel.appVolumes.hide();this.panel.details.show();
    }

    _leave() {
        const state=this.active;if(!state)return;
        this.active=null;
        const {item,parent,constraints,index,back}=state,menu=item.menu,actor=menu.actor;
        actor.remove_all_transitions();menu.box.remove_all_transitions();
        menu.box.set({opacity:255,translation_x:0,translation_y:0});
        back.destroy();menu.box.remove_style_class_name('stage-balanced-detail-box');
        actor.get_parent()?.remove_child(actor);
        parent?.insert_child_at_index(actor,Math.min(index,parent.get_n_children()));
        for(const constraint of constraints)actor.add_constraint(constraint);
        this.panel.details.hide();this.panel.controls.show();
        this.panel.appVolumes.visible=this.panel.appVolumes.rows.length>0;
        if(this.panel._button.menu.isOpen&&!this.panel._closing) {
            this.panel.fit();
            reveal(this.panel.controls,{dx:-6,dy:0});
            if(item.mapped)item.grab_key_focus();
        }
    }

    close() {this.active?.item.menu.close(PopupAnimation.NONE);}
    destroy() {
        this.close();this.panel.controls.remove_all_transitions();
        this.panel.controls.set({opacity:255,translation_x:0,translation_y:0});this.undo.run();
    }
}
