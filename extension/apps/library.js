// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Applications Library. Real launch, search and management actions use the existing controller.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';
import {VERTICAL} from '../compat.js';
import {reveal} from '../motion.js';
import {allGroups,SORTS} from '../lib/apps.js';
import {libraryColumns,libraryModel} from '../lib/app-library.js';
import {iconSizes} from '../lib/bar.js';
import {AppsSearch} from './search.js';
import {appIcon,button,hbox,label,openAppMenu,ResultsList,vbox} from './widgets.js';
import {guard} from '../lib/guard.js';
import {_, ngettext, fmt} from '../lib/i18n.js';
const CLICKS=St.ButtonMask.ONE|St.ButtonMask.TWO|St.ButtonMask.THREE;
const adjustment=scroll=>scroll.get_vadjustment?.()??scroll.vadjustment;

export const AppsOverview=GObject.registerClass(
class StageAppsLibrary extends St.BoxLayout {
    _init(ctl) {
        super._init({style_class:'stage-apps-overview stage-library',...VERTICAL,reactive:false,clip_to_allocation:true});
        this._ctl=ctl;this._cat=ctl.catalog;this.stageOwnInput=true;
        this.sort='az';this.category='all';this.display='grid';this.geom=null;this.columns=6;this._dirty=true;
        this._refreshId=0;this._waitingMenu=null;this._cellWidth=116;
        const top=hbox('stage-apps-top stage-library-top',{x_expand:true});
        const heading=vbox('stage-library-heading',{y_align:Clutter.ActorAlign.CENTER});
        heading.add_child(label('STAGE OS','stage-library-brand'));
        heading.add_child(label(_('Applications'),'stage-library-title'));top.add_child(heading);
        this.entry=new St.Entry({style_class:'stage-apps-search stage-library-search',can_focus:true,x_expand:true,
            hint_text:_('Find an app, a file or a setting'),y_align:Clutter.ActorAlign.CENTER,
            primary_icon:new St.Icon({icon_name:'system-search-symbolic',icon_size:16})});
        this.entry.clutter_text.connect('text-changed',guard('apps/library', ()=>this._search.set(this.entry.get_text())));
        this.entry.clutter_text.connect('key-press-event',guard('apps/library', (_actor,event)=>this._onKey(event)));
        this.entry.clutter_text.connect('activate',guard('apps/library', ()=>this._run(this._results.current)));top.add_child(this.entry);
        this.add_child(top);
        this._body=hbox('stage-library-body',{x_expand:true,y_expand:true});
        this._sidebar=vbox('stage-library-sidebar');
        const sideScroll=new St.ScrollView({style_class:'stage-library-nav-scroll',y_expand:true,
            hscrollbar_policy:St.PolicyType.NEVER,vscrollbar_policy:St.PolicyType.AUTOMATIC,overlay_scrollbars:true});
        sideScroll.set_child(this._sidebar);this._body.add_child(sideScroll);
        this._main=vbox('stage-library-main',{x_expand:true,y_expand:true});
        this._content=vbox('stage-library-content',{x_expand:true});
        this._allScroll=new St.ScrollView({style_class:'stage-library-scroll stage-apps-all',x_expand:true,y_expand:true,
            hscrollbar_policy:St.PolicyType.NEVER,vscrollbar_policy:St.PolicyType.AUTOMATIC,overlay_scrollbars:true});
        this._allScroll.set_child(this._content);this._main.add_child(this._allScroll);
        const footer=hbox('stage-library-footer',{x_expand:true});
        // Translators: the hint at the foot of Applications; Enter is the key on the keyboard
        footer.add_child(label(_('Type to search · Enter to open'),'stage-library-secondary',{expand:true}));
        this._total=label('','stage-library-secondary');footer.add_child(this._total);
        this._main.add_child(footer);this._body.add_child(this._main);this.add_child(this._body);
        this._left=this._content;this._right=this._allScroll;
        this._results=new ResultsList({onRun:row=>this._run(row)});
        this._resultsBox=vbox('stage-library-found',{x_expand:true,y_expand:true,visible:false});
        this._resultsBox.add_child(this._results.actor);this.add_child(this._resultsBox);
        this._search=new AppsSearch(this._cat,rows=>{
            const searching=!!this._search.q,changed=this._resultsBox.visible!==searching;
            this._results.set(rows);this._resultsBox.visible=!!this._search.q;this._body.visible=!this._search.q;
            if(changed&&this.mapped)reveal(searching?this._resultsBox:this._body,{dy:4});
        });
        this.connect('destroy',guard('apps/library', ()=>{
            this._gone=true;   // at log-out the shell destroys it first; late window signals must not reach it
            if(this._refreshId)GLib.source_remove(this._refreshId);
            this._waitingMenu?.disconnectObject(this);this._search.destroy();
        }));
    }

    setGeometry(g) {
        if(!g)return;
        this.geom=g;this.set({x:Math.round(g.x),y:Math.round(g.y),width:Math.round(g.w),height:Math.round(g.h)});
        const columns=libraryColumns(g.w),cellWidth=Math.max(86,Math.floor((g.w-252-(columns-1)*12)/columns));
        if(columns!==this.columns||cellWidth!==this._cellWidth) {
            this.columns=columns;this._cellWidth=cellWidth;if(this.model)this._paintContent();
        }
    }
    previewBox(){return this.geom?{...this.geom.preview}:null;}

    changed() {
        if(this._gone)return;
        this._dirty=true;if(!this.mapped||this._refreshId)return;
        // Finish a pin/group action before rebuilding its menu's source tile.
        const menu=this._ctl.menu?.menu;
        if(menu?.isOpen) {
            if(this._waitingMenu!==menu) {
                this._waitingMenu?.disconnectObject(this);this._waitingMenu=menu;
                menu.connectObject('open-state-changed',guard('apps/library', (_m,open)=>{
                    if(open)return;menu.disconnectObject(this);this._waitingMenu=null;this.changed();
                }),'destroy',guard('apps/library', ()=>{this._waitingMenu=null;this.changed();}),this);
            }
            return;
        }
        this._refreshId=GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE,guard('apps/library', ()=>{
            this._refreshId=0;if(this.mapped)this.refresh();return GLib.SOURCE_REMOVE;
        }));
    }
    refresh() {
        if(this._refreshId){GLib.source_remove(this._refreshId);this._refreshId=0;}
        this._dirty=false;this._cat._entries=null;
        const index=this.displayLens?._monitor().index??this._ctl.world.monitor.index;
        this._running=this._cat.running.map(r=>({...r,windows:r.windows.filter(w=>w.get_monitor()===index),
            kind:this._cat.entry(r.id)?.kind??'Other'})).filter(r=>r.windows.length);
        this.model=libraryModel({entries:this._cat.entries,pinned:this._cat.pinned.map(a=>a.get_id()),running:this._running,
            category:this.category,sort:this.sort,launches:this._cat.launches,rows:this._cat.rows(),learning:this._cat.learning});
        this.category=this.model.category;this._paintNav();this._paintContent();this._total.text=fmt(ngettext('{n} application','{n} applications',this.model.count),{n:this.model.count});
        if(this.searching)this._search.refresh();
    }
    refreshIfDirty(){if(this._dirty)this.refresh();}
    type(text){this.entry.grab_key_focus();this.entry.set_text(this.entry.get_text()+text);this.entry.clutter_text.set_cursor_position(-1);}
    clearSearch(){this.entry.set_text('');this._results.reset();}
    get searching(){return !!this.entry.get_text();}
    _run(row){if(row){if(this.displayLens)this._ctl.world.activate(this.displayLens._monitor().index);this._ctl.runRow(row);}}
    _onKey(event) {
        if(this.displayLens)this._ctl.world.activate(this.displayLens._monitor().index);
        switch(event.get_key_symbol()) {
        case Clutter.KEY_Escape:
            if(this.searching)this.clearSearch();else this._ctl.world.grab_key_focus();return Clutter.EVENT_STOP;
        case Clutter.KEY_Down:this._results.move(1);return Clutter.EVENT_STOP;
        case Clutter.KEY_Up:this._results.move(-1);return Clutter.EVENT_STOP;
        case Clutter.KEY_Tab:this._results.select('ask');return Clutter.EVENT_STOP;
        case Clutter.KEY_Return:case Clutter.KEY_KP_Enter:
            if(event.get_state()&Clutter.ModifierType.CONTROL_MASK) {
                const row=this._results.current;if(row?.kind==='app')this._ctl.launch(row.entry,{newWindow:true});
                return Clutter.EVENT_STOP;
            }
        }
        return Clutter.EVENT_PROPAGATE;
    }
    setCategory(category) {
        if(category===this.category&&!this.searching)return;
        this._ctl.closeMenu();this.category=category;this.clearSearch();this.refresh();adjustment(this._allScroll).value=0;
        reveal(this._content,{dy:6});
    }
    setDisplay(display){
        display=display==='list'?'list':'grid';if(display===this.display)return;
        this.display=display;this._paintContent();reveal(this._content,{dy:4});
    }

    _paintNav() {
        this._sidebar.destroy_all_children();this.navButtons=new Map();
        for(const [index,category] of this.model.nav.entries()) {
            if(index===3)this._sidebar.add_child(new St.Widget({style_class:'stage-library-nav-divider'}));
            const box=hbox('stage-library-nav-content',{x_expand:true});
            box.add_child(new St.Icon({icon_name:category.icon,icon_size:16,y_align:Clutter.ActorAlign.CENTER}));
            box.add_child(label(category.label,'stage-library-nav-label',{expand:true}));
            if(index<3)box.add_child(label(String(category.count),'stage-library-count'));
            const nav=new St.Button({style_class:'stage-library-nav',child:box,can_focus:true,reactive:true,
                track_hover:true,accessible_name:fmt(_('Category: {name}'),{name:category.label}),x_expand:true});
            nav.checked=category.id===this.category;nav._libraryCategory=category.id;
            nav.connect('clicked',guard('apps/library', ()=>this.setCategory(category.id)));this._sidebar.add_child(nav);this.navButtons.set(category.id,nav);
        }
    }
    _appButton(entry,child,style) {
        const b=new St.Button({style_class:style,child,can_focus:true,reactive:true,track_hover:true,
            button_mask:CLICKS,accessible_name:entry.name});b._appId=entry.id;
        b.connect('clicked',guard('apps/library', (_button,mouse)=>{
            if(mouse===3)openAppMenu(this._ctl,entry,b);
            else this._ctl.launch(entry,{newWindow:mouse===2});
        }));
        b.connect('popup-menu',guard('apps/library', ()=>openAppMenu(this._ctl,entry,b)));return b;
    }
    // Settings › Bar and apps › Icon size (lib/bar.js ICON_SIZES)
    get icons(){return iconSizes(this._ctl._settings?.get_string('app-icon-size'));}
    resizeIcons(){if(this.model)this._paintContent();}
    _tile(entry,list) {
        const z=this.icons;
        const width=list?this._cellWidth*2+12:this._cellWidth,height=list?Math.max(52,z.list+22):z.tileH;
        const tile=new St.Widget({layout_manager:new Clutter.FixedLayout(),style_class:'stage-library-tile',width,height});
        const cell=list?hbox('stage-library-list-cell',{x_expand:true}):vbox('stage-library-cell',{x_expand:true});
        cell.add_child(appIcon(entry,list?z.list:z.library,{running:this._running.some(r=>r.id===entry.id),style:'stage-library-icon'}));
        const name=label(entry.name,'stage-library-app-name',{expand:list});
        if(!list) {
            name.width=this._cellWidth-12;name.height=36;name.clutter_text.line_wrap=true;
            name.clutter_text.line_wrap_mode=Pango.WrapMode.WORD_CHAR;
        }
        cell.add_child(name);
        const launch=this._appButton(entry,cell,list?'stage-library-list-button':'stage-library-app-button');
        launch.set({x:0,y:0,width,height});tile.add_child(launch);
        const more=new St.Button({style_class:'stage-library-more',can_focus:true,reactive:true,track_hover:true,
            accessible_name:fmt(_('Options for {app}'),{app:entry.name}),x:width-26,y:list?13:0,width:24,height:24,
            child:new St.Icon({icon_name:'view-more-symbolic',icon_size:14})});
        more.connect('clicked',guard('apps/library', ()=>openAppMenu(this._ctl,entry,more)));tile.add_child(more);return tile;
    }
    _paintContent() {
        this._content.destroy_all_children();this._letters=new Map();this._allList=this._content;
        if(this.category==='all') {
            this._runningCard=vbox('stage-library-section');this._content.add_child(this._runningCard);this._paintRunning();
        }else this._runningCard=null;
        for(const section of this.model.sections) {
            const box=vbox('stage-library-section',{x_expand:true});box._sectionId=section.id;
            const head=hbox('stage-library-section-head',{x_expand:true});
            head.add_child(label(section.label,'stage-library-section-title'));
            head.add_child(label(String(section.apps.length),'stage-library-count'));head.add_child(new St.Widget({x_expand:true}));
            if(section.id==='catalog') {
                const sorts=this.category==='all'||this.category.startsWith('kind:')?SORTS:[];
                for(const [id,text] of sorts) {
                    const sort=button(_(text),'stage-library-sort',()=>{this.sort=id;this.refresh();});
                    sort.checked=this.sort===id;head.add_child(sort);
                }
                for(const [id,icon] of [['grid','view-grid-symbolic'],['list','view-list-symbolic']]) {
                    const view=new St.Button({style_class:'stage-library-view',can_focus:true,
                        accessible_name:id==='grid'?_('Grid view'):_('List view'),checked:this.display===id,
                        child:new St.Icon({icon_name:icon,icon_size:16})});
                    view.connect('clicked',guard('apps/library', ()=>this.setDisplay(id)));head.add_child(view);
                }
            }
            box.add_child(head);
            if(!section.apps.length)box.add_child(label(_('No apps here yet.'),'stage-library-secondary'));
            else {
                const columns=this.display==='list'?Math.max(1,Math.floor(this.columns/2)):this.columns;
                const grid=new St.Widget({layout_manager:new Clutter.GridLayout(),x_expand:true,style_class:'stage-library-grid'});
                const layout=grid.layout_manager;layout.set_column_spacing(12);layout.set_row_spacing(10);
                section.apps.forEach((entry,index)=>layout.attach(this._tile(entry,this.display==='list'),index%columns,Math.floor(index/columns),1,1));
                box.add_child(grid);
            }
            this._content.add_child(box);
        }
        // Retain letter-jump integrations without a permanent alphabet rail.
        for(const group of allGroups(this.model.sections.flatMap(s=>s.apps),'az')) {
            const ids=new Set(group.apps.map(a=>a.id));
            const find=a=>ids.has(a._appId)&&!a.has_style_class_name?.('stage-library-running-chip')
                ?a:a.get_children().map(find).find(Boolean);
            const actor=find(this._content);if(actor)this._letters.set(group.key,actor);
        }
    }
    _paintRunning() {
        const card=this._runningCard;if(!card)return;
        card.destroy_all_children();const run=this._running??[];card.visible=run.length>0;if(!run.length)return;
        const head=hbox('stage-library-section-head');// Translators: a heading in Applications: the apps that have windows open now
        head.add_child(label(_('Running'),'stage-library-section-title'));
        const windows=run.reduce((n,r)=>n+r.windows.length,0);
        // Translators: under Running in Applications: "3 apps · 5 windows"; {apps} and {windows} are the two counts
        head.add_child(label(fmt(_('{apps} · {windows}'),{apps:fmt(ngettext('{n} app','{n} apps',run.length),{n:run.length}),
            windows:fmt(ngettext('{n} window','{n} windows',windows),{n:windows})}),'stage-library-secondary'));
        card.add_child(head);
        const grid=new St.Widget({layout_manager:new Clutter.GridLayout(),x_expand:true});
        const layout=grid.layout_manager;layout.set_column_spacing(8);layout.set_row_spacing(8);
        const columns=Math.max(2,Math.floor(((this.geom?.w??1000)-252)/170));
        for(const [index,r] of run.entries()) {
            const inner=hbox('stage-apps-chip-box');
            inner.add_child(appIcon(this._cat.entry(r.id)??r,20,{style:'stage-library-running-icon'}));
            inner.add_child(label(r.name,'stage-library-running-name',{expand:true}));
            if(r.windows.length>1)inner.add_child(label(String(r.windows.length),'stage-library-count'));
            const chip=new St.Button({style_class:'stage-apps-chip stage-library-running-chip',child:inner,
                width:160,can_focus:true,reactive:true,track_hover:true,button_mask:CLICKS,accessible_name:r.name});
            chip._appId=r.id;chip.connect('clicked',guard('apps/library', (_button,mouse)=>{
                if(mouse===2)this._ctl.launch(this._cat.entry(r.id)??r,{newWindow:true});
                else if(mouse===3)openAppMenu(this._ctl,this._cat.entry(r.id)??r,chip);
                else this._ctl.switchTo(r);
            }));layout.attach(chip,index%columns,Math.floor(index/columns),1,1);
        }
        card.add_child(grid);
    }
    scrollToLetter(key) {
        const actor=this._letters.get(key);if(!actor)return false;
        const [,y]=actor.get_transformed_position(),[,top]=this._content.get_transformed_position();
        const adjust=adjustment(this._allScroll);adjust.value=Math.max(adjust.lower,Math.min(y-top,adjust.upper-adjust.page_size));return true;
    }
    get shown() {
        const texts=actor=>actor instanceof St.Label?[actor.text]:actor.get_children().flatMap(texts);
        return {left:[...texts(this._sidebar),...texts(this._content)],all:this.model?.sections.flatMap(s=>s.apps.map(e=>e.id))??[],
            pinned:this.model?.pinned??[],running:this._running?.map(r=>r.id)??[],category:this.category,display:this.display,
            categories:this.model?.nav.map(n=>n.id)??[],letters:[...this._letters.keys()],searching:this.searching,
            results:this._results.rows.map(r=>({group:r.group,kind:r.kind,id:r.id,label:r.label}))};
    }
});
