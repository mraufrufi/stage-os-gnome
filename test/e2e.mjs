// End-to-end checks in a headless GNOME Shell (tools/nested.sh): real apps, real input through virtual devices,
// screenshots in .nested/shots/. Run: node test/e2e.mjs [--keep] (keep leaves the session running).
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';

const keep = process.argv.includes('--keep');
let passed = 0, failed = 0;
async function check(name, fn) {
    try {
        await fn();
        passed++;
        console.log(`ok   ${name}`);
    } catch (e) {
        failed++;
        console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').join('\n     ')}`);
    }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const state = () => S.shell(`return {state: world.state, cam: world.cam, n: world.tiles.size,
    focus: global.display.focus_window?.get_title() ?? null, overview: Main.overview.visible}`);
const settle = () => S.waitFor(async () => {
    const s = await state();
    return (s.state === 'open' || s.state === 'closed') && s;
}, {what: 'world to settle'});
const pressSuper = () => S.shell(`global.display.emit('overlay-key'); return 1`);
const tileCentre = title => S.shell(`
    const t = [...world.tiles.values()].find(t => t.metaWindow.get_title().includes(${JSON.stringify(title)}));
    if (!t) return null;
    await world.flyToRegion(t.geom.region);
    const [x, y] = t.get_transformed_position(), [w, h] = t.get_transformed_size();
    return {x: x + w / 2, y: y + h * 0.4};`);

export async function setupApps() {
    S.launch('gnome-calculator');
    S.launch('gnome-text-editor');
    S.launch('nautilus', '--new-window', '/usr/share');
    S.launch('gnome-clocks');
    S.launch('gnome-characters');
    await S.waitFor(() => S.shell(`return global.get_window_actors().filter(a => !a.meta_window.skip_taskbar).length >= 5`),
        {what: '5 app windows', timeout: 30000});
    await S.sleep(1500);
    // GNOME starts in its overview; with the takeover the world opens at login instead: start from the desktop
    await S.shell(`Main.overview.hide(); world?.closeNow(); return 1`);
    await S.sleep(800);
}

async function main() {
    const fake = await startFakeStage();
    S.start();
    await setupApps();

    await check('extension is active and owns the overview toggle', async () => {
        const r = await S.shell(`return {st: Main.extensionManager.lookup('stage-world@invoxity.com').state,
            own: Object.hasOwn(Main.overview, 'toggle')}`);
        assert(r.st === 1 && r.own, JSON.stringify(r));
    });

    await check('Super opens the world with a live tile per window', async () => {
        await pressSuper();
        const s = await settle();
        const n = await S.shell(`return global.get_window_actors().filter(a => !a.meta_window.skip_taskbar).length`);
        assert(s.state === 'open', `state ${s.state}`);
        assert(s.n === n, `${s.n} tiles for ${n} windows`);
        assert(!s.overview, 'GNOME overview opened too');
        const live = await S.shell(`return [...world.tiles.values()].every(t => t._clone && t._clone.source === t.metaWindow.get_compositor_private())`);
        assert(live, 'a tile is not a live clone of its window');
        S.screenshot('e2e-world');
    });

    await check('the opening flight takes about half a second', async () => {
        await S.shell(`world.closeNow(); return 1`);
        const ms = await S.shell(`const t0 = Date.now(); world.open();
            await new Promise(r => { const id = world.connect('camera-changed', () => {});
                const poll = () => world.state === 'open' ? (world.disconnect(id), r()) : setTimeout(poll, 10); poll(); });
            return Date.now() - t0;`);
        assert(ms >= 350 && ms <= 900, `${ms} ms`);
    });

    await check('the wheel zooms about the pointer', async () => {
        const before = (await state()).cam;
        await S.input.scroll(960, 600, 'up');
        await S.sleep(400);
        const after = (await state()).cam;
        assert(after.k > before.k * 1.15, `k ${before.k} -> ${after.k}`);
        await S.input.scroll(960, 600, 'down');
        await S.sleep(400);
        const back = (await state()).cam;
        assert(Math.abs(back.k - before.k) / before.k < 0.02, `k back ${back.k} vs ${before.k}`);
    });

    await check('dragging the ground pans the camera', async () => {
        const before = (await state()).cam;
        // bare ground in the bottom-right corner, above the bar
        await S.input.drag(1880, 990, 1680, 890);
        await S.sleep(200);
        const after = (await state()).cam;
        const dx = (before.x - after.x) * before.k, dy = (before.y - after.y) * before.k;
        assert(Math.abs(dx + 200) < 15 && Math.abs(dy + 100) < 15, `moved ${dx}, ${dy}`);
        assert((await state()).state === 'open', 'a drag closed the world');
    });

    await check('Home flies back to the calm home', async () => {
        await S.input.key(0xff50);
        await S.sleep(800);
        const r = await S.shell(`const h = world.homeCamera(); return Math.abs(h.k - world.cam.k) < 1e-6 && Math.abs(h.x - world.cam.x) < 1e-3`);
        assert(r, 'not at home');
    });

    await check('clicking a tile flies into that window and focuses it', async () => {
        const c = await tileCentre('Clocks');
        assert(c, 'no Clocks tile');
        await S.input.click(c.x, c.y);
        await S.sleep(250);
        S.screenshot('e2e-fly-in');
        const s = await settle();
        assert(s.state === 'closed', `state ${s.state}`);
        assert(s.focus === 'Clocks', `focus ${s.focus}`);
        // the flight ended with the picture on the real window
        const ok = await S.shell(`return world.cam.k > 1.5`);
        assert(ok, 'did not zoom into the window');
    });

    // 0d0e956 (the owner's choice): with apps open, Super opens Running apps; Escape then goes to Stage home, then the
    // whole canvas; a second Super goes from Running apps to Stage home
    await check('Super flies to Running apps from the focused window; Escape: Stage home, then the whole canvas; Super returns', async () => {
        await pressSuper();
        await S.sleep(100);
        const early = await S.shell(`return world.cam.k`);
        const s = await settle();
        assert(early > s.cam.k * 1.3, `started at k ${early}, landed at ${s.cam.k}`);
        assert(await S.shell(`return world._place === 'running-apps'`), 'Super did not open Running apps');
        await S.input.key(0xff1b);
        await settle();
        assert(await S.shell(`return world._place === 'home' && world.state === 'open'`), 'the first Escape did not go to Stage home');
        await S.input.key(0xff1b);
        await settle();
        assert(await S.shell(`return world._place === 'all' && world.state === 'open'`), 'the second Escape did not show the whole canvas');
        await pressSuper();
        const c = await settle();
        assert(c.state === 'open' && await S.shell(`return world._place === 'running-apps'`), JSON.stringify(c));
        await S.shell(`world.closeNow(); return 1`);
    });

    await check('a later single Super goes from Running apps to Stage home, and stays open', async () => {
        await S.sleep(700);   // apart from the last check's Super
        await pressSuper();
        await settle();
        await S.sleep(700);   // later: two presses within 350 ms are a double Super (Applications)
        const before = await S.shell(`return world._place`);
        await pressSuper();
        const s = await settle();
        const place = await S.shell(`return world._place`);
        assert(s.state === 'open' && place === 'home', `${s.state} at ${place} (from ${before})`);
        await S.shell(`world.closeNow(); return 1`);
    });

    await check('arrow keys and Enter pick a window', async () => {
        await pressSuper();
        await settle();
        const sel0 = await S.shell(`return world._selected?.metaWindow?.get_title() ?? null`);
        // the selected tile may sit at an edge (window sizes differ with other extensions): try each way
        let sel1 = sel0;
        for (const key of [0xff53, 0xff51, 0xff54, 0xff52]) {   // Right, Left, Down, Up
            await S.input.key(key);
            await S.sleep(200);
            sel1 = await S.shell(`return world._selected?.metaWindow?.get_title() ?? null`);
            if (sel1 && sel1 !== sel0) break;
        }
        if (!(sel1 && sel1 !== sel0)) await S.input.key(0xff1b);   // leave the world closed for the next check
        assert(sel1 && sel1 !== sel0, `${sel0} -> ${sel1}`);
        await S.input.key(0xff0d); // Return
        const s = await settle();
        assert(s.state === 'closed' && s.focus === sel1, JSON.stringify(s));
    });

    await check('typing opens the composer over the world; choosing a result leaves the world', async () => {
        await pressSuper();
        await settle();
        await S.input.key(0x0063); // c
        await S.sleep(500);
        const r = await S.shell(`const c = ext.composer; return {open: c.isOpen, text: c.text, st: world.state, ov: Main.overview.visible}`);
        assert(r.open && r.text === 'c' && r.st === 'open' && !r.ov, JSON.stringify(r));
        S.screenshot('e2e-search');
        // Clocks is the top hit: Enter brings it forward and the world steps aside (logged as a search)
        await S.input.key(0x006c); // l
        await S.input.key(0x006f); // o
        await S.input.key(0x0063); // c
        await S.sleep(400);
        await S.input.key(0xff0d); // Return
        await S.waitFor(async () => (await state()).state === 'closed', {what: 'the world closed'});
        await S.sleep(300);
        const after = await S.shell(`return {open: ext.composer.isOpen, focus: global.display.focus_window?.get_wm_class() ?? null}`);
        assert(!after.open && /clocks/i.test(after.focus ?? ''), JSON.stringify(after));
    });

    await check('Super+A still opens GNOME app grid', async () => {
        await S.shell(`Main.overview.showApps(); return 1`);
        await S.sleep(800);
        const r = await S.shell(`return {ov: Main.overview.visible, st: world.state}`);
        assert(r.ov && r.st === 'closed', JSON.stringify(r));
        await S.shell(`Main.overview.hide(); return 1`);
        await S.sleep(800);
    });

    await check('a window opened while the world is open gets a tile', async () => {
        await pressSuper();
        const s0 = await settle();
        S.launch('gnome-text-editor', '--new-window');
        await S.waitFor(async () => (await state()).n === s0.n + 1, {what: 'new tile', timeout: 15000});
        await S.sleep(500);
        S.screenshot('e2e-new-window');
    });

    await check('a window closed while the world is open loses its tile', async () => {
        const s0 = await state();
        await S.shell(`const t = [...world.tiles.values()].find(t => t.metaWindow.get_title().includes('Characters'));
            t.metaWindow.delete(global.get_current_time()); return 1`);
        await S.waitFor(async () => (await state()).n === s0.n - 1, {what: 'tile removed', timeout: 10000});
        await S.input.key(0xff1b);
        await settle();
    });

    await check('turning the extension off restores GNOME overview, on again works', async () => {
        await S.shell(`Main.extensionManager.disableExtension('stage-world@invoxity.com'); return 1`);
        await S.sleep(500);
        const off = await S.shell(`return {own: Object.hasOwn(Main.overview, 'toggle') || Object.hasOwn(Main.overview, 'show'),
            actors: Main.layoutManager.uiGroup.get_children().filter(a => a.constructor.name.includes('StageWorld')).length}`);
        assert(!off.own && off.actors === 0, JSON.stringify(off));
        await S.shell(`Main.overview.toggle(); return 1`);
        await S.sleep(800);
        assert(await S.shell(`return Main.overview.visible`), 'GNOME overview did not open');
        await S.shell(`Main.overview.hide(); return 1`);
        await S.sleep(800);
        // GNOME's off is async (it switches the extensions after ours off and on again): on only once it is done
        await S.waitFor(() => S.shell(`return Main.extensionManager.lookup('stage-world@invoxity.com').state === 2`),
            {what: 'GNOME done with the off', timeout: 15000});
        await S.shell(`Main.extensionManager.enableExtension('stage-world@invoxity.com'); return 1`);
        await S.sleep(500);
        await pressSuper();
        const s = await settle();
        assert(s.state === 'open', s.state);
        await S.input.key(0xff1b);
        await settle();
    });


    // ---------- week 2: places, dots, the Mantiq chip ----------
    const groups = () => S.shell(`return world.groups.map(g => ({id: g.id, amber: !!g.amber,
        windows: g.windows.map(w => w.get_title()), dots: g.dots.map(w => w.get_title())}))`);
    const group = async id => (await groups()).find(g => g.id === id);
    const groupFor = async title => (await groups()).find(g=>[...g.windows,...g.dots].some(t=>t.includes(title)));
    const reopen = async () => {
        await S.shell(`world.closeNow(); return 1`);
        await pressSuper();
        return settle();
    };
    const byTitle = t => `[...global.get_window_actors()].map(a => a.meta_window).find(w => w.get_title()?.includes(${JSON.stringify(t)}))`;

    await check('windows stay in their application place as they age; 3 hours makes a dot there', async () => {
        await S.shell(`ext.places.age(${byTitle('Calculator')}, 4 * 3600e3); ext.places.age(${byTitle('share')}, 2 * 3600e3); return 1`);
        await reopen();
        const m = await groupFor('Clocks'), r = await groupFor('Calculator'), f = await groupFor('share');
        assert(m?.id.startsWith('app:') && m.windows.includes('Clocks'), JSON.stringify(m));
        assert(r?.dots.includes('Calculator') && f?.windows.includes('share') && r.id!==f.id, JSON.stringify({r,f}));
        const dots = await S.shell(`return world.dots.size`);
        assert(dots === 1, `${dots} dots`);
        S.screenshot('e2e-places');
    });

    await check('clicking a dot grows it back into a tile', async () => {
        await S.shell(`const d=[...world.dots.values()][0]; await world.flyToRegion(world.layout.dots['w'+d.metaWindow.get_stable_sequence()].region); return 1`);
        const c = await S.shell(`const d = [...world.dots.values()][0]; const [x, y] = d.get_transformed_position();
            const [w, h] = d.get_transformed_size(); return {x: x + w / 2, y: y + h / 2}`);
        await S.input.click(c.x, c.y);
        await S.sleep(500);
        const r = await groupFor('Calculator');
        assert(r.windows.includes('Calculator') && !r.dots.length, JSON.stringify(r));
        assert((await state()).state === 'open', 'the world closed');
    });

    await check('the dot time is a setting (0 turns dots off)', async () => {
        await S.shell(`ext.places.age(${byTitle('share')}, 5 * 3600e3); ext._settings.set_double('dot-hours', 0); return 1`);
        await reopen();
        assert(!(await groupFor('share')).dots.length, 'a dot with dots off');
        await S.shell(`ext._settings.set_double('dot-hours', 6); return 1`);
        await reopen();
        assert(!(await groupFor('share')).dots.length, 'a dot before 6 hours');
        await S.shell(`ext._settings.set_double('dot-hours', 3); return 1`);
        await reopen();
        assert((await groupFor('share')).dots.includes('share'), 'no dot after 5 hours at 3');
    });

    await check('window folders and project titles do not split an application into different places', async () => {
        const root = join(S.RUN, 'home', 'Invo-Services');
        mkdirSync(join(root, 'invoverse-dev'), {recursive: true});
        writeFileSync(join(S.RUN, 'home', 'voxity-notes.txt'), 'notes\n');
        await S.shell(`ext._settings.set_string('projects-root', ${JSON.stringify(root)}); world.closeNow(); return 1`);
        S.launchIn(join(root, 'invoverse-dev'), 'zenity', '--info', '--title=Deploy check', '--text=ok');
        S.launch('gnome-text-editor', '--new-window', join(S.RUN, 'home', 'voxity-notes.txt'));
        await S.waitFor(() => S.shell(`return !!${byTitle('Deploy check')} && !!${byTitle('voxity-notes')}`),
            {what: 'zenity and the notes', timeout: 20000});
        await S.sleep(800);
        await reopen();
        const inv = await groupFor('Deploy check'), vox = await groupFor('voxity-notes');
        assert(inv?.windows.some(t => t.includes('Deploy check')), `Invoverse: ${JSON.stringify(inv)}`);
        assert(vox?.windows.some(t => t.includes('voxity-notes')), `Voxity: ${JSON.stringify(vox)}`);
        S.screenshot('e2e-projects');
    });

    await check('magnetic dragging preserves native application identity and project assignments', async () => {
        await S.shell(`await world.flyAll(); return 1`);
        const targetId=(await groupFor('voxity-notes')).id;
        const clockApp=await S.shell(`return imports.gi.Shell.WindowTracker.get_default().get_window_app(${byTitle('Clocks')}).get_id()`);
        const savedBefore=await S.shell(`return ext._settings.get_string('assignments')`);
        const from = await S.shell(`const t = [...world.tiles.values()].find(t => t.metaWindow.get_title() === 'Clocks');
            const [x, y] = t.get_transformed_position(), [w, h] = t.get_transformed_size(); return {x: x + w / 2, y: y + h / 3}`);
        const to = await S.shell(`const r = world.regions.get(${JSON.stringify(targetId)}); const [x, y] = r.get_transformed_position();
            const [w, h] = r.get_transformed_size(); return {x: x + w * 0.8, y: y + h * 0.8}`);
        await S.input.drag(from.x, from.y, to.x, to.y, 20);
        await S.waitFor(()=>S.shell(`return !ext.magnetic.busy`),{what:'magnetic sizing settled'});
        assert((await S.shell(`return imports.gi.Shell.WindowTracker.get_default().get_window_app(${byTitle('Clocks')}).get_id()`))===clockApp,
            'a drag changed the native application');
        assert((await S.shell(`return ext._settings.get_string('assignments')`))===savedBefore,'a cross-app assignment was saved');
        assert((await state()).state === 'open', 'the drag closed the world');
        // still there after the session forgets it (only the settings remain)
        await S.shell(`ext.places._session.clear(); return 1`);
        await reopen();
        assert((await S.shell(`return imports.gi.Shell.WindowTracker.get_default().get_window_app(${byTitle('Clocks')}).get_id()`))===clockApp,
            'native application identity changed after reopening');
    });

    await check('an app asking for attention stays in its place and gets a Needs you link', async () => {
        // Mutter ignores the request from a window in full view; a minimized one is the real case (and with the owner's
        // extensions windows are placed so that 'share' may be in full view)
        await S.shell(`world.closeNow(); const w = ${byTitle('share')}; w.minimize(); w.set_demands_attention(); return 1`);
        // the owner's Kiwi (focus-new-windows, on by default) focuses any window that asks for attention, at once
        if (await S.shell(`return !${byTitle('share')}.demands_attention && Main.extensionManager.lookup('kiwi@kemma')?.state === 1`)) {
            const f = await S.shell(`return global.display.focus_window?.get_title()`);
            assert(f === 'share', `Kiwi did not focus it either: ${f}`);
            console.log('     (Kiwi focused it at once; with Kiwi on, Needs you never sees such a window)');
            return;
        }
        await pressSuper();
        await settle();
        const g = await groupFor('share');
        assert(g.id.startsWith('app:') && g.amber && g.windows.includes('share'),JSON.stringify(g));
        assert(await S.shell(`return [...world.cards.values()].some(c=>c.data.appPlace===${JSON.stringify(g.id)})`),'no Needs you link');
        const amber = await S.shell(`return [...world.tiles.values()].find(t => t.metaWindow.get_title() === 'share').has_style_class_name('amber')`);
        assert(amber, 'tile not amber');
        S.screenshot('e2e-needs-you');
        await S.shell(`const w = ${byTitle('share')}; w.unset_demands_attention(); w.unminimize(); return 1`);
        await S.sleep(600);
        assert(!await S.shell(`return [...world.cards.values()].some(c=>c.data.appPlace===${JSON.stringify(g.id)})`), 'still in Needs you');
    });

    await check('the chip in the ask bar: "N needs you" in amber, only when something does; Mantiq\'s doing is read', async () => {
        await S.input.key(0xff1b);
        await settle();
        fake.set({cards: [{id: 'a', status: 'needs-you'}, {id: 'b', status: 'done'}], decisions: [{id: 'd'}], busy: false});
        await S.waitFor(async () => (await S.shell(`return ext.chip._count.text`)) === '2', {what: 'count 2'});
        // design A (17 Dec): the hand, then the number; the words only on hover and for the screen reader
        assert(await S.shell(`const c = ext.chip; return c._count.visible && c.container.visible && c._hand.visible && !c._label.visible
            && c._hand.get_next_sibling() === c._count && /2 need you/.test(c.accessible_name) && c._needsWords === '2 need you'`), 'not the hand and 2');
        fake.event('busy', {busy: true});
        fake.event('live', {text: 'Checking the calendar', tone: 'info', at: Date.now()});
        await S.waitFor(async () => (await S.shell(`return ext.chip.summary.view().text`)) === 'Mantiq · Checking the calendar', {what: 'doing'});
        S.screenshot('e2e-chip');
        fake.event('busy', {busy: false});
        fake.event('cards', []);
        fake.event('decisions', []);
        await S.waitFor(async () => !(await S.shell(`return ext.chip._count.visible`)), {what: 'count gone'});
        assert(!(await S.shell(`return ext.chip.container.visible`)), 'the chip shows with nothing needing the owner');
        // it only ever read the event stream
        assert(fake.requests.every(r => /^GET \/(events|away|api\/(memory-graph|mind|world|licence|settings\/schema))(\?|$)/.test(r)), JSON.stringify(fake.requests));
    });

    await check('clicking the chip opens the Stage', async () => {
        fake.set({cards: [{id: 'a', status: 'needs-you'}], decisions: [], busy: false});
        await S.waitFor(() => S.shell(`return ext.chip.container.visible`), {what: 'the chip back'});
        await S.sleep(300);
        await S.shell(`ext.chip.__opened = 0; ext.chip.opener = () => ext.chip.__opened++; return 1`);
        const c = await S.shell(`const [x, y] = ext.chip.get_transformed_position(), [w, h] = ext.chip.get_transformed_size();
            return {x: x + w / 2, y: y + h / 2}`);
        await S.input.click(c.x, c.y);
        await S.sleep(300);
        assert((await S.shell(`return ext.chip.__opened`)) === 1, 'not opened');
    });

    await check('the chip goes quiet when the Stage stops, and can be turned off', async () => {
        await fake.close();
        await S.waitFor(async () => (await S.shell(`return ext.chip._dot.has_style_class_name('offline')`)), {what: 'offline'});
        await S.shell(`ext._settings.set_boolean('show-chip', false); return 1`);
        assert(await S.shell(`return !ext.chip && !Main.panel.statusArea['stage-world-mantiq']`), 'chip still there');
        await S.shell(`ext._settings.set_boolean('show-chip', true); return 1`);
        assert(await S.shell(`return !!ext.chip`), 'chip did not come back');
    });

    await check('the week-of-use log is local, has the visits, and no window titles', async () => {
        const path = await S.shell(`return ext.usage.path`);
        assert(path.startsWith(join(S.RUN)), `log outside the test session: ${path}`);
        await S.sleep(500);
        const lines = readFileSync(path, 'utf8').trim().split('\n').map(l => JSON.parse(l));
        const kinds = new Set(lines.map(l => l.e));
        for (const k of ['open', 'close', 'grow']) assert(kinds.has(k), `no ${k} event (${[...kinds]})`);
        assert(lines.some(l => l.e === 'close' && l.how === 'tile' && /clocks/i.test(l.app ?? '') && l.ms > 0),
            'no close into Clocks with its app id');
        assert(lines.some(l => l.e === 'close' && l.how === 'search'), 'no close by a search');
        // app ids may hold an app's name (org.gnome.Characters); titles must not be anywhere else
        const text = lines.map(l => JSON.stringify({...l, app: undefined})).join('\n');
        for (const title of ['Deploy check', 'voxity-notes', 'New Document', '"share"', 'Characters'])
            assert(!text.includes(title), `a window title is in the log: ${title}`);
    });

    await check('no errors from the extension in the shell log', async () => {
        // An error is ours when it names us or its stack (the lines after it) passes through our files. Beside
        // other extensions, their own errors (DING's process, rounded-windows on a closing window) are not ours.
        const lines = S.log().split('\n');
        const bad = lines.filter((l, i) => {
            if (/stage-world: close/.test(l)) return false;
            if (/stage-world.*(Error|error)/.test(l)) return true;
            if (!/JS ERROR|Gjs-CRITICAL/.test(l) || /^DING:/.test(l)) return false;
            // the stack printed right after it: "== Stack trace ... ==", then "#0 ...", "#1 ..."
            let j = i + 1;
            if (/== Stack trace/.test(lines[j] ?? '')) j++;
            const stack = [];
            while (j < lines.length && /^#\d/.test(lines[j].trim())) stack.push(lines[j++]);
            return !stack.length || stack.some(s => s.includes('stage-world@invoxity.com'));   // no stack: it counts
        });
        assert(!bad.length, bad.slice(0, 8).join('\n'));
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await fake.close().catch(() => {});
    if (!keep) S.stop();
    process.exit(failed ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e); S.stop(); process.exit(2); });
