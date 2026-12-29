// Remembers the pictures of the last 8 days in pictures.json, next to the picture files:
// { pictures: [{ id, date, folder, title, ... }], currentId, changedAt }
// A picture without a folder is in the same folder as pictures.json.
// changedAt is when a picture was last added or picked, which decides when the next one is due.
// "now" is always a GLib.DateTime in local time.

const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;

const DAYS = 8;
const MAX_PICTURES = 16; // for short intervals, so that the menu and the folder stay small

const dayOf = time => time.format('%Y-%m-%d');

var Library = class Library {
    constructor(dir) {
        this._dir = dir;
        this.folder = ''; // where new pictures go, if not in dir
        this._statePath = GLib.build_filenamev([dir, 'pictures.json']);
        GLib.mkdir_with_parents(dir, 0o755);
        this._load();
    }

    get current() {
        return this._pictures.find(p => p.id === this._currentId) || null;
    }

    fileFor(picture) {
        return this._file(`${picture.id}.jpg`, picture.folder);
    }

    // Decides where a picture that is about to be downloaded will live.
    place(picture) {
        picture.folder = GLib.file_test(this.folder, GLib.FileTest.IS_DIR) ? this.folder : '';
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
    add(picture, now) {
        this._pictures = [
            Object.assign({}, picture, { date: dayOf(now) }),
            ...this._pictures.filter(p => p.id !== picture.id),
        ];
        this._changedAt = now.to_unix();
        this._save();
    }

    // Makes a new picture today's picture.
    show(picture, now) {
        this.add(picture, now);
        this.pick(picture.id, now);
    }

    // Goes back to a picture that is already in the library.
    pick(id, now) {
        this._currentId = id;
        this._changedAt = now.to_unix();
        this._save();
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

    fillGaps(datedPictures, now) {
        const missing = this._missingDays(now);
        const known = new Set(this._pictures.map(p => p.id));
        this._pictures.push(...datedPictures.filter(p => missing.includes(p.date) && !known.has(p.id)));
        this._save();
    }

    // Forgets everything that is not recent and deletes its files.
    clean(now) {
        const keep = new Set(this.recent(now).map(p => p.id)).add(this._currentId);
        const old = this._pictures.filter(p => !keep.has(p.id));
        if (!old.length) return;
        this._pictures = this._pictures.filter(p => keep.has(p.id));
        this._save();
        for (const picture of old) {
            GLib.unlink(this.fileFor(picture).get_path());
            GLib.unlink(this.previewFor(picture).get_path());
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

    _load() {
        this._pictures = [];
        this._currentId = null;
        this._changedAt = 0;
        try {
            const [, bytes] = GLib.file_get_contents(this._statePath);
            let state = JSON.parse(new TextDecoder().decode(bytes));
            if (Array.isArray(state)) // the first version stored only the list, current picture first
                state = { pictures: state, currentId: state[0].id, changedAt: this._noonOf(state[0].date) };
            if (!state.pictures.every(p => p.id && p.date)) return;
            this._pictures = state.pictures;
            this._currentId = state.currentId;
            this._changedAt = state.changedAt;
        } catch (e) {
            // first run, or a damaged file: start again
        }
    }

    _noonOf(day) {
        return GLib.DateTime.new_from_iso8601(`${day}T12:00:00`, GLib.TimeZone.new_local()).to_unix();
    }

    _save() {
        const state = { pictures: this._pictures, currentId: this._currentId, changedAt: this._changedAt };
        GLib.file_set_contents(this._statePath, JSON.stringify(state, null, 2));
    }
};
