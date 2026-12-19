// Native navigation with recorded controls. No network, power or backlight hardware writes.
import * as S from './session.mjs';
const sh=body=>S.shell(`const E=ext,N=ext.takeover.now,P=N.button.panel,qs=Main.panel.statusArea.quickSettings;
const rect=a=>{const [x,y]=a.get_transformed_position(),[w,h]=a.get_transformed_size();return {x,y,w,h,cx:x+w/2,cy:y+h/2};};${body}`);
const assert=(v,m)=>{if(!v)throw new Error(m);};
const click=async expr=>{const r=await sh(`return rect(${expr})`);await S.input.click(r.cx,r.cy);};
let passed=0,failed=0;
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
try {
 S.start('1366x768');await S.waitFor(()=>S.shell('return !!ext?.takeover?.now?.button?.panel?.devices'),{timeout:20000,what:'Balanced ready'});
 await S.sleep(1200);await sh('E.world.closeNow();N.open();return 1');await S.sleep(500);
 await sh(`const Q=await import('resource:///org/gnome/shell/ui/quickSettings.js');
  globalThis.__device=new Q.QuickMenuToggle({title:'Recorded network',iconName:'network-wired-symbolic'});
  globalThis.__actions=0;__device.connect('clicked',()=>{__actions+=100;});
  __device.menu.setHeader('network-wired-symbolic','Recorded network');
  __device.menu.addAction('Recorded connection',()=>{__actions++;});
  globalThis.__actorParent=qs.menu._overlay;
  globalThis.__nativeOpen=__device.menu.open;
  qs.menu.addItem(__device,1);
  const B=imports.gi.GObject.registerClass({GTypeName:'StageRecordedBrightness'},class BrightnessItem extends Q.QuickSlider{});
  globalThis.__brightness=new B({iconName:'display-brightness-symbolic'});
  __brightness.slider.value=.4;globalThis.__level=.4;
  __brightness.slider.connect('notify::value',()=>{__level=__brightness.slider.value;});
  qs.menu.addItem(__brightness,2);return 1;`);
 await S.sleep(600);
 await check('the network tile navigates without toggling a connection',async()=>{
  await click('__device');await S.waitFor(()=>sh('return __device.menu.isOpen&&P.details.visible&&!P.controls.visible'),{what:'device detail'});
  assert(await sh('return __actions===0&&P.details.contains(__device.menu.actor)&&P.devices.active.back.mapped'),'primary action ran or Back missing');
  const r=await sh('return {menu:rect(__device.menu.box),column:rect(P.controlsScroll)}');
  assert(r.menu.x>=r.column.x&&r.menu.x+r.menu.w<=r.column.x+r.column.w+1,JSON.stringify(r));
  S.screenshot('balanced-device-detail');
 });
 await check('Back returns the original actor and releases its modal grab',async()=>{
  await click('P.devices.active.back');await S.waitFor(()=>sh('return !__device.menu.isOpen&&P.controls.visible'),{what:'controls restored'});
  assert(await sh('return __device.menu.actor.get_parent()===__actorParent&&N.button.menu.isOpen&&Main.modalCount===1'),'actor or modal state not restored');
 });
 await check('Escape closes details first, then Now',async()=>{
  await click('__device');await S.sleep(200);await S.input.key(S.KEY.Escape);
  await S.waitFor(()=>sh('return !P.devices.active&&N.button.menu.isOpen'),{what:'details escaped'});
  await S.input.key(S.KEY.Escape);await S.waitFor(()=>sh('return !N.button.menu.isOpen&&Main.modalCount===0'),{what:'Now escaped'});
  await sh('N.open();return 1');await S.sleep(250);
 });
 await check('detail actions still invoke the native connection handler',async()=>{
  await click('__device');await S.sleep(150);
  await click('__device.menu._getMenuItems().find(i=>i.label?.text==="Recorded connection")');
  await S.waitFor(()=>sh('return __actions===1'),{what:'native detail action'});
  await sh('__device.menu.close(false);return 1');
 });
 await check('brightness uses the native slider and follows keyboard changes',async()=>{
  const r=await sh('return rect(__brightness.slider)');await S.input.click(r.x+r.w*.6,r.cy);await S.input.key(S.KEY.Right);
  const v=await sh(`return {value:__brightness.slider.value,recorded:__level,label:__brightness.get_child().get_last_child().text,placeholder:P.devices.unavailable.visible};`);
  assert(v.value>.4&&v.value===v.recorded&&v.label===Math.round(v.value*100)+'%'&&!v.placeholder,JSON.stringify(v));
 });
 await check('a display without backlight has an honest unavailable control',async()=>{
  await sh('__brightness.hide();return 1');await S.sleep(200);
  assert(await sh('return P.devices.unavailable.visible&&!P.devices.unavailable.get_children()[1].reactive'),'unavailable brightness was hidden or interactive');
  await sh('__brightness.show();return 1');
 });
 await check('closing Now while details are open leaves no nested grab',async()=>{
  await click('__device');await S.sleep(150);await sh('N.button.menu.close(false);return 1');
  assert(await sh('return !__device.menu.isOpen&&!P.devices.active&&Main.modalCount===0'),'detail modal leaked');
  await sh('N.open();return 1');await S.sleep(200);
 });
 await check('disable while in details restores native methods, constraints and menu',async()=>{
  await click('__device');await S.sleep(150);
  await sh(`Main.extensionManager.disableExtension('stage-world@invoxity.com');return 1`);
  await S.waitFor(()=>S.shell('return Main.extensionManager.lookup("stage-world@invoxity.com").state===2'),{what:'disabled'});
  assert(await S.shell('return __device.menu.open===__nativeOpen&&__device.menu.actor.get_parent()===__actorParent&&__device.menu.actor.get_constraints().length>0&&Main.modalCount===0;'),'native menu not restored');
 });
 await check('no extension errors',async()=>{const errors=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!errors.length,errors.slice(0,6).join('\n'));});
}finally{console.log(`\n${passed} passed, ${failed} failed`);S.stop();}
process.exitCode=failed?1:0;
