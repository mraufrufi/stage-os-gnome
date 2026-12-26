// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Stage OS Settings: a panel from the top row's Settings
// button, as the mock (output/settings-design). Places on the Stage, the look and its background, the bar and the
// app strip, the displays and the add-ons. Everything is Stage OS's own setting (gsettings stage-world); GNOME's
// settings are only read. Mantiq's own settings are drawn here from its schema (contract 1.4: its own page is gone).
import {ACCENTS, accentOf} from '../lib/accent.js';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Pango from 'gi://Pango';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {VERTICAL} from '../compat.js';
import {withArrows} from './scroll-arrows.js';
import {GROUNDS} from '../lib/grounds.js';

// the maker, shown under the version (18 Dec)
// a text an action's answer offers to copy (Mantiq 0.9.14: the ChatGPT sign-in code): plain, short, one line
const copyable = r => (r?.ok !== false && typeof r?.copy === 'string' && /^[\x21-\x7e][\x20-\x7e]{0,63}$/.test(r.copy) ? r.copy : null);
const INVOXITY_MARK = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_child('icons/invoxity.svg');
const SUPPORT_EMAIL = 'support@invoxity.com';
const WEBSITE = 'https://invoxity.com';
import {PLACES, ADDONS, toggled} from '../lib/settings.js';
import {ACTIONS, DIRECTIONS} from '../lib/gestures.js';
import {Stars} from './stars.js';
import {buildVersion} from '../lib/version.js';
import {cleanSchema, fieldShown, formBody, opensTarget, readNumber, showNumber, tabsOf, TIME_RE} from '../lib/settings-schema.js';
import {GET_MANTIQ} from '../lib/licence.js';
import {guard} from '../lib/guard.js';
import {_, ngettext, N_, fmt} from '../lib/i18n.js';

// The build this is: the installer leaves the zip's VERSION in the
// extension's folder ("Build 24 · commit ab06be7 (13 Dec 2026 01:00) · what is new"). A copy run from the source
// (the tests) has none.
function readVersion() {
    try {
        const dir = GLib.path_get_dirname(GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]));
        const [ok, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, 'VERSION']));
        return ok ? buildVersion(new TextDecoder().decode(bytes)) : null;
    } catch {
        return null;
    }
}

// read once, when this code is loaded: a newer copy installed on disk shows only after the log-in that runs it
// (18 Dec: Settings said 1.2.4 while the desktop still ran 1.1.1)
const RUNNING_VERSION = readVersion();

// Mantiq's own mark (its final logo, 17 Dec), where Settings speaks of Mantiq
const MANTIQ_ICON = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_child('icons/mantiq.svg');
const mantiqMark = () => new St.Icon({style_class: 'stage-settings-mantiq-mark', gicon: new Gio.FileIcon({file: MANTIQ_ICON}),
    y_align: Clutter.ActorAlign.CENTER});
const label = (text, style_class, props = {}) => new St.Label({text, style_class, y_align: Clutter.ActorAlign.CENTER, ...props});
// a short tag never shrinks into "ALWAYS O…"
const tag = text => {
    const l = label(text, 'stage-settings-tag');
    l.clutter_text.ellipsize = 0;
    return l;
};

// Settings v2 (18 Dec, docs/design/settings-v2.html): each section's mark in the side list; Mantiq's by its id
const NAV_ICONS = {places: 'view-grid-symbolic', look: 'preferences-desktop-appearance-symbolic', bar: 'view-app-grid-symbolic',
    touchpad: 'input-touchpad-symbolic', displays: 'video-display-symbolic', addons: 'application-x-addon-symbolic',
    privacy: 'security-high-symbolic', mantiq: 'preferences-system-symbolic', engines: 'preferences-system-symbolic',
    voice: 'audio-input-microphone-symbolic', mail: 'mail-unread-symbolic', routines: 'alarm-symbolic', day: 'alarm-symbolic', connections: 'network-workgroup-symbolic', cards: 'view-paged-symbolic',
    health: 'computer-symbolic', licence: 'dialog-password-symbolic'};
const navIcon = id => new St.Icon({style_class: 'stage-settings-navicon', icon_name: NAV_ICONS[id.replace(/^m:/, '')] ?? 'emblem-system-symbolic',
    icon_size: 16, y_align: Clutter.ActorAlign.CENTER});
// the words the side list's search finds a section by, beside its name (and, for Mantiq's, its rows' names)
// (translated, they are searched beside the English ones)
const SEARCH = {
    // Translators: words Settings' search finds the Places section by: translate each word, separated by spaces
    places: N_('needs you today in motion projects found library memory running apps applications world'),
    // Translators: words Settings' search finds the Look section by: translate each word, separated by spaces
    look: N_('theme dark light panels transparent solid accent colour color background wallpaper stars drift motion animation app switch fly slide'),
    // Translators: words Settings' search finds the Bar and apps section by: translate each word, separated by spaces
    bar: N_('bar layout centred edge system monitor cpu memory app strip dock pinned running side icon size super key home'),
    // Translators: words Settings' search finds the Touchpad section by: translate each word, separated by spaces
    touchpad: N_('swipe three fingers gestures'),
    // Translators: words Settings' search finds the Displays section by: translate each word, separated by spaces
    displays: N_('monitor screen main second other'),
    // Translators: words Settings' search finds the Add-ons section by: translate each word, separated by spaces
    addons: N_('add-ons media notifications bell clipboard magnetic tiling weather agenda watchlist'),
    // Translators: words Settings' search finds the Privacy section by: translate each word, separated by spaces
    privacy: N_('updates check download version error reports'),
    // Translators: words Settings' search finds Mantiq's AI engines section by: translate each word, separated by spaces
    mantiq: N_('ai engines provider model key second engine claude chatgpt ollama'),
    // Translators: words Settings' search finds the Get Mantiq section by: translate each word, separated by spaces
    install: N_('mantiq key install licence get'),
};
// the places Mantiq fills (without it they stay empty: marked WITH MANTIQ)
const MANTIQ_PLACES = new Set(['needs', 'today', 'motion', 'projects', 'found', 'library', 'memory']);
// without Mantiq: its sections, greyed under Get Mantiq, and what it adds
const MANTIQ_SECTIONS = [['engines', N_('AI engines')], ['voice', N_('Voice')], ['mail', N_('Mail and calendar')], ['day', N_('My day')]];
const MANTIQ_ADDS = [['preferences-system-symbolic', N_('AI engines'), N_('Claude, ChatGPT, an API key or a model on this computer.')],
    ['audio-input-microphone-symbolic', N_('Voice'), N_('Talk to it; it can speak up when something moves.')],
    ['mail-unread-symbolic', N_('Mail and accounts'), N_('It watches your mailboxes and tells you what matters.')],
    ['alarm-symbolic', N_('Routines'), N_('A morning brief and a weekly review.')],
    ['view-grid-symbolic', N_('Places in the world'), N_('Needs you, Today, In motion, Projects, Found, Library, Memory.')],
    ['security-high-symbolic', N_('Asks before acting'), N_('Nothing happens without your Approve.')]];
// where an add-on shows (lib/settings.js ADDONS' where), as its tag says it
const WHERE = {
    // Translators: a tag on an add-on in Settings: it shows in Now (the quick panel); keep it short
    NOW: N_('NOW'),
    // Translators: a tag on an add-on in Settings: it shows on the bar; keep it short
    BAR: N_('BAR'),
    // Translators: a tag on an add-on in Settings: it works with a keyboard shortcut; keep it short
    KEYS: N_('KEYS'),
    // Translators: a tag on an add-on in Settings: it works in the zoomable world; keep it short
    WORLD: N_('WORLD'),
    // Translators: a tag on an add-on in Settings: it is a widget on Home; keep it short
    WIDGET: N_('WIDGET'),
    // Translators: a tag on an add-on in Settings: it is a place in the world; keep it short
    PLACE: N_('PLACE'),
};
const SWIPE_ARROWS = {'swipe-right': 'go-next-symbolic', 'swipe-left': 'go-previous-symbolic', 'swipe-up': 'go-up-symbolic', 'swipe-down': 'go-down-symbolic'};

export const SettingsPanel = GObject.registerClass(
class StageSettingsPanel extends St.BoxLayout {
    // opts: {settings, openUri(uri), stage: {read, post}, close()}
    _init(opts) {
        super._init({style_class: 'stage-settings', reactive: true, visible: false, clip_to_allocation: true});
        this.stageOwnInput = true;
        this._opts = opts;
        this.section = 'places';
        // the side list scrolls inside the window: on a short screen it is taller than Settings (18 Dec: on a
        // 768-pixel screen it pushed the window past the screen's top); its title and the version stay put
        const navCol = new St.BoxLayout({style_class: 'stage-settings-nav', ...VERTICAL, y_expand: true, x_expand: false});
        navCol.add_child(label('STAGE OS', 'stage-settings-eyebrow'));
        // Translators: the title of Stage OS's Settings window
        navCol.add_child(label(_('Settings'), 'stage-settings-title'));
        // search: the side list keeps the sections whose name or settings match
        this._find = new St.Entry({style_class: 'stage-settings-search', hint_text: _('Search settings'), can_focus: true, x_expand: true,
            accessible_name: _('Search settings'), primary_icon: new St.Icon({icon_name: 'system-search-symbolic', icon_size: 14})});
        this._find.clutter_text.connect('text-changed', guard('world/settings-panel', () => this._filterNav()));
        this._find.clutter_text.connect('activate', guard('world/settings-panel', () => {
            const hit = [...this._navButtons].find(([, b]) => b.visible);
            if (hit) this.show(hit[0]);
        }));
        navCol.add_child(this._find);
        // no bar drawn over the list (18 Dec: it sat on the chosen row): it still scrolls by touchpad, wheel and keyboard
        const navScroll = new St.ScrollView({style_class: 'stage-settings-navscroll', y_expand: true, x_expand: false,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.EXTERNAL, overlay_scrollbars: true});
        const nav = new St.BoxLayout({style_class: 'stage-settings-navlist', ...VERTICAL, x_expand: true});
        navScroll.set_child(nav);
        const arrows = withArrows(navScroll, 'world/settings-panel');
        arrows.up.accessible_name = _('More settings above');
        arrows.down.accessible_name = _('More settings below');
        this._navUp = arrows.up;
        this._navDown = arrows.down;
        navCol.add_child(arrows.wrap);
        this._navScroll = navScroll;
        this._navButtons = new Map();
        const own = new St.BoxLayout({style_class: 'stage-settings-group'});
        // Translators: a heading in Settings' side list, in capitals: Stage OS's own sections (Stage OS is a name)
        own.add_child(label(_('STAGE OS · THE DESKTOP'), 'stage-settings-eyebrow', {x_expand: true}));
        nav.add_child(own);
        // Translators: Settings sections; Look is how Stage OS looks (theme, accent, background)
        for (const [id, name] of [['places', _('Places')], ['look', _('Look')], ['bar', _('Bar and apps')], ['touchpad', _('Touchpad')], ['displays', _('Displays')], ['addons', _('Add-ons')], ['privacy', _('Privacy')]])
            nav.add_child(this._navItem(id, name));
        // Mantiq's sections (contract 1.1: its settings schema), or the one hand-built section with an older Mantiq
        this._mGroup = new St.BoxLayout({...VERTICAL, x_expand: true});
        nav.add_child(this._mGroup);
        // contract 1.4: every Mantiq setting is here; Mantiq's own page is never opened for settings
        this._fallbackParts = [];
        this._schema = null;
        this._vals = new Map();
        this._msgs = new Map();
        this._picks = new Map();   // draft tabs picked here and not yet saved (contract 1.5)
        this.version = RUNNING_VERSION;
        this._syncMantiqNav();
        // who makes it, the version, and where to get help (18 Dec): the maker's mark and name, the whole version line
        // (wrapped, never cut off), the support address and the website
        const maker = new St.BoxLayout({style_class: 'stage-settings-maker', accessible_name: _('Made by Invoxity Inc.')});
        maker.add_child(new St.Icon({gicon: new Gio.FileIcon({file: INVOXITY_MARK}), icon_size: 16, style_class: 'stage-settings-makermark', y_align: Clutter.ActorAlign.CENTER}));
        maker.add_child(label('©\u00a0Invoxity\u00a0Inc.', 'stage-settings-makername'));
        navCol.add_child(maker);
        const vLine = label(this.version ? `Stage OS · ${this.version.line}` : _('Stage OS · development copy'), 'stage-settings-version');
        vLine.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        vLine.clutter_text.line_wrap = true;
        vLine.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        navCol.add_child(vLine);
        const contact = new St.BoxLayout({style_class: 'stage-settings-contact', ...VERTICAL});
        const link = (text, uri, name) => {
            const b = new St.Button({style_class: 'stage-settings-link', label: text, can_focus: true, accessible_name: name, x_align: Clutter.ActorAlign.START});
            b.connect('clicked', guard('world/settings-panel', () => this._opts.openUri?.(uri)));
            return b;
        };
        contact.add_child(link(SUPPORT_EMAIL, `mailto:${SUPPORT_EMAIL}`, fmt(_('Write to support: {email}'), {email: SUPPORT_EMAIL})));
        contact.add_child(link('invoxity.com ↗', WEBSITE, _('The Invoxity website, opens a page')));
        navCol.add_child(contact);
        // Mantiq's version under it, when Mantiq is here and names it (18 Dec)
        this._mVersion = label('', 'stage-settings-mversion', {visible: false});
        navCol.add_child(this._mVersion);
        this._syncMantiqVersion();
        // what the last update check found (the newest, or why it could not ask)
        this._updLine = label('', 'stage-settings-updline', {visible: false});
        this._updLine.clutter_text.line_wrap = true;
        navCol.add_child(this._updLine);
        // a newer Stage OS: named under the version, with Download (stage/stage-update.js)
        this._updBox = new St.BoxLayout({style_class: 'stage-settings-update', ...VERTICAL, x_expand: true, visible: false});
        navCol.add_child(this._updBox);
        this.add_child(navCol);

        const main = new St.BoxLayout({style_class: 'stage-settings-main', ...VERTICAL, x_expand: true, y_expand: true});
        const head = new St.BoxLayout({style_class: 'stage-settings-head'});
        const words = new St.BoxLayout({...VERTICAL, x_expand: true});
        this._title = label('', 'stage-settings-h2');
        this._line = label('', 'stage-settings-line');
        // a long line (Mantiq's sections, contract 1.4) wraps instead of being cut
        this._line.clutter_text.line_wrap = true;
        words.add_child(this._title);
        words.add_child(this._line);
        head.add_child(words);
        // whose setting this page is: Stage OS's own, or Mantiq's
        this._from = new St.BoxLayout({style_class: 'stage-settings-from', y_align: Clutter.ActorAlign.START});
        head.add_child(this._from);
        const close = new St.Button({style_class: 'stage-settings-close', can_focus: true, reactive: true, accessible_name: _('Close Settings'),
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 16}), y_align: Clutter.ActorAlign.START});
        close.connect('clicked', guard('world/settings-panel', () => this.close()));
        head.add_child(close);
        main.add_child(head);
        this._scroll = new St.ScrollView({style_class: 'stage-settings-scroll', x_expand: true, y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC, overlay_scrollbars: true});
        this._body = new St.BoxLayout({style_class: 'stage-settings-body', ...VERTICAL, x_expand: true});
        this._scroll.set_child(this._body);
        main.add_child(this._scroll);
        this.add_child(main);

        const s = opts.settings;
        const repaint = () => {if (this.visible) this._paint();};
        for (const key of ['swipes', ...DIRECTIONS.map(d => d.key), 'places-off', 'theme', 'panels', 'ground', 'ground-drift', 'smooth-motion', 'bar-layout', 'strip-shows', 'app-dock-side', 'pinned-indicators', 'app-icon-size', 'app-switch',
            'super-opens', 'addons-off', 'clipboard-history', 'send-error-reports', 'check-stage-updates', 'update-channel', 'system-monitor', 'accent'])
            s.connectObject(`changed::${key}`, guard('world/settings-panel', repaint), this);
        Main.layoutManager.connectObject('monitors-changed', guard('world/settings-panel', repaint), this);
        this.connect('destroy', guard('world/settings-panel', () => {
            s.disconnectObject(this); Main.layoutManager.disconnectObject(this);
            if (this._engTimer) GLib.source_remove(this._engTimer);
            this._engTimer = 0;
            this._stopFocusWait();
        }));
    }

    get open() {return this.visible;}
    toggle() {if (this.visible) this.close(); else this.show();}
    _navItem(id, name, mark = false) {
        const b = new St.Button({style_class: 'stage-settings-navitem', can_focus: true, reactive: true, x_expand: true,
            accessible_name: name});
        const row = new St.BoxLayout({x_expand: true});
        row.add_child(mark ? mantiqMark() : navIcon(id));
        row.add_child(label(name, 'stage-settings-navname', {x_expand: true}));
        b._count = label('', 'stage-settings-navcount');
        row.add_child(b._count);
        b.set_child(row);
        b.connect('clicked', guard('world/settings-panel', () => this.show(id)));
        b.connect('key-focus-in', guard('world/settings-panel', () => this.revealNav(b)));
        this._navButtons.set(id, b);
        return b;
    }

    // Mantiq hidden (no licence, or no Mantiq here): its sections and its row go, the rest of Settings stays (17 Dec).
    // Without a key, its Licence section stays, so the key can be entered here (contract 1.1)
    setMantiq(shown) {
        this._mantiqShown = !!shown;
        this._syncMantiqNav();
        if (this._mantiqAllowed()) this._loadSchema();
    }

    // licensed counts at once: the licence back, the side list is drawn before setMantiq(true) comes, and Licence went
    // from under the user to Places (21 Dec)
    _mantiqAllowed() {
        const st = this._opts.mantiqState?.();
        return this._mantiqShown !== false || st === 'needs-key' || st === 'licensed';
    }

    // the side list's Mantiq part: the schema's sections; or, with an older Mantiq, "Mantiq and AI" and the ↗ row
    _syncMantiqNav() {
        if (!this._mGroup) return;
        // Mantiq silent for a while (it was here): its sections give way to the key and Reinstall
        const reinstall = !!this._opts.mantiqReinstall?.() && !!this._opts.mantiqInstall?.();
        const allowedNow = this._mantiqAllowed(), schNow = allowedNow && !reinstall ? this._schema : null;
        const install = reinstall || (!schNow && this._mantiqShown === false && !!this._opts.mantiqInstall?.());
        const sig = JSON.stringify([schNow?.sections.map(x => [x.id, x.title, x.known]) ?? null, this._mantiqShown !== false, install, reinstall]);
        if (sig === this._navSig) return;   // the same list: kept as it is (and the keyboard's place in it)
        this._navSig = sig;
        for (const id of [...this._navButtons.keys()])
            if (id === 'mantiq' || id === 'install' || id.startsWith('m:')) this._navButtons.delete(id);
        this._mGroup.destroy_all_children();
        const allowed = this._mantiqAllowed(), sch = allowed && !reinstall ? this._schema : null;
        const groupHead = () => {
            const head = new St.BoxLayout({style_class: 'stage-settings-group mantiq'});
            head.add_child(mantiqMark());
            // Translators: a heading in Settings' side list, in capitals: Mantiq's sections (Mantiq is a name)
            head.add_child(label(_('MANTIQ · THE ASSISTANT'), 'stage-settings-eyebrow', {x_expand: true}));
            this._mGroup.add_child(head);
        };
        if (reinstall) {
            groupHead();
            this._mGroup.add_child(this._navItem('install', 'Mantiq', true));
        } else if (sch?.sections.length) {
            groupHead();
            for (const sec of sch.sections)
                this._mGroup.add_child(this._navItem(sec.id === 'engines' && sec.known ? 'mantiq' : `m:${sec.id}`, sec.title));
        } else if (!sch && this._mantiqShown !== false) {
            groupHead();
            this._mGroup.add_child(this._navItem('mantiq', _('Mantiq and AI'), true));
        } else if (install) {
            // no Mantiq on this computer: its key installs it; its sections show greyed under it
            groupHead();
            this._mGroup.add_child(this._navItem('install', _('Get Mantiq'), true));
            for (const [id, name] of MANTIQ_SECTIONS) {
                const dim = new St.BoxLayout({style_class: 'stage-settings-navitem dim', x_expand: true});
                dim.add_child(navIcon(id));
                dim.add_child(label(_(name), 'stage-settings-navname', {x_expand: true}));
                this._mGroup.add_child(dim);
            }
        }
        this._filterNav();
        for (const a of this._fallbackParts ?? []) a.visible = !sch && !reinstall && this._mantiqShown !== false;
        if (!this._navButtons.has(this.section)) {
            // just installed: Mantiq's own first section, not back to Places
            // Mantiq's section gone with its licence: its Licence section, where the key goes (21 Dec)
            const wasMantiq = this.section === 'mantiq' || this.section.startsWith('m:');
            this.section = this.section === 'install' && this._navButtons.has('mantiq') ? 'mantiq'
                : wasMantiq && this._navButtons.has('install') ? 'install'
                : wasMantiq && this._navButtons.has('m:licence') ? 'm:licence' : 'places';
            if (this.visible) this._paint();
        }
    }

    // the side list's search: a section stays when every word is in its name, its search words or its rows' names
    _filterNav() {
        const q = (this._find?.text ?? '').trim().toLowerCase();
        const words = q ? q.split(/\s+/) : [];
        for (const [id, b] of this._navButtons) {
            const sec = id.startsWith('m:') ? this._schema?.sections.find(x => `m:${x.id}` === id)
                : id === 'mantiq' ? this._schema?.sections.find(x => x.id === 'engines') : null;
            const hay = `${b.accessible_name} ${SEARCH[id] ? `${_(SEARCH[id])} ${SEARCH[id]}` : ''} ${sec?.title ?? ''} ${sec?.fields.map(f => f.label ?? '').join(' ') ?? ''}`.toLowerCase();
            b.visible = words.every(w => hay.includes(w));
        }
        for (const d of this._mGroup?.get_children() ?? [])
            if (d.has_style_class_name('dim') || d.has_style_class_name('stage-settings-group')) d.visible = !words.length;
    }

    // GET /api/settings/schema: when Settings opens, when its rev changes, when the licence changes. A 404 is an
    // older Mantiq (no contract 1.1): the hand-built section and the ↗ row stay
    _loadSchema(force = false) {
        if (!this._opts.stage || (!force && this._schemaAt && Date.now() - this._schemaAt < 3000)) return;
        // a read already on its way may carry the old answer (read before the licence or the rev changed): one more after
        // it. One that has not answered in 15 s no longer holds the next
        if (this._schemaLoading && Date.now() - this._schemaLoading < 15000) {if (force) this._schemaAgain = true; return;}
        this._schemaLoading = Date.now();
        const token = this._schemaToken = (this._schemaToken ?? 0) + 1;
        this._opts.stage.read('/api/settings/schema').then(v => {
            if (token !== this._schemaToken) return;
            const sch = cleanSchema(v);
            this._schema = sch;
            this._vals = new Map();
            for (const sec of sch?.sections ?? [])
                for (const f of sec.fields) if ('value' in f) this._vals.set(f.path, f.value);
            // a draft pick Mantiq now holds itself is no longer a draft
            for (const [k, x] of this._picks) if (this._vals.get(k) === x) this._picks.delete(k);
        }).catch(e => {
            if (token !== this._schemaToken) return;
            if (/HTTP 404/.test(e.message)) this._schema = null;   // an older Mantiq; otherwise keep what was read
        }).finally(() => {
            if (token !== this._schemaToken) return;
            this._schemaLoading = 0;
            this._schemaAt = Date.now();
            if (this._schemaAgain) {this._schemaAgain = false; this._loadSchema(true); return;}
            this._syncMantiqNav();
            const want = this._wantSection;
            this._wantSection = null;
            const key = want && this.visible ? this.sectionFor(want) ?? this.firstMantiq() : null;
            if (key) this.show(key);
            else this._repaintMantiqSoon();
        });
    }

    // Mantiq's first section here, where a card's unknown settings/<id> lands (contract 1.4)
    firstMantiq() {
        for (const sec of this._schema?.sections ?? []) {
            const key = sec.id === 'engines' && sec.known ? 'mantiq' : `m:${sec.id}`;
            if (this._navButtons.has(key)) return key;
        }
        return null;
    }

    // a card's open: 'settings/<id>' (contract 1.4): Settings at that section, or Mantiq's first; Mantiq's sections
    // still being read: shown as soon as they are
    showMantiq(id) {
        const key = this.sectionFor(id) ?? this.firstMantiq();
        if (!key && this._mantiqAllowed()) {this._wantSection = id; this._loadSchema(true);}
        this.show(key ?? this.section);
    }

    // a Mantiq card's button names one of Mantiq's settings sections (open: 'settings/<id>', as Mantiq's page has them):
    // the same section in this one Settings window, or null when it is not here (18 Dec: "all settings go to the
    // Settings page")

    sectionFor(id) {
        // Mantiq's own page has a Connections section; here its rows are in AI engines (contract 1.3). Contract 1.4:
        // Routines' rows are in My day, the brain's in Brain and health
        let want = {engine: 'engines', routines: 'day', brain: 'health'}[id] ?? id;
        if (want === 'day' && !this._schema?.sections.some(x => x.id === 'day')) want = 'routines';
        if (want === 'connections' && !this._schema?.sections.some(x => x.id === 'connections')) want = 'engines';
        const sec = this._schema?.sections.find(x => x.id === want);
        const key = sec ? (sec.id === 'engines' && sec.known ? 'mantiq' : `m:${sec.id}`) : want === 'engines' ? 'mantiq' : null;
        return key && this._navButtons.has(key) ? key : null;
    }

    // the Stage says Mantiq's settings changed ('settings' {rev}, snapshot.settingsRev): read them again if so
    settingsChanged(rev) {
        if (!rev || rev === this._schema?.rev) return;
        this._schemaAt = 0;
        if (this.visible || this._mantiqAllowed()) this._loadSchema(true);
    }

    // the Stage's 'licence' event (a check, a key entered or removed, the licence ended): Mantiq's rows change with it
    // (unlicensed: only its Licence section, with the key box), whether or not Stage OS's own state moved
    licenceChanged() {
        this._schemaAt = 0;
        this._loadSchema(true);
    }

    // the licence changed (a key entered or removed here or elsewhere): what Mantiq shows here changes with it
    mantiqChanged() {
        this._syncMantiqNav();
        this._syncMantiqVersion();
        this._schemaAt = 0;
        this._loadSchema(true);
        // a newer Mantiq offered or gone (contract 1.2): the row on top of Mantiq's sections follows
        this._repaintMantiqSoon();
    }

    // the install moved on (stage/installer.js): its section follows
    installChanged() {
        this._syncMantiqNav();
        // the install's own news (checked, ready, a step, refused) always shows: the key field it may leave is empty
        if (this.visible && (this.section === 'install'
            || ((this.section === 'mantiq' || this.section.startsWith('m:')) && this._opts.mantiqUpdate?.()?.running && !this._typing()))) this._paint();
    }

    // ---------- a newer Mantiq in the shop (contract 1.2): on top of every Mantiq section, until it is installed ----------
    _updateRow() {
        const u = this._opts.mantiqUpdate?.();
        if (!u) return;
        const st = u.installer?.state ?? {phase: 'idle'};
        if (!u.running) {
            const v = u.update.version;
            this._row(fmt(_('Mantiq {version} is ready'), {version: v}), u.update.current
                ? fmt(_('You have {version}. Your memory, settings and licence stay.'), {version: u.update.current})
                : _('Your memory, settings and licence stay.'),
            this._small(fmt(_('Update Mantiq to {version}'), {version: v}), () => this._opts.onMantiqUpdate?.(), fmt(_('Update Mantiq to {version}'), {version: v})));
            return;
        }
        const box = new St.BoxLayout({style_class: 'stage-settings-row', ...VERTICAL, x_expand: true});
        if (u.installer?.busy) {   // the bar only while it runs (18 Dec: left at 60 % after success, read as stuck)
            const track = new St.Widget({style_class: 'stage-install-track', x_expand: false});
            const fill = new St.Widget({style_class: 'stage-install-fill'});
            track.add_child(fill);
            track.set_size(420, 6);
            fill.set_size(Math.round(420 * (st.progress ?? 0) / 100), 6);
            track.accessible_name = fmt(_('Updating Mantiq: {pct}%'), {pct: st.progress ?? 0});
            box.add_child(track);
        }
        if (st.line) {
            const l = label(st.line, `stage-settings-msg${st.bad ? ' bad' : ''}`);
            l.clutter_text.line_wrap = true;
            box.add_child(l);
        }
        this._add(box);
        // Translators: Mantiq's update is running (a row in Settings)
        if (u.installer?.busy) this._row(_('Updating'), _('You can close Settings: it goes on.'),
            // Translators: a button: it stops the update or install
            this._small(_('Stop'), () => u.installer.cancel(), _('Stop updating Mantiq')));
        else if (st.bad && u.update) this._row(_('Try again'), null,
            this._small(fmt(_('Update Mantiq to {version}'), {version: u.update.version}), () => this._opts.onMantiqUpdate?.(), fmt(_('Update Mantiq to {version}'), {version: u.update.version})));
    }

    // ---------- Mantiq is not on this computer: a Mantiq key installs it (the shop sends the package for the key,
    // Stage OS checks and unpacks it, Mantiq's own installer runs as the user and turns the key on) ----------
    _install() {
        const again = !!this._opts.mantiqReinstall?.();
        this._head(again ? 'Mantiq' : _('Get Mantiq'), again
            ? _('Mantiq isn\'t answering on this computer. Enter your Mantiq key to reinstall it: your memory, settings and licence stay.')
            : _('Your assistant, on this computer. Stage OS is free and works without it.'));
        const inst = this._opts.mantiqInstall?.();
        if (inst) inst._reinstalling = again;
        const st = inst?.state ?? {phase: 'idle'};
        const working = !!inst?.busy && st.phase !== 'asking';   // the install itself (Check is only a moment)
        // the key's card: Mantiq's mark, what happens, the key, and how far it is
        this._card();
        const hero = new St.BoxLayout({style_class: 'stage-settings-hero', x_expand: true});
        const mark = new St.Bin({style_class: 'stage-settings-heromark', y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({gicon: new Gio.FileIcon({file: MANTIQ_ICON}), icon_size: 30})});
        hero.add_child(mark);
        const hw = new St.BoxLayout({...VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        hw.add_child(label(again ? _('Reinstall Mantiq') : _('Have a Mantiq key?'), 'stage-settings-herotitle'));
        const hl = label(_('Enter it and Mantiq installs here: downloaded from account.invoxity.com, checked, and installed for you alone, without an admin password.'), 'stage-settings-sub');
        hl.clutter_text.line_wrap = true;
        hw.add_child(hl);
        hero.add_child(hw);
        this._add(hero);
        if (st.phase === 'ready') {
            // the key checked: the user's own Install
            this._row(st.line, _('Downloaded from account.invoxity.com, checked, and installed for you alone, without an admin password.'),
                this._small(again ? _('Reinstall Mantiq') : _('Install Mantiq'), () => inst.install(), again ? _('Reinstall Mantiq') : _('Install Mantiq')));
            this._row(_('Another key'), null, this._small(_('Use another key'), () => inst.reset(), _('Use another key')));
            this._endCard();
            return;
        }
        if (!inst?.busy) {
            const {row, entry} = this._field(_('Paste your Mantiq key'), '', () => {}, _('Mantiq key'), true);
            const go = () => {
                const key = entry.text.trim();
                entry.text = '';
                if (key && inst) inst.check(key);
            };
            entry.clutter_text.connect('activate', guard('world/settings-panel', go));
            // Translators: a button beside the Mantiq key: it checks the key with the shop
            row.add_child(this._small(_('Check'), go, _('Check this Mantiq key')));
            const note = label(_('The key is checked with account.invoxity.com. It is not kept or shown here.'), 'stage-settings-sub stage-engine-note');
            note.clutter_text.line_wrap = true;
            this._add(note);
        }
        if (st.phase !== 'idle') {
            const box = new St.BoxLayout({style_class: 'stage-settings-row', ...VERTICAL, x_expand: true});
            if (working) {   // only while it runs: done or stopped is said in words, never a bar left half full
                const track = new St.Widget({style_class: 'stage-install-track', x_expand: false});
                const fill = new St.Widget({style_class: `stage-install-fill${st.bad ? ' bad' : ''}`});
                track.add_child(fill);
                track.set_size(420, 6);
                fill.set_size(Math.round(420 * st.progress / 100), 6);
                track.accessible_name = fmt(_('Installing Mantiq: {pct}%'), {pct: st.progress});
                box.add_child(track);
            }
            if (st.line) {
                const l = label(st.line, `stage-settings-msg${st.bad ? ' bad' : ''}`);
                l.clutter_text.line_wrap = true;
                box.add_child(l);
            }
            this._add(box);
        }
        // Translators: Mantiq's install is running (a row in Settings)
        if (working) this._row(_('Installing'), _('You can close Settings: it goes on, and the world shows how far it is.'),
            this._small(_('Stop'), () => inst.cancel(), _('Stop installing Mantiq')));
        else if (!inst?.busy) this._row(_('No key yet?'), _('Mantiq keys come from account.invoxity.com.'),
            this._small(_('Get Mantiq ↗'), () => this._opts.openUri?.(GET_MANTIQ), _('Get Mantiq, opens a page')));
        if (!again && !working) {
            this._card(_('What Mantiq adds'));
            const cells = MANTIQ_ADDS.map(([icon, name, line], i) => {
                const cell = new St.BoxLayout({style_class: `stage-settings-get${i % 2 ? '' : ' left'}`, x_expand: true});
                cell.add_child(new St.Icon({icon_name: icon, icon_size: 16, style_class: 'stage-settings-navicon', y_align: Clutter.ActorAlign.START}));
                const w = new St.BoxLayout({...VERTICAL, x_expand: true});
                w.add_child(label(_(name), 'stage-settings-name'));
                const l = label(_(line), 'stage-settings-sub');
                l.clutter_text.line_wrap = true;
                w.add_child(l);
                cell.add_child(w);
                return cell;
            });
            this._add(this._pairs('stage-settings-gets', cells));
        }
        this._endCard();
    }

    _wrapTargets(root, out = []) {
        for (const c of root.get_children?.() ?? []) {
            if (c instanceof St.Button || c instanceof St.Entry) continue;   // a button's name and a field stay on one line
            if (c instanceof St.Label) {if (!['stage-settings-tag', 'stage-engine-tabname', 'stage-dropdown-name', 'stage-dropdown-note'].some(k => c.has_style_class_name(k))) out.push(c);}
            else this._wrapTargets(c, out);
        }
        return out;
    }

    // the user is typing in a field of the page (its text would go with a redraw). The side list's search box is not
    // one: with the cursor left there, Mantiq's new rows were never drawn (21 Dec: Answers through › API lit up and the
    // rows under it stayed; the licensed Licence page stayed after the licence ended)
    _typing() {
        const f = global.stage.key_focus;
        return f instanceof Clutter.Text && !!this._body?.contains(f);
    }

    // Mantiq's page drawn again from what it now says: at once, or when the user leaves the field being typed in
    _repaintMantiqSoon() {
        if (!this.visible || !(this.section === 'mantiq' || this.section.startsWith('m:'))) return;
        if (!this._typing()) {this._stopFocusWait(); this._paint(); return;}
        if (this._focusWait) return;
        this._focusWait = global.stage.connect('notify::key-focus', guard('world/settings-panel', () => {
            if (this._typing()) return;
            this._stopFocusWait();
            this._repaintMantiqSoon();
        }));
    }

    _stopFocusWait() {
        if (this._focusWait) global.stage.disconnect(this._focusWait);
        this._focusWait = 0;
    }

    // a part of the side list scrolled into view (the section shown, or the one the keyboard is on)
    revealNav(actor) {
        const adj = this._navScroll?.vadjustment, list = this._navScroll?.get_child();
        if (!adj || !actor || !list?.contains(actor)) return;
        let y = 0;
        for (let a = actor; a && a !== list; a = a.get_parent()) y += a.y;
        const h = actor.height;
        if (y < adj.value) adj.value = Math.max(0, y - 8);
        else if (y + h > adj.value + adj.page_size) adj.value = Math.min(adj.upper - adj.page_size, y + h - adj.page_size + 8);
    }

    show(section = this.section) {
        if (!this._navButtons.has(section)) section = 'places';
        if (section !== this.section) {this._msgs.clear(); this._dropOpen = null; this._engTab = 'main'; this._forms = new Map(); this._confirm = null;}
        this.section = section;
        this._syncUpdateLine();
        this._paint();
        super.show();
        const shown = this._navButtons.get(section);
        if (shown) GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, guard('world/settings-panel', () => {this.revealNav(shown); return GLib.SOURCE_REMOVE;}));
        this._navButtons.get(section)?.grab_key_focus();
        if (this._mantiqAllowed()) this._loadSchema();
    }
    close() {
        if (!this.visible) return;
        if (this._engTimer) {GLib.source_remove(this._engTimer); this._engTimer = 0;}
        this._draft = null; this._drafts = null; this._models = null;
        this._stopFocusWait();
        this.hide();
        this._opts.close?.();
    }

    _paint() {
        const s = this._opts.settings;
        const off = s.get_strv('places-off');
        for (const [id, b] of this._navButtons) {
            if (id === this.section) b.add_style_pseudo_class('checked'); else b.remove_style_pseudo_class('checked');
            b._count.text = id === 'places' ? `${PLACES.filter(p => p.locked || !off.includes(p.id)).length}/${PLACES.length}` :
                id === 'displays' ? String(Main.layoutManager.monitors.length) : id === 'addons' ? String(ADDONS.filter(a => a.ready).length) : '';
        }
        this._painting = true;
        try {
            this._body.destroy_all_children();
            this._target = null;
            const mq = this.section === 'mantiq' || this.section === 'install' || this.section.startsWith('m:');
            this._from.destroy_all_children();
            if (mq) this._from.add_child(mantiqMark());
            const from = label(mq ? 'MANTIQ' : 'STAGE OS', 'stage-settings-fromname');
            from.clutter_text.ellipsize = 0;
            this._from.add_child(from);
            if (this.section === 'mantiq' || this.section.startsWith('m:')) this._updateRow();
            if (this.section.startsWith('m:')) this._schemaSection(this.section.slice(2));
            else this[`_${this.section}`](s);
            // nothing on a page is cut short: words wrap in the width there is (18 Dec, a 1536-pixel-wide laptop)
            for (const l of this._wrapTargets(this._body)) {l.clutter_text.line_wrap = true; l.clutter_text.ellipsize = 0;}
        } finally {
            this._painting = false;
            this._target = null;
        }
    }

    // ---------- Mantiq's sections from its schema (contract 1.1): each field with Stage OS's own control; a change
    // goes to POST /settings/save, an action to /api/settings/run, the licence key to /licence/activate ----------
    _schemaSection(id) {
        const sec = this._schema?.sections.find(x => x.id === id);
        if (!sec) {this._head('Mantiq', ''); this._caption(_('Reading the Stage…')); return;}
        this._head(sec.title, sec.line ?? '');
        // a message that only repeats what the section shows (Mantiq's status after Check now) is not shown again
        this._shownLines = new Set(sec.fields.filter(f => f.type === 'info').map(f => String(this._vals.get(f.path) ?? f.value ?? '')));
        // AI engines in two tabs, split where the second engine's switch starts (18 Dec, the user: "make primary and
        // 2nd engine settings tabbed"); by position, since both engines may use the same provider key row. A Mantiq
        // without that switch: one list, as before
        let fields = sec.fields;
        const cut = id === 'engines' ? fields.findIndex(f => f.path === 'engines.second.on') : -1;
        if (cut > 0) {
            const second = this._engTab === 'second';
            const on = !!(this._vals.has('engines.second.on') ? this._vals.get('engines.second.on') : fields[cut].value);
            const tabs = new St.BoxLayout({style_class: 'stage-settings-choices stage-settings-tabs', x_align: Clutter.ActorAlign.START});
            for (const [key, name, line] of [['main', _('Main engine'), _('Show the main engine')], ['second', on ? _('Second engine · on') : _('Second engine · off'), _('Show the second engine')]]) {
                const b = new St.Button({style_class: 'stage-settings-choice', label: name, can_focus: true, reactive: true, accessible_name: line});
                if ((key === 'second') === second) b.add_style_pseudo_class('checked');
                b.connect('clicked', guard('world/settings-panel', () => {this._engTab = key; this._dropOpen = null; this._paint();}));
                tabs.add_child(b);
            }
            this._add(tabs);
            fields = second ? fields.slice(cut) : fields.slice(0, cut);
        }
        this._card();
        let shown = 0;
        // what is shown follows a draft tab picked here (contract 1.5) before Mantiq's own value
        const seen = this._picks.size ? new Map([...this._vals, ...this._picks]) : this._vals;
        for (const f of fields) {
            if (!fieldShown(f, seen)) continue;
            // a switch after other rows starts its own card (AI engines' Second engine, Voice's Check in)
            if (f.type === 'toggle' && shown) this._card();
            this._schemaField(f);
            shown++;
        }
        this._endCard();
    }

    _schemaField(f) {
        const v = this._vals.has(f.path) ? this._vals.get(f.path) : f.value;
        switch (f.type) {
        case 'toggle':
            this._row(f.label, f.line, this._switch(!!v, f.label, on => this._saveField(f, on)));
            break;
        case 'choice': {
            const pick = x => {if (x !== v) this._saveField(f, x);};
            const tabs = tabsOf(f);
            if (tabs) {
                // tabs across the card; a draft pick stays here until the section's Use saves it
                const now = f.draft && this._picks.has(f.path) ? this._picks.get(f.path) : v;
                this._row(f.label, f.line, null);
                const box = new St.BoxLayout({style_class: 'stage-settings-choices stage-settings-segtabs', x_expand: true});
                box.layout_manager.homogeneous = true;
                for (const [value, name] of tabs) {
                    const b = new St.Button({style_class: 'stage-settings-choice', label: name, can_focus: true, reactive: true,
                        x_expand: true, accessible_name: `${f.label}: ${name}`});
                    if (value === now) b.add_style_pseudo_class('checked');
                    b.connect('clicked', guard('world/settings-panel', () => {
                        if (!f.draft) {pick(value); return;}
                        this._picks.set(f.path, value);
                        this._dropOpen = null;
                        this._paint();
                    }));
                    box.add_child(b);
                }
                this._add(box);
            } else if (f.options.length <= 3 && f.options.reduce((n, o) => n + o[1].length, 0) <= 28) {
                this._row(f.label, f.line, this._choices(f.options, v, pick));
            } else {
                // a long choice (a provider among many, or long names): a list that opens, so the page stays short
                // (18 Dec, the user: "in API you can change provider into a list"; "where is the 2nd engine?")
                this._row(f.label, f.line, null);
                this._add(this._dropdown(f.options.map(o => [o[0], o[1], '']), v, f.label, pick, f.path));
            }
            break;
        }
        case 'number': {
            const box = new St.BoxLayout({style_class: 'stage-settings-choice-row', y_align: Clutter.ActorAlign.CENTER});
            const shown = showNumber(v, f);
            const entry = new St.Entry({style_class: 'stage-settings-entry stage-settings-number', text: shown, can_focus: true,
                y_align: Clutter.ActorAlign.CENTER, accessible_name: f.label});
            const commit = raw => {
                const n = readNumber(raw, f);
                if (n === null) {this._msgs.set(f.path, {text: _('Not saved: a number, please.'), bad: true}); this._paint(); return;}
                if (n !== v) this._saveField(f, n); else if (String(raw) !== shown) this._paint();
            };
            entry.clutter_text.connect('activate', guard('world/settings-panel', () => commit(entry.text)));
            entry.clutter_text.connect('key-focus-out', guard('world/settings-panel', () => {if (!this._painting && entry.text !== shown) commit(entry.text);}));
            const step = f.step ?? 1;
            // Translators: the name of the − button beside a number in Settings; {setting} is the setting's name
            box.add_child(this._small('−', () => commit(Number(v) - step), fmt(_('{setting}: less'), {setting: f.label})));
            box.add_child(entry);
            if (f.unit) box.add_child(label(f.unit, 'stage-settings-sub'));
            // Translators: the name of the + button beside a number in Settings; {setting} is the setting's name
            box.add_child(this._small('+', () => commit(Number(v) + step), fmt(_('{setting}: more'), {setting: f.label})));
            this._row(f.label, f.line, box);
            break;
        }
        case 'text': {
            const entry = new St.Entry({style_class: 'stage-settings-entry', text: String(v ?? ''), can_focus: true,
                y_align: Clutter.ActorAlign.CENTER, accessible_name: f.label});
            const commit = () => {
                const t = entry.text.trim();
                if (t === String(v ?? '')) return;
                if (f.pattern && !f.pattern.test(t)) {
                    this._msgs.set(f.path, {text: f.line ? fmt(_('Not saved: {reason}'), {reason: f.line}) : _('Not saved: not in the right form.'), bad: true});
                    this._paint();
                    return;
                }
                this._saveField(f, t);
            };
            entry.clutter_text.connect('activate', guard('world/settings-panel', commit));
            entry.clutter_text.connect('key-focus-out', guard('world/settings-panel', () => {if (!this._painting) commit();}));
            this._row(f.label, f.line, entry);
            break;
        }
        case 'time': {
            // "HH:MM" (contract 1.4: quiet hours, the brief's time), saved as text is
            const entry = new St.Entry({style_class: 'stage-settings-entry stage-settings-time', text: String(v ?? ''),
                // Translators: the hint in a time field: hours and minutes, typed as digits like 07:30
                hint_text: _('HH:MM'),
                can_focus: true, y_align: Clutter.ActorAlign.CENTER, accessible_name: f.label});
            const commit = () => {
                const t = entry.text.trim();
                if (t === String(v ?? '')) return;
                if (!TIME_RE.test(t)) {this._msgs.set(f.path, {text: _('Not saved: a time as HH:MM, like 07:30.'), bad: true}); this._paint(); return;}
                this._saveField(f, t);
            };
            entry.clutter_text.connect('activate', guard('world/settings-panel', commit));
            entry.clutter_text.connect('key-focus-out', guard('world/settings-panel', () => {if (!this._painting) commit();}));
            this._row(f.label, f.line, entry);
            break;
        }
        case 'form':
            this._form(f);
            break;
        case 'secret': {
            this._row(f.label, f.line, null);
            const {row, entry} = this._field(f.set ? _('Saved. Paste a new one to replace it') : _('Paste it here'), '', () => {}, f.label, true);
            const send = () => {const key = entry.text.trim(); entry.text = ''; if (key) this._sendSecret(f, key);};
            entry.clutter_text.connect('activate', guard('world/settings-panel', send));
            row.add_child(this._held(this._small(_('Save'), send, fmt(_('Save the {name}'), {name: f.label.toLowerCase()})), `${f.path}#secret`));
            break;
        }
        case 'action': {
            const row = new St.BoxLayout({style_class: 'stage-settings-row', x_expand: true});
            const name = f.opens ? `${f.label} ↗` : f.label;
            row.add_child(this._held(this._small(name, () => this._action(f), f.opens ? fmt(_('{name}, opens a page'), {name: f.label}) : f.label), `${f.path}#run`));
            if (f.line) {
                const l = label(f.line, 'stage-settings-sub', {x_expand: true});
                l.clutter_text.line_wrap = true;
                row.add_child(l);
            }
            this._add(row);
            break;
        }
        default: {   // info, with its buttons (contract 1.4)
            const l = label(f.value, 'stage-settings-sub');
            l.clutter_text.line_wrap = true;
            if (!f.actions?.length) {this._row(f.label, f.line, l); break;}
            const ask = f.actions.find(a => this._confirm === `${f.path}#${a.id}`);
            const box = new St.BoxLayout({style_class: 'stage-settings-choice-row', y_align: Clutter.ActorAlign.CENTER});
            if (ask) {
                // asked inside the row, not in a pop-up
                const q = label(ask.confirm, 'stage-settings-sub stage-settings-confirm');
                q.clutter_text.line_wrap = true;
                this._row(f.label, f.value, null);
                const row = new St.BoxLayout({style_class: 'stage-settings-row stage-settings-confirmrow', x_expand: true});
                row.add_child(q);
                row.add_child(new St.Widget({x_expand: true}));
                // Translators: the name of the button that confirms an action in Settings; {action} is the action's name (Remove, Pause…)
                row.add_child(this._small(ask.label, () => {this._confirm = null; this._runRow(f, ask);}, fmt(_('{action}: yes'), {action: ask.label})));
                row.add_child(this._small(_('Cancel'), () => {this._confirm = null; this._paint();}, _('Cancel')));
                this._add(row);
            } else {
                for (const a of f.actions)
                    box.add_child(this._held(this._small(a.label, () => {
                        if (a.confirm) {this._confirm = `${f.path}#${a.id}`; this._paint();} else this._runRow(f, a);
                    }, `${a.label}: ${f.label}`), `${f.path}#${a.id}`));
                this._row(f.label, f.value || f.line, box);
            }
        }
        }
        const m = (f.type === 'info' && !f.actions?.length) ? null : this._msgs.get(f.path);
        if (m && !(this._shownLines?.has(m.text) && !m.bad)) {
            const l = label(m.text, `stage-settings-msg${m.bad ? ' bad' : ''}`, {x_expand: true});
            l.clutter_text.line_wrap = true;
            if (!m.copy) {this._add(l); return;}
            // a code to type elsewhere (the ChatGPT sign-in, 19 Dec, the user: "there should be option to copy that
            // code"): the line can be selected, and Copy puts the code on the clipboard
            l.reactive = true;
            l.clutter_text.reactive = true;
            l.clutter_text.selectable = true;
            const row = new St.BoxLayout({style_class: 'stage-settings-copyrow', x_expand: true});
            row.add_child(l);
            // Translators: a button: it copies a sign-in code to the clipboard
            const b = this._small(_('Copy'), () => {
                St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, m.copy);
                // Translators: the Copy button once the code is on the clipboard
                b.label = _('Copied');
            }, fmt(_('Copy {code}'), {code: m.copy}));
            b.y_align = Clutter.ActorAlign.CENTER;
            row.add_child(b);
            this._add(row);
        }
    }

    // an info row's button: run on Mantiq; its line or error under the row
    _runRow(f, a) {
        const key = `${f.path}#${a.id}`;
        if (!this._hold(key)) return;
        this._msgs.set(f.path, {text: _('Working…')});
        this._paint();
        this._send('/api/settings/run', {id: a.id, args: a.args}).then(r => {
            this._msgs.set(f.path, {text: r?.line ?? r?.error ?? (r?.ok === false ? _('Did not work.') : _('Done.')), bad: r?.ok === false, copy: copyable(r)});
        }).catch(e => {
            this._msgs.set(f.path, {text: e.reason ?? fmt(_('Did not work: {reason}'), {reason: e.message}), bad: true});
        }).finally(() => {this._busy.delete(key); this._repaintMantiq();});
    }

    // one request at a time for each button of Mantiq's (21 Dec: one press of Check now sent 9 licence checks in 3 s):
    // pressed, it is off until Mantiq answers; a press meanwhile sends nothing
    _hold(key) {
        this._busy ??= new Set();
        if (this._busy.has(key)) return false;
        this._busy.add(key);
        return true;
    }

    _held(b, key) {
        if (!this._busy?.has(key)) return b;
        b.reactive = false;
        b.can_focus = false;
        b.add_style_pseudo_class('insensitive');
        return b;
    }

    // a POST to the Stage, as a promise even when there is no Stage
    _send(path, body) {
        return this._opts.stage ? this._opts.stage.post(path, body) : Promise.reject(new Error('no Stage'));
    }

    // a form (contract 1.4): a few inputs and one button; the answers go together to the form's route
    _form(f) {
        this._forms ??= new Map();
        const draft = this._forms.get(f.path) ?? {};
        this._forms.set(f.path, draft);
        this._row(f.label, f.line, null).add_style_class_name('stage-settings-formhead');
        let submit = null;
        const ready = () => !formBody(f, draft).bad;
        const sync = () => {if (submit) {submit.reactive = ready(); submit[submit.reactive ? 'remove_style_pseudo_class' : 'add_style_pseudo_class']('insensitive');}};
        for (const i of f.inputs) {
            const name = `${f.label}: ${i.label}`;
            if (i.kind === 'choice') {
                const cur = draft[i.name] ?? i.value;
                const pick = x => {draft[i.name] = x; this._paint();};
                if (i.options.length <= 3 && i.options.reduce((n, o) => n + o[1].length, 0) <= 40) {
                    this._row(i.label, null, this._choices(i.options, cur, pick));
                } else {
                    this._row(i.label, null, null);
                    this._add(this._dropdown(i.options.map(o => [o[0], o[1], '']), cur, name, pick, `${f.path}#${i.name}`));
                }
                continue;
            }
            const e = new (i.kind === 'password' ? St.PasswordEntry : St.Entry)({style_class: `stage-settings-entry stage-settings-forminput${i.kind === 'time' ? ' stage-settings-time' : ''}`,
                hint_text: i.kind === 'time' ? 'HH:MM' : i.placeholder, text: String(draft[i.name] ?? i.value ?? ''),
                can_focus: true, y_align: Clutter.ActorAlign.CENTER, accessible_name: name});
            e.clutter_text.connect('text-changed', guard('world/settings-panel', () => {draft[i.name] = e.text; sync();}));
            e.clutter_text.connect('activate', guard('world/settings-panel', () => {if (ready()) this._sendForm(f);}));
            this._row(i.optional ? `${i.label}` : i.label, null, e);
        }
        const row = new St.BoxLayout({style_class: 'stage-settings-row', x_expand: true});
        submit = this._small(f.submit.label, () => this._sendForm(f), f.submit.label);
        row.add_child(submit);
        this._add(row);
        sync();
        this._held(submit, `${f.path}#form`);
    }

    _sendForm(f) {
        const draft = this._forms?.get(f.path) ?? {};
        const out = formBody(f, draft);
        if (out.bad) {
            this._msgs.set(f.path, {text: out.why === 'time' ? fmt(_('{field}: a time as HH:MM, like 07:30.'), {field: out.bad.label})
                : out.why === 'pattern' ? fmt(_('{field}: not in the right form.'), {field: out.bad.label}) : fmt(_('{field}: please fill it in.'), {field: out.bad.label}), bad: true});
            this._paint();
            return;
        }
        const key = `${f.path}#form`;
        if (!this._hold(key)) return;
        // passwords never stay here after a submit, whatever the answer
        for (const i of f.inputs) if (i.kind === 'password') delete draft[i.name];
        this._msgs.set(f.path, {text: _('Checking…')});
        this._paint();
        this._send(f.submit.save, out.body).then(r => {
            if (r?.ok === false) throw Object.assign(new Error(r.error ?? r.line ?? 'refused'), {reason: r.error ?? r.line});
            this._forms.set(f.path, {});
            this._msgs.set(f.path, {text: r?.line ?? _('Saved.')});
        }).catch(e => {
            this._msgs.set(f.path, {text: e.reason ?? fmt(_('Not saved: {reason}'), {reason: e.message}), bad: true});
        }).finally(() => {this._busy.delete(key); this._repaintMantiq();});
    }

    _repaintMantiq() {
        if (this.visible && this.section.startsWith('m:')) this._paint();
    }

    // a change: shown at once; a refusal puts the old value back with Mantiq's reason under the field
    _saveField(f, value) {
        const old = this._vals.has(f.path) ? this._vals.get(f.path) : f.value;
        this._vals.set(f.path, value);
        this._msgs.delete(f.path);
        this._paint();
        this._opts.stage?.post('/settings/save', {path: f.path, value}).then(r => {
            if (r?.ok === false) throw Object.assign(new Error(r.error ?? 'refused'), {reason: r.error});
            // the rows under a choice are Mantiq's (Answers through › API: the provider and key rows): its schema read
            // again now, not only when its 'settings' event comes
            this._schemaAt = 0;
            this._loadSchema(true);
        }).catch(e => {
            this._vals.set(f.path, old);
            this._msgs.set(f.path, {text: fmt(_('Not saved: {reason}'), {reason: e.reason ?? e.message}), bad: true});
        }).finally(() => this._repaintMantiq());
    }

    // a secret (the licence key): sent once, never kept or shown here
    _sendSecret(f, key) {
        const licence = f.save === '/licence/activate', busy = `${f.path}#secret`;
        if (!this._hold(busy)) return;
        this._msgs.set(f.path, {text: _('Checking…')});
        this._paint();
        this._send(f.save, licence ? {key} : {path: f.path, value: key}).then(r => {
            if (r?.ok === false) throw Object.assign(new Error(r.line ?? r.error ?? 'refused'), {reason: r.line ?? r.error});
            const m = {text: r?.line ?? _('Saved.')};
            this._msgs.set(f.path, m);
        }).catch(e => {
            this._msgs.set(f.path, {text: e.reason ?? fmt(_('Not saved: {reason}'), {reason: e.message}), bad: true});
        }).finally(() => {
            this._busy.delete(busy);
            if (licence) {this._opts.onLicence?.(); this._schemaAt = 0; this._loadSchema(true);}
            this._repaintMantiq();
        });
    }

    _action(f) {
        if (f.opens) {
            if (f.opens.uri) this._opts.openUri?.(f.opens.uri);
            else this.show(this.sectionFor(f.opens.stage) ?? this.firstMantiq() ?? this.section);
            return;
        }
        const key = `${f.path}#run`;
        if (!this._hold(key)) return;
        this._msgs.set(f.path, {text: _('Working…')});
        this._paint();
        // the draft tabs picked here go with it (contract 1.5: Use saves the engine chosen under them)
        const picks = this._picks.size ? Object.fromEntries(this._picks) : null;
        this._send('/api/settings/run', picks ? {id: f.run, picks} : {id: f.run}).then(r => {
            const m = {text: r?.line ?? (r?.ok === false ? _('Did not work.') : _('Done.')), bad: r?.ok === false, copy: copyable(r)};
            if (picks && r?.ok !== false) for (const k of Object.keys(picks)) this._picks.delete(k);
            // contract 1.2: an answer may carry a page to open (the engine's sign-in page), https only
            const page = r?.ok !== false ? opensTarget(r?.opens)?.uri : null;
            if (page) this._opts.openUri?.(page);
            this._msgs.set(f.path, m);
        }).catch(e => {
            this._msgs.set(f.path, {text: e.reason ?? fmt(_('Did not work: {reason}'), {reason: e.message}), bad: true});
        }).finally(() => {
            this._busy.delete(key);
            if (f.run.startsWith('licence')) {this._opts.onLicence?.(); this._schemaAt = 0; this._loadSchema(true);}
            this._repaintMantiq();
        });
    }

    // a page is cards of rows (Settings v2): what a page adds goes into the card it opened last, or the page itself
    _add(a) {
        const t = this._target ?? this._body;
        // the first thing in a card has no line above it
        if (this._target && !t._items++ && a.has_style_class_name?.('stage-settings-row')) a.add_style_class_name('first');
        t.add_child(a);
        return a;
    }

    _card(title = null, cls = '') {
        const c = new St.BoxLayout({style_class: `stage-settings-card${cls ? ` ${cls}` : ''}`, ...VERTICAL, x_expand: true});
        c._items = 0;
        if (title) c.add_child(label(title.toUpperCase(), 'stage-settings-cardtitle'));
        this._body.add_child(c);
        this._target = c;
        return c;
    }

    _endCard() {this._target = null;}

    // cells two to a row (a grid layout gave wrapped words too little height: the second line was cut)
    _pairs(cls, cells) {
        const box = new St.BoxLayout({style_class: cls, ...VERTICAL, x_expand: true});
        for (let i = 0; i < cells.length; i += 2) {
            const line = new St.BoxLayout({x_expand: true});
            line.layout_manager.homogeneous = true;
            line.add_child(cells[i]);
            line.add_child(cells[i + 1] ?? new St.Widget({x_expand: true}));
            box.add_child(line);
        }
        return box;
    }

    _head(title, line) {this._title.text = title; this._line.text = line;}
    _caption(text) {this._add(label(text, 'stage-settings-caption'));}

    _switch(on, name, onToggle, locked = false) {
        const b = new St.Button({style_class: 'stage-switch', can_focus: !locked, reactive: !locked, accessible_name: name,
            toggle_mode: false, y_align: Clutter.ActorAlign.CENTER});
        b.checked = on;
        if (on) b.add_style_pseudo_class('checked');
        if (locked) b.add_style_class_name('locked');
        const knob = new St.Widget({style_class: 'stage-switch-knob', x_expand: true, y_align: Clutter.ActorAlign.CENTER,
            x_align: on ? Clutter.ActorAlign.END : Clutter.ActorAlign.START});
        b.set_child(knob);
        b.connect('clicked', guard('world/settings-panel', () => onToggle(!on)));
        return b;
    }

    _row(name, line, control, extra = null) {
        const row = new St.BoxLayout({style_class: 'stage-settings-row', x_expand: true});
        const words = new St.BoxLayout({...VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        words.add_child(label(name, 'stage-settings-name'));
        if (line) {
            const l = label(line, 'stage-settings-sub');
            l.clutter_text.line_wrap = true;
            words.add_child(l);
        }
        row.add_child(words);
        if (extra) row.add_child(extra);
        if (control) row.add_child(control);
        this._add(row);
        return row;
    }

    _choices(options, current, onPick) {
        const box = new St.BoxLayout({style_class: 'stage-settings-choices', y_align: Clutter.ActorAlign.CENTER});
        for (const [value, name] of options) {
            const b = new St.Button({style_class: 'stage-settings-choice', label: name, can_focus: true, reactive: true});
            if (value === current) b.add_style_pseudo_class('checked');
            b.connect('clicked', guard('world/settings-panel', () => onPick(value)));
            box.add_child(b);
        }
        return box;
    }

    _places(s) {
        this._head(_('Places'), _('What the world shows. Switch off what you don\'t use; nothing is deleted.'));
        const off = s.get_strv('places-off');
        // without Mantiq its places stay empty: shown, marked, and not to be switched
        const noMantiq = this._mantiqShown === false;
        const put = p => {
            const needs = noMantiq && MANTIQ_PLACES.has(p.id);
            const on = !needs && (p.locked || !off.includes(p.id));
            // Translators: tags on a place in Settings, in capitals: it needs Mantiq / it cannot be switched off
            const mark = needs ? tag(_('WITH MANTIQ')) : p.locked ? tag(_('ALWAYS ON')) : null;
            const row = this._row(_(p.name), _(p.line), this._switch(on, fmt(_('Show {place}'), {place: _(p.name)}), v => s.set_strv('places-off', toggled(off, p.id, !v)), p.locked || needs), mark);
            if (needs) row.opacity = 120;
            const dot = new St.Widget({style_class: `stage-settings-dot${p.id === 'needs' && !needs ? ' amber' : on ? ' on' : ''}`, y_align: Clutter.ActorAlign.CENTER});
            row.insert_child_at_index(dot, 0);
        };
        this._card(_('Always there'));
        for (const p of PLACES) if (p.locked) put(p);
        this._card(_('From Mantiq'));
        for (const p of PLACES) if (!p.locked) put(p);
        this._endCard();
    }
    _look(s) {
        this._head(_('Look'), _('How Stage OS looks. Dark Style in Now switches it too.'));
        // the theme as three small pictures of a panel on its ground
        this._card(_('Theme'));
        const themes = new St.BoxLayout({style_class: 'stage-settings-themes', x_expand: true});
        themes.layout_manager.homogeneous = true;
        // Translators: the theme's choices; Dark Style is GNOME's own switch of that name
        for (const [id, name] of [['follow', _('Follow Dark Style')], ['light', _('Light')], ['dark', _('Dark')]]) {
            const b = new St.Button({style_class: 'stage-settings-theme', can_focus: true, reactive: true, x_expand: true, accessible_name: fmt(_('Theme: {name}'), {name})});
            if (s.get_string('theme') === id) b.add_style_pseudo_class('checked');
            const box = new St.BoxLayout({...VERTICAL, x_expand: true});
            const pv = new St.BoxLayout({style_class: `stage-settings-themepv ${id}`, x_expand: true});
            for (const half of id === 'follow' ? ['dark', 'light'] : [id]) {
                const side = new St.BoxLayout({style_class: `stage-settings-themeside ${half}`, ...VERTICAL, x_expand: true});
                side.add_child(new St.Widget({style_class: `stage-settings-themewin ${half}`}));
                side.add_child(new St.Widget({y_expand: true}));
                side.add_child(new St.Widget({style_class: `stage-settings-themebar ${half}`, x_expand: true}));
                pv.add_child(side);
            }
            box.add_child(pv);
            box.add_child(label(name, 'stage-settings-groundname'));
            b.set_child(box);
            b.connect('clicked', guard('world/settings-panel', () => s.set_string('theme', id)));
            themes.add_child(b);
        }
        this._add(themes);
        // Translators: a card in Settings › Look: the panels' surfaces (solid or transparent)
        this._card(_('Surfaces'));
        this._row(_('Panels'), _('Transparent: the bar, cards, Now and menus let the background show through.'),
            this._choices([['solid', _('Solid')], ['clear', _('Transparent')]], s.get_string('panels'), v => s.set_string('panels', v)));
        // what needs you, Approve and the counts; each reads on the dark and the light look (16 Dec)
        // Translators: a card in Settings › Look: the accent colour
        this._card(_('Accent'));
        const accents = new St.BoxLayout({style_class: 'stage-settings-accents'});
        for (const a of ACCENTS) {
            const b = new St.Button({style_class: 'stage-settings-accent', can_focus: true, reactive: true, accessible_name: fmt(_('Accent: {name}'), {name: _(a.name)})});
            const box = new St.BoxLayout({style_class: 'stage-settings-accent-box', y_align: Clutter.ActorAlign.CENTER});
            box.add_child(new St.Widget({style_class: 'stage-settings-accent-dot', style: `background-color: ${a.main};`, y_align: Clutter.ActorAlign.CENTER}));
            box.add_child(new St.Label({text: _(a.name), y_align: Clutter.ActorAlign.CENTER}));
            b.set_child(box);
            if (accentOf(s.get_string('accent')).id === a.id) b.add_style_pseudo_class('checked');
            b.connect('clicked', guard('world/settings-panel', () => s.set_string('accent', a.id)));
            accents.add_child(b);
        }
        this._add(accents);
        this._row(_('What the accent colours'), _('What needs you, Approve and the counts. Everything else stays grey.'), null);
        this._card(_('Background'));
        const grid = new St.Widget({style_class: 'stage-settings-grounds', layout_manager: new Clutter.GridLayout({column_spacing: 10, row_spacing: 10, column_homogeneous: true})});
        const layout = grid.layout_manager;
        GROUNDS.forEach((g, i) => {
            const b = new St.Button({style_class: 'stage-settings-ground', can_focus: true, reactive: true, accessible_name: fmt(_('Background: {name}'), {name: _(g.name)}), x_expand: true});
            if (s.get_string('ground') === g.id) b.add_style_pseudo_class('checked');
            const box = new St.BoxLayout({...VERTICAL, x_expand: true});
            const swatch = new St.Widget({style_class: 'stage-settings-swatch stage-ground', layout_manager: new Clutter.BinLayout(), x_expand: true});
            swatch.add_child(new Stars(() => null, g.id));
            box.add_child(swatch);
            box.add_child(label(_(g.name), 'stage-settings-groundname'));
            b.set_child(box);
            b.connect('clicked', guard('world/settings-panel', () => s.set_string('ground', g.id)));
            layout.attach(b, i % 6, Math.floor(i / 6), 1, 1);
        });
        this._add(grid);
        this._row(_('Drifts with the world'), _('It moves a little as you pan and zoom.'),
            this._switch(s.get_boolean('ground-drift'), _('Background drifts'), v => s.set_boolean('ground-drift', v)));
        // Translators: a card in Settings › Look: animations
        this._card(_('Motion'));
        this._row(_('Smooth motion'), _('Off: the world jumps instead of flying.'),
            this._switch(s.get_boolean('smooth-motion'), _('Smooth motion'), v => s.set_boolean('smooth-motion', v)));
        this._row(_('App switch'), _('How the camera goes from one app to the next: flies, glides sideways, or the app comes at once.'),
            // Translators: how the camera moves to the next app: it flies, it slides sideways, or it is there at once
            this._choices([['fly', _('Fly')], ['slide', _('Slide')], ['instant', _('Instant')]], s.get_string('app-switch'), v => s.set_string('app-switch', v)));
        this._endCard();
    }
    _bar(s) {
        this._head(_('Bar and apps'), _('The bar at the bottom and the app strip.'));
        this._card(_('The bar'));
        this._row(_('Layout'), _('Centred floats in the middle; edge to edge runs along the whole bottom, the ask field in its middle.'),
            this._choices([['centred', _('Centred')], ['wide', _('Edge to edge')]], s.get_string('bar-layout'), v => s.set_string('bar-layout', v)));
        this._row(_('System monitor'), _('CPU, memory, disk and network: on the bar beside the battery (a click shows the rest), or as a live card in This laptop.'),
            // Translators: where the system monitor shows: nowhere, on the bar, or as a card
            this._choices([['off', _('Off')], ['bar', _('On the bar')], ['card', _('A card')]], s.get_string('system-monitor'), v => s.set_string('system-monitor', v)));
        this._card(_('Apps'));
        // Translators: a row in Settings › Bar and apps: which apps the app strip shows
        this._row(_('Shows'), _('Pinned apps stay even when closed; a mark shows which are open.'),
            this._choices([['pinned', _('Pinned and running')], ['running', _('Running only')]], s.get_string('strip-shows'), v => s.set_string('strip-shows', v)));
        // Translators: a row in Settings › Bar and apps: where the app strip is
        this._row(_('Where'), _('A strip at the left or right edge of the screen, or in the bar after the mark, with Ask in its middle.'),
            this._choices([['left', _('Left edge')], ['right', _('Right edge')], ['bar', _('In the bar')]], s.get_string('app-dock-side'), v => s.set_string('app-dock-side', v)));
        this._row(_('Icon size'), _('In the strip and in Applications (in the bar, at most medium).'),
            this._choices([['small', _('Small')], ['medium', _('Medium')], ['large', _('Large')]], s.get_string('app-icon-size'), v => s.set_string('app-icon-size', v)));
        this._card(_('Super key'));
        this._row(_('Home while apps are open'), _('Where Super goes, and where the world comes back after anything closes. A second Super goes to the other.'),
            this._choices([['running-apps', _('Running apps')], ['home', _('Stage home')]], s.get_string('super-opens'), v => s.set_string('super-opens', v)));
        this._endCard();
    }
    // ---------- Mantiq and AI (12 Dec, the user: "add a 2nd engine like a local model; select model and engine", then
    // "search, pull and activate a model"). The engines are Mantiq's: everything here is read from and sent to the Stage
    // (GET /api/engines, POST /settings/engines, /engines/pull, /engines/remove; search through the Stage, whose only
    // outward request is the user's words to ollama.com). Ollama runs on this laptop; nothing else leaves it. ----------
    _loadEngines(force = false) {
        // at most one read in 3 s, also after a failure: the page asks while it draws, and a refused connection answers
        // at once, so without this a Stage that is not there was asked again and the page redrawn without end (18 Dec:
        // a laptop without Mantiq froze with Settings › Mantiq and AI open)
        if (this._engLoading || (!force && this._engAt && Date.now() - this._engAt < 3000)) return;
        this._engLoading = true;
        this._opts.stage?.read('/api/engines').then(v => {this._eng = v; this._engError = null;})
            .catch(e => {this._engError = e.message;})
            .finally(() => {
                this._engLoading = false; this._engAt = Date.now();
                if (this.visible && this.section === 'mantiq') this._paint();
            });
    }

    _engineSend(path, body, after = null) {
        this._engBusy = true;
        this._opts.stage?.post(path, body).then(v => {if (v?.main) this._eng = v; after?.(v);})
            .catch(e => {this._engError = e.message;})
            .finally(() => {this._engBusy = false; this._loadEngines(true);});
    }

    _search(q) {
        this._query = q;
        if (!q.trim()) {this._found = null; this._paint(); return;}
        this._found = {busy: true, results: []};
        this._paint();
        this._opts.stage?.read(`/api/engines/search?q=${encodeURIComponent(q.trim())}`)
            .then(v => {this._found = {results: v?.results ?? []};})
            .catch(e => {this._found = {error: e.message, results: []};})
            .finally(() => {if (this.visible && this.section === 'mantiq') this._paint();});
    }

    _small(text, onClick, name = text, cls = '') {
        const b = new St.Button({style_class: `stage-settings-choice ${cls}`, label: text, can_focus: true, reactive: true,
            accessible_name: name, y_align: Clutter.ActorAlign.CENTER});
        b.connect('clicked', guard('world/settings-panel', onClick));
        return b;
    }

    _mantiq() {
        const sec = this._schema?.sections.find(x => x.id === 'engines');
        this._head(sec?.title ?? _('Mantiq and AI'), sec?.line ?? _('Which engine answers you, and the one that answers when it can\'t.'));
        this._loadEngines();
        const v = this._eng;
        if (!v) {
            this._caption(!this._engError ? _('Reading the Stage…') : /HTTP 404/.test(this._engError)
                ? _('Mantiq\'s Stage has not loaded its engines yet: it shows them after its next restart.')
                : fmt(_('The Stage is not reached: {reason}'), {reason: this._engError}));
            return;
        }
        const main = v.main ?? {}, second = v.second ?? {};
        const on = second.on ?? second.engine === 'ollama';
        // the two tabs, each with what it is now; both choose from the same options
        const tabs = new St.BoxLayout({style_class: 'stage-engine-tabs', x_expand: true});
        for (const [id, name, now] of [['main', _('Main engine'), main.name], ['second', _('Second engine'), on ? second.name : _('Off')]]) {
            const b = new St.Button({style_class: 'stage-engine-tab', can_focus: true, reactive: true, accessible_name: `${name}: ${now}`});
            const row = new St.BoxLayout({});
            row.add_child(label(name, 'stage-engine-tabname'));
            row.add_child(tag(now ?? ''));
            b.set_child(row);
            if ((this._engTab ?? 'main') === id) b.add_style_pseudo_class('checked');
            b.connect('clicked', guard('world/settings-panel', () => {this._engTab = id; this._paint();}));
            tabs.add_child(b);
        }
        this._add(tabs);
        const status = this._engineStatus(main, on);
        if (status) {
            const l = label(status, 'stage-engine-status');
            l.clutter_text.line_wrap = true;
            this._add(l);
        }
        const slot = this._engTab ?? 'main';
        if (slot === 'second') {
            const why = label(_('Answers at once when the main engine can\'t: its usage limit, a sign-in that ran out, or the local model not running. It answers without tools, mail or files, and says so.'),
                'stage-settings-sub stage-engine-note');
            why.clutter_text.line_wrap = true;
            this._add(why);
        }
        this._engineChoice(slot, slot === 'main' ? main : second, v, main);
        // where it all ends up
        const using = main.choice?.selected;
        const withModel = using?.model && !using.local, words = {engine: main.name, model: using?.model, second: second.name};
        const foot = label(fmt(withModel
            ? on ? _('→ Using {engine} ({model}), falling back to {second}.') : _('→ Using {engine} ({model}), with no fallback (the second engine is off).')
            : on ? _('→ Using {engine}, falling back to {second}.') : _('→ Using {engine}, with no fallback (the second engine is off).'), words),
        'stage-engine-foot');
        foot.clutter_text.line_wrap = true;
        this._add(foot);
    }

    _engineStatus(main, on) {
        if (main.restart) return fmt(_('Mantiq is restarting to switch to {engine}…'), {engine: main.name});
        const sel = main.choice?.selected;
        if (sel && !sel.ready) return fmt(_('Not switched yet: {reason}.'), {reason: sel.problem});
        if (main.state === 'limited') {
            return fmt(on ? _('{engine} is at its usage limit until {until}. The second engine is answering for now.')
                : _('{engine} is at its usage limit until {until}. Messages wait until then.'), {engine: main.name, until: main.until});
        }
        if (main.state === 'signed-out') {
            return fmt(on ? _('{engine}: its sign-in ran out. The second engine is answering for now.')
                : _('{engine}: its sign-in ran out. Messages wait for a sign-in.'), {engine: main.name});
        }
        return fmt(_('{engine} is answering.'), {engine: main.name});
    }

    // either engine: the plan (Claude Code or
    // Codex), a provider's API key, a custom endpoint, or a local model on this laptop; the second one may be off
    _engineChoice(slot, eng, v, main) {
        const c = eng.choice;
        if (!c) {
            this._caption(slot === 'main' ? _('This Stage can\'t switch its main engine yet: it can after its next restart.')
                : _('This Stage can\'t choose the second engine this way yet: it can after its next restart.'));
            return;
        }
        const second = slot === 'second', live = !second || c.on;
        this._drafts ??= {};
        const d = this._drafts[slot] ??= {mode: second && !c.on ? 'off' : c.mode, provider: c.provider, model: c.model, custom: {...c.custom}};
        // Translators: how an AI engine answers: through a subscription plan, a provider's API key, a custom endpoint, or a model on this computer
        const modes = [['subscription', _('Subscription')], ['apikey', _('API key')], ['custom', _('Custom endpoint')], ['local', _('Local model')]];
        const modeRow = this._choices(second ? [['off', _('Off')], ...modes] : modes, d.mode, m => {
            d.mode = m;
            if (m === 'off') this._engineSend('/settings/engines/main', {slot, on: false}, () => {this._drafts[slot] = null;});
            else this._paint();
        });
        modeRow.add_style_class_name('stage-engine-modes');
        this._add(modeRow);
        if (d.mode === 'off') {
            this._row(_('The second engine is off'), _('A message waits for the main engine when it can\'t answer.'), null);
            return;
        }
        const send = (body) => this._engineSend('/settings/engines/main', second ? {...body, slot, on: true} : body, () => {this._drafts[slot] = null;});
        const a1 = main.choice?.selected, a2 = c.selected;
        if (second && c.on && a1 && a2 && a1.runner === a2.runner && a1.label === a2.label && a1.model === a2.model)
            this._caption(_('This is the main engine too: it can\'t stand in for itself. Choose another one.'));
        if (d.mode === 'subscription') {
            const subs = main.subs ?? {};
            for (const sub of c.subscriptions) {
                const st = subs[sub.id] ?? {};
                const inUse = live && c.mode === 'subscription' && c.subscription === sub.id;
                const line = st.loggedIn === true ? (sub.id === 'claude-code' || (st.method ?? null) === null ? _('Signed in with your plan') : fmt(_('Signed in with {method}'), {method: st.method}))
                    : st.loggedIn === false ? _('Not signed in') : _('Sign-in not known');
                const box = new St.BoxLayout({style_class: 'stage-settings-choice-row', y_align: Clutter.ActorAlign.CENTER});
                // Translators: a tag, in capitals: this engine or model is the one in use
                if (inUse) box.add_child(tag(_('IN USE')));
                // Translators: a button: use this engine or model
                else if (st.loggedIn !== false) box.add_child(this._small(_('Use'), () => send({mode: 'subscription', subscription: sub.id, model: ''}), fmt(_('Use {name}'), {name: sub.name})));
                if (st.loggedIn === false) {
                    box.add_child(this._small(_('Sign in'), () => (sub.id === 'codex' ? this._engineSend('/engines/codex/signin', {})
                        : this.show(this.sectionFor('connections') ?? this.section)), fmt(_('Sign in to {name}'), {name: sub.name})));
                }
                this._row(sub.name, line, box).add_style_class_name('stage-engine-card');
            }
            const flow = main.codexFlow;
            if (flow?.state === 'waiting' && flow.url) {
                const box = new St.BoxLayout({style_class: 'stage-settings-choice-row', y_align: Clutter.ActorAlign.CENTER});
                // Translators: a button: it opens the Codex sign-in page
                box.add_child(this._small(_('Open'), () => this._opts.openUri?.(flow.url), _('Open the Codex sign-in page')));
                box.add_child(this._small(_('Cancel'), () => this._engineSend('/engines/codex/signin/cancel', {})));
                // Translators: {code} is a code to type on the sign-in page at {url}
                this._row(fmt(_('Codex sign-in: enter {code}'), {code: flow.code ?? '…'}), fmt(_('at {url}'), {url: flow.url}), box);
                this._followEngines();
            } else if (flow?.state === 'failed' && flow.problem !== 'Cancelled') this._caption(fmt(_('Codex sign-in did not work: {reason}'), {reason: flow.problem}));
            const sub = c.subscriptions.find(x => x.id === c.subscription);
            if (live && c.mode === 'subscription' && sub && sub.models.length > 1) {
                // Translators: a heading, in capitals: the AI model to use
                this._caption(_('MODEL'));
                this._add(this._flow(sub.models.map(m => [m.id, m.label]), c.model, m => send({model: m}), 2));
            }
        } else if (d.mode === 'apikey') {
            const p = c.providers.find(x => x.id === d.provider) ?? c.providers[0];
            // Translators: a heading, in capitals: the API providers to choose from and how many there are
            this._caption(fmt(ngettext('PROVIDER · {n} AVAILABLE', 'PROVIDER · {n} AVAILABLE', c.providers.length), {n: c.providers.length}));
            // Translators: a note beside an API provider: its API key is saved on this computer
            this._add(this._dropdown(c.providers.map(x => [x.id, x.name, x.hasKey ? _('key saved') : '']), p.id, _('Provider'),
                id => {d.provider = id; d.model = id === c.provider ? c.model : ''; this._models = null; this._paint();}));
            this._keyRow(p.id, fmt(_('{provider} API key'), {provider: p.name}), p.hasKey);
            this._caption(_('MODEL'));
            this._modelPicker(d, p);
            const ready = p.hasKey && d.model;
            const inUse = live && c.mode === 'apikey' && c.provider === p.id && c.model === d.model;
            this._row(inUse ? fmt(_('Mantiq answers through {provider}'), {provider: p.name})
                : d.model ? fmt(_('Use {name} · {model}'), {name: p.name, model: d.model}) : fmt(_('Use {name}'), {name: p.name}),
            !p.hasKey ? _('Save the key first.') : !d.model ? _('Choose a model first.') : inUse ? null : _('Mantiq switches now; the conversation starts fresh.'),
            inUse ? tag(_('IN USE')) : ready ? this._small(_('Use'), () => send({mode: 'apikey', provider: p.id, model: d.model}), fmt(_('Use {name}'), {name: p.name})) : null);
        } else if (d.mode === 'local') {
            this._localModels(v, c, live, send, main);
        } else {
            const cu = d.custom;
            // Translators: a heading, in capitals: a custom AI endpoint's address
            this._caption(_('ENDPOINT'));
            // Translators: the hint in the endpoint address field; keep the two addresses as they are
            this._field(_('https://…/v1  (or http://127.0.0.1:… on this laptop)'), cu.url, t => {cu.url = t;}, _('Endpoint address'));
            // Translators: a row: which API the custom endpoint speaks (Anthropic's or OpenAI Responses)
            this._row(_('It speaks'), _('Claude Code runs an Anthropic-style endpoint; Codex runs an OpenAI Responses one.'),
                this._choices([['anthropic', 'Anthropic'], ['responses', 'OpenAI Responses']], cu.wire, w => {cu.wire = w; this._paint();}));
            this._field(_('Model name, e.g. qwen3-coder'), cu.model, t => {cu.model = t;}, _('Model name'));
            this._keyRow('custom', _('Endpoint key (if it needs one)'), cu.hasKey);
            const inUse = live && c.mode === 'custom' && c.custom.url === cu.url && c.custom.model === cu.model && c.custom.wire === cu.wire;
            this._row(inUse ? _('Mantiq answers through this endpoint') : _('Use this endpoint'), inUse ? null : _('Mantiq switches now; the conversation starts fresh.'),
                inUse ? tag(_('IN USE')) : this._small(_('Use'), () => send({mode: 'custom', custom: {url: cu.url, wire: cu.wire, model: cu.model}}), _('Use this endpoint')));
        }
        if (this._engError) this._caption(fmt(_('Did not work: {reason}'), {reason: this._engError}));
    }

    // a wrapping row of choices (the providers)
    _flow(options, current, onPick, cols = 3) {
        const box = new St.BoxLayout({style_class: 'stage-engine-flow', ...VERTICAL, x_expand: true});
        for (let i = 0; i < options.length; i += cols) {
            const line = new St.BoxLayout({style_class: 'stage-engine-flowrow', x_expand: true});
            line.layout_manager.homogeneous = true;
            for (const [value, name] of options.slice(i, i + cols)) {
                const b = new St.Button({style_class: 'stage-settings-choice stage-engine-pick', label: name, can_focus: true, reactive: true,
                    x_expand: true, accessible_name: name});
                if (value === current) b.add_style_pseudo_class('checked');
                b.connect('clicked', guard('world/settings-panel', () => onPick(value)));
                line.add_child(b);
            }
            for (let k = options.slice(i, i + cols).length; k < cols; k++) line.add_child(new St.Widget({x_expand: true}));
            box.add_child(line);
        }
        return box;
    }

    // a list to choose one from (18 Dec, the user: "in API you can change provider into a list"): the chosen one, and
    // when pressed, all of them under it, each with its note (a key saved); picking one closes the list
    _dropdown(options, current, name, onPick, key = name) {
        const box = new St.BoxLayout({style_class: 'stage-dropdown', ...VERTICAL, x_expand: true});
        const open = this._dropOpen === key;
        const now = options.find(o => o[0] === current) ?? options[0];
        const head = new St.Button({style_class: 'stage-dropdown-head', can_focus: true, reactive: true, x_expand: true,
            accessible_name: `${name}: ${now?.[1] ?? ''}`});
        const hl = new St.BoxLayout({x_expand: true});
        hl.add_child(label(now?.[1] ?? '', 'stage-dropdown-name'));
        hl.add_child(new St.Widget({x_expand: true}));
        if (now?.[2]) {const n = label(now[2], 'stage-dropdown-note'); n.clutter_text.ellipsize = 0; hl.add_child(n);}
        hl.add_child(new St.Icon({icon_name: open ? 'pan-up-symbolic' : 'pan-down-symbolic', icon_size: 14, style_class: 'stage-dropdown-arrow'}));
        head.set_child(hl);
        if (open) head.add_style_pseudo_class('checked');
        head.connect('clicked', guard('world/settings-panel', () => {this._dropOpen = open ? null : key; this._paint();}));
        box.add_child(head);
        if (open) {
            const list = new St.BoxLayout({style_class: 'stage-dropdown-list', ...VERTICAL, x_expand: true});
            for (const [value, text, note] of options) {
                const b = new St.Button({style_class: 'stage-dropdown-item', can_focus: true, reactive: true, x_expand: true, accessible_name: text});
                const l = new St.BoxLayout({x_expand: true});
                l.add_child(label(text, 'stage-dropdown-name'));
                l.add_child(new St.Widget({x_expand: true}));
                if (note) {const n = label(note, 'stage-dropdown-note'); n.clutter_text.ellipsize = 0; l.add_child(n);}
                if (value === current) {b.add_style_pseudo_class('checked'); l.add_child(new St.Icon({icon_name: 'object-select-symbolic', icon_size: 14, style_class: 'stage-dropdown-arrow'}));}
                b.set_child(l);
                b.connect('clicked', guard('world/settings-panel', () => {this._dropOpen = null; onPick(value);}));
                list.add_child(b);
            }
            box.add_child(list);
        }
        return box;
    }

    // a one-line entry whose text lives in the draft (a repaint keeps it)
    _field(hint, text, onText, name, password = false) {
        const row = new St.BoxLayout({style_class: 'stage-settings-row', x_expand: true});
        const e = new (password ? St.PasswordEntry : St.Entry)({style_class: 'stage-settings-entry', hint_text: hint, text: text ?? '',
            can_focus: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER, accessible_name: name});
        e.clutter_text.connect('text-changed', guard('world/settings-panel', () => onText(e.text)));
        row.add_child(e);
        this._add(row);
        return {row, entry: e};
    }

    // an API key: pasted and saved on this laptop by the Stage; it never comes back here, only whether one is saved
    _keyRow(id, name, has) {
        this._caption(name.toUpperCase());
        const {row, entry} = this._field(has ? _('Saved. Paste a new key to replace it') : _('Paste the key'), '', () => {}, name, true);
        const save = () => {
            const key = entry.text.trim();
            if (key) this._engineSend('/engines/key', {id, key}, () => {this._models = null;});
        };
        entry.clutter_text.connect('activate', guard('world/settings-panel', save));
        row.add_child(this._small(_('Save'), save, fmt(_('Save the {name}'), {name})));
        if (has) row.add_child(this._small(_('Remove'), () => this._engineSend('/engines/key', {id, key: ''}), fmt(_('Remove the {name}'), {name})));
        const note = label(_('Stored on this laptop only. Billed per token by the provider.'), 'stage-settings-sub stage-engine-note');
        this._add(note);
    }

    // the model: typed, or picked from the provider's own list (asked once its key is saved)
    _modelPicker(d, p) {
        const {entry} = this._field(_('Model name'), d.model, t => {d.model = t.trim();}, _('Model name'));
        if (!p.hasKey || !p.listsModels) return;
        if (!this._models || this._models.provider !== p.id) {
            this._models = {provider: p.id, busy: true, list: []};
            this._opts.stage?.read(`/api/engines/models?provider=${encodeURIComponent(p.id)}`)
                .then(r => {this._models = {provider: p.id, list: r?.models ?? []};})
                .catch(e => {this._models = {provider: p.id, list: [], error: e.message};})
                .finally(() => {if (this.visible && this.section === 'mantiq' && !entry.has_key_focus?.()) this._paint();});
        }
        const m = this._models;
        if (m.busy) {this._caption(fmt(_('Asking {provider} for its models…'), {provider: p.name})); return;}
        if (m.error) {this._caption(m.error); return;}
        const want = (d.model ?? '').toLowerCase();
        const shown = m.list.filter(x => !want || x.toLowerCase().includes(want) || x === d.model).slice(0, 12);
        if (shown.length && !(shown.length === 1 && shown[0] === d.model)) this._add(this._flow(shown.map(x => [x, x]), d.model, x => {d.model = x; this._paint();}));
    }

    // while a sign-in waits, the page follows it
    _followEngines() {
        if (this._engTimer) return;
        this._engTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, guard('world/settings-panel', () => {
            this._engTimer = 0;
            if (this.visible && this.section === 'mantiq' && !(global.stage.key_focus instanceof Clutter.Text)) this._loadEngines(true);
            return GLib.SOURCE_REMOVE;
        }));
    }

    // a local model through Ollama on this laptop: the models here (use one, remove another), downloads, find one
    _localModels(v, c, live, send, main) {
        // Translators: a model's size in gigabytes, e.g. "4.7 GB"
        const gb = n => fmt(_('{size} GB'), {size: (n / 1e9).toFixed(1)});
        const note = label(_('Runs on this laptop through Ollama: nothing leaves it. A small model is slower and less sure than a plan or a provider.'),
            'stage-settings-sub stage-engine-note');
        note.clutter_text.line_wrap = true;
        this._add(note);
        const rt = v.runtime ?? {};
        // a model either engine uses is not removed here
        const used = new Set([main.choice?.mode === 'local' && main.choice.local?.model,
            v.second?.choice?.on && v.second.choice.mode === 'local' && v.second.choice.local?.model].filter(Boolean));
        this._caption(_('MODELS ON THIS LAPTOP'));
        if (!rt.running) {
            // Translators: keep the command (systemctl --user start ollama) as it is
            this._row(_('Ollama is not running'), _('It runs as your user: systemctl --user start ollama'), null);
        } else if (!rt.models?.length) {
            this._row(_('No model yet'), _('Find one below and download it.'), null);
        } else for (const m of rt.models) {
            const box = new St.BoxLayout({style_class: 'stage-settings-choice-row', y_align: Clutter.ActorAlign.CENTER});
            if (live && c.mode === 'local' && c.local?.model === m.name) box.add_child(tag(_('IN USE')));
            else {
                box.add_child(this._small(_('Use'), () => send({mode: 'local', local: {model: m.name}}), fmt(_('Use {name}'), {name: m.name})));
                if (!used.has(m.name)) box.add_child(this._small('×', () => this._engineSend('/engines/remove', {model: m.name}), fmt(_('Remove {name}'), {name: m.name}), 'remove'));
            }
            this._row(m.name, gb(m.size), box);
        }
        // downloads in progress
        const pulls = Object.entries(v.pulls ?? {}).filter(([, p]) => !p.done || p.error);
        for (const [name, p] of pulls) {
            const pct = p.total ? Math.round(100 * p.completed / p.total) : 0;
            this._row(fmt(_('Downloading {name}'), {name}), p.error ? fmt(_('Failed: {reason}'), {reason: p.error})
                // Translators: a model's download; {status} is Ollama's own word for the step
                : p.total ? fmt(_('{status} · {pct}% of {size}'), {status: p.status, pct, size: gb(p.total)}) : `${p.status}`,
            p.error ? this._small(_('Try again'), () => this._engineSend('/engines/pull', {model: name})) : null);
        }
        // while something downloads, the page follows it
        if (pulls.some(([, p]) => !p.done) && !this._engTimer)
            this._engTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, guard('world/settings-panel', () => {
                this._engTimer = 0;
                if (this.visible && this.section === 'mantiq' && !this._entry?.has_key_focus?.()) this._loadEngines(true);
                return GLib.SOURCE_REMOVE;
            }));
        // find a model on ollama.com and download a size this laptop can run
        this._caption(_('FIND A MODEL'));
        const searchRow = new St.BoxLayout({style_class: 'stage-settings-row', x_expand: true});
        const entry = this._entry = new St.Entry({style_class: 'stage-settings-entry', hint_text: _('Search models, e.g. qwen, llama, gemma'),
            text: this._query ?? '', can_focus: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        entry.clutter_text.connect('activate', guard('world/settings-panel', () => this._search(entry.text)));
        searchRow.add_child(entry);
        // Translators: a button: search ollama.com for models
        searchRow.add_child(this._small(_('Search'), () => this._search(entry.text)));
        this._add(searchRow);
        const f = this._found;
        if (f?.busy) this._caption(_('Searching ollama.com…'));
        else if (f?.error) this._caption(fmt(_('Search did not work: {reason}'), {reason: f.error}));
        else if (f && !f.results.length) this._caption(_('Nothing found.'));
        else for (const r of f?.results ?? []) {
            const box = new St.BoxLayout({style_class: 'stage-settings-choice-row', y_align: Clutter.ActorAlign.CENTER});
            const have = new Set((rt.models ?? []).map(m => m.name));
            // Translators: tags on a model found on ollama.com: no size of it fits this laptop / it comes in one size only
            if (!r.laptop.length) box.add_child(tag(r.sizes.length ? _('too big for this laptop') : _('one size')));
            for (const size of r.laptop.slice(0, 4)) {
                const name = `${r.name}:${size}`;
                box.add_child(have.has(name) ? tag(`${size} ✓`) : this._small(`↓ ${size}`, () => this._engineSend('/engines/pull', {model: name}), fmt(_('Download {name}'), {name})));
            }
            if (!r.sizes.length) {
                const name = `${r.name}:latest`;
                box.add_child(have.has(name) ? tag('✓') : this._small(_('Download'), () => this._engineSend('/engines/pull', {model: name}), fmt(_('Download {name}'), {name})));
            }
            this._row(r.name, r.description, box);
        }
    }

    _syncMantiqVersion() {
        const v = this._opts.mantiqVersion?.() ?? null;
        this._mVersion.text = v ? `Mantiq · ${v}` : '';
        this._mVersion.visible = !!v;
    }

    _syncUpdateLine() {
        const a = this._opts.stageUpdate?.()?.available?.version ?? null;
        if (a !== this._updShown) this.stageUpdateChanged();
    }

    // a newer Stage OS appeared or went: the side list's line, and Privacy when it is shown
    stageUpdateChanged() {
        const u = this._opts.stageUpdate?.();
        const a = u?.available ?? null;
        this._updShown = a?.version ?? null;
        this._updBox.destroy_all_children();
        this._updBox.visible = !!a;
        // no newer one: what the last check said, quietly, under the version
        const line = !a && this._opts.settings.get_boolean('check-stage-updates') ? (u?.upToDate ? _('Up to date.') : u?.line ?? null) : null;
        this._updLine.text = line ?? '';
        this._updLine.visible = !!line;
        if (a) {
            const l = label(fmt(_('Stage OS {version} is available'), {version: a.version}), 'stage-settings-update-name');
            l.clutter_text.line_wrap = true;
            this._updBox.add_child(l);
            const b = this._small(_('Download'), () => this._opts.onStageDownload?.(), fmt(_('Download Stage OS {version}'), {version: a.version}));
            b.x_align = Clutter.ActorAlign.START;
            this._updBox.add_child(b);
            const n = label(_('Open the downloaded file to install it, then log out and back in.'), 'stage-settings-navnote');
            n.clutter_text.line_wrap = true;
            this._updBox.add_child(n);
        }
        if (this.visible && this.section === 'privacy' && !this._typing()) this._paint();
    }

    _privacy(s) {
        this._head(_('Privacy'), _('What Stage OS sends from this computer. Nothing, unless you turn it on here.'));
        const u = this._opts.stageUpdate?.();
        this._card(_('Updates'));
        this._row(_('Check for Stage OS updates'),
            _('Once a day, ask account.invoxity.com for the newest Stage OS version number. Nothing about you is sent. Stage OS never installs anything by itself.'),
            this._switch(s.get_boolean('check-stage-updates'), _('Check for Stage OS updates'), v => s.set_boolean('check-stage-updates', v)));
        if (u && s.get_boolean('check-stage-updates')) {
            const a = u.available;
            const row = this._row(a ? fmt(_('Stage OS {version} is available'), {version: a.version}) : _('Stage OS updates'),
                a ? _('Download it, open the downloaded file to install it, then log out and back in.')
                    : (u.line ?? (u.running ? fmt(_('This is Stage OS {version}.'), {version: u.running}) : _('This is Stage OS.'))),
                a ? this._small(_('Download'), () => this._opts.onStageDownload?.(), fmt(_('Download Stage OS {version}'), {version: a.version})) : null);
            row.add_style_class_name('sub');
            // Translators: a button in Settings › Privacy: ask now whether a newer Stage OS is out
            row.add_child(this._small(_('Check now'), () => {u.check().finally(() => this.stageUpdateChanged()); }, _('Check for a newer Stage OS now')));
        }
        // Beta testing (21 Dec): new Stage OS versions before everyone else; off by default. Turned off, the next
        // update is the newest release: nothing goes back to an older version
        const beta = s.get_string('update-channel') === 'staging';
        this._row(_('Beta testing'),
            _('Get new Stage OS versions before everyone else. They may have bugs. Turn it off to go back to the releases with the next update.'),
            this._switch(beta, _('Beta testing'), v => s.set_string('update-channel', v ? 'staging' : ''), !s.get_boolean('check-stage-updates')));
        this._card(_('Errors'));
        this._row(_('Send error reports'),
            _('When Stage OS fails, send the kind of error and where in Stage OS\'s own code it happened, and once per version which version runs here. No files, messages or names.'),
            this._switch(s.get_boolean('send-error-reports'), _('Send error reports'), v => s.set_boolean('send-error-reports', v)));
        this._endCard();
    }
    _touchpad(s) {
        this._head(_('Touchpad'), _('Three fingers. Off, GNOME\'s own swipes come back.'));
        const on = s.get_boolean('swipes');
        this._card();
        this._row(_('Three-finger swipes'), _('Stage OS reads them, on the desktop and in the world.'),
            this._switch(on, _('Three-finger swipes'), v => s.set_boolean('swipes', v)));
        // each swipe: its arrow, its name and a list of what it does, two by two
        this._card(_('Each swipe'));
        const cells = DIRECTIONS.map((d, i) => {
            const cell = new St.BoxLayout({style_class: `stage-settings-swipe${i % 2 ? '' : ' left'}`, x_expand: true});
            const arrow = new St.Bin({style_class: 'stage-settings-swipe-arrow', y_align: Clutter.ActorAlign.START,
                child: new St.Icon({icon_name: SWIPE_ARROWS[d.key] ?? 'go-next-symbolic', icon_size: 14})});
            cell.add_child(arrow);
            const words = new St.BoxLayout({...VERTICAL, x_expand: true});
            words.add_child(label(_(d.name), 'stage-settings-name'));
            const list = this._dropdown(ACTIONS.map(([v, n]) => [v, _(n), '']), s.get_string(d.key), _(d.name), v => s.set_string(d.key, v), d.key);
            if (!on) {list.reactive = false; list.opacity = 110; for (const b of list.get_children()) b.reactive = false;}
            words.add_child(list);
            cell.add_child(words);
            return cell;
        });
        this._add(this._pairs('stage-settings-swipes', cells));
        this._endCard();
    }
    _displays() {
        this._head(_('Displays'), _('The Stage lives on the main display. Others hold their own apps.'));
        const lm = Main.layoutManager;
        // the displays drawn to scale, the main one marked
        this._card(_('Your displays'));
        const draw = new St.BoxLayout({style_class: 'stage-settings-displays', x_expand: true});
        const widest = Math.max(...lm.monitors.map(m => m.width), 1);
        for (const m of lm.monitors) {
            const main = m.index === lm.primaryIndex;
            const k = 240 / widest;
            const col = new St.BoxLayout({...VERTICAL, y_align: Clutter.ActorAlign.END, style_class: 'stage-settings-dispcol'});
            const box = new St.BoxLayout({style_class: `stage-settings-disp${main ? ' main' : ''}`, ...VERTICAL,
                width: Math.max(90, Math.round(m.width * k)), height: Math.max(56, Math.round(m.height * k))});
            box.add_child(new St.Widget({y_expand: true}));
            // Translators: a display's number on the drawing of the displays; main: the main display
            box.add_child(label(main ? fmt(_('{n} · main'), {n: m.index + 1}) : `${m.index + 1}`, 'stage-settings-dispname', {x_align: Clutter.ActorAlign.CENTER}));
            box.add_child(label(`${m.width} × ${m.height}`, 'stage-settings-sub', {x_align: Clutter.ActorAlign.CENTER}));
            box.add_child(new St.Widget({y_expand: true}));
            col.add_child(box);
            // Translators: tags under a display, in capitals: it holds the Stage and apps / only apps
            const t = tag(main ? _('STAGE + APPS') : _('APPS'));
            t.x_align = Clutter.ActorAlign.START;
            col.add_child(t);
            draw.add_child(col);
        }
        this._add(draw);
        for (const m of lm.monitors) {
            const main = m.index === lm.primaryIndex;
            this._row(main ? fmt(_('Display {n} · main'), {n: m.index + 1}) : fmt(_('Display {n}'), {n: m.index + 1}), `${m.width} × ${m.height}`, null, tag(main ? _('STAGE + APPS') : _('APPS')));
        }
        this._row(_('Main display'), _('Choose it in GNOME Settings › Displays.'), null);
        if (lm.monitors.length > 1) {
            this._card(_('Other displays'));
            // Translators: ALWAYS is a tag, in capitals: the other displays always have this bar
            this._row(_('Their bar'), _('One bar at the bottom centre: Applications, then the apps open there.'), null, tag(_('ALWAYS')));
        }
        this._endCard();
    }
    _addons(s) {
        this._head(_('Add-ons'), _('An add-on brings a place to the world, a widget on Home, or a row in Now.'));
        const off = s.get_strv('addons-off');
        // Translators: a card in Settings › Add-ons: the add-ons that work now
        this._card(_('Ready'));
        for (const a of ADDONS.filter(x => x.ready)) {
            const on = a.id === 'clipboard' ? s.get_boolean('clipboard-history') : !off.includes(a.id);
            const set = v => (a.id === 'clipboard' ? s.set_boolean('clipboard-history', v) : s.set_strv('addons-off', toggled(off, a.id, !v)));
            this._row(_(a.name), _(a.line), this._switch(on, _(a.name), set), tag(_(WHERE[a.where] ?? a.where)));
        }
        this._card(_('Coming later'));
        for (const a of ADDONS.filter(x => !x.ready)) {
            // Translators: a tag, in capitals: this add-on comes in a later version
            const row = this._row(_(a.name), _(a.line), tag(_('LATER')), tag(_(WHERE[a.where] ?? a.where)));
            row.opacity = 140;
        }
        this._endCard();
    }
});
