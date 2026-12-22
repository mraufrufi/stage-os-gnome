// Settings with Mantiq 0.10.6 (Rust), 21 Dec: three things seen with Stage OS 1.2.27.
//  1. AI engines › Answers through: pressing API sent nothing (Mantiq never had the change).
//  2. Mantiq lost its licence: Settings › Licence kept the licensed page (Status Active, Check now, Beta testing)
//     instead of the key box, so the key could not be entered.
//  3. One press of Check now sent 9 licence checks in 3 seconds.
// The fake Stage answers as mantiqd does (crates/mantiq-core/src/settings.rs, engines.rs): its schema, its rev, and
// the 'licence' and 'settings' events after a save or a check. In the headless GNOME Shell; never the real Stage.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
import {createHash} from 'node:crypto';

const assert = (v, m) => {if (!v) throw new Error(m);};
let passed = 0, failed = 0;
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
const sh = body => S.shell(`const E = ext, W = world, P = W._top.settingsPanel, sleep = ms => new Promise(r => setTimeout(r, ms));
    const walk = (a, f, out = []) => {if (f(a)) out.push(a); for (const c of a.get_children?.() ?? []) walk(c, f, out); return out;};
    const texts = a => walk(a, x => (x instanceof imports.gi.St.Label || x instanceof imports.gi.St.Button) && x.visible && x.mapped)
        .map(x => (x instanceof imports.gi.St.Button ? x.label : x.text)).filter(Boolean);
    const named = n => walk(P, x => x.accessible_name === n && x.mapped)[0];
    const rect = a => {const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {cx: x + w / 2, cy: y + h / 2};};
    ${body}`);
const click = async name => {
    const r = await sh(`const b = named(${JSON.stringify(name)}); if (!b) throw new Error('no ' + ${JSON.stringify(name)}); P.revealNav(b); await sleep(150); return rect(b)`);
    await S.input.click(r.cx, r.cy);
};
const body = () => sh(`return texts(P._body)`);

// ---- Mantiq 0.10.6's schema, as build_schema() writes it ----
const state = {licensed: true, mode: 'subscription', line: 'Active. Updates until 2027-12-17.'};
const rev = sections => createHash('sha256').update(JSON.stringify(sections)).digest('hex').slice(0, 12);
const MODES = [['subscription', 'A plan you pay for (Claude or ChatGPT)'], ['apikey', 'An API key']];
function engines() {
    const out = [{path: 'engines.main.status', type: 'info', label: 'Main engine', value: 'Claude · Answering'},
        {path: 'engines.main.mode', type: 'choice', label: 'Answers through', value: state.mode, options: MODES}];
    if (state.mode === 'subscription') {
        out.push({path: 'engines.main.subscription', type: 'choice', label: 'Plan', value: 'claude-code', options: [['claude-code', 'Claude'], ['codex', 'ChatGPT']]},
            {path: 'engines.main.signin.status', type: 'info', label: 'Sign-in', value: 'Signed in.'},
            {path: 'signin.start', type: 'action', label: 'Sign in', run: '/api/settings/run', id: 'signin', line: 'Opens the sign-in page.'});
    } else {
        out.push({path: 'engines.main.provider', type: 'choice', label: 'Provider', value: 'anthropic', options: [['anthropic', 'Anthropic'], ['deepseek', 'DeepSeek'], ['openai', 'OpenAI'], ['groq', 'Groq']]},
            {path: 'engines.key.anthropic', type: 'secret', label: 'Anthropic key', set: false, save: '/settings/save', line: 'Kept on this computer only; never shown again.'},
            {path: 'engines.main.model', type: 'text', label: 'Model', value: '', line: 'The model\'s name at that provider.'});
    }
    out.push({path: 'engines.second.on', type: 'toggle', label: 'Second engine', value: false, line: 'Answers at once when the main engine can\'t.'});
    return out;
}
function schema() {
    const sections = !state.licensed ? [{id: 'licence', title: 'Licence', line: 'Enter your Mantiq licence key to turn Mantiq on.', fields: [
        {path: 'licence.status', type: 'info', label: 'Status', value: state.line},
        {path: 'licence.key', type: 'secret', label: 'Licence key', set: false, save: '/licence/activate', line: 'From your account at account.invoxity.com.'},
        {path: 'licence.version', type: 'info', label: 'Mantiq version', value: '0.10.6-beta'},
        {path: 'licence.get', type: 'action', label: 'Get Mantiq', opens: 'https://account.invoxity.com/app/mantiq'}]}]
        : [{id: 'engines', title: 'AI engines', line: 'Which engine answers you, and the one that answers when it can\'t.', fields: engines()},
            {id: 'voice', title: 'Voice', line: 'How Mantiq speaks.', fields: [{path: 'watch.tellMe', type: 'toggle', label: 'Say important news out loud', value: true}]},
            {id: 'licence', title: 'Licence', fields: [
                {path: 'licence.status', type: 'info', label: 'Status', value: state.line},
                {path: 'licence.version', type: 'info', label: 'Mantiq version', value: '0.10.6-beta'},
                {path: 'licence.check', type: 'action', label: 'Check now', run: '/api/settings/run', id: 'licence-check'},
                {path: 'updates.beta', type: 'toggle', label: 'Beta testing', value: false, line: 'Get new Mantiq versions before everyone else.'},
                {path: 'licence.remove', type: 'action', label: 'Remove the key from this computer', run: '/api/settings/run', id: 'licence-remove'},
                {path: 'licence.manage', type: 'action', label: 'Manage your licence', opens: 'https://account.invoxity.com/account'}]}];
    return {contract: '1.5', sections, rev: rev(sections)};
}
const licence = () => (state.licensed ? {licensed: true, plan: 'licence', until: '2027-12-17', status: 'active', line: state.line, contract: 1, version: '0.10.6-beta'}
    : {licensed: false, plan: null, until: null, status: 'refused', line: state.line, contract: 1});
// what mantiqd sends after a change: 'licence' (its view) and 'settings' {rev}
const changed = () => {fake.event('licence', licence()); fake.event('settings', {rev: schema().rev});};

const fake = await startFakeStage();
fake.json['/api/licence'] = () => licence();
fake.json['/api/settings/schema'] = () => schema();
fake.answers['/settings/save'] = b => {
    if (b.path === 'engines.main.mode') {state.mode = b.value; setTimeout(changed, 20);}
    return {ok: true};
};
let checks = 0;
const runAnswer = b => {
    if (b.id !== 'licence-check') return {ok: true, line: 'Done.'};
    checks++;
    // the shop takes its time; mantiqd sends 'licence' and 'settings' after it
    return new Promise(r => setTimeout(() => {changed(); r({ok: state.licensed, line: state.line});}, 4000));
};
fake.answers['/api/settings/run'] = runAnswer;
fake.set({contract: 1, settingsRev: schema().rev, licensed: true, cards: [], decisions: [], busy: false});

try {
    S.start('1920x1080');
    await S.waitFor(() => S.shell('return !!(ext.stage?.online && ext.takeover?.applied && ext._mantiq?.state === "licensed")'),
        {timeout: 30000, what: 'on, licensed by the fake Stage'});
    await sh(`globalThis.__opened = []; P._opts.openUri = u => __opened.push(u); await W.open(); await sleep(600); W._top.showSettings('places'); return 1`);
    await S.waitFor(async () => (await sh(`return P._navButtons.has('m:engines')`)), {what: 'Mantiq\'s sections in the side list'});

    await check('1. Answers through › API (a real click): /settings/save {engines.main.mode: apikey}, then the provider and key rows', async () => {
        await click('AI engines');
        await S.waitFor(async () => (await body()).includes('Answers through'), {what: 'AI engines'});
        S.screenshot('rust-engines-before');
        const before = fake.posts.length;
        await click('Answers through: API');
        await S.waitFor(() => fake.posts.slice(before).some(p => p.path === '/settings/save'), {what: 'the save', timeout: 4000});
        const p = fake.posts.slice(before).find(x => x.path === '/settings/save');
        assert(p.ok && p.body.path === 'engines.main.mode' && p.body.value === 'apikey', JSON.stringify(p));
        await S.waitFor(async () => (await body()).includes('Anthropic key'), {what: 'the key row'});
        S.screenshot('rust-engines-apikey');
    });

    await check('1b. the cursor left in the side list\'s search box: Answers through › Subscription still draws Mantiq\'s new rows', async () => {
        await sh(`P._find.grab_key_focus(); return 1`);
        await click('Answers through: Subscription');
        await S.waitFor(async () => {const t = await body(); return t.includes('Plan') && !t.includes('Anthropic key');}, {what: 'the plan rows', timeout: 5000});
        const t = await sh(`return {focus: global.stage.key_focus === P._find.clutter_text, mode: P._vals.get('engines.main.mode')}`);
        assert(t.mode === 'subscription', JSON.stringify(t));
    });

    await check('1c. two slow requests on their way (voice clips, a check Mantiq is still asking the shop about): a choice still goes at once', async () => {
        fake.answers['/tts'] = () => new Promise(r => setTimeout(() => r({ok: true}), 6000));
        fake.answers['/api/settings/run'] = b => b.id === 'slow' ? new Promise(r => setTimeout(() => r({ok: true, line: 'Done.'}), 6000)) : runAnswer(b);
        await sh(`const st = E._stage; for (const t of ['a', 'b', 'c']) st.post('/tts', {text: t}).catch(() => {});
            st.post('/api/settings/run', {id: 'slow'}).catch(() => {}); st.post('/api/settings/run', {id: 'slow'}).catch(() => {}); return 1`);
        await S.sleep(300);
        const before = fake.posts.length, t0 = Date.now();
        await click('Answers through: API');
        await S.waitFor(() => fake.posts.slice(before).some(p => p.path === '/settings/save'), {what: 'the save', timeout: 8000});
        const ms = Date.now() - t0;
        assert(ms < 2500, `the save waited ${ms} ms`);
        await S.waitFor(async () => (await body()).includes('Anthropic key'), {what: 'the key row'});
        await S.sleep(6000);
        fake.answers['/api/settings/run'] = runAnswer;
    });

    await check('3. one press of Check now: one request; the button is off until the answer, and presses meanwhile send nothing', async () => {
        await click('Licence');
        await S.waitFor(async () => (await body()).includes('Check now'), {what: 'Licence'});
        checks = 0;
        const before = fake.posts.length;
        await click('Check now');
        await S.sleep(200);
        const off = await sh(`const b = named('Check now'); return b ? {reactive: b.reactive, insensitive: b.has_style_pseudo_class('insensitive')} : null`);
        for (let i = 0; i < 4; i++) {await click('Check now').catch(() => {}); await S.sleep(80);}
        await sh(`named('Check now')?.emit('clicked', 1); return 1`);
        await S.sleep(4500);   // the answer, then 'licence' and 'settings'
        const runs = fake.posts.slice(before).filter(p => p.path === '/api/settings/run');
        assert(runs.length === 1 && checks === 1, `${runs.length} requests: ${JSON.stringify(runs.map(r => r.body))}`);
        assert(off && !off.reactive && off.insensitive, `while checking: ${JSON.stringify(off)}`);
        const on = await sh(`const b = named('Check now'); return b ? b.reactive : null`);
        assert(on === true, `after the answer: ${on}`);
    });

    await check('2. the licence ends (a \'licence\' event licensed:false, a new rev): Licence shows Mantiq\'s key box, not the licensed page', async () => {
        await sh(`P.show('m:licence'); return 1`);
        state.licensed = false; state.line = 'This licence key was refused by the shop.';
        fake.event('licence', licence());
        await S.sleep(300);
        fake.event('settings', {rev: schema().rev});
        await S.waitFor(async () => {const t = await body(); return t.includes('Licence key') && !t.includes('Check now') && !t.includes('Beta testing');},
            {what: 'the key box', timeout: 6000}).catch(async e => {
                throw new Error(`${e.message}: ${JSON.stringify(await sh(`return {state: E._mantiq?.state, section: P.section, rev: P._schema?.rev, secs: P._schema?.sections.map(x => x.id),
                    open: W.isOpen, loading: P._schemaLoading, again: P._schemaAgain, shown: P._mantiqShown, visible: P.visible, typing: P._typing(), body: texts(P._body).slice(0, 12)}`))} want rev ${schema().rev}`);
            });
        S.screenshot('rust-licence-lost');
        const n = await sh(`return [...P._navButtons.entries()].filter(([, b]) => b.mapped).map(([id]) => id)`);
        assert(!n.includes('m:engines') && n.includes('m:licence'), JSON.stringify(n));
    });

    await check('2b. a \'licence\' event alone (licensed:false, no settings event): the schema is read again', async () => {
        state.licensed = true; state.line = 'Active.';
        changed();
        await S.waitFor(async () => (await body()).includes('Check now'), {what: 'licensed again', timeout: 6000}).catch(async e => {
            throw new Error(`${e.message}: ${JSON.stringify(await sh(`return {state: E._mantiq?.state, section: P.section, secs: P._schema?.sections.map(x => x.id), visible: P.visible, body: texts(P._body).slice(0, 8)}`))}`);
        });
        state.licensed = false; state.line = 'No licence key on this computer.';
        fake.event('licence', licence());
        await S.waitFor(async () => (await body()).includes('Licence key'), {what: 'the key box', timeout: 6000});
    });
} finally {
    S.stop?.(); fake.close?.();
    console.log(`${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
