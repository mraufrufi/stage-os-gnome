// Settings › Mantiq and AI with a Mantiq that has no settings schema (contract 1): the page Stage OS draws itself.
// 18 Dec, the user: "bad design": its left edge was cut off, the provider rows ran under the key field, the model
// showed twice and "IN USE" was cut to "IN". Every piece of the page stays inside the page, and nothing overlaps.
import * as S from './session.mjs';
import {startFakeStage} from './fake-stage.mjs';
import {readFileSync} from 'node:fs';

const assert = (v, m) => {if (!v) throw new Error(m);};
let passed = 0, failed = 0;
const check = async (name, fn) => {try {await fn(); passed++; console.log(`ok   ${name}`);} catch (e) {failed++; console.log(`FAIL ${name}\n     ${e.message}`);}};
const sh = body => S.shell(`const W = world, P = W._top.settingsPanel, sleep = ms => new Promise(r => setTimeout(r, ms));
    const walk = (a, f, out = []) => {if (f(a)) out.push(a); for (const c of a.get_children?.() ?? []) walk(c, f, out); return out;};
    const box = a => {const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size(); return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h)};};
    ${body}`);

const eng = JSON.parse(readFileSync(new URL('./fixtures/contract-v1/engines.second-apikey.json', import.meta.url), 'utf8'));
const fake = await startFakeStage();
fake.json['/api/licence'] = {licensed: true, plan: 'owner', until: null, contract: 1};
fake.json['/api/engines'] = () => eng;
fake.json['/api/engines/models'] = () => ({models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']});
fake.set({contract: 1, licensed: true, cards: [], decisions: [], busy: false});

// what the page shows: every visible leaf inside the page's width, and no two rows of the body on top of each other
const LAYOUT = `const page = box(P._scroll), kids = P._body.get_children().filter(a => a.visible).map(a => ({b: box(a), t: walk(a, x => typeof x.text === 'string' && x.text).map(x => x.text).join(' ').slice(0, 40)}));
    const leaves = walk(P._body, a => a.visible && a.mapped && !a.get_n_children?.() && a.width > 0).map(a => ({b: box(a), t: a.text ?? a.label ?? a.constructor.name}));
    const out = leaves.filter(l => l.b.x < page.x - 1 || l.b.x + l.b.w > page.x + page.w + 1).map(l => \`\${l.t} \${JSON.stringify(l.b)}\`);
    const over = []; for (let i = 1; i < kids.length; i++) if (kids[i].b.y < kids[i-1].b.y + kids[i-1].b.h - 1) over.push(\`\${kids[i-1].t} / \${kids[i].t}\`);
    const texts = walk(P._body, a => a.visible && a.constructor.name === 'Clutter_Text' && a.text).map(a => a.text);
    return JSON.stringify({page, out, over, texts});`;

try {
    for (const size of (process.env.SIZES ?? '1366x768,1920x1080').split(',')) {
        S.start(size);
        await S.waitFor(() => S.shell('return !!(ext.stage?.online && ext.takeover?.applied && ext._mantiq?.state === "licensed")'),
            {timeout: 30000, what: 'on, licensed by the fake Stage'});
        await sh(`await W.open(); await sleep(600); W._top.showSettings('mantiq'); return 1`);
        await S.waitFor(() => sh(`return P.section === 'mantiq' && !!P._eng`), {what: 'Settings › Mantiq and AI'});
        for (const tab of ['second', 'main']) {
            await check(`${size}, ${tab} engine: all inside the page, no rows on top of each other, said once`, async () => {
                await sh(`P._engTab = '${tab}'; P._drafts = null; P._paint(); return 1`);
                await S.sleep(900);
                S.screenshot(`engines-${tab}-${size}`);
                const r = JSON.parse(await sh(LAYOUT));
                assert(!r.out.length, `outside the page ${JSON.stringify(r.page)}: ${r.out.join('; ')}`);
                assert(!r.over.length, `on top of each other: ${r.over.join('; ')}`);
                const twice = r.texts.filter((t, i, a) => t.length > 12 && a.indexOf(t) !== i);
                assert(!twice.length, `shown twice: ${twice.join('; ')}`);
                assert(!r.texts.includes('IN'), 'IN USE is cut');
            });
        }
        await check(`${size}: the API provider is a list: closed it shows the chosen one, open it shows all ${eng.second.choice.providers.length}, a pick closes it`, async () => {
            await sh(`P._engTab = 'second'; P._drafts = null; P._dropOpen = null; P._paint(); return 1`);
            await S.sleep(400);
            const closed = JSON.parse(await sh(`return JSON.stringify(walk(P._body, a => a.has_style_class_name?.('stage-dropdown-item')).length)`));
            assert(closed === 0, `closed, yet ${closed} items`);
            await sh(`walk(P._body, a => a.has_style_class_name?.('stage-dropdown-head'))[0].emit('clicked', 1); return 1`);
            await S.sleep(500);
            S.screenshot(`engines-provider-list-${size}`);
            const r = JSON.parse(await sh(LAYOUT));
            const items = JSON.parse(await sh(`return JSON.stringify(walk(P._body, a => a.has_style_class_name?.('stage-dropdown-item')).map(a => a.accessible_name))`));
            assert(items.length === eng.second.choice.providers.length, `open: ${items.join(', ')}`);
            assert(!r.out.length && !r.over.length, `open list: ${r.out.join('; ')} ${r.over.join('; ')}`);
            await sh(`walk(P._body, a => a.has_style_class_name?.('stage-dropdown-item') && a.accessible_name === 'DeepSeek')[0].emit('clicked', 1); return 1`);
            await S.sleep(500);
            const head = await sh(`return walk(P._body, a => a.has_style_class_name?.('stage-dropdown-head'))[0].accessible_name`);
            const left = await sh(`return walk(P._body, a => a.has_style_class_name?.('stage-dropdown-item')).length`);
            assert(head === 'Provider: DeepSeek' && left === 0, `${head}, ${left} items left`);
        });
        await check(`${size}, Mantiq 0.9.9's AI engines in two tabs: the main engine's Provider as a list, Answers through as tabs across the card (Subscription, API); the second tab has its switch, in view`, async () => {
            const sch = JSON.parse(readFileSync(new URL('./fixtures/contract-v1/settings-schema.engines-099.json', import.meta.url), 'utf8'));
            fake.json['/api/settings/schema'] = sch;
            fake.event('settings', {rev: sch.rev});
            await S.waitFor(() => sh(`return P._navButtons.has('m:engines')`), {what: 'the schema read'});
            await sh(`P.show('m:engines'); return 1`);
            await S.sleep(900);
            S.screenshot(`engines-099-${size}`);
            const tabs = JSON.parse(await sh(`return JSON.stringify({tabs: walk(P._body, a => a.has_style_class_name?.('stage-settings-tabs'))[0]?.get_children().map(b => b.label + (b.has_style_pseudo_class('checked') ? '*' : '')),
                sw: walk(P._body, a => a.accessible_name === 'Second engine' && a.has_style_class_name?.('stage-switch')).length,
                heads: walk(P._body, a => a.has_style_class_name?.('stage-dropdown-head')).map(a => a.accessible_name),
                modes: walk(P._body, a => a.has_style_class_name?.('stage-settings-segtabs'))[0]?.get_children().map(b => b.label + (b.has_style_pseudo_class('checked') ? '*' : '')),
                modeW: (() => {const t = walk(P._body, a => a.has_style_class_name?.('stage-settings-segtabs'))[0], c = box(P._body); return t ? Math.round(box(t).w / c.w * 100) : 0;})()});`));
            assert(tabs.tabs?.join() === 'Main engine*,Second engine · off' && !tabs.sw && tabs.heads.some(h => h.startsWith('Provider: Anthropic')), JSON.stringify(tabs));
            assert(tabs.modes?.join() === 'Subscription,API*' && tabs.modeW > 80, `Answers through: ${JSON.stringify(tabs.modes)}, ${tabs.modeW}% wide`);
            const heads = tabs.heads;
            await sh(`walk(P._body, a => a.accessible_name === 'Show the second engine')[0].emit('clicked', 1); return 1`);
            await S.sleep(400);
            S.screenshot(`engines-099-second-${size}`);
            const r = JSON.parse(await sh(`const sc = box(P._scroll);
                const heads = walk(P._body, a => a.has_style_class_name?.('stage-dropdown-head')).map(a => a.accessible_name);
                const sw = walk(P._body, a => a.accessible_name?.startsWith?.('Second engine') && a.mapped)[0];
                const b = sw ? box(sw) : null;
                return JSON.stringify({heads, sw: b, inView: !!b && b.y >= sc.y && b.y + b.h <= sc.y + sc.h, sc, grids: walk(P._body, a => a.has_style_class_name?.('stage-engine-flow')).length});`));
            assert(!heads.some(h => h.startsWith('Answers through: ')) && !r.heads.length, JSON.stringify({heads, second: r.heads}));
            assert(!r.grids, `${r.grids} button grids left`);
            assert(r.inView, `Second engine switch: ${JSON.stringify(r.sw)} page ${JSON.stringify(r.sc)}`);
            delete fake.json['/api/settings/schema'];
        });
        S.stop();
    }
} finally {
    S.stop?.(); fake.close?.();
    console.log(`${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
}
