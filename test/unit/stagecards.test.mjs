import test from 'node:test';
import assert from 'node:assert/strict';

import {ageMode, cardView, catOf, impRank, mapMembers, regionOf, sayBody, stagePlaces} from '../../extension/lib/stagecards.js';

const NOW = Date.parse('2026-12-02T12:00:00');
const H = 3600e3;

test('places by the Stage\'s rules: Map, Needs you, Today, Found for you, else In motion', () => {
    const cards = [
        {id: 'a', kind: 'task', status: 'needs-you'},
        {id: 'r1', kind: 'reminder', at: '2026-12-02T18:00:00'},
        {id: 'r2', kind: 'reminder', at: '2026-12-03T09:00:00'},
        {id: 'r3', kind: 'reminder', at: '2026-12-02T08:00:00', fired: true},
        {id: 'g', kind: 'gallery'}, {id: 'p', kind: 'pdf'}, {id: 'n', kind: 'note'},
        {id: 's', kind: 'status', status: 'working'},
        {id: 'x', kind: 'task', links: [{to: 'y', label: 'feeds'}]}, {id: 'y', kind: 'task', status: 'needs-you'},
        {id: 'd', kind: 'dot', between: ['x', 'y'], label: 'why'},
        {id: 'build-1', kind: 'task'},
    ];
    const m = mapMembers(cards);
    assert.deepEqual([...m].sort(), ['d', 'x', 'y']);
    const r = Object.fromEntries(cards.map(c => [c.id, regionOf(c, m, NOW)]));
    assert.deepEqual(r, {a: 'needs', r1: 'today', r2: 'motion', r3: 'needs', g: 'found', p: 'found', n: 'found',
        s: 'motion', x: 'map', y: 'map', d: 'map', 'build-1': 'motion'});
    const P = stagePlaces({cards}, {now: NOW});
    assert.ok(![...P.motion, ...P.needs].some(c => c.id === 'build-1'), 'build cards stay out of the world');
    assert.deepEqual(P.map.links, [{from: 'x', to: 'y', label: 'feeds'}, {from: 'x', to: 'y', label: 'why', dot: 'd'}]);
});

test('the Stage\'s order: decisions, then needs by importance and newest; In motion by status, importance, newest', () => {
    const cards = [
        {id: 'n1', status: 'needs-you', importance: 'low', createdAt: 3},
        {id: 'n2', status: 'needs-you', importance: 'urgent', createdAt: 1},
        {id: 'n3', status: 'needs-you', createdAt: 2},
        {id: 'm1', status: 'done', createdAt: 9}, {id: 'm2', status: 'waiting', createdAt: 1},
        {id: 'm3', status: 'working', importance: 'low', createdAt: 1}, {id: 'm4', status: 'working', importance: 'high', createdAt: 0},
    ];
    const P = stagePlaces({cards, decisions: [{id: 'iv-7', title: 'Approve the quote', detail: 'Send it today?'}]}, {now: NOW});
    assert.deepEqual(P.needs.map(c => c.id), ['dec/iv-7', 'n2', 'n3', 'n1']);
    assert.equal(P.needs[0].decision, 'iv-7');
    assert.deepEqual(P.motion.map(c => c.id), ['m4', 'm3', 'm2', 'm1']);
    assert.equal(impRank({status: 'needs-you'}), 1);
    assert.equal(impRank({priority: 'low'}), 3);
});

test('old cards become dots, pinned ones headings; what needs the owner, works or is In motion never shrinks', () => {
    const old = NOW - 30 * H;
    assert.equal(ageMode({kind: 'note', updatedAt: old}, 'found', NOW, 24), 'dot');
    assert.equal(ageMode({kind: 'note', updatedAt: NOW - H}, 'found', NOW, 24), 'tile');
    assert.equal(ageMode({kind: 'note', updatedAt: old}, 'found', NOW, 0), 'tile', '0 = never');
    assert.equal(ageMode({status: 'needs-you', updatedAt: old}, 'needs', NOW), 'tile');
    assert.equal(ageMode({status: 'waiting', updatedAt: old}, 'motion', NOW), 'tile');
    assert.equal(ageMode({kind: 'note', pin: true}, 'found', NOW), 'heading');
    const P = stagePlaces({cards: [{id: 'f', kind: 'image', updatedAt: old}, {id: 'h', kind: 'note', pin: true}]}, {now: NOW});
    assert.deepEqual(P.dots.found.map(d => d.id), ['f']);
    assert.deepEqual(P.headings.map(d => d.id), ['h']);
    assert.equal(catOf({kind: 'gallery'}), 'pictures');
    assert.equal(catOf({kind: 'image', lines: ['https://x']}), 'web');
    assert.equal(catOf({kind: 'note'}), 'web');
    assert.equal(catOf({kind: 'note', project: 'PSEB'}), 'work');
    assert.equal(catOf({id: 'person-ali'}), 'people');
});

test('a card\'s face: amber only for what needs the owner, importance, steps, buttons (at most 3), done dimmed', () => {
    const v = cardView({id: 'a', kind: 'task', status: 'working', title: 'Build', project: 'PSEB', importance: 'urgent',
        lines: ['one', {text: 'two'}], progress: 140, steps: [{label: 'A', state: 'done'}],
        actions: [{label: 'Go', say: 'go on'}, {label: 'Settings', open: 'settings/voice'}, {label: 'x'}, {label: 'y', say: 'y'}, {label: 'z', say: 'z'}]}, NOW);
    assert.equal(v.amber, false);
    assert.equal(v.eye, 'working · PSEB');
    assert.equal(v.source, 'PSEB');
    assert.equal(v.stateLabel, 'working');
    assert.equal(v.importance, 'urgent');
    assert.equal(v.progress, 100);
    assert.deepEqual(v.lines, ['one', 'two']);
    assert.deepEqual(v.actions.map(a => a.label), ['Go', 'Settings', 'y']);
    assert.equal(cardView({id: 'b', status: 'needs-you'}).amber, true);
    assert.equal(cardView({id: 'c', status: 'done'}).done, true);
    assert.deepEqual(sayBody('go on', 'stage-os'), {text: 'go on', client: 'stage-os'});
});

test('card metadata separates status, source and waiting age', () => {
    const v=cardView({id:'mail-42',status:'needs-you',createdAt:NOW-4*H,needsSince:NOW-H},NOW);
    assert.equal(v.source,'Gmail');
    assert.equal(v.stateLabel,'needs you');
    assert.equal(v.age,'4 h');
    assert.equal(v.waiting,'1 h');
    assert.equal(cardView({id:'mem-a',status:'blocked'},NOW).source,'your files');
    assert.equal(cardView({id:'mem-a',status:'blocked'},NOW).stateLabel,'waiting');
    assert.equal(cardView({id:'mail-42',source:'Calendar',project:'Work'},NOW).source,'Calendar');
    assert.equal(cardView({id:'a',status:'done'},NOW).waiting,null);
});

test('projects: one per name, amber when one of its cards needs the owner', () => {
    const P = stagePlaces({cards: [{id: 'a', project: 'PSEB'}, {id: 'b', project: 'PSEB', status: 'needs-you'}, {id: 'c', project: 'z1'}]}, {now: NOW});
    assert.deepEqual(P.projects, [{name: 'PSEB', n: 2, amber: true}, {name: 'z1', n: 1, amber: false}]);
});

test('a decision\'s buttons as the Stage\'s page makes them', async () => {
    const {decisionActions} = await import('../../extension/lib/stagecards.js');
    const labels = d => decisionActions(d).map(a => [a.label, JSON.stringify(a.decision)]);
    assert.deepEqual(labels({id: 'a'}), [['Approve', '{"id":"a","approve":true}'], ['Not now', '{"id":"a","approve":false}']]);
    assert.deepEqual(labels({id: 'b', source: 'install'})[0], ['Install', '{"id":"b","approve":true}']);
    assert.deepEqual(labels({id: 'c', source: 'invoverse', options: ['accept', 'reject']}),
        [['accept', '{"id":"c","choice":"accept"}'], ['reject', '{"id":"c","choice":"reject"}'], ['Not now', '{"id":"c","approve":false}']]);
    const P = stagePlaces({decisions: [{id: 'd', title: 'X', source: 'invoverse', options: ['yes']}]}, {now: NOW});
    assert.equal(P.needs[0].eye, 'Decision · needs you · Invoverse');
    assert.equal(P.needs[0].actions.length, 2);
});

test('the Stage\'s viewer: which cards open it, its viewer-only address, and tile pictures only from the Stage\'s files', async () => {
    const {opensViewer, picOf, viewerUrl} = await import('../../extension/lib/stagecards.js');
    assert.ok(opensViewer({kind: 'pdf'}) && opensViewer({id: '@memory'}) && !opensViewer({kind: 'task'}));
    assert.equal(viewerUrl('http://127.0.0.1:8796/', 'quote-pdf', 3), 'http://127.0.0.1:8796/?viewer=1#view=quote-pdf&page=3');
    assert.equal(viewerUrl('http://127.0.0.1:8796', 'pics:2'), 'http://127.0.0.1:8796/?viewer=1#view=pics:2');
    assert.equal(viewerUrl('http://127.0.0.1:8796', '@memory'), 'http://127.0.0.1:8796/?viewer=1#view=@memory');
    assert.equal(viewerUrl('http://example.com', 'x'), null);
    assert.equal(viewerUrl('http://127.0.0.1:8796', 'x"><script>'), null);
    assert.equal(picOf({kind: 'image', src: '/media/shot-1.png'}), '/media/shot-1.png');
    assert.equal(picOf({kind: 'pdf', pdf: '/media/quote.pdf'}), '/media/quote-thumb.png');
    assert.equal(picOf({kind: 'gallery', media: [{src: 'https://example.com/a.jpg'}, {src: '/media/b.jpg'}]}), '/media/b.jpg');
    assert.equal(picOf({kind: 'video', media: [{src: 'https://i.ytimg.com/x.jpg'}]}), null, 'nothing from outside the laptop');
    assert.equal(picOf({kind: 'image', src: '/media/../etc/passwd'}), null);
});

test('a video, one of its videos, or the Stage\'s "playing" plays in the player; anything else in the viewer', async () => {
    const {isVideoTarget} = await import('../../extension/lib/stagecards.js');
    const cards = [{id: 'vids', kind: 'video'}, {id: 'pics', kind: 'gallery'}, {id: 'doc1', kind: 'doc'}];
    assert.equal(isVideoTarget(cards, 'vids'), true);
    assert.equal(isVideoTarget(cards, 'vids:2'), true);
    assert.equal(isVideoTarget(cards, '@playing'), true);
    assert.equal(isVideoTarget(cards, 'playing'), true);
    assert.equal(isVideoTarget(cards, 'pics:0'), false);
    assert.equal(isVideoTarget(cards, 'doc1'), false);
    assert.equal(isVideoTarget(undefined, 'vids'), false);
});
