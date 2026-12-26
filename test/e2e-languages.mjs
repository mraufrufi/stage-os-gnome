// Stage OS in other languages, end to end in the headless GNOME Shell: GNOME's language decides (LANGUAGE here, as
// GNOME's Region & Language sets it), the catalogues compiled from po/ are found, and wherever Stage OS shows a
// string that has a translation, the translation shows, not the English. German (left to right), Arabic and Urdu
// (right to left: CLUTTER_TEXT_DIRECTION=rtl, as their GNOME sessions are). Screenshots of each for a look.
//
// Safety: only the headless session's own HOME, data and settings; a recorded drive; a private fake Stage.
// Run: node test/e2e-languages.mjs [--keep] [lang …]
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';

const ROOT = join(new URL('.', import.meta.url).pathname, '..');
const keep = process.argv.includes('--keep');
const pick = process.argv.slice(2).filter(a => !a.startsWith('--'));
const LANGS = pick.length ? pick : ['de', 'ar', 'ur'];
const RTL = new Set(['ar', 'ur', 'fa', 'he', 'ug', 'ckb']);
let passed = 0, failed = 0;
const assert = (v, m) => { if (!v) throw new Error(m); };
const check = async (name, fn) => {
    try {
        await fn();
        passed++;
        console.log(`ok   ${name}`);
    } catch (e) {
        failed++;
        console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').join('\n     ')}`);
    }
};

// msgid -> translation for one language, from its .po (single strings only, translated ones)
function catalogue(lang) {
    const text = readFileSync(join(ROOT, 'po', `${lang}.po`), 'utf8');
    const out = new Map();
    const unq = s => JSON.parse(s);
    for (const block of text.split(/\n\n+/)) {
        if (/^msgctxt|\nmsgctxt|msgid_plural|#, fuzzy/.test(block)) continue;
        const id = /(?:^|\n)msgid ((?:".*"\n?)+)/.exec(block), str = /(?:^|\n)msgstr ((?:".*"\n?)+)/.exec(block);
        if (!id || !str) continue;
        const join2 = m => m[1].trim().split('\n').map(unq).join('');
        const k = join2(id), v = join2(str);
        if (k && v && k !== v && !/\{\w+\}/.test(k)) out.set(k, v);
    }
    return out;
}

const PRE = `const E = ext, W = world, sleep = ms => new Promise(r => setTimeout(r, ms));
    // GNOME's own tiles (Wi-Fi, Power Mode, …: GNOME's catalogue) are not Stage OS's text
    const gnome = [Main.panel.statusArea.quickSettings?.menu?._grid].filter(Boolean);
    const labels = a => { const o = []; const w = x => { if (!x || x.visible === false || gnome.includes(x)) return;
        if (x instanceof imports.gi.St.Label && x.text) o.push(x.text);
        if (x instanceof imports.gi.St.Button && x.label) o.push(x.label);
        for (const c of x.get_children?.() ?? []) w(c); }; w(a); return o; };`;
const sh = (body, t) => S.shell(`${PRE} ${body}`, t);

// English strings on screen that have a translation: there should be none
function untranslated(shown, cat) {
    return [...new Set(shown)].filter(t => cat.has(t));
}

async function runLanguage(lang, fake) {
    const cat = catalogue(lang);
    process.env.LANGUAGE = lang;
    if (RTL.has(lang)) process.env.CLUTTER_TEXT_DIRECTION = 'rtl';
    else delete process.env.CLUTTER_TEXT_DIRECTION;
    S.start('1920x1080');
    try {
        await S.waitFor(() => S.shell('return !!(ext.stage?.online && ext.takeover?.applied)'), {timeout: 20000, what: `on in ${lang}`});

        await check(`${lang}: GNOME's language is Stage OS's (${cat.size} translated strings in po/${lang}.po)`, async () => {
            const r = await sh(`const GLib = imports.gi.GLib, Clutter = imports.gi.Clutter;
                const {dateLocale, early} = await import(E.dir.get_child('lib/i18n.js').get_uri());
                return {lang: GLib.get_language_names()[0], locale: dateLocale(), early: [...early], mo: E.dir.get_child('locale/${lang}/LC_MESSAGES/stage-world.mo').query_exists(null),
                    rtl: Clutter.get_default_text_direction() === Clutter.TextDirection.RTL,
                    joined: Main.layoutManager.uiGroup.has_style_class_name('stage-joined')}`);
            // joined scripts (Arabic, Urdu) lose the spaced-out captions; German keeps them
            assert(r.lang === lang && r.locale.startsWith(lang) && r.mo && r.rtl === RTL.has(lang) && r.joined === RTL.has(lang)
                && cat.size > 50 && !r.early.length, JSON.stringify(r));
        });

        await check(`${lang}: the bar and the world show no English where a translation exists`, async () => {
            await sh('await W.open(); await W.flyHome(0); await sleep(500); return 1');
            // app names come from the apps' own desktop files, translated by the system, not by Stage OS
            const shown = await sh(`const apps = new Set(imports.gi.Shell.AppSystem.get_default().get_installed().map(a => a.get_name()));
                return [...labels(Main.layoutManager.panelBox), ...labels(W)].filter(t => !apps.has(t))`);
            const left = untranslated(shown, cat);
            S.screenshot(`languages-${lang}-world`);
            assert(!left.length, `still English: ${JSON.stringify(left)}`);
        });

        await check(`${lang}: Settings, every section: no English where a translation exists`, async () => {
            await sh('W._top.settingsButton.emit("clicked", 1); await sleep(600); return 1');
            const keys = await sh('return [...W._top.settingsPanel._navButtons.keys()].filter(k => !k.startsWith("m:"))');
            const left = new Set();
            for (const k of keys) {
                const shown = await sh(`const P = W._top.settingsPanel; P._navButtons.get(${JSON.stringify(k)})?.emit('clicked', 1); await sleep(350);
                    return labels(P).filter(t => !P._mantiqRows?.has?.(t))`);
                for (const t of untranslated(shown, cat)) left.add(`${k}: ${t}`);
                if (k === keys[0]) S.screenshot(`languages-${lang}-settings`);
            }
            await sh('W._top.settingsPanel.close?.() ?? W._top.settingsPanel.hide(); return 1');
            assert(!left.size, `still English: ${JSON.stringify([...left])}`);
        });

        await check(`${lang}: the drives panel and Now speak the language`, async () => {
            const r = await sh(`const Gio = imports.gi.Gio; const root = Gio.File.new_for_path(imports.gi.GLib.get_home_dir());
                const drive = {get_name: () => 'SANDISK', get_root: () => root, can_eject: () => true, can_unmount: () => true,
                    is_shadowed: () => false, get_drive: () => ({is_removable: () => true}), get_symbolic_icon: () => Gio.ThemedIcon.new('media-removable-symbolic')};
                E.apps.devices.useSource({get_mounts: () => [drive]}); await sleep(300);
                E.apps.devices.button.menu.open(); await sleep(500);
                const d = labels(E.apps.devices.button.menu.box); E.apps.devices.button.menu.close(); await sleep(300);
                const now = E.takeover.bar.now; now?.menu?.open?.(); await sleep(700);
                const n = now?.menu ? labels(now.menu.box) : [];
                return {d, n}`);
            S.screenshot(`languages-${lang}-now`);
            await sh('ext.takeover.bar.now?.menu?.close?.(); ext.apps.devices.useSource({get_mounts: () => []}); return 1');
            const want = cat.get('Drives');
            assert(want && r.d.includes(want), `drives panel: ${JSON.stringify(r.d)} (want ${want})`);
            const left = untranslated([...r.d, ...r.n], cat);
            assert(!left.length, `still English: ${JSON.stringify(left)}`);
        });

        await check(`${lang}: no errors from the extension in the shell log`, async () => {
            const log = readFileSync(join(S.RUN, 'shell.log'), 'utf8');
            const bad = log.split('\n').filter(l => /stage-world/.test(l) && /JS ERROR|Error|Gjs-CRITICAL/.test(l));
            assert(!bad.length, bad.slice(0, 5).join('\n'));
        });
    } finally {
        if (!keep || lang !== LANGS.at(-1)) S.stop();
    }
}

async function main() {
    const fake = await startFakeStage();
    fake.set({cards: [], decisions: [], busy: false});
    try {
        for (const lang of LANGS) await runLanguage(lang, fake);
    } finally {
        fake.close?.();
        delete process.env.LANGUAGE;
        delete process.env.CLUTTER_TEXT_DIRECTION;
    }
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}

main().catch(e => {
    console.error(e);
    if (!keep) S.stop();
    process.exit(2);
});
