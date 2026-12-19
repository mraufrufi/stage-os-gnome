// Test-only: turns on GNOME Shell's unsafe mode so test scripts can call org.gnome.Shell.Eval and
// org.gnome.Shell.Screenshot over the private bus of the headless session (tools/nested.sh).
import GLib from 'gi://GLib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

export default class StageTestDriver extends Extension {
    enable() {
        global.context.unsafe_mode = true;
        console.log(`stage-test-driver: unsafe mode ${global.context.unsafe_mode}`);
        // the shell's "unsafe mode" banner would sit on every screenshot
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            for (const n of [...MessageTray.getSystemSource().notifications]) n.destroy();
            return GLib.SOURCE_REMOVE;
        });
    }

    disable() { global.context.unsafe_mode = false; }
}
