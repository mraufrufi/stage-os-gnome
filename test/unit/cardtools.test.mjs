import test from 'node:test';
import assert from 'node:assert/strict';
import {appLink, cardTools, cardUrl, itemCards} from '../../extension/lib/cardtools.js';

test('every card: Details, Ask, the app it is about, Remove; decisions, hubs and member dots have none', () => {
    const mail = {id: 'mail-1823', source: 'Gmail', title: 'Apple · Your App Store Connect account has been deactivated'};
    assert.deepEqual(cardTools(mail).map(t => t.id), ['details', 'ask', 'app', 'remove']);
    assert.deepEqual(cardTools(mail, {expanded: true}).map(t => t.label), ['Less', 'Ask', 'Open Gmail', 'Remove']);
    assert.deepEqual(cardTools({id: 'x', title: 'A note'}).map(t => t.id), ['details', 'ask', 'remove']);
    for (const c of [{kind: 'decision'}, {kind: 'hub'}, {member: true}]) assert.deepEqual(cardTools(c), []);
});

test('the app: a web address on the card, GitHub and Gmail by name; a Gmail card searches for its subject', () => {
    assert.equal(cardUrl({lines: ['Run failed: https://github.com/Invoxity/deploy/actions/runs/9.']}),
        'https://github.com/Invoxity/deploy/actions/runs/9');
    assert.deepEqual(appLink({url: 'https://github.com/x/y'}), {label: 'Open GitHub', uri: 'https://github.com/x/y'});
    assert.equal(appLink({links: [{to: 'https://www.fbr.gov.pk/notice'}]}).label, 'Open fbr.gov.pk');
    const g = appLink({id: 'mail-1', source: 'Gmail', title: 'Faysal Bank · Apple charge blocked'});
    assert.equal(g.label, 'Open Gmail');
    assert.equal(g.uri, 'https://mail.google.com/mail/u/0/#search/' + encodeURIComponent('Apple charge blocked'));
    assert.deepEqual(appLink({id: 'mail-2', source: 'invoxity.com mail', title: 'X · Y'}), {label: 'Open mail', app: 'mail'});
    assert.equal(appLink({id: 'note-1', title: 'Plain'}), null);
    assert.equal(appLink({id: 'mail-needs-you', source: 'mail check', title: 'Mail that needs you'}).label, 'Open Gmail');
});

test('a summary card\'s items find the cards they list (linked to it, matched by the start of the title)', () => {
    const hub = {id: 'mail-needs-you', items: [{label: 'Apple'}, {label: 'Faysal blocks Apple charge'}, {label: 'Gone'}]};
    const cards = [
        {id: 'mail-a', title: 'Apple · Your account was deactivated', links: [{to: 'mail-needs-you'}], createdAt: 2},
        {id: 'mail-f', title: 'Faysal blocks Apple charge', links: [{to: 'mail-needs-you'}], createdAt: 1},
        {id: 'other', title: 'Apple · not linked'},
    ];
    const r = itemCards(hub, cards);
    assert.deepEqual(r.map(x => x.card?.id ?? null), ['mail-a', 'mail-f', null]);
    assert.deepEqual(r.map(x => x.label), ['Apple', 'Faysal blocks Apple charge', 'Gone']);
});

test('Library and Found members get their tools once opened; notifications open or go; a project folds or is asked about', () => {
    assert.deepEqual(cardTools({id: 'doc-1', title: 'A PDF', member: true}), []);
    assert.deepEqual(cardTools({id: 'doc-1', title: 'A PDF', member: false}, {expanded: true}).map(t => t.id), ['less', 'ask', 'remove']);
    assert.deepEqual(cardTools({id: 'n:4', title: 'Battery low'}).map(t => t.label), ['Open', 'Dismiss']);
    assert.deepEqual(cardTools({id: 'p:stage-os', kind: 'product-detail', title: 'Stage OS'}).map(t => t.id), ['less', 'ask']);
    assert.deepEqual(cardTools({id: 'apps', appPlace: 'apps'}), []);
});
