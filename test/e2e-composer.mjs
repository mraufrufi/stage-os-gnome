// The composer, end to end in the headless GNOME Shell, with real keys and clicks: typing in the world, the bar's
// field, the app grid; apps, windows, GNOME's search providers, the calculator, actions, the web and Mantiq rows;
// and nothing left behind when Stage OS is off.
//
// Safety: nothing leaves the laptop. The web row and the Mantiq row are chosen with their openers replaced by a
// recorder, so no browser and no Stage opens. Only actions on the headless session's own settings are run (dark
// style); Wi-Fi, lock, suspend, restart and power off are only looked at.
// Run: node test/e2e-composer.mjs [--keep]
import * as S from './session.mjs';

const UUID = 'stage-world@invoxity.com';
const keep = process.argv.includes('--keep');
const {KEY} = S;
let passed = 0, failed = 0;
async function check(name, fn) {
    try {
        // every check starts from the desktop: the composer, the world and the overview closed
        await sh(`C?.close(); E.world?.closeNow(); if (Main.overview.visible) Main.overview.hide(); return 1`)
            .catch(() => {});
        await S.sleep(300);
        await fn();
        passed++;
        console.log(`ok   ${name}`);
    } catch (e) {
        failed++;
        console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').join('\n     ')}`);
    }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

// pasted into the shell code
const PRE = `
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const E = Main.extensionManager.lookup('${UUID}').stateObj;
    const C = E?.composer;
    const rect = a => { const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
        return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h),
            cx: Math.round(x + w / 2), cy: Math.round(y + h / 2)}; };
    const St = imports.gi.St;
    const clip = () => new Promise(r => St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (c, t) => r(t)));
`;
const sh = body => S.shell(`${PRE} ${body}`);
const state = () => sh(`return {open: !!C?.isOpen, from: C?.from, text: C?.text, world: E.world.state,
    ov: Main.overview.visible, modal: Main.modalCount, rows: C?.rows ?? [], pending: C?.pending}`);
const waitRow = (pred, what, timeout = 8000) => S.waitFor(async () => {
    const s = await state();
    return s.rows.some(pred) ? s : null;
}, {timeout, what});
const focusTitle = () => sh(`return global.display.focus_window?.get_title() ?? null`);
const windowsOf = id => sh(`return imports.gi.Shell.AppSystem.get_default().lookup_app('${id}')?.get_windows().length ?? 0`);

async function main() {
    S.start();
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && C)`), {timeout: 20000, what: 'Stage OS on'});
    await S.waitFor(() => sh(`return E.takeover.lastHome === 'login'`), {timeout: 15000, what: 'the world at login'})
        .catch(() => console.log('     (the world did not open at login)'));
    S.launch('gnome-clocks');
    await S.waitFor(() => windowsOf('org.gnome.clocks.desktop'), {timeout: 15000, what: 'Clocks open'});
    // GNOME's providers' services start on first use (D-Bus activation): ask once before the checks
    await sh(`C.open('display', 'bar'); return 1`);
    await waitRow(r => r.kind === 'remote', 'Settings answering', 20000).catch(() => {});
    await sh(`C.close(); return 1`);

    await check('typing in the world opens the composer over it with the letters; Esc goes back to the world', async () => {
        await sh(`E.world.open(); return 1`);
        await S.waitFor(() => sh(`return E.world.state === 'open'`), {what: 'the world open'});
        await S.input.type('clo');
        const s = await S.waitFor(async () => {
            const x = await state();
            return x.open && x.text === 'clo' ? x : null;
        }, {what: 'the composer with "clo"'});
        assert(s.from === 'world' && s.world === 'open', `the world should stay under it: ${JSON.stringify(s)}`);
        const top = s.rows[0];
        assert(top.group === 'Top hit' && top.label === 'Clocks' && top.selected, `top: ${JSON.stringify(top)}`);
        assert(s.rows.some(r => r.group === 'Windows' && r.label === 'Clocks'), 'no Clocks window row');
        S.screenshot('composer-world');
        // Mantiq's panel: the first Esc clears the words, the next one shrinks it back
        await S.input.key(KEY.Escape);
        await S.sleep(200);
        const cleared = await state();
        assert(cleared.open && cleared.text === '', `the first Esc should clear the words: ${JSON.stringify(cleared)}`);
        await S.input.key(KEY.Escape);
        await S.sleep(300);
        const b = await state();
        assert(!b.open && b.world === 'open' && b.modal === 1, `after Esc: ${JSON.stringify(b)}`);
        // the world has the keys again
        // with an app open the world opens on Running apps (0d0e956): Esc goes home, then to the whole canvas
        const was = await sh(`return E.world._place`);
        await S.input.key(KEY.Escape);
        if (was !== 'home') {
            await S.waitFor(() => sh(`return E.world._place === 'home' && E.world.state === 'open'`), {what: 'Esc goes home'});
            await S.sleep(700);
            await S.input.key(KEY.Escape);
        }
        await S.waitFor(() => sh(`return E.world._place === 'all' && E.world.state === 'open'`), {what: 'Esc shows the whole v4 canvas'});
    });

    await check('choosing a window from the world flies into it; the visit is logged as a search', async () => {
        await sh(`global.display.focus_window?.minimize(); E.world.open(); return 1`);
        await S.waitFor(() => sh(`return E.world.state === 'open'`), {what: 'the world open'});
        await S.input.type('clocks');
        await waitRow(r => r.group === 'Windows' && r.label === 'Clocks', 'the Clocks window row');
        // down to the window row
        const s = await state();
        const i = s.rows.findIndex(r => r.group === 'Windows');
        for (let k = 0; k < i; k++) await S.input.key(KEY.Down);
        const sel = (await state()).rows.find(r => r.selected);
        assert(sel?.group === 'Windows', `selected: ${JSON.stringify(sel)}`);
        await S.input.key(KEY.Return);
        await S.waitFor(async () => (await state()).world === 'closed', {what: 'the world closed'});
        await S.waitFor(async () => (await focusTitle()) === 'Clocks', {what: 'Clocks focused'});
        const r = await sh(`const p = E.usage.path; const t = imports.gi.GLib.file_get_contents(p)[1];
            const lines = new TextDecoder().decode(t).trim().split(String.fromCharCode(10)).map(l => JSON.parse(l));
            return lines.filter(l => l.e === 'close').slice(-1)[0]`);
        assert(r?.how === 'search', `last close: ${JSON.stringify(r)}`);
    });

    await check('the ask bar\'s field takes the words in place, the results above; a click outside closes it', async () => {
        const f = await sh(`return rect(E.takeover.bar.composer)`);
        await S.input.click(f.cx, f.cy);
        const s = await S.waitFor(async () => {
            const x = await state();
            return x.open ? x : null;
        }, {what: 'the composer open'});
        assert(s.from === 'bar' && s.text === '' && s.rows.length === 0, JSON.stringify(s));
        await S.sleep(400);
        const r = await sh(`const m = Main.layoutManager.primaryMonitor;
            return {entry: rect(C._entry), pill: rect(E.takeover.bar.pill), opacity: E.takeover.bar.pill.opacity, mh: m.height,
                panel: C._panel.visible, focus: global.stage.key_focus === C._entry.clutter_text}`);
        // Mantiq's ask bar (16 Dec, 6812892): the words are typed in the bar's own field, which stays where it is
        const e = r.entry, q = r.pill;
        assert(e.x >= q.x && e.x + e.w <= q.x + q.w && e.y >= q.y && e.y + e.h <= q.y + q.h && q.y + q.h <= r.mh - 6 && r.opacity === 255,
            `the field is not in the ask bar: ${JSON.stringify(r)}`);
        assert(r.focus, 'the field does not have the keys');
        assert(!r.panel, 'an empty composer shows a panel');
        await S.input.type('txed');
        const t = await waitRow(r => r.group === 'Top hit', 'a top hit for txed');
        assert(t.rows[0].label === 'Text Editor', `top hit: ${t.rows[0].label}`);
        const p = await sh(`return rect(C._panel)`);
        assert(p.y + p.h <= r.pill.y, `the results should sit above the bar: ${JSON.stringify(p)}`);
        S.screenshot('composer-bar');
        await S.input.click(200, 200);
        await S.sleep(300);
        const b = await state();
        assert(!b.open && b.modal === 0, `after a click outside: ${JSON.stringify(b)}`);
        assert(await sh(`return E.takeover.bar.pill.opacity === 255`), 'the pill did not come back');
    });

    await check('frfx-style letters open an app: Enter starts Text Editor', async () => {
        const before = await windowsOf('org.gnome.TextEditor.desktop');
        await sh(`C.open('', 'bar'); return 1`);
        await S.input.type('txed');
        await waitRow(r => r.group === 'Top hit' && r.label === 'Text Editor', 'Text Editor as top hit');
        await S.input.key(KEY.Return);
        await S.waitFor(async () => (await windowsOf('org.gnome.TextEditor.desktop')) > before,
            {timeout: 15000, what: 'a Text Editor window'});
        await S.waitFor(()=>sh(`return !C.isOpen&&E.world.state==='closed'&&Main.modalCount===0&&
            imports.gi.Shell.AppSystem.get_default().lookup_app('org.gnome.TextEditor.desktop')?.get_windows().includes(global.display.focus_window)`),
            {what:'Text Editor native input after its launch flight'});
        const s = await state();
        assert(!s.open && s.modal === 0, JSON.stringify(s));
        await sh(`for (const w of imports.gi.Shell.AppSystem.get_default().lookup_app('org.gnome.TextEditor.desktop')
            ?.get_windows() ?? []) w.delete(global.get_current_time()); return 1`);
    });

    await check('GNOME\'s search providers answer in their groups: Settings opens its panel', async () => {
        await sh(`C.open('', 'bar'); return 1`);
        await S.input.type('displays');
        const s = await waitRow(r => r.kind === 'remote' && r.label === 'Displays', 'Settings: Displays');
        const d = s.rows.find(r => r.label === 'Displays');
        assert(['Top hit', 'Settings'].includes(d.group), JSON.stringify(d));
        assert(d.selected, 'Displays should be the one Enter opens');
        S.screenshot('composer-settings');
        await S.input.key(KEY.Return);
        await S.waitFor(async () => (await windowsOf('org.gnome.Settings.desktop')) > 0,
            {timeout: 20000, what: 'GNOME Settings open'});
        await sh(`for (const w of imports.gi.Shell.AppSystem.get_default().lookup_app('org.gnome.Settings.desktop')
            ?.get_windows() ?? []) w.delete(global.get_current_time()); return 1`);
    });

    await check('a sum and a conversion: the answer leads, Enter copies it', async () => {
        await sh(`C.open('', 'bar'); return 1`);
        await S.input.type('12*7+1');
        const s = await waitRow(r => r.kind === 'copy', 'the answer');
        assert(s.rows[0].label === '= 85' && s.rows[0].selected, JSON.stringify(s.rows[0]));
        await S.input.key(KEY.Return);
        await S.sleep(300);
        const r = await sh(`return {clip: await clip(), open: C.isOpen}`);
        assert(r.clip === '85' && !r.open, JSON.stringify(r));
        await sh(`C.open('5 km in miles', 'bar'); return 1`);
        const u = await waitRow(r => r.kind === 'copy', 'the conversion');
        assert(u.rows[0].label === '= 3.10686', JSON.stringify(u.rows[0]));
    });

    await check('actions: dark style turns on and off; Wi-Fi and the power ones are only offered', async () => {
        const scheme = () => sh(`return new imports.gi.Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).get_string('color-scheme')`);
        const was = await scheme();
        await sh(`C.open('', 'bar'); return 1`);
        await S.input.type('dark');
        const s = await waitRow(r => r.kind === 'action' && r.id === 'dark', 'the dark style action');
        const row = s.rows.find(r => r.id === 'dark' && r.kind === 'action');
        assert(row.selected && row.label === (was === 'prefer-dark' ? 'Turn off dark style' : 'Turn on dark style'),
            JSON.stringify(row));
        await S.input.key(KEY.Return);
        await S.sleep(300);
        const now = await scheme();
        assert(now !== was && (now === 'prefer-dark') !== (was === 'prefer-dark'), `${was} -> ${now}`);
        await sh(`C.open('dark', 'bar'); return 1`);
        await waitRow(r => r.kind === 'action' && r.id === 'dark', 'dark again');
        await S.input.key(KEY.Return);
        await S.sleep(300);
        assert((await scheme()) === was, 'dark style did not go back');
        // the others: offered with the right words, never run here
        const o = await sh(`C.open('lock', 'bar'); await sleep(200); const a = C.rows;
            C.text = 'power off'; await sleep(200); const b = C.rows;
            C.text = 'wifi'; await sleep(200); const c = C.rows; const st = C.state; C.close();
            return {lock: a[0], off: b.find(r => r.id === 'poweroff'), wifi: c.find(r => r.kind === 'action' && r.id === 'wifi'),
                hasWifi: typeof st.wifi === 'boolean', wifiOn: st.wifi, canOff: st.can.poweroff}`);
        assert(o.lock.id === 'lock' && o.lock.label === 'Lock the screen', JSON.stringify(o.lock));
        // (offered only where GNOME may power off: not in a headless session without a seat)
        if (o.canOff) assert(o.off?.label === 'Power off…', `power off: ${JSON.stringify(o.off)}`);
        else assert(!o.off, 'power off offered where GNOME may not power off');
        if (o.hasWifi) assert(o.wifi?.label === (o.wifiOn ? 'Turn off Wi-Fi' : 'Turn on Wi-Fi'), JSON.stringify(o.wifi));
        else assert(!o.wifi, 'a Wi-Fi row without Wi-Fi');
        console.log(`     (Wi-Fi here: ${o.hasWifi ? (o.wifiOn ? 'on' : 'off') : 'none'}; only looked at)`);
    });

    await check('the web row sends nothing until chosen, then opens just its address', async () => {
        await sh(`globalThis.__stageOpened = []; C.openUri = u => globalThis.__stageOpened.push(u); return 1`);
        await sh(`C.open('', 'bar'); return 1`);
        await S.input.type('stage os');
        const s = await waitRow(r => r.kind === 'web', 'the web row');
        assert((await sh(`return globalThis.__stageOpened.length`)) === 0, 'something opened while typing');
        const i = s.rows.findIndex(r => r.kind === 'web');
        const sel = s.rows.findIndex(r => r.selected);
        const steps = (i - sel + s.rows.length) % s.rows.length;
        for (let k = 0; k < steps; k++) await S.input.key(KEY.Down);
        await S.input.key(KEY.Return);
        await S.sleep(200);
        const opened = await sh(`return globalThis.__stageOpened`);
        assert(opened.length === 1 && opened[0] === 'https://duckduckgo.com/?q=stage%20os', JSON.stringify(opened));
    });

    await check('a sentence goes to Mantiq, in Stage OS: with the Stage not reached the world says it was not sent; never the web page', async () => {
        // Mantiq is installed but its Stage is stopped: a licence answer from the last day is remembered (not "Get Mantiq")
        await sh(`E._settings.set_string('mantiq-licence-cache', JSON.stringify({licensed: true, plan: 'owner', until: null, contract: 1,
            at: Date.now()})); await E._mantiq.refresh(); return E._mantiq.state`);
        await sh(`globalThis.__stageAsked = 0; C.openStage = () => globalThis.__stageAsked++; return 1`);
        await sh(`C.open('', 'bar'); return 1`);
        const q = 'when is my next meeting';
        await S.input.type(q, 15);
        const s = await waitRow(r => r.kind === 'ask', 'the Mantiq row');
        assert(s.rows.find(r => r.selected)?.kind === 'ask', `selected: ${JSON.stringify(s.rows.find(r => r.selected))}`);
        S.screenshot('composer-ask');
        await S.input.key(KEY.Return);
        await S.sleep(300);
        // (this suite has no Stage: Mantiq's Stage is not reached)
        const r = await sh(`return {asked: globalThis.__stageAsked, open: C.isOpen, world: E.world.state,
            say: E.world.answer?.say ?? null, asked2: E.world.answer?.asked ?? null}`);
        assert(r.asked === 0 && !r.open && r.world !== 'closed' && /^Not sent: Mantiq's Stage is not reached/.test(r.say ?? '')
            && r.asked2 === q, JSON.stringify(r));
        await sh(`E.world.closeNow(); return 1`);
    });

    await check('? shows what it can do; a row fills the field and the composer stays', async () => {
        await sh(`C.open('', 'bar'); return 1`);
        await S.input.type('?');
        const s = await waitRow(r => r.kind === 'fill', 'the help rows');
        assert(s.rows.every(r => r.group === 'Help') && s.rows[0].selected, JSON.stringify(s.rows.slice(0, 2)));
        assert(s.pending === 0, 'help asked the providers');
        S.screenshot('composer-help');
        // Use the built-in Dark Style example: minimal Ubuntu installs need not include Firefox.
        await S.input.key(KEY.Down);
        await S.input.key(KEY.Down);
        await S.input.key(KEY.Return);
        await S.sleep(200);
        const b = await state();
        assert(b.open && b.text === 'dark' && b.rows[0]?.group === 'Top hit', JSON.stringify({...b, rows: b.rows.slice(0, 1)}));
    });

    await check('arrows wrap; a click on a row runs it', async () => {
        await sh(`C.open('', 'bar'); return 1`);
        await S.input.type('cl');
        // the providers answer at their own pace: wait for all, so the rows stay put
        const s = await S.waitFor(async () => {
            const x = await state();
            return x.text === 'cl' && x.pending === 0 && x.rows.some(r => r.kind === 'remote') ? x : null;
        }, {what: 'all the rows'});
        const n = s.rows.length;
        const at = async () => (await state()).rows.findIndex(r => r.selected);
        const first = await at();
        for (let k = 0; k < n; k++) await S.input.key(KEY.Down);
        assert((await at()) === first, 'Down n times should come back round');
        await S.input.key(KEY.Up);
        assert((await at()) === (first - 1 + n) % n, 'Up should go back one (round the top)');
        // click the Clocks window row (fewer rows, so it is in view)
        await sh(`C.text = 'clocks'; return 1`);
        await waitRow(r => r.kind === 'window', 'the window row');
        await S.sleep(300);
        const r = await sh(`const b = C._list.get_children().find(c => c._index !== undefined &&
            C._rows[c._index].kind === 'window'); return b ? rect(b) : null`);
        assert(r, 'no window row to click');
        await sh(`global.display.focus_window?.minimize(); return 1`);
        await S.input.click(r.cx, r.cy);
        await S.waitFor(async () => (await focusTitle()) === 'Clocks', {what: 'Clocks focused by the click'});
        assert(!(await state()).open, 'still open after the click');
    });

    await check('the app grid (Super+A) uses the same search: typing there moves into the composer', async () => {
        await sh(`Main.overview.showApps(); return 1`);
        await S.waitFor(() => sh(`return Main.overview.visible && !Main.overview.animationInProgress`), {what: 'the app grid'});
        await S.input.type('cha');
        const s = await S.waitFor(async () => {
            const x = await state();
            return x.open && x.text === 'cha' ? x : null;
        }, {what: 'the composer over the app grid'});
        const e = await sh(`return Main.overview.searchEntry.get_text()`);
        assert(s.from === 'overview' && s.ov && e === '', `${JSON.stringify(s)} entry "${e}"`);
        S.screenshot('composer-grid');
        await S.input.key(KEY.Escape);
        await S.sleep(200);
        await S.input.key(KEY.Escape);
        await S.sleep(300);
        const b = await state();
        assert(!b.open && b.ov && b.modal === 1, `Esc should leave the app grid: ${JSON.stringify(b)}`);
    });

    await check('off with the composer open: gone at once, the app grid searches as GNOME\'s own again', async () => {
        await sh(`C.open('clo', 'bar'); return 1`);
        await waitRow(r => r.label === 'Clocks', 'rows');
        const r = await sh(`
            Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100); await sleep(300);
            const left = Main.layoutManager.uiGroup.get_children().filter(a => a.name === 'stageComposer').length;
            const out = {left, modal: Main.modalCount};
            Main.overview.showApps(); await sleep(800);
            Main.overview.searchEntry.set_text('cha'); await sleep(400);
            out.gnome = Main.overview.searchEntry.get_text() === 'cha' && Main.overview.searchController.searchActive;
            Main.overview.searchEntry.set_text(''); Main.overview.hide(); await sleep(600);
            Main.extensionManager.enableExtension('${UUID}'); await sleep(500);
            const E2 = Main.extensionManager.lookup('${UUID}').stateObj;
            out.back = !!E2.composer && Main.layoutManager.uiGroup.get_children().filter(a => a.name === 'stageComposer').length;
            return out`);
        assert(r.left === 0 && r.modal === 0, `left behind: ${JSON.stringify(r)}`);
        assert(r.gnome, 'GNOME\'s own search does not run in the app grid when off');
        assert(r.back === 1, `on again: ${JSON.stringify(r)}`);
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
