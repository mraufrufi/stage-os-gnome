// A tiny MPRIS media player for the private test session: one track, Play/Pause, Next, Previous, Raise. Every call
// is appended to the file given as the first argument, so a test can see what Stage OS asked for.
// gjs -m mpris-player.js <log file>
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const log = ARGV[0];
const record = what => {
    const f = Gio.File.new_for_path(log);
    const out = f.append_to(Gio.FileCreateFlags.NONE, null);
    out.write_all(new TextEncoder().encode(`${what}\n`), null);
    out.close(null);
};

const ROOT = `<node><interface name="org.mpris.MediaPlayer2">
  <method name="Raise"/><method name="Quit"/>
  <property name="CanRaise" type="b" access="read"/><property name="CanQuit" type="b" access="read"/>
  <property name="HasTrackList" type="b" access="read"/><property name="Identity" type="s" access="read"/>
  <property name="DesktopEntry" type="s" access="read"/>
  <property name="SupportedUriSchemes" type="as" access="read"/><property name="SupportedMimeTypes" type="as" access="read"/>
</interface></node>`;
const PLAYER = `<node><interface name="org.mpris.MediaPlayer2.Player">
  <method name="Next"/><method name="Previous"/><method name="Pause"/><method name="PlayPause"/><method name="Stop"/><method name="Play"/>
  <property name="PlaybackStatus" type="s" access="read"/><property name="Metadata" type="a{sv}" access="read"/>
  <property name="CanGoNext" type="b" access="read"/><property name="CanGoPrevious" type="b" access="read"/>
  <property name="CanPlay" type="b" access="read"/><property name="CanPause" type="b" access="read"/>
  <property name="CanControl" type="b" access="read"/>
</interface></node>`;

let status = 'Paused';
const root = {
    Raise() {record('Raise');}, Quit() {record('Quit');},
    get CanRaise() {return true;}, get CanQuit() {return false;}, get HasTrackList() {return false;},
    get Identity() {return 'Stage Test Player';}, get DesktopEntry() {return '';},
    get SupportedUriSchemes() {return [];}, get SupportedMimeTypes() {return [];},
};
let playerObj;
const setStatus = s => {
    status = s;
    playerObj.emit_property_changed('PlaybackStatus', new GLib.Variant('s', s));
    playerObj.flush();
};
const player = {
    Next() {record('Next');}, Previous() {record('Previous');}, Stop() {record('Stop'); setStatus('Stopped');},
    Pause() {record('Pause'); setStatus('Paused');}, Play() {record('Play'); setStatus('Playing');},
    PlayPause() {record('PlayPause'); setStatus(status === 'Playing' ? 'Paused' : 'Playing');},
    get PlaybackStatus() {return status;},
    get Metadata() {
        return {'mpris:trackid': new GLib.Variant('o', '/org/stage/track/1'), 'xesam:title': new GLib.Variant('s', 'Lahore traffic news'),
            'xesam:artist': new GLib.Variant('as', ['City FM 89'])};
    },
    get CanGoNext() {return true;}, get CanGoPrevious() {return false;}, get CanPlay() {return true;},
    get CanPause() {return true;}, get CanControl() {return true;},
};
const rootObj = Gio.DBusExportedObject.wrapJSObject(ROOT, root);
playerObj = Gio.DBusExportedObject.wrapJSObject(PLAYER, player);
rootObj.export(Gio.DBus.session, '/org/mpris/MediaPlayer2');
playerObj.export(Gio.DBus.session, '/org/mpris/MediaPlayer2');
Gio.bus_own_name(Gio.BusType.SESSION, 'org.mpris.MediaPlayer2.stagetest', Gio.BusNameOwnerFlags.NONE, null, null, null);
new GLib.MainLoop(null, false).run();
