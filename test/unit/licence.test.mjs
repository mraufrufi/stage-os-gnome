import test from 'node:test';
import assert from 'node:assert/strict';
import {CONTRACT, KEEP_MS, mantiqState, mantiqView, readLicence, readUpdate, ALWAYS_ALLOWED} from '../../extension/lib/licence.js';

const now = Date.parse('2026-12-16T20:00:00Z');
const ok = {licensed: true, plan: 'owner', until: null, contract: 1, at: now, keyFlow: false, update: null, version: null};
const no = {licensed: false, plan: null, until: null, contract: 1, at: now, keyFlow: false};

test('the switch off: everything as before', () => {
    assert.equal(mantiqState({enabled: false, online: false}), 'off');
    assert.deepEqual(mantiqView('off'), {shown: true, writes: true, line: null, refusal: null});
});

test('the three states, kept apart', () => {
    assert.equal(mantiqState({enabled: true, online: true, answer: ok, now}), 'licensed');
    assert.equal(mantiqState({enabled: true, online: true, answer: no, now}), 'unlicensed');
    assert.equal(mantiqState({enabled: true, online: false, cached: ok, now: now + 3600e3}), 'unreachable');
    assert.equal(mantiqState({enabled: true, online: true, answer: {...ok, contract: CONTRACT + 1}, now}), 'too-new');
    assert.equal(mantiqState({enabled: true, online: true, answer: ok, snapContract: CONTRACT + 1, now}), 'too-new');
    assert.equal(mantiqView('unlicensed').shown, false);
    assert.match(mantiqView('unlicensed').line, /isn't set up/);
    assert.equal(mantiqView('unlicensed').link, 'https://account.invoxity.com/app/mantiq');
    assert.equal(mantiqView('too-new').shown, true);
    assert.equal(mantiqView('too-new').writes, false);
    assert.match(mantiqView('too-new').line, /update needed/);
    assert.equal(mantiqView('unreachable').line, null);   // the world's own "not reached" line says it
});

test('the last answer counts for 24 hours: a restart does not hide Mantiq; then it is gone', () => {
    assert.equal(mantiqState({enabled: true, online: false, cached: ok, now: now + KEEP_MS - 1}), 'unreachable');
    assert.equal(mantiqState({enabled: true, online: false, cached: ok, now: now + KEEP_MS + 1}), 'unlicensed');
    assert.equal(mantiqState({enabled: true, online: false, cached: no, now: now + 60e3}), 'unlicensed');
});

test('a kept answer from an earlier day bridges only a Mantiq seen this log-in, or the first moments', () => {
    const later = now + 3600e3;
    // Mantiq answered this log-in, then went away (a restart): not reached, its parts stay
    assert.equal(mantiqState({enabled: true, online: false, cached: ok, now: later, seen: true}), 'unreachable');
    // the first moments after log-in: not reached, never "not set up"
    assert.equal(mantiqState({enabled: true, online: false, cached: ok, now: later, seen: false, starting: true}), 'unreachable');
    // never answered since log-in: no Mantiq on this computer, so Stage OS offers to install it
    assert.equal(mantiqState({enabled: true, online: false, cached: ok, now: later, seen: false}), 'unlicensed');
});

test('no Mantiq here at all: Get Mantiq; a Stage there whose licence read failed: as today, not hidden', () => {
    assert.equal(mantiqState({enabled: true, online: false, now}), 'unlicensed');
    assert.equal(mantiqState({enabled: true, online: true, answer: null, now}), 'unreachable');
});

test('reading the answer: odd answers are ignored, an expired licence is not a licence', () => {
    assert.equal(readLicence(null), null);
    assert.equal(readLicence({licensed: 'yes'}), null);
    assert.deepEqual(readLicence({licensed: true, plan: 'owner', until: null, contract: 1}, now), ok);
    assert.equal(readLicence({licensed: true, plan: 'licence', until: '2026-12-01T00:00:00Z', contract: 1}, now).licensed, false);
    assert.equal(readLicence({licensed: true, plan: 'licence', until: '2027-12-01T00:00:00Z'}, now).licensed, true);
});

test('the Mantiq that answers names its version: "version", else the update\'s "current"; odd words are dropped', () => {
    assert.equal(readLicence({licensed: true, contract: 1, version: '1.4.2'}, now).version, '1.4.2');
    assert.equal(readLicence({licensed: true, contract: 1, update: {version: '1.5.0', current: '1.4.2'}}, now).version, '1.4.2');
    assert.equal(readLicence({licensed: true, contract: 1, version: '<b>x</b>'}, now).version, null);
    assert.equal(readLicence({licensed: true, contract: 1}, now).version, null);
});

test('Mantiq here without its key (contract 1.1): "needs its licence key", the key goes in Settings', () => {
    const answer = readLicence({licensed: false, plan: null, until: null, status: 'no-key', line: 'No licence key on this computer.', contract: 1}, now);
    assert.equal(answer.keyFlow, true);
    assert.equal(mantiqState({enabled: true, online: true, answer, now}), 'needs-key');
    const v = mantiqView('needs-key');
    assert.equal(v.shown, false);
    assert.equal(v.writes, false);
    assert.equal(v.action, 'licence');
    assert.match(v.line, /licence key/);
    // the Stage away now: no key entry to offer, as before
    assert.equal(mantiqState({enabled: true, online: false, answer: null, cached: answer, now}), 'unlicensed');
    // an older Mantiq without the key flow: as before
    assert.equal(mantiqState({enabled: true, online: true, answer: no, now}), 'unlicensed');
    // with the key: licensed
    const keyed = readLicence({licensed: true, plan: 'licence', until: '2027-12-17', status: 'active', contract: 1}, now);
    assert.equal(mantiqState({enabled: true, online: true, answer: keyed, now}), 'licensed');
});

test('the licence key may go out whatever the state; Mantiq\'s other settings may not', () => {
    assert.ok(ALWAYS_ALLOWED.has('/licence/activate'));
    assert.ok(!ALWAYS_ALLOWED.has('/settings/save'));
});

test('contract 1.2: a newer Mantiq in the shop, read only while licensed, versions as plain words', () => {
    const r = readLicence({licensed: true, contract: 1, update: {version: '0.9.7-beta', current: '0.9.6-beta'}});
    assert.deepEqual(r.update, {version: '0.9.7-beta', current: '0.9.6-beta'});
    assert.equal(readLicence({licensed: false, update: {version: '0.9.7'}}).update, null);
    assert.equal(readLicence({licensed: true}).update, null);
    assert.equal(readUpdate({version: '1.0 ; rm -rf'}), null);
    assert.equal(readUpdate({version: '0.9.7', current: '0.9.7'}), null);
    assert.deepEqual(readUpdate({version: '0.9.7', current: '<b>'}), {version: '0.9.7', current: null});
});
