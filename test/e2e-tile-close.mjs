// Close a window from its tile in Running apps (the owner, 16 Dec): the × shows only while the pointer is on that tile,
// a real click closes only that window, the lens does not fly into it and the tile is not dragged.
// Headless session only. Run: node test/e2e-tile-close.mjs [--keep]
import {mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import * as S from './session.mjs';
const assert=(v,m)=>{if(!v)throw new Error(m);};
const sh=body=>S.shell(`const E=ext,W=world;
const find=t=>global.get_window_actors().map(a=>a.meta_window).find(w=>w.get_title()===t);
const screen=(b,fx=.5,fy=.5)=>({x:(b.x+b.w*fx-W.cam.x)*W.cam.k+W.vp.x+W.vp.w/2,
y:(b.y+b.h*fy-W.cam.y)*W.cam.k+W.vp.y+W.vp.h/2});
const tile=t=>W.tiles.get(find(t));
const closeAt=t=>{const c=tile(t)._close,[x,y]=c.get_transformed_position(),[w,h]=c.get_transformed_size();return{x:x+w/2,y:y+h/2,w,h,visible:c.visible&&c.mapped};};
${body}`);
let passed=0,failed=0;
async function check(name,fn){try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}}
async function overview(){await sh(`W.open();return 1`);await S.waitFor(()=>sh(`return W.state==='open'`),{what:'canvas'});
 await sh(`W.flyToRegion('running-apps');return 1`);await S.waitFor(()=>sh(`return !W._anim`),{what:'running apps lens'});await S.sleep(300);}
try{
 mkdirSync(join(S.RUN,'data','applications'),{recursive:true});
 for(const title of ['Close A','Close B']){
  const id='com.invoxity.TileClose'+title.at(-1),file=join(S.RUN,'tile-close-'+title.at(-1)+'.txt');rmSync(file,{force:true});
  writeFileSync(join(S.RUN,'data','applications',id+'.desktop'),`[Desktop Entry]\nType=Application\nName=${title}\nStartupWMClass=${id}\nExec=gjs -m ${S.ROOT}/test/apps/place-app.js ${file} "${title}" ${id}\n`);
 }
 S.start('1680x1050');
 await S.waitFor(()=>sh('return !!E.takeover?.applied'),{timeout:20000,what:'Stage on'});
 for(const title of ['Close A','Close B'])S.launch('gjs','-m',join(S.ROOT,'test/apps/place-app.js'),join(S.RUN,'tile-close-'+title.at(-1)+'.txt'),title,'com.invoxity.TileClose'+title.at(-1));
 await S.waitFor(()=>sh(`return ['Close A','Close B'].every(find)`),{timeout:25000,what:'test windows'});
 await S.sleep(600);await overview();
 await check('the × is hidden until the pointer is on that tile, and shows only on it',async()=>{
  assert(await sh(`return !closeAt('Close A').visible&&!closeAt('Close B').visible`),'shown without hover');
  const a=await sh(`return screen(tile('Close A').geom.preview)`);await S.input.move(a.x,a.y);
  await S.waitFor(()=>sh(`return closeAt('Close A').visible`),{what:'× on hover'});
  assert(!await sh(`return closeAt('Close B').visible`),'the other tile shows its × too');
  const c=await sh(`return closeAt('Close A')`);assert(c.w>=20&&c.w<=48,'× size on screen: '+JSON.stringify(c));
  S.screenshot('tile-close-hover');
 });
 await check('clicking the × closes only that window, without flying into it or dragging it',async()=>{
  const cam=await sh('return {...W.cam}'),c=await sh(`return closeAt('Close A')`);
  await S.input.click(c.x,c.y);
  await S.waitFor(()=>sh(`return !find('Close A')`),{what:'Close A closed',timeout:8000});
  await S.sleep(500);
  const s=await sh(`return{b:!!find('Close B'),state:W.state,cam:{...W.cam},tiles:W.tiles.size}`);
  assert(s.b&&s.state==='open','B closed too or the world left: '+JSON.stringify(s));
  // With one window fewer Running apps re-fits, as for any closed window; it must not fly into a window.
  assert(s.cam.k<1.2,'the lens flew into a window: '+JSON.stringify({cam,after:s.cam}));
  assert(!await sh(`return tile('Close B').has_style_pseudo_class('dragged')`),'a tile was left dragged');
 });
 await check('a click on the tile itself still opens the window',async()=>{
  const p=await sh(`return screen(tile('Close B').geom.preview)`);await S.input.click(p.x,p.y);
  await S.waitFor(()=>sh(`return global.display.focus_window?.get_title()==='Close B'`),{what:'Close B focused',timeout:8000});
 });
 await check('no extension errors',async()=>{const errors=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));assert(!errors.length,errors.slice(0,8).join('\n'));});
}finally{for(const t of ['A','B'])rmSync(join(S.RUN,'data','applications','com.invoxity.TileClose'+t+'.desktop'),{force:true});console.log(`\n${passed} passed, ${failed} failed`);if(!process.argv.includes('--keep'))S.stop();}
process.exitCode=failed?1:0;
