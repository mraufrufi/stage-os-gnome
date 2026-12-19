// Three private displays: only the primary owns Mantiq's Stage; every display owns its apps.
import * as S from './session.mjs';
const sh=body=>S.shell(`const D=ext.displays,primary=Main.layoutManager.primaryIndex;
 const find=t=>global.get_window_actors().map(a=>a.meta_window).find(w=>w.get_title()===t);${body}`);
let passed=0,failed=0;const assert=(v,m)=>{if(!v)throw new Error(m);};
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
const ownership=()=>sh(`return [...D.lenses].map(([i,w])=>({i,primary:w.primaryStage,cards:w.cards.size,memory:!!w._memoryActor,
 mark:w._homeMark.visible,status:w._mantiq.visible,parts:ext._displayChrome.forMonitor(i)?Object.keys(ext._displayChrome.forMonitor(i).parts):[],
 windows:[...w.tiles.keys()].map(x=>({title:x.get_title(),monitor:x.get_monitor()}))}));`);
try {
 S.start('1920x1080,1366x768,1280x1024');await S.waitFor(()=>sh('return D.count===3&&!D._reconfiguring'),{what:'three displays'});
 await sh(`const {lensPlaces}=await import(ext.dir.get_child('lib/lens.js').get_uri());globalThis.__stageReads=[0,0,0];
  for(const [i,lens] of D.lenses){lens._opts.stage=opts=>{__stageReads[i]++;return lensPlaces({cards:[{id:'primary-request',status:'needs-you',title:'A primary-only request',createdAt:Date.now()}]},opts);};
   lens._opts.mantiqView=()=>({state:'ready',count:1});D.activate(i);await lens.open();lens.relayout(0);}return 1`);
 await check('only the primary display reads and renders Stage content on a three-display system',async()=>{
  const rows=await ownership();assert(rows.length===3&&rows.filter(r=>r.primary).length===1&&rows.every(r=>r.primary?r.cards>0&&r.memory&&r.mark:r.cards===0&&!r.memory&&!r.mark&&!r.status&&r.parts.join('|')==='dock'),JSON.stringify(rows));
  assert(await sh('return __stageReads.every((n,i)=>i===primary?n>0:n===0)'),'secondary lens read Stage data');
  assert(await sh('return [...ext._displayChrome.surfaces.values()].every(s=>s.apps.apps.length===0)'),'secondary strip repeated pinned favourites');
  // 11 Dec: a second display has no trail or World chip at the top; 17 Dec: one bar at the bottom centre, the Invoxity
  // mark first (Applications), no apps part while none is open, and windows get the display's full width
  const quiet=await sh(`return [...D.lenses].filter(([i,w])=>!w.primaryStage).map(([i,w])=>{const s=ext._displayChrome.forMonitor(i),d=s.parts.dock;
   const m=Main.layoutManager.monitors[i],wa=Main.layoutManager.getWorkAreaForMonitor(i),[x,y]=d.get_transformed_position(),[dw,dh]=d.get_transformed_size();
   return{nav:w._nav.visible,chip:w._worldButton.visible,first:d.get_first_child()===s.launch,mark:s.launch.get_child().gicon?.get_file?.()?.get_basename?.(),
    tileW:s.launch.width,strip:s.scroll.visible,centre:Math.abs(x+dw/2-(m.x+m.width/2)),bottom:m.y+m.height-(y+dh),
    full:wa.x===m.x&&wa.width===m.width,clear:wa.y+wa.height<=y};});`);
  assert(quiet.length===2&&quiet.every(q=>!q.nav&&!q.chip&&q.first&&q.mark==='invoxity.svg'&&q.tileW<=48&&!q.strip&&q.centre<=2&&q.bottom>=4&&q.bottom<=8&&q.full&&q.clear),JSON.stringify(quiet));
  S.screenshot('three-display-stage-ownership');
 });
 for(const [i,title] of ['A','B','C'].entries())S.launch('gjs','-m',S.ROOT+'/test/apps/place-app.js',S.RUN+'/role-'+title+'.txt',title,'com.invoxity.Role'+title);
 await S.waitFor(()=>sh(`return ['A','B','C'].every(t=>find(t)?.get_frame_rect().width>0)`),{what:'display fixtures'});
 await sh(`D.closeAll();for(const [i,title] of ['A','B','C'].entries())D.moveWindow(find(title),i);for(const [i,l] of D.lenses){D.activate(i);await l.open();l.relayout(0);}return 1`);
 await check('running previews and Applications running lists contain only windows on their own display',async()=>{
  const r=await sh(`return [...D.lenses].map(([i,l])=>{const a=ext.apps._overviewFor(l);a.refresh();return{i,
   tiles:[...l.tiles.keys()].map(w=>w.get_monitor()),runs:a._running.flatMap(r=>r.windows.map(w=>w.get_monitor()))};});`);
  assert(r.every(x=>x.tiles.length===1&&x.tiles.every(i=>i===x.i)&&x.runs.every(i=>i===x.i)),JSON.stringify(r));
  await S.waitFor(()=>sh('return [...ext._displayChrome.surfaces.values()].every(s=>s.scroll.visible&&s.apps.get_n_children()>0)'),{what:'apps in the bar with an app open'});
  assert(await sh('return [...D.lenses.values()].every(l=>l.primaryStage||!l._compass.visible)'),'a second display shows compass chips');
  // the tile toggles: Applications, then back to this display's running apps
  const i=await sh('return [...D.lenses.keys()].find(i=>i!==primary)');
  await sh(`ext._displayChrome.forMonitor(${i}).launch.emit('clicked',1);return 1`);
  await S.waitFor(()=>sh(`return D.forMonitor(${i})._place==='apps'`),{what:'tile opens Applications'});
  await S.sleep(700);await sh(`ext._displayChrome.forMonitor(${i}).launch.emit('clicked',1);return 1`);
  await S.waitFor(()=>sh(`return D.forMonitor(${i})._place==='running-apps'`),{what:'tile again: running apps'});
  S.screenshot('three-display-local-apps');
 });
 // 12 Dec (the owner): "it should work where ever mouse is": a three-finger swipe acts on the display under the pointer,
 // not on the one clicked last
 await check('a three-finger swipe acts on the display under the pointer',async()=>{
  const r=await sh(`const C=imports.gi.Clutter;D.closeAll();D.activate(primary);
   const i=[...D.lenses.keys()].find(i=>i!==primary),m=Main.layoutManager.monitors[i];
   const dev=global.stage.context.get_backend().get_default_seat().create_virtual_device(C.InputDeviceType.POINTER_DEVICE);
   dev.notify_absolute_motion(imports.gi.GLib.get_monotonic_time(),m.x+m.width/2,m.y+m.height/2);
   await new Promise(r=>setTimeout(r,200));
   const [px,py]=global.get_pointer();ext._swipes.run('swipe-up');await new Promise(r=>setTimeout(r,900));
   const up={i,px,py,active:D._activeIndex,open:[...D.lenses].filter(([,l])=>l.isOpen).map(([k])=>k)};
   ext._swipes.run('swipe-down');await new Promise(r=>setTimeout(r,900));
   const afterDown=[...D.lenses].filter(([,l])=>l.state!=='closed').map(([k])=>k);
   for(const [k,l] of D.lenses){D.activate(k);await l.open();l.relayout(0);}
   return{...up,afterDown};`);
  assert(r.active===r.i&&r.open.length===1&&r.open[0]===r.i&&r.afterDown.length===0,JSON.stringify(r));
 });
 await check('changing the primary display transfers Stage ownership instead of duplicating it',async()=>{
  await sh(`globalThis.__displayCall=async(method,args)=>new Promise((resolve,reject)=>imports.gi.Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig',
   '/org/gnome/Mutter/DisplayConfig','org.gnome.Mutter.DisplayConfig',method,args,null,imports.gi.Gio.DBusCallFlags.NONE,3000,null,
   (bus,r)=>{try{resolve(bus.call_finish(r).deep_unpack());}catch(e){reject(e);}}));
   const s=await __displayCall('GetCurrentState',null);globalThis.__roleConfig=s[2].map((l,i)=>[l[0],l[1],l[2],l[3],i===2,l[5].map(spec=>{
    const m=s[1].find(m=>m[0][0]===spec[0]),mode=m[1].find(x=>x[6]['is-current']?.deep_unpack?.()??x[6]['is-current'])??m[1][0];return[spec[0],mode[0],{}];})]);
   await __displayCall('ApplyMonitorsConfig',new imports.gi.GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})',[s[0],1,__roleConfig,{}]));return 1`);
  await S.waitFor(()=>sh(`return D.count===3&&!D._reconfiguring&&primary===2&&[...D.lenses.values()].every(w=>w.primaryStage? w.cards.size>0:w.cards.size===0)`),{what:'new primary Stage owner'});
  const rows=await ownership();assert(rows.every(r=>r.primary?r.mark&&r.memory:!r.mark&&!r.memory&&r.parts.join()==='dock'),JSON.stringify(rows));
  S.screenshot('three-display-primary-changed');
 });
 await check('disconnecting the primary keeps one full Stage and moves its native apps to a remaining display',async()=>{
  await sh(`const s=await __displayCall('GetCurrentState',null),remaining=__roleConfig.filter(l=>!l[4]).map((l,i)=>[...l.slice(0,4),i===0,l[5]]);
   await __displayCall('ApplyMonitorsConfig',new imports.gi.GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})',[s[0],1,remaining,{}]));return 1`);
  await S.waitFor(()=>sh('return D.count===2&&!D._reconfiguring&&find("C").get_monitor()>=0'),{what:'primary disconnect'});
  await sh(`for(const l of D.lenses.values()){if(!l.isOpen)await l.open();l.relayout(0);}return 1`);
  const rows=await ownership();assert(rows.filter(r=>r.primary).length===1&&rows.every(r=>r.primary?r.cards>0&&r.mark:r.cards===0&&!r.mark),JSON.stringify(rows));
 });
 await check('disabling removes every role-specific actor and restores GNOME resize handling',async()=>{
  await sh(`Main.extensionManager.disableExtension('stage-world@invoxity.com');return 1`);
  await S.waitFor(()=>S.shell(`return Main.extensionManager.lookup('stage-world@invoxity.com').state===2`),{what:'off'});
  assert(await S.shell(`return Main.modalCount===0&&!Object.hasOwn(Main.wm,'_prepareAnimationInfo')`),'role-specific state remained');
 });
 await check('no extension errors',async()=>{const e=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!e.length,e.slice(0,8).join('\n'));});
}finally{console.log(`\n${passed} passed, ${failed} failed`);S.stop();}
process.exitCode=failed?1:0;
