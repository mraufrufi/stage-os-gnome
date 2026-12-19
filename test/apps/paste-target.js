// A tiny GTK 4 app for the tools tests, run inside the headless session only.
//   gjs -m paste-target.js entry <file>        a window "Paste target" with an entry; its text is written to <file>
//                                              on every change (what a picker typed into it)
//   gjs -m paste-target.js copy <text>         copies <text> as an app does, then waits to be closed
//   gjs -m paste-target.js copy-secret <text>  copies <text> the way a password manager does (with KDE's hint)
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';

const [mode, arg] = ARGV;
const app = new Gtk.Application({application_id: 'com.invoxity.PasteTarget', flags: Gio.ApplicationFlags.NON_UNIQUE});

app.connect('activate', () => {
    const win = new Gtk.ApplicationWindow({application: app, title: mode === 'entry' ? 'Paste target' : 'Copier',
        default_width: 480, default_height: 120});
    const entry = new Gtk.Entry({hexpand: true, margin_top: 24, margin_start: 24, margin_end: 24});
    win.set_child(entry);
    win.present();
    if (mode === 'entry') {
        entry.connect('changed', () => GLib.file_set_contents(arg, entry.get_text()));
        entry.grab_focus();
        return;
    }
    // copy once the window has the keyboard (a Wayland app may only set the clipboard while focused)
    entry.set_text(arg);
    const copy = () => {
        const bytes = t => new GLib.Bytes(new TextEncoder().encode(t));
        const parts = [Gdk.ContentProvider.new_for_bytes('text/plain;charset=utf-8', bytes(arg))];
        if (mode === 'copy-secret') {
            for (const hint of ['x-kde-passwordManagerHint', 'application/x-kde-passwordManagerHint'])
                parts.push(Gdk.ContentProvider.new_for_bytes(hint, bytes('secret')));
        }
        win.get_clipboard().set_content(Gdk.ContentProvider.new_union(parts));
    };
    if (win.is_active) copy();
    else {
        const id = win.connect('notify::is-active', () => {
            if (!win.is_active) return;
            win.disconnect(id);
            copy();
        });
    }
});
app.run([]);
