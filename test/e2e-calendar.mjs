// The calendar from the time on the bar and Now's own button beside it (19 Dec 2026, the user's design), with real
// clicks in a private GNOME session. The events are sample ones given to the calendar; never a real calendar.
import * as S from './session.mjs';

const UUID = 'stage-world@invoxity.com';
let passed = 0, failed = 0;
const assert = (v, m) => {if (!v) throw new Error(m);};
const PRE = `const sleep = ms => new Promise(r => setTimeout(r, ms));
 const E = Main.extensionManager.lookup('${UUID}').stateObj, now = E.takeover?.now, cal = now?.calendar, C = cal?.panel, P = Main.panel;
 const rect = a => {const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), cx: Math.round(x + w / 2), cy: Math.round(y + h / 2)};};`;
const sh = body => S.shell(`${PRE} ${body}`);
async function check(name, fn) {
    try {await fn(); passed++; console.log(`ok   ${name}`);}
    catch (e) {failed++; console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').join('\n     ')}`);}
}
// sample events around Saturday 19 December 2026, 14:48
const FAKE = `
 const D = (m, d, h = 0, min = 0) => new Date(2026, m, d, h, min);
 globalThis.__calHas = true;
 const EV = [
   {date: D(11, 19), end: D(11, 20), summary: 'Invoices due'},
   {date: D(11, 19, 9, 30), end: D(11, 19, 11), summary: 'Football practice'},
   {date: D(11, 19, 14, 30), end: D(11, 19, 15, 15), summary: 'Call with the printer'},
   {date: D(11, 19, 19), end: D(11, 19, 19), summary: 'Dinner with family'},
   {date: D(11, 20, 13), end: D(11, 20, 14), summary: 'Lunch at grandma’s'},
   {date: D(11, 22, 9), end: D(11, 22, 17), summary: 'Release day'},
   {date: D(11, 24), end: D(11, 25), summary: 'Office closed'},
 ];
 C.source = {getEvents: (b, e) => globalThis.__calHas ? EV.filter(v => v.end > b && v.date < e) : [], requestRange() {},
   hasCalendars: () => globalThis.__calHas, connect: () => () => {}};
 C.now = () => D(11, 19, 14, 48);
 C._firstDay = 1;
 C.app = () => ({get_id: () => 'test.Calendar.desktop', launch() { globalThis.__calLaunched = (globalThis.__calLaunched ?? 0) + 1; }, launch_action() {}});`;

try {
    S.start(process.env.SIZE || '1920x1080');
    await S.waitFor(() => sh('return !!(E?.takeover?.applied && cal && now?.statusReady?.())'), {timeout: 20000, what: 'Stage OS on'});
    await sh('E.world?.closeNow?.(); return 1');
    await sh(`${FAKE} return 1`);
    await S.sleep(500);

    await check('the bar\'s right end: the time, then Now\'s own button with its one icon, last', async () => {
        const r = await sh(`const k = P._rightBox.get_children(), b = now.button;
            return {last: k[k.length - 1] === b.container, before: k[k.length - 2] === cal.container,
                clockInCal: cal.contains(E.takeover.bar.clock), clockInNow: b.contains(E.takeover.bar.clock),
                icons: b.status.get_children().filter(i => i.visible).map(i => i.get_style_class_name()), nowIcon: b.status.contains(b.icon) && b.icon.visible,
                gnome: [P.statusArea.dateMenu.container.visible, P.statusArea.quickSettings.container.visible],
                inBar: E.takeover.bar.status.contains(cal), cal: rect(cal), now: rect(b), bar: rect(E.takeover.bar.status)}`);
        assert(r.last && r.before && r.clockInCal && !r.clockInNow && r.inBar, JSON.stringify(r));
        // 19 Dec, the compact bar: one icon in place of Wi-Fi, sound and battery
        assert(r.nowIcon && r.icons.length === 1, `Now's button: ${JSON.stringify(r.icons)}`);
        assert(!r.gnome[0] && !r.gnome[1], 'GNOME\'s own date and quick settings buttons show');
        assert(r.cal.x + r.cal.w <= r.now.x + 1 && r.now.x + r.now.w <= r.bar.x + r.bar.w + 1, JSON.stringify(r));
    });

    // 19 Dec: on a laptop the battery icon came after the bar was laid out; the status kept its width and the time
    // showed as "15:…". And GNOME's icon padding left wide gaps between Wi-Fi, sound and battery.
    await check('an icon appearing on Now\'s button later: the time stays whole; the icons sit close together', async () => {
        const clock = `const c = E.takeover.bar.clock; return {w: Math.round(c.width), nat: Math.round(c.get_preferred_width(-1)[1]), cut: c.clutter_text.get_layout().is_ellipsized()}`;
        await sh(`const St = imports.gi.St; globalThis.__extraIcon = new St.Icon({style_class: 'system-status-icon', icon_name: 'battery-good-symbolic'});
            now.button.status.add_child(__extraIcon); return 1`);
        await S.sleep(800);
        const r = await sh(clock);
        const gaps = await sh(`const k = now.button.status.get_children().filter(i => i.visible).map(rect);
            return k.slice(1).map((b, i) => b.x - (k[i].x + k[i].w))`);
        await sh(`__extraIcon.destroy(); delete globalThis.__extraIcon; return 1`);
        await S.sleep(800);
        const back = await sh(clock);
        assert(!r.cut && r.w >= r.nat, `the time cut with one more icon: ${JSON.stringify(r)}`);
        assert(!back.cut && back.w >= back.nat, `the time cut after: ${JSON.stringify(back)}`);
        assert(gaps.length && gaps.every(g => g <= 12), `gaps between the icons: ${JSON.stringify(gaps)}`);
    });

    await check('a click on the time opens the calendar above it: today, its events, Tomorrow', async () => {
        const c = await sh('return rect(cal)');
        await S.input.click(c.cx, c.cy);
        await S.waitFor(() => sh('return cal.menu.isOpen'), {timeout: 4000, what: 'the calendar open'});
        await S.sleep(400);
        const r = await sh(`const box = rect(cal.menu.box), bar = rect(E.takeover.bar.status);
            return {nowOpen: now.button.menu.isOpen, weekday: C.weekday.text, date: C.date.text, month: C.month.label,
                caption: C.dayCaption.text, events: C.lastEvents.map(e => e.time + ' ' + e.summary + (e.now ? ' (now)' : '')),
                tomorrow: C.tomorrow.visible && C.lastTomorrow.map(e => e.summary), days: C.weeks.flat().length,
                today: C.weeks.flat().filter(d => d.today).map(d => d.n), dots: C.weeks.flat().filter(d => d.dot && !d.other).map(d => d.n),
                open: C.openButton.visible, accounts: C.accountsButton.visible, box, bar, clock: rect(cal)}`);
        assert(!r.nowOpen && r.weekday === 'Saturday' && r.date === '19 December 2026' && r.month === 'December', JSON.stringify(r));
        assert(r.caption === 'TODAY' && r.days === 35 && r.today[0] === 19, JSON.stringify(r));
        assert(JSON.stringify(r.events) === JSON.stringify(['All day Invoices due', '09:30 – 11:00 Football practice',
            '14:30 – 15:15 Call with the printer (now)', '19:00 Dinner with family']), JSON.stringify(r.events));
        assert(JSON.stringify(r.tomorrow) === JSON.stringify(['Lunch at grandma’s']), JSON.stringify(r.tomorrow));
        assert(JSON.stringify(r.dots) === JSON.stringify([19, 20, 22, 24]), `dots ${r.dots}`);
        assert(r.open && !r.accounts, 'Open Calendar shows, Online Accounts does not');
        assert(r.box.y + r.box.h <= r.bar.y + 2, 'above the bar ' + JSON.stringify(r));
        assert(r.box.x <= r.clock.cx && r.clock.cx <= r.box.x + r.box.w, 'over the time ' + JSON.stringify(r));
        S.screenshot('calendar-dark');
    });

    await check('a day picked shows its events; the month arrows and the month name (back to today)', async () => {
        const d = await sh(`const b = C.grid.get_children().find(k => k.accessible_name?.startsWith('Tuesday 22 December')); return rect(b)`);
        await S.input.click(d.cx, d.cy);
        await S.sleep(300);
        let r = await sh(`return {caption: C.dayCaption.text, events: C.lastEvents.map(e => e.summary), tomorrow: C.tomorrow.visible,
            picked: C.weeks.flat().filter(d => d.selected).map(d => d.n)}`);
        assert(r.caption === 'TUESDAY 22 DECEMBER' && r.events[0] === 'Release day' && !r.tomorrow && r.picked[0] === 22, JSON.stringify(r));
        const e = await sh(`const b = C.grid.get_children().find(k => k.accessible_name?.startsWith('Wednesday 23 December')); return rect(b)`);
        await S.input.click(e.cx, e.cy);
        await S.sleep(300);
        r = await sh('return {caption: C.dayCaption.text, empty: C.list.get_children().map(k => k.text)}');
        assert(r.caption === 'WEDNESDAY 23 DECEMBER' && r.empty[0] === 'Nothing on the calendar', JSON.stringify(r));
        const n = await sh('return rect(C.next)');
        await S.input.click(n.cx, n.cy);
        await S.sleep(300);
        r = await sh('return {month: C.month.label, first: C.weeks[0].map(d => d.n), rows: C.weeks.length}');
        assert(r.month === 'January 2027' && r.first.join() === '28,29,30,31,1,2,3', JSON.stringify(r));
        const m = await sh('return rect(C.month)');
        await S.input.click(m.cx, m.cy);
        await S.sleep(300);
        r = await sh('return {month: C.month.label, caption: C.dayCaption.text}');
        assert(r.month === 'December' && r.caption === 'TODAY', JSON.stringify(r));
    });

    await check('an event opens the calendar app; the calendar closes', async () => {
        const ev = await sh('return rect(C.list.get_child_at_index(1))');
        await S.input.click(ev.cx, ev.cy);
        await S.waitFor(() => sh('return !cal.menu.isOpen'), {timeout: 3000, what: 'the calendar closed'});
        assert(await sh('return globalThis.__calLaunched === 1'), 'the calendar app was not opened');
    });

    await check('no calendar account: the month, a line about Online Accounts, its button', async () => {
        await sh('globalThis.__calHas = false; now.openCalendar(); return 1');
        await S.waitFor(() => sh('return cal.menu.isOpen'), {timeout: 3000, what: 'the calendar open'});
        await S.sleep(300);
        const r = await sh(`return {none: C.noCalendars.visible, accounts: C.accountsButton.visible, open: C.openButton.visible,
            caption: C.dayCaption.visible, tomorrow: C.tomorrow.visible, days: C.weeks.flat().length}`);
        assert(r.none && r.accounts && !r.open && !r.caption && !r.tomorrow && r.days === 35, JSON.stringify(r));
        S.screenshot('calendar-no-accounts');
        await S.input.key(S.KEY.Escape);
        await S.waitFor(() => sh('return !cal.menu.isOpen'), {timeout: 3000, what: 'Esc closes it'});
        await sh('globalThis.__calHas = true; return 1');
    });

    await check('Now\'s button opens Now; the time then switches to the calendar; Esc closes', async () => {
        const b = await sh('return rect(now.button)');
        await S.input.click(b.cx, b.cy);
        await S.waitFor(() => sh('return now.button.menu.isOpen'), {timeout: 4000, what: 'Now open'});
        await S.sleep(400);
        S.screenshot('calendar-now-button');
        const c = await sh('return rect(cal)');
        await S.input.click(c.cx, c.cy);
        await S.waitFor(() => sh('return cal.menu.isOpen && !now.button.menu.isOpen'), {timeout: 4000, what: 'the calendar instead of Now'});
        await S.input.key(S.KEY.Escape);
        await S.waitFor(() => sh('return !cal.menu.isOpen'), {timeout: 3000, what: 'closed'});
    });

    await check('the light look', async () => {
        await sh(`E._settings.set_string('theme', 'light'); ${FAKE} now.openCalendar(); return 1`);
        await S.waitFor(() => sh('return cal.menu.isOpen'), {timeout: 3000, what: 'the calendar open'});
        await S.sleep(500);
        S.screenshot('calendar-light');
        await sh(`cal.menu.close(false); E._settings.set_string('theme', 'dark'); return 1`);
    });

    await check('Stage OS off: GNOME\'s date and quick settings are back, the calendar button gone; on again', async () => {
        const r = await sh(`await Main.extensionManager.disableExtension('${UUID}'); await sleep(800);
            const s = Main.panel.statusArea;
            const out = {date: s.dateMenu.container.visible, qs: s.quickSettings.container.visible, cal: !!s['stage-calendar'],
                clockParent: !!s.dateMenu._clockDisplay?.get_parent()};
            await Main.extensionManager.enableExtension('${UUID}'); return out`);
        assert(r.date && r.qs && !r.cal, JSON.stringify(r));
        await S.waitFor(() => sh('return !!(E?.takeover?.applied && E.takeover.now?.calendar)'), {timeout: 20000, what: 'on again'});
    });
} catch (e) {
    failed++;
    console.log(`FAIL ${e.message ?? e}`);
} finally {
    S.stop();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
