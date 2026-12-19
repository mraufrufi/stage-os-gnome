import test from 'node:test';
import assert from 'node:assert/strict';
import {compareVersions, readLatest, updateToShow} from '../../extension/lib/stage-update.js';

const SHOP = 'https://account.invoxity.com';
const answer = {product: 'stage-os', version: '1.2.7',
    deb: {version: '1.2.7', url: `${SHOP}/download/stage-os.deb`, sha256: 'a'.repeat(64)},
    zip: {version: '1.2.7', url: `${SHOP}/download/stage-os`, sha256: 'b'.repeat(64)}};

test('versions: numbers part by part, a release after its pre-release, nonsense is not a version', () => {
    assert.equal(compareVersions('1.2.10', '1.2.9'), 1);
    assert.equal(compareVersions('1.2.6', '1.2.7'), -1);
    assert.equal(compareVersions('1.3.0', '1.3.0-beta'), 1);
    assert.equal(compareVersions('1.2', '1.2.0'), 0);
    assert.equal(compareVersions('1.2.7; rm', '1.2.6'), null);
    assert.equal(compareVersions('', '1.2.6'), null);
});

test('the shop\'s answer: the .deb first, only from the shop under /download/', () => {
    assert.deepEqual(readLatest(answer, SHOP), {version: '1.2.7', url: `${SHOP}/download/stage-os.deb`, kind: 'deb'});
    assert.deepEqual(readLatest({...answer, deb: undefined}, SHOP), {version: '1.2.7', url: `${SHOP}/download/stage-os`, kind: 'zip'});
    assert.equal(readLatest({...answer, deb: {version: '1.2.7', url: 'https://evil.example/download/x.deb'}, zip: undefined}, SHOP), null);
    assert.equal(readLatest({...answer, deb: {version: '1.2.7', url: `${SHOP}/other/x.deb`}, zip: undefined}, SHOP), null);
    assert.equal(readLatest({...answer, product: 'mantiq'}, SHOP), null);
    assert.equal(readLatest(null, SHOP), null);
});

test('what to show: only a newer one; the one the user said Not now to stays quiet', () => {
    const l = readLatest(answer, SHOP);
    assert.equal(updateToShow(l, '1.2.7'), null);
    assert.equal(updateToShow(l, '1.2.8'), null);
    assert.equal(updateToShow(l, '1.2.6').quiet, false);
    assert.equal(updateToShow(l, '1.2.6', '1.2.7').quiet, true);
});

test('the shop\'s live answer (zip only, public 1.1.0): read, and nothing newer for 1.2.7', () => {
    const live = {product: 'stage-os', version: '1.1.0', zip: {version: '1.1.0', url: 'https://account.invoxity.com/download/stage-os', sha256: 'a'.repeat(64)}};
    const l = readLatest(live, 'https://account.invoxity.com');
    assert.deepEqual(l, {version: '1.1.0', url: 'https://account.invoxity.com/download/stage-os', kind: 'zip'});
    assert.equal(updateToShow(l, '1.2.7'), null);
    assert.equal(updateToShow(l, '1.1.0'), null);
    assert.equal(updateToShow(l, '1.0.3')?.version, '1.1.0');
});
