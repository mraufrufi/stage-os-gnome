import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

import {ACCENTS, accentClass, accentOf} from '../../extension/lib/accent.js';

const css = () => readFileSync(new URL('../../extension/stylesheet.css', import.meta.url), 'utf8');

test('accents: amber as before (no class), five others; anything unknown is amber; the schema agrees', () => {
    assert.deepEqual(ACCENTS.map(a => a.id), ['amber', 'blue', 'green', 'violet', 'pink', 'teal']);
    assert.equal(accentClass('amber'), null);
    assert.equal(accentClass('blue'), 'stage-accent-blue');
    assert.equal(accentOf('nope').id, 'amber');
    const xml = readFileSync(new URL('../../extension/schemas/org.gnome.shell.extensions.stage-world.gschema.xml', import.meta.url), 'utf8');
    assert.match(xml, /<key name="accent" type="s">\s*<choices>(<choice value="(amber|blue|green|violet|pink|teal)"\/>){6}<\/choices>\s*<default>'amber'<\/default>/);
});

test('the stylesheet: every accent restyles the needs-you chip, Approve and the light look; the block is up to date', () => {
    const s = css();
    for (const a of ACCENTS.slice(1)) {
        assert.match(s, new RegExp(`\\.stage-accent-${a.id} #panel\\.stage-bar\\.stage-e \\.stage-chip\\.stage-chip-needs \\.stage-chip-count \\{[^}]*${a.main}`));
        assert.match(s, new RegExp(`\\.stage-light\\.stage-accent-${a.id} `), `${a.id} has light rules`);
    }
    // tools/accent.py writes the same again: nothing changed by hand in the generated block
    const before = s;
    execFileSync('python3', [new URL('../../tools/accent.py', import.meta.url).pathname], {stdio: 'ignore'});
    assert.equal(css(), before, 'run python3 tools/accent.py');
});
