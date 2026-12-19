import test from 'node:test';
import assert from 'node:assert/strict';
import {buildVersion} from '../../extension/lib/version.js';

test('the installed VERSION line gives the build, its date and commit', () => {
    const v = buildVersion('Build 24 · commit ab06be7 (13 Dec 2026 01:00) · Text no longer goes blank\n');
    assert.deepEqual(v, {version: null, build: 24, commit: 'ab06be7', date: '13 Dec 2026 01:00', line: 'Build 24 · 13 Dec 2026 01:00 · ab06be7'});
});
test('anything else is not a build', () => {
    for (const text of ['', null, 'Build x · commit ab06be7 (13 Dec)', 'Build 3 · commit <b> (13 Dec)', 'hello'])
        assert.equal(buildVersion(text), null);
});
test('a release VERSION line gives the version', () => {
    const v = buildVersion('Stage OS 1.0.0 · commit e178bd5 (17 Dec 2026 13:00)\n');
    assert.deepEqual(v, {version: '1.0.0', build: null, commit: 'e178bd5', date: '17 Dec 2026 13:00', line: '1.0.0 · 17 Dec 2026 13:00 · e178bd5'});
});
