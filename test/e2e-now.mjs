// Now, end to end in the headless GNOME Shell, with real clicks and keys: the pill, the one panel with GNOME's own
// controls, notifications and calendar, the time strip, and GNOME's two menus whole again when Stage OS is off.
//
// Safety: the headless session shares the laptop's system bus, so its Wi-Fi, Bluetooth and power mode are the
// laptop's real ones. They are only looked at, never clicked. The controls that are clicked (Dark Style, Do Not
// Disturb) write to the headless session's own settings.
// Run: node test/e2e-now.mjs [--keep]
import {execFileSync} from 'node:child_process';

import * as S from './session.mjs';

const UUID = 'stage-world@invoxity.com';
const keep = process.argv.includes('--keep');
const {KEY} = S;
let passed = 0, failed = 0;
async function check(name, fn) {
    try {
        // every check starts from the desktop with Now closed
        await S.shell(`${NOW} now?.button.menu.close(false); E.world?.closeNow(); return 1`).catch(() => {});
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
const NOW = `
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const E = Main.extensionManager.lookup('${UUID}').stateObj;
    const now = E.takeover?.now, P = Main.panel, qs = P.statusArea.quickSettings, dm = P.statusArea.dateMenu;
    const panel = now?.button.panel;
    const find = (a, cls) => a.has_style_class_name?.(cls) ? a : a.get_children().map(c => find(c, cls)).find(Boolean) ?? null;
    const rect = a => { const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
        return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h),
            cx: Math.round(x + w / 2), cy: Math.round(y + h / 2)}; };
`;
const sh = body => S.shell(`${NOW} ${body}`);
const isOpen = () => sh(`return !!now?.button.menu.isOpen`);
const waitOpen = (want, what) => S.waitFor(async () => (await isOpen()) === want, {timeout: 3000, what});
const notify = (...a) => execFileSync('tools/nested.sh', ['run', 'notify-send', ...a], {cwd: S.ROOT});
const close = () => sh(`now?.button.menu.close(false); return 1`);

// a calendar day for the strip (GNOME's calendar server in the headless session has no calendars)
const FAKE = `
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const at = (dd, h, m = 0) => new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + dd, h, m);
    const evs = [
        {date: at(0, 9, 30), end: at(0, 10), summary: 'Brief'},
        {date: at(0, 14), end: at(0, 15), summary: 'Invoverse sync'},
        {date: at(0, 14, 30), end: at(0, 15), summary: 'PSEB tender review'},
        {date: at(0, 14, 45), end: at(0, 16), summary: 'Voxity standup'},
        {date: at(0, 21), end: at(0, 22), summary: 'Weekly review'},
        {date: at(1, 10), end: at(1, 11), summary: 'Voxity demo'},
        {date: at(2, 0), end: at(3, 0), summary: 'Travel'},
    ];
    now.getEvents = (b, e) => evs.filter(x => x.end > b && x.date < e);
`;

async function main() {
    S.start();
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && now?.statusReady?.())`),
        {timeout: 20000, what: 'Stage OS on, with GNOME\'s status icons built'});
    // the world opens at login (a moment after the shell starts): wait for it, then go to the desktop
    await S.waitFor(() => sh(`return E.takeover.lastHome === 'login' && E.world.state === 'open'`),
        {timeout: 15000, what: 'the world at login'}).catch(() => console.log('     (the world did not open at login)'));
    await sh(`E.world?.closeNow(); return 1`);
    await S.sleep(400);
    // beside the owner's extensions the theme is rebuilt in their first seconds, closing any menu opened meanwhile: wait
    // until a menu opened stays open
    await S.waitFor(() => sh(`const m = now.button.menu; m.open(); await sleep(1500); const ok = m.isOpen; m.close(); await sleep(300);
        return ok`), {timeout: 30000, what: 'menus staying open'});

    await check('Now\'s button sits at the bar\'s right end after the time: the bell, then the time; one icon on it', async () => {
        const r = await sh(`const b = now.button;
            const k0 = P._rightBox.get_children();
            return {last: k0[k0.length - 1] === b.container && k0[k0.length - 2] === now.calendar.container && now.calendar.contains(E.takeover.bar.clock),
                clock: !b.contains(E.takeover.bar.clock),
                gnome: [qs.container.visible, dm.container.visible],
                usual: ['_network', '_volumeOutput', '_system', '_bluetooth', '_powerProfiles', '_brightness']
                    .filter(k => qs[k] && b.lights.contains(qs[k])),
                unsafe: b.lights.contains(qs._unsafeMode), oneIcon: !b.lights.visible && !b.unseen.visible && b.icon.visible,
                bell: (k => k.indexOf(now.bell.container) === k.indexOf(now.calendar.container) - 1 - (k[k.indexOf(now.calendar.container) - 1]?.get_first_child?.()?.has_style_class_name?.('stage-sys-button') ? 1 : 0))(P._rightBox.get_children()), pill: rect(b.pill), bar: rect(Main.layoutManager.panelBox)}`);
        assert(r.last && r.clock, `the time, then Now's button, are not at the right end: ${JSON.stringify(r)}`);
        assert(!r.gnome[0] && !r.gnome[1], `GNOME's own buttons still show: ${r.gnome}`);
        assert(!r.usual.length, `usual icons in the pill: ${r.usual}`);
        // the test driver turns on GNOME's unsafe mode: a "not usual" state, taken from GNOME's panel; the button shows
        // only its one icon (19 Dec)
        assert(r.unsafe && r.oneIcon, `unsafe mode taken, the button one icon: ${JSON.stringify({unsafe: r.unsafe, oneIcon: r.oneIcon})}`);
        assert(r.bell, 'the bell (Notifications) is not just before the clock (or the system monitor beside it)');
        assert(r.pill.x + r.pill.w <= r.bar.x + r.bar.w && r.pill.y >= r.bar.y, `pill ${JSON.stringify(r.pill)}`);
    });

    await check('a click on the pill opens Now with GNOME\'s own pieces in it; Esc closes it', async () => {
        const pill = await sh(`return rect(now.button.pill)`);
        await S.input.click(pill.cx, pill.cy);
        await waitOpen(true, 'Now open after a click on the pill');
        await S.sleep(400);
        const r = await sh(`return {
            grid: panel.controls.contains(qs.menu._grid), overlay: panel.controls.contains(qs.menu._overlay),
            list: !panel.contains(dm._messageList), cal: !panel.contains(dm._calendar),
            events: !panel.contains(dm._eventsItem),
            wifi: qs._network ? panel.controls.contains(qs._network.quickSettingsItems[0] ?? qs._network) : 'no network',
            power: panel.controls.contains(qs._system._systemItem),
            date: panel.date.text, box: rect(now.button.menu.box), bar: rect(Main.layoutManager.panelBox),
            mon: Main.layoutManager.primaryMonitor.width, banner: Main.messageTray._bannerBlocked}`);
        S.screenshot('now-open');
        assert(r.grid && r.overlay, 'GNOME\'s quick settings grid is not in Now');
        assert(r.list, 'GNOME\'s notification list is in Now (notifications have their own panel since 11 Dec)');
        assert(r.cal && r.events, 'GNOME\'s calendar is in Now (design C has none)');
        assert(r.power, 'GNOME\'s battery, settings, lock and power off row is not in Now');
        assert(/^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day \d{1,2} [A-Z][a-z]+ · \d{1,2}:\d{2}/.test(r.date), `date "${r.date}"`);
        assert(r.box.y + r.box.h <= r.bar.y + 2 && r.box.x >= 0 && r.box.x + r.box.w <= r.mon,
            `Now is not above the bar on screen: ${JSON.stringify(r.box)}`);
        assert(r.banner === true, 'banners are not held back while Now is open');
        await S.input.key(KEY.Escape);
        await waitOpen(false, 'Now closed after Esc');
        // GNOME's own stay held while Stage OS is on (its own banner shows instead, now/banner.js); Stage OS's come again
        assert(await sh(`return !E.takeover.now._bannersBlocked && !E.takeover.now.banner._blocked() && Main.messageTray._bannerBlocked`) === true, 'banners still held back after Now closed');
        assert(await sh(`return Main.modalCount`) === 0, 'something still holds the keyboard');
    });

    await check('Alt+V opens and closes Now; Super+S opens it; Super+V opens Notifications', async () => {
        await S.input.combo(KEY.Alt, KEY.v);
        await waitOpen(true, 'Now open after Alt+V');
        await S.input.combo(KEY.Alt, KEY.v);
        await waitOpen(false, 'Now closed after Alt+V again');
        await S.input.combo(KEY.Super, KEY.v);
        await S.waitFor(() => sh('return now.bell.menu.isOpen && !now.button.menu.isOpen'), {timeout: 3000, what: 'Notifications open after Super+V'});
        await S.input.key(KEY.Escape);
        await S.waitFor(() => sh('return !now.bell.menu.isOpen'), {timeout: 3000, what: 'Notifications closed'});
        await S.input.combo(KEY.Super, KEY.s);
        await waitOpen(true, 'Now open after Super+S');
        await S.input.key(KEY.Escape);
        await waitOpen(false, 'Now closed');
        // something else asking for GNOME's own menus gets Now
        await sh(`qs.menu.open(false); return 1`);
        await waitOpen(true, 'Now open when GNOME\'s quick settings menu is asked to open');
        await close();
        // GNOME's date menu asked to open: the calendar from the time opens (19 Dec), not Now
        await sh(`dm.menu.open(false); return 1`);
        await S.waitFor(() => sh('return now.calendar.menu.isOpen && !now.button.menu.isOpen'), {timeout: 4000, what: 'the calendar open when GNOME\'s calendar menu is asked to open'});
        await sh('now.calendar.menu.close(false); return 1');
        await S.waitFor(() => sh('return !now.calendar.menu.isOpen'), {what: 'the calendar closed'});
        // the world stays as it was (Super alone opens it, Super+V must not)
        assert(await sh(`return E.world.state`) === 'closed', 'Super+V opened the world');
    });

    await check('the controls are GNOME\'s own and work: Dark Style and Do Not Disturb, clicked for real', async () => {
        await sh(`now.open(); return 1`);
        await waitOpen(true, 'Now open');
        await S.sleep(300);
        const flip = async (what, item, read) => {
            const before = await sh(`return ${read}`);
            const at = await sh(`const it = ${item}; return it && it.mapped ? rect(it) : null`);
            assert(at, `${what} is not shown in Now`);
            await S.input.click(at.w > 80 ? at.x + 40 : at.cx, at.cy);
            await S.waitFor(async () => (await sh(`return ${read}`)) !== before, {timeout: 3000, what: `${what} changed`});
            await S.input.click(at.w > 80 ? at.x + 40 : at.cx, at.cy);
            await S.waitFor(async () => (await sh(`return ${read}`)) === before, {timeout: 3000, what: `${what} back`});
        };
        const setting = (schema, key) => `new (imports.gi.Gio.Settings)({schema_id: '${schema}'}).get_value('${key}').print(false)`;
        await flip('Dark Style', `qs._darkMode.quickSettingsItems[0]`, setting('org.gnome.desktop.interface', 'color-scheme'));
        // Do Not Disturb is offered once, through the mode selector, including on GNOME 46.
        const chooseMode=async mode=>{
            const s=await sh('return rect(panel.modeMore)');await S.input.click(s.cx,s.cy);await S.sleep(250);
            const b=await sh(`return rect(panel.modeButtons.find(b=>b.focusMode===${JSON.stringify(mode)}))`);
            await S.input.click(b.cx,b.cy);
        };
        await chooseMode('dnd');
        await S.waitFor(()=>sh(`return !new imports.gi.Gio.Settings({schema_id:'org.gnome.desktop.notifications'}).get_boolean('show-banners')`),{what:'Do Not Disturb through mode selector'});
        await chooseMode('off');
        await S.waitFor(()=>sh(`return new imports.gi.Gio.Settings({schema_id:'org.gnome.desktop.notifications'}).get_boolean('show-banners')`),{what:'Normal mode restores banners'});
        // the laptop's real switches are only looked at
        const real = await sh(`const n = qs._network?.quickSettingsItems ?? [];
            return n.filter(i => i.mapped).map(i => i.title + (i.subtitle ? ' / ' + i.subtitle : ''))`);
        console.log(`     (the laptop's own network toggles, shown and not touched: ${real.join(', ') || 'none'})`);
        await close();
    });

    await check('a control opens in the device column and Esc returns to the controls', async () => {
        await sh(`now.open(); return 1`);
        await waitOpen(true, 'Now open');
        await S.sleep(300);
        // Power Mode's arrow only shows the modes; nothing is chosen
        const t = await sh(`const it = qs._powerProfiles?.quickSettingsItems[0];
            return it?.mapped && it._menuButton?.visible ? {item: rect(it), arrow: rect(it._menuButton)} : null`);
        if (!t) {
            console.log('     (no power modes on this computer)');
            await close();
            return;
        }
        await S.input.click(t.arrow.cx, t.arrow.cy);
        await S.waitFor(() => sh(`return qs._powerProfiles.quickSettingsItems[0].menu.isOpen`), {timeout: 3000, what: 'the menu out'});
        await S.sleep(400);
        const m = await sh(`return {menu: rect(qs._powerProfiles.quickSettingsItems[0].menu.box), panel: rect(now.button.menu.box),
            profile: qs._powerProfiles.quickSettingsItems[0].subtitle}`);
        S.screenshot('now-control-menu');
        assert(await sh(`return panel.devices.active?.item===qs._powerProfiles.quickSettingsItems[0]&&panel.details.visible&&!panel.controls.visible`), 'not in the device detail view');
        assert(m.menu.y>=m.panel.y&&m.menu.y+m.menu.h<=m.panel.y+m.panel.h,`the detail view is clipped: ${JSON.stringify(m)}`);
        assert(m.menu.x >= m.panel.x && m.menu.x + m.menu.w <= m.panel.x + m.panel.w, 'the menu is outside Now');
        await S.input.key(KEY.Escape);
        await S.waitFor(async () => !(await sh(`return qs._powerProfiles.quickSettingsItems[0].menu.isOpen`)),
            {timeout: 3000, what: 'the menu folded'});
        assert(await isOpen(), 'Esc on the menu closed Now too');
        assert(await sh(`return qs._powerProfiles.quickSettingsItems[0].subtitle`) === m.profile, 'the power mode changed');
        await S.input.key(KEY.Escape);
        await waitOpen(false, 'Now closed');
        assert(await sh(`return Main.modalCount`) === 0, 'something still holds the keyboard');
    });

    await check('notifications land in their own panel (no banner over it), show on the strip, and Clear all empties it', async () => {
        await sh(`now.bell.toggle(); return 1`);
        await S.waitFor(() => sh('return now.bell.menu.isOpen'), {timeout: 3000, what: 'Notifications open'});
        notify('-a', 'Files', 'Copy finished', 'Thesis final.pdf to SANDISK');
        notify('-a', 'Software Updater', '3 updates ready', 'Firefox, GNOME Shell, Linux kernel');
        await S.waitFor(() => sh(`return now.bell.panel.items().length >= 2`), {timeout: 5000, what: 'notifications in the panel'});
        await S.sleep(500);
        const r = await sh(`return {banner: Main.messageTray._banner ? Main.messageTray.visible : false, notes: now._notes().length,
            rows: now.bell.panel.list.get_n_children()}`);
        assert(!r.banner, 'a banner showed over the panel');
        assert(r.notes >= 2 && r.rows >= 1, `the strip counts ${r.notes} notifications, the panel ${r.rows} sections`);
        S.screenshot('notifications-panel');
        const clear = await sh(`const b = now.bell.panel.clearButton; return b.mapped ? rect(b) : null`);
        assert(clear, 'no Clear all button');
        await S.input.click(clear.cx, clear.cy);
        await S.waitFor(() => sh(`return now.bell.panel.items().length === 0 && now.bell.panel.emptyState.visible`),
            {timeout: 5000, what: 'the panel empty after Clear all'});
        await sh(`now.bell.menu.close(false); return 1`);
    });

    await check('Now\'s round buttons have Stage OS Settings beside GNOME\'s: a click closes Now and opens Stage OS Settings', async () => {
        await sh(`now.button.menu.open(); return 1`);
        await waitOpen(true, 'Now open');
        await S.sleep(400);
        const r = await sh(`const b = now.stageSettingsButton; return {there: !!b && b.mapped, inGroup: b?.get_parent()?.has_style_class_name('stage-now-actions'), at: b?.get_parent()?.get_children().indexOf(b), n: b?.get_parent()?.get_n_children(), b: b ? rect(b) : null}`);
        assert(r.there && r.inGroup && r.n >= 4, JSON.stringify(r));
        await S.input.click(r.b.cx, r.b.cy);
        await waitOpen(false, 'Now closed');
        await S.waitFor(() => sh(`return !!E.world._top?.settingsPanel?.visible`), {timeout: 5000, what: 'Stage OS Settings open'});
        await sh(`E.world._top.settingsPanel.close(); return 1`);
        await S.sleep(300);
    });

    await check('the battery shows in the pill only when low and not charging (read from GNOME, never set)', async () => {
        const r = await sh(`const pr = qs._system._systemItem.powerToggle._proxy;
            const real = {present: pr?.IsPresent, pct: pr?.Percentage, state: pr?.State, shown: now.button.battery.visible};
            now.batteryOverride = '15 %'; now.syncBattery();
            const low = [now.button.battery.visible, now.button.batteryLabel.text];
            delete now.batteryOverride; now.syncBattery();
            return {real, low, after: now.button.battery.visible}`);
        const wantShown = !!r.real.present && r.real.pct <= 20 && ![1, 4, 5].includes(r.real.state);
        assert(r.real.shown === wantShown, `battery ${JSON.stringify(r.real)}: shown ${r.real.shown}`);
        assert(r.low[0] && r.low[1] === '15 %', `a low battery does not show: ${r.low}`);
        assert(r.after === wantShown, 'the battery did not go back');
        console.log(`     (this laptop's battery: ${Math.round(r.real.pct)} %, ${wantShown ? 'shown' : 'not shown'})`);
    });

    await check('off: GNOME\'s calendar and quick settings are whole again and open as GNOME\'s own', async () => {
        await sh(`now.open(); return 1`);
        await waitOpen(true, 'Now open');
        const r = await S.shell(`${NOW}
            Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100); await sleep(300);
            const m = qs.menu;
            const out = {grid: m._grid.get_parent() === m.box, overlay: m._overlay.get_parent() === m.actor,
                constraints: m._overlay.get_constraints().length,
                list: dm._messageList.get_parent()?.name, cal: dm._calendar.get_parent() === dm._date.get_parent(),
                shown: [qs.container.visible, dm.container.visible], modal: Main.modalCount};
            P.toggleQuickSettings(); await sleep(400);
            out.qsOpen = m.isOpen && m._grid.mapped;
            m.close(false); await sleep(200);
            // beside extensions that rebuild on a theme change (blur-my-shell, user-theme), our stylesheet going
            // closes a menu that opens meanwhile: open it until it stays (up to 5 s)
            const dmOk = () => dm.menu.isOpen && dm._calendar.mapped && (dm._messageList.mapped || !dm._messageList.visible);
            for (let i = 0; i < 10 && !dmOk(); i++) {
                if (!dm.menu.isOpen) P.toggleCalendar();
                await sleep(500);
            }
            // (the list shows unless another extension hides it there: Kiwi moves notifications into quick settings)
            out.dmOpen = dmOk();
            dm.menu.close(false); await sleep(200);
            Main.extensionManager.enableExtension('${UUID}');
            return out`);
        assert(r.grid && r.overlay && r.constraints === 3, `quick settings not whole: ${JSON.stringify(r)}`);
        assert(r.list === 'calendarArea' && r.cal, `calendar not whole: ${JSON.stringify(r)}`);
        assert(r.shown[0] && r.shown[1], 'GNOME\'s own buttons are not back');
        assert(r.modal === 0, 'something still holds the keyboard');
        assert(r.qsOpen, 'GNOME\'s quick settings do not open with their grid');
        assert(r.dmOpen, 'GNOME\'s calendar does not open with its list and calendar');
        await S.waitFor(() => sh(`return !!(E?.takeover?.applied && now?.statusReady?.())`), {timeout: 10000, what: 'back on'});
    });

    await check('no errors from the extension in the shell log', async () => {
        const bad = S.log().split('\n').filter(l => /JS ERROR|Error/.test(l) && l.includes(UUID));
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
