# Spotlight Wallpaper

A small, native Cinnamon applet that gives Linux Mint a new desktop picture, like Windows does.

- Pictures come from Windows Spotlight in 4K. If Spotlight fails, Bing's picture of the day is used.
- The panel icon shows the picture's title, story and credit, and can fetch another picture.
- If both services are unreachable, your current background stays.

It is plain JavaScript that Cinnamon loads itself. There is no background service, no build step and nothing extra to install.

## Install

Needs Cinnamon 6.0 or newer (`cinnamon --version`).

```sh
./install.sh
```

Then right-click the panel, choose **Applets**, and add **Spotlight Wallpaper**.
After changing the code, run `./install.sh` again and restart Cinnamon with Ctrl+Alt+Esc.

The applet turns off Cinnamon's own background slideshow, because it would replace the picture again.
Pictures are kept in `~/.local/share/spotlight-wallpaper`.

## Status

- [x] Step 1: fetch a picture, set it, show what it is
- [ ] Step 2: change it automatically, pick from the last 8 days, delete older files
- [ ] Step 3: settings window (interval, region, folder)

Until step 2 is done, the applet looks for a new picture only when Cinnamon starts and when you ask for one, and it does not delete old pictures.

## Code

| File | Job |
|------|-----|
| `applet.js` | Panel icon, menu, setting the background |
| `sources.js` | Reads the answers of Spotlight and Bing |
| `net.js` | Downloads without blocking the desktop |
| `library.js` | Remembers which pictures were shown |

Run the tests with `cjs tests/run.js`. They work offline. Spotlight's service is undocumented, so if it changes, `sources.js` is the place to look.
