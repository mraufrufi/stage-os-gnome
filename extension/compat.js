// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// St.BoxLayout gained orientation in GNOME 48. Keep the GNOME 46 development VM and the GNOME 50 desktop
// on their native property without patching GNOME's classes.
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import {guard} from './lib/guard.js';

export const VERTICAL = St.BoxLayout.list_properties().some(p => p.name === 'orientation')
    ? {orientation: Clutter.Orientation.VERTICAL}
    : {vertical: true};

export function showOsd(icon, label, level = null, maxLevel = null) {
    const manager = Main.osdWindowManager;
    if (manager.showAll) manager.showAll(icon, label, level, maxLevel);
    else manager.show(-1, icon, label, level, maxLevel);
}

export function activateNotification(notification) {
    if (Number.parseInt(Config.PACKAGE_VERSION, 10) >= 48) {
        notification.activate();
        return;
    }
    // Legacy sources can destroy a notification synchronously from its activated handler. GNOME 46's
    // activate() then reads and destroys that disposed object again. Preserve its signal/resident behavior,
    // and only finish the dismissal when the handler left the notification alive.
    let destroyed = false;
    const id = notification.connect('destroy', guard('compat', () => { destroyed = true; }));
    notification.emit('activated');
    if (!destroyed) {
        notification.disconnect(id);
        if (!notification.resident) notification.destroy();
    }
}
