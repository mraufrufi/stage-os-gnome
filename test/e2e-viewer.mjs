// The Stage's own viewer in Stage OS, end to end in the headless GNOME Shell with real clicks: documents, PDFs,
// pictures, galleries, videos and the memory map open the Stage's viewer-only page in a borderless Stage OS window
// (viewer/app.js, WebKitGTK), from a tap, from the Stage's "go" and from an answer; tiles show their pictures from
// the Stage's own files.
//
// Safety: a fake Stage (test/fake-stage.mjs, port 18796), never the real one. The window's address is recorded for
// the taps; one real window opens a page the fake Stage serves, which closes itself as the Stage's page will.
// Run: node test/e2e-viewer.mjs [--keep]
import {deflateSync} from 'node:zlib';

import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';

const UUID = 'stage-world@invoxity.com';
const keep = process.argv.includes('--keep');
let passed = 0, failed = 0;
async function check(name, fn) {
    try {
        await sh(`E.world?.closeNow(); return 1`).catch(() => {});
        await S.sleep(200);
        await fn();
        passed++;
        console.log(`ok   ${name}`);
    } catch (e) {
        failed++;
        console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').join('\n     ')}`);
    }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const PRE = `
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const E = Main.extensionManager.lookup('${UUID}').stateObj;
    const W = E?.world;
    const rect = a => { const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
        return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h),
            cx: Math.round(x + w / 2), cy: Math.round(y + h / 2)}; };
`;
const sh = body => S.shell(`${PRE} ${body}`);

// a 2 x 2 PNG
function png() {
    const crc = b => {
        let c, n = -1;
        for (const x of b) {
            c = (n ^ x) & 0xff;
            for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            n = (n >>> 8) ^ c;
        }
        return (n ^ -1) >>> 0;
    };
    const chunk = (type, data) => {
        const t = Buffer.from(type), len = Buffer.alloc(4), c = Buffer.alloc(4);
        len.writeUInt32BE(data.length);
        c.writeUInt32BE(crc(Buffer.concat([t, data])));
        return Buffer.concat([len, t, data, c]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
    const raw = Buffer.from([0, 200, 80, 30, 200, 80, 30, 0, 30, 80, 200, 30, 80, 200]);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const now = Date.now();
const CARDS = [
    {id: 'quote', kind: 'pdf', title: 'PSEB quote', pdf: '/media/quote.pdf', pages: 3, createdAt: now, updatedAt: now},
    {id: 'shot', kind: 'image', title: 'Screenshot', src: '/media/shot.png', createdAt: now - 1000, updatedAt: now - 1000},
    {id: 'pics', kind: 'gallery', title: 'Lahore', media: [{src: '/media/a.png'}, {src: '/media/b.png'}], createdAt: now - 2000, updatedAt: now - 2000},
];

async function main() {
    const fake = await startFakeStage();
    fake.files['/media/shot.png'] = png();
    fake.files['/media/quote-thumb.png'] = png();
    fake.files['/media/a.png'] = png();
    // the viewer-only page, as the Stage will serve it: it closes its window when its viewer closes (here: soon)
    fake.files['/'] = Buffer.from('<!doctype html><title>Stage viewer</title><body style="background:#0A0A0D;color:#EDEDF0">' +
        '<p id=t></p><script>document.getElementById("t").textContent = location.search + location.hash;' +
        'window.MemoryMap={open:o=>{fetch("/memory-opened?zone="+encodeURIComponent(o.zone||o.words)+"&theme="+localStorage.getItem("theme"));return Promise.resolve();}};' +
        'setTimeout(() => window.close(), 2500)</script></body>');
    fake.set({cards: CARDS, decisions: []});
    S.start();
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.stage?.online && E.viewer)`), {timeout: 20000, what: 'Stage OS on the fake Stage'});
    S.launch('gnome-clocks');
    await S.waitFor(() => sh(`return global.get_window_actors().some(a => a.meta_window.get_title() === 'Clocks')`),
        {timeout: 15000, what: 'Clocks open'});
    await sh(`globalThis.__views = []; E.viewer.launch = url => globalThis.__views.push(url); return 1`);
    const views = () => sh(`return globalThis.__views`);

    await check('a tap on a PDF opens the Stage\'s own viewer for it (its viewer-only page); the Stage hears it was opened', async () => {
        await sh(`W.open(); return 1`);
        await S.waitFor(() => sh(`return W.state === 'open' && !!W._lensPlaces`), {what: 'the v4 world'});
        await sh(`const h=[...W.cards.values()].find(c=>c.data.members?.some(m=>m.id==='quote')); W.openCard(h); return 1`);
        const r = await sh(`await sleep(800); return rect(W.cards.get('quote'))`);
        await S.input.click(r.cx, r.y + 60);
        const v = await S.waitFor(async () => {
            const x = await views();
            return x.length ? x : null;
        }, {what: 'the viewer'});
        assert(v[0] === 'http://127.0.0.1:18796/?viewer=1#view=quote', JSON.stringify(v));
        await S.waitFor(() => fake.posts.find(p => p.path === '/card/touch' && p.body.id === 'quote') ?? null, {what: '/card/touch'});
    });

    await check('tiles show their pictures from the Stage\'s own files (an image, a PDF\'s first page, a gallery\'s first)', async () => {
        await sh(`W.open(); return 1`);
        await S.waitFor(() => sh(`return W.state === 'open' && !!W._lensPlaces`), {what: 'the v4 world'});
        await sh(`for (const h of W._lensPlaces.found) W._expandedHubs.add(h.id); W.relayout(0); return 1`);
        const r = await S.waitFor(() => sh(`const c = id => W.cards.get(id)?.hasPic; return c('shot') && c('quote') && c('pics') ? true : null`),
            {what: 'the pictures'});
        assert(r, 'no pictures');
        const got = fake.requests.filter(q => q.startsWith('GET /media/')).map(q => q.slice(4)).sort();
        assert(JSON.stringify(got) === JSON.stringify(['/media/a.png', '/media/quote-thumb.png', '/media/shot.png']), JSON.stringify(got));
        await sh(`await W.flyToRegion?.('found'); await sleep(900); return 1`);
        S.screenshot('viewer-tiles');
    });

    await check('the memory map: its place in the world, a tap opens it in the Stage\'s viewer', async () => {
        await sh(`globalThis.__views = []; W.open(); return 1`);
        const r = await S.waitFor(() => sh(`if (!W._memoryActor?.geom) return null;
            await W.flyToRegion('memory'); await sleep(800); return rect(W._memoryActor.zoneButtons.get('mind'))`), {what: 'the memory zone'});
        await S.input.click(r.cx, r.cy);
        const v = await S.waitFor(async () => {
            const x = await views();
            return x.length ? x : null;
        }, {what: 'the memory map'});
        assert(v[0] === 'http://127.0.0.1:18796/?viewer=1&memory-zone=mind#view=@memory', JSON.stringify(v));
    });

    await check('the Stage\'s "go" with a view, and an answer with one, open the viewer at that item and page', async () => {
        await sh(`globalThis.__views = []; return 1`);
        fake.event('go', {target: 'pics:1', view: 0, at: Date.now()});
        fake.event('answer', {asked: 'show the quote', say: 'Here is the second page.', client: 'stage-os', go: 'quote', view: 2, at: Date.now()});
        const v = await S.waitFor(async () => {
            const x = await views();
            return x.length >= 2 ? x : null;
        }, {what: 'two viewers'});
        assert(v[0] === 'http://127.0.0.1:18796/?viewer=1#view=pics:1&page=0' && v[1] === 'http://127.0.0.1:18796/?viewer=1#view=quote&page=2',
            JSON.stringify(v));
    });

    await check('the real window: borderless, the Stage\'s page in it; it closes when the page closes it', async () => {
        await sh(`W.open(); return 1`);
        await S.waitFor(()=>sh(`return W.state==='open'`),{what:'canvas before viewer'});
        await sh(`E.viewer.launch = url => E.viewer._spawn(url); E.viewer.open('quote'); return 1`);
        const w = await S.waitFor(() => sh(`const w = global.get_window_actors().map(a => a.meta_window)
            .find(w => w.get_wm_class() === 'stage-os-viewer' || w.get_gtk_application_id?.() === 'stage-os-viewer' || w.get_title() === 'Stage viewer');
            return w && W.state==='closed' && E.applicationPlaces.active ? {title: w.get_title(), cls: w.get_wm_class(), decorated: w.decorated, w: w.get_frame_rect().width} : null`),
        {what: 'the viewer window', timeout: 30000});
        assert(w.decorated === false, JSON.stringify(w));
        // the page is asked for as Stage OS: "StageOS/<version>" in the user agent (18 Dec, so the Stage can show its
        // page only to Stage OS)
        const version = JSON.parse((await import('node:fs')).readFileSync(new URL('../extension/metadata.json', import.meta.url), 'utf8'))['version-name'];
        const page = fake.agents.filter(([u]) => /viewer=1/.test(u)).at(-1);
        assert(page && page[1].includes(`StageOS/${version}`), JSON.stringify(page));
        S.screenshot('viewer-window');
        await S.waitFor(() => sh(`return !global.get_window_actors().some(a => a.meta_window.get_title() === 'Stage viewer') && !E.viewer.open_`),
            {what: 'closed by the page', timeout: 20000});
    });

    await check('the real memory viewer passes the selected zone and the light theme to the Stage map', async () => {
        await sh(`E._settings.set_string('theme','light'); await sleep(250); E.viewer.openMemory({zone:'docs'}); return 1`);
        await S.waitFor(() => fake.requests.includes('GET /memory-opened?zone=docs&theme=light'),
            {what:'the Stage map focused on documents',timeout:30000});
        await S.waitFor(() => sh(`return !E.viewer.open_`), {what:'the memory viewer closed',timeout:20000});
        await sh(`E._settings.set_string('theme','dark'); return 1`);
    });

    await check('no errors from the extension in the shell log', async () => {
        const lines = S.log().split('\n');
        const bad = [];
        lines.forEach((l, i) => {
            if (!/JS ERROR|Error|Gjs-CRITICAL/.test(l)) return;
            const stack = [];
            for (let j = i + 1; j < lines.length && /^(== Stack trace|#\d|\S*@(file|resource):)/.test(lines[j]); j++)
                stack.push(lines[j]);
            if ([l, ...stack].some(x => x.includes(UUID))) bad.push(l);
        });
        assert(!bad.length, bad.slice(0, 5).join('\n'));
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await fake.close();
    if (!keep) S.stop();
    process.exit(failed ? 1 : 0);
}

main().catch(e => {
    console.error(e);
    if (!keep) S.stop();
    process.exit(2);
});
