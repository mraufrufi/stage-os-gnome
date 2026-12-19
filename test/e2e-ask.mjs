// Asking and hearing Mantiq in Stage OS, end to end in the headless GNOME Shell with real keys and clicks: the
// composer's Ask Mantiq sends the owner's words to the Stage (/say as screen stage-os), the answer shows at the world's
// centre and is spoken with the Stage's voice (/tts per sentence, played at its rate), only on the screen that
// asked; the microphone sends his voice to the Stage's speech recognition (/stt) and asks with what it heard.
//
// Safety: a fake Stage (test/fake-stage.mjs, port 18796), never the real one. The headless session has no
// microphone or speakers: the recording is given (one second of PCM) and the player records what it would play;
// one clip goes through the real player (GStreamer) to show it ends cleanly without a sound device.
// Run: node test/e2e-ask.mjs [--keep]
import * as S from './session.mjs';
import {mkdirSync, utimesSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

import {startFakeStage} from './fake-stage.mjs';
import {png} from './png.mjs';

const UUID = 'stage-world@invoxity.com';
const keep = process.argv.includes('--keep');
const {KEY} = S;
let passed = 0, failed = 0;
async function check(name, fn) {
    try {
        await sh(`E.world?.closeNow(); E.composer?.close(); return 1`).catch(() => {});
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
    const W = E?.world;
    const rect = a => { const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
        return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h),
            cx: Math.round(x + w / 2), cy: Math.round(y + h / 2)}; };
`;
const sh = (body, timeout) => S.shell(`${PRE} ${body}`, timeout);
const answer = () => sh(`const a = W.answer; return W._answer.visible && a ? {asked: W._answerAsked.text, say: W._answerSay.text,
    details: (a.details ?? []).join(' | '), waiting: !!a.waiting} : null`);
const posts = (fake, path) => fake.posts.filter(p => p.path === path);

async function main() {
    const fake = await startFakeStage();
    let clip = 0;
    fake.answers['/tts'] = () => ({src: `/media/tts-${++clip}.wav`});
    fake.answers['/stt'] = () => ({text: 'call Ali at five', seconds: 1});
    let up = 0;
    fake.answers['/upload'] = (body, q) => ({path: `/home/sam/Invo-Services/Assistant/stage/uploads/${++up}-${q.get('name')}`, name: q.get('name')});
    fake.set({cards: [], decisions: [], tts: true});
    S.start();
    await S.waitFor(() => sh(`return !!(E?.takeover?.applied && E.stage?.online && E.voice && E.mic)`), {timeout: 20000, what: 'Stage OS on the fake Stage'});
    S.launch('gnome-clocks');
    await S.waitFor(() => sh(`return global.get_window_actors().some(a => a.meta_window.get_title() === 'Clocks')`),
        {timeout: 15000, what: 'Clocks open'});
    await sh(`globalThis.__played = []; E.voice.play = async uri => { globalThis.__played.push(uri); }; return 1`);

    await check('the composer\'s Ask Mantiq sends the owner\'s words: /say {text, client: stage-os}; the world shows the question', async () => {
        await sh(`E.composer.open('', 'bar'); return 1`);
        await S.sleep(200);
        await S.input.type('what time is it in Lahore');
        await S.waitFor(() => sh(`return E.composer.text === 'what time is it in Lahore' && E.composer.rows.some(r => r.kind === 'ask')`),
            {what: 'the Ask Mantiq row'});
        await sh(`const i = E.composer.rows.findIndex(r => r.kind === 'ask'); E.composer._sel = i; E.composer._paint?.(); return 1`);
        await S.input.key(KEY.Return);
        const say = await S.waitFor(() => posts(fake, '/say')[0] ?? null, {what: '/say'});
        assert(say.ok && say.body.text === 'what time is it in Lahore' && say.body.client === 'stage-os', JSON.stringify(say));
        const a = await S.waitFor(() => answer(), {what: 'the question at the centre'});
        assert(a.waiting && a.asked === '“what time is it in Lahore”' && /thinking/.test(a.say), JSON.stringify(a));
        await S.waitFor(() => sh(`return W.state === 'open'`), {what: 'the world open'});
    });

    await check('the answer shows at the world\'s centre and is spoken with the Stage\'s voice: /tts per sentence, played in order', async () => {
        await sh(`W.open(); W.showAnswer({asked: 'what time is it in Lahore', waiting: true}); await sleep(400); return 1`);
        fake.event('answer', {asked: 'what time is it in Lahore', say: 'It is three in Lahore. Shall I call Ali?',
            details: ['Lahore: 15:02', 'Ali is free until four'], client: 'stage-os', at: Date.now()});
        const a = await S.waitFor(async () => {
            const x = await answer();
            return x && !x.waiting ? x : null;
        }, {what: 'the answer'});
        assert(a.say === 'It is three in Lahore. Shall I call Ali?' && /Ali is free until four/.test(a.details), JSON.stringify(a));
        const played = await S.waitFor(async () => {
            const x = await sh(`return globalThis.__played`);
            return x.length === 2 ? x : null;
        }, {what: 'two clips played'});
        const tts = posts(fake, '/tts').map(p => p.body.text);
        assert(JSON.stringify(tts) === JSON.stringify(['It is three in Lahore.', 'Shall I call Ali?']), JSON.stringify(tts));
        assert(played[0] === 'http://127.0.0.1:18796/media/tts-1.wav' && played[1] === 'http://127.0.0.1:18796/media/tts-2.wav',
            JSON.stringify(played));
        S.screenshot('ask-answer');
    });

    await check('an answer for another screen (the phone) is neither shown nor spoken here; a quiet one is shown, not spoken', async () => {
        await sh(`globalThis.__played = []; W.open(); W.showAnswer(null); await sleep(300); return 1`);
        const before = posts(fake, '/tts').length;
        fake.event('answer', {asked: 'x', say: 'For the phone.', client: 'phone-1', at: Date.now()});
        await S.sleep(800);
        assert(!(await answer()) && posts(fake, '/tts').length === before, 'the phone\'s answer came here');
        fake.event('answer', {asked: 'y', say: 'Done quietly.', client: 'stage-os', quiet: true, at: Date.now()});
        const a = await S.waitFor(() => answer(), {what: 'the quiet answer'});
        await S.sleep(600);
        assert(a.say === 'Done quietly.' && posts(fake, '/tts').length === before, JSON.stringify(a));
    });

    await check('with the Stage\'s voice off (tts false), answers are shown, not spoken', async () => {
        fake.set({tts: false});
        await S.waitFor(() => sh(`return E.stage.summary.snap.tts === false`), {what: 'the voice off'});
        await sh(`W.open(); await sleep(300); return 1`);
        const before = posts(fake, '/tts').length;
        fake.event('answer', {asked: 'z', say: 'Silent answer.', client: 'stage-os', at: Date.now()});
        await S.waitFor(async () => (await answer())?.say === 'Silent answer.', {what: 'the answer'});
        await S.sleep(600);
        assert(posts(fake, '/tts').length === before, 'spoken with the voice off');
        fake.set({tts: true});
    });

    await check('as the Stage\'s main screen: its alerts and notices marked stageOs are spoken here, once, at the owner\'s rate', async () => {
        await sh(`globalThis.__played = []; E.voice.spoken = []; return 1`);
        fake.set({tts: true, voice: {name: '__natural', rate: 1.2}});
        await S.waitFor(() => sh(`return E.stage.summary.snap.voice?.rate === 1.2`), {what: 'the voice settings'});
        fake.event('alert', {title: 'Call Ali', text: 'Reminder: Call Ali', stageOs: true});
        fake.event('notice', {text: 'Back online.', quiet: false, stageOs: true, at: Date.now()});
        fake.event('notice', {text: 'Quiet one.', quiet: true, stageOs: true, at: Date.now()});
        fake.event('notice', {text: 'Not mine.', at: Date.now()});
        const spoken = await S.waitFor(async () => {
            const x = await sh(`return E.voice.spoken`);
            return x.length >= 2 ? x : null;
        }, {what: 'spoken'});
        await S.sleep(600);
        const all = await sh(`return {spoken: E.voice.spoken, rate: E.voice.rate}`);
        assert(JSON.stringify(all.spoken) === JSON.stringify(['Reminder.', 'Call Ali', 'Back online.']) && all.rate === 1.2, JSON.stringify(all));
        fake.set({voice: {name: '__natural', rate: 1.05}});
    });

    await check('a picture for Mantiq: Ctrl+V pastes the clipboard\'s image (uploaded as the page does), × takes it off, Enter sends it with the words', async () => {
        const pic = png(8, 6);
        await sh(`globalThis.__played = []; const GLib = imports.gi.GLib, St = imports.gi.St;
            St.Clipboard.get_default().set_content(St.ClipboardType.CLIPBOARD, 'image/png',
                new GLib.Bytes(Uint8Array.from(${JSON.stringify([...pic])}))); await sleep(300);
            E.composer.open('', 'bar'); await sleep(400); return 1`);
        const paste = async () => {
            await S.input.down(0xffe3);   // Control
            await S.input.key(0x076);     // v
            await S.input.up(0xffe3);
        };
        await paste();
        const u = await S.waitFor(() => fake.posts.filter(p => p.path === '/upload')[0] ?? null, {what: '/upload'});
        assert(u.ok && /^name=pasted-\d{6}\.png$/.test(u.query) && u.type === 'application/octet-stream' && u.body.length === pic.length,
            JSON.stringify({...u, body: u.body?.length}));
        await S.waitFor(() => sh(`return E.composer.attachments.length === 1 && E.composer._attachBox.visible`), {what: 'the thumbnail'});
        S.screenshot('ask-attach');
        // × takes it off; pasted again, then words and Enter send them together
        const x = await sh(`return rect(E.composer._attachBox.get_first_child().removeButton)`);
        await S.input.click(x.cx, x.cy);
        await S.waitFor(() => sh(`return E.composer.attachments.length === 0 && !E.composer._attachBox.visible`), {what: 'taken off'});
        await paste();
        await S.waitFor(() => sh(`return E.composer.attachments.length === 1`), {what: 'pasted again'});
        await S.input.type('the Now panel is not good');
        await S.waitFor(() => sh(`return E.composer.text === 'the Now panel is not good'`), {what: 'the words'});
        await S.input.key(KEY.Return);
        const say = await S.waitFor(() => fake.posts.find(p => p.path === '/say' && /Attached files/.test(p.body.text)) ?? null, {what: '/say with the picture'});
        const u2 = fake.posts.filter(p => p.path === '/upload')[1];
        assert(say.body.text === `the Now panel is not good\n\n[Attached files: /home/sam/Invo-Services/Assistant/stage/uploads/2-${u2.query.slice(5)}]`
            && say.body.client === 'stage-os', JSON.stringify(say.body));
        const a = await S.waitFor(() => answer(), {what: 'the question at the centre'});
        assert(/📎 pasted-/.test(a.asked) && (await sh(`return E.composer.attachments.length`)) === 0, JSON.stringify(a));
    });

    await check('"Attach the last screenshot" takes the newest picture in Screenshots; Enter with no words sends "Take a look at this."', async () => {
        const dir = await sh(`const d = imports.gi.GLib.build_filenamev([imports.gi.GLib.get_home_dir(), 'Pictures', 'Screenshots']);
            imports.gi.GLib.mkdir_with_parents(d, 0o755); E.attach.screenshots = d; return d`);
        writeFileSync(join(dir, 'Screenshot From 2026-12-03 08-00-00.png'), png(4, 4, [10, 10, 200]));
        writeFileSync(join(dir, 'Screenshot From 2026-12-03 09-07-30.png'), png(6, 4, [10, 200, 10]));
        utimesSync(join(dir, 'Screenshot From 2026-12-03 08-00-00.png'), new Date(Date.now() - 3600e3), new Date(Date.now() - 3600e3));
        const before = fake.posts.filter(p => p.path === '/upload').length;
        await sh(`E.composer.open('', 'bar'); await sleep(300); return 1`);
        await S.input.type('attach screenshot');
        await S.waitFor(() => sh(`return E.composer.rows[0]?.id === 'attach-shot'`), {what: 'the attach row'});
        // a click on the row (Enter would ask Mantiq the words, as for every action that is not a top hit)
        const row = await sh(`return rect(E.composer._list.get_children().find(b => b._index === 0) ?? E.composer._list.get_first_child())`);
        await S.input.click(row.cx, row.cy);
        const u = await S.waitFor(() => fake.posts.filter(p => p.path === '/upload')[before] ?? null, {what: '/upload of the screenshot'});
        assert(decodeURIComponent(u.query.slice(5)) === 'Screenshot From 2026-12-03 09-07-30.png', u.query);
        await S.waitFor(() => sh(`return E.composer.isOpen && E.composer.attachments.length === 1`), {what: 'the thumbnail in the composer'});
        await S.input.key(KEY.Return);
        const say = await S.waitFor(() => fake.posts.find(p => p.path === '/say' && /Take a look at this/.test(p.body.text)) ?? null, {what: '/say'});
        assert(/^Take a look at this\.\n\n\[Attached files: .*Screenshot From 2026-12-03 09-07-30\.png\]$/.test(say.body.text), say.body.text);
    });

    await check('the mic (real clicks): the bar\'s field becomes the recording strip (sound, words heard so far, time, Done); the Stage hears the recording (/stt, raw 16 kHz PCM) and Mantiq is asked what it heard', async () => {
        await sh(`E.mic.recorder = {start: async () => { globalThis.__rec = true; }, stop: async () => new Uint8Array(32000)};
            E.mic.levelOf = () => 0.6; E.mic.partialOf = async () => 'call Ali at'; return 1`);
        const mic = await sh(`return rect(E.takeover.bar.ask.mic)`);
        await S.input.click(mic.cx, mic.cy);
        await S.waitFor(() => sh(`return E.mic.listening && globalThis.__rec && E.composer.isOpen`), {what: 'listening in the bar'});
        await S.waitFor(() => sh(`return E.composer._recWords.text.includes('Ali')`), {what: 'the words heard so far', timeout: 5000});
        const l = await sh(`const C = E.composer, F = E.takeover.bar.ask; return {rec: C._rec.visible, field: C._inline.visible,
            words: C._recWords.text, time: C._recTime.text, levels: C._recLevels.filter(v => v > 0).length,
            r: rect(C._rec), f: rect(F), rw: C._rec.width, pw: C._rec.get_preferred_width(-1)}`);
        assert(l.rec && !l.field && l.words === 'call Ali at…' && /^0:0\d$/.test(l.time) && l.levels > 3
            && Math.abs(l.r.y + l.r.h - (l.f.y + l.f.h)) <= 1 && Math.abs(l.r.w - l.f.w) <= 1, JSON.stringify(l));
        S.screenshot('ask-listening');
        // Done sends what was heard; the field is the bar's again
        const done = await sh(`return rect(E.composer._recDone)`);
        await S.input.click(done.cx, done.cy);
        const stt = await S.waitFor(() => posts(fake, '/stt').find(p => p.body.length === 32000) ?? null, {what: '/stt'});
        assert(stt.ok && stt.query === 'lang=en&hint=Mantiq' && stt.type === 'application/octet-stream',
            JSON.stringify({...stt, body: stt.body?.length}));
        const say = await S.waitFor(() => posts(fake, '/say').find(p => p.body.text === 'call Ali at five') ?? null, {what: '/say of what was heard'});
        assert(say.body.client === 'stage-os', JSON.stringify(say));
        await S.waitFor(() => sh(`return !E.composer.isOpen`), {what: 'the field back to the bar'});
        await sh(`E.mic.levelOf = null; E.mic.partialOf = null; return 1`);
    });

    await check('× while listening: nothing is sent, the mic is off; the first Esc stops it too', async () => {
        await sh(`E.mic.recorder = {start: async () => {}, stop: async () => new Uint8Array(32000)}; return 1`);
        const n = posts(fake, '/stt').length;
        await sh(`E.composer.talk(); await sleep(500); return 1`);
        const stop = await sh(`return rect(E.composer._rec.get_children().find(c => c.has_style_class_name('stage-rec-cancel')))`);
        await S.input.click(stop.cx, stop.cy);
        await S.sleep(400);
        assert(await sh(`return !E.mic.listening && E.composer.isOpen && !E.composer._rec.visible && E.composer._inline.visible`), 'x did not stop the mic');
        await sh(`E.composer._talkToggle(); await sleep(400); return E.mic.listening`);
        await S.input.key(0xff1b);
        await S.sleep(300);
        assert(await sh(`return !E.mic.listening && E.composer.isOpen`), 'Esc did not stop the mic first');
        await S.input.key(0xff1b);
        await S.sleep(300);
        assert(await sh(`return !E.composer.isOpen`), 'the next Esc did not close it');
        assert(posts(fake, '/stt').length === n, 'something went to /stt');
    });

    await check('typing in the bar\'s field: one line fills the field; it grows upward only when the words wrap', async () => {
        await sh(`E.composer.open('', 'bar'); await sleep(300); return 1`);
        const one = await sh(`const C = E.composer; C.text = 'open my notes'; await sleep(300);
            return {b: rect(C._inline), f: rect(E.takeover.bar.ask), q: C._entry.get_parent() === C._inlineSlot}`);
        assert(one.q && Math.abs(one.b.h - one.f.h) <= 1 && Math.abs(one.b.y - one.f.y) <= 1 && Math.abs(one.b.w - one.f.w) <= 1, JSON.stringify(one));
        const two = await sh(`const C = E.composer; C.text = 'please look through the notes I wrote this morning about the funding call and tell me which three points matter most'; await sleep(300);
            return {b: rect(C._inline), f: rect(E.takeover.bar.ask), ph: C._inline.get_preferred_height(580), eh: C._entry.get_preferred_height(400),
                th: C._entry.clutter_text.get_preferred_height(400), wrap: C._entry.clutter_text.line_wrap, single: C._entry.clutter_text.single_line_mode}`);
        assert(two.b.h >= one.b.h + 8 && Math.abs(two.b.y + two.b.h - (two.f.y + two.f.h)) <= 1, JSON.stringify(two));
        S.screenshot('ask-two-lines');
    });

    await check('the paperclip: a chosen file goes to the Stage with the question, as from its page', async () => {
        const f = '/tmp/stage-os-test-note.txt';
        await sh(`imports.gi.GLib.file_set_contents('${f}', 'a note for Mantiq'); E.attach.chooser = async () => '${f}'; return 1`);
        const clip = await sh(`return rect(E.takeover.bar.ask.clip)`);
        await S.input.click(clip.cx, clip.cy);
        const up = await S.waitFor(() => posts(fake, '/upload').find(p => /stage-os-test-note/.test(p.query)) ?? null, {what: '/upload'});
        assert(up.body.length === 17, JSON.stringify({...up, body: up.body?.length}));
        await S.waitFor(() => sh(`return E.composer.isOpen && E.composer.attachments.length === 1`), {what: 'the panel with the file'});
        await sh(`E.attach.chooser = null; E.attach.take(); E.composer.close(); return 1`);
    });

    await check('an answer while the owner is back in his windows: a notification from Mantiq; opening it shows the answer', async () => {
        // (to a question asked long ago or elsewhere: a recent one from here brings the world back, next check)
        await sh(`W.closeNow(); E.stage.lastAskAt = 0; await sleep(300); return 1`);
        fake.event('answer', {asked: 'later', say: 'The PSEB quote went out.', client: 'stage-os', at: Date.now()});
        const n = await S.waitFor(() => sh(`const src = Main.messageTray.getSources().find(s => s.title === 'Mantiq');
            const x = src?.notifications.find(n => n.title === 'The PSEB quote went out.'); if (!x) return null; x.activate(); return true`),
        {what: 'the notification'});
        assert(n, 'no notification');
        await S.waitFor(async () => (await answer())?.say === 'The PSEB quote went out.', {what: 'the answer in the world'});
    });

    // 13 Dec (the owner: "the response is like hidden, I hear the voice after some time; it should be like Mantiq web")
    await check('the answer is a fixed panel as on the Stage page: it stays in view while the lens flies to its card; Checked, Read all, Keep on stage', async () => {
        await sh(`W.closeNow(); E.stage.lastAskAt = Date.now(); await sleep(300); return 1`);
        fake.set({cards: [{id: 'plan-card', kind: 'note', title: 'Plan: I keep you informed', status: 'live', createdAt: Date.now(), updatedAt: Date.now()}], decisions: [], busy: false});
        await S.sleep(600);
        fake.event('answer', {asked: 'what is this', say: 'Your 3 Dec plan: everyday part done.', details: ['In: In motion cards'],
            checked: ['plan doc read', 'journal 11 Dec'], full: 'The plan from 3 December had two parts. '.repeat(5), go: 'plan-card', client: 'stage-os', at: Date.now()});
        // the owner asked from here a moment ago and went back to his windows: the world comes back with the answer
        await S.waitFor(async () => (await answer())?.say === 'Your 3 Dec plan: everyday part done.', {what: 'the answer back in view'});
        await S.sleep(1500);   // the lens flies to the card meanwhile
        const r = await sh(`const p = W._answer, [x, y] = p.get_transformed_position(), [w, h] = p.get_transformed_size();
            return {fixed: p.get_parent() === W, inView: x >= 0 && y >= 0 && x + w <= W.width && y + h <= W.height,
                checked: W._answerChecked.text, buttons: W._answerActions.get_children().map(b => b.label)}`);
        assert(r.fixed && r.inView && /plan doc read/.test(r.checked) && r.buttons.join() === 'Keep on stage,Read all,Dismiss', JSON.stringify(r));
        await sh(`W._answerActions.get_children()[1].emit('clicked', 1); return 1`);
        assert(await sh(`return W._answerFullScroll.visible && W._answerActions.get_children()[1].label === 'Less'`), 'Read all did not open the full answer');
        await sh(`W._answerActions.get_children()[0].emit('clicked', 1); return 1`);
        await S.waitFor(() => fake.posts.some(p => p.path === '/card/keep' && p.body?.title === 'Your 3 Dec plan: everyday part done.'), {what: 'kept on the stage'});
        assert(!(await answer()), 'the panel stayed after Keep on stage');
    });
    await check('the real player: a clip the Stage does not have is skipped; GStreamer ends cleanly without a sound device', async () => {
        // GStreamer's first start in the headless session's fresh home builds its plugin registry (seconds)
        await sh(`await Promise.race([E.voice._playGst('file:///nonexistent/first.wav'), sleep(45000)]); return 1`, 60000);
        // the fake Stage answers from this process: the fetch is started in the shell and waited for from here
        // (an eval waiting on it would hold this process, and with it the fake Stage)
        await sh(`globalThis.__miss = null; const t0 = Date.now();
            E.voice._playClip('http://127.0.0.1:18796/media/missing.wav').then(() => { globalThis.__miss = Date.now() - t0; }); return 1`);
        const missing = await S.waitFor(() => sh(`return globalThis.__miss`), {what: 'the missing clip skipped', timeout: 8000});
        const r = await sh(`
            const t1 = Date.now();
            // a real clip: one second of silence, as a WAV file
            const pcm = new Uint8Array(16000 * 2), head = new Uint8Array(44), dv = new DataView(head.buffer);
            const put = (i, s) => [...s].forEach((c, k) => { head[i + k] = c.charCodeAt(0); });
            put(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length, true); put(8, 'WAVE'); put(12, 'fmt ');
            dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 16000, true);
            dv.setUint32(28, 32000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); put(36, 'data'); dv.setUint32(40, pcm.length, true);
            const f = imports.gi.GLib.build_filenamev([imports.gi.GLib.get_user_runtime_dir(), 'silence.wav']);
            imports.gi.GLib.file_set_contents(f, new Uint8Array([...head, ...pcm]));
            await Promise.race([E.voice._playGst('file://' + f), sleep(15000)]);
            imports.gi.GLib.unlink(f);
            return {played: Date.now() - t1, pipe: !!E.voice._pipe}`, 40000);
        assert(missing < 3000 && r.played < 15000 && !r.pipe, JSON.stringify({missing, ...r}));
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
    await fake.close();
    if (!keep) S.stop();
    process.exit(failed ? 1 : 0);
}

main().catch(e => {
    console.error(e);
    if (!keep) S.stop();
    process.exit(2);
});
