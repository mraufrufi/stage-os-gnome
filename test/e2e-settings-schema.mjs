// One Settings window (Stage contract 1.1, 17 Dec): with Mantiq, Stage OS Settings draws Mantiq's own sections from
// GET /api/settings/schema and sends each change back; without a licence key only its Licence section shows, and the
// key entered there turns Mantiq on at once. In the headless GNOME Shell with the fake Stage and Mantiq's fixtures.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
import {readFileSync} from 'node:fs';

const fx = name => JSON.parse(readFileSync(new URL(`./fixtures/contract-v1/settings-schema.${name}.json`, import.meta.url), 'utf8'));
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
    const r = await sh(`const b = named(${JSON.stringify(name)}); if (!b) throw new Error('no ' + ${JSON.stringify(name)}); P.revealNav(b); await sleep(100); return rect(b)`);
    await S.input.click(r.cx, r.cy);
};
const nav = () => sh(`return [...P._navButtons.entries()].filter(([, b]) => b.mapped).map(([id, b]) => id + ':' + b.accessible_name)`);

let licensed = fx('licensed');
const LICENSED = {licensed: true, plan: 'licence', until: '2027-12-17', status: 'active', line: 'Active.', contract: 1};
const NO_KEY = {licensed: false, plan: null, until: null, status: 'no-key', line: 'No licence key on this computer.', contract: 1};
const fake = await startFakeStage();
let lic = LICENSED, schema = () => licensed;
fake.json['/api/licence'] = () => lic;
fake.json['/api/settings/schema'] = () => schema();
fake.json['/api/engines'] = {main: {name: 'Claude Code', state: 'ok'}, second: {name: 'Off', on: false}};
// a save Mantiq takes is in its schema when it answers (Stage OS reads the schema again after a save)
fake.answers['/settings/save'] = body => {
    if (body.path === 'voice.rate') return {__status: 400, ok: false, path: body.path, error: 'Speed must be between 0.8 and 1.4.'};
    for (const sec of licensed.sections) for (const f of sec.fields) if (f.path === body.path && 'value' in f) f.value = body.value;
    return {ok: true};
};
fake.answers['/api/settings/run'] = body => body.id === 'signin'
    ? {ok: true, line: 'Sign in on the page that opened, then paste the code here.', opens: 'https://claude.ai/oauth/authorize?x=1'}
    : body.id === 'evil' ? {ok: true, line: 'x', opens: 'file:///etc/passwd'}
    : {ok: true, line: body.id === 'health' ? 'Every part of Mantiq works.' : 'Checked.'};
fake.answers['/signin/code'] = () => ({ok: true, line: 'Signed in.'});
fake.answers['/licence/activate'] = body => {
    if (body.key !== 'GOOD-KEY') return {__status: 400, ok: false, line: 'That key is not valid.'};
    lic = LICENSED; schema = () => licensed;
    setTimeout(() => {fake.event('licence', {licensed: true}); fake.event('settings', {rev: licensed.rev});}, 50);
    return {ok: true, line: 'Mantiq is on. Updates until 2027-12-17.'};
};
fake.set({contract: 1, settingsRev: licensed.rev, licensed: true, cards: [], decisions: [], busy: false});

try {
    S.start('1920x1080');
    await S.waitFor(() => S.shell('return !!(ext.stage?.online && ext.takeover?.applied && ext._mantiq?.state === "licensed")'),
        {timeout: 30000, what: 'on, licensed by the fake Stage'});
    await sh(`globalThis.__opened = []; P._opts.openUri = u => __opened.push(u); P._opts.openMantiq = s => __opened.push('stage:' + s);
        await W.open(); await sleep(600); W._top.showSettings('places'); return 1`);
    await S.waitFor(async () => (await nav()).some(n => n.startsWith('m:voice')), {what: 'Mantiq\'s sections in the side list'});

    await check('with a licence: Mantiq\'s sections in the side list, no "Mantiq\'s settings ↗" window', async () => {
        const n = await nav();
        const want = ['mantiq:AI engines', 'm:voice:Voice', 'm:mail:Mail and accounts', 'm:routines:Routines', 'm:cards:Cards', 'm:connections:Connections', 'm:health:Health', 'm:licence:Licence'];
        assert(JSON.stringify(n.slice(7)) === JSON.stringify(want), JSON.stringify(n));
        assert(await sh(`return !P._fallbackParts.some(a => a.visible)`), 'the ↗ row is still there');
        S.screenshot('settings-schema-nav');
    });

    // 18 Dec (the owner): "when we decided all settings go to the Settings page, then why this screen": a card's Sign in
    // opened Mantiq's page in the web browser
    // contract 1.4 (18 Dec): Mantiq's settings page is gone; a card's settings link always lands here
    await check('a Mantiq card\'s settings link: this Settings window at that section, an unknown one at Mantiq\'s first; never Mantiq\'s page or the browser', async () => {
        const r = await sh(`globalThis.__web = []; const opener = E.stageOpener; E.stageOpener = (id, h) => __web.push(h ?? id);
            W._top.closePanels(); await sleep(200);
            const a = E._cardAction('c1', {open: 'settings/voice'}); await sleep(400); const voice = P.visible ? P.section : null;
            W._top.closePanels(); await sleep(100);
            const b = E._cardAction('c2', {open: 'settings/not-here'}); await sleep(400); const first = P.visible ? P.section : null;
            const c = E._cardAction('c3', {open: 'settings/engine'}); await sleep(300); const engines = P.visible ? P.section : null;
            W._top.closePanels(); W._top.showSettings('places'); E.stageOpener = opener;
            return {a, voice, b, first, c, engines, web: __web, viewer: typeof E._viewer?.openSettings}`);
        assert(r.a === 'settings' && r.voice === 'm:voice' && r.b === 'settings' && r.first === 'mantiq'
            && r.c === 'settings' && r.engines === 'mantiq' && r.web.length === 0 && r.viewer === 'undefined', JSON.stringify(r));
    });
    await check('the world closed: a card\'s settings link opens it, then Settings at that section', async () => {
        await sh(`W._top.closePanels(); W.closeNow(); await sleep(800); return 1`);
        const before = await sh(`return W.isOpen`);
        await sh(`E._cardAction('c4', {open: 'settings/mail'}); return 1`);
        await S.waitFor(() => sh(`return W.isOpen && P.visible && P.section === 'm:mail'`), {what: 'Settings › Mail', timeout: 8000});
        assert(before === false, 'the world was not closed first');
        await sh(`W._top.closePanels(); W._top.showSettings('places'); return 1`);
    });
    await check('Voice: each field with its own control; "How often" (a list, the chosen one shown) while check-in is on', async () => {
        await click('Voice');
        await S.sleep(400);
        const t = await sh(`return texts(P._body)`);
        for (const w of ['I speak', 'English', 'Urdu', 'Speed', '×', 'Check in by itself', 'How often it may check in', 'Every 10 minutes'])
            assert(t.includes(w), `${w} missing: ${JSON.stringify(t)}`);
        S.screenshot('settings-schema-voice');
    });

    await check('a toggle clicked reaches /settings/save, and the field that depends on it goes', async () => {
        const before = fake.posts.length;
        await click('Check in by itself');
        await S.waitFor(() => fake.posts.slice(before).some(p => p.path === '/settings/save'), {what: 'the save'});
        const p = fake.posts.slice(before).find(x => x.path === '/settings/save');
        assert(p.ok && p.body.path === 'watch.checkIn' && p.body.value === false, JSON.stringify(p));
        await S.sleep(300);
        assert(!(await sh(`return texts(P._body)`)).includes('How often it may check in'), 'still shown');
    });

    await check('a refusal: Mantiq\'s reason under the field, the old value back', async () => {
        await click('Speed: more');
        await S.waitFor(async () => (await sh(`return texts(P._body)`)).some(x => /Speed must be/.test(x)), {what: 'the refusal'});
        const s = await sh(`return {msg: texts(P._body).find(x => /Not saved/.test(x)), value: named('Speed').text}`);
        assert(s.msg === 'Not saved: Speed must be between 0.8 and 1.4.' && s.value === '1.05', JSON.stringify(s));
        S.screenshot('settings-schema-refusal');
    });

    await check('Connections (contract 1.2): Sign in opens the page Mantiq names and shows its line; the code goes to /signin/code as {value}', async () => {
        await click('Connections');
        await S.sleep(300);
        await click('Sign in');
        await S.waitFor(async () => (await sh(`return texts(P._body)`)).includes('Sign in on the page that opened, then paste the code here.'), {what: 'the line'});
        const opened = await sh(`return __opened.slice()`);
        assert(opened.includes('https://claude.ai/oauth/authorize?x=1'), JSON.stringify(opened));
        await sh(`const e = walk(P._body, a => a instanceof imports.gi.St.Entry && a.accessible_name === 'Sign-in code')[0];
            e.text = 'abc-123'; e.clutter_text.emit('activate'); return 1`);
        await S.waitFor(() => fake.posts.some(p => p.path === '/signin/code'), {what: 'the code sent'});
        const p = fake.posts.find(p => p.path === '/signin/code');
        assert(p.body.value === 'abc-123', JSON.stringify(p.body));
        await S.waitFor(async () => (await sh(`return texts(P._body)`)).includes('Signed in.'), {what: 'Signed in.'});
    });

    await check('an action runs on Mantiq and shows its line; a page action opens with ↗', async () => {
        await click('Health');
        await S.sleep(300);
        await click('Run a health check');
        await S.waitFor(async () => (await sh(`return texts(P._body)`)).includes('Every part of Mantiq works.'), {what: 'the line'});
        assert(fake.posts.some(p => p.path === '/api/settings/run' && p.body.id === 'health'), 'no run');
        await click('Licence');
        await S.sleep(300);
        await click('Manage your licence, opens a page');
        await S.waitFor(() => sh(`return __opened.includes('https://account.invoxity.com/account')`), {what: 'the page'});
        await click('Mail and accounts');
        await S.sleep(300);
        // contract 1.4: a page action to Mantiq's settings lands in this window, never Mantiq's page
        await sh(`P.show('m:health'); await sleep(200); return 1`);
        await click('Mail and accounts');
        await S.sleep(300);
        await click('Add a mailbox, opens a page');
        await S.sleep(300);
        const r = await sh(`return {section: P.section, opened: __opened}`);
        assert(r.section === 'm:mail' && !r.opened.some(o => o.startsWith('stage:')), JSON.stringify(r));
    });

    await check('an answer with a code to copy (Mantiq 0.9.14, the ChatGPT sign-in): the line selectable, Copy puts the code on the clipboard', async () => {
        const was = fake.answers['/api/settings/run'];
        fake.answers['/api/settings/run'] = body => (body.id === 'health'
            ? {ok: true, line: 'Type the code BOPC-NMYRM on the page that opened.', copy: 'BOPC-NMYRM'} : was(body));
        try {
            await click('Health');
            await S.sleep(300);
            await click('Run a health check');
            await S.waitFor(async () => (await sh(`return texts(P._body)`)).includes('Type the code BOPC-NMYRM on the page that opened.'), {what: 'the line'});
            const r = await sh(`const b = walk(P._body, a => a.accessible_name === 'Copy BOPC-NMYRM')[0];
                const l = walk(P._body, a => a.text === 'Type the code BOPC-NMYRM on the page that opened.')[0];
                return {b: !!b && b.mapped, selectable: !!l?.clutter_text.selectable}`);
            assert(r.b && r.selectable, JSON.stringify(r));
            await click('Copy BOPC-NMYRM');
            const got = await sh(`return await new Promise(res => imports.gi.St.Clipboard.get_default().get_text(imports.gi.St.ClipboardType.CLIPBOARD, (c, t) => res(t)))`);
            assert(got === 'BOPC-NMYRM', `clipboard: ${got}`);
        } finally {
            fake.answers['/api/settings/run'] = was;
            await click('Mail and accounts');   // where the next check expects Settings to be
            await S.sleep(300);
        }
    });

    await check('a change elsewhere (the settings event with a new rev): read again and drawn', async () => {
        const reads = () => fake.requests.filter(r => r.startsWith('GET /api/settings/schema')).length;
        const n0 = reads();
        fake.event('settings', {rev: licensed.rev});   // the same rev: not read again
        await S.sleep(800);
        assert(reads() === n0, 'read again for the same rev');
        licensed = structuredClone(licensed);
        licensed.rev = 'changed-1';
        licensed.sections.find(x => x.id === 'mail').fields.find(x => x.path === 'mail.box.0').label = 'work@example.com';
        fake.event('settings', {rev: 'changed-1'});
        await S.waitFor(async () => (await sh(`return texts(P._body)`)).includes('work@example.com'), {what: 'the new mailbox'});
    });

    await check('no licence key: Mantiq off, "Mantiq needs its licence key" with Enter licence key; Settings shows only Licence', async () => {
        lic = NO_KEY; schema = () => fx('unlicensed');
        await sh(`P.close(); return 1`);
        fake.event('licence', {licensed: false});
        await S.waitFor(() => S.shell('return ext._mantiq?.state === "needs-key"'), {what: 'needs-key'});
        await sh(`await W.open(); await sleep(800); return 1`);
        const s = await sh(`return {line: W._mantiq.visible && W._mantiq.text, button: W._getButton.visible && W._getLabel.text}`);
        assert(s.line === 'Mantiq needs its licence key' && s.button === 'Enter licence key', JSON.stringify(s));
        S.screenshot('settings-schema-needs-key');
        const r = await sh(`return rect(W._getButton)`);
        await S.input.click(r.cx, r.cy);
        await S.waitFor(() => sh(`return P.visible && P.section === 'm:licence'`), {what: 'Settings › Licence'});
        const n = await nav();
        assert(JSON.stringify(n.slice(7)) === JSON.stringify(['m:licence:Licence']), JSON.stringify(n));
    });

    await check('a wrong key: Mantiq\'s line, nothing kept; the right key: Mantiq on at once, all its sections back', async () => {
        const send = key => sh(`const e = walk(P._body, x => x instanceof imports.gi.St.PasswordEntry)[0];
            e.grab_key_focus(); e.text = ${JSON.stringify(key)}; e.clutter_text.emit('activate'); return 1`);
        await send('BAD-KEY');
        await S.waitFor(async () => (await sh(`return texts(P._body)`)).includes('That key is not valid.'), {what: 'the refusal'});
        assert(await sh(`return walk(P._body, x => x instanceof imports.gi.St.PasswordEntry)[0].text === ''`), 'the key stayed in the field');
        const a = fake.posts.filter(p => p.path === '/licence/activate');
        assert(a.length === 1 && a[0].ok && a[0].body.key === 'BAD-KEY', JSON.stringify(a));
        S.screenshot('settings-schema-bad-key');
        const t0 = Date.now();
        await send('GOOD-KEY');
        await S.waitFor(() => S.shell('return ext._mantiq?.state === "licensed"'), {what: 'licensed', timeout: 8000});
        assert(Date.now() - t0 < 5000, `took ${Date.now() - t0} ms`);
        await S.waitFor(async () => (await nav()).some(n => n.startsWith('m:voice')), {what: 'Mantiq\'s sections back'});
        assert(!(await sh(`return JSON.stringify(texts(P))`)).includes('GOOD-KEY'), 'the key is shown');
    });

    await check('an older Mantiq (no schema): "Mantiq and AI", and no row to Mantiq\'s page (contract 1.4)', async () => {
        delete fake.json['/api/settings/schema'];
        await sh(`P.mantiqChanged(); return 1`);
        await S.waitFor(async () => (await nav()).includes('mantiq:Mantiq and AI'), {what: 'the old section'});
        assert(await sh(`return P._fallbackParts.length === 0`), 'a ↗ row is still there');
        assert(!(await nav()).some(n => n.startsWith('m:')), 'schema sections left');
    });
    await check('contract 1.3: AI engines comes as a plain section, drawn with the same rows as the rest; no engine reads; Sign in links land there', async () => {
        const v13 = fx('v13');
        lic = LICENSED; schema = () => v13;
        fake.json['/api/settings/schema'] = () => schema();   // the older-Mantiq check took it away
        fake.event('licence', {licensed: true});
        await S.waitFor(() => S.shell('return ext._mantiq?.state === "licensed"'), {what: 'licensed again'});
        await sh(`if (!W.isOpen) await W.open(); await sleep(600); W._top.showSettings('places'); return 1`);
        fake.event('settings', {rev: v13.rev});
        try {await S.waitFor(async () => (await nav()).includes('m:engines:AI engines'), {timeout: 15000, what: 'AI engines as a plain section'});}
        catch (e) {throw new Error(e.message + JSON.stringify({nav: await nav(), st: await S.shell('return ext._mantiq?.state'), vis: await sh('return P.visible'),
            sch: await sh('return P._schema?.sections.map(x => x.id + (x.known ? "*" : ""))'), reqs: fake.requests.filter(r => r.includes('schema')).slice(-3)}));}
        const before = fake.requests.filter(r => r.includes('/api/engines')).length;
        const r = await sh(`const a = E._cardAction('c9', {open: 'settings/connections'}); await sleep(500);
            const b = E._cardAction('c10', {open: 'settings/engine'}); await sleep(300);
            return {a, b, section: P.section, texts: texts(P._body)}`);
        assert(r.a === 'settings' && r.b === 'settings' && r.section === 'm:engines', JSON.stringify(r));
        for (const t of ['How Mantiq answers', 'Sign in', 'Sign-in code', 'Second engine · off', 'Claude Code · Signed out'])
            assert(r.texts.includes(t), `missing ${t}: ${JSON.stringify(r.texts)}`);
        assert(!r.texts.includes('Anthropic API key'), 'a row shown for another choice');
        await S.sleep(1500);
        assert(fake.requests.filter(q => q.includes('/api/engines')).length === before, 'read /api/engines');
        schema = () => licensed;
        fake.event('settings', {rev: licensed.rev + '-back'});
    });

    // contract 1.4 (18 Dec): Mantiq's settings page is gone; its forms, row buttons and times are drawn here.
    // Waits are made from here, not inside the shell, so its main loop runs the requests meanwhile
    const until = (js, what) => S.waitFor(() => sh(`return ${js}`), {timeout: 10000, what});
    const lastPost = path => fake.posts.filter(p => p.path === path).at(-1);
    const nPosts = path => fake.posts.filter(p => p.path === path).length;
    await check('contract 1.4: a form sends its answers together, passwords cleared after each submit; a refused one keeps the rest', async () => {
        const v14 = fx('v14');
        schema = () => v14;
        let mailboxAnswer = {__status: 400, ok: false, error: 'The server refused the password.'};
        fake.answers['/secrets/mailbox'] = () => mailboxAnswer;
        fake.event('settings', {rev: v14.rev});
        await S.waitFor(async () => (await nav()).includes('m:mail:Mail and calendar'), {timeout: 15000, what: 'Mail and calendar'});
        await sh(`P.show('m:mail'); return 1`);
        await S.sleep(400);
        const t = await sh(`return texts(P._body)`);
        for (const w of ['Add a mailbox', 'Short name', 'Mail server (optional)', 'Password', 'Watch only (business)', 'Save and test', 'Remove', 'Calendar link'])
            assert(t.includes(w), `missing ${w}: ${JSON.stringify(t)}`);
        assert(!t.includes('Evil'), 'a form to a route not on the list was drawn');
        assert(await sh(`return named('Save and test').reactive`) === false, 'Save and test works with the inputs empty');
        await sh(`for (const [n, v] of [['Short name', 'inv'], ['Address', 'info@invoxity.com'], ['Password', 's3cret']]) named('Add a mailbox: ' + n).text = v; return 1`);
        await S.sleep(100);
        await sh(`named('Save and test').emit('clicked', 1); return 1`);
        await until(`texts(P._body).includes('The server refused the password.')`, 'the refusal');
        const post = lastPost('/secrets/mailbox');
        assert(post && JSON.stringify(post.body) === JSON.stringify({path: 'mail.add', name: 'inv', address: 'info@invoxity.com', host: '', password: 's3cret', mode: 'watch'}),
            JSON.stringify(post?.body));
        const after = await sh(`return {name: named('Add a mailbox: Short name').text, pass: named('Add a mailbox: Password').text}`);
        assert(after.name === 'inv' && after.pass === '', JSON.stringify(after));
        mailboxAnswer = {ok: true, line: 'info@invoxity.com works. Mantiq watches it.'};
        await sh(`named('Add a mailbox: Password').text = 'right'; return 1`);
        await S.sleep(100);
        await sh(`named('Save and test').emit('clicked', 1); return 1`);
        await until(`texts(P._body).includes('info@invoxity.com works. Mantiq watches it.')`, 'the line');
        const ok = await sh(`return {name: named('Add a mailbox: Short name').text, pass: named('Add a mailbox: Password').text}`);
        assert(ok.name === '' && ok.pass === '', JSON.stringify(ok));
        S.screenshot('settings-v14-mail');
    });
    await check('contract 1.4: a row\'s Remove asks in the row first; Cancel sends nothing; yes runs it with its args', async () => {
        const n0 = nPosts('/api/settings/run');
        await sh(`named('Remove: info').emit('clicked', 1); return 1`);
        await until(`texts(P._body).includes('Remove info@invoxity.com from Mantiq?') && texts(P._body).includes('Cancel')`, 'the question in the row');
        S.screenshot('settings-v14-confirm');
        await sh(`named('Cancel').emit('clicked', 1); return 1`);
        await S.sleep(500);
        assert(nPosts('/api/settings/run') === n0, 'Cancel sent something');
        await sh(`named('Remove: info').emit('clicked', 1); return 1`);
        await until(`!!named('Remove: yes')`, 'the question again');
        await sh(`named('Remove: yes').emit('clicked', 1); return 1`);
        await S.waitFor(async () => nPosts('/api/settings/run') > n0, {what: 'the run'});
        assert(JSON.stringify(lastPost('/api/settings/run').body) === JSON.stringify({id: 'mailbox-remove', args: {name: 'info'}}), JSON.stringify(lastPost('/api/settings/run').body));
    });
    await check('contract 1.4: times as HH:MM, saved like text; a wrong one is not sent; a row button with no confirm runs at once', async () => {
        await sh(`P.show('m:routines'); return 1`);
        await S.sleep(400);
        const n0 = nPosts('/settings/save');
        await sh(`const e = named('Quiet from'); e.text = '25:00'; e.clutter_text.emit('activate'); return 1`);
        await until(`texts(P._body).includes('Not saved: a time as HH:MM, like 07:30.')`, 'the message for 25:00');
        assert(nPosts('/settings/save') === n0, 'sent 25:00');
        await sh(`const e = named('Quiet from'); e.text = '23:30'; e.clutter_text.emit('activate'); return 1`);
        await S.waitFor(async () => nPosts('/settings/save') > n0, {what: 'the save'});
        assert(JSON.stringify(lastPost('/settings/save').body) === JSON.stringify({path: 'watch.quietHours.from', value: '23:30'}), JSON.stringify(lastPost('/settings/save').body));
        const r0 = nPosts('/api/settings/run');
        await sh(`named('Pause: Water the plants').emit('clicked', 1); return 1`);
        await S.waitFor(async () => nPosts('/api/settings/run') > r0, {what: 'the pause'});
        assert(JSON.stringify(lastPost('/api/settings/run').body) === JSON.stringify({id: 'routine-pause', args: {id: 'r1'}}), JSON.stringify(lastPost('/api/settings/run').body));
        S.screenshot('settings-v14-day');
    });
    await check('contract 1.4, Mantiq\'s own fixture: every section drawn, nothing past the window; routines lands in My day, brain in Brain and health', async () => {
        const real = fx('real14');
        schema = () => real;
        fake.event('settings', {rev: real.rev});
        await S.waitFor(async () => (await nav()).includes('m:day:My day'), {timeout: 15000, what: 'My day'});
        const bad = [];
        for (const sec of real.sections) {
            const key = await sh(`return P.sectionFor(${JSON.stringify(sec.id)})`);
            if (!key) {bad.push(`no section for ${sec.id}`); continue;}
            await sh(`P.show(${JSON.stringify(key)}); return 1`);
            await S.sleep(400);
            const r = await sh(`const p = P.get_transformed_position()[0] + P.width, out = [];
                for (const a of walk(P._body, x => x.mapped && x.visible)) {const [x] = a.get_transformed_position(); if (a.width > 2 && x + a.width > p + 1) out.push(a.text ?? a.accessible_name ?? a.style_class);}
                return {title: P._title.text, n: texts(P._body).length, out}`);
            if (r.title !== sec.title || (sec.fields.length && !r.n) || r.out.length) bad.push(`${sec.id}: ${JSON.stringify(r)}`);
            if (['mail', 'day', 'connections', 'health'].includes(sec.id)) S.screenshot(`settings-real14-${sec.id}`);
        }
        const r = await sh(`W._top.closePanels(); E._cardAction('a', {open: 'settings/routines'}); await sleep(300); const day = P.section;
            E._cardAction('b', {open: 'settings/brain'}); await sleep(300); const brain = P.section;
            E._cardAction('c', {open: 'settings/connections'}); await sleep(300); return {day, brain, conn: P.section}`);
        if (r.day !== 'm:day' || r.brain !== 'm:health' || r.conn !== 'm:connections') bad.push(JSON.stringify(r));
        assert(!bad.length, bad.join('\n'));
        schema = () => licensed;
        fake.event('settings', {rev: licensed.rev + '-back2'});
    });
} catch (e) {
    failed++;
    console.log(`FAIL ${e.message}`);
} finally {
    S.stop();
    await fake.close();
    console.log(`${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
