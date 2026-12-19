// The template's modes, "Not usual", per-app volume and GNOME's world clocks and weather in Now, end to end in the
// headless GNOME Shell with real clicks: Meeting, Presenting, Travel and Sleep with the switches they set and put
// back (also over off and on), Now's "Not usual" with Set back and Keep as usual, the apps playing sound with their
// sliders and mute, and the clocks and weather under Month.
//
// Safety: only the headless session's own settings change (its own HOME and dconf). The power mode, Bluetooth,
// Wi-Fi, brightness and the sound are the system's (or not there headless): they are recorders here, and the
// extension itself refuses to write the system's ones in the headless session.
// Run: node test/e2e-modes.mjs [--keep]
import * as S from './session.mjs';

const UUID = 'stage-world@invoxity.com';
const keep = process.argv.includes('--keep');
let passed = 0, failed = 0;
async function check(name, fn) {
    try {
        await sh(`E.world?.closeNow(); E.composer?.close(); E.takeover?.now?.button?.menu.close(); return 1`).catch(() => {});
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
    const F = E?.focus, P = E?.takeover?.now?.button?.panel;
    const G = id => new imports.gi.Gio.Settings({schema_id: id});
    const rect = a => { const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
        return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h),
            cx: Math.round(x + w / 2), cy: Math.round(y + h / 2)}; };
    // recorders for the switches that are the system's (or not there headless)
    const recorder = (name, start) => { globalThis.__sw ??= {}; globalThis.__sw[name] = {value: start, writes: []};
        return {read: () => globalThis.__sw[name].value, write: v => { globalThis.__sw[name].value = v; globalThis.__sw[name].writes.push(v); },
            want: F.switches[name].want}; };
`;
const sh = body => S.shell(`${PRE} ${body}`);
const RECORD = `for (const [k, v] of [['power', 'balanced'], ['bluetooth', true], ['brightness', 0.8], ['volume', 0.7],
        ['muted', false], ['micMuted', true]]) F.switches[k] = recorder(k, v); return 1`;
const state = () => sh(`return {mode: F.mode, chip: E.focusChip.visible ? E.focusChip.text.text : null,
    banners: G('org.gnome.desktop.notifications').get_boolean('show-banners'),
    dark: G('org.gnome.desktop.interface').get_string('color-scheme'),
    night: G('org.gnome.settings-daemon.plugins.color').get_boolean('night-light-enabled'),
    idle: G('org.gnome.desktop.session').get_uint('idle-delay'),
    sw: Object.fromEntries(Object.entries(globalThis.__sw ?? {}).map(([k, v]) => [k, v.value]))}`);

// Now open, and open again if a theme rebuild (blur-my-shell, user-theme beside the owner's) closed it
const openNow = () => S.waitFor(() => sh(`const m = E.takeover.now.button.menu;
    if (!m.isOpen) { m.open(); await sleep(600); } return m.isOpen && Main.modalCount > 0`), {what: 'Now open', timeout: 15000});

async function main() {
    S.start();
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.focus)`), {timeout: 20000, what: 'Stage OS on'});
    S.launch('gnome-clocks');
    await S.waitFor(() => sh(`return global.get_window_actors().some(a => a.meta_window.get_title() === 'Clocks')`),
        {timeout: 15000, what: 'Clocks open'});
    // the session starts with Dark Style on (tools/nested.sh); these checks begin from GNOME's default
    await sh(`G('org.gnome.desktop.interface').set_string('color-scheme', 'default'); return 1`).catch(async () =>
        sh(`new imports.gi.Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_string('color-scheme', 'default'); return 1`));
    await S.sleep(300);
    await sh(RECORD);
    const before = await state();

    await check('Now has the template\'s modes; Sleep (Night) turns on dark style and night light, and off puts them back', async () => {
        assert(before.dark === 'default' && !before.night, JSON.stringify(before));
        await openNow();
        const selector=await sh('return rect(P.modeMore)');await S.input.click(selector.cx,selector.cy);await S.sleep(300);
        const b = await sh(`return Object.fromEntries(P.modeButtons.map(b => [b.focusMode, rect(b)]))`);
        assert(Object.keys(b).join() === 'off,dnd,work,meeting,presenting,travel,sleep,prayer', Object.keys(b).join());
        await S.input.click(b.sleep.cx, b.sleep.cy);
        const s = await S.waitFor(async () => {
            const x = await state();
            return x.mode === 'sleep' ? x : null;
        }, {what: 'Sleep on'});
        assert(s.dark === 'prefer-dark' && s.night && !s.banners && s.sw.volume === 0.25, JSON.stringify(s));
        S.screenshot('modes-now');
        const off=await sh('return rect(P.modeButtons.find(b=>b.focusMode==="off"))');await S.input.click(off.cx,off.cy);
        const o = await S.waitFor(async () => {
            const x = await state();
            return x.mode === 'off' ? x : null;
        }, {what: 'off'});
        assert(o.dark === 'default' && !o.night && o.banners && o.sw.volume === 0.7, JSON.stringify(o));
    });

    await check('Meeting: an hour, microphone and sound on, sound at 50 %; then back', async () => {
        await sh(`F.set('meeting'); return 1`);
        const s = await state();
        assert(s.chip === 'Meeting · 60 min' && !s.banners && s.sw.micMuted === false && s.sw.volume === 0.5, JSON.stringify(s));
        await sh(`F.set('off'); return 1`);
        const o = await state();
        assert(o.sw.micMuted === true && o.sw.volume === 0.7, JSON.stringify(o));
    });

    await check('Presenting: the screen stays on, full bright, night light off; Travel: banners as usual, power saver, dimmer, Bluetooth off', async () => {
        await sh(`G('org.gnome.settings-daemon.plugins.color').set_boolean('night-light-enabled', true); F.set('presenting'); return 1`);
        let s = await state();
        assert(s.idle === 0 && s.sw.brightness === 1 && !s.night && !s.banners, JSON.stringify(s));
        // one mode to the next: Presenting's switches go back first
        await sh(`F.set('travel'); return 1`);
        s = await state();
        assert(s.idle === before.idle && s.night && s.banners && s.sw.power === 'power-saver' && s.sw.brightness === 0.6
            && s.sw.bluetooth === false && s.chip === 'Travel', JSON.stringify(s));
        await sh(`F.set('off'); G('org.gnome.settings-daemon.plugins.color').set_boolean('night-light-enabled', false); return 1`);
        s = await state();
        assert(s.sw.power === 'balanced' && s.sw.bluetooth === true && s.sw.brightness === 0.8, JSON.stringify(s));
    });

    await check('off with Sleep on: dark style and night light back as they were; on again: Sleep sets them again', async () => {
        await sh(`F.set('sleep'); return 1`);
        const r = await sh(`Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100); await sleep(300);
            const off = {dark: G('org.gnome.desktop.interface').get_string('color-scheme'),
                night: G('org.gnome.settings-daemon.plugins.color').get_boolean('night-light-enabled')};
            Main.extensionManager.enableExtension('${UUID}');
            for (let i = 0; i < 50 && !Main.extensionManager.lookup('${UUID}').stateObj.focus; i++) await sleep(200);
            await sleep(300);
            const F2 = Main.extensionManager.lookup('${UUID}').stateObj.focus;
            const on = {mode: F2.mode, dark: G('org.gnome.desktop.interface').get_string('color-scheme'),
                night: G('org.gnome.settings-daemon.plugins.color').get_boolean('night-light-enabled')};
            F2.set('off');
            return {off, on, after: G('org.gnome.desktop.interface').get_string('color-scheme')}`);
        assert(r.off.dark === 'default' && !r.off.night, `off: ${JSON.stringify(r)}`);
        assert(r.on.mode === 'sleep' && r.on.dark === 'prefer-dark' && r.on.night, `on: ${JSON.stringify(r)}`);
        assert(r.after === 'default', JSON.stringify(r));
        await sh(RECORD);
    });

    await check('Not usual: only what differs, with Set back and Keep as usual (real clicks)', async () => {
        // the usual state, and Wi-Fi and Bluetooth as recorders (the system's)
        await sh(`const N = P.notUsual;
            globalThis.__k = {wifi: false, bluetooth: true, airplane: false};
            for (const k of Object.keys(globalThis.__k)) N.knobs[k] = {read: () => globalThis.__k[k], write: v => { globalThis.__k[k] = v; }};
            E._settings.set_string('usual', JSON.stringify({wifi: true, airplane: false, bluetooth: true, nightLight: false, dark: false}));
            G('org.gnome.desktop.interface').set_string('color-scheme', 'prefer-dark');
            // beside extensions that rebuild on a theme change (blur-my-shell, user-theme) popups close then
            await sleep(1500); return 1`);
        await openNow();
        let rows = await sh(`return P.notUsual.visible ? P.notUsual.rows.map(r => r.line) : []`);
        assert(JSON.stringify(rows) === JSON.stringify(['Wi-Fi off · usually on', 'Dark style on · usually off']), JSON.stringify(rows));
        S.screenshot('modes-usual');
        const btn = await sh(`const kids = P.notUsual._list.get_children();
            return {back: rect(kids.find(r => r.knob === 'wifi').back)}`);
        await S.input.click(btn.back.cx, btn.back.cy);
        await S.waitFor(() => sh(`return globalThis.__k.wifi === true && P.notUsual.rows.length === 1`), {what: 'Wi-Fi set back'});
        const keepAt = await sh(`return rect(P.notUsual._list.get_children().find(r => r.knob === 'dark').keep)`);
        await S.input.click(keepAt.cx, keepAt.cy);
        await S.waitFor(() => sh(`return JSON.parse(E._settings.get_string('usual')).dark === true`), {what: 'dark kept as usual'});
        rows = await sh(`return P.notUsual.visible ? P.notUsual.rows.map(r => r.line) : []`);
        assert(!rows.length, JSON.stringify(rows));
        // a mode's own switch is not "not usual"; turned back by hand it is, as the mode's
        await sh(`E.takeover.now.button.menu.close(); E._settings.set_string('usual', JSON.stringify({nightLight: false, dark: true}));
            F.set('sleep'); return 1`);
        await sh(`G('org.gnome.settings-daemon.plugins.color').set_boolean('night-light-enabled', false); await sleep(200);
            E.takeover.now.button.menu.open(); await sleep(400); return 1`);
        rows = await sh(`return P.notUsual.rows.map(r => r.line)`);
        assert(JSON.stringify(rows) === JSON.stringify(['Night Light off · Sleep has it on']), JSON.stringify(rows));
        await sh(`E.takeover.now.button.menu.close(); F.set('off'); G('org.gnome.desktop.interface').set_string('color-scheme', 'default'); return 1`);
    });

    await check('apps playing sound: each with its slider and mute, set on the app\'s own stream', async () => {
        // the headless session has no sound server: a recorded mixer with two apps and the event sounds
        await sh(`const max = 65536; const mk = (id, app, name, vol) => ({id, app, name, volume: vol, is_muted: false,
                pushes: 0, _h: [], get_id() { return this.id; }, get_application_id() { return this.app; },
                get_name() { return this.name; }, get_description() { return ''; }, get_icon_name() { return ''; },
                push_volume() { this.pushes++; }, change_is_muted(m) { this.is_muted = m; this._h.forEach(([s, f]) => s === 'notify::is-muted' && f()); },
                connect(s, f) { this._h.push([s, f]); return this._h.length; }, disconnect() {}});
            const ev = mk(9, '', 'Event sounds', max);
            globalThis.__streams = [mk(1, 'firefox', 'Firefox', max / 2), mk(2, 'spotify', 'Spotify', max), ev];
            P.appVolumes.control = {get_sink_inputs: () => globalThis.__streams, get_vol_max_norm: () => max,
                get_event_sink_input: () => ev, connect: () => 1, disconnect() {}};
            E.takeover.now.button.menu.open(); await sleep(600);
            // Now's controls scroll: below GNOME's grid (taller beside other extensions' toggles) it may be out of view
            const AU = await import('resource:///org/gnome/shell/misc/animationUtils.js');
            AU.ensureActorVisibleInScrollView(P.sideScroll, P.appVolumes); await sleep(400); return 1`);
        const rows = await sh(`return P.appVolumes.visible ? P.appVolumes.rows.map(r => ({name: r.appName, v: r.slider.value,
            slider: rect(r.slider), mute: rect(r.mute)})) : []`);
        assert(rows.map(r => r.name).join() === 'Firefox,Spotify' && rows[0].v === 0.5, JSON.stringify(rows));
        S.screenshot('modes-apps');
        // a click at the slider's right end: Firefox to (nearly) 100 %
        await S.input.click(rows[0].slider.x + rows[0].slider.w - 4, rows[0].slider.cy);
        await S.waitFor(() => sh(`const s = globalThis.__streams[0]; return s.volume > 60000 && s.pushes > 0`), {what: 'Firefox louder'});
        await S.input.click(rows[1].mute.cx, rows[1].mute.cy);
        await S.waitFor(() => sh(`return globalThis.__streams[1].is_muted`), {what: 'Spotify muted'});
        const after = await sh(`return P.appVolumes.rows[1].slider.value`);
        assert(after === 0, `the muted app's slider: ${after}`);
    });

    await check('GNOME\'s world clocks and weather stay in GNOME\'s calendar (no calendar in Now since design C), on and off', async () => {
        const r = await sh(`const dm = Main.panel.statusArea.dateMenu;
            const inNow = [dm._eventsItem, dm._clocksItem, dm._weatherItem].map(i => P.contains(i));
            Main.extensionManager.disableExtension('${UUID}'); for (let i = 0; i < 150 && Main.extensionManager.lookup('${UUID}').state !== 2; i++) await sleep(100); await sleep(300);
            const back = [dm._clocksItem, dm._weatherItem].map(i => i.get_parent() === dm._eventsItem.get_parent() && !!i.get_parent());
            Main.extensionManager.enableExtension('${UUID}');
            for (let i = 0; i < 50 && !Main.extensionManager.lookup('${UUID}').stateObj.takeover?.applied; i++) await sleep(200);
            return {inNow, back}`);
        assert(!r.inNow.some(Boolean) && r.back.every(Boolean), JSON.stringify(r));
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
