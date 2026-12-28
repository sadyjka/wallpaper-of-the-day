// Local web server for run.js: good, truncated, non-image and missing files.
// Like Spotlight's own server, it labels pictures as text/plain and compresses
// them for clients that accept that.

const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;

const SIZE = 200000;
const JPEG_START = [0xff, 0xd8, 0xff];
const HTML_START = [...'<html>'].map(c => c.charCodeAt(0));

function gzip(bytes) {
    const memory = Gio.MemoryOutputStream.new_resizable();
    const compressor = Gio.ZlibCompressor.new(Gio.ZlibCompressorFormat.GZIP, -1);
    const stream = Gio.ConverterOutputStream.new(memory, compressor);
    stream.write_all(bytes, null);
    stream.close(null);
    return memory.steal_as_bytes().get_data();
}

function respond(path, acceptsGzip) {
    let body = new Uint8Array(SIZE).fill('x'.charCodeAt(0));
    body.set(path === '/page.jpg' ? HTML_START : JPEG_START);
    const headers = [
        `HTTP/1.1 ${path === '/missing.jpg' ? '404 Not Found' : '200 OK'}`,
        'Content-Type: text/plain',
        'Connection: close',
    ];
    if (acceptsGzip) {
        body = gzip(body);
        headers.push('Content-Encoding: gzip');
    }
    headers.push(`Content-Length: ${body.length}`, '', '');
    if (path === '/cut.jpg') body = body.slice(0, body.length / 2);
    return [new TextEncoder().encode(headers.join('\r\n')), body];
}

function readLine(input) {
    return new Promise((resolve, reject) => {
        input.read_line_async(GLib.PRIORITY_DEFAULT, null, (source, result) => {
            try {
                resolve(input.read_line_finish_utf8(result)[0]);
            } catch (e) {
                reject(e);
            }
        });
    });
}

async function serve(connection) {
    const input = Gio.DataInputStream.new(connection.get_input_stream());
    input.set_newline_type(Gio.DataStreamNewlineType.CR_LF);
    const [, path] = (await readLine(input)).split(' ');
    let acceptsGzip = false;
    for (let line = await readLine(input); line; line = await readLine(input))
        acceptsGzip = acceptsGzip || /^accept-encoding:.*gzip/i.test(line);

    const output = Gio.BufferedOutputStream.new_sized(connection.get_output_stream(), 2 * SIZE);
    respond(path, acceptsGzip).forEach(part => output.write_all(part, null));
    // Asynchronous, because the client reads in this same process.
    output.close_async(GLib.PRIORITY_DEFAULT, null, () => connection.close(null));
}

// Returns the address of the server, which runs as long as the main loop does.
function start() {
    const service = Gio.SocketService.new();
    const port = service.add_any_inet_port(null);
    service.connect('incoming', (_, connection) => {
        serve(connection).catch(e => printerr(`Test server: ${e.message}`));
        return true;
    });
    service.start();
    return `http://127.0.0.1:${port}`;
}
