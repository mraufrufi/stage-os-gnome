// Stage OS Settings (11 Dec): the panel from the top row, places on and off, the backgrounds, the app strip,
// Super, and the add-ons. A private fake Stage; nothing of the owner's is read or changed.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
const sh=body=>S.shell(`const W=world,E=ext,P=W._top.settingsPanel,set=E._settings,sleep=ms=>new Promise(r=>setTimeout(r,ms)),
  rowsOf=a=>{const o=[];const w=x=>{for(const c of x.get_children?.()??[]){if(c.has_style_class_name?.('stage-settings-row'))o.push(c);else w(c);}};w(a);return o;},
  switchNamed=n=>{let f=null;const w=x=>{if(!f&&x.accessible_name===n&&x.has_style_class_name?.('stage-switch'))f=x;x.get_children?.().forEach(w);};w(P._body);return f;};${body}`);
let passed=0,failed=0;const assert=(v,m)=>{if(!v)throw new Error(m);};
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
const fake=await startFakeStage();
fake.set({cards:[{id:'ask',kind:'task',status:'needs-you'}],decisions:[],busy:false});
try {
 S.start('1920x1080');
 await S.waitFor(()=>S.shell('return !!(ext.stage?.online&&ext.takeover?.applied)'),{timeout:20000,what:'on, reading the fake Stage'});
 await sh(`  const {lensPlaces}=await import(E.dir.get_child('lib/lens.js').get_uri());const now=Date.now();
  const cards=[{id:'ask',kind:'task',status:'needs-you',title:'Approve the run',createdAt:now-3600e3,project:'Stage OS',actions:[{label:'It was me',say:'It was me'}]},
   {id:'run',kind:'task',status:'working',title:'Building',createdAt:now-600e3,project:'Stage OS'},
   {id:'old',kind:'note',status:'done',title:'Kept note',createdAt:now-9*86400e3}];
  W._opts.stage=()=>lensPlaces({cards},{now});W._opts.stageCards=()=>[];await W.open();W.relayout(0);await W.flyHome(0);return 1`);

 await check('Settings in the top row opens Stage OS Settings, eight sections; Escape closes it',async()=>{
  await sh(`W._top.settingsButton.emit('clicked',1);return 1`);
  const r=await sh(`return{open:P.visible,nav:[...P._navButtons.keys()],title:P._title.text,rows:rowsOf(P._body).length,cards:P._body.get_children().map(c=>c.get_children()[0]?.text??''),
   inside:P.x>=0&&P.y>=W._top.y&&P.x+P.width<=W.width&&P.y+P.height<=W.height}`);
  assert(r.open&&r.nav.join()==='places,look,bar,touchpad,displays,addons,privacy,mantiq'&&r.title==='Places'&&r.rows===9&&r.cards.join()==='ALWAYS THERE,FROM MANTIQ'&&r.inside,JSON.stringify(r));
  // the build line at the bottom of the left column; the source copy the tests run has no VERSION
  const v=await sh(`const l=P.get_first_child().get_children().find(c=>c.style_class==='stage-settings-version');return l?{text:l.text,shown:l.mapped}:null`);
  assert(v&&v.shown&&v.text==='Stage OS · development copy',JSON.stringify(v));
  // the maker under it: the mark and name, the support address and the website
  const m=await sh(`const c=P.get_first_child().get_children();const mk=c.find(x=>x.style_class==='stage-settings-maker'),ct=c.find(x=>x.style_class==='stage-settings-contact');
   return{mark:!!mk?.get_children()[0]?.gicon,name:mk?.get_children()[1]?.text,links:ct?.get_children().map(b=>b.label),shown:!!mk?.mapped&&!!ct?.mapped}`);
  assert(m.mark&&m.name==='©\u00a0Invoxity\u00a0Inc.'&&m.links.join()==='support@invoxity.com,invoxity.com ↗'&&m.shown,JSON.stringify(m));
  S.screenshot('settings-places');
  await sh(`P._navButtons.get('look').emit('clicked',1);return 1`);await S.sleep(200);S.screenshot('settings-look');
  await sh(`P._navButtons.get('addons').emit('clicked',1);return 1`);await S.sleep(200);S.screenshot('settings-addons');
  await sh(`W.grab_key_focus();return 1`);await S.input.key(S.KEY.Escape);await S.sleep(200);
  assert(await sh(`return !P.visible&&W.isOpen`),'Escape did not close Settings alone');
 });

 // contract 1.4 (18 Dec): every Mantiq setting is in this window; no row opens Mantiq's own page
 await check("no row opens Mantiq's settings page on the Stage",async()=>{
  const r=await sh(`P.show();return{row:P._navScroll.get_child().get_children().some(c=>c.accessible_name?.startsWith("Mantiq's")),viewer:typeof E._viewer?.openSettings}`);
  assert(!r.row&&r.viewer==='undefined',JSON.stringify(r));
 });

 await check('a place switched off leaves the world and its compass; Needs you cannot be switched off',async()=>{
  const before=await sh(`return [...W.regions.keys()]`);
  assert(before.includes('projects')&&before.includes('motion'),JSON.stringify(before));
  await sh(`P.show('places');return 1`);
  // the Projects row's switch, then Needs you's
  await sh(`switchNamed('Show Projects').emit('clicked',1);return 1`);
  await S.waitFor(()=>sh(`return set.get_strv('places-off').includes('projects')&&!W.regions.has('projects')||!W.regions.get('projects')?.visible`),{what:'Projects gone'});
  const r=await sh(`const sw=switchNamed('Show Needs you');
   return{locked:!sw.reactive,chip:[...W._compass.chips.keys()].includes('projects'),off:set.get_strv('places-off')}`);
  assert(r.locked&&!r.chip&&r.off.join()==='projects',JSON.stringify(r));
  await sh(`set.set_strv('places-off',[]);return 1`);
  await S.waitFor(()=>sh(`return W.regions.get('projects')?.visible!==false&&W.regions.has('projects')`),{what:'Projects back'});
 });

 await check('every background paints, the swatches show them, and the wallpaper is blurred',async()=>{
  for(const g of ['plain','dots','paper','dusk','contours','horizon','wallpaper','stars']){
   await sh(`set.set_string('ground','${g}');return 1`);await S.sleep(250);
   const r=await sh(`return{g:W._stars.ground,blur:!!W._stars.get_effect('stage-wallpaper-blur'),style:W._stars.style??''}`);
   assert(r.g===g,JSON.stringify(r));
   if(g==='wallpaper')assert(r.blur===!!r.style,JSON.stringify(r));else assert(!r.blur&&!r.style,JSON.stringify(r));
   if(['dots','contours','dusk'].includes(g))S.screenshot('ground-'+g);
  }
  await sh(`P.show('look');return 1`);
  const n=await sh(`let n=0;const walk=a=>{if(a.constructor.name.includes('StageStars')&&a._fixed)n++;a.get_children?.().forEach(walk);};walk(P);return n`);
  assert(n===18,'swatches: '+n);   // 8 patterns and 10 natural (17 Dec)
  await sh(`set.set_string('theme','light');return 1`);await S.sleep(300);S.screenshot('settings-look-light');
  await sh(`set.set_string('theme','dark');P.close();return 1`);
 });

 await check('drift off keeps the ground still; smooth motion off makes the lens jump',async()=>{
  await sh(`set.set_string('ground','dots');set.set_boolean('ground-drift',false);return 1`);
  const still=await sh(`return W._stars._cam()===null`);
  await sh(`set.set_boolean('smooth-motion',false);return 1`);
  const {jump}=await sh(`const m=await import(E.dir.get_child('motion.js').get_uri());return{jump:!m.enabled()}`);
  await sh(`set.reset('ground-drift');set.reset('smooth-motion');set.reset('ground');return 1`);
  const back=await sh(`const m=await import(E.dir.get_child('motion.js').get_uri());return m.enabled()&&W._stars._cam()!==null`);
  assert(still&&jump&&back,JSON.stringify({still,jump,back}));
 });

 await check('Running only with nothing open: no strip at all; zooming into Applications stops at 1:1',async()=>{
  await sh(`set.set_string('strip-shows','running');return 1`);await S.sleep(500);
  const strip=await sh(`return{apps:E.takeover.bar.apps.get_n_children(),visible:E.takeover.bar.parts.apps.visible}`);
  await sh(`set.reset('strip-shows');return 1`);await S.sleep(400);
  const back=await sh(`return E.takeover.bar.parts.apps.visible`);
  assert(strip.apps===0&&!strip.visible&&back,JSON.stringify({strip,back}));
  await sh(`if(!W.isOpen)await W.open();await W.flyToApps(0);return 1`);await S.sleep(300);
  const z=await sh(`const k0=W.cam.k;W.zoomBy(2.5);await sleep(600);const k1=W.cam.k;await W.flyHome(0);const h0=W.cam.k;W.zoomBy(2);await sleep(600);return{k0,k1,home:W.cam.k>h0*1.5}`);
  assert(Math.abs(z.k0-1)<1e-6&&Math.abs(z.k1-1)<1e-6&&z.home,JSON.stringify(z));
 });

 await check('the app strip: pinned and running with a mark on the running ones, or running only',async()=>{
  S.launch('gnome-calculator');
  await S.waitFor(()=>S.shell(`return global.get_window_actors().some(a=>/Calculator/.test(a.meta_window.get_title()??''))`),{timeout:15000,what:'an app'});
  await sh(`W.close();return 1`);await S.sleep(800);
  const a=await sh(`const b=E.takeover.bar.apps;b.sync();return b.get_children().map(x=>({id:x._app.get_id(),open:x.has_style_class_name('open'),mark:x._mark.visible}))`);
  assert(a.some(x=>!x.open&&!x.mark)&&a.some(x=>x.open&&x.mark),JSON.stringify(a));
  await sh(`set.set_string('strip-shows','running');return 1`);await S.sleep(300);
  const b=await sh(`return E.takeover.bar.apps.apps`);
  assert(b.length>=1&&b.every(x=>x.open),JSON.stringify(b));
  S.screenshot('strip-running-only');
  await sh(`set.reset('strip-shows');return 1`);
 });

 // 16 Dec (the owner): "add option to increase or decrease the icon size, both in this floating bar and Applications"
 await check('icon size: Small, Medium, Large in Bar and apps; the strip and Applications follow, the strip stays on screen',async()=>{
  const read=`const b=E.takeover.bar.apps.get_children()[0];const ov=[...E._apps._overviews.values()][0];
   let lib=0;const walk=a=>{if(!lib&&a.has_style_class_name?.('stage-library-icon'))lib=a;a.get_children?.().forEach(walk);};if(ov)walk(ov);
   const ic=lib&&lib.get_first_child();
   const p=E.takeover.bar.parts.apps,[px]=p.get_transformed_position();
   return{button:Math.round(b.width),icon:b.get_first_child().get_first_child().icon_size,lib:ic?.icon_size??-1,strip:Math.round(p.width),right:Math.round(px+p.width)}`;
  await sh(`if(!W.isOpen)await W.open();await W.flyToApps(0);return 1`);await S.sleep(500);
  const mid=await sh(read);
  await sh(`W._top.settingsButton.emit('clicked',1);P._navButtons.get('bar').emit('clicked',1);return 1`);
  await sh(`const find=(a,n)=>{if(a.label===n)return a;for(const c of a.get_children?.()??[]){const r=find(c,n);if(r)return r;}return null;};find(P._body,'Large').emit('clicked',1);return 1`);
  await S.sleep(800);
  assert(await sh(`return set.get_string('app-icon-size')`)==='large','Large not chosen');
  S.screenshot('settings-icons-large');
  await sh(`P.close();return 1`);await S.sleep(300);
  const big=await sh(read);S.screenshot('icons-large');
  await sh(`set.set_string('app-icon-size','small');return 1`);await S.sleep(800);
  const small=await sh(read);
  await sh(`set.reset('app-icon-size');return 1`);await S.sleep(500);
  assert(big.button>mid.button&&small.button<mid.button&&big.icon===32&&small.icon===20&&mid.icon===24,JSON.stringify({mid,big,small}));
  assert(big.strip>mid.strip&&small.strip<mid.strip,JSON.stringify({mid,big,small}));
  assert(mid.lib===40&&big.lib===56&&small.lib===32,JSON.stringify({mid,big,small}));
 });

 await check('Super opens Stage home first when chosen, running apps again',async()=>{
  await sh(`set.set_string('super-opens','home');return 1`);
  await sh(`E._showStageHome();return 1`);
  await S.waitFor(()=>sh(`return W.isOpen&&W._place==='home'`),{what:'home first'});
  await sh(`E._showStageHome();return 1`);
  await S.waitFor(()=>sh(`return W._place==='running-apps'`),{what:'running apps second'});
  await sh(`set.reset('super-opens');W.close();return 1`);await S.sleep(600);
 });

 await check('add-ons: media and the bell hide, magnetic tiling goes and comes back',async()=>{
  await sh(`set.set_strv('addons-off',['media','notifications','magnetic']);return 1`);await S.sleep(300);
  const r=await sh(`const now=E.takeover.now;return{bell:now.bell.container.visible,mediaOff:now.button.panel.media._off,mag:!!E._magnetic}`);
  await sh(`set.set_strv('addons-off',[]);return 1`);await S.sleep(300);
  const b=await sh(`const now=E.takeover.now;return{bell:now.bell.container.visible,mediaOff:!!now.button.panel.media._off,mag:!!E._magnetic&&E._places.magnetic===E._magnetic}`);
  assert(!r.bell&&r.mediaOff&&!r.mag&&b.bell&&!b.mediaOff&&b.mag,JSON.stringify({r,b}));
 });

 await check('three fingers: left/right change apps, up shows the Stage, down goes back; GNOME\'s swipes return when off',async()=>{
  const r=await sh(`const C=imports.gi.Clutter,TP=C.TouchpadGesturePhase,sw=E._swipes,calls=[];
   const ev=(phase,dx,dy,fingers=3)=>({type:()=>C.EventType.TOUCHPAD_SWIPE,get_touchpad_gesture_finger_count:()=>fingers,
    get_gesture_phase:()=>phase,get_gesture_motion_delta_unaccelerated:()=>[dx,dy]});
   const orig={...sw._actions};for(const k of Object.keys(orig))sw._actions[k]=()=>calls.push(k);
   const swipe=(dx,dy,f)=>{sw.onEvent(ev(TP.BEGIN,0,0,f));for(let i=0;i<5;i++)sw.onEvent(ev(TP.UPDATE,dx/5,dy/5,f));sw.onEvent(ev(TP.END,0,0,f));};
   swipe(120,4);swipe(-120,4);swipe(3,-120);swipe(3,120);swipe(10,2);swipe(120,0,4);
   const gnome=sw._gnomeGestures().map(g=>g._allowedModes);
   set.set_boolean('swipes',false);const back=sw._gnomeGestures().map(g=>g._allowedModes);
   set.reset('swipes');sw._actions=orig;
   return{calls,gnome,back,listening:!!sw._eventId}`);
  assert(r.calls.join()==='previous-app,next-app,stage,back'&&r.gnome.length>=1&&r.gnome.every(m=>m===0)&&r.back.every(m=>m>0)&&r.listening,JSON.stringify(r));
  // the choices have real size (a flow layout once gave them none)
  if(!(await sh('return W.isOpen')))await sh('await W.open();return 1');
  await sh(`P.show('touchpad');return 1`);await S.sleep(300);
  // Settings v2: each swipe is a list; opened, it shows the eight actions
  const sizes=await sh(`const out=[];const walk=a=>{if(a.has_style_class_name?.('stage-dropdown-head'))out.push([a.accessible_name,a.height]);a.get_children?.().forEach(walk);};walk(P._body);return out`);
  assert(sizes.length===4&&sizes.every(([,h])=>h>=24)&&sizes[0][0]==='Left to right: Previous app',JSON.stringify(sizes));
  const items=await sh(`P._dropOpen='swipe-right';P._paint();const out=[];const walk=a=>{if(a.has_style_class_name?.('stage-dropdown-item'))out.push(a.height);a.get_children?.().forEach(walk);};walk(P._body);P._dropOpen=null;P._paint();return out`);
  assert(items.length===8&&items.every(h=>h>=20),JSON.stringify(items));
  S.screenshot('settings-touchpad');await sh(`P.close();return 1`);
 });

 await check('a card button goes out once and says Sent (no seven taps in six seconds)',async()=>{
  if(!(await sh('return W.isOpen')))await sh('await W.open();W.relayout(0);await W.flyHome(0);return 1');
  const r=await sh(`globalThis.__said=[];const real=E._stage.say.bind(E._stage);E._stage.say=t=>{__said.push(t);return Promise.resolve({ok:true});};
   const c=W.cards.get('ask');const b=c.buttons.find(b=>b.cardAction?.say==='It was me');
   b.emit('clicked',1);b.emit('clicked',1);W.cardAction(c,b.cardAction);await sleep(200);
   const sent=b.has_style_class_name('sent'),label=b.get_child()?.text;
   W.relayout(0);await sleep(200);const b2=W.cards.get('ask').buttons.find(b=>b.cardAction?.say==='It was me');
   E._stage.say=real;
   return{said:__said.length,sent,label,redrawn:b2?.has_style_class_name('sent')??null}`);
  assert(r.said===1&&r.sent&&/Sent/.test(r.label)&&r.redrawn!==false,JSON.stringify(r));
 });

 // 12 Dec (the owner): "add a 2nd engine like a local model; select model and engine", then "search, pull and activate a model";
 // 16 Dec: "main engine and 2nd engine both have same option": both tabs choose from the same, the second may be off
 await check('Mantiq and AI: both engines have the same choices; the second as a local model: search, download a laptop size, use it',async()=>{
  const mk=(extra)=>({mode:'subscription',subscription:'claude-code',provider:'anthropic',model:'',local:{model:'qwen3:4b'},custom:{url:'',wire:'anthropic',model:'',hasKey:false},
   providers:[{id:'anthropic',name:'Anthropic',hasKey:false,listsModels:true}],subscriptions:[{id:'claude-code',name:'Claude Code',models:[{id:'',label:"Claude Code's default"}]},{id:'codex',name:'Codex',models:[{id:'',label:"Codex's default"}]}],
   selected:{runner:'claude-code',label:'Claude Code',model:'',ready:true,problem:null},...extra});
  const eng={main:{runner:'claude-code',name:'Claude Code',state:'ok',until:null,choice:mk({}),restart:false,subs:{'claude-code':{loggedIn:true},codex:{loggedIn:true}}},
   second:{on:false,engine:'off',model:'qwen3:4b',name:'Off',installed:true,choice:mk({on:false,mode:'local'})},
   runtime:{running:true,version:'0.40.22',models:[{name:'qwen3:4b',size:2.5e9}]},pulls:{}};
  fake.json['/api/engines']=()=>eng;
  fake.json['/api/engines/search']=q=>({results:[{name:'qwen3.5',description:'Qwen 3.5: open models',sizes:['0.8b','4b','27b'],tags:[],laptop:['0.8b','4b']},
   {name:'big-one',description:'Too big',sizes:['70b'],tags:[],laptop:[]}].filter(r=>r.name.includes(q.get('q')??''))});
  fake.answers['/settings/engines/main']=b=>{if(b.slot==='second'){const c=eng.second.choice;Object.assign(c,b);delete c.slot;
   eng.second={...eng.second,on:c.on,engine:c.on?(c.mode==='local'?'ollama':c.mode):'off',name:c.on?`${c.local.model} (local)`:'Off'};}return {ok:true,...eng};};
  fake.answers['/engines/pull']=b=>{eng.pulls[b.model]={status:'success',done:true,completed:1,total:1};eng.runtime.models.push({name:b.model,size:3.2e9});return {ok:true};};
  const FIND=`const find=(a,n)=>{if(a.accessible_name===n||a.label===n)return a;for(const c of a.get_children?.()??[]){const r=find(c,n);if(r)return r;}return null;};
   const texts=a=>[a.text,...(a.get_children?.()??[]).flatMap(texts)].filter(t=>typeof t==='string'&&t);`;
  await sh(`P._engTab='main';P._drafts=null;W._top.settingsButton.emit('clicked',1);P._navButtons.get('mantiq').emit('clicked',1);P._loadEngines(true);return 1`);
  await S.waitFor(()=>sh(`return !!P._eng&&P._title.text==='Mantiq and AI'`),{what:'the engines read'});
  const modes=t=>['Subscription','API key','Custom endpoint','Local model'].every(m=>t.includes(`|${m}|`));
  let t=await sh(`${FIND}return texts(P._body).join('|')`);
  assert(/Main engine\|Claude Code/.test(t)&&/Second engine\|Off/.test(t)&&modes(t)&&!t.includes('|Off|Subscription'),t);
  await sh(`${FIND}find(P._body,'Second engine: Off').emit('clicked',1);return 1`);
  t=await sh(`${FIND}return texts(P._body).join('|')`);
  assert(modes(t)&&t.includes('|Off|Subscription|')&&/The second engine is off/.test(t),t);
  // the local model for the second engine: its models, then Use
  await sh(`${FIND}find(P._body,'Local model').emit('clicked',1);return 1`);
  await S.waitFor(()=>sh(`${FIND}return /qwen3:4b\\|2\\.5 GB/.test(texts(P._body).join('|'))`),{what:'the models on this laptop'});
  await sh(`${FIND}find(P._body,'Use qwen3:4b').emit('clicked',1);return 1`);
  await S.waitFor(()=>fake.posts.some(p=>p.path==='/settings/engines/main'&&p.body?.slot==='second'&&p.body?.on===true&&p.body?.mode==='local'&&p.body?.local?.model==='qwen3:4b'),{what:'second engine on'});
  await S.waitFor(()=>sh(`${FIND}return texts(P._body).includes('IN USE')`),{what:'In use'});
  // a real search: typed into the field, Enter
  await sh(`P._entry.grab_key_focus();return 1`);await S.input.type('qwen');await S.sleep(200);await S.input.key(S.KEY.Return);
  await S.waitFor(()=>sh(`return P._found?.results?.length===1&&P._query==='qwen'`),{what:'search results'});
  await S.sleep(200);S.screenshot('settings-mantiq');
  await sh(`${FIND}find(P._body,'Download qwen3.5:4b').emit('clicked',1);return 1`);
  await S.waitFor(()=>fake.posts.some(p=>p.path==='/engines/pull'&&p.body?.model==='qwen3.5:4b'),{what:'download asked'});
  await S.waitFor(()=>sh(`${FIND}return !!find(P._body,'Use qwen3.5:4b')`),{what:'the new model listed'});
  await sh(`${FIND}find(P._body,'Use qwen3.5:4b').emit('clicked',1);return 1`);
  await S.waitFor(()=>fake.posts.some(p=>p.path==='/settings/engines/main'&&p.body?.slot==='second'&&p.body?.local?.model==='qwen3.5:4b'),{what:'model used'});
  // the main engine can be the local model too, and the second one Claude Code
  await sh(`P._engTab='main';P._paint();${FIND}find(P._body,'Local model').emit('clicked',1);return 1`);
  await S.waitFor(()=>sh(`${FIND}return !!find(P._body,'Use qwen3:4b')`),{what:'local models for the main engine'});
  await sh(`${FIND}find(P._body,'Use qwen3:4b').emit('clicked',1);return 1`);
  await S.waitFor(()=>fake.posts.some(p=>p.path==='/settings/engines/main'&&!p.body?.slot&&p.body?.mode==='local'&&p.body?.local?.model==='qwen3:4b'),{what:'main engine local'});
  await sh(`P._engTab='second';P._paint();${FIND}find(P._body,'Subscription').emit('clicked',1);return 1`);
  await S.waitFor(()=>sh(`${FIND}return !!find(P._body,'Use Claude Code')`),{what:'Claude Code for the second engine'});
  await sh(`${FIND}find(P._body,'Use Claude Code').emit('clicked',1);return 1`);
  await S.waitFor(()=>fake.posts.some(p=>p.path==='/settings/engines/main'&&p.body?.slot==='second'&&p.body?.mode==='subscription'&&p.body?.subscription==='claude-code'),{what:'second engine Claude Code'});
  await S.sleep(300);S.screenshot('settings-second-engine');
  await sh(`P.close();P._engTab='main';P._eng=null;return 1`);
 });

 // 16 Dec (the owner's design): the main engine: the plan, a provider's API key, a custom endpoint; keys never come back
 await check('Mantiq and AI, main engine: plans with their sign-in, a provider\'s key saved, a model picked, then used',async()=>{
  const providers=[['anthropic','Anthropic'],['deepseek','DeepSeek'],['openai','OpenAI']].map(([id,name])=>({id,name,hasKey:false,listsModels:true}));
  const choice={mode:'subscription',subscription:'claude-code',provider:'anthropic',model:'',custom:{url:'',wire:'anthropic',model:'',hasKey:false},providers,
   subscriptions:[{id:'claude-code',name:'Claude Code',models:[{id:'',label:"Claude Code's default"},{id:'opus',label:'Claude Opus — best for hard work'}]},{id:'codex',name:'Codex',models:[{id:'',label:"Codex's default"}]}],
   selected:{runner:'claude-code',label:'Claude Code',model:'',ready:true,problem:null}};
  const eng={main:{runner:'claude-code',name:'Claude Code',state:'limited',until:'20:00',choice,restart:false,subs:{'claude-code':{loggedIn:true,method:'claude.ai'},codex:{loggedIn:false,method:null}},codexFlow:null},
   second:{on:true,engine:'ollama',model:'qwen3:4b',name:'Qwen3 4B (local)',installed:true,choice:{...choice,on:true,mode:'local',local:{model:'qwen3:4b'}}},runtime:{running:true,models:[{name:'qwen3:4b',size:2.5e9}]},pulls:{}};
  const KEY='sk-'+'x'.repeat(30);
  fake.json['/api/engines']=()=>eng;
  fake.json['/api/engines/models']=q=>({models:q.get('provider')==='deepseek'?['deepseek-chat','deepseek-reasoner']:[]});
  fake.answers['/engines/key']=b=>{providers.find(p=>p.id===b.id).hasKey=!!b.key;return {ok:true,...eng};};
  fake.answers['/engines/codex/signin']=()=>{eng.main.codexFlow={url:'https://auth.openai.com/codex/device',code:'ABCD-12345',state:'waiting'};return {ok:true,flow:eng.main.codexFlow};};
  fake.answers['/settings/engines/main']=b=>{Object.assign(choice,b);eng.main.name=b.mode==='apikey'?providers.find(p=>p.id===b.provider).name:eng.main.name;choice.selected={...choice.selected,model:choice.model};return {ok:true,...eng};};
  const FIND=`const find=(a,n)=>{if(a.accessible_name===n||a.label===n)return a;for(const c of a.get_children?.()??[]){const r=find(c,n);if(r)return r;}return null;};
   const texts=a=>[a.text,...(a.get_children?.()??[]).flatMap(texts)].filter(t=>typeof t==='string'&&t);`;
  const T=()=>sh(`${FIND}return texts(P._body).filter((x,i,a)=>x!==a[i-1]).join('|')`);
  await sh(`P._engTab='main';P._drafts=null;W._top.settingsButton.emit('clicked',1);P._navButtons.get('mantiq').emit('clicked',1);P._loadEngines(true);return 1`);
  await S.waitFor(async()=>/Signed in with your plan/.test(await T()),{what:'the plans'});
  let t=await T();
  assert(/Claude Code is at its usage limit until 20:00\. The second engine is answering for now\./.test(t),t);
  assert(/Claude Code\|Signed in with your plan\|IN USE/.test(t)&&/Codex\|Not signed in/.test(t)&&/Claude Opus — best for hard work/.test(t),t);
  assert(/→ Using Claude Code, falling back to Qwen3 4B \(local\)\./.test(t),t);
  await sh(`P.show();return 1`);await S.sleep(300);S.screenshot('settings-engine-plan');
  // Codex's sign-in: the address and the code to type there
  await sh(`${FIND}find(P._body,'Sign in to Codex').emit('clicked',1);return 1`);
  await S.waitFor(async()=>/Codex sign-in: enter ABCD-12345/.test(await T()),{what:'the Codex code'});
  // a model of the plan
  await sh(`${FIND}find(P._body,'Claude Opus — best for hard work').emit('clicked',1);return 1`);
  await S.waitFor(()=>fake.posts.some(p=>p.path==='/settings/engines/main'&&p.body?.model==='opus'),{what:'model chosen'});
  // API key: DeepSeek, its key pasted and saved, a model from its own list, then Use
  await sh(`${FIND}find(P._body,'API key').emit('clicked',1);return 1`);
  await S.waitFor(async()=>/PROVIDER · 3 AVAILABLE/.test(await T()),{what:'the providers'});
  await sh(`${FIND}P._dropOpen='Provider';P._paint();return 1`);await S.sleep(300);
  await sh(`${FIND}find(P._body,'DeepSeek').emit('clicked',1);return 1`);
  await S.waitFor(()=>sh(`${FIND}return !!find(P._body,'DeepSeek API key')`),{what:'the key field'});
  assert(!(await sh(`${FIND}return !!find(P._body,'Use DeepSeek')`)),'Use before a key');
  await sh(`${FIND}find(P._body,'DeepSeek API key').grab_key_focus();return 1`);await S.input.type(KEY);await S.sleep(200);
  await sh(`${FIND}find(P._body,'Save the DeepSeek API key').emit('clicked',1);return 1`);
  await S.waitFor(()=>fake.posts.some(p=>p.path==='/engines/key'&&p.body?.id==='deepseek'&&p.body?.key===KEY),{what:'key saved'});
  await S.waitFor(()=>sh(`${FIND}return !!find(P._body,'deepseek-reasoner')`),{what:'its models'});
  assert(!(await T()).includes(KEY),'the key is not shown');
  await sh(`${FIND}find(P._body,'deepseek-reasoner').emit('clicked',1);return 1`);
  await S.waitFor(()=>sh(`${FIND}return !!find(P._body,'Use DeepSeek')`),{what:'Use DeepSeek'});
  await S.sleep(300);S.screenshot('settings-engine-apikey');
  await sh(`${FIND}find(P._body,'Use DeepSeek').emit('clicked',1);return 1`);
  await S.waitFor(()=>fake.posts.some(p=>p.path==='/settings/engines/main'&&p.body?.mode==='apikey'&&p.body?.provider==='deepseek'&&p.body?.model==='deepseek-reasoner'),{what:'DeepSeek used'});
  await S.waitFor(async()=>/→ Using DeepSeek \(deepseek-reasoner\)/.test(await T()),{what:'the footer follows'});
  // custom endpoint: the form
  await sh(`${FIND}find(P._body,'Custom endpoint').emit('clicked',1);return 1`);
  await S.waitFor(()=>sh(`${FIND}return !!find(P._body,'Use this endpoint')&&!!find(P._body,'Endpoint address')`),{what:'the endpoint form'});
  await sh(`P.close();return 1`);
 });

 await check('no extension errors',async()=>{const e=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!e.length,e.slice(0,8).join('\n'));});
}finally{console.log(`\n${passed} passed, ${failed} failed`);S.stop();fake.close?.();}
process.exitCode=failed?1:0;
