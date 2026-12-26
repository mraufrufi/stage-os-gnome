// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Per-app volume, without GNOME: which of the sound server's playback streams are apps to set, their names, and
// levels. Pure: no GNOME imports, tested in test/unit.
import {_} from './i18n.js';

// Not apps to set: the event sounds, the shell itself and the sound settings' own test streams.
export const SKIP_APPS = ['org.gnome.VolumeControl', 'org.PulseAudio.pavucontrol', 'org.gnome.Shell', 'gnome-shell',
    'org.gnome.Settings'];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// streams: [{id, appId, name, description, icon, volume, muted, event}] (the mixer's sink inputs, read out)
// max: the mixer's 100 % volume. -> [{id, name, sub, icon, level 0..1, muted}] by name
export function appStreams(streams, max) {
    const out = [];
    for (const s of streams ?? []) {
        if (!s || s.event || SKIP_APPS.includes(s.appId)) continue;
        const name = (s.name || s.description || _('An app')).trim();
        const desc = (s.description || '').trim();
        out.push({id: s.id, name, sub: desc && desc !== name ? desc : '', icon: s.icon || 'audio-x-generic-symbolic',
            level: max > 0 ? clamp(s.volume / max, 0, 1) : 0, muted: !!s.muted});
    }
    return out.sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
}

// a slider's 0..1 to the mixer's volume
export const toVolume = (level, max) => Math.round(clamp(level, 0, 1) * max);
