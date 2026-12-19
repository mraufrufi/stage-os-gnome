// The host bridge for Mantiq's pages (the Stage contract, section 5; 16 Dec): a page in Stage OS's window has
// window.stageOS (go, close, openExternal). go flies Stage OS to a card or a place and the window closes; close
// closes it; a refused address keeps it open. Real WebKit windows on pages the fake Stage serves, never the real one.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
const UUID = 'stage-world@invoxity.com';
const sh = body => S.shell(`const E = Main.extensionManager.lookup('${UUID}').stateObj, W = E?.world;
    const viewers = () => global.get_window_actors().map(a => a.meta_window).filter(w => w.get_wm_class() === 'stage-os-viewer');
    ${body}`);
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
// the page: tells the fake Stage what it sees, then does what its address asks (#view=<what>)
const PAGE = `<!doctype html><title>Bridge test</title><body style="background:#111;color:#eee">bridge test<script>
const what = (location.hash.match(/view=([\\w@-]+)/) || [])[1] || '';
fetch('/say', {method: 'POST', headers: {'content-type': 'application/json', 'x-stage': '1'},
    body: JSON.stringify({text: 'bridge ' + what + ' ' + typeof window.stageOS + ' ' + (window.stageOS && window.stageOS.version)})});
setTimeout(() => {
    if (what === 'go-card') window.stageOS.go('reply-ali');
    if (what === 'go-place') window.stageOS.go('@home');
    if (what === 'go-bad') { window.stageOS.go('../../etc'); window.stageOS.openExternal('file:///etc/passwd'); }
    if (what === 'close') window.stageOS.close();
    if (what === 'old-close') window.close();
}, 1500);
</script>`;
try {
    const fake = await startFakeStage();
    fake.files['/'] = Buffer.from(PAGE);
    S.start('1920x1080');
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.stage?.online)`), {timeout: 20000, what: 'on, reading the fake Stage'});
    fake.set({cards: [{id: 'reply-ali', kind: 'note', title: 'Reply to Ali', status: 'needs-you', lines: ['a draft is ready'],
        createdAt: Date.now(), updatedAt: Date.now()}], decisions: [], busy: false});
    await sh(`globalThis.__goes = []; const was = E._goFromPage.bind(E); E._goFromPage = t => {__goes.push(t); return was(t);}; return 1`);
    const said = what => fake.posts.find(p => p.path === '/say' && p.body?.text?.startsWith(`bridge ${what} `))?.body.text;
    const open = async what => {
        await sh(`E.viewer.open('${what}'); return 1`);
        await S.waitFor(() => !!said(what), {timeout: 20000, what: `the page (${what})`});
        await S.waitFor(() => sh(`return viewers().length === 1`), {timeout: 10000, what: 'its window'});
    };
    const closed = () => S.waitFor(() => sh(`return viewers().length === 0`), {timeout: 8000, what: 'the window closed'});

    await check('a Mantiq page sees window.stageOS, version 1', async () => {
        await open('close');
        assert(said('close') === 'bridge close object 1', said('close'));
        await closed();
    });
    await check('stageOS.go(card): the window closes and Stage OS flies to the card', async () => {
        await open('go-card'); await closed();
        await S.waitFor(() => sh(`return W.isOpen && W.state === 'open'`), {timeout: 8000, what: 'the world'});
        await S.sleep(1200);
        const s = await sh(`return {goes: __goes, card: !!W.cards.get('reply-ali')?.geom, expanded: W._expandedCard?.cardId ?? W._expandedCard?.data?.id ?? null}`);
        assert(JSON.stringify(s.goes) === '["reply-ali"]' && s.card, JSON.stringify(s));
        S.screenshot('bridge-go-card');
        await sh(`W.closeNow(); return 1`);
    });
    await check('stageOS.go("@home"): Stage home', async () => {
        await open('go-place'); await closed();
        await S.waitFor(() => sh(`return W.isOpen && W.state === 'open'`), {timeout: 8000, what: 'the world'});
        await S.sleep(800);
        const s = await sh(`return {goes: __goes, place: W._place}`);
        assert(s.goes.at(-1) === '@home' && s.place === 'home', JSON.stringify(s));
        await sh(`W.closeNow(); return 1`);
    });
    await check('a refused go and a file address do nothing: the window stays, nothing flies', async () => {
        await open('go-bad'); await S.sleep(2500);
        const s = await sh(`return {windows: viewers().length, goes: __goes.length, open: W.isOpen}`);
        assert(s.windows === 1 && s.goes === 2 && !s.open, JSON.stringify(s));
        await sh(`E.viewer.close(); return 1`); await closed();
    });
    await check("the page's own window.close() still closes the window", async () => {
        await open('old-close'); await closed();
    });
    await check('no extension errors', async () => {const e = S.log().split('\n').filter(l => /JS ERROR|Gjs-CRITICAL/.test(l)); assert(!e.length, e.slice(0, 8).join('\n'));});
} finally {
    S.stop?.();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
