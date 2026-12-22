// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The device chip: beside the ask bar's time, only while a removable
// drive is mounted, gone when it is unplugged. Its menu: the drive and its free space, Open in Files, Eject safely.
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

const removable = m => {
    try {
        const d = m.get_drive?.() ?? m.get_volume?.()?.get_drive?.() ?? null;
        return !!(d?.is_removable?.() || d?.is_media_removable?.());
    } catch {
        return false;
    }
};

export const DeviceChip = GObject.registerClass(
class StageDeviceChip extends PanelMenu.Button {
    _init(devices, mount) {
        super._init(0.5, mount.get_name(), false);
        this.add_style_class_name('stage-device-chip');
        this._devices = devices;
        this.mount = mount;
        const box = new St.BoxLayout({style_class: 'stage-device-box', y_align: Clutter.ActorAlign.CENTER});
        let gicon = null;
        try {
            gicon = mount.get_symbolic_icon?.() ?? null;
        } catch {}
        // (an icon_name given beside a gicon, even null, would clear it)
        box.add_child(new St.Icon({gicon: gicon ?? Gio.ThemedIcon.new('media-removable-symbolic'),
            style_class: 'system-status-icon stage-device-icon'}));
        this.nameLabel = new St.Label({text: mount.get_name(), style_class: 'stage-device-name',
            y_align: Clutter.ActorAlign.CENTER});
        box.add_child(this.nameLabel);
        this.add_child(box);
        this.head = new PopupMenu.PopupMenuItem('', {reactive: false, style_class: 'stage-device-head'});
        this.menu.addMenuItem(this.head);
        this.openItem = this.menu.addAction('Open in Files', () => devices.open(mount));
        this.ejectItem = this.menu.addAction('Eject safely', () => devices.eject(mount));
        this.menu.connect('open-state-changed', guard('apps/devices', (m, open) => open && this.sync()));
        this.sync();
    }

    sync() {
        this.head.label.text = [this.mount.get_name(), this._devices.freeText(this.mount)].filter(Boolean).join(' · ');
    }
});

export class Devices {
    constructor() {
        this.chips = new Map();   // the mount's root uri -> DeviceChip
        this._n = 0;
        // what the chip does outside the shell: replaceable by the tests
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
        for (const [key, chip] of [...this.chips]) {
            if (!want.has(key)) {
                chip.destroy();
                this.chips.delete(key);
            }
        }
        for (const [key, m] of want) {
            if (this.chips.has(key)) continue;
            const chip = new DeviceChip(this, m);
            this.chips.set(key, chip);
            // beside the time (Now's pill stays last: the takeover keeps it there)
            const right = Main.panel._rightBox;
            Main.panel.addToStatusArea(`stage-device-${++this._n}`, chip, Math.max(0, right.get_n_children() - 1), 'right');
            chip.connect('destroy', guard('apps/devices', () => {
                if (this.chips.get(key) === chip) this.chips.delete(key);
            }));
        }
    }

    freeText(mount) {
        try {
            const info = mount.get_root().query_filesystem_info('filesystem::free', null);
            const free = Number(info.get_attribute_uint64('filesystem::free'));
            return free ? `${bytesText(free)} free` : '';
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
            this.said = `${mount.get_name()} can be unplugged`;
            const icon = Gio.ThemedIcon.new('media-eject-symbolic');
            showOsd(icon, this.said);
        }).catch(e => {
            this.said = `${mount.get_name()} is still in use: ${e.message}`;
            Main.notify(`${mount.get_name()} was not ejected`, e.message);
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
        for (const chip of this.chips.values()) chip.destroy();
        this.chips.clear();
    }

    // for the tests
    get shown() {
        return [...this.chips.values()].map(c => ({name: c.nameLabel.text, head: c.head.label.text,
            inBar: c.container.get_parent() === Main.panel._rightBox, visible: c.container.visible}));
    }
}
