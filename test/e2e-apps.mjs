// Library-only Applications, end to end in the headless GNOME Shell with real clicks and keys: the mark opens it in the last view
// Library search, catalog updates, favorites, categories, management, learning and desktop restoration.
//
// Safety: only the headless session's own HOME, data and settings change. The drive is a recorded one (the headless
// session has no udisks drives); Eject, App Center and Files are recorders, so nothing is opened or removed.
// Run: node test/e2e-apps.mjs [--keep]
import {mkdirSync, rmSync, writeFileSync, statSync} from 'node:fs';
import {join} from 'node:path';

import * as S from './session.mjs';

const UUID = 'stage-world@invoxity.com';
const keep = process.argv.includes('--keep');
const APPS = join(S.RUN, 'data', 'applications');
const STATE = join(S.RUN, 'home', '.local', 'state', 'stage-world', 'apps.json');
const CALC = 'org.gnome.Calculator.desktop';
let passed = 0, failed = 0;

const PRE = `
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const E = Main.extensionManager.lookup('${UUID}').stateObj;
    const W = E?.world, A = E?.apps;
    const centre = a => { const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {x: Math.round(x + w / 2), y: Math.round(y + h / 2), w, h}; };
    const texts = a => (a instanceof imports.gi.St.Label ? [a.text] : a instanceof imports.gi.St.Button && a.label ? [a.label] : (a.get_children?.() ?? []).flatMap(texts));
    const find = (a, f) => { if (f(a)) return a; for (const c of a.get_children?.() ?? []) { const r = find(c, f); if (r) return r; } return null; };
`;
const sh = (body, t) => S.shell(`${PRE} ${body}`, t);
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

async function check(name, fn) {
    try {
        await sh(`A?.closeMenu(); A?.lastDialog?.close?.(); A?.devices?.button?.menu.close();
            W?.closeNow(); E?.composer?.close(); return 1`).catch(() => {});
        await S.sleep(250);
        await fn();
        passed++;
        console.log(`ok   ${name}`);
    } catch (e) {
        failed++;
        console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').join('\n     ')}`);
    }
}

// a real click on an actor (by an expression that finds it)
async function click(expr, button = 1) {
    const c = await sh(`const a = ${expr}; if (!a || !a.mapped) return null; return centre(a)`);
    assert(c, `not on screen: ${expr}`);
    await S.input.click(c.x, c.y, button);
    return c;
}
const byName = name => `find(A.overview, a => a.accessible_name === ${JSON.stringify(name)} && a.mapped)`;
const inOverview = name => `find(A.overview, a => a.accessible_name === ${JSON.stringify(name)} && a.mapped)`;

function desktop(file, fields) {
    mkdirSync(APPS, {recursive: true});
    const body = ['[Desktop Entry]', 'Type=Application', 'Exec=true', ...Object.entries(fields).map(([k, v]) => `${k}=${v}`)];
    writeFileSync(join(APPS, file), `${body.join('\n')}\n`);
}

async function openApplications() {
    await sh('E.apps.toggle();return 1');
    // the flight over: the camera still (or the panel up)
    await S.waitFor(() => sh(`return W.state === 'open' && W.atApps() && Math.abs(W.cam.k - 1) < 0.01`),
        {what: 'Applications from the mark'});
    await S.sleep(300);
}

async function main() {
    const size = process.env.STAGE_APPS_SIZE || '1920x1080';
    // entries a stopped run left behind would be "there at the first look", not new
    for (const f of ['new', 'nodisplay', 'hidden', 'mt5', 'urdu', 'live']) rmSync(join(APPS, `stage-test-${f}.desktop`), {force: true});
    S.start(size);
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && A?.catalog)`), {timeout: 20000, what: 'Stage OS on'});
    S.launch('gnome-clocks');
    await S.waitFor(() => sh(`return global.get_window_actors().some(a => a.meta_window.get_title() === 'Clocks')`),
        {timeout: 15000, what: 'Clocks open'});
    await S.sleep(500);

    await check('Applications opens Library at 1:1; the same control again goes back', async () => {
        assert(await sh(`return E._settings.get_string('apps-view')`) === 'overview', 'the default is not the Overview');
        await openApplications();
        await S.waitFor(() => sh(`return W.state === 'open' && Math.abs(W.cam.k - 1) < 0.02`), {what: 'the camera at 1:1'});
        const r = await sh(`const g = A.overview.geom; return {at: W.atApps(), k: W.cam.k, launcher: !!A.launcher,
            region: W.regions.get('apps')?._label.text, count: W.regions.get('apps')?._count.text, n: A.catalog.entries.length,
            size: [g.w, g.h], vp: [W.vp.w, W.vp.h], shown: A.overview.shown, mantiq: W._mantiq.opacity}`);
        assert(r.at && !r.launcher && r.region === 'APPLICATIONS' && Number(r.count) === r.n && r.n > 20, JSON.stringify(r).slice(0, 400));
        assert(Math.abs(r.size[0] - r.vp[0]) <= 1 && Math.abs(r.size[1] - r.vp[1]) <= 1, `not the screen's size: ${r.size} vs ${r.vp}`);
        assert(r.shown.left.includes('Running') && r.shown.all.includes(CALC), JSON.stringify(r.shown).slice(0, 300));
        S.screenshot('apps-overview-dark');
        await sh('E.apps.toggle();return 1');
        await S.waitFor(() => sh(`return W.state === 'closed'`), {what: 'the mark again goes back'});
    });

    await check('Library is the only view, including a previously saved Launcher choice', async () => {
        await sh(`E._settings.set_string('apps-view','launcher');return 1`);
        await openApplications();
        assert(await sh(`return W.atApps() && !A.launcher && !find(A.overview,a=>a.accessible_name==='Launcher view')`),'Launcher still available');
        await sh(`W.closeNow();Main.extensionManager.disableExtension('${UUID}');
            for(let i=0;i<150&&Main.extensionManager.lookup('${UUID}').state!==2;i++)await sleep(100);
            Main.extensionManager.enableExtension('${UUID}');
            for(let i=0;i<50&&!Main.extensionManager.lookup('${UUID}').stateObj?.apps;i++)await sleep(200);return 1`,40000);
        await S.sleep(600);await openApplications();
        assert(await sh(`return W.atApps()&&!A.launcher`),'saved Launcher choice returned after re-enable');
        await sh(`E._settings.reset('apps-view');return 1`);
    });

    await check('Library search groups apps, settings and Ask Mantiq; Enter opens the selected app', async () => {
        await openApplications();await S.input.move(5,5);await S.input.type('calc');
        await S.waitFor(()=>sh(`return A.overview._results.current?.id==='${CALC}'&&A.overview.shown.results.some(r=>r.group==='Ask Mantiq')`),{what:'Calculator selected'});
        const rows=await sh(`return A.overview.shown.results`);
        assert(rows[0].group==='Apps'&&rows.at(-1).group==='Ask Mantiq',JSON.stringify(rows));
        S.screenshot('apps-library-search');await S.input.key(S.KEY.Return);
        await S.waitFor(()=>sh(`return W.state==='closed'&&global.get_window_actors().some(a=>/Calculator/.test(a.meta_window.get_title()??''))`),{timeout:15000,what:'Calculator open'});
        await S.waitFor(()=>sh(`return A.catalog.launches.some(([id])=>id==='${CALC}')`),{what:'launch recorded'});
        await S.waitFor(()=>{try{return (statSync(STATE).mode&0o777)===0o600;}catch{return false;}},{what:'private state file'});
        await sh(`for(const a of global.get_window_actors())if(/Calculator/.test(a.meta_window.get_title()??''))a.meta_window.delete(global.get_current_time());return 1`);
    });

    await check('a new desktop entry appears by itself (New today) and leaves when removed; NoDisplay and Hidden stay out', async () => {
        desktop('stage-test-new.desktop', {Name: 'Stage Test Notes', Categories: 'Office;'});
        desktop('stage-test-nodisplay.desktop', {Name: 'Stage Test Hidden One', NoDisplay: 'true'});
        desktop('stage-test-hidden.desktop', {Name: 'Stage Test Hidden Two', Hidden: 'true'});
        await S.waitFor(() => sh(`return !!A.catalog.entry('stage-test-new.desktop')`), {timeout: 10000, what: 'the new app in the list'});
        await sh(`E._settings.set_string('apps-view', 'overview'); return 1`);
        await openApplications();
        const r = await sh(`const e = A.catalog.entry('stage-test-new.desktop'); return {e: {kind: e.kind, isNew: e.isNew, source: e.source},
            nd: !!A.catalog.entry('stage-test-nodisplay.desktop'), hid: !!A.catalog.entry('stage-test-hidden.desktop'),
            shown: A.overview.shown, fresh: A.catalog.rows().newToday}`);
        assert(r.e.kind === 'Office' && r.e.isNew && r.e.source === 'own' && !r.nd && !r.hid, JSON.stringify(r).slice(0, 300));
        assert(r.shown.all.includes('stage-test-new.desktop') && r.shown.left.includes('New today') && r.shown.left.includes('Stage Test Notes'),
            JSON.stringify(r.shown.left));
        for (const f of ['new', 'nodisplay', 'hidden']) rmSync(join(APPS, `stage-test-${f}.desktop`));
        await S.waitFor(() => sh(`return !A.catalog.entry('stage-test-new.desktop') && !A.overview.shown.all.includes('stage-test-new.desktop')`),
            {timeout: 10000, what: 'the removed app gone from the place'});
    });

    for (const view of ['overview']) {
        await check(`${view}: the current search follows installs, group changes and removals without retyping`, async () => {
            const id = 'stage-test-live.desktop';
            const entry = join(APPS, id);
            const rows = `A.${view}.shown.results`;
            try {
                await sh(`E._settings.set_string('apps-view', '${view}'); return 1`);
                await openApplications();
                await S.input.type('stage live');
                await S.waitFor(() => sh(`return A.${view}._search.q === 'stage live'`), {what: 'the unchanged search'});
                desktop(id, {Name: 'Stage Live Notes', Categories: 'Office;'});
                await S.waitFor(() => sh(`return ${rows}.some(r => r.id === '${id}')`),
                    {what: 'the installed app in the active search'});
                await sh(`A.catalog.setGroup('${id}', 'Utilities'); return 1`);
                await S.waitFor(() => sh(`return A.${view}._search.rows.find(r => r.id === '${id}')?.entry.kind === 'Utilities'`),
                    {what: 'the updated group in the active search'});
                rmSync(entry);
                await S.waitFor(() => sh(`return !${rows}.some(r => r.id === '${id}')`),
                    {what: 'the removed app gone from the active search'});
            } finally {
                rmSync(entry, {force: true});
                await sh(`A.catalog.setGroup('${id}', ''); return 1`);
            }
        });
    }

    await check('Pin follows GNOME favorites both ways, including the Library and floating app strip', async () => {
        const before=await sh(`return global.settings.get_strv('favorite-apps')`);
        try {
            await openApplications();
            await sh(`A.catalog.pin('${CALC}',true);return 1`);
            await S.waitFor(()=>sh(`return global.settings.get_strv('favorite-apps').includes('${CALC}')&&A.overview.shown.pinned.includes('${CALC}')&&E.takeover.bar.apps.apps.some(a=>a.app==='${CALC}'&&a.pinned)`),{what:'shared favorite'});
            await sh(`global.settings.set_strv('favorite-apps',${JSON.stringify(before.filter(id=>id!==CALC))});return 1`);
            await S.waitFor(()=>sh(`return !A.overview.shown.pinned.includes('${CALC}')`),{what:'external Unpin'});
        }finally{await sh(`global.settings.set_strv('favorite-apps',${JSON.stringify(before)});return 1`);}
    });

    await check('Trading stays custom; Move to another group works through Library options', async () => {
        desktop('stage-test-mt5.desktop',{Name:'MetaTrader 5',Categories:'Wine;',Comment:'Trading terminal'});
        await S.waitFor(()=>sh(`return A.catalog.entry('stage-test-mt5.desktop')?.kind==='Trading'`),{timeout:10000,what:'Trading app'});
        await openApplications();await sh(`A.overview.setCategory('kind:Trading');return 1`);await S.sleep(200);
        await click(inOverview('Options for MetaTrader 5'));
        await S.waitFor(()=>sh(`return A.menu?.menu.isOpen`),{what:'app options'});await S.sleep(200);
        await click(`A.menu.menu._getMenuItems().find(i=>i.label?.text==='Move to another group')`);
        await S.waitFor(()=>sh(`return A.menu?.menu._getMenuItems().find(i=>i.label?.text==='Move to another group')?.menu.isOpen`),{what:'group choices'});await S.sleep(200);
        await click(`A.menu.menu._getMenuItems().find(i=>i.label?.text==='Move to another group').menu._getMenuItems().find(i=>i.label?.text==='Office')`);
        await S.waitFor(()=>sh(`return A.catalog.entry('stage-test-mt5.desktop').kind==='Office'`),{what:'moved to Office'});
        await sh(`E._settings.set_string('app-groups','{}');A.overview.setCategory('all');return 1`);
        rmSync(join(APPS,'stage-test-mt5.desktop'));
    });

    await check('Remove… asks every time: Not now does nothing; yes only opens App Center on the app', async () => {
        await sh(`globalThis.__opened = []; A.openUri = u => globalThis.__opened.push(u); return 1`);
        for (const answer of ['no', 'yes']) {
            await openApplications();
            await sh(`A.overview.setCategory('all');return 1`);await S.sleep(200);
            await sh(`A.overview.scrollToLetter('C');return 1`);await S.sleep(200);
            await click(inOverview('Options for Calculator'));
            await S.waitFor(()=>sh(`return A.menu?.menu.isOpen`),{what:'app options'});await S.sleep(200);
            await click(`A.menu.menu._getMenuItems().find(i=>i.label?.text==='Remove…')`);
            await S.waitFor(() => sh(`return A.lastDialog?.state === 0 /* OPENED */`), {what: 'the question'});
            const q = await sh(`return texts(A.lastDialog)`);
            assert(q.some(t => /^Remove Calculator\?/.test(t)) && q.some(t => /never removes software itself/.test(t)), JSON.stringify(q));
            if (answer === 'no') {
                S.screenshot('apps-remove-asks');
                await S.input.key(S.KEY.Escape);
            } else {
                await click(`A.lastDialog.buttonLayout.get_children().find(b => b.label === 'Open App Center')`);
            }
            await S.waitFor(() => sh(`return A.lastDialog.state === 1 || A.lastDialog.state === 3 || !A.lastDialog.mapped`), {what: 'the question gone'});
            await S.sleep(300);
            const opened = await sh(`return globalThis.__opened`);
            if (answer === 'no') assert(opened.length === 0, `opened after Not now: ${opened}`);
            else assert(JSON.stringify(opened) === '["appstream://org.gnome.Calculator"]', `opened: ${opened}`);
            await sh(`W.closeNow(); return 1`);
        }
        assert(await sh(`return !!A.catalog.entry('${CALC}')`), 'Calculator is gone');
    });

    await check('For now and Most used: hidden until useful, then available from learned Library categories', async () => {
        await sh(`E._settings.set_string('apps-view', 'overview'); return 1`);
        const saved = await sh(`return JSON.parse(JSON.stringify(A.catalog.state))`);
        try {
            await sh(`const since = Date.now() - 3 * 864e5, seen = Object.fromEntries(Object.keys(A.catalog.state.seen).map(id => [id, since]));
                A.catalog.setState({since, seen, launches: []}); return 1`);
            await openApplications();
            let left = (await sh(`return A.overview.shown.left`)).join(' | ');
            assert(!/Learning what|Shows once|Learning is off/.test(left), left);
            assert(await sh('return !A.overview.shown.categories.includes("for-now")&&!A.overview.shown.categories.includes("most-used")'), 'unready recommendations shown');
            await sh(`W.closeNow(); return 1`);
            // four days of use: Clocks and Calculator at this hour, Text Editor in another one
            await sh(`const now = Date.now(), D = 864e5, L = [];
                for (let d = 1; d <= 4; d++) { L.push(['org.gnome.clocks.desktop', now - d * D - 600e3]); L.push(['${CALC}', now - d * D + 900e3]); L.push(['${CALC}', now - d * D]); }
                L.push(['org.gnome.TextEditor.desktop', now - 2 * D - 6 * 3600e3]);
                const since = now - 70 * D, seen = Object.fromEntries(Object.keys(A.catalog.state.seen).map(id => [id, since]));
                A.catalog.setState({since, seen, launches: L}); return 1`);
            await openApplications();
            const s = await sh(`return A.overview.shown`);
            left = s.left.join(' | ');
            assert(s.categories.includes('for-now')&&s.categories.includes('most-used')&&s.categories.includes('quiet'), JSON.stringify(s.categories));
            await sh('A.overview.setCategory("for-now");return 1');
            assert(await sh('return A.overview.shown.all.includes("org.gnome.clocks.desktop")&&A.overview.shown.all.includes("org.gnome.Calculator.desktop")'), 'learned category lost apps');
            await sh('A.overview.setCategory("all");return 1');
            S.screenshot('apps-overview-learned-dark');
        } finally {
            await sh(`A.catalog.setState(${JSON.stringify(saved)}); W.closeNow(); return 1`);
        }
    });

    await check('Running now: the windows per app; a click switches to it', async () => {
        await sh(`E._settings.set_string('apps-view', 'overview'); return 1`);
        await openApplications();
        const r = await sh(`const w = global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === 'Clocks');
            const app = imports.gi.Shell.WindowTracker.get_default().get_window_app(w);
            return {id: app.get_id(), running: A.overview.shown.running, left: A.overview.shown.left}`);
        assert(r.running.includes(r.id), JSON.stringify(r));
        await click(`find(A.overview, a => a._appId === '${r.id}' && a.has_style_class_name?.('stage-apps-chip'))`);
        await S.waitFor(() => sh(`return W.state === 'closed' && global.display.focus_window?.get_title() === 'Clocks'`), {what: 'Clocks in front'});
    });

    await check('drives: one icon beside the ask bar while a drive is mounted, no name; its panel lists each drive (name, free space), a click opens it in Files, its eject button ejects; gone when unplugged', async () => {
        await sh(`const Gio = imports.gi.Gio;
            const root = Gio.File.new_for_path(imports.gi.GLib.get_home_dir());
            const tmp = Gio.File.new_for_path(imports.gi.GLib.get_tmp_dir());
            const drive = (name, r) => ({get_name: () => name, get_root: () => r, can_eject: () => true, can_unmount: () => true,
                is_shadowed: () => false, get_drive: () => ({is_removable: () => true}), get_symbolic_icon: () => Gio.ThemedIcon.new('media-removable-symbolic')});
            globalThis.__drive = drive('SANDISK', root);
            globalThis.__drive2 = drive('Ubuntu 26.04 LTS amd64', tmp);
            globalThis.__mounts = [];
            globalThis.__did = [];
            A.devices.opener = u => __did.push(['open', u]);
            A.devices.ejector = m => { __did.push(['eject', m.get_name()]); return true; };
            A.devices.useSource({get_mounts: () => __mounts});
            return 1`);
        assert((await sh(`return A.devices.shown`)) === null, 'a drives button without a drive');
        await sh(`__mounts.push(__drive, __drive2); A.devices.sync(); return 1`);
        const r = await sh(`await sleep(300); const b = A.devices.button;
            const kids = Main.panel._rightBox.get_children();
            return {shown: A.devices.shown, inPill: E.takeover.bar.status?.contains(b.container),
                beforeTime: kids.indexOf(b.container) < kids.indexOf(E.takeover.bar.now.container),
                texts: texts(b), width: b.width}`);
        assert(r.shown?.inBar && r.shown.visible && r.inPill && r.beforeTime && r.shown.labels === 0 && !r.texts.length
            && r.shown.name === 'Drives: SANDISK, Ubuntu 26.04 LTS amd64' && r.width < 60, JSON.stringify(r));
        await click(`A.devices.button`);
        await S.waitFor(() => sh(`return A.devices.button.menu.isOpen`), {what: 'its panel'});
        await S.sleep(400);
        const p = await sh(`const b = A.devices.button; return {texts: texts(b.menu.box), drives: A.devices.shown.drives}`);
        assert(p.texts[0] === 'Drives' && p.texts.at(-1) === 'Click a drive to open it in Files'
            && p.drives.map(d => d.name).join('|') === 'SANDISK|Ubuntu 26.04 LTS amd64'
            && p.drives.every(d => /^[\d.]+ [kMGT]?B free$/.test(d.free)), JSON.stringify(p));
        S.screenshot('apps-drives-dark');
        await click(`[...A.devices.rows.values()][0].nameLabel`);
        await S.waitFor(() => sh(`return __did.some(d => d[0] === 'open') && !A.devices.button.menu.isOpen`), {what: 'a click opens it in Files'});
        await click(`A.devices.button`);
        await S.waitFor(() => sh(`return A.devices.button.menu.isOpen`), {what: 'its panel again'});
        await S.sleep(400);   // the menu slides in
        await click(`[...A.devices.rows.values()][1].ejectButton`);
        await S.waitFor(() => sh(`return __did.some(d => d[0] === 'eject') && A.devices.said === 'Ubuntu 26.04 LTS amd64 can be unplugged'`), {what: 'Eject safely'});
        const did = await sh(`return {did: __did, open: A.devices.button.menu.isOpen}`);
        assert(did.did[0][1].startsWith('file://') && did.did.filter(d => d[0] === 'open').length === 1 && did.did.at(-1)[1] === 'Ubuntu 26.04 LTS amd64'
            && !did.open, JSON.stringify(did));
        await sh(`__mounts.splice(1); A.devices.sync(); return 1`);
        const one = await sh(`return A.devices.shown`);
        assert(one?.drives.length === 1 && one.name === 'Drives: SANDISK', JSON.stringify(one));
        await sh(`__mounts.length = 0; A.devices.sync(); return 1`);
        const gone = await sh(`return {b: A.devices.shown, kids: Main.panel._rightBox.get_children().filter(c => c.get_first_child?.()?.has_style_class_name?.('stage-device-chip')).length}`);
        assert(gone.b === null && gone.kids === 0, JSON.stringify(gone));
    });

    await check('no taskbar and no workspace UI added: the bar is as before, nothing about workspaces anywhere in Stage OS', async () => {
        await sh(`E._settings.set_string('apps-view', 'overview'); return 1`);
        await openApplications();
        const r = await sh(`const cls = a => [a.name ?? '', a.get_style_class_name?.() ?? '', a.constructor?.name ?? ''].join(' ');
            // what shows (GNOME's own Activities button, with its workspace dots, stays hidden in the pill)
            const all = a => (a.visible === false ? [] : [cls(a), ...(a.get_children?.() ?? []).flatMap(all)]);
            const ours = [...Object.values(E.takeover.bar.parts).flatMap(all), ...all(W), ...all(A.overview)];
            const words = [...texts(A.overview), ...texts(E.takeover.bar.pill)];
            return {bad: ours.filter(c => /workspace|taskbar|dash-to-dock|dock/i.test(c)),
                words: words.filter(t => /workspace|taskbar/i.test(t)),
                pill: E.takeover.bar.pill.get_children().map(b => b.get_children?.().map(c => c.constructor.name)),
                bars: Main.layoutManager.uiGroup.get_children().filter(c => c.visible && /stage-(taskbar|dock)/.test(c.get_style_class_name?.() ?? '')).length}`);
        assert(!r.bad.length && !r.words.length && !r.bars, JSON.stringify(r));
        assert(!(await sh(`return Main.panel.statusArea.activities?.container.visible`)), 'GNOME\'s Activities (workspace dots) shows');
        const flat = await sh(`return Object.values(E.takeover.bar.parts).flatMap(a => {const all=a=>[a.constructor.name,...(a.get_children?.()??[]).flatMap(all)];return all(a)}).join(' ')`);
        // the ask bar as it was: the mark, the ask field, the open apps as before, Now's pill
        assert(/StageMark/.test(flat) && /StageAskField/.test(flat) && /StageBarApps/.test(flat), flat);
    });

    await check('from a full-screen app the world comes back: Super, and the top-left corner (only then)', async () => {
        assert(!(await sh(`return A.corner.active`)), 'the corner is there without a full-screen app');
        await sh(`const w = global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === 'Clocks');
            w.activate(global.get_current_time()); w.make_fullscreen(); return 1`);
        await S.waitFor(() => sh(`return Main.layoutManager.primaryMonitor.inFullscreen && A.corner.active`), {what: 'full screen, the corner there'});
        await S.input.key(S.KEY.Super);
        await S.waitFor(() => sh(`return W.state === 'open'`), {what: 'Super opens the world'});
        const home = await sh(`return !W.atApps()`);
        assert(home, 'Super did not open the world at home');
        await sh(`const t = [...W.tiles.values()].find(t => t.metaWindow.get_title() === 'Clocks');
            W.flyToRegion(t.geom.region); await sleep(500); return 1`);
        await click("[...W.tiles.values()].find(t => t.metaWindow.get_title() === 'Clocks')");
        await S.waitFor(() => sh(`return W.state === 'closed' && Main.layoutManager.primaryMonitor.inFullscreen`), {what: 'back in the full-screen app'});
        await S.input.move(400, 400);
        await S.sleep(200);
        await S.input.move(0, 0);
        await S.waitFor(() => sh(`return W.state === 'open'`), {what: 'the corner opens the world'});
        await sh(`W.closeNow(); const w = global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === 'Clocks'); w.unmake_fullscreen(); return 1`);
        await S.input.move(400, 400);
        await S.waitFor(() => sh(`return !Main.layoutManager.primaryMonitor.inFullscreen && !A.corner.active`), {what: 'the corner gone'});
    });

    await check('Urdu names render in Nastaliq beside Latin', async () => {
        desktop('stage-test-urdu.desktop', {Name: 'اردو لغت', Categories: 'Office;'});
        await S.waitFor(() => sh(`return !!A.catalog.entry('stage-test-urdu.desktop')`), {timeout: 10000, what: 'the Urdu app'});
        await sh(`E._settings.set_string('apps-view', 'overview'); return 1`);
        await openApplications();
        const fams = await sh(`await sleep(300); const l = find(A.overview, a => a instanceof imports.gi.St.Label && a.text === 'اردو لغت' && a.mapped);
            if (!l) return null; const it = l.clutter_text.get_layout().get_iter(); const f = [];
            do { const run = it.get_run_readonly(); if (run) f.push(run.item.analysis.font.describe().get_family()); } while (it.next_run());
            return {f, letters: A.overview.shown.letters}`);
        assert(fams && fams.f.some(x => /Nastaliq/.test(x)) && fams.letters.includes('ا'), JSON.stringify(fams));
        await sh(`A.overview.scrollToLetter('ا'); await sleep(200); return 1`);
        S.screenshot('apps-urdu');
        rmSync(join(APPS, 'stage-test-urdu.desktop'));
    });

    await check('light: Library browsing, search and the drives panel', async () => {
        await sh(`E._settings.set_string('theme','light');return 1`);await S.sleep(350);
        try {
            await openApplications();
            assert(await sh(`return A.overview.entry.get_theme_node().get_background_color().red>240`),'search surface is not light');
            // a row under the pointer is selected (hover); keep the pointer off the list so the first match leads
            S.screenshot('apps-library-light');await S.input.move(5,5);await S.input.type('calc');
            await S.waitFor(()=>sh(`return A.overview._results.current?.id==='${CALC}'`),{what:'Library search'});
            S.screenshot('apps-library-search-light');await S.input.key(S.KEY.Escape);
            await sh(`W.closeNow();__mounts.push(__drive,__drive2);A.devices.sync();await sleep(300);A.devices.button.menu.open();await sleep(400);return 1`);
            S.screenshot('apps-drives-light');
            await sh(`A.devices.button?.menu.close();__mounts.length=0;A.devices.sync();return 1`);
        }finally{await sh(`E._settings.set_string('theme','dark');return 1`);}
    });

    await check('Library fills the available application place and stays above the bar', async () => {
        await openApplications();
        const r=await sh(`return {main:centre(A.overview._main),place:centre(A.overview),bar:Main.layoutManager.panelBox.y}`);
        assert(r.main.y+r.main.h/2<=r.bar+1&&r.main.x+r.main.w/2<=r.place.x+r.place.w/2+1,JSON.stringify(r));
        S.screenshot('apps-library-fit');
    });

    await check('off: nothing of Applications left (the place, the panel, the chip, the corner); on again it is there', async () => {
        await sh(`globalThis.__mounts?.push(__drive); A.devices.sync(); return 1`);
        const r = await sh(`await A.open('overview'); await sleep(600);
            Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100);
            await sleep(300);
            const all = a => [a.get_style_class_name?.() ?? '', ...(a.get_children?.() ?? []).flatMap(all)];
            const left = all(global.stage).filter(c => /stage-apps|stage-device|stage-drive/.test(c));
            const corner = Main.layoutManager.uiGroup.get_children().some(c => c.name === 'stage-fullscreen-corner');
            Main.extensionManager.enableExtension('${UUID}');
            for (let i = 0; i < 50 && !Main.extensionManager.lookup('${UUID}').stateObj?.apps?.catalog; i++) await sleep(200);
            return {left, corner, modal: Main.modalCount, back: !!Main.extensionManager.lookup('${UUID}').stateObj.apps}`, 40000);
        assert(!r.left.length && !r.corner && r.modal === 0 && r.back, JSON.stringify(r));
    });

    await check('no errors from the extension in the shell log', async () => {
        const lines = S.log().split('\n');
        const bad = [];
        lines.forEach((l, i) => {
            if (!/JS ERROR|Error|Gjs-CRITICAL/.test(l)) return;
            const stack = [];
            for (let j = i + 1; j < lines.length && /^(== Stack trace|#\d|\S*@(file|resource):)/.test(lines[j]); j++)
                stack.push(lines[j]);
            if ([l, ...stack].some(x => x.includes(UUID))) bad.push([l, ...stack.slice(0, 3)].join('\n'));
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
