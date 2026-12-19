import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_BYTES, overall, readPackage, readStep, refusalLine, safeNames, shopBase} from '../../extension/lib/mantiq-install.js';

const base = 'https://account.invoxity.com';
const pkg = {version: '1.0.0', file: 'mantiq-1.0.0.tar.gz', size: 1000, sha256: 'a'.repeat(64), url: `${base}/dl/abc`, sig: `${'A'.repeat(86)}==`};

test('the shop: https only, or a shop on this computer for the tests', () => {
    assert.equal(shopBase(''), base);
    assert.equal(shopBase('https://account.invoxity.com/'), base);
    assert.equal(shopBase('http://127.0.0.1:18797'), 'http://127.0.0.1:18797');
    assert.equal(shopBase('http://account.invoxity.com'), null);
    assert.equal(shopBase('http://192.168.1.5:80'), null);
    assert.equal(shopBase('file:///tmp'), null);
});

test('the package: its checksum, size and a link on the shop itself', () => {
    assert.deepEqual(readPackage(pkg, base), pkg);
    assert.equal(readPackage({...pkg, url: 'https://evil.example/dl/abc'}, base), null);
    assert.equal(readPackage({...pkg, url: `${base}/other/abc`}, base), null);
    assert.equal(readPackage({...pkg, url: `${base}.evil.example/dl/abc`}, base), null);
    assert.equal(readPackage({...pkg, url: `https://account.invoxity.com@evil.example/dl/abc`}, base), null);
    assert.equal(readPackage({...pkg, sha256: 'xyz'}, base), null);
    assert.equal(readPackage({...pkg, size: MAX_BYTES + 1}, base), null);
    assert.equal(readPackage(null, base), null);
    // no signature, or not an ed25519 one: refused before any download
    assert.equal(readPackage({...pkg, sig: undefined}, base), null);
    assert.equal(readPackage({...pkg, sig: 'abc='}, base), null);
});

test('a refusal: the shop\'s own line, or plain words', () => {
    assert.equal(refusalLine(403, {error: 'bad-key', line: 'This key was refunded.'}), 'This key was refunded.');
    assert.match(refusalLine(403, null), /not valid/);
    assert.match(refusalLine(404, {}), /not ready/);
    assert.match(refusalLine(500, null), /HTTP 500/);
});

test('the package\'s files: one folder mantiq/ with install.sh, nothing outside it', () => {
    assert.ok(safeNames(['mantiq/', 'mantiq/install.sh', 'mantiq/app/server.mjs']));
    assert.ok(safeNames(['./mantiq/', './mantiq/install.sh']));
    assert.ok(!safeNames(['mantiq/install.sh', 'mantiq/../../.bashrc']));
    assert.ok(!safeNames(['mantiq/install.sh', 'other/x']));
    assert.ok(!safeNames(['/etc/passwd', 'mantiq/install.sh']));
    assert.ok(!safeNames(['mantiq/', 'mantiq/run.sh']));
    assert.ok(!safeNames([]));
});

test('the installer\'s lines: JSON steps only, plain words, progress kept in 0-100', () => {
    assert.deepEqual(readStep('{"step":"files","progress":40,"line":"Copying files"}'), {step: 'files', progress: 40, line: 'Copying files'});
    assert.deepEqual(readStep('{"step":"x","progress":400}'), {step: 'x', progress: 100, line: null});
    assert.equal(readStep('npm WARN something'), null);
    assert.equal(readStep('{"progress":3}'), null);
    assert.equal(overall('downloading', 0.5), 25);
    assert.equal(overall('installing', 1), 100);
});
