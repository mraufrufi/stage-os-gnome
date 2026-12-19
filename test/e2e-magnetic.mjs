// Actual pointer drags create, grow and separate live native arrangements. No manager or named groups.
import {mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import * as S from './session.mjs';
const assert=(v,m)=>{if(!v)throw new Error(m);};
const sh=body=>S.shell(`const E=ext,W=world,M=ext.magnetic,A=ext.applicationPlaces;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const find=t=>global.get_window_actors().map(a=>a.meta_window).find(w=>w.get_title()===t);
const frame=w=>{const r=w.get_frame_rect();return{x:r.x,y:r.y,w:r.width,h:r.height};};
const screen=(b,fx=.5,fy=.5)=>({x:(b.x+b.w*fx-W.cam.x)*W.cam.k+W.vp.x+W.vp.w/2,
y:(b.y+b.h*fy-W.cam.y)*W.cam.k+W.vp.y+W.vp.h/2});
const tile=t=>W.tiles.get(find(t));${body}`);
let passed=0,failed=0;
async function check(name,fn){try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}}
async function overview(){await sh(`W.open();return 1`);await S.waitFor(()=>sh(`return W.state==='open'&&!M.busy`),{what:'canvas'});
 await sh(`W.flyToRegion('running-apps');return 1`);await S.waitFor(()=>sh(`return !W._anim`),{what:'running apps lens'});}
async function drag(a,b,edge='right'){
 await overview();
 const p=await sh(`return screen(tile(${JSON.stringify(a)}).geom.preview)`);
 const q=await sh(`const w=find(${JSON.stringify(b)}),g=M.forWindow(w),box=g?W.layout.regions['tile:'+g.id]:tile(${JSON.stringify(b)}).geom.preview;
 return screen(box,${edge==='left'?'.08':edge==='right'?'.92':'.5'},${edge==='top'?'.08':edge==='bottom'?'.92':'.5'});`);
 const camera=await sh('return {...W.cam}');
 await S.input.drag(p.x,p.y,q.x,q.y);
 await S.waitFor(()=>sh(`return !M.busy&&M.forWindow(find(${JSON.stringify(a)}))===M.forWindow(find(${JSON.stringify(b)}))&&!!M.forWindow(find(${JSON.stringify(a)}))`),
  {what:`${a} magnetically attaches to ${b}`,timeout:15000});
 await S.sleep(550);
 const after=await sh('return W.cam');
 assert(['x','y','k'].every(k=>Math.abs(camera[k]-after[k])<.01),'magnetic drop unexpectedly moved the lens');
}
async function detach(title){
 await overview();const p=await sh(`return screen(tile(${JSON.stringify(title)}).geom.preview)`);
 const q=await sh(`return{x:W.vp.x+W.vp.w-3,y:W.vp.y+W.vp.h-3}`);
 await S.input.drag(p.x,p.y,q.x,q.y);
 await S.waitFor(()=>sh(`return !M.forWindow(find(${JSON.stringify(title)}))&&!M.busy`),{what:title+' separates'});
 await S.sleep(300);
}
const entry=join(S.RUN,'magnetic-A.txt');
try{
 mkdirSync(join(S.RUN,'data','applications'),{recursive:true});
 for(const title of ['A','B','C','D','E']) {
  const id='com.invoxity.Magnetic'+title,file=join(S.RUN,'magnetic-'+title+'.txt');
  for(const suffix of ['', '.dialog', '.dialog-text'])rmSync(file+suffix,{force:true});
  writeFileSync(join(S.RUN,'data','applications',id+'.desktop'),`[Desktop Entry]\nType=Application\nName=Editor ${title}\nStartupWMClass=${id}\nExec=gjs -m ${S.ROOT}/test/apps/place-app.js ${file} ${title} ${id}\n`);
 }
 S.start(process.env.STAGE_APPS_SIZE||'1680x1050');
 await S.waitFor(()=>sh('return !!M&&E.takeover?.applied'),{timeout:20000,what:'magnetic tiling enabled'});
 for(const title of ['A','B','C','D','E'])S.launch('gjs','-m',join(S.ROOT,'test/apps/place-app.js'),join(S.RUN,'magnetic-'+title+'.txt'),title,'com.invoxity.Magnetic'+title);
 S.launch('gnome-calculator');
 await S.waitFor(()=>sh(`return ['A','B','C','D','E','Calculator'].every(find)`),{timeout:25000,what:'native windows'});
 await S.sleep(600);await overview();
 await sh(`globalThis.__originals=Object.fromEntries(['A','B','C','D','E'].map(t=>[t,frame(find(t))]));return 1`);
 await check('no App sets dialog, toolbar or manager shortcut remains',async()=>{
  assert(await sh(`return !E.appSets&&!M.open&&!M.dialog&&W._worldButton.label==='World'&&
   !W._nav.get_children().some(a=>/app sets|tile manager/i.test(a.label??a.accessible_name??''))`),'manual manager remains');
 });
 await check('dragging one preview onto another creates a horizontal tiled pair',async()=>{
  // the tiles share the whole screen less the bar and the app strip, not the canvas's reading area (11 Dec)
  const area=await sh(`const m=Main.layoutManager.primaryMonitor,a=M._area(m.index);return{a,m:{w:m.width,h:m.height}}`);
  assert(area.a.h>=area.m.h-48-24-1&&area.a.w>=area.m.w-72-24-1,'tiling area too small: '+JSON.stringify(area));
  await drag('A','B');
  const s=await sh(`const g=M.forWindow(find('A'));return{n:g.windows.length,layout:g.layout,groups:M.groups.length}`);
  assert(s.n===2&&s.layout==='pair'&&s.groups===1,JSON.stringify(s));S.screenshot('magnetic-pair');
 });
 await check('late native configure events cannot leave a tiled pair overlapping on Stage',async()=>{
  // A client can acknowledge a resize before the final move arrives. Reproduce that
  // while the layout is settling, without entering/rebuilding the canvas afterward.
  await sh(`const g=M.forWindow(find('A'));g.until=Date.now()+400;
   const r=frame(find('A'));find('A').move_frame(true,r.x-140,r.y+60);return 1`);
  await S.waitFor(()=>sh(`const g=M.forWindow(find('A'));if(!g||M.busy)return false;
   return g.windows.every((w,i)=>{const r=frame(w),e=g.rects[i];return Math.abs(r.x-e.x)<4&&Math.abs(r.y-e.y)<4;});`),
   {what:'late placement corrected',timeout:10000});
  await S.waitFor(()=>sh(`const g=M.forWindow(find('A')),cams=g.windows.map(w=>W.cameraOntoWindow(W.tiles.get(w)));
   return cams.every(c=>['x','y','k'].every(k=>Math.abs(c[k]-cams[0][k])<.01));`),{what:'previews match settled native frames'});
 });
 await check('dragging a third app onto the bottom retiles three apps vertically',async()=>{
  await drag('C','B','bottom');
  const s=await sh(`const g=M.forWindow(find('C'));return{n:g.windows.length,layout:g.layout,frames:g.windows.map(frame)}`);
  assert(s.n===3&&s.layout==='trio-stacked',JSON.stringify(s));S.screenshot('magnetic-three');
 });
 await check('fourth and fifth apps grow the same arrangement without manual setup',async()=>{
  await drag('D','B');await drag('E','B');
  const s=await sh(`const g=M.forWindow(find('E'));return{n:g.windows.length,layout:g.layout,frames:g.windows.map(frame),groups:M.groups.length}`);
  assert(s.n===5&&s.layout==='grid:5'&&s.groups===1,JSON.stringify(s));
  for(let i=0;i<s.frames.length;i++)for(let j=i+1;j<s.frames.length;j++){
   const a=s.frames[i],b=s.frames[j];assert(!(a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h),'native tiles overlap');
  }S.screenshot('magnetic-five');
 });
 await check('all member previews share one landing camera and have unique ownership',async()=>{
  const s=await sh(`const g=M.groups[0];return{cams:g.windows.map(w=>W.cameraOntoWindow(W.tiles.get(w))),
   ids:g.windows.map(w=>W.tiles.get(w).geom.region),owned:new Set(M.groups.flatMap(g=>g.windows)).size};`);
  assert(s.owned===5&&new Set(s.ids).size===1,JSON.stringify(s));
  for(const cam of s.cams)for(const k of ['x','y','k'])assert(Math.abs(cam[k]-s.cams[0][k])<.01,'member camera mismatch');
 });
 await check('pulling an app away separates it and restores its earlier native frame',async()=>{
  await detach('E');const s=await sh(`return{r:frame(find('E')),was:__originals.E,n:M.groups[0].windows.length}`);
  assert(s.n===4,JSON.stringify(s));for(const k of ['x','y','w','h'])assert(Math.abs(s.r[k]-s.was[k])<6,JSON.stringify(s));
  await S.waitFor(()=>sh(`const cams=M.groups[0].windows.map(w=>W.cameraOntoWindow(W.tiles.get(w)));
   return cams.every(c=>['x','y','k'].every(k=>Math.abs(c[k]-cams[0][k])<.01));`),{what:'remaining previews settle after detaching without reopening'});
  await detach('D');assert(await sh('return M.groups[0].windows.length===3'),'remaining three did not retile');
 });
 await check('top-edge dragging forms a stacked pair directly',async()=>{
  await drag('E','D','top');assert(await sh(`return M.forWindow(find('E')).layout==='stacked'&&M.groups.length===2`),'stacked docking failed');
 });
 await check('entering an arrangement keeps companions visible and same-place focus never flies',async()=>{
  await sh(`W.focusWindow(find('A'));return 1`);await S.waitFor(()=>sh(`return W.state==='closed'&&global.display.focus_window===find('A')`),{what:'native arrangement'});
  await sh(`globalThis.__moves=0;globalThis.__moveId=W.connect('camera-changed',()=>__moves++);W.focusWindow(find('B'));return 1`);
  await S.waitFor(()=>sh(`return global.display.focus_window===find('B')`),{what:'B focus'});
  await sh(`W.focusWindow(find('A'));return 1`);
  await S.waitFor(()=>sh(`return global.display.focus_window===find('A')`),{what:'A focus'});
  const s=await sh(`W.disconnect(__moveId);return{moves:__moves,visible:M.forWindow(find('A')).windows.every(w=>!w.minimized),other:find('D').minimized&&find('Calculator').minimized};`);
  assert(s.moves===0&&s.visible&&s.other,JSON.stringify(s));
  await S.input.type('native magnetic input');await S.waitFor(()=>existsSync(entry)&&readFileSync(entry,'utf8')==='native magnetic input',{what:'real native text'});
 });
 await check('transient dialogs remain with their tiled owner',async()=>{
  writeFileSync(entry+'.dialog','show');await S.waitFor(()=>sh(`return global.display.focus_window?.get_title()==='Place dialog'`),{what:'native dialog'});
  await S.input.type('dialog input');await S.waitFor(()=>existsSync(entry+'.dialog-text')&&readFileSync(entry+'.dialog-text','utf8')==='dialog input',{what:'dialog input'});
  assert(await sh(`return M.forWindow(find('Place dialog'))===M.forWindow(find('A'))&&!find('B').minimized`),'dialog detached');
  await sh(`find('Place dialog').delete(global.get_current_time());return 1`);await S.sleep(300);
 });
 await check('shared divider resizes neighbors and keeps a clean gap',async()=>{
  const before=await sh(`return{a:frame(find('B')),axis:M._chrome[0].has_style_class_name('split')?'w':'h',p:(()=>{const b=M._chrome[0],[x,y]=b.get_transformed_position(),[w,h]=b.get_transformed_size();return{x:x+w/2,y:y+h/2};})()}`);
  await S.input.drag(before.p.x,before.p.y,before.p.x+(before.axis==='w'?40:0),before.p.y+(before.axis==='h'?40:0));
  await S.waitFor(()=>sh(`return !M.busy&&!M._drag`),{what:'shared resize'});
  assert(await sh(`return Math.abs(frame(find('B'))[${JSON.stringify(before.axis)}]-${before.a[before.axis]})>15`),'shared row did not resize');
 });
 await check('pulling a native title bar clear of companions separates the window',async()=>{
  await sh(`W.focusWindow(find('E'));return 1`);await S.waitFor(()=>sh(`return W.state==='closed'&&global.display.focus_window===find('E')`),{what:'stacked pair native'});
  const r=await sh(`return frame(find('E'))`);
  await S.input.drag(r.x+Math.min(150,r.w/2),r.y+18,40,r.y+75);
  await S.waitFor(()=>sh(`return !M.forWindow(find('E'))&&!M.forWindow(find('D'))&&!M._nativeDrag`),{what:'native detach'});
  const s=await sh(`return{r:frame(find('E')),was:__originals.E}`);
  assert(Math.abs(s.r.w-s.was.w)<6&&Math.abs(s.r.h-s.was.h)<6,JSON.stringify(s));
 });
 await check('dragging visible native windows together attaches without a manager',async()=>{
  await sh(`A.arrange();find('D').move_resize_frame(true,150,160,500,320);find('E').move_resize_frame(true,800,160,500,320);
    find('D').unminimize();find('E').unminimize();Main.activateWindow(find('D'));Main.activateWindow(find('E'));return 1`);
  await S.sleep(500);
  const s=await sh(`return{a:frame(find('E')),b:frame(find('D'))}`);
  await S.input.drag(s.a.x+150,s.a.y+18,s.b.x+s.b.w*.9,s.b.y+s.b.h*.5);
  await S.waitFor(()=>sh(`return !M.busy&&!!M.forWindow(find('E'))&&M.forWindow(find('E'))===M.forWindow(find('D'))`),
    {what:'native magnetic attachment',timeout:15000});
  assert(await sh(`return !find('D').minimized&&!find('E').minimized&&M.groups.length===2`),'native companions not visible');
 });
 await check('Escape cancels the canvas drag without attaching the app',async()=>{
  await overview();
  const p=await sh(`return screen(tile('Calculator').geom.preview)`),q=await sh(`return screen(tile('A').geom.preview,.9,.5)`);
  await S.input.move(p.x,p.y);await sh(`globalThis.__stagePtr.notify_button(imports.gi.GLib.get_monotonic_time(),1,imports.gi.Clutter.ButtonState.PRESSED);return 1`);
  await S.input.move(q.x,q.y);await S.sleep(150);
  assert(await sh(`return !!W._press&&W._magneticHint.visible`),'attachment highlight missing');
  await S.input.key(S.KEY.Escape);
  await sh(`globalThis.__stagePtr.notify_button(imports.gi.GLib.get_monotonic_time(),1,imports.gi.Clutter.ButtonState.RELEASED);return 1`);
  assert(await sh(`return !W._press&&!W._magneticHint.visible&&!M.forWindow(find('Calculator'))&&M.groups.length===2`),'canceled drag attached');
 });
 await check('an always-on-top window (picture-in-picture, Always on Top) floats: a drop does not tile it, and a tiled one made so leaves',async()=>{
  await sh(`W.close?.();const c=find('Calculator');c.unminimize();c.make_above();c.move_frame(true,150,160);Main.activateWindow(c);return 1`);
  await S.sleep(500);
  const c=await sh(`return frame(find('Calculator'))`),d=await sh(`return frame(find('D'))`);
  await S.input.drag(c.x+60,c.y+14,d.x+d.w*.9,d.y+d.h*.5);await S.sleep(1200);
  const s=await sh(`return{tiled:!!M.forWindow(find('Calculator')),above:find('Calculator').is_above(),groups:M.groups.length,busy:M.busy}`);
  assert(!s.tiled&&s.above&&s.groups===2,'always-on-top window was tiled: '+JSON.stringify(s));
  await sh(`find('Calculator').unmake_above();find('E').make_above();return 1`);
  await S.waitFor(()=>sh(`return !M.forWindow(find('E'))&&!M.busy`),{what:'E leaves its group when made Always on Top',timeout:8000});
  await sh(`find('E').unmake_above();return 1`);
  // E in front hides the other apps (app places), D with them: E goes back beside D from the canvas
  await drag('E','D');
  assert(await sh(`return M.groups.length===2`),'E did not tile again once not on top');
 });
 await check('off restores original frames and automatic arrangements survive re-enable',async()=>{
  await sh(`Main.extensionManager.disableExtension('stage-world@invoxity.com');return 1`);
  await S.waitFor(()=>S.shell(`return Main.extensionManager.lookup('stage-world@invoxity.com').state===2`),{what:'off'});await S.sleep(500);
  const s=await S.shell(`const w=global.get_window_actors().map(a=>a.meta_window).find(w=>w.get_title()==='A'),r=w.get_frame_rect();
    return{w:r.width,h:r.height,was:__originals.A,modal:Main.modalCount,visible:global.window_group.visible};`);
  assert(s.modal===0&&s.visible&&Math.abs(s.w-s.was.w)<6&&Math.abs(s.h-s.was.h)<6,JSON.stringify(s));
  await S.shell(`Main.extensionManager.enableExtension('stage-world@invoxity.com');return 1`);
  await S.waitFor(()=>sh(`return M?.groups.length===2&&!M.busy`),{timeout:20000,what:'automatic tiles restored'});
 });
 await check('no extension errors',async()=>{const errors=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!errors.length,errors.slice(0,8).join('\n'));});
}finally{console.log(`\n${passed} passed, ${failed} failed`);if(!process.argv.includes('--keep'))S.stop();}
process.exitCode=failed?1:0;
