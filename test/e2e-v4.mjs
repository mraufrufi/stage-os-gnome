// Native v4 against a private fake Stage. Never connects to the owner's real service.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';

const keep = process.argv.includes('--keep');
const assert = (v, msg) => {if (!v) throw new Error(msg);};
const sh = body => S.shell(`const E = ext; const W = world;
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const rect = a => {const [x,y] = a.get_transformed_position(), [w,h] = a.get_transformed_size(); return {x,y,w,h,cx:x+w/2,cy:y+h/2};};
    ${body}`);
let passed = 0, failed = 0;
const now = Date.now();
const cards = [
    {id: 'decision-needed', kind: 'task', status: 'needs-you', title: 'Review the release', createdAt: now,
        lines: ['The release is ready for your review.'], actions: [{label: 'Review it', say: 'review the release'}]},
    {id: 'old-ask', kind: 'task', status: 'needs-you', title: 'Choose the next step', createdAt: now - 2 * 86400e3,
        lines: ['This is still waiting for you.']},
    {id: 'moving', kind: 'timeline', status: 'working', title: 'Preparing the release', project: 'Stage OS',
        createdAt: now, progress: 60, lines: ['Checking the desktop integration.']},
    {id: 'long', kind: 'note', status: 'needs-you', title: 'A complete brief', createdAt: now,
        lines: Array.from({length: 28}, (_, i) => `Brief line ${i + 1}: this content must remain available.`),
        steps: Array.from({length: 10}, (_, i) => ({label: `Step ${i + 1}`, state: 'next'})),
        rows: [['First row', 'One'], ['Last row', 'Two']], actions: [{label: 'Continue', say: 'continue the brief'}]},
    {id: 'plan-old', kind: 'note', title: 'Stage: plan 3 Dec', project: 'Stage OS', pin: true,
        createdAt: now - 3 * 86400e3, links: [{to: 'docs', label: 'checks'}]},
    {id: 'plan-new', kind: 'note', title: 'Stage: plan (replaces 3 Dec)', project: 'Stage OS', pin: true,
        createdAt: now, lines: ['A newer plan']},
    {id: 'docs', kind: 'doc', title: 'API reference', project: 'Documents', pin: true, createdAt: now},
    {id: 'found-photo', kind: 'image', title: 'Garden picture', query: 'Garden research', createdAt: now,
        lines: ['A checked image result.']},
];
const graph = {nodes: [
    {id: 'rule', label: 'Keep the canvas free', cat: 'rules', src: 'rules.md', loc: '1', date: '2026-12-07'},
    {id: 'ali', label: 'Ali', cat: 'people', src: 'people.md', loc: '2', date: '2026-12-05'},
    {id: 'project', label: 'Stage OS', cat: 'project', src: 'project.md'},
    {id: 'document', label: 'Reference document', cat: 'docs', src: 'document.pdf'},
    {id: 'archive', label: 'Old decision', cat: 'archive', src: '@archive'},
    {id: 'talk', label: 'Yesterday', cat: 'talk', src: 'history.md'},
], links: [{s: 'rule', t: 'project', k: 'similar'}]};

async function check(name, fn) {
    try {
        await sh('E.composer.close(); W.closeNow(); return 1');
        await S.sleep(150);
        await fn(); passed++; console.log(`ok   ${name}`);
    } catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}
}
async function open() {
    await sh('W.open(); return 1');
    await S.waitFor(() => sh('return W.state === "open" && !!W.layout?.home'), {what: 'v4 home'});
    await S.sleep(500);
}
async function clickActor(expr) {
    const r = await sh(`return rect(${expr})`);
    await S.input.click(r.cx, r.cy);
}

const fake = await startFakeStage();
fake.set({cards, decisions: [], busy: false});
fake.json['/api/world'] = {tiles: [{id: 'product-voxity', name: 'Voxity', dot: 'ok', line: 'Release checked',
    next: 'Last release: 1.2', facts: {lastCommit: '2026-12-06', cards: 2}}],
today: [{at: now, kind: 'done', text: 'Checked release'}]};
fake.json['/api/world/about'] = {name: 'Voxity', lines: ['Voxity product details', 'Last release: 1.2'],
    mail: ['Release review'], cards: ['A checked task'], promises: ['Review tomorrow']};
fake.json['/api/memory-graph'] = graph;
fake.json['/api/mind'] = {doing: [{label: 'Facts with a date', value: '12 / 12', note: '0 past shelf life'}]};
fake.json['/api/memory/find'] = () => ({src: 'rules.md', loc: '1', title: 'Keep the canvas free'});
try {
    S.start(process.env.STAGE_V4_SIZE || '1920x1080');
    await S.waitFor(() => sh('return !!(E?.stage?.online && E?.takeover?.applied)'), {timeout: 20000, what: 'fake Stage connected'});
    await sh('E.viewer.launch = () => {}; return 1');
    await check('home opens at reading size; distant places stay off screen and the ask bar remains', async () => {
        await open();
        const v = await sh(`const visible = {x: W.cam.x - W.vp.w/2/W.cam.k, y: W.cam.y - W.vp.h/2/W.cam.k,
            w: W.vp.w/W.cam.k,h:W.vp.h/W.cam.k};
            const hit = b => b.x < visible.x+visible.w && visible.x < b.x+b.w && b.y < visible.y+visible.h && visible.y < b.y+b.h;
            return {place:W._place,k:W.cam.k,width:W.cards.get('decision-needed').width*W.cam.k,
                far:['library','projects','memory','found','apps'].filter(id => W.layout.regions[id] && hit(W.layout.regions[id])),
                mark:W._homeMark.visible,bar:!!E.takeover.bar.pill};`);
        assert(v.place === 'home' && v.width >= 230 && !v.far.length && v.mark && v.bar, JSON.stringify(v));
        S.screenshot('v4-home-dark');
    });
    await check('compass clicks fly to a single place; chip rows do not overlap', async () => {
        await open();
        const before = await sh('return W.cam.x');
        await clickActor("W._compass.chips.get('library')");
        await S.waitFor(() => sh('return W._place === "library" && !W._anim'), {what: 'Library flight'});
        assert(await sh(`return W.cam.x < ${before} - 1000`), 'Library did not move left');
        const boxes = await sh('return [...W._compass.chips.values()].filter(b=>b.visible).map(rect)');
        for (let i=0;i<boxes.length;i++) for(let j=i+1;j<boxes.length;j++) {
            const a=boxes[i], b=boxes[j];
            assert(!(a.x<b.x+b.w && b.x<a.x+a.w && a.y<b.y+b.h && b.y<a.y+a.h), 'Compass overlap');
        }
    });
    await check('Library hubs fan out their cards with evidence labels; apps stay a nongraph place', async () => {
        await open();
        await sh('await W.flyToRegion("library"); return 1');
        const id = await sh('return [...W.cards.values()].find(c=>c.data.kind==="hub" && c.data.region==="library" && c.title==="Stage OS").cardId');
        await sh(`W.openCard(W.cards.get(${JSON.stringify(id)})); await sleep(700); return 1`);
        const v = await sh(`return {children:['plan-old','plan-new'].map(id=>!!W.cards.get(id)),
            labels:[...W._graphLines.values()].flatMap(l=>l.segments??[]).map(s=>s.label),
            apps:!!W.layout.tiles['apps:place'], bad:W.groups.find(g=>g.id==='apps').cards?.length??0};`);
        assert(v.children.every(Boolean) && v.labels.includes('replaces') && v.labels.includes('checks') && v.apps && !v.bad, JSON.stringify(v));
        const labels = await sh(`return [...W._graphLines.values()].flatMap(l=>l.segments??[]).filter(s=>s.labelBox).map(s=>s.labelBox)`);
        assert(labels.length >= 2, 'The evidence labels were not drawn');
        S.screenshot('v4-library');
    });
    await check('opening a long card shows all lines, rows, steps and actions without an inner scroller; Escape restores it', async () => {
        await open();
        await sh('W.openCard(W.cards.get("long")); await sleep(800); return 1');
        const v = await sh(`const c=W.cards.get('long'); return {expanded:W._expandedCard, complete:c._lines.text.includes('Brief line 28'),
            steps:c._steps.get_n_children(),rows:c._content.get_n_children(),h:c.height,
            hidden:!W._compass.visible,clip:c.get_children().some(a=>a instanceof imports.gi.St.ScrollView)};`);
        assert(v.expanded==='long' && v.complete && v.steps===10 && v.rows===2 && v.h>600 && v.hidden && !v.clip, JSON.stringify(v));
        S.screenshot('v4-card-open');
        await S.input.key(S.KEY.Escape);
        await S.waitFor(()=>sh('return !W._expandedCard && W.state === "open"'), {what:'card collapse'});
    });
    await check('old asks are amber orbit dots with no destructive control; tapping grows the complete card', async () => {
        await open();
        const v = await sh('const d=W.cardDots.get("old-ask"); return {children:d.get_n_children(),cls:d.style_class,ball:d._ball.width};');
        assert(v.children===3 && /orbit/.test(v.cls) && v.ball>=30 && v.ball<=34, JSON.stringify(v));
        await clickActor('W.cardDots.get("old-ask")._ball');
        await S.waitFor(()=>sh('return W._expandedCard === "old-ask" && W.cards.has("old-ask")'), {what:'grown orbit card'});
    });
    await check('card actions still send only the user click, with Stage headers and screen identity', async () => {
        await open();
        await sh('await W.flyToRegion("needs"); return 1');
        await clickActor('W.cards.get("decision-needed").buttons[0]');
        const p=await S.waitFor(()=>fake.posts.find(p=>p.path==='/say' && p.body.text==='review the release'), {what:'user action'});
        assert(p.ok && p.body.client==='stage-os', JSON.stringify(p));
    });
    await check('World flies to Projects; product details use the real read-only world API shape', async () => {
        await open();
        await S.waitFor(()=>sh('return [...W.cards.values()].some(c=>c.data.product)'), {what:'product hub'});
        await clickActor('W._worldButton');
        await S.waitFor(()=>sh('return W._place === "projects" && !W._anim'), {what:'World flight'});
        assert(await sh('return W._graphLines.get("projects").segments.some(s=>s.label==="checks")'), 'Project evidence link missing');
        await sh('const c=[...W.cards.values()].find(c=>c.data.product); W.openCard(c); return 1');
        await S.waitFor(()=>sh('return W.cards.get(W._expandedCard)?._lines.text.includes("Voxity product details")'), {what:'product details'});
        const ref = await sh(`W.collapseCard(false);
            const root=[...W.cards.values()].find(c=>c.data.kind==='hub'&&c.data.region==='projects'&&c.title==='Stage OS');
            W.openCard(root);
            const topic=[...W.cards.values()].find(c=>c.data.parentHub===root.cardId&&c.data.members?.some(m=>m.id==='moving'));
            W.openCard(topic);
            const copy=[...W.cards.values()].find(c=>c.data.sourceId==='moving');
            return {id:copy?.cardId,home:W.cards.get('moving')?.geom.region};`);
        assert(ref.id && ref.home==='motion', JSON.stringify(ref));
        await sh(`W.openCard(W.cards.get(${JSON.stringify(ref.id)})); return 1`);
        await S.waitFor(()=>fake.posts.some(p=>p.path==='/card/touch'&&p.body.id==='moving'), {what:'original project card touch'});
    });
    await check('Memory shows five zone counts, learned items, people and dated-fact status', async () => {
        await open(); await sh('await W.flyToRegion("memory"); return 1');
        await S.waitFor(()=>sh('return W._memoryActor.summary.nodes.length === 6'), {what:'Memory graph'});
        const v=await sh(`const m=W._memoryActor; return {zones:m.summary.zones.map(z=>z.count),learned:m.summary.learned[0].label,
            people:m.summary.people[0].label,status:m.status.text,inside:m.get_children().every(a=>a.y+a.height<=m.height),
            textSize:18*W.cam.k};`);
        assert(v.zones.join()==='2,1,1,1,1' && v.learned==='Keep the canvas free' && v.people==='Ali', JSON.stringify(v));
        assert(v.inside && v.textSize>=11, JSON.stringify(v));
        S.screenshot('v4-memory');
    });
    await check('Memory search ranks the server semantic match first and opens the Stage map at that search', async () => {
        await open(); await sh('await W.flyToRegion("memory"); return 1');
        await S.waitFor(()=>sh('return W._memoryActor.summary.nodes.length === 6'), {what:'memory loaded'});
        await clickActor('W._memoryActor.entry');
        await S.input.type('canvas'); await S.input.key(S.KEY.Return);
        await S.waitFor(()=>sh('return W._memoryActor.results.get_children().length > 1'), {what:'memory search result'});
        const text=await sh('return W._memoryActor.results.get_children().map(a=>a.get_child?.()?.text??a.label??a.text).join("|")');
        assert(text.includes('Keep the canvas free'),text);
        await clickActor('W._memoryActor.results.get_children()[1]');
        const url=await sh('return E.viewer.opened.at(-1)');
        assert(url.includes('memory-words=Keep%20the%20canvas%20free') && url.endsWith('#view=@memory'),url);
        await clickActor('W._memoryActor.zoneButtons.get("docs")');
        assert((await sh('return E.viewer.opened.at(-1)')).includes('memory-zone=docs'), 'Zone target missing');
    });
    await check('answers show in a fixed panel over home; home keeps its frame', async () => {
        await open();
        const before=await sh('return W.homeCamera().k');
        await sh('W.showAnswer({asked:"What changed?",say:"The release is ready.",details:["Checks passed"]}); await sleep(700); return 1');
        const v=await sh('return {k:W.cam.k,home:W.homeCamera().k,fixed:W._answer.get_parent()===W&&W._answer.visible,prompt:W._homePrompt.visible};');
        // a fixed panel over the world since 13 Dec (02a3143), at reading size whatever the zoom
        assert(v.fixed && !v.prompt && Math.abs(v.k-v.home)<0.03 && v.k>=before*0.8,JSON.stringify(v));
        await sh('W.showAnswer(null); await sleep(500); return 1');
        assert(await sh(`return Math.abs(W.cam.k-${before})<0.03`),'Home stayed shrunk');
    });
    await check('Escape alternates home and the whole free canvas; Home returns to the reading view', async () => {
        await open(); await S.input.key(S.KEY.Escape);
        await S.waitFor(()=>sh('return W._place === "all" && W.state === "open"'), {what:'whole canvas'});
        await S.input.key(S.KEY.Escape);
        await S.waitFor(()=>sh('return W._place === "home" && W.state === "open"'), {what:'home again'});
    });
    await check('Super returns to Stage home; double Super opens Applications; another single Super returns home', async () => {
        await open(); await sh('await W.flyToRegion("memory"); return 1');
        await S.input.key(S.KEY.Super);
        await S.waitFor(()=>sh('return W._place === "home" && W.state === "open"'), {what:'Super home'});
        await S.sleep(450);
        await S.input.key(S.KEY.Super); await S.sleep(80); await S.input.key(S.KEY.Super);
        await S.waitFor(()=>sh('return E.apps.showing && W.state === "open"'), {what:'double Super Applications'});
        await S.sleep(450); await S.input.key(S.KEY.Super);
        await S.waitFor(()=>sh('return W._place === "home" && !E.apps.launcher && !W._anim'), {what:'single Super home again'});
        await sh('W.closeNow(); E._lastSuperTime=0; return 1');
        await S.sleep(150);
        await S.input.key(S.KEY.Super); await S.sleep(80); await S.input.key(S.KEY.Super);
        await S.waitFor(()=>sh('return E.apps.showing && W.state === "open" && !Main.overview.visible && Math.abs(W.cam.k-1)<0.02'),
            {what:'double Super from the desktop'});
        fake.set({cards:[...cards,{id:'late-reference',kind:'note',title:'Late source',createdAt:now}]});
        await S.waitFor(()=>sh('return W._lensPlaces.all.has("late-reference") && !W._anim'), {what:'live source update'});
        assert(await sh('return E.apps.showing && Math.abs(W.cam.k-1)<0.02'), 'A live update shrank Applications');
        fake.set({cards});
    });
    await check('daily light theme covers compass, hubs, Memory and expanded cards', async () => {
        await sh('E._settings.set_string("theme","light"); return 1');
        await open(); await sh('await W.flyToRegion("memory"); return 1');
        await S.waitFor(()=>sh('return W._memoryActor.summary.nodes.length === 6'), {what:'light memory loaded'});
        const v=await sh(`const c=W._memoryActor.get_theme_node().get_background_color();
            const f=W._memoryActor.status.get_theme_node().get_foreground_color(); return {bg:c.red,fg:f.red};`);
        assert(v.bg>230 && v.fg<130,JSON.stringify(v));
        S.screenshot('v4-memory-light');
        await sh('await W.flyHome(); return 1'); S.screenshot('v4-home-light');
        await sh('E._settings.set_string("theme","dark"); return 1');
    });
    await check('off destroys v4 actors and private reads leave no extension errors', async () => {
        await open(); await sh('W.closeNow(); return 1');
        assert(await sh('return !W._memoryActor && !W.cards.size && !W.regions.size && !W._graphLines'), 'v4 actors retained');
        const log=S.log();
        const errors=log.split('\n').filter(l=>/JS ERROR|Gjs-CRITICAL|stage-world:.*(?:failed|TypeError)/.test(l));
        assert(!errors.length,errors.join('\n'));
    });
} finally {
    console.log(`\n${passed} passed, ${failed} failed`);
    if (!keep) S.stop();
    await fake.close();
}
process.exitCode=failed?1:0;
