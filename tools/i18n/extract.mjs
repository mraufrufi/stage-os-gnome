#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Collects Stage OS's translatable strings into po/stage-world.pot (no xgettext needed: nothing is installed on
// the host). It reads _('…'), ngettext('…', '…', n), pgettext('ctx', '…') and N_('…') in extension/**/*.js.
//
//   node tools/i18n/extract.mjs            write po/stage-world.pot
//   node tools/i18n/extract.mjs --check    exit 1 if the .pot is out of date, or a call breaks the rules
//   node tools/i18n/extract.mjs --lint     list literal strings in text/label/accessible_name/… not wrapped in _()
import {readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync} from 'node:fs';
import {join, relative, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXT = join(ROOT, 'extension');
const POT = join(ROOT, 'po', 'stage-world.pot');
const SKIP = new Set(['lib/decide.js']);   // Mantiq's shared rule file, pinned byte for byte

export function jsFiles(dir = EXT) {
    const out = [];
    for (const name of readdirSync(dir).sort()) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) out.push(...jsFiles(p));
        else if (name.endsWith('.js') && !SKIP.has(relative(EXT, p))) out.push(p);
    }
    return out;
}

// a small JavaScript tokenizer: enough to tell strings, templates, comments and regexes apart
export function tokenize(src) {
    const toks = [];
    let i = 0, line = 1;
    const n = src.length;
    const regexAllowed = () => {
        for (let k = toks.length - 1; k >= 0; k--) {
            const t = toks[k];
            if (t.type === 'note') continue;
            if (t.type === 'punct') return !/^[)\]}]$/.test(t.value) || t.value === '}';
            if (t.type === 'name') return /^(return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await)$/.test(t.value);
            return false;
        }
        return true;
    };
    while (i < n) {
        const c = src[i];
        if (c === '\n') { line++; i++; continue; }
        if (/\s/.test(c)) { i++; continue; }
        if (c === '/' && src[i + 1] === '/') {
            const e = src.indexOf('\n', i), end = e < 0 ? n : e;
            const text = src.slice(i + 2, end).trim();
            // a note for translators, on the line(s) before the call: // Translators: …
            if (/^Translators:/.test(text)) toks.push({type: 'note', value: text.replace(/^Translators:\s*/, ''), line});
            else if (toks.at(-1)?.type === 'note' && toks.at(-1).line === line - 1 && text) { toks.at(-1).value += ` ${text}`; toks.at(-1).line = line; }
            i = end; continue;
        }
        if (c === '/' && src[i + 1] === '*') {
            const e = src.indexOf('*/', i + 2), end = e < 0 ? n : e + 2;
            for (let k = i; k < end; k++) if (src[k] === '\n') line++;
            i = end; continue;
        }
        if (c === '\'' || c === '"') {
            const start = line;
            let v = '', k = i + 1;
            while (k < n && src[k] !== c) {
                if (src[k] === '\\') {
                    const e = src[k + 1];
                    const map = {n: '\n', t: '\t', r: '\r', '\\': '\\', '\'': '\'', '"': '"', '`': '`', '0': '\0', b: '\b', f: '\f', v: '\v'};
                    if (e === 'u') {
                        if (src[k + 2] === '{') { const e2 = src.indexOf('}', k); v += String.fromCodePoint(parseInt(src.slice(k + 3, e2), 16)); k = e2 + 1; continue; }
                        v += String.fromCharCode(parseInt(src.slice(k + 2, k + 6), 16)); k += 6; continue;
                    }
                    if (e === 'x') { v += String.fromCharCode(parseInt(src.slice(k + 2, k + 4), 16)); k += 4; continue; }
                    if (e === '\n') { line++; k += 2; continue; }
                    v += map[e] ?? e; k += 2; continue;
                }
                v += src[k]; k++;
            }
            toks.push({type: 'string', value: v, line: start});
            i = k + 1; continue;
        }
        if (c === '`') {
            const start = line;
            let v = '', k = i + 1, dynamic = false, depth = 0;
            while (k < n) {
                const d = src[k];
                if (depth === 0 && d === '`') break;
                if (d === '\n') line++;
                if (depth === 0 && d === '\\') { const e = src[k + 1]; v += ({n: '\n', t: '\t', '`': '`', '\\': '\\', '$': '$'})[e] ?? e; k += 2; continue; }
                if (depth === 0 && d === '$' && src[k + 1] === '{') { dynamic = true; depth = 1; k += 2; continue; }
                if (depth > 0) { if (d === '{') depth++; else if (d === '}') depth--; k++; continue; }
                v += d; k++;
            }
            toks.push({type: 'template', value: v, dynamic, line: start});
            i = k + 1; continue;
        }
        if (c === '/' && regexAllowed()) {
            let k = i + 1, cls = false;
            while (k < n && src[k] !== '\n') {
                if (src[k] === '\\') { k += 2; continue; }
                if (src[k] === '[') cls = true; else if (src[k] === ']') cls = false;
                else if (src[k] === '/' && !cls) break;
                k++;
            }
            k++;
            while (k < n && /[a-z]/i.test(src[k])) k++;
            toks.push({type: 'regex', line});
            i = k; continue;
        }
        if (/[A-Za-z_$]/.test(c)) {
            let k = i;
            while (k < n && /[\w$]/.test(src[k])) k++;
            toks.push({type: 'name', value: src.slice(i, k), line});
            i = k; continue;
        }
        if (/[0-9]/.test(c)) {
            let k = i;
            while (k < n && /[\w.]/.test(src[k])) k++;
            toks.push({type: 'num', line});
            i = k; continue;
        }
        toks.push({type: 'punct', value: c, line});
        i++;
    }
    return toks;
}

const FUNCS = {_: ['msgid'], N_: ['msgid'], ngettext: ['msgid', 'plural'], pgettext: ['ctx', 'msgid']};

// the strings of one file: [{msgid, plural?, ctx?, line}] and the calls that break the rules
export function extract(src, file = '') {
    const all = tokenize(src);
    const notes = all.filter(t => t.type === 'note');
    const toks = all.filter(t => t.type !== 'note');
    const found = [], problems = [];
    for (let k = 0; k < toks.length; k++) {
        const t = toks[k];
        if (t.type !== 'name' || !Object.hasOwn(FUNCS, t.value)) continue;
        const prev = toks[k - 1];
        if (prev && prev.type === 'punct' && prev.value === '.') continue;   // obj._(…) is someone else's
        if (prev && prev.type === 'name' && /^(function|class)$/.test(prev.value)) continue;   // its definition
        if (toks[k + 1]?.value !== '(') continue;
        const want = FUNCS[t.value], entry = {line: t.line};
        const note = notes.find(x => t.line - x.line === 1);
        if (note) entry.note = note.value;
        let j = k + 2, ok = true;
        for (let a = 0; a < want.length; a++) {
            const s = toks[j];
            if (s?.type === 'string' || (s?.type === 'template' && !s.dynamic)) entry[want[a]] = s.value;
            else {
                if (s?.type === 'template') problems.push(`${file}:${t.line}: ${t.value}() with \${…} in a template: use fmt(_('… {name} …'), {name})`);
                else if (t.value !== '_' || a > 0) problems.push(`${file}:${t.line}: ${t.value}() needs literal strings`);
                ok = false; break;
            }
            j++;
            // a + joining two literals is not supported: one whole string
            if (toks[j]?.value === '+') { problems.push(`${file}:${t.line}: ${t.value}() with + : write one whole string`); ok = false; break; }
            if (a < want.length - 1) {
                if (toks[j]?.value !== ',') { ok = false; break; }
                j++;
            }
        }
        if (ok && entry.msgid) found.push(entry);
    }
    return {found, problems};
}

// literal strings the user probably sees, not wrapped
export function lint(src, file = '') {
    const out = [];
    const toks = tokenize(src).filter(t => t.type !== 'note');
    const PROPS = /^(text|accessible_name|label|title|placeholder|hint_text|subtitle|description|tooltip_text|accessibleName)$/;
    for (let k = 0; k < toks.length - 2; k++) {
        const a = toks[k], b = toks[k + 1], c = toks[k + 2];
        if (a.type === 'name' && PROPS.test(a.value) && b.type === 'punct' && (b.value === ':' || b.value === '=')
            && (c.type === 'string' || c.type === 'template') && /[A-Za-z]{2}/.test(c.value)) out.push(`${file}:${c.line}: ${a.value} ${JSON.stringify(c.value)}`);
    }
    return out;
}

const esc = s => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\t/g, '\\t').replace(/\n/g, '\\n');
export function poString(key, s) {
    if (!s.includes('\n') || s.indexOf('\n') === s.length - 1) return `${key} "${esc(s)}"`;
    const parts = s.split(/(?<=\n)/);
    return `${key} ""\n${parts.map(p => `"${esc(p)}"`).join('\n')}`;
}

export function buildPot(files = jsFiles()) {
    const entries = new Map(), problems = [];
    for (const f of files) {
        const rel = relative(ROOT, f);
        const r = extract(readFileSync(f, 'utf8'), rel);
        problems.push(...r.problems);
        for (const e of r.found) {
            const key = `${e.ctx ?? ''}\u0004${e.msgid}`;
            const have = entries.get(key);
            if (have) {
                have.refs.push(`${rel}:${e.line}`);
                if (e.note && !have.note) have.note = e.note;
                if (e.plural && !have.plural) have.plural = e.plural;
            } else entries.set(key, {...e, refs: [`${rel}:${e.line}`]});
        }
    }
    const head = [
        '# Stage OS: the words of the Stage OS GNOME extension.',
        '# Copyright (C) 2026 Invoxity Inc.',
        '# This file is distributed under the same licence as Stage OS (GPL-3.0-or-later).',
        'msgid ""',
        'msgstr ""',
        '"Project-Id-Version: stage-world\\n"',
        '"Content-Type: text/plain; charset=UTF-8\\n"',
        '"Content-Transfer-Encoding: 8bit\\n"',
        '"Plural-Forms: nplurals=INTEGER; plural=EXPRESSION;\\n"',
        ''];
    const body = [...entries.values()].map(e => [
        ...(e.note ? [`#. ${e.note}`] : []),
        `#: ${e.refs.join(' ')}`,
        ...(/\{\w+\}/.test(e.msgid) ? ['#, stage-format'] : []),
        ...(e.ctx !== undefined ? [poString('msgctxt', e.ctx)] : []),
        poString('msgid', e.msgid),
        ...(e.plural ? [poString('msgid_plural', e.plural), 'msgstr[0] ""', 'msgstr[1] ""'] : ['msgstr ""']),
        ''].join('\n'));
    return {text: `${head.join('\n')}\n${body.join('\n')}`, count: entries.size, problems};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    // (exitCode, not exit(): exit() cuts output going to a pipe)
    const mode = process.argv[2] ?? '';
    if (mode === '--lint') {
        const out = jsFiles().flatMap(f => lint(readFileSync(f, 'utf8'), relative(ROOT, f)));
        console.log(out.join('\n') || 'nothing found');
        console.log(`${out.length} literal strings not wrapped`);
    } else {
        const {text, count, problems} = buildPot();
        for (const p of problems) console.error(p);
        if (mode === '--check') {
            const same = existsSync(POT) && readFileSync(POT, 'utf8') === text;
            if (!same) console.error('po/stage-world.pot is out of date: run node tools/i18n/extract.mjs');
            process.exitCode = same && !problems.length ? 0 : 1;
        } else {
            mkdirSync(dirname(POT), {recursive: true});
            writeFileSync(POT, text);
            console.log(`po/stage-world.pot: ${count} strings${problems.length ? `, ${problems.length} problems` : ''}`);
            process.exitCode = problems.length ? 1 : 0;
        }
    }
}
