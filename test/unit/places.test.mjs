import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../../extension/lib/places.js';

const H = 3600e3, now = 100 * H;
const root = '/home/sam/Invo-Services', home = '/home/sam';
const w = (id, o = {}) => ({id, title: '', lastUsed: now, seq: Number(id.replace(/\D/g, '')) || 0, ...o});
const ids = (regions, id) => regions.find(r => r.id === id);

test('dirUnderRoot finds the project folder in a path or a title', () => {
    assert.equal(P.dirUnderRoot('/home/sam/Invo-Services/voxity/src', root, home), 'voxity');
    assert.equal(P.dirUnderRoot('sam@laptop: ~/Invo-Services/gridxity', root, home), 'gridxity');
    assert.equal(P.dirUnderRoot('~/Invo-Services/stage-os — ptyxis', root, home), 'stage-os');
    assert.equal(P.dirUnderRoot('/home/sam/Documents', root, home), null);
    assert.equal(P.dirUnderRoot('', root, home), null);
});

test('matchProject: folder first, then a word in the title', () => {
    const o = {root, home};
    assert.equal(P.matchProject({folder: '/home/sam/Invo-Services/invoverse-live'}, P.DEFAULT_PROJECTS, o), 'Invoverse');
    assert.equal(P.matchProject({folder: '/home/sam/Invo-Services/Assistant/stage'}, P.DEFAULT_PROJECTS, o), 'Mantiq');
    assert.equal(P.matchProject({title: 'sam@x: ~/Invo-Services/gridxity'}, P.DEFAULT_PROJECTS, o), 'gridxity');
    assert.equal(P.matchProject({title: 'main.rs — voxity — Visual Studio Code'}, P.DEFAULT_PROJECTS, o), 'Voxity');
    assert.equal(P.matchProject({title: 'PSEB results - Google Chrome'}, P.DEFAULT_PROJECTS, o), 'PSEB');
    assert.equal(P.matchProject({title: 'Inbox (3) - Gmail'}, P.DEFAULT_PROJECTS, o), null);
    // a word must stand alone: "voxitys" or "pseboard" are not it
    assert.equal(P.matchProject({title: 'pseboard'}, P.DEFAULT_PROJECTS, o), null);
    // dot folders are not projects
    assert.equal(P.matchProject({folder: '/home/sam/Invo-Services/.cache'}, P.DEFAULT_PROJECTS, o), null);
});

test('classify: needs you, in motion, projects A to Z, resting', () => {
    const wins = [
        w('w1', {title: 'notes', lastUsed: now - 10 * 60e3}),
        w('w2', {title: 'old thing', lastUsed: now - 2 * H}),
        w('w3', {title: 'a.rs — voxity — Code', lastUsed: now - 5 * H}),
        w('w4', {title: 'Invoverse admin', lastUsed: now}),
        w('w5', {title: 'Save changes?', attention: true}),
        w('w6', {title: 'Voxity docs', lastUsed: now}),
    ];
    const r = P.classify(wins, {now, root, home});
    assert.deepEqual(r.map(x => x.id), ['needs', 'motion', 'p:Invoverse', 'p:Voxity', 'rest']);
    assert.deepEqual(ids(r, 'needs').windows, ['w5']);
    assert.ok(ids(r, 'needs').amber);
    assert.deepEqual(ids(r, 'motion').windows, ['w1']);
    assert.deepEqual(ids(r, 'p:Voxity').windows, ['w6']);
    assert.deepEqual(ids(r, 'p:Voxity').dots, ['w3']);      // not used for 5 hours: a dot
    assert.deepEqual(ids(r, 'rest').windows, ['w2']);
});

test('a dragged window stays in the group it was dragged to', () => {
    const wins = [w('w1', {title: 'Inbox - Gmail'}), w('w2', {title: 'a.rs — voxity — Code'})];
    const r = P.classify(wins, {now, root, home, assigned: {w1: 'p:Voxity', w2: 'motion'}});
    assert.deepEqual(ids(r, 'p:Voxity').windows, ['w1']);
    assert.deepEqual(ids(r, 'motion').windows, ['w2']);
});

test('dots: after dotHours, unless grown back; never for needs-you; 0 turns them off', () => {
    const wins = [w('w1', {lastUsed: now - 4 * H}), w('w2', {lastUsed: now - 4 * H}), w('w3', {lastUsed: now - 9 * H, attention: true})];
    const r = P.classify(wins, {now, root, home, grown: new Set(['w2'])});
    assert.deepEqual(ids(r, 'rest').dots, ['w1']);
    assert.deepEqual(ids(r, 'rest').windows, ['w2']);
    assert.deepEqual(ids(r, 'needs').windows, ['w3']);
    const off = P.classify(wins, {now, root, home, dotMs: 0});
    assert.deepEqual(ids(off, 'rest').dots, []);
});

test('places keep their order whatever is used last', () => {
    const a = P.classify([w('w1', {title: 'zeta — voxity'}), w('w2', {title: 'invoverse x'})], {now, root, home});
    const b = P.classify([w('w1', {title: 'zeta — voxity', lastUsed: now - 2 * H}), w('w2', {title: 'invoverse x'})], {now, root, home});
    assert.deepEqual(a.map(r => r.id), b.map(r => r.id));
    // and windows keep their order inside a place (by when they opened)
    const c = P.classify([w('w9'), w('w2'), w('w5')], {now, root, home});
    assert.deepEqual(ids(c, 'motion').windows, ['w2', 'w5', 'w9']);
});

test('assignmentFor and remembered drags', () => {
    assert.equal(P.assignmentFor('p:Voxity'), 'p:Voxity');
    assert.equal(P.assignmentFor('rest'), 'motion');
    assert.equal(P.assignmentFor('needs'), null);
    assert.equal(P.assignmentFor(null), null);
    let list = [];
    list = P.rememberAssignment(list, {app: 'code', title: 'x', region: 'p:A'});
    list = P.rememberAssignment(list, {app: 'code', title: 'x', region: 'p:B'});
    assert.equal(list.length, 1);
    assert.equal(P.recallAssignment(list, 'code', 'x'), 'p:B');
    assert.equal(P.recallAssignment(list, 'code', 'y'), null);
    for (let i = 0; i < 400; i++) list = P.rememberAssignment(list, {app: 'a', title: String(i), region: 'p:A'});
    assert.equal(list.length, 300);
});
