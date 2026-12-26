// The card on the first run of each version (lib/welcome.js, takeover/welcome-card.js): after an update, what is
// new in this version; after a first install, the welcome. Slides with a picture, Back / Next, Finish closes it for
// good (seen-version). In the headless GNOME Shell with the fake Stage; the test shell normally marks the version
// seen (tools/nested.sh), so this test starts with nothing seen.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const assert = (v, m) => {if (!v) throw new Error(m);};
let passed = 0, failed = 0;
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
const VERSION = JSON.parse(readFileSync(new URL('../extension/metadata.json', import.meta.url), 'utf8'))['version-name'];
const SCHEMA_DIR = `--schemadir ${S.ROOT}/extension/schemas`;
const card = 'ext._welcome';
const shown = () => S.shell(`return ${card}?.shown ?? null`);
// the card's own hold on the keyboard: the modal count over the open world's own (world/world.js holds one while open)
const modal = () => S.shell(`return Main.modalCount - (world?._grab ? 1 : 0)`);
const centre = a => S.shell(`const a = ${a}; const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {x: x + w / 2, y: y + h / 2}`);

async function main() {
    const fake = await startFakeStage();
    fake.set({cards: [], decisions: [], busy: false});
    // nothing seen: an update from a version before the card (the test shell has settings of its own)
    S.start('1920x1080', `gsettings ${SCHEMA_DIR} set org.gnome.shell.extensions.stage-world seen-version ''`);
    try {
        await check(`after an update: What's new in ${VERSION}, by itself, over the world; it holds the keyboard`, async () => {
            await S.waitFor(async () => (await shown())?.kind === 'news', {timeout: 8000, what: 'the what\'s-new card'});
            const s = await shown();
            const r = await S.shell(`const c = ${card}; const m = Main.layoutManager.primaryMonitor;
                const [x, y] = c.card.get_transformed_position(), [w, h] = c.card.get_transformed_size();
                return {x, y, w, h, m: {w: m.width, h: m.height}, pic: c._pic.get_style() ?? '', focus: global.stage.get_key_focus() === c._next,
                    dots: c._dots.get_n_children(), on: c._dots.get_children().findIndex(d => d.has_style_class_name('on'))}`);
            assert(s.index === 0 && s.count >= 2 && s.tag === `WHAT’S NEW IN ${VERSION} · 1 OF ${s.count}` && !s.back && s.next === 'Next', JSON.stringify(s));
            assert(Math.abs(r.x + r.w / 2 - r.m.w / 2) < 2 && Math.abs(r.y + r.h / 2 - r.m.h / 2) < 2 && /background-image: url\("file:/.test(r.pic)
                && r.focus && r.dots === s.count && r.on === 0, JSON.stringify(r));
            assert(await modal() === 1, 'the keyboard is not held by the card');
            S.screenshot('welcome-news-1');
        });

        await check('Next and Back move between slides (clicks and the arrow keys); the last says Finish', async () => {
            const s0 = await shown();
            await S.input.click(...Object.values(await centre(`${card}._next`)));
            await S.waitFor(async () => (await shown()).index === 1, {what: 'slide 2'});
            let s = await shown();
            assert(s.back && s.title !== s0.title && s.picture !== s0.picture, JSON.stringify(s));
            await S.input.click(...Object.values(await centre(`${card}._back`)));
            await S.waitFor(async () => (await shown()).index === 0, {what: 'back to slide 1'});
            for (let i = 1; i < s0.count; i++) await S.input.key(0xff53);   // Right
            s = await shown();
            assert(s.index === s0.count - 1 && s.next === 'Finish', JSON.stringify(s));
            S.screenshot('welcome-news-last');
            await S.input.key(0xff51);   // Left
            assert((await shown()).index === s0.count - 2, 'Left did not go back');
            await S.input.key(0xff53);
        });

        await check('Finish closes it for good: the keyboard is free, this version is seen, it does not come back', async () => {
            await S.input.click(...Object.values(await centre(`${card}._next`)));
            await S.waitFor(async () => !(await shown()), {what: 'the card closed'});
            const r = await S.shell(`return {seen: ext._settings.get_string('seen-version'), again: !!ext.maybeWelcome()}`);
            assert(r.seen === VERSION && !r.again && await modal() === 0, JSON.stringify(r));
        });

        await check('a first install: the welcome, its slides; Enter goes on; the last says Start using Stage OS', async () => {
            await S.shell(`ext._settings.set_string('seen-version', ''); ext.maybeWelcome('welcome'); return 1`);
            const s0 = await shown();
            assert(s0?.kind === 'welcome' && s0.count === 6 && s0.tag === 'WELCOME · 1 OF 6' && s0.title === 'Welcome to Stage OS', JSON.stringify(s0));
            S.screenshot('welcome-1');
            for (let i = 1; i < s0.count; i++) await S.input.key(0xff0d);   // Enter
            const s = await shown();
            assert(s.index === 5 && s.next === 'Start using Stage OS', JSON.stringify(s));
            S.screenshot('welcome-last');
            await S.input.key(0xff0d);
            await S.waitFor(async () => !(await shown()), {what: 'the welcome closed'});
            assert(await S.shell(`return ext._settings.get_string('seen-version')`) === VERSION, 'not seen');
        });

        await check('the light look', async () => {
            await S.shell(`ext._settings.set_string('theme', 'light'); await new Promise(r => setTimeout(r, 400)); ext.maybeWelcome('news'); return 1`);
            await S.sleep(400);
            S.screenshot('welcome-light');
            const r = await S.shell(`const c = ${card}; return {bg: c.card.get_theme_node().get_background_color().to_string(),
                next: c._next.get_theme_node().get_foreground_color().to_string()}`);
            assert(r.bg.startsWith('#ffffff') && r.next.startsWith('#ffffff'), JSON.stringify(r));
            await S.shell(`${card}.finish(); ext._settings.set_string('theme', 'dark'); return 1`);
        });

        await check('Stage OS off while it is up: gone with it, the keyboard free; on again it comes back (not finished)', async () => {
            await S.shell(`ext._settings.set_string('seen-version', ''); ext.maybeWelcome('welcome'); return 1`);
            assert((await shown())?.kind === 'welcome', 'no card');
            await S.shell(`Main.extensionManager.disableExtension('stage-world@invoxity.com'); return 1`);
            await S.sleep(800);
            assert(await modal() === 0, 'the keyboard is still held');
            assert(await S.shell(`return !global.stage.get_children().some(function w(a) { return a.has_style_class_name?.('stage-welcome-shade') || a.get_children().some(w); })`), 'the card is left');
            await S.shell(`Main.extensionManager.enableExtension('stage-world@invoxity.com'); return 1`);
            await S.waitFor(async () => !!(await shown()), {timeout: 20000, what: 'the card again'});
            await S.shell(`${card}.finish(); return 1`);
        });

        await check('no errors from the extension in the shell log', async () => {
            const log = readFileSync(join(S.RUN, 'shell.log'), 'utf8');
            const bad = log.split('\n').filter(l => /stage-world/.test(l) && /JS ERROR|Error|Gjs-CRITICAL/.test(l));
            assert(!bad.length, bad.slice(0, 5).join('\n'));
        });
    } finally {
        S.stop();
        fake.close?.();
    }
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}

main().catch(e => {
    console.error(e);
    S.stop();
    process.exit(2);
});
