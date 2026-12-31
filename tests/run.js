// Run from anywhere: cjs tests/run.js
imports.gi.versions.Soup = '3.0';
const { Gio, GLib, Soup } = imports.gi;

const here = Gio.File.new_for_path(imports.system.programInvocationName).get_parent();
const appletDir = here.get_parent().get_child('wallpaper-of-the-day@vytautaska').get_path();
imports.searchPath.unshift(appletDir, here.get_path()); // here has ui/extension.js, a stand-in for Cinnamon's
const Sources = imports.sources;
const Net = imports.net;
const Files = imports.files;
const { Library } = imports.library;
const Server = imports.server;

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

const tempDir = () => GLib.dir_make_tmp('wallpaper-of-the-day-XXXXXX');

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
        date: '2026-12-28',
        previewUrl: 'https://www.bing.com/th?id=OHR.GwaliorTemple_EN-US3688152393_UHD.jpg&w=320&h=180&c=4',
    });
});

test('Sources: ask for the chosen region', () => {
    const [spotlight, bing] = Sources.SOURCES.map(s => s.url('fr-CA'));
    equal(spotlight.includes('country=CA&locale=fr-CA&'), true);
    equal(bing.endsWith('&mkt=fr-CA'), true);
});

// --- remembering pictures ---

const pic = id => ({ id, title: id });
const at = (day, time = '12:00:00') => GLib.DateTime.new_from_iso8601(`${day}T${time}`, GLib.TimeZone.new_local());
const ids = pictures => pictures.map(p => p.id);

async function openLibrary(dir = tempDir()) {
    const library = new Library(dir);
    await library.load();
    return library;
}

// A library that showed one picture a day: day-20, day-21, ...
async function libraryWithDays(first, last) {
    const library = await openLibrary();
    for (let d = first; d <= last; d++) await library.show(pic(`day-${d}`), at(`2026-12-${d}`));
    return library;
}

function touch(...files) {
    files.forEach(file => GLib.file_set_contents(file.get_path(), 'x'));
}

test('Library: remembers pictures between sessions', async () => {
    const dir = tempDir();
    const library = await openLibrary(dir);
    equal(library.current, null);
    await library.show(pic('a'), at('2026-12-27'));
    await library.show(pic('b'), at('2026-12-28'));
    const again = await openLibrary(dir);
    equal(again.current, { id: 'b', title: 'b', date: '2026-12-28' });
    equal(ids(again.recent(at('2026-12-28'))), ['b', 'a']);
});

test('Library: a damaged state file starts an empty library', async () => {
    for (const text of ['{"oops', 'null', '{"pictures":7}', '[null]']) {
        const dir = tempDir();
        GLib.file_set_contents(`${dir}/pictures.json`, text);
        equal((await openLibrary(dir)).current, null);
        equal((await openLibrary(dir)).isDue(24, at('2026-12-28')), true);
    }
});

test('Library: prefers a picture that was not shown before, then any other one', async () => {
    const library = await openLibrary();
    await library.show(pic('a'), at('2026-12-28'));
    equal(library.choose([pic('a'), pic('b')]).id, 'b');
    await library.show(pic('b'), at('2026-12-28'));
    equal(library.choose([pic('b'), pic('a')]).id, 'a');
    equal(library.choose([pic('b')]).id, 'b');
});

test('Library: every day means a new calendar day, not 24 hours', async () => {
    const library = await openLibrary();
    equal(library.isDue(24, at('2026-12-28')), true);
    await library.show(pic('a'), at('2026-12-28', '23:50:00'));
    equal(library.isDue(24, at('2026-12-28', '23:59:00')), false);
    equal(library.isDue(24, at('2026-12-29', '00:01:00')), true);
});

test('Library: shorter intervals count hours', async () => {
    const library = await openLibrary();
    await library.show(pic('a'), at('2026-12-28', '23:00:00'));
    equal(library.isDue(3, at('2026-12-29', '01:59:00')), false);
    equal(library.isDue(3, at('2026-12-29', '02:00:00')), true);
});

test('Library: a clock that was set back does not stop the changes', async () => {
    const library = await openLibrary();
    await library.show(pic('a'), at('2027-12-28'));
    equal(library.isDue(3, at('2026-12-28')), true);
    equal(library.isDue(24, at('2026-12-28')), true);
});

test('Library: picking an older picture keeps its date and lasts until the next change', async () => {
    const library = await libraryWithDays(26, 28);
    await library.pick('day-26', at('2026-12-28', '18:00:00'));
    equal(library.current, { id: 'day-26', title: 'day-26', date: '2026-12-26' });
    equal(ids(library.recent(at('2026-12-28'))), ['day-28', 'day-27', 'day-26']);
    equal(library.isDue(3, at('2026-12-28', '20:00:00')), false);
    equal(library.isDue(24, at('2026-12-29')), true);
});

test('Library: a kept picture stays current while new ones join the list', async () => {
    const library = await libraryWithDays(18, 18);
    const kept = library.fileFor(pic('day-18'));
    touch(kept);
    for (let d = 19; d <= 28; d++) {
        equal(library.isDue(24, at(`2026-12-${d}`)), true);
        await library.add(pic(`day-${d}`), at(`2026-12-${d}`));
        equal(library.isDue(24, at(`2026-12-${d}`, '18:00:00')), false);
        await library.clean(at(`2026-12-${d}`));
    }
    equal(library.current.id, 'day-18');
    equal(kept.query_exists(null), true);
    equal(ids(library.recent(at('2026-12-28'))), [28, 27, 26, 25, 24, 23, 22, 21].map(d => `day-${d}`));

    await library.pick('day-28', at('2026-12-28', '19:00:00'));
    await library.clean(at('2026-12-28', '19:00:00'));
    equal(library.current.id, 'day-28');
    equal(kept.query_exists(null), false);
});

test('Library: recent means today and the 7 days before', async () => {
    equal(ids((await libraryWithDays(18, 28)).recent(at('2026-12-28'))),
        [28, 27, 26, 25, 24, 23, 22, 21].map(d => `day-${d}`));
});

test('Library: recent never lists more than 16 pictures', async () => {
    const library = await openLibrary();
    for (let i = 0; i < 20; i++) await library.show(pic(`p${i}`), at('2026-12-28'));
    equal(library.recent(at('2026-12-28')).length, 16);
    equal(library.recent(at('2026-12-28'))[0].id, 'p19');
});

test('Library: fills only the days without a picture', async () => {
    const library = await libraryWithDays(27, 28);
    await library.fillGaps([28, 27, 26, 25, 12].map(d => ({ id: `bing-${d}`, date: `2026-12-${d}` })), at('2026-12-28'));
    equal(ids(library.recent(at('2026-12-28'))), ['day-28', 'day-27', 'bing-26', 'bing-25']);
    equal(library.current.id, 'day-28');
    equal(library.hasGaps(at('2026-12-28')), true);
    equal((await libraryWithDays(21, 28)).hasGaps(at('2026-12-28')), false);
});

test('Library: cleaning deletes old pictures with their files, but never the current one', async () => {
    const library = await libraryWithDays(18, 28);
    const files = ['day-18', 'day-19', 'day-28'].map(id => library.fileFor(pic(id)));
    const preview = library.previewFor(pic('day-19'));
    const stranger = library.fileFor(pic('not-ours'));
    touch(...files, preview, stranger);
    await library.pick('day-18', at('2026-12-28'));
    await library.clean(at('2026-12-28'));
    equal(files.map(f => f.query_exists(null)), [true, false, true]);
    equal(preview.query_exists(null), false);
    equal(stranger.query_exists(null), true);
    equal(library.current.id, 'day-18');
});

test('Library: pictures stay where they were saved when the folder changes', async () => {
    const [dir, chosen] = [tempDir(), tempDir()];
    const library = await openLibrary(dir);
    await library.show(await library.place(pic('a')), at('2026-12-19'));
    library.folder = chosen;
    await library.show(await library.place(pic('b')), at('2026-12-28'));
    const again = await openLibrary(dir);
    equal(again.fileFor(again.current).get_path(), `${chosen}/b.jpg`);
    equal(library.fileFor(pic('a')).get_path(), `${dir}/a.jpg`);
    equal(library.previewFor(library.current).get_path(), `${dir}/b.preview.jpg`);
});

test('Library: cleaning a chosen folder deletes only our own pictures', async () => {
    const library = await openLibrary();
    library.folder = tempDir();
    await library.show(await library.place(pic('old')), at('2026-12-01'));
    const ours = library.fileFor(library.current);
    const holiday = Gio.File.new_for_path(`${library.folder}/holiday.jpg`);
    touch(ours, holiday);
    await library.show(await library.place(pic('new')), at('2026-12-28'));
    await library.clean(at('2026-12-28'));
    equal([ours, holiday].map(f => f.query_exists(null)), [false, true]);
});

test('Library: a chosen folder that is gone means the usual folder', async () => {
    const dir = tempDir();
    const library = await openLibrary(dir);
    library.folder = '/no/such/folder';
    equal(library.fileFor(await library.place(pic('a'))).get_path(), `${dir}/a.jpg`);
});

// --- files ---

test('Files: makes a folder with its parents, and does not mind if it is there', async () => {
    const folder = Gio.File.new_for_path(`${tempDir()}/a/b`);
    equal(await Files.exists(folder), false);
    await Files.makeFolder(folder);
    await Files.makeFolder(folder);
    equal(await Files.exists(folder), true);
});

test('Files: a shorter text replaces a longer one completely', async () => {
    const file = Gio.File.new_for_path(`${tempDir()}/x.json`);
    await Files.writeText(file, 'Žąsis ir kalnai');
    await Files.writeText(file, 'ąž');
    equal(await Files.readText(file), 'ąž');
});

test('Files: a file that is already gone can be removed', async () => {
    await Files.remove(Gio.File.new_for_path(`${tempDir()}/x`));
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
    base = Server.start();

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
    print(`\n${tests.length - failed} of ${tests.length} passed`);
    return failed ? 1 : 0;
}

const loop = GLib.MainLoop.new(null, false);
let status = 1;
main().catch(e => print(e)).then(s => { status = s; loop.quit(); });
loop.run();
imports.system.exit(status);
