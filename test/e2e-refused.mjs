// A refused answer is shown, never only logged (16 Dec: Approve on a 3-step decision before its explanation was read
// gets 409 from the Stage; Stage OS said "✓ Sent" and nothing happened). The fake Stage refuses as the real one does.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
const UUID = 'stage-world@invoxity.com';
const sh = body => S.shell(`const E = Main.extensionManager.lookup('${UUID}').stateObj, W = E?.world;
    const card = () => [...W.cards.values()].find(c => c.cardId === 'dec/d1');
    const approve = c => c.buttons.find(b => b.cardAction?.decision?.approve === true);
    ${body}`);
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
const WHY = 'Read the explanation (and see the plan) first.';
try {
    const fake = await startFakeStage();
    fake.answers['/decision'] = body => body?.approve ? {__status: 409, error: WHY} : {ok: true};
    S.start('1920x1080');
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.stage?.online)`), {timeout: 20000, what: 'on, reading the fake Stage'});
    fake.set({cards: [], busy: false, decisions: [{id: 'd1', title: 'Switch off the stopgap engine until fixed',
        detail: 'It invented a status report at 15:37.', explain: ['What it is', 'Why'], explained: Date.now() - 1000, at: Date.now()}]});   // read: Approve shows (lib/decisions.js)
    await sh(`await W.open('home'); return 1`);
    await S.waitFor(() => sh(`return !!card()`), {what: 'the decision card'});
    await S.sleep(1200);
    await check('Approve refused: the card says why, Approve is back and can be pressed again', async () => {
        await sh(`W.cardAction(card(), approve(card()).cardAction); return 1`);
        await S.waitFor(() => sh(`return card()._refusal.visible`), {timeout: 6000, what: 'the reason on the card'}).catch(() => {});
        const s = await sh(`const c = card(), b = approve(c); return {why: c._refusal.visible && c._refusal.text, label: b.get_child().text, reactive: b.reactive}`);
        assert(s.why === WHY && s.label === 'Approve' && s.reactive, JSON.stringify(s));
        S.screenshot('refused-approve');
        await sh(`W.cardAction(card(), approve(card()).cardAction); return 1`); await S.sleep(800);
        const n = fake.posts.filter(p => p.path === '/decision' && p.body?.approve === true).length;
        assert(n === 2, `pressed twice, sent ${n}`);
    });
    await check('when the Stage changes the decision (its plan seen), the reason goes', async () => {
        fake.set({decisions: [{...fake.snapshot().decisions[0], planSeen: Date.now()}]}); await S.sleep(1500);
        assert(!(await sh(`return card()._refusal.visible`)), 'still shown');
    });
    await check('Not now still goes through and shows "✓ Sent"', async () => {
        await sh(`W.cardAction(card(), card().buttons.find(b => b.cardAction?.decision?.approve === false).cardAction); return 1`); await S.sleep(800);
        const s = await sh(`return {sent: card().buttons.find(b => b.cardAction?.decision?.approve === false).get_child().text, why: card()._refusal.visible}`);
        assert(s.sent === '✓ Sent' && !s.why && fake.posts.some(p => p.path === '/decision' && p.body?.approve === false), JSON.stringify(s));
    });
    await check('no extension errors', async () => {const e = S.log().split('\n').filter(l => /JS ERROR|Gjs-CRITICAL/.test(l)); assert(!e.length, e.slice(0, 8).join('\n'));});
} finally {
    S.stop?.();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
