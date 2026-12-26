// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// A list that scrolls with no bar drawn over it (Settings' and History's side lists): small arrows say it goes on,
// one at the top while rows are above, one at the bottom while rows are below, each on a soft fade into the panel;
// a click scrolls a few rows. Wheel, touchpad and keyboard scroll as before; the arrows take no keyboard focus, and
// the fade passes clicks through to a row half under it (18 Dec: without a bar nothing said there was more).
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {guard} from '../lib/guard.js';
import {_} from '../lib/i18n.js';

// scroll: an St.ScrollView. Returns {wrap, up, down}: wrap takes the scroll view's place in the layout
export function withArrows(scroll, where = 'world/scroll-arrows') {
    const wrap = new St.Widget({layout_manager: new Clutter.BinLayout(), y_expand: true, x_expand: true});
    // the list fills the column (in a bin a child that does not expand is centred at its own width)
    scroll.x_expand = scroll.y_expand = true;
    wrap.add_child(scroll);
    const adj = scroll.vadjustment;
    const arrow = (dir, icon, name) => {
        const fade = new St.Bin({style_class: `stage-settings-navfade ${dir}`, reactive: false, visible: false,
            x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.FILL,
            y_align: dir === 'up' ? Clutter.ActorAlign.START : Clutter.ActorAlign.END});
        const b = new St.Button({style_class: 'stage-settings-navmore', can_focus: false, reactive: true, track_hover: true,
            x_expand: true, x_align: Clutter.ActorAlign.CENTER, y_expand: true,
            y_align: dir === 'up' ? Clutter.ActorAlign.START : Clutter.ActorAlign.END, accessible_name: name,
            child: new St.Icon({icon_name: icon, icon_size: 16})});
        fade.set_child(b);
        b.connect('clicked', guard(where, () => {
            const step = Math.max(96, adj.page_size * 0.5) * (dir === 'up' ? -1 : 1);
            const to = Math.max(adj.lower, Math.min(adj.upper - adj.page_size, adj.value + step));
            adj.remove_transition('value');
            adj.ease(to, {duration: 180, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }));
        wrap.add_child(fade);
        return {fade, b};
    };
    // Translators: a small arrow over a list that scrolls (its name for screen readers): more rows above
    const up = arrow('up', 'pan-up-symbolic', _('More above'));
    // Translators: a small arrow over a list that scrolls (its name for screen readers): more rows below
    const down = arrow('down', 'pan-down-symbolic', _('More below'));
    const sync = guard(where, () => {
        up.fade.visible = adj.value > adj.lower + 1;
        down.fade.visible = adj.value + adj.page_size < adj.upper - 1;
    });
    for (const prop of ['value', 'upper', 'page-size'])
        adj.connect(`notify::${prop}`, sync);
    return {wrap, up: up.b, down: down.b};
}
