// Stage contract v1, group A (17 Dec): the shared decision rules, the 3-step card, "While you were away", the viewer's
// targets and the licence switch, against Mantiq's own fixtures (test/fixtures/contract-v1, copied from the Assistant).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {decisionFace, rulesMatch, DECIDE_SHA256, DECIDE_VERSION} from '../../extension/lib/decisions.js';
import {awayItems, awayCard} from '../../extension/lib/away.js';
import {stagePlaces, viewerUrl} from '../../extension/lib/stagecards.js';
import {StageSummary} from '../../extension/lib/stage.js';

const read = p => readFileSync(new URL(p, import.meta.url));
const snap = JSON.parse(read('../fixtures/contract-v1/snapshot.json'));
const events = JSON.parse(read('../fixtures/contract-v1/events.json'));
const dec = snap.decisions[0];

test('our copy of decide.mjs is the pinned one, as the Stage serves it', () => {
    assert.equal(createHash('sha256').update(read('../../extension/lib/decide.js')).digest('hex'), DECIDE_SHA256);
    assert.equal(DECIDE_VERSION, snap.shared.decide);
    assert.ok(rulesMatch(snap.shared) && rulesMatch(undefined) && !rulesMatch({decide: '2.0'}));
});

test('a 3-step decision: explanation first, then Approve', () => {
    let f = decisionFace(dec, {cards: snap.cards, shared: snap.shared, detail: ['Why it matters']});
    assert.deepEqual(f.actions.map(a => a.label), ['Read why', 'Not now', 'I have a question']);
    assert.deepEqual(f.actions[0].step, {id: 'contract-dec', step: 'explain'});
    assert.equal(f.actions[2].question, 'Question about A contract decision: ');
    assert.deepEqual(f.steps.map(s => `${s.label}:${s.state}`), ['Explanation:now', 'Decide:next']);
    assert.deepEqual(f.lines, ['Why it matters']);
    f = decisionFace({...dec, explained: Date.now()}, {cards: snap.cards, shared: snap.shared});
    assert.deepEqual(f.actions.map(a => a.label), ['Approve', 'Not now', 'I have a question', 'Explain more']);
    assert.deepEqual(f.lines, ['What: a test', 'Undo: nothing to undo']);
    assert.ok(f.ready);
});

test('without explain lines it asks Mantiq; while asked, no Approve', () => {
    const f = decisionFace({...dec, explain: []}, {shared: snap.shared, lang: 'ur'});
    assert.deepEqual(f.actions[0], {label: 'Explain', explain: {id: 'contract-dec', lang: 'ur', client: 'stage-os'}});
    const g = decisionFace({...dec, explain: [], explainAsked: 1}, {shared: snap.shared});
    assert.ok(!g.actions.some(a => a.label === 'Approve'));
    assert.equal(g.steps[0].label, 'Mantiq is explaining');
});

test('a plan on the Stage must be seen before Approve, and its button flies there', () => {
    const d = {...dec, plan: 'contract-card', explained: 1};
    const f = decisionFace(d, {cards: snap.cards, shared: snap.shared});
    assert.deepEqual(f.actions[0], {label: 'See the plan', step: {id: 'contract-dec', step: 'plan'}, fly: 'contract-card'});
    assert.deepEqual(f.steps.map(s => s.state), ['done', 'now', 'next']);
    assert.equal(decisionFace({...d, planSeen: 1}, {cards: snap.cards}).actions[0].label, 'Approve');
    // a plan that is not on the Stage does not hold Approve
    assert.equal(decisionFace(d, {cards: []}).actions[0].label, 'Approve');
});

test('simple decisions stay as they were; another rules version opens the Stage', () => {
    assert.deepEqual(decisionFace({id: 'b', source: 'install'}).actions.map(a => a.label), ['Install', 'Not now']);
    assert.deepEqual(decisionFace({id: 'i', source: 'invoverse', options: ['A', 'B']}).actions.map(a => a.label), ['A', 'B', 'Not now']);
    const f = decisionFace(dec, {shared: {decide: '2.0'}});
    assert.deepEqual(f.actions[0], {label: 'Open on the Stage', open: '@decision/contract-dec'});
});

test('the fixture snapshot makes one amber decision card with its steps', () => {
    const out = stagePlaces(snap, {now: snap.awaySeen});
    const d = out.needs.find(c => c.kind === 'decision');
    assert.equal(d.id, 'dec/contract-dec');
    assert.equal(d.actions[0].label, 'Read why');
    assert.equal(d.steps.length, 2);
});

test('While you were away: unseen items, the card, and a seen event from another screen', () => {
    const data = {since: 1, seen: 0, items: [{at: 10, text: 'old', tone: 'ok'}, {at: 20, text: 'Mail from Ali', tone: 'ok'},
        {at: 30, text: '  ', tone: 'ok'}, {at: 25, text: 'Build done', tone: 'ok'}]};
    const items = awayItems(data, 15);
    assert.deepEqual(items.map(i => i.text), ['Mail from Ali', 'Build done']);
    const c = awayCard(items);
    assert.equal(c.title, 'While you were away');
    assert.equal(c.eye, '2 things happened');
    assert.equal(c.amber, false);
    assert.deepEqual(c.actions, [{label: 'Got it', away: true}]);
    assert.equal(awayCard([]), null);
    const s = new StageSummary();
    s.apply('snapshot', snap);
    s.away = [{at: snap.awaySeen - 1, text: 'a'}, {at: snap.awaySeen + 1, text: 'b'}];
    s.apply('seen', events.seen);
    assert.deepEqual(s.away.map(i => i.text), ['b']);
    assert.equal(s.snap.awaySeen, events.seen.at);
});

test("the viewer opens the contract's targets, and nothing else", () => {
    const b = 'http://127.0.0.1:8796';
    for (const t of ['@decision/contract-dec', '@away', '@settings', '@settings/engines', '@history', '@history/2026-12-17', '@memory', 'card-1', 'card-1:2'])
        assert.equal(viewerUrl(b, t), `${b}/?viewer=1#view=${t}`, t);
    for (const t of ['@decision/', '@history/today', '@other', '../x', '@decision/a b']) assert.equal(viewerUrl(b, t), null, t);
});

test('the licence switch is on', () => {
    const xml = read('../../extension/schemas/org.gnome.shell.extensions.stage-world.gschema.xml').toString();
    assert.match(xml, /<key name="mantiq-licence" type="b">\s*<default>true<\/default>/);
});

test('at login, before the Stage is first reached, Mantiq is "not reached", never "Get Mantiq"', async () => {
    const {mantiqState} = await import('../../extension/lib/licence.js');
    assert.equal(mantiqState({enabled: true, online: false, starting: true}), 'unreachable');
    assert.equal(mantiqState({enabled: true, online: false, starting: false}), 'unlicensed');
});
