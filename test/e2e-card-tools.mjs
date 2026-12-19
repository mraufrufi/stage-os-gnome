// 12 Dec (the owner): "if I have to perform some action, how can I? No way to move forward or dismiss or go into detail or
// go to the application; it should be for everything". Every card: Details, Ask, the app it is about, × with Undo;
// a summary's items open the cards they list. With the fake Stage only.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';

const UUID = 'stage-world@invoxity.com';
let passed = 0, failed = 0;
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
async function check(name, fn) {
    try {await fn(); passed++; console.log(`ok   ${name}`);}
    catch (e) {failed++; console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').join('\n     ')}`);}
}
const PRE = `
    const E = Main.extensionManager.lookup('${UUID}').stateObj, W = E?.world;
    const rect = a => { const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
        return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), cx: Math.round(x + w / 2), cy: Math.round(y + h / 2)}; };
    const card = id => [...W.cards.values()].find(c => c.cardId === id || c.data?.sourceId === id);
    const tool = (id, t) => card(id)?.tools?.find(b => b.cardTool.id === t);
`;
const sh = body => S.shell(`${PRE} ${body}`);
const now = Date.now();
const CARDS = [
    {id: 'mail-needs-you', kind: 'list', source: 'mail check', title: 'Mail that needs you', status: 'needs-you', importance: 'high',
        lines: ['Apple · Your App Store Connect account has been deactivated', 'Faysal blocks Apple charge'],
        items: [{label: 'Apple'}, {label: 'Faysal blocks Apple charge'}], createdAt: now - 3600e3, updatedAt: now - 3600e3},
    {id: 'mail-apple', kind: 'note', source: 'Gmail', title: 'Apple · Your App Store Connect account has been deactivated',
        lines: ['Your account was deactivated.', 'What to do: renew the membership'], status: 'needs-you', importance: 'high',
        links: [{to: 'mail-needs-you', label: 'needs you'}], createdAt: now - 3000e3, updatedAt: now - 3000e3,
        actions: [{label: 'Draft a reply', say: 'Draft a reply to the email on card mail-apple'}]},
    {id: 'mail-faysal', kind: 'note', source: 'Gmail', title: 'Faysal blocks Apple charge', lines: ['A charge was blocked.'],
        status: 'needs-you', links: [{to: 'mail-needs-you', label: 'needs you'}], createdAt: now - 4000e3, updatedAt: now - 4000e3},
    {id: 'deploy-failed', kind: 'note', title: 'invomind-deploy run failed', status: 'needs-you', importance: 'high',
        lines: ['Run failed: https://github.com/Invoxity-Technologies/invomind-deploy/actions/runs/42'],
        createdAt: now - 600e3, updatedAt: now - 600e3},
];
const posts = (fake, path) => fake.posts.filter(p => p.path === path);
const click = async expr => {const r = await sh(`return rect(${expr})`); await S.input.click(r.cx, r.cy);};

async function main() {
    const fake = await startFakeStage();
    fake.answers['/card/remove'] = () => ({ok: true, undo: 'u-1', count: 1});
    S.start('1920x1080');
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.stage)`), {timeout: 20000, what: 'Stage OS on'});
    await S.waitFor(() => sh(`return E.stage.online`), {timeout: 15000, what: 'reading the fake Stage'});
    fake.set({cards: CARDS, decisions: [], busy: false});
    await sh(`await W.open('home'); return 1`);
    await S.waitFor(() => sh(`return W.state === 'open' && !!card('deploy-failed') && !!card('mail-needs-you')`), {what: 'cards in the world'});
    await sh(`globalThis.__opened = []; imports.gi.Gio.AppInfo.launch_default_for_uri = (u) => {__opened.push(u); return true;}; return 1`);

    await check('every card has Details, Ask, the app it is about and ×; a GitHub link opens GitHub, the mail summary Gmail', async () => {
        const t = await sh(`return ['deploy-failed','mail-needs-you'].map(id => card(id)?.tools?.map(b => b.cardTool.label))`);
        assert(t[0].join() === 'Details,Ask,Open GitHub,Remove', JSON.stringify(t));
        assert(t[1].join() === 'Details,Ask,Open Gmail,Remove', JSON.stringify(t));
        await sh(`W.cardTool(card('deploy-failed'), card('deploy-failed').tools.find(b => b.cardTool.id === 'app').cardTool); return 1`);
        const opened = await sh(`return __opened`);
        assert(opened[0] === 'https://github.com/Invoxity-Technologies/invomind-deploy/actions/runs/42', JSON.stringify(opened));
    });
    await check('Details opens the card to its items; each item opens the mail it lists, with its own actions and Back', async () => {
        await click(`tool('mail-needs-you','details')`);
        await S.waitFor(() => sh(`return W._expandedCard === card('mail-needs-you')?.cardId`), {what: 'the summary open'});
        await S.sleep(500);
        const items = await sh(`return card('mail-needs-you')._content.get_children().filter(a => a.has_style_class_name?.('stage-card-item')).map(a => Math.round(a.height))`);
        // one line each (12 Dec: a wrapped label inside a button left a tall gap under every item)
        assert(items.length === 2 && items.every(h => h > 0 && h < 80), 'items: ' + JSON.stringify(items));
        await sh(`card('mail-needs-you').onItem(0); return 1`);
        await S.sleep(400);
        const d = await sh(`const c = card('mail-needs-you'); return {drilled: c.drilled, title: c._title.text, actions: c.buttons.map(b => b.cardAction.label),
            tools: c.tools.map(b => b.cardTool.label), id: c.data.sourceId}`);
        assert(d.drilled && d.title.startsWith('Apple') && d.actions.join() === 'Draft a reply' && d.id === 'mail-apple', JSON.stringify(d));
        assert(d.tools.join() === '‹  Back,Ask,Open Gmail,Remove', JSON.stringify(d));
        S.screenshot('card-tools-drilled');
    });
    await check('the listed mail\'s own action goes to the Stage as that mail\'s, once', async () => {
        await click(`card('mail-needs-you').buttons[0]`);
        await S.waitFor(async () => posts(fake, '/say').some(p => /mail-apple/.test(p.body?.text ?? '')), {what: 'the draft asked'});
    });
    await check('× removes the listed mail (POST /card/remove), the summary comes back, and Undo restores it', async () => {
        await click(`tool('mail-needs-you','remove')`);
        await S.waitFor(async () => posts(fake, '/card/remove').some(p => p.body?.id === 'mail-apple'), {what: 'removed'});
        await S.waitFor(() => sh(`return !!W._toastActor && !card('mail-needs-you').drilled`), {what: 'the toast, back to the summary'});
        const t = await sh(`return W._toastActor.get_children().map(a => a.text ?? a.label)`);
        assert(/^Removed/.test(t[0]) && t[1] === 'Undo', JSON.stringify(t));
        S.screenshot('card-tools-toast');
        await click(`W._toastActor.get_children()[1]`);
        await S.waitFor(async () => posts(fake, '/card/restore').some(p => p.body?.undo === 'u-1'), {what: 'restored'});
    });
    await check('Ask opens the composer about the card; the words go with the card (refs)', async () => {
        await sh(`card('deploy-failed') && W.cardTool(card('deploy-failed'), {id: 'ask', label: 'Ask'}); return 1`);
        await S.waitFor(() => sh(`return E.composer.isOpen && E.composer.text.startsWith('About “invomind-deploy run failed”')`), {what: 'composer about the card'});
        await S.input.type('why did it fail');
        await S.sleep(200);
        await S.input.key(S.KEY.Return);
        await S.waitFor(async () => posts(fake, '/say').some(p => (p.body?.refs ?? []).includes('deploy-failed') && /why did it fail/.test(p.body.text)), {what: '/say with refs'});
    });
    await check('Less folds the card again', async () => {
        await sh(`W.showAnswer(null); await W.open('home'); return 1`);
        await sh(`W.cardTool(card('mail-needs-you'), {id: 'details'}); return 1`);
        await S.waitFor(() => sh(`return W._expandedCard === card('mail-needs-you')?.cardId`), {what: 'open'});
        await S.sleep(300);
        await click(`tool('mail-needs-you','less')`);
        await S.waitFor(() => sh(`return !W._expandedCard`), {what: 'folded'});
    });
    await check('no extension errors', async () => {
        const errors = S.log().split('\n').filter(l => /JS ERROR|Gjs-CRITICAL/.test(l));
        assert(!errors.length, errors.slice(0, 6).join('\n'));
    });
    console.log(`\n${passed} passed, ${failed} failed`);
    S.stop();await fake.close();
    process.exitCode = failed ? 1 : 0;
}
main().catch(async e => {console.log(e); S.stop(); process.exitCode = 1;});
