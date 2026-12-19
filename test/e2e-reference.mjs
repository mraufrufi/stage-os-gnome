// Native reference preview: synthetic content, no live Stage requests or actions.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
const sh=body=>S.shell(`const W=world,D=ext.displays,sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const rect=a=>{const[x,y]=a.get_transformed_position(),[w,h]=a.get_transformed_size();return{x,y,w,h};};${body}`);
let passed=0,failed=0;const assert=(v,m)=>{if(!v)throw new Error(m);};
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
const size=process.env.STAGE_REFERENCE_SIZE||'1920x1080';
// The top row reads a private fake Stage: the three numbers, NEXT, Mantiq's chip and panel, History.
const fake=await startFakeStage();const T0=Date.now();
fake.set({cards:[{id:'review',kind:'task',status:'needs-you'},{id:'decision',kind:'task',status:'needs-you'},{id:'build',kind:'task',status:'working'},
  {id:'e0',kind:'task',status:'needs-you'},{id:'e1',kind:'task',status:'needs-you'},{id:'e2',kind:'task',status:'needs-you'}],decisions:[],busy:false,doneToday:9,
  nowBar:{running:[],next:[{text:'Put the link and screenshots on the Stage',at:'23:32'},{text:'Give the owner the link and screenshots',at:'23:34'},{text:'Show the owner the stage-view research',at:'23:52'}]}});
fake.json['/api/mind']={chip:{score:'50/60',promises:5},promises:[{what:'Send the release notes',who:'Mantiq',state:'open',when:'18:00'},{what:'Pick the release date',who:'the owner',state:'open',when:'Fri 10:00'}],
  doing:[{label:'Behaviour on your real requests',value:'50 / 60',share:50/60,note:'measured 09:12'}],learned:[{text:'Prefers short answers',evidence:'12 corrections'}],hours:[]};
// History's days are today and yesterday, whatever the date the suite runs on
const dayOf=ms=>{const d=new Date(ms);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const TODAY=dayOf(T0),YESTERDAY=dayOf(T0-864e5);
fake.json['/history']=q=>({day:q.get('day')||TODAY,days:[TODAY,YESTERDAY],items:[{role:'user',text:'How is the release going?',at:T0-120e3},{role:'mantiq',text:'Six of eight steps are done.',at:T0-60e3}]});
try {
 S.start(size);
 await S.waitFor(()=>S.shell('return !!(ext.stage?.online&&ext.takeover?.applied)'),{timeout:20000,what:'the fake Stage read'});
 await S.shell('globalThis.__views=[];ext.viewer.launch=u=>__views.push(u);return 1');
 await sh(`const {lensPlaces}=await import(ext.dir.get_child('lib/lens.js').get_uri());const now=Date.now();
 const cards=[
  {id:'review',kind:'task',status:'needs-you',title:'Review the release',source:'Mantiq',createdAt:now-7200000,needsSince:now-7200000,lines:['The desktop update is ready. Review it when you are ready.'],actions:[{label:'Review',say:'review the release'}]},
  {id:'decision',kind:'task',status:'needs-you',title:'Choose the next step',source:'Mantiq',createdAt:now-3600000,lines:['Two options are ready for your decision.']},
  {id:'build',kind:'task',status:'working',title:'Preparing the release',source:'Mantiq',createdAt:now-1800000,lines:['Checking the desktop integration.'],steps:Array.from({length:8},(_,i)=>({label:'Step '+(i+1),state:i<6?'done':i===6?'now':'next'}))},
  ...Array.from({length:3},(_,i)=>({id:'earlier'+i,kind:'task',status:'needs-you',title:['Earlier request','Design follow-up','An open question'][i],createdAt:now-(i+2)*86400e3}))];
 W._opts.stage=()=>lensPlaces({cards},{now});W._opts.stageCards=()=>[];W._opts.mantiqView=()=>({state:'ready',count:5});
 await W.open();W.relayout(0);await W.flyHome(0);return 1`);
 await check('the original central mark and prompt retain their size, with cards beside them',async()=>{
  const r=await sh(`const h=W._homeMark,mark=h.get_first_child(),p=W._homePrompt;
   const run=p.clutter_text.get_layout().get_iter().get_run_readonly();
   return{mark:mark.width,font:p.get_theme_node().get_font().get_size()/1024,family:run?.item.analysis.font.describe().get_family(),
    left:W.cards.get('review').geom,right:W.cards.get('build').geom,k:W.cam.k,prompt:rect(p),label:W._crumbLabel.text};`);
  assert(r.mark===240&&r.font===58&&/IBM Plex Sans/.test(r.family)&&r.left.x+r.left.w<=-660&&r.right.x===660&&r.label==='Home',JSON.stringify(r));
  // The original 2440-unit composition fits to the display: about 27/265 px at 1366.
  assert(r.font*r.k>=26&&r.left.w*r.k>=260,JSON.stringify(r));
 });
 await check('cards have a status badge beside the title and a footer inside their frame',async()=>{
  const r=await sh(`return ['review','decision','build'].map(id=>{const c=W.cards.get(id);return{id,card:rect(c),title:rect(c._title),badge:rect(c._status),footer:rect(c._footer),source:c._eye.text,status:c._status.text};});`);
  assert(r.every(c=>c.badge.x>=c.title.x+c.title.w-1&&c.footer.y+c.footer.h<=c.card.y+c.card.h+1&&c.source.startsWith('Mantiq')),JSON.stringify(r));
  assert(r.find(c=>c.id==='review').status==='needs you'&&r.find(c=>c.id==='build').status==='working',JSON.stringify(r));
 });
 await check('all eight steps contribute to the progress rail and fraction',async()=>{
  const r=await sh(`const c=W.cards.get('build');return{dots:c._steps.get_first_child().get_children().filter(a=>a.has_style_class_name('stage-step-dot')).length,summary:c._steps.get_last_child().text};`);
  assert(r.dots===8&&r.summary.startsWith('6 / 8 steps'),JSON.stringify(r));
 });
 await check('the original composition renders in light and dark without changing the desktop controls',async()=>{
  for(const theme of ['light','dark']) {
   await sh(`ext._settings.set_string('theme','${theme}');W.relayout(0);await W.flyHome(0);return 1`);await S.sleep(250);
   const r=await sh('return{parts:Object.keys(ext.takeover.bar.parts),orbits:[...W.cardDots.values()].filter(d=>d.data.orbit).length};');
   assert(r.parts.length===4&&r.orbits===3,JSON.stringify(r));S.screenshot('reference-'+size+'-'+theme);
  }
 });
 await check('the top row is the Stage\'s: three numbers, the buttons, NEXT in the middle, World and Mantiq on the right',async()=>{
  // the fake Stage runs in this process: the shell starts a read, Node waits outside the call so it can answer
  await sh(`ext._settings.set_string('theme','light');W.relayout(0);await W.flyHome(0);W.stageChanged();W._top.loadMind();return 1`);await S.sleep(600);
  const r=await sh(`const T=W._top;return{counts:[...T.counts.get_children()].map(b=>b._num.text+' '+b.get_child().get_last_child().text),amber:T._count.needs.has_style_class_name('amber'),
   buttons:T.tbar.get_children().filter(a=>a.get_child).map(b=>b.get_child().text),on:T.conn.has_style_class_name('on'),
   right:rect(T.right),chips:rect(T.chips),chipText:T.chips.get_children().map(b=>b.get_child?.()?.text??b.label),now:rect(T.now),nowLabel:T.now.get_first_child().text,
   next:T.now.get_children().filter(a=>a.has_style_class_name?.('stage-top-now-next')).length,nav:rect(W._nav),width:W.width,line:W._mantiq.visible,
   compass:[...W._compass.chips.values()].filter(c=>c.visible).map(c=>({t:c.get_child().text,...rect(c)}))};`);
  assert(r.counts.join('|')==='5 needs you|1 in motion|9 done today'&&r.amber&&r.on,JSON.stringify(r));
  assert(r.buttons.join('|')==='New conversation|History|Settings'&&r.chipText.join('|')==='World|50/60 · 5 promises',JSON.stringify(r));
  // row one hangs from the top edge (11 Dec), flush right; row two at 62 px: NEXT centred, the chips flush right; no long status line
  assert(r.right.y===6&&Math.abs(r.right.x+r.right.w-(r.width-6))<=1&&r.chips.y===62&&Math.abs(r.chips.x+r.chips.w-(r.width-6))<=1,JSON.stringify(r));
  assert(r.nowLabel==='NEXT'&&r.next===3&&r.now.y===62&&Math.abs(r.now.x+r.now.w/2-r.width/2)<=1&&!r.line,JSON.stringify(r));
  // compass chips sit in the band under the rows, by their direction, clear of the rows and the breadcrumb
  assert(r.compass.every(c=>c.y>=100&&(c.y>=r.width||c.y>r.chips.y+r.chips.h)),JSON.stringify(r.compass));
  S.screenshot('reference-'+size+'-top-light');
 });
 await check('New conversation needs a second tap; History and Mantiq open native panels; Settings opens Stage OS Settings with Mantiq\'s inside',async()=>{
  const f=await sh(`const T=W._top;T.fresh.emit('clicked',1);const first=T.fresh.get_child().text;T.fresh.emit('clicked',1);
   T.historyButton.emit('clicked',1);return{first,after:T.fresh.get_child().text};`);
  await S.sleep(700);
  const r={...f,h:await sh(`const T=W._top;return{shown:T.historyPanel.visible,items:T.history?.items.map(i=>i.who.split(' · ')[0]+': '+i.text),days:T.history?.days.map(d=>d.label)};`)};
  assert(r.first==='Click again to start fresh'&&r.after==='New conversation',JSON.stringify(r));
  assert(fake.posts.filter(p=>p.path==='/fresh'&&p.ok).length===1,JSON.stringify(fake.posts.map(p=>p.path)));
  assert(r.h.shown&&r.h.items.join('|')==='You: How is the release going?|Mantiq: Six of eight steps are done.'&&r.h.days.join('|')==='Today|Yesterday',JSON.stringify(r));
  S.screenshot('reference-'+size+'-history-light');
  await sh(`W._top.mindButton.emit('clicked',1);return 1`);await S.sleep(500);
  const m=await sh(`const T=W._top;const v={mind:T.mindPanel.visible,history:T.historyPanel.visible,
   texts:T.mindPanel._body.get_children().map(a=>a.text??a.get_children?.().map(c=>c.text??'').join(' ')).filter(Boolean).slice(0,4)};return v;`);
  assert(m.mind&&!m.history&&m.texts[0]==='PROMISES',JSON.stringify(m));
  S.screenshot('reference-'+size+'-mind-light');
  const e=await sh(`const T=W._top,Clutter=imports.gi.Clutter;W._onKey({get_key_symbol:()=>Clutter.KEY_Escape,get_state:()=>0});const closed=!T.panelOpen;
   T.settingsButton.emit('clicked',1);const panel=T.settingsPanel.visible;
   // contract 1.4: no row opens Mantiq's own settings page
   const row=T.settingsPanel._navScroll.get_child().get_children().some(c=>c.accessible_name?.startsWith("Mantiq's"));
   return{closed,panel,row,views:globalThis.__views,place:W._place};`);
  assert(e.closed&&e.panel&&!e.row&&e.place==='home'&&!e.views.some(v=>/#settings/.test(v)),JSON.stringify(e));
 });
 await check('no extension JavaScript errors',async()=>{const e=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!e.length,e.slice(0,6).join('\n'));});
}finally{console.log(`\n${passed} passed, ${failed} failed`);S.stop();await fake.close();}
process.exitCode=failed?1:0;
