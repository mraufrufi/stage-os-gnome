// Mantiq installed from Stage OS (the user's words: "download will be gnome extension. then when user enters mantiq key
// there should be an automatic system to download mantiq and install"). In the headless GNOME Shell, on a computer
// that never had Mantiq, with a fake shop and fake Mantiq packages: never the real shop, never a real Mantiq.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, chmodSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const SHOP_PORT = 18797;
const KEYS = {good: 'MQ-GOOD-7F3A-91C2', fails: 'MQ-FAILS-0000', sum: 'MQ-BADSUM-1111', evil: 'MQ-EVIL-2222', wrong: 'MQ-WRONG-3333',
    unsigned: 'MQ-UNSIGNED-4444', forged: 'MQ-FORGED-5555'};
const assert = (v, m) => {if (!v) throw new Error(m);};
let passed = 0, failed = 0;
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};

// the packages: a folder mantiq/ with install.sh, packed as the shop packs it
const work = mkdtempSync(join(tmpdir(), 'stage-mantiq-pkg-'));
const MARK = join(S.RUN, 'mantiq-installed.json');
// the tests' own release key (Stage OS takes it only from a shop on this computer), and another one that forges
const ossl = (...a) => execFileSync('openssl', a, {stdio: ['ignore', 'pipe', 'ignore']});
for (const k of ['release', 'forger']) {
    ossl('genpkey', '-algorithm', 'ed25519', '-out', join(work, `${k}.pem`));
    ossl('pkey', '-in', join(work, `${k}.pem`), '-pubout', '-out', join(work, `${k}.pub.pem`));
}
const sign = (file, k = 'release') => {
    ossl('pkeyutl', '-sign', '-inkey', join(work, `${k}.pem`), '-rawin', '-in', file, '-out', `${file}.sig`);
    return readFileSync(`${file}.sig`).toString('base64');
};
rmSync(MARK, {force: true});
const pack = (name, script, extra = null) => {
    const d = join(work, name);
    mkdirSync(join(d, 'mantiq'), {recursive: true});
    writeFileSync(join(d, 'mantiq', 'install.sh'), script);
    chmodSync(join(d, 'mantiq', 'install.sh'), 0o755);
    if (extra) {mkdirSync(join(d, extra), {recursive: true}); writeFileSync(join(d, extra, 'x'), 'x');}
    const file = join(work, `${name}.tar.gz`);
    execFileSync('tar', ['-czf', file, '-C', d, 'mantiq', ...(extra ? [extra] : [])]);
    const bytes = readFileSync(file);
    return {bytes, sha256: createHash('sha256').update(bytes).digest('hex'), sig: sign(file), forged: sign(file, 'forger')};
};
const step = (s, p, l) => `echo '${JSON.stringify({step: s, progress: p, line: l})}'; sleep 0.4`;
const good = pack('good', `#!/usr/bin/env bash
set -e
${step('files', 20, 'Copying Mantiq to your home folder')}
echo "some installer noise that is not JSON"
${step('service', 60, 'Starting Mantiq as your own service')}
${step('licence', 90, 'Turning your licence on')}
printf '{"key":"%s","owner":"%s","progress":"%s","port":"%s","cwd":"%s"}' "$MANTIQ_LICENCE_KEY" "$MANTIQ_OWNER" "$MANTIQ_PROGRESS" "$MANTIQ_PORT" "$PWD" > '${MARK}'
echo '{"step":"done","progress":100,"url":"http://127.0.0.1:8796"}'
`);
const fails = pack('fails', `#!/usr/bin/env bash
${step('files', 30, 'Copying Mantiq to your home folder')}
echo '{"step":"failed","line":"Mantiq needs Node.js 22 on this computer."}'
exit 1
`);
// the update (contract 1.2): its installer gets no key; it says what it got
const MARK2 = join(S.RUN, 'mantiq-updated.json');
rmSync(MARK2, {force: true});
const v2 = pack('v2', `#!/usr/bin/env bash
${step('files', 50, 'Replacing the code, your memory stays')}
printf '{"key":"%s","has":"%s"}' "$MANTIQ_LICENCE_KEY" "\${MANTIQ_LICENCE_KEY+set}" > '${MARK2}'
echo '{"step":"done","progress":100}'
`);
const evil = pack('evil', `#!/usr/bin/env bash
touch '${MARK}.evil'
echo '{"step":"done","progress":100}'
`, 'other');

// the fake shop: POST /api/v1/download for a key, then /dl/<token> for the file
const asked = [];
const tokens = new Map();
const downloads = [];
const tokenOf = n => `t${n}`;
const shop = http.createServer((req, res) => {
    const send = (status, body, type = 'application/json') => {res.writeHead(status, {'content-type': type}); res.end(body);};
    if (req.method === 'POST' && req.url === '/api/v1/download') {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            let b = {};
            try {b = JSON.parse(Buffer.concat(chunks).toString());} catch {}
            asked.push({product: b.product, platform: b.platform, key: b.key});
            const p = {[KEYS.good]: good, [KEYS.fails]: fails, [KEYS.sum]: good, [KEYS.evil]: evil, [KEYS.unsigned]: good, [KEYS.forged]: good}[b.key];
            if (!p) return send(403, JSON.stringify({error: 'bad-key', line: 'This key is not a Mantiq licence. Check it in your account.'}));
            const t = tokenOf(asked.length);
            tokens.set(t, p);
            send(200, JSON.stringify({version: '1.0.0', file: 'mantiq-1.0.0.tar.gz', size: p.bytes.length,
                sha256: b.key === KEYS.sum ? 'f'.repeat(64) : p.sha256, url: `http://127.0.0.1:${SHOP_PORT}/dl/${t}`,
                ...(b.key === KEYS.unsigned ? {} : {sig: b.key === KEYS.forged ? p.forged : p.sig})}));
        });
        return;
    }
    const m = /^\/dl\/(\w+)$/.exec(req.url);
    if (req.method === 'GET' && m && tokens.has(m[1])) {downloads.push(m[1]); return send(200, tokens.get(m[1]).bytes, 'application/gzip');}
    send(404, '{}');
});
await new Promise(r => shop.listen(SHOP_PORT, '127.0.0.1', r));

let fake = null;
const sh = body => S.shell(`const E = ext, W = world, P = W._top.settingsPanel, I = E._installer, sleep = ms => new Promise(r => setTimeout(r, ms));
    const walk = (a, f, out = []) => {if (f(a)) out.push(a); for (const c of a.get_children?.() ?? []) walk(c, f, out); return out;};
    const texts = a => walk(a, x => (x instanceof imports.gi.St.Label || x instanceof imports.gi.St.Button) && x.visible && x.mapped)
        .map(x => (x instanceof imports.gi.St.Button ? x.label : x.text)).filter(Boolean);
    const rect = a => {const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {cx: x + w / 2, cy: y + h / 2};};
    ${body}`);
const enter = key => sh(`const e = walk(P._body, x => x instanceof imports.gi.St.PasswordEntry)[0]; if (!e) throw new Error('no key field');
    e.grab_key_focus(); e.text = ${JSON.stringify(key)}; e.clutter_text.emit('activate'); return 1`);
const settled = () => S.waitFor(() => sh(`return !I.busy && I.state.phase !== 'idle'`), {timeout: 30000, what: 'the step to end'});
// the user's two steps: the key and Check; then, once it is ready, Install (a real click)
const checkKey = async key => {await enter(key); await settled(); return sh(`return I.state.phase`);};
const clickInstall = async () => {
    const r = await sh(`const b = walk(P._body, x => x.accessible_name === 'Install Mantiq' && x.mapped)[0]; if (!b) throw new Error('no Install'); return rect(b)`);
    await S.input.click(r.cx, r.cy);
    await S.sleep(300);
    await settled();
};
const both = async key => {const phase = await checkKey(key); assert(phase === 'ready', `${key}: ${phase} (${await sh('return I.state.line')})`); await clickInstall();};

try {
    process.env.STAGE_NO_MANTIQ = '1';
    const set = (k, v) => `gsettings --schemadir "$ROOT/extension/schemas" set org.gnome.shell.extensions.stage-world ${k} '${v}'`;
    process.env.STAGE_SETTINGS = `${set('mantiq-shop-url', `http://127.0.0.1:${SHOP_PORT}`)}; ${set('mantiq-shop-key', join(work, 'release.pub.pem'))}`;
    S.start('1920x1080');
    await S.waitFor(() => S.shell('return ext._mantiq?.state === "unlicensed"'), {timeout: 45000, what: 'no Mantiq here'});
    await sh(`globalThis.__opened = []; P._opts.openUri = u => __opened.push(u); await W.open(); await sleep(800); return 1`);

    await check('no Mantiq: the world says so, with Enter Mantiq key; a real click opens Settings › Mantiq with the key field', async () => {
        const s = await sh(`return {line: W._mantiq.visible && W._mantiq.text, button: W._getButton.visible && W._getLabel.text, r: rect(W._getButton)}`);
        assert(s.line === "Mantiq isn't set up on this computer" && s.button === 'Enter Mantiq key', JSON.stringify(s));
        await S.input.click(s.r.cx, s.r.cy);
        await S.waitFor(() => sh(`return P.visible && P.section === 'install'`), {what: 'Settings › Mantiq'});
        const t = await sh(`return {texts: texts(P._body), field: walk(P._body, x => x instanceof imports.gi.St.PasswordEntry).length,
            nav: [...P._navButtons.keys()]}`);
        assert(t.field === 1 && t.nav.includes('install') && t.texts.includes('Check') && !t.texts.includes('Install Mantiq'), JSON.stringify(t));
        S.screenshot('mantiq-install-key');
    });

    await check('a wrong key: Check shows the shop\'s line and the key field again (empty); no Install, nothing installed', async () => {
        await checkKey(KEYS.wrong);
        const t = await sh(`return {texts: texts(P._body), field: walk(P._body, x => x instanceof imports.gi.St.PasswordEntry).map(e => e.text), phase: I.state.phase}`);
        assert(t.phase === 'failed' && t.texts.includes('This key is not a Mantiq licence. Check it in your account.'), JSON.stringify(t));
        assert(t.field.length === 1 && t.field[0] === '', JSON.stringify(t.field));
        const a = asked.at(-1);
        assert(a.key === KEYS.wrong && a.product === 'mantiq' && a.platform === 'ubuntu', JSON.stringify(a));
    });

    await check('a download that does not match its checksum: refused, its installer never runs', async () => {
        await both(KEYS.sum);
        const t = await sh(`return texts(P._body)`);
        assert(t.some(x => /did not match its checksum/.test(x)), JSON.stringify(t));
        assert(!existsSync(MARK), 'the installer ran');
    });

    await check('no signature: refused at Check, before any download', async () => {
        await checkKey(KEYS.unsigned);
        const t = await sh(`return texts(P._body)`);
        assert(t.some(x => /no signature/.test(x)), JSON.stringify(t));
        assert(!existsSync(MARK), 'the installer ran');
    });

    await check('signed with another key (the shop broken into): refused, its installer never runs', async () => {
        await both(KEYS.forged);
        const t = await sh(`return texts(P._body)`);
        assert(t.some(x => /signature did not check out/.test(x)), JSON.stringify(t));
        assert(!existsSync(MARK), 'the installer ran');
    });

    await check('a package with a file outside mantiq/: refused, its installer never runs', async () => {
        await both(KEYS.evil);
        const t = await sh(`return texts(P._body)`);
        assert(t.some(x => /not as expected/.test(x)), JSON.stringify(t));
        assert(!existsSync(`${MARK}.evil`), 'the installer ran');
    });

    await check('Mantiq\'s installer fails: its own line', async () => {
        await both(KEYS.fails);
        const t = await sh(`return texts(P._body)`);
        assert(t.includes('Mantiq needs Node.js 22 on this computer.'), JSON.stringify(t));
    });

    await check('the right key: a progress bar with Mantiq\'s own words, its installer gets the key and the owner, Mantiq on', async () => {
        const seen = new Set();
        // Check first: "ready to install" with its version and size, and Install
        const n0 = asked.length, d0 = downloads.length;
        assert(await checkKey(KEYS.good) === 'ready', 'not ready');
        const ready = await sh(`return texts(P._body)`);
        assert(ready.some(x => /^Mantiq 1\.0\.0 is ready to install \(\d+ MB\)\.$/.test(x)) && ready.includes('Install Mantiq'), JSON.stringify(ready));
        assert(downloads.length === d0, 'downloaded at Check');
        S.screenshot('mantiq-install-ready');
        const t0 = Date.now();
        const r = await sh(`return rect(walk(P._body, x => x.accessible_name === 'Install Mantiq' && x.mapped)[0])`);
        await S.input.click(r.cx, r.cy);
        // the steps as they come, and the world's line while it runs
        while (Date.now() - t0 < 20000 && !existsSync(MARK)) {
            const s = await sh(`return {line: I.state.line, world: W._mantiq.text}`);
            seen.add(s.line);
            if (/^Installing Mantiq · \d+%$/.test(s.world)) seen.add('world');
            await S.sleep(150);
        }
        assert(existsSync(MARK), 'the installer did not finish');
        // asked twice (Check, then Install's fresh link); only the second link was downloaded
        assert(asked.length === n0 + 2 && downloads.length === d0 + 1 && downloads.at(-1) === tokenOf(asked.length), JSON.stringify({asked: asked.length - n0, downloads}));
        S.screenshot('mantiq-install-progress');
        const mark = JSON.parse(readFileSync(MARK, 'utf8'));
        // the test session's Stage is on 18796: Mantiq is told that port, so it never meets another Mantiq on 8796
        assert(mark.key === KEYS.good && mark.owner && mark.progress === 'json' && mark.port === '18796',
            JSON.stringify({...mark, key: mark.key === KEYS.good}));
        for (const w of ['Copying Mantiq to your home folder', 'Starting Mantiq as your own service', 'world'])
            assert(seen.has(w), `not seen: ${w} (${JSON.stringify([...seen])})`);
        // Mantiq's Stage comes up (as its user service would): Stage OS reaches it and turns Mantiq on
        fake = await startFakeStage();
        fake.json['/api/licence'] = {licensed: true, plan: 'licence', until: '2027-12-17', status: 'active', line: 'Active.', contract: 1};
        fake.json['/api/settings/schema'] = JSON.parse(readFileSync(new URL('./fixtures/contract-v1/settings-schema.licensed.json', import.meta.url), 'utf8'));
        fake.set({contract: 1, cards: [], decisions: [], busy: false});
        await S.waitFor(() => sh(`return E._mantiq.state === 'licensed' && I.state.phase === 'done'`), {timeout: 40000, what: 'Mantiq on'});
        await S.waitFor(() => sh(`return P._navButtons.has('m:voice')`), {timeout: 10000, what: 'Mantiq\'s own sections in Settings'});
        const s = await sh(`return {section: P.section, world: W._getButton.visible}`);
        assert(s.section === 'mantiq' && !s.world, JSON.stringify(s));
        S.screenshot('mantiq-install-done');
    });

    await check('Update Mantiq (contract 1.2): offered when Mantiq says the shop is newer; a refusal shows Mantiq\'s line; the update installs with no key and Mantiq comes back without the offer', async () => {
        const lic = {licensed: true, plan: 'licence', until: '2027-12-17', status: 'active', line: 'Active.', contract: 1};
        fake.json['/api/licence'] = {...lic, update: {version: '1.1.0', current: '1.0.0'}};
        fake.event('licence', {});
        await sh(`P.show('m:voice'); return 1`);
        try {await S.waitFor(async () => (await sh(`return texts(P._body)`)).includes('Update Mantiq to 1.1.0'), {timeout: 15000, what: 'the Update button'});}
        catch (e) {throw new Error(e.message + ' ' + JSON.stringify(await sh(`return {st: E._mantiq.state, upd: E._mantiq.update, ans: E._mantiq._answer, sec: P.section, vis: P.visible, t: texts(P._body).slice(0, 4)}`)));}
        const t0 = await sh(`return texts(P._body)`);
        assert(t0.includes('Mantiq 1.1.0 is ready') && t0.some(x => /You have 1\.0\.0\./.test(x)), JSON.stringify(t0));
        S.screenshot('mantiq-update-offer');
        // the shop refused Mantiq (502 with a line): the line shows, nothing downloaded
        fake.answers['/api/update/ticket'] = {__status: 502, error: 'shop', line: 'The shop could not be reached. Try again later.'};
        const d0 = downloads.length;
        const click = async () => {
            const r = await sh(`return rect(walk(P._body, x => x.accessible_name === 'Update Mantiq to 1.1.0' && x.mapped)[0])`);
            await S.input.click(r.cx, r.cy);
            await S.sleep(300);
        };
        await click();
        await S.waitFor(async () => (await sh(`return texts(P._body)`)).includes('The shop could not be reached. Try again later.'), {what: 'the refusal'});
        assert(downloads.length === d0, 'downloaded');
        // the ticket: the shop's answer for Mantiq's key, which Stage OS never sees
        fake.answers['/api/update/ticket'] = () => {
            tokens.set('u1', v2);
            return {version: '1.1.0', file: 'mantiq-1.1.0.tar.gz', size: v2.bytes.length, sha256: v2.sha256, sig: v2.sig, url: `http://127.0.0.1:${SHOP_PORT}/dl/u1`};
        };
        const asked0 = asked.length;
        await click();
        try {await S.waitFor(() => existsSync(MARK2), {timeout: 20000, what: 'the update\'s installer'});}
        catch (e) {throw new Error(e.message + ' ' + JSON.stringify(await sh(`return {st: I.state, upd: I._updating, posted: E._stage.posted.map(p => p.path), t: texts(P._body)}`)) + ' dl ' + JSON.stringify(downloads));}
        const mark = JSON.parse(readFileSync(MARK2, 'utf8'));
        assert(mark.key === '' && mark.has === '' && asked.length === asked0 && downloads.at(-1) === 'u1', JSON.stringify({mark, asked: asked.length - asked0}));
        // Mantiq restarts and answers without the offer
        fake.json['/api/licence'] = lic;
        fake.event('licence', {});
        await S.waitFor(() => sh(`return I.state.phase === 'done'`), {timeout: 40000, what: 'the update done'});
        const t = await sh(`return {texts: texts(P._body), line: I.state.line, posted: E._stage.posted.filter(p => p.path === '/api/update/ticket').length}`);
        assert(t.line === 'Mantiq is updated to 1.1.0.' && t.texts.includes('Mantiq is updated to 1.1.0.') && !t.texts.includes('Update Mantiq to 1.1.0') && t.posted === 2, JSON.stringify(t));
        S.screenshot('mantiq-update-done');
        // a newer Mantiq after that one, in the same session: offered again at once (22 Dec: hidden until a relogin)
        fake.json['/api/licence'] = {...lic, update: {version: '1.2.0', current: '1.1.0'}};
        fake.event('licence', {});
        try {await S.waitFor(async () => (await sh(`return texts(P._body)`)).includes('Update Mantiq to 1.2.0'), {timeout: 15000, what: 'the next Update button'});}
        catch (e) {throw new Error(e.message + ' ' + JSON.stringify(await sh(`return {upd: E._mantiq.update, ph: I.state.phase, u: P._opts.mantiqUpdate?.()?.running, t: texts(P._body).slice(0, 6)}`)));}
        const t2 = await sh(`return texts(P._body)`);
        assert(t2.includes('Mantiq 1.2.0 is ready') && t2.some(x => /You have 1\.1\.0\./.test(x)) && !t2.includes('Mantiq is updated to 1.1.0.'), JSON.stringify(t2));
        S.screenshot('mantiq-update-next');
        fake.json['/api/licence'] = lic;
        fake.event('licence', {});
        await S.waitFor(async () => !(await sh(`return texts(P._body)`)).includes('Update Mantiq to 1.2.0'), {timeout: 15000, what: 'the offer gone'});
    });

    await check('Mantiq stops answering: after two minutes Settings › Mantiq says so and offers Reinstall with the key; Mantiq\'s sections come back after', async () => {
        await fake.close();
        await S.waitFor(() => sh(`return E._mantiq.state === 'unreachable'`), {timeout: 30000, what: 'Mantiq not reached'});
        // still within the two minutes: Mantiq's sections stay (a restart is not a reason to reinstall)
        assert(await sh(`return P._navButtons.has('m:voice') && !P._navButtons.has('install')`), 'reinstall offered at once');
        // two minutes on
        await sh(`E._silentSince -= 121000; for (const p of E._settingsPanels()) p.mantiqChanged(); await sleep(300); return 1`);
        await S.waitFor(() => sh(`return P._navButtons.has('install') && !P._navButtons.has('m:voice') && P.section === 'install'`), {what: 'Reinstall in Settings'});
        const t = await sh(`return {line: P._line.text, field: walk(P._body, x => x instanceof imports.gi.St.PasswordEntry).length}`);
        assert(/isn't answering/.test(t.line) && t.field === 1, JSON.stringify(t));
        rmSync(MARK, {force: true});
        assert(await checkKey(KEYS.good) === 'ready', 'not ready');
        const r = await sh(`const b = walk(P._body, x => x.accessible_name === 'Reinstall Mantiq' && x.mapped)[0]; if (!b) throw new Error('no Reinstall: ' + JSON.stringify(texts(P._body))); return rect(b)`);
        S.screenshot('mantiq-reinstall');
        await S.input.click(r.cx, r.cy);
        await S.waitFor(() => existsSync(MARK), {timeout: 20000, what: 'the installer'});
        fake = await startFakeStage();
        fake.json['/api/licence'] = {licensed: true, plan: 'licence', until: '2027-12-17', status: 'active', line: 'Active.', contract: 1};
        fake.json['/api/settings/schema'] = JSON.parse(readFileSync(new URL('./fixtures/contract-v1/settings-schema.licensed.json', import.meta.url), 'utf8'));
        fake.set({contract: 1, cards: [], decisions: [], busy: false});
        await S.waitFor(() => sh(`return E._mantiq.state === 'licensed' && I.state.phase === 'done'`), {timeout: 40000, what: 'Mantiq back'});
        await S.waitFor(() => sh(`return P._navButtons.has('m:voice') && !P._navButtons.has('install')`), {timeout: 10000, what: 'Mantiq\'s sections back'});
    });

    await check('nothing left behind, and the key is in no log and on no screen', async () => {
        const left = await sh(`const d = imports.gi.GLib.build_filenamev([imports.gi.GLib.get_user_cache_dir(), 'stage-os']);
            const f = imports.gi.Gio.File.new_for_path(d); if (!f.query_exists(null)) return [];
            const e = f.enumerate_children('standard::name', 0, null); const out = []; let i; while ((i = e.next_file(null))) out.push(i.get_name()); return out`);
        assert(!left.length, `left: ${JSON.stringify(left)}`);
        const log = S.log();
        for (const k of Object.values(KEYS)) assert(!log.includes(k), 'a key is in the log');
        const all = await sh(`return JSON.stringify(texts(global.stage))`);
        for (const k of Object.values(KEYS)) assert(!all.includes(k), 'a key is on screen');
    });
} catch (e) {
    failed++;
    console.log(`FAIL ${e.message}`);
} finally {
    S.stop();
    await fake?.close();
    shop.close();
    rmSync(work, {recursive: true, force: true});
    rmSync(MARK2, {force: true});
    console.log(`${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
