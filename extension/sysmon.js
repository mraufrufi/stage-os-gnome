// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The system monitor (the user, 16 Dec: "add system monitor widget", "add option in setting to put on bar or as card",
// "bar B style"): CPU, memory, disk and network from /proc and /sys, read every 2 s only while something shows them.
// On the bar: CPU with a tiny graph and RAM beside the battery; a click opens the details above. As a card: the
// same details on a card in the world (world/card.js shows it for kind 'sysmon').
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {VERTICAL} from './compat.js';
import {cpuPercent, parseMeminfo, parseNetDev, parseStat, pickTemp, rate, view} from './lib/sysmon.js';
import {guard} from './lib/guard.js';
import {_, fmt} from './lib/i18n.js';

const EVERY_MS = 2000;
const HISTORY = 30;
const decoder = new TextDecoder();
const read = path => {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        return ok ? decoder.decode(bytes) : '';
    } catch {
        return '';
    }
};

// One sampler for the bar and the card: it runs while anyone listens, and stops when nobody does.
class Sampler {
    constructor() {
        this._listeners = new Set();
        this._timer = 0;
        this.cpuHistory = [];
        this.netHistory = [];
        this.now = view({});
        this._zones = null;
    }

    listen(fn) {
        this._listeners.add(fn);
        if (!this._timer) {
            this._sample();
            this._timer = GLib.timeout_add(GLib.PRIORITY_LOW, EVERY_MS, guard('sysmon', () => {
                this._sample();
                return GLib.SOURCE_CONTINUE;
            }));
        }
        fn(this.now);
        return () => {
            this._listeners.delete(fn);
            if (!this._listeners.size && this._timer) {
                GLib.source_remove(this._timer);
                this._timer = 0;
                this._prev = null;
            }
        };
    }

    stop() {
        this._listeners.clear();
        if (this._timer) GLib.source_remove(this._timer);
        this._timer = 0;
        this._prev = null;
    }

    // the thermal zones, found once: their types never change
    _temps() {
        if (!this._zones) {
            this._zones = [];
            for (let i = 0; i < 32; i++) {
                const dir = `/sys/class/thermal/thermal_zone${i}`;
                if (!GLib.file_test(dir, GLib.FileTest.EXISTS)) break;
                this._zones.push({type: read(`${dir}/type`).trim(), path: `${dir}/temp`});
            }
        }
        return pickTemp(this._zones.map(z => ({type: z.type, temp: Number(read(z.path))})));
    }

    _disk() {
        try {
            const info = Gio.File.new_for_path('/').query_filesystem_info('filesystem::size,filesystem::free', null);
            return {size: info.get_attribute_uint64('filesystem::size'), free: info.get_attribute_uint64('filesystem::free')};
        } catch {
            return null;
        }
    }

    _sample() {
        const at = GLib.get_monotonic_time() / 1000;
        const stat = parseStat(read('/proc/stat')), net = parseNetDev(read('/proc/net/dev'));
        const prev = this._prev;
        const s = {
            cpu: prev ? cpuPercent(prev.stat, stat) : 0,
            mem: parseMeminfo(read('/proc/meminfo')),
            disk: this._disk(),
            net: prev ? rate(prev.net, net, at - prev.at) : {rx: 0, tx: 0},
            temp: this._temps(),
        };
        this._prev = {stat, net, at};
        if (prev) {
            this.cpuHistory.push(s.cpu);
            this.netHistory.push(s.net.rx + s.net.tx);
            for (const h of [this.cpuHistory, this.netHistory]) if (h.length > HISTORY) h.splice(0, h.length - HISTORY);
        }
        this.now = view(s);
        for (const fn of [...this._listeners]) {
            try {
                fn(this.now);
            } catch (e) {
                console.warn(`stage-world: system monitor: ${e.message}`);
            }
        }
    }
}

export const sampler = new Sampler();

// a row of thin bars, the newest at the right; values 0..max (max: 100, or the largest seen)
export const Spark = GObject.registerClass(
class StageSysSpark extends St.DrawingArea {
    _init({bars = 16, style_class = 'stage-sys-spark'} = {}) {
        super._init({style_class, y_align: Clutter.ActorAlign.CENTER});
        this._bars = bars;
        this.values = [];
        this.max = 100;
        this.connect('repaint', guard('sysmon', () => {
            const cr = this.get_context();
            const [w, h] = this.get_surface_size();
            const fg = this.get_theme_node().get_foreground_color();
            const n = this._bars, step = w / n, bw = Math.max(1, step - 1.5);
            const vals = this.values.slice(-n), max = this.max === 'auto' ? Math.max(1, ...vals) : this.max;
            for (let i = 0; i < n; i++) {
                const v = vals[vals.length - n + i];
                if (v === undefined) continue;
                const bh = Math.max(1.5, Math.min(h, h * v / max));
                cr.setSourceRGBA(fg.red / 255, fg.green / 255, fg.blue / 255, 0.55 + 0.45 * (i / n));
                cr.rectangle(i * step, h - bh, bw, bh);
                cr.fill();
            }
            cr.$dispose();
        }));
    }

    set(values, max = this.max) {
        this.values = values;
        this.max = max;
        this.queue_repaint();
    }
});

// a small ring filled to a share, the number inside (19 Dec, the user's choice for the bar: CPU and RAM as two rings)
const Ring = GObject.registerClass(
class StageSysRing extends St.Widget {
    _init(name) {
        super._init({style_class: 'stage-sys-ring', layout_manager: new Clutter.BinLayout(), y_align: Clutter.ActorAlign.CENTER,
            accessible_name: name});
        this.value = 0;
        this._arc = new St.DrawingArea({style_class: 'stage-sys-ring-arc', x_expand: true, y_expand: true});
        this._arc.connect('repaint', guard('sysmon', () => {
            const cr = this._arc.get_context();
            const [w, h] = this._arc.get_surface_size();
            const fg = this._arc.get_theme_node().get_foreground_color();
            const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
            const lw = 2.4 * scale, r = Math.min(w, h) / 2 - lw / 2, cx = w / 2, cy = h / 2;
            cr.setLineWidth(lw);
            cr.setSourceRGBA(fg.red / 255, fg.green / 255, fg.blue / 255, 0.18);
            cr.arc(cx, cy, r, 0, 2 * Math.PI);
            cr.stroke();
            const share = Math.max(0, Math.min(1, this.value / 100));
            if (share > 0) {
                cr.setLineCap(1);   // round
                cr.setSourceRGBA(fg.red / 255, fg.green / 255, fg.blue / 255, 1);
                cr.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + share * 2 * Math.PI);
                cr.stroke();
            }
            cr.$dispose();
        }));
        this.label = new St.Label({style_class: 'stage-sys-ring-num', x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        this.label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        this.add_child(this._arc);
        this.add_child(this.label);
    }

    set(value, low = false) {
        this.value = Number.isFinite(value) ? value : 0;
        this.label.text = Number.isFinite(value) ? String(Math.round(value)) : '—';
        if (low) this.add_style_class_name('low'); else this.remove_style_class_name('low');
        this._arc.queue_repaint();
    }
});

// a thin bar filled to a share
const Meter = GObject.registerClass(
class StageSysMeter extends St.Widget {
    _init() {
        super._init({style_class: 'stage-sys-meter', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._fill = new St.Widget({style_class: 'stage-sys-meter-fill'});
        this.add_child(this._fill);
        this._pct = 0;
        this.connect('notify::width', guard('sysmon', () => this._sync()));
    }

    set(pct, low) {
        this._pct = pct ?? 0;
        if (low) this.add_style_class_name('low');
        else this.remove_style_class_name('low');
        this._sync();
    }

    _sync() {
        this._fill.set_size(Math.round(this.width * this._pct / 100), this.height);
    }
});

// The details: CPU (graph, %, temperature), memory, disk and network; live while it is on screen
export const SystemDetails = GObject.registerClass(
class StageSystemDetails extends St.BoxLayout {
    _init({compact = false} = {}) {
        super._init({style_class: `stage-sys-details${compact ? ' compact' : ''}`, ...VERTICAL, x_expand: true});
        const row = (name, graph) => {
            const r = new St.BoxLayout({style_class: 'stage-sys-row', x_expand: true});
            const k = new St.Label({text: name, style_class: 'stage-sys-key', y_align: Clutter.ActorAlign.CENTER});
            const v = new St.Label({style_class: 'stage-sys-value', y_align: Clutter.ActorAlign.CENTER, x_align: Clutter.ActorAlign.END});
            for (const l of [k, v]) l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            r.add_child(k);
            r.add_child(graph);
            r.add_child(v);
            this.add_child(r);
            return {r, v};
        };
        this._cpuSpark = new Spark({bars: 16, style_class: 'stage-sys-spark'});
        this._cpuSpark.x_expand = true;
        // Translators: the system monitor's rows: the processor (CPU), the memory, the disk and the network
        this._cpu = row(_('CPU'), this._cpuSpark);
        this._memMeter = new Meter();
        this._mem = row(_('Memory'), this._memMeter);
        this._diskMeter = new Meter();
        this._disk = row(_('Disk'), this._diskMeter);
        this._netSpark = new Spark({bars: 16, style_class: 'stage-sys-spark'});
        this._netSpark.x_expand = true;
        // Translators: the system monitor's network row; Net is its short form on a small card
        this._net = row(compact ? _('Net') : _('Network'), this._netSpark);
        this.connect('notify::mapped', guard('sysmon', () => this._follow()));
        this.connect('destroy', guard('sysmon', () => {
            this._stop?.();
            this._stop = null;
        }));
    }

    // reads only while it is on screen
    _follow() {
        if (this.mapped && !this._stop) this._stop = sampler.listen(v => this.show(v));
        else if (!this.mapped && this._stop) {
            this._stop();
            this._stop = null;
        }
    }

    show(v) {
        this._cpu.v.text = v.temp !== null ? `${v.cpu}%  ·  ${v.temp} °C` : `${v.cpu}%`;
        this._cpuSpark.set(sampler.cpuHistory, 100);
        this._mem.v.text = v.mem;
        this._memMeter.set(v.memPct, v.memLow);
        this._disk.v.text = v.disk;
        this._diskMeter.set(v.diskPct, v.diskLow);
        for (const [a, low] of [[this._mem.r, v.memLow], [this._disk.r, v.diskLow]]) {
            if (low) a.add_style_class_name('low');
            else a.remove_style_class_name('low');
        }
        this._net.v.text = `↓${v.down}  ↑${v.up}`;
        this._netSpark.set(sampler.netHistory, 'auto');
    }
});

// On the bar (B): CPU with a tiny graph and RAM; a click opens the details above
export const SystemButton = GObject.registerClass(
class StageSystemButton extends PanelMenu.Button {
    _init() {
        super._init(0.5, _('System monitor'), false);
        this.add_style_class_name('stage-sys-button');
        // compact (the user, 19 Dec): CPU and RAM as two small rings, the number inside; the history graph is in the
        // details. _cpu and _ram are the numbers shown in them
        const box = new St.BoxLayout({style_class: 'stage-sys-pill stage-sys-rings', y_align: Clutter.ActorAlign.CENTER});
        this._cpuRing = new Ring(_('CPU'));
        // Translators: the system monitor's ring on the bar: the memory in use (RAM)
        this._ramRing = new Ring(_('RAM'));
        this._cpu = this._cpuRing.label;
        this._ram = this._ramRing.label;
        box.add_child(this._cpuRing);
        box.add_child(this._ramRing);
        this.add_child(box);
        this.menu.box.add_style_class_name('stage-sys-menu');
        const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false, style_class: 'stage-sys-menu-item'});
        this.details = new SystemDetails();
        item.add_child(this.details);
        this.menu.addMenuItem(item);
        this._stop = sampler.listen(v => this.show(v));
        this.connect('destroy', guard('sysmon', () => {
            this._stop?.();
            this._stop = null;
        }));
    }

    show(v) {
        this._cpuRing.set(v.cpu);
        this._ramRing.set(v.memPct ?? NaN, !!v.memLow);
        // Translators: the system monitor on the bar, for screen readers; {cpu} and {memory} are percentages
        this.accessible_name = fmt(_('System: CPU {cpu}%, memory {memory}%. Open for details'), {cpu: v.cpu, memory: v.memPct ?? '—'});
    }
});
