// The laptop's fatal GNOME resize-capture path, exercised only on a private bus.
// Replace painting with empty content so an unfixed build fails without crashing the test compositor.
import * as S from './session.mjs';
const sh=body=>S.shell(`const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const w=global.get_window_actors().map(a=>a.meta_window).find(w=>w.get_title()==='Capture fixture');
 const actor=w?.get_compositor_private();${body}`);
let passed=0,failed=0;const assert=(v,m)=>{if(!v)throw new Error(m);};
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
try {
 S.start('1920x1080,1920x1080');
 S.launch('gjs','-m',S.ROOT+'/test/apps/place-app.js',S.RUN+'/capture-input.txt','Capture fixture','com.invoxity.CaptureFixture');
 await S.waitFor(()=>sh('return !!actor&&w.get_frame_rect().width>0'),{what:'window capture fixture'});
 await sh(`globalThis.__captureCount=0;globalThis.__realPaint=actor.paint_to_content;
  actor.paint_to_content=()=>{__captureCount++;return null;};
  globalThis.__realShouldAnimate=Main.wm._shouldAnimateActor;
  Main.wm._shouldAnimateActor=function(a,...rest){return a===actor?true:__realShouldAnimate.call(this,a,...rest);};
  return 1`);
 await check('ordinary native maximize, fullscreen and monitor changes never snapshot the window while Stage owns the desktop',async()=>{
  const r=await sh(`__captureCount=0;
   const max=()=>{try{w.maximize();}catch{w.maximize(imports.gi.Meta.MaximizeFlags.BOTH);}};
   const unmax=()=>{try{w.unmaximize();}catch{w.unmaximize(imports.gi.Meta.MaximizeFlags.BOTH);}};
   for(let i=0;i<3;i++){
    max();await sleep(80);w.move_to_monitor(1);await sleep(80);unmax();await sleep(80);
    w.make_fullscreen();await sleep(80);w.move_to_monitor(0);await sleep(80);w.unmake_fullscreen();await sleep(80);
   }
   await sleep(400);return{captures:__captureCount,animation:!!actor.__animationInfo,
    pending:Main.wm._resizePending.has(actor),resizing:Main.wm._resizing.has(actor)};`);
  assert(r.captures===0&&!r.animation&&!r.pending&&!r.resizing,JSON.stringify(r));
 });
 await sh(`const lens=ext.displays.forMonitor(w.get_monitor());await lens.open();lens.relayout(0);return 1`);
 await S.waitFor(()=>sh('return !!ext.displays.forMonitor(w.get_monitor()).tiles.get(w)'),{what:'effect-bearing preview tile'});
 await check('far previews keep a live clone when a window has an attached effect',async()=>{
  const r=await sh(`const tile=ext.displays.forMonitor(w.get_monitor()).tiles.get(w);tile.setLive(true);
   actor.add_effect_with_name('stage-capture-test',new imports.gi.Clutter.BrightnessContrastEffect());
   __captureCount=0;tile.setLive(false);
   const r={captures:__captureCount,live:tile.live};
   tile.setLive(true);actor.remove_effect_by_name('stage-capture-test');return r;`);
  assert(r.captures===0&&r.live,JSON.stringify(r));
 });
 await check('disabling Stage restores GNOME resize capture, including a later wrapper',async()=>{
  const r=await sh(`const guard=Main.wm._prepareAnimationInfo;
   const later=function(...args){return guard.apply(this,args);};Main.wm._prepareAnimationInfo=later;
   actor.paint_to_content=__realPaint;Main.wm._shouldAnimateActor=__realShouldAnimate;
   Main.extensionManager.disableExtension('stage-world@invoxity.com');
   for(let i=0;i<150&&Main.extensionManager.lookup('stage-world@invoxity.com').state!==2;i++)await sleep(100);
   let completed=0,paints=0;const fakeActor={
    paint_to_content:()=>{paints++;return null;},freeze:()=>{},
    connectObject:()=>{},remove_all_transitions:()=>{},thaw:()=>{},
   };
   // The later wrapper must now forward through the removed Stage layer to GNOME's original method.
   Main.wm._prepareAnimationInfo({completed_size_change:()=>completed++},fakeActor,{x:0,y:0,width:10,height:10},0);
   Main.wm._resizePending.delete(fakeActor);Main.wm._clearAnimationInfo(fakeActor);
   return{retained:Main.wm._prepareAnimationInfo===later,paints};`);
  assert(r.retained&&r.paints===1,JSON.stringify(r));
 });
 await check('no extension errors before session teardown',async()=>{
  const lines=S.log().split('\n'),bad=[],others=[];
  for(let i=0;i<lines.length;i++) {
   if(/Bail out|GNOME Shell crashed|Clutter:ERROR/.test(lines[i]))bad.push(lines[i]);
   if(!/JS ERROR|Gjs-CRITICAL/.test(lines[i]))continue;
   let end=i+1;if(/== Stack trace/.test(lines[end]??''))end++;
   while(end<lines.length&&/^(#\d|\S*@(file|resource):)/.test(lines[end].trim()))end++;
   const stack=lines.slice(i,end).join('\n');
   const foreign=/\/extensions\/(?!stage-world@invoxity\.com\/)[^/]+\//.test(stack);
   (process.env.STAGE_WITH_OWNER&&foreign&&!/stage-world@invoxity\.com/.test(stack)?others:bad).push(stack);
  }
  if(others.length)console.log(`     (${others.length} diagnostics from other extensions)`);
  assert(!bad.length,bad.slice(0,4).join('\n'));
 });
}finally{console.log(`\n${passed} passed, ${failed} failed`);S.stop();}
process.exitCode=failed?1:0;
