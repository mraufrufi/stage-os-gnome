// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Canvas text drawn at the size it has on screen, while its geometry stays in world units.
// The world layer is scaled by the camera (about 0.68 at Home on a 1920 display, up to 4 zoomed in). A plain label
// rasterises its glyphs at the world size, so the GPU then shrinks or stretches them: below 1 thin strokes drop out
// ("Mantiq" read as "Yantiq"), above 1 they blur. Each label here lays its text out at font size × density, where
// density is the label's real on-screen scale, and scales the text back by 1/density. syncTextDensity() updates
// the density when the camera settles.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

// The density steps live in lib/textdensity.js (unit-tested): a few fixed sizes, so the glyph cache stays small.
export {MIN_DENSITY, MAX_DENSITY, quantize} from '../lib/textdensity.js';
import {quantize} from '../lib/textdensity.js';
import {guard} from '../lib/guard.js';
const live = new Set();

// The label's scale on screen: the product of its own and its ancestors' scales, up to and including root.
function screenScale(actor, root) {
    let s = 1;
    for (let a = actor.get_parent(); a; a = a.get_parent()) {
        s *= a.scale_x;
        if (a === root) return s;
    }
    return null;   // not (yet) under root
}


// Re-rasterise every label under root at its present scale. Returns how many changed.
export function syncTextDensity(root, extra = 1) {
    let changed = 0;
    for (const l of live) {
        const s = screenScale(l, root);
        if (s !== null && l.setDensity(s * extra)) changed++;
    }
    return changed;
}

export const ZoomLabel = GObject.registerClass(class StageZoomLabel extends St.Label {
    _init(params = {}) {
        super._init(params);
        this._density = 1;
        this.set_offscreen_redirect(Clutter.OffscreenRedirect.AUTOMATIC_FOR_OPACITY);
        // Unrounded glyph positions make the layout's width scale linearly with density, so lines wrap at the same
        // words at every zoom; rounding each advance to a whole pixel at a small size would move the breaks.
        this.clutter_text.get_pango_context()?.set_round_glyph_positions?.(false);
        live.add(this);
        this.connect('destroy', guard('world/zoom-label', () => live.delete(this)));
    }
    get density() { return this._density; }
    setDensity(d) {
        d = quantize(d);
        if (Math.abs(d / this._density - 1) < 0.02) return false;
        this._density = d;
        this._applyFont();
        this.queue_relayout();
        return true;
    }
    _applyFont() {
        if (!this.get_stage()) return;
        const font = this.get_theme_node().get_font().copy(), size = font.get_size() * this._density;
        if (font.get_size_is_absolute()) font.set_absolute_size(size); else font.set_size(size);
        this.clutter_text.set_font_description(font);
        this.clutter_text.set_scale(1 / this._density, 1 / this._density);
    }
    vfunc_style_changed() {
        super.vfunc_style_changed();
        this._applyFont();
    }
    vfunc_get_preferred_width(forHeight) {
        const d = this._density, node = this.get_theme_node(), h = node.adjust_for_height(forHeight);
        const [min, nat] = this.clutter_text.get_preferred_width(h < 0 ? -1 : h * d);
        return node.adjust_preferred_width(Math.ceil(min / d), Math.ceil(nat / d));
    }
    vfunc_get_preferred_height(forWidth) {
        const d = this._density, node = this.get_theme_node(), w = node.adjust_for_width(forWidth);
        const [min, nat] = this.clutter_text.get_preferred_height(w < 0 ? -1 : w * d);
        return node.adjust_preferred_height(Math.ceil(min / d), Math.ceil(nat / d));
    }
    vfunc_allocate(box) {
        this.set_allocation(box);
        const d = this._density, node = this.get_theme_node(), content = node.get_content_box(box), text = this.clutter_text;
        let x = content.x1, w = content.get_width() * d;
        // Align an unwrapped run using its actual bounds, rather than a wide Pango alignment box: the text gets
        // exactly its natural width, so Pango's own alignment (St sets it from the style) has no room to act. Never
        // set a text property here: that asks GNOME for a new layout while it is laying out, and it warns
        // ("needs an allocation"), 17 Dec.
        if (!text.line_wrap) {
            const align = node.get_text_align();
            if (align === St.TextAlign.CENTER || align === St.TextAlign.RIGHT) {
                const natural = Math.min(w, text.get_preferred_width(-1)[1]);
                x += (w - natural) / d * (align === St.TextAlign.CENTER ? .5 : 1); w = natural;
            }
        }
        text.allocate(new Clutter.ActorBox({x1: x, y1: content.y1, x2: x + w, y2: content.y1 + content.get_height() * d}));
    }
});
