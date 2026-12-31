# Wallpaper of the Day

A new wallpaper every day on Linux Mint, like Windows does. It is a small, native applet for the Cinnamon desktop.

![A Cinnamon desktop with the applet's menu open. The menu shows the title, story and credit of the current picture, and previews of the last 8 days.](docs/desktop.jpg)

- **New pictures by themselves.** They come from Windows Spotlight in 4K. If Spotlight fails, Bing's picture of the day takes its place.
- **Daily, or more often.** Choose every day, or every 1, 3, 6 or 12 hours. The applet catches up after sleep, shutdown or being offline.
- **The story behind the picture.** Click the panel icon for its title, description and credit.
- **The last 8 days.** Click a preview to go back to that picture.
- **Keep a picture you like.** Tick **Keep this background** in the menu. New pictures still join the previews, but the background stays.
- **Light.** It is plain JavaScript that Cinnamon loads itself, with no background service and no extra packages. It uses about 1 MB of memory, or 4 MB once you have opened the menu.

## Install

You need Cinnamon 6.0 or newer, which comes with Linux Mint 21.3 and later. `cinnamon --version` tells you which one you have.

```sh
git clone https://github.com/vytautaska/wallpaper-of-the-day.git
cd wallpaper-of-the-day
./install.sh
```

Then right-click the panel, choose **Applets**, select **Wallpaper of the Day** and click **+**.

The script only copies the applet to `~/.local/share/cinnamon/applets/`, so it doesn't need `sudo`.

> [!NOTE]
> The applet turns off Cinnamon's own background slideshow, which would otherwise replace the picture.

### Update

```sh
git pull
./install.sh
```

Then restart Cinnamon with <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Esc</kbd>. Your windows stay open.

### Uninstall

1. Choose another background, because the current one is among the files you are about to delete.
2. Right-click the panel, choose **Applets**, select **Wallpaper of the Day** and click **Uninstall**.
3. Delete the pictures: `rm -r ~/.local/state/wallpaper-of-the-day@vytautaska`. If you chose another folder for them, delete the `spotlight-*.jpg` and `bing-*.jpg` files there too.

## Settings

Right-click the panel icon and choose **Configure**.

![The settings window, with the three settings described below](docs/settings.png)

| Setting | What it does |
|---------|--------------|
| Change the picture | Every day (just after midnight, or when you next use the computer), or every 1, 3, 6 or 12 hours. |
| Region and language | Decides which pictures you get and the language of their stories, starting with the next picture. Only regions where Microsoft writes the stories are listed. |
| Save new pictures in | The folder for new pictures. If you leave it empty, that is `~/.local/state/wallpaper-of-the-day@vytautaska`. |

## Good to know

**What does "Keep this background" do?** While it is ticked, the background changes only when you click a preview or **Get another picture**, and then it keeps that one. Untick it, and the background changes again with the next new picture.

**How long are pictures kept?** For 8 days, and never more than 16 of them, at 2 to 4 MB each. The applet deletes only its own pictures and never touches other files. The picture on your desktop is never deleted, however old it is. But once you switch away from a picture older than 8 days, it is gone, so copy a favourite to another folder.

**Why are some of the last 8 days from Bing?** Spotlight has no archive, so the list is the applet's own history. Days without a picture, such as those before you installed it, show Bing's picture of that day.

**What if I'm offline?** Your current background stays, and the applet tries again when the connection is back.

**What does it send?** It has no account, tracking or analytics. It contacts only Microsoft's servers for Spotlight and Bing, and sends them the region you chose. Like any website you visit, they see your IP address.

**It only shows Bing pictures now.** Spotlight has no official public interface, so Microsoft can change it without notice. If this lasts for days, please [open an issue](https://github.com/vytautaska/wallpaper-of-the-day/issues).

**Something else is wrong.** Press <kbd>Alt</kbd>+<kbd>F2</kbd>, type `lg` and press <kbd>Enter</kbd> to open Cinnamon's debugger. Its **Log** tab shows the applet's errors, marked `[wallpaper-of-the-day@vytautaska]`. Please include them, and your Cinnamon version, when you open an issue.

## Development

There is no build step. Edit the files in `wallpaper-of-the-day@vytautaska/`, run `./install.sh` and restart Cinnamon.

| File | Job |
|------|-----|
| `applet.js` | Panel icon, menu, timer, setting the background |
| `sources.js` | Reads the answers of Spotlight and Bing |
| `net.js` | Downloads without blocking the desktop |
| `files.js` | Reads and writes files without blocking the desktop |
| `library.js` | Remembers the last 8 days, decides when a change is due, deletes old files |
| `settings-schema.json` | The settings window, drawn by Cinnamon |
| `po/` | The texts to translate, and their translations |

Run the tests before you send a change. They work offline and need only `cjs`, which comes with Cinnamon.

```sh
cjs tests/run.js
```

### The Cinnamon applet store

The `store/` folder holds what the store shows: its own readme, a screenshot and the author. To prepare a new version, run this with a clone of your fork of [cinnamon-spices-applets](https://github.com/linuxmint/cinnamon-spices-applets):

```sh
store/export.sh path/to/cinnamon-spices-applets
```

It copies the applet there in the store's layout, updates the texts to translate and runs the store's own check. It needs the packages `python3-polib`, `python3-pil` and `gettext`. Then commit the folder in your fork and open a pull request.

## License

The code is available under the [MIT License](LICENSE).

The license doesn't cover the pictures that the applet downloads. They belong to the photographers and agencies credited in the menu, and are meant for use as your wallpaper, so ask the owner before using them for anything else.

The screenshot at the top uses public domain (CC0) photos in place of downloaded ones. The mountain is by Rosan Harmens. The previews are by Quino Al, Eric Li, Quangpraha, Jared Erondu, Brodie Vissers and Eberhard Grossgasteiger.

This is an independent project. It is not affiliated with or endorsed by Microsoft or Linux Mint. Windows and Bing are trademarks of Microsoft.
