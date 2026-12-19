import test from 'node:test';
import assert from 'node:assert/strict';

import {RATE, answerView, pcmSeconds, sentences, wavPcm} from '../../extension/lib/voice.js';

test('the Stage\'s sentences for its voice, Urdu\'s full stop too', () => {
    assert.deepEqual(sentences('It is three. Shall I call Ali? Yes!'), ['It is three.', 'Shall I call Ali?', 'Yes!']);
    assert.deepEqual(sentences('ٹھیک ہے۔ کل ملتے ہیں؟'), ['ٹھیک ہے۔', 'کل ملتے ہیں؟']);
    assert.deepEqual(sentences('no stop at the end'), ['no stop at the end']);
    assert.deepEqual(sentences(''), []);
    assert.equal(RATE, 1.05);
});

test('the microphone\'s WAV to the raw PCM /stt takes', () => {
    const pcm = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const head = new Uint8Array(44);
    const dv = new DataView(head.buffer);
    const put = (i, s) => [...s].forEach((c, k) => { head[i + k] = c.charCodeAt(0); });
    put(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length, true); put(8, 'WAVE');
    put(12, 'fmt '); dv.setUint32(16, 16, true);
    put(36, 'data'); dv.setUint32(40, pcm.length, true);
    const wav = new Uint8Array([...head, ...pcm]);
    assert.deepEqual([...wavPcm(wav)], [...pcm]);
    assert.deepEqual([...wavPcm(pcm)], [...pcm], 'raw stays raw');
    assert.equal(pcmSeconds(new Uint8Array(32000)), 1);
});

test('an answer shows (and is spoken) only on the screen that asked', () => {
    const a = {asked: 'time?', say: 'It is three.', details: ['Lahore', {text: 'PKT'}], client: 'stage-os', at: 5, go: 'card-1'};
    assert.deepEqual(answerView(a, 'stage-os'), {asked: 'time?', say: 'It is three.', details: ['Lahore', 'PKT'], at: 5,
        quiet: false, go: 'card-1', view: null, checked: [], full: '', wake: false});
    assert.equal(answerView({...a, client: 'phone1'}, 'stage-os'), null);
    // 13 Dec: what Mantiq checked, and the whole answer for Read all, as the Stage's page shows them
    const b = answerView({...a, checked: ['plan doc read', '', 'journal 11 Dec'], full: 'The whole answer.'}, 'stage-os');
    assert.deepEqual([b.checked, b.full], [['plan doc read', 'journal 11 Dec'], 'The whole answer.']);
    assert.equal(answerView({client: 'stage-os', say: ' '}, 'stage-os'), null);
});
