import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';

import {NEWS, WELCOME, newer, slidesFor, welcomeKind} from '../../extension/lib/welcome.js';

const meta = JSON.parse(readFileSync(new URL('../../extension/metadata.json', import.meta.url), 'utf8'));
const pictures = new URL('../../extension/welcome/', import.meta.url);

test('welcome card: which card, if any', () => {
    // a first install: nothing seen, nothing set: the welcome
    assert.equal(welcomeKind({seen: '', current: '1.2.30', configured: false}), 'welcome');
    // an update from a version before the card (settings of its own, nothing seen): this version's news
    assert.equal(welcomeKind({seen: '', current: '1.2.30', configured: true}), 'news');
    // an update after it: the news of the newer version
    assert.equal(welcomeKind({seen: '1.2.29', current: '1.2.30', configured: true}), 'news');
    // seen already, or a version without news, or an older one (installed again): nothing
    assert.equal(welcomeKind({seen: '1.2.30', current: '1.2.30', configured: true}), null);
    assert.equal(welcomeKind({seen: '1.2.30', current: '1.2.31', configured: true}), null);
    assert.equal(welcomeKind({seen: '1.2.31', current: '1.2.30', configured: true}), null);
    assert.equal(welcomeKind({seen: '', current: '1.2.31', configured: true}), null);
    // no version known: nothing
    assert.equal(welcomeKind({seen: '', current: '', configured: false}), null);
});

test('welcome card: versions compare by number', () => {
    assert.ok(newer('1.2.30', '1.2.9'));
    assert.ok(newer('1.3', '1.2.30'));
    assert.ok(!newer('1.2.30', '1.2.30'));
    assert.ok(!newer('1.2.29', '1.2.30'));
    assert.ok(!newer('1.2.x', '1.2.1'));
});

test('welcome card: every slide has a title, words and its picture in the extension', () => {
    const all = [...WELCOME, ...Object.values(NEWS).flat()];
    assert.ok(WELCOME.length >= 3);
    for (const s of all) {
        assert.ok(s.title && s.text && s.picture, JSON.stringify(s));
        assert.ok(existsSync(new URL(s.picture, pictures)), `missing picture ${s.picture}`);
    }
    assert.deepEqual(slidesFor('welcome', 'x'), WELCOME);
    assert.equal(slidesFor('news', '0.0.1').length, 0);
});

test('welcome card: this version has its news (its release notes say what is new)', () => {
    const v = meta['version-name'];
    const notes = new URL(`../../docs/notes/${v}.txt`, import.meta.url);
    if (existsSync(notes)) assert.ok(NEWS[v]?.length, `no slides in lib/welcome.js NEWS for ${v}`);
});
