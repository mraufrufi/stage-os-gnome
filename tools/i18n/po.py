#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Invoxity Inc.
"""Stage OS's translation catalogues without GNU gettext (nothing is installed on the host).

  python3 tools/i18n/po.py update            po/*.po follow po/stage-world.pot (new strings empty, gone ones dropped);
                                             a missing language in po/LINGUAS gets its file
  python3 tools/i18n/po.py check             every po: holes {name} the same as the English, plural forms complete,
                                             the file parses; exit 1 on a problem
  python3 tools/i18n/po.py compile <dir>     <dir>/<lang>/LC_MESSAGES/stage-world.mo for every language
  python3 tools/i18n/po.py stats             how much of each language is translated
  python3 tools/i18n/po.py todo <lang> [n]   the next n untranslated strings as JSON (for translating in batches)
  python3 tools/i18n/po.py fill <lang> <json>  put translations in: {"<key>": "text"} or {"<key>": ["form0", …]}
"""
import os
import re
import struct
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
PO = os.environ.get('STAGE_PO_DIR') or os.path.join(ROOT, 'po')   # (the unit tests use their own folder)
POT = os.path.join(PO, 'stage-world.pot')
DOMAIN = 'stage-world'

# gettext's plural rules for every language in po/LINGUAS (GNOME's own where GNOME has one)
TWO = 'nplurals=2; plural=(n != 1);'
GT1 = 'nplurals=2; plural=(n > 1);'
ONE = 'nplurals=1; plural=0;'
SLAVIC = 'nplurals=3; plural=(n%10==1 && n%100!=11 ? 0 : n%10>=2 && n%10<=4 && (n%100<10 || n%100>=20) ? 1 : 2);'
PLURALS = {
    'ar': 'nplurals=6; plural=n==0 ? 0 : n==1 ? 1 : n==2 ? 2 : n%100>=3 && n%100<=10 ? 3 : n%100>=11 ? 4 : 5;',
    'be': SLAVIC, 'be@latin': SLAVIC, 'bs': SLAVIC, 'hr': SLAVIC, 'ru': SLAVIC, 'sr': SLAVIC, 'sr@latin': SLAVIC, 'uk': SLAVIC,
    'cs': 'nplurals=3; plural=(n==1) ? 0 : (n>=2 && n<=4) ? 1 : 2;',
    'sk': 'nplurals=3; plural=(n==1) ? 0 : (n>=2 && n<=4) ? 1 : 2;',
    'pl': 'nplurals=3; plural=(n==1 ? 0 : n%10>=2 && n%10<=4 && (n%100<10 || n%100>=20) ? 1 : 2);',
    'lt': 'nplurals=3; plural=(n%10==1 && n%100!=11 ? 0 : n%10>=2 && (n%100<10 || n%100>=20) ? 1 : 2);',
    'lv': 'nplurals=3; plural=(n%10==1 && n%100!=11 ? 0 : n != 0 ? 1 : 2);',
    'ro': 'nplurals=3; plural=(n==1 ? 0 : (n==0 || (n%100 > 0 && n%100 < 20)) ? 1 : 2);',
    'sl': 'nplurals=4; plural=(n%100==1 ? 0 : n%100==2 ? 1 : n%100==3 || n%100==4 ? 2 : 3);',
    'ga': 'nplurals=5; plural=n==1 ? 0 : n==2 ? 1 : n<7 ? 2 : n<11 ? 3 : 4;',
    'gd': 'nplurals=4; plural=(n==1 || n==11) ? 0 : (n==2 || n==12) ? 1 : (n > 2 && n < 20) ? 2 : 3;',
    'kw': 'nplurals=4; plural=(n==1) ? 0 : (n==2) ? 1 : (n == 3) ? 2 : 3;',
    'mk': 'nplurals=2; plural=(n % 10 == 1 && n % 100 != 11) ? 0 : 1;',
    'is': 'nplurals=2; plural=(n%10!=1 || n%100==11);',
    'fr': GT1, 'pt_BR': GT1, 'oc': GT1, 'kab': GT1, 'mi': GT1, 'fa': GT1,
    'id': ONE, 'ja': ONE, 'km': ONE, 'ko': ONE, 'lo': ONE, 'ms': ONE, 'th': ONE, 'vi': ONE,
    'zh_CN': ONE, 'zh_HK': ONE, 'zh_TW': ONE,
}


def plural_forms(lang):
    return PLURALS.get(lang, TWO)


def nplurals(forms):
    m = re.search(r'nplurals\s*=\s*(\d+)', forms)
    return int(m.group(1)) if m else 2


def languages():
    path = os.path.join(PO, 'LINGUAS')
    with open(path, encoding='utf-8') as f:
        return [w for line in f for w in line.split('#')[0].split()]


def _cstr(s):
    out, i = [], 0
    while i < len(s):
        c = s[i]
        if c == '\\' and i + 1 < len(s):
            e = s[i + 1]
            out.append({'n': '\n', 't': '\t', 'r': '\r', '"': '"', '\\': '\\'}.get(e, e))
            i += 2
        else:
            out.append(c)
            i += 1
    return ''.join(out)


def parse(path):
    """[{ctx, msgid, plural, msgstr: [..], refs: [..], flags: set, comments: [..]}], header first"""
    entries, cur, key = [], None, None

    def new():
        return {'ctx': None, 'msgid': None, 'plural': None, 'msgstr': {}, 'refs': [], 'flags': set(), 'comments': [], 'notes': []}

    def push():
        nonlocal cur
        if cur and cur['msgid'] is not None:
            n = max(cur['msgstr'].keys(), default=-1) + 1
            cur['msgstr'] = [cur['msgstr'].get(i, '') for i in range(n)]
            entries.append(cur)
        cur = new()

    cur = new()
    with open(path, encoding='utf-8') as f:
        for raw in f:
            line = raw.rstrip('\n')
            if not line.strip():
                if cur['msgid'] is not None:
                    push()
                continue
            if line.startswith('#'):
                if cur['msgid'] is not None:
                    push()
                if line.startswith('#:'):
                    cur['refs'] += line[2:].split()
                elif line.startswith('#.'):
                    cur['notes'].append(line[2:].strip())
                elif line.startswith('#,'):
                    cur['flags'] |= {x.strip() for x in line[2:].split(',') if x.strip()}
                elif line.startswith('#~'):
                    pass
                else:
                    cur['comments'].append(line)
                continue
            m = re.match(r'^(msgctxt|msgid_plural|msgid|msgstr(?:\[(\d+)\])?)\s+(".*")\s*$', line)
            if m:
                word, idx, val = m.group(1), m.group(2), _cstr(m.group(3)[1:-1])
                if word in ('msgctxt',) and cur['msgid'] is not None:
                    push()
                if word == 'msgid' and cur['msgid'] is not None and key and key.startswith('msgstr'):
                    push()
                if word == 'msgctxt':
                    cur['ctx'] = val
                    key = 'ctx'
                elif word == 'msgid':
                    cur['msgid'] = val
                    key = 'msgid'
                elif word == 'msgid_plural':
                    cur['plural'] = val
                    key = 'plural'
                else:
                    i = int(idx) if idx is not None else 0
                    cur['msgstr'][i] = val
                    key = ('msgstr', i)
                continue
            m = re.match(r'^\s*(".*")\s*$', line)
            if m and key:
                val = _cstr(m.group(1)[1:-1])
                if key == 'ctx':
                    cur['ctx'] += val
                elif key == 'msgid':
                    cur['msgid'] += val
                elif key == 'plural':
                    cur['plural'] += val
                else:
                    cur['msgstr'][key[1]] += val
                continue
            raise ValueError(f'{path}: cannot read: {line}')
    push()
    return entries


def _q(s):
    return s.replace('\\', '\\\\').replace('"', '\\"').replace('\t', '\\t').replace('\n', '\\n')


def _field(key, s):
    if '\n' not in s or s.index('\n') == len(s) - 1:
        return f'{key} "{_q(s)}"'
    parts = re.split(r'(?<=\n)', s)
    return f'{key} ""\n' + '\n'.join(f'"{_q(p)}"' for p in parts if p)


def write(path, entries, head_comments):
    out = list(head_comments)
    for e in entries:
        out += e['comments'] if e['msgid'] == '' else []
        for note in e.get('notes', []):
            out.append('#. ' + note)
        if e['refs']:
            out.append('#: ' + ' '.join(e['refs']))
        if e['flags']:
            out.append('#, ' + ', '.join(sorted(e['flags'])))
        if e['ctx'] is not None:
            out.append(_field('msgctxt', e['ctx']))
        out.append(_field('msgid', e['msgid']))
        if e['plural'] is not None:
            out.append(_field('msgid_plural', e['plural']))
            for i, s in enumerate(e['msgstr']):
                out.append(_field(f'msgstr[{i}]', s))
        else:
            out.append(_field('msgstr', e['msgstr'][0] if e['msgstr'] else ''))
        out.append('')
    with open(path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(out))


def header(lang, forms):
    return ('Project-Id-Version: stage-world\nLanguage: %s\nMIME-Version: 1.0\nContent-Type: text/plain; charset=UTF-8\n'
            'Content-Transfer-Encoding: 8bit\nPlural-Forms: %s\n' % (lang, forms))


def key(e):
    return (e['ctx'] or '') + '\x04' + e['msgid']


def update():
    pot = [e for e in parse(POT) if e['msgid'] != '']
    for lang in languages():
        path = os.path.join(PO, f'{lang}.po')
        forms = plural_forms(lang)
        n = nplurals(forms)
        old = {key(e): e for e in parse(path)} if os.path.exists(path) else {}
        head = {'ctx': None, 'msgid': '', 'plural': None, 'msgstr': [header(lang, forms)], 'refs': [], 'flags': set(), 'comments': [], 'notes': []}
        entries = [head]
        for p in pot:
            o = old.get(key(p))
            e = dict(p, flags=set(p['flags']))
            if p['plural'] is not None:
                have = o['msgstr'] if o and o['plural'] is not None else []
                e['msgstr'] = [(have[i] if i < len(have) else '') for i in range(n)]
            else:
                e['msgstr'] = [o['msgstr'][0] if o and o['plural'] is None and o['msgstr'] else '']
            if o and 'fuzzy' in o['flags']:
                e['flags'].add('fuzzy')
            entries.append(e)
        write(path, entries, [f'# Stage OS in {lang}.', '# Copyright (C) 2026 Invoxity Inc.',
                              '# This file is distributed under the same licence as Stage OS (GPL-3.0-or-later).'])
    print(f'{len(languages())} languages follow po/stage-world.pot ({len(pot)} strings)')


HOLE = re.compile(r'\{(\w+)\}')


def check():
    bad = 0
    for lang in languages():
        path = os.path.join(PO, f'{lang}.po')
        if not os.path.exists(path):
            print(f'{lang}: no po/{lang}.po (run update)')
            bad += 1
            continue
        try:
            entries = parse(path)
        except ValueError as e:
            print(e)
            bad += 1
            continue
        n = nplurals(plural_forms(lang))
        for e in entries:
            if e['msgid'] == '':
                continue
            want = set(HOLE.findall(e['msgid'])) | set(HOLE.findall(e['plural'] or ''))
            if e['plural'] is not None and len(e['msgstr']) != n:
                print(f'{lang}: {e["msgid"]!r}: {len(e["msgstr"])} plural forms, the language has {n}')
                bad += 1
            for s in e['msgstr']:
                if not s:
                    continue
                got = set(HOLE.findall(s))
                # a plural form may leave {n} out (Arabic's "one", "two"): every other hole must be there
                need = want - ({'n'} if e['plural'] is not None else set())
                if not need <= got or not got <= want:
                    print(f'{lang}: {e["msgid"]!r}: holes {sorted(got)} in {s!r}, want {sorted(want)}')
                    bad += 1
    print('po check: ' + ('fine' if not bad else f'{bad} problems'))
    return bad


def compile_mo(entries, path):
    msgs = {}
    for e in entries:
        if 'fuzzy' in e['flags'] and e['msgid'] != '':
            continue
        if e['msgid'] != '' and not all(e['msgstr']):
            continue
        k = ((e['ctx'] + '\x04') if e['ctx'] is not None else '') + e['msgid']
        if e['plural'] is not None:
            k += '\x00' + e['plural']
        msgs[k.encode('utf-8')] = '\x00'.join(e['msgstr']).encode('utf-8')
    keys = sorted(msgs)
    ids = b''.join(k + b'\x00' for k in keys)
    strs = b''.join(msgs[k] + b'\x00' for k in keys)
    n = len(keys)
    start = 7 * 4 + n * 16
    koff, off = [], start
    for k in keys:
        koff += [len(k), off]
        off += len(k) + 1
    voff = []
    for k in keys:
        voff += [len(msgs[k]), off]
        off += len(msgs[k]) + 1
    out = struct.pack('Iiiiiii', 0x950412de, 0, n, 7 * 4, 7 * 4 + n * 8, 0, 0)
    out += struct.pack(f'{len(koff)}i', *koff) + struct.pack(f'{len(voff)}i', *voff) + ids + strs
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(out)
    return n - (1 if b'' in msgs else 0)


def compile_all(dest):
    total = 0
    for lang in languages():
        path = os.path.join(PO, f'{lang}.po')
        if not os.path.exists(path):
            continue
        entries = parse(path)
        if not any(e['msgid'] != '' and e['msgstr'] and all(e['msgstr']) and 'fuzzy' not in e['flags'] for e in entries):
            continue
        compile_mo(entries, os.path.join(dest, lang, 'LC_MESSAGES', f'{DOMAIN}.mo'))
        total += 1
    print(f'{total} languages compiled into {dest}')


def stats():
    pot = len([e for e in parse(POT) if e['msgid'] != ''])
    for lang in languages():
        path = os.path.join(PO, f'{lang}.po')
        done = 0
        if os.path.exists(path):
            done = sum(1 for e in parse(path) if e['msgid'] != '' and e['msgstr'] and all(e['msgstr']) and 'fuzzy' not in e['flags'])
        print(f'{lang:12} {done:5}/{pot}  {100 * done // max(pot, 1):3}%')


def entry_key(e):
    return ((e['ctx'] + '\x04') if e['ctx'] is not None else '') + e['msgid']


def todo(lang, limit):
    import json
    path = os.path.join(PO, f'{lang}.po')
    forms = plural_forms(lang)
    out = []
    for e in parse(path):
        if e['msgid'] == '' or (e['msgstr'] and all(e['msgstr'])):
            continue
        # the key to fill it by is the msgid, or context + "\u0004" + msgid when it has a context
        item = {'msgid': e['msgid']}
        if e['ctx'] is not None:
            item['context'] = e['ctx']
            item['key'] = entry_key(e)
        if e['plural'] is not None:
            item['plural'] = e['plural']
            item['forms'] = nplurals(forms)
        if e.get('notes'):
            item['note'] = ' '.join(e['notes'])
        out.append(item)
        if len(out) >= limit:
            break
    left = sum(1 for e in parse(path) if e['msgid'] != '' and not (e['msgstr'] and all(e['msgstr'])))
    print(json.dumps({'language': lang, 'plural_forms': forms, 'left': left, 'strings': out}, ensure_ascii=False, indent=1))


def fill(lang, src):
    import json
    with open(src, encoding='utf-8') as f:
        got = json.load(f)
    path = os.path.join(PO, f'{lang}.po')
    entries = parse(path)
    n = nplurals(plural_forms(lang))
    known = {entry_key(e): e for e in entries}
    put = bad = 0
    for k, v in got.items():
        e = known.get(k)
        if not e or e['msgid'] == '':
            print(f'{lang}: not a string in the catalogue: {k!r}')
            bad += 1
            continue
        if e['plural'] is not None:
            forms = v if isinstance(v, list) else [v] * n
            if len(forms) != n or not all(isinstance(x, str) and x for x in forms):
                print(f'{lang}: {k!r}: needs {n} plural forms')
                bad += 1
                continue
            e['msgstr'] = forms
        else:
            if not isinstance(v, str) or not v:
                print(f'{lang}: {k!r}: needs one string')
                bad += 1
                continue
            e['msgstr'] = [v]
        e['flags'].discard('fuzzy')
        put += 1
    write(path, entries, [])   # (the header entry keeps the file's own comments)
    print(f'{lang}: {put} translations put in, {bad} refused')
    return bad


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'update':
        update()
    elif cmd == 'check':
        sys.exit(1 if check() else 0)
    elif cmd == 'compile' and len(sys.argv) == 3:
        compile_all(sys.argv[2])
    elif cmd == 'stats':
        stats()
    elif cmd == 'todo' and len(sys.argv) in (3, 4):
        todo(sys.argv[2], int(sys.argv[3]) if len(sys.argv) == 4 else 10 ** 9)
    elif cmd == 'fill' and len(sys.argv) == 4:
        sys.exit(1 if fill(sys.argv[2], sys.argv[3]) else 0)
    else:
        print(__doc__)
        sys.exit(2)
