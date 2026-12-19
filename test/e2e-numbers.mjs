// Every window has a number (the owner, 16 Dec: "swap by touch pad only moves apps in one row ... assign numbers to app
// according to position start from top left app; user drags an app between other apps, the others move right and the
// numbers update"). Two windows of one app and one of another: the swipe reaches all three, in order; dragging the
// second app before the first moves it there, remembered, and the numbers follow. Synthetic apps only.
import * as S from './session.mjs';
const sh=body=>S.shell(`const W=world,E=ext,sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const wins=()=>global.get_window_actors().map(a=>a.meta_window).filter(w=>/^Num /.test(w.get_title()??''));
 const t=w=>w?.get_title();${body}`);
let passed=0,failed=0;const assert=(v,m)=>{if(!v)throw new Error(m);};
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
const app=(title,id)=>S.launch('gjs','-m',S.ROOT+'/test/apps/place-app.js',S.RUN+'/num-'+title.replace(/ /g,'')+'.txt',title,id);
try {
 S.start('1920x1080');
 await S.waitFor(()=>S.shell('return !!ext.takeover?.applied'),{timeout:20000,what:'Stage OS on'});
 // this session's apps all look like one app to GNOME (a snap label): tell apart by their application id
 await S.shell(`const T=imports.gi.Shell.WindowTracker.get_default();T.get_window_app=()=>null;ext._settings.reset('app-order');ext._places._appOrder=[];return 1`);
 for(const [title,id] of [['Num A one','com.invoxity.NumA'],['Num A two','com.invoxity.NumA'],['Num B','com.invoxity.NumB']]) {
  app(title,id);await S.waitFor(()=>sh(`return wins().some(w=>t(w)==='${title}'&&w.get_frame_rect().width>0)`),{timeout:20000,what:title});await S.sleep(600);
 }
 const order=()=>sh(`const {numberedStops}=await import(E.dir.get_child('lib/appplaces.js').get_uri());
  return numberedStops(E._places.groupRegions(wins())).map(s=>t(s.window))`);
 const front=()=>sh(`return t(global.display.focus_window)`);
 const focus=async title=>{await sh(`Main.activateWindow(wins().find(w=>t(w)==='${title}'));return 1`);await S.sleep(700);};
 const step=async d=>{await sh(`E.stepApp(${d});return 1`);await S.waitFor(()=>sh(`return W.state==='closed'`),{timeout:8000,what:'the slide'}).catch(()=>{});await S.sleep(900);};

 await check('numbers: app by app from the left, both windows of A, then B',async()=>{
  const o=await order();assert(JSON.stringify(o)==='["Num A one","Num A two","Num B"]',JSON.stringify(o));
 });
 await check('the swipe reaches every window: A one → A two → B, and back; the ends stay',async()=>{
  await focus('Num A one');const seen=[await front()];
  for(const d of [1,1,1,-1,-1]){await step(d);seen.push(await front());}
  assert(JSON.stringify(seen)==='["Num A one","Num A two","Num B","Num B","Num A two","Num A one"]',JSON.stringify(seen));
 });
 await check('drag B before A in Running apps: a thin mark shows where; on drop B moves left, A makes room, kept',async()=>{
  await sh(`await W.open('running-apps');return 1`);await S.sleep(1500);
  const r=await sh(`const L=W.layout,wa=wins().find(w=>t(w)==='Num A one'),wb=wins().find(w=>t(w)==='Num B');
   const {winId}=await import(E.dir.get_child('world/world.js').get_uri());
   const ra=L.regions[L.tiles[winId(wa)].region],rb=L.regions[L.tiles[winId(wb)].region],before={a:ra.x,b:rb.x};
   const pt={x:ra.x-40,y:ra.y+ra.h/2},spot=W._reorderSpot(wb,pt);
   W.dropTileAt(W.tiles.get(wb),pt);await sleep(1200);
   const L2=W.layout,a2=L2.regions[L2.tiles[winId(wa)].region],b2=L2.regions[L2.tiles[winId(wb)].region];
   return{before,spot:spot&&{before:spot.before,w:spot.w},after:{a:a2.x,b:b2.x},kept:E._settings.get_strv('app-order')}`);
  assert(r.before.a<r.before.b&&r.spot?.before==='com.invoxity.NumA'&&r.after.b<r.after.a&&r.kept.indexOf('com.invoxity.NumB')<r.kept.indexOf('com.invoxity.NumA'),JSON.stringify(r));
  S.screenshot('numbers-after-drag');
 });
 await check('the numbers follow: B is 1 now, then A one, A two',async()=>{
  const o=await order();assert(JSON.stringify(o)==='["Num B","Num A one","Num A two"]',JSON.stringify(o));
  await sh(`W.close();return 1`);await S.sleep(800);
  await focus('Num B');await step(1);assert(await front()==='Num A one','after B: '+await front());
 });
 await check('dropping a window back over its own place changes nothing',async()=>{
  await sh(`await W.open('running-apps');return 1`);await S.sleep(1200);
  const r=await sh(`const {winId}=await import(E.dir.get_child('world/world.js').get_uri());const w=wins().find(w=>t(w)==='Num A two'),L=W.layout,b=L.regions[L.tiles[winId(w)].region];
   return{spot:W._reorderSpot(w,{x:b.x+b.w/2,y:b.y+b.h/2}),order:E._settings.get_strv('app-order')}`);
  assert(r.spot===null,JSON.stringify(r));
 });
 await check('no extension errors',async()=>{const e=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!e.length,e.slice(0,8).join('\n'));});
 await S.shell(`ext._settings.reset('app-order');return 1`);
} finally {
 S.stop?.();
 console.log(`\n${passed} passed, ${failed} failed`);
 process.exit(failed?1:0);
}
