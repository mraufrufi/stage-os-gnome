// Drives the headless GNOME Shell from tools/nested.sh: start it, open apps in it, run code in the shell,
// take screenshots. Only ever talks to the private bus of that session.
import {execFileSync, spawn} from 'node:child_process';
import {mkdirSync, readFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NESTED = join(ROOT, 'tools', 'nested.sh');
export const RUN = process.env.STAGE_NESTED_DIR || join(ROOT, '.nested');
export const SHOTS = join(RUN, 'shots');

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export function start(size = '1920x1080', settings = '') {
    execFileSync(NESTED, ['start', size], {stdio: ['ignore', 'inherit', 'inherit'], timeout: 90000,
        env: {...process.env, STAGE_SETTINGS: settings || process.env.STAGE_SETTINGS || ""}});
    mkdirSync(SHOTS, {recursive: true});
    // Owning the D-Bus name precedes Shell startup, our first home flight and
    // the panel's allocation. Fixed sleeps raced that startup on the GNOME 46 VM.
    const code=`(async()=>{const Main=await import('resource:///org/gnome/shell/ui/main.js');
        const ext=Main.extensionManager.lookup('stage-world@invoxity.com')?.stateObj;
        return !Main.layoutManager._startingUp&&!!ext?.takeover?.applied&&!ext.takeover._laterId&&
            ext.world.state==='open'&&!ext.world._anim;})()`;
    const deadline=Date.now()+15000;
    while(Date.now()<deadline) {
        try {
            const [ok,val]=parseEvalReply(run(['gdbus','call','--session','-d','org.gnome.Shell','-o','/org/gnome/Shell',
                '-m','org.gnome.Shell.Eval',code],2000));
            if(ok&&val==='true'){fixSnapApps();return;}
        }catch{}
        execFileSync('sleep',['0.05']);
    }
    throw new Error('Shell startup and Stage home did not settle; see the private Shell log.');
}

// Run from a VS Code snap session, every process this session starts carries the snap's AppArmor label, and GNOME's
// window tracker then names every test window "code_code.desktop" (memory note, 5 Dec). Inside the test session
// only, a window that is not VS Code gets its own app back (by its application id or window class), and each app
// lists its own windows. STAGE_NO_SNAP_FIX=1 leaves GNOME's naming as it is.
function fixSnapApps() {
    let label = '';
    try { label = readFileSync('/proc/self/attr/current', 'utf8'); } catch {}
    if (process.env.STAGE_NO_SNAP_FIX || !/snap\.code/.test(label) && process.env.SNAP_NAME !== 'code') return;
    const code = `(()=>{const Shell=imports.gi.Shell;const T=Shell.WindowTracker.get_default();if(T.__snapFixed)return 'already';
        const S=Shell.AppSystem.get_default(),orig=T.get_window_app.bind(T);T.get_window_app=w=>{const a=orig(w);
            if(a?.get_id?.()!=='code_code.desktop'||/code/i.test(w?.get_wm_class?.()??''))return a;
            const gid=w?.get_gtk_application_id?.(),cls=w?.get_wm_class?.();
            return (gid&&S.lookup_app(gid+'.desktop'))||(cls&&(S.lookup_desktop_wmclass(cls)||S.lookup_startup_wmclass(cls)))||a;};
        const A=Shell.App.prototype,ow=A.get_windows,on=A.get_n_windows,mine=app=>global.get_window_actors().map(x=>x.meta_window)
            .filter(w=>T.get_window_app(w)===app).sort((x,y)=>y.get_user_time()-x.get_user_time());
        A.get_windows=function(){return this.get_id()==='code_code.desktop'?ow.call(this).filter(w=>T.get_window_app(w)===this):
            (ow.call(this).length?ow.call(this):mine(this));};
        A.get_n_windows=function(){return this.get_windows().length;};
        const SP=Shell.AppSystem.prototype,or=SP.get_running;SP.get_running=function(){const seen=new Set();
            for(const x of global.get_window_actors()){const a=T.get_window_app(x.meta_window);if(a)seen.add(a);}
            return [...or.call(this).filter(a=>a.get_id()!=='code_code.desktop'||a.get_windows().length),...seen].filter((a,i,l)=>l.indexOf(a)===i);};
        T.__snapFixed=true;return 'fixed';})()`;
    try { run(['gdbus','call','--session','-d','org.gnome.Shell','-o','/org/gnome/Shell','-m','org.gnome.Shell.Eval',code],5000); } catch {}
}

export function stop() {
    try { execFileSync(NESTED, ['stop'], {stdio: 'ignore', timeout: 20000}); } catch {}
}

function run(args, timeout = 20000) {
    return execFileSync(NESTED, ['run', ...args], {encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe']});
}

// Opens an app inside the session; it is not waited for.
export function launch(cmd, ...args) {
    launchIn(ROOT, cmd, ...args);
}

// The same, started in a folder (its working folder tells the world which project it belongs to).
export function launchIn(cwd, cmd, ...args) {
    const p = spawn(NESTED, ['run', cmd, ...args], {stdio: 'ignore', detached: true, cwd});
    p.unref();
}

// GVariant text "(true, '...')" -> [ok, string]
function parseEvalReply(out) {
    const m = out.trim().match(/^\((true|false), (['"])([\s\S]*)\2\)$/);
    if (!m) throw new Error(`odd reply: ${out}`);
    // one pass, so a JSON escape inside the value (\n in "14:30\nWed") stays an escape and is not made a line break
    const body = m[3].replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
    return [m[1] === 'true', body];
}

// Runs JavaScript in the shell (an async function body; `Main`, `ext`, `world` are in scope) and returns its
// JSON value.
export async function shell(body, timeout = 20000) {
    const code = `(async () => {
        const Main = await import('resource:///org/gnome/shell/ui/main.js');
        const ext = Main.extensionManager.lookup('stage-world@invoxity.com')?.stateObj;
        const world = ext?.world;
        ${body}
    })()`;
    const out = run(['gdbus', 'call', '--session', '-d', 'org.gnome.Shell', '-o', '/org/gnome/Shell',
        '-m', 'org.gnome.Shell.Eval', code], timeout);
    const [ok, val] = parseEvalReply(out);
    if (!ok) throw new Error(`shell: ${val}`);
    return val === '' ? undefined : JSON.parse(val);
}

export function screenshot(name) {
    const file = join(SHOTS, `${name}.png`);
    run(['gdbus', 'call', '--session', '-d', 'org.gnome.Shell.Screenshot', '-o', '/org/gnome/Shell/Screenshot',
        '-m', 'org.gnome.Shell.Screenshot.Screenshot', 'false', 'false', file]);
    return file;
}

export async function waitFor(fn, {timeout = 10000, every = 200, what = 'condition'} = {}) {
    const t0 = Date.now();
    let last;
    while (Date.now() - t0 < timeout) {
        try {
            last = await fn();
            if (last) return last;
        } catch (e) { last = e; }
        await sleep(every);
    }
    throw new Error(`timed out waiting for ${what} (last: ${last})`);
}

export function log() {
    return execFileSync(NESTED, ['log'], {encoding: 'utf8', maxBuffer: 512 * 1024 ** 2});   // hours of log (test/soak.mjs)
}

// The test's keyboard, made once: keys sent before GNOME has added the new device are lost, so it waits for the
// device (up to 3 s; a busy shell can take over a second), then a moment more
const KBD = `if (!globalThis.__stageKbd) {
        const seat = (global.stage.context?.get_backend() ?? C.get_default_backend()).get_default_seat();
        const kbds = () => seat.list_devices().filter(d => d.get_device_type() === C.InputDeviceType.KEYBOARD_DEVICE).length;
        const before = kbds();
        globalThis.__stageKbd = seat.create_virtual_device(C.InputDeviceType.KEYBOARD_DEVICE);
        for (let i = 0; i < 60 && kbds() <= before; i++) await new Promise(r => setTimeout(r, 50));
        await new Promise(r => setTimeout(r, 300));
        // its first key can still go missing: a Shift tap (harmless anywhere) goes first
        const t0 = imports.gi.GLib.get_monotonic_time();
        globalThis.__stageKbd.notify_keyval(t0, 0xffe1, C.KeyState.PRESSED);
        globalThis.__stageKbd.notify_keyval(t0 + 1000, 0xffe1, C.KeyState.RELEASED);
        await new Promise(r => setTimeout(r, 200));
    }`;

// Real input through a virtual pointer and keyboard in the shell (same path as a mouse and keys).
export const input = {
    async move(x, y) {
        await shell(`if(!globalThis.__stagePtr) {
            const C=imports.gi.Clutter,seat=(global.stage.context?.get_backend()??C.get_default_backend()).get_default_seat();
            const pointers=()=>seat.list_devices().filter(d=>d.get_device_type()===C.InputDeviceType.POINTER_DEVICE).length;
            const before=pointers();globalThis.__stagePtr=seat.create_virtual_device(C.InputDeviceType.POINTER_DEVICE);
            for(let i=0;i<60&&pointers()<=before;i++)await new Promise(r=>setTimeout(r,25));
            await new Promise(r=>setTimeout(r,60));
        }
            globalThis.__stagePtr.notify_absolute_motion(imports.gi.GLib.get_monotonic_time(), ${x}, ${y});`);
    },
    async click(x, y, button = 1) {
        await input.move(x, y);
        await shell(`const C = imports.gi.Clutter, t = () => imports.gi.GLib.get_monotonic_time();
            globalThis.__stagePtr.notify_button(t(), ${button}, C.ButtonState.PRESSED);
            globalThis.__stagePtr.notify_button(t() + 1000, ${button}, C.ButtonState.RELEASED);
            // Notify queues input for the next compositor frame; do not query
            // the action's result before the release has actually been delivered.
            await new Promise(r=>setTimeout(r,40));`);
    },
    async drag(x0, y0, x1, y1, steps = 12) {
        await input.move(x0, y0);
        await shell(`globalThis.__stagePtr.notify_button(imports.gi.GLib.get_monotonic_time(), 1,
            imports.gi.Clutter.ButtonState.PRESSED);`);
        for (let i = 1; i <= steps; i++) {
            await input.move(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
            await sleep(16);
        }
        await shell(`globalThis.__stagePtr.notify_button(imports.gi.GLib.get_monotonic_time(), 1,
            imports.gi.Clutter.ButtonState.RELEASED);`);
    },
    async scroll(x, y, dir /* 'up' | 'down' */) {
        await input.move(x, y);
        await shell(`const C = imports.gi.Clutter;
            globalThis.__stagePtr.notify_discrete_scroll(imports.gi.GLib.get_monotonic_time(),
                C.ScrollDirection.${dir.toUpperCase()}, C.ScrollSource.WHEEL);`);
    },
    async key(keyval) {
        await shell(`const C = imports.gi.Clutter, t = () => imports.gi.GLib.get_monotonic_time();
            ${KBD}
            globalThis.__stageKbd.notify_keyval(t(), ${keyval}, C.KeyState.PRESSED);
            globalThis.__stageKbd.notify_keyval(t() + 1000, ${keyval}, C.KeyState.RELEASED);`);
    },
    // typing text, a key per character (keyvals of Latin-1 characters are their code points)
    async type(text, gapMs = 30) {
        for (const ch of text) {
            await input.key(ch.codePointAt(0));
            await sleep(gapMs);
        }
    },
    // a key held down or let go (to hold Alt while pressing other keys)
    async down(keyval) {
        await shell(`const C = imports.gi.Clutter;
            ${KBD}
            globalThis.__stageKbd.notify_keyval(imports.gi.GLib.get_monotonic_time(), ${keyval}, C.KeyState.PRESSED);`);
    },
    async up(keyval) {
        await shell(`globalThis.__stageKbd.notify_keyval(imports.gi.GLib.get_monotonic_time(), ${keyval},
            imports.gi.Clutter.KeyState.RELEASED);`);
    },
    // a key combination: pressed in order, released in reverse (e.g. Alt_L, v)
    async combo(...keyvals) {
        await shell(`const C = imports.gi.Clutter, t = () => imports.gi.GLib.get_monotonic_time();
            ${KBD}
            const keys = ${JSON.stringify(keyvals)};
            for (const k of keys) globalThis.__stageKbd.notify_keyval(t(), k, C.KeyState.PRESSED);
            for (const k of [...keys].reverse()) globalThis.__stageKbd.notify_keyval(t() + 1000, k, C.KeyState.RELEASED);`);
    },
};

export const KEY = {Escape: 0xff1b, Return: 0xff0d, Alt: 0xffe9, Super: 0xffeb, v: 0x076, s: 0x073, Down: 0xff54, Up: 0xff52,
    BackSpace: 0xff08, grave: 0x060, Shift: 0xffe1, Tab: 0xff09, Left: 0xff51, Right: 0xff53, F6: 0xffc3};
