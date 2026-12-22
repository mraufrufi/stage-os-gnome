// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Relationship lines render in display coordinates, so zoom never magnifies a cached canvas or label.
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {toScreen,visibleBox,intersects,union} from '../lib/camera.js';
import {guard} from '../lib/guard.js';

export const MapLines=GObject.registerClass(class StageMapLines extends St.DrawingArea {
    _init() {
        super._init({style_class:'stage-map-lines',reactive:false,visible:false});this.segments=[];this.links=[];
        this.connect('repaint',guard('world/maplines', ()=>this._paint()));this.connect('style-changed',guard('world/maplines', ()=>this.queue_repaint()));
    }
    setCamera(cam,vp,w,h) {
        this._cam={...cam};this._vp=vp;this.set_position(0,0);this.set_size(w,h);
        this.visible=!!this._box&&!!this.segments.length&&intersects(this._box,visibleBox(cam,vp));
        if(this.visible)this.queue_repaint();
    }
    show_lines(links,layout) {
        const centre=id=>{const t=layout?.tiles?.[`card:${id}`];return t?{x:t.x+(t.anchorX??t.w/2),y:t.y+(t.anchorY??t.h/2)}:null;};
        this.segments=[];this.links=links;this._box=null;
        for(const l of links) {
            const a=centre(l.from),b=centre(l.to),d=l.dot?centre(l.dot):null;if(!a||!b)continue;
            this._box=union(this._box,{x:Math.min(a.x,b.x)-80,y:Math.min(a.y,b.y)-80,w:Math.abs(a.x-b.x)+160,h:Math.abs(a.y-b.y)+160});
            if(d)this.segments.push({a,b:d,label:'',kind:'spoke'},{a:d,b,label:l.label,kind:l.kind});
            else this.segments.push({a,b,label:l.label,kind:l.kind});
        }
        this.nodeBoxes=Object.values(layout?.tiles??{}).flatMap(t=>t.diameter?[
            {x:t.x+t.anchorX-t.diameter/2,y:t.y+t.anchorY-t.diameter/2,w:t.diameter,h:t.diameter},
            ...(t.w===600?[{x:t.x,y:t.y+t.diameter+22,w:t.w,h:64}]:[t])]:[t]);
        if(this._cam)this.setCamera(this._cam,this._vp,this.width,this.height);
    }
    _paint() {
        const cr=this.get_context();
        try {
            if(!this._box||!this._cam)return;
            const light=Main.layoutManager.uiGroup.has_style_class_name('stage-light');
            const rgb=light?[20/255,20/255,27/255]:[.65,.65,.72];
            const point=p=>toScreen(this._cam,this._vp,p.x,p.y);
            const rect=b=>{const p=point(b);return{x:p.x,y:p.y,w:b.w*this._cam.k,h:b.h*this._cam.k};};
            const nodes=this.nodeBoxes.map(rect),labels=[];
            for(const s of this.segments) {
                const a=point(s.a),b=point(s.b);s.labelBox=null;
                if(Math.max(a.x,b.x)<0||Math.min(a.x,b.x)>this.width||Math.max(a.y,b.y)<0||Math.min(a.y,b.y)>this.height)continue;
                cr.setSourceRGBA(...rgb,s.kind==='hub'?.42:.24);cr.setLineWidth(s.kind==='card'?1.6:1.4);
                cr.setDash(s.kind==='hub'?[6,5]:[],0);cr.moveTo(a.x,a.y);cr.lineTo(b.x,b.y);cr.stroke();cr.setDash([],0);
                if(!s.label)continue;
                const layout=PangoCairo.create_layout(cr),font=Pango.FontDescription.from_string('IBM Plex Mono');
                font.set_absolute_size(11.5*Pango.SCALE);layout.set_font_description(font);layout.set_text(s.label,-1);
                const [,ext]=layout.get_pixel_extents(),dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1;
                find:for(const t of [.5,.38,.62,.25,.75])for(const off of [-12,12,-24,24,-40,40]) {
                    const box={x:a.x+dx*t-dy/len*off-ext.width/2-4,y:a.y+dy*t+dx/len*off-ext.height/2-3,w:ext.width+8,h:ext.height+6};
                    if(nodes.some(n=>intersects(n,box))||labels.some(n=>intersects(n,box)))continue;
                    s.labelBox=box;labels.push(box);break find;
                }
                if(!s.labelBox)continue;
                cr.setSourceRGBA(...rgb,light?.66:.8);cr.moveTo(s.labelBox.x+4-ext.x,s.labelBox.y+3-ext.y);PangoCairo.show_layout(cr,layout);
            }
        } finally {cr.$dispose();}
    }
});
