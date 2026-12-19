import test from 'node:test';
import assert from 'node:assert/strict';

import {ACTIONS, actionAvailable, calc, compose, convert, defaultRow, formatNumber, fuzzy, isHelp, remoteGroup,
    webUrl} from '../../extension/lib/composer.js';

const APPS = [
    {id: 'firefox_firefox.desktop', name: 'Firefox', words: 'Web Browser internet www firefox'},
    {id: 'org.gnome.Nautilus.desktop', name: 'Files', words: 'File Manager folder explorer nautilus'},
    {id: 'org.gnome.Terminal.desktop', name: 'Terminal', words: 'shell prompt command line gnome-terminal'},
    {id: 'org.gnome.Settings.desktop', name: 'Settings', words: 'preferences control center gnome-control-center'},
    {id: 'org.gnome.TextEditor.desktop', name: 'Text Editor', words: 'text editor notepad gnome-text-editor'},
    {id: 'org.gnome.clocks.desktop', name: 'Clocks', words: 'time timer alarm world clock stopwatch'},
];

test('fuzzy: exact, prefix, word start, inside, then letters in order', () => {
    assert.equal(fuzzy('firefox', 'Firefox'), 1);
    assert.equal(fuzzy('fire', 'Firefox'), 0.95);
    assert.equal(fuzzy('edi', 'Text Editor'), 0.85);
    assert.equal(fuzzy('efo', 'Firefox'), 0.7);
    const frfx = fuzzy('frfx', 'Firefox');
    assert.ok(frfx > 0.5 && frfx < 0.7, `frfx ${frfx}`);
    assert.ok(fuzzy('rfx', 'Firefox') < frfx, 'starting at a word is better');
    assert.equal(fuzzy('xyz', 'Firefox'), 0);
    assert.equal(fuzzy('dark', 'Advanced Network Configuration'), 0, 'too spread out');
    assert.ok(fuzzy('txed', 'Text Editor') > 0.5);
    assert.equal(fuzzy('', 'Firefox'), 0);
    assert.equal(fuzzy('a', null), 0);
});

test('the calculator: order, brackets, powers, and not just any text', () => {
    assert.equal(calc('12*7'), 84);
    assert.equal(calc('2+3*4'), 14);
    assert.equal(calc('(2+3)*4'), 20);
    assert.equal(calc('2^3^2'), 512);
    assert.equal(calc('-3+5'), 2);
    assert.equal(calc('10 % 4'), 2);
    assert.equal(calc('7 × 6 ÷ 2'), 21);
    assert.equal(calc('1,000+1'), 1001);
    assert.equal(calc('0.1+0.2'), 0.3);
    for (const no of ['12', '-5', 'abc', '1/0', '(1+2', '1+', '2**3', 'rm -rf', '1.2.3+1'])
        assert.equal(calc(no), null, no);
});

test('units and temperatures', () => {
    assert.deepEqual(convert('5 km in miles'), {value: 3.10686, text: '5 km = 3.10686 miles'});
    assert.deepEqual(convert('30 c to f'), {value: 86, text: '30 °C = 86 °F'});
    assert.equal(convert('2 gb as mb').value, 2000);
    assert.equal(convert('1 gib in mib').value, 1024);
    assert.equal(convert('90 min in hours').value, 1.5);
    assert.equal(convert('5 km in kg'), null);
    assert.equal(convert('five km in miles'), null);
});

test('numbers read with thousands commas', () => {
    assert.equal(formatNumber(1234567.5), '1,234,567.5');
    assert.equal(formatNumber(-1000), '-1,000');
    assert.equal(formatNumber(84), '84');
    assert.equal(formatNumber(1e21), '1e+21');
});

test('frfx: Firefox is the top hit and Enter opens it', () => {
    const rows = compose('frfx', {apps: APPS});
    assert.equal(rows[0].group, 'Top hit');
    assert.equal(rows[0].label, 'Firefox');
    assert.equal(rows[0].kind, 'app');
    assert.equal(rows[0].from, 'Apps');
    assert.equal(defaultRow(rows), 0);
    // the web and Mantiq rows are always there, last
    assert.deepEqual(rows.slice(-2).map(r => r.kind), ['web', 'ask']);
});

test('a sentence goes to Mantiq unless something matches well', () => {
    const rows = compose('when is my next meeting', {apps: APPS});
    assert.ok(!rows.some(r => r.group === 'Top hit'), JSON.stringify(rows.map(r => r.group)));
    assert.equal(rows[defaultRow(rows)].kind, 'ask');
    assert.equal(rows[defaultRow(rows)].id, 'when is my next meeting');
});

test('groups keep the template order: answer, top hit, apps, windows, files, settings, actions, others, web, Mantiq',
    () => {
        const rows = compose('te', {
            apps: APPS,
            windows: [{id: 1, title: 'notes.txt — Text Editor', app: 'Text Editor'}],
            remote: [
                {group: 'Characters', provider: 'c', items: [{id: 'x', name: 'Teacup'}]},
                {group: 'Files', provider: 'n', items: [{id: 'file:///home/r/test.md', name: 'test.md',
                    description: '~/'}]},
                {group: 'Settings', provider: 's', items: [{id: 'display', name: 'Displays'}]},
            ],
        });
        const groups = [...new Set(rows.map(r => r.group))];
        assert.deepEqual(groups, ['Top hit', 'Apps', 'Windows', 'Files', 'Settings', 'Actions', 'Characters', 'Web',
            'Mantiq']);
        assert.equal(rows.find(r => r.group === 'Files').sub, '~/');
        assert.equal(rows.find(r => r.group === 'Settings').sub, 'Settings');
    });

test('a sum: the answer leads and Enter copies it; GNOME\'s calculator is not repeated', () => {
    const rows = compose('12*7', {apps: APPS, remote: [{group: 'Calculator', provider: 'calc', items: [{id: '84',
        name: '84'}]}]});
    assert.equal(rows[0].group, 'Calculator');
    assert.equal(rows[0].label, '= 84');
    assert.equal(rows[0].kind, 'copy');
    assert.equal(rows[0].id, '84');
    assert.equal(rows.filter(r => r.group === 'Calculator').length, 1);
    assert.equal(defaultRow(rows), 0);
    const u = compose('5 km in miles');
    assert.equal(u[0].label, '= 3.10686');
});

test('actions: labels follow the state, lockdown and missing hardware hide them', () => {
    assert.equal(compose('dark', {state: {dark: false}})[0].label, 'Turn on dark style');
    assert.equal(compose('dark', {state: {dark: true}})[0].label, 'Turn off dark style');
    assert.ok(!compose('wifi', {state: {}}).some(r => r.kind === 'action' && r.id === 'wifi'), 'no Wi-Fi device, no Wi-Fi row');
    assert.equal(compose('wifi', {state: {wifi: true}})[0].label, 'Turn off Wi-Fi');
    assert.ok(!compose('lock', {state: {can: {lock: false}}}).some(r => r.kind === 'action' && r.id === 'lock'));
    assert.equal(compose('lock', {state: {}})[0].id, 'lock');
    assert.equal(compose('shut down')[0].id, 'poweroff');
    assert.equal(actionAvailable('dark'), true);
    assert.ok(ACTIONS.every(([id, , words]) => id && words));
});

test('the web row sends nothing itself: just the address it would open', () => {
    const rows = compose('stage os gnome');
    const web = rows.find(r => r.kind === 'web');
    assert.equal(web.id, 'https://duckduckgo.com/?q=stage%20os%20gnome');
    assert.equal(webUrl('a&b', 'https://www.google.com/search?q=%s'), 'https://www.google.com/search?q=a%26b');
    assert.equal(webUrl('x', 'not a template'), 'https://duckduckgo.com/?q=x');
    assert.ok(!compose('a').some(r => r.kind === 'web'), 'one letter is not a web search');
});

test('? shows the help, each row fills the composer', () => {
    assert.ok(isHelp('?') && isHelp(' help ') && isHelp('What can you do?') && !isHelp('helpful'));
    const rows = compose('?');
    assert.ok(rows.length >= 6);
    assert.ok(rows.every(r => r.kind === 'fill' && r.group === 'Help'));
    assert.equal(defaultRow(rows), 0);
    assert.deepEqual(compose('   '), []);
    assert.equal(defaultRow([]), -1);
});

test('search providers land in their groups', () => {
    assert.equal(remoteGroup('org.gnome.Nautilus.desktop', 'Files'), 'Files');
    assert.equal(remoteGroup('org.gnome.Settings.desktop', 'Settings'), 'Settings');
    assert.equal(remoteGroup('org.gnome.Calculator.desktop', 'Calculator'), 'Calculator');
    assert.equal(remoteGroup('org.gnome.Characters.desktop', 'Characters'), 'Characters');
    assert.equal(remoteGroup('x.desktop', ''), 'x.desktop');
});

test('scattered letters count in names, not in keyword lists', () => {
    const disks = {id: 'disks', name: 'Disks', words: 'disk drive partition fdisk usb gnome-disk-utility'};
    assert.ok(!compose('display', {apps: [disks]}).some(r => r.kind === 'app'), 'display is not Disks');
    assert.ok(compose('partition', {apps: [disks]}).some(r => r.kind === 'app' && r.id === 'disks'));
    assert.ok(compose('dsks', {apps: [disks]}).some(r => r.kind === 'app' && r.id === 'disks'));
});

test('at most five a group, best first', () => {
    const apps = Array.from({length: 9}, (_, i) => ({id: `a${i}`, name: `Tool ${i}`, words: ''}));
    const rows = compose('tool', {apps});
    assert.equal(rows.filter(r => r.kind === 'app').length, 5);
});

test('focus modes: "focus work" leads with Work; End only while one is on; none without the Focus', () => {
    let r = compose('focus work', {state: {focus: 'off'}});
    assert.equal(r[0].group, 'Top hit');
    assert.equal(r[0].id, 'focus-work');
    assert.ok(!r.some(x => x.id === 'focus-off'));
    r = compose('focus', {state: {focus: 'work', focusLabel: 'Work'}});
    assert.ok(r.some(x => x.id === 'focus-off' && x.label === 'End Work'));
    assert.ok(!r.some(x => x.id === 'focus-work'), 'the mode that is on is not offered again');
    assert.equal(compose('prayer', {state: {focus: 'off'}})[0].id, 'focus-prayer');
    assert.ok(!compose('focus work', {}).some(x => x.id?.startsWith('focus-')));
    assert.equal(fuzzy('focus work', 'Focus: Work'), 1, 'punctuation does not count');
});

test('named views: saving leads, a kept view comes back by its name, forgetting only what is kept', () => {
    const views = [{name: 'morning', count: 3}, {name: 'deep work', count: 1}];
    let r = compose('save this as evening', {views});
    assert.equal(r[0].group, 'Top hit');
    assert.equal(r[0].kind, 'view-save');
    assert.equal(r[0].label, 'Save these windows as “evening”');
    assert.equal(defaultRow(r), 0);
    r = compose('save this as morning', {views});
    assert.match(r[0].sub, /replaces/);
    r = compose('morning', {views});
    assert.equal(r[0].kind, 'view');
    assert.equal(r[0].label, 'Bring back “morning”');
    assert.equal(r[0].sub, 'Named view · 3 windows');
    assert.equal(compose('deep', {views}).find(x => x.kind === 'view').sub, 'Named view · 1 window');
    assert.equal(compose('forget morning', {views})[0].kind, 'view-forget');
    assert.ok(!compose('forget nothing', {views}).some(x => x.kind === 'view-forget'));
    assert.ok(!compose('morning', {}).some(x => x.kind.startsWith('view')));
});

test('the tools: clipboard, emoji and the keys sheet by name, only with the Tools there', () => {
    assert.equal(compose('clipboard', {state: {tools: true}})[0].id, 'clipboard');
    assert.equal(compose('emoji', {state: {tools: true}})[0].id, 'emoji');
    assert.equal(compose('shortcuts', {state: {tools: true}})[0].id, 'keys');
    assert.ok(!compose('emoji', {}).some(x => x.kind === 'action' && x.id === 'emoji'));
});

test('the template\'s modes from the composer: meeting, presenting, travel', () => {
    assert.equal(compose('meeting', {state: {focus: 'off'}})[0].id, 'focus-meeting');
    assert.equal(compose('presenting', {state: {focus: 'off'}})[0].id, 'focus-presenting');
    assert.equal(compose('travel', {state: {focus: 'off'}})[0].id, 'focus-travel');
});

// 12 Dec: App Center sent whole paragraphs as a row's detail; a row is one line
test('a result row is one line: line breaks fold, long text ends with an ellipsis', async () => {
    const {oneLine} = await import('../../extension/lib/composer.js');
    assert.equal(oneLine('Wuniq is now called KaKeKiKoKu Studio.\n\nKaKeKiKoKu Studio is a knowledge system.'),
        'Wuniq is now called KaKeKiKoKu Studio. KaKeKiKoKu Studio is a knowledge system.');
    const long = oneLine('word '.repeat(80));
    assert.ok(long.length <= 140 && long.endsWith('…'));
    assert.equal(oneLine(null), '');
    assert.equal(oneLine('  Firefox  '), 'Firefox');
});

// 13 Dec: a card's question went to App Center's search on every key ("bad query")
test('questions about a card and long sentences are not searched for apps and files', async () => {
    const {searchable} = await import('../../extension/lib/composer.js');
    assert.equal(searchable('firefox'), true);
    assert.equal(searchable('About “Renew the domain”: what should I do?'), false);
    assert.equal(searchable('x'.repeat(81)), false);
    assert.equal(searchable('   '), false);
});
