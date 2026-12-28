// Remembers which pictures were shown, newest first, in pictures.json next to them.

const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;

var Library = class Library {
    constructor(dir) {
        this._dir = dir;
        this._statePath = GLib.build_filenamev([dir, 'pictures.json']);
        GLib.mkdir_with_parents(dir, 0o755);
        this.pictures = this._load();
    }

    get current() {
        return this.pictures[0] || null;
    }

    fileFor(picture) {
        return Gio.File.new_for_path(GLib.build_filenamev([this._dir, `${picture.id}.jpg`]));
    }

    choose(candidates) {
        const known = new Set(this.pictures.map(p => p.id));
        return candidates.find(p => !known.has(p.id)) || candidates[0];
    }

    add(picture, date) {
        const entry = Object.assign({}, picture, { date });
        this.pictures = [entry, ...this.pictures.filter(p => p.id !== picture.id)];
        GLib.file_set_contents(this._statePath, JSON.stringify(this.pictures, null, 2));
    }

    _load() {
        try {
            const [, bytes] = GLib.file_get_contents(this._statePath);
            const pictures = JSON.parse(new TextDecoder().decode(bytes));
            return Array.isArray(pictures) ? pictures : [];
        } catch (e) {
            return []; // first run, or a damaged file
        }
    }
};
