// Library integration on an isolated GNOME bus. Uses native app actions and private favorites only.
import * as S from './session.mjs';
const sh=body=>S.shell(`const A=ext.apps,O=A.overview,W=world;
const rect=a=>{const [x,y]=a.get_transformed_position(),[w,h]=a.get_transformed_size();return{x,y,w,h,cx:x+w/2,cy:y+h/2};};
const all=a=>[a,...a.get_children().flatMap(all)];${body}`);
const click=async expr=>{const r=await sh(`return rect(${expr})`);await S.input.click(r.cx,r.cy);};
const assert=(v,m)=>{if(!v)throw new Error(m);};let passed=0,failed=0;
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
try {
 S.start(process.env.STAGE_APPS_SIZE||'1366x768');
 await S.waitFor(()=>S.shell('return !!ext?.apps?.catalog'),{timeout:20000,what:'Applications ready'});
 await sh('await A.open("overview");return 1');await S.waitFor(()=>sh('return W.atApps()&&W.state==="open"'),{what:'Library'});
 await S.sleep(400);
 await check('Applications chip lands at the same readable scale as the Super mark',async()=>{
  await sh('await W.flyHome(0);await W.flyToRegion("apps",0);return 1');
  assert(await sh('return W.atApps()&&Math.abs(W.cam.k-W.appsCamera().k)<.001'),'Applications chip left the Library zoomed out');
 });
 await check('Library is the only application view, even with an old saved Launcher preference',async()=>{
  await sh('ext._settings.set_string("apps-view","launcher");W.closeNow();await A.open("launcher");return 1');
  await S.waitFor(()=>sh('return W.atApps()&&W.state==="open"'),{what:'Library ignores legacy preference'});
  assert(await sh('return !A.launcher&&!all(O).some(a=>a.accessible_name==="Launcher view"||a.has_style_class_name?.("stage-apps-switch"))'),'Launcher or view switch remains');
  await sh('ext._settings.reset("apps-view");return 1');
 });
 await check('Library fills the application place and separates navigation from the app grid',async()=>{
  const r=await sh(`return {nav:rect(O._sidebar),main:rect(O._main),place:rect(O),columns:O.columns,shown:O.shown};`);
  assert(r.columns>=4&&r.main.w>r.nav.w*3&&r.main.x>r.nav.x+r.nav.w,JSON.stringify(r));
  assert(new Set(r.shown.all).size===r.shown.all.length,'pinned apps repeated in the catalog');
  assert(r.shown.categories.includes('all')&&r.shown.categories.includes('pinned')&&r.shown.categories.includes('running'),'missing navigation');
  assert(!r.shown.left.some(t=>/Learning what|Shows once|Learning is off/.test(t)),'learning placeholders remain');
  S.screenshot('library-dark');
 });
 await check('category navigation filters real catalog entries',async()=>{
  const cat=await sh('return O.model.nav.find(n=>n.id.startsWith("kind:"))?.id');assert(cat,'no categories');
  await click(`O.navButtons.get(${JSON.stringify(cat)})`);
  const s=await sh('return O.shown');assert(s.category===cat&&s.all.length>0,JSON.stringify(s));
  await click('O.navButtons.get("all")');
  await S.waitFor(()=>sh('return O.category==="all"'),{what:'All apps category'});
 });
 await check('Grid and List retain the same app set',async()=>{
  const before=await sh('return O.shown.all');
  await click('all(O).find(a=>a.accessible_name==="List view")');
  assert(await sh('return O.display==="list"'),'List was not selected');
  const after=await sh('return O.shown.all');assert(JSON.stringify(before)===JSON.stringify(after),'apps changed with presentation');
  await click('all(O).find(a=>a.accessible_name==="Grid view")');
 });
 await check('app options expose real management actions',async()=>{
  await click('all(O).find(a=>a.accessible_name?.startsWith("Options for ")&&a.mapped)');
  await S.waitFor(()=>sh('return A.menu?.menu.isOpen'),{what:'app options'});
  const labels=await sh('return A.menu.menu._getMenuItems().map(i=>i.label?.text).filter(Boolean)');
  assert(labels.includes('Open')&&labels.some(x=>x==='Pin'||x==='Unpin')&&labels.includes('Remove…'),JSON.stringify(labels));
  await S.input.key(S.KEY.Escape);
 });
 await check('typing still searches apps, settings and Ask Mantiq',async()=>{
  await sh('O.type("calc");return 1');
  await S.waitFor(()=>sh('return O.shown.results.some(r=>r.id==="org.gnome.Calculator.desktop")'),{what:'Calculator search'});
  assert(await sh('return O.shown.results.some(r=>r.kind==="ask")&&!O._body.visible'),'search providers were replaced');
  await S.input.key(S.KEY.Escape);await S.waitFor(()=>sh('return !O.searching&&O._body.visible'),{what:'search cleared'});
 });
 await check('pinning from the Library menu updates GNOME favorites without losing its source action',async()=>{
  const before=await sh('return global.settings.get_strv("favorite-apps")');
  try {
   await sh(`global.settings.set_strv('favorite-apps',${JSON.stringify(before.filter(id=>id!=='org.gnome.Calculator.desktop'))});return 1`);
   await S.waitFor(()=>sh('return !O.shown.pinned.includes("org.gnome.Calculator.desktop")'),{what:'unpinned fixture'});
   if(await sh('return O.category!=="all"'))await click('O.navButtons.get("all")');
   await S.waitFor(()=>sh('return O.category==="all"&&all(O).some(a=>a.accessible_name==="Options for Calculator")'),{what:'Calculator in All apps'});
   await sh('O.scrollToLetter("C");return 1');await S.sleep(200);
   await click('all(O).find(a=>a.accessible_name==="Options for Calculator")');
   await S.waitFor(()=>sh('return A.menu?.menu.isOpen'),{what:'Calculator menu'});await S.sleep(200);
   await click('A.menu.menu._getMenuItems().find(i=>i.label?.text==="Pin")');
   await S.waitFor(()=>sh('return A.catalog.isPinned("org.gnome.Calculator.desktop")&&O.shown.pinned.includes("org.gnome.Calculator.desktop")'),{what:'pinned in GNOME and Library'});
   assert(await sh('return O.shown.all.length===new Set(O.shown.all).size'),'pin duplicated the app');
  }finally{await sh(`A.closeMenu();global.settings.set_strv('favorite-apps',${JSON.stringify(before)});return 1`);}
 });
 await check('light theme and controls stay within the viewport',async()=>{
  await sh('ext._settings.set_string("theme","light");return 1');await S.sleep(350);
  const r=await sh('return {place:rect(O),main:rect(O._main),bg:O.entry.get_theme_node().get_background_color().red};');
  assert(r.bg>230&&r.main.x+r.main.w<=r.place.x+r.place.w+1,JSON.stringify(r));S.screenshot('library-light');
 });
 await check('no extension errors',async()=>{const e=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!e.length,e.slice(0,6).join('\n'));});
}finally{console.log(`\n${passed} passed, ${failed} failed`);S.stop();}
process.exitCode=failed?1:0;
