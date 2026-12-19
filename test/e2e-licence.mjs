// Mantiq's licence in Stage OS (the Stage contract, section 2; Mantiq's session for the owner, 16 Dec), behind the switch
// mantiq-licence (on as shipped since contract v1, 17 Dec). Against a fake /api/licence: off is as before; licensed is as before; not licensed hides every
// Mantiq part and says "Get Mantiq"; a newer contract keeps Mantiq read-only with "update needed"; the Stage away
// with a licence kept from the last day is today's quiet line; a day later it is "Get Mantiq". Never the real Stage.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
const UUID = 'stage-world@invoxity.com';
const sh = body => S.shell(`const E = Main.extensionManager.lookup('${UUID}').stateObj, W = E?.world, set = E._settings;
    const card = () => [...W.cards.values()].find(c => c.cardId === 'dec/d1');
    const look = () => ({state: E._mantiq.state, chip: !!E._chip, hint: E.takeover.bar.ask.hint.text, mic: E.takeover.bar.ask.mic.visible,
        stage: W.primaryStage, line: W._mantiq.visible ? W._mantiq.text + (W._getButton.visible ? ' · Get Mantiq' : '') : null, cards: W.isOpen ? W.cards.size : null});
    ${body}`);
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
try {
    const fake = await startFakeStage();
    let licence = {licensed: true, plan: 'owner', until: null, contract: 1};
    fake.json['/api/licence'] = () => licence;
    const reads = () => fake.requests.filter(r => r.startsWith('GET /api/licence')).length;
    S.start('1920x1080');
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.stage?.online)`), {timeout: 20000, what: 'on, reading the fake Stage'});
    fake.set({cards: [], busy: false, decisions: [{id: 'd1', title: 'Switch off the stopgap engine', detail: 'A test decision.', simple: true, at: Date.now()}]});
    // the fake Stage answers in this process: the shell call must not wait for it (S.shell blocks this process)
    const refresh = async () => {
        await sh(`E._mantiq.refresh(); return 1`); await S.sleep(1200);
        await sh(`if (W.isOpen) W.closeNow(); W.open('home'); return 1`); await S.sleep(1500);
    };

    await check('the switch off: nothing is read, everything as before', async () => {
        await sh(`set.set_boolean('mantiq-licence', false); return 1`); const before = reads(); await refresh();
        const s = await sh(`return look()`);
        assert(reads() === before && s.state === 'off' && s.chip && /Ask Mantiq/.test(s.hint) && s.mic && s.stage && !s.line && s.cards > 0, JSON.stringify({...s, reads: reads() - before}));
    });
    await check('on (as shipped since contract v1), licensed: as before', async () => {
        await sh(`set.reset('mantiq-licence'); return 1`); await refresh();
        const s = await sh(`return look()`);
        assert(reads() > 0 && s.state === 'licensed' && s.chip && s.mic && s.stage && !s.line && s.cards > 0, JSON.stringify(s));
    });
    await check('not licensed: no Mantiq parts, "Get Mantiq"; the field only searches; nothing goes to Mantiq', async () => {
        licence = {licensed: false, plan: null, until: null, contract: 1}; await refresh();
        await sh(`globalThis.__asked = E.ask('hello Mantiq'); E._composer.open('fire', 'bar'); return 1`); await S.sleep(800);
        const s = await sh(`const rows = E._composer.rows.map(r => r.kind); E._composer.close?.(); return {...look(), asked: __asked, rows}`);
        assert(s.state === 'unlicensed' && !s.chip && s.hint === 'Search apps and files' && !s.mic && !s.stage && /Get Mantiq/.test(s.line ?? '')
            && s.asked === false && !s.rows.includes('ask') && !fake.posts.some(p => p.path === '/say'), JSON.stringify(s));
        await sh(`W.closeNow(); W.open('running-apps'); return 1`); await S.sleep(1500);
        const r = await sh(`const [x, y] = W._mantiq.get_transformed_position(); return {x, y, w: W._mantiq.width, opacity: W._mantiq.opacity, mapped: W._mantiq.mapped}`);
        assert(r.y >= 0 && r.w > 100 && r.opacity === 255 && r.mapped, 'the line not seen: ' + JSON.stringify(r));
        S.screenshot('licence-unlicensed');
    });
    // the owner, 17 Dec: Stage OS's own Settings stays without Mantiq; Mantiq's section and row in it go
    await check('not licensed: Settings stays; the counts, History and Mantiq in Settings go; licensed brings them back', async () => {
        licence = {licensed: false, plan: null, until: null, contract: 1}; await refresh();
        const T = `const T = W._top, P = T.settingsPanel; return {right: T.right.visible, settings: T.settingsButton.visible,
            counts: T.counts.visible, history: T.historyButton.visible, fresh: T.fresh.visible,
            mantiqParts: [P._navButtons.get('mantiq')?.visible ?? false, ...P._fallbackParts.map(a => a.visible)], mapped: T.settingsButton.mapped}`;
        const s = await sh(T);
        assert(s.right && s.settings && s.mapped && !s.counts && !s.history && !s.fresh && s.mantiqParts.every(v => !v), JSON.stringify(s));
        await sh(`W._top.toggleSettings(); W._top.settingsPanel.show('mantiq'); return 1`); await S.sleep(600);
        const sec = await sh(`const P = W._top.settingsPanel; const r = {section: P.section, open: P.visible}; W._top.closePanels(); return r`);
        assert(sec.open && sec.section === 'places', JSON.stringify(sec));
        S.screenshot('licence-settings-only');
        licence = {licensed: true, plan: 'owner', until: null, contract: 1}; await refresh();
        const t = await sh(T);
        assert(t.settings && t.counts && t.history && t.fresh && t.mantiqParts.every(v => v), JSON.stringify(t));
    });
    await check('Mantiq back: the world goes back to Stage home, where the owner was', async () => {
        licence = {licensed: true, plan: 'owner', until: null, contract: 1};
        await sh(`E._mantiq.refresh(); return 1`); await S.sleep(1200);
        await sh(`if (W.isOpen) W.closeNow(); W.open('home'); return 1`); await S.sleep(1500);
        licence = {licensed: false, plan: null, until: null, contract: 1};
        await sh(`E._mantiq.refresh(); return 1`); await S.sleep(1500);
        const hidden = await sh(`return {state: E._mantiq.state, place: W._place}`);
        assert(hidden.state === 'unlicensed' && hidden.place === 'running-apps', JSON.stringify(hidden));
        licence = {licensed: true, plan: 'owner', until: null, contract: 1};
        await sh(`E._mantiq.refresh(); return 1`); await S.sleep(1500);
        const back = await sh(`return {state: E._mantiq.state, place: W._place, crumb: W._crumbLabel?.text ?? null}`);
        assert(back.state === 'licensed' && back.place === 'home', JSON.stringify(back));
        S.screenshot('licence-back-home');
    });
    await check('a newer contract: Mantiq read-only, "update needed"; Approve says why and nothing is sent', async () => {
        licence = {licensed: true, plan: 'owner', until: null, contract: 2}; await refresh();
        await S.waitFor(() => sh(`return !!card()`), {what: 'the decision card'});
        await sh(`const c = card(); W.cardAction(c, c.buttons.find(b => b.cardAction?.decision?.approve).cardAction); return 1`); await S.sleep(800);
        const s = await sh(`return {...look(), why: card()._refusal.visible ? card()._refusal.text : null}`);
        assert(s.state === 'too-new' && s.chip && s.stage && /update needed/.test(s.line ?? '') && /newer than this Stage OS/.test(s.why ?? '')
            && !fake.posts.some(p => p.path === '/decision'), JSON.stringify(s));
        S.screenshot('licence-too-new');
    });
    await check("licensed, the Stage away: the last answer counts, today's quiet line", async () => {
        licence = {licensed: true, plan: 'owner', until: null, contract: 1}; await refresh();
        await sh(`set.set_string('stage-url', 'http://127.0.0.1:18799'); return 1`);
        await S.waitFor(() => sh(`return !E.stage.online`), {timeout: 15000, what: 'the Stage away'});
        await refresh();
        const s = await sh(`return look()`);
        assert(s.state === 'unreachable' && s.chip && s.stage && /not reached/.test(s.line ?? ''), JSON.stringify(s));
    });
    await check('a day later, still away: "Get Mantiq"', async () => {
        await sh(`const c = JSON.parse(set.get_string('mantiq-licence-cache')); c.at -= 25 * 3600e3; set.set_string('mantiq-licence-cache', JSON.stringify(c)); return 1`);
        await refresh();
        const s = await sh(`return look()`);
        assert(s.state === 'unlicensed' && !s.chip && /Get Mantiq/.test(s.line ?? ''), JSON.stringify(s));
    });
    await check('the switch off again: everything back at once', async () => {
        await sh(`set.reset('stage-url'); set.set_boolean('mantiq-licence', false); set.reset('mantiq-licence-cache'); return 1`);
        await S.waitFor(() => sh(`return E.stage.online`), {timeout: 15000, what: 'the Stage back'});
        await refresh();
        const s = await sh(`return look()`);
        assert(s.state === 'off' && s.chip && /Ask Mantiq/.test(s.hint) && s.mic && s.stage && !s.line, JSON.stringify(s));
    });
    await sh(`set.reset('mantiq-licence'); return 1`);
    await check('no extension errors', async () => {const e = S.log().split('\n').filter(l => /JS ERROR|Gjs-CRITICAL/.test(l)); assert(!e.length, e.slice(0, 8).join('\n'));});
} finally {
    S.stop?.();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
