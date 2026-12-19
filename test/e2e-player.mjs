// Now playing (11 Dec, the owner: "play video on stage like YouTube, do the same way"): a video opens in the player, a
// 16:9 window of its own, the place "Now playing" in the world; the lens flies into it; it keeps playing while other
// things open in the viewer and while the owner works in other apps; a new video replaces it.
// Safety: a private fake Stage serves a stand-in page (no YouTube, nothing leaves the laptop).
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
const sh=body=>S.shell(`const W=world,E=ext,V=E.viewer,sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const players=()=>global.get_window_actors().map(a=>a.meta_window).filter(w=>w.get_wm_class()==='stage-os-player');${body}`);
let passed=0,failed=0;const assert=(v,m)=>{if(!v)throw new Error(m);};
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
const fake=await startFakeStage();
fake.set({cards:[{id:'vids',kind:'video',title:'Videos',media:[{video:'a1',caption:'A talk'},{video:'b2',caption:'Another'}]},
  {id:'doc1',kind:'doc',title:'A document'}],decisions:[],busy:false});
fake.files['/']=Buffer.from('<!doctype html><title>A talk</title><body style="background:#000;color:#EDEDF0;margin:0">'+
  '<div style="aspect-ratio:16/9;background:#111">the video</div><div style="height:88px">controls</div></body>');
try {
 S.start('1920x1080');
 await S.waitFor(()=>S.shell('return !!(ext.stage?.online&&ext.takeover?.applied)'),{timeout:20000,what:'on, reading the fake Stage'});
 S.launch('gnome-calculator');
 await S.waitFor(()=>S.shell(`const w=global.get_window_actors().map(a=>a.meta_window).find(w=>w.get_window_type()===0&&!w.get_wm_class()?.startsWith('stage-os'));
  if(w)Main.activateWindow(w);return !!w&&global.display.focus_window===w`),{timeout:20000,what:'an app in front'});
 await S.sleep(800);

 await check('a video opens the player: 16:9, "Now playing", the lens flies into it',async()=>{
  await sh(`globalThis.__flights=0;globalThis.__fids=[...E._world.lenses.values()].map(l=>[l,l.connect('camera-changed',()=>__flights++)]);
   globalThis.__from=global.display.focus_window;V.open('vids:0');return 1`);
  await S.waitFor(()=>sh(`return players().length===1&&global.display.focus_window===players()[0]&&E._world.state==='closed'`),{timeout:20000,what:'the player in front'}).catch(async e=>{
   throw new Error(e.message+' '+JSON.stringify(await sh(`return{players:players().length,focus:global.display.focus_window?.get_wm_class(),state:E._world.state,lens:[...E._world.lenses.values()].map(l=>l.state),place:E._world.activeLens?._place}`)));});
  await S.sleep(400);
  const r=await sh(`const w=players()[0],f=w.get_frame_rect(),{applicationOf}=await import(E.dir.get_child('windows/application-places.js').get_uri());
   for(const [l,id] of __fids)l.disconnect(id);return{w:f.width,h:f.height,title:w.get_title(),place:applicationOf(w).name,flights:__flights,viewer:V.open_,playing:V.playing,
    url:V.opened.at(-1)}`);
  const ratio=(r.h-130)/r.w;
  assert(Math.abs(ratio-9/16)<0.03&&r.w>=900&&r.place==='Now playing'&&/Now playing/.test(r.title)&&r.flights>3&&r.playing&&!r.viewer&&/#view=vids:0$/.test(r.url),JSON.stringify(r));
  S.screenshot('player-front');
 });

 await check('in the world it is the place "Now playing", beside the apps',async()=>{
  await sh(`await W.open();W.relayout(0);return 1`);await S.sleep(500);
  const r=await sh(`const g=W.groups.find(g=>g.windows?.some(w=>w.get_wm_class()==='stage-os-player'));return{title:g?.title,region:W.regions.get(g?.id)?._label.text}`);
  assert(r.title==='Now playing'&&r.region==='NOW PLAYING',JSON.stringify(r));
  S.screenshot('player-in-the-world');
  await sh(`W.closeNow();return 1`);await S.sleep(300);
 });

 await check('the viewer opening a document leaves the video playing; another app in front, the player stays',async()=>{
  await sh(`V.launch=(u,o={})=>{V.__launched=(V.__launched||[]).concat([[u,!!o.player]]);};V.open('doc1');return 1`);
  const r=await sh(`return{players:players().length,playing:V.playing,launched:V.__launched}`);
  assert(r.players===1&&r.playing&&r.launched.length===1&&!r.launched[0][1],JSON.stringify(r));
  await sh(`E.stepApp(-1);return 1`);await S.sleep(1200);
  const s=await sh(`return{front:global.display.focus_window?.get_wm_class(),players:players().length,min:players()[0].minimized}`);
  assert(s.front!=='stage-os-player'&&s.players===1,JSON.stringify(s));
 });

 await check('a new video replaces the player; Now playing is one window',async()=>{
  await sh(`delete V.launch;V.launch=(u,o={})=>V._spawn(u,!!o.player);V.open('vids:1');return 1`);
  await S.waitFor(()=>sh(`return players().length===1&&global.display.focus_window?.get_wm_class()==='stage-os-player'&&/#view=vids:1$/.test(V.opened.at(-1))`),{timeout:20000,what:'the new video in front'}).catch(async e=>{
   throw new Error(e.message+' '+JSON.stringify(await sh(`return{players:players().map(w=>w.get_title()),focus:global.display.focus_window?.get_wm_class(),url:V.opened.at(-1),playing:V.playing,state:E._world.state}`)));});
  await S.sleep(800);
  assert(await sh(`return players().length===1`),'two players');
 });

 await check('closing the player (its page closes it) ends Now playing',async()=>{
  await sh(`V.closePlayer();return 1`);
  await S.waitFor(()=>sh(`return players().length===0&&!V.playing`),{timeout:10000,what:'player gone'});
 });

 await check('Mantiq starting a video Stage OS asked for opens the player; another screen\'s does not',async()=>{
  await sh(`V.closePlayer();return 1`);await S.sleep(800);
  // another screen asked: the Stage plays it on its page only
  await sh(`E._stage.lastAskAt=Date.now()-3600e3;return 1`);
  fake.event('cards',[{id:'vids',kind:'video',title:'Videos',media:[{video:'a1',caption:'A talk'},{video:'b2',caption:'Another'}],autoplay:{index:1,at:Date.now()}}]);
  await S.sleep(2500);
  const quiet=await sh(`return players().length`);
  // Stage OS asked ("play ary live"): Mantiq's autoplay opens the player here
  await sh(`E._stage.lastAskAt=Date.now();return 1`);
  fake.event('cards',[{id:'vids',kind:'video',title:'Videos',media:[{video:'a1',caption:'A talk'},{video:'b2',caption:'Another'}],autoplay:{index:0,at:Date.now()+5}}]);
  await S.waitFor(()=>sh(`return players().length===1&&V.playerTarget==='vids:0'`),{timeout:20000,what:'the player for the autoplay'});
  // the answer that follows points at the same video: no second start
  const before=await sh(`return V.opened.length`);
  fake.event('answer',{asked:'play a talk',say:'Playing it.',details:[],client:'stage-os',go:'vids',at:Date.now()});
  await S.sleep(1500);
  const after=await sh(`return V.opened.length`);
  assert(quiet===0&&after===before,JSON.stringify({quiet,before,after}));
  await sh(`V.closePlayer();return 1`);
 });

 await check('no extension errors',async()=>{const e=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!e.length,e.slice(0,8).join('\n'));});
}finally{console.log(`\n${passed} passed, ${failed} failed`);S.stop();fake.close?.();}
process.exitCode=failed?1:0;
