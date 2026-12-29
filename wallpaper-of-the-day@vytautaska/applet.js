const Applet = imports.ui.applet;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Mainloop = imports.mainloop;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;
const St = imports.gi.St;
const Tooltips = imports.ui.tooltips;

const { SOURCES, ARCHIVE } = require('./sources');
const { createSession, fetchText, download } = require('./net');
const { Library } = require('./library');

const CHECK_SECONDS = 10 * 60;
const SETTLE_SECONDS = 5; // a new connection is reported slightly before it works
const PREVIEW_WIDTH = 104;
const PREVIEW_HEIGHT = 58;
const PREVIEWS_PER_ROW = 4;
const MENU_WIDTH = 460; // fits a row of previews

const now = () => GLib.DateTime.new_now_local();

// A menu item with a checkbox in place of its icon. The menu stays open when it is clicked.
class CheckMenuItem extends PopupMenu.PopupIconMenuItem {
    _init(text, checked, onToggled) {
        super._init(text, '', St.IconType.SYMBOLIC);
        this._onToggled = onToggled;
        this._setChecked(checked);
    }

    _setChecked(checked) {
        this._checked = checked;
        this.setIconSymbolicName(checked ? 'checkbox-checked' : 'checkbox');
    }

    activate(event) {
        this._setChecked(!this._checked);
        this._onToggled(this._checked);
        super.activate(event, true);
    }
}

class WallpaperOfTheDayApplet extends Applet.IconApplet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);

        this._uuid = metadata.uuid;
        this._library = new Library(GLib.build_filenamev([GLib.get_user_data_dir(), 'wallpaper-of-the-day']));
        this._background = new Gio.Settings({ schema_id: 'org.cinnamon.desktop.background' });
        this._slideshow = new Gio.Settings({ schema_id: 'org.cinnamon.desktop.background.slideshow' });
        this._network = Gio.NetworkMonitor.get_default();
        this._cancellable = new Gio.Cancellable();
        this._session = createSession();
        this._busy = false;
        this._settleId = 0;

        this._settings = new Settings.AppletSettings(this, metadata.uuid, instanceId);
        this._settings.bind('interval', '_interval', () => this._check());
        this._settings.bind('region', '_region');
        this._settings.bind('keep', '_keep');
        this._settings.bind('folder', '_folderUri', () => this._useFolder());
        this._useFolder();

        this.set_applet_icon_symbolic_path(`${metadata.path}/panel-symbolic.svg`);
        this._buildMenu(orientation);
        this._showCurrent();
    }

    on_applet_added_to_panel() {
        // Timers stand still during sleep, so rather than waiting for the next change
        // this looks at the clock now and then, and whenever the network comes back.
        this._checkId = Mainloop.timeout_add_seconds(CHECK_SECONDS, () => {
            this._check();
            return GLib.SOURCE_CONTINUE;
        });
        this._networkId = this._network.connect('network-changed', (monitor, available) => {
            if (!available || this._settleId) return;
            this._settleId = Mainloop.timeout_add_seconds(SETTLE_SECONDS, () => {
                this._settleId = 0;
                this._check();
                return GLib.SOURCE_REMOVE;
            });
        });
        if (!this._check() && this._library.hasGaps(now()))
            this._work('', '', () => this._fillGaps());
    }

    on_applet_clicked() {
        if (!this._menu.isOpen) this._showPreviews();
        this._menu.toggle();
    }

    on_applet_removed_from_panel() {
        Mainloop.source_remove(this._checkId);
        if (this._settleId) Mainloop.source_remove(this._settleId);
        this._network.disconnect(this._networkId);
        this._cancellable.cancel();
        this._settings.finalize();
        this._menu.destroy();
    }

    // --- menu ---

    _buildMenu(orientation) {
        this._menuManager = new PopupMenu.PopupMenuManager(this);
        this._menu = new Applet.AppletPopupMenu(this, orientation);
        this._menuManager.addMenu(this._menu);

        const addBox = () => {
            const item = new PopupMenu.PopupBaseMenuItem({ reactive: false });
            const box = new St.BoxLayout({ vertical: true, style: `width: ${MENU_WIDTH}px; spacing: 0.5em;` });
            item.addActor(box);
            this._menu.addMenuItem(item);
            return box;
        };
        const addLabel = (box, style = null) => {
            const label = new St.Label({ style });
            label.clutter_text.line_wrap = true;
            box.add(label);
            return label;
        };

        const info = addBox();
        this._title = addLabel(info, 'font-weight: bold;');
        this._description = addLabel(info);
        this._credit = addLabel(info, 'font-size: 0.85em;');
        this._status = addLabel(info, 'font-style: italic;');

        this._learnMore = new PopupMenu.PopupIconMenuItem('Learn more', 'web-browser', St.IconType.SYMBOLIC);
        this._learnMore.connect('activate', () =>
            Gio.AppInfo.launch_default_for_uri_async(this._library.current.infoUrl, null, null, null));
        this._menu.addMenuItem(this._learnMore);

        this._keepItem = new CheckMenuItem('Keep this background', this._keep, checked => { this._keep = checked; });
        this._menu.addMenuItem(this._keepItem);

        this._newPicture = new PopupMenu.PopupIconMenuItem('Get another picture', 'view-refresh', St.IconType.SYMBOLIC);
        this._newPicture.connect('activate', () => this._getNewPicture());
        this._menu.addMenuItem(this._newPicture);

        this._menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const recent = addBox();
        addLabel(recent, 'font-weight: bold;').set_text('Last 8 days');
        this._previews = new St.BoxLayout({ vertical: true, style: 'spacing: 4px;' });
        recent.add(this._previews);
    }

    _setText(label, text) {
        label.set_text(text);
        label.visible = text !== '';
    }

    _showCurrent(status = '') {
        const picture = this._library.current;
        this._setText(this._title, picture ? picture.title : 'No picture yet');
        this._setText(this._description, picture ? picture.description : '');
        this._setText(this._credit, picture ? picture.credit : '');
        this._setText(this._status, status);
        this._learnMore.actor.visible = Boolean(picture && picture.infoUrl);
        this._keepItem.actor.visible = Boolean(picture);
        this.set_applet_tooltip(picture ? picture.title : 'Wallpaper of the Day');
        if (this._menu.isOpen) this._showPreviews();
    }

    // Previews are made when the menu opens, and only again when the list has changed.
    _showPreviews() {
        const { current } = this._library;
        const pictures = this._library.recent(now()).map(picture => {
            const file = [this._library.fileFor(picture), this._library.previewFor(picture)]
                .find(f => f.query_exists(null));
            return { picture, uri: file ? file.get_uri() : null };
        });
        const shown = JSON.stringify([current && current.id, pictures]);
        if (shown === this._shownPreviews) return;
        this._shownPreviews = shown;

        this._previews.destroy_all_children();
        for (let i = 0; i < pictures.length; i += PREVIEWS_PER_ROW) {
            const row = new St.BoxLayout({ style: 'spacing: 4px;' });
            pictures.slice(i, i + PREVIEWS_PER_ROW).forEach(({ picture, uri }) =>
                row.add(this._makePreview(picture, uri, picture === current)));
            this._previews.add(row);
        }
    }

    _makePreview(picture, uri, isCurrent) {
        const child = uri
            ? St.TextureCache.get_default().load_uri_async(uri,
                PREVIEW_WIDTH * global.ui_scale, PREVIEW_HEIGHT * global.ui_scale)
            : new St.Icon({ icon_name: 'image-missing', icon_type: St.IconType.SYMBOLIC, icon_size: 24 });
        const button = new St.Button({
            reactive: true,
            can_focus: true,
            style: `padding: 2px; border-radius: 4px; border: 2px solid ${isCurrent ? '#4a90d9' : 'transparent'};`,
            width: (PREVIEW_WIDTH + 8) * global.ui_scale,
            height: (PREVIEW_HEIGHT + 8) * global.ui_scale,
            child,
        });
        button.connect('clicked', () => this._pick(picture));
        const day = GLib.DateTime.new_from_iso8601(`${picture.date}T12:00:00`, GLib.TimeZone.new_local());
        new Tooltips.Tooltip(button, `${day.format('%A')}: ${picture.title}`);
        return button;
    }

    // --- changing the picture ---

    _useFolder() {
        this._library.folder = this._folderUri ? Gio.File.new_for_uri(this._folderUri).get_path() || '' : '';
    }

    _check() {
        const due = this._library.isDue(this._interval, now());
        if (due) this._getNewPicture(true);
        return due;
    }

    // While the background is kept, an automatic picture only joins the list.
    _getNewPicture(automatic = false) {
        return this._work('Getting a new picture…', 'Could not get a new picture. Your current background stays.', async () => {
            const picture = await this._fetch();
            if (automatic && this._keep && this._library.current) {
                this._library.add(picture, now());
            } else {
                this._library.show(picture, now());
                this._setBackground(picture);
            }
            this._library.clean(now());
            this._showCurrent();
            await this._fillGaps();
        });
    }

    _pick(picture) {
        return this._work('Getting this picture…', 'Could not get this picture. Your current background stays.', async () => {
            if (!this._library.fileFor(picture).query_exists(null)) {
                const file = this._library.fileFor(this._library.place(picture));
                await download(this._session, picture.imageUrl, file, this._cancellable);
            }
            this._library.pick(picture.id, now());
            this._setBackground(picture);
        });
    }

    // Runs one job at a time and tells in the menu how it goes.
    async _work(busyText, errorText, job) {
        if (this._busy) return;
        this._busy = true;
        this._newPicture.setSensitive(false);
        this._showCurrent(busyText);

        let status = '';
        try {
            await job();
        } catch (e) {
            if (this._cancellable.is_cancelled()) return; // removed from the panel, nothing left to update
            this._log(e.message);
            status = errorText;
        }
        this._busy = false;
        this._newPicture.setSensitive(true);
        this._showCurrent(status);
    }

    async _fetch() {
        for (const source of SOURCES) {
            try {
                const pictures = source.parse(await fetchText(this._session, source.url(this._region), this._cancellable));
                const picture = this._library.place(this._library.choose(pictures));
                await download(this._session, picture.imageUrl, this._library.fileFor(picture), this._cancellable);
                return picture;
            } catch (e) {
                if (this._cancellable.is_cancelled()) throw e;
                this._log(`${source.name}: ${e.message}`);
            }
        }
        throw new Error('No source had a picture');
    }

    // Days without a picture, such as the first week, show Bing's picture of that day.
    // Only small previews are downloaded until one is picked.
    async _fillGaps() {
        try {
            if (this._library.hasGaps(now())) {
                const pictures = ARCHIVE.parse(await fetchText(this._session, ARCHIVE.url(this._region), this._cancellable));
                this._library.fillGaps(pictures, now());
            }
            for (const picture of this._library.recent(now())) {
                const preview = this._library.previewFor(picture);
                if (picture.previewUrl && !preview.query_exists(null))
                    await download(this._session, picture.previewUrl, preview, this._cancellable);
            }
        } catch (e) {
            if (this._cancellable.is_cancelled()) throw e;
            this._log(`Older pictures: ${e.message}`); // nice to have, so not worth an error in the menu
        }
    }

    _setBackground(picture) {
        // Cinnamon's own slideshow would replace the picture again.
        this._slideshow.set_boolean('slideshow-enabled', false);
        if (this._background.get_string('picture-options') === 'none')
            this._background.set_string('picture-options', 'zoom');
        this._background.set_string('picture-uri', this._library.fileFor(picture).get_uri());
    }

    _log(message) {
        if (this._network.network_available) // being offline is nothing to report every 10 minutes
            global.logError(`[${this._uuid}] ${message}`);
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new WallpaperOfTheDayApplet(metadata, orientation, panelHeight, instanceId);
}
