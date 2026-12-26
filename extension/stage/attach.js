// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Pictures for Mantiq from Stage OS, as the Stage's page attaches them (stage/public/js/app.js addFiles and submit):
// each one goes to the Stage's /upload (raw bytes, ?name=), and the question carries "[Attached files: <paths>]".
// From the clipboard (an image pasted with Ctrl+V; GNOME's Print Screen copies one) or the newest screenshot.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import St from 'gi://St';

import {pastedName, withFiles} from '../lib/attach.js';
import {_} from '../lib/i18n.js';

export {withFiles};

Gio._promisify(Gio.File.prototype, 'load_contents_async');
Gio._promisify(Gio.File.prototype, 'enumerate_children_async');
Gio._promisify(Gio.FileEnumerator.prototype, 'next_files_async');

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export class Attachments {
    constructor(client) {
        this._client = client;
        this.list = [];          // [{path, name, file}] (file: a local copy for the thumbnail)
        this.onChanged = () => {};
        this._dir = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'stage-os-attach']);
        // where the screenshots are (GNOME's Print Screen saves them there); the tests give their own
        this.screenshots = GLib.build_filenamev([GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) ??
            GLib.build_filenamev([GLib.get_home_dir(), 'Pictures']), 'Screenshots']);
    }

    get paths() {
        return this.list.map(a => a.path);
    }

    // the clipboard's image type, or null
    clipboardImage() {
        const types = global.display.get_selection().get_mimetypes(Meta.SelectionType.SELECTION_CLIPBOARD);
        return IMAGE_TYPES.find(t => types.includes(t)) ?? null;
    }

    // Attaches the clipboard's image; false when there is none
    pasteImage() {
        const mime = this.clipboardImage();
        if (!mime) return Promise.resolve(false);
        return new Promise(resolve => {
            St.Clipboard.get_default().get_content(St.ClipboardType.CLIPBOARD, mime, (c, bytes) => {
                const data = bytes?.get_data?.() ?? null;
                if (!data?.length) {
                    resolve(false);
                    return;
                }
                this.add(pastedName(mime), data).then(resolve, () => resolve(false));
            });
        });
    }

    // The newest picture in the screenshots folder: {name, path} or null
    async lastScreenshot() {
        const dir = Gio.File.new_for_path(this.screenshots);
        let best = null;
        try {
            const en = await dir.enumerate_children_async('standard::name,standard::content-type,time::modified',
                Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, null);
            for (;;) {
                const infos = await en.next_files_async(64, GLib.PRIORITY_DEFAULT, null);
                if (!infos.length) break;
                for (const i of infos) {
                    if (!/^image\//.test(i.get_content_type() ?? '') && !/\.(png|jpe?g|webp|gif)$/i.test(i.get_name())) continue;
                    const t = i.get_attribute_uint64('time::modified');
                    if (!best || t > best.t) best = {t, name: i.get_name()};
                }
            }
        } catch {
            return null;
        }
        return best ? {name: best.name, path: GLib.build_filenamev([this.screenshots, best.name])} : null;
    }

    async attachLastScreenshot() {
        const s = await this.lastScreenshot();
        if (!s) return false;
        const [bytes] = await Gio.File.new_for_path(s.path).load_contents_async(null);
        return this.add(s.name, bytes);
    }

    // A file chosen by the user (GNOME's file chooser through zenity, as an app would show it): attached; false when
    // he closes it without one. The tests give their own chooser.
    async pickFile() {
        const path = this.chooser ? await this.chooser() : await new Promise(resolve => {
            try {
                // Translators: the title of the file chooser that picks a file to send to Mantiq
                const p = Gio.Subprocess.new(['zenity', '--file-selection', '--title=' + _('Attach for Mantiq')],
                    Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
                p.communicate_utf8_async(null, null, (proc, res) => {
                    try {
                        const [, out] = proc.communicate_utf8_finish(res);
                        resolve(proc.get_successful() ? out.trim() : null);
                    } catch {
                        resolve(null);
                    }
                });
            } catch {
                resolve(null);
            }
        });
        if (!path) return false;
        const file = Gio.File.new_for_path(path);
        const [bytes] = await file.load_contents_async(null);
        return this.add(file.get_basename(), bytes);
    }

    // Uploads a file to the Stage as its page does; keeps a local copy for the thumbnail
    async add(name, bytes) {
        const r = await this._client.postBytes(`/upload?name=${encodeURIComponent(name)}`, bytes);
        if (!r?.path) throw new Error(r?.error ?? 'the Stage did not take it');
        GLib.mkdir_with_parents(this._dir, 0o700);
        const file = GLib.build_filenamev([this._dir, `${GLib.get_monotonic_time()}-${name.replace(/[^\w.-]/g, '_')}`]);
        GLib.file_set_contents(file, bytes);
        this.list.push({path: r.path, name: r.name ?? name, file});
        this.onChanged();
        return true;
    }

    remove(i) {
        const [a] = this.list.splice(i, 1);
        if (a) GLib.unlink(a.file);
        this.onChanged();
    }

    // the files go with a question: their paths, and the list empties
    take() {
        const paths = this.paths;
        for (const a of this.list) GLib.unlink(a.file);
        this.list = [];
        this.onChanged();
        return paths;
    }

    destroy() {
        for (const a of this.list) GLib.unlink(a.file);
        this.list = [];
    }
}
