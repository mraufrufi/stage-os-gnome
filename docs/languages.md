# Languages

Stage OS speaks the language set in GNOME: Settings › System › Region & Language. If GNOME is in German, Stage OS is
in German too; nothing else needs choosing. Rauf asked for this on 22 Dec 2026 ("now add languages") and chose
**every language GNOME Shell is translated into**. That is GNOME Shell's own 97 (its `po/LINGUAS`, Dec 2026), plus
Urdu, which GNOME Shell lacks: 98 in all, listed in `po/LINGUAS`.

```mermaid
flowchart LR
  code["extension/**/*.js<br/>_('Drives')"] -->|node tools/i18n/extract.mjs| pot["po/stage-world.pot<br/>every English string"]
  pot -->|python3 tools/i18n/po.py update| po["po/de.po, po/ur.po, …<br/>one per language"]
  po -->|translated| po
  po -->|tools/release.sh: po.py compile| mo["locale/de/LC_MESSAGES/<br/>stage-world.mo"]
  mo --> shell["GNOME Shell binds the domain<br/>(metadata.json gettext-domain)"]
```

What is **not** translated here:
- GNOME's own words (its menus, quick settings, dialogs, the lock screen) are GNOME's, already in every language.
- What Mantiq writes (answers, cards, its Settings rows) comes from Mantiq in Mantiq's language.
- Names: Stage OS, Mantiq, app names, file names, drive names.

## Rules for code

Every word a person sees goes through `extension/lib/i18n.js`:

```js
import {_, ngettext, pgettext, N_, fmt} from '../lib/i18n.js';

new St.Label({text: _('Drives')});
fmt(_('{name} can be unplugged'), {name: mount.get_name()});
fmt(ngettext('{n} window', '{n} windows', n), {n});
pgettext('verb', 'Open');                     // when one English word means two things
const MENU = [{label: N_('Close')}];          // a table built at import time: mark it…
item.label = _(MENU[0].label);                // …and translate where it is shown
```

1. **The English text stays exactly as it was.** Tests and Rauf's wording depend on it.
2. **Whole sentences, named holes.** `fmt(_('{name} was not ejected'), {name})`, never `name + _(' was not ejected')`
   and never `${…}` inside `_()`: word order differs between languages. Hole names say what they hold
   (`{name}`, `{size}`, `{app}`, `{n}`), and the translation must keep every one.
3. **Counts use `ngettext`** with `{n}` in both forms, then `fmt(…, {n})`. Russian has 3 forms, Arabic 6.
4. **Nothing translated at import time.** GNOME binds the catalogue when it constructs the extension, after the
   modules are imported. A string in a top-level constant is `N_('…')`; `_()` runs where it is shown.
5. **Not translated:** whatever goes to Mantiq or the Stage (words, commands, card button values, settings paths),
   log and `console.*` text, error reports, GSettings keys and values, CSS classes, icon names, app ids, regexes,
   strings compared in code, test hooks, and text that comes from Mantiq, apps or GNOME. When a label is shown and
   also sent, keep two values: the label translated, the value sent unchanged.
6. **A note for translators** where the meaning isn't obvious, on the line just above the call:
   `// Translators: the panel's title; a list of USB drives`. It reaches the translators as `#.` in the .po.
7. **Dates** use `weekdayName`, `monthName` and `dateText` from `lib/i18n.js`; never English day or month names in
   code. English keeps Stage OS's British wording exactly; other languages get their own order and grammar
   (Dienstag, 22. Dezember; 12月22日火曜日).
8. `lib/` modules stay pure (no `gi://` imports), so their unit tests run in node, where every string is English.
9. Short labels stay short: buttons and the bar have little room, and German or Russian run 30–40 % longer.

Check with:

```
node tools/i18n/extract.mjs           # writes po/stage-world.pot; reports calls that break rules 2 and 4
node tools/i18n/extract.mjs --lint    # literal strings in text:, label:, accessible_name:, … not yet wrapped
```

## Translating

```
python3 tools/i18n/po.py update       # every po/*.po follows the .pot: new strings empty, gone ones dropped
python3 tools/i18n/po.py check        # holes kept, plural forms complete, files parse
python3 tools/i18n/po.py stats        # how much of each language is done
```

- Each `po/<lang>.po` is plain gettext: any .po editor works (Gtranslator, Poedit, Lokalize).
- The first translations were written by Claude (22 Dec 2026) and are **not yet reviewed** by native speakers.
  A reviewed language is noted in its file's header (`# Reviewed by: …`).

### Coverage (22 Dec 2026)

| | Languages |
|---|---|
| Complete (1076 of 1076) | 95 languages and British English: every language GNOME Shell is translated into, plus Urdu |
| Partial, the rest in English | Abkhaz `ab` (96), Eastern Mari `mjw` (37): no confident source for the rest |
| Least sure (review first) | Santali `sat`, Ossetian `os`, Cornish `kw`, Māori `mi`, Interlingue `ie`, Aragonese `an` |

```mermaid
pie title Languages by state
  "Complete" : 96
  "Partial" : 2
```

Choices a reviewer may want to align across languages:
- **Now** (the panel's name) is translated in some languages (de, ru, ar, ur, ko, pt_BR, …) and kept as "Now"
  in others (fr, es, it, pt, …), as a name like Stage.
- **Prayer** (the focus mode) is نماز in Urdu; neutral words elsewhere (tr İbadet, id Ibadah, hi प्रार्थना).
- Emoji are found only by their English names, so the emoji search hint keeps English examples.
- GNOME's own words (Files, Settings, Do Not Disturb, …) were written from memory of GNOME's catalogues; where this
  laptop has GNOME's .mo for a language (`/usr/share/locale/<lang>`), check against it.
- An empty `msgstr` shows the English; a `#, fuzzy` entry is left out until someone checks it.
- Translate meaning, not words. Keep the tone plain and calm, as the English is. Keep `Stage OS` and `Mantiq` as
  they are. Use the words GNOME uses in that language for the same things (Files, Settings, Wi-Fi, notifications).

## Adding a language

Add its code to `po/LINGUAS` (GNOME's code: `pt_BR`, `sr@latin`), give it a plural rule in `tools/i18n/po.py`
if it is not "one / other", run `po.py update`, translate `po/<code>.po`.

## Right-to-left

Urdu, Arabic, Persian, Hebrew, Uyghur and Kurdish (Sorani) are written right to left. GNOME turns its whole layout
around for them by itself (`Clutter.get_default_text_direction()`); St boxes follow. Stage OS's own placements
(the world, panels placed by code) are checked in the test shell with an RTL language.

## Building

`tools/release.sh` compiles every `po/*.po` into `locale/<lang>/LC_MESSAGES/stage-world.mo` inside the
extension (`tools/i18n/po.py compile`), so the zip and the .deb carry every language. Nothing needs installing:
the tools are plain node and python.
