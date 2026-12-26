// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Notifications: a panel of their own, opened from the bell beside the clock on the date
// pill, or GNOME's Super+V. Out of Now, which keeps controls, modes and time.
//
// Everything in it is GNOME's: the notifications GNOME's message tray keeps (every app's), each opened, read or
// cleared as GNOME does it (activate, acknowledged, destroy), and Do Not Disturb is GNOME's own setting. Ours are
// the bell, the frame and the way they are laid out (lib/notifications.js): filters by app, Needs attention (high
// and critical), Today, This week, Earlier, several from one app folded into one row, an importance on each.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as Util from 'resource:///org/gnome/shell/misc/util.js';

import {VERTICAL} from '../compat.js';
import {notificationView} from '../lib/notifications.js';
import {guard} from '../lib/guard.js';
import {_, fmt, ngettext} from '../lib/i18n.js';

const HUES = 6;
const hueOf = id => {let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % HUES;};
const label = (text, style_class, props = {}) => {
    const l = new St.Label({text, style_class, y_align: Clutter.ActorAlign.CENTER, ...props});
    l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return l;
};
const icon = (icon_name, icon_size = 16, style_class = '') => new St.Icon({icon_name, icon_size, style_class});
const iconButton = (name, accessible_name, style_class = 'stage-notes-icon-button') =>
    new St.Button({style_class, can_focus: true, accessible_name, child: icon(name)});

export const NotificationsButton = GObject.registerClass(
class StageNotificationsButton extends PanelMenu.Button {
    _init(now) {
        super._init(0.5, _('Notifications'), false);
        this._now = now;
        this.add_style_class_name('stage-bell-button');
        this.accessible_name = _('Notifications');
        this.bell = new St.BoxLayout({style_class: 'stage-bell', y_align: Clutter.ActorAlign.CENTER});
        this.bell.add_child(icon('preferences-system-notifications-symbolic', 14, 'stage-bell-icon'));
        this.count = new St.Label({style_class: 'stage-bell-count', y_align: Clutter.ActorAlign.CENTER, visible: false});
        this.bell.add_child(this.count);
        this.add_child(this.bell);
        this.menu.box.add_style_class_name('stage-now');
        this.menu.box.add_style_class_name('stage-notes-menu');
        this.panel = new NotificationsPanel(this);
        this.menu.box.add_child(this.panel);
        this.menu.connect('open-state-changed', guard('now/notifications', (m, open) => this.panel.opened(open)));
        this.connect('destroy', guard('now/notifications', () => this.panel.unwatch()));
        this.panel.watch();
    }

    toggle() {
        if (this.menu.isOpen) this.menu.close();
        else if (!Main.sessionMode.isLocked && this.visible) {
            this.menu.open();
            this.menu.actor.navigate_focus(null, St.DirectionType.TAB_FORWARD, false);
        }
    }

    // the bell's count: notifications not yet seen
    sync(unread) {
        this.count.text = String(unread);
        this.count.visible = unread > 0;
        if (unread) this.bell.add_style_class_name('unread'); else this.bell.remove_style_class_name('unread');
        // Translators: the bell on the bar, read out: {n} notifications not yet seen
        this.accessible_name = unread ? fmt(ngettext('Notifications, {n} new', 'Notifications, {n} new', unread), {n: unread}) : _('Notifications');
    }
});

const NotificationsPanel = GObject.registerClass(
class StageNotificationsPanel extends St.BoxLayout {
    _init(button) {
        super._init({style_class: 'stage-notes-panel', ...VERTICAL, accessible_name: _('Notifications')});
        this._button = button;
        this.state = {filter: 'all', query: '', closed: new Set(), opened: new Set(), expanded: new Set()};
        this._ids = new WeakMap();
        // new until seen here: GNOME marks a notification acknowledged as soon as its banner shows, so a banner
        // that came and went while the user looked elsewhere would never count. Seen = shown when this panel closed,
        // opened, or Mark all as read.
        this._seen = new WeakSet();
        this._nextId = 1;
        this._byId = new Map();
        this._notifSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});

        // ---- the header: title, how many are new, search, Do Not Disturb, close ----
        const head = new St.BoxLayout({style_class: 'stage-notes-head'});
        head.add_child(label(_('Notifications'), 'stage-notes-title'));
        this.newPill = label('', 'stage-notes-new');
        head.add_child(this.newPill);
        head.add_child(new St.Widget({x_expand: true}));
        this.searchButton = iconButton('system-search-symbolic', _('Search notifications'));
        this.searchButton.connect('clicked', guard('now/notifications', () => this.toggleSearch()));
        // Translators: GNOME's Do Not Disturb (its own name for it)
        this.dndButton = iconButton('notifications-disabled-symbolic', _('Do Not Disturb'));
        this.dndButton.connect('clicked', guard('now/notifications', () => this._notifSettings.set_boolean('show-banners', !this._notifSettings.get_boolean('show-banners'))));
        const close = iconButton('window-close-symbolic', _('Close notifications'));
        close.connect('clicked', guard('now/notifications', () => button.menu.close()));
        for (const b of [this.searchButton, this.dndButton, close]) head.add_child(b);
        this.add_child(head);

        this.search = new St.Entry({style_class: 'stage-notes-search', hint_text: _('Search notifications'), can_focus: true,
            visible: false, x_expand: true, primary_icon: icon('system-search-symbolic', 15)});
        this.search.clutter_text.connect('text-changed', guard('now/notifications', () => {this.state.query = this.search.text; this.render();}));
        this.add_child(this.search);
        this.dndStrip = label(_('Do Not Disturb is on · banners wait here, urgent ones still come'), 'stage-notes-dnd', {visible: false});
        this.add_child(this.dndStrip);
        this._notifSettings.connectObject('changed::show-banners', guard('now/notifications', () => this._syncDnd()), this);
        this._syncDnd();

        // ---- the filters: All, then the apps with the most ----
        this.chips = new St.BoxLayout({style_class: 'stage-notes-chips'});
        const chipScroll = new St.ScrollView({style_class: 'stage-notes-chip-scroll', hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.NEVER, child: this.chips});
        this.add_child(chipScroll);

        // ---- the sections ----
        this.list = new St.BoxLayout({style_class: 'stage-notes-list', ...VERTICAL, x_expand: true});
        this.scroll = new St.ScrollView({style_class: 'stage-notes-scroll vfade', child: this.list, x_expand: true, y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC, overlay_scrollbars: true});
        this.add_child(this.scroll);
        this.emptyState = new St.BoxLayout({...VERTICAL, style_class: 'stage-notes-empty', visible: false,
            x_align: Clutter.ActorAlign.CENTER});
        this.emptyState.add_child(icon('preferences-system-notifications-symbolic', 30, 'stage-notes-empty-icon'));
        this.emptyState.add_child(label(_('All caught up'), 'stage-notes-empty-title', {x_align: Clutter.ActorAlign.CENTER}));
        this.emptyState.add_child(label(_('New notifications will show up here.'), 'stage-notes-empty-sub', {x_align: Clutter.ActorAlign.CENTER}));
        this.add_child(this.emptyState);

        // ---- the foot ----
        const foot = new St.BoxLayout({style_class: 'stage-notes-foot'});
        this.readAllButton = new St.Button({label: _('Mark all as read'), style_class: 'stage-notes-action strong', can_focus: true});
        this.readAllButton.connect('clicked', guard('now/notifications', () => {this.forEach(n => this._seen.add(n)); this.render();}));
        this.clearButton = new St.Button({label: _('Clear all'), style_class: 'stage-notes-action', can_focus: true});
        this.clearButton.connect('clicked', guard('now/notifications', () => this.clearAll()));
        // Translators: opens GNOME Settings' Notifications page
        const settings = new St.Button({label: _('Settings'), style_class: 'stage-notes-action quiet', can_focus: true});
        settings.connect('clicked', guard('now/notifications', () => {
            button.menu.close();
            try {
                Util.spawn(['gnome-control-center', 'notifications']);
            } catch (e) {
                console.warn(`stage-world: notification settings: ${e.message}`);
            }
        }));
        foot.add_child(this.readAllButton);
        foot.add_child(this.clearButton);
        foot.add_child(new St.Widget({x_expand: true}));
        foot.add_child(settings);
        this.add_child(foot);
    }

    _syncDnd() {
        const dnd = !this._notifSettings.get_boolean('show-banners');
        this.dndStrip.visible = dnd;
        if (dnd) this.dndButton.add_style_pseudo_class('checked'); else this.dndButton.remove_style_pseudo_class('checked');
    }

    toggleSearch() {
        this.search.visible = !this.search.visible;
        if (this.search.visible) this.search.grab_key_focus();
        else if (this.search.text) this.search.text = '';
    }

    // ---------- GNOME's notifications ----------

    forEach(fn) {
        for (const s of Main.messageTray.getSources()) for (const n of [...(s.notifications ?? [])]) fn(n, s);
    }

    items() {
        const out = [];
        this._byId.clear();
        this.forEach((n, s) => {
            if (!this._ids.has(n)) this._ids.set(n, this._nextId++);
            const id = this._ids.get(n);
            this._byId.set(id, {n, s});
            const at = n.datetime ? n.datetime.to_unix() * 1000 : Date.now();
            // an app's own policy names it; sources without an app (GNOME's generic policy) by their title
            const policy = s.policy?.id;
            out.push({id, appId: policy && policy !== 'generic' ? policy : s.title || 'app', app: s.title || _('App'), title: n.title ?? '', body: n.body ?? '',
                at, urgency: n.urgency ?? 1, unread: !this._seen.has(n)});
        });
        return out;
    }

    dismiss(ids) {
        for (const id of ids) {
            const it = this._byId.get(id);
            if (!it) continue;
            try {
                it.n.destroy(MessageTray.NotificationDestroyedReason.DISMISSED);
            } catch (e) {
                console.warn(`stage-world: dismiss: ${e.message}`);
            }
        }
        this.render();
    }

    clearAll() {
        this.forEach(n => {
            if (!n.resident) n.destroy();
        });
        this.render();
    }

    // follows the tray: new and removed notifications, read or not; the bell counts the unseen ones
    watch() {
        const tray = Main.messageTray;
        this._sources = new Set();
        const onNote = n => n.connectObject('notify::acknowledged', guard('now/notifications', () => this._queue()), 'destroy', guard('now/notifications', () => this._queue()), this);
        const onSource = s => {
            if (this._sources.has(s)) return;
            this._sources.add(s);
            s.connectObject('notification-added', guard('now/notifications', (src, n) => {onNote(n); this._queue();}),
                'notification-removed', guard('now/notifications', () => this._queue()), 'destroy', guard('now/notifications', () => {this._sources.delete(s); this._queue();}), this);
            for (const n of s.notifications ?? []) onNote(n);
        };
        tray.connectObject('source-added', guard('now/notifications', (t, s) => {onSource(s); this._queue();}), 'source-removed', guard('now/notifications', () => this._queue()), this);
        for (const s of tray.getSources()) onSource(s);
        this._queue();
    }

    unwatch() {
        Main.messageTray.disconnectObject(this);
        for (const s of this._sources ?? []) {
            try {
                s.disconnectObject(this);
                for (const n of s.notifications ?? []) n.disconnectObject(this);
            } catch {}
        }
        this._sources?.clear();
        this._notifSettings.disconnectObject(this);
        if (this._queued) GLib.source_remove(this._queued);
        this._queued = 0;
    }

    _queue() {
        this._queued ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, guard('now/notifications', () => {
            this._queued = 0;
            const unread = this.items().filter(i => i.unread).length;
            this._button.sync(unread);
            if (this._button.menu.isOpen) this.render();
            return GLib.SOURCE_REMOVE;
        }));
    }

    opened(open) {
        // new ones go straight into the panel while it is open, no banner over it (Now's hold on the tray)
        const now = this._button._now;
        if (now) now._bannersBlocked = open;
        Main.messageTray.bannerBlocked = open;
        if (open) {
            this.state.expanded.clear();
            this.render();
            return;
        }
        // seen: what was shown is read when the panel closes, as GNOME's list does
        this.forEach(n => {this._seen.add(n); n.acknowledged = true;});
        this._queue();
        if (this.search.visible) this.toggleSearch();
    }

    // ---------- drawing ----------

    render() {
        const items = this.items();
        const v = this.view = notificationView(items, {...this.state});
        this.state.filter = v.filter;
        // Translators: beside the Notifications panel's title: {n} not yet seen
        this.newPill.text = fmt(ngettext('{n} new', '{n} new', v.unread), {n: v.unread});
        this.newPill.visible = v.unread > 0;
        this._button.sync(v.unread);
        this.chips.destroy_all_children();
        for (const c of v.chips) {
            const b = new St.Button({style_class: 'stage-notes-chip', can_focus: true, accessible_name: `${c.label}, ${c.n}`});
            const row = new St.BoxLayout({style_class: 'stage-notes-chip-row'});
            row.add_child(label(c.label, 'stage-notes-chip-label'));
            row.add_child(label(String(c.n), 'stage-notes-chip-count'));
            b.set_child(row);
            if (c.id === v.filter) b.add_style_pseudo_class('checked');
            b.connect('clicked', guard('now/notifications', () => {this.state.filter = c.id; this.render();}));
            this.chips.add_child(b);
        }
        this.list.destroy_all_children();
        for (const sec of v.sections) this.list.add_child(this._section(sec));
        this.emptyState.visible = v.empty;
        this.scroll.visible = !v.empty;
        this.readAllButton.reactive = v.unread > 0;
        this.clearButton.reactive = v.total > 0;
        // as tall as the list, up to what the screen has room for
        const index = Main.layoutManager.primaryIndex, area = Main.layoutManager.getWorkAreaForMonitor(index);
        const [, need] = this.list.get_preferred_height(388);
        this.scroll.height = Math.max(60, Math.min(Math.ceil(need), (area?.height ?? 900) - 260));
    }

    _section(sec) {
        const box = new St.BoxLayout({style_class: `stage-notes-section ${sec.id}`, ...VERTICAL});
        const head = new St.Button({style_class: 'stage-notes-section-head', can_focus: true, x_expand: true,
            // Translators: a section's heading in the Notifications panel, read out: {section} (Today), {n} notifications in
            // it, and what a click does
            accessible_name: fmt(sec.open ? _('{section}, {n}, fold') : _('{section}, {n}, unfold'), {section: sec.title, n: sec.n})});
        const row = new St.BoxLayout({x_expand: true});
        row.add_child(new St.Widget({style_class: `stage-notes-section-dot ${sec.id}`, y_align: Clutter.ActorAlign.CENTER}));
        row.add_child(label(sec.title, 'stage-notes-section-title'));
        row.add_child(label(String(sec.n), 'stage-notes-section-count'));
        row.add_child(new St.Widget({x_expand: true}));
        row.add_child(icon(sec.open ? 'pan-up-symbolic' : 'pan-down-symbolic', 14, 'stage-notes-chevron'));
        head.set_child(row);
        head.connect('clicked', guard('now/notifications', () => {
            const s = this.state;
            if (sec.id === 'earlier') {if (s.opened.has(sec.id)) s.opened.delete(sec.id); else s.opened.add(sec.id);}
            else if (s.closed.has(sec.id)) s.closed.delete(sec.id); else s.closed.add(sec.id);
            this.render();
        }));
        box.add_child(head);
        if (sec.open) {
            const card = new St.BoxLayout({style_class: 'stage-notes-card', ...VERTICAL});
            sec.rows.forEach((r, i) => card.add_child(this._row(r, i)));
            box.add_child(card);
        }
        return box;
    }

    _row(r, i) {
        const first = this._byId.get(r.ids[0]);
        const b = new St.Button({style_class: `stage-notes-row${i ? ' sep' : ''}${r.unread ? ' unread' : ''}`, can_focus: true, x_expand: true,
            // Translators: a row of {n} notifications from one app, folded into one, read out after its title
            accessible_name: `${r.title}. ${r.sub}. ${r.time}. ${r.label}${r.kind === 'group' ? `. ${fmt(ngettext('{n} notification, open the group', '{n} notifications, open the group', r.count), {n: r.count})}` : ''}`});
        const row = new St.BoxLayout({style_class: 'stage-notes-row-box', x_expand: true});
        const tile = new St.Bin({style_class: `stage-notes-tile hue-${hueOf(r.appId)}`, y_align: Clutter.ActorAlign.CENTER});
        const gicon = first?.n.gicon ?? first?.s.icon ?? null;
        tile.set_child(gicon ? new St.Icon({gicon, icon_size: 18}) : icon('preferences-system-notifications-symbolic', 18));
        row.add_child(tile);
        const text = new St.BoxLayout({...VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'stage-notes-text'});
        text.add_child(label(r.title || r.app, 'stage-notes-row-title'));
        text.add_child(label(r.sub, 'stage-notes-row-sub'));
        row.add_child(text);
        const meta = new St.BoxLayout({...VERTICAL, style_class: 'stage-notes-meta', y_align: Clutter.ActorAlign.CENTER});
        const when = new St.BoxLayout({style_class: 'stage-notes-when', x_align: Clutter.ActorAlign.END});
        when.add_child(label(r.time, 'stage-notes-time'));
        when.add_child(new St.Widget({style_class: `stage-notes-dot${r.unread ? ' unread' : ''}`, y_align: Clutter.ActorAlign.CENTER}));
        meta.add_child(when);
        meta.add_child(label(r.label, `stage-notes-badge ${r.level}`, {x_align: Clutter.ActorAlign.END}));
        row.add_child(meta);
        if (r.kind === 'group') row.add_child(label(String(r.count), 'stage-notes-count'));
        row.add_child(icon(r.kind === 'group' ? 'pan-down-symbolic' : 'go-next-symbolic', 14, 'stage-notes-chevron'));
        // dismiss this one (a group: all of it), as GNOME's own close button does
        const dismiss = new St.Button({style_class: 'stage-notes-dismiss', can_focus: true, reactive: true,
            y_align: Clutter.ActorAlign.CENTER, child: icon('window-close-symbolic', 12),
            // Translators: the close button on a row of {n} notifications from {app}, or on one ({name}: its title)
            accessible_name: r.kind === 'group' ? fmt(ngettext('Dismiss the {n} notification from {app}', 'Dismiss the {n} notifications from {app}', r.count), {n: r.count, app: r.app})
                : fmt(_('Dismiss {name}'), {name: r.title || r.app})});
        dismiss.connect('clicked', guard('now/notifications', () => this.dismiss(r.ids)));
        row.add_child(dismiss);
        b.set_child(row);
        b.connect('clicked', guard('now/notifications', () => {
            if (r.kind === 'group') {this.state.expanded.add(r.key); this.render(); return;}
            const it = this._byId.get(r.ids[0]);
            if (!it) return;
            it.n.acknowledged = true;
            this._seen.add(it.n);
            this._button.menu.close();
            // opened as GNOME opens it (its app, its default action); a resident one stays
            try {
                it.n.activate();
            } catch (e) {
                console.warn(`stage-world: notification: ${e.message}`);
            }
        }));
        return b;
    }
});
