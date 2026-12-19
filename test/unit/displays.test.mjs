import test from 'node:test';
import assert from 'node:assert/strict';
import {monitorAt,moveFrame,displayKey} from '../../extension/lib/displays.js';
const a={index:0,x:0,y:0,width:1366,height:768},b={index:1,x:1366,y:-120,width:1200,height:1000};
test('display targeting handles offsets and the shared edge without overlap',()=>{
 assert.equal(monitorAt([a,b],1365,300),a);assert.equal(monitorAt([a,b],1366,300),b);
 assert.equal(monitorAt([a,b],1400,-80),b);assert.equal(monitorAt([a,b],50,-80),null);
});
test('normal windows preserve size when moved and stay reachable on smaller/portrait displays',()=>{
 const r=moveFrame({x:100,y:90,w:640,h:380},a,b);
 assert.equal(r.w,640);assert.equal(r.h,380);assert.ok(r.x>=b.x&&r.x+r.w<=b.x+b.width&&r.y>=b.y);
 const p={x:-900,y:0,width:900,height:600},large=moveFrame({x:0,y:0,w:1800,h:1000},a,p);
 assert.ok(large.w<=p.width-32&&large.h<=p.height-80&&large.x>=p.x&&large.y>=p.y);
 assert.notEqual(displayKey([['HDMI-1','A','B','1']]),displayKey([['HDMI-2','A','B','1']]));
});
