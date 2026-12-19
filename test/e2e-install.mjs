// tools/install.sh, end to end in the headless GNOME Shell: an extension once switched off with
// `gnome-extensions disable` sits in GNOME's disabled-extensions, which wins over enabled-extensions. install.sh
// must take it out of the one, put it in the other and, with the shell running, switch it on at once.
//
// Safety: install.sh runs only inside the headless session (tools/nested.sh run: its own HOME, extensions folder,
// dconf and session bus), checked before it runs. the owner's real desktop is never touched.
// Run: node test/e2e-install.mjs [--keep]
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';

import * as S from './session.mjs';

const UUID = 'stage-world@invoxity.com';
const keep = process.argv.includes('--keep');
let passed = 0, failed = 0;
async function check(name, fn) {
    try {
        await fn();
        passed++;
        console.log(`ok   ${name}`);
    } catch (e) {
        failed++;
        console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').join('\n     ')}`);
    }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const inside = (...cmd) => execFileSync(join(S.ROOT, 'tools/nested.sh'), ['run', ...cmd], {cwd: S.ROOT, encoding: 'utf8'});
const lists = () => ({
    enabled: inside('gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'),
    disabled: inside('gsettings', 'get', 'org.gnome.shell', 'disabled-extensions'),
});
const state = () => S.shell(`return Main.extensionManager.lookup('${UUID}').state`);

async function main() {
    S.start();
    await S.waitFor(() => S.shell(`return !!Main.extensionManager.lookup('${UUID}')?.stateObj?.takeover?.applied`),
        {timeout: 20000, what: 'Stage OS on'});

    // never the real desktop: the headless session's HOME and bus
    const home = inside('sh', '-c', 'echo "$HOME|$DBUS_SESSION_BUS_ADDRESS"').trim();
    if (!home.startsWith(S.RUN) || home.endsWith('|')) throw new Error(`not the headless session: ${home}`);

    await check('switched off as the Extensions app and uninstall.sh do: GNOME puts it in disabled-extensions', async () => {
        inside('gnome-extensions', 'disable', UUID);
        await S.waitFor(async () => (await state()) === 2, {what: 'off', timeout: 20000});
        const l = lists();
        assert(l.disabled.includes(UUID) && !l.enabled.includes(UUID), JSON.stringify(l));
    });

    await check('install.sh: out of disabled-extensions, into enabled-extensions, on at once with the shell running', async () => {
        const out = inside(join(S.ROOT, 'tools/install.sh'), '--real-desktop');
        const l = lists();
        assert(!l.disabled.includes(UUID) && l.enabled.includes(UUID), JSON.stringify(l));
        await S.waitFor(async () => (await state()) === 1, {what: 'on again', timeout: 20000});
        await S.waitFor(() => S.shell(`return !!Main.extensionManager.lookup('${UUID}').stateObj?.takeover?.applied`),
            {what: 'Stage OS the desktop again', timeout: 20000});
        assert(/on now: Stage OS is your desktop/.test(out) && !/press Super/i.test(out), out);
    });

    await check('install.sh again while on: the lists stay as they are (no second entry)', async () => {
        inside(join(S.ROOT, 'tools/install.sh'), '--real-desktop');
        const l = lists();
        assert(l.enabled.split(UUID).length === 2 && !l.disabled.includes(UUID), JSON.stringify(l));
        assert((await state()) === 1, 'not on');
    });

    // install.sh put a copy where the headless session links the worktree's extension: the link back
    // (tools/nested.sh does it too at every start)
    inside('sh', '-c', `d="$XDG_DATA_HOME/gnome-shell/extensions/${UUID}"; rm -rf "$d"; ln -s '${join(S.ROOT, 'extension')}' "$d"`);
    console.log(`\n${passed} passed, ${failed} failed`);
    if (!keep) S.stop();
    process.exit(failed ? 1 : 0);
}

main().catch(e => {
    console.error(e);
    if (!keep) S.stop();
    process.exit(2);
});
