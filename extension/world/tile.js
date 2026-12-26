// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// A window in the world: its live picture (a clone, so it keeps updating) on glass, and its app and title under it.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import Pango from 'gi://Pango';
import St from 'gi://St';
import {move} from '../motion.js';
import {ZoomLabel} from './zoom-label.js';
import {guard} from '../lib/guard.js';
import {_} from '../lib/i18n.js';

const ICON_SIZE = 36;
const CLOSE_SIZE = 44;   // world units: about 30 px at Home   // world units; the tile is seen at about a third of this on the home view

export const Tile = GObject.registerClass({
    Signals: {'title-changed': {}},
}, class StageTile extends St.Widget {
    _init(metaWindow, sizes) {
        super._init({
            style_class: 'stage-tile',
            reactive: true,
            track_hover: true,
            can_focus: false,
            x_expand: false,
        });
        this.metaWindow = metaWindow;
        this._sizes = sizes;
        this.geom = null;

        this._frame = new St.Widget({style_class: 'stage-tile-frame'});
        this.add_child(this._frame);
        this._frame.connect('notify::width',guard('world/tile', ()=>this._fitPreview()));
        this._frame.connect('notify::height',guard('world/tile', ()=>this._fitPreview()));

        // Shell's own layout for window previews: it places the clone by the window's frame (not its shadows)
        this._preview = new Clutter.Actor({layout_manager: new Shell.WindowPreviewLayout()});
        this._clone = this._preview.layout_manager.add_window(metaWindow);
        this._frame.add_child(this._preview);
        this._preview.layout_manager.connectObject('notify::bounding-box', guard('world/tile', () => this._fitPreview()), this);

        this._label = new St.BoxLayout({style_class: 'stage-tile-label', x_expand: true});
        const app = Shell.WindowTracker.get_default().get_window_app(metaWindow);
        this.app = app;
        this._icon = app ? app.create_icon_texture(ICON_SIZE)
            : new St.Icon({icon_name: 'application-x-executable', icon_size: ICON_SIZE});
        this._icon.add_style_class_name('stage-tile-icon');
        this._title = new ZoomLabel({style_class: 'stage-tile-title', y_align: Clutter.ActorAlign.CENTER});
        this._title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._label.add_child(this._icon);
        this._label.add_child(this._title);
        this.add_child(this._label);
        this._displayTag=new ZoomLabel({style_class:'stage-display-tag',visible:false,reactive:false});this.add_child(this._displayTag);
        // Close from here: shown while the pointer is on the tile; hidden, not just transparent,
        // so a click in that corner otherwise reaches the tile. The world leaves its click alone (stageOwnInput).
        // It asks the window to close as its own close button would, so an app with unsaved work can ask first.
        this._close = new St.Button({style_class: 'stage-tile-close', reactive: true, can_focus: false, visible: false,
            accessible_name: _('Close window')});
        this._close.stageOwnInput = true;
        this._close.set_child(new ZoomLabel({text: '×', style_class: 'stage-tile-close-mark', x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER}));
        this._close.connect('clicked', guard('world/tile', () => this.metaWindow?.delete(global.get_current_time())));
        this.add_child(this._close);
        this.connect('notify::hover', guard('world/tile', () => this._syncClose()));
        this._syncTitle();
        metaWindow.connectObject('notify::title', guard('world/tile', () => this._syncTitle()), this);
    }

    get title() {
        return this.metaWindow.get_title() || this.app?.get_name() || '';
    }

    _syncTitle() {
        const app = this.app?.get_name();
        const t = this.metaWindow.get_title() || '';
        this._title.text = app && t && !t.includes(app) ? `${t} · ${app}` : t || app || '';
        this.accessible_name = this._title.text;
        this.emit('title-changed');
    }

    // The window's size for the layout: its frame (what you see), not its shadows.
    windowSize() {
        const r = this.metaWindow.get_frame_rect();
        return {w: r.width, h: r.height};
    }

    // Place the tile at a layout box ({x, y, w, h, preview}); animate when `ms` is given.
    setGeometry(g, ms = 0) {
        const S = this._sizes;
        this.geom = g;
        this._label.visible=!g.hideLabel;
        const pad=g.pad??S.pad;
        const props = {x: g.x, y: g.y, width: g.w, height: g.h};
        move(this,props,ms);
        move(this._frame,{x:0,y:0,width:g.preview.w+2*pad,height:g.preview.h+2*pad},ms);
        move(this._label,{x:0,y:g.preview.h+2*pad+8,width:g.w,height:S.labelH-8},ms);
        this._displayTag.set_position(6,6);
        this._placeClose();
        this._fitPreview();
    }

    _syncClose() {
        this._close.visible = this.hover && !!this.geom && !this.has_style_pseudo_class('dragged')
            && !!this.metaWindow?.can_close?.();
    }

    _placeClose() {
        if (!this.geom) return;
        const pad = this.geom.pad ?? this._sizes.pad, size = CLOSE_SIZE, inset = Math.max(8, pad);
        this._close.set_size(size, size);
        this._close.set_position(this.geom.preview.w + 2 * pad - size - inset, inset);
        this.set_child_above_sibling(this._close, null);
    }

    _fitPreview() {
        if (!this.geom) return;
        const S = this._sizes, bb = this._preview.layout_manager.bounding_box;
        const bw = Math.max(1, bb.get_width()), bh = Math.max(1, bb.get_height());
        const pad=this.geom.pad??S.pad;
        const p={w:Math.max(1,this._frame.width-2*pad),h:Math.max(1,this._frame.height-2*pad)};
        const s = Math.min(p.w / bw, p.h / bh);
        this._preview.set_scale(s, s);
        this._preview.set_position(pad + (p.w - bw * s) / 2, pad + (p.h - bh * s) / 2);
        this._placeStill();
    }

    // Live (a clone that keeps updating) or a still picture taken now. Far, small tiles are stills so the camera
    // stays smooth with many windows; the world switches them as you zoom.
    get live() {
        return !this._still;
    }

    get canSnapshot() {
        const actor=this.metaWindow?.get_compositor_private();
        return !!actor&&!actor.get_effects().length;
    }

    setLive(on) {
        if (on === this.live) return;
        if (on) {
            this._still.destroy();
            this._still = null;
            this._preview.show();
            return;
        }
        const actor = this.metaWindow?.get_compositor_private();
        if (!actor || !actor.visible && !this.metaWindow.minimized) return;
        // Offscreen capture can re-enter an attached effect while it removes/rebuilds itself,
        // causing a fatal Clutter assertion. Shell's regular live clone is safe to retain here.
        if(actor.get_effects().length)return;
        let content = null;
        try {
            content = actor.paint_to_content(null);
        } catch {}
        if (!content) return;   // keep it live rather than show nothing
        this._still = new Clutter.Actor({content, name: 'stage-tile-still'});
        this._frame.add_child(this._still);
        this._placeStill();
        this._preview.hide();
    }

    _placeStill() {
        if (!this._still || !this._clone) return;
        const s = this._preview.scale_x, [px, py] = this._preview.get_position();
        const box = this._clone.get_allocation_box();
        this._still.set_position(px + box.x1 * s, py + box.y1 * s);
        this._still.set_size(box.get_width() * s, box.get_height() * s);
    }

    // The picture's box in world units (where the real window lands after a flight in).
    previewBox() {
        return this.geom ? {...this.geom.preview} : null;
    }
    visualBox() {
        if(!this.geom)return null;
        const pad=this.geom.pad??this._sizes.pad;
        return {x:this.x+pad,y:this.y+pad,w:Math.max(1,this._frame.width-2*pad),h:Math.max(1,this._frame.height-2*pad)};
    }
    setDisplay(name){this._displayTag.text=name??'';this._displayTag.visible=!!name;}

    setSelected(on) {
        if (on) this.add_style_pseudo_class('selected');
        else this.remove_style_pseudo_class('selected');
    }

    destroy() {
        this._still = null;
        this.metaWindow?.disconnectObject(this);
        this._preview?.layout_manager?.disconnectObject(this);
        this.metaWindow = null;
        super.destroy();
    }
});
