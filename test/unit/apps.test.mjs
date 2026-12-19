import test from 'node:test';
import assert from 'node:assert/strict';

import {allGroups, azGroups, bytesText, chipMounts, forNow, kindOf, kindsInOrder, letterOf, mostUsed, newToday,
    parseGroups, parseRecent, parseState, quiet, removeTarget, searchApps, seeInstalled, sourceOf,
    whenText} from '../../extension/lib/apps.js';

const H = 3600e3, D = 24 * H;
// Saturday 5 Dec 2026, 19:30 local time
const NOW = new Date(2026, 11, 5, 19, 30).getTime();
const at = (daysAgo, h, m = 0) => {
    const d = new Date(NOW - daysAgo * D);
    d.setHours(h, m, 0, 0);
    return d.getTime();
};

test('kinds: from the categories, the owner\'s Trading group, his own moves first', () => {
    assert.equal(kindOf({categories: 'GTK;Development;IDE;'}), 'Development');
    assert.equal(kindOf({categories: ['AudioVideo', 'Player']}), 'Sound & Video');
    assert.equal(kindOf({categories: 'Network;WebBrowser;'}), 'Internet');
    assert.equal(kindOf({categories: ''}), 'Other');
    assert.equal(kindOf({name: 'MetaTrader 5', categories: 'Wine;'}), 'Trading');
    assert.equal(kindOf({name: 'MetaEditor', categories: ''}), 'Trading');
    assert.equal(kindOf({name: 'CrossOver', categories: 'Utility;'}), 'Trading');
    assert.equal(kindOf({id: 'mt5.desktop', name: 'MetaTrader 5'}, {'mt5.desktop': 'Office'}), 'Office');
    assert.deepEqual(kindsInOrder(['Other', 'Zeta', 'Internet', 'Trading', 'Alpha']), ['Internet', 'Trading', 'Other', 'Alpha', 'Zeta']);
    assert.deepEqual(parseGroups('{"a.desktop":"Trading","b":3,"c":" "}'), {'a.desktop': 'Trading'});
    assert.deepEqual(parseGroups('nope'), {});
});

test('For now: only after three days of launches, the apps opened at this hour on two days or more', () => {
    const few = [['code.desktop', at(0, 19)], ['code.desktop', at(1, 19)]];
    assert.equal(forNow(few, NOW).ready, false);
    const L = [
        ['code.desktop', at(1, 19)], ['code.desktop', at(2, 20)], ['code.desktop', at(3, 18, 45)],
        ['term.desktop', at(1, 19, 10)], ['term.desktop', at(2, 19, 5)],
        ['mt5.desktop', at(1, 8)], ['mt5.desktop', at(2, 8)], ['mt5.desktop', at(3, 8)],   // the morning
        ['once.desktop', at(1, 19)],                                                       // one day only
    ];
    const r = forNow(L, NOW);
    assert.equal(r.ready, true);
    assert.deepEqual(r.apps.map(a => a.id), ['code.desktop', 'term.desktop']);
    // removed apps are left out
    assert.deepEqual(forNow(L, NOW, new Set(['term.desktop', 'mt5.desktop'])).apps.map(a => a.id), ['term.desktop']);
    // just after midnight, 23:30 counts as this hour
    const late = new Date(2026, 11, 5, 0, 20).getTime();
    const M = [['x', late - D - 50 * 60e3], ['x', late - 2 * D - 40 * 60e3], ['y', late - 3 * D + 12 * H], ['y', late - 4 * D + 12 * H]];
    assert.deepEqual(forNow(M, late).apps.map(a => a.id), ['x']);
});

test('Most used this week: by launches in seven days, once there are five over two days', () => {
    assert.equal(mostUsed([['a', at(0, 9)], ['a', at(0, 10)], ['b', at(0, 11)]], NOW).ready, false);
    const L = [['a', at(0, 9)], ['b', at(1, 9)], ['b', at(2, 9)], ['b', at(3, 9)], ['c', at(1, 9)], ['old', at(9, 9)],
        ['old', at(10, 9)], ['old', at(11, 9)]];
    const r = mostUsed(L, NOW);
    assert.equal(r.ready, true);
    // a tie goes to the one opened last
    assert.deepEqual(r.apps.map(a => a.id), ['b', 'a', 'c']);
});

test('Quiet: apps not opened for 60 days, only after 60 days of watching', () => {
    assert.equal(quiet(['a', 'b'], [], NOW - 10 * D, NOW).ready, false);
    const r = quiet(['a', 'b', 'c'], [['a', NOW - 5 * D], ['b', NOW - 70 * D]], NOW - 90 * D, NOW);
    assert.deepEqual(r, {ready: true, apps: ['b', 'c']});
});

test('New today: seen in the last day, never the apps there at the first look', () => {
    const since = NOW - 3 * D;
    const seen = {'old.desktop': since, 'new.desktop': NOW - 2 * H, 'week.desktop': NOW - 2 * D, 'newer.desktop': NOW - H};
    assert.deepEqual(newToday(seen, since, NOW), ['newer.desktop', 'new.desktop']);
    // the first look: everything installed is "there", nothing is new
    let {state} = seeInstalled(parseState('', NOW), ['a', 'b'], NOW);
    assert.equal(state.since, NOW);
    assert.deepEqual(newToday(state.seen, state.since, NOW + 60 * 60e3), []);
    // an install later is new; a removal is forgotten
    ({state} = seeInstalled(state, ['a', 'c'], NOW + 2 * H));
    assert.deepEqual(Object.keys(state.seen).sort(), ['a', 'c']);
    assert.deepEqual(newToday(state.seen, state.since, NOW + 3 * H), ['c']);
    assert.equal(seeInstalled(state, ['a', 'c'], NOW + 4 * H).changed, false);
});

test('the state file: bad lines dropped, launches older than 120 days pruned', () => {
    const s = parseState(JSON.stringify({since: 5, seen: {a: 1}, launches: [['a', NOW - 200 * D], ['b', NOW], 'x', [3, 4]]}), NOW);
    assert.deepEqual(s, {since: 5, seen: {a: 1}, launches: [['b', NOW]]});
    assert.deepEqual(parseState('{', NOW), {since: null, seen: {}, launches: []});
});

test('A-Z: letters in order, Urdu names under their own letter, digits under #; by kind and recent', () => {
    const apps = [{id: 1, name: 'Firefox', kind: 'Internet'}, {id: 2, name: 'files', kind: 'Utilities'},
        {id: 3, name: 'GNU Image Manipulation Program', kind: 'Graphics'}, {id: 4, name: 'اردو لغت', kind: 'Office'},
        {id: 5, name: '7-Zip', kind: 'Utilities'}, {id: 6, name: 'Écran', kind: 'Utilities'}];
    const g = azGroups(apps);
    assert.deepEqual(g.map(x => x.key), ['#', 'E', 'F', 'G', 'ا']);
    assert.deepEqual(g.find(x => x.key === 'F').apps.map(a => a.name), ['files', 'Firefox']);
    assert.equal(letterOf('GNU Image Manipulation Program'), 'G');
    assert.deepEqual(allGroups(apps, 'kind').map(x => x.key), ['Internet', 'Office', 'Graphics', 'Utilities']);
    const r = allGroups(apps, 'recent', [[2, NOW - H], [1, NOW - 2 * H], [2, NOW - 3 * H]]);
    assert.deepEqual(r.map(x => [x.key, x.apps.map(a => a.id)]),
        [['Opened lately', [2, 1]], ['Not opened yet', [5, 6, 3, 4]]]);
});

test('the Launcher\'s search: fuzzy names, words and the kind', () => {
    const apps = [{id: 'mt5', name: 'MetaTrader 5', kind: 'Trading', words: 'trading forex'},
        {id: 'me', name: 'MetaEditor', kind: 'Trading', words: 'mql5'}, {id: 'ff', name: 'Firefox', kind: 'Internet', words: 'browser web'},
        {id: 'gedit', name: 'Text Editor', kind: 'Utilities', words: 'gedit notepad'}];
    assert.deepEqual(searchApps('meta', apps).map(a => a.id), ['me', 'mt5']);
    assert.deepEqual(searchApps('frfx', apps).map(a => a.id), ['ff']);
    assert.deepEqual(searchApps('browser', apps).map(a => a.id), ['ff']);
    assert.deepEqual(searchApps('trading', apps).map(a => a.id).sort(), ['me', 'mt5']);
    assert.deepEqual(searchApps('', apps), []);
});

test('when, in words', () => {
    assert.equal(whenText(at(0, 9, 5), NOW), 'today 09:05');
    assert.equal(whenText(at(1, 22, 40), NOW), 'yesterday 22:40');
    assert.equal(whenText(at(1, 22, 40), NOW).length > 0, true);
    assert.equal(whenText(at(4, 22, 40), NOW), 'Tuesday 22:40');
    assert.equal(whenText(at(30, 8), NOW), '5 Nov');
});

test('recent files from recently-used.xbel: newest first, files only, the app that opened them', () => {
    const xml = `<?xml version="1.0"?><xbel>
      <bookmark href="file:///home/r/stage-v4.md" added="2026-12-05T10:00:00Z" modified="2026-12-05T10:00:00Z" visited="2026-12-05T10:00:00Z">
        <info><metadata><bookmark:applications>
          <bookmark:application name="Text Editor" exec="&apos;gnome-text-editor %u&apos;" modified="2026-12-05T11:00:00Z" count="2"/>
        </bookmark:applications></metadata></info></bookmark>
      <bookmark href="https://example.com/x" added="" modified="2026-12-05T12:00:00Z"></bookmark>
      <bookmark href="file:///home/r/Pictures/Screenshot%20From%20today.png" modified="2026-12-05T09:00:00Z" visited="2026-12-05T09:00:00Z">
        <info><metadata><bookmark:applications>
          <bookmark:application name="gnome-shell" exec="&apos;gio open %u&apos;" modified="2026-12-05T09:00:00Z" count="1"/>
        </bookmark:applications></metadata></info></bookmark>
    </xbel>`;
    const r = parseRecent(xml);
    assert.deepEqual(r.map(f => [f.name, f.ext, f.app]), [['stage-v4.md', 'MD', 'Text Editor'],
        ['Screenshot From today.png', 'PNG', '']]);
    assert.equal(r[1].path, '/home/r/Pictures/Screenshot From today.png');
});

test('where an app came from and what Remove… opens (never a removal itself)', () => {
    const dataHome = '/home/r/.local/share';
    assert.equal(sourceOf('/var/lib/snapd/desktop/applications/firefox_firefox.desktop'), 'snap');
    assert.equal(sourceOf('/var/lib/flatpak/exports/share/applications/org.x.App.desktop'), 'flatpak');
    assert.equal(sourceOf('/usr/share/applications/org.gnome.Calculator.desktop', {dataHome}), 'apt');
    assert.equal(sourceOf(`${dataHome}/applications/mt5.desktop`, {dataHome, exec: 'env WINEPREFIX=x wine64 terminal64.exe'}), 'wine');
    assert.equal(sourceOf(`${dataHome}/applications/mine.desktop`, {dataHome}), 'own');
    assert.deepEqual(removeTarget({id: 'firefox_firefox.desktop', source: 'snap'}), {how: 'app-center', uri: 'snap://firefox'});
    assert.deepEqual(removeTarget({id: 'x.desktop', source: 'snap', snap: 'chatgpt'}), {how: 'app-center', uri: 'snap://chatgpt'});
    assert.deepEqual(removeTarget({id: 'org.gnome.Calculator.desktop', source: 'apt'}),
        {how: 'app-center', uri: 'appstream://org.gnome.Calculator'});
    assert.deepEqual(removeTarget({id: 'mt5.desktop', source: 'wine', uninstaller: 'uninstall-mt5.desktop'}),
        {how: 'uninstaller', app: 'uninstall-mt5.desktop'});
    assert.deepEqual(removeTarget({id: 'mine.desktop', source: 'own', folder: '/home/r/apps'}),
        {how: 'folder', uri: 'file:///home/r/apps'});
});

test('the device chip: removable drives only, while they can be ejected or unmounted; free space in words', () => {
    const m = [{name: 'SANDISK', removable: true, canEject: true, canUnmount: true},
        {name: 'Root', removable: false, canEject: false, canUnmount: false},
        {name: 'Phone', removable: false, canEject: true, canUnmount: true},
        {name: 'Shadow', removable: true, canEject: true, canUnmount: true, shadowed: true},
        {name: 'archive.zip', removable: false, canEject: false, canUnmount: true}];
    assert.deepEqual(chipMounts(m).map(x => x.name), ['SANDISK', 'Phone']);
    assert.equal(bytesText(58e9), '58 GB');
    assert.equal(bytesText(1.25e12), '1.3 TB');
    assert.equal(bytesText(512), '512 bytes');
});
