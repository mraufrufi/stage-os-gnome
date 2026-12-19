// Smoothness with many windows: frame times while the camera moves, with far tiles as still pictures (on) and
// with every tile live (off). Run: node test/perf.mjs [windows=30]. Writes .nested/shots/perf.json.
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';

import * as S from './session.mjs';
import {setupApps} from './e2e.mjs';

const N = Number(process.argv[2] || 30);
// --busy: the extra windows animate all the time (a pulsing progress bar), like videos or busy terminals
const busy = process.argv.includes('--busy');

async function frames(run) {
    // only frames inside a camera motion count: the gaps between motions are the shell resting
    await S.shell(`globalThis.__stageFrames = []; globalThis.__stageLast = null;
        globalThis.__stageFrameId = global.stage.connect('after-paint', () => {
            const now = imports.gi.GLib.get_monotonic_time(), a = world._anim;
            if (a && globalThis.__stageLast?.anim === a) globalThis.__stageFrames.push((now - globalThis.__stageLast.t) / 1000);
            globalThis.__stageLast = a ? {anim: a, t: now} : null;
        }); return 1`);
    await run();
    const d = await S.shell(`global.stage.disconnect(globalThis.__stageFrameId); return globalThis.__stageFrames`);
    const t = d;
    d.sort((a, b) => a - b);
    const q = p => d.length ? d[Math.min(d.length - 1, Math.floor(p * d.length))] : null;
    return {frames: t.length + 1, p50: q(0.5), p95: q(0.95), max: d.at(-1) ?? null};
}

// One pass: open (fly out), zoom in 4 wheel steps, zoom out, fly home, fly into a tile.
async function pass() {
    await S.shell(`world.closeNow(); return 1`);
    await S.sleep(300);
    return frames(async () => {
        await S.shell(`global.display.emit('overlay-key'); return 1`);
        await S.sleep(800);
        for (const dir of ['up', 'up', 'up', 'up', 'down', 'down', 'down', 'down']) {
            await S.input.scroll(700, 500, dir);
            await S.sleep(220);
        }
        await S.input.key(0xff50);
        await S.sleep(700);
        await S.input.key(0xff53);
        await S.input.key(0xff0d);
        await S.sleep(900);
    });
}

S.start();
await setupApps();
for (let i = 0; i < N - 5; i++) S.launch('zenity', ...(busy ? ['--progress', '--pulsate'] : ['--info']), `--title=Window ${i + 1}`, `--text=Window ${i + 1}`);
await S.waitFor(() => S.shell(`return global.get_window_actors().filter(a => !a.meta_window.skip_taskbar).length >= ${N}`),
    {what: `${N} windows`, timeout: 90000, every: 1000});
await S.sleep(2000);
await S.shell(`Main.overview.hide(); return 1`);
await S.sleep(800);

const out = {windows: N, busy};
await S.shell(`world.lod = true; return 1`);
await pass();  // warm up (first textures, fonts)
out.stills = await pass();
const stills = await S.shell(`global.display.emit('overlay-key'); await new Promise(r => setTimeout(r, 900));
    const n = [...world.tiles.values()].filter(t => !t.live).length; return n`);
S.screenshot('perf-world');
out.stillsAtHome = stills;
await S.shell(`world.lod = false; return 1`);
out.allLive = await pass();
const cpu = await S.shell(`return imports.gi.GLib.file_get_contents('/proc/self/stat')[1].toString().split(' ').slice(13, 15).map(Number)`);
out.shellCpuTicks = cpu;
console.log(JSON.stringify(out, null, 2));
writeFileSync(join(S.SHOTS, `perf-${N}${busy ? '-busy' : ''}.json`), JSON.stringify(out, null, 2));
console.log(S.log().split('\n').filter(l => /JS ERROR|Gjs-CRITICAL/.test(l)).slice(-10).join('\n'));
S.stop();
// smooth = most frames on time (60 Hz) and nearly all within two frames; far tiles really are pictures
const ok = out.stills.p50 < 20 && out.stills.p95 < 34 && out.stillsAtHome > 0;
console.log(ok ? 'ok   smooth with far tiles as still pictures' : 'FAIL not smooth enough');
process.exit(ok ? 0 : 1);
