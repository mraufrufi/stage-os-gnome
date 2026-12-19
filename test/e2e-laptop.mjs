// The laptop's observed failures, reproduced on two private outputs. Never captures or controls the host desktop.
import * as S from './session.mjs';
const sh=body=>S.shell(`const D=ext.displays,W0=D?.forMonitor(0),W1=D?.forMonitor(1),B=ext.takeover?.bar;
 const box=a=>{const [x,y]=a.get_transformed_position(),[w,h]=a.get_transformed_size();return{x,y,w,h};};
 const find=()=>global.get_window_actors().map(a=>a.meta_window).find(w=>w.get_title()==='Laptop placement');${body}`);
const assert=(v,m)=>{if(!v)throw new Error(m);};let passed=0,failed=0;
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
try {
 S.start('1920x1080,1920x1080');
 await S.waitFor(()=>sh('return D.count===2&&!D._reconfiguring'),{what:'laptop display layout'});
 await check('unrelated panel indicators cannot crowd the primary date and Now control',async()=>{
  const w0=await sh('return box(B.status).w');   // the status as it is (the system monitor, 16 Dec, makes it wider)
  await sh(`globalThis.__legacy=[];for(let i=0;i<14;i++){
   const a=new imports.gi.St.Button({label:'Indicator '+i,visible:true});
   const parent=i%2?Main.panel._leftBox:Main.panel._rightBox;parent.add_child(a);__legacy.push([a,parent]);}return 1`);
  await S.waitFor(()=>sh('return __legacy.every(([a])=>!a.visible)'),{what:'legacy panel indicators hidden'});
  const r=await sh('return{status:box(B.status),clock:box(B.clock)};');
  assert(r.status.w<=w0+2&&r.status.w<=500&&r.clock.x>=r.status.x&&r.clock.x+r.clock.w<=r.status.x+r.status.w,JSON.stringify(r));
 });
 await check('Home keeps the original central mark, side cards and readable typography in both themes',async()=>{
  await sh(`const {lensPlaces}=await import(ext.dir.get_child('lib/lens.js').get_uri());
   const data={cards:[...Array.from({length:5},(_,i)=>({id:'work'+i,kind:'task',status:'working',title:'Work item '+(i+1),lines:['A concise progress update','The next step is ready'],createdAt:Date.now()})),
    {id:'old-ask',kind:'task',status:'needs-you',title:'Earlier request',createdAt:Date.now()-3*86400e3}]};
   W0._opts.stage=()=>lensPlaces(data);W0._opts.stageCards=()=>[];D.activate(0);await W0.open();await W0.flyHome(0);return 1`);
  for(const theme of ['dark','light']) {
   await sh(`ext._settings.set_string('theme','${theme}');W0.relayout(0);await W0.flyHome(0);return 1`);await S.sleep(250);
   const r=await sh(`const a=W0._homePrompt,n=a.get_theme_node(),c=n.get_foreground_color(),m=W0.layout.regions.motion;
    return{font:n.get_font().get_size()/1024,color:c.red,first:W0.layout.tiles['card:work0'],mark:W0.layout.mark,orbit:W0.layout.regions.orbit,motion:m};`);
   assert(r.font>=58&&(theme==='dark'?r.color>=180:r.color<80)&&r.first.x===660&&r.mark.x===0,JSON.stringify(r));
   assert(!r.orbit||r.orbit.x+r.orbit.w<r.motion.x,JSON.stringify(r));S.screenshot('laptop-home-'+theme);
  }
 });
 S.launch('gjs','-m',S.ROOT+'/test/apps/place-app.js',S.RUN+'/laptop-input.txt','Laptop placement','com.invoxity.LaptopPlacement');
 await S.waitFor(()=>sh('return find()?.get_frame_rect().width>0'),{what:'native placement fixture'});
 await check('moving maximized and fullscreen windows avoids native snapshot animations',async()=>{
  const r=await sh(`const {placeWindow}=await import(ext.dir.get_child('windows/views.js').get_uri());
   const w=find(),old=Main.wm._prepareAnimationInfo;let phase='initial maximize';const captures=[];
   Main.wm._prepareAnimationInfo=function(...args){captures.push({phase,title:args[1]?.meta_window?.get_title(),change:args[3]});return old.apply(this,args);};
   try {
    placeWindow(w,{monitor:1,maximized:true,minimized:false});
    for(let i=0;i<6;i++){phase='move maximized left';D.moveWindow(w,0);phase='move maximized right';D.moveWindow(w,1);}
    const max=!!(w.is_maximized?.()||w.maximized_horizontally&&w.maximized_vertically);
    phase='enter fullscreen';placeWindow(w,{monitor:1,fullscreen:true,minimized:false});phase='move fullscreen left';D.moveWindow(w,0);phase='move fullscreen right';D.moveWindow(w,1);
    const full=w.is_fullscreen();
    phase='restore maximized';placeWindow(w,{monitor:1,fullscreen:false,maximized:true,minimized:false});
    return{captures,max,full,monitor:w.get_monitor()};
   }finally{Main.wm._prepareAnimationInfo=old;}`);
  assert(r.captures.length===0&&r.max&&r.full&&r.monitor===1,JSON.stringify(r));
 });
 await check('maximized apps leave room for the dock and bottom controls on either side',async()=>{
  for(const side of ['left','right']) {
   await sh(`ext._settings.set_string('app-dock-side','${side}');return 1`);
   await S.waitFor(()=>sh(`const w=find(),r=w.get_frame_rect(),m=W1._monitor(),area=Main.layoutManager.getWorkAreaForMonitor(m.index);
    return area.height<=m.height-48&&('${side}'==='left'?r.x>=m.x+62:r.x+r.width<=m.x+m.width-62);`),{what:'native app clear of '+side+' dock'});
   S.screenshot('laptop-native-'+side);
  }
 });
 await check('turning Stage off restores borrowed indicators and releases reserved work areas',async()=>{
  await sh(`Main.extensionManager.disableExtension('stage-world@invoxity.com');return 1`);
  await S.waitFor(()=>S.shell(`return Main.extensionManager.lookup('stage-world@invoxity.com').state===2`),{what:'Stage off'});
  assert(await S.shell(`return Main.panel.visible&&__legacy.every(([a,parent])=>a.visible&&a.get_parent()===parent)&&
   !Main.uiGroup.get_children().some(a=>a.name==='stage-control-space');`),'legacy indicators or reserved work areas were not restored');
 });
 await check('no extension JavaScript errors',async()=>{
  const lines=S.log().split('\n'),errors=[],others=[];
  for(let i=0;i<lines.length;i++) {
   if(/Bail out|GNOME Shell crashed|Clutter:ERROR/.test(lines[i]))errors.push(lines[i]);
   if(!/JS ERROR|Gjs-CRITICAL/.test(lines[i]))continue;
   let end=i+1;if(/== Stack trace/.test(lines[end]??''))end++;
   while(end<lines.length&&/^(#\d|\S*@(file|resource):)/.test(lines[end].trim()))end++;
   const stack=lines.slice(i,end).join('\n');
   const foreign=/\/extensions\/(?!stage-world@invoxity\.com\/)[^/]+\//.test(stack);
   (process.env.STAGE_WITH_OWNER&&foreign&&!/stage-world@invoxity\.com/.test(stack)?others:errors).push(stack);
  }
  if(others.length)console.log(`     (${others.length} diagnostics from other extensions)`);
  assert(!errors.length,errors.slice(0,4).join('\n'));
 });
}finally{console.log(`\n${passed} passed, ${failed} failed`);S.stop();}
process.exitCode=failed?1:0;
