import test from 'node:test';
import assert from 'node:assert/strict';
import {BRIDGE_SCRIPT, goLine, readBridgeMessage, readGoLine} from '../../extension/lib/viewerbridge.js';

test('the bridge script gives window.stageOS go, close and openExternal, and routes window.close through it', () => {
    const sent = [];
    const window = {webkit: {messageHandlers: {stageos: {postMessage: m => sent.push(m)}}}};
    new Function('window', BRIDGE_SCRIPT)(window);
    assert.equal(window.stageOS.version, 1);
    window.stageOS.go('reply-ali'); window.stageOS.openExternal('https://example.org/a'); window.close();
    assert.deepEqual(sent.map(m => readBridgeMessage(m)), [{kind: 'go', target: 'reply-ali'}, {kind: 'open', url: 'https://example.org/a'}, {kind: 'close'}]);
    assert.throws(() => { 'use strict'; Object.defineProperty(window, 'stageOS', {value: 1}); });
});

test('go: a card, an item of one, or a place; nothing else', () => {
    for (const t of ['reply-ali', 'vids:2', '@home', '@memory', '@running-apps'])
        assert.deepEqual(readBridgeMessage(JSON.stringify({go: t})), {kind: 'go', target: t});
    for (const t of ['', '../x', 'a b', '@Home', 'x'.repeat(41), 'javascript:alert(1)', '@a/b'])
        assert.equal(readBridgeMessage(JSON.stringify({go: t})), null, t);
});

test('openExternal: web addresses only, never this computer, files or scripts', () => {
    assert.deepEqual(readBridgeMessage('{"open":"http://example.org"}'), {kind: 'open', url: 'http://example.org'});
    for (const u of ['file:///etc/passwd', 'javascript:alert(1)', 'http://127.0.0.1:8796/x', 'http://localhost/', 'https://[::1]/',
        'ftp://x.org', 'https://', 'https://x.org/' + 'a'.repeat(2000)])
        assert.equal(readBridgeMessage(JSON.stringify({open: u})), null, u);
});

test('odd messages are refused; the old bare "close" still closes', () => {
    for (const raw of [null, '', 'nonsense', '42', '{"close":1}', '{"go":5}', '[]']) assert.equal(readBridgeMessage(raw), null, String(raw));
    assert.deepEqual(readBridgeMessage('close'), {kind: 'close'});
});

test('the go line Stage OS reads from the window', () => {
    assert.equal(readGoLine(goLine('@memory')), '@memory');
    assert.equal(readGoLine(goLine('reply-ali')), 'reply-ali');
    assert.equal(readGoLine('load 3 http://x'), null);
    assert.equal(readGoLine('stageos-go ../../x'), null);
});
