// Private native input/dialog fixture. All files live in the isolated test session.
import Gtk from 'gi://Gtk?version=4.0';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
const [file,title='Place editor',applicationId='com.invoxity.PlaceApp']=ARGV;
const app=new Gtk.Application({application_id:applicationId,flags:Gio.ApplicationFlags.NON_UNIQUE});
app.connect('activate',()=>{
    const win=new Gtk.ApplicationWindow({application:app,title,default_width:640,default_height:380});
    const entry=new Gtk.Entry({margin_top:28,margin_start:28,margin_end:28,margin_bottom:28});
    entry.connect('changed',()=>GLib.file_set_contents(file,entry.get_text()));
    win.set_child(entry); win.present(); entry.grab_focus();
    let made=false;
    GLib.timeout_add(GLib.PRIORITY_DEFAULT,100,()=>{
        if(made||!GLib.file_test(file+'.dialog',GLib.FileTest.EXISTS)) return GLib.SOURCE_CONTINUE;
        made=true;
        const dialog=new Gtk.Window({application:app,title:'Place dialog',transient_for:win,modal:true,
            resizable:false,default_width:340,default_height:140});
        const field=new Gtk.Entry({margin_top:24,margin_start:24,margin_end:24,margin_bottom:24});
        field.connect('changed',()=>GLib.file_set_contents(file+'.dialog-text',field.get_text()));
        dialog.set_child(field); dialog.present(); field.grab_focus();
        return GLib.SOURCE_REMOVE;
    });
});
app.run([]);
