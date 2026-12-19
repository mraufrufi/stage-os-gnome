// The Notifications panel (out of Now, from the bell on the date pill) and Now in two columns, in a private GNOME
// session with real notifications (notify-send). Never the owner's desktop.
import {execFileSync} from 'node:child_process';
import * as S from './session.mjs';

const UUID = 'stage-world@invoxity.com';
let passed = 0, failed = 0;
const assert = (v, m) => {if (!v) throw new Error(m);};
const PRE = `const sleep = ms => new Promise(r => setTimeout(r, ms));
 const E = Main.extensionManager.lookup('${UUID}').stateObj, now = E.takeover?.now, bell = now?.bell, NP = bell?.panel, P = Main.panel;
 const rect = a => {const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), cx: Math.round(x + w / 2), cy: Math.round(y + h / 2)};};
 const texts = a => a instanceof imports.gi.St.Label ? [a.text] : a.get_children().flatMap(texts);`;
const sh = body => S.shell(`${PRE} ${body}`);
const notify = (...a) => execFileSync('tools/nested.sh', ['run', 'notify-send', ...a], {cwd: S.ROOT});
async function check(name, fn) {
    try {await sh('bell?.menu.close(false); now?.button.menu.close(false); return 1'); await fn(); passed++; console.log(`ok   ${name}`);}
    catch (e) {failed++; console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').join('\n     ')}`);}
}

try {
    S.start(process.env.SIZE || '1920x1080');
    await S.waitFor(() => sh('return !!(E?.takeover?.applied && bell && now?.statusReady?.())'), {timeout: 20000, what: 'Stage OS on'});
    await sh('E.world?.closeNow(); return 1');
    await S.sleep(300);

    await check('the bell sits on the date pill beside the clock and counts new notifications', async () => {
        // one source per app, through GNOME's own message tray (notify-send from this session all count as one app)
        await sh(`const MT = await import('resource:///org/gnome/shell/ui/messageTray.js'); const src = {};
            const post = (app, icon, title, body, urgency = 1) => {
                src[app] ??= new MT.Source({title: app, iconName: icon}); Main.messageTray.add(src[app]);
                src[app].addNotification(new MT.Notification({source: src[app], title, body, urgency}));
            };
            post('Files', 'folder-symbolic', 'Copy to USB finished', '1,204 files · 3.2 GB');
            for (const t of ['3 updates available', 'Firmware ready', 'Mesa 26.1']) post('Software Updater', 'system-software-update-symbolic', t, 'Ready to install');
            post('System', 'dialog-warning-symbolic', 'Disk almost full', 'Only 4 GB left on the home drive', 3);
            post('Calendar', 'x-office-calendar-symbolic', 'Call with Ali in 30 min', '19:30 · Google Meet', 0);
            return 1`);
        await S.waitFor(() => sh('return bell.count.text === "6"'), {timeout: 8000, what: 'the bell at 6'});
        const r = await sh(`const status = E.takeover.bar.status; return {bell: rect(bell), clock: rect(now.calendar.clock), status: rect(status),
            inStatus: status.contains(bell), unread: bell.bell.has_style_class_name('unread'), notesInNow: !!now.button.panel.notes}`);
        assert(r.inStatus && r.bell.x + r.bell.w <= r.clock.x + 2 && r.unread && !r.notesInNow, JSON.stringify(r));
    });

    await check('the panel: sections, folding by app, importance from urgency, filters with counts', async () => {
        await sh('bell.toggle(); return 1');
        await S.waitFor(() => sh('return bell.menu.isOpen && NP.mapped'), {what: 'the panel open'});
        await S.sleep(400);
        const r = await sh(`const v = NP.view; return {sections: v.sections.map(s => s.id + ':' + s.rows.map(r => r.kind + '/' + r.count + '/' + r.label).join(',')),
            chips: v.chips.map(c => c.label + ' ' + c.n), unread: v.unread, newPill: NP.newPill.text, rows: NP.list.get_n_children(),
            panel: rect(NP), status: rect(E.takeover.bar.status), modal: Main.messageTray.bannerBlocked}`);
        assert(r.sections[0] === 'needs:one/1/Urgent' && /today:/.test(r.sections[1]) && r.sections[1].includes('group/3/Medium') && r.sections[1].includes('one/1/Low'), JSON.stringify(r));
        assert(r.chips[0] === 'All 6' && r.chips[1] === 'Software Updater 3' && r.unread === 6 && r.newPill === '6 new', JSON.stringify(r));
        // above the date pill, its right edge with the pill's
        assert(r.panel.y + r.panel.h <= r.status.y && Math.abs(r.panel.x + r.panel.w - (r.status.x + r.status.w)) < 40 && r.modal, JSON.stringify(r));
        S.screenshot('notifications-dark');
        await sh(`E._settings.set_string('theme', 'light'); return 1`); await S.sleep(300);
        S.screenshot('notifications-light');
        await sh(`E._settings.set_string('theme', 'dark'); return 1`);
    });

    await check('a folded group opens; a filter and a search narrow the list', async () => {
        await sh('bell.toggle(); return 1'); await S.sleep(300);
        const r = await sh(`const g = NP.list.get_children()[1]; const card = g.get_children()[1]; card.get_children().find(b => b.accessible_name.includes('open the group')).emit('clicked', 1);
            const opened = NP.view.sections[1].rows.length;
            NP.state.filter = NP.view.chips.find(c => c.label === 'Files').id; NP.render(); const files = NP.view.sections.flatMap(s => s.rows.map(r => r.title));
            NP.state.filter = 'all'; NP.toggleSearch(); NP.search.text = 'disk'; await sleep(50); const found = NP.view.sections.flatMap(s => s.rows.map(r => r.title));
            NP.toggleSearch(); return {opened, files, found}`);
        assert(r.opened === 5 && r.files.join() === 'Copy to USB finished' && r.found.join() === 'Disk almost full', JSON.stringify(r));
    });

    await check('closing marks them seen; the bell clears; Do Not Disturb is GNOME’s own setting', async () => {
        await sh('bell.toggle(); return 1'); await S.sleep(300);
        await sh('bell.menu.close(); return 1');
        await S.waitFor(() => sh('return !bell.count.visible'), {what: 'the bell cleared'});
        const r = await sh(`const s = new imports.gi.Gio.Settings({schema_id: 'org.gnome.desktop.notifications'}); const before = s.get_boolean('show-banners');
            bell.toggle(); await sleep(200); NP.dndButton.emit('clicked', 1); await sleep(100);
            const r = {before, after: s.get_boolean('show-banners'), strip: NP.dndStrip.visible};
            NP.dndButton.emit('clicked', 1); return r;`);
        assert(r.before && !r.after && r.strip, JSON.stringify(r));
    });

    await check('a row opens its notification (GNOME activates it), its × dismisses one, and Clear all empties the list', async () => {
        await sh('bell.toggle(); return 1'); await S.sleep(300);
        const r = await sh(`const n0 = NP.items().length; const row = NP.list.get_children()[0].get_children()[1].get_children()[0]; row.emit('clicked', 1); await sleep(300);
            const after = NP.items().length; bell.toggle(); await sleep(200);
            // one row's × dismisses just that notification, without opening it
            const first = NP.list.get_children()[0].get_children()[1].get_children()[0];
            const x = first.get_child().get_children().find(c => c.has_style_class_name?.('stage-notes-dismiss'));
            x.emit('clicked', 1); await sleep(300); const dismissed = NP.items().length; const stillOpen = bell.menu.isOpen; await sleep(200); NP.clearButton.emit('clicked', 1); await sleep(300);
            return {n0, after, dismissed, stillOpen, left: NP.items().length, empty: NP.emptyState.visible, open: bell.menu.isOpen}`);
        assert(r.n0 === 6 && r.after === 5 && r.dismissed === 4 && r.stillOpen && r.left === 0 && r.empty, JSON.stringify(r));
        S.screenshot('notifications-empty');
    });

    await check('Super+V opens Notifications, Alt+V and Super+S open Now; one panel at a time', async () => {
        const r = await sh(`P.toggleCalendar(); await sleep(200); const a = {bell: bell.menu.isOpen, now: now.button.menu.isOpen};
            P.toggleQuickSettings(); await sleep(200); const b = {bell: bell.menu.isOpen, now: now.button.menu.isOpen};
            now.toggle(); await sleep(150); return {a, b, closed: !now.button.menu.isOpen}`);
        assert(r.a.bell && !r.a.now && !r.b.bell && r.b.now && r.closed, JSON.stringify(r));
    });

    await check('a panel opened by a click stays while the pointer crosses the pill (no menu-bar hover switching)', async () => {
        const bellAt = await sh('return rect(bell)');
        await S.input.click(bellAt.cx, bellAt.cy);
        await S.waitFor(() => sh('return bell.menu.isOpen'), {what: 'Notifications open by a click'});
        const clock = await sh('return rect(now.calendar.clock)');
        for (let i = 0; i <= 6; i++) await S.input.move(bellAt.cx + (clock.cx - bellAt.cx) * i / 6, clock.cy);
        await S.sleep(400);
        const r = await sh('return {bell: bell.menu.isOpen, now: now.button.menu.isOpen}');
        assert(r.bell && !r.now, JSON.stringify(r));
        // a click on the time switches to the calendar (19 Dec: the time opens the calendar, Now has its own button)
        await S.input.click(clock.cx, clock.cy);
        await S.waitFor(() => sh('return now.calendar.menu.isOpen && !bell.menu.isOpen'), {what: 'the calendar open by a click on the time'});
        await sh('now.calendar.menu.close(false); return 1');
    });

    await check('Now, design C: happening now first (in use, with Stop), the mode as chips, then the device; no calendar', async () => {
        await sh(`const p = now.button.panel; globalThis.__stops = [];
            p.inUse.read = () => ({screen: 'recording', mic: ['Firefox'], camera: false, location: false});
            p.inUse.stop = id => __stops.push(id); now.open(); return 1`);
        await S.waitFor(() => sh('return now.button.menu.isOpen && now.button.panel.mapped'), {what: 'Now open'});
        await S.sleep(400);
        const r = await sh(`const p = now.button.panel; return {title: p.happeningTitle.visible, rows: p.inUse.list.map(l => l.id),
            texts: texts(p.inUse), y: [p.happeningTitle, p.inUse, p.modesSlot, p.controls].map(a => rect(a).y),
            chips: p.modeChips.get_children().flatMap(r => r.get_children()).filter(c => c.visible).map(c => c.label + (c.has_style_pseudo_class('checked') ? '*' : '')),
            cal: p.contains(P.statusArea.dateMenu._calendar), list: p.contains(P.statusArea.dateMenu._messageList),
            panel: rect(p), monitor: global.stage.height}`);
        assert(r.title && r.rows.join() === 'mic,screen' && r.texts.includes('Recording the screen') && r.texts.includes('Microphone in use'), JSON.stringify(r));
        assert(r.y[0] < r.y[1] && r.y[1] < r.y[2] && r.y[2] < r.y[3], 'not in the order happening, mode, device: ' + JSON.stringify(r.y));
        assert(r.chips.join() === 'Normal*,Do not disturb,Work,More' && !r.cal && !r.list, JSON.stringify(r));
        assert(r.panel.y >= 0 && r.panel.y + r.panel.h < r.monitor, JSON.stringify(r.panel));
        S.screenshot('now-c-dark');
        // Stop reaches what is in use; a chip sets the mode (GNOME's Do Not Disturb), More opens all eight
        const m = await sh(`const p = now.button.panel; const stop = p.inUse.get_children().find(r => texts(r).includes('Recording the screen'));
            stop.get_children().at(-1).emit('clicked', 1);
            p.modeChips.get_children().flatMap(r => r.get_children())[1].emit('clicked', 1); await sleep(300);
            const dnd = {mode: E._focus?.mode, checked: p.modeChips.get_children().flatMap(r => r.get_children())[1].has_style_pseudo_class('checked')};
            p.modeMore.emit('clicked', 1); await sleep(300); const more = p.modesOpen(); p.closeModes();
            p.modeChips.get_children().flatMap(r => r.get_children())[0].emit('clicked', 1); await sleep(200);
            return {stops: __stops, dnd, more, back: E._focus?.mode}`);
        assert(m.stops.join() === 'screen' && m.dnd.mode === 'dnd' && m.dnd.checked && m.more && m.back === 'off', JSON.stringify(m));
        await sh(`E._settings.set_string('theme', 'light'); return 1`); await S.sleep(300);
        S.screenshot('now-c-light');
        await sh(`E._settings.set_string('theme', 'dark'); const p = now.button.panel; delete p.inUse.read; delete p.inUse.stop;
            p.inUse.read = (await import('file://' + E.path + '/focus/privacy.js')).readPrivacy; p.inUse.sync(); now.button.menu.close(false); return 1`);
    });

    await check('Now: what is playing, from GNOME\u2019s own media players; play/pause and next reach the player', async () => {
        const log = S.RUN + '/mpris-calls.txt';
        (await import('node:fs')).rmSync(log, {force: true});
        S.launch('gjs', '-m', S.ROOT + '/test/apps/mpris-player.js', log);
        await sh('now.open(); return 1');
        await S.waitFor(() => sh('return now.button.panel.media.visible && now.button.panel.media.rows.length === 1'), {timeout: 10000, what: 'the player in Now'});
        const fs = await import('node:fs');
        const r = await sh(`const m = now.button.panel.media, row = m.rows[0];
            return {gnome: m.source === P.statusArea.dateMenu._messageList?._messageView?._mediaSource, title: row.title.text, artist: row.artist.text,
                icon: row.play.child.icon_name, prev: row.prev.reactive, next: row.next.reactive, side: now.button.panel.side.contains(m)}`);
        assert(r.gnome && r.title === 'Lahore traffic news' && r.artist.startsWith('City FM 89') && r.icon === 'media-playback-start-symbolic' &&
            !r.prev && r.next && r.side, JSON.stringify(r));
        const play = await sh('return rect(now.button.panel.media.rows[0].play)');
        await S.input.click(play.cx, play.cy);
        await S.waitFor(() => sh(`return now.button.panel.media.rows[0].play.child.icon_name === 'media-playback-pause-symbolic'`), {timeout: 5000, what: 'Pause shown while playing'});
        await sh('now.button.panel.media.rows[0].next.emit("clicked", 1); return 1');
        await S.waitFor(() => fs.existsSync(log) && /PlayPause[\s\S]*Next/.test(fs.readFileSync(log, 'utf8')), {timeout: 5000, what: 'PlayPause and Next at the player'});
        S.screenshot('now-playing-dark');
        await sh(`E._settings.set_string('theme', 'light'); return 1`); await S.sleep(300);
        S.screenshot('now-playing-light');
        await sh(`E._settings.set_string('theme', 'dark'); now.button.menu.close(false); return 1`);
    });

    await check('off: the bell goes, GNOME’s notification list is in its own menu; on again it comes back', async () => {
        const r = await sh(`const dm = P.statusArea.dateMenu; await Main.extensionManager.disableExtension('${UUID}'); await sleep(400);
            const off = {bell: !!P.statusArea['stage-notifications'], list: dm.menu.box.contains(dm._messageList)};
            await Main.extensionManager.enableExtension('${UUID}'); await sleep(800);
            const E2 = Main.extensionManager.lookup('${UUID}').stateObj; return {off, on: !!E2.takeover?.now?.bell}`);
        assert(!r.off.bell && r.off.list && r.on, JSON.stringify(r));
    });

    await check('no extension errors', async () => {
        const e = S.log().split('\n').filter(l => /JS ERROR|Gjs-CRITICAL/.test(l));
        assert(!e.length, e.slice(0, 6).join('\n'));
    });
} finally {
    console.log(`\n${passed} passed, ${failed} failed`);
    S.stop();
}
process.exitCode = failed ? 1 : 0;
