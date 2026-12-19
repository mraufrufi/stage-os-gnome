import {test} from 'node:test';
import assert from 'node:assert/strict';
import {frames, signal, target, PENDING} from '../../extension/lib/error-report.js';
import {guard, setReporter} from '../../extension/lib/guard.js';

const ROOT = '/home/someone/.local/share/gnome-shell/extensions/stage-world@invoxity.com';

test('frames: relative to the extension, innermost last', () => {
    const stack = [`_paint@file://${ROOT}/world/settings-panel.js:310:13`,
        `show@file://${ROOT}/world/settings-panel.js:290:9`,
        `@resource:///org/gnome/shell/ui/main.js:120:5`].join('\n');
    assert.deepEqual(frames(stack, ROOT, 'someone'), [
        'ui/main.js:120:5:anonymous', 'world/settings-panel.js:290:9:show', 'world/settings-panel.js:310:13:_paint']);
});

test('frames: a path outside keeps its last two parts, never the user name', () => {
    assert.deepEqual(frames('f@file:///home/someone/notes.js:1:2', ROOT, 'someone'), ['~/notes.js:1:2:f']);
    assert.deepEqual(frames('f@/home/someone/a/b/c.js:1:2', ROOT, 'someone'), ['b/c.js:1:2:f']);
    assert.ok(!frames(`g@file:///home/someone/x.js:3:4\nh@${ROOT}/extension.js:9:9`, ROOT, 'someone').join().includes('someone'));
});

test('frames: odd function names are cleaned, lines that are not frames dropped', () => {
    assert.deepEqual(frames(`a b"c@${ROOT}/x.js:1:1\nnot a frame\n`, ROOT), ['x.js:1:1:a_b_c']);
});

test('frames: at most 40, the innermost kept', () => {
    const stack = Array.from({length: 60}, (_, i) => `f${i}@${ROOT}/x.js:${i}:1`).join('\n');
    const f = frames(stack, ROOT);
    assert.equal(f.length, 40);
    assert.equal(f[39], 'x.js:0:1:f0');
});

test('signal: the kind of error, never its message', () => {
    const e = new TypeError('secret words from a file');
    const s = signal(e, 'world/world', {root: ROOT, user: 'someone', os: 'Ubuntu 26.04 LTS'});
    assert.equal(s.exception, 'TypeError');
    assert.equal(s.where, 'world/world');
    assert.equal(s.runtime, 'gnome-shell 50');
    assert.ok(!JSON.stringify(s).includes('secret'));
});

test('target: the pending key sends nothing; a local address is for tests', () => {
    assert.equal(target('', PENDING), null);
    assert.equal(target('https://evil.example', PENDING), null);
    assert.equal(target('', 'sk_live_x'), null);
    assert.deepEqual(target('', 'pub_abc'), {url: 'https://controxity.invoxity.com/api/v1/signals', key: 'pub_abc'});
    assert.equal(target('http://127.0.0.1:18799', PENDING).url, 'http://127.0.0.1:18799/api/v1/signals');
    assert.equal(target('http://127.0.0.1.evil.example:80', 'pub_abc').url, 'https://controxity.invoxity.com/api/v1/signals');
});

test('guard: an error is reported and swallowed; off, only logged', async () => {
    const got = [], log = globalThis.logError;
    globalThis.logError = () => {};
    try {
        setReporter((e, area) => got.push([e.name, area]));
        assert.equal(guard('a', () => {throw new RangeError('x');})(), undefined);
        assert.equal(guard('b', function () {return this.v;}).call({v: 7}), 7);
        await guard('c', async () => {throw new Error('y');})();
        setReporter(null);
        guard('d', () => {throw new Error('z');})();
        assert.deepEqual(got, [['RangeError', 'a'], ['Error', 'c']]);
    } finally {
        globalThis.logError = log;
        setReporter(null);
    }
});
