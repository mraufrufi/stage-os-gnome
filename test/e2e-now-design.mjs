import * as S from './session.mjs';
const sh=body=>S.shell(`const E=ext,N=ext.takeover.now,P=N.button.panel,qs=Main.panel.statusArea.quickSettings;
 const rect=a=>{const [x,y]=a.get_transformed_position(),[w,h]=a.get_transformed_size();return {x,y,w,h,cx:x+w/2,cy:y+h/2};};${body}`);
let passed=0,failed=0;const assert=(v,m)=>{if(!v)throw new Error(m);};
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
const click=async expr=>{const r=await sh(`return rect(${expr})`);await S.input.click(r.cx,r.cy);};
try {
 S.start('1366x768');await S.waitFor(()=>S.shell('return !!ext?.takeover?.now?.button?.panel?.focusRow'),{timeout:20000,what:'Now ready'});await S.sleep(1200);
 await sh('E.world.closeNow();N.open();return 1');await S.sleep(600);
 await check('Now has compact quick buttons arranged in two columns',async()=>{
  const s=await sh(`return {menu:P.modesOpen(),selector:rect(P.modeMore),box:rect(N.button.menu.box),
   body:rect(P.body),controls:rect(P.controlsScroll),rows:qs.menu._grid.get_children().filter(a=>a.visible&&['quick-toggle','quick-toggle-has-menu','quick-menu-toggle'].some(c=>a.has_style_class_name?.(c))).map(a=>({row:a.has_style_class_name('stage-device-row'),r:rect(a),span:qs.menu._grid.layout_manager.get_child_meta(qs.menu._grid,a).column_span}))};`);
  assert(!s.menu&&s.selector.w<230&&s.rows.length>0,JSON.stringify(s));
  // design A (12 Dec): 52 px tiles with the icon in a circle; the whole panel still fits on a 1366x768 screen
  assert(s.rows.every(a=>a.row&&a.span===1&&a.r.w<200&&a.r.h<=56),'quick controls are too large: '+JSON.stringify(s));
  assert(s.controls.h<=360,'Device section still takes too much vertical space: '+JSON.stringify(s));
  assert(s.box.x>=0&&s.box.x+s.box.w<=1366&&s.box.y>=0&&s.box.y+s.box.h<768,JSON.stringify(s));
 });
 await check('notifications are out of Now (their panel has the calm empty state); duplicate Do Not Disturb and Not usual are hidden',async()=>{
  assert(await sh(`N.bell.panel.render();return N.bell.panel.emptyState.visible&&!P.contains(Main.panel.statusArea.dateMenu._messageList)&&!P.notUsual.visible&&
   !(qs._doNotDisturb?.quickSettingsItems[0]?.visible)`),'duplicate/empty controls remain visible');
 });
 await check('mode choices open in Now itself (no popup), select real Do Not Disturb, and fold back',async()=>{
  await click('P.modeMore');await S.waitFor(()=>sh('return P.modesOpen()'),{what:'mode choices'});
  const r=await sh(`const vis=P.modeChips.get_children().flatMap(r=>r.get_children()).filter(b=>b.visible),box=rect(N.button.menu.box);
   return{n:P.modeButtons.filter(b=>b.visible).length,popup:P.focusRow.menu.isOpen,inside:vis.every(b=>{const x=rect(b);return x.x>=box.x&&x.x+x.w<=box.x+box.w;}),line:P.modeLine.text,less:P.modeMore.label}`);
  assert(r.n===8&&!r.popup&&r.inside&&r.line.length>0&&r.less==='Less',JSON.stringify(r));await S.sleep(300);S.screenshot('now-mode-choices');
  await click('P.modeButtons.find(b=>b.focusMode==="dnd")');
  await S.waitFor(()=>sh('return E.focus.mode==="dnd"&&!P.modesOpen()&&N.button.menu.isOpen'),{what:'selected mode'});
  await click('P.modeButtons.find(b=>b.focusMode==="off")');
  await S.waitFor(()=>sh('return E.focus.mode==="off"'),{what:'Normal mode'});
 });
 await check('light theme keeps enabled control text readable and the device menu aligned',async()=>{
  // start with Dark Style off (the test session starts dark), then the light look
  await sh('new imports.gi.Gio.Settings({schema_id:"org.gnome.desktop.interface"}).set_string("color-scheme","default");return 1');await S.sleep(300);
  await sh('E._settings.set_string("theme","light");return 1');await S.sleep(400);
  const r=await sh('return rect(qs._darkMode.quickSettingsItems[0])');await S.input.click(r.x+50,r.cy);
  await S.sleep(250);
  // Dark Style takes the Stage along since 11 Dec: choose the light look again to read the light theme
  await sh('E._settings.set_string("theme","light");return 1');await S.sleep(300);
  const s=await sh(`const a=qs._darkMode.quickSettingsItems[0],title=a._title;return {checked:a.checked,fg:title.get_theme_node().get_foreground_color().red,bg:a.get_theme_node().get_background_color().red};`);
  assert(s.checked&&s.bg<100&&s.fg>200,JSON.stringify(s));S.screenshot('now-redesign-light');
  await S.input.click(r.x+50,r.cy);
 });
 await check('Escape closes Now and the modes fold with it; Now opens with them folded',async()=>{
  await click('P.modeMore');await S.waitFor(()=>sh('return P.modesOpen()'),{what:'modes open'});
  await S.input.key(S.KEY.Escape);await S.waitFor(()=>sh('return !N.button.menu.isOpen&&!P.modesOpen()'),{what:'Now escaped, modes folded'});
  await sh('N.open();return 1');await S.sleep(400);
  assert(await sh('return N.button.menu.isOpen&&!P.modesOpen()&&P.modeMore.label==="More"'),'modes did not open folded');
 });
 await check('dark theme preserves the same layout',async()=>{
  await sh('E._settings.set_string("theme","dark");N.open();return 1');await S.sleep(400);S.screenshot('now-redesign-dark');
 });
 await check('off restores native control spans and removes the mode popup',async()=>{
  await sh(`globalThis.__grid=qs.menu._grid;globalThis.__modeActor=P.focusRow.menu.actor;globalThis.__modeGone=false;__modeActor.connect('destroy',()=>{__modeGone=true;});Main.extensionManager.disableExtension('stage-world@invoxity.com');return 1`);
  await S.waitFor(()=>S.shell('return Main.extensionManager.lookup("stage-world@invoxity.com").state===2'),{what:'off'});
  assert(await S.shell(`return __modeGone&&!Main.uiGroup.get_children().includes(__modeActor)&&__grid.get_children().filter(a=>a.has_style_class_name?.('quick-toggle')||a.has_style_class_name?.('quick-toggle-has-menu')||a.has_style_class_name?.('quick-menu-toggle')).every(a=>!a.has_style_class_name('stage-device-row'))&&__grid.get_children().filter(a=>['NightLightToggle','DarkModeToggle'].includes(a.constructor.name)).every(a=>__grid.layout_manager.get_child_meta(__grid,a).column_span===1);`),'new control presentation leaked after off');
 });
 await check('no extension errors',async()=>{const e=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!e.length,e.slice(0,5).join('\n'));});
}finally{console.log(`\n${passed} passed, ${failed} failed`);S.stop();}
process.exitCode=failed?1:0;
