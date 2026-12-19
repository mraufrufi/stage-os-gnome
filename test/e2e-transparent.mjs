// Transparent panels and the natural backgrounds (the owner, 17 Dec 2026: "good add all and add transparent theme also"),
// end to end in the headless GNOME Shell: Settings › Look › Panels turns the bar, cards and Now see-through in dark,
// light and another accent, and back; each natural background draws in dark and light without an error; off takes
// the class away. Safety: only the headless session's own settings change.
// Run: node test/e2e-transparent.mjs [--keep]
import * as S from './session.mjs';

const UUID = 'stage-world@invoxity.com';
let passed = 0, failed = 0;
async function check(name, fn) {
    try { await fn(); passed++; console.log(`ok   ${name}`); }
    catch (e) { failed++; console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').join('\n     ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const PRE = `
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const E = Main.extensionManager.lookup('${UUID}').stateObj, W = E?.world, set = E._settings;
    const bg = a => { const c = a.get_theme_node().get_background_color(); return [c.red, c.green, c.blue, c.alpha]; };
    const ui = Main.layoutManager.uiGroup;
`;
const sh = body => S.shell(`${PRE} ${body}`);
const NATURAL = ['aurora', 'ridges', 'northern', 'ocean', 'forest', 'dunes', 'lake', 'mist', 'sand', 'glacier'];

async function main() {
    S.start();
    await S.waitFor(() => sh(`return !!E?.takeover?.applied`), {timeout: 20000, what: 'Stage OS on'});
    await sh(`set.set_string('theme', 'dark'); set.set_string('accent', 'amber'); await sleep(300); return 1`);

    await check('Panels › Transparent: the bar, a card and Now see-through; Solid brings them back', async () => {
        const read = `const card = W.cards?.values?.().next?.().value ?? null;
            return {bar: bg(E.takeover.bar.one), now: bg(E.takeover.now.button.menu.box), cls: ui.has_style_class_name('stage-clear')}`;
        const solid = await sh(read);
        await sh(`set.set_string('panels', 'clear'); await sleep(400); return 1`);
        const clear = await sh(read);
        assert(solid.bar[3] === 255 && !solid.cls, `solid bar: ${JSON.stringify(solid)}`);
        assert(clear.cls && clear.bar[3] > 140 && clear.bar[3] < 170, `transparent bar: ${JSON.stringify(clear)}`);
        assert(clear.now[3] > 190 && clear.now[3] < 215, `transparent Now: ${JSON.stringify(clear)}`);
        await sh(`set.set_string('theme', 'light'); await sleep(400); return 1`);
        const light = await sh(read);
        assert(light.bar[0] === 255 && light.bar[3] > 140 && light.bar[3] < 170, `light transparent bar: ${JSON.stringify(light)}`);
        await sh(`set.set_string('theme', 'dark'); set.set_string('accent', 'blue'); await sleep(400); return 1`);
        const blue = await sh(`const c = new imports.gi.St.Widget({style_class: 'stage-card amber'}); W.add_child(c); await sleep(100);
            const b = bg(c); c.destroy(); return b`);
        assert(blue[2] > blue[0] && blue[3] > 140 && blue[3] < 170, `blue accent's needs-you card: ${JSON.stringify(blue)}`);
        await sh(`set.set_string('accent', 'amber'); set.set_string('panels', 'solid'); await sleep(400); return 1`);
        const back = await sh(read);
        assert(!back.cls && back.bar[3] === 255, `solid again: ${JSON.stringify(back)}`);
    });

    await check('each natural background draws in dark and light, behind the world', async () => {
        await sh(`W.open(); return 1`);
        await S.waitFor(() => sh(`return W.state === 'open'`), {what: 'the world'});
        for (const theme of ['dark', 'light']) {
            await sh(`set.set_string('theme', '${theme}'); await sleep(300); return 1`);
            for (const g of NATURAL) {
                await sh(`set.set_string('ground', '${g}'); await sleep(250); return 1`);
                if (g === 'ridges' || g === 'forest') S.screenshot(`ground-${g}-${theme}`);
            }
        }
        await sh(`set.set_string('panels', 'clear'); set.set_string('theme', 'dark'); set.set_string('ground', 'aurora'); await sleep(500); return 1`);
        S.screenshot('transparent-aurora');
        await sh(`set.set_string('panels', 'solid'); set.set_string('ground', 'stars'); await sleep(300); return 1`);
    });

    await check('the natural backgrounds drift with the world: the near land more than the far, the sky still; drift off keeps them still', async () => {
        await sh(`set.set_string('ground', 'ridges'); set.set_boolean('ground-drift', true); W.open(); await sleep(300);
            await W.flyHome(0); await sleep(300); return 1`);
        const read = `const ls = W._stars._layers ?? []; return ls.map(l => ({d: l.d, x: l.actor.translation_x, y: l.actor.translation_y,
            s: l.actor.scale_x, w: l.actor.width, room: W._stars._room}))`;
        const home = await sh(read);
        assert(home.length >= 3 && home.every(l => Math.abs(l.x) <= 1 && Math.abs(l.y) <= 1), `at home: ${JSON.stringify(home)}`);
        await sh(`const r = Object.keys(W.layout.regions).find(k => k !== 'home' && k !== 'all'); await W.flyToRegion(r, 0); await sleep(300); return r`);
        const away = await sh(read);
        const near = away.at(-1), far = away[0];
        assert(await sh(`return W._stars._sky?.length > 0 && W._stars._layers.every(l => l.d > 0)`), 'the sky is not painted still');
        assert(Math.hypot(near.x, near.y) > Math.hypot(far.x, far.y) && Math.hypot(far.x, far.y) > 0, `depth: ${JSON.stringify(away)}`);
        assert(away.every(l => Math.abs(l.x) <= l.room && Math.abs(l.y) <= l.room), `past the margin: ${JSON.stringify(away)}`);
        S.screenshot('ridges-drifted');
        await sh(`set.set_boolean('ground-drift', false); await sleep(200); return 1`);
        const still = await sh(read);
        assert(still.every(l => l.x === 0 && l.y === 0 && l.s === 1), `drift off: ${JSON.stringify(still)}`);
        await sh(`set.set_boolean('ground-drift', true); set.set_string('ground', 'stars'); await sleep(200); return 1`);
        assert(await sh(`return !W._stars._layers && !W._stars._holder?.visible && !W._stars._holder?.get_n_children()`), 'layers left after going back to the stars');
    });

    await check('off: no transparent class left on the shell', async () => {
        const r = await sh(`set.set_string('panels', 'clear'); await sleep(300);
            Main.extensionManager.disableExtension('${UUID}'); await sleep(800);
            const left = ui.has_style_class_name('stage-clear');
            Main.extensionManager.enableExtension('${UUID}'); await sleep(1500);
            const E2 = Main.extensionManager.lookup('${UUID}').stateObj; E2._settings.set_string('panels', 'solid');
            return left`);
        assert(r === false, 'stage-clear stayed on the UI group');
    });

    await check('no errors from the extension in the shell log', async () => {
        const lines = S.log().split('\n'), bad = [];
        lines.forEach((l, i) => {
            if (/JS ERROR|Gjs-CRITICAL|TypeError/.test(l) && lines.slice(i, i + 8).some(x => x.includes('stage-world@invoxity.com')))
                bad.push(lines.slice(i, i + 4).join(' | '));
        });
        assert(!bad.length, bad.slice(0, 5).join('\n'));
    });
}
main().catch(e => { failed++; console.log('FAIL ' + e.message); })
    .finally(() => { console.log(`\n${passed} passed, ${failed} failed`); if (!process.argv.includes('--keep')) S.stop(); process.exit(failed ? 1 : 0); });
