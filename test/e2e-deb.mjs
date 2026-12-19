// The stage-os .deb's per-user switch-on (usr/libexec/stage-os/enable-once, started at log-in by
// /etc/xdg/autostart/stage-os.desktop), run inside the headless session (its own HOME, dconf and bus), taken
// from the built .deb itself: on once at a first log-in; a user who had switched Stage OS off stays off; after that it
// does nothing, so the Extensions app decides. It writes only ~/.local/state/stage-os/switched-on-once.
// Run: node test/e2e-deb.mjs   (after tools/deb.sh)
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import * as S from './session.mjs';

const UUID = 'stage-world@invoxity.com';
const VER = JSON.parse(readFileSync(join(S.ROOT, 'extension/metadata.json'), 'utf8'))['version-name'];
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
const inside = (...cmd) => execFileSync(join(S.ROOT, 'tools/nested.sh'), ['run', ...cmd], {cwd: S.ROOT, encoding: 'utf8'});
const state = () => S.shell(`return Main.extensionManager.lookup('${UUID}').state`);
const lists = () => inside('gsettings', 'get', 'org.gnome.shell', 'enabled-extensions') + inside('gsettings', 'get', 'org.gnome.shell', 'disabled-extensions');
try {
    const x = mkdtempSync(join(tmpdir(), 'stage-deb-'));
    execFileSync('dpkg-deb', ['-x', join(S.ROOT, `output/release/stage-os_${VER}_all.deb`), x]);
    const ONCE = join(x, 'usr/libexec/stage-os/enable-once');
    S.start();
    await S.waitFor(async () => (await state()) === 1, {timeout: 20000, what: 'Stage OS on'});
    const home = inside('sh', '-c', 'echo "$HOME|$DBUS_SESSION_BUS_ADDRESS"').trim();
    if (!home.startsWith(S.RUN) || home.endsWith('|')) throw new Error(`not the headless session: ${home}`);
    const MARK = '.local/state/stage-os/switched-on-once';
    const mark = () => inside('sh', '-c', `[ -e "$HOME/${MARK}" ] && echo yes || echo no`).trim() === 'yes';
    const config = () => inside('sh', '-c', 'find "$HOME/.config" -newer "$HOME/.local" 2>/dev/null | grep -v dconf | wc -l').trim();

    await check('a user who had switched Stage OS off: left off, and never asked again', async () => {
        inside('gnome-extensions', 'disable', UUID);
        await S.waitFor(async () => (await state()) === 2, {what: 'off', timeout: 20000});
        inside(ONCE);
        await S.sleep(1500);
        assert((await state()) === 2 && mark(), JSON.stringify({state: await state(), mark: mark(), lists: lists()}));
    });
    await check('a first log-in: Stage OS switches on, once', async () => {
        inside('rm', '-f', `${home.split('|')[0]}/${MARK}`);
        inside('gsettings', 'set', 'org.gnome.shell', 'disabled-extensions', '[]');
        await S.waitFor(async () => (await state()) !== 1, {what: 'still off', timeout: 5000});
        inside(ONCE);
        await S.waitFor(async () => (await state()) === 1, {what: 'on', timeout: 20000});
        assert(mark() && lists().includes(UUID), lists());
    });
    await check('switched off later in the Extensions app: the next log-in leaves it off', async () => {
        inside('gnome-extensions', 'disable', UUID);
        await S.waitFor(async () => (await state()) === 2, {what: 'off', timeout: 20000});
        inside(ONCE);
        await S.sleep(1500);
        assert((await state()) === 2, `state ${await state()}`);
    });
    await check('nothing written in ~/.config but GNOME\'s own settings', async () => {
        assert(config() === '0', `${config()} files`);
    });
} finally {
    S.stop?.();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
