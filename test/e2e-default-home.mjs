// 12 Dec (the owner): "when applications are running the default home will be running applications": Super goes there,
// and when anything closes the world comes back there; Mantiq's answers still show at Stage home.
import * as S from './session.mjs';
const sh=body=>S.shell(`const E=ext,W=ext.world;
 const find=t=>global.get_window_actors().map(a=>a.meta_window).find(w=>w.get_title()===t);${body}`);
let passed=0,failed=0;const assert=(v,m)=>{if(!v)throw new Error(m);};
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
const settled=()=>S.waitFor(()=>sh('return W.state==="open"&&!W._anim'),{what:'the world settled'});
try {
 S.start('1366x768');await S.waitFor(()=>S.shell('return !!ext?.takeover?.now?.button?.panel?.focusRow'),{timeout:20000,what:'ready'});
 for(const t of ['A','B'])S.launch('gjs','-m',S.ROOT+'/test/apps/place-app.js',S.RUN+'/home-'+t+'.txt',t,'com.invoxity.Home'+t);
 await S.waitFor(()=>sh(`return ['A','B'].every(t=>find(t)?.get_frame_rect().width>0)`),{what:'two apps'});
 await check('with apps open, the world opens on Running apps',async()=>{
  await sh('W.closeNow();return 1');await S.sleep(300);
  await sh('W.open();return 1');await settled();
  assert(await sh('return W._place')==='running-apps',await sh('return W._place'));
 });
 await check('closing an app brings the world back to Running apps, not Stage home',async()=>{
  await sh('W.focusWindow(find("A"));return 1');
  await S.waitFor(()=>sh('return W.state==="closed"&&global.display.focus_window===find("A")'),{what:'A in front'});
  await sh('find("A").delete(global.get_current_time());return 1');
  await S.waitFor(()=>sh('return !find("A")&&W.state==="open"&&!W._anim'),{what:'world after A closed',timeout:15000});
  assert(await sh('return W._place')==='running-apps',await sh('return W._place'));
 });
 await check('Escape: Running apps, then Stage home, then the whole world, then back to Running apps',async()=>{
  const seq=[];
  for(let i=0;i<3;i++){await S.input.key(S.KEY.Escape);await S.sleep(150);await settled();seq.push(await sh('return W._place'));}
  assert(seq.join()==='home,all,running-apps',seq.join());
 });
 await check('asking Mantiq from Running apps flies to Stage home, where the answer shows',async()=>{
  await sh('E.ask("what is due today");return 1');
  await S.waitFor(()=>sh('return W._place==="home"&&!!W.answer'),{what:'answer at home'});
  await sh('W.showAnswer(null);return 1');
 });
 await check('Settings › Home while apps are open: Stage home makes the world open at home',async()=>{
  await sh('E._settings.set_string("super-opens","home");W.closeNow();return 1');await S.sleep(300);
  await sh('W.open();return 1');await settled();
  assert(await sh('return W._place')==='home',await sh('return W._place'));
  await sh('E._settings.reset("super-opens");return 1');
 });
 await check('with no app open, the default home is Stage home',async()=>{
  await sh('find("B").delete(global.get_current_time());return 1');
  await S.waitFor(()=>sh('return !find("B")'),{what:'B closed'});
  await sh('W.closeNow();return 1');await S.sleep(300);await sh('W.open();return 1');await settled();
  assert(await sh('return W._place')==='home',await sh('return W._place'));
 });
 await check('no extension errors',async()=>{const errors=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!errors.length,errors.slice(0,6).join('\n'));});
}finally{console.log(`\n${passed} passed, ${failed} failed`);S.stop();}
process.exitCode=failed?1:0;
