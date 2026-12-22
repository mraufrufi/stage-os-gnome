// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// A window nobody used for hours: a small round dot at its place's edge with the app's name. Click grows it back.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {move} from '../motion.js';
import {ZoomLabel} from './zoom-label.js';

export const Dot = GObject.registerClass(
class StageDot extends St.Widget {
    _init(metaWindow) {
        super._init({style_class: 'stage-dot', reactive: true, track_hover: true});
        this.metaWindow = metaWindow;
        const app = Shell.WindowTracker.get_default().get_window_app(metaWindow);
        this._disc = new St.Widget({style_class: 'stage-dot-disc', layout_manager: new Clutter.BinLayout()});
        this._icon = app ? app.create_icon_texture(34) : new St.Icon({icon_name: 'application-x-executable', icon_size: 34});
        this._icon.set({x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER, x_expand: true, y_expand: true});
        this._disc.add_child(this._icon);
        this.add_child(this._disc);
        this._name = new ZoomLabel({style_class: 'stage-dot-name', text: app?.get_name() ?? metaWindow.get_wm_class() ?? ''});
        this._name.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._name.clutter_text.line_alignment = Pango.Alignment.CENTER;
        this.add_child(this._name);
        this.accessible_name = `${this._name.text}: ${metaWindow.get_title() ?? ''}`;
    }

    setGeometry(g, labelW, ms = 0) {
        const props = {x: g.x, y: g.y};
        move(this,props,ms);
        this.set_size(g.d, g.d);
        this._disc.set({x: 0, y: 0, width: g.d, height: g.d});
        this._name.set({x: (g.d - labelW) / 2, y: g.d + 14, width: labelW});
    }

    destroy() {
        this.metaWindow = null;
        super.destroy();
    }
});
