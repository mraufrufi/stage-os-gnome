// Stage OS's notification banner (18 Dec): above the bar, on the bell, GNOME's own held; in a private GNOME session
// with GNOME's own message tray. Never the owner's desktop.
import * as S from './session.mjs';

const UUID = 'stage-world@invoxity.com';
let passed = 0, failed = 0;
const assert = (v, m) => {if (!v) throw new Error(m);};
const PRE = `const sleep = ms => new Promise(r => setTimeout(r, ms));
 const E = Main.extensionManager.lookup('${UUID}').stateObj, now = E.takeover?.now, bell = now?.bell, B = now?.banner, P = Main.panel;
 const rect = a => {const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), cx: Math.round(x + w / 2), cy: Math.round(y + h / 2)};};
 const MT = await import('resource:///org/gnome/shell/ui/messageTray.js');
 globalThis.__src ??= {};
 const post = (app, title, body, urgency = 1, icon = 'mail-unread-symbolic') => {
     let s = globalThis.__src[app]; if (!s || !Main.messageTray.contains(s)) { s = globalThis.__src[app] = new MT.Source({title: app, iconName: icon}); Main.messageTray.add(s); }
     const n = new MT.Notification({source: s, title, body, urgency}); s.addNotification(n); return n;
 };`;
const sh = body => S.shell(`${PRE} ${body}`);
async function check(name, fn) {
    try {await fn(); passed++; console.log(`ok   ${name}`);}
    catch (e) {failed++; console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').join('\n     ')}`);}
}
const gone = () => S.waitFor(() => sh('return !B.actor.visible && !B.shown'), {timeout: 12000, what: 'the banner gone'});

try {
    S.start(process.env.SIZE || '1920x1080');
    await S.waitFor(() => sh('return !!(E?.takeover?.applied && bell && B && now?.statusReady?.())'), {timeout: 20000, what: 'Stage OS on'});
    await sh('E.world?.closeNow?.(); return 1');
    await S.sleep(500);

    await check('a notification: Stage OS’s banner above the bar, its point on the bell; GNOME’s own stays hidden', async () => {
        await sh(`post('Mail', 'Sana Malik', 'The December invoice is attached. Can you check the hours before Friday?'); return 1`);
        await S.waitFor(() => sh('return B.actor.visible && B.actor.opacity === 255 && B.actor.scale_x === 1'), {timeout: 5000, what: 'the banner in'});
        await S.sleep(200);
        const r = await sh(`const b = rect(B.actor), bar = rect(P), bl = rect(bell.container ?? bell), pt = {cx: Math.round(b.x + B.point.x + B.point.width / 2)};
            return {b, bar, bl, pt, title: B.title.text, app: B.app.text, gnome: Main.messageTray.visible, gnomeBanner: !!Main.messageTray._banner,
                ack: B.shown?.acknowledged, track: B.track.visible}`);
        assert(r.title === 'Sana Malik' && /^MAIL · NOW$/.test(r.app) && !r.gnome && !r.gnomeBanner && r.ack && r.track, JSON.stringify(r));
        assert(r.b.y + r.b.h <= r.bar.y && r.bar.y - (r.b.y + r.b.h) < 30, 'just above the bar ' + JSON.stringify(r));
        assert(Math.abs(r.b.cx - r.bar.cx) < 4 || r.b.x <= 20 || r.b.x + r.b.w >= 1900, 'centred on the bar ' + JSON.stringify(r));
        assert(Math.abs(r.pt.cx - r.bl.cx) < 6, 'the point on the bell ' + JSON.stringify(r));
        S.screenshot('banner-dark');
    });

    await check('more from the same app fold in (+1 more); another app waits its turn (1 of 2)', async () => {
        const r = await sh(`post('Mail', 'Bilal', 'Lunch on Friday?'); await sleep(100); post('Calendar', 'Design review', '15:00 – 15:30', 1, 'x-office-calendar-symbolic'); await sleep(300);
            return {title: B.title.text, more: B.more.visible && B.more.label, place: B.place.visible && B.place.text}`);
        assert(r.title === 'Bilal' && r.more === '+1 more' && r.place === '1 of 2', JSON.stringify(r));
    });

    await check('it goes back into the bell after a few seconds; the next comes; all stay in the bell’s list', async () => {
        await S.waitFor(() => sh(`return B.shown?.title === 'Design review'`), {timeout: 12000, what: 'the next one (Calendar)'});
        const r = await sh(`return {list: Main.messageTray.getSources().flatMap(s => s.notifications).map(n => n.title), count: bell.count.text}`);
        assert(['Sana Malik', 'Bilal', 'Design review'].every(t => r.list.includes(t)) && Number(r.count) >= 3, JSON.stringify(r));
        await gone();
    });

    await check('the pointer on it holds it; off again, it goes', async () => {
        await sh(`post('Files', 'Download finished', 'Report Q4.pdf · 2.4 MB', 1, 'folder-download-symbolic'); return 1`);
        await S.waitFor(() => sh('return B.actor.visible'), {timeout: 5000, what: 'the banner in'});
        await sh('B.actor.hover = true; return 1');
        await S.sleep(7500);
        const held = await sh('return B.actor.visible && B.shown?.title');
        await sh('B.actor.hover = false; return 1');
        await gone();
        assert(held === 'Download finished', String(held));
    });

    await check('urgent ones stay until ✕; a click on the words opens the app (GNOME’s activate)', async () => {
        await sh(`post('Power', 'Battery at 5 %', 'About 12 minutes left.', 3, 'battery-caution-symbolic'); return 1`);
        await S.waitFor(() => sh('return B.actor.visible'), {timeout: 5000, what: 'the banner in'});
        await S.sleep(7000);
        const r = await sh(`const r = {shown: B.shown?.title, track: B.track.visible}; B.closeButton.emit('clicked', 1); return r`);
        assert(r.shown === 'Battery at 5 %' && !r.track, JSON.stringify(r));
        await gone();
        const a = await sh(`const n = post('Mail', 'Open me', 'x'); let hit = false; n.connect('activated', () => hit = true); await sleep(800);
            B.words.emit('clicked', 1); await sleep(400); return {hit, visible: B.actor.visible}`);
        assert(a.hit && !a.visible, JSON.stringify(a));
    });

    await check('Do Not Disturb: no banner; Mantiq’s needs-you still comes, in amber', async () => {
        const r = await sh(`const s = new imports.gi.Gio.Settings({schema_id: 'org.gnome.desktop.notifications'}); s.set_boolean('show-banners', false); await sleep(300);
            B.close(); await sleep(600); post('Mail', 'Quiet one', 'x'); await sleep(800); const quiet = B.actor.visible && B.shown?.title;
            E._notifyMantiq('Send the invoice reply to Sana?', 'Drafted from your notes.', MT.Urgency.HIGH, true); await sleep(800);
            const r = {quiet, needs: B.actor.visible && B.card.has_style_class_name('needs'), app: B.app.text, track: B.track.visible};
            return r`);
        assert(!r.quiet && r.needs && /^MANTIQ · NEEDS YOU/.test(r.app) && !r.track, JSON.stringify(r));
        S.screenshot('banner-needs');
        await sh(`E._settings.set_string('theme', 'light'); return 1`); await S.sleep(400);
        S.screenshot('banner-needs-light');
        await sh(`E._settings.set_string('theme', 'dark'); B.close(); new imports.gi.Gio.Settings({schema_id: 'org.gnome.desktop.notifications'}).set_boolean('show-banners', true); return 1`);
        await gone();
    });

    await check('no banner while the bell’s list is open', async () => {
        const r = await sh(`bell.toggle(); await sleep(300); post('Mail', 'While open', 'x'); await sleep(900); const v = B.actor.visible; bell.menu.close(false); return v`);
        assert(r === false, String(r));
        await S.sleep(800);
    });

    await check('light look', async () => {
        await sh(`B.close(); await sleep(500); E._settings.set_string('theme', 'light'); post('Mail', 'Sana Malik', 'The December invoice is attached. Can you check the hours before Friday?'); return 1`);
        await S.waitFor(() => sh('return B.actor.visible && B.actor.scale_x === 1'), {timeout: 5000, what: 'the banner in'}).catch(async e => {
            throw new Error(e.message + ' ' + JSON.stringify(await sh('return {q: B._queue.map(n => n.title), shown: B.shown?.title, blocked: B._blocked(), open: bell.menu.isOpen, nb: now._bannersBlocked}')));
        });
        await S.sleep(300);
        S.screenshot('banner-light');
        await sh(`E._settings.set_string('theme', 'dark'); B.close(); return 1`);
        await gone();
    });

    await check('off: GNOME’s own banners come back at once (nothing old pops up); on again, Stage OS’s', async () => {
        const r = await sh(`await Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 100 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100); await sleep(300);
            const old = !!Main.messageTray._banner;
            post('Mail', 'After off', 'GNOME shows this one'); await sleep(1200);
            const off = {old, blocked: Main.messageTray.bannerBlocked, gnome: Main.messageTray._notification?.title ?? null};
            Main.messageTray._notification && Main.messageTray._hideNotification?.(false);
            await Main.extensionManager.enableExtension('${UUID}'); await sleep(1500);
            const E2 = Main.extensionManager.lookup('${UUID}').stateObj;
            return {off, on: !!E2.takeover?.now?.banner, blocked: Main.messageTray.bannerBlocked}`);
        assert(!r.off.old && !r.off.blocked && r.off.gnome === 'After off' && r.on && r.blocked, JSON.stringify(r));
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
