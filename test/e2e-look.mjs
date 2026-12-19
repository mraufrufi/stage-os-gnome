// The look, end to end in the headless GNOME Shell: the world's places as the template draws them (no frame, the
// name in spaced capitals, how many in a fainter grey, Needs you with an amber dot), the light look by the setting
// `theme` (dark, light, follow GNOME's Dark Style switch), Urdu in Nastaliq, and all of it gone when off.
//
// Safety: only the headless session's own settings change (its own HOME and dconf).
// Run: node test/e2e-look.mjs [--keep]
import * as S from './session.mjs';

const UUID = 'stage-world@invoxity.com';
const keep = process.argv.includes('--keep');
let passed = 0, failed = 0;
async function check(name, fn) {
    try {
        await sh(`E.world?.closeNow(); E.composer?.close(); return 1`).catch(() => {});
        await S.sleep(200);
        await fn();
        passed++;
        console.log(`ok   ${name}`);
    } catch (e) {
        failed++;
        console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').join('\n     ')}`);
    }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

const PRE = `
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const E = Main.extensionManager.lookup('${UUID}').stateObj;
    const W = E?.world;
    const iface = () => new imports.gi.Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const fg = a => { const c = a.get_theme_node().get_foreground_color(); return [c.red, c.green, c.blue]; };
    const bg = a => { const c = a.get_theme_node().get_background_color(); return [c.red, c.green, c.blue, c.alpha]; };
    const ui = () => Main.layoutManager.uiGroup;
`;
const sh = body => S.shell(`${PRE} ${body}`);
const dark = rgb => rgb.reduce((a, b) => a + b, 0) / 3 < 110;

async function main() {
    S.start();
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.focus)`), {timeout: 20000, what: 'Stage OS on'});
    S.launch('gnome-clocks');
    await S.waitFor(() => sh(`return global.get_window_actors().some(a => a.meta_window.get_title() === 'Clocks')`),
        {timeout: 15000, what: 'Clocks open'});

    await check('places as Stage v4 draws them: no frame, the name in spaced capitals, the count in a badge, amber for Needs you', async () => {
        // a critical notification is a card in Needs you
        await sh(`const MT = await import('resource:///org/gnome/shell/ui/messageTray.js');
            const src = new MT.Source({title: 'Disks', iconName: 'drive-harddisk-symbolic'});
            Main.messageTray.add(src);
            src.addNotification(new MT.Notification({source: src, title: 'Disk failing', body: 'Back up now',
                urgency: MT.Urgency.CRITICAL}));
            globalThis.__src = src; return 1`);
        await sh(`W.open(); return 1`);
        await S.waitFor(() => sh(`return W.state === 'open' && W.regions.has('needs')`), {what: 'the world with Needs you'});
        await S.sleep(800);
        const r = await sh(`const n = W.regions.get('needs'), m = [...W.regions.entries()].find(([id]) => id !== 'needs')?.[1];
            return {name: n._label.text, count: n._count.text, dot: n._dot.visible, dotBg: bg(n._dot), frame: bg(n)[3],
                nameFg: fg(n._label), countFg: fg(n._count), other: m ? {name: m._label.text, count: m._count.text,
                dot: m._dot.visible, nameFg: fg(m._label), countFg: fg(m._count)} : null}`);
        // v4 (11 Dec): no dot; the count's round badge carries the amber
        assert(r.name === 'NEEDS YOU' && r.count === '1' && !r.dot && r.frame === 0, JSON.stringify(r));
        assert(r.countFg[0] === 255 && r.countFg[1] === 201, `the Needs you count is not amber: ${r.countFg}`);
        assert(r.other && !r.other.dot && r.other.count === '1', JSON.stringify(r.other));
        const sum = c => c.reduce((a, b) => a + b, 0);
        // another place's count is the label's grey, not amber
        assert(sum(r.other.countFg) <= sum(r.other.nameFg) && r.other.countFg[0] !== 255, `another count: ${r.other.countFg} vs ${r.other.nameFg}`);
        S.screenshot('look-places');
        await sh(`globalThis.__src.destroy(); return 1`);
    });

    await check('dark by default; theme light: the world, the bar, Now and the composer turn light', async () => {
        let r = await sh(`return {cls: ui().has_style_class_name('stage-light'), clock: fg(E.takeover.bar.clock)}`);
        assert(!r.cls && !dark(r.clock), `dark by default: ${JSON.stringify(r)}`);
        await sh(`E._settings.set_string('theme', 'light'); await sleep(300); W.open(); await sleep(800); return 1`);
        r = await sh(`const g = W.regions.values().next().value;
            return {cls: ui().has_style_class_name('stage-light'), light: E.takeover.light, clock: fg(E.takeover.bar.clock),
                label: g ? fg(g._label) : null}`);
        // region labels are v4's muted grey (#6A6A78, average 110.7): dark enough on the light ground
        assert(r.cls && r.light && dark(r.clock) && r.label && r.label.reduce((a, b) => a + b, 0) / 3 < 128, JSON.stringify(r));
        S.screenshot('look-light');
        await sh(`W.closeNow(); E.composer.open('', 'bar'); await sleep(500); return 1`);
        const comp = await sh(`return bg(E.composer._panel)`);
        assert(comp[0] > 200, `the composer is not light: ${comp}`);
        await sh(`E.composer.close(); E.takeover.now.button.menu.open(); await sleep(600); return 1`);
        const now = await sh(`const m = E.takeover.now.button.menu.box; const r = {box: bg(m), text: fg(m),
                bms: ui().has_style_class_name('bms-popup-background-dark')};
            E.takeover.now.button.menu.close(); return r`);
        // beside blur-my-shell its own popup glass stays (docs/gap.md): then Now is that dark glass, white on dark
        if (now.bms) assert(!dark(now.text), `Now's text on blur-my-shell's dark glass: ${JSON.stringify(now)}`);
        else assert(now.box[0] > 200 && dark(now.text), `Now is not light: ${JSON.stringify(now)}`);
    });

    await check('the ground as Mantiq\'s Stage: flat #0A0A0D or #F6F6F8, with its 210 stars (still on the desktop, drifting in the world)', async () => {
        const read = () => sh(`W.open(); await sleep(900); W._stars.queue_repaint(); await sleep(300);
            const desk = E.takeover.grounds[0], ds = desk.get_first_child();
            const before = W._stars.placed.slice(0, 3).map(p => p.x);
            W.setCamera({...W.cam, x: W.cam.x + 400}); await sleep(300);
            const after = W._stars.placed.slice(0, 3).map(p => p.x);
            const r = {world: bg(W._ground), desk: bg(desk), stars: W._stars.placed.length, alphas: [...new Set(W._stars.placed.map(p => p.a))].sort(),
                deskStars: ds?.constructor.name, moved: before.some((x, i) => x !== after[i])};
            W.closeNow(); await sleep(300); return r`);
        await sh(`E._settings.set_string('theme', 'dark'); await sleep(300); return 1`);
        let r = await read();
        assert(JSON.stringify(r.world) === '[10,10,13,255]' && JSON.stringify(r.desk) === '[10,10,13,255]', JSON.stringify(r));
        assert(r.stars === 210 && JSON.stringify(r.alphas) === '[0.12,0.2,0.3]' && r.deskStars === 'StageStars' && r.moved, JSON.stringify(r));
        await sh(`E._settings.set_string('theme', 'light'); await sleep(300); return 1`);
        r = await read();
        assert(JSON.stringify(r.world) === '[246,246,248,255]' && JSON.stringify(r.alphas) === '[0.08,0.12,0.18]', JSON.stringify(r));
        await sh(`E._settings.set_string('theme', 'dark'); return 1`);
    });

    await check('contours, dots and paper: drawn once a little bigger, slid by the camera without drawing again', async () => {
        for (const ground of ['contours', 'dots', 'paper']) {
            const r = await sh(`E._settings.set_string('ground', '${ground}'); E._settings.set_boolean('ground-drift', true);
                W.open(); await sleep(900);
                const S = W._stars; let paints = 0; const id = S.connect('repaint', () => paints++);
                const t0 = [S.translation_x, S.translation_y];
                for (let i = 1; i <= 12; i++) {W.setCamera({...W.cam, x: W.cam.x + 37 * i, y: W.cam.y - 23 * i}); await sleep(20);}
                await sleep(200);
                const r = {paints, moved: S.translation_x !== t0[0] || S.translation_y !== t0[1], size: [S.width, S.height],
                    screen: [W.width, W.height], t: [S.translation_x, S.translation_y]};
                S.disconnect(id); return r`);
            S.screenshot(`ground-${ground}-slid`);
            await sh(`W.closeNow(); await sleep(300); return 1`);
            assert(r.paints === 0 && r.moved, `${ground}: ${JSON.stringify(r)}`);
            assert(r.size[0] > r.screen[0] && r.size[1] > r.screen[1] && r.t[0] <= 0 && r.t[1] <= 0
                && r.t[0] + r.size[0] >= r.screen[0] && r.t[1] + r.size[1] >= r.screen[1], `${ground} covers: ${JSON.stringify(r)}`);
        }
        const r = await sh(`E._settings.set_string('ground', 'stars'); await sleep(300); W.open(); await sleep(900);
            const S = W._stars, r = {size: [S.width, S.height], screen: [W.width, W.height], t: [S.translation_x, S.translation_y]};
            W.closeNow(); await sleep(300); return r`);
        assert(JSON.stringify(r.size) === JSON.stringify(r.screen) && r.t[0] === 0 && r.t[1] === 0, `stars as before: ${JSON.stringify(r)}`);
    });

    await check('theme follow: GNOME\'s Dark Style switch decides, at once', async () => {
        await sh(`E._settings.set_string('theme', 'follow'); iface().set_string('color-scheme', 'prefer-dark'); await sleep(300); return 1`);
        assert(!(await sh(`return ui().has_style_class_name('stage-light')`)), 'light with Dark Style on');
        await sh(`iface().set_string('color-scheme', 'default'); await sleep(300); return 1`);
        assert(await sh(`return ui().has_style_class_name('stage-light')`), 'dark with Dark Style off');
        await sh(`E._settings.set_string('theme', 'dark'); await sleep(300); return 1`);
        assert(!(await sh(`return ui().has_style_class_name('stage-light')`)), 'still light on dark');
    });

    await check('Urdu takes Nastaliq, Latin keeps Ubuntu Sans', async () => {
        const r = await sh(`const St = imports.gi.St;
            const l = new St.Label({text: 'Stage اردو'}); ui().add_child(l); await sleep(200);
            const it = l.clutter_text.get_layout().get_iter(); const fams = [];
            do { const run = it.get_run_readonly(); if (run) fams.push(run.item.analysis.font.describe().get_family()); } while (it.next_run());
            l.destroy(); return fams`);
        assert(r.some(f => /Ubuntu Sans/.test(f)) && r.some(f => /Nastaliq/.test(f)), JSON.stringify(r));
    });

    await check('off: no light class, no Urdu face, the places gone with the world', async () => {
        await sh(`E._settings.set_string('theme', 'light'); await sleep(200); return 1`);
        const r = await sh(`Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100); await sleep(300);
            const off = {light: ui().has_style_class_name('stage-light'), urdu: ui().has_style_class_name('stage-plain-urdu')};
            Main.extensionManager.enableExtension('${UUID}');
            for (let i = 0; i < 50 && !Main.extensionManager.lookup('${UUID}').stateObj.takeover?.applied; i++) await sleep(200);
            const on = {light: ui().has_style_class_name('stage-light')};
            Main.extensionManager.lookup('${UUID}').stateObj._settings.set_string('theme', 'dark');
            return {off, on}`);
        assert(!r.off.light && !r.off.urdu && r.on.light, JSON.stringify(r));
    });

    await check('no errors from the extension in the shell log', async () => {
        const lines = S.log().split('\n');
        const bad = [];
        lines.forEach((l, i) => {
            if (!/JS ERROR|Error|Gjs-CRITICAL/.test(l)) return;
            const stack = [];
            for (let j = i + 1; j < lines.length && /^(== Stack trace|#\d|\S*@(file|resource):)/.test(lines[j]); j++)
                stack.push(lines[j]);
            if ([l, ...stack].some(x => x.includes(UUID))) bad.push(l);
        });
        assert(!bad.length, bad.slice(0, 5).join('\n'));
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    if (!keep) S.stop();
    process.exit(failed ? 1 : 0);
}

main().catch(e => {
    console.error(e);
    if (!keep) S.stop();
    process.exit(2);
});
