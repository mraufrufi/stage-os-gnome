// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
import St from 'gi://St';
// GNOME 46's physical layout can use one session-wide theme scale. Logical
// layouts already use CSS coordinates; never enlarge them a second time.
export function displayUiRatio(monitor) {
    const theme=St.ThemeContext.get_for_stage(global.stage).scale_factor||1;
    return Math.min(1,(monitor.geometry_scale??1)/theme);
}
