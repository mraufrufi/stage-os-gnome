// Other extensions' icons on the bar (19 Dec 2026, the user: "how to show other extensions if there?"): one Extensions
// button before the bell, their icons in a small panel above the bar, up to 3 pinned to the bar. Sample indicators
// added to GNOME's panel in a private GNOME session, as another extension would.
import * as S from './session.mjs';

const assert = (v, m) => {if (!v) throw new Error(m);};
let passed = 0, failed = 0;
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
const PRE = `globalThis.__main ??= await import('resource:///org/gnome/shell/ui/main.js');
 globalThis.__pm ??= await import('resource:///org/gnome/shell/ui/panelMenu.js');
 globalThis.__pop ??= await import('resource:///org/gnome/shell/ui/popupMenu.js');
 const M = __main, E = ext, B = ext.takeover.bar, St = imports.gi.St, sleep = ms => new Promise(r => setTimeout(r, ms));
 const rect = a => {const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), cx: Math.round(x + w / 2), cy: Math.round(y + h / 2)};};
 const ind = role => M.panel.statusArea[role];
 const shown = a => a.visible && a.mapped;`;
const sh = body => S.shell(`${PRE} ${body}`);
const click = async expr => {const r = await sh(`return rect(${expr})`); await S.input.click(r.cx, r.cy);};
// a sample extension's indicator: an icon and a menu with one item
const add = role => sh(`const b = new __pm.Button(0.5, ${JSON.stringify(role)}, false);
    b.add_child(new St.Icon({icon_name: 'weather-few-clouds-symbolic', style_class: 'system-status-icon'}));
    b.menu.addMenuItem(new __pop.PopupMenuItem('Sample item'));
    M.panel.addToStatusArea(${JSON.stringify(role)}, b); return 1`);
const W1 = 'test-weather@example.org', W2 = 'clipboardHistory';

try {
    S.start(process.env.SIZE || '1366x768');
    await S.waitFor(() => S.shell('return !!ext.takeover?.bar?.parts'), {timeout: 30000, what: 'on'});
    await S.sleep(800);

    await check('no other extensions: no Extensions button', async () => {
        assert(await sh('return !B.extensions.visible'), 'shown with nothing waiting');
    });

    await check('two other extensions: their icons hidden in the bar, one button before the bell, no counter on it', async () => {
        await add(W1); await add(W2); await S.sleep(800);
        const r = await sh(`const k = M.panel._rightBox.get_children();
            return {btn: shown(B.extensions), n: B.extensions.get_child().get_children()[1].text, nShown: B.extensions.get_child().get_children()[1].visible,
                hidden: [ind('${W1}').container.visible, ind('${W2}').container.visible],
                beforeBell: k.indexOf(B.extensions) < k.indexOf(E.takeover.now.bell.container), inStatus: B.status.contains(B.extensions)}`);
        assert(r.btn && r.n === '2' && !r.nShown && r.beforeBell && r.inStatus, JSON.stringify(r));
        assert(!r.hidden[0] && !r.hidden[1], `the icons show in the bar: ${JSON.stringify(r)}`);
        S.screenshot('extensions-button');
    });

    await check('clicked: a panel above the bar with their own icons and names; Escape closes it, the icons go back', async () => {
        await click('B.extensions');
        await S.waitFor(() => sh('return shown(B.extensionsPanel)'), {what: 'the panel'});
        const r = await sh(`const names = []; const walk = a => {if (a.has_style_class_name?.('stage-ext-name')) names.push(a.text); a.get_children().forEach(walk);}; walk(B.extensionsPanel);
            return {names, in: [B.extensionsPanel.contains(ind('${W1}').container), B.extensionsPanel.contains(ind('${W2}').container)],
                icons: [shown(ind('${W1}').container), shown(ind('${W2}').container)], pop: rect(B.extensionsPanel), bar: rect(B.one), btn: rect(B.extensions),
                m: M.layoutManager.primaryMonitor}`);
        assert(r.in.every(Boolean) && r.icons.every(Boolean), JSON.stringify(r));
        assert(r.names.includes('Test weather') && r.names.includes('Clipboard history'), JSON.stringify(r.names));
        assert(r.pop.y + r.pop.h <= r.bar.y && r.pop.x >= 0 && r.pop.x + r.pop.w <= r.m.width, `above the bar, on screen: ${JSON.stringify(r)}`);
        S.screenshot('extensions-panel');
        await S.input.key(S.KEY.Escape);
        await S.waitFor(() => sh('return !B.extensionsPanel.mapped'), {what: 'closed'});
        const back = await sh(`return {parent: [ind('${W1}').container.get_parent(), ind('${W2}').container.get_parent()].every(p => p === M.panel._rightBox || p === M.panel._leftBox || p === M.panel._centerBox),
            hidden: !ind('${W1}').container.visible && !ind('${W2}').container.visible, btn: shown(B.extensions)}`);
        assert(back.parent && back.hidden && back.btn, JSON.stringify(back));
    });

    await check('an icon in the panel opens its own menu; when that menu closes, the panel goes too', async () => {
        await click('B.extensions');
        await S.waitFor(() => sh('return shown(B.extensionsPanel)'), {what: 'the panel'});
        await click(`ind('${W1}')`);
        await S.waitFor(() => sh(`return ind('${W1}').menu.isOpen`), {what: 'its menu'});
        assert(await sh('return shown(B.extensionsPanel)'), 'the panel closed while its menu opened');
        await S.input.key(S.KEY.Escape);
        await S.waitFor(() => sh(`return !ind('${W1}').menu.isOpen && !B.extensionsPanel.mapped`), {what: 'menu and panel closed'});
    });

    await check('a click elsewhere closes the panel', async () => {
        await click('B.extensions');
        await S.waitFor(() => sh('return shown(B.extensionsPanel)'), {what: 'the panel'});
        await S.input.click(400, 200);
        await S.waitFor(() => sh('return !B.extensionsPanel.mapped'), {what: 'closed by a click elsewhere'});
    });

    await check('pinned: that icon sits in the bar, the button counts the rest', async () => {
        await sh(`E._settings.set_strv('pinned-indicators', ['${W1}']); return 1`); await S.sleep(800);
        const r = await sh(`return {pin: shown(ind('${W1}').container), inBar: B.status.contains(ind('${W1}').container), other: ind('${W2}').container.visible,
            n: B.extensions.get_child().get_children()[1].text, nShown: B.extensions.get_child().get_children()[1].visible, btn: shown(B.extensions)}`);
        assert(r.pin && r.inBar && !r.other && r.n === '1' && r.btn, JSON.stringify(r));
        await sh(`E._settings.set_strv('pinned-indicators', ['${W1}', '${W2}']); return 1`); await S.sleep(800);
        const all = await sh(`return {btn: shown(B.extensions), count: B.extensions.get_child().get_children()[1].visible, w2: shown(ind('${W2}').container)}`);
        await sh(`E._settings.reset('pinned-indicators'); return 1`); await S.sleep(800);
        assert(all.btn && !all.count && all.w2, `all pinned: the button stays, with no count, to unpin them: ${JSON.stringify(all)}`);
        assert(await sh(`return !ind('${W1}').container.visible && B.extensions.visible`), 'unpinned: back behind the button');
    });

    await check('an extension that hides its own icon is not counted, and counted again when it shows it', async () => {
        const n = () => sh(`return B.extensions.get_child().get_children()[1].text`);
        assert(await n() === '2', 'two waiting to begin with');
        await sh(`ind('${W2}').hide(); return 1`); await S.sleep(500);
        const hid = await n();
        await sh(`ind('${W2}').show(); return 1`); await S.sleep(500);
        const back = await sh(`return {n: B.extensions.get_child().get_children()[1].text, nShown: B.extensions.get_child().get_children()[1].visible, inBar: ind('${W2}').container.visible}`);
        assert(hid === '1' && back.n === '2' && !back.inBar, JSON.stringify({hid, back}));
    });

    await check('the panel is a list, each with its whole name and a pin; a pin puts it in the bar and the panel stays, redrawn', async () => {
        await click('B.extensions');
        await S.waitFor(() => sh('return shown(B.extensionsPanel)'), {what: 'the panel'});
        const rows = await sh(`const out = []; const walk = a => {if (a.has_style_class_name?.('stage-ext-item')) out.push(rect(a)); a.get_children().forEach(walk);}; walk(B.extensionsPanel); return out`);
        assert(rows.length === 2 && rows[1].y >= rows[0].y + rows[0].h && rows[0].x === rows[1].x, `one under the other: ${JSON.stringify(rows)}`);
        const cut = await sh(`const out = []; const walk = a => {if (a.has_style_class_name?.('stage-ext-name') && a.clutter_text.get_layout().is_ellipsized()) out.push(a.text); a.get_children().forEach(walk);}; walk(B.extensionsPanel); return out`);
        assert(!cut.length, `names cut short: ${cut.join(', ')}`);
        await click(`(() => {let hit = null; const walk = a => {if (a.accessible_name === 'Pin Test weather to the bar') hit = a; a.get_children().forEach(walk);}; walk(B.extensionsPanel); return hit;})()`);
        await S.sleep(700);
        const r = await sh(`const names = []; const walk = a => {if (a.has_style_class_name?.('stage-ext-item')) names.push((a.has_style_class_name('pinned') ? '*' : '') + a.get_children().map(c => c.text ?? c.get_child?.()?.text ?? '').join('')); a.get_children().forEach(walk);}; walk(B.extensionsPanel);
            return {pins: E._settings.get_strv('pinned-indicators'), inBar: shown(ind('${W1}').container) && !B.extensionsPanel.contains(ind('${W1}').container), open: shown(B.extensionsPanel), names, n: B.extensions.get_child().get_children()[1].text}`);
        assert(r.pins.join() === W1 && r.inBar && r.open && r.names.join() === 'Clipboard history,*Test weather' && r.n === '1', JSON.stringify(r));
        S.screenshot('extensions-pinned');
        await click(`(() => {let hit = null; const walk = a => {if (a.accessible_name === 'Unpin Test weather from the bar') hit = a; a.get_children().forEach(walk);}; walk(B.extensionsPanel); return hit;})()`);
        await S.sleep(700);
        const back = await sh(`return {pins: E._settings.get_strv('pinned-indicators'), inPanel: B.extensionsPanel.contains(ind('${W1}').container)}`);
        assert(!back.pins.length && back.inPanel, JSON.stringify(back));
        await S.input.key(S.KEY.Escape);
        await S.waitFor(() => sh('return !B.extensionsPanel.mapped'), {what: 'closed'});
    });

    await check('three pins from icons gone since (an old session\'s app indicators) still let a new one be pinned', async () => {
        await sh(`E._settings.set_strv('pinned-indicators', ['appindicator-:1.43@/org/ayatana/NotificationItem/a', 'appindicator-:1.43@/org/ayatana/NotificationItem/b', 'appindicator-:1.43@/org/ayatana/NotificationItem/c']); return 1`);
        await S.sleep(500);
        await click('B.extensions');
        await S.waitFor(() => sh('return shown(B.extensionsPanel)'), {what: 'the panel'});
        await click(`(() => {let hit = null; const walk = a => {if (a.accessible_name === 'Pin Test weather to the bar') hit = a; a.get_children().forEach(walk);}; walk(B.extensionsPanel); return hit;})()`);
        await S.sleep(700);
        const r = await sh(`return {pins: E._settings.get_strv('pinned-indicators'), inBar: shown(ind('${W1}').container) && !B.extensionsPanel.contains(ind('${W1}').container)}`);
        await S.input.key(S.KEY.Escape);
        await sh(`E._settings.reset('pinned-indicators'); return 1`); await S.sleep(500);
        assert(r.pins.includes(W1) && r.inBar, JSON.stringify(r));
    });

    await check('Settings › Bar and apps has no pin row: pinning is in the panel', async () => {
        await sh(`world._top.settingsPanel.show('bar'); return 1`); await S.sleep(500);
        const n = await sh(`let n = 0; const walk = a => {if (a.has_style_class_name?.('stage-settings-pins') || a.text === 'Other extensions') n++; a.get_children?.().forEach(walk);}; walk(world._top.settingsPanel._body); return n`);
        assert(n === 0, `${n} pin rows`);
        await sh(`world._top.settingsPanel.hide?.(); return 1`); await S.sleep(300);
    });

    await check('Settings: a choice shows as picked at once (the system monitor: Off, On the bar, A card)', async () => {
        await sh(`world._top.settingsPanel.show('bar'); return 1`); await S.sleep(400);
        const picked = () => sh(`const out = []; const walk = a => {if (['Off', 'On the bar', 'A card'].includes(a.label) && a.has_style_pseudo_class('checked')) out.push(a.label); a.get_children?.().forEach(walk);}; walk(world._top.settingsPanel._body); return out.join()`);
        const before = await picked();
        await sh(`let hit = null; const walk = a => {if (a.label === 'A card') hit = a; a.get_children?.().forEach(walk);}; walk(world._top.settingsPanel._body); hit.emit('clicked', 1); return 1`);
        await S.sleep(400);
        const after = await picked();
        await sh(`E._settings.reset('system-monitor'); world._top.settingsPanel.hide?.(); return 1`); await S.sleep(300);
        assert(after === 'A card', `before ${before}, after ${after}`);
    });

    await check('off with the panel open: every icon back in GNOME\'s panel, as it was', async () => {
        await click('B.extensions');
        await S.waitFor(() => sh('return shown(B.extensionsPanel)'), {what: 'the panel'});
        await sh(`M.extensionManager.disableExtension('stage-world@invoxity.com'); return 1`);
        await S.waitFor(() => S.shell(`return Main.extensionManager.lookup('stage-world@invoxity.com').state === 2`), {what: 'off'});
        const r = await S.shell(`const a = Main.panel.statusArea; return {p: ['${W1}', '${W2}'].map(k => a[k].container.get_parent() === Main.panel._rightBox), v: ['${W1}', '${W2}'].map(k => a[k].container.visible)}`);
        assert(r.p.every(Boolean) && r.v.every(Boolean), JSON.stringify(r));
    });

    await check('no extension errors', async () => {
        const e = S.log().split('\n').filter(l => /JS ERROR|Gjs-CRITICAL/.test(l));
        assert(!e.length, e.slice(0, 6).join('\n'));
    });
} finally {
    S.stop();
    console.log(`${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
