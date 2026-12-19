import test from 'node:test';
import assert from 'node:assert/strict';
import {flightDuration,smooth,MOTION} from '../../extension/lib/motion.js';
const vp={w:1366,h:768},a={x:0,y:0,k:1};
test('lens duration skips unchanged targets and scales with visible travel',()=>{
 assert.equal(flightDuration(a,a,vp),0);
 const short=flightDuration(a,{...a,x:80},vp),long=flightDuration(a,{...a,x:4000},vp);
 assert.ok(short>=220&&short<long&&long<=MOTION.flight);
 assert.equal(flightDuration(a,{...a,x:4000},vp,0),0);
 assert.ok(flightDuration(a,{...a,k:8},vp)>short);
});
test('lens easing is monotonic with a gentle start and finish',()=>{
 assert.equal(smooth(0),0);assert.equal(smooth(1),1);
 let before=0;for(let i=1;i<=100;i++){const now=smooth(i/100);assert.ok(now>=before&&now<=1);before=now;}
 assert.ok(smooth(.001)<1e-7&&1-smooth(.999)<1e-7);
});
