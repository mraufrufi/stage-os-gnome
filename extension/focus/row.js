// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// One current-mode selector. Mode choices open only when requested.
import {VERTICAL} from '../compat.js';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {MODES, MODE_IDS} from '../lib/focus.js';
import {guard} from '../lib/guard.js';
import {_, N_, fmt} from '../lib/i18n.js';

// shown with _(…)
// Translators: the mode selector's name for no focus mode (banners as usual)
const SHORT = {off:N_('Normal'),dnd:'Do Not Disturb',work:'Work',meeting:'Meeting',presenting:'Presenting',
    travel:'Travel',sleep:'Sleep',prayer:'Prayer'};
const ICONS = {off:'preferences-system-notifications-symbolic',dnd:'notifications-disabled-symbolic',
    work:'emoji-objects-symbolic',meeting:'system-users-symbolic',presenting:'video-display-symbolic',
    travel:'airplane-mode-symbolic',sleep:'weather-clear-night-symbolic',prayer:'alarm-symbolic'};

export const FocusRow = GObject.registerClass(
class StageFocusRow extends St.BoxLayout {
    _init(focus) {
        super._init({style_class:'stage-mode-selector',y_align:Clutter.ActorAlign.CENTER});
        this._focus = focus;
        const content = new St.BoxLayout({style_class:'stage-mode-current',y_align:Clutter.ActorAlign.CENTER});
        this.icon = new St.Icon({icon_name:ICONS.off,style_class:'stage-mode-current-icon'});
        this.label = new St.Label({text:_('Normal'),y_align:Clutter.ActorAlign.CENTER,x_expand:true});
        for(const a of [this.icon,this.label,new St.Icon({icon_name:'pan-down-symbolic',icon_size:12})]) content.add_child(a);
        this.selector = new St.Button({style_class:'stage-mode-button',child:content,can_focus:true,reactive:true});
        this.add_child(this.selector);
        this.menu = new PopupMenu.PopupMenu(this.selector,0.5,St.Side.TOP);
        this.menu.box.add_style_class_name('stage-mode-menu');
        Main.uiGroup.add_child(this.menu.actor);this.menu.actor.hide();
        this._manager = new PopupMenu.PopupMenuManager(this.selector);this._manager.addMenu(this.menu);
        this.selector.connect('clicked',guard('focus/row', ()=>this.menu.toggle()));
        const item = new PopupMenu.PopupBaseMenuItem({reactive:false,can_focus:false});
        const box = new St.BoxLayout({style_class:'stage-mode-choices',...VERTICAL,x_expand:true});
        box.add_child(new St.Label({text:_('Choose a mode'),style_class:'stage-mode-menu-title'}));
        this.buttons=[];
        for(let i=0;i<MODE_IDS.length;i+=2) {
            const row = new St.BoxLayout({style_class:'stage-mode-choice-row'});
            for(const id of MODE_IDS.slice(i,i+2)) {
                const inner = new St.BoxLayout({style_class:'stage-mode-choice-content'});
                inner.add_child(new St.Icon({icon_name:ICONS[id],style_class:'stage-mode-choice-icon'}));
                const words = new St.BoxLayout({...VERTICAL,x_expand:true,style_class:'stage-mode-choice-words'});
                words.add_child(new St.Label({text:_(SHORT[id]),style_class:'stage-mode-choice-title'}));
                const detail = new St.Label({text:_(MODES[id].sub),style_class:'stage-mode-choice-sub'});
                detail.clutter_text.ellipsize=3;words.add_child(detail);inner.add_child(words);
                const b = new St.Button({style_class:'stage-mode-choice',child:inner,can_focus:true,
                    accessible_name:fmt(_('Mode: {mode}. {detail}'),{mode:_(MODES[id].label),detail:_(MODES[id].sub)})});
                b.focusMode=id;b.connect('clicked',guard('focus/row', ()=>{this._focus()?.set(id);this.menu.close();}));
                row.add_child(b);this.buttons.push(b);
            }
            box.add_child(row);
        }
        item.add_child(box);this.menu.addMenuItem(item);
        this.connect('destroy',guard('focus/row', ()=>this.menu.destroy()));
        this.sync();
    }

    sync() {
        const mode = this._focus()?.mode ?? 'off';
        for(const b of this.buttons) b.checked=b.focusMode===mode;
        this.label.text=_(SHORT[mode]??MODES.off.label);
        this.icon.icon_name=ICONS[mode]??ICONS.off;
        this.selector.accessible_name=fmt(_('Current mode: {mode}. Choose a mode'),{mode:this.label.text});
    }
});
