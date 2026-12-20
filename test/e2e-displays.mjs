// Real native windows on two private virtual displays. No host display configuration is touched.
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import * as S from './session.mjs';
const sh=body=>S.shell(`const D=ext.displays,W0=D.forMonitor(0),W1=D.forMonitor(1),M=ext.magnetic,A=ext.applicationPlaces;
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const find=t=>global.get_window_actors().map(a=>a.meta_window).find(w=>w.get_title()===t);
 const frame=w=>{const r=w.get_frame_rect();return{x:r.x,y:r.y,w:r.width,h:r.height};};
 const box=a=>{const [x,y]=a.get_transformed_position(),[w,h]=a.get_transformed_size();return{x,y,w,h};};
 const screen=(W,b,fx=.5,fy=.5)=>({x:W._monitor().x+(b.x+b.w*fx-W.cam.x)*W.cam.k+W.vp.x+W.vp.w/2,
 y:W._monitor().y+(b.y+b.h*fy-W.cam.y)*W.cam.k+W.vp.y+W.vp.h/2});${body}`);
let passed=0,failed=0;const assert=(v,m)=>{if(!v)throw new Error(m);};
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);
 try{console.log('     state: '+JSON.stringify(await sh(`return {active:D.monitor.index,focus:global.display.focus_window?.get_title(),key:global.stage.get_key_focus()?.name,
 lenses:[...D.lenses].map(([i,l])=>({i,state:l.state,cam:l.cam,scope:A.scope(i),key:l.displayKey})),
 windows:global.get_window_actors().map(a=>a.meta_window).filter(w=>['A','B','C','D','E'].includes(w.get_title())).map(w=>({title:w.get_title(),monitor:w.get_monitor(),min:w.minimized,home:D._homes.get(w)}))};`)));}catch{}
}};
async function canvas(index){await sh(`D.activate(${index});await D.open();return 1`);await S.waitFor(()=>sh(`return D.forMonitor(${index}).state==='open'&&!D.forMonitor(${index})._anim`),{what:'display canvas'});}
try {
 S.start(process.env.STAGE_DISPLAYS_SIZE??'1366x768,1280x1024');
 await S.waitFor(()=>sh('return D.count===2&&!D._reconfiguring'),{what:'two logical displays'});
 if(process.env.STAGE_DISPLAYS_SCALE) {
  await sh(`const call=(method,args)=>new Promise((resolve,reject)=>imports.gi.Gio.DBus.session.call(
   'org.gnome.Mutter.DisplayConfig','/org/gnome/Mutter/DisplayConfig','org.gnome.Mutter.DisplayConfig',method,args,null,
   imports.gi.Gio.DBusCallFlags.NONE,3000,null,(bus,r)=>{try{resolve(bus.call_finish(r).deep_unpack());}catch(e){reject(e);}}));
   const s=await call('GetCurrentState',null);let x=0;
   const layoutMode=s[3]['layout-mode']?.deep_unpack?.()??s[3]['layout-mode']??1;
   const config=s[2].map(l=>{
    const m=s[1].find(m=>m[0][0]===l[5][0][0]),mode=m[1].find(x=>x[6]['is-current']?.deep_unpack?.()??x[6]['is-current'])??m[1][0];
    const scale=mode[1]>=2000?2:1;
    if(!mode[5].includes(scale))throw new Error('Virtual output does not support test scale');
    const row=[x,0,scale,0,l[4],[[m[0][0],mode[0],{}]]];x+=Math.round(layoutMode===2?mode[1]:mode[1]/scale);return row;
   });await call('ApplyMonitorsConfig',new imports.gi.GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})',[s[0],1,config,{}]));return 1`);
  await S.waitFor(()=>sh('return D.count===2&&!D._reconfiguring&&Main.layoutManager.monitors.some(m=>m.geometry_scale===2)'),{what:'mixed display scaling'});
 }
 mkdirSync(join(S.RUN,'data/applications'),{recursive:true});
 for(const title of ['A','B','C','D']) {
  const id='com.invoxity.Display'+title,file=join(S.RUN,'display-'+title+'.txt');
  writeFileSync(join(S.RUN,'data/applications',id+'.desktop'),`[Desktop Entry]\nType=Application\nName=Display ${title}\nStartupWMClass=${id}\nExec=gjs -m ${S.ROOT}/test/apps/place-app.js ${file} ${title} ${id}\n`);
  S.launch('gjs','-m',join(S.ROOT,'test/apps/place-app.js'),file,title,id);
 }
 await S.waitFor(()=>sh(`return ['A','B','C','D'].every(t=>{const w=find(t),r=w?.get_frame_rect();return r?.width>0&&r.height>0&&w.get_gtk_application_id()===('com.invoxity.Display'+t);})`),{what:'native fixtures'});
 await sh(`D.closeAll();for(const t of ['A','C'])D.moveWindow(find(t),0);for(const t of ['B','D'])D.moveWindow(find(t),1);return 1`);await S.sleep(400);
 await check('each display has its own lens and secondary controls contain only Applications and local app icons',async()=>{
  const r=await sh(`const s=ext._displayChrome.forMonitor(1);return{n:D.count,distinct:W0!==W1,a:W0._monitor(),b:W1._monitor(),parts:s&&Object.keys(s.parts)};`);
  assert(r.n===2&&r.distinct&&r.parts.join()==='dock'&&r.a.x!==r.b.x,JSON.stringify(r));
 });
 // the user, 19 Dec: the Invoxity button on a second display opens its running apps; with none, Applications
 await check('the second display\'s Invoxity button: its running apps, pressed again Applications; with no apps, Applications',async()=>{
  const press=`ext._displayChrome.forMonitor(1).launch.emit('clicked',1);return 1`;
  const at=`return {state:W1.state,place:W1._place,apps:!!W1.atApps?.()}`;
  await sh(press);
  await S.waitFor(()=>sh(`return W1.state==='open'&&W1._place==='running-apps'&&!W1._anim`),{what:'running apps on display 2'});
  await sh(press);
  await S.waitFor(()=>sh(`return W1.state==='open'&&!!W1.atApps?.()&&!W1._anim`),{what:'Applications on pressing again'});
  await sh(`W1.closeNow?.()??W1.close();await sleep(300);for(const t of ['B','D'])D.moveWindow(find(t),0);return 1`);
  await S.waitFor(()=>sh(`return ext._displayChrome.forMonitor(1).apps.get_n_children()===0`),{what:'no apps on display 2'});
  await sh(press);
  await S.waitFor(()=>sh(`return W1.state==='open'&&!!W1.atApps?.()&&!W1._anim`),{what:'Applications with no apps: '+JSON.stringify(await sh(at))});
  await sh(`W1.closeNow?.()??W1.close();await sleep(300);for(const t of ['B','D'])D.moveWindow(find(t),1);return 1`);await S.sleep(600);
 });
 await check('app isolation changes only windows on the target display',async()=>{
  await sh(`D.focusWindow(find('B'));return 1`);
  await S.waitFor(()=>sh(`return W1.state==='closed'&&global.display.focus_window===find('B')&&!find('B').minimized&&find('D').minimized`),{what:'initial right app place'});
  const before=await sh(`return {b:find('B').minimized,d:find('D').minimized};`);
  await sh(`D.focusWindow(find('A'));return 1`);await S.waitFor(()=>sh(`return W0.state==='closed'&&global.display.focus_window===find('A')`),{what:'left native app'});
  assert(await sh(`return find('C').minimized&&find('B').minimized===${before.b}&&find('D').minimized===${before.d}`),'left isolation changed right apps');
  await sh(`A.scope(0).active='temporary:window-tracker-id';return 1`);
  await sh(`D.focusWindow(find('B'));return 1`);await S.waitFor(()=>sh(`return W1.state==='closed'&&global.display.focus_window===find('B')`),{what:'right native app'});
  assert(await sh(`return !find('A').minimized&&find('C').minimized&&find('D').minimized&&W0.state==='closed'`),'right focus or late app identity changed left place');
 });
 await check('both canvases can remain open with independent camera positions and no global modal',async()=>{
  await canvas(0);await canvas(1);
  const r=await sh(`const before={...W1.cam};W0._place='free';await W0.flyTo({...W0.cam,x:W0.cam.x+220},0);
   return{both:W0.isOpen&&W1.isOpen,modal:Main.modalCount,before,after:W1.cam};`);
  assert(r.both&&r.modal===0&&JSON.stringify(r.before)===JSON.stringify(r.after),JSON.stringify(r));S.screenshot('two-canvases');
 });
 await check('a native app on the right accepts real typing while the left Stage stays open',async()=>{
  await sh(`D.focusWindow(find('B'));return 1`);await S.waitFor(()=>sh(`return W1.state==='closed'&&global.display.focus_window===find('B')`),{what:'right native focus'});
  const r=await sh(`return frame(find('B'))`);await S.input.click(r.x+r.w/2,r.y+r.h/2);await S.input.type('independent display input');
  await S.waitFor(()=>existsSync(join(S.RUN,'display-B.txt'))&&readFileSync(join(S.RUN,'display-B.txt'),'utf8')==='independent display input',{what:'native right input'});
  assert(await sh('return W0.isOpen&&Main.modalCount===0'),'left canvas was closed or held a global grab');
 });
 await check('Super follows the last interacted display and leaves the other lens unchanged',async()=>{
  const before=await sh('return {...W0.cam}');await S.input.key(0xffeb);
  await S.waitFor(()=>sh('return W1.state==="open"&&!W1._anim'),{what:'Super on right'});
  const after=await sh('return W0.cam');assert(JSON.stringify(before)===JSON.stringify(after),'Super moved both lenses');
 });
 // the owner, 17 Dec: "shortcuts work on the desktop where the mouse is, not where the mouse clicked"
 await check('shortcuts act on the display under the pointer: Super, the pickers, snap layouts',async()=>{
  await sh("for(const l of D.lenses.values())l.closeNow('test');return 1");await S.sleep(800);
  const m=await sh('return Main.layoutManager.monitors.map(m=>({x:m.x,y:m.y,w:m.width,h:m.height}))');
  // the last click was on the right; the pointer now rests on the left without a click
  await S.input.move(m[0].x+m[0].w/2,m[0].y+m[0].h/2);await S.sleep(300);
  const before=await sh('return {...W1.cam}');await S.input.key(0xffeb);
  await S.waitFor(()=>sh('return W0.state==="open"&&!W0._anim'),{what:'Super on the left, under the pointer'});
  assert(await sh('return D.monitor.index===0&&W1.state!=="open"'),'Super went to the right');
  await sh("for(const l of D.lenses.values())l.closeNow('test');return 1");await S.sleep(800);
  // the pointer on the right: the clipboard picker and the snap sheet open there; snap takes a window there
  await S.input.move(m[1].x+m[1].w/2,m[1].y+40);await S.sleep(300);
  const p=await sh(`ext.tools.open('clipboard');await sleep(400);const a=ext.tools.picker;const r={x:a.x,y:a.y};ext.tools.close();return r`);
  assert(p.x===m[1].x&&p.y===m[1].y,'picker at '+JSON.stringify(p));
  await sh(`D.focusWindow(find('A'));return 1`);await S.sleep(800);
  await S.input.move(m[1].x+m[1].w/2,m[1].y+40);await S.sleep(300);
  const q=await sh(`const S2=ext.windows.snap;S2.open();await sleep(400);const sh2=S2.sheet;
   const r={x:sh2?.x,y:sh2?.y,title:sh2?.box?.get_child_at_index(0)?.text,mon:find('A').get_monitor()};S2.closeSheet();return r`);
  assert(q.x===m[1].x&&q.y===m[1].y&&q.mon!==1&&!/“A”/.test(q.title??''),'snap sheet '+JSON.stringify(q));
 });
 await check('each display has a separate Library view of the same app catalog',async()=>{
  await sh('D.activate(0);await ext.apps.open();D.activate(1);await ext.apps.open();return 1');
  await S.waitFor(()=>sh('return W0.atApps()&&W1.atApps()&&!W0._anim&&!W1._anim'),{what:'both Library flights settled'});
  assert(await sh('return ext.apps._overviewFor(W0)!==ext.apps._overviewFor(W1)'),'Library actor was moved between lenses');
  S.screenshot('two-libraries');
 });
 await check('a new app launches on the display that requested it',async()=>{
  await sh(`D.activate(1);A.prepare('com.invoxity.DisplayE.desktop');D.closeNow('apps');return 1`);
  const id='com.invoxity.DisplayE',file=join(S.RUN,'display-E.txt');
  writeFileSync(join(S.RUN,'data/applications',id+'.desktop'),`[Desktop Entry]\nType=Application\nName=Display E\nStartupWMClass=${id}\nExec=gjs -m ${S.ROOT}/test/apps/place-app.js ${file} E ${id}\n`);
  S.launch('gjs','-m',join(S.ROOT,'test/apps/place-app.js'),file,'E',id);
  await S.waitFor(()=>sh(`return find('E')?.get_monitor()===1&&find('E').get_frame_rect().width>0&&global.display.focus_window===find('E')&&W1.state==='closed'&&!A.scope(1).pending`),{what:'app launched on right'});
  assert(await sh('return W0.isOpen'),'launch closed the other display');
 });
 await check('magnetic layouts remain inside their own display',async()=>{
  await sh(`D.closeAll();await M.attach(find('C'),find('A'),'right');await M.attach(find('D'),find('B'),'right');return 1`);
  await S.waitFor(()=>sh('return !M.busy&&M.groups.length===2'),{what:'two magnetic arrangements'});
  const r=await sh(`return M.groups.map(g=>({index:M.monitorFor(g),area:g.area,frames:g.windows.map(frame),owners:g.windows.map(w=>w.get_monitor())}));`);
  assert(r.some(g=>g.index===0)&&r.some(g=>g.index===1),JSON.stringify(r));
  assert(r.every(g=>g.owners.every(i=>i===g.index)&&g.frames.every(f=>f.x>=g.area.x&&f.y>=g.area.y&&f.x+f.w<=g.area.x+g.area.w+3)),JSON.stringify(r));
 });
 await check('selecting an app on another display focuses it there and keeps the source lens',async()=>{
  await canvas(0);const before=await sh('return {...W0.cam}');await sh(`D.focusWindow(find('B'));return 1`);
  await S.waitFor(()=>sh(`return global.display.focus_window===find('B')&&W1.state==='closed'`),{what:'remote app'});
  assert(await sh('return W0.isOpen&&find("B").get_monitor()===1'),'remote app moved or source closed');
  const after=await sh('return W0.cam');assert(JSON.stringify(before)===JSON.stringify(after),'remote focus moved source lens');
 });
 await check('a pointer drag across displays attaches an app to the target magnetic arrangement',async()=>{
  await canvas(0);await sh(`await W0.flyToRegion('running-apps',0);return 1`);
  await canvas(1);await sh(`await W1.flyToRegion('running-apps',0);return 1`);
  const p=await sh(`return screen(W0,W0.tiles.get(find('A')).geom.preview)`);
  const q=await sh(`return screen(W1,W1.layout.regions['tile:'+M.forWindow(find('B')).id],.9,.5)`);
  await S.input.drag(p.x,p.y,q.x,q.y,24);
  await S.waitFor(()=>sh(`return !M.busy&&M.forWindow(find('A'))===M.forWindow(find('B'))&&M.forWindow(find('A'))?.windows.length===3&&find('A').get_monitor()===1`),{what:'cross-display magnetic drop',timeout:20000});
  assert(await sh(`return !M.forWindow(find('C'))&&find('C').get_monitor()===0`),'source companion moved too');S.screenshot('cross-display-tiles');
 });
 await check('moving the whole magnetic arrangement keeps its members together',async()=>{
  await sh(`D.focusWindow(find('B'));return 1`);await S.waitFor(()=>sh(`return W1.state==='closed'&&!!M._groupGrip`),{what:'native group grip'});
  const p=await sh('return box(M._groupGrip)'),q=await sh('const m=W0._monitor();return{x:m.x+m.width/2,y:m.y+m.height/2};');
  await S.input.drag(p.x+p.w/2,p.y+p.h/2,q.x,q.y,24);
  await S.waitFor(()=>sh(`return !M.busy&&['A','B','D'].every(t=>find(t).get_monitor()===0)`),{what:'whole arrangement moved'});
 });
 await check('Now remains on the primary display when invoked from a secondary',async()=>{
  await sh(`D.activate(1);const s=ext._displayChrome.forMonitor(1);ext.takeover.now.openForMonitor(1,s.launch);return 1`);await S.sleep(350);
  const r=await sh(`return{menu:box(ext.takeover.now.button.menu.box),monitor:W0._monitor(),index:ext.takeover.now.monitorIndex};`);
  assert(r.index===0&&r.menu.x>=r.monitor.x&&r.menu.x+r.menu.w<=r.monitor.x+r.monitor.width+1,JSON.stringify(r));S.screenshot('right-now');
  await sh('ext.takeover.now.button.menu.close(false);return 1');
 });
 await check('Ask opens only on the primary display and closes cleanly',async()=>{
  await sh(`D.activate(1);ext.composer.open('calc','bar');return 1`);
  try{
   // its slide in (6 px, MOTION.enter) is done, not a fixed wait that a slow start outran
   await S.waitFor(()=>sh('const a=ext.composer.actor;return a.visible&&a.translation_y===0&&a.opacity===255'),{what:'Ask shown'});
   const r=await sh('return {actor:box(ext.composer.actor),m:W0._monitor()};');
   assert(Math.abs(r.actor.x-r.m.x)<1&&Math.abs(r.actor.y-r.m.y)<1&&Math.abs(r.actor.w-r.m.width)<1,JSON.stringify(r));S.screenshot('primary-ask');
  }finally{await sh('ext.composer.close(true);return 1');}
 });
 await check('only local running apps appear; the move menu transfers a chosen app to another display',async()=>{
  await canvas(0);await sh(`await W0.flyToRegion('running-apps',0);return 1`);
  assert(await sh(`return W0.tiles.has(find('C'))&&[...W0.tiles.keys()].every(w=>w.get_monitor()===0)&&
   (!W1.isOpen||[...W1.tiles.keys()].every(w=>w.get_monitor()===1))`),'remote previews leaked');
  await S.waitFor(()=>sh(`const t=W0.tiles.get(find('C'));return t?.has_allocation()&&!W0._anim&&!W0._relayoutId&&Main.modalCount===0`),{what:'local preview ready for menu'});
  await S.sleep(120);
  const p=await sh(`return screen(W0,W0.tiles.get(find('C')).geom.preview)`);await S.input.click(p.x,p.y,3);
  await S.waitFor(()=>sh('return D._moveMenu?.isOpen'),{what:'display move menu'});
  const item=await sh(`return box(D._moveMenu._getMenuItems().find(i=>i.label?.text==='Move to display 2'))`);
  await S.input.click(item.x+item.w/2,item.y+item.h/2);
  await S.waitFor(()=>sh(`return find('C').get_monitor()===1&&W1.state==='closed'&&global.display.focus_window===find('C')`),{what:'Move to display 2'});
  assert(await sh(`return W0.isOpen&&['A','B','D'].every(t=>find(t).get_monitor()===0)`),'move disturbed the other display');
 });
 await check('disconnecting a display keeps its windows reachable and removes its controls',async()=>{
  await sh(`D.moveWindow(find('C'),1);await W1.open();W1._place='free';await W1.flyTo({...W1.cam,x:W1.cam.x+130},0);
   globalThis.__rightKey=D.keyForMonitor(1);globalThis.__rightCam={...W1.cam};
   globalThis.__dc=async(method,args)=>new Promise((resolve,reject)=>imports.gi.Gio.DBus.session.call(
    'org.gnome.Mutter.DisplayConfig','/org/gnome/Mutter/DisplayConfig','org.gnome.Mutter.DisplayConfig',method,args,null,
    imports.gi.Gio.DBusCallFlags.NONE,3000,null,(bus,r)=>{try{resolve(bus.call_finish(r).deep_unpack());}catch(e){reject(e);}}));
   const s=await __dc('GetCurrentState',null);
   globalThis.__logical=s[2].map(l=>[l[0],l[1],l[2],l[3],l[4],l[5].map(spec=>{
    const m=s[1].find(m=>m[0][0]===spec[0]);const mode=m[1].find(x=>x[6]['is-current']?.deep_unpack?.()??x[6]['is-current'])??m[1][0];
    return [spec[0],mode[0],{}];})]);
   const only=__logical.find(l=>l[4])??__logical[0];
   await __dc('ApplyMonitorsConfig',new imports.gi.GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})',[s[0],1,[[0,0,only[2],only[3],true,only[5]]],{}]));return 1`);
  await S.waitFor(()=>sh('return D.count===1&&!D._reconfiguring&&!M.busy&&find("C").get_monitor()===0'),{what:'display disconnect recovery',timeout:20000});
  assert(await sh('return ext._displayChrome.surfaces.size===0'),'removed display controls remain');S.screenshot('display-disconnected');
 });
 await check('reconnecting restores the display identity, windows and independent lens',async()=>{
  await sh(`const s=await __dc('GetCurrentState',null);await __dc('ApplyMonitorsConfig',
   new imports.gi.GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})',[s[0],1,__logical,{}]));return 1`);
  await S.waitFor(()=>sh(`return D.count===2&&!D._reconfiguring&&!M.busy&&find('C').get_monitor()===D.indexForKey(__rightKey)&&W1.state==='open'`),
   {what:'display reconnect',timeout:20000});
  const r=await sh('return {before:__rightCam,after:W1.cam,modal:Main.modalCount,controls:ext._displayChrome.surfaces.size};');
  assert(r.modal===0&&r.controls===1&&['x','y','k'].every(k=>Math.abs(r.before[k]-r.after[k])<.01),JSON.stringify(r));S.screenshot('display-reconnected');
 });
 await check('disabling removes every lens, secondary control and modal',async()=>{
  await sh(`globalThis.__lenses=[...D.lenses.values()];globalThis.__parts=[...ext._displayChrome.surfaces.values()].flatMap(s=>Object.values(s.parts));
   Main.extensionManager.disableExtension('stage-world@invoxity.com');return 1`);await S.sleep(300);
  assert(await S.shell(`return Main.modalCount===0&&!Main.layoutManager.uiGroup.get_children().some(a=>__lenses.includes(a)||__parts.includes(a));`),'display actors or grab leaked');
 });
 await check('no extension errors',async()=>{const e=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!e.length,e.slice(0,8).join('\n'));});
}finally{console.log(`\n${passed} passed, ${failed} failed`);if(!process.argv.includes('--keep'))S.stop();}
process.exitCode=failed?1:0;
