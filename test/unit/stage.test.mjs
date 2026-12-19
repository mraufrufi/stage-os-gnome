import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventStreamParser, StageSummary, ago, cardLink, isLocalUrl, needsCards, shorten, stageCommand} from '../../extension/lib/stage.js';

test('the event stream parser reads named JSON events and skips pings', () => {
    const got = [];
    const p = new EventStreamParser((n, d) => got.push([n, d]));
    for (const l of ['event: snapshot', 'data: {"busy":true}', '', ': ping', '', 'data: plain', '', 'event: live\r', 'data: {"text":"a"}', ''])
        p.line(l);
    assert.deepEqual(got, [['snapshot', {busy: true}], ['message', 'plain'], ['live', {text: 'a'}]]);
});

test('summary: offline until the stream speaks; counts needs-you cards and decisions', () => {
    const s = new StageSummary();
    assert.deepEqual(s.view(), {text: 'Mantiq', state: 'offline', count: 0});
    s.online = true;
    s.apply('snapshot', {cards: [{id: 'a', status: 'needs-you'}, {id: 'b', status: 'working'}, {id: 'c', status: 'needs-you'}],
        decisions: [{id: 'd'}], busy: false});
    assert.deepEqual(s.view(), {text: 'Mantiq', state: 'ready', count: 3});
    assert.ok(s.apply('cards', [{id: 'a', status: 'done'}]));
    assert.equal(s.view().count, 1);
});

test('summary: what Mantiq is doing while busy, quiet when done', () => {
    const s = new StageSummary();
    s.online = true;
    s.apply('busy', {busy: true});
    assert.deepEqual(s.view(), {text: 'Mantiq · working', state: 'working', count: 0});
    s.apply('live', {text: 'Reading the calendar for tomorrow and the day after that, slowly', at: 1});
    assert.equal(s.view().text.length <= 40, true);
    assert.ok(s.view().text.startsWith('Mantiq · Reading the calendar'));
    assert.ok(s.apply('busy', {busy: false}));
    assert.equal(s.view().text, 'Mantiq');
    assert.equal(s.apply('day', {}), false);
});

test('only a Stage on this computer', () => {
    assert.ok(isLocalUrl('http://127.0.0.1:8796'));
    assert.ok(isLocalUrl('http://localhost:8796/'));
    assert.ok(!isLocalUrl('https://stage.example.com'));
    assert.ok(!isLocalUrl('http://127.0.0.1.evil.com'));
    assert.ok(!isLocalUrl('http://10.0.0.2:8796'));
});

test('shorten', () => {
    assert.equal(shorten('a  b', 10), 'a b');
    assert.equal(shorten('abcdefghij', 5), 'abcd…');
});

test('the cards that need the owner: important first, then the newest; decisions too; nothing else', () => {
    const now = Date.UTC(2026, 11, 2, 12, 0);
    const s = {
        cards: [
            {id: 'a', status: 'needs-you', title: 'Old one', lines: ['first', 'second', 'third'], updatedAt: now - 3 * 3600e3},
            {id: 'b', status: 'working', title: 'Busy'},
            {id: 'c', status: 'needs-you', title: 'Newer', lines: [{text: 'as an object'}], createdAt: now - 5 * 60e3},
            {id: 'd', status: 'needs-you', title: 'Important', importance: 'high', updatedAt: now - 3 * 86400e3},
            {status: 'needs-you', title: 'no id'},
            null,
        ],
        decisions: [{id: 'iv-1', title: 'Invoverse: approve', detail: 'Pay the invoice?', at: now - 60e3}],
    };
    const n = needsCards(s, now);
    assert.deepEqual(n.map(c => c.id), ['iv-1', 'd', 'c', 'a']);
    assert.deepEqual(n.find(c => c.id === 'a').lines, ['first', 'second']);
    assert.deepEqual(n.find(c => c.id === 'c').lines, ['as an object']);
    assert.equal(n.find(c => c.id === 'd').eye, 'Needs you · important');
    assert.equal(n[0].eye, 'Decision');
    assert.deepEqual(n.map(c => c.age), ['1 min', '3 d', '5 min', '3 h']);
    assert.deepEqual(needsCards({}), []);
    assert.deepEqual(needsCards(null), []);
});

test('ago', () => {
    const now = 1e12;
    assert.equal(ago(now - 20e3, now), 'now');
    assert.equal(ago(now - 59 * 60e3, now), '59 min');
    assert.equal(ago(now - 47 * 3600e3, now), '47 h');
    assert.equal(ago(now - 49 * 3600e3, now), '2 d');
    assert.equal(ago(0, now), '');
});

test('a card\'s link is the Stage\'s own /#go=<id>, on this computer, and only for plain ids', () => {
    assert.equal(cardLink('http://127.0.0.1:8796/', 'standby-remote'), 'http://127.0.0.1:8796/#go=standby-remote');
    assert.equal(cardLink('http://127.0.0.1:8796', 'iv:42/x'), 'http://127.0.0.1:8796/#go=iv:42/x');
    assert.equal(cardLink('http://example.com', 'a'), null);
    for (const bad of ['', 'a b', 'x;y', 'a#b', 'é', 'x'.repeat(121), null])
        assert.equal(cardLink('http://127.0.0.1:8796', bad), null, String(bad));
});

test('the Stage launcher opens at a card: only its own address swapped, the rest kept', () => {
    const exec = "sh -c 'systemctl --user start assistant-stage.service; sleep 1; /usr/bin/google-chrome --app=http://127.0.0.1:8796 --class=AssistantStage'";
    const base = 'http://127.0.0.1:8796', link = 'http://127.0.0.1:8796/#go=standby-remote';
    assert.equal(stageCommand(exec, base, link), exec.replace('--app=http://127.0.0.1:8796 ', `--app=${link} `));
    assert.equal(stageCommand(exec.replace(' --class=AssistantStage', ''), base, link),
        exec.replace(' --class=AssistantStage', '').replace("--app=http://127.0.0.1:8796'", `--app=${link}'`));
    assert.equal(stageCommand('chrome --app=http://127.0.0.1:87960', base, link), null, 'another address');
    assert.equal(stageCommand('chrome http://127.0.0.1:8796', base, link), null);
    assert.equal(stageCommand(exec, base, "x' ; y"), null);
    assert.equal(stageCommand(null, base, link), null);
});
