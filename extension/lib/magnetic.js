// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
import {clamp} from './camera.js';

export const tileRegion=id=>`tile:${id}`;
export const isAppPlace=id=>id.startsWith('app:')||id.startsWith('tile:');
export const tileLayout=(count,axis='horizontal')=>count<2?null:count===2?(axis==='vertical'?'stacked':'pair'):
    count===3?(axis==='vertical'?'trio-stacked':'trio'):count===4?'quad':`grid:${count}`;
export const layoutCount=layout=>({pair:2,stacked:2,trio:3,'trio-stacked':3,quad:4}[layout]??
    (/^grid:\d+$/.test(layout)?Number(layout.slice(5)):0));

export function tileRects(layout,area,split=.5,stack=.5,gap=12) {
    const {x,y,w,h}=area;
    if(layout==='stacked'||layout==='trio-stacked') {
        return tileRects(layout==='stacked'?'pair':'trio',{x:y,y:x,w:h,h:w},stack,split,gap)
            .map(r=>({x:r.y,y:r.x,w:r.h,h:r.w}));
    }
    const cutX=Math.round((w-gap)*clamp(split,.15,.85)),cutY=Math.round((h-gap)*clamp(stack,.15,.85));
    const left={x,y,w:cutX,h},right={x:x+cutX+gap,y,w:w-cutX-gap,h};
    if(layout==='pair')return[left,right];
    const top=r=>({...r,h:cutY}),bottom=r=>({...r,y:y+cutY+gap,h:h-cutY-gap});
    if(layout==='trio')return[left,top(right),bottom(right)];
    if(layout==='quad')return[top(left),top(right),bottom(left),bottom(right)];
    const count=layoutCount(layout);if(count<2||count>32)throw new Error('Invalid magnetic layout');
    const columns=Math.min(count,Math.max(2,Math.ceil(Math.sqrt(count)))),rows=Math.ceil(count/columns),out=[];
    for(let row=0;row<rows;row++) {
        const n=Math.min(columns,count-out.length),rowH=(h-gap*(rows-1))/rows;
        for(let col=0;col<n;col++) {
            const cellW=(w-gap*(n-1))/n;
            const x0=Math.round(x+col*(cellW+gap)),y0=Math.round(y+row*(rowH+gap));
            out.push({x:x0,y:y0,w:Math.round(x+(col+1)*cellW+col*gap)-x0,h:Math.round(y+(row+1)*rowH+row*gap)-y0});
        }
    }
    return out;
}
export function fitTileRatios(layout,area,minima,split=.5,stack=.5,gap=12) {
    if(layout==='stacked'||layout==='trio-stacked') {
        const fit=fitTileRatios(layout==='stacked'?'pair':'trio',{w:area.h,h:area.w},
            minima.map(r=>({w:r?.h??0,h:r?.w??0})),stack,split,gap);
        return fit?{split:fit.stack,stack:fit.split}:null;
    }
    if(layout.startsWith('grid:')) {
        const rects=tileRects(layout,{x:0,y:0,...area},split,stack,gap);
        return rects.every((r,i)=>r.w>=(minima[i]?.w??0)&&r.h>=(minima[i]?.h??0))?{split,stack}:null;
    }
    const max=ids=>Math.max(0,...ids.map(i=>minima[i]?.w??0)),maxH=ids=>Math.max(0,...ids.map(i=>minima[i]?.h??0));
    const left=layout==='quad'?[0,2]:[0],right=layout==='pair'?[1]:layout==='trio'?[1,2]:[1,3];
    const W=area.w-gap,H=area.h-gap,minLeft=max(left),minRight=max(right);
    if(minLeft+minRight>W||Math.max(...minima.map(r=>r?.h??0))>area.h)return null;
    const s=clamp(split,Math.max(.15,minLeft/W),Math.min(.85,1-minRight/W));
    if(s*W<minLeft-1||(1-s)*W<minRight-1)return null;
    if(layout==='pair')return{split:s,stack};
    const minTop=maxH(layout==='trio'?[1]:[0,1]),minBottom=maxH(layout==='trio'?[2]:[2,3]);
    if(minTop+minBottom>H)return null;
    const t=clamp(stack,Math.max(.15,minTop/H),Math.min(.85,1-minBottom/H));
    return t*H<minTop-1||(1-t)*H<minBottom-1?null:{split:s,stack:t};
}
export function tilePreview(tiles,frames,area,origin={x:0,y:0}) {
    const s=Math.min(560/area.w,330/area.h,1);
    return{w:area.w*s,h:area.h*s,tiles:tiles.map((t,i)=>{
        const r=frames[i],x=origin.x+(r.x-area.x)*s,y=origin.y+(r.y-area.y)*s;
        return{...t,x,y,w:r.w*s,h:r.h*s,s,pad:0,hideLabel:true,preview:{x,y,w:r.w*s,h:r.h*s}};
    })};
}
// The magnetic halo is measured in screen pixels by callers. The nearest edge chooses docking orientation.
export function magneticTarget(point,targets,radius=24) {
    let best=null,score=Infinity;
    for(const target of targets) {
        const b=target.box,dx=Math.max(b.x-point.x,0,point.x-b.x-b.w),dy=Math.max(b.y-point.y,0,point.y-b.y-b.h);
        const distance=Math.hypot(dx,dy);if(distance>radius)continue;
        const centre=Math.hypot((point.x-b.x-b.w/2)/b.w,(point.y-b.y-b.h/2)/b.h);
        if(distance+centre*.01>=score)continue;
        const edges=[['left',Math.abs(point.x-b.x)/b.w],['right',Math.abs(point.x-b.x-b.w)/b.w],
            ['top',Math.abs(point.y-b.y)/b.h],['bottom',Math.abs(point.y-b.y-b.h)/b.h]].sort((a,b)=>a[1]-b[1]);
        best={...target,edge:edges[0][0]};score=distance+centre*.01;
    }
    return best;
}
export function magneticZone(box,edge,gap=6) {
    const {x,y,w,h}=box;
    return edge==='left'?{x,y,w:(w-gap)/2,h}:edge==='right'?{x:x+(w+gap)/2,y,w:(w-gap)/2,h}:
        edge==='top'?{x,y,w,h:(h-gap)/2}:{x,y:y+(h+gap)/2,w,h:(h-gap)/2};
}
export function parseTiles(raw) {
    try {
        const values=JSON.parse(raw);if(!Array.isArray(values))return[];
        const seen=new Set();
        return values.filter(g=>g&&typeof g.id==='string'&&!seen.has(g.id)&&seen.add(g.id)&&
            Array.isArray(g.members)&&g.members.length>=2&&g.members.length<=32&&g.members.length===layoutCount(g.layout??'')&&
            g.members.every(m=>m&&typeof m.app==='string'&&typeof m.title==='string'))
            .slice(0,20).map(g=>({...g,axis:g.axis==='vertical'?'vertical':'horizontal',
                split:clamp(Number(g.split)||.5,.15,.85),stack:clamp(Number(g.stack)||.5,.15,.85)}));
    }catch{return[];}
}
