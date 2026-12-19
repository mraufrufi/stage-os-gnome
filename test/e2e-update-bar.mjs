// The update bar (19 Dec 2026, the design "Stage OS update bar"): a newer Stage OS shows a blue strip behind the top of
// the ask bar with what's new scrolling, What's new, Download and a fold arrow; folded, a thin line stays. Download
// saves the file and checks its sha256; Open hands it to the computer's installer. With a fake shop, never the real one.
import * as S from './session.mjs';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SHOP_PORT = 18798, BASE = `http://127.0.0.1:${SHOP_PORT}`;
const assert = (v, m) => {if (!v) throw new Error(m);};
let passed = 0, failed = 0;
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};

const FILE = crypto.randomBytes(3 * 1024 * 1024);
const SHA = crypto.createHash('sha256').update(FILE).digest('hex');
const DIR = fs.mkdtempSync(path.join(process.env.STAGE_NESTED_DIR || path.join(S.ROOT, '.nested'), 'dl-'));
const NOTES = ['The time on the bar opens a calendar with the day\'s events', 'A Now button with Wi-Fi, sound and battery',
    'Notifications as Stage OS banners above the bar', 'The update bar: what\'s new, Download and fold'];

let latest = null;
const shop = http.createServer(async (req, res) => {
    if (req.url === '/api/v1/latest/stage-os' && latest) {res.writeHead(200, {'content-type': 'application/json'}); return res.end(JSON.stringify(latest));}
    if (req.url.startsWith('/download/')) {
        // slowly, so the bar shows how far
        res.writeHead(200, {'content-type': 'application/octet-stream', 'content-length': FILE.length});
        for (let i = 0; i < FILE.length; i += 256 * 1024) {
            res.write(FILE.subarray(i, i + 256 * 1024));
            await new Promise(r => setTimeout(r, 120));
        }
        return res.end();
    }
    res.writeHead(404); res.end();
});
await new Promise(r => shop.listen(SHOP_PORT, '127.0.0.1', r));
const answer = (v, extra = {}) => ({product: 'stage-os', version: v, notes: NOTES,
    deb: {version: v, url: `${BASE}/download/stage-os_${v}_all.deb`, sha256: SHA}, ...extra});

const sh = body => S.shell(`globalThis.__main ??= await import('resource:///org/gnome/shell/ui/main.js'); const M = globalThis.__main, E = ext, W = world, U = E._stageUpdate, B = E._updateBar, St = imports.gi.St, sleep = ms => new Promise(r => setTimeout(r, ms));
    const rect = a => {const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h)};};
    const vis = a => a.visible && a.mapped;
    ${body}`);
const checkNow = async () => {await sh(`U.check(); return 1`); await S.sleep(300); await S.waitFor(() => sh(`return !U._busy`), {what: 'the check'}); await S.sleep(500);};
const center = r => [r.x + r.w / 2, r.y + r.h / 2];

try {
    const set = (k, v) => `gsettings --schemadir "$ROOT/extension/schemas" set org.gnome.shell.extensions.stage-world ${k} '${v}'`;
    S.start('1920x1080', `${set('mantiq-shop-url', BASE)}; ${set('check-stage-updates', 'true')}`);
    await S.waitFor(() => S.shell('return !!ext._updateBar && !!ext.takeover?.applied'), {timeout: 30000, what: 'on'});
    const running = await sh(`return U.running`);
    const [a, b, c] = running.split('.').map(Number);
    const newer = `${a}.${b}.${c + 1}`;
    await sh(`U.downloadDir = ${JSON.stringify(DIR)}; globalThis.__opened = []; U.openDownload = () => __opened.push(U.dl?.path); return 1`);

    await check('nothing newer: no bar, no line', async () => {
        latest = answer(running);
        await checkNow();
        assert(await sh(`return B.shown === null && !B.actor.visible && !B.line.visible`), 'shown with nothing newer');
    });

    // GNOME shows every fullscreen-tracked chrome actor again when the overview or a fullscreen window changes: an
    // empty strip with all its buttons once came up on a desktop with nothing newer (the owner, 19 Dec)
    await check('nothing newer: the overview opening and closing, and a fullscreen change, bring no bar back', async () => {
        await sh(`M.overview.show(); return 1`); await S.sleep(1200);
        await sh(`M.overview.hide(); return 1`); await S.sleep(1200);
        await sh(`M.layoutManager._updateVisibility(); return 1`); await S.sleep(300);
        const r = await sh(`return {bar: B.actor.visible, line: B.line.visible, notes: B.notes.visible}`);
        assert(!r.bar && !r.line && !r.notes, `shown again: ${JSON.stringify(r)}`);
    });

    await check('a newer one: the blue strip behind the top of the ask bar, as wide as the bar; the notes scroll', async () => {
        latest = answer(newer);
        await checkNow();
        const r = await sh(`return {shown: B.shown, title: B.title.text, bar: rect(E.takeover.bar.one), strip: rect(B.actor),
            news: vis(B.newsButton), dl: vis(B.downloadButton), scrolling: B.scrolling,
            below: M.layoutManager.uiGroup.get_children().indexOf(B.actor) < M.layoutManager.uiGroup.get_children().indexOf(M.layoutManager.panelBox)}`);
        assert(r.shown === 'bar' && r.title === `Stage OS ${newer} is ready` && r.news && r.dl, JSON.stringify(r));
        assert(r.strip.y < r.bar.y && r.strip.y + r.strip.h > r.bar.y && r.strip.x > r.bar.x && r.strip.x + r.strip.w < r.bar.x + r.bar.w, `placed: ${JSON.stringify(r)}`);
        assert(r.below, 'the strip is over the bar, not behind it');
        S.screenshot('update-bar');
        const dbg = await sh(`return {W: B.ticker.width, T: B.notesLine.get_preferred_width(-1)[1], anim: St.Settings.get().enable_animations, tv: vis(B.ticker), tx: B.notesLine.translation_x}`);
        assert(r.scrolling, 'the notes do not scroll: ' + JSON.stringify(dbg));
        const x0 = await sh(`return B.notesLine.translation_x`); await S.sleep(800);
        const x1 = await sh(`return B.notesLine.translation_x`);
        assert(x1 < x0, `not moving: ${x0} → ${x1}`);
        S.screenshot('update-bar');
    });

    await check('a full-screen app hides the strip with the bar; out of full screen it comes back; the overview leaves it', async () => {
        S.launch('gnome-clocks');
        await S.waitFor(() => sh(`return global.get_window_actors().some(a => a.meta_window.get_title() === 'Clocks')`), {timeout: 20000, what: 'Clocks'});
        const clocks = `global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === 'Clocks')`;
        await sh(`const w = ${clocks}; w.activate(global.get_current_time()); w.make_fullscreen(); return 1`);
        await S.waitFor(() => sh(`return M.layoutManager.primaryMonitor.inFullscreen`), {what: 'full screen'});
        await S.waitFor(() => sh(`return !B.actor.visible && !B.line.visible`), {what: 'the strip hidden in full screen'});
        await sh(`const w = ${clocks}; w.unmake_fullscreen(); return 1`);
        await S.waitFor(() => sh(`return !M.layoutManager.primaryMonitor.inFullscreen && B.shown === 'bar'`), {what: 'the strip back'});
        await sh(`${clocks}.delete(global.get_current_time()); return 1`);
        await sh(`M.overview.show(); return 1`); await S.sleep(1200);
        await sh(`M.overview.hide(); return 1`); await S.sleep(1200);
        const r = await sh(`return {shown: B.shown, title: B.title.text, cancel: B.cancelButton.visible, open: B.openButton.visible, retry: B.retryButton.visible}`);
        assert(r.shown === 'bar' && r.title === `Stage OS ${newer} is ready` && !r.cancel && !r.open && !r.retry, JSON.stringify(r));
    });

    await check('the pointer on the notes stops them; away, they go on', async () => {
        const t = await sh(`return rect(B.ticker)`);
        await S.input.move(...center(t));
        await S.sleep(500);
        const x0 = await sh(`return B.notesLine.translation_x`); await S.sleep(700);
        const x1 = await sh(`return B.notesLine.translation_x`);
        assert(Math.abs(x1 - x0) < 1, `still moving under the pointer: ${x0} → ${x1}`);
        await S.input.move(960, 300);
        await S.sleep(700);
        assert((await sh(`return B.notesLine.translation_x`)) < x1, 'does not go on');
    });

    await check("What's new: the whole list just above the strip; Escape closes it", async () => {
        const n = await sh(`return rect(B.newsButton)`);
        await S.input.click(...center(n));
        await S.sleep(500);
        const r = await sh(`return {open: vis(B.notes), head: B.notesHead.text, rows: B.notesList.get_n_children(), notes: rect(B.notes), strip: rect(B.actor)}`);
        assert(r.open && r.head === `What's new in Stage OS ${newer}` && r.rows === NOTES.length && r.notes.y + r.notes.h <= r.strip.y, JSON.stringify(r));
        S.screenshot('update-bar-notes');
        await S.input.key(S.KEY.Escape);
        await S.sleep(300);
        assert(!(await sh(`return vis(B.notes)`)), 'Escape left it open');
    });

    await check('Download: how far, then Downloaded with Open; the file is whole and in its place', async () => {
        const d = await sh(`return rect(B.downloadButton)`);
        await S.input.click(...center(d));
        await S.waitFor(() => sh(`return U.dl?.state === 'downloading' && U.dl.got > 0`), {what: 'downloading'});
        const r = await sh(`return {state: B.state.text, track: vis(B.track), cancel: vis(B.cancelButton), dl: vis(B.downloadButton)}`);
        assert(/^Downloading… [\d.]+ MB of 3\.0 MB$/.test(r.state) && r.track && r.cancel && !r.dl, JSON.stringify(r));
        S.screenshot('update-bar-downloading');
        await S.waitFor(() => sh(`return U.dl?.state === 'done'`), {timeout: 15000, what: 'downloaded'});
        await S.sleep(300);
        const t = await sh(`return {state: B.state.text, open: vis(B.openButton), path: U.dl.path}`);
        assert(t.open && t.state.startsWith('Downloaded.') && t.path === path.join(DIR, `stage-os_${newer}_all.deb`), JSON.stringify(t));
        const got = fs.readFileSync(t.path);
        assert(crypto.createHash('sha256').update(got).digest('hex') === SHA, 'the saved file differs');
        assert(!fs.readdirSync(DIR).some(f => f.endsWith('.part')), 'a .part left');
        S.screenshot('update-bar-downloaded');
        await sh(`B.openButton.emit('clicked', 1); await sleep(200); return 1`);
        assert(JSON.stringify(await sh(`return __opened`)) === JSON.stringify([t.path]), 'Open');
    });

    await check('a damaged download: said so, Try again, nothing left in Downloads', async () => {
        fs.rmSync(DIR, {recursive: true, force: true}); fs.mkdirSync(DIR);
        latest = answer(newer, {deb: {version: newer, url: `${BASE}/download/stage-os_${newer}_all.deb`, sha256: 'c'.repeat(64)}});
        await sh(`U.dl = null; return 1`);
        await checkNow();
        await sh(`B.downloadButton.emit('clicked', 1); return 1`);
        await S.waitFor(() => sh(`return U.dl?.state === 'failed'`), {timeout: 15000, what: 'failed'});
        await S.sleep(300);
        const r = await sh(`return {state: B.state.text, retry: vis(B.retryButton), failed: B.actor.has_style_class_name('failed')}`);
        assert(r.state === 'The download was damaged. Try again.' && r.retry && r.failed, JSON.stringify(r));
        assert(fs.readdirSync(DIR).length === 0, `left: ${fs.readdirSync(DIR)}`);
        S.screenshot('update-bar-failed');
    });

    await check('the fold arrow: a thin line stays on the bar\'s top (the card goes); a click opens the strip again', async () => {
        latest = answer(newer);
        await sh(`U.dl = null; return 1`);
        await checkNow();
        const f = await sh(`return rect(B.foldButton)`);
        await S.input.click(...center(f));
        await S.sleep(600);
        const r = await sh(`return {shown: B.shown, skip: E._settings.get_string('stage-update-skip'), line: rect(B.line), bar: rect(E.takeover.bar.one), card: !!W.cards.get('stage-os-update')}`);
        assert(r.shown === 'line' && r.skip === newer && !r.card, JSON.stringify(r));
        assert(r.line.h <= 12 && r.line.y < r.bar.y && r.line.y + r.line.h > r.bar.y, `the line: ${JSON.stringify(r)}`);
        S.screenshot('update-bar-folded');
        await S.input.click(r.line.x + r.line.w / 2, r.line.y + 1);
        await S.sleep(600);
        const t = await sh(`return {shown: B.shown, skip: E._settings.get_string('stage-update-skip')}`);
        assert(t.shown === 'bar' && t.skip === '', JSON.stringify(t));
    });

    await check('the light look: pale blue strip, dark blue words', async () => {
        await sh(`E._settings.set_string('theme', 'light'); await sleep(800); return 1`);
        const r = await sh(`const c = B.actor.get_theme_node().get_background_color(), f = B.title.get_theme_node().get_foreground_color();
            return {bg: [c.red, c.green, c.blue], fg: [f.red, f.green, f.blue]}`);
        assert(r.bg[2] > 240 && r.bg[0] < 240 && r.fg[2] > r.fg[0] && r.fg[0] < 60, JSON.stringify(r));
        S.screenshot('update-bar-light');
        await sh(`E._settings.set_string('theme', 'dark'); await sleep(500); return 1`);
    });

    await check('no notes from the shop: the version and Download only', async () => {
        latest = {...answer(newer), notes: undefined};
        await checkNow();
        const r = await sh(`return {ticker: vis(B.ticker), news: vis(B.newsButton), state: vis(B.state) ? B.state.text : null, dl: vis(B.downloadButton)}`);
        assert(!r.ticker && !r.news && r.dl && r.state === 'A newer Stage OS is ready to download.', JSON.stringify(r));
    });

    await check('switched off: no bar, no line', async () => {
        await sh(`E._settings.set_boolean('check-stage-updates', false); await sleep(500); return 1`);
        assert(await sh(`return B.shown === null`), 'still shown');
    });
} catch (e) {
    failed++;
    console.log(`FAIL ${e.message}`);
} finally {
    S.stop();
    shop.close();
    fs.rmSync(DIR, {recursive: true, force: true});
    console.log(`${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
