// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The icons other GNOME extensions put on GNOME's panel, as Stage OS's bar shows them (19 Dec 2026): found in
// Main.panel.statusArea, never GNOME's own items nor Stage OS's. Shared by the bar (split-bar.js) and Settings.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {GNOME_ROLES, pinKey, prettyRole} from '../lib/indicators.js';

const ours = a => (a?.get_style_class_name?.() ?? '').split(/\s+/).some(c => c.startsWith('stage-'));

// the extension's own name when its role is its uuid (most call addToStatusArea(this.uuid, …)), else the button's
// accessible name, else the role made readable
function nameOf(role, indicator) {
    const meta = Main.extensionManager?.lookup?.(role)?.metadata;
    if (meta?.name) return meta.name;
    // an app's tray icon (Ubuntu's app indicators): the app's own title
    const title = indicator._indicator?.title;
    if (typeof title === 'string' && title.trim() && title.length <= 40) return title.trim();
    const a = indicator.accessible_name;
    // (PanelMenu.Button takes its name text as the accessible name: often just the role again)
    if (a && a !== role && !a.includes('@') && a.length <= 32 && !/^(panel )?button$/i.test(a)) return a;
    return prettyRole(role);
}

export function otherIndicators() {
    return Object.entries(Main.panel?.statusArea ?? {})
        .filter(([role, ind]) => ind?.container && !GNOME_ROLES.has(role) && !ours(ind) && !ours(ind.container)
            && !ind.container.get_children().some(ours))
        .map(([role, ind]) => {
            const id = ind._indicator?.id;
            return {role, key: pinKey(role, typeof id === 'string' && id ? id : null), indicator: ind, container: ind.container, name: nameOf(role, ind)};
        });
}
