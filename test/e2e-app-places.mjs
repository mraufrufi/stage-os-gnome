import {mkdirSync,writeFileSync,existsSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import * as S from './session.mjs';

const keep=process.argv.includes('--keep');
const assert=(v,m)=>{if(!v)throw new Error(m);};
const sh=body=>S.shell(`const E=ext,W=world,A=ext.applicationPlaces;
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));
    const windows=()=>global.get_window_actors().map(a=>a.meta_window);
    const find=t=>windows().find(w=>w.get_title()===t);
    const rect=w=>{const r=w.get_frame_rect();return {x:r.x,y:r.y,w:r.width,h:r.height};};
    const max=w=>!!(w.is_maximized?.()||(w.maximized_horizontally&&w.maximized_vertically));
    const actorRect=a=>{const [x,y]=a.get_transformed_position(),[w,h]=a.get_transformed_size();return {x:x+w/2,y:y+h/2};};
    ${body}`);
let passed=0,failed=0;
async function check(name,fn){try{await fn();passed++;console.log('ok   '+name);}catch(e){failed++;console.log('FAIL '+name+'\n     '+e.message);}}
async function home(){await sh('W.open();return 1');await S.waitFor(()=>sh('return W.state==="open"'),{what:'Stage home'});await S.sleep(300);}
async function enter(title){
    await home();await sh(`W.close(find(${JSON.stringify(title)}));return 1`);
    await S.waitFor(()=>sh(`return W.state==='closed'&&global.display.focus_window?.get_title()===${JSON.stringify(title)}`),{what:title+' focused'}).catch(async e=>{throw new Error(e.message+' '+JSON.stringify(await sh(`return {f:global.display.focus_window?.get_title(),st:W.state,place:W._place,min:find(${JSON.stringify(title)}).minimized,app:imports.gi.Shell.WindowTracker.get_default().get_window_app(find(${JSON.stringify(title)}))?.get_id()}`)))});
    await S.sleep(400);
}

const entryA=join(S.RUN,'place-a.txt'),entryB=join(S.RUN,'place-b.txt');
// a run that stopped early leaves the dialog's trigger behind: the fixture would open it at once
for(const f of [entryA,entryA+'.dialog',entryA+'.dialog-text',entryB])rmSync(f,{force:true});
try{
    mkdirSync(join(S.RUN,'data','applications'),{recursive:true});
    writeFileSync(join(S.RUN,'data','applications','com.invoxity.PlaceApp.desktop'),
        `[Desktop Entry]\nType=Application\nName=Place editor\nStartupWMClass=com.invoxity.PlaceApp\nExec=gjs -m ${S.ROOT}/test/apps/place-app.js ${entryA}\n`);
    S.start(process.env.STAGE_APPS_SIZE||'1366x768');
    await S.waitFor(()=>sh('return !!(E?.applicationPlaces&&E.takeover?.applied)'),{timeout:20000,what:'application places enabled'});
    await home();
    S.launch('gnome-clocks');S.launch('gnome-calculator');
    S.launch('gjs','-m',join(S.ROOT,'test/apps/place-app.js'),entryA,'Place A');
    S.launch('gjs','-m',join(S.ROOT,'test/apps/place-app.js'),entryB,'Place B');
    writeFileSync(join(S.RUN,'home','parked.txt'),'Private parked fixture');
    S.launch('gnome-text-editor','--new-window',join(S.RUN,'home','parked.txt'));
    await S.waitFor(()=>sh('return !!(find("Clocks")&&find("Calculator")&&find("Place A")&&find("Place B")&&windows().some(w=>w.get_title()?.includes("parked.txt")))'),
        {timeout:25000,what:'all application windows'});
    await S.sleep(700);
    await sh(`globalThis.__parked=windows().find(w=>w.get_title()?.includes('parked.txt')); __parked.minimize();
        globalThis.__original={a:rect(find('Place A')),clocks:rect(find('Clocks')),aMax:max(find('Place A')),clockMax:max(find('Clocks'))};return 1`);

    await check('each running application has its own place; two windows of one app stay together',async()=>{
        await home();
        const groups=await sh(`W.relayout(0);return W.groups.filter(g=>g.application).map(g=>({id:g.id,title:g.title,
            windows:g.windows.map(w=>w.get_title()),dots:g.dots.length}));`);
        const editor=groups.find(g=>g.windows.includes('Place A'));
        assert(editor?.windows.includes('Place B')&&groups.length===4,JSON.stringify(groups));
        assert(new Set(groups.map(g=>g.id)).size===4,'application places merged');
        assert(await sh(`return [...W.regions].filter(([id])=>id.startsWith('app:')).every(([,r])=>!r._head.visible)`),
            'duplicate application headings are visible');
        S.screenshot('app-places-canvas');
    });
    await check('application place chips stay readable in dark and light themes',async()=>{
        const theme=await sh('return E._settings.get_string("theme")');
        try {
            for(const [name,red] of [['dark',180],['light',56]]) {
                await sh(`E._settings.set_string('theme',${JSON.stringify(name)});return 1`);
                await S.sleep(300);
                const colors=await sh(`return [...W._compass.chips].filter(([id])=>id==='running-apps').map(([,b])=>b.get_child().get_theme_node().get_foreground_color().red)`);
                assert(colors.length===1&&colors.every(c=>c===red),name+': '+JSON.stringify(colors));
            }
        } finally {await sh(`E._settings.set_string('theme',${JSON.stringify(theme)});return 1`);}
    });
    await check('Running apps chip frames the nearby app region and stays available after layout updates',async()=>{
        await home();
        const p=await sh(`return actorRect(W._compass.chips.get('running-apps'))`);
        await S.input.click(p.x,p.y);
        await S.waitFor(()=>sh(`return W._place==='running-apps'&&!W._anim`),{what:'Running apps region'});
        const state=await sh(`const b=W.layout.runningApps;return {cam:W.cam,b,vp:W.vp,
            chip:W._compass.chips.get('running-apps').get_child().text};`);
        assert(state.chip.includes('Running apps'),JSON.stringify(state));
        assert(state.b.w*state.cam.k<=state.vp.w&&state.b.h*state.cam.k<=state.vp.h,'running apps clipped');
        await sh(`W.relayout(0);return 1`);await S.sleep(300);
        const after=await sh('return W.cam');
        for(const k of ['x','y','k']) assert(Math.abs(after[k]-state.cam[k])<0.01,'layout lost Running apps lens');
        S.screenshot('running-apps');
    });
    await check('entering an app keeps its normal size and hides unrelated apps',async()=>{
        await enter('Clocks');
        const s=await sh(`const w=find('Clocks');
            return {max:max(w),r:rect(w),original:__original.clocks,
                hidden:['Calculator','Place A','Place B'].every(t=>find(t).minimized),parked:__parked.minimized};`);
        assert(!s.max&&s.hidden&&s.parked,JSON.stringify(s));
        for(const k of ["x","y","w","h"]) assert(Math.abs(s.r[k]-s.original[k])<5,JSON.stringify(s));
        S.screenshot('app-place-focused');
    });
    await check('Super restores live canvas previews and preserves a previously minimized app',async()=>{
        await S.input.key(S.KEY.Super);
        // with apps running, Super lands on them (11 Dec)
        await S.waitFor(()=>sh('return W.state==="open"&&W._place==="running-apps"'),{what:'Super on running apps'});
        assert(await sh('return !find("Calculator").minimized&&!find("Place A").minimized&&!find("Place B").minimized&&__parked.minimized'),
            'temporary isolation leaked into canvas or changed the parked app');
    });
    await check('a native app stays interactive, and its second window stays in the same app place',async()=>{
        await enter('Place A');
        await S.input.type('real application input');
        await S.waitFor(()=>existsSync(entryA)&&readFileSync(entryA,'utf8')==='real application input',{what:'native application text'});
        assert(await sh('return !find("Place B").minimized&&find("Clocks").minimized&&find("Calculator").minimized'), 'wrong app isolation');
    });
    await check('an application dialog stays with its owner and receives real input at its natural size',async()=>{
        writeFileSync(entryA+'.dialog','show');
        await S.waitFor(()=>sh('return global.display.focus_window?.get_title()==="Place dialog"'),{what:'native dialog focus'});
        await S.input.type('dialog input');
        await S.waitFor(()=>existsSync(entryA+'.dialog-text')&&readFileSync(entryA+'.dialog-text','utf8')==='dialog input',{what:'native dialog text'});
        assert(await sh('const d=find("Place dialog");return d.get_transient_for()===find("Place A")&&rect(d).w<500&&!max(find("Place A"))&&find("Clocks").minimized'), 'dialog detached or stretched');
        await sh('find("Place dialog").delete(global.get_current_time());return 1');
        await S.waitFor(()=>sh('return !find("Place dialog")'),{what:'dialog closed'});
        rmSync(entryA+'.dialog',{force:true});
    });
    await check('the existing app icon opens its focused place from the canvas',async()=>{
        await home();
        const p=await sh(`const b=E.takeover.bar.apps.get_children().find(b=>b._app.get_id()==='org.gnome.clocks.desktop');return actorRect(b);`);
        await S.input.click(p.x,p.y);
        await S.waitFor(()=>sh('return W.state==="closed"&&global.display.focus_window?.get_title()==="Clocks"&&!max(find("Clocks"))'),{what:'Clocks place from app icon'});
    });
    await check('switching app icons travels from the current window through the canvas before handing over input',async()=>{
        await enter('Place A');
        await sh(`globalThis.__flight=[];globalThis.__flightSource=null;
            globalThis.__nativeEffects=[];
            globalThis.__minimizeId=global.window_manager.connect('minimize',(_,a)=>{
                __nativeEffects.push(!!(a.get_transition('scale-x')||a.get_transition('scale-y')||a.get_transition('opacity')));
            });
            globalThis.__unminimizeId=global.window_manager.connect('unminimize',(_,a)=>{
                __nativeEffects.push(!!(a.get_transition('scale-x')||a.get_transition('scale-y')||a.get_transition('opacity')));
            });
            globalThis.__flightCamera=W.connect('camera-changed',()=>{
                __flight.push({...W.cam,focus:global.display.focus_window?.get_title(),
                    opacity:W.opacity,groundAlpha:W._ground.get_theme_node().get_background_color().alpha});
            });
            globalThis.__flightOpened=W.connect('opened',()=>{
                __flightSource=W.cameraOntoWindow(W.tiles.get(find('Place A')));
            });return 1`);
        try {
            const p=await sh(`const b=E.takeover.bar.apps.get_children().find(b=>b._app.get_id()==='org.gnome.clocks.desktop');return actorRect(b)`);
            await S.input.click(p.x,p.y);
            await S.waitFor(()=>sh('return W.state==="closed"&&global.display.focus_window?.get_title()==="Clocks"'),{what:'lens reaches Clocks'});
            const s=await sh(`return {points:__flight,source:__flightSource,effects:__nativeEffects,
                nativeVisible:global.window_group.visible,canvasVisible:W.visible}`);
            assert(s.points.length>4&&s.source,JSON.stringify(s));
            for(const k of ['x','y','k']) assert(Math.abs(s.points[0][k]-s.source[k])<0.01,'lens did not start at current app');
            const first=s.points[0],last=s.points.at(-1);
            assert(Math.hypot(last.x-first.x,last.y-first.y)>100,'no travel between app places');
            assert(s.points.some(p=>Math.hypot(p.x-first.x,p.y-first.y)>1&&Math.hypot(p.x-last.x,p.y-last.y)>1),
                'lens skipped the intermediate canvas positions');
            assert(s.points.every(p=>p.focus!=='Clocks'),'target activated before the lens arrived');
            assert(s.points.every(p=>p.opacity===255&&p.groundAlpha===255),'native desktop or crossfade exposed during travel');
            assert(s.effects.length>0&&s.effects.every(on=>!on),'automatic window changes ran desktop minimize animations');
            assert(s.nativeVisible&&!s.canvasVisible,'native handover did not restore visibility');
        } finally {
            await sh(`W.disconnect(__flightCamera);W.disconnect(__flightOpened);
                global.window_manager.disconnect(__minimizeId);global.window_manager.disconnect(__unminimizeId);return 1`);
        }
    });
    await check('native app switching uses the same lens journey',async()=>{
        await sh(`globalThis.__nativeFlight=0;globalThis.__nativeId=W.connect('camera-changed',()=>__nativeFlight++);
            find('Place A').activate(global.get_current_time());return 1`);
        try {
            await S.waitFor(()=>sh(`return __nativeFlight>4&&W.state==='closed'&&global.display.focus_window?.get_title()==='Place A'`),
                {what:'native switch lens journey'});
            assert(await sh('return find("Clocks").minimized&&!max(find("Place A"))'),'native switch lost isolation or normal size');
        } finally {await sh('W.disconnect(__nativeId);return 1');}
    });
    await check('Super interrupts an app flight and lands on the running apps',async()=>{
        await sh(`W.focusWindow(find('Clocks'));return 1`);
        await S.input.key(S.KEY.Super);
        await S.waitFor(()=>sh(`return W.state==='open'&&W._place==='running-apps'&&!W._anim`),{what:'interrupted flight lands on the running apps'});
        await S.sleep(700);
        assert(await sh(`return W.state==='open'&&!A.active&&!find('Place A').minimized&&!find('Clocks').minimized`),
            'the canceled flight activated its old destination');
    });
    await check('choosing another app during a flight retargets without activating the old destination',async()=>{
        await enter('Place A');
        await sh(`W.focusWindow(find('Clocks'));await sleep(100);W.focusWindow(find('Place B'));return 1`);
        await S.waitFor(()=>sh(`return W.state==='closed'&&global.display.focus_window?.get_title()==='Place B'`),
            {what:'retargeted app flight'});
        await S.sleep(700);
        assert(await sh(`return global.display.focus_window?.get_title()==='Place B'&&find('Clocks').minimized`),
            'the canceled destination stole focus');
    });
    await check('a fresh launch from Applications waits for the real app and enters its focused place',async()=>{
        await home();await sh('find("Calculator").delete(global.get_current_time());return 1');
        await S.waitFor(()=>sh('return !find("Calculator")'),{what:'Calculator closed'});
        await sh(`E.apps.launch(E.apps.catalog.entry('org.gnome.Calculator.desktop'));return 1`);
        await S.waitFor(()=>sh('return W.state==="closed"&&global.display.focus_window?.get_title()==="Calculator"&&!!A.active&&!A.pending'),
            {timeout:20000,what:'new Calculator focused place'});
        assert(await sh('return find("Clocks").minimized&&find("Place A").minimized'), 'launch exposed other apps');
    });
    await check('off restores hidden windows and preserves normal sizes and user minimization',async()=>{
        await enter('Place A');
        await sh(`globalThis.__beforeOff={original:__original};W.focusWindow(find('Clocks'));await sleep(100);
            Main.extensionManager.disableExtension('stage-world@invoxity.com');return 1`);
        await S.waitFor(()=>S.shell(`return Main.extensionManager.lookup('stage-world@invoxity.com').state===2`),{what:'extension off'});
        await S.sleep(500);
        const s=await S.shell(`const ws=global.get_window_actors().map(a=>a.meta_window),get=t=>ws.find(w=>w.get_title()===t);
            const a=get('Place A'),r=a.get_frame_rect(),area=a.get_workspace().get_work_area_for_monitor(a.get_monitor());return {min:ws.filter(w=>['Clocks','Place A','Place B'].includes(w.get_title())).map(w=>w.minimized),
                parked:__parked.minimized,max:!!(a.is_maximized?.()||(a.maximized_horizontally&&a.maximized_vertically)),
                original:__beforeOff.original,rect:{x:r.x,y:r.y,w:r.width,h:r.height},
                area:{x:area.x,y:area.y,w:area.width,h:area.height},modal:Main.modalCount,nativeVisible:global.window_group.visible};`);
        try {
            assert(s.min.every(v=>!v)&&s.parked&&s.max===s.original.aMax&&s.modal===0&&s.nativeVisible,JSON.stringify(s));
            // These windows were created with Stage's bottom bar. GNOME's restored top bar must keep their
            // title bars below its strut, rather than restoring y=0 underneath it.
            const expected={...s.original.a,
                x:Math.max(s.area.x,Math.min(s.original.a.x,s.area.x+s.area.w-s.original.a.w)),
                y:Math.max(s.area.y,Math.min(s.original.a.y,s.area.y+s.area.h-s.original.a.h))};
            for(const k of ['x','y','w','h']) assert(Math.abs(s.rect[k]-expected[k])<10,JSON.stringify(s));
        } finally {
            await S.shell(`Main.extensionManager.enableExtension('stage-world@invoxity.com');return 1`);
            await S.waitFor(()=>sh('return !!(E?.takeover?.applied&&E.applicationPlaces)'),{what:'Stage on again'});
        }
    });
    await check('explicit snapping keeps its chosen layout; returning to Stage resumes app places',async()=>{
        await home();await sh(`W.closeNow();const a=find('Clocks'),b=find('Place A');
            E.windows.snap.arrange('halves',[a.get_id(),b.get_id()]);a.activate(global.get_current_time());return 1`);
        await S.sleep(500);
        assert(await sh('return !find("Clocks").minimized&&!find("Place A").minimized&&!max(find("Clocks"))'), 'app mode overrode explicit snapping');
        const p=await sh(`const b=E.takeover.bar.apps.get_children().find(b=>b._app.get_windows().some(w=>w.get_title()==='Place A'));return actorRect(b);`);
        await S.input.click(p.x,p.y);
        await S.waitFor(()=>sh('return find("Clocks").minimized&&!!A.active'),{what:'explicit app choice leaves snap layout'});
        await enter('Clocks');
        assert(await sh('return !max(find("Clocks"))&&find("Place A").minimized'), 'focused app place changed size or did not resume');
    });
    await check('a manually resized window keeps its size across app switches and Stage visits',async()=>{
        await enter('Place A');
        await sh(`find('Place A').move_resize_frame(true,180,140,620,420);await sleep(400);
            globalThis.__resized=rect(find('Place A'));return 1`);
        await enter('Clocks');await enter('Place A');
        const s=await sh(`return {max:max(find('Place A')),r:rect(find('Place A')),saved:__resized}`);
        assert(!s.max,JSON.stringify(s));
        for(const k of ['x','y','w','h']) assert(Math.abs(s.r[k]-s.saved[k])<5,JSON.stringify(s));
        S.screenshot('app-place-focused');
    });
    await check('no extension errors',async()=>{
        assert(await sh('return !E.applicationPlaces._gone'),'presenter stopped');
        const errors=S.log().split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL/.test(l));
        assert(!errors.length,errors.slice(0,8).join('\n'));
    });
    await check('at logout (GNOME\'s shutdown, the UI torn down: _stop) nothing queued touches the world any more',async()=>{
        const s=await sh(`const P=E.applicationPlaces;let ran=0;const orig=P._syncFocus.bind(P);P._syncFocus=()=>{ran++;orig();};
            P._queue();const queued=!!P._queueId;P._stop();await sleep(300);P._queue();await sleep(300);
            return {queued,gone:P._gone,ran,id:P._queueId}`);
        assert(s.queued&&s.gone&&s.ran===0&&!s.id,JSON.stringify(s));
    });
}finally{console.log(`\n${passed} passed, ${failed} failed`);if(!keep)S.stop();}
process.exitCode=failed?1:0;
