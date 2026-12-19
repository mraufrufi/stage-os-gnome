// Windows, end to end in the headless GNOME Shell with real keys and clicks: the switcher (hold Alt, press `), Tab
// through the world, snap layouts and snap groups, named views, and GNOME's own back when Stage OS is off.
// Run: node test/e2e-windows.mjs [--keep]
import * as S from './session.mjs';
import {zoneRect} from '../extension/lib/windows.js';

const UUID = 'stage-world@invoxity.com';
const keep = process.argv.includes('--keep');
const {KEY} = S;
let passed = 0, failed = 0;
async function check(name, fn) {
    try {
        await sh(`E.world?.closeNow(); SW()?.destroy(); E.windows?.snap?.closeSheet(); E.composer?.close(); return 1`).catch(() => {});
        await S.sleep(200);
        await fn();
        passed++;
        console.log(`ok   ${name}`);
    } catch (e) {
        failed++;
        console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').join('\n     ')}`);
    } finally {
        await S.input.up(KEY.Alt).catch(() => {});
    }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

const PRE = `
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const E = Main.extensionManager.lookup('${UUID}').stateObj;
    const W = E?.world;
    const SW = () => Main.uiGroup.get_children().find(a => a.has_style_class_name?.('switcher-popup'));
    const title = w => w?.get_title() ?? null;
    const rect = a => { const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
        return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h),
            cx: Math.round(x + w / 2), cy: Math.round(y + h / 2)}; };
`;
const sh = body => S.shell(`${PRE} ${body}`);
const focus = () => sh(`return title(global.display.focus_window)`);
const popup = () => sh(`const p = SW(); return p ? {stage: p.has_style_class_name('stage-switcher'), entries: p.entries ?? null,
    sel: p.selected ?? p._selectedIndex, shown: p.visible && p.opacity === 255} : null`);
const altGrave = async () => {
    await S.input.down(KEY.Alt);
    await S.input.key(KEY.grave);
    return S.waitFor(async () => {
        const p = await popup();
        return p?.shown ? p : null;
    }, {what: 'the switcher shown'});
};
// the window list GNOME keeps, most recent first
const recent = () => sh(`return global.display.get_tab_list(imports.gi.Meta.TabList.NORMAL_ALL, null).map(title)`);
const focusWin = async t => {
    await sh(`const w = global.display.get_tab_list(0, null).find(w => title(w) === ${JSON.stringify(t)});
        W.focusWindow(w); return 1`);
    await S.waitFor(()=>sh(`return W.state==='closed'&&title(global.display.focus_window)===${JSON.stringify(t)}`),
        {what:t+' focused after lens travel'});
    return t;
};

// snap
const sheet = () => sh(`const s = E.windows.snap.sheet; return s && !s._closed ? {name: s.name, n: s.buttons.length, f: s.focused} : null`);
const superZ = async () => {
    await S.input.down(KEY.Super);
    await S.sleep(80);
    await S.input.key(0x7a /* z */);
    await S.sleep(80);
    await S.input.up(KEY.Super);
    return S.waitFor(async () => {
        const s = await sheet();
        return s?.name === 'stageSnap' ? s : null;
    }, {what: 'the snap layouts'});
};
const frame = t => sh(`const w = global.display.get_tab_list(0, null).find(w => title(w) === '${t}');
    const r = w.get_frame_rect(); return {x: r.x, y: r.y, w: r.width, h: r.height}`);
const workArea = () => sh(`const r = global.workspace_manager.get_active_workspace().get_work_area_for_monitor(0);
    return {x: r.x, y: r.y, w: r.width, h: r.height}`);
const near = (a, b, tol = 2) => ['x', 'y', 'w', 'h'].every(k => Math.abs(a[k] - b[k]) <= tol);
const groups = () => sh(`return E.windows.groups.map(g => ({layout: g.layout, titles: g.ids.map(id =>
    title(global.display.get_tab_list(0, null).find(w => w.get_id() === id)))}))`);

async function main() {
    S.start();
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.windows)`), {timeout: 20000, what: 'Stage OS on'});
    // The login home can open after enable() returns. Let it finish before closing the world for NORMAL-mode
    // switcher input; otherwise a late startup grab can swallow the first Alt+` under load.
    await S.waitFor(() => sh(`return !Main.layoutManager._startingUp && !E.takeover._laterId && W.state !== 'opening'`),
        {timeout: 20000, what: 'startup and the login home settled'});
    S.launch('gnome-clocks');
    S.launch('gnome-text-editor', '--new-window');
    S.launch('gnome-calculator');
    await S.waitFor(async () => (await recent()).length >= 3, {timeout: 20000, what: 'three windows'});
    await S.sleep(1000);
    const TE = (await recent()).find(t => /Text Editor/.test(t));

    await check('Alt+` shows the Stage switcher: recent windows, newest first, on the one before this', async () => {
        await focusWin('Clocks');
        await focusWin('Calculator');
        const order = await recent();
        const p = await altGrave();
        assert(p.stage, 'GNOME\'s own switcher came up');
        assert(p.entries.map(e => e.label).join('|') === order.map(t => t === TE ? 'Text Editor' : t).join('|'),
            `${JSON.stringify(p.entries.map(e => e.label))} for ${JSON.stringify(order)}`);
        assert(p.entries[0].label === 'Calculator' && p.sel === 1, JSON.stringify(p));
        S.screenshot('switcher');
        await S.input.up(KEY.Alt);
        await S.waitFor(async () => !(await popup()), {what: 'the switcher gone'});
        const f = await focus();
        assert(f === 'Clocks', `focus ${f}`);
    });

    await check('an app switch flies only the windows: no pills, crumb, top row, cards or tile frames; a normal open has them', async () => {
        const all = await recent();
        await focusWin(all[0]);
        const r = await sh(`const to = global.display.get_tab_list(0, null).find(w => title(w) === ${JSON.stringify(all[1])});
            W.focusWindow(to); const seen = [];
            for (let i = 0; i < 12 && W.state !== 'closed'; i++) {
                const tiles = [...W.tiles.values()];
                const others = W._tileLayer.get_children().filter(a => !tiles.includes(a) && a.visible);
                seen.push({state: W.state, chrome: [W._compass, W._nav, W._top, W._regionLayer, W._homeMark].map(a => a.opacity),
                    frames: tiles.map(t => [t._frame.opacity, t._label.opacity, t.opacity]), others: others.map(a => a.opacity)});
                await sleep(40);
            }
            return seen`);
        const during = r.filter(x => x.state !== 'closed');
        assert(during.length > 0, 'the switch flew: ' + JSON.stringify(r));
        for (const x of during) {
            assert(x.chrome.every(o => o === 0) && x.others.every(o => o === 0), 'nothing but windows: ' + JSON.stringify(x));
            assert(x.frames.every(([f, l, t]) => f === 0 && l === 0 && t === 255), 'windows without their card: ' + JSON.stringify(x));
        }
        await S.waitFor(() => sh(`return W.state === 'closed'`), {what: 'the switch done'});
        const back = await sh(`W.open(); await sleep(900);
            const r = {chrome: [W._compass, W._nav, W._top, W._regionLayer].map(a => a.opacity), frames: [...W.tiles.values()].map(t => t._frame.opacity)};
            W.closeNow(); return r`);
        assert(back.chrome.every(o => o === 255) && back.frames.every(o => o === 255), 'a normal open shows the world: ' + JSON.stringify(back));
    });

    await check('Settings › App switch: fly and slide travel over many frames, instant never opens the world', async () => {
        const all = await recent();
        await focusWin(all[0]);
        for (const style of ['fly', 'slide', 'instant']) {
            const r = await sh(`E._settings.set_string('app-switch', '${style}'); await sleep(100);
                const GLib = imports.gi.GLib, ws = global.display.get_tab_list(0, null);
                const to = ws.find(w => w !== global.display.focus_window);
                const t0 = GLib.get_monotonic_time(), at = [], cam = W.setCamera.bind(W); let opened = false;
                W.setCamera = c => {at.push(Math.round((GLib.get_monotonic_time() - t0) / 1000)); return cam(c);};
                const id = W.connect('opened', () => {opened = true;});
                W.focusWindow(to);
                for (let i = 0; i < 80 && W.state !== 'closed'; i++) await sleep(20);
                delete W.setCamera; W.disconnect(id);
                return {opened, frames: at.length, span: at.length ? at[at.length - 1] - at[0] : 0, focused: global.display.focus_window === to}`);
            await S.sleep(400);
            if (style === 'instant') assert(!r.opened && r.focused, `instant: ${JSON.stringify(r)}`);
            else assert(r.opened && r.focused && r.frames >= 15 && r.span >= 300, `${style} travels: ${JSON.stringify(r)}`);
        }
        await sh(`E._settings.set_string('app-switch', 'fly'); return 1`);
    });

    await check('` steps on, the arrows move, Esc keeps the focus where it was', async () => {
        await focusWin('Calculator');
        let p = await altGrave();
        await S.input.key(KEY.grave);
        await S.sleep(150);
        p = await popup();
        assert(p.sel === 2, `after a second \`: ${p.sel}`);
        await S.input.key(KEY.Right);
        await S.sleep(150);
        assert((await popup()).sel === 0, 'Right wraps to the first');
        await S.input.key(KEY.Left);
        await S.sleep(150);
        assert((await popup()).sel === 2, 'Left wraps back');
        await S.input.key(KEY.Escape);
        await S.waitFor(async () => !(await popup()), {what: 'the switcher gone'});
        await S.input.up(KEY.Alt);
        await S.sleep(200);
        assert(await focus() === 'Calculator', `focus moved on Esc: ${await focus()}`);
    });

    await check('a click on an entry goes there', async () => {
        await focusWin('Calculator');
        const p = await altGrave();
        const i = p.entries.findIndex(e => e.label === 'Text Editor');
        await S.sleep(600);   // GNOME ignores the pointer for a moment after the switcher shows
        const r = await sh(`return rect(SW()._items[${i}])`);
        await S.input.click(r.cx, r.cy);
        await S.waitFor(async () => !(await popup()), {what: 'the switcher gone'});
        await S.input.up(KEY.Alt);
        await S.waitFor(async () => (await focus()) === TE, {what: 'Text Editor focused'});
    });

    await check('Tab steps through the world in reading order, the camera flying to each; Shift+Tab and F6 too', async () => {
        await sh(`W.open(); return 1`);
        await S.waitFor(() => sh(`return W.state === 'open'`), {what: 'the world open'});
        await sh(`W._selectTile(null); return 1`);
        const sel = () => sh(`return W._selected ? (W._selected.cardId ?? title(W._selected.metaWindow)) : null`);
        const seen = [];
        for (let i = 0; i < 3; i++) {
            await S.input.key(KEY.Tab);
            await S.sleep(500);
            seen.push(await sel());
        }
        assert(new Set(seen).size === 3 && seen.every(Boolean), JSON.stringify(seen));
        // the camera is on the selected tile
        const c = await sh(`const g = W._selected.geom; return {cam: W.cam, cx: g.x + g.w / 2, cy: g.y + g.h / 2}`);
        assert(Math.abs(c.cam.x - c.cx) < 2 && Math.abs(c.cam.y - c.cy) < 2, JSON.stringify(c));
        await S.input.key(KEY.Tab);
        await S.sleep(300);
        assert(await sel() === seen[0], 'Tab wraps around to the first');
        await S.input.combo(KEY.Shift, KEY.Tab);
        await S.sleep(300);
        assert(await sel() === seen[2], `Shift+Tab: ${await sel()}`);
        await S.input.key(KEY.F6);
        await S.sleep(300);
        assert(await sel() === seen[0], `F6: ${await sel()}`);
        await S.input.key(KEY.Return);
        await S.waitFor(() => sh(`return W.state === 'closed'`), {what: 'the world closed'});
        assert(await focus() === seen[0], `Enter after Tab: ${await focus()}`);
    });

    const area = await workArea();
    const CALC = 'Calculator';

    await check('Super+Z: the layouts for the focused window; a zone puts it there; snap assist fills the other', async () => {
        await focusWin('Clocks');
        const s = await superZ();
        assert(s.n === 14 && s.f === 0, JSON.stringify(s));
        await S.sleep(300);
        S.screenshot('snap');
        await S.input.key(KEY.Return);   // Halves: left half
        const a = await S.waitFor(async () => {
            const x = await sheet();
            return x?.name === 'stageSnapAssist' ? x : null;
        }, {what: 'snap assist'});
        assert(a.n === 2, `assist offers ${a.n} windows`);
        await S.waitFor(async () => near(await frame('Clocks'), zoneRect('halves', 0, area)), {what: 'Clocks on the left'});
        await S.sleep(300);
        S.screenshot('snap-assist');
        const r = await sh(`const b = E.windows.snap.sheet.buttons.find(b => title(global.display.get_tab_list(0, null)
            .find(w => w.get_id() === b.snapWindow)) === '${CALC}'); return rect(b)`);
        await S.input.click(r.cx, r.cy);
        await S.waitFor(async () => !(await sheet()), {what: 'assist done'});
        await S.waitFor(async () => near(await frame(CALC), zoneRect('halves', 1, area)), {what: 'Calculator on the right'});
        assert(near(await frame('Clocks'), zoneRect('halves', 0, area)), 'Clocks moved');
        assert(await focus() === 'Clocks', `focus ${await focus()}`);
        const g = await groups();
        assert(g.length === 1 && g[0].layout === 'halves' && g[0].titles.join() === `Clocks,${CALC}`, JSON.stringify(g));
        await S.sleep(800);   // the group settles
    });

    await check('the arrows walk the zones; Esc in snap assist leaves the rest empty', async () => {
        await focusWin(TE);
        await superZ();
        for (let i = 0; i < 4; i++) await S.input.key(KEY.Right);   // halves 2, two thirds 2: the thirds' left one
        await S.sleep(150);
        assert((await sheet()).f === 4, `focus on ${(await sheet()).f}`);
        await S.input.key(KEY.Return);
        await S.waitFor(async () => (await sheet())?.name === 'stageSnapAssist', {what: 'snap assist'});
        await S.input.key(KEY.Escape);
        await S.waitFor(async () => !(await sheet()), {what: 'assist gone'});
        await S.waitFor(async () => near(await frame(TE), zoneRect('thirds', 0, area)), {what: 'Text Editor in the left third'});
        const g = await groups();
        assert(g.length === 1 && g[0].titles.join() === `Clocks,${CALC}`, `one window is no group: ${JSON.stringify(g)}`);
        assert(await sh(`return Main.modalCount`) === 0, 'still modal');
    });

    await check('the switcher brings a snap group back in one step', async () => {
        // the text editor over everything (as big as the screen, not maximised)
        await sh(`const w = global.display.get_tab_list(0, null).find(w => title(w) === '${TE}');
            w.move_resize_frame(true, ${area.x}, ${area.y}, ${area.w}, ${area.h}); Main.activateWindow(w); await sleep(500); return 1`);
        const p = await altGrave();
        const i = p.entries.findIndex(e => e.group);
        assert(i > 0 && p.entries[i].label === `Clocks + ${CALC}` && p.entries[i].sub === 'Snap group · 2 windows',
            JSON.stringify(p.entries));
        S.screenshot('switcher-group');
        while ((await popup()).sel !== i) await S.input.key(KEY.grave);
        await S.input.up(KEY.Alt);
        await S.waitFor(async () => !(await popup()), {what: 'the switcher gone'});
        await S.waitFor(async () => (await focus()) === 'Clocks', {what: 'Clocks focused'});
        const top = await sh(`return global.display.sort_windows_by_stacking(global.display.get_tab_list(0, null)).map(title).slice(-2)`);
        assert(top.includes('Clocks') && top.includes(CALC), `on top: ${top}`);
        assert(near(await frame(CALC), zoneRect('halves', 1, area)) && near(await frame('Clocks'), zoneRect('halves', 0, area)),
            'not in their zones');
    });

    await check('a window moved away leaves its group, and the switcher lists windows again', async () => {
        await S.sleep(800);
        await sh(`const w = global.display.get_tab_list(0, null).find(w => title(w) === '${CALC}');
            w.move_frame(true, 300, 200); await sleep(400); return 1`);
        await S.waitFor(async () => (await groups()).length === 0, {what: 'the group broken'});
        const p = await altGrave();
        await S.input.key(KEY.Escape);
        await S.input.up(KEY.Alt);
        assert(!p.entries.some(e => e.group), JSON.stringify(p.entries));
    });

    const compose = async text => {
        await sh(`E.composer.open('', 'bar'); return 1`);
        await S.sleep(200);
        await S.input.type(text);
        return S.waitFor(async () => {
            const r = await sh(`return E.composer.rows.map(r => ({kind: r.kind, label: r.label, group: r.group}))`);
            return r.length && r[0].kind.startsWith('view') ? r : null;
        }, {what: `a view row for "${text}"`});
    };
    const saved = () => sh(`return JSON.parse(E._settings.get_string('views'))`);

    await check('named views: "save this as morning", things move, "morning" brings them back', async () => {
        const rows = await compose('save this as morning');
        assert(rows[0].label === 'Save these windows as “morning”' && rows[0].group === 'Top hit', JSON.stringify(rows[0]));
        await S.input.key(KEY.Return);
        const v = await S.waitFor(async () => (await saved()).find(x => x.name === 'morning'), {what: 'the view kept'});
        assert(v.windows.length === 3 && v.windows.every(w => w.app && w.rect), JSON.stringify(v));
        const before = {clocks: await frame('Clocks'), calc: await frame(CALC), te: await frame(TE)};
        await sh(`for (const w of global.display.get_tab_list(0, null)) w.move_frame(true, 40, 40); await sleep(500); return 1`);
        assert(!near(await frame('Clocks'), before.clocks), 'Clocks did not move');
        const r2 = await compose('morning');
        assert(r2[0].kind === 'view' && r2[0].label === 'Bring back “morning”' && /3 windows/.test(
            await sh(`return E.composer.rows[0].sub`)), JSON.stringify(r2[0]));
        await S.input.key(KEY.Return);
        await S.waitFor(async () => near(await frame('Clocks'), before.clocks) && near(await frame(CALC), before.calc) &&
            near(await frame(TE), before.te), {what: 'every window back in its place'});
    });

    await check('named views: an app that was closed is started and its window placed', async () => {
        const v = (await saved()).find(x => x.name === 'morning');
        const want = v.windows.find(w => w.title === CALC).rect;
        await sh(`global.display.get_tab_list(0, null).find(w => title(w) === '${CALC}').delete(global.get_current_time());
            await sleep(800); return 1`);
        await S.waitFor(async () => !(await recent()).includes(CALC), {what: 'Calculator closed'});
        await compose('morning');
        await S.input.key(KEY.Return);
        await S.waitFor(async () => (await recent()).includes(CALC), {timeout: 20000, what: 'Calculator started'});
        await S.waitFor(async () => near(await frame(CALC), want), {timeout: 8000, what: `Calculator at ${JSON.stringify(want)}`});
    });

    await check('named views: "forget morning" forgets it; the windows stay', async () => {
        const at = await frame('Clocks');
        const rows = await compose('forget morning');
        assert(rows[0].kind === 'view-forget', JSON.stringify(rows[0]));
        await S.input.key(KEY.Return);
        await S.waitFor(async () => !(await saved()).some(x => x.name === 'morning'), {what: 'the view forgotten'});
        assert(near(await frame('Clocks'), at), 'a window moved');
    });

    await check('off: Alt+` is GNOME\'s own again; on: the Stage switcher is back', async () => {
        await sh(`Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100); await sleep(300); return 1`);
        await S.input.down(KEY.Alt);
        await S.input.key(KEY.grave);
        await S.sleep(500);
        const p = await popup();
        await S.input.key(KEY.Escape);
        await S.input.up(KEY.Alt);
        await sh(`Main.extensionManager.enableExtension('${UUID}'); await sleep(600); return 1`);
        await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.windows)`), {what: 'on again'});
        // GNOME's Alt+` switches between one app's windows: with one window each it may not show at all
        assert(!p || !p.stage, JSON.stringify(p));
        const q = await altGrave();
        await S.input.key(KEY.Escape);
        await S.input.up(KEY.Alt);
        assert(q.stage, 'the Stage switcher is not back');
    });

    await check('off with the switcher open: it goes, and nothing stays modal', async () => {
        await altGrave();
        const r = await sh(`Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100); await sleep(300);
            const left = !!SW(), modal = Main.modalCount;
            Main.extensionManager.enableExtension('${UUID}'); await sleep(500);
            return {left, modal}`);
        await S.input.up(KEY.Alt);
        assert(!r.left && r.modal === 0, JSON.stringify(r));
    });

    await check('off with the snap layouts open: the sheet goes, Super+Z is free again, nothing stays modal', async () => {
        await focusWin('Clocks');
        await superZ();
        const r = await sh(`Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100); await sleep(300);
            const left = global.stage.get_children().concat(Main.layoutManager.uiGroup.get_children())
                .some(a => a.name === 'stageSnap'), modal = Main.modalCount, key = Main.wm._allowedKeybindings['snap-layouts'];
            return {left, modal, key: key ?? null}`);
        await S.input.down(KEY.Super);
        await S.input.key(0x7a);
        await S.input.up(KEY.Super);
        await S.sleep(400);
        const after = await sh(`const m = Main.modalCount; Main.extensionManager.enableExtension('${UUID}'); await sleep(500);
            return m`);
        await sh(`E.world?.closeNow(); Main.overview.hide(); return 1`).catch(() => {});
        assert(!r.left && r.modal === 0 && !r.key, JSON.stringify(r));   // GNOME marks a removed key 0 (no mode)
        // Super alone opens GNOME's overview when off; that is GNOME's own, so it may be modal: close it
        assert(after <= 1, `modal after Super+Z when off: ${after}`);
    });

    await check('no errors from the extension in the shell log', async () => {
        const lines = S.log().split('\n');
        const bad = [];
        lines.forEach((l, i) => {
            if (!/JS ERROR|Error/.test(l)) return;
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
