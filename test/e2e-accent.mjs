// The accent colour (the owner, 16 Dec: "add option to select primary color like now it yellow; add few options that
// look good with light and dark"): Settings › Look › Accent; the needs-you chip, cards and counts take it, in the dark
// and the light look; amber is as before. A fake Stage, never the real one.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
const UUID = 'stage-world@invoxity.com';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
const sh = body => S.shell(`const E = Main.extensionManager.lookup('${UUID}').stateObj, W = E?.world, B = E?.takeover?.bar;
    const fg = a => {const c = a.get_theme_node().get_foreground_color(); return '#' + [c.red, c.green, c.blue].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();};
    const bg = a => {const c = a.get_theme_node().get_background_color(); return '#' + [c.red, c.green, c.blue].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();};
    ${body}`);
const now = Date.now();
const CARDS = [
    {id: 'reply-ali', kind: 'note', title: 'Reply to Ali about the invoice', status: 'needs-you', importance: 'high',
        lines: ['He asked twice; a draft is ready.'], createdAt: now - 7200e3, updatedAt: now - 7200e3,
        actions: [{label: 'Send the draft', say: 'Send the draft on card reply-ali'}]},
    {id: 'inbox', kind: 'note', title: 'Sorting the inbox', status: 'working', lines: ['31 of 120 mails read'], progress: 0.26,
        createdAt: now - 600e3, updatedAt: now - 600e3},
];
try {
    const fake = await startFakeStage();
    S.start('1920x1080');
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.stage)`), {timeout: 20000, what: 'Stage OS on'});
    await S.waitFor(() => sh(`return E.stage.online`), {timeout: 15000, what: 'reading the fake Stage'});
    fake.set({cards: CARDS, decisions: [], busy: false});
    await sh(`await W.open('home'); return 1`);
    await S.waitFor(() => sh(`return W.state === 'open' && [...W.cards.values()].some(c => c.cardId === 'reply-ali')`), {what: 'cards'});
    await S.sleep(1500);
    // the hand and its number in the accent (design A, 17 Dec): the number's colour
    const count = `B ? fg(E._chip._count) : null`;
    // with the system monitor on the bar, "1 needs you" still reads whole (16 Dec: it was cut to "needs …")
    await check('the bar: the needs-you chip, the bell, CPU and RAM and the time all fit, nothing cut short', async () => {
        const s = await sh(`const w = a => Math.round(a.get_preferred_width(-1)[1]);
            const l = E._chip._label; return {label: l.text, cut: l.clutter_text.get_layout().is_ellipsized(), status: Math.round(B.parts.status.width),
            want: w(Main.panel._leftBox) + w(Main.panel._rightBox), sys: !!E._sysmon}`);
        assert(s.sys && !s.cut && s.want <= s.status + 1, JSON.stringify(s));
    });
    await check('amber by default: no accent class; the needs-you count is amber as before', async () => {
        const s = await sh(`return {cls: Main.layoutManager.uiGroup.get_style_class_name(), count: ${count}}`);
        assert(!/stage-accent-/.test(s.cls ?? '') && s.count === '#FFB300', JSON.stringify(s));
        S.screenshot('accent-amber');
    });
    for (const [id, main] of [['blue', '#5AB0FF'], ['green', '#3DD68C'], ['violet', '#A78BFA'], ['pink', '#F472B6'], ['teal', '#2DD4BF']]) {
        await check(`${id}: the count, the needs-you card's mark and Settings follow; light keeps its own shades`, async () => {
            await sh(`E._settings.set_string('accent', '${id}'); return 1`); await S.sleep(500);
            const s = await sh(`const c = [...W.cards.values()].find(c => c.cardId === 'reply-ali'); const n = c.get_theme_node();
                const col = n.get_border_color(imports.gi.St.Side.LEFT); const hex = '#' + [col.red, col.green, col.blue].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
                return {cls: Main.layoutManager.uiGroup.has_style_class_name('stage-accent-${id}'), count: ${count}, edge: hex, w: n.get_border_width(imports.gi.St.Side.LEFT), classes: c.get_style_class_name()}`);
            assert(s.cls && s.count === main.toUpperCase() && s.edge === main.toUpperCase(), JSON.stringify(s));
            S.screenshot(`accent-${id}-dark`);
            await sh(`E._settings.set_string('theme', 'light'); return 1`); await S.sleep(600);
            S.screenshot(`accent-${id}-light`);
            await sh(`E._settings.set_string('theme', 'dark'); return 1`); await S.sleep(400);
        });
    }
    await check('Settings › Look › Accent: six choices, the chosen one ringed; a click changes it', async () => {
        await sh(`W._top.settingsButton.emit('clicked', 1); await new Promise(r => setTimeout(r, 400));
            const Q = W._top.settingsPanel; Q._navButtons.get('look').emit('clicked', 1); return 1`);
        await S.sleep(500);
        const s = await sh(`const Q = W._top.settingsPanel; const find = (a, n) => {if (a.accessible_name === n) return a; for (const c of a.get_children?.() ?? []) {const r = find(c, n); if (r) return r;} return null;};
            const names = ['Amber','Blue','Green','Violet','Pink','Teal'].map(n => !!find(Q._body, 'Accent: ' + n));
            const teal = find(Q._body, 'Accent: Teal'); teal.emit('clicked', 1); await new Promise(r => setTimeout(r, 300));
            return {names, now: E._settings.get_string('accent'), ringed: find(Q._body, 'Accent: Teal').has_style_pseudo_class('checked')}`);
        assert(s.names.every(Boolean) && s.now === 'teal' && s.ringed, JSON.stringify(s));
        S.screenshot('accent-settings');
        await sh(`W._top.settingsPanel.close(); return 1`);
    });
    await check('back to amber: the class goes', async () => {
        await sh(`E._settings.reset('accent'); E._settings.reset('theme'); return 1`); await S.sleep(500);
        assert(!(await sh(`return /stage-accent-/.test(Main.layoutManager.uiGroup.get_style_class_name() ?? '')`)), 'class left');
    });
    await check('no extension errors', async () => {const e = S.log().split('\n').filter(l => /JS ERROR|Gjs-CRITICAL/.test(l)); assert(!e.length, e.slice(0, 8).join('\n'));});
    fake.close?.();
} finally {console.log(`\n${passed} passed, ${failed} failed`); S.stop();}
process.exitCode = failed ? 1 : 0;
