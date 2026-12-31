// Downloads that never block Cinnamon: everything here is asynchronous.
// Nothing here can be called "getText", because Cinnamon before 6.8 mistakes that for the gettext library.

const Extension = imports.ui.extension;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Soup = imports.gi.Soup;

// Only Cinnamon 6.8 and newer have getCurrentExtension. Older versions have require instead.
const { call, remove, CLOSE_BOTH } = Extension.getCurrentExtension
    ? Extension.getCurrentExtension().imports.files
    : require('./files');

function createSession() {
    // Spotlight answers "no pictures" to clients that do not look like a browser.
    return new Soup.Session({ user_agent: 'Mozilla/5.0', timeout: 30 });
}

async function open(session, message, cancellable) {
    const stream = await call(session, 'send', message, GLib.PRIORITY_LOW, cancellable);
    if (message.get_status() !== Soup.Status.OK) {
        stream.close_async(GLib.PRIORITY_LOW, null, null);
        throw new Error(`${message.get_uri().get_host()} answered ${message.get_status()}`);
    }
    return [stream, message.get_response_headers()];
}

var fetchText = async function(session, url, cancellable) {
    const [stream] = await open(session, Soup.Message.new('GET', url), cancellable);
    const memory = Gio.MemoryOutputStream.new_resizable();
    await call(memory, 'splice', stream, CLOSE_BOTH, GLib.PRIORITY_LOW, cancellable);
    return new TextDecoder().decode(memory.steal_as_bytes().get_data());
};

// Looks at the file itself, because Spotlight's server labels its pictures as text/plain.
async function isJpeg(file, cancellable) {
    const stream = await call(file, 'read', GLib.PRIORITY_LOW, cancellable);
    const bytes = await call(stream, 'read_bytes', 3, GLib.PRIORITY_LOW, cancellable);
    stream.close_async(GLib.PRIORITY_LOW, null, null);
    const [a, b, c] = bytes.get_data() || [];
    return a === 0xff && b === 0xd8 && c === 0xff;
}

// Streams to a temporary name first, so a broken download never becomes a wallpaper.
// The file must not exist yet.
var download = async function(session, url, file, cancellable) {
    const message = Soup.Message.new('GET', url);
    message.disable_feature(Soup.ContentDecoder); // ask for it uncompressed, so the size can be checked
    const [stream, headers] = await open(session, message, cancellable);
    const part = Gio.File.new_for_path(`${file.get_path()}.part`);
    try {
        const output = await call(part, 'replace', null, false, Gio.FileCreateFlags.NONE, GLib.PRIORITY_LOW, cancellable);
        const size = await call(output, 'splice', stream, CLOSE_BOTH, GLib.PRIORITY_LOW, cancellable);
        const expected = headers.get_content_length();
        if (size === 0 || (expected > 0 && size !== expected))
            throw new Error(`Got ${size} of ${expected} bytes`);
        if (!await isJpeg(part, cancellable))
            throw new Error('The download is not a picture');
        await call(part, 'set_display_name', file.get_basename(), GLib.PRIORITY_LOW, cancellable);
    } catch (e) {
        await remove(part);
        throw e;
    }
};
