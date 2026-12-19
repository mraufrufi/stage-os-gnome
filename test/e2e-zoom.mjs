// Native zoom and original graph faces. Synthetic content only; never reads the user's Stage.
import * as S from './session.mjs';
const sh=body=>S.shell(`const W=world,sleep=ms=>new Promise(r=>setTimeout(r,ms));${body}`);
let passed=0,failed=0;const assert=(v,m)=>{if(!v)throw new Error(m);};
const check=async(name,fn)=>{try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}};
try {
 S.start('1920x1080');
 await sh(`const {lensPlaces}=await import(ext.dir.get_child('lib/lens.js').get_uri());const now=Date.now();
 const groups=[['Stage',8],['Documents',5],['Brain',3],['Mantiq',3],['Web searches',3],['Improve',2],['Stage upgrade',2],['Other',1]];
 globalThis.__sample={cards:groups.flatMap(([project,count])=>Array.from({length:count},(_,i)=>({id:project+'-'+i,kind:'note',pin:true,project,
  title:project==='Brain'?['Brain v2: the detailed plan','Brain v2 tracker','Brain v2: a local, living mind'][i]:project+' reference '+(i+1),
  lines:['The full reference stays readable as the lens moves.'],createdAt:now-4*86400e3,links:i===0&&project==='Stage'?[{to:'Brain-0',label:'mentions'}]:[]})))};
 __sample.cards.push({id:'long',kind:'note',status:'needs-you',createdAt:now,title:'Improve plan: keep the full title and text inside the opened card',
 lines:Array.from({length:28},(_,i)=>'Line '+(i+1)+': text wraps within the card and keeps its original content at every zoom level.')});
 W._opts.stage=opts=>lensPlaces(__sample,opts);W._opts.stageCards=()=>[];await W.open();W.relayout(0);return 1`);
 await check('Library uses count circles with labels below, not text-filled cards',async()=>{
  await sh(`ext._settings.set_string('theme','dark');await W.flyToRegion('library',0);return 1`);await S.sleep(200);
  const r=await sh(`return [...W.cards.values()].filter(c=>c.data.kind==='hub'&&c.data.region==='library').map(c=>({title:c.title,
   count:c._graphCount.text,regular:c._regularChildren.some(a=>a.visible),circle:[c._graphCircle.width,c._graphCircle.height],
   below:c._graphTrail.y>=c._graphCircle.y+c._graphCircle.height}));`);
  assert(r.length===8&&r.every(c=>!c.regular&&c.below&&Math.abs(c.circle[0]-c.circle[1])<.01)&&r.some(c=>c.title==='Stage'&&c.count==='8'),JSON.stringify(r));
  S.screenshot('zoom-library-dark');
 });
 // 16 Dec: under the Green accent, hubs that need the owner showed filled green boxes behind their circles
 await check('hubs that need you stay see-through in every accent, dark and light: no box behind the circle',async()=>{
  const r=await sh(`const out=[];const hubs=[...W.cards.values()].filter(c=>c.has_style_class_name('graph'));
   for(const h of hubs)h.add_style_class_name('amber');
   for(const theme of ['dark','light'])for(const a of ['amber','blue','green','violet','pink','teal']){
    ext._settings.set_string('theme',theme);ext._settings.set_string('accent',a);await sleep(150);
    for(const h of hubs){const n=h.get_theme_node();const bg=n.get_background_color();
     if(bg.alpha||n.get_border_width(imports.gi.St.Side.LEFT))out.push({theme,a,title:h.title,alpha:bg.alpha,border:n.get_border_width(imports.gi.St.Side.LEFT)});}}
ext._settings.set_string('accent','green');ext._settings.set_string('theme','dark');await sleep(200);
   return{hubs:hubs.length,bad:out.slice(0,6)}`);
  assert(r.hubs>0&&!r.bad.length,JSON.stringify(r));
  S.screenshot('zoom-library-green-needs-you');
  await sh(`for(const h of W.cards.values())if(h.has_style_class_name('graph'))h.remove_style_class_name('amber');ext._settings.reset('accent');return 1`);
 });
 await check('opened hubs use side-labelled dots and screen-resolution relationship lines',async()=>{
  await sh(`const hub=[...W.cards.values()].find(c=>c.title==='Brain'&&c.data.region==='library');W.openCard(hub);await sleep(500);return 1`);
  const r=await sh(`return{members:[...W.cards.values()].filter(c=>c.data.parentHub&&c.data.region==='library').map(c=>({
   circle:c._graphCircle.width,count:c._graphCount.visible,regular:c._regularChildren.some(a=>a.visible),side:c.data.fan})),
   lines:W._graphLines.get('library').width,scale:W._graphLines.get('library').scale_x,width:W.width};`);
  assert(r.members.length===3&&r.members.every(c=>c.circle===78&&!c.count&&!c.regular)&&r.lines===r.width&&r.scale===1,JSON.stringify(r));
  S.screenshot('zoom-brain-dark');
  await sh(`ext._settings.set_string('theme','light');return 1`);await S.sleep(150);S.screenshot('zoom-brain-light');
 });
 await check('text is drawn at its on-screen size, with stable wrapping, through repeated 0.5x to 4x zoom',async()=>{
  await sh(`W.openCard(W.cards.get('Brain-0'));await sleep(400);return 1`);
  // A pinch or drag sets the camera without a flight: the text follows once the camera rests (about 0.1 s).
  const r=await sh(`const c=W.cards.get('Brain-0'),font=c._title.get_theme_node().get_font().get_size(),lines=[];
   for(const k of [1,2,4,0.68,2,1,0.5,4]) {
    W._place='free';W.setCamera({x:c.geom.x+c.geom.w/2,y:c.geom.y+120,k});await sleep(400);
    const t=c._title.clutter_text,[screenW]=t.get_transformed_size();
    lines.push({k,ratio:screenW/t.width,font:imports.gi.Pango.FontDescription.from_string(t.get_font_name()).get_size()/font,
     wrap:c._lines.clutter_text.get_layout().get_line_count(),fits:c._lines.y+c._lines.height<=c._footer.y+.5,over:Math.round((c._lines.y+c._lines.height-c._footer.y)*10)/10});
   }return lines;`);
  // one glyph pixel per screen pixel, the font laid out at k times its world size, the same line breaks, inside the card
  // 13 Dec: text is drawn at the nearest of 13 fixed sizes (lib/textdensity.js), within 12% of its screen size, so the
  // shell's glyph cache cannot fill up over a long session
  assert(r.every(v=>Math.abs(v.ratio-1)<.13&&Math.abs(v.font/v.k-1)<.13&&v.fits)&&new Set(r.map(v=>v.wrap)).size===1,JSON.stringify(r));
  S.screenshot('zoom-text-4x');
 });
 await check('opening long content measures real wrapped text without clipping it inside the card',async()=>{
  await sh(`W.collapseCard(false);W.openCard(W.cards.get('long'));await sleep(450);return 1`);
  const r=await sh(`const c=W.cards.get('long'),t=c._lines.clutter_text,[ink]=t.get_layout().get_pixel_extents();
   return{complete:c._lines.text.includes('Line 28:'),inkBottom:ink.y+ink.height,allocated:t.height,
    bodyBottom:c._lines.y+c._lines.height,footerTop:c._footer.y,zoom:W.cam.k};`);
  assert(r.complete&&r.inkBottom<=r.allocated+4&&r.bodyBottom<=r.footerTop&&r.zoom<=1,JSON.stringify(r));S.screenshot('zoom-long-card');
  // zoomed out to 0.5, the text is laid out again at the smaller size; the card is measured again and still holds it
  const z=await sh(`const c=W.cards.get('long');W._place='free';W.setCamera({x:c.geom.x+c.geom.w/2,y:c.geom.y+c.geom.h/2,k:0.5});
   await sleep(300);const t=c._lines.clutter_text,[ink]=t.get_layout().get_pixel_extents();
   return{density:c._lines.density,inkBottom:ink.y+ink.height,allocated:t.height,bodyBottom:c._lines.y+c._lines.height,
    footerTop:c._footer.y,footerBottom:c._footer.y+c._footer.height,cardH:c.height};`);
  assert(z.density===0.5&&z.inkBottom<=z.allocated+4&&z.bodyBottom<=z.footerTop&&z.footerBottom<=z.cardH,JSON.stringify(z));
 });
 await check('no extension errors',async()=>{assert(await sh('return !!W.isOpen'),'private compositor exited');const e=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL|Bail out|Clutter:ERROR/.test(l));assert(!e.length,e.slice(0,6).join('\n'));});
} finally {console.log(`\n${passed} passed, ${failed} failed`);S.stop();}
process.exitCode=failed?1:0;
