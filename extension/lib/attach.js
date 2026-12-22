// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Pictures for Mantiq, without GNOME: the Stage page's names and wording (stage/public/js/app.js addFiles and
// submit). Pure: tested in test/unit.

export const EXT = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif'};

// The page's name for a pasted image: pasted-HHMMSS.png (the time in UTC, as the page's toISOString gives it)
export function pastedName(mime = 'image/png', now = new Date()) {
    const t = now.toISOString().slice(11, 19).replace(/:/g, '');
    return `pasted-${t}.${EXT[mime] ?? 'png'}`;
}

// The question as the page sends it with files: "Take a look at this." when there are no words
export function withFiles(text, paths) {
    if (!paths.length) return text;
    return `${String(text ?? '').trim() || 'Take a look at this.'}\n\n[Attached files: ${paths.join(', ')}]`;
}

