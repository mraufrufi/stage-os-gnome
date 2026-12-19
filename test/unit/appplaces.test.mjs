import test from 'node:test';
import assert from 'node:assert/strict';
import {applicationPlaces,applicationRegion} from '../../extension/lib/appplaces.js';
import {layoutLens,compassItems} from '../../extension/lib/lens.js';
import {intersects} from '../../extension/lib/camera.js';

test('each application owns one place, including all its windows; attention and age do not move it',()=>{
    const wins=[{id:'a1',app:'files.desktop',appName:'Files',seq:1,lastUsed:0},
        {id:'b1',app:'editor.desktop',appName:'Editor',seq:2,lastUsed:10000},
        {id:'a2',app:'files.desktop',appName:'Files',seq:3,lastUsed:10000,attention:true}];
    const groups=applicationPlaces(wins,{now:10000,dotMs:5000});
    assert.equal(groups.length,2);
    assert.deepEqual(groups[0].windows,['a2']); assert.deepEqual(groups[0].dots,['a1']);
    assert.equal(groups[0].amber,true); assert.equal(groups[0].title,'Files');
    assert.equal(groups[0].id,applicationRegion('files.desktop'));
    const again=applicationPlaces(wins.map(w=>({...w,attention:false,lastUsed:20000})),{now:20000});
    assert.equal(again[0].id,groups[0].id); assert.deepEqual(again[0].windows,['a1','a2']);
});

test('place order follows the remembered application order; unknown apps never collapse into one group',()=>{
    const groups=applicationPlaces([{id:'x',app:'b',seq:1},{id:'y',app:'a',seq:2},{id:'u',seq:3},{id:'v',seq:4}],
        {order:['a','b'],dotMs:0});
    assert.deepEqual(groups.map(g=>g.app),['a','b','window:u','window:v']);
});

test('application regions have separate, nonoverlapping areas outside calm home',()=>{
    const groups=applicationPlaces(Array.from({length:7},(_,i)=>({id:`w${i}`,app:`app${i}`,seq:i})),{dotMs:0});
    const layout=layoutLens(groups.map(g=>({id:g.id,tiles:g.windows.map(id=>({id,w:900,h:700})),dots:[]})));
    const boxes=Object.values(layout.regions);
    for(let i=0;i<boxes.length;i++) {
        assert.equal(intersects(boxes[i],layout.home),false);
        for(let j=i+1;j<boxes.length;j++) assert.equal(intersects(boxes[i],boxes[j]),false);
    }
});


test('running apps sit near home with compact gaps even when window widths differ',()=>{
    const regions=[{id:'app:wide',tiles:[{id:'wide',w:1200,h:700}],dots:[]},
        {id:'app:narrow',tiles:[{id:'narrow',w:300,h:700}],dots:[]},
        {id:'app:files',tiles:[{id:'files',w:900,h:700}],dots:[]}];
    const layout=layoutLens(regions), boxes=regions.map(r=>layout.regions[r.id]);
    assert.ok(boxes[0].y-layout.home.y-layout.home.h>0);
    assert.ok(boxes[0].y-layout.home.y-layout.home.h<600);
    for(let i=1;i<boxes.length;i++) {
        const gap=boxes[i].x-boxes[i-1].x-boxes[i-1].w;
        // one row, left to right: the strip the lens slides along (11 Dec)
        assert.ok(gap>0&&gap<=160,`excessive app spacing: ${gap}`);
        assert.equal(boxes[i].y,boxes[0].y,'the running apps are not one row');
        const previous=layout.tiles[regions[i-1].tiles[0].id];
        const current=layout.tiles[regions[i].tiles[0].id];
        assert.ok(current.preview.x-previous.preview.x-previous.preview.w<=200,'preview gap includes empty padding');
    }
    for(const r of regions) {
        const b=layout.regions[r.id],t=layout.tiles[r.tiles[0].id];
        assert.ok(t.y-b.y<=16,'app still reserves a heading band');
    }
    const multirow=layoutLens([...regions,{id:'app:fourth',tiles:[{id:'fourth',w:900,h:700}],dots:[]}]);
    const top=multirow.regions['app:wide'],bottom=multirow.regions['app:fourth'];
    assert.ok(bottom.y-top.y-top.h<=40,'rows too far apart');
    const vp={x:0,y:0,w:1280,h:650};
    const groups=regions.map(r=>({...r,title:r.id,windows:[1]}));
    for(const cam of [{x:0,y:0,k:1},{x:layout.runningApps.x+layout.runningApps.w/2,
        y:layout.runningApps.y+layout.runningApps.h/2,k:0.5}]) {
        const chips=compassItems(layout,cam,vp,groups);
        assert.deepEqual(chips.map(c=>c.id),['running-apps']);
        assert.equal(chips[0].title,'Running apps');assert.equal(chips[0].count,3);
    }
    assert.equal(layoutLens([]).runningApps,undefined);
    assert.deepEqual(layoutLens(regions).home,layoutLens([]).home);
});

// the owner, 16 Dec: every window has a number, app by app from the left; drag an app between others and they make room
import {numberedStops, moveInOrder, dropBefore} from '../../extension/lib/appplaces.js';

test('numbered stops: every window of every app in the row, in order; an arrangement is one number', () => {
    const regions = [
        {id: 'app:code', windows: ['code-1', 'code-2'], dots: ['code-old']},
        {id: 'tile:t1', magneticGroup: {id: 't1'}, windows: ['term', 'files']},
        {id: 'app:chrome', windows: ['chrome-1'], dots: []},
    ];
    const keyOf = w => (w === 'term' || w === 'files') ? 'tile:t1' : w;
    assert.deepEqual(numberedStops(regions, keyOf).map(s => s.key), ['code-1', 'code-2', 'code-old', 'tile:t1', 'chrome-1']);
});

test('moving an app: it goes before the one named, the others keep their order; null is the end', () => {
    const order = ['code', 'chrome', 'files', 'term'];
    assert.deepEqual(moveInOrder(order, 'term', 'chrome'), ['code', 'term', 'chrome', 'files']);
    assert.deepEqual(moveInOrder(order, 'code', null), ['chrome', 'files', 'term', 'code']);
    assert.deepEqual(moveInOrder(order, 'code', 'files'), ['chrome', 'code', 'files', 'term']);
    assert.deepEqual(moveInOrder(order, 'new', 'chrome'), ['code', 'new', 'chrome', 'files', 'term']);
});

test('where a drop lands: before the first app whose middle is right of it', () => {
    const places = [{app: 'b', x: 1000, w: 400}, {app: 'a', x: 0, w: 600}, {app: 'c', x: 1600, w: 200}];
    assert.equal(dropBefore(places, -50), 'a');
    assert.equal(dropBefore(places, 700), 'b');
    assert.equal(dropBefore(places, 1300), 'c');
    assert.equal(dropBefore(places, 1750), null);
});
