// Downloads that never block Cinnamon: everything here is asynchronous.
// Cinnamon's require() does not export "async function" (hence "var name = async function")
// or anything called "getText" (it mistakes that for the gettext library).

const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Soup = imports.gi.Soup;

function createSession() {
    // Spotlight answers "no pictures" to clients that do not look like a browser.
    return new Soup.Session({ user_agent: 'Mozilla/5.0', timeout: 30 });
}

function call(object, method, ...args) {
    return new Promise((resolve, reject) => {
        object[`${method}_async`](...args, (source, result) => {
            try {
                resolve(object[`${method}_finish`](result));
            } catch (e) {
                reject(e);
            }
        });
    });
}

async function open(session, message, cancellable) {
    const stream = await call(session, 'send', message, GLib.PRIORITY_LOW, cancellable);
    if (message.get_status() !== Soup.Status.OK) {
        stream.close_async(GLib.PRIORITY_LOW, null, null);
        throw new Error(`${message.get_uri().get_host()} answered ${message.get_status()}`);
    }
    return [stream, message.get_response_headers()];
}

const CLOSE_BOTH = Gio.OutputStreamSpliceFlags.CLOSE_SOURCE | Gio.OutputStreamSpliceFlags.CLOSE_TARGET;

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
        part.move(file, Gio.FileCopyFlags.OVERWRITE, null, null);
    } catch (e) {
        part.delete_async(GLib.PRIORITY_LOW, null, (source, result) => {
            try { part.delete_finish(result); } catch (ignored) { /* it was never created */ }
        });
        throw e;
    }
};
