// Error reports (Controxity, 17 Dec): off by default and nothing goes; Settings › Privacy turns them on, live; an error
// in a Stage OS callback goes out as its kind and where in Stage OS's code, never its message or a name; off again,
// nothing more. A local endpoint stands in for Controxity (error-reports-url, honoured only for 127.0.0.1).
import http from 'node:http';
import * as S from './session.mjs';
const UUID = 'stage-world@invoxity.com', PORT = 18798;
const sh = body => S.shell(`const E = Main.extensionManager.lookup('${UUID}').stateObj, W = E?.world, set = E._settings;
    const errors = await import(Main.extensionManager.lookup('${UUID}').dir.get_child('errors.js').get_uri());
    const texts = a => [a.text, a.label, ...(a.get_children?.() ?? []).flatMap(texts)].filter(t => typeof t === 'string' && t);
    ${body}`);
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
const all = [];
let startedStatus = 200;   // the answer to "I'm up on this version": 200 counted, else tried again at the next start
const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => {body += c;});
    req.on('end', () => {
        all.push({path: req.url, auth: req.headers.authorization, body: JSON.parse(body || 'null')});
        if (req.url === '/api/v1/started') {res.statusCode = startedStatus; res.end(JSON.stringify({counted: startedStatus === 200}));}
        else res.end('{}');
    });
}).listen(PORT, '127.0.0.1');
// error reports, and the check-ins apart
const posts = new Proxy(all, {get: (a, k) => {const f = a.filter(p => p.path !== '/api/v1/started'); const v = f[k]; return typeof v === 'function' ? v.bind(f) : v;}});
const ups = () => all.filter(p => p.path === '/api/v1/started');
// an error in a real Stage OS callback: Settings repaints on a settings change, and its paint throws
const fail = `const p = W._top.settingsPanel; W._top.showSettings('privacy'); p.__paint ??= p._paint;
    p._paint = () => {p._paint = p.__paint; throw new TypeError('secret words from a file');};
    set.set_boolean('smooth-motion', !set.get_boolean('smooth-motion')); set.set_boolean('smooth-motion', !set.get_boolean('smooth-motion'));
    errors.flush(); return 1`;
try {
    S.start('1920x1080');
    await S.waitFor(() => sh(`return !!E?.takeover?.applied`), {timeout: 20000, what: 'Stage OS on'});
    await sh(`set.set_string('error-reports-url', 'http://127.0.0.1:${PORT}');
        // no install id or remembered version from an earlier run
        const dir = imports.gi.Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_data_dir(), 'controxity']));
        if (dir.query_exists(null)) {const e = dir.enumerate_children('standard::name', 0, null); let i; while ((i = e.next_file(null))) dir.get_child(i.get_name()).delete(null);}
        return 1`);

    await check('off as shipped: nothing runs, an error sends nothing', async () => {
        const s = await sh(`return {on: set.get_boolean('send-error-reports'), running: errors.running()}`);
        await sh(fail); await S.sleep(1500);
        assert(!s.on && !s.running && posts.length === 0, JSON.stringify({...s, posts: posts.length}));
    });
    await check('Settings › Privacy: Send error reports, with what it sends', async () => {
        const t = await sh(`W._top.showSettings('privacy'); const r = texts(W._top.settingsPanel); W._top.closePanels(); return r`);
        assert(t.includes('Send error reports') && t.includes('When Stage OS fails, send the kind of error and where in Stage OS\'s own code it happened, and once per version which version runs here. No files, messages or names.'),
            JSON.stringify(t));
    });
    await check('on, live: an error goes out as its kind and its place in Stage OS, nothing more', async () => {
        await sh(`set.set_boolean('send-error-reports', true); return 1`);
        const running = await sh(`return errors.running()`);
        await sh(fail); await S.sleep(1500);
        const user = await sh(`return GLib.get_user_name()`);
        const p = posts[0], sig = p?.body?.signals?.[0], text = JSON.stringify(p?.body ?? null);
        assert(running && posts.length === 1 && p.path === '/api/v1/signals' && p.auth === 'Bearer pub_local_test'
            && /^\d+\.\d+/.test(p.body.version) && sig.type === 'error' && sig.exception === 'TypeError' && sig.where === 'world/settings-panel'
            && sig.frames.length > 0 && sig.frames.some(f => f.startsWith('world/settings-panel.js:')) && sig.frames.every(f => !f.startsWith('/'))
            && !text.includes('secret') && !text.includes(user) && !text.includes('/home/') && sig.runtime === 'gnome-shell 50',
            JSON.stringify({running, n: posts.length, p}).slice(0, 1500));
    });
    await check('off again: stopped, and an error sends nothing', async () => {
        await sh(`set.set_boolean('send-error-reports', false); return 1`);
        const n = posts.length;
        const running = await sh(`return errors.running()`);
        await sh(fail); await S.sleep(1500);
        assert(!running && posts.length === n, JSON.stringify({running, before: n, after: posts.length}));
    });
    // Controxity 1.187 (18 Dec): once per version, "this copy is up on version X", only while reports are on
    await check('on: "I\'m up on this version" once, with the version and a random install id only; not again at the next start', async () => {
        const u = ups();
        const user = await sh(`return GLib.get_user_name()`);
        assert(u.length === 1 && u[0].auth === 'Bearer pub_local_test' && Object.keys(u[0].body).join() === 'version,install'
            && /^\d+\.\d+/.test(u[0].body.version) && /^[A-Za-z0-9_-]{8,128}$/.test(u[0].body.install) && !JSON.stringify(u[0].body).includes(user),
            JSON.stringify(u));
        await sh(`set.set_boolean('send-error-reports', false); return 1`); await S.sleep(300);
        await sh(`set.set_boolean('send-error-reports', true); return 1`); await S.sleep(1500);
        assert(ups().length === 1, `said again for the same version: ${JSON.stringify(ups())}`);
    });
    await check('a new version is said once, with the same install id; a failed send is tried again at the next start', async () => {
        const id = ups()[0].body.install;
        await sh(`set.set_boolean('send-error-reports', false); return 1`); await S.sleep(300);
        // the remembered version made older: as after an update
        await sh(`const dir = GLib.build_filenamev([GLib.get_user_data_dir(), 'controxity']);
            const f = imports.gi.Gio.File.new_for_path(dir).enumerate_children('standard::name', 0, null); let i;
            while ((i = f.next_file(null))) {const p = GLib.build_filenamev([dir, i.get_name()]); const j = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(p)[1])); j.version = '0.0.1'; GLib.file_set_contents(p, JSON.stringify(j));}
            return 1`);
        startedStatus = 404;
        await sh(`set.set_boolean('send-error-reports', true); return 1`); await S.sleep(1500);
        await sh(`set.set_boolean('send-error-reports', false); return 1`); await S.sleep(300);
        startedStatus = 200;
        await sh(`set.set_boolean('send-error-reports', true); return 1`); await S.sleep(1500);
        await sh(`set.set_boolean('send-error-reports', false); return 1`); await S.sleep(300);
        await sh(`set.set_boolean('send-error-reports', true); return 1`); await S.sleep(1500);
        const u = ups();
        assert(u.length === 3 && u.every(p => p.body.install === id && p.body.version === u[0].body.version), JSON.stringify(u));
    });
    await check('switching Stage OS off sends what is waiting', async () => {
        await sh(`set.set_boolean('send-error-reports', true); return 1`);
        const n = posts.length;
        await sh(`const {guard} = await import(Main.extensionManager.lookup('${UUID}').dir.get_child('lib/guard.js').get_uri());
            guard('test', () => {throw new RangeError('x');})(); return 1`);
        await sh(`Main.extensionManager.disableExtension('${UUID}'); return 1`); await S.sleep(1500);
        const ok = posts.length === n + 1 && posts[n].body.signals[0].exception === 'RangeError' && posts[n].body.signals[0].where === 'test';
        await S.shell(`Main.extensionManager.enableExtension('${UUID}'); return 1`); await S.sleep(2000);
        assert(ok, JSON.stringify(posts.slice(n)).slice(0, 800));
    });
} finally {
    server.close();
    S.stop?.();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
