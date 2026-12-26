// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The drives button: one icon beside the ask bar's time, only while a removable drive is mounted, gone when the
// last one is unplugged. No name on the bar (22 Dec 2026, the user: "dont show usbdrive here just show icone"); its
// panel lists every drive the way Other extensions lists extensions ("for drive create like extension"): each
// drive's own icon, its name and free space, a click opens it in Files, the button at the end ejects it safely.
// The drives are GIO's own (Gio.VolumeMonitor: udisks2 through gvfs); Stage OS only asks it to eject.
import Clutter from 'gi://Clutter';
import {showOsd} from '../compat.js';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {bytesText, chipMounts} from '../lib/apps.js';
import {guard} from '../lib/guard.js';
import {_, fmt} from '../lib/i18n.js';

const removable = m => {
    try {
        const d = m.get_drive?.() ?? m.get_volume?.()?.get_drive?.() ?? null;
        return !!(d?.is_removable?.() || d?.is_media_removable?.());
    } catch {
        return false;
    }
};

export const DriveRow = GObject.registerClass(
class StageDriveRow extends PopupMenu.PopupBaseMenuItem {
    _init(devices, mount) {
        super._init({style_class: 'stage-drive-item'});
        this._devices = devices;
        this.mount = mount;
        let gicon = null;
        try {
            gicon = mount.get_symbolic_icon?.() ?? null;
        } catch {}
        // (an icon_name given beside a gicon, even null, would clear it)
        this.add_child(new St.Bin({style_class: 'stage-drive-icons', y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({gicon: gicon ?? Gio.ThemedIcon.new('media-removable-symbolic'), style_class: 'stage-drive-icon'})}));
        const text = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this.nameLabel = new St.Label({text: mount.get_name(), style_class: 'stage-drive-name'});
        this.freeLabel = new St.Label({text: '', style_class: 'stage-drive-free'});
        text.add_child(this.nameLabel);
        text.add_child(this.freeLabel);
        this.add_child(text);
        this.label_actor = this.nameLabel;
        this.ejectButton = new St.Button({style_class: 'stage-drive-eject', can_focus: true, reactive: true,
            accessible_name: fmt(_('Eject {name} safely'), {name: mount.get_name()}), y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({icon_name: 'media-eject-symbolic', style_class: 'stage-drive-eject-icon'})});
        this.ejectButton.connect('clicked', guard('apps/devices', () => {
            this._getTopMenu?.()?.close();
            devices.eject(mount);
        }));
        this.add_child(this.ejectButton);
        this.connect('activate', guard('apps/devices', () => devices.open(mount)));
        this.sync();
    }

    sync() {
        const free = this._devices.freeText(this.mount);
        this.freeLabel.text = free;
        this.freeLabel.visible = !!free;
        this.accessible_name = [fmt(_('Open {name} in Files'), {name: this.mount.get_name()}), free].filter(Boolean).join(', ');
    }
});

export const DrivesButton = GObject.registerClass(
class StageDrivesButton extends PanelMenu.Button {
    _init() {
        super._init(0.5, _('Drives'), false);
        this.add_style_class_name('stage-device-chip');
        this.icon = new St.Icon({icon_name: 'media-removable-symbolic', style_class: 'system-status-icon stage-device-icon'});
        this.add_child(this.icon);
        this.menu.box.add_style_class_name('stage-drive-pop');
        this.headLabel = new St.Label({text: _('Drives'), style_class: 'stage-drive-head'});
        this.menu.box.add_child(this.headLabel);
        this.list = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this.list);
        this.footLabel = new St.Label({text: _('Click a drive to open it in Files'), style_class: 'stage-drive-foot'});
        this.menu.box.add_child(this.footLabel);
    }
});

export class Devices {
    constructor() {
        this.button = null;       // one for all drives, only while there is one
        this.rows = new Map();    // the mount's root uri -> DriveRow in its panel
        this._n = 0;
        // what a drive does outside the shell: replaceable by the tests
        this.opener = uri => Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
        this.ejector = mount => this._eject(mount);
        this.said = null;
    }

    enable() {
        this._source = Gio.VolumeMonitor.get();
        const sync = () => this.sync();
        this._source.connectObject('mount-added', guard('apps/devices', sync), 'mount-removed', guard('apps/devices', sync), 'mount-changed', guard('apps/devices', sync), this);
        this.sync();
    }

    // for the tests: another source of mounts (an object with get_mounts(); call sync() after a change)
    useSource(src) {
        this._source?.disconnectObject?.(this);
        this._source = src;
        this.sync();
    }

    sync() {
        let mounts = [];
        try {
            mounts = this._source.get_mounts();
        } catch {}
        const info = mounts.map(m => {
            try {
                return {m, name: m.get_name(), removable: removable(m), canEject: m.can_eject(), canUnmount: m.can_unmount(),
                    shadowed: m.is_shadowed?.() ?? false, key: m.get_root().get_uri()};
            } catch {
                return null;
            }
        }).filter(Boolean);
        const want = new Map(chipMounts(info).map(x => [x.key, x.m]));
        for (const [key, row] of [...this.rows]) {
            if (!want.has(key)) {
                row.destroy();
                this.rows.delete(key);
            }
        }
        if (!want.size) {
            this._dropButton();
            return;
        }
        if (!this.button) {
            const button = this.button = new DrivesButton();
            // beside the time (Now's pill stays last: the takeover keeps it there)
            const right = Main.panel._rightBox;
            Main.panel.addToStatusArea(`stage-drives-${++this._n}`, button, Math.max(0, right.get_n_children() - 1), 'right');
            button.menu.connect('open-state-changed', guard('apps/devices', (m, open) => {
                if (open) for (const row of this.rows.values()) row.sync();
            }));
            button.connect('destroy', guard('apps/devices', () => {
                if (this.button !== button) return;
                this.button = null;
                this.rows.clear();
            }));
        }
        for (const [key, m] of want) {
            if (this.rows.has(key)) continue;
            const row = new DriveRow(this, m);
            this.rows.set(key, row);
            this.button.list.addMenuItem(row);
        }
        const names = [...this.rows.values()].map(r => r.mount.get_name());
        this.button.accessible_name = fmt(_('Drives: {names}'), {names: names.join(', ')});
        // one drive: its own icon on the bar; several: the general one
        let gicon = null;
        if (this.rows.size === 1) {
            try {
                gicon = [...this.rows.values()][0].mount.get_symbolic_icon?.() ?? null;
            } catch {}
        }
        this.button.icon.gicon = gicon ?? Gio.ThemedIcon.new('media-removable-symbolic');
    }

    _dropButton() {
        const button = this.button;
        this.button = null;
        this.rows.clear();
        button?.destroy();
    }
    freeText(mount) {
        try {
            const info = mount.get_root().query_filesystem_info('filesystem::free', null);
            const free = Number(info.get_attribute_uint64('filesystem::free'));
            return free ? fmt(_('{size} free'), {size: bytesText(free)}) : '';
        } catch {
            return '';
        }
    }

    open(mount) {
        try {
            this.opener(mount.get_root().get_uri());
        } catch (e) {
            console.warn(`stage-world: opening a drive: ${e.message}`);
        }
    }

    eject(mount) {
        Promise.resolve(this.ejector(mount)).then(ok => {
            if (ok === false) return;
            this.said = fmt(_('{name} can be unplugged'), {name: mount.get_name()});
            const icon = Gio.ThemedIcon.new('media-eject-symbolic');
            showOsd(icon, this.said);
        }).catch(e => {
            this.said = fmt(_('{name} is still in use: {reason}'), {name: mount.get_name(), reason: e.message});
            Main.notify(fmt(_('{name} was not ejected'), {name: mount.get_name()}), e.message);
        });
    }

    _eject(mount) {
        const op = new Gio.MountOperation();
        const how = mount.can_eject() ? 'eject_with_operation' : 'unmount_with_operation';
        const finish = how === 'eject_with_operation' ? 'eject_with_operation_finish' : 'unmount_with_operation_finish';
        return new Promise((resolve, reject) => {
            mount[how](Gio.MountUnmountFlags.NONE, op, null, (m, res) => {
                try {
                    resolve(m[finish](res));
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    destroy() {
        this._source?.disconnectObject?.(this);
        this._source = null;
        this._dropButton();
    }

    // for the tests
    get shown() {
        const b = this.button;
        if (!b) return null;
        return {inBar: b.container.get_parent() === Main.panel._rightBox, visible: b.container.visible,
            name: b.accessible_name, labels: b.get_children().filter(c => c instanceof St.Label).length,
            drives: [...this.rows.values()].map(r => ({name: r.nameLabel.text, free: r.freeLabel.text}))};
    }
}
