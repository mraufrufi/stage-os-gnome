// The long-run test: hours of ordinary use in the private headless GNOME session (never the real desktop, never the
// real Stage), to find what short suites can't: memory, actors or processor time that grow a little every time.
// Each round opens and closes app windows, the world, Now, Settings and the bar's ask box, and the fake Stage
// changes its cards; every 10th round switches Stage OS off and on. Every few minutes it measures GNOME Shell after
// a garbage collection: memory (RSS), the number of actors on the stage, the processor time used.
// Not part of the sweep (its name has no e2e-). Usage: SOAK_MIN=120 node test/soak.mjs
// Writes output/soak/<date>/samples.csv and report.md.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
import {mkdirSync, writeFileSync, appendFileSync} from 'node:fs';
import {join} from 'node:path';

const MINUTES = Number(process.env.SOAK_MIN || 120);
const SAMPLE_MIN = Number(process.env.SOAK_SAMPLE_MIN || 5);
const UUID = 'stage-world@invoxity.com';
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
const OUT = join(S.ROOT, 'output', 'soak', stamp);
mkdirSync(OUT, {recursive: true});
const CSV = join(OUT, 'samples.csv');
writeFileSync(CSV, 'minute,round,rss_mb,actors,windows,cpu_s,errors\n');

const sh = (body, t) => S.shell(`const E = ext, W = world, sleep = ms => new Promise(r => setTimeout(r, ms));
    const waitFor = async (f, ms = 8000) => { for (let i = 0; i < ms / 50; i++) { if (f()) return true; await sleep(50); } return false; };
    ${body}`, t);

// GNOME Shell's own numbers, after a full garbage collection
const MEASURE = `
    const GLib = imports.gi.GLib, dec = b => new TextDecoder().decode(b);
    try { (await import('system')).default.gc(); } catch { imports.system?.gc?.(); }
    await sleep(500);
    const status = dec(GLib.file_get_contents('/proc/self/status')[1]);
    const rss = Number(/VmRSS:[^0-9]*([0-9]+)/.exec(status)[1]) / 1024;   // no backslashes: the eval call would eat them
    const stat = dec(GLib.file_get_contents('/proc/self/stat')[1]).split(') ')[1].split(' ');
    const hz = 100, cpu = (Number(stat[11]) + Number(stat[12])) / hz;
    let actors = 0; const walk = a => { actors++; for (const c of a.get_children()) walk(c); }; walk(global.stage);
    return {rss, actors, windows: global.get_window_actors().length, cpu};`;

let fake, errors = 0, round = 0;
const errs = [];
const step = async (what, body, t = 30000) => {
    try { await sh(body, t); } catch (e) { errors++; if (errs.length < 40) errs.push(`round ${round}, ${what}: ${e.message.slice(0, 200)}`); }
};

const cards = n => Array.from({length: n}, (_, i) => {
    const now = Date.now();
    return {id: `soak-${round}-${i}`, kind: i % 3 ? 'note' : 'task', status: ['done', 'working', 'needs-you'][i % 3],
        title: `Soak card ${i} of round ${round}`, lines: [`line ${i}`], createdAt: now - i * 60e3, updatedAt: now};
});

const app = i => S.launch('gjs', '-m', S.ROOT + '/test/apps/place-app.js', `${S.RUN}/soak-${i}.txt`, `Soak window ${i}`,
    `com.invoxity.Soak${i}`);

try {
    fake = await startFakeStage();
    fake.set({contract: 1, cards: cards(8), decisions: [], busy: false});
    S.start('1920x1080');
    await S.waitFor(() => S.shell('return !!(ext?.takeover?.applied && ext.stage?.online)'), {timeout: 30000, what: 'on, reading the fake Stage'});
    await S.sleep(3000);

    // processor use while nothing happens, at the start and at the end
    const idle = async () => {
        const a = await sh(MEASURE); await S.sleep(60000); const b = await sh(MEASURE);
        return ((b.cpu - a.cpu) / 60 * 100);
    };
    const idleStart = await idle();
    const t0 = Date.now();
    let nextSample = 0;
    const samples = [];
    const sample = async () => {
        const m = await sh(MEASURE);
        const minute = Math.round((Date.now() - t0) / 60000);
        samples.push({minute, round, ...m, errors});
        appendFileSync(CSV, `${minute},${round},${m.rss.toFixed(1)},${m.actors},${m.windows},${m.cpu.toFixed(1)},${errors}\n`);
        console.log(`${minute} min, round ${round}: ${m.rss.toFixed(1)} MB, ${m.actors} actors, ${m.windows} windows, ${errors} errors`);
    };

    while (Date.now() - t0 < MINUTES * 60000) {
        if (Date.now() - t0 >= nextSample) { await sample(); nextSample += SAMPLE_MIN * 60000; }
        round++;
        // three app windows, then closed again
        for (let i = 0; i < 3; i++) app(i);
        await step('windows open', `return await waitFor(() => global.get_window_actors().filter(a => /^Soak window/.test(a.meta_window.title ?? '')).length >= 3, 15000)
            || (() => { throw new Error('the three windows did not open'); })();`);
        await S.sleep(800);
        await step('the world', `await W.open(); await sleep(700); W.flyToRegion('running-apps'); await sleep(900);
            await W.flyHome(0); await sleep(500); W.closeNow(); return 1;`);
        await step('windows close', `for (const a of global.get_window_actors()) if (/^Soak window/.test(a.meta_window.title ?? ''))
                a.meta_window.delete(global.get_current_time());
            return await waitFor(() => !global.get_window_actors().some(a => /^Soak window/.test(a.meta_window.title ?? '')), 15000)
                || (() => { throw new Error('a window did not close'); })();`);
        await step('Now', `Main.panel.toggleQuickSettings(); await sleep(600);
            E.takeover.now.button.menu.close(false); await sleep(300); return 1;`);
        await step('Settings', `await W.open(); await sleep(400); const P = W._top.settingsPanel;
            for (const s of ['places', 'look', 'bar', 'touchpad', 'displays']) { P.show(s); await sleep(250); }
            P.close(); W.closeNow(); return 1;`);
        await step('ask box', `E.composer.open('', 'bar'); await sleep(400); E.composer.close(true); await sleep(200); return 1;`);
        fake.set({cards: cards(5 + (round % 20))});
        await S.sleep(500);
        if (round % 10 === 0) {
            await step('off and on', `Main.extensionManager.disableExtension('${UUID}');
                await waitFor(() => Main.extensionManager.lookup('${UUID}').state === 2, 15000); await sleep(500);
                Main.extensionManager.enableExtension('${UUID}');
                if (!await waitFor(() => Main.extensionManager.lookup('${UUID}').stateObj?.takeover?.applied, 20000))
                    throw new Error('not on again after 20 s');
                await sleep(1500); return 1;`, 45000);
        }
    }
    await sample();
    const idleEnd = await idle();

    // judged after a warm-up: GNOME and GJS fill caches in the first minutes
    const warm = samples.filter(s => s.minute >= Math.min(20, MINUTES / 5));
    const slope = (k) => {
        const n = warm.length, mx = warm.reduce((a, s) => a + s.minute, 0) / n, my = warm.reduce((a, s) => a + s[k], 0) / n;
        const num = warm.reduce((a, s) => a + (s.minute - mx) * (s[k] - my), 0), den = warm.reduce((a, s) => a + (s.minute - mx) ** 2, 0);
        return den ? num / den * 60 : 0;   // per hour
    };
    const first = warm[0], last = warm[warm.length - 1];
    const rssPerHour = slope('rss'), actorsPerHour = slope('actors');
    const verdict = [
        [`memory grows less than 10 MB an hour after warm-up`, rssPerHour < 10, `${rssPerHour.toFixed(1)} MB an hour`],
        [`actors on the stage stay level (within 1%)`, Math.abs(last.actors - first.actors) <= first.actors * 0.01,
            `${first.actors} → ${last.actors}`],
        [`processor use at rest does not rise (within 1 point)`, idleEnd - idleStart < 1,
            `${idleStart.toFixed(2)}% → ${idleEnd.toFixed(2)}%`],
        [`no step failed`, errors === 0, `${errors} failed of ${round} rounds`],
    ];
    const jsErrors = (S.log().match(/JS ERROR[^\n]*/g) ?? []).slice(0, 20);
    const report = `# Stage OS long-run test, ${new Date().toISOString().slice(0, 16).replace('T', ' ')}

${MINUTES} minutes, ${round} rounds of: three app windows opened and closed, the world flown and closed, Now, five
Settings sections, the ask box, new cards from the fake Stage; every 10th round Stage OS off and on.
In the private headless GNOME session, with the fake Stage.

| Check | Result | Measured |
| --- | --- | --- |
${verdict.map(([w, ok, m]) => `| ${w} | ${ok ? 'pass' : '**FAIL**'} | ${m} |`).join('\n')}

Memory after warm-up: ${first.rss.toFixed(1)} MB at minute ${first.minute}, ${last.rss.toFixed(1)} MB at minute ${last.minute}.
Every sample: samples.csv.

${errs.length ? `## Failed steps\n\n${errs.map(e => `- ${e}`).join('\n')}\n` : ''}
${jsErrors.length ? `## JS errors in GNOME's log\n\n\`\`\`\n${jsErrors.join('\n')}\n\`\`\`\n` : 'No JS errors in GNOME\'s log.\n'}`;
    writeFileSync(join(OUT, 'report.md'), report);
    console.log(report);
    console.log(`${verdict.filter(v => v[1]).length} passed, ${verdict.filter(v => !v[1]).length} failed`);
    console.log(`Report: ${OUT}/report.md`);
} catch (e) {
    console.log('FAIL the long-run test stopped: ' + e.message);
} finally {
    S.stop();
    await fake?.close();
    process.exit(0);
}
