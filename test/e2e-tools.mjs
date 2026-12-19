// The tools, end to end in the headless GNOME Shell with real apps, real copies and real keys: clipboard history
// (what an app copies is kept, a password manager's copy is not, Enter pastes into the app, pins stay over off and
// on, Delete forgets, history off), emoji (search, Enter types it, recents) and the keys sheet (GNOME's keys as set
// now), from their keys and from the composer; and GNOME as it was when off.
//
// Safety: only the headless session's own settings and clipboard change (its own HOME, dconf and bus). The test
// app (test/apps/paste-target.js) runs inside the headless session.
// Run: node test/e2e-tools.mjs [--keep]
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import * as S from './session.mjs';

const UUID = 'stage-world@invoxity.com';
const keep = process.argv.includes('--keep');
const {KEY} = S;
const K = {...KEY, Shift: 0xffe1, Control: 0xffe3, e: 0x065, p: 0x070, slash: 0x02f, Delete: 0xffff, a: 0x061, c: 0x063};
let passed = 0, failed = 0;
async function check(name, fn) {
    try {
        await sh(`T?.close(); E.world?.closeNow(); E.composer?.close(); return 1`).catch(() => {});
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
    const T = E?.tools;
    const rect = a => { const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
        return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h),
            cx: Math.round(x + w / 2), cy: Math.round(y + h / 2)}; };
`;
const sh = body => S.shell(`${PRE} ${body}`);
const dir = mkdtempSync(join(tmpdir(), 'stage-tools-'));
const OUT = join(dir, 'typed.txt');
const APP = join(S.ROOT, 'test/apps/paste-target.js');
const typed = () => (existsSync(OUT) ? readFileSync(OUT, 'utf8') : '');

// a key with modifiers held (Super bindings need them down first)
async function chord(mods, key) {
    for (const m of mods) await S.input.down(m);
    await S.sleep(60);
    await S.input.key(key);
    await S.sleep(60);
    for (const m of [...mods].reverse()) await S.input.up(m);
    await S.sleep(150);
}
const picker = () => sh(`const p = T.picker; return p ? {kind: T.kind, text: p.text, empty: p.empty.visible,
    items: p.items.map(x => x.text ?? x.emoji?.e ?? x.row?.what), sel: p.sel, status: p.status.text} : null`);
const openWith = async (mods, key, kind) => {
    await chord(mods, key);
    return S.waitFor(async () => {
        const p = await picker();
        return p?.kind === kind ? p : null;
    }, {what: `the ${kind} picker`});
};
// the paste target has the keyboard, with an empty entry
async function target() {
    const has = await sh(`return global.get_window_actors().some(a => a.meta_window.get_title() === 'Paste target')`);
    if (!has) {
        S.launch('gjs', '-m', APP, 'entry', OUT);
        await S.waitFor(() => sh(`return global.get_window_actors().some(a => a.meta_window.get_title() === 'Paste target')`),
            {timeout: 15000, what: 'the paste target open'});
    }
    await sh(`const w = global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === 'Paste target');
        Main.activateWindow(w); await sleep(300); return 1`);
    await chord([K.Control], K.a);
    await S.input.key(K.BackSpace);
    await S.waitFor(() => typed() === '', {what: 'an empty entry'});
}
// an app copies text, as apps do (it has to have the keyboard), then goes
async function copyFrom(mode, text) {
    // Closing the previous copier returns to Stage; start the next native interaction outside the canvas.
    await sh(`E.world.closeNow(); return 1`);
    S.launch('gjs', '-m', APP, mode, text);
    await S.waitFor(() => sh(`return global.get_window_actors().some(a => a.meta_window.get_title() === 'Copier')`),
        {timeout: 15000, what: 'the copier open'});
    await sh(`const w = global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === 'Copier');
        Main.activateWindow(w); return 1`);
    await S.sleep(800);
    await sh(`global.get_window_actors().map(a => a.meta_window).filter(w => w.get_title() === 'Copier')
        .forEach(w => w.delete(global.get_current_time())); await sleep(300); return 1`);
}

async function main() {
    S.start();
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.tools)`), {timeout: 20000, what: 'Stage OS on'});
    await target();

    await check('Super+Shift+V opens the clipboard history; Esc closes it; nothing copied yet says so', async () => {
        const p = await openWith([K.Super, K.Shift], K.v, 'clipboard');
        assert(p.empty && !p.items.length, JSON.stringify(p));
        await S.input.key(K.Escape);
        await S.waitFor(async () => !(await picker()), {what: 'closed'});
    });

    await check('what an app copies is kept, newest first, with the app; a password manager\'s copy is not', async () => {
        await copyFrom('copy', 'first copy from an app');
        await copyFrom('copy', 'the second copy');
        await copyFrom('copy-secret', 'hunter2-secret');
        const h = await S.waitFor(async () => {
            const x = await sh(`return T.history.map(h => ({text: h.text, source: h.source}))`);
            return x.length >= 2 ? x : null;
        }, {what: 'two copies kept'});
        assert(!h.some(x => x.text.includes('hunter2')), `the secret was kept: ${JSON.stringify(h)}`);
        assert(h[0].text === 'the second copy' && h[1].text === 'first copy from an app', JSON.stringify(h));
        assert(h[0].source, `no app: ${JSON.stringify(h)}`);
    });

    await check('words narrow the history; Enter types the copy into the app that had the keyboard', async () => {
        await target();
        await openWith([K.Super, K.Shift], K.v, 'clipboard');
        await S.input.type('first');
        const p = await S.waitFor(async () => {
            const x = await picker();
            return x?.text === 'first' ? x : null;
        }, {what: 'typed in the picker'});
        assert(p.items.length === 1 && p.items[0] === 'first copy from an app', JSON.stringify(p));
        await S.input.key(K.Return);
        await S.waitFor(() => typed() === 'first copy from an app', {what: `the copy typed in (got "${typed()}")`});
        const r = await sh(`return {open: !!T.picker, how: T.pasted?.how,
            clip: await new Promise(res => imports.gi.St.Clipboard.get_default().get_text(imports.gi.St.ClipboardType.CLIPBOARD, (c, t) => res(t)))}`);
        assert(!r.open && r.clip === 'first copy from an app', JSON.stringify(r));
        S.screenshot('tools-pasted');
        console.log(`     (typed by ${r.how === 'im' ? 'the input method' : 'the paste keys'})`);
    });

    await check('the paste keys type it when the app takes no input method', async () => {
        await target();
        const how = await sh(`const im = Main.inputMethod; const was = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(im), 'currentFocus');
            Object.defineProperty(im, 'currentFocus', {get: () => null, configurable: true});
            try {
                imports.gi.St.Clipboard.get_default().set_text(imports.gi.St.ClipboardType.CLIPBOARD, 'by the keys');
                return await T.paste('by the keys', {copied: true});
            } finally { delete im.currentFocus; }`);
        assert(how === 'keys', how);
        await S.waitFor(() => typed() === 'by the keys', {what: `typed by the keys (got "${typed()}")`});
    });

    await check('Ctrl+P pins: a pin stays over off and on, the rest (memory only) is gone; Delete forgets', async () => {
        await openWith([K.Super, K.Shift], K.v, 'clipboard');
        let p = await picker();
        const i = p.items.indexOf('the second copy');
        for (let k = 0; k < i; k++) await S.input.key(KEY.Down);
        await chord([K.Control], K.p);
        p = await picker();
        assert(p.items[0] === 'the second copy', `the pin is not first: ${JSON.stringify(p)}`);
        await S.input.key(K.Escape);
        const r = await sh(`Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100); await sleep(300);
            Main.extensionManager.enableExtension('${UUID}');
            for (let i = 0; i < 50 && !Main.extensionManager.lookup('${UUID}').stateObj.tools; i++) await sleep(200);
            const T2 = Main.extensionManager.lookup('${UUID}').stateObj.tools;
            return T2.history.map(h => [h.text, h.pinned])`);
        assert(JSON.stringify(r) === JSON.stringify([['the second copy', true]]), JSON.stringify(r));
        await sh(`const T2 = Main.extensionManager.lookup('${UUID}').stateObj.tools; T2.open('clipboard'); return 1`);
        // the picker has the keyboard once its field has the key focus
        await S.waitFor(() => sh(`const T2 = Main.extensionManager.lookup('${UUID}').stateObj.tools;
            return !!T2.picker && global.stage.key_focus === T2.picker.entry.clutter_text`), {what: 'the picker ready'});
        await S.input.key(K.Delete);
        const after = await S.waitFor(async () => {
            const x = await sh(`const T2 = Main.extensionManager.lookup('${UUID}').stateObj.tools;
                return {items: T2.picker.items.length, pins: T2._settings.get_strv('clipboard-pins')}`);
            return x.items === 0 && !x.pins.length ? x : null;
        }, {what: 'the pin forgotten'}).catch(e => e);
        assert(!(after instanceof Error), String(after?.message));
    });

    await check('history off: nothing is kept', async () => {
        await sh(`T._settings.set_boolean('clipboard-history', false); return 1`);
        await copyFrom('copy', 'not kept while off');
        await S.sleep(500);
        const h = await sh(`return T.history.map(h => h.text)`);
        await sh(`T._settings.set_boolean('clipboard-history', true); return 1`);
        assert(!h.includes('not kept while off'), JSON.stringify(h));
    });

    await check('Super+Shift+E: emoji by name, Enter types it into the app; it comes back under Recent', async () => {
        await target();
        let p = await openWith([K.Super, K.Shift], K.e, 'emoji');
        assert(p.items.length >= 40, `only ${p.items.length} emoji`);
        await S.input.type('thumbs up');
        p = await S.waitFor(async () => {
            const x = await picker();
            return x?.text === 'thumbs up' ? x : null;
        }, {what: 'typed in the picker'});
        assert(p.items[0] === '👍' && p.status === 'thumbs up', JSON.stringify(p).slice(0, 300));
        S.screenshot('tools-emoji');
        await S.input.key(K.Return);
        await S.waitFor(() => typed() === '👍', {what: `the emoji typed in (got "${typed()}")`});
        await openWith([K.Super, K.Shift], K.e, 'emoji');
        const r = await sh(`return {first: T.picker.items[0]?.emoji.e, recent: T._settings.get_strv('emoji-recent'),
            head: T.picker.list.get_first_child().text}`);
        assert(r.first === '👍' && r.recent[0] === '👍' && r.head === 'Recent', JSON.stringify(r));
    });

    await check('Super+/ shows the keys as set now, ours and GNOME\'s; words narrow them', async () => {
        let p = await openWith([K.Super], K.slash, 'keys');
        const rows = await sh(`return T.keyRows().filter(r => r.keys.length).map(r => [r.what, r.keys.join(' ')])`);
        const get = what => rows.find(r => r[0] === what)?.[1];
        assert(get('Clipboard history') === 'Super+Shift+V' && get('This sheet') === 'Super+/', JSON.stringify(rows));
        const gnome = await sh(`return new imports.gi.Gio.Settings({schema_id: 'org.gnome.desktop.wm.keybindings'}).get_strv('close')`);
        assert(get('Close') && gnome.length, `Close: ${get('Close')} / ${gnome}`);
        assert(p.items.length >= 15, `${p.items.length} rows`);
        S.screenshot('tools-keys');
        await S.input.type('lock');
        p = await S.waitFor(async () => {
            const x = await picker();
            return x?.text === 'lock' ? x : null;
        }, {what: 'typed'});
        assert(p.items.join() === 'Lock the screen', p.items.join());
        await S.input.key(K.Escape);
    });

    await check('the composer opens them by name: "emoji"', async () => {
        await sh(`E.composer.open('', 'bar'); return 1`);
        await S.sleep(200);
        await S.input.type('emoji');
        await S.waitFor(() => sh(`return E.composer.text === 'emoji' && E.composer.rows[0]?.id === 'emoji'`),
            {what: 'emoji leading'});
        await S.input.key(K.Return);
        await S.waitFor(async () => (await picker())?.kind === 'emoji', {what: 'the emoji picker'});
    });

    await check('off: the keys are GNOME\'s again, no picker, the clipboard not watched', async () => {
        await sh(`T.open('keys'); return 1`);
        const r = await sh(`Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100); await sleep(300);
            const keys = ['clipboard-key', 'emoji-key', 'keys-key'].map(k => Main.wm._allowedKeybindings[k] ?? 0);
            const pickers = Main.layoutManager.uiGroup.get_children().filter(a => /stage-(clipboard|emoji|keys)/.test(a.name ?? '')).length;
            const modal = Main.modalCount;
            Main.extensionManager.enableExtension('${UUID}');
            for (let i = 0; i < 50 && !Main.extensionManager.lookup('${UUID}').stateObj.tools; i++) await sleep(200);
            return {keys, pickers, modal}`);
        assert(r.keys.every(k => !k) && !r.pickers && !r.modal, JSON.stringify(r));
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
}

main().catch(e => {
    failed++;
    console.log(`FAIL setting up: ${e.message}`);
}).finally(() => {
    if (!keep) S.stop();
    rmSync(dir, {recursive: true, force: true});
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exitCode = failed ? 1 : 0;
});
