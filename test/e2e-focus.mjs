// Focus and privacy, end to end in the headless GNOME Shell with real notifications (notify-send over the
// headless session's own bus), real clicks and keys: focus modes from the composer, from Now and from GNOME's own
// Do Not Disturb switch; what Work lets through and what it holds back; the summary when a mode ends; Prayer ending
// by itself; privacy lights and their Stop; critical notifications in Needs you; and GNOME as it was when off.
//
// Safety: only the headless session's own settings change (its own HOME and dconf). The headless session has no
// microphone or camera, so the privacy lights are fed a recorded state and Stop is recorded, not run.
// Run: node test/e2e-focus.mjs [--keep]
import {execFileSync} from 'node:child_process';

import * as S from './session.mjs';

const UUID = 'stage-world@invoxity.com';
const keep = process.argv.includes('--keep');
const {KEY} = S;
let passed = 0, failed = 0;
async function check(name, fn) {
    try {
        await sh(`E.world?.closeNow(); E.composer?.close(); Main.panel.statusArea['stage-privacy']?.menu.close();
            return 1`).catch(() => {});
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
    const W = E?.world, F = E?.focus;
    const banners = () => new imports.gi.Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
    const rect = a => { const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
        return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h),
            cx: Math.round(x + w / 2), cy: Math.round(y + h / 2)}; };
`;
const sh = body => S.shell(`${PRE} ${body}`);
const notify = (...a) => execFileSync('tools/nested.sh', ['run', 'notify-send', ...a], {cwd: S.ROOT});
const state = () => sh(`const c = E.focusChip; return {mode: F.mode, held: F.held.length, banners: banners().get_boolean('show-banners'),
    chip: c.visible ? c.text.text : null, banner: E.takeover?.now?.banner?.shown?.title ?? Main.messageTray._notification?.title ?? null}`);
const compose = async (text, kind) => {
    await sh(`E.composer.open('', 'bar'); return 1`);
    await S.sleep(200);
    await S.input.type(text);
    return S.waitFor(async () => {
        const r = await sh(`return E.composer.text === '${text}' ? E.composer.rows.map(r => ({kind: r.kind, id: r.id,
            label: r.label, group: r.group})) : []`);
        return r.length && r[0].id === kind ? r : null;
    }, {what: `"${text}" leading with ${kind}`});
};
const clearBanners = () => sh(`Main.messageTray._notification && Main.messageTray._hideNotification?.(true);
    for (const s of Main.messageTray.getSources()) s.notifications?.slice().forEach(n => n.destroy());
    await sleep(300); return 1`);

async function main() {
    S.start();
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.focus)`), {timeout: 20000, what: 'Stage OS on'});
    await sh(`F.set('off'); return 1`);
    // a window, so the world does not come back as home (with no windows it does) while the tests type
    S.launch('gnome-clocks');
    await S.waitFor(() => sh(`return global.get_window_actors().some(a => a.meta_window.get_title() === 'Clocks')`),
        {timeout: 15000, what: 'Clocks open'});

    await check('the composer turns Work on: GNOME\'s Do Not Disturb with it, the chip in the bar', async () => {
        const rows = await compose('focus work', 'focus-work');
        assert(rows[0].label === 'Focus: Work', JSON.stringify(rows[0]));
        const before = await sh(`return {open: E.composer.isOpen, sel: E.composer._sel, text: E.composer.text, world: W.state}`);
        await S.input.key(KEY.Return);
        const s = await S.waitFor(async () => {
            const x = await state();
            return x.mode === 'work' ? x : null;
        }, {what: `Work on (composer before Enter: ${JSON.stringify(before)})`});
        assert(!s.banners && s.chip === 'Work', JSON.stringify(s));
        const pill = await sh(`const c = E.focusChip, n = E.takeover.bar.now.container;
            return {chip: rect(c), now: rect(n), same: c.get_parent() === n.get_parent()}`);
        assert(pill.same && pill.chip.x < pill.now.x, JSON.stringify(pill));
    });

    await check('in Work an app not on the list is held back and counted; one on the list gets its banner', async () => {
        await clearBanners();
        notify('-a', 'Files', '--hint=string:desktop-entry:org.gnome.Nautilus', 'Copy finished', 'Thesis final.pdf');
        const s = await S.waitFor(async () => {
            const x = await state();
            return x.held === 1 ? x : null;
        }, {what: 'one held back'});
        assert(s.chip === 'Work · 1' && s.banner === null, JSON.stringify(s));
        // an app on the list (Clocks, on the headless session's own Work list). GNOME drops notify-send's notifications
        // that name an app at once, so this one comes in-shell through GNOME's own source and per-app rule, the
        // path an app's notification takes after the notification daemon
        await sh(`E._settings.set_strv('focus-work-apps', ['org.gnome.clocks']);
            const MT = await import('resource:///org/gnome/shell/ui/messageTray.js');
            const src = new MT.Source({title: 'Clocks', iconName: 'org.gnome.clocks',
                policy: new MT.NotificationApplicationPolicy('org.gnome.clocks')});
            Main.messageTray.add(src);
            src.addNotification(new MT.Notification({source: src, title: 'Meeting in 5 minutes', body: 'Room 2'}));
            return 1`);
        await S.waitFor(async () => (await state()).banner === 'Meeting in 5 minutes', {what: 'the Clocks banner'});
        assert((await state()).held === 1, 'the Clocks one was counted as held back');
        await sh(`E._settings.reset('focus-work-apps'); return 1`);
        notify('-u', 'critical', '-a', 'Power', 'Battery at 3%', 'Plug in now');
        await S.waitFor(async () => (await state()).banner === 'Battery at 3%', {what: 'the critical banner', timeout: 15000});
        assert((await state()).held === 1, 'a critical one was held back');
        S.screenshot('focus-work');
    });

    await check('a click on the chip ends Work: one notification says what came; banners as usual again', async () => {
        await clearBanners();
        const r = await sh(`return rect(E.focusChip)`);
        await S.input.click(r.cx, r.cy);
        const s = await S.waitFor(async () => {
            const x = await state();
            return x.mode === 'off' ? x : null;
        }, {what: 'Work ended'});
        assert(s.banners && s.chip === null && s.held === 0, JSON.stringify(s));
        await S.waitFor(async () => (await state()).banner === 'While you were in Work: 1', {what: 'the summary'});
        const body = await sh(`return (E.takeover?.now?.banner?.shown ?? Main.messageTray._notification)?.body ?? null`);
        assert(body === 'Files', body);
    });

    await check('GNOME\'s own Do Not Disturb switch and the mode stay in step', async () => {
        await sh(`banners().set_boolean('show-banners', false); await sleep(300); return 1`);
        let s = await state();
        assert(s.mode === 'dnd' && s.chip === 'Do Not Disturb', JSON.stringify(s));
        await sh(`banners().set_boolean('show-banners', true); await sleep(300); return 1`);
        s = await state();
        assert(s.mode === 'off' && s.chip === null, JSON.stringify(s));
    });

    await check('Now has the modes: a click on Sleep turns it on, Normal ends it', async () => {
        await sh(`E.takeover.now.button.menu.open(); await sleep(500); return 1`);
        const select=await sh('return rect(E.takeover.now.button.panel.modeMore)');await S.input.click(select.cx,select.cy);await S.sleep(250);
        const b = await sh(`const P = E.takeover.now.button.panel; return Object.fromEntries(P.modeButtons.map(b => [b.focusMode, rect(b)]))`);
        assert(Object.keys(b).join() === 'off,dnd,work,meeting,presenting,travel,sleep,prayer', Object.keys(b).join());
        await S.input.click(b.sleep.cx, b.sleep.cy);
        await S.waitFor(async () => (await state()).mode === 'sleep', {what: 'Sleep on'});
        const checked = await sh(`const P = E.takeover.now.button.panel; return [...P.modeChips.get_children().flatMap(r=>r.get_children())].filter(b => b.visible && b.has_style_pseudo_class('checked')).map(b => b.focusMode)`);
        assert(checked.join() === 'sleep', checked.join());
        S.screenshot('focus-now');
        const off=await sh('return rect(E.takeover.now.button.panel.modeButtons.find(b=>b.focusMode==="off"))');await S.input.click(off.cx,off.cy);
        await S.waitFor(async () => (await state()).mode === 'off', {what: 'off again'});
        await sh(`E.takeover.now.button.menu.close(); return 1`);
    });

    await check('a setting that rebuilds the bar keeps Now\'s focus row and the chip beside Now', async () => {
        const read = () => sh(`const right = Main.panel._rightBox, kids = right.get_children();
            const now = (E.takeover.bar.calendar ?? E.takeover.bar.now).container;   // the time (the calendar since 19 Dec)
            // between the focus chip and the time only the "needs you" chip, the bell and the system monitor (16 Dec) may sit
            const needs = Main.panel.statusArea['stage-world-mantiq']?.container;
            const between = kids.slice(kids.indexOf(E.focusChip) + 1, kids.indexOf(now));
            return {row: !!E.takeover.now.button.panel.focusRow?.get_parent(), before: kids.indexOf(E.focusChip) < kids.indexOf(now),
                between: between.filter(k => k !== needs && k !== Main.panel.statusArea['stage-notifications']?.container &&
                    k !== Main.panel.statusArea['stage-sysmon']?.container).length}`);
        for (const [key, v] of [['bar-style', 'classic'], ['bar-position', 'top'], ['bar-position', 'bottom'], ['bar-style', 'e']]) {
            await sh(`E._settings.set_string('${key}', '${v}'); await sleep(500); return 1`);
            const r = await read();
            assert(r.row && r.before && r.between === 0, `${key} ${v}: ${JSON.stringify(r)}`);
        }
        await sh(`F.set('sleep'); return 1`);
        assert((await sh(`return E.takeover.now.button.panel.focusRow.buttons.filter(b => b.checked).map(b => b.focusMode).join()`)) === 'sleep',
            'the new row does not follow the mode');
        await sh(`F.set('off'); return 1`);
    });

    await check('Prayer counts down on the chip and ends by itself', async () => {
        await sh(`F.set('prayer'); return 1`);
        let s = await state();
        assert(s.mode === 'prayer' && s.chip === 'Prayer · 20 min', JSON.stringify(s));
        // the same mode, two seconds left
        await sh(`E._settings.set_int64('focus-until', Date.now() + 2000); F._apply('prayer'); return 1`);
        assert((await state()).chip === 'Prayer · 1 min', 'the chip did not count down');
        s = await S.waitFor(async () => {
            const x = await state();
            return x.mode === 'off' ? x : null;
        }, {what: 'Prayer over', timeout: 6000});
        assert(s.banners, JSON.stringify(s));
    });

    await check('privacy lights: what is in use shows beside Now; a click lists who, with Stop', async () => {
        const none = await sh(`const p = Main.panel.statusArea['stage-privacy']; return {real: JSON.stringify(p.read()), visible: p.visible}`);
        assert(!none.visible, `lights with nothing in use: ${none.real}`);
        await sh(`const p = Main.panel.statusArea['stage-privacy'];
            globalThis.__stops = []; p.read = () => ({mic: ['Firefox'], camera: true, location: false, screen: null});
            p.stop = id => globalThis.__stops.push(id); p.sync(); return 1`);
        const r = await sh(`const p = Main.panel.statusArea['stage-privacy'];
            return {visible: p.visible, lights: p._box.get_n_children(), at: rect(p), now: rect(E.takeover.bar.now.container)}`);
        assert(r.visible && r.lights === 2 && r.at.x < r.now.x, JSON.stringify(r));
        // the centred bar re-centres once the lights take their room: click where they are after that
        await S.sleep(500);
        const at = await sh(`return rect(Main.panel.statusArea['stage-privacy'])`);
        await S.input.click(at.cx, at.cy);
        await S.waitFor(() => sh(`return Main.panel.statusArea['stage-privacy'].menu.isOpen`), {what: 'the list'});
        await S.sleep(400);
        S.screenshot('privacy');
        const stop = await sh(`const p = Main.panel.statusArea['stage-privacy'];
            const b = []; const walk = a => { if (a.privacyId) b.push(a); a.get_children().forEach(walk); }; walk(p.menu.box);
            return b.map(x => ({id: x.privacyId, r: rect(x), label: x.label}))`);
        assert(stop.length === 1 && stop[0].id === 'mic' && stop[0].label === 'Mute', JSON.stringify(stop));
        await S.input.click(stop[0].r.cx, stop[0].r.cy);
        await S.waitFor(() => sh(`return globalThis.__stops.join()`).then(x => x === 'mic'), {what: 'Mute pressed'});
        await sh(`const p = Main.panel.statusArea['stage-privacy']; p.read = () => ({}); p.sync(); return 1`);
        assert(!(await sh(`return Main.panel.statusArea['stage-privacy'].visible`)), 'still lit');
    });

    await check('a critical notification is a card in Needs you; a click opens it', async () => {
        await clearBanners();
        notify('-u', 'critical', '-a', 'Disks', 'Disk failing', 'Back up the home folder now');
        await S.sleep(800);
        await sh(`W.open(); return 1`);
        await S.waitFor(() => sh(`return W.state === 'open'`), {what: 'the world open'});
        const c = await S.waitFor(async () => {
            const x = await sh(`return [...W.cards.values()].map(c => ({id: c.cardId, title: c.title, eye: c.data.eye,
                region: W.layout?.tiles['card:' + c.cardId]?.region}))`);
            return x.find(k => k.title === 'Disk failing') ?? null;
        }, {what: 'the critical card'});
        assert(c.region === 'needs' && /^Critical · Disks/.test(c.eye), JSON.stringify(c));
        const r = await sh(`await W.flyToRegion?.('needs'); await sleep(700); return rect(W.cards.get('${c.id}'))`);
        await sh(`globalThis.__opened = []; const open = F.openCritical.bind(F);
            F.openCritical = id => { globalThis.__opened.push(id); return open(id); }; return 1`);
        await S.input.click(r.cx, r.cy);
        await S.waitFor(() => sh(`return W.state === 'closed'`), {what: 'the world closed'});
        assert((await sh(`return globalThis.__opened.join()`)) === c.id, 'the card did not open its notification');
        // opened as a click on its banner does: GNOME takes it out of the list, and the card goes
        await S.waitFor(() => sh(`return !Main.messageTray.getSources().flatMap(s => s.notifications)
            .some(n => n.title === 'Disk failing') && !F.criticalCards().length`), {what: 'the notification opened and gone'});
        await sh(`delete F.openCritical; return 1`);
    });

    await check('off with a mode on: GNOME\'s switch as it was before; on again: the mode is back', async () => {
        await sh(`F.set('work'); return 1`);
        const r = await sh(`const MT = await import('resource:///org/gnome/shell/ui/messageTray.js');
            Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100); await sleep(300);
            const off = {banners: banners().get_boolean('show-banners'), chip: !!Main.panel.statusArea['stage-privacy'],
                patched: Object.getOwnPropertyDescriptor(MT.NotificationApplicationPolicy.prototype, 'showBanners').get
                    .toString().includes('focus')};
            Main.extensionManager.enableExtension('${UUID}');
            const E2 = Main.extensionManager.lookup('${UUID}').stateObj;
            for (let i = 0; i < 50 && !E2.focus; i++) await sleep(200);
            await sleep(300);
            return {off, on: {mode: E2.focus.mode, banners: banners().get_boolean('show-banners')}}`);
        assert(r.off.banners === true && !r.off.chip && !r.off.patched, JSON.stringify(r));
        assert(r.on.mode === 'work' && r.on.banners === false, JSON.stringify(r));
        await sh(`Main.extensionManager.lookup('${UUID}').stateObj.focus.set('off'); return 1`);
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

    console.log(`\n${passed} passed, ${failed} failed`);
    if (!keep) S.stop();
    process.exit(failed ? 1 : 0);
}

main().catch(e => {
    console.error(e);
    if (!keep) S.stop();
    process.exit(2);
});
