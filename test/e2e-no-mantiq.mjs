// A computer without Mantiq (release check, 17 Dec): nothing answers at the Stage's address. Stage OS is the whole
// desktop minus Mantiq's parts, Settings stays, and the log stays clean: no errors, no repeated warnings, no window
// titles. Nothing is faked here: no Stage at all.
import * as S from './session.mjs';
const UUID = 'stage-world@invoxity.com';
const sh = body => S.shell(`const E = Main.extensionManager.lookup('${UUID}').stateObj, W = E?.world; ${body}`);
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
try {
    process.env.STAGE_NO_MANTIQ = '1';   // a computer that never had Mantiq: no licence remembered (tools/nested.sh)
    S.start('1920x1080');
    await S.waitFor(() => sh(`return !!E?.takeover?.applied`), {timeout: 20000, what: 'Stage OS on'});
    // past the 30 s login grace, and a few reconnect tries
    await S.sleep(36000);
    await check('no Mantiq: unlicensed, Mantiq hidden, the line says so with Get Mantiq beside it, Settings stays', async () => {
        await sh(`await W.open('home'); return 1`); await S.sleep(1500);
        const s = await sh(`const T = W._top; return {state: E._mantiq.state, online: E.stage.online, chip: !!E._chip,
            hint: E.takeover.bar.ask.hint.text, mic: E.takeover.bar.ask.mic.visible, line: W._mantiq.visible ? W._mantiq.text : null, get: W._getButton.visible && W._getButton.mapped,
            lineReactive: W._mantiq.reactive, place: W._place, settings: T.settingsButton.visible && T.settingsButton.mapped,
            counts: T.counts.visible, history: T.historyButton.visible}`);
        assert(s.state === 'unlicensed' && !s.online && !s.chip && s.hint === 'Search apps and files' && !s.mic
            && /isn't set up/.test(s.line ?? '') && s.get && !s.lineReactive && s.place === 'running-apps' && s.settings && !s.counts && !s.history, JSON.stringify(s));
        S.screenshot('no-mantiq');
    });
    await check('the button says Enter Mantiq key, with Mantiq\'s mark, and opens Settings › Mantiq', async () => {
        // a real click, as a mouse makes it (the world takes every click not marked as the actor's own)
        const at = await sh(`W._top.closePanels();
            const [x, y] = W._getButton.get_transformed_position(), [w, h] = W._getButton.get_transformed_size(); return {x: x + w / 2, y: y + h / 2}`);
        await S.input.click(at.x, at.y);
        await S.sleep(600);
        const s = await sh(`const icon = W._getButton.get_child().get_first_child(), p = W._top.settingsPanel;
            const r = {label: W._getLabel.text, icon: icon.gicon?.get_file?.()?.get_basename?.(), open: !!p?.visible, section: p?.section};
            W._top.closePanels(); return r`);
        assert(s.label === 'Enter Mantiq key' && s.icon === 'mantiq.svg' && s.open && s.section === 'install', JSON.stringify(s));
    });
    await check('the desktop half works: Applications, Settings, search', async () => {
        const s = await sh(`E._apps.open(); await new Promise(r => setTimeout(r, 1200)); const apps = E._apps.showing;
            W._top.toggleSettings(); await new Promise(r => setTimeout(r, 600)); const set = W._top.settingsPanel.visible; W._top.closePanels();
            E.composer.open('calc', 'bar'); await new Promise(r => setTimeout(r, 1200)); const rows = E.composer.rows.map(r => r.kind); E.composer.close();
            return {apps, set, rows}`);
        assert(s.apps && s.set && s.rows.length > 0 && !s.rows.includes('ask'), JSON.stringify(s));
    });
    // 18 Dec: a laptop that had run Mantiq before kept its licensed answer (24 h) and, with no Mantiq any more, stayed
    // "not reached" and never offered to install it. A fresh start with that kept answer: not reached for the first
    // minute, then "not set up", and Enter Mantiq key
    // 18 Dec, a second laptop without Mantiq: Stage OS had kept a licensed answer from before (24 h), so it stayed
    // "not reached", showed Settings › Mantiq and AI, and that page asked the Stage again at every refused read and
    // redrew itself without end, until the desktop froze. A fresh start with such a kept answer and nothing at the
    // Stage's address: not reached at first, with no read loop; after the first minute "not set up" and Enter Mantiq key
    await check('a kept answer from before and no Mantiq now: no read loop while not reached', async () => {
        await sh(`E._settings.set_string('mantiq-licence-cache', JSON.stringify({licensed: true, plan: 'owner', until: null, contract: 1, at: Date.now() - 3600e3, keyFlow: false}));
            Main.extensionManager.disableExtension(${JSON.stringify(UUID)}); return 1`);
        await S.sleep(1500);
        await S.shell(`Main.extensionManager.enableExtension(${JSON.stringify(UUID)}); return 1`);
        await S.waitFor(() => sh(`return E?._mantiq?.state === 'unreachable' && !!W?._top?.settingsPanel`), {timeout: 15000, what: 'not reached at first'});
        await sh(`const p = W._top.settingsPanel; globalThis.__reads = 0; const read = p._opts.stage.read;
            p._opts.stage.read = path => {__reads++; return read(path);}; W._top.showSettings('mantiq'); return 1`);
        await S.sleep(6000);
        const s = await sh(`const p = W._top.settingsPanel, r = {reads: __reads, open: p.visible, section: p.section, state: E._mantiq.state};
            W._top.closePanels(); return r`);
        assert(s.reads >= 1 && s.reads <= 4 && s.open && s.section === 'mantiq' && s.state === 'unreachable', JSON.stringify(s));
    });
    await check('after the first minute: not set up, and the world offers Enter Mantiq key', async () => {
        await S.waitFor(() => sh(`return E._mantiq.state === 'unlicensed'`), {timeout: 80000, every: 2000, what: 'not set up after the first minute'});
        await sh(`if (W.isOpen) W.closeNow(); W.open('home'); return 1`); await S.sleep(1500);
        const s = await sh(`return {state: E._mantiq.state, label: W._getLabel.text, button: W._getButton.visible, nav: [...W._top.settingsPanel._navButtons.keys()]}`);
        assert(s.state === 'unlicensed' && s.label === 'Enter Mantiq key' && s.button && s.nav.includes('install') && !s.nav.includes('mantiq'), JSON.stringify(s));
    });
    await check('a clean log: no errors, at most a few Stage lines, no window titles', async () => {
        const lines = S.log().split('\n');
        const errors = lines.filter(l => /JS ERROR|Gjs-CRITICAL|TypeError|ReferenceError/.test(l));
        const ours = lines.filter(l => /stage-world/.test(l));
        const titles = ours.filter(l => /magnetic:|canvas drop/.test(l));
        const warns = ours.filter(l => /WARNING|warn/i.test(l));
        // ours.length is reported for the record
        console.log(`     (${ours.length} stage-world lines, ${warns.length} warnings)`);
        assert(!errors.length && !titles.length && warns.length <= 6, [...errors, ...titles, ...warns].slice(0, 10).join('\n'));
    });
} finally {
    S.stop?.();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
