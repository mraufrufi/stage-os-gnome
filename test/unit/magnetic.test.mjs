import test from 'node:test';
import assert from 'node:assert/strict';
import {fitTileRatios,parseTiles,tileLayout,tileRects,tilePreview,magneticTarget,magneticZone} from '../../extension/lib/magnetic.js';
import {cameraOnto,intersects} from '../../extension/lib/camera.js';
import {layoutLens,compassItems} from '../../extension/lib/lens.js';

test('magnetic layouts share exact edges and keep all windows inside the area',()=>{
    const area={x:117,y:98,w:1237,h:653};
    for(const layout of ['pair','trio','quad']) for(const split of [.15,.437,.85]) {
        const rects=tileRects(layout,area,split,.61);
        assert.equal(rects.length,{pair:2,trio:3,quad:4}[layout]);
        for(const r of rects) {
            assert.ok(r.w>0&&r.h>0);
            assert.ok(r.x>=area.x&&r.y>=area.y&&r.x+r.w<=area.x+area.w&&r.y+r.h<=area.y+area.h);
            for(const other of rects) if(r!==other)assert.equal(intersects(r,other),false);
        }
        assert.equal(rects[1].x-rects[0].x-rects[0].w,12);
    }
    assert.equal(tileLayout(1),null);assert.equal(tileLayout(5),'grid:5');
});
test('client minimum sizes adjust shared ratios or reject layouts that cannot fit',()=>{
    const area={x:0,y:0,w:1480,h:750};
    const fit=fitTileRatios('pair',area,[{w:870,h:600},{w:530,h:400}]);
    assert.ok(fit.split>.59);
    const rects=tileRects('pair',area,fit.split);
    assert.ok(rects[0].w>=870&&rects[1].w>=530);
    assert.equal(fitTileRatios('pair',{...area,w:1200},[{w:870,h:600},{w:530,h:400}]),null);
    assert.equal(fitTileRatios('trio',area,[{w:400,h:400},{w:300,h:450},{w:300,h:450}]),null);
});
test('every member preview has the same landing camera, including three and four app layouts',()=>{
    const area={x:120,y:135,w:1300,h:720},vp={x:96,y:108,w:1440,h:810};
    for(const layout of ['pair','trio','quad']) {
        const frames=tileRects(layout,area,.6,.42),tiles=frames.map((r,i)=>({id:`w${i}`,w:r.w,h:r.h}));
        const p=tilePreview(tiles,frames,area,{x:-550,y:1200});
        const cams=p.tiles.map((t,i)=>cameraOnto(t.preview,frames[i],vp));
        for(const cam of cams) for(const k of ['x','y','k']) assert.ok(Math.abs(cam[k]-cams[0][k])<1e-8);
        const r={id:'tile:research',tiles,dots:[],set:{area,frames}};
        const l=layoutLens([r,{id:'app:other',tiles:[{id:'other',w:800,h:600}],dots:[]}]);
        assert.ok(l.runningApps);assert.equal(intersects(l.regions[r.id],l.regions['app:other']),false);
        const chips=compassItems(l,{x:0,y:0,k:1},vp,[{id:r.id,title:'Research',windows:[1,2]}]);
        assert.ok(chips.some(c=>c.id==='running-apps'));assert.ok(!chips.some(c=>c.id===r.id));
    }
});
test('saved magnetic arrangements reject malformed records and normalize ratios',()=>{
    const members=[{app:'a',title:'A'},{app:'b',title:'B'}];
    const values=parseTiles(JSON.stringify([{id:'ok',name:'  Research   notes ',layout:'pair',split:100,members},
        {id:'bad',name:'Bad',layout:'quad',members},{id:'bad2',name:'Empty',layout:'unknown',members}]));
    assert.equal(values.length,1);assert.equal(values[0].split,.85);
    assert.deepEqual(parseTiles('{}'),[]);assert.deepEqual(parseTiles('broken'),[]);
});

test('magnetic attachment chooses a nearby edge and ignores distant apps',()=>{
    const targets=[{id:'A',box:{x:100,y:100,w:400,h:300}},{id:'B',box:{x:560,y:100,w:200,h:300}}];
    assert.equal(magneticTarget({x:490,y:220},targets).edge,'right');
    assert.equal(magneticTarget({x:220,y:108},targets).edge,'top');
    assert.equal(magneticTarget({x:80,y:250},targets).edge,'left');
    assert.equal(magneticTarget({x:50,y:250},targets),null);
    assert.equal(magneticTarget({x:570,y:230},targets).id,'B');
    assert.deepEqual(magneticZone(targets[0].box,'bottom'),{x:100,y:253,w:400,h:147});
});
test('vertical and growing arrangements retain gaps and a common landing camera',()=>{
    const area={x:120,y:120,w:1400,h:780},vp={x:96,y:108,w:1480,h:810};
    for(const [count,axis] of [[2,'vertical'],[3,'vertical'],[5,'horizontal'],[7,'horizontal']]) {
        const layout=tileLayout(count,axis),frames=tileRects(layout,area),tiles=frames.map((r,i)=>({id:i,w:r.w,h:r.h}));
        assert.equal(frames.length,count);
        for(let i=0;i<count;i++)for(let j=i+1;j<count;j++)assert.equal(intersects(frames[i],frames[j]),false);
        const p=tilePreview(tiles,frames,area),cams=p.tiles.map((t,i)=>cameraOnto(t.preview,frames[i],vp));
        for(const c of cams)for(const k of ['x','y','k'])assert.ok(Math.abs(c[k]-cams[0][k])<1e-8);
        assert.ok(fitTileRatios(layout,area,frames.map(()=>({w:150,h:100}))));
    }
});
