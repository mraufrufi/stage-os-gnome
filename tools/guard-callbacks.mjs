// Wraps every callback Stage OS hands GNOME in guard('<file>', …) (lib/guard.js), so an error in one is reported when
// error reports are on. Needs a TypeScript compiler on disk (only to parse): TS=/path/to/node_modules/typescript.
//   node tools/guard-callbacks.mjs          wrap what is not wrapped yet
//   node tools/guard-callbacks.mjs --check  list unwrapped callbacks, exit 1 if any
import {readFileSync, writeFileSync, readdirSync, statSync} from 'node:fs';
import {join, relative, dirname} from 'node:path';
import {createRequire} from 'node:module';
const ts = createRequire(import.meta.url)(process.env.TS ?? 'typescript');
const ROOT = join(dirname(new URL(import.meta.url).pathname), '..', 'extension');
const SKIP = ['lib/', 'viewer/', 'errors.js', 'prefs.js'];
const CHECK = process.argv.includes('--check');

const files = d => readdirSync(d).flatMap(n => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.js') ? [p] : [];
});
const fnLike = n => ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isIdentifier(n) && !['undefined', 'null'].includes(n.text)
    || ts.isPropertyAccessExpression(n) || ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'bind';
const sigName = n => ts.isStringLiteralLike(n) || ts.isTemplateExpression(n);
const guarded = n => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'guard';

let total = 0, left = 0;
for (const file of files(ROOT)) {
    const rel = relative(ROOT, file);
    if (SKIP.some(s => rel === s || rel.startsWith(s))) continue;
    const src = readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const wrap = [];
    const want = a => {if (a && !guarded(a) && fnLike(a)) wrap.push(a);};
    const visit = n => {
        if (ts.isCallExpression(n)) {
            const c = n.expression, name = ts.isPropertyAccessExpression(c) ? c.name.text : ts.isIdentifier(c) ? c.text : '';
            const a = n.arguments;
            if ((name === 'connect' || name === 'connect_after') && a.length === 2 && sigName(a[0])) want(a[1]);
            else if (name === 'connectObject') a.forEach((x, i) => {if (i > 0 && sigName(a[i - 1])) want(x);});
            else if (['timeout_add', 'timeout_add_seconds', 'idle_add'].includes(name) && ts.isPropertyAccessExpression(c)) want(a[a.length - 1]);
            else if ((name === 'setTimeout' || name === 'setInterval') && ts.isIdentifier(c)) want(a[0]);
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    total += wrap.length;
    if (!wrap.length) continue;
    if (CHECK) {
        left += wrap.length;
        for (const a of wrap) console.log(`${rel}:${sf.getLineAndCharacterOfPosition(a.getStart()).line + 1}`);
        continue;
    }
    const area = rel.replace(/\.js$/, '');
    let out = src;
    // insertions at their places in the file as read, last first, so a callback inside another stays whole
    const at = wrap.flatMap(a => [{pos: a.getStart(), text: `guard('${area}', `}, {pos: a.end, text: ')'}]);
    for (const {pos, text} of at.sort((x, y) => y.pos - x.pos)) out = `${out.slice(0, pos)}${text}${out.slice(pos)}`;
    if (!/import \{[^}]*\bguard\b[^}]*\} from '[./]*lib\/guard\.js';/.test(out)) {
        const imports = [...out.matchAll(/^import [^;]+;$/gms)];
        const at = imports.length ? imports[imports.length - 1].index + imports[imports.length - 1][0].length : 0;
        const path = relative(dirname(file), join(ROOT, 'lib/guard.js'));
        out = `${out.slice(0, at)}\nimport {guard} from '${path.startsWith('.') ? path : `./${path}`}';${out.slice(at)}`;
    }
    writeFileSync(file, out);
    console.log(`${rel}: ${wrap.length}`);
}
console.log(CHECK ? `${left} unwrapped` : `${total} wrapped`);
if (CHECK && left) process.exit(1);
