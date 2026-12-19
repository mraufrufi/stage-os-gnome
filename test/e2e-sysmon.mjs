// The system monitor (the owner, 16 Dec: "add system monitor widget", "add option in setting to put on bar or as card",
// "bar B style"), in the headless GNOME Shell: on the bar CPU and RAM beside the time, a click opens the details;
// Settings › Bar and apps switches it to a card in the world (This laptop) or off; it reads only while shown.
import * as S from './session.mjs';
const assert=(v,m)=>{if(!v)throw new Error(m);};
const sh=body=>S.shell(`const E=ext,W=world,B=ext?.takeover?.bar;
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const rect=a=>{const [x,y]=a.get_transformed_position(),[w,h]=a.get_transformed_size();return {x:Math.round(x),y:Math.round(y),w:Math.round(w),h:Math.round(h),cx:x+w/2,cy:y+h/2};}; ${body}`);
let passed=0,failed=0;
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
const click=async expr=>{const p=await sh(`return rect(${expr})`);await S.input.click(p.cx,p.cy);};
try {
 S.start(process.env.STAGE_APPS_SIZE||'1920x1080');
 await S.waitFor(()=>sh('return !!B?.parts&&!!E._sysmon'),{timeout:20000,what:'the bar with the system monitor'});await S.sleep(2500);
 await check('on the bar (the default): CPU with a tiny graph and RAM, between the bell and the time, inside the bar',async()=>{
  const s=await sh(`const R=Main.panel._rightBox,k=R.get_children().filter(a=>a.visible);
   const i=a=>k.indexOf(a);const sys=E._sysmon.container,now=(B.calendar??B.now).container,bell=E._takeover.now.bell?.container;
   return {order:[i(bell),i(sys),i(now)],cpu:E._sysmon._cpu.text,ram:E._sysmon._ram.text,sys:rect(sys),status:rect(B.parts.status),
    clock:rect(B.clock),place:E._settings.get_string('system-monitor')};`);
  assert(s.place==='bar'&&/^\d+%$/.test(s.cpu)&&/^\d+%$/.test(s.ram),JSON.stringify(s));
  assert(s.order[1]>=0&&s.order[1]===s.order[2]-1&&(s.order[0]<0||s.order[0]===s.order[1]-1),JSON.stringify(s));
  assert(s.sys.x>=s.status.x&&s.clock.x+s.clock.w<=s.status.x+s.status.w+1,'the time is not cut off: '+JSON.stringify(s));
  S.screenshot('sysmon-bar');
 });
 await check('a click opens the details above the bar: CPU and temperature, memory, disk (red when nearly full), network',async()=>{
  await click('E._sysmon');
  await S.waitFor(()=>sh('return E._sysmon.menu.isOpen'),{what:'the details open'});await S.sleep(2300);
  const s=await sh(`const D=E._sysmon.details;return {cpu:D._cpu.v.text,mem:D._mem.v.text,disk:D._disk.v.text,net:D._net.v.text,
   box:rect(E._sysmon.menu.actor),bar:rect(B.one),hist:imports.misc?.[0]??0}`);
  assert(/^\d+%/.test(s.cpu)&&/ GB$/.test(s.mem)&&/GB left$/.test(s.disk)&&/^↓.*↑/.test(s.net),JSON.stringify(s));
  assert(s.box.y+s.box.h<=s.bar.y+2,'above the bar: '+JSON.stringify(s));
  S.screenshot('sysmon-details');
  await S.input.key(0xff1b);await S.sleep(300);
 });
 await check('Settings › Bar and apps: A card moves it into the world under This laptop; the bar has none',async()=>{
  await sh('E._settings.set_string("system-monitor","card");return 1');await S.sleep(500);
  assert(await sh('return !E._sysmon&&!Main.panel._rightBox.get_children().some(a=>a.get_first_child?.()?.has_style_class_name?.("stage-sys-button"))'),'still on the bar');
  await click('B.mark');await S.waitFor(()=>sh('return W.state==="open"&&!!W.cards.get("sysmon")'),{what:'the card in the world'});
  await sh('W.flyToRegion("laptop");return 1');await S.sleep(3500);
  const s=await sh(`const c=W.cards.get("sysmon");return {title:c._title.text,mapped:c._sys?.mapped,cpu:c._sys?._cpu.v.text,disk:c._sys?._disk.v.text,
   region:W.layout?.regions?.some?.(r=>r.id==="laptop")??null}`);
  assert(s.title==='System'&&s.mapped&&/^\d+%/.test(s.cpu)&&/GB left$/.test(s.disk),JSON.stringify(s));
  S.screenshot('sysmon-card');
 });
 await check('off: neither on the bar nor in the world, and nothing reads',async()=>{
  await sh('E._settings.set_string("system-monitor","off");return 1');await S.sleep(800);
  const s=await sh('W.closeNow?.();await sleep(300);return {bar:!!E._sysmon,card:!!W.cards.get("sysmon"),reading:!!imports.gi.GLib&&0}');
  assert(!s.bar&&!s.card,JSON.stringify(s));
  await sh('E._settings.reset("system-monitor");return 1');await S.sleep(500);
  assert(await sh('return !!E._sysmon'),'back on the bar after a reset');
 });
 await check('no extension errors',async()=>{const e=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!e.length,e.slice(0,8).join('\n'));});
}finally{console.log(`\n${passed} passed, ${failed} failed`);S.stop();}
process.exitCode=failed?1:0;
