// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The Stage's ground (the world's and the desktop's), drawn with Cairo: the stars as on Mantiq's Stage, or another
// background from Settings › Look (lib/grounds.js). In the world the stars and patterns drift with the camera; the
// desktop's ground, reduced motion and "drift" off keep them still. Dark or light follows the Stage OS look
// (.stage-light on the shell's UI group).
import Cairo from 'cairo';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {STAR_RGB, placeStars, starField} from '../lib/stars.js';
import {SPEC, groundOf, groundSlide, patternOffset, wallpaperPath} from '../lib/grounds.js';
import {bounds, cover, drift, isScene, layers, scene} from '../lib/scenes.js';
import {guard} from '../lib/guard.js';

const FIELD = starField();

// The extension's settings, set once at enable: every ground reads its background from them
let groundSettings = null;
export function useGroundSettings(settings) {groundSettings = settings;}

export const Stars = GObject.registerClass(
class StageStars extends St.DrawingArea {
    // camera(): {x, y, k, homeK} or null (still)
    // fixed: a ground id that stays (Settings' swatches); otherwise the setting
    _init(camera = () => null, fixed = null) {
        super._init({style_class: 'stage-stars', reactive: false, x_expand: true, y_expand: true});
        this._camera = camera;
        this._fixed = fixed;
        this.connect('repaint', guard('world/stars', () => this._paint()));
        // the look changes on the UI group: every widget under it restyles
        this.connect('style-changed', guard('world/stars', () => {
            if (!this._gone) this._groundChanged();
        }));
        this.connect('destroy', guard('world/stars', () => {
            this._gone = true;
            groundSettings?.disconnectObject(this);
            this._background?.disconnectObject(this);
        }));
        if (groundSettings && !fixed) {
            groundSettings.connectObject('changed::ground', guard('world/stars', () => this._groundChanged()),
                'changed::ground-drift', guard('world/stars', () => this.cameraMoved(true)), this);
        }
        this._groundChanged();
    }

    get ground() {return groundOf(this._fixed ?? groundSettings?.get_string('ground'));}

    // The world's ground: the screen's size (w × h). A ground that only slides (dots, paper, contours) is drawn once a
    // little bigger and moved on the GPU as the camera flies; Settings' swatches and the desktop's ground stay as sized.
    fit(w, h) {
        this._view = [w, h];
        this._fitSlide();
    }

    _fitSlide() {
        if (this._gone || !this._view) return;
        this._layered();
        const [w, h] = this._view, slide = groundSlide(this.ground, null, w, h, this.light);
        this._sliding = !!slide;
        const [pw, ph] = slide?.pad ?? [0, 0];
        if (this.width !== w + pw || this.height !== h + ph) this.set_size(w + pw, h + ph);
        this._slide();
    }

    // A natural background in the world (17 Dec, "make the backgrounds drift with the world"): each depth its own
    // picture, drawn once with a margin and slid (and a little zoomed) on the GPU as the camera moves, the near land
    // more than the sky. Settings' swatches and the desktop's ground have no view: they are painted in one, still.
    _layered() {
        const want = this._view && isScene(this.ground) ? `${this.ground}:${this.light}:${this._view.join('x')}` : null;
        if (want === this._layerKey) {this._moveLayers(); return;}
        this._layerKey = want;
        for (const l of this._layers ?? []) l.actor.destroy();
        this._layers = null;
        this._sky = null;
        if (!want) {this._holder?.hide(); return;}
        // the layers sit in a box just above this one (a drawing area lays out no children of its own), clipped to
        // the screen so their margins never show on a display beside it
        const parent = this.get_parent();
        if (!parent) {this._layerKey = null; return;}
        if (!this._holder) {
            this._holder = new St.Widget({layout_manager: new Clutter.FixedLayout(), clip_to_allocation: true, reactive: false,
                x_expand: true, y_expand: true});
            parent.insert_child_above(this._holder, this);
            this.connect('destroy', guard('world/stars', () => {this._holder?.destroy(); this._holder = null;}));
        }
        this._holder.set_size(...this._view);
        this._holder.show();
        const [w, h] = this._view, room = Math.round(Math.max(w, h) * 0.06), cw = w + 2 * room, ch = h + 2 * room;
        this._room = room;
        // the sky (depth 0) is painted by this actor itself; each moving layer is a picture only as big as its shapes
        const all = layers(this.ground, this.light), c = cover(cw, ch);
        this._sky = all.filter(l => !l.d).flatMap(l => l.shapes);
        this.queue_repaint();
        this._layers = all.filter(l => l.d).map(l => {
            const [x0, y0, x1, y1] = bounds(l.shapes);
            const bx = Math.max(0, Math.floor(c.x + x0 * c.k) - 2), by = Math.max(0, Math.floor(c.y + y0 * c.k) - 2);
            const bw = Math.min(cw, Math.ceil(c.x + x1 * c.k) + 2) - bx, bh = Math.min(ch, Math.ceil(c.y + y1 * c.k) + 2) - by;
            const actor = new St.DrawingArea({width: bw, height: bh, x: bx - room, y: by - room, reactive: false});
            // zoom about the screen's middle, not the layer's
            actor.set_pivot_point((cw / 2 - bx) / bw, (ch / 2 - by) / bh);
            actor.connect('repaint', guard('world/stars', () => {
                const cr = actor.get_context();
                try {
                    cr.translate(-bx, -by);
                    this._scene(cr, cw, ch, l.shapes);
                } finally {cr.$dispose();}
            }));
            this._holder.add_child(actor);
            return {d: l.d, actor};
        });
        this._moveLayers();
    }

    _moveLayers() {
        if (!this._layers) return;
        const cam = this._cam();
        for (const l of this._layers) {
            const m = drift(cam, l.d, this._room);
            l.actor.set_translation(Math.round(m.x), Math.round(m.y), 0);
            l.actor.set_scale(m.scale, m.scale);
        }
    }

    _slide() {
        const slide = this._sliding && this._view ? groundSlide(this.ground, this._cam(), ...this._view, this.light) : null;
        this.set_translation(slide?.tx ?? 0, slide?.ty ?? 0, 0);
    }

    // the camera moved: a sliding ground only moves, the stars are painted again, the rest stay (the wallpaper's blur
    // is costly). force: the drift setting changed
    cameraMoved(force = false) {
        if (this._gone) return;
        if (this._sliding) {this._slide(); return;}
        if (this._layers) {this._moveLayers(); return;}
        if (this.ground === 'stars' || force) this.queue_repaint();
    }

    // light or dark from its own style (.stage-stars' colour, which the light look turns dark): nothing outside it
    // is touched while drawing (at log-out the shell's UI group goes first)
    get light() {
        const c = this.get_theme_node().get_foreground_color();
        return c.red + c.green + c.blue < 384;
    }

    // Your wallpaper: GNOME's picture (read only) under a blur; the others are painted
    _groundChanged() {
        if (this._gone) return;
        const wall = this.ground === 'wallpaper';
        let path = null;
        if (wall) {
            this._background ??= new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
            if (!this._backgroundId) {
                this._backgroundId = true;
                this._background.connectObject('changed::picture-uri', guard('world/stars', () => this._groundChanged()),
                    'changed::picture-uri-dark', guard('world/stars', () => this._groundChanged()), this);
            }
            const dark = !this.light;
            path = wallpaperPath(this._background.get_string(dark ? 'picture-uri-dark' : 'picture-uri'))
                ?? wallpaperPath(this._background.get_string('picture-uri'));
        }
        const style = path ? `background-image: url("file://${path}"); background-size: cover; background-position: center;` : '';
        if (this.style !== style) this.style = style || null;
        this._fitSlide();
        const blur = this.get_effect('stage-wallpaper-blur');
        if (path && !blur) {
            const spec = SPEC.wallpaper(this.light);
            this.add_effect_with_name('stage-wallpaper-blur', new Shell.BlurEffect({mode: Shell.BlurMode.ACTOR, radius: spec.blur, brightness: 1}));
        } else if (!path && blur) {
            this.remove_effect(blur);
        }
        this.queue_repaint();
    }

    // null: still (drift off, reduced motion, or a sliding ground being drawn at home: its actor moves instead)
    _cam() {
        if (this._home) return null;
        if (groundSettings && !groundSettings.get_boolean('ground-drift')) return null;
        try {
            return this._camera();
        } catch {
            return null;
        }
    }

    _paint() {
        if (this._gone) return;
        const cr = this.get_context();
        try {
            // a sliding ground is drawn as if the camera were home, over its whole canvas; its shapes are placed for
            // the screen it shows (the contours' centre), not the bigger canvas
            const [w, h] = this.get_surface_size(), view = this._sliding ? this._view : null;
            this._home = !!view;
            const light = this.light, ground = this.ground;
            this.placed = [];
            if (ground === 'stars') this._stars(cr, w, h, light);
            else if (ground === 'dots') this._dots(cr, w, h, SPEC.dots(light));
            else if (ground === 'paper') this._paper(cr, w, h, SPEC.paper(light));
            else if (ground === 'contours') this._contours(cr, w, h, SPEC.contours(light), view);
            else if (ground === 'dusk') this._dusk(cr, w, h, SPEC.dusk(light), light);
            else if (ground === 'horizon') this._horizon(cr, w, h, SPEC.horizon(light));
            else if (isScene(ground) && this._layers) {
                // the still sky, on the same canvas as the layers (the screen and its margin)
                const room = this._room;
                cr.translate(-room, -room);
                this._scene(cr, w + 2 * room, h + 2 * room, this._sky);
            } else if (isScene(ground)) this._scene(cr, w, h, scene(ground, light));
            else if (ground === 'wallpaper' && this.style) {
                const [r, g, b, a] = SPEC.wallpaper(light).dim;
                cr.setSourceRGBA(r, g, b, a);
                cr.paint();
            }
        } finally {
            this._home = false;
            cr.$dispose();
        }
    }

    _stars(cr, w, h, light) {
        const [r, g, b] = STAR_RGB[light ? 'light' : 'dark'];
        this.placed = placeStars(FIELD, w, h, {cam: this._cam(), light});
        for (const s of this.placed) {
            cr.setSourceRGBA(r / 255, g / 255, b / 255, s.a);
            cr.arc(s.x, s.y, s.r, 0, 2 * Math.PI);
            cr.fill();
        }
    }

    _dots(cr, w, h, s) {
        const o = patternOffset(this._cam(), s.step, s.f);
        cr.setSourceRGBA(...s.color);
        for (let x = o.x; x < w + s.step; x += s.step) {
            for (let y = o.y; y < h + s.step; y += s.step) {
                cr.arc(x, y, s.r, 0, 2 * Math.PI);
                cr.fill();
            }
        }
    }

    _paper(cr, w, h, s) {
        const big = s.step * s.major, o = patternOffset(this._cam(), big, s.f);
        cr.setLineWidth(1);
        for (const strong of [false, true]) {
            cr.setSourceRGBA(...(strong ? s.strong : s.minor));
            const step = strong ? big : s.step;
            for (let x = (o.x % step) - step; x < w + step; x += step) {cr.moveTo(Math.round(x) + 0.5, 0); cr.lineTo(Math.round(x) + 0.5, h);}
            for (let y = (o.y % step) - step; y < h + step; y += step) {cr.moveTo(0, Math.round(y) + 0.5); cr.lineTo(w, Math.round(y) + 0.5);}
            cr.stroke();
        }
    }

    // view: the screen's size when the canvas is bigger and slides (the offset is then the actor's translation)
    _contours(cr, w, h, s, view = null) {
        const [vw, vh] = view ?? [w, h], o = patternOffset(this._cam(), vw * 4, s.f);
        const cx = vw * s.cx - o.x * 0.02, cy = vh * s.cy - o.y * 0.02;
        cr.setSourceRGBA(...s.color);
        cr.setLineWidth(1);
        const far = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h)) * 1.3;
        for (let r = s.step; r < far; r += s.step) {
            cr.save();
            cr.translate(cx, cy);
            cr.scale(1.35, 1);
            cr.newSubPath();
            cr.arc(0, 0, r / 1.35, 0, 2 * Math.PI);
            cr.restore();
        }
        cr.stroke();
    }

    _dusk(cr, w, h, s) {
        const g = new Cairo.LinearGradient(0, 0, 0, h * s.end);
        g.addColorStopRGBA(0, ...s.top, 1);
        g.addColorStopRGBA(1, ...s.top, 0);
        cr.setSource(g);
        cr.rectangle(0, 0, w, h * s.end);
        cr.fill();
    }

    // a natural background (lib/scenes.js): its shapes on 640 × 360, scaled to cover the screen; drawn once, still
    _scene(cr, w, h, shapes) {
        const c = cover(w, h);
        cr.save();
        cr.translate(c.x, c.y);
        cr.scale(c.k, c.k);
        for (const s of shapes) {
            let ellipse = null;
            if (s.ellipse) {
                const [cx, cy, rx, ry] = s.ellipse;
                ellipse = [cx, cy, rx, ry];
                cr.save();
                cr.translate(cx, cy);
                cr.scale(rx, ry);
                cr.arc(0, 0, 1, 0, 2 * Math.PI);
            } else if (s.rect) {
                cr.rectangle(-1, -1, 642, 362);
            } else if (s.circle) {
                cr.arc(s.circle[0], s.circle[1], s.circle[2], 0, 2 * Math.PI);
            } else if (s.poly) {
                s.poly.forEach(([x, y], i) => (i ? cr.lineTo(x, y) : cr.moveTo(x, y)));
                cr.closePath();
            }
            const f = s.fill;
            if (Array.isArray(f)) {
                cr.setSourceRGBA(...f);
            } else if (f.radial) {
                const g = new Cairo.RadialGradient(0, 0, 0, 0, 0, 1);
                for (const st of f.stops) g.addColorStopRGBA(...st);
                cr.setSource(g);
            } else {
                const g = new Cairo.LinearGradient(...f.linear);
                for (const st of f.stops) g.addColorStopRGBA(...st);
                cr.setSource(g);
            }
            cr.fill();
            if (ellipse) cr.restore();
        }
        cr.restore();
    }

    _horizon(cr, w, h, s) {
        cr.save();
        cr.translate(w / 2, h * s.cy);
        cr.scale(w * s.rx, h * s.ry);
        const g = new Cairo.RadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStopRGBA(0, ...s.glow, 1);
        g.addColorStopRGBA(1, ...s.glow, 0);
        cr.setSource(g);
        cr.arc(0, 0, 1, 0, 2 * Math.PI);
        cr.fill();
        cr.restore();
    }
});
