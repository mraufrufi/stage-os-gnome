import * as S from './session.mjs';
const assert=(v,m)=>{if(!v)throw new Error(m);};
const sh=body=>S.shell(`const E=ext,W=world,B=ext?.takeover?.bar;
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const rect=a=>{const [x,y]=a.get_transformed_position(),[w,h]=a.get_transformed_size();return {x,y,w,h,cx:x+w/2,cy:y+h/2};}; ${body}`);
let passed=0,failed=0;
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
const click=async expr=>{const p=await sh(`return rect(${expr})`);await S.input.click(p.cx,p.cy);};
try {
 S.start(process.env.STAGE_APPS_SIZE||'1366x768');
 await S.waitFor(()=>sh('return !!B?.parts'),{timeout:20000,what:'four floating bar parts'});await S.sleep(1000);
 // 12 Dec (the owner): "combine these together": Super, Ask and the status on one bar; centred (A) by default
 await check('one bar: the mark, the ask field and the status on one centred surface; app strip at the left edge',async()=>{
  const s=await sh(`return {parts:Object.fromEntries(Object.entries(B.parts).map(([k,a])=>[k,rect(a)])),one:rect(B.one),
   m:Main.layoutManager.primaryMonitor,clock:B.clock.text.split(String.fromCharCode(10)).join('|'),bar:rect(Main.layoutManager.panelBox),gnome:Main.panel.visible,
   hint:B.ask.hint.text};`);
  const p=s.parts,o=s.one;
  assert(Object.keys(p).length===4&&!s.gnome,JSON.stringify(s));
  assert(o.w===Math.min(940,s.m.width-12)&&Math.abs(o.cx-s.m.width/2)<2&&o.y+o.h===s.m.height-6,JSON.stringify(s));
  assert(p.super.x===o.x+6&&p.super.x+p.super.w<p.ask.x&&p.ask.x+p.ask.w<p.status.x&&p.status.x+p.status.w===o.x+o.w-6,JSON.stringify(s));
  for(const k of ['super','ask','status'])assert(p[k].y>o.y&&p[k].y+p[k].h<o.y+o.h,JSON.stringify(s));
  assert(p.apps.x===6&&Math.abs(p.apps.cy-s.m.height/2)<2&&p.apps.h<s.m.height-100,JSON.stringify(s));
  // the words say what it is for; the time sits over the day
  assert(s.hint.startsWith('Ask Mantiq')&&s.clock.includes('Dec')&&s.clock.includes('|'),JSON.stringify(s));
  S.screenshot('split-bar-dark');
 });
 await check('Settings › Bar and apps: edge to edge (B) spans the bottom with the field in the middle; back to centred',async()=>{
  await sh('E._settings.set_string("bar-layout","wide");return 1');await S.sleep(500);
  const s=await sh(`return {one:rect(B.one),ask:rect(B.parts.ask),status:rect(B.parts.status),m:Main.layoutManager.primaryMonitor,
   field:B.parts.ask.has_style_class_name('stage-one-field')};`);
  assert(s.one.x===6&&s.one.w===s.m.width-12&&Math.abs(s.ask.cx-s.m.width/2)<2&&s.ask.w<=620&&s.field,JSON.stringify(s));
  assert(s.ask.x+s.ask.w<s.status.x,JSON.stringify(s));
  S.screenshot('one-bar-wide');
  await sh('E._settings.reset("bar-layout");return 1');await S.sleep(500);
  const c=await sh('return {one:rect(B.one),m:Main.layoutManager.primaryMonitor,field:B.parts.ask.has_style_class_name("stage-one-field")}');
  assert(c.one.w===Math.min(940,c.m.width-12)&&!c.field,JSON.stringify(c));
 });
 await check('Super button returns home; double click opens Applications; a later single click returns home',async()=>{
  await click('B.mark');await S.waitFor(()=>sh('return W.state==="open"&&W._place==="home"'),{what:'Super button home'});
  await S.sleep(400);await click('B.mark');await S.sleep(60);await click('B.mark');
  await S.waitFor(()=>sh('return W._place==="apps"&&W.atApps()'),{what:'double-click Applications'});
  await S.sleep(450);await click('B.mark');await S.waitFor(()=>sh('return W._place==="home"&&!W._anim'),{what:'single-click Stage home'});
 });
 await check('Ask opens the real composer from the centre; other floating surfaces stay visible',async()=>{
  await click('B.composer');await S.waitFor(()=>sh('return E.composer.isOpen'),{what:'Ask composer'});
  assert(await sh('return E.composer._kind==="inline"&&E.composer._inline.visible&&B.super.opacity===255&&B.status.opacity===255&&B.dock.opacity===255'),'composer hid another surface');
  await S.input.type('12+7');await S.sleep(300);assert(await sh('return E.composer.text==="12+7"'),'composer did not receive typing');
  S.screenshot('split-bar-ask');await S.input.key(S.KEY.Escape);await S.input.key(S.KEY.Escape);
  await S.waitFor(()=>sh('return !E.composer.isOpen&&!E.composer.actor.visible&&B.pill.opacity===255'),{what:'Ask restored'});
 });
 await check('date and Now open controls above the right corner and stay on screen',async()=>{
  await click('B.now');await S.waitFor(()=>sh('return E.takeover.now.button.menu.isOpen'),{what:'Now open'});await S.sleep(500);
  const r=await sh('return {r:rect(B.now.menu.actor),m:Main.layoutManager.primaryMonitor}');
  assert(r.r.x>=0&&r.r.x+r.r.w<=r.m.width+1&&r.r.y+r.r.h<=r.m.height,JSON.stringify(r));
  S.screenshot('split-bar-now');await S.input.key(S.KEY.Escape);
 });
 await check('app strip moves to the right live; canvas reading area leaves room for it',async()=>{
  await sh('E._settings.set_string("app-dock-side","right");return 1');await S.sleep(600);
  const r=await sh('return {r:rect(B.dock),m:Main.layoutManager.primaryMonitor,vp:W.vp}');
  assert(r.r.x+r.r.w===r.m.width-6&&r.vp.x+r.vp.w<r.r.x,JSON.stringify(r));
  S.screenshot('split-bar-right');await sh('E._settings.set_string("app-dock-side","left");return 1');await S.sleep(400);
 });
 await check('many app icons scroll inside the floating strip',async()=>{
  await sh(`globalThis.__extra=new imports.gi.St.BoxLayout('orientation' in B.apps?{orientation:imports.gi.Clutter.Orientation.VERTICAL}:{vertical:true});
   // Use the runtime's orientation property for the test fixture too.
   if('orientation' in __extra)__extra.orientation=imports.gi.Clutter.Orientation.VERTICAL;
   for(let i=0;i<40;i++)__extra.add_child(new imports.gi.St.Button({label:'App '+i,height:38}));
   B.apps.add_child(__extra);return 1`);await S.sleep(600);
  const s=await sh(`const a=B.dockScroll.get_vadjustment?.()??B.dockScroll.get_vscroll_bar().get_adjustment();
   return {h:B.dock.height,screen:Main.layoutManager.primaryMonitor.height,range:a.upper-a.page_size};`);
  assert(s.h<s.screen-100&&s.h>=s.screen-200&&s.range>500,JSON.stringify(s));
  await sh('__extra.destroy();return 1');await S.sleep(300);
 });
 // 19 Dec (the user): Settings › Bar and apps › Apps: In the bar: the apps after the mark, Ask in the bar's centre
 await check('apps in the bar: after the mark, Ask in the exact centre, the status at the end; no strip and no edge kept',async()=>{
  S.launch('gnome-clocks');
  await S.waitFor(()=>sh(`return global.get_window_actors().some(a=>a.meta_window.get_title()==='Clocks')`),{timeout:20000,what:'Clocks'});
  await sh('E._settings.set_string("app-dock-side","bar");return 1');await S.sleep(800);
  const s=await sh(`const kids=B.apps.get_children().filter(c=>c.visible);
   return {mode:B.appsMode(),one:rect(B.one),sup:rect(B.parts.super),apps:rect(B.inBar),hair:rect(B.hair),ask:rect(B.parts.ask),status:rect(B.parts.status),
    n:kids.length,ys:[...new Set(kids.map(c=>Math.round(rect(c).y)))],h:kids.map(c=>Math.round(rect(c).h)),
    inBar:B.inBar.visible&&B.inBar.mapped,strip:Main.layoutManager.uiGroup.contains(B.dock)&&B.dock.mapped,vp:W.vp,m:Main.layoutManager.primaryMonitor}`);
  assert(s.mode==='bar'&&s.inBar&&!s.strip&&s.n>0,JSON.stringify(s));
  assert(s.apps.x>s.sup.x+s.sup.w&&s.hair.x>s.sup.x+s.sup.w&&s.hair.x<s.apps.x&&s.apps.x+s.apps.w<s.ask.x,`left: ${JSON.stringify(s)}`);
  assert(Math.abs(s.ask.cx-s.one.cx)<2,`Ask centred: ${JSON.stringify(s)}`);
  assert(s.status.x>s.ask.x+s.ask.w&&Math.abs(s.status.x+s.status.w-(s.one.x+s.one.w-6))<2,`status: ${JSON.stringify(s)}`);
  assert(s.ys.length===1&&s.h.every(h=>h<=40),`one row, fits the bar: ${JSON.stringify(s)}`);
  assert(s.vp.x<40,`no edge kept for a strip: ${JSON.stringify(s.vp)}`);
  S.screenshot('apps-in-bar');
 });
 await check('apps in the bar, many open: the bar grows evenly to the screen, Ask stays centred, the apps scroll',async()=>{
  await sh(`globalThis.__row=new imports.gi.St.BoxLayout({style_class:'stage-test-row'});for(let i=0;i<30;i++)__row.add_child(new imports.gi.St.Button({label:'A'+i,width:36,height:36}));
   Main.panel._centerBox.add_child(__row);return 1`);await S.sleep(800);
  const s=await sh(`const a=B.inScroll.get_hadjustment?.()??B.inScroll.hadjustment;
   return {one:rect(B.one),ask:rect(B.parts.ask),apps:rect(B.inBar),m:Main.layoutManager.primaryMonitor,range:a.upper-a.page_size,
    bar:B.inScroll.get_children().some(c=>c instanceof imports.gi.St.ScrollBar&&c.visible)}`);
  assert(s.one.w===s.m.width-12&&Math.abs(s.ask.cx-s.one.cx)<2&&s.ask.w>=240,JSON.stringify(s));
  assert(s.range>300&&!s.bar&&s.apps.x+s.apps.w<s.ask.x,`scrolls, no bar drawn: ${JSON.stringify(s)}`);
  S.screenshot('apps-in-bar-many');
  await sh('__row.destroy();return 1');await S.sleep(500);
  const back=await sh('return {one:rect(B.one),ask:rect(B.parts.ask)}');
  assert(back.one.w<s.one.w&&Math.abs(back.ask.cx-back.one.cx)<2,JSON.stringify(back));
 });
 await check('apps in the bar: the overview opening and closing brings no empty strip back',async()=>{
  await sh('Main.overview.show();return 1');await S.sleep(1200);await sh('Main.overview.hide();return 1');await S.sleep(1200);
  assert(await sh('return !(Main.layoutManager.uiGroup.contains(B.dock)&&B.dock.visible)&&B.inBar.visible'),'the strip came back');
 });
 await check('back to the left edge: the strip again, the apps upright, nothing left in the bar',async()=>{
  await sh('E._settings.set_string("app-dock-side","left");return 1');await S.sleep(800);
  const s=await sh(`const kids=B.apps.get_children().filter(c=>c.visible);
   return {mode:B.appsMode(),strip:B.dock.mapped,r:rect(B.dock),inBar:B.inBar.visible,xs:[...new Set(kids.map(c=>Math.round(rect(c).x)))],one:rect(B.one),vp:W.vp}`);
  assert(s.mode==='strip'&&s.strip&&s.r.x===6&&!s.inBar&&s.xs.length===1&&s.one.w===940&&s.vp.x>40,JSON.stringify(s));
 });
 await check('light theme covers the bar and the strip',async()=>{
  await sh('E._settings.set_string("theme","light");return 1');await S.sleep(300);S.screenshot('split-bar-light');
  const s=await sh('return [B.one,B.parts.apps].map(a=>a.get_theme_node().get_background_color().red)');
  assert(s.every(v=>v>200),JSON.stringify(s));
 });
 await check('apps in the bar, light look: drawn on the bar, no box of their own',async()=>{
  await sh('E._settings.set_string("app-dock-side","bar");return 1');await S.sleep(800);S.screenshot('apps-in-bar-light');
  assert(await sh('return B.inBar.visible&&B.inBar.get_theme_node().get_background_color().alpha===0'),'the apps part has its own box');
 });
 await check('off removes all four surfaces and releases the native panel',async()=>{
  await sh('globalThis.__parts=Object.values(B.parts); Main.extensionManager.disableExtension("stage-world@invoxity.com");return 1');
  await S.waitFor(()=>S.shell('return Main.extensionManager.lookup("stage-world@invoxity.com").state===2'),{what:'off'});
  assert(await S.shell('return Main.panel.visible&&[Main.panel._leftBox,Main.panel._centerBox,Main.panel._rightBox].every(a=>a.get_parent()===Main.panel)&&!Main.uiGroup.get_children().some(a=>a.has_style_class_name?.("stage-app-strip"))'),'floating actors survived off');
  // switched off with the apps in the bar (the check above): GNOME's own panel holds its boxes again, upright no more
  assert(await S.shell('const c=Main.panel._centerBox;return ("orientation" in c?c.orientation===imports.gi.Clutter.Orientation.HORIZONTAL:!c.vertical)'),'the centre box stayed upright');
 });
 await check('no extension errors',async()=>{const errors=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!errors.length,errors.slice(0,6).join('\n'));});
}finally{console.log(`\n${passed} passed, ${failed} failed`);S.stop();}
process.exitCode=failed?1:0;
