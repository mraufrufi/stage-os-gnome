import test from 'node:test';
import assert from 'node:assert/strict';

import {LAYOUTS, addGroup, allZones, dropView, findView, leaveGroup, matchView, nextEmpty, parseViews, putView,
    readingOrder, switcherEntries, viewCommand, zoneRect} from '../../extension/lib/windows.js';

const W = (id, app, title = '') => ({id, app, title});

test('the switcher lists windows most recent first, a snap group as one entry at its newest window', () => {
    const wins = [W(1, 'Firefox', 'Mail'), W(2, 'Terminal', 'bash'), W(3, 'Files', 'Home'), W(4, 'Text Editor', 'notes')];
    const e = switcherEntries(wins, [{ids: [4, 2]}]);
    assert.deepEqual(e.map(x => x.ids), [[1], [2, 4], [3]]);
    assert.equal(e[1].group, true);
    assert.equal(e[1].label, 'Terminal + Text Editor');
    assert.equal(e[1].sub, 'Snap group · 2 windows');
    assert.deepEqual(e[0], {ids: [1], group: false, label: 'Firefox', sub: 'Mail'});
});

test('a snap group with a window gone is just windows again; a window is in one entry only', () => {
    const wins = [W(1, 'A'), W(2, 'B'), W(3, 'C')];
    assert.deepEqual(switcherEntries(wins, [{ids: [2, 9]}]).map(x => x.ids), [[1], [2], [3]]);
    // two groups sharing a window: the first that fits wins, the other's windows stay single
    assert.deepEqual(switcherEntries(wins, [{ids: [1, 2]}, {ids: [2, 3]}]).map(x => x.ids), [[1, 2], [3]]);
    assert.deepEqual(switcherEntries(wins, [{ids: [3]}]).map(x => x.ids), [[1], [2], [3]], 'one window is no group');
    assert.equal(switcherEntries([W(5, '', 'Untitled')])[0].label, 'Untitled');
    assert.equal(switcherEntries([W(5, 'Clocks', 'Clocks')])[0].sub, '');
    assert.deepEqual(switcherEntries([]), []);
});

test('Tab goes place by place, then row by row inside a place', () => {
    const a = {x: 0, y: 0}, b = {x: 1000, y: 0}, c = {x: 0, y: 800};
    const order = readingOrder([
        {id: 'c1', x: 50, y: 900, region: c},
        {id: 'b1', x: 1050, y: 100, region: b},
        {id: 'a2', x: 500, y: 100, region: a},
        {id: 'a3', x: 50, y: 500, region: a},
        {id: 'a1', x: 50, y: 100, region: a},
    ]);
    assert.deepEqual(order, ['a1', 'a2', 'a3', 'b1', 'c1']);
});

test('snap zones fill the work area with even gaps, in whole pixels', () => {
    const area = {x: 0, y: 0, w: 1920, h: 1027};
    const [l, r] = [0, 1].map(i => zoneRect('halves', i, area));
    assert.deepEqual(l, {x: 8, y: 8, w: 948, h: 1011});
    assert.equal(r.x, l.x + l.w + 8);
    assert.equal(r.x + r.w, 1920 - 8);
    const q = [0, 1, 2, 3].map(i => zoneRect('quarters', i, {x: 100, y: 50, w: 1000, h: 600}));
    assert.equal(q[2].y, q[0].y + q[0].h + 8);
    assert.equal(q[3].y + q[3].h, 650 - 8);
    for (const [id, L] of Object.entries(LAYOUTS)) {
        assert.equal(L.zones.length, L.names.length, id);
        for (let i = 0; i < L.zones.length; i++) {
            const z = zoneRect(id, i, area);
            assert.ok(Number.isInteger(z.x) && Number.isInteger(z.w) && z.w > 0 && z.h > 0, id);
            assert.ok(z.x >= 8 && z.x + z.w <= 1912 && z.y + z.h <= 1019, `${id} ${i}`);
        }
    }
    // two thirds and one third: the big one is twice the small one, near enough
    const [big, small] = [0, 1].map(i => zoneRect('twothirds', i, area));
    assert.ok(Math.abs(big.w - 2 * small.w - 8) <= 2, `${big.w} ${small.w}`);
});

test('the picker steps through every zone; assist asks for the first empty one', () => {
    const z = allZones();
    assert.equal(z.length, 2 + 2 + 3 + 3 + 4);
    assert.deepEqual(z[0], {layout: 'halves', zone: 0, label: 'Halves: left half'});
    assert.equal(z.at(-1).label, 'Quarters: bottom right');
    assert.equal(nextEmpty([1, null, null]), 1);
    assert.equal(nextEmpty([1, 2]), -1);
    assert.equal(nextEmpty([null, 3]), 0);
});

test('named views: the composer\'s words', () => {
    for (const q of ['save this as morning', 'Save these windows as morning', 'save as morning', 'keep my windows as morning',
        'save view as “morning”', 'save this layout as morning'])
        assert.deepEqual(viewCommand(q), {save: 'morning'}, q);
    assert.deepEqual(viewCommand('save this as  deep   work '), {save: 'deep work'});
    assert.equal(viewCommand('save this as ' + 'x'.repeat(60)).save.length, 40);
    for (const q of ['forget morning', 'delete view morning', 'remove the morning view'])
        assert.deepEqual(viewCommand(q), {forget: 'morning'}, q);
    for (const q of ['save', 'save this as', 'save as ""', 'morning', 'saved as morning', 'forget', ''])
        assert.equal(viewCommand(q), null, q);
});

test('named views: kept by name, newest first; windows matched by app and title, each once', () => {
    let v = putView([], {name: 'Morning', windows: []});
    v = putView(v, {name: 'evening', windows: []});
    v = putView(v, {name: 'morning', windows: [1]});
    assert.deepEqual(v.map(x => x.name), ['morning', 'evening']);
    assert.equal(findView(v, 'MORNING').windows.length, 1);
    assert.deepEqual(dropView(v, 'Evening').map(x => x.name), ['morning']);
    assert.equal(putView(Array.from({length: 30}, (_, i) => ({name: `v${i}`})), {name: 'new'}).length, 20);
    const saved = [{app: 'te', title: 'notes'}, {app: 'te', title: 'todo'}, {app: 'clocks', title: 'Clocks'},
        {app: 'gone', title: 'x'}, {app: '', title: 'no app'}];
    const open = [{id: 1, app: 'te', title: 'todo'}, {id: 2, app: 'te', title: 'other'}, {id: 3, app: 'clocks', title: 'Clocks'}];
    assert.deepEqual(matchView(saved, open), [2, 1, 3, null, null]);
    assert.deepEqual(parseViews('[{"name":"a","windows":[]},{"name":3},null]'), [{name: 'a', windows: []}]);
    assert.deepEqual(parseViews('nope'), []);
    assert.deepEqual(parseViews('{}'), []);
});

test('snap groups: two windows or more; a window is in one group; one leaving breaks its group', () => {
    let g = [];
    ({groups: g} = addGroup(g, 'halves', [1, null], 5));
    assert.deepEqual(g, [], 'one window is no group');
    ({groups: g} = addGroup(g, 'halves', [1, 2], 5));
    ({groups: g} = addGroup(g, 'thirds', [3, 4, null], 6));
    assert.deepEqual(g.map(x => x.ids), [[1, 2], [3, 4]]);
    const r = addGroup(g, 'quarters', [2, 5, null, 3], 7);
    assert.deepEqual(r.groups.map(x => x.ids), [[2, 5, 3]], 'older groups that share a window go');
    assert.deepEqual(r.group.zones, [2, 5, null, 3]);
    assert.equal(r.group.layout, 'quarters');
    assert.equal(addGroup(r.groups, 'quarters', [2, 5, null, 3], 8).groups.length, 1, 'the same arrangement once');
    assert.deepEqual(leaveGroup(g, 4).map(x => x.ids), [[1, 2]]);
    assert.deepEqual(leaveGroup(g, 9), g);
});
