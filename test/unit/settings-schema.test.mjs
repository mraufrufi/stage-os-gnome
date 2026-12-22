import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cleanSchema, fieldShown, formBody, opensTarget, readNumber, showNumber, SECRET_ROUTES, tabsOf} from '../../extension/lib/settings-schema.js';

const here = new URL('../fixtures/contract-v1/', import.meta.url);
const read = name => JSON.parse(readFileSync(new URL(name, here), 'utf8'));
const licensed = read('settings-schema.licensed.json'), unlicensed = read('settings-schema.unlicensed.json');

test('Mantiq\'s licensed schema: every section, engines known, actions runnable or opening a page', () => {
    const s = cleanSchema(licensed);
    assert.deepEqual(s.sections.map(x => x.id), ['engines', 'voice', 'mail', 'routines', 'cards', 'connections', 'health', 'licence']);
    assert.equal(s.sections[0].known, true);
    assert.equal(s.rev, licensed.rev);
    const f = Object.fromEntries(s.sections.flatMap(x => x.fields).map(x => [x.path, x]));
    assert.equal(f['health.run'].run, 'health');
    assert.deepEqual(f['mail.add'].opens, {stage: 'mail'});
    assert.deepEqual(f['licence.manage'].opens, {uri: 'https://account.invoxity.com/account'});
    assert.equal(f['licence.remove'].run, 'licence-remove');
    assert.ok(f['morningBrief.time'].pattern.test('09:00') && !f['morningBrief.time'].pattern.test('9am'));
    assert.deepEqual(f['voice.rate'].unit, '×');
});

test('without a licence: only the Licence section, with the key as a secret sent to /licence/activate', () => {
    const s = cleanSchema(unlicensed);
    assert.deepEqual(s.sections.map(x => x.id), ['licence']);
    const key = s.sections[0].fields.find(x => x.type === 'secret');
    assert.equal(key.save, '/licence/activate');
    assert.equal(key.set, false);
    assert.ok(!('value' in key));
});

test('when: a field shows only while another has its value', () => {
    const s = cleanSchema(licensed);
    const every = s.sections.find(x => x.id === 'voice').fields.find(x => x.path === 'watch.checkInEvery');
    assert.equal(fieldShown(every, new Map([['watch.checkIn', true]])), true);
    assert.equal(fieldShown(every, new Map([['watch.checkIn', false]])), false);
});

test('numbers: within min and max, on the step', () => {
    const f = {min: 0.8, max: 1.4, step: 0.05};
    assert.equal(readNumber('1.07', f), 1.05);
    assert.equal(readNumber('9', f), 1.4);
    assert.equal(readNumber('0,9', f), 0.9);
    assert.equal(readNumber('fast', f), null);
    assert.equal(showNumber(1.1, f), '1.10');
});

test('the schema never chooses code: odd types, routes and pages are dropped, text is plain and capped', () => {
    const s = cleanSchema({contract: '1.1', rev: 'x', sections: [
        {id: 'a', title: 'A'.repeat(500), fields: [
            {path: 'x', type: 'script', label: 'no'},
            {path: 'y', type: 'action', label: 'no', run: '/shutdown', id: 'all'},
            {path: 'z', type: 'action', label: 'no', opens: 'javascript:alert(1)'},
            {path: 'w', type: 'action', label: 'file', opens: 'file:///etc/passwd'},
            {path: 'k', type: 'secret', label: 'Key', value: 'leak', save: '/anywhere'},
            {path: 't', type: 'info', label: 'Line\nbreak<b>', value: 'ok'},
        ]},
        {id: '../x', title: 'bad id', fields: []},
    ]});
    assert.equal(s.sections.length, 1);
    assert.equal(s.sections[0].title.length, 60);
    const f = s.sections[0].fields;
    assert.deepEqual(f.map(x => x.path), ['k', 't']);
    assert.equal(f[0].save, '/settings/save');
    assert.ok(!('value' in f[0]));
    assert.equal(f[1].label, 'Line break<b>');
    assert.equal(opensTarget('/settings#mail').stage, 'mail');
    assert.equal(opensTarget('http://x.org'), null);
    assert.equal(cleanSchema({sections: 'no'}), null);
});

test('contract 1.2: Connections, with sign-in code and token sent to their own routes; other routes fall back to a setting', () => {
    const s = cleanSchema(JSON.parse(readFileSync(new URL('../fixtures/contract-v1/settings-schema.licensed.json', import.meta.url))));
    const f = Object.fromEntries(s.sections.find(x => x.id === 'connections').fields.map(x => [x.path, x]));
    assert.equal(f['signin.start'].run, 'signin');
    assert.equal(f['browser.open'].run, 'browser');
    assert.equal(f['signin.code'].save, '/signin/code');
    assert.equal(f['signin.token'].save, '/secrets/engine-token');
    const odd = cleanSchema({sections: [{id: 'x', title: 'X', fields: [{path: 'k', type: 'secret', label: 'K', save: '/secrets/../shutdown'}]}]});
    assert.equal(odd.sections[0].fields[0].save, '/settings/save');
});

test('contract 1.3: AI engines as a plain section (no known flag): its fields kept, drawn like any other', () => {
    const s = cleanSchema(JSON.parse(readFileSync(new URL('../fixtures/contract-v1/settings-schema.v13.json', import.meta.url))));
    const e = s.sections.find(x => x.id === 'engines');
    assert.equal(e.known, false);
    assert.ok(e.fields.some(f => f.path === 'engines.main.signin.start' && f.run === 'signin'));
    assert.ok(e.fields.some(f => f.path === 'engines.key.anthropic' && f.save === '/settings/save' && f.when?.equals === 'apikey'));
    assert.ok(!s.sections.some(x => x.id === 'connections'));
});

// contract 1.4 (18 Dec): forms, an info row's buttons, times, two more secret routes
test('contract 1.4: a form keeps only known kinds and names, and only a route on the list', () => {
    const s = cleanSchema(read('settings-schema.v14.json'));
    const mail = s.sections.find(x => x.id === 'mail');
    const form = mail.fields.find(f => f.path === 'mail.add');
    assert.deepEqual(form.inputs.map(i => [i.name, i.kind, i.optional]),
        [['name', 'text', false], ['address', 'text', false], ['host', 'text', true], ['password', 'password', false], ['mode', 'choice', false]]);
    assert.equal(form.submit.save, '/secrets/mailbox');
    assert.equal(mail.fields.some(f => f.path === 'mail.evil'), false);
    const odd = cleanSchema({sections: [{id: 'x', fields: [{path: 'f', type: 'form', submit: {save: '/routines/save'},
        inputs: [{name: 'path', kind: 'text'}, {name: 'Bad', kind: 'text'}, {name: 'ok', kind: 'file'}, {name: 'a', kind: 'text'}, {name: 'a', kind: 'password'}]}]}]});
    assert.deepEqual(odd.sections[0].fields[0].inputs.map(i => i.name), ['a']);
    assert.equal(SECRET_ROUTES.has('/secrets/calendar') && SECRET_ROUTES.has('/secrets/offsite'), true);
});

test('contract 1.5: Bring a backup in is a form that posts to /backup/import', () => {
    const s = cleanSchema({sections: [{id: 'health', fields: [
        {path: 'move.make', type: 'action', label: 'Make a backup', run: '/api/settings/run', id: 'move-make'},
        {path: 'move.bring', type: 'form', label: 'Bring a backup in',
            inputs: [{name: 'file', label: 'Backup file', kind: 'text', placeholder: '~/Documents/Mantiq backup 2026-12-18.mantiq'}],
            submit: {label: 'Bring it in', save: '/backup/import'}},
        {path: 'move.evil', type: 'form', inputs: [{name: 'file', kind: 'text'}], submit: {save: '/backup/export-anywhere'}}]}]});
    const f = s.sections[0].fields;
    assert.deepEqual(f.map(x => x.path), ['move.make', 'move.bring']);
    assert.equal(f[1].submit.save, '/backup/import');
    assert.deepEqual(formBody(f[1], {file: ' ~/Documents/b.mantiq '}).body, {path: 'move.bring', file: '~/Documents/b.mantiq'});
    assert.equal(formBody(f[1], {}).bad.name, 'file');
});

test('contract 1.4: a form\'s body is flat, with path; a missing, wrong-time or empty required input stops it', () => {
    const s = cleanSchema(read('settings-schema.v14.json'));
    const form = s.sections.find(x => x.id === 'mail').fields.find(f => f.path === 'mail.add');
    assert.equal(formBody(form, {}).bad.name, 'name');
    assert.deepEqual(formBody(form, {name: ' inv ', address: 'a@b.c', password: ' p '}).body,
        {path: 'mail.add', name: 'inv', address: 'a@b.c', host: '', password: ' p ', mode: 'watch'});
    assert.equal(formBody(form, {name: 'i', address: 'a', password: 'p', mode: 'nope'}).body.mode, 'watch');
    const t = cleanSchema({sections: [{id: 'x', fields: [{path: 'r', type: 'form', submit: {save: '/routines/save'}, inputs: [{name: 'at', kind: 'time'}]}]}]});
    assert.equal(formBody(t.sections[0].fields[0], {at: '24:00'}).why, 'time');
    assert.deepEqual(formBody(t.sections[0].fields[0], {at: '07:05'}).body, {path: 'r', at: '07:05'});
});

test('contract 1.4: an info row keeps up to three buttons with plain args; a time field keeps only HH:MM', () => {
    const s = cleanSchema({sections: [{id: 'x', fields: [
        {path: 'i', type: 'info', label: 'I', value: 'v', actions: [
            {label: 'A', id: 'a', args: {name: 'info', n: 2, deep: {x: 1}, Bad: 1}, confirm: 'Sure?'},
            {label: 'B', id: 'B!'}, {label: '', id: 'c'}, {label: 'D', id: 'd'}, {label: 'E', id: 'e'}, {label: 'F', id: 'f'}]},
        {path: 't1', type: 'time', value: '07:30'}, {path: 't2', type: 'time', value: '7:30'}]}]});
    const [info, t1, t2] = s.sections[0].fields;
    assert.deepEqual(info.actions, [{id: 'a', label: 'A', args: {name: 'info', n: 2}, confirm: 'Sure?'},
        {id: 'd', label: 'D', args: {}, confirm: null}, {id: 'e', label: 'E', args: {}, confirm: null}]);
    assert.equal(t1.value, '07:30');
    assert.equal(t2.value, null);
});

test('Mantiq 0.9.10: Mail and calendar without "Open Mantiq\'s browser": the form adds a mailbox, no row opens a window', () => {
    const raw = read('settings-schema.real14.json');
    const mail = raw.sections.find(x => x.id === 'mail');
    mail.fields = mail.fields.filter(f => f.path !== 'browser.open');
    const s = cleanSchema(raw).sections.find(x => x.id === 'mail');
    assert.equal(s.fields.length, mail.fields.length);
    assert.equal(s.fields.find(f => f.path === 'mail.add').submit.save, '/secrets/mailbox');
    assert.equal(s.fields.some(f => f.type === 'action' && (f.opens || /browser/.test(f.run ?? ''))), false);
});

test('engine modes are tabs with short names, in a fixed order; look: tabs and draft come through (contract 1.5)', () => {
    const s = cleanSchema({sections: [{id: 'engines', fields: [
        {path: 'engines.main.mode', type: 'choice', label: 'Answers through', value: 'apikey',
            options: [['subscription', 'A plan you pay for (Claude or ChatGPT)'], ['apikey', 'An API key']]},
        {path: 'engines.second.mode', type: 'choice', label: 'x', value: 'local',
            options: [['local', 'A model on this computer'], ['subscription', 'A plan'], ['apikey', 'A key'], ['custom', 'Custom']]},
        {path: 'engines.main.custom.wire', type: 'choice', label: 'Standard', look: 'tabs', draft: true, value: 'openai',
            options: [['openai', 'OpenAI'], ['anthropic', 'Anthropic']]},
        {path: 'voice.lang', type: 'choice', label: 'I speak', value: 'en', options: [['en', 'English'], ['ur', 'Urdu']]},
    ]}]});
    const [main, second, wire, lang] = s.sections[0].fields;
    assert.deepEqual(tabsOf(main), [['subscription', 'Subscription'], ['apikey', 'API']]);
    assert.deepEqual(tabsOf(second).map(t => t[1]), ['Subscription', 'API', 'Custom API', 'This computer']);
    assert.equal(wire.look, 'tabs');
    assert.equal(wire.draft, true);
    assert.deepEqual(tabsOf(wire), [['openai', 'OpenAI'], ['anthropic', 'Anthropic']]);
    assert.equal(tabsOf(lang), null);
    assert.equal(main.draft, false);
});

// Beta testing (the user, 21 Dec: "beta testing is about mantiq"): Mantiq owns it as a toggle in its Licence section;
// Stage OS draws it with its own switch and sends the change back, like any Mantiq setting. No code of its own here.
test('Mantiq\'s Beta testing toggle (updates.beta) comes through as a plain switch', () => {
    const s = cleanSchema({contract: '1.5', sections: [{id: 'licence', title: 'Licence', known: true, fields: [
        {path: 'updates.beta', type: 'toggle', label: 'Beta testing', value: true,
            line: 'Get new Mantiq versions before everyone else. They may have bugs.'}]}]});
    const f = s.sections[0].fields[0];
    assert.equal(f.path, 'updates.beta');
    assert.equal(f.type, 'toggle');
    assert.equal(f.label, 'Beta testing');
    assert.equal(f.value, true);
});
