// History as a window like Settings (18 Dec, docs/design/history-window.html): the days in a side list, the day's
// conversation beside it, Find in this day, Search every day, Copy and Ask again, a card's tag, Continue in the Ask
// bar, the keys. In the headless GNOME Shell with the fake Stage; History only reads GET /history.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';

const assert = (v, m) => {if (!v) throw new Error(m);};
let passed = 0, failed = 0;
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
const sh = body => S.shell(`const E = ext, W = world, T = W._top, H = T.historyPanel, sleep = ms => new Promise(r => setTimeout(r, ms));
    const walk = (a, f, out = []) => {if (f(a)) out.push(a); for (const c of a.get_children?.() ?? []) walk(c, f, out); return out;};
    const texts = a => walk(a, x => (x instanceof imports.gi.St.Label || x instanceof imports.gi.St.Button) && x.visible && x.mapped)
        .map(x => (x instanceof imports.gi.St.Button ? x.label : x.text)).filter(Boolean);
    const named = n => walk(H, x => x.accessible_name === n && x.mapped)[0];
    const key = (sym, state = 0) => H._onKey({get_key_symbol: () => sym, get_state: () => state});
    ${body}`);
const until = (js, what, timeout = 8000) => S.waitFor(() => sh(`return ${js}`), {timeout, what});

const T0 = Date.now();
const dayOf = ms => {const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;};
const DAYS = Array.from({length: 14}, (_, i) => dayOf(T0 - i * 864e5));
const H0 = new Date(T0); H0.setHours(9, 12, 0, 0);
const at = (h, m) => H0.getTime() + ((h - 9) * 60 + (m - 12)) * 60e3;
const ITEMS = {
    [DAYS[0]]: [{role: 'user', text: 'What is on today?', at: at(9, 12)},
        {role: 'mantiq', text: 'Three things need you, and the release is six of eight steps done.', at: at(9, 12)},
        {role: 'user', text: 'How is the release going? [Attached files: /m/ab12-shot.png]', at: at(12, 50), refs: [{id: 'build', title: 'Preparing the release'}]},
        {role: 'mantiq', text: 'Six of eight steps are done.', at: at(12, 51)}],
    [DAYS[3]]: [{role: 'user', text: 'Book the release review', at: at(10, 0)}, {role: 'mantiq', text: 'Booked.', at: at(10, 1)}],
};
const fake = await startFakeStage();
fake.json['/history'] = q => {const day = q.get('day') || DAYS[0]; return {day, days: DAYS, items: ITEMS[day] ?? []};};
fake.set({cards: [{id: 'build', kind: 'task', status: 'working', title: 'Preparing the release'}], decisions: [], busy: false});

try {
    S.start(process.env.HISTORY_SIZE ?? '1920x1080');
    await S.waitFor(() => S.shell('return !!(ext.stage?.online && ext.takeover?.applied)'), {timeout: 30000, what: 'on, reading the fake Stage'});
    await sh(`globalThis.__asked = []; globalThis.__flown = []; T._opts.ask = t => __asked.push(t); T._opts.flyToCard = id => __flown.push(id);
        await W.open(); await sleep(600); return 1`);

    await check('the History button opens a window in the middle, at Today, the days grouped in a side list', async () => {
        await sh(`T.historyButton.emit('clicked', 1); return 1`);
        await until(`H.visible && H.view?.items.length === 4`, 'History at Today');
        await S.sleep(400);
        const r = await sh(`const [x] = H.get_transformed_position(), [sx] = T.settingsPanel ? [0] : [0];
            return {title: H._title.text, line: H._line.text, nav: texts(H._nav), x, w: H.width, sw: global.stage.width,
                body: texts(H._body), listW: H._nav.width, colW: H._nav.get_parent().width}`);
        assert(r.title === 'Today' && /· 4 messages$/.test(r.line), JSON.stringify(r));
        assert(r.nav[0] === 'THIS WEEK' && r.nav[1] === 'Today' && r.nav[3] === 'Yesterday' && r.nav.includes('EARLIER'), JSON.stringify(r.nav));
        assert(Math.abs(r.x + r.w / 2 - r.sw / 2) < 80, `not in the middle: ${JSON.stringify(r)}`);
        assert(r.listW >= r.colW - 2, `the day list does not fill its column: ${JSON.stringify(r)}`);
        assert(r.body.includes('09:12') && r.body.includes('12:50') && r.body.includes('📎 shot.png') && r.body.includes('↗ Preparing the release'), JSON.stringify(r.body));
        assert(!r.body.some(t => t.endsWith('…')), `something cut: ${JSON.stringify(r.body)}`);
        S.screenshot('history-window');
    });

    await check('Find in this day marks the word and counts it', async () => {
        await sh(`H._findEntry.text = 'release'; return 1`);
        await until(`/2 found for “release”/.test(H._line.text)`, 'the count');
        // the messages with the word are drawn with marks (markup), the rest plain
        const m = await sh(`return walk(H._body, x => x instanceof imports.gi.St.Label && x.clutter_text.use_markup).map(x => x.text)`);
        assert(m.length === 2 && m.every(t => /release/i.test(t)), `marks: ${JSON.stringify(m)}`);
        S.screenshot('history-find');
        await sh(`H._findEntry.text = ''; return 1`);
    });

    await check('Search every day keeps the days with the word; picking one marks it there', async () => {
        await sh(`H._searchEntry.text = 'booked'; return 1`);
        await until(`texts(H._nav).join('|') === texts(H._nav).filter(Boolean).join('|') && texts(H._nav).includes('1 found')`, 'the days found', 15000);
        const nav = await sh(`return texts(H._nav)`);
        assert(nav.length === 2 && nav[1] === '1 found', JSON.stringify(nav));
        await sh(`H._nav.get_children().find(b => b instanceof imports.gi.St.Button).emit('clicked', 1); return 1`);
        await until(`H.view.day === ${JSON.stringify(DAYS[3])} && /1 found for “booked”/.test(H._line.text)`, 'the day with the word');
        await sh(`H._searchEntry.text = ''; H._findEntry.text = ''; return 1`);
        await until(`texts(H._nav).includes('THIS WEEK')`, 'every day again');
    });

    await check('↑ and ↓ change the day; a quiet day says so with Go to Today', async () => {
        await sh(`key(imports.gi.Clutter.KEY_Down); return 1`);
        await until(`H.view.day === ${JSON.stringify(DAYS[4])}`, 'an older day');
        const t = await sh(`return texts(H._body)`);
        assert(t.includes('Nothing said on this day.') && t.includes('Go to Today'), JSON.stringify(t));
        S.screenshot('history-quiet');
        await sh(`key(imports.gi.Clutter.KEY_Up); return 1`);
        await until(`H.view.day === ${JSON.stringify(DAYS[3])}`, 'a newer day');
        await sh(`named('Go to Today')?.emit('clicked', 1); H.showDay(${JSON.stringify(DAYS[0])}); return 1`);
        await until(`H.view.day === ${JSON.stringify(DAYS[0])}`, 'Today');
    });

    await check('Copy puts the words on the clipboard; Ask again puts yours in the Ask bar and closes; nothing is sent', async () => {
        const posts = fake.posts.length;
        await sh(`walk(H._body, x => x.accessible_name === 'Copy this message')[0].emit('clicked', 1); return 1`);
        await S.sleep(300);
        const clip = await sh(`return await new Promise(r => imports.gi.St.Clipboard.get_default().get_text(imports.gi.St.ClipboardType.CLIPBOARD, (c, t) => r(t)))`);
        assert(clip === 'What is on today?', JSON.stringify(clip));
        await sh(`walk(H._body, x => x.accessible_name === 'Ask this again')[0].emit('clicked', 1); return 1`);
        const r = await sh(`return {asked: __asked, open: H.visible}`);
        assert(r.asked.at(-1) === 'What is on today?' && !r.open, JSON.stringify(r));
        assert(fake.posts.length === posts, 'something was sent');
    });

    await check('a card\'s tag flies to the card; Continue in the Ask bar; Esc and Ctrl+F', async () => {
        await sh(`T.historyButton.emit('clicked', 1); return 1`);
        await until(`H.visible && H.view?.items.length === 4`, 'History again');
        await sh(`named('Go to the card Preparing the release').emit('clicked', 1); return 1`);
        let r = await sh(`return {flown: __flown, open: H.visible}`);
        assert(r.flown.at(-1) === 'build' && !r.open, JSON.stringify(r));
        await sh(`T.historyButton.emit('clicked', 1); return 1`);
        await until(`H.visible && H.view?.items.length === 4`, 'History again');
        await sh(`named('Continue in the Ask bar').emit('clicked', 1); return 1`);
        r = await sh(`return {asked: __asked, open: H.visible}`);
        assert(r.asked.at(-1) === '' && !r.open, JSON.stringify(r));
        await sh(`T.historyButton.emit('clicked', 1); return 1`);
        await until(`H.visible`, 'History again');
        await sh(`key(imports.gi.Clutter.KEY_f, imports.gi.Clutter.ModifierType.CONTROL_MASK); return 1`);
        assert(await sh(`return global.stage.key_focus === H._findEntry.clutter_text`), 'Ctrl+F did not go to Find');
        await sh(`key(imports.gi.Clutter.KEY_Escape); return 1`);
        assert(await sh(`return !H.visible && W.isOpen`), 'Esc did not close History alone');
    });

    await check('no extension JavaScript errors', async () => {
        const e = S.log().split('\n').filter(l => /JS ERROR|Gjs-CRITICAL|history-panel/.test(l) && !/Extension .* already installed/.test(l));
        assert(!e.length, e.slice(0, 6).join('\n'));
    });
} catch (e) {
    failed++;
    console.log(`FAIL ${e.message}`);
} finally {
    S.stop();
    await fake.close();
    console.log(`${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
