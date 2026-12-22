// A newer Stage OS (18 Dec: "the only need is to show the user an update is available"): Stage OS asks the shop for the
// newest version, names a newer one in Settings and as a card in the world (This laptop), and opens its download. It installs nothing.
// With a fake shop on this computer, never the real one.
import * as S from './session.mjs';
import http from 'node:http';

const SHOP_PORT = 18798, BASE = `http://127.0.0.1:${SHOP_PORT}`;
const assert = (v, m) => {if (!v) throw new Error(m);};
let passed = 0, failed = 0;
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};

let latest = null, beta = null;
const asked = [];
const shop = http.createServer((req, res) => {
    asked.push(`${req.method} ${req.url} ${req.headers.cookie ?? ''}${req.headers.authorization ?? ''}`);
    if (req.url === '/api/v1/latest/stage-os' && latest) {res.writeHead(200, {'content-type': 'application/json'}); return res.end(JSON.stringify(latest));}
    // Beta testing: the build under test, its file urls marked as the shop marks them
    if (req.url === '/api/v1/latest/stage-os?channel=staging' && beta) {res.writeHead(200, {'content-type': 'application/json'}); return res.end(JSON.stringify(beta));}
    res.writeHead(404, {'content-type': 'application/json'}); res.end('{"error":"none"}');
});
await new Promise(r => shop.listen(SHOP_PORT, '127.0.0.1', r));
const answer = v => ({product: 'stage-os', version: v, deb: {version: v, url: `${BASE}/download/stage-os.deb`, sha256: 'a'.repeat(64)},
    zip: {version: v, url: `${BASE}/download/stage-os`, sha256: 'b'.repeat(64)}});

const sh = body => S.shell(`globalThis.__main ??= await import('resource:///org/gnome/shell/ui/main.js'); const E = ext, W = world, P = W._top.settingsPanel, U = E._stageUpdate, sleep = ms => new Promise(r => setTimeout(r, ms));
    const walk = (a, f, out = []) => {if (f(a)) out.push(a); for (const c of a.get_children?.() ?? []) walk(c, f, out); return out;};
    const texts = a => walk(a, x => (x instanceof imports.gi.St.Label || x instanceof imports.gi.St.Button) && x.visible && x.mapped)
        .map(x => (x instanceof imports.gi.St.Button ? x.label : x.text)).filter(Boolean);
    const named = n => walk(P, x => x.accessible_name === n && x.mapped)[0];
    const card = () => W.cards.get('stage-os-update');
    const notes = () => (globalThis.__main.messageTray.getSources?.() ?? []).filter(x => x.title === 'Stage OS').flatMap(x => x.notifications ?? []).map(n => n.title);
    ${body}`);
const settle = async () => {await S.sleep(300); await S.waitFor(() => sh(`return !U._busy`), {what: 'the check'}); await S.sleep(400);};
const checkNow = async () => {await sh(`U.check(); return 1`); await settle();};
const press = n => sh(`const b = named(${JSON.stringify(n)}); if (!b) throw new Error('no ' + ${JSON.stringify(n)} + ': ' + JSON.stringify(texts(P))); b.emit('clicked', 1); await sleep(600); return 1`);

try {
    const set = (k, v) => `gsettings --schemadir "$ROOT/extension/schemas" set org.gnome.shell.extensions.stage-world ${k} '${v}'`;
    S.start('1920x1080', `${set('mantiq-shop-url', BASE)}; ${set('check-stage-updates', 'true')}`);
    await S.waitFor(() => S.shell('return !!ext._stageUpdate && !!ext.takeover?.applied'), {timeout: 30000, what: 'on'});
    const running = await sh(`return U.running`);
    const [a, b2, c] = running.split('.').map(Number);
    const newer = `${a}.${b2}.${c + 1}`;
    await sh(`globalThis.__dl = []; E.downloadStageUpdate = () => __dl.push(U.available?.url); await W.open(); await sleep(600); W._top.showSettings('privacy'); await sleep(400); return 1`);

    await check('Privacy: the switch on, and Check now with nothing newer says this is the newest; nothing shown', async () => {
        latest = answer(running);
        await press('Check for a newer Stage OS now');
        await settle();
        const t = await sh(`return {texts: texts(P._body), line: P._updBox.visible, side: P._updLine.visible ? P._updLine.text : null}`);
        assert(t.texts.includes('Check for Stage OS updates') && t.texts.includes(`Stage OS ${running} is the newest.`) && !t.line, JSON.stringify(t));
        // the side list names the version once: under it, only "Up to date." (18 Dec, the owner)
        assert(t.side === 'Up to date.', `side list: ${JSON.stringify(t.side)}`);
        assert(asked.at(-1).startsWith('GET /api/v1/latest/stage-os ') && asked.at(-1).trim().endsWith('stage-os'), `sent more than the request: ${asked.at(-1)}`);
    });

    await check('a newer one: named under the version with Download, in Privacy, and as a card in This laptop (no pop-up); Download opens its file', async () => {
        latest = answer(newer);
        await press('Check for a newer Stage OS now');
        await settle();
        const t = await sh(`return {side: texts(P._updBox), body: texts(P._body), notes: notes()}`);
        assert(t.side.includes(`Stage OS ${newer} is available`) && t.side.includes('Download'), JSON.stringify(t.side));
        assert(t.side.includes('Open the downloaded file to install it, then log out and back in.'), JSON.stringify(t.side));
        assert(t.body.includes(`Stage OS ${newer} is available`), JSON.stringify(t.body));
        assert(!t.notes.length, `a GNOME pop-up: ${JSON.stringify(t.notes)}`);
        await S.sleep(600);
        const k = await sh(`const c = card(); return c ? {texts: texts(c), place: W.layout?.tiles?.['card:stage-os-update'] ? 'placed' : 'not placed'} : null`);
        assert(k && k.texts.includes(`Stage OS ${newer} is available`) && k.texts.includes('Download') && k.texts.includes('Not now') && k.place === 'placed', JSON.stringify(k));
        await sh(`P.close(); W.flyToRegion('laptop'); return 1`); await S.sleep(3500); S.screenshot('stage-update-card');
        await sh(`W._top.showSettings('privacy'); await sleep(400); return 1`);
        // the card's Download opens the same file
        await sh(`W.cardAction(card(), {label: 'Download', open: '@stage-update:download'}); await sleep(300); return 1`);
        assert(JSON.stringify(await sh(`const d = __dl.slice(); __dl.length = 0; return d`)) === JSON.stringify([`${BASE}/download/stage-os.deb`]), 'the card\'s Download');
        assert(await sh(`return !W._mantiq.visible`), 'the Mantiq line (no Stage here) shows over Settings');
        S.screenshot('stage-update-available');
        await press(`Download Stage OS ${newer}`);
        assert(JSON.stringify(await sh(`return __dl`)) === JSON.stringify([`${BASE}/download/stage-os.deb`]), JSON.stringify(await sh(`return __dl`)));
        // Download closed Settings; asked again: still one card
        await sh(`W._top.showSettings('privacy'); await sleep(400); return 1`);
        await press('Check for a newer Stage OS now');
        await settle();
        assert((await sh(`return [...W.cards.keys()].filter(k => k === 'stage-os-update').length`)) === 1, 'two cards');
    });

    await check('Not now on the card: the card goes and that version does not come back; Settings still names it', async () => {
        await sh(`W.cardAction(card(), {label: 'Not now', open: '@stage-update:skip'}); await sleep(900); return 1`);
        await checkNow();
        await S.sleep(600);
        const t = await sh(`return {quiet: U.available?.quiet, side: P._updBox.visible, card: !!card()}`);
        assert(t.quiet === true && t.side && !t.card, JSON.stringify(t));
    });

    await check('a broken or foreign answer: nothing shown, nothing opened', async () => {
        await sh(`E._settings.set_string('stage-update-skip', ''); return 1`);
        latest = {...answer('9.9.9'), deb: {version: '9.9.9', url: 'https://evil.example/download/x.deb'}, zip: undefined};
        await sh(`U._latest = null; U._recompute(); return 1`);
        await checkNow();
        const t = await sh(`return {a: U.available, side: P._updBox.visible}`);
        assert(!t.a && !t.side, JSON.stringify(t));
    });

    await check('Beta testing: off by default; on, the beta is asked for at once and offered; off, back to the release', async () => {
        await sh(`E._settings.set_string('stage-update-skip', ''); U._latest = null; U._recompute(); W._top.showSettings('privacy'); await sleep(400); return 1`);
        latest = answer(running);
        const b = `${a}.${b2}.${c + 2}-beta`;
        beta = {...answer(b), channel: 'staging', deb: {version: b, url: `${BASE}/download/stage-os.deb?channel=staging`, sha256: 'c'.repeat(64)}};
        assert((await sh(`return E._settings.get_string('update-channel')`)) === '', 'not off by default');
        assert((await sh(`return texts(P._body)`)).includes('Beta testing'), 'no Beta testing row');
        await press('Beta testing');
        await settle();
        const on = await sh(`return {key: E._settings.get_string('update-channel'), a: U.available?.version, url: U.available?.url, side: texts(P._updBox)}`);
        assert(on.key === 'staging' && on.a === b && on.url.endsWith('?channel=staging') && on.side.includes(`Stage OS ${b} is available`), JSON.stringify(on));
        assert(asked.some(q => q.startsWith('GET /api/v1/latest/stage-os?channel=staging ')), 'the beta was not asked for');
        S.screenshot('stage-update-beta');
        await press('Beta testing');
        await settle();
        const off = await sh(`return {key: E._settings.get_string('update-channel'), a: U.available}`);
        assert(off.key === '' && !off.a, `off still offers the beta: ${JSON.stringify(off)}`);
        assert(asked.at(-1).startsWith('GET /api/v1/latest/stage-os ') , asked.at(-1));
    });

    await check('switched off: nothing asked, nothing shown', async () => {
        latest = answer(newer);
        await sh(`E._settings.set_boolean('check-stage-updates', false); await sleep(300); return 1`);
        const n = asked.length;
        await checkNow();
        const t = await sh(`return {a: U.available, side: P._updBox.visible, body: texts(P._body)}`);
        assert(asked.length === n && !t.a && !t.side && !t.body.includes('Check now'), JSON.stringify({...t, asked: asked.length - n}));
    });
} catch (e) {
    failed++;
    console.log(`FAIL ${e.message}`);
} finally {
    S.stop();
    shop.close();
    console.log(`${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
