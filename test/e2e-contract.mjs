// Stage contract v1, group A (17 Dec), in the nested session against the fake Stage: a decision in 3 steps by
// Mantiq's shared rules, another rules version opening the Stage's viewer, and "While you were away" with one marker
// for every screen. Never the real Stage.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
const UUID = 'stage-world@invoxity.com';
const sh = body => S.shell(`const E = Main.extensionManager.lookup('${UUID}').stateObj, W = E?.world;
    const card = id => [...W.cards.values()].find(c => c.cardId === id);
    const btn = (id, label) => card(id)?.buttons.find(b => b.cardAction?.label === label);
    const labels = id => card(id)?.buttons.map(b => b.cardAction?.label) ?? null;
    ${body}`);
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
const press = (id, label) => sh(`W.cardAction(card('${id}'), btn('${id}', '${label}').cardAction); return 1`);
try {
    const fake = await startFakeStage();
    const now = Date.now();
    const dec = {id: 'contract-dec', title: 'A contract decision', detail: 'Why it matters', source: 'mantiq', options: [],
        at: now, explain: ['What: a test', 'Undo: nothing to undo'], plan: 'plan-card', explained: 0, explainAsked: 0, planSeen: 0, simple: false};
    const plan = {id: 'plan-card', kind: 'note', title: 'The plan', status: 'done', lines: ['Step one'], createdAt: now, updatedAt: now};
    fake.json['/away'] = {since: now - 3600e3, seen: 0, items: [{at: now - 600e3, text: 'Mail from Ali', tone: 'ok'},
        {at: now - 300e3, text: 'Build 42 is ready', tone: 'ok'}]};
    fake.json['/api/licence'] = {licensed: true, plan: 'owner', until: null, contract: 1};
    fake.set({contract: 1, shared: {decide: '1.1'}, awaySeen: 0, cards: [plan], decisions: [dec], busy: false});
    S.start('1920x1080');
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.stage?.online)`), {timeout: 20000, what: 'on, reading the fake Stage'});
    await sh(`globalThis.__views = []; E.viewer.launch = u => __views.push(u); await W.open('home'); return 1`);
    await S.waitFor(() => sh(`return !!card('dec/contract-dec')`), {what: 'the decision card'});
    await S.sleep(1200);

    await check('the licence switch is on and Mantiq is licensed', async () => {
        const s = await sh(`return {on: E._settings.get_boolean('mantiq-licence'), state: E._mantiq?.state}`);
        assert(s.on && s.state === 'licensed', JSON.stringify(s));
    });
    await check('step 1: Read the explanation, no Approve yet, the rail shows the 3 steps', async () => {
        const l = await sh(`return labels('dec/contract-dec')`);
        assert(JSON.stringify(l) === JSON.stringify(['Read why', 'Not now', 'I have a question']), JSON.stringify(l));
        const rail = await sh(`return card('dec/contract-dec').data.steps.map(s => s.label + ':' + s.state)`);
        assert(rail.join() === 'Explanation:now,Plan:next,Decide:next', rail.join());
        S.screenshot('contract-step1');
        await press('dec/contract-dec', 'Read why'); await S.sleep(600);
        const p = fake.posts.find(p => p.path === '/decision/step');
        assert(p?.ok && p.body.id === 'contract-dec' && p.body.step === 'explain', JSON.stringify(p));
    });
    await check('step 2: explained, the lines show and See the plan flies to the plan card', async () => {
        fake.set({decisions: [{...dec, explained: Date.now()}]}); await S.sleep(1200);
        const s = await sh(`return {l: labels('dec/contract-dec'), lines: card('dec/contract-dec').data.lines}`);
        assert(s.l[0] === 'See the plan' && !s.l.includes('Approve') && s.lines.join('|') === 'What: a test|Undo: nothing to undo', JSON.stringify(s));
        await press('dec/contract-dec', 'See the plan'); await S.sleep(1200);
        const p = fake.posts.filter(p => p.path === '/decision/step').pop();
        assert(p.body.step === 'plan', JSON.stringify(p.body));
    });
    await check('step 3: plan seen, Approve goes to /decision', async () => {
        fake.set({decisions: [{...dec, explained: Date.now(), planSeen: Date.now()}]}); await S.sleep(1200);
        await sh(`await W.open('home'); return 1`); await S.sleep(900);
        const l = await sh(`return labels('dec/contract-dec')`);
        assert(l[0] === 'Approve', JSON.stringify(l));
        S.screenshot('contract-ready');
        await press('dec/contract-dec', 'Approve'); await S.sleep(600);
        assert(fake.posts.some(p => p.path === '/decision' && p.body?.approve === true && p.body.id === 'contract-dec'), 'no /decision');
    });
    await check('I have a question opens the words line with its words, nothing sent', async () => {
        const n = fake.posts.length;
        await press('dec/contract-dec', 'I have a question'); await S.sleep(800);
        const t = await sh(`return E.composer.text`);
        assert(t === 'Question about A contract decision: ' && fake.posts.length === n, `${JSON.stringify(t)} ${fake.posts.length - n}`);
        await sh(`E.composer.close(); return 1`); await S.sleep(400);
    });
    await check('without lines Explain asks Mantiq as Stage OS', async () => {
        fake.set({decisions: [{...dec, id: 'd2', explain: []}]}); await sh(`await W.open('home'); return 1`); await S.sleep(1200);
        await press('dec/d2', 'Explain'); await S.sleep(600);
        const p = fake.posts.find(p => p.path === '/decision/explain');
        assert(p?.ok && p.body.id === 'd2' && p.body.client === 'stage-os', JSON.stringify(p));
    });
    await check('another rules version: Open on the Stage, in its viewer', async () => {
        fake.set({shared: {decide: '2.0'}, decisions: [dec]}); await S.sleep(1200);
        const l = await sh(`return labels('dec/contract-dec')`);
        assert(l[0] === 'Open on the Stage' && !l.includes('Approve'), JSON.stringify(l));
        await press('dec/contract-dec', 'Open on the Stage'); await S.sleep(600);
        const v = await sh(`return __views`);
        assert(v.some(u => u.endsWith('#view=@decision/contract-dec')), JSON.stringify(v));
        fake.set({shared: {decide: '1.1'}});
    });
    await check('While you were away leads Today; Got it marks it seen for every screen', async () => {
        await sh(`E._refreshAway(true); return 1`); await S.sleep(1500);
        await sh(`W.open('home'); return 1`); await S.sleep(1200);
        await S.waitFor(() => sh(`return !!card('@away')`), {what: 'the away card'});
        const s = await sh(`return {t: card('@away').data.title, lines: card('@away').data.lines, l: labels('@away')}`);
        assert(s.t === 'While you were away' && s.lines.length === 2 && /Mail from Ali$/.test(s.lines[0]) && s.l.join() === 'Got it', JSON.stringify(s));
        await sh(`W.flyToCard('@away'); return 1`); await S.sleep(1500);
        S.screenshot('contract-away');
        await press('@away', 'Got it'); await S.sleep(800);
        assert(fake.posts.some(p => p.path === '/away/seen' && p.ok && p.body.at > now), 'no /away/seen');
        assert(!(await sh(`return !!card('@away')`)), 'still shown');
    });
    await check('seen on another screen: the card goes here too', async () => {
        fake.json['/away'] = {since: now, seen: 0, items: [{at: Date.now(), text: 'Something new', tone: 'ok'}]};
        await sh(`E._refreshAway(true); return 1`); await S.sleep(1500);
        await S.waitFor(() => sh(`return !!card('@away')`), {what: 'the away card again'});
        fake.event('seen', {at: Date.now() + 1000}); await S.sleep(1200);
        assert(!(await sh(`return !!card('@away')`)), 'still shown');
    });
    await check('no extension errors', async () => {const e = S.log().split('\n').filter(l => /JS ERROR|Gjs-CRITICAL/.test(l)); assert(!e.length, e.slice(0, 8).join('\n'));});
} finally {
    S.stop?.();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
