// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// The Stage's own viewer in a borderless Stage OS window: documents, PDFs, pictures, galleries, videos and the
// memory map, exactly as the Stage shows them (its viewer-only page), not rebuilt. Only a Stage on this computer.
// The page closes the window when its viewer closes; Esc closes it too.
//
// gjs -m app.js <url>   (Stage OS starts it: stage/viewer.js)
import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk?version=3.0';
import Gtk from 'gi://Gtk?version=3.0';
import WebKit from 'gi://WebKit2?version=4.1';
import Gettext from 'gettext';
import {BRIDGE_SCRIPT, goLine, readBridgeMessage} from '../lib/viewerbridge.js';
import {DOMAIN, _, fmt, setLanguage, useGettext} from '../lib/i18n.js';

// Its words in GNOME's language: this is a process of its own, so it binds the extension's catalogues itself
// (locale/<lang>/LC_MESSAGES/stage-world.mo in the extension's folder, the parent of this file's)
try {
    const extDir = GLib.path_get_dirname(GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]));
    Gettext.bindtextdomain(DOMAIN, GLib.build_filenamev([extDir, 'locale']));
    useGettext(GLib);
    setLanguage(GLib.get_language_names()[0]);
} catch (e) {
    printerr(`stage-os-viewer: no translations: ${e.message}`);
}

function stageOsVersion() {
    try {
        const path = GLib.build_filenamev([GLib.path_get_dirname(GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0])), 'metadata.json']);
        const meta = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]));
        const v = String(meta['version-name'] ?? meta.version ?? '');
        return /^[0-9A-Za-z.+-]{1,40}$/.test(v) ? v : '0';
    } catch {
        return '0';
    }
}

const url = ARGV[0] ?? '';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url)) {
    printerr(`stage-os-viewer: not a Stage on this computer: ${url}`);
    imports.system.exit(2);
}
// Now playing: a video gets its own window, the
// player, 16:9 with the Stage's controls under it; Stage OS puts it in the world as the place "Now playing" and the
// lens flies into it. It keeps playing while the user works elsewhere. Other things open in the viewer, which a new view
// replaces.
const PLAYER = GLib.getenv('STAGE_VIEWER_MODE') === 'player';
const PLAYER_CHROME = 130;
GLib.set_prgname(PLAYER ? 'stage-os-player' : 'stage-os-viewer');
// Translators: the names of Stage OS's player window (a video) and of its viewer window (documents, pictures)
GLib.set_application_name(PLAYER ? _('Now playing') : _('Stage viewer'));
Gtk.init(null);

const win = new Gtk.Window({title: PLAYER ? _('Now playing') : _('Stage viewer'), decorated: false});
const screen = Gdk.Screen.get_default();
const mon = screen.get_display().get_primary_monitor()?.get_workarea();
if (PLAYER) {
    // the video at 16:9, about two thirds of the screen wide, with the Stage viewer's title row (about 44 px) above
    // and its bar of controls (about 80 px) under it
    const w = Math.round(Math.min(1280, (mon?.width ?? 1920) * 0.62));
    win.set_default_size(w, Math.round(w * 9 / 16) + PLAYER_CHROME);
    win.set_icon_name('video-x-generic');
} else if (mon) win.set_default_size(Math.round(mon.width * 0.9), Math.round(mon.height * 0.9));
else win.set_default_size(1600, 960);
win.set_position(Gtk.WindowPosition.CENTER);

const ctx = WebKit.WebContext.new_ephemeral();
// the page's window.close() (its viewer closed) closes this window: WebKit lets a page close only windows a script
// opened, so close() reaches the window through a message instead
const content = new WebKit.UserContentManager();
const theme = GLib.getenv('STAGE_VIEWER_THEME');
if (theme === 'light' || theme === 'dark') content.add_script(new WebKit.UserScript(
    `try { localStorage.setItem('theme', ${JSON.stringify(theme)}); } catch {}`,
    WebKit.UserContentInjectedFrames.TOP_FRAME, WebKit.UserScriptInjectionTime.START, null, null));
// window.stageOS (the Stage contract's host bridge, lib/viewerbridge.js): go(target) makes Stage OS fly there (the
// window closes, Stage OS reads the line it prints), close() closes the window, openExternal(url) opens the web
// address in the default browser
content.register_script_message_handler('stageos');
content.connect('script-message-received::stageos', (_m, result) => {
    let raw = null;
    try {
        raw = result?.get_js_value ? result.get_js_value().to_string() : result?.to_string?.();
    } catch {}
    const m = readBridgeMessage(raw);
    if (!m) return;
    if (m.kind === 'open') {
        Gtk.show_uri_on_window(win, m.url, Gdk.CURRENT_TIME);
        return;
    }
    if (m.kind === 'go') print(goLine(m.target));
    win.destroy();
});
content.add_script(new WebKit.UserScript(BRIDGE_SCRIPT,
    WebKit.UserContentInjectedFrames.TOP_FRAME, WebKit.UserScriptInjectionTime.START, null, null));
// Reuse the Stage's v4 map with its existing read-only zone/search API; no Stage files need changing.
content.add_script(new WebKit.UserScript(`(() => {
    const q = new URLSearchParams(location.search);
    const zone = q.get('memory-zone'), words = q.get('memory-words');
    if (!zone && !words) return;
    let tries = 0;
    const timer = setInterval(() => {
        if (++tries > 100) {clearInterval(timer); return;}
        if (!window.MemoryMap?.open) return;
        clearInterval(timer);
        setTimeout(() => window.MemoryMap.open(zone ? {zone} : {words}), 300);
    }, 100);
})();`, WebKit.UserContentInjectedFrames.TOP_FRAME, WebKit.UserScriptInjectionTime.END, null, null));
const view = new WebKit.WebView({web_context: ctx, user_content_manager: content});
const settings = view.get_settings();
settings.enable_developer_extras = false;
// the Stage shows its page only to Stage OS (18 Dec: Mantiq has one way in, the GNOME extension): "StageOS/<version>"
// in the user agent, the version from this extension's metadata.json
settings.set_user_agent_with_application_details('StageOS', stageOsVersion());
// nothing but this Stage: any other address opens in the browser instead
view.connect('decide-policy', (v, decision, type) => {
    if (type !== WebKit.PolicyDecisionType.NAVIGATION_ACTION && type !== WebKit.PolicyDecisionType.NEW_WINDOW_ACTION) return false;
    const to = decision.get_navigation_action().get_request().get_uri();
    const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(to) || to.startsWith('about:');
    if (local && type === WebKit.PolicyDecisionType.NAVIGATION_ACTION) return false;
    decision.ignore();
    if (!local) Gtk.show_uri_on_window(win, to, Gdk.CURRENT_TIME);
    return true;
});
view.connect('close', () => win.destroy());
// the player names what plays (Alt+Tab, the strip's tooltip): "Now playing · <the video's title>"
if (PLAYER) view.connect('notify::title', () => {
    const t = (view.get_title() || '').trim();
    // Translators: the player window's title; {title} is the video's title
    win.set_title(t && t !== 'Stage' ? fmt(_('Now playing · {title}'), {title: t}) : _('Now playing'));
});
// failures only (no addresses or titles of what loads fine)
view.connect('web-process-terminated', (v, r) => printerr(`stage viewer: the page's process ended (${r})`));
view.connect('load-failed', (v, e, uri, err) => printerr(`stage viewer: a page did not load: ${err.message}`));
win.connect('key-press-event', (w, e) => {
    if (e.get_keyval()[1] === Gdk.KEY_Escape) {
        // the page's own Esc first (its viewer closes, then the page closes the window); a second Esc closes it
        if (win._esc) win.destroy();
        win._esc = true;
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => {
            win._esc = false;
            return GLib.SOURCE_REMOVE;
        });
    }
    return false;
});
win.connect('destroy', () => Gtk.main_quit());
win.add(view);
view.load_uri(url);
win.show_all();
Gtk.main();
