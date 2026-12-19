// Settings on a short screen (18 Dec, a 1366 x 768 laptop: the side list, with Mantiq's sections, was taller than the
// window and pushed Settings past the top of the screen). The window stays on the screen, the side list scrolls inside
// it, its last section can be reached, and the section's own page shows beside it.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
import {readFileSync} from 'node:fs';

const assert = (v, m) => {if (!v) throw new Error(m);};
let passed = 0, failed = 0;
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
const sh = body => S.shell(`const W = world, P = W._top.settingsPanel, sleep = ms => new Promise(r => setTimeout(r, ms));
    const walk = (a, f, out = []) => {if (f(a)) out.push(a); for (const c of a.get_children?.() ?? []) walk(c, f, out); return out;};
    const box = a => {const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h)};};
    ${body}`);

const licensed = JSON.parse(readFileSync(new URL('./fixtures/contract-v1/settings-schema.licensed.json', import.meta.url), 'utf8'));
const fake = await startFakeStage();
fake.json['/api/licence'] = {licensed: true, plan: 'licence', until: '2027-12-17', status: 'active', line: 'Active.', contract: 1, version: '1.4.2'};
fake.json['/api/settings/schema'] = licensed;
// AI engines as Mantiq answers them, with an API key still to enter (the longest page)
fake.json['/api/engines'] = JSON.parse(readFileSync(new URL('./fixtures/contract-v1/engines.apikey.json', import.meta.url), 'utf8'));
fake.set({contract: 1, settingsRev: licensed.rev, licensed: true, cards: [], decisions: [], busy: false});

try {
    S.start(process.env.SETTINGS_SIZE ?? '1366x768');
    await S.waitFor(() => S.shell('return !!(ext.stage?.online && ext.takeover?.applied && ext._mantiq?.state === "licensed")'),
        {timeout: 30000, what: 'on, licensed by the fake Stage'});
    await sh(`await W.open(); await sleep(600); W._top.showSettings('m:licence'); return 1`);
    await S.waitFor(() => sh(`return P._navButtons.has('m:licence') && P.section === 'm:licence'`), {what: 'Settings › Licence'});
    await S.sleep(600);

    await check('the window stays on the screen; the side list scrolls inside it', async () => {
        const r = await sh(`const [sw, shh] = [global.stage.width, global.stage.height];
            return {screen: [sw, shh], panel: box(P), list: box(P._navScroll), listH: P._navScroll.get_child().get_preferred_height(-1)[1]}`);
        const {panel: p, list: l} = r;
        assert(p.x >= 0 && p.y >= 0 && p.x + p.w <= r.screen[0] && p.y + p.h <= r.screen[1], JSON.stringify(r));
        assert(l.y >= p.y && l.y + l.h <= p.y + p.h, `list outside: ${JSON.stringify(r)}`);
        const strip = await sh(`const a = global.stage.get_actor_at_pos(imports.gi.Clutter.PickMode.REACTIVE, P.get_transformed_position()[0] + 24, P.get_transformed_position()[1] + 200);
            let x = a; while (x && x !== P) x = x.get_parent(); return !!x`);
        assert(strip, 'something sits over Settings\' side list (the bar\'s app strip?)');
        const head = await sh(`return walk(P, x => x instanceof imports.gi.St.Label && x.text === 'MANTIQ').map(x => x.clutter_text.get_layout().is_ellipsized())`);
        assert(head.length === 1 && head[0] === false, `MANTIQ cut short: ${JSON.stringify(head)}`);
        assert(await sh(`return !W._mantiq.visible`), 'the Mantiq line shows over Settings');
        assert(r.listH > l.h, `no need to scroll here, the test proves nothing: ${JSON.stringify(r)}`);
        S.screenshot('settings-small');
    });

    await check('the last section is reached by scrolling, and its page shows beside the list', async () => {
        const r = await sh(`const b = P._navButtons.get('m:licence'); const adj = P._navScroll.vadjustment;
            adj.value = adj.upper - adj.page_size; await sleep(200);
            const p = box(P), bb = box(b), title = box(P._title);
            return {p, b: bb, title, titleText: P._title.text}`);
        assert(r.b.y >= r.p.y && r.b.y + r.b.h <= r.p.y + r.p.h, `Licence not inside: ${JSON.stringify(r)}`);
        assert(r.titleText === 'Licence' && r.title.y >= r.p.y && r.title.x > r.b.x + r.b.w - 10, JSON.stringify(r));
        S.screenshot('settings-small-end');
    });
    await check('Mantiq\'s version shows under Stage OS\'s, as Mantiq names it', async () => {
        const v = await sh(`return P._mVersion.visible && P._mVersion.mapped ? P._mVersion.text : null`);
        assert(v === 'Mantiq · 1.4.2', JSON.stringify(v));
    });
    await check('arrows show where the list goes on: down only while rows are below, up only while rows are above; a click scrolls', async () => {
        const st = `({up: P._navUp.visible && P._navUp.mapped, down: P._navDown.visible && P._navDown.mapped})`;
        const top = await sh(`const adj = P._navScroll.vadjustment; adj.value = 0; await sleep(200); return ${st}`);
        assert(!top.up && top.down, `at the top: ${JSON.stringify(top)}`);
        const edge = await sh(`const l = box(P._navScroll), d = box(P._navDown.get_parent()); return {l, d}`);
        assert(Math.abs(edge.d.y + edge.d.h - (edge.l.y + edge.l.h)) <= 1, `the down arrow is not at the list's bottom edge: ${JSON.stringify(edge)}`);
        S.screenshot('settings-small-arrow-down');
        const moved = await sh(`const adj = P._navScroll.vadjustment; P._navDown.emit('clicked', 1); await sleep(400);
            return {value: adj.value, ...${st}}`);
        assert(moved.value > 0 && moved.up, `the down arrow did not scroll: ${JSON.stringify(moved)}`);
        const end = await sh(`const adj = P._navScroll.vadjustment; adj.value = adj.upper - adj.page_size; await sleep(200); return ${st}`);
        assert(end.up && !end.down, `at the end: ${JSON.stringify(end)}`);
        S.screenshot('settings-small-arrow-up');
        const back = await sh(`const adj = P._navScroll.vadjustment, v = adj.value; P._navUp.emit('clicked', 1); await sleep(400); return {before: v, after: adj.value}`);
        assert(back.after < back.before, `the up arrow did not scroll: ${JSON.stringify(back)}`);
        const tall = await sh(`const adj = P._navScroll.vadjustment; return adj.upper <= adj.page_size + 1`);
        if (tall) assert(false, 'the list fits here; the arrows prove nothing');
    });
    await check('every page fits: no line cut short, nothing past the window\'s right edge (AI engines, Licence, Places, Look, Privacy)', async () => {
        const bad = [];
        for (const sec of ['mantiq', 'm:licence', 'm:voice', 'places', 'look', 'bar', 'privacy']) {
            const r = await sh(`P.show(${JSON.stringify(sec)}); await sleep(500);
                const p = box(P), out = [];
                for (const a of walk(P._body, x => x.mapped && x.visible)) {
                    const b = box(a);
                    if (b.w > 2 && b.x + b.w > p.x + p.w + 1) out.push('past: ' + (a.text ?? a.accessible_name ?? a.style_class) + ' ' + (b.x + b.w - p.x - p.w));
                    if (a instanceof imports.gi.St.Label && !(a.get_parent() instanceof imports.gi.St.Button) && a.clutter_text.get_layout().is_ellipsized())
                        out.push('cut: ' + a.text);
                }
                return out`);
            for (const x of r) bad.push(`${sec}: ${x}`);
            if (sec === 'mantiq' || sec === 'm:licence') S.screenshot(`settings-small-${sec.replace(':', '-')}`);
        }
        S.screenshot('settings-small-engines');
        assert(!bad.length, JSON.stringify(bad.slice(0, 12)));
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
