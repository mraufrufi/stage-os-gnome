// Mantiq in the world, end to end in the headless GNOME Shell with real clicks and keys: Stage OS as one screen of
// the Stage. Every Stage card in its place by the Stage's rules (Needs you, In motion beside the windows, Today,
// Found for you, the Map with its lines, Projects, pinned headings), old cards as dots that grow back, importance
// borders and amber only for what needs the owner; a tap flies to the card and the Stage hears it; a card's button sends
// its words to Mantiq; live changes; quiet when the Stage is not there.
//
// Safety: the headless session reads a fake Stage (test/fake-stage.mjs, port 18796), never the real one. The fake
// Stage checks every POST as the real one does (the page's Origin and x-stage) and records it.
// Run: node test/e2e-mantiq.mjs [--keep]
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';

const UUID = 'stage-world@invoxity.com';
const keep = process.argv.includes('--keep');
const {KEY} = S;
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
const now = Date.now();
const today = h => new Date(new Date().setHours(h, 0, 0, 0)).toISOString();
const CARDS = [
    {id: 'standby-remote', status: 'needs-you', kind: 'task', importance: 'high', title: 'z1 reachable anywhere',
        lines: ['z1 still allows SSH passwords: turn them off before the tunnel goes live'], updatedAt: now - 40 * 60e3,
        createdAt: now - 40 * 60e3, actions: [{label: 'Turn them off', say: 'turn off ssh passwords on z1'}]},
    {id: 'assistant-health', status: 'needs-you', kind: 'status', title: 'Assistant needs a fix',
        lines: ['Calendar does not load: re-run the mail connector', 'Phone address does not answer'],
        updatedAt: now - 5 * 60e3, createdAt: now - 5 * 60e3},
    {id: 'build-stage', status: 'working', kind: 'timeline', title: 'Stage OS build', project: 'Stage OS',
        importance: 'urgent', progress: 60, steps: [{label: 'World', state: 'done'}, {label: 'Cards', state: 'now'}],
        createdAt: now - 60e3, updatedAt: now - 60e3},
    {id: 'call-ali', kind: 'reminder', title: 'Call Ali', at: today(23), createdAt: now},
    {id: 'pics', kind: 'gallery', title: 'Lahore pictures', media: [{src: '/media/a.jpg'}], createdAt: now - 30e3, updatedAt: now - 30e3},
    {id: 'old-note', kind: 'note', title: 'An old note', updatedAt: now - 30 * 3600e3, createdAt: now - 30 * 3600e3},
    {id: 'pseb', kind: 'task', status: 'waiting', title: 'PSEB quote', project: 'PSEB', links: [{to: 'invoice', label: 'needs'}],
        createdAt: now, updatedAt: now},
    {id: 'invoice', kind: 'task', status: 'waiting', title: 'Invoice', project: 'PSEB', createdAt: now, updatedAt: now},
    {id: 'brief', kind: 'note', title: 'Morning brief', pin: true, createdAt: now},
];
const DECISIONS = [{id: 'iv-7', title: 'Invoverse: approve the PSEB quote', detail: 'Send it today?', simple: true, at: now - 2 * 60e3}];   // simple: Approve at once (lib/decisions.js)
const view = () => sh(`return {state: W.state, cards: [...W.cards.values()].map(c => ({id: c.cardId, title: c.title,
    region: W.layout?.tiles['card:' + c.cardId]?.region, mapped: c.mapped, cls: c.get_style_class_name()})),
    dots: [...W.cardDots.keys()],
    needs: W.groups.find(g => g.id === 'needs') ? W.regions.get('needs')?._label.text + ' ' + W.regions.get('needs')?._count.text : null,
    places: W.groups.map(g => g.id), line: W._mantiq.visible ? W._mantiq.text : null, lineCls: W._mantiq.style_class,
    needsCount: W._top._count.needs._num.text, needsAmber: W._top._count.needs.has_style_class_name('amber'),
    now: W._top.now.visible ? W._top.now.get_children().map(a => a.text ?? a.get_children().map(c => c.text).join(' ')).join(' ') : null}`);
const openWorld = async () => {
    await sh(`W.open(); return 1`);
    await S.waitFor(() => sh(`return W.state === 'open'`), {what: 'the world open'});
};
const region = (v, id) => v.cards.find(c => c.id === id)?.region;

async function main() {
    const fake = await startFakeStage();
    // a launcher named as the owner's Stage launcher, in the headless session only (its command does nothing)
    mkdirSync(join(S.RUN, 'data', 'applications'), {recursive: true});
    writeFileSync(join(S.RUN, 'data', 'applications', 'assistant-stage.desktop'),
        '[Desktop Entry]\nType=Application\nName=Assistant\nExec=true\n');
    S.start();
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.chip && E.stage)`), {timeout: 20000, what: 'Stage OS on'});
    await S.waitFor(() => sh(`return E.stage.online`), {timeout: 15000, what: 'reading the fake Stage'});
    S.launch('gnome-clocks');
    await S.waitFor(() => sh(`return global.get_window_actors().some(a => a.meta_window.get_title() === 'Clocks')`),
        {timeout: 15000, what: 'Clocks open'});
    await sh(`globalThis.__opened = []; E.stageOpener = (id, hash) => globalThis.__opened.push(hash ?? id); return 1`);

    await check('Stage OS is one screen of the Stage: /events?screen=stage-os, one stream for the chip and the world', async () => {
        assert(fake.screens.length === 1 && /screen=stage-os/.test(fake.screens[0]), JSON.stringify(fake.screens));
    });

    await check('v4 places: decisions lead Needs you, active work stays in motion, references live in hubs', async () => {
        fake.set({cards: CARDS, decisions: DECISIONS, busy: false});
        await S.waitFor(() => sh(`return E.chip.summary.needsYou() === 3`), {what: 'the chip reading 3'});
        await openWorld();
        const v = await S.waitFor(async () => {
            const x = await view();
            return x.cards.length >= 9 ? x : null;
        }, {what: 'the Stage in the world'});
        const needs = v.cards.filter(c => c.region === 'needs').map(c => c.id);
        // the Stage's order: a needs-you card without an importance counts as high, so the newer one leads
        assert(needs.join() === 'dec/iv-7,assistant-health,standby-remote', `needs: ${needs}`);
        assert(region(v, 'build-stage') === 'motion' && region(v, 'call-ali') === 'today'
            && region(v, 'pseb') === 'motion' && region(v, 'invoice') === 'motion', JSON.stringify(v.cards));
        const hubs = await sh(`return {found:W._lensPlaces.found.flatMap(h=>h.members.map(c=>c.id)),
            library:W._lensPlaces.library.flatMap(h=>h.members.map(c=>c.id)),projects:W._lensPlaces.projects.map(h=>h.title)};`);
        assert(hubs.found.includes('pics') && hubs.library.includes('old-note') && hubs.library.includes('brief') &&
            hubs.projects.includes('PSEB') && hubs.projects.includes('Stage OS'), JSON.stringify(hubs));
        assert(!v.places.includes('map') && !v.places.includes('pinned'), JSON.stringify(v.places));
        const appPlace = await sh(`return W.groups.find(g => g.application && g.windows.some(w=>w.get_title()==='Clocks'))?.id`);
        assert(appPlace?.startsWith('app:'), `Clocks has no application place: ${appPlace}`);
        const cls = id => v.cards.find(c => c.id === id).cls;
        assert(/amber/.test(cls('standby-remote')) && !/amber/.test(cls('build-stage')) && /imp-urgent/.test(cls('build-stage')),
            `${cls('standby-remote')} / ${cls('build-stage')}`);
        assert(/^NEEDS YOU\s+3$/.test(v.needs), `the place: ${v.needs}`);
        await sh(`W.flyHome?.(); await sleep(900); return 1`);
        S.screenshot('mantiq-world');
    });

    await check('a tap on a card flies to it; the Stage hears it was opened (as from its page)', async () => {
        await openWorld();
        const r = await sh(`await W.flyToRegion?.('motion'); await sleep(800); return rect(W.cards.get('build-stage'))`);
        const k0 = await sh(`return W.cam.k`);
        await S.input.click(r.cx, r.y + 40);
        await S.waitFor(() => sh(`return W._expandedCard === 'build-stage' && !W._anim`), {what: 'the complete card open'});
        assert((await sh(`return W.state`)) === 'open', 'the world closed');
        const touch = await S.waitFor(() => fake.posts.find(p => p.path === '/card/touch') ?? null, {what: '/card/touch'});
        assert(touch.ok && touch.body.id === 'build-stage', JSON.stringify(touch));
    });

    await check('a card\'s button sends its words to Mantiq: POST /say {text, client: stage-os} with the page\'s headers', async () => {
        await openWorld();
        const r = await sh(`await W.flyToRegion?.('needs'); await sleep(800); return rect(W.cards.get('standby-remote').buttons[0])`);
        await S.input.click(r.cx, r.cy);
        const say = await S.waitFor(() => fake.posts.find(p => p.path === '/say') ?? null, {what: '/say'});
        assert(say.ok && say.body.text === 'turn off ssh passwords on z1' && say.body.client === 'stage-os'
            && say.origin === 'http://127.0.0.1:18796' && say.xstage === '1', JSON.stringify(say));
    });

    await check('an old reference lives in its Library hub; opening the hub makes its card reachable', async () => {
        await openWorld();
        const r = await sh(`await W.flyToRegion('library');
            const h=[...W.cards.values()].find(c=>c.data.members?.some(m=>m.id==='old-note'));
            W.openCard(h); await sleep(800); return rect(W.cards.get('old-note'))`);
        await S.input.click(r.cx, r.cy);
        await S.waitFor(async () => (await view()).cards.some(c => c.id === 'old-note'), {what: 'the dot grown back'});
        assert(await sh(`return W._expandedCard === 'old-note'`), 'the reference did not open');
    });

    await check('what Mantiq is doing shows over the world (the Stage\'s top row), and follows the Stage', async () => {
        await openWorld();
        let v = await view();
        // ready: no long line; the top row's needs-you number in amber (2 cards and 1 decision)
        assert(v.line === null && v.needsCount === '3' && v.needsAmber, JSON.stringify(v));
        fake.event('busy', {busy: true});
        fake.event('live', {text: 'Checking the calendar', tone: 'info', at: Date.now()});
        v = await S.waitFor(async () => {
            const x = await view();
            return x.now?.startsWith('NOW Mantiq · Checking the calendar') ? x : null;
        }, {what: 'NOW: what Mantiq is doing'});
        fake.event('busy', {busy: false});
        await S.waitFor(async () => (await view()).now === null, {what: 'NOW gone when he is done'});
    });

    await check('a card answered on the Stage leaves Needs you; a new one arrives, while the world is open', async () => {
        await openWorld();
        fake.event('cards', CARDS.map(c => c.id === 'assistant-health' ? {...c, status: 'done'} : c));
        await S.waitFor(() => sh(`return !W._lensPlaces.needs.some(c=>c.id==='assistant-health') &&
            W._lensPlaces.library.some(h=>h.members.some(c=>c.id==='assistant-health'))`), {what: 'the answered card in Library'});
        fake.event('cards', [...CARDS, {id: 'new-one', status: 'needs-you', title: 'A new question', lines: ['Which day?'],
            createdAt: Date.now()}]);
        await S.waitFor(async () => region(await view(), 'new-one') === 'needs', {what: 'the new card in Needs you'});
    });

    await check('the arrow keys reach the cards; Enter flies to the chosen one', async () => {
        await openWorld();
        await sh(`W._selectTile(null); return 1`);
        let sel = null;
        for (let i = 0; i < 10 && !sel; i++) {
            await S.input.key(i === 0 ? KEY.Down : 0xff53 /* Right */);
            await S.sleep(150);
            sel = await sh(`const c = W._selected?.cardId; return c && !c.startsWith('n:') ? c : null`);
        }
        assert(sel, 'no card was reached by the arrows');
        const k0 = await sh(`return W.cam.k`);
        await S.input.key(KEY.Return);
        await S.waitFor(() => sh(`return W._expandedCard === ${JSON.stringify(sel)} || W._expandedHubs.has(${JSON.stringify(sel)})`),
            {what: 'the selected card or hub open'});
    });

    await check('a decision: Approve, Not now and Invoverse\'s options send /decision as the Stage\'s page does', async () => {
        fake.set({cards: CARDS, decisions: [...DECISIONS, {id: 'iv-9', title: 'Invoverse: the PSEB answer', source: 'invoverse',
            options: ['accept', 'reject'], at: now}]});
        await openWorld();
        await S.waitFor(() => sh(`return !!W.cards.get('dec/iv-9')`), {what: 'the Invoverse decision'});
        const b = await sh(`await W.flyToRegion?.('needs'); await sleep(800);
            const btn = (id, i) => rect(W.cards.get(id).buttons[i]);
            return {approve: btn('dec/iv-7', 0), notNow: btn('dec/iv-7', 1), reject: btn('dec/iv-9', 1),
                labels: W.cards.get('dec/iv-9').buttons.map(x => x.label ?? x.get_child()?.text), eye: W.cards.get('dec/iv-9')._eye.text}`);
        assert(b.labels.join() === 'accept,reject,Not now' && b.eye.startsWith('Invoverse'), JSON.stringify(b));
        for (const at of [b.approve, b.notNow, b.reject]) {
            await S.input.click(at.cx, at.cy);
            await S.sleep(400);
        }
        const d = await S.waitFor(() => {
            const x = fake.posts.filter(p => p.path === '/decision');
            return x.length >= 3 ? x : null;
        }, {what: 'three /decision'});
        assert(JSON.stringify(d.map(x => x.body)) === JSON.stringify([{id: 'iv-7', approve: true}, {id: 'iv-7', approve: false},
            {id: 'iv-9', choice: 'reject'}]) && d.every(x => x.ok), JSON.stringify(d));
        fake.set({cards: CARDS, decisions: DECISIONS});
    });

    await check('a reminder rings on time: the Stage\'s alert is a GNOME notification from Mantiq with GNOME\'s alarm; the rung reminder is in Needs you', async () => {
        await sh(`globalThis.__rings = 0; E.ringer = () => globalThis.__rings++; return 1`);
        fake.event('cards', CARDS.map(c => c.id === 'call-ali' ? {...c, fired: true, status: 'needs-you', firedAt: Date.now()} : c));
        fake.event('alert', {title: 'Call Ali', text: 'Reminder: Call Ali'});
        const n = await S.waitFor(() => sh(`const src = Main.messageTray.getSources().find(s => s.title === 'Mantiq');
            const x = src?.notifications.find(n => n.title === 'Call Ali'); return x ? {body: x.body, rings: globalThis.__rings} : null`),
        {what: 'the notification'});
        assert(n.body === 'Reminder: Call Ali' && n.rings === 1, JSON.stringify(n));
        await openWorld();
        await S.waitFor(async () => region(await view(), 'call-ali') === 'needs', {what: 'the rung reminder in Needs you'});
        const eye = await sh(`const c=W.cards.get('call-ali');return {source:c._eye.text,state:c._status.text};`);
        assert(eye.source.startsWith('Mantiq')&&eye.state==='needs you',JSON.stringify(eye));
        fake.event('cards', CARDS);
    });

    await check('one Stage: the chip and the owner\'s Stage launcher open the Stage here (the world), never the web page', async () => {
        const r = await sh(`return rect(E.chip)`);
        await S.input.click(r.cx, r.cy);
        await S.waitFor(() => sh(`return W.state === 'open'`), {what: 'the world from the chip'}).catch(async e => {
            throw new Error(`${e.message} ${JSON.stringify(await sh(`return {state: W.state, modal: Main.modalCount, chip: rect(E.chip),
                composer: E.composer?.isOpen ?? null, menu: Main.panel.menuManager.activeMenu?.constructor.name ?? null}`))} at ${JSON.stringify(r)}`);
        });
        assert((await sh(`return globalThis.__opened.length`)) === 0, 'the browser Stage opened');
        // the owner's Stage launcher (its web app) while Stage OS is on: the world, not the web page
        // the launcher (written into the headless session before it started), activated as the bar does
        await S.waitFor(() => sh(`return !!imports.gi.Shell.AppSystem.get_default().lookup_app('assistant-stage.desktop')`),
            {what: 'the launcher known', timeout: 15000});
        await sh(`W.closeNow(); await sleep(300);
            imports.gi.Shell.AppSystem.get_default().lookup_app('assistant-stage.desktop').activate(); return 1`);
        await S.waitFor(() => sh(`return W.state === 'open'`), {what: 'the world from the launcher'});
        const none = await sh(`return E.composer.rows?.some?.(r => r.id === 'stage-browser') ?? false`);
        assert(!none && (await sh(`return globalThis.__opened.length`)) === 0, 'the web page was offered or opened');
    });

    await check('one Stage: away and back are told to the Stage (/presence), so the phone speaks and rings while the owner is away', async () => {
        const watched = await sh(`return E._idleWatch > 0`);
        assert(watched, 'no idle watch');
        await sh(`E.presence(false); await sleep(100); E.presence(true); return 1`);
        const p = await S.waitFor(() => {
            const x = fake.posts.filter(q => q.path === '/presence');
            return x.length >= 2 ? x : null;
        }, {what: 'two /presence'});
        assert(JSON.stringify(p.map(x => x.body)) === JSON.stringify([{screen: 'stage-os', visible: false}, {screen: 'stage-os', visible: true}])
            && p.every(x => x.ok), JSON.stringify(p));
    });

    await check('the Stage stays in the world with the chip hidden; when the Stage stops, its cards and line go', async () => {
        await sh(`E._settings.set_boolean('show-chip', false); await sleep(300); return 1`);
        await openWorld();
        assert((await view()).cards.length > 3, 'the cards went with the chip');
        await sh(`E._settings.set_boolean('show-chip', true); return 1`);
        await fake.close();
        const v = await S.waitFor(async () => {
            const x = await view();
            return x.cards.length === 0 && /not reached/.test(x.line ?? '') ? x : null;
        }, {what: 'cards gone, the world saying the Stage is not reached', timeout: 15000});
        assert(v.needs === null && !v.places.includes('found') && /offline/.test(v.lineCls), JSON.stringify(v));
        // the chip and asking stay in Stage OS: the world says why, nothing opens the web page
        await sh(`W.closeNow(); await sleep(300); E.chip.opener(); await sleep(600); return 1`);
        assert((await sh(`return W.state`)) !== 'closed', 'the chip did not open the world');
        await sh(`E.ask('are you there'); await sleep(300); return 1`);
        const a = await sh(`return W.answer?.say ?? null`);
        assert(/Not sent: Mantiq's Stage is not reached/.test(a ?? '') && (await sh(`return globalThis.__opened.length`)) === 0, a);
    });

    await check('off with cards in the world: no card is left behind', async () => {
        const f2 = await startFakeStage();
        f2.set({cards: CARDS, decisions: DECISIONS});
        await S.waitFor(() => sh(`return E.stage?.online && E.chip.summary.needsYou() === 3`), {timeout: 20000, what: 'back on the Stage'});
        await openWorld();
        await S.waitFor(async () => (await view()).cards.length >= 9, {what: 'the cards'});
        const r = await sh(`const {Card, CardDot} = await import('file://' + Main.extensionManager.lookup('${UUID}').path + '/world/card.js');
            const count = () => { let n = 0; const walk = a => { if (a instanceof Card || a instanceof CardDot) n++; a.get_children().forEach(walk); };
                walk(global.stage); return n; };
            const before = count();
            Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100); await sleep(300);
            const after = count(), modal = Main.modalCount;
            Main.extensionManager.enableExtension('${UUID}'); await sleep(500);
            return {before, after, modal}`);
        await f2.close();
        assert(r.before >= 10 && r.after === 0 && r.modal === 0, JSON.stringify(r));
        assert(fake.posts.every(p => p.ok), `a POST the Stage would refuse: ${JSON.stringify(fake.posts.filter(p => !p.ok))}`);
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
    if (!keep) S.stop();
    process.exit(failed ? 1 : 0);
}

main().catch(e => {
    console.error(e);
    if (!keep) S.stop();
    process.exit(2);
});
