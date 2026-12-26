import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, readFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

import {_, ngettext, pgettext, N_, fmt, useGettext, setLanguage, bcp47, isRtlLocale, weekdayName, monthName,
    dateText, dateLocale} from '../../extension/lib/i18n.js';
import {extract, tokenize, buildPot, lint} from '../../tools/i18n/extract.mjs';

const PO_PY = new URL('../../tools/i18n/po.py', import.meta.url).pathname;

test('without a catalogue every string is its English source', () => {
    useGettext(null);
    assert.equal(_('Drives'), 'Drives');
    assert.equal(ngettext('{n} window', '{n} windows', 1), '{n} window');
    assert.equal(ngettext('{n} window', '{n} windows', 3), '{n} windows');
    assert.equal(pgettext('verb', 'Open'), 'Open');
    assert.equal(N_('Close'), 'Close');
});

test('with a catalogue: gettext, plurals and contexts go to the stage-world domain', () => {
    const seen = [];
    useGettext({
        dgettext: (d, s) => (seen.push(d), {Drives: 'Laufwerke'}[s] ?? s),
        dngettext: (d, a, b, n) => (n === 1 ? '{n} Fenster' : '{n} Fenster'),
        dpgettext2: (d, c, s) => (c === 'verb' && s === 'Open' ? 'Öffnen' : s),
    });
    try {
        assert.equal(_('Drives'), 'Laufwerke');
        assert.equal(_('Other'), 'Other');
        assert.equal(fmt(ngettext('{n} window', '{n} windows', 2), {n: 2}), '2 Fenster');
        assert.equal(pgettext('verb', 'Open'), 'Öffnen');
        assert.ok(seen.every(d => d === 'stage-world'));
        // a broken catalogue never breaks the shell: the English shows
        useGettext({dgettext: () => { throw new Error('x'); }, dngettext: () => { throw new Error('x'); }});
        assert.equal(_('Drives'), 'Drives');
        assert.equal(ngettext('a', 'b', 2), 'b');
    } finally {
        useGettext(null);
    }
});

test('fmt fills named holes and leaves unknown ones as written', () => {
    assert.equal(fmt('{name} can be unplugged', {name: 'SANDISK'}), 'SANDISK can be unplugged');
    assert.equal(fmt('{a} and {b}', {a: 1}), '1 and {b}');
    assert.equal(fmt('{n}', {n: 0}), '0');
});

test('GNOME language names become Intl tags; English stays British', () => {
    assert.equal(bcp47('de_DE.UTF-8'), 'de-DE');
    assert.equal(bcp47('pt_BR'), 'pt-BR');
    assert.equal(bcp47('sr@latin'), 'sr-Latn');
    assert.equal(bcp47('uz@cyrillic'), 'uz-Cyrl');
    assert.equal(bcp47('ur_PK.UTF-8'), 'ur-PK');
    assert.equal(bcp47('en_US.UTF-8'), 'en-GB');
    assert.equal(bcp47('C'), 'en-GB');
    assert.equal(bcp47(''), 'en-GB');
    assert.ok(isRtlLocale('ur_PK.UTF-8') && isRtlLocale('ar') && isRtlLocale('fa_IR') && isRtlLocale('he'));
    assert.ok(!isRtlLocale('de_DE') && !isRtlLocale('en') && !isRtlLocale('arn'));
});

test('dates: English exactly as before, other languages in their own words and order', () => {
    const d = new Date(2026, 11, 22, 9, 41);
    const english = x => `${weekdayName(x)} ${x.getDate()} ${monthName(x)}`;
    try {
        setLanguage('en_US.UTF-8');
        assert.equal(dateLocale(), 'en-GB');
        assert.equal(weekdayName(d), 'Tuesday');
        assert.equal(weekdayName(d, 'short'), 'Tue');
        assert.equal(monthName(new Date(2026, 8, 1), 'short'), 'Sep');
        assert.equal(dateText(d, {weekday: 'long', day: 'numeric', month: 'long'}, english), 'Tuesday 22 December');
        setLanguage('de_DE.UTF-8');
        assert.equal(weekdayName(d), 'Dienstag');
        assert.equal(monthName(d), 'Dezember');
        assert.equal(dateText(d, {weekday: 'long', day: 'numeric', month: 'long'}, english), 'Dienstag, 22. Dezember');
        setLanguage('ja_JP.UTF-8');
        assert.match(dateText(d, {weekday: 'long', day: 'numeric', month: 'long'}, english), /12月22日/);
    } finally {
        setLanguage('C');
    }
});

test('the extractor reads _(), ngettext, pgettext and N_, with notes, and skips look-alikes', () => {
    const src = [
        "const r = /it's '(x)'/g, a = 6 / 2;",
        '// Translators: the panel title',
        "const b = _('Drives');",
        "const c = ngettext('{n} window', '{n} windows', n);",
        "const d = pgettext('verb', 'Open');",
        "const e = obj._('not ours'); const f = _(`plain`);",
        "const T = [N_('Close')]; // _('in a comment')",
        "const g = _(label);",
    ].join('\n');
    const {found, problems} = extract(src, 't.js');
    assert.deepEqual(found.map(f => [f.msgid, f.plural, f.ctx, f.note]), [
        ['Drives', undefined, undefined, 'the panel title'],
        ['{n} window', '{n} windows', undefined, undefined],
        ['Open', undefined, 'verb', undefined],
        ['plain', undefined, undefined, undefined],
        ['Close', undefined, undefined, undefined],
    ]);
    assert.deepEqual(problems, []);
});

test('the extractor refuses ${…} and + inside _()', () => {
    const {problems} = extract("_(`Eject ${name}`); _('a' + 'b');", 't.js');
    assert.equal(problems.length, 2);
    assert.match(problems[0], /fmt/);
    assert.match(problems[1], /whole string/);
});

test('the tokenizer keeps escapes and line numbers', () => {
    const t = tokenize("'it\\'s'\n\"two\\nlines\"\n`x`").filter(x => x.type !== 'punct');
    assert.deepEqual(t.map(x => [x.value, x.line]), [["it's", 1], ['two\nlines', 2], ['x', 3]]);
});

test('lint finds literal labels left unwrapped', () => {
    const out = lint("new St.Label({text: 'Hello there', style_class: 'x'}); new St.Label({text: _('Fine')});", 'f.js');
    assert.equal(out.length, 1);
    assert.match(out[0], /Hello there/);
});

test('the whole code base passes the extractor rules', () => {
    const {problems, count} = buildPot();
    assert.deepEqual(problems, []);
    assert.ok(count > 0);
});

// a gettext .mo reader, enough to check the compiler
function readMo(buf) {
    const n = buf.readUInt32LE(8), ko = buf.readUInt32LE(12), vo = buf.readUInt32LE(16), out = new Map();
    for (let i = 0; i < n; i++) {
        const kl = buf.readUInt32LE(ko + 8 * i), kp = buf.readUInt32LE(ko + 8 * i + 4);
        const vl = buf.readUInt32LE(vo + 8 * i), vp = buf.readUInt32LE(vo + 8 * i + 4);
        out.set(buf.toString('utf8', kp, kp + kl), buf.toString('utf8', vp, vp + vl));
    }
    return out;
}

test('po.py: update gives each language its plural rule, check guards the holes, compile writes .mo', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stage-po-'));
    const env = {...process.env, STAGE_PO_DIR: dir};
    const py = (...args) => spawnSync('python3', [PO_PY, ...args], {env, encoding: 'utf8'});
    writeFileSync(join(dir, 'LINGUAS'), '# test\nde ru ar ja\n');
    writeFileSync(join(dir, 'stage-world.pot'), [
        'msgid ""', 'msgstr ""', '"Content-Type: text/plain; charset=UTF-8\\n"', '',
        '#. the panel title', '#: a.js:1', 'msgid "Drives"', 'msgstr ""', '',
        '#: a.js:2', 'msgid "{name} can be unplugged"', 'msgstr ""', '',
        '#: a.js:3', 'msgid "{n} window"', 'msgid_plural "{n} windows"', 'msgstr[0] ""', 'msgstr[1] ""', '',
        '#: a.js:4', 'msgctxt "verb"', 'msgid "Open"', 'msgstr ""', ''].join('\n'));
    assert.equal(py('update').status, 0);
    const ru = readFileSync(join(dir, 'ru.po'), 'utf8'), ar = readFileSync(join(dir, 'ar.po'), 'utf8');
    assert.match(ru, /nplurals=3/);
    assert.match(ar, /nplurals=6/);
    assert.match(readFileSync(join(dir, 'ja.po'), 'utf8'), /nplurals=1/);
    assert.match(ru, /#\. the panel title/);
    assert.equal((ar.match(/msgstr\[\d\]/g) ?? []).length, 6);
    let de = readFileSync(join(dir, 'de.po'), 'utf8')
        .replace('msgid "Drives"\nmsgstr ""', 'msgid "Drives"\nmsgstr "Laufwerke"')
        .replace('msgid "{name} can be unplugged"\nmsgstr ""', 'msgid "{name} can be unplugged"\nmsgstr "{name} kann entfernt werden"')
        .replace('msgstr[0] ""\nmsgstr[1] ""', 'msgstr[0] "{n} Fenster"\nmsgstr[1] "{n} Fenster"')
        .replace('msgctxt "verb"\nmsgid "Open"\nmsgstr ""', 'msgctxt "verb"\nmsgid "Open"\nmsgstr "Öffnen"');
    writeFileSync(join(dir, 'de.po'), de);
    assert.equal(py('check').status, 0, py('check').stdout);
    // a translation that loses a hole is refused
    writeFileSync(join(dir, 'de.po'), de.replace('{name} kann entfernt werden', 'kann entfernt werden'));
    const bad = py('check');
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /holes/);
    writeFileSync(join(dir, 'de.po'), de);
    // a new string in the .pot keeps the old translations
    writeFileSync(join(dir, 'stage-world.pot'), `${readFileSync(join(dir, 'stage-world.pot'), 'utf8')}\n#: a.js:5\nmsgid "New"\nmsgstr ""\n`);
    assert.equal(py('update').status, 0);
    assert.match(readFileSync(join(dir, 'de.po'), 'utf8'), /msgstr "Laufwerke"/);
    const out = join(dir, 'locale');
    assert.equal(py('compile', out).status, 0);
    const mo = readMo(readFileSync(join(out, 'de', 'LC_MESSAGES', 'stage-world.mo')));
    assert.equal(mo.get('Drives'), 'Laufwerke');
    assert.equal(mo.get('{n} window\u0000{n} windows'), '{n} Fenster\u0000{n} Fenster');
    assert.equal(mo.get('verb\u0004Open'), 'Öffnen');
    assert.ok(!mo.has('New'));
    assert.match(mo.get(''), /Plural-Forms: nplurals=2/);
    // a language with nothing translated gets no file
    assert.ok(!existsSync(join(out, 'ru')));
});
