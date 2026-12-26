// The takeover, end to end in the headless GNOME Shell: switched on, Stage OS is the desktop (the glass bar, the
// ground, home is the world); switched off (by hand, or by the lock screen), GNOME is back exactly as it was, at
// once. "Exactly" is checked with a fingerprint of the shell taken with the extension off.
// Run: node test/e2e-takeover.mjs [--keep]
import * as S from './session.mjs';
import {setupApps} from './e2e.mjs';

const UUID = 'stage-world@invoxity.com';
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

// Everything of GNOME's the takeover touches, as plain data. Pasted into the shell code.
const FINGERPRINT = `
    const fingerprint = () => {
        const P = Main.panel, lm = Main.layoutManager;
        const d = a => [a.constructor.name, a.name ?? '', a.visible, a.style_class ?? '', a.opacity].join('|');
        // (an icon's insides are left out: St makes its picture actor the first time it is drawn)
        const tree = (a, n) => n && !(a instanceof imports.gi.St.Icon) ? [d(a), a.get_children().map(c => tree(c, n - 1))] : d(a);
        const wa = global.workspace_manager.get_active_workspace().get_work_area_for_monitor(lm.primaryIndex);
        const b = lm._rightPanelBarrier;
        const St = imports.gi.St;
        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        return {
            panelBox: [lm.panelBox.x, lm.panelBox.y, lm.panelBox.width, lm.panelBox.height, lm.panelBox.visible],
            panel: [P.style_class, P.style, P.get_style_pseudo_class(), P.visible, P.opacity],
            left: tree(P._leftBox, 4), center: tree(P._centerBox, 4), right: tree(P._rightBox, 4),
            statusArea: Object.keys(P.statusArea).sort(),
            patched: ['_updateBoxes', '_updatePanelBarrier'].filter(n => Object.hasOwn(lm, n))
                .concat(['toggle', 'show'].filter(n => Object.hasOwn(Main.overview, n))),
            wmPatched: ['_prepareAnimationInfo'].filter(n=>Object.hasOwn(Main.wm,n)),
            barrier: b ? [b.x1, b.y1, b.x2, b.y2] : null,
            background: lm._backgroundGroup.get_children().map(d),
            // Left out: dash and dock tooltips (they come and go with the pointer) and blur-my-shell's popup blur
            // (it rebuilds that widget on every theme change, which any extension going off makes)
            ui: lm.uiGroup.get_children().filter(a => !a.has_style_class_name?.('dash-label') &&
                !a.has_style_class_name?.('bms-popup-blurred-widget')).map(d),
            windowGroup: global.window_group.get_children().filter(a => !a.meta_window).map(d),
            workArea: [wa.x, wa.y, wa.width, wa.height],
            banner: Main.messageTray.bannerAlignment,
            stylesheets: theme.get_custom_stylesheets().map(f => f.get_path()),
            modal: Main.modalCount,
            keyFocus: global.stage.key_focus ? d(global.stage.key_focus) : null,
            // the insides of GNOME's quick settings and calendar menus (Now borrows them)
            qsMenu: (() => {
                const qs = P.statusArea.quickSettings, m = qs.menu;
                const bc = m._overlay.get_constraints().map(c => [c.constructor.name, c.coordinate ?? -1,
                    Math.round(c.offset ?? 0), c.source === m._boxPointer ? 'bp' : c.source === m._grid ? 'grid' : '?']);
                return {box: tree(m.box, 2), actor: m.actor.get_children().map(d), gridIn: m._grid.get_parent() === m.box,
                    overlayIn: m._overlay.get_parent() === m.actor, overlay: bc,
                    align: [m._overlay.x_align, m._overlay.y_align], items: m._grid.get_n_children(),
                    subs: m._overlay.get_children().map(d), indicators: qs._indicators.get_children().map(d)};
            })(),
            dateMenu: (() => {
                const dm = P.statusArea.dateMenu;
                return {box: tree(dm.menu.box, 6), clockBox: tree(dm._clockDisplay.get_parent(), 2),
                    list: dm._messageList.get_parent()?.name ?? null};
            })(),
            panelPatched: ['toggleCalendar', 'toggleQuickSettings', 'closeCalendar', 'closeQuickSettings']
                .filter(n => Object.hasOwn(P, n))
                .concat(['open'].filter(n => Object.hasOwn(P.statusArea.quickSettings.menu, n) ||
                    Object.hasOwn(P.statusArea.dateMenu.menu, n))),
            bannerBlocked: Main.messageTray._bannerBlocked,
        };
    };
    // what differs, by key; for lists, the items gone and the items new
    const diff = (a, b) => Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => {
        const x = JSON.stringify(a[k]), y = JSON.stringify(b[k]);
        if (Array.isArray(a[k]) && Array.isArray(b[k])) {
            const flat = v => JSON.stringify(v);
            const A = a[k].map(flat), B = b[k].map(flat);
            const gone = A.filter(i => !B.includes(i)), added = B.filter(i => !A.includes(i));
            if (gone.length || added.length)
                return k + ': gone ' + gone.join(', ').slice(0, 400) + ' / new ' + added.join(', ').slice(0, 400);
            const at = A.findIndex((v, i) => v !== B[i]);
            return k + ': same items, new order from #' + at + ': ' + A.slice(at, at + 3).join(', ') +
                '  ->  ' + B.slice(at, at + 3).join(', ');
        }
        if (a[k] && b[k] && typeof a[k] === 'object' && typeof b[k] === 'object')   // one level down: which part
            return Object.keys(a[k]).filter(s => JSON.stringify(a[k][s]) !== JSON.stringify(b[k][s]))
                .map(s => k + '.' + s + ': ' + JSON.stringify(a[k][s]).slice(0, 300) + '  ->  ' + JSON.stringify(b[k][s]).slice(0, 300)).join(' | ');
        return k + ': ' + x.slice(0, 300) + '  ->  ' + y.slice(0, 300);
    });
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    // GNOME's off is asynchronous too (beside slow extensions it switches the ones after ours off and on again): an
    // on before it has finished is lost, so wait for GNOME's INACTIVE
    const waitOff = async () => {
        for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100);
        await sleep(300);
    };
    // GNOME enables an extension asynchronously: wait until the takeover is really there
    const waitOn = async () => {
        for (let i = 0; i < 180; i++) {   // up to 18 s (one shell call may take 20): beside blur-my-shell on a busy laptop, enabling is slow
            const e = Main.extensionManager.lookup('${UUID}');
            if (e.state === 1 && e.stateObj?.takeover?.applied) return;
            await sleep(100);
        }
        throw new Error('the extension is not on after 18 s');
    };
`;
const off = `Main.extensionManager.disableExtension('${UUID}')`;
const on = `Main.extensionManager.enableExtension('${UUID}')`;
const extNow = `Main.extensionManager.lookup('${UUID}').stateObj`;

async function main() {
    S.start();
    // the world opens at login, before any window (home is the world)
    const login = await S.waitFor(() => S.shell(`return ext?.takeover?.lastHome === 'login' && world.state`),
        {what: 'the world at login', timeout: 10000}).catch(e => e);
    await setupApps();
    await S.shell(`world.closeNow(); return 1`);

    await check('login: the world opens instead of GNOME\'s overview', async () => {
        assert(login === 'open' || login === 'opening', `world at login: ${login}`);
    });

    await check('the shell is GNOME\'s own while the extension is off (the fingerprint to come back to)', async () => {
        const r = await S.shell(`${FINGERPRINT} ${off}; await waitOff();
            globalThis.__fp0 = fingerprint(); return __fp0`);
        assert(r.panelBox[1] === 0, `GNOME's panel not at the top: ${r.panelBox}`);
        assert(!r.panel[0]?.includes('stage-bar'), 'our class is on GNOME\'s panel');
        assert(!r.patched.length, `still patched: ${r.patched}`);
        assert(!r.stylesheets.some(p => p.includes('stage-world')), 'our stylesheet is still loaded');
    });

    await check('on: four floating bar parts; Ask centred; GNOME\'s Activities and wallpaper gone', async () => {
        const r = await S.shell(`${FINGERPRINT} ${on}; await waitOn(); await sleep(300);
            const t = ext.takeover, P = Main.panel, lm = Main.layoutManager, m = lm.primaryMonitor;
            const wa = global.workspace_manager.get_active_workspace().get_work_area_for_monitor(lm.primaryIndex);
            return {applied: t.applied, cls: P.has_style_class_name('stage-bar'),
                box: [lm.panelBox.y, lm.panelBox.height], mh: m.height,
                activities: P.statusArea.activities?.container.visible,
                left: P._leftBox.get_children().filter(c => c.visible).map(c => c.constructor.name),
                center: P._centerBox.get_children().filter(c => c.visible).map(c => c.constructor.name),
                rightLast: P._rightBox.get_last_child() === P.statusArea['stage-now']?.container && t.bar.calendar?.contains(t.bar.clock) && P._rightBox.get_children().at(-2) === t.bar.calendar?.container,
                pill: (() => { const p = t.bar.pill, [x, y] = p.get_transformed_position();
                    return {x, y, w: p.width, h: p.height, mw: m.width, boxes: t.bar.status.contains(P._leftBox) && t.bar.status.contains(P._rightBox) && t.bar.dock.contains(P._centerBox),
                        panelShown: P.visible, one: (() => { const [ox, oy] = t.bar.one.get_transformed_position(); return {x: ox, y: oy, w: t.bar.one.width, h: t.bar.one.height}; })()}; })(),
                clock: t.bar.clock.text, gnome: [P.statusArea.dateMenu.container.visible, P.statusArea.quickSettings.container.visible],
                ground: lm._backgroundGroup.get_last_child()?.name,
                work: [wa.y, wa.height]}`);
        assert(r.applied && r.cls, JSON.stringify(r));
        assert(r.box[0] + r.box[1] === r.mh, `bar not at the bottom: ${r.box} on ${r.mh}`);
        assert(r.box[1] === 58, `the strip is ${r.box[1]} px (58 wanted)`);
        const p = r.pill;
        assert(p.boxes && !p.panelShown, `GNOME's boxes are not in the pill, or its panel shows: ${JSON.stringify(p)}`);
        // one bar since 12 Dec (887da7d): the mark, Ask and the status sit on one centred surface 6 px off the bottom
        const o = p.one;
        assert(Math.abs(o.x + o.w / 2 - p.mw / 2) < 2 && o.w < p.mw - 40 && o.h === 52 && o.y + o.h === r.mh - 6 &&
            p.h === 40 && p.y >= o.y && p.y + p.h <= o.y + o.h, `not one slim bar at the bottom centre: ${JSON.stringify(p)}`);
        assert(r.activities === false, 'Activities still shown');
        assert(await S.shell('return ext.takeover.bar.super.contains(ext.takeover.bar.mark) && ext.takeover.bar.pill.contains(ext.takeover.bar.ask)'), 'Super and Ask are not in their own surfaces');
        assert(r.center[0] === 'StageBarApps', `center: ${r.center}`);
        assert(await S.shell(`const c = Main.panel.statusArea['stage-world-mantiq']?.container;
            const sa = Main.panel.statusArea;   // needs you, then the bell (Notifications, 11 Dec), then the time
            // in this order; the privacy dot and the system monitor (16 Dec) may sit between them
            const kids = Main.panel._rightBox.get_children(), at = x => kids.indexOf(x?.container ?? x);
            return c?.get_parent() === Main.panel._rightBox && at(c) < at(sa['stage-notifications']) &&
                at(sa['stage-notifications']) < at(sa['stage-now']) && kids.at(-1) === sa['stage-now'].container`),
            'the needs-you chip, the bell and the time are not in order');
        assert(r.rightLast, 'Now\'s button, with the time just before it, is not at the right end');
        assert(/^\d{1,2}:\d{2}( [AP]M)?\n\w{3} \d{1,2} \w{3}$/.test(r.clock), `clock "${r.clock}"`);   // the time over the day
        assert(!r.gnome[0] && !r.gnome[1], `GNOME's clock or status icons still shown beside Now: ${r.gnome}`);
        assert(r.ground === 'stage-ground', `top of the background group: ${r.ground}`);
        assert(r.work[0] === 0 && r.work[1] === r.mh - r.box[1], `work area ${r.work}: windows would go under the bar`);
        S.screenshot('takeover-on');
    });

    await check('Ubuntu Dock steps aside while Stage OS is on, and is back when it is off', async () => {
        const docks = `Main.layoutManager.uiGroup.get_children().filter(a => a.name === 'dashtodockContainer')`;
        const n = await S.shell(`return ${docks}.length`);
        if (!n) {
            console.log('     (no Ubuntu Dock in this session: STAGE_WITH_UBUNTU=1 or STAGE_WITH_OWNER=1 runs it)');
            return;
        }
        const r = await S.shell(`${FINGERPRINT} await waitOn(); await sleep(300); const onV = ${docks}.map(a => a.visible);
            ${off}; await waitOff(); const offV = ${docks}.map(a => a.visible);
            ${on}; await waitOn(); await sleep(300);
            // the dock rebuilding itself (as it does when its settings change) must not bring it back
            const again = ${docks}.map(a => a.visible);
            return {onV, offV, again}`);
        assert(r.onV.every(v => !v), `dock shown while on: ${r.onV}`);
        assert(r.offV.some(v => v), `dock not back when off: ${r.offV}`);
        assert(r.again.every(v => !v), `dock shown after on again: ${r.again}`);
    });

    await check('GNOME\'s own popups wear the Stage\'s glass, and lose it with the extension', async () => {
        const bg = `const bg = a => { const c = a.get_theme_node().get_background_color(); return [c.red, c.green, c.blue]; };
            const menu = Main.panel.statusArea.quickSettings.menu.box;`;
        const onC = await S.shell(`${bg} return bg(menu)`);
        const offC = await S.shell(`${FINGERPRINT} ${bg} ${off}; await waitOff(); const c = bg(menu); ${on}; await waitOn(); return c`);
        // the owner's blur-my-shell blurs popups with its own glass (!important): where it does, its glass stays
        const bms = await S.shell(`return Main.panel.statusArea.quickSettings.menu.box.has_style_class_name('bms-popup-blurred')`);
        if (bms) console.log(`     (blur-my-shell's popup glass is on and stays: ${onC})`);
        else assert(JSON.stringify(onC) === '[22,22,27]', `menu glass while on: ${onC}`);
        assert(JSON.stringify(offC) !== '[20,20,27]', `menu still ours while off: ${offC}`);
    });

    await check('a maximized window ends just above the bar', async () => {
        const r = await S.shell(`const w = global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === 'Calculator' || /Text Editor/.test(w.get_title()));
            if (w.is_maximized) w.maximize(); else w.maximize(imports.gi.Meta.MaximizeFlags.BOTH);
            await new Promise(r => setTimeout(r, 700));
            const f = w.get_frame_rect(), b = Main.layoutManager.panelBox;
            const out = {bottom: f.y + f.height, bar: b.y, top: f.y};
            if (w.is_maximized) w.unmaximize(); else w.unmaximize(imports.gi.Meta.MaximizeFlags.BOTH);
            await new Promise(r => setTimeout(r, 300)); return out`);
        assert(r.bottom <= r.bar && r.bottom >= r.bar - 2 && r.top === 0, JSON.stringify(r));
    });

    await check('the world\'s free area ends above the bar', async () => {
        const r = await S.shell(`world.open(); await new Promise(r => setTimeout(r, 700));
            const out = {vp: world.vp, bar: Main.layoutManager.panelBox.y}; world.closeNow(); return out`);
        assert(r.vp.y + r.vp.h <= r.bar - 60 && r.vp.y >= 100, JSON.stringify(r));
    });

    await check('the bar shows one button per app; a click brings it forward, again minimizes it', async () => {
        // Clocks, the app clicked below, on this workspace (another extension may have moved it)
        await S.shell(`const ws = global.workspace_manager.get_active_workspace();
            for (const w of imports.gi.Shell.AppSystem.get_default().lookup_app('org.gnome.clocks.desktop')?.get_windows() ?? [])
                if (w.get_workspace() !== ws) { w.unmaximize?.(); w.change_workspace(ws); }
            // The first click must start with another app focused; clicking an already focused app minimizes it.
            const other = global.display.get_tab_list(imports.gi.Meta.TabList.NORMAL, ws).find(w => w.get_title() !== 'Clocks');
            other?.activate(global.get_current_time());
            await new Promise(r => setTimeout(r, 300)); return 1`);
        await S.waitFor(() => S.shell(`return world.state === 'closed' && global.display.focus_window?.get_title() !== 'Clocks'`),
            {what: 'the initial application flight'});
        const apps = await S.shell(`ext.takeover.bar.apps.sync(); return ext.takeover.bar.apps.apps`);
        // one per app open on this workspace (as the bar shows them; the owner's MaximizeWindowIntoNewWorkspace may move
        // a window to a workspace of its own), and one per pinned favourite that is not
        const n = await S.shell(`const AF = await import('resource:///org/gnome/shell/ui/appFavorites.js');
            const ids = global.display.get_tab_list(imports.gi.Meta.TabList.NORMAL, global.workspace_manager.get_active_workspace())
                .map(w => imports.gi.Shell.WindowTracker.get_default().get_window_app(w)?.get_id());
            return {open: new Set(ids).size, all: new Set([...ids, ...AF.getAppFavorites().getFavorites().map(a => a.get_id())]).size}`);
        assert(apps.length === n.all && n.open >= 4, `${apps.length} buttons for ${JSON.stringify(n)} apps`);
        const pos = await S.shell(`const b = ext.takeover.bar.apps.get_children().find(b => b._app.get_id() === 'org.gnome.clocks.desktop');
            const [x, y] = b.get_transformed_position(), [w, h] = b.get_transformed_size(); return {x: x + w / 2, y: y + h / 2}`);
        await S.input.click(pos.x, pos.y);
        await S.waitFor(() => S.shell(`return world.state === 'closed' && global.display.focus_window?.get_title() === 'Clocks' &&
            ext.takeover.bar.apps.apps.find(a => a.app === 'org.gnome.clocks.desktop')?.on`),
            {what: 'the lens settles on Clocks'});
        let st = await S.shell(`return {f: global.display.focus_window?.get_title(), a: ext.takeover.bar.apps.apps.find(a => a.app === 'org.gnome.clocks.desktop')}`);
        assert(st.f === 'Clocks' && st.a.on, `after a click: ${JSON.stringify(st)}`);
        await S.shell(`globalThis.__um = []; const W = imports.gi.Meta.Window.prototype;
            for (const f of ['minimize', 'unminimize']) if (!W['__o' + f]) { W['__o' + f] = W[f];
                W[f] = function () { __um.push(f + ' ' + this.get_title() + ' ' + new Error().stack.split('\\\\n').slice(1, 6).join(' | ')); return W['__o' + f].call(this); }; }
            return 1`);
        const before = await S.shell(`const b = ext.takeover.bar.apps.get_children().find(b => b._app.get_id() === 'org.gnome.clocks.desktop');
            const [x, y] = b.get_transformed_position(), [w, h] = b.get_transformed_size();
            return {x: x + w / 2, y: y + h / 2, state: b._state, inWorld: world.isOpen, worldState: world.state}`);
        await S.input.click(pos.x, pos.y);
        await S.sleep(600);
        st = await S.shell(`return {min: global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === 'Clocks').minimized,
            a: ext.takeover.bar.apps.apps.find(a => a.app === 'org.gnome.clocks.desktop'), um: __um}`);
        assert(st.min && st.a.min && !st.a.on, `after a second click: ${JSON.stringify(st)} before ${JSON.stringify(before)} clicked at ${JSON.stringify(pos)}`);
        await S.input.click(pos.x, pos.y);
        await S.waitFor(() => S.shell(`return world.state === 'closed' && global.display.focus_window?.get_title() === 'Clocks'`),
            {what: 'the third click enters the Clocks place'});
    });

    await check('pinned favourites lead the bar (as in the dock); a pinned app with no window starts with a click', async () => {
        // the headless session's own favourites (its own settings, never the owner's)
        const FONTS = 'org.gnome.font-viewer.desktop', CLOCKS = 'org.gnome.clocks.desktop';
        const before = await S.shell(`return global.settings.get_strv('favorite-apps')`);
        try {
            await S.shell(`global.settings.set_strv('favorite-apps', ['${FONTS}', '${CLOCKS}']); return 1`);
            await S.sleep(400);
            let apps = await S.shell(`return ext.takeover.bar.apps.apps`);
            assert(apps[0]?.app === FONTS && apps[0].pinned && !apps[0].open, `first: ${JSON.stringify(apps[0])}`);
            const clocksHere = await S.shell(`const ws = global.workspace_manager.get_active_workspace();
                return (imports.gi.Shell.AppSystem.get_default().lookup_app('${CLOCKS}')?.get_windows() ?? []).some(w => w.get_workspace() === ws)`);
            assert(apps[1]?.app === CLOCKS && apps[1].pinned && apps[1].open === clocksHere, `second: ${JSON.stringify(apps[1])}`);
            assert(apps.slice(2).every(a => !a.pinned && a.open), 'the open apps do not follow the pinned ones');
            const pos = await S.shell(`const b = ext.takeover.bar.apps.get_child_at_index(0);
                const [x, y] = b.get_transformed_position(), [w, h] = b.get_transformed_size(); return {x: x + w / 2, y: y + h / 2}`);
            await S.input.click(pos.x, pos.y);
            await S.waitFor(() => S.shell(`return ext.takeover.bar.apps.apps[0]?.open === true`),
                {timeout: 15000, what: 'Fonts open after a click on its pinned button'});
            apps = await S.shell(`return ext.takeover.bar.apps.apps`);
            assert(apps[0].app === FONTS && apps[0].pinned, 'the pinned button moved when its app opened');
            assert(apps.filter(a => a.app === FONTS).length === 1, 'two buttons for one app');
        } finally {
            await S.shell(`for (const a of imports.gi.Shell.AppSystem.get_default().lookup_app('${FONTS}')?.get_windows() ?? []) a.delete(global.get_current_time());
                global.settings.set_strv('favorite-apps', ${JSON.stringify(before)}); return 1`);
            await S.sleep(500);
        }
    });

    await check('an app\'s windows as pictures on hover (two or more), a click on one brings it forward; its menu (right click): Pin, Unpin, Close its windows', async () => {
        const TE = 'org.gnome.TextEditor.desktop';
        const before = await S.shell(`return global.settings.get_strv('favorite-apps')`);
        const B = `ext.takeover.bar.apps`;
        const centre = a => S.shell(`const a = ${a}; const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {x: x + w / 2, y: y + h / 2}`);
        const button = `${B}.get_children().find(b => b._app.get_id() === '${TE}')`;
        const here = `(() => { const ws = global.workspace_manager.get_active_workspace();
            return (imports.gi.Shell.AppSystem.get_default().lookup_app('${TE}')?.get_windows() ?? []).filter(w => w.get_workspace() === ws); })()`;
        try {
            await S.shell(`global.settings.set_strv('favorite-apps', ${JSON.stringify(before.filter(x => x !== TE))}); return 1`);
            S.launch('gnome-text-editor', '--new-window');
            await S.waitFor(() => S.shell(`return ${here}.length >= 1`), {timeout: 20000, what: 'a Text Editor window'});
            S.launch('gnome-text-editor', '--new-window');
            await S.waitFor(() => S.shell(`return ${here}.length >= 2 && !!${button}`), {timeout: 20000, what: 'two Text Editor windows and their button'});
            // two windows: the pictures, beside the icon, one per window, live (the pointer comes from elsewhere: the check
            // before may have left it where this icon now is)
            const mon = await S.shell(`const m = Main.layoutManager.primaryMonitor; return {x: m.x + m.width / 2, y: m.y + m.height / 2}`);
            await S.input.move(mon.x, mon.y);
            await S.sleep(300);
            // as many as are open here (Text Editor may bring back drafts of an earlier run as windows of their own)
            const n = await S.shell(`return ${here}.length`);
            let c = await centre(button);
            await S.input.move(c.x, c.y);
            try {await S.waitFor(() => S.shell(`return ${B}.previews.shown?.windows.length === ${n}`), {timeout: 4000, what: 'the pictures'});}
            catch (e) {
                S.screenshot('bar-previews-fail');
                throw new Error(e.message + ' ' + JSON.stringify(await S.shell(`const b = ${button}; const [px, py] = global.get_pointer();
                    const a = global.stage.get_actor_at_pos(imports.gi.Clutter.PickMode.REACTIVE, px, py);
                    return {c: ${JSON.stringify(c)}, ptr: [px, py], at: (a?.constructor?.name ?? '') + ' ' + (a?.style_class ?? ''), hover: b.hover,
                        mine: ${B}._mine(b._app).length, here: ${here}.length, shown: ${B}.previews.shown, menu: !!${B}.menu, world: world.state}`)));
            }
            const r = await S.shell(`const P = ${B}.previews.actor, b = ${button};
                const rect = a => { const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {x, y, w, h}; };
                const clones = P.get_children().map(c => { let n = 0; const walk = x => { if (x instanceof imports.gi.Clutter.Clone) n++; for (const k of x.get_children()) walk(k); }; walk(c); return n; });
                const m = Main.layoutManager.findMonitorForActor(b);
                return {p: rect(P), b: rect(b), vertical: ${B}.orientation === imports.gi.Clutter.Orientation.VERTICAL, clones,
                    m: {x: m.x, y: m.y, w: m.width, h: m.height}, titles: P.get_children().map(c => c._title.text), min: P.get_children().map(c => c._window.minimized)}`);
            const beside = r.vertical ? (r.p.x >= r.b.x + r.b.w || r.p.x + r.p.w <= r.b.x) : (r.p.y + r.p.h <= r.b.y || r.p.y >= r.b.y + r.b.h);
            const onMonitor = r.p.x >= r.m.x && r.p.y >= r.m.y && r.p.x + r.p.w <= r.m.x + r.m.w && r.p.y + r.p.h <= r.m.y + r.m.h;
            assert(beside && onMonitor && r.clones.every((k, i) => k === (r.min[i] ? 0 : 1)) && r.titles.length === n, JSON.stringify(r));
            S.screenshot('bar-previews');
            // a click on the picture of the window that is not in front: that window comes forward, the pictures go
            const t = await S.shell(`const f = global.display.focus_window; const c = ${B}.previews.actor.get_children().find(c => c._window !== f);
                const [x, y] = c.get_transformed_position(), [w, h] = c.get_transformed_size(); return {x: x + w / 2, y: y + h / 2 + 10, seq: c._window.get_stable_sequence()}`);
            await S.input.click(t.x, t.y);
            await S.waitFor(() => S.shell(`return global.display.focus_window?.get_stable_sequence() === ${t.seq} && !${B}.previews.shown`),
                {timeout: 5000, what: 'the chosen window in front'});
            // the pointer leaves: they go
            c = await centre(button);
            await S.input.move(c.x, c.y);
            await S.waitFor(() => S.shell(`return !!${B}.previews.shown`), {timeout: 4000, what: 'the pictures again'});
            await S.input.move(r.m.x + r.m.w / 2, r.m.y + r.m.h / 2);
            await S.waitFor(() => S.shell(`return !${B}.previews.shown`), {timeout: 4000, what: 'the pictures gone'});
            // the menu: its name, Pin, and Close its windows
            const items = () => S.shell(`const m = ${B}.menu?.menu; return m?.isOpen ? m._getMenuItems().filter(i => i.label?.text).map(i => i.label.text) : null`);
            const pick = async label => {
                const p = await S.shell(`const i = ${B}.menu.menu._getMenuItems().find(i => i.label?.text === ${JSON.stringify(label)});
                    const [x, y] = i.get_transformed_position(), [w, h] = i.get_transformed_size(); return {x: x + w / 2, y: y + h / 2}`);
                await S.input.click(p.x, p.y);
                await S.waitFor(() => S.shell(`return !${B}.menu`), {timeout: 3000, what: 'the menu closed'});
            };
            const menu = async () => {
                const p = await centre(button);
                await S.input.click(p.x, p.y, 3);
                await S.waitFor(async () => !!(await items()), {timeout: 3000, what: 'the app\'s menu'});
                return items();
            };
            let m = await menu();
            assert(JSON.stringify(m) === JSON.stringify(['Text Editor', 'Pin', `Close ${n} windows`]) && !(await S.shell(`return !!${B}.previews.shown`)), JSON.stringify(m));
            S.screenshot('bar-app-menu');
            await pick('Pin');
            assert(await S.shell(`return global.settings.get_strv('favorite-apps').includes('${TE}')`), 'not pinned');
            m = await menu();
            assert(m.includes('Unpin'), JSON.stringify(m));
            await pick('Unpin');
            assert(!(await S.shell(`return global.settings.get_strv('favorite-apps').includes('${TE}')`)), 'still pinned');
            await menu();
            await pick(`Close ${n} windows`);
            await S.waitFor(() => S.shell(`return ${here}.length === 0 && !${button}`), {timeout: 10000, what: 'both windows closed and the button gone'});
        } finally {
            await S.shell(`for (const w of imports.gi.Shell.AppSystem.get_default().lookup_app('${TE}')?.get_windows() ?? []) w.delete(global.get_current_time());
                ${B}._closeMenu(); ${B}.previews.hide(); global.settings.set_strv('favorite-apps', ${JSON.stringify(before)}); return 1`);
            await S.sleep(500);
            // as the next checks expect it: the world's last place home, another app in front, the world closed
            await S.shell(`await world.open(); await world.flyHome(0); await new Promise(r => setTimeout(r, 300)); return 1`).catch(() => {});
            await S.shell(`const T = imports.gi.Shell.WindowTracker.get_default();
                const w = global.display.get_tab_list(imports.gi.Meta.TabList.NORMAL, global.workspace_manager.get_active_workspace())
                    .find(x => T.get_window_app(x)?.get_id() !== '${TE}');
                if (w) Main.activateWindow(w); return 1`);
            await S.waitFor(() => S.shell(`return world.state === 'closed'`), {timeout: 10000, what: 'an app in front again'}).catch(() => {});
        }
    });

    await check('the mark opens the world; the search field opens the composer', async () => {
        const centre = a => S.shell(`const a = ${a}; const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {x: x + w / 2, y: y + h / 2}`);
        const m = await centre('ext.takeover.bar.mark');
        await S.input.click(m.x, m.y);
        await S.waitFor(() => S.shell(`return world.state === 'open'`), {what: 'the world from the mark'});
        // (the pill is centred: what is in it, like the focused app, can move the mark a little; and the second click
        // comes well after the double-click time, which would mean Applications, also when a busy computer delivers
        // the first one late)
        await S.sleep(await S.shell(`return imports.gi.Clutter.Settings.get_default().double_click_time`) + 600);
        const m2 = await centre('ext.takeover.bar.mark');
        await S.input.click(m2.x, m2.y);
        try {await S.waitFor(() => S.shell(`return world.state === 'open' && world._place === 'home'`), {what: 'Super keeps Stage home open'});}
        catch (e) {throw new Error(e.message + ' ' + JSON.stringify(await S.shell(`return {state: world.state, place: world._place, m: ${JSON.stringify(m)}, m2: ${JSON.stringify(m2)},
            focus: global.display.focus_window?.get_title() ?? null, grab: !!global.stage.get_grab_actor?.()}`)));}
        await S.shell('world.closeNow();return 1');
        const c = await centre('ext.takeover.bar.composer');
        await S.input.click(c.x, c.y);
        await S.waitFor(() => S.shell(`return ext.composer.isOpen && global.stage.key_focus === ext.composer._entry.clutter_text`),
            {what: 'the composer with the keyboard in it'});
        await S.input.key(S.KEY.Escape);
        const seen = () => S.shell(`return {open: ext.composer.isOpen, modal: Main.modalCount, text: ext.composer.text,
            kind: ext.composer._kind, focus: String(global.stage.key_focus), grab: String(global.stage.get_grab_actor?.() ?? null)}`);
        // the composer's own hold on the keyboard goes; the world may have come back behind it by itself (home is
        // the world when nothing has focus), and then the only hold left is the world's
        try {await S.waitFor(() => S.shell(`return !ext.composer.isOpen && !ext.composer._grab && Main.modalCount === (world.isOpen ? 1 : 0)`),
            {what: 'Esc closes the composer'});}
        catch (e) {throw new Error(`${e.message}: ${JSON.stringify(await seen())}`);}
    });

    await check('the clock follows GNOME\'s 12/24-hour switch', async () => {
        const r = await S.shell(`const s = new (imports.gi.Gio.Settings)({schema_id: 'org.gnome.desktop.interface'});
            s.set_string('clock-format', '12h'); await new Promise(r => setTimeout(r, 200));
            const t12 = ext.takeover.bar.clock.text;
            s.set_string('clock-format', '24h'); await new Promise(r => setTimeout(r, 200));
            return [t12, ext.takeover.bar.clock.text]`);
        // the time over the day (887da7d): the first line carries AM/PM or not
        assert(/ (AM|PM)$/.test(r[0].split('\n')[0]) && !/ (AM|PM)$/.test(r[1].split('\n')[0]), JSON.stringify(r));
    });

    await check('the classic bar can sit at the top instead, live, and Mantiq\'s ask bar comes back', async () => {
        const r = await S.shell(`ext._settings.set_string('bar-style', 'classic'); await new Promise(r => setTimeout(r, 400));
            const classic = [Main.panel.visible, Main.layoutManager.panelBox.height, Main.panel._leftBox.get_parent() === Main.panel];
            ext._settings.set_string('bar-position', 'top'); await new Promise(r => setTimeout(r, 400));
            const top = [Main.layoutManager.panelBox.y, Main.panel.has_style_class_name('stage-bar')];
            const wa = global.workspace_manager.get_active_workspace().get_work_area_for_monitor(0);
            ext._settings.set_string('bar-position', 'bottom'); await new Promise(r => setTimeout(r, 400));
            const bottom = Main.layoutManager.panelBox.y;
            ext._settings.set_string('bar-style', 'e'); await new Promise(r => setTimeout(r, 400));
            return {classic, top, waTop: wa.y, bottom, e: [Main.panel.visible, Main.layoutManager.panelBox.height, !!ext.takeover.bar.pill]}`);
        assert(r.classic[0] && r.classic[1] >= 50 && r.classic[1] <= 56 && r.classic[2], `the classic bar: ${JSON.stringify(r)}`);
        assert(r.top[0] === 0 && r.top[1] && r.waTop > 40 && r.bottom > 1000, JSON.stringify(r));
        assert(!r.e[0] && r.e[1] === 58 && r.e[2], `back to the ask bar: ${JSON.stringify(r)}`);
    });

    await check('the ground can be turned off (GNOME\'s wallpaper shows), and on', async () => {
        const r = await S.shell(`ext._settings.set_boolean('stage-ground', false); await new Promise(r => setTimeout(r, 300));
            const offTop = Main.layoutManager._backgroundGroup.get_last_child()?.name ?? null;
            ext._settings.set_boolean('stage-ground', true); await new Promise(r => setTimeout(r, 300));
            return [offTop, Main.layoutManager._backgroundGroup.get_last_child()?.name]`);
        assert(r[0] !== 'stage-ground' && r[1] === 'stage-ground', JSON.stringify(r));
    });

    await check('closing the last window goes home to the world', async () => {
        // a workspace of its own, with one window on it
        const r = await S.shell(`const wm = global.workspace_manager;
            ext.composer.close(true); world.closeNow();
            ext._settings.set_boolean('home-when-empty', true);
            const ws = wm.append_new_workspace(true, global.get_current_time());
            await new Promise(r => setTimeout(r, 300));
            const w = global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === 'Calculator');
            w.change_workspace(ws); w.activate(global.get_current_time());
            // (waits for the state, not a fixed time: a busy computer runs the same animations slower)
            for (let i = 0; i < 200 && world.state !== 'closed'; i++)
                await new Promise(r => setTimeout(r, 50));
            const before = world.state;
            w.delete(global.get_current_time());
            for (let i = 0; i < 200 && !['open', 'opening'].includes(world.state); i++)
                await new Promise(r => setTimeout(r, 50));
            const out = {before, after: world.state, why: ext.takeover.lastHome};
            world.closeNow(); wm.get_workspace_by_index(0).activate(global.get_current_time());
            return out`);
        assert(r.before === 'closed' && (r.after === 'open' || r.after === 'opening'), JSON.stringify(r));
    });

    // Off, a fingerprint, on, `during` (with Stage OS on), off again, `after`, a fingerprint: the two must be the
    // same. The extension is always left on afterwards, even when the check fails.
    // uiAsSet: the top layer's order is not judged (only its actors). Used where the theme change that every
    // extension's off makes reorders GNOME's own layer by itself (shown with an open menu beside the owner's
    // extensions: the menu moves above the lightboxes with no extension going off at all).
    const backExactly = async (what, {before = '', during = '', after = '', uiAsSet = false} = {}) => {
        let r;
        await S.input.move(960, 400);   // away from the bar and any dock at the bottom edge
        try {
            r = await S.shell(`${FINGERPRINT}
                ${off}; await waitOff(); await sleep(500); ${before} const fp0 = fingerprint();
                ${on}; await waitOn(); await sleep(300);
                ${during}
                const t0 = Date.now(); ${off}; const ms = Date.now() - t0;
                const ours = ${extNow}.lastOffMs;
                const timings = ${extNow}.lastTimings ?? [];
                const slow = timings.filter(([w, t]) => t >= 10).map(([w, t]) => w + ' ' + t + ' ms');
                const dock = timings.filter(([w]) => w === 'ubuntu dock').reduce((s, [, t]) => s + t, 0);
                ${after}
                await sleep(300);
                // beside extensions that rebuild on a theme change, GNOME re-measures some parts (the popups' box
                // pointers) a moment after our stylesheet goes: compare again for up to 3 s
                if (${uiAsSet}) fp0.ui.sort();
                let fp1 = fingerprint();
                for (let i = 0; i < 12; i++) {
                    if (${uiAsSet}) fp1.ui.sort();
                    if (JSON.stringify(fp1) === JSON.stringify(fp0)) break;
                    await sleep(250);
                    fp1 = fingerprint();
                }
                if (${uiAsSet}) fp1.ui.sort();
                return {diff: diff(fp0, fp1), ms, ours, slow, dock}`, 30000);
        } finally {
            await S.shell(`${FINGERPRINT} ${on}; await waitOn(); return 1`).catch(() => {});
        }
        assert(!r.diff.length, `${what}: GNOME is not back exactly:\n${r.diff.join('\n')}`);
        // "At once": our part (taking the bar, Now, the ground and the world back) stays under 150 ms. It includes
        // other extensions' immediate reactions to what comes back (panel stylers when the bar's class goes); our
        // own code is a few ms. Ubuntu Dock showing itself again is the dock's own work (50 to 70 ms, 270 ms on a
        // busy laptop): reported, not judged, like GNOME unloading the stylesheet and blur-my-shell rebuilding on
        // that theme change (up to 1.3 s here).
        assert(r.ours - r.dock < 150, `${what}: our part of off took ${r.ours} ms, ${r.dock} ms of it Ubuntu Dock ` +
            `(slow steps: ${r.slow.join(', ')})`);
        console.log(`     (${what}: ours ${r.ours.toFixed(1)} ms, the whole switch ${r.ms} ms` +
            `${r.slow.length ? `; slow steps: ${r.slow.join(', ')}` : ''})`);
        return r;
    };

    await check('off: GNOME is back exactly as it was, at once', async () => {
        await backExactly('off');
    });

    await check('off while the world is open: back exactly, nothing left holding the keyboard', async () => {
        await backExactly('off with the world open', {during: `${extNow}.world.open(); await sleep(250);`});
    });

    await check('off while a bar menu is open: back exactly', async () => {
        await backExactly('off with quick settings open', {
            // GNOME raises a menu in its layer the first time it opens (with or without Stage OS): once before
            before: `const qs = Main.panel.statusArea.quickSettings.menu; qs.open(false); await sleep(200);
                qs.close(false); await sleep(200);`,
            // with Stage OS on, GNOME's quick settings open as Now
            during: `Main.panel.statusArea.quickSettings.menu.open(false); await sleep(300);
                if (!${extNow}.takeover.now.button.menu.isOpen) throw new Error('quick settings did not open Now');`,
            after: `Main.panel.statusArea.quickSettings.menu.close(false);`,
            uiAsSet: true,
        });
    });

    await check('off while Now is open, with a control\'s menu out: back exactly', async () => {
        await backExactly('off with Now open', {
            before: `const qs = Main.panel.statusArea.quickSettings.menu, dm = Main.panel.statusArea.dateMenu.menu;
                for (const m of [qs, dm]) { m.open(false); await sleep(200); m.close(false); await sleep(200); }`,
            during: `Main.panel.toggleQuickSettings(); await sleep(300);
                const now = ${extNow}.takeover.now;
                if (!now.button.menu.isOpen) throw new Error('Super+S did not open Now');
                now.button.panel.show('month'); await sleep(100);
                Main.panel.statusArea.quickSettings._darkMode?.quickSettingsItems[0]?.menu?.open(false);
                Main.panel.statusArea.quickSettings._powerProfiles?.quickSettingsItems[0]?.menu?.open(false);
                await sleep(300);`,
            uiAsSet: true,
        });
    });

    await check('off at the bar\'s top position: back exactly', async () => {
        try {
            await backExactly('off with the bar at the top', {
                during: `${extNow}._settings.set_string('bar-position', 'top'); await sleep(300);`,
            });
        } finally {
            // the setting itself goes back for the next checks
            await S.shell(`${extNow}._settings.set_string('bar-position', 'bottom'); return 1`);
        }
    });

    await check('twenty quick offs and ons leave GNOME exactly as it was', async () => {
        await backExactly('after 20 cycles', {during: `for (let i = 0; i < 20; i++) { ${off}; ${on}; } await waitOn(); await sleep(300);
            const e = ${extNow};
            const all = a => [a,...(a.get_children?.()??[]).flatMap(all)];
            const n = all(Main.uiGroup).filter(c => c.constructor.name === 'StageMark').length;
            const strips = all(Main.uiGroup).filter(c => c.has_style_class_name?.('stage-app-strip')).length;
            const g = Main.layoutManager._backgroundGroup.get_children().filter(c => c.name === 'stage-ground').length;
            if (!e.takeover.applied || n !== 1 || g !== 1 || strips !== 1) throw new Error('after 20 cycles: ' + JSON.stringify({a: e.takeover.applied, n, g, strips}));`});
    });

    await check('the lock screen turns Stage OS off (GNOME\'s own lock) and unlocking brings it back, not the world', async () => {
        // a login is only the shell's first takeover; make sure we are past it
        const r = await S.shell(`${FINGERPRINT} world.closeNow(); Main.screenShield.lock(false);
            await sleep(1200);
            const locked = {locked: Main.sessionMode.isLocked, ext: Main.extensionManager.lookup('${UUID}').state,
                box: Main.layoutManager.panelBox.y, bar: Main.panel.has_style_class_name('stage-bar')};
            Main.screenShield.deactivate(false);
            await waitOn(); await sleep(1000);
            const e = ${extNow};
            return {locked, unlocked: {ext: Main.extensionManager.lookup('${UUID}').state, applied: e.takeover?.applied,
                box: Main.layoutManager.panelBox.y, world: e.world?.state, home: e.takeover?.lastHome ?? null}}`);
        assert(r.locked.locked && r.locked.ext !== 1 && r.locked.box === 0 && !r.locked.bar, `locked: ${JSON.stringify(r.locked)}`);
        assert(r.unlocked.ext === 1 && r.unlocked.applied && r.unlocked.box > 1000, `unlocked: ${JSON.stringify(r.unlocked)}`);
        assert(r.unlocked.world === 'closed' && !r.unlocked.home, `unlock went to the world: ${JSON.stringify(r.unlocked)}`);
    });

    await check('a takeover that breaks halfway leaves GNOME as it was', async () => {
        const r = await S.shell(`${FINGERPRINT} ${off}; await waitOff(); const fp0 = fingerprint();
            // make the ground step throw: the takeover must undo the bar it already made
            const bg = Main.layoutManager._backgroundGroup;
            bg.add_child = () => { throw new Error('test: ground fails'); };
            ${on};
            for (let i = 0; i < 100 && Main.extensionManager.lookup('${UUID}').state !== 1; i++) await sleep(100);
            await sleep(300);
            delete bg.add_child;
            const d = diff(fp0, fingerprint());
            const applied = ${extNow}.takeover?.applied;
            ${off}; ${on}; await waitOn();
            return {d, applied, now: ${extNow}.takeover?.applied}`, 30000);
        assert(r.applied === false, `the broken takeover says applied: ${r.applied}`);
        // the world and the chip are still there (they are not the takeover); everything else is GNOME's
        const rest = r.d.filter(l => !/^(ui|patched|stylesheets|right|statusArea):/.test(l));
        assert(!rest.length, `left behind:\n${rest.join('\n')}`);
        assert(r.now, 'the takeover did not come back on the next on');
    });

    await check('no errors from the extension in the shell log', async () => {
        // a JS error with its stack (the lines after it) is ours when the stack passes through our files
        const lines = S.log().split('\n');
        const bad = [], others = [];
        lines.forEach((l, i) => {
            if (/stage-world: takeover failed, GNOME stays: test: ground fails/.test(l)) return;   // the test's own
            if (/stage-world: (takeover undo|undo) .* failed/.test(l)) bad.push(l);
            if (!/JS ERROR|Gjs-CRITICAL/.test(l)) return;
            // the error line and the stack printed right after it ("== Stack trace ==" then "#0 ...", or a JS
            // error's "fn@file:///...:12" lines), not whatever happens to be logged next
            let j = i + 1;
            if (/== Stack trace/.test(lines[j] ?? '')) j++;
            const own = [l];
            while (j < lines.length && /^(#\d|\S*@(file|resource):)/.test(lines[j].trim())) own.push(lines[j++]);
            const stack = own.join('\n');
            (/stage-world@invoxity\.com/.test(stack) && !/test: ground fails/.test(stack) ? bad : others).push(stack);
        });
        if (others.length) console.log(`     (${others.length} errors from other extensions, not ours: ${others[0].split('\n')[1] ?? others[0]})`);
        assert(!bad.length, bad.slice(0, 4).join('\n---\n'));
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    if (!keep) S.stop();
    process.exit(failed ? 1 : 0);
}

main().catch(e => { console.error(e); S.stop(); process.exit(2); });
