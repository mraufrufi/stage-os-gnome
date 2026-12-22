import test from 'node:test';
import assert from 'node:assert/strict';
import {compareVersions, latestUrl, readLatest, updateToShow, readNotes, fileName, stripRect} from '../../extension/lib/stage-update.js';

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
    assert.deepEqual(readLatest(answer, SHOP), {version: '1.2.7', url: `${SHOP}/download/stage-os.deb`, kind: 'deb', sha256: 'a'.repeat(64), notes: []});
    assert.deepEqual(readLatest({...answer, deb: undefined}, SHOP), {version: '1.2.7', url: `${SHOP}/download/stage-os`, kind: 'zip', sha256: 'b'.repeat(64), notes: []});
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
    assert.deepEqual(l, {version: '1.1.0', url: 'https://account.invoxity.com/download/stage-os', kind: 'zip', sha256: 'a'.repeat(64), notes: []});
    assert.equal(updateToShow(l, '1.2.7'), null);
    assert.equal(updateToShow(l, '1.1.0'), null);
    assert.equal(updateToShow(l, '1.0.3')?.version, '1.1.0');
});

test('what\'s new: 1 to 6 short plain lines; markup, control characters and long lines dropped', () => {
    assert.deepEqual(readNotes(['  Calendar from the time  ', 'Now button\non the right', 42, '', 'x'.repeat(91)]),
        ['Calendar from the time', 'Now button on the right']);
    assert.deepEqual(readNotes(['<b>bold</b>']), ['b bold /b']);
    assert.deepEqual(readNotes('not a list'), []);
    assert.equal(readNotes(Array(9).fill('a')).length, 6);
    assert.deepEqual(readLatest({...answer, notes: ['One', 'Two']}, SHOP).notes, ['One', 'Two']);
    assert.equal(readLatest({...answer, deb: {...answer.deb, sha256: 'nope'}}, SHOP).sha256, null);
});

test('the saved file name: from the url, never a path', () => {
    assert.equal(fileName(`${SHOP}/download/stage-os_1.2.23_all.deb`, '1.2.23', 'deb'), 'stage-os_1.2.23_all.deb');
    assert.equal(fileName(`${SHOP}/download/stage-os`, '1.2.23', 'zip'), 'stage-os-1.2.23.zip');
    assert.equal(fileName(`${SHOP}/download/..`, '1.2.23', 'deb'), 'stage-os-1.2.23.deb');
    assert.equal(fileName(`${SHOP}/download/x.deb?a=1`, '1.2.23', 'deb'), 'x.deb');
});

test('the strip: as wide as the bar less its insets, behind its top edge; under a bar at the top', () => {
    const monitor = {y: 0, h: 1080};
    assert.deepEqual(stripRect({bar: {x: 500, y: 1000, w: 920, h: 64}, monitor}), {x: 518, y: 968, w: 884, h: 40, below: false});
    assert.deepEqual(stripRect({bar: {x: 500, y: 1000, w: 920, h: 64}, monitor, folded: true}), {x: 518, y: 992, w: 884, h: 16, below: false});
    assert.deepEqual(stripRect({bar: {x: 0, y: 0, w: 1920, h: 40}, monitor}), {x: 18, y: 32, w: 1884, h: 40, below: true});
});

test('the channel: staging asks ?channel=staging; empty or anything else, the normal release', () => {
    assert.equal(latestUrl(SHOP), `${SHOP}/api/v1/latest/stage-os`);
    assert.equal(latestUrl(SHOP, ''), `${SHOP}/api/v1/latest/stage-os`);
    assert.equal(latestUrl(SHOP, 'staging'), `${SHOP}/api/v1/latest/stage-os?channel=staging`);
    assert.equal(latestUrl(SHOP, ' staging '), `${SHOP}/api/v1/latest/stage-os?channel=staging`);
    assert.equal(latestUrl(SHOP, 'beta'), `${SHOP}/api/v1/latest/stage-os`);
    assert.equal(latestUrl(SHOP, null), `${SHOP}/api/v1/latest/stage-os`);
});

test('a staging answer reads like the normal one (its urls carry ?channel=staging)', () => {
    const s = {...answer, channel: 'staging', deb: {...answer.deb, url: `${SHOP}/download/stage-os.deb?channel=staging`}};
    const l = readLatest(s, SHOP);
    assert.equal(l.url, `${SHOP}/download/stage-os.deb?channel=staging`);
    assert.equal(l.version, '1.2.7');
    assert.equal(fileName(l.url, l.version, l.kind), 'stage-os.deb');
});
