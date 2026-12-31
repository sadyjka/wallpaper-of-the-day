// Files, without ever blocking Cinnamon: everything here is asynchronous.
// Before 6.8, Cinnamon's require() does not export "async function",
// hence "var name = async function" in this file and in net.js.

const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;

var CLOSE_BOTH = Gio.OutputStreamSpliceFlags.CLOSE_SOURCE | Gio.OutputStreamSpliceFlags.CLOSE_TARGET;

// Turns a pair of Gio functions, name_async and name_finish, into a promise.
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

var exists = async function(file) {
    try {
        await call(file, 'query_info', 'standard::type', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, null);
        return true;
    } catch (e) {
        return false;
    }
};

var makeFolder = async function(folder) {
    try {
        await call(folder, 'make_directory', GLib.PRIORITY_DEFAULT, null);
    } catch (e) {
        if (e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS)) return;
        if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)) throw e;
        await makeFolder(folder.get_parent());
        await call(folder, 'make_directory', GLib.PRIORITY_DEFAULT, null);
    }
};

var readText = async function(file) {
    const [, bytes] = await call(file, 'load_contents', null);
    return new TextDecoder().decode(bytes);
};

// Replaces the file in one step, so that it is never half written.
var writeText = async function(file, text) {
    const input = Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(new TextEncoder().encode(text)));
    const output = await call(file, 'replace', null, false, Gio.FileCreateFlags.NONE, GLib.PRIORITY_DEFAULT, null);
    await call(output, 'splice', input, CLOSE_BOTH, GLib.PRIORITY_DEFAULT, null);
};

// The file may already be gone, and one that cannot be deleted is no reason to stop.
var remove = async function(file) {
    try {
        await call(file, 'delete', GLib.PRIORITY_LOW, null);
    } catch (e) {
        // see above
    }
};
