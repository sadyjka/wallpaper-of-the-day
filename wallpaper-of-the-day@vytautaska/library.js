// Remembers the pictures of the last 8 days in pictures.json, next to the picture files:
// { pictures: [{ id, date, folder, title, ... }], currentId, changedAt }
// A picture without a folder is in the same folder as pictures.json.
// changedAt is when a picture was last added or picked, which decides when the next one is due.
// "now" is always a GLib.DateTime in local time.

const Extension = imports.ui.extension;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;

// Only Cinnamon 6.8 and newer have getCurrentExtension. Older versions have require instead.
const Files = Extension.getCurrentExtension
    ? Extension.getCurrentExtension().imports.files
    : require('./files');

const DAYS = 8;
const MAX_PICTURES = 16; // for short intervals, so that the menu and the folder stay small

const dayOf = time => time.format('%Y-%m-%d');

var Library = class Library {
    constructor(dir) {
        this._dir = dir;
        this.folder = ''; // where new pictures go, if not in dir
        this._pictures = [];
        this._currentId = null;
        this._changedAt = 0;
    }

    // Has to finish before anything else is used.
    async load() {
        await Files.makeFolder(Gio.File.new_for_path(this._dir));
        try {
            const state = JSON.parse(await Files.readText(this._file('pictures.json')));
            if (!state.pictures.every(p => p.id && p.date)) return;
            this._pictures = state.pictures;
            this._currentId = state.currentId;
            this._changedAt = state.changedAt;
        } catch (e) {
            // first run, or a damaged file: start again
        }
    }

    get current() {
        return this._pictures.find(p => p.id === this._currentId) || null;
    }

    fileFor(picture) {
        return this._file(`${picture.id}.jpg`, picture.folder);
    }

    // Decides where a picture that is about to be downloaded will live.
    async place(picture) {
        const usable = this.folder && await Files.exists(Gio.File.new_for_path(this.folder));
        picture.folder = usable ? this.folder : '';
        return picture;
    }

    previewFor(picture) {
        return this._file(`${picture.id}.preview.jpg`);
    }

    isDue(hours, now) {
        if (!this.current || !this._changedAt) return true;
        if (hours >= 24)
            return dayOf(now) !== dayOf(GLib.DateTime.new_from_unix_local(this._changedAt));
        // abs: a clock that was set back must not stop the changes
        return Math.abs(now.to_unix() - this._changedAt) >= hours * 3600;
    }

    choose(candidates) {
        const known = new Set(this._pictures.map(p => p.id));
        return candidates.find(p => !known.has(p.id))
            || candidates.find(p => p.id !== this._currentId)
            || candidates[0];
    }

    // Puts a new picture in the list as today's, without making it the current one.
    async add(picture, now) {
        this._pictures = [
            Object.assign({}, picture, { date: dayOf(now) }),
            ...this._pictures.filter(p => p.id !== picture.id),
        ];
        this._changedAt = now.to_unix();
        await this._save();
    }

    // Makes a new picture today's picture.
    async show(picture, now) {
        await this.add(picture, now);
        await this.pick(picture.id, now);
    }

    // Goes back to a picture that is already in the library.
    async pick(id, now) {
        this._currentId = id;
        this._changedAt = now.to_unix();
        await this._save();
    }

    // Newest first.
    recent(now) {
        const days = this._recentDays(now);
        return this._pictures
            .filter(p => days.includes(p.date))
            .sort((a, b) => (a.date < b.date) - (a.date > b.date))
            .slice(0, MAX_PICTURES);
    }

    hasGaps(now) {
        return this._missingDays(now).length > 0;
    }

    async fillGaps(datedPictures, now) {
        const missing = this._missingDays(now);
        const known = new Set(this._pictures.map(p => p.id));
        this._pictures.push(...datedPictures.filter(p => missing.includes(p.date) && !known.has(p.id)));
        await this._save();
    }

    // Forgets everything that is not recent and deletes its files.
    async clean(now) {
        const keep = new Set(this.recent(now).map(p => p.id)).add(this._currentId);
        const old = this._pictures.filter(p => !keep.has(p.id));
        if (!old.length) return;
        this._pictures = this._pictures.filter(p => keep.has(p.id));
        await this._save();
        for (const picture of old) {
            await Files.remove(this.fileFor(picture));
            await Files.remove(this.previewFor(picture));
        }
    }

    _file(name, folder) {
        return Gio.File.new_for_path(GLib.build_filenamev([folder || this._dir, name]));
    }

    _recentDays(now) {
        return Array.from({ length: DAYS }, (_, i) => dayOf(now.add_days(-i)));
    }

    _missingDays(now) {
        const present = new Set(this._pictures.map(p => p.date));
        return this._recentDays(now).filter(day => !present.has(day));
    }

    _save() {
        const state = { pictures: this._pictures, currentId: this._currentId, changedAt: this._changedAt };
        return Files.writeText(this._file('pictures.json'), JSON.stringify(state, null, 2));
    }
};
