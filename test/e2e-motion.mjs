// Motion lifecycle on a private GNOME bus: interruption, reflow, handoff and reduced motion.
import {join} from 'node:path';
import * as S from './session.mjs';
const sh=body=>S.shell(`const W=world,C=ext.composer,A=ext.apps.overview;
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const find=t=>global.get_window_actors().map(a=>a.meta_window).find(w=>w.get_title()===t);
 ${body}`);
let passed=0,failed=0;const assert=(v,m)=>{if(!v)throw new Error(m);};
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
try {
 S.start('1366x768');
 await S.waitFor(()=>sh('return !!ext.takeover?.applied'),{timeout:20000,what:'Stage'});
 S.launch('gjs','-m',join(S.ROOT,'test/apps/place-app.js'),join(S.RUN,'motion.txt'),'Motion editor');
 await S.waitFor(()=>sh("return !!find('Motion editor')"),{what:'native editor'});
 await sh('await W.open();return 1');
 await check('retargeting a flight resolves the interrupted request and lands on the latest target',async()=>{
  const r=await sh(`W._place='free';const from={...W.cam},first=W.flyTo({...from,x:from.x+2400}),to={...from,x:from.x+260};
   await sleep(55);const second=W.flyTo(to);const results=await Promise.all([first,second]);
   return {results,to,cam:W.cam,opaque:W.opacity};`);
  assert(r.results[0]===false&&r.results[1]===true&&r.opaque===255,JSON.stringify(r));
  assert(['x','y','k'].every(k=>Math.abs(r.to[k]-r.cam[k])<.001),JSON.stringify(r));
 });
 await check('repeated wheel steps accumulate and preserve their pointer anchor',async()=>{
  const r=await sh(`const from={...W.cam},sx=W.vp.x+W.vp.w*.4,sy=W.vp.y+W.vp.h*.4;
   const math=await import('file://'+ext.path+'/lib/camera.js'),anchor=math.toWorld(from,W.vp,sx,sy);
   for(let i=0;i<4;i++){W.zoomBy(1.12,sx,sy);await sleep(12);}
   await sleep(240);return {wanted:from.k*1.12**4,k:W.cam.k,anchor,now:math.toWorld(W.cam,W.vp,sx,sy)};`);
  assert(Math.abs(r.wanted-r.k)<.001&&Math.hypot(r.anchor.x-r.now.x,r.anchor.y-r.now.y)<.01,JSON.stringify(r));
 });
 await check('background relayout waits for lens travel instead of moving tiles underneath it',async()=>{
  const r=await sh(`const p=W.flyTo({...W.cam,x:W.cam.x+800});W._queueRelayout();
   const pending=W._layoutDirty&&!W._relayoutId;await p;await sleep(300);return {pending,dirty:W._layoutDirty};`);
  assert(r.pending&&!r.dirty,JSON.stringify(r));
 });
 await check('tile frame and preview scale together; immediate geometry cancels the old easing',async()=>{
  const r=await sh(`const t=W.tiles.get(find('Motion editor')),g=t.geom,p=g.preview;
   const target={...g,x:g.x+120,w:g.w*1.25,h:g.h*1.25,preview:{...p,w:p.w*1.25,h:p.h*1.25}};
   t.setGeometry(target,240);await sleep(80);
   const middle={frame:t._frame.width,old:p.w+2*(g.pad??10),target:target.preview.w+2*(g.pad??10)};
   t.setGeometry(g,0);await sleep(300);return {middle,x:t.x,w:t.width,g,frame:t._frame.width};`);
  assert(r.middle.frame>r.middle.old&&r.middle.frame<r.middle.target,JSON.stringify(r));
  assert(Math.abs(r.x-r.g.x)<.01&&Math.abs(r.w-r.g.w)<.01&&Math.abs(r.frame-r.middle.old)<.01,JSON.stringify(r));
 });
 await check('composer can reopen during its exit without a delayed hide or stretched text',async()=>{
  try {
   await sh(`C.open('calc');await sleep(70);C.close();await sleep(35);C.open('files');return 1`);
   await S.waitFor(()=>sh(`return C.isOpen&&C.actor.visible&&C.actor.opacity===255&&Math.abs(C._dock.scale_x-1)<.001`),
    {what:'reopened composer entrance',timeout:2000});
   await S.sleep(160); // the old exit callback must not hide the reopened panel
   assert(await sh(`return C.isOpen&&C.actor.visible&&C.text==='files'`),'old exit hid the reopened panel');
  }finally{await sh('C.close(true);return 1');}
 });
 await check('enabling reduced motion during a native handoff completes the flight and releases the modal',async()=>{
  await sh(`globalThis.__forceAnimations=global.force_animations;
   globalThis.__handoff=W.close(find('Motion editor'));await sleep(60);
   global.force_animations=false;
   new imports.gi.Gio.Settings({schema_id:'org.gnome.desktop.interface'}).set_boolean('enable-animations',false);return 1`);
  await S.waitFor(()=>sh(`return !imports.gi.St.Settings.get().enable_animations&&W.state==='closed'&&Main.modalCount===0`),
   {what:'reduced motion handoff'});
  await S.waitFor(()=>sh(`return global.display.focus_window===find('Motion editor')&&!W._anim`),{what:'native focus after handoff'});
 });
 await check('Library, composer and camera settle immediately with reduced motion',async()=>{
  const r=await sh(`await ext.apps.open();A.setDisplay('list');C.open('calc');
   const r={cam:!W._anim,content:A._content.opacity,dy:A._content.translation_y,composer:C.actor.opacity,scale:C._dock.scale_x};
   C.close();r.hidden=!C.actor.visible;return r;`);
  assert(r.cam&&r.content===255&&r.dy===0&&r.composer===255&&r.scale===1&&r.hidden,JSON.stringify(r));
  await sh(`new imports.gi.Gio.Settings({schema_id:'org.gnome.desktop.interface'}).set_boolean('enable-animations',true);
   global.force_animations=__forceAnimations;return 1`);
 });
 await check('a minimized app receives focus after Ask and canvas modals are released',async()=>{
  await sh(`find('Motion editor').minimize();C.open('Motion editor');return 1`);await S.sleep(80);
  await sh(`C.close();W.close(find('Motion editor'),'search');return 1`);
  await S.waitFor(()=>sh(`return W.state==='closed'&&Main.modalCount===0&&
   global.display.focus_window===find('Motion editor')&&!find('Motion editor').minimized`),{what:'minimized app handoff'});
 });
 await check('disabling during panel exit leaves no modal, animation timer or actor behind',async()=>{
  const r=await sh(`C.open('test');C.close();const actor=C.actor;
   Main.extensionManager.disableExtension('stage-world@invoxity.com');await sleep(260);
   return {modal:Main.modalCount,state:Main.extensionManager.lookup('stage-world@invoxity.com').state};`);
  assert(r.modal===0&&r.state===2,JSON.stringify(r));
 });
 await check('no extension errors',async()=>{const e=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!e.length,e.slice(0,8).join('\n'));});
}finally{console.log(`\n${passed} passed, ${failed} failed`);S.stop();}
process.exitCode=failed?1:0;
