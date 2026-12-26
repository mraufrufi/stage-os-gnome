// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Library widgets: app icons, labels, grouped search results, management menus and removal confirmation.
import {VERTICAL} from '../compat.js';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Dialog from 'resource:///org/gnome/shell/ui/dialog.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {ensureActorVisibleInScrollView} from 'resource:///org/gnome/shell/misc/animationUtils.js';

import {drawMark} from '../takeover/items.js';
import {guard} from '../lib/guard.js';
import {_, fmt} from '../lib/i18n.js';

export const label = (text, style, {wrap = false, expand = false} = {}) => {
    const l = new St.Label({text: text ?? '', style_class: style, x_expand: expand, y_align: Clutter.ActorAlign.CENTER});
    l.clutter_text.ellipsize = wrap ? Pango.EllipsizeMode.NONE : Pango.EllipsizeMode.END;
    if (wrap) {
        l.clutter_text.line_wrap = true;
        l.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    }
    return l;
};

export const caption = text => {
    const l = label(text.toUpperCase(), 'stage-apps-cap');
    l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return l;
};

export function vbox(style = '', props = {}) {
    return new St.BoxLayout({style_class: style, ...VERTICAL, ...props});
}

export function hbox(style = '', props = {}) {
    return new St.BoxLayout({style_class: style, ...props});
}

// an app's icon on its tile, with a dot when it has windows
export function appIcon(entry, size, {running = false, style = 'stage-apps-ic'} = {}) {
    const box = new St.Widget({style_class: style, layout_manager: new Clutter.BinLayout(),
        y_align: Clutter.ActorAlign.CENTER, x_align: Clutter.ActorAlign.CENTER});
    let icon = null;
    try {
        icon = entry?.app?.create_icon_texture(size) ?? null;
    } catch {}
    icon ??= new St.Icon({icon_name: 'application-x-executable', icon_size: size});
    icon.x_align = icon.y_align = Clutter.ActorAlign.CENTER;
    box.add_child(icon);
    if (running) {
        box.add_child(new St.Widget({style_class: 'stage-apps-dot', x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.END}));
    }
    return box;
}

export function button(text, style, onClick, props = {}) {
    const b = new St.Button({style_class: style, label: text, can_focus: true, reactive: true, track_hover: true,
        y_align: Clutter.ActorAlign.CENTER, ...props});
    b.connect('clicked', guard('apps/widgets', (btn, mouse) => onClick(mouse)));
    return b;
}

// the Stage mark, drawn (the Ask Mantiq row, as in the design)
const STAGE_ICON = () => {
    const a = new St.DrawingArea({style_class: 'stage-apps-mark'});
    a.connect('repaint', guard('apps/widgets', () => drawMark(a)));
    return a;
};

// The search results, grouped (Apps, Files, Settings, Ask Mantiq), one highlighted. onRun(row, i), onSelect(row, i)
export class ResultsList {
    constructor({onRun, onSelect = () => {}, hint = 'open'}) {
        this._onRun = onRun;
        this._onSelect = onSelect;
        this._hint = hint;
        this.scroll = new St.ScrollView({style_class: 'stage-apps-results-scroll', hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC, overlay_scrollbars: true, x_expand: true, y_expand: true});
        this.list = vbox('stage-apps-results', {x_expand: true});
        this.scroll.set_child(this.list);
        this.rows = [];
        this.sel = -1;
    }

    get actor() {
        return this.scroll;
    }

    set(rows) {
        const keep = this.rows[this.sel];
        this.rows = rows;
        let at = keep ? rows.findIndex(r => r.kind === keep.kind && r.id === keep.id) : -1;
        if (at < 0 || !this._moved) at = rows.length ? 0 : -1;
        this.sel = at;
        this._draw();
    }

    _draw() {
        this.list.destroy_all_children();
        let group = null;
        this.rows.forEach((r, i) => {
            if (r.group !== group) {
                group = r.group;
                this.list.add_child(caption(_(group)));
            }
            this.list.add_child(this._row(r, i));
        });
        this._show();
        this._onSelect(this.rows[this.sel] ?? null, this.sel);
    }

    _row(r, i) {
        const b = new St.Button({style_class: `stage-apps-res${r.kind === 'ask' ? ' ask' : ''}`, x_expand: true,
            reactive: true, track_hover: true, can_focus: false, accessible_name: fmt(_('{group}: {name}'), {group: _(r.group), name: r.label})});
        const box = hbox('stage-apps-res-box', {x_expand: true});
        let icon;
        if (r.kind === 'app') {
            icon = appIcon(r.entry, 28);
        } else if (r.kind === 'ask') {
            icon = new St.Bin({style_class: 'stage-apps-ic', child: STAGE_ICON()});
        } else {
            icon = new St.Bin({style_class: 'stage-apps-ic'});
            try {
                icon.set_child(r.meta?.createIcon?.(28) ?? new St.Icon({gicon: r.provider?.appInfo?.get_icon() ?? null,
                    icon_size: 28}));
            } catch {
                icon.set_child(new St.Icon({icon_name: 'text-x-generic', icon_size: 28}));
            }
        }
        box.add_child(icon);
        const words = vbox('', {x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        words.add_child(label(r.label, 'stage-apps-res-title'));
        if (r.sub) words.add_child(label(r.sub, 'stage-apps-res-sub'));
        box.add_child(words);
        // Translators: keys on the keyboard, shown on the chosen search result (Tab asks Mantiq, Enter opens)
        const kbd = label(r.kind === 'ask' ? _('Tab') : _('Enter'), 'stage-apps-kbd');
        kbd.visible = false;
        box.add_child(kbd);
        b._kbd = kbd;
        b._index = i;
        b.set_child(box);
        b.connect('clicked', guard('apps/widgets', () => this._onRun(r, i)));
        b.connect('notify::hover', guard('apps/widgets', () => {
            if (b.hover && this.sel !== i) {
                this.sel = i;
                this._moved = true;
                this._show();
                this._onSelect(r, i);
            }
        }));
        return b;
    }

    _show() {
        for (const b of this.list.get_children()) {
            if (b._index === undefined) continue;
            const on = b._index === this.sel;
            b[on ? 'add_style_pseudo_class' : 'remove_style_pseudo_class']('selected');
            b._kbd.visible = on;
            if (on && this.scroll.mapped) ensureActorVisibleInScrollView(this.scroll, b);
        }
    }

    move(d) {
        if (!this.rows.length) return;
        this._moved = true;
        this.sel = ((this.sel < 0 ? 0 : this.sel + d) + this.rows.length) % this.rows.length;
        this._show();
        this._onSelect(this.rows[this.sel], this.sel);
    }

    select(kind) {
        const i = this.rows.findIndex(r => r.kind === kind);
        if (i < 0) return;
        this.sel = i;
        this._moved = true;
        this._show();
        this._onSelect(this.rows[i], i);
    }

    reset() {
        this._moved = false;
    }

    get current() {
        return this.rows[this.sel] ?? null;
    }
}

// An app's actions as a menu by the app (a right click in the Overview): Open, Open a new window, Pin, Move to
// another group, Remove…
export function openAppMenu(ctl, entry, source) {
    ctl.closeMenu();
    const menu = new PopupMenu.PopupMenu(source, 0.5, St.Side.TOP);
    menu.actor.add_style_class_name('stage-apps-menu');
    Main.uiGroup.add_child(menu.actor);
    const manager = new PopupMenu.PopupMenuManager(source);
    manager.addMenu(menu);
    const item = (text, fn) => menu.addAction(text, () => fn());
    // Translators: a menu item on an app: open it (a verb)
    item(_('Open'), () => ctl.launch(entry));
    if (entry.app.can_open_new_window?.()) item(_('Open a new window'), () => ctl.launch(entry, {newWindow: true}));
    // Translators: menu items on an app: take it off the bar, put it on the bar (verbs)
    item(ctl.catalog.isPinned(entry.id) ? _('Unpin') : _('Pin'), () => ctl.catalog.pin(entry.id));
    const move = new PopupMenu.PopupSubMenuMenuItem(_('Move to another group'));
    for (const g of ctl.groupNames()) {
        const it = move.menu.addAction(_(g), () => ctl.moveTo(entry, g));
        if (g === entry.kind) it.setOrnament(PopupMenu.Ornament.CHECK);
    }
    menu.addMenuItem(move);
    menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
    item(_('Remove…'), () => ctl.askRemove(entry));
    menu.connect('open-state-changed', guard('apps/widgets', (m, open) => {
        if (open) return;
        ctl.menuClosed(menu);
    }));
    menu.open();
    ctl.menu = {menu, manager};
    return menu;
}

// Remove… asks every time; Yes only opens App Center on the app (or its own uninstaller, or its folder)
export function askRemove(entry, target, onYes) {
    const d = new ModalDialog.ModalDialog({styleClass: 'stage-apps-remove'});
    const description = target.how === 'app-center'
        ? _('Stage OS never removes software itself. App Center opens on its page, where Ubuntu asks for your password.')
        : target.how === 'uninstaller' ? _('Stage OS never removes software itself. Its own uninstaller opens.')
            : _('Stage OS never removes software itself. It is your own entry: Files opens its folder, so you can remove it there.');
    d.contentLayout.add_child(new Dialog.MessageDialogContent({title: fmt(_('Remove {app}?'), {app: entry.name}),
        description}));
    d.setButtons([
        {label: _('Not now'), action: () => d.close(), key: Clutter.KEY_Escape},
        {label: target.how === 'app-center' ? _('Open App Center') : target.how === 'uninstaller' ? _('Open its uninstaller')
            : _('Show in Files'), action: () => {
            d.close();
            onYes();
        }, default: true},
    ]);
    d.open();
    return d;
}
