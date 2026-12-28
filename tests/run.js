// Run from anywhere: cjs tests/run.js   (needs python3 for the local test server)
imports.gi.versions.Soup = '3.0';
const { Gio, GLib, Soup } = imports.gi;

const here = Gio.File.new_for_path(imports.system.programInvocationName).get_parent();
const appletDir = here.get_parent().get_child('spotlight-wallpaper@sadyjka').get_path();
imports.searchPath.unshift(appletDir);
const Sources = imports.sources;
const Net = imports.net;
const { Library } = imports.library;

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

function equal(actual, expected) {
    const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
    if (a !== b) throw new Error(`expected ${b}\n       got ${a}`);
}

function throws(fn) {
    try { fn(); } catch (e) { return; }
    throw new Error('expected an error');
}

async function rejects(promise) {
    try { await promise; } catch (e) { return; }
    throw new Error('expected a rejection');
}

function fixture(name) {
    const [, bytes] = GLib.file_get_contents(here.get_child('fixtures').get_child(name).get_path());
    return new TextDecoder().decode(bytes);
}

function spotlightWith(changes) {
    const ad = Object.assign(JSON.parse(JSON.parse(fixture('spotlight.json')).batchrsp.items[0].item).ad, changes);
    return JSON.stringify({ batchrsp: { items: [{ item: JSON.stringify({ ad }) }] } });
}

const tempDir = () => GLib.dir_make_tmp('spotlight-wallpaper-XXXXXX');

// --- reading the two services ---

test('Spotlight: reads every picture with its details', () => {
    const pictures = Sources.parseSpotlight(fixture('spotlight.json'));
    equal(pictures.length, 2);
    for (const p of pictures) {
        equal(p.imageUrl.startsWith('https://') && p.imageUrl.endsWith('_3840x2160.jpg'), true);
        equal(p.infoUrl.startsWith('https://www.bing.com/'), true);
        equal([p.id, p.title, p.description, p.credit].every(s => s.length > 0), true);
    }
});

test('Spotlight: ids cannot escape the picture folder', () => {
    const [p] = Sources.parseSpotlight(spotlightWith({ entityId: '../../etc/x' }));
    equal(p.id, 'spotlight-etcx');
});

test('Spotlight: a picture that is not on https is skipped', () => {
    throws(() => Sources.parseSpotlight(spotlightWith({ landscapeImage: { asset: 'file:///etc/passwd' } })));
});

test('Spotlight: a link that is not on https is dropped', () => {
    const [p] = Sources.parseSpotlight(spotlightWith({ ctaUri: 'javascript:alert(1)' }));
    equal(p.infoUrl, '');
});

test('Spotlight: "no pictures" and garbage are errors, so Bing gets its turn', () => {
    throws(() => Sources.parseSpotlight('{"batchrsp":{"errors":[{"code":2040,"msg":"no ad"}]}}'));
    throws(() => Sources.parseSpotlight('<html>'));
});

test('Bing: reads pictures in 4K, newest first, and splits off the credit', () => {
    const pictures = Sources.parseBing(fixture('bing.json'));
    equal(pictures.length, 3);
    equal(pictures[0], {
        id: 'bing-GwaliorTemple',
        title: 'Carved in sandstone',
        description: 'Sas Bahu Temple, Gwalior Fort, Madhya Pradesh, India',
        credit: '© ImagesofIndia/Shutterstock',
        imageUrl: 'https://www.bing.com/th?id=OHR.GwaliorTemple_EN-US3688152393_UHD.jpg',
        infoUrl: 'https://www.bing.com/search?q=Gwalior+fort%2c+Madhya+Pradesh&form=hpcapt&filters=HpDate%3a%2220261228_0800%22',
    });
});

// --- remembering pictures ---

const pic = id => ({ id, title: id });

test('Library: remembers pictures between sessions, newest first', () => {
    const dir = tempDir();
    const library = new Library(dir);
    equal(library.current, null);
    library.add(pic('a'), '2026-12-27');
    library.add(pic('b'), '2026-12-28');
    const again = new Library(dir);
    equal(again.current, { id: 'b', title: 'b', date: '2026-12-28' });
    equal(again.pictures.map(p => p.id), ['b', 'a']);
});

test('Library: showing a picture again moves it to the top', () => {
    const library = new Library(tempDir());
    ['a', 'b', 'a'].forEach(id => library.add(pic(id), '2026-12-28'));
    equal(library.pictures.map(p => p.id), ['a', 'b']);
});

test('Library: prefers a picture that was not shown before', () => {
    const library = new Library(tempDir());
    library.add(pic('a'), '2026-12-28');
    equal(library.choose([pic('a'), pic('b')]).id, 'b');
    equal(library.choose([pic('a')]).id, 'a');
});

test('Library: a damaged state file starts an empty library', () => {
    const dir = tempDir();
    GLib.file_set_contents(`${dir}/pictures.json`, '{"oops');
    equal(new Library(dir).pictures, []);
});

// --- downloading ---

const session = Net.createSession();
let base;

test('Net: downloads a complete file', async () => {
    const file = Gio.File.new_for_path(`${tempDir()}/x.jpg`);
    await Net.download(session, `${base}/ok.jpg`, file, null);
    equal(file.query_info('standard::size', 0, null).get_size(), 200000);
});

for (const path of ['cut.jpg', 'page.jpg', 'missing.jpg']) {
    test(`Net: ${path} fails and leaves nothing behind`, async () => {
        const dir = tempDir();
        await rejects(Net.download(session, `${base}/${path}`, Gio.File.new_for_path(`${dir}/x.jpg`), null));
        const left = Gio.File.new_for_path(dir).enumerate_children('standard::name', 0, null).next_file(null);
        equal(left && left.get_name(), null);
    });
}

test('Net: an unreachable server is an error', async () => {
    await rejects(Net.fetchText(session, 'http://127.0.0.1:9/', null));
});

// --- runner ---

async function main() {
    const server = Gio.Subprocess.new(['python3', here.get_child('server.py').get_path()],
        Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    const [port] = new Gio.DataInputStream({ base_stream: server.get_stdout_pipe() }).read_line_utf8(null);
    base = `http://127.0.0.1:${port}`;

    let failed = 0;
    for (const [name, fn] of tests) {
        try {
            await fn();
            print(`ok    ${name}`);
        } catch (e) {
            failed++;
            print(`FAIL  ${name}\n       ${e.message}`);
        }
    }
    server.force_exit();
    print(`\n${tests.length - failed} of ${tests.length} passed`);
    return failed ? 1 : 0;
}

const loop = GLib.MainLoop.new(null, false);
let status = 1;
main().catch(e => print(e)).then(s => { status = s; loop.quit(); });
loop.run();
imports.system.exit(status);
