import test from 'node:test';
import assert from 'node:assert/strict';

import {pastedName, withFiles} from '../../extension/lib/attach.js';

test('pictures for Mantiq, worded as the Stage\'s page sends them', () => {
    assert.equal(pastedName('image/png', new Date(Date.UTC(2026, 11, 3, 9, 8, 7))), 'pasted-090807.png');
    assert.equal(pastedName('image/jpeg', new Date(Date.UTC(2026, 11, 3, 23, 0, 5))), 'pasted-230005.jpg');
    assert.equal(withFiles('the Now panel is not good', ['/u/a.png']), 'the Now panel is not good\n\n[Attached files: /u/a.png]');
    assert.equal(withFiles('', ['/u/a.png', '/u/b.png']), 'Take a look at this.\n\n[Attached files: /u/a.png, /u/b.png]');
    assert.equal(withFiles('just words', []), 'just words');
});
