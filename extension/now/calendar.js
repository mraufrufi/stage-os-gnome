// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The calendar from the time on the bar (19 Dec 2026, the user's design): a click on the time opens the month, and
// under it the picked day's events, with Tomorrow under today. The events are GNOME's own (its calendar server, the
// accounts GNOME Calendar and Evolution show); nothing is kept or changed here. Now has its own button at the
// bar's right end since the same day.
import {VERTICAL} from '../compat.js';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

import {dayEvents, dayHeading, monthGrid, monthName, monthRange, stepMonth, weekdayLetters, weekdayName}
    from '../lib/calendar.js';
import {startOfDay} from '../lib/now.js';
import {BarClock} from '../takeover/items.js';
import {guard} from '../lib/guard.js';
import {_, dateText, fmt, pgettext} from '../lib/i18n.js';

const g = fn => guard('now/calendar', fn);
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

// the app that opens calendars (GNOME Calendar, Evolution, …), as GNOME's own date menu picks it; null: none
export function calendarApp() {
    const apps = Gio.AppInfo.get_recommended_for_type('text/calendar') ?? [];
    if (!apps.length) return null;
    const app = Gio.AppInfo.get_default_for_type('text/calendar', false);
    return app && apps.some(a => a.equal(app)) ? app : apps[0];
}

export const CalendarButton = GObject.registerClass(
class StageCalendarButton extends PanelMenu.Button {
    // source: {getEvents(b, e), requestRange(b, e), hasCalendars(), connect(fn) -> disconnect fn}
    _init(wallClock, source) {
        super._init(0.5, _('Calendar'), false);
        this.add_style_class_name('stage-cal-button');
        this.clock = new BarClock(wallClock);
        this.pill = new St.BoxLayout({style_class: 'stage-cal-pill', y_align: Clutter.ActorAlign.CENTER});
        this.pill.add_child(this.clock);
        this.add_child(this.pill);
        this.accessible_name = _('Calendar');
        this.menu.box.add_style_class_name('stage-cal');
        this.panel = new CalendarPanel(this, source);
        this.menu.box.add_child(this.panel);
        this.menu.connect('open-state-changed', g((m, open) => this.panel.opened(open)));
        this.connect('destroy', g(() => this.panel.opened(false)));
    }
});

const CalendarPanel = GObject.registerClass(
class StageCalendarPanel extends St.BoxLayout {
    _init(button, source) {
        super._init({style_class: 'stage-cal-panel', ...VERTICAL, accessible_name: _('Calendar')});
        this._button = button;
        this.source = source;
        this.now = () => new Date();     // tests set the day
        this.app = calendarApp;           // tests swap it

        const head = new St.BoxLayout({style_class: 'stage-cal-head'});
        const heading = new St.BoxLayout({...VERTICAL, x_expand: true});
        this.weekday = new St.Label({style_class: 'stage-cal-weekday'});
        this.date = new St.Label({style_class: 'stage-cal-date'});
        heading.add_child(this.weekday);
        heading.add_child(this.date);
        head.add_child(heading);
        const nav = new St.BoxLayout({style_class: 'stage-cal-nav', y_align: Clutter.ActorAlign.START});
        const arrow = (name, icon, by) => {
            const b = new St.Button({style_class: 'stage-cal-arrow', can_focus: true, accessible_name: name,
                child: new St.Icon({icon_name: icon, icon_size: 16})});
            b.connect('clicked', g(() => this.step(by)));
            return b;
        };
        this.prev = arrow(_('Previous month'), 'go-previous-symbolic', -1);
        this.month = new St.Button({style_class: 'stage-cal-month', can_focus: true, label: ''});
        this.month.connect('clicked', g(() => this.today()));
        this.next = arrow(_('Next month'), 'go-next-symbolic', 1);
        for (const a of [this.prev, this.month, this.next]) nav.add_child(a);
        head.add_child(nav);
        this.add_child(head);

        this.gridLayout = new Clutter.GridLayout({column_homogeneous: true, column_spacing: 2, row_spacing: 2});
        this.grid = new St.Widget({style_class: 'stage-cal-grid', layout_manager: this.gridLayout});
        this.add_child(this.grid);

        this.add_child(new St.Widget({style_class: 'stage-cal-divider'}));
        this.dayCaption = new St.Label({style_class: 'stage-cal-caption'});
        this.add_child(this.dayCaption);
        this.list = new St.BoxLayout({style_class: 'stage-cal-list', ...VERTICAL});
        this.add_child(this.list);
        // Translators: the caption over tomorrow's events in the calendar, in capitals where the language has them
        this.tomorrowCaption = new St.Label({style_class: 'stage-cal-caption', text: _('TOMORROW')});
        this.add_child(this.tomorrowCaption);
        this.tomorrow = new St.BoxLayout({style_class: 'stage-cal-list tomorrow', ...VERTICAL});
        this.add_child(this.tomorrow);

        this.noCalendars = new St.Label({style_class: 'stage-cal-none',
            text: _('Add Google, Microsoft or Nextcloud in Online Accounts, and their events show here.')});
        this.noCalendars.clutter_text.line_wrap = true;
        this.noCalendars.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        this.add_child(this.noCalendars);

        const foot = new St.BoxLayout({style_class: 'stage-cal-foot'});
        this.openButton = new St.Button({style_class: 'stage-cal-open', can_focus: true, x_expand: true,
            label: _('Open Calendar')});
        this.openButton.connect('clicked', g(() => this.openCalendar()));
        this.accountsButton = new St.Button({style_class: 'stage-cal-open', can_focus: true, x_expand: true,
            // Translators: the button that opens GNOME Settings' Online Accounts (GNOME's own name for it)
            label: _('Online Accounts')});
        this.accountsButton.connect('clicked', g(() => this.openAccounts()));
        foot.add_child(this.openButton);
        foot.add_child(this.accountsButton);
        this.add_child(foot);
    }

    get firstDay() {
        return this._firstDay ?? Shell.util_get_week_start();
    }

    get clockFormat() {
        this._iface ??= new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        return this._iface.get_string('clock-format');
    }

    opened(open) {
        this._off?.();
        this._off = null;
        if (!open) return;
        this.today(false);
        this._off = this.source.connect?.(() => this.render()) ?? null;
        this.focusPicked();
    }

    // back to today: its month, today picked
    today(focus = true) {
        const t = this.now();
        this.shown = {year: t.getFullYear(), month: t.getMonth()};
        this.selected = startOfDay(t);
        this.render();
        if (focus) this.focusPicked();
    }

    // keyboard focus on the picked day (today when it opens), not on the first arrow
    focusPicked() {
        this.grid.get_children().find(k => k.has_style_class_name?.('picked'))?.grab_key_focus();
    }

    step(by) {
        this.shown = stepMonth(this.shown, by);
        this.render();
    }

    pick(date) {
        this.selected = startOfDay(date);
        if (date.getMonth() !== this.shown.month || date.getFullYear() !== this.shown.year)
            this.shown = {year: date.getFullYear(), month: date.getMonth()};
        this.render();
        this.focusPicked();
    }

    render() {
        if (!this.shown) return;
        const now = this.now(), today = startOfDay(now);
        const {year, month} = this.shown;
        const [begin, end] = monthRange(year, month, this.firstDay);
        // the month, plus the day after today (the Tomorrow list) when that is outside it
        const tomorrow = addDays(today, 1);
        const from = begin < today ? begin : today, to = end > addDays(tomorrow, 1) ? end : addDays(tomorrow, 1);
        this.source.requestRange(from, to);
        const has = !!this.source.hasCalendars();
        const events = has ? this.source.getEvents(from, to) : [];

        this.weekday.text = weekdayName(now);
        this.date.text = dateText(now, {day: 'numeric', month: 'long', year: 'numeric'},
            d => `${d.getDate()} ${monthName(d.getMonth())} ${d.getFullYear()}`);
        this.month.label = year === now.getFullYear() ? monthName(month)
            : dateText(new Date(year, month, 1), {month: 'long', year: 'numeric'}, () => `${monthName(month)} ${year}`);
        // Translators: the month's button over the calendar (a click goes back to today); {month} is like December
        this.month.accessible_name = fmt(_('{month}: back to today'), {month: this.month.label});

        this.grid.destroy_all_children();
        weekdayLetters(this.firstDay).forEach((l, i) =>
            this.gridLayout.attach(new St.Label({text: l, style_class: 'stage-cal-letter',
                x_align: Clutter.ActorAlign.CENTER}), i, 0, 1, 1));
        const busy = d => events.some(ev => new Date(ev.end) > d && new Date(ev.date) < addDays(d, 1));
        const weeks = this.weeks = monthGrid({year, month, firstDay: this.firstDay, today, selected: this.selected,
            hasEvents: busy});
        weeks.forEach((week, r) => week.forEach((c, i) => {
            const cls = ['stage-cal-day', c.other ? 'other' : '', c.today ? 'today' : '', c.selected ? 'picked' : '']
                .filter(Boolean).join(' ');
            const b = new St.Button({style_class: cls, can_focus: true, x_expand: true,
                // Translators: a day in the calendar's month, {day} like Tuesday 22 December
                accessible_name: c.dot ? fmt(_('{day}, has events'), {day: c.label}) : c.label});
            const box = new St.BoxLayout({...VERTICAL, x_align: Clutter.ActorAlign.CENTER});
            box.add_child(new St.Label({text: `${c.n}`, style_class: 'stage-cal-num', x_align: Clutter.ActorAlign.CENTER}));
            box.add_child(new St.Widget({style_class: `stage-cal-dot${c.dot ? '' : ' none'}`,
                x_align: Clutter.ActorAlign.CENTER}));
            b.set_child(box);
            b.connect('clicked', g(() => this.pick(c.date)));
            this.gridLayout.attach(b, i, r + 1, 1, 1);
        }));

        const fill = (box, day) => {
            box.destroy_all_children();
            const list = dayEvents(events, day, now, this.clockFormat);
            for (const e of list) box.add_child(this._event(e));
            return list;
        };
        this.dayCaption.text = dayHeading(this.selected, now).toUpperCase();
        this.dayCaption.visible = this.list.visible = has;
        const shown = has ? fill(this.list, this.selected) : [];
        if (has && !shown.length)
            this.list.add_child(new St.Label({text: _('Nothing on the calendar'), style_class: 'stage-cal-empty'}));
        const isToday = +this.selected === +today;
        const next = has && isToday ? fill(this.tomorrow, tomorrow) : [];
        this.tomorrowCaption.visible = this.tomorrow.visible = next.length > 0;
        this.lastEvents = shown;
        this.lastTomorrow = next;

        this.noCalendars.visible = this.accountsButton.visible = !has;
        this.openButton.visible = has && !!this.app();
    }

    _event(e) {
        const row = new St.Button({style_class: `stage-cal-event${e.now ? ' now' : ''}${e.past ? ' past' : ''}`,
            // Translators: an event in the calendar's list that is happening at this moment: {time}, {event} (its title)
            can_focus: true, x_expand: true, accessible_name: e.now ? fmt(_('{time}, {event}, now'), {time: e.time, event: e.summary}) : `${e.time}, ${e.summary}`});
        const box = new St.BoxLayout({x_expand: true});
        box.add_child(new St.Widget({style_class: 'stage-cal-mark', y_expand: true}));
        box.add_child(new St.Label({text: e.time, style_class: 'stage-cal-time', y_align: Clutter.ActorAlign.CENTER}));
        const title = new St.Label({text: e.summary, style_class: 'stage-cal-summary', x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        box.add_child(title);
        // Translators: beside an event in the calendar that is happening at this moment
        if (e.now) box.add_child(new St.Label({text: pgettext('event', 'now'), style_class: 'stage-cal-now', y_align: Clutter.ActorAlign.CENTER}));
        row.set_child(box);
        row.connect('clicked', g(() => this.openCalendar()));
        return row;
    }

    _launch(app) {
        if (!app) return;
        this._button.menu.close();
        Main.overview.hide();
        const context = global.create_app_launch_context(0, -1);
        if (app.get_id?.() === 'org.gnome.Evolution.desktop') app.launch_action('calendar', context);
        else app.launch([], context);
    }

    openCalendar() {
        this._launch(this.app());
    }

    openAccounts() {
        this._launch(Gio.DesktopAppInfo.new('gnome-online-accounts-panel.desktop') ??
            Gio.DesktopAppInfo.new('org.gnome.Settings.desktop'));
    }
});

// GNOME's calendar server, through the event source of GNOME's own date menu (the one GNOME's calendar shows)
export function gnomeEvents() {
    const src = () => Main.panel.statusArea.dateMenu?._eventSource;
    return {
        getEvents: (b, e) => src()?.getEvents(b, e) ?? [],
        requestRange: (b, e) => src()?.requestRange(b, e),
        hasCalendars: () => !!src()?.hasCalendars,
        connect(fn) {
            const s = src();
            if (!s) return () => {};
            const ids = [s.connect('changed', g(fn)), s.connect('notify::has-calendars', g(fn))];
            return () => {
                for (const id of ids) {
                    try {
                        s.disconnect(id);
                    } catch {}   // GNOME may have replaced it meanwhile
                }
            };
        },
    };
}
