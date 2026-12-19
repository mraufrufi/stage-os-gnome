import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';

import {KEY_ROWS, clipLine, forget, formatAccel, keySheet, listClips, looksSecret, parseEmojiTest, pin, remember,
    searchEmoji, useEmoji} from '../../extension/lib/tools.js';

test('clipboard history: newest first, a copy again moves up and keeps its pin, blanks are not kept', () => {
    let h = [];
    h = remember(h, 'one', {now: 1});
    h = remember(h, 'two', {now: 2});
    h = remember(h, '   ', {now: 3});
    h = remember(h, null, {now: 3});
    assert.deepEqual(h.map(x => x.text), ['two', 'one']);
    h = pin(h, 'one');
    h = remember(h, 'one', {now: 4});
    assert.deepEqual(h.map(x => [x.text, x.pinned, x.at]), [['one', true, 4], ['two', false, 2]]);
    assert.deepEqual(forget(h, 'two').map(x => x.text), ['one']);
});

test('clipboard history: at most 50 unpinned; pinned ones stay; the list shows pinned first and narrows by words', () => {
    let h = [];
    h = remember(h, 'keep me', {now: 0});
    h = pin(h, 'keep me');
    for (let i = 1; i <= 60; i++) h = remember(h, `item ${i}`, {now: i});
    assert.equal(h.length, 51);
    assert.ok(h.some(x => x.text === 'keep me'), 'the pinned one fell off');
    assert.ok(!h.some(x => x.text === 'item 10'), 'an old one is still there');
    const l = listClips(h);
    assert.equal(l[0].text, 'keep me');
    assert.equal(l[1].text, 'item 60');
    assert.deepEqual(listClips(h, 'ITEM 59').map(x => x.text), ['item 59']);
    assert.deepEqual(listClips(h, 'keep  me'), [h.find(x => x.text === 'keep me')]);
});

test('a copy a password manager marks is never kept; long text folds to one line', () => {
    assert.ok(looksSecret(['text/plain', 'x-kde-passwordManagerHint']));
    assert.ok(!looksSecret(['text/plain', 'UTF8_STRING']));
    assert.ok(!looksSecret());
    assert.equal(clipLine('a\n\n b\tc'), 'a b c');
    assert.equal(clipLine('x'.repeat(200), 10), `${'x'.repeat(9)}…`);
});

const SAMPLE = `# group: Smileys & Emotion
1F600 ; fully-qualified # 😀 E1.0 grinning face
263A FE0F ; fully-qualified # ☺️ E0.6 smiling face
263A ; unqualified # ☺ E0.6 smiling face
# group: People & Body
1F44D ; fully-qualified # 👍 E0.6 thumbs up
1F44D 1F3FB ; fully-qualified # 👍🏻 E1.0 thumbs up: light skin tone
# group: Component
1F3FB ; fully-qualified # 🏻 E1.0 light skin tone
`;

test('emoji: read from Unicode\'s list, plain ones only, found by the start of their words', () => {
    const list = parseEmojiTest(SAMPLE);
    assert.deepEqual(list, [
        {e: '😀', name: 'grinning face', group: 'Smileys & Emotion'},
        {e: '☺️', name: 'smiling face', group: 'Smileys & Emotion'},
        {e: '👍', name: 'thumbs up', group: 'People & Body'},
    ]);
    assert.deepEqual(searchEmoji(list, 'thu up').map(x => x.e), ['👍']);
    assert.deepEqual(searchEmoji(list, 'face').map(x => x.e).sort(), ['😀', '☺️'].sort());
    assert.deepEqual(searchEmoji(list, 'smiling face').map(x => x.e), ['☺️'], 'the whole name leads');
    assert.deepEqual(searchEmoji(list, 'zzz'), []);
    assert.equal(searchEmoji(list, '').length, 3);
    assert.deepEqual(useEmoji(['a', 'b', 'c'], 'b', 2), ['b', 'a']);
});

test('emoji: the laptop\'s own Unicode list reads whole', {skip: !existsSync('/usr/share/unicode/emoji/emoji-test.txt')}, () => {
    const list = parseEmojiTest(readFileSync('/usr/share/unicode/emoji/emoji-test.txt', 'utf8'));
    assert.ok(list.length > 1500, `${list.length}`);
    assert.equal(searchEmoji(list, 'thumbs up')[0].e, '👍');
    assert.ok(searchEmoji(list, 'heart').length > 10);
});

test('keys: GNOME\'s accelerators as people read them; the sheet groups, narrows, leaves out unset keys', () => {
    assert.equal(formatAccel('<Super><Shift>v'), 'Super+Shift+V');
    assert.equal(formatAccel('<Alt>Above_Tab'), 'Alt+`');
    assert.equal(formatAccel('<Primary><Alt>Delete'), 'Ctrl+Alt+Delete');
    assert.equal(formatAccel('<Super>slash'), 'Super+/');
    assert.equal(formatAccel('<Control><Super>Left'), 'Ctrl+Super+←');
    assert.equal(formatAccel('XF86ScreenSaver'), 'ScreenSaver');
    assert.equal(formatAccel(''), '');
    const rows = [{group: 'Windows', what: 'Close', keys: ['Alt+F4']}, {group: 'Windows', what: 'Maximise', keys: []},
        {group: 'System', what: 'Lock the screen', keys: ['Super+L']}];
    assert.deepEqual(keySheet(rows).map(g => [g.group, g.items.length]), [['Windows', 1], ['System', 1]]);
    assert.deepEqual(keySheet(rows, 'super').map(g => g.group), ['System']);
    assert.ok(KEY_ROWS.every(([g, w, where]) => g && w && (where.fixed || where.ours || (where.schema && where.key))));
});
