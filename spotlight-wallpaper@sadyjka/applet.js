const Applet = imports.ui.applet;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const PopupMenu = imports.ui.popupMenu;
const St = imports.gi.St;

const { SOURCES } = require('./sources');
const { createSession, fetchText, download } = require('./net');
const { Library } = require('./library');

const today = () => GLib.DateTime.new_now_local().format('%Y-%m-%d');

class SpotlightWallpaperApplet extends Applet.IconApplet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);

        this._uuid = metadata.uuid;
        this._library = new Library(GLib.build_filenamev([GLib.get_user_data_dir(), 'spotlight-wallpaper']));
        this._background = new Gio.Settings({ schema_id: 'org.cinnamon.desktop.background' });
        this._slideshow = new Gio.Settings({ schema_id: 'org.cinnamon.desktop.background.slideshow' });
        this._cancellable = new Gio.Cancellable();
        this._session = createSession();
        this._busy = false;

        this.set_applet_icon_symbolic_name('preferences-desktop-wallpaper');
        this._buildMenu(orientation);
        this._showCurrent();
    }

    on_applet_added_to_panel() {
        const { current } = this._library;
        if (!current || current.date !== today())
            this._getNewPicture();
    }

    on_applet_clicked() {
        this._menu.toggle();
    }

    on_applet_removed_from_panel() {
        this._cancellable.cancel();
        this._menu.destroy();
    }

    _buildMenu(orientation) {
        this._menuManager = new PopupMenu.PopupMenuManager(this);
        this._menu = new Applet.AppletPopupMenu(this, orientation);
        this._menuManager.addMenu(this._menu);

        const addLabel = (box, style = null) => {
            const label = new St.Label({ style });
            label.clutter_text.line_wrap = true;
            box.add(label);
            return label;
        };
        const box = new St.BoxLayout({ vertical: true, style: 'width: 26em; spacing: 0.5em;' });
        this._title = addLabel(box, 'font-weight: bold;');
        this._description = addLabel(box);
        this._credit = addLabel(box, 'font-size: 0.85em;');
        this._status = addLabel(box, 'font-style: italic;');
        const info = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        info.addActor(box);
        this._menu.addMenuItem(info);

        this._menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._learnMore = new PopupMenu.PopupIconMenuItem('Learn more', 'web-browser', St.IconType.SYMBOLIC);
        this._learnMore.connect('activate', () =>
            Gio.AppInfo.launch_default_for_uri_async(this._library.current.infoUrl, null, null, null));
        this._menu.addMenuItem(this._learnMore);

        this._newPicture = new PopupMenu.PopupIconMenuItem('Get another picture', 'view-refresh', St.IconType.SYMBOLIC);
        this._newPicture.connect('activate', () => this._getNewPicture());
        this._menu.addMenuItem(this._newPicture);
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
        this.set_applet_tooltip(picture ? picture.title : 'Spotlight Wallpaper');
    }

    async _getNewPicture() {
        if (this._busy) return;
        this._busy = true;
        this._newPicture.setSensitive(false);
        this._showCurrent('Getting a new picture…');

        let status = '';
        try {
            const picture = await this._fetch();
            this._library.add(picture, today());
            this._setBackground(this._library.fileFor(picture));
        } catch (e) {
            if (this._cancellable.is_cancelled()) return; // removed from the panel, nothing left to update
            global.logError(`[${this._uuid}] ${e.message}`);
            status = 'Could not get a new picture. Your current background stays.';
        }
        this._busy = false;
        this._newPicture.setSensitive(true);
        this._showCurrent(status);
    }

    async _fetch() {
        for (const source of SOURCES) {
            try {
                const pictures = source.parse(await fetchText(this._session, source.url, this._cancellable));
                const picture = this._library.choose(pictures);
                await download(this._session, picture.imageUrl, this._library.fileFor(picture), this._cancellable);
                return picture;
            } catch (e) {
                if (this._cancellable.is_cancelled()) throw e;
                global.logError(`[${this._uuid}] ${source.name}: ${e.message}`);
            }
        }
        throw new Error('No source had a picture');
    }

    _setBackground(file) {
        // Cinnamon's own slideshow would replace the picture again.
        this._slideshow.set_boolean('slideshow-enabled', false);
        if (this._background.get_string('picture-options') === 'none')
            this._background.set_string('picture-options', 'zoom');
        this._background.set_string('picture-uri', file.get_uri());
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new SpotlightWallpaperApplet(metadata, orientation, panelHeight, instanceId);
}
