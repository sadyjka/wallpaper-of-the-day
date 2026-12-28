# Spotlight Wallpaper

A small, native Cinnamon applet that gives Linux Mint a new desktop picture, like Windows does.

- Pictures come from Windows Spotlight in 4K. If Spotlight fails, Bing's picture of the day is used.
- The picture changes every day, or every 1, 3, 6 or 12 hours (right-click the icon > Configure). It catches up after sleep, shutdown or being offline.
- The panel icon shows the picture's title, story and credit, and can fetch another picture.
- The menu shows the last 8 days. Click a preview to go back to that picture.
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
Pictures are kept in `~/.local/share/spotlight-wallpaper` and deleted after 8 days, or sooner when there are more than 16.

Spotlight has no archive, so the 8-day list is the applet's own history. Days without a picture, such as the first week, show Bing's picture of that day.

## Status

- [x] Step 1: fetch a picture, set it, show what it is
- [x] Step 2: change it automatically, pick from the last 8 days, delete older files
- [ ] Step 3: more settings (region, folder), measure memory use

## Code

| File | Job |
|------|-----|
| `applet.js` | Panel icon, menu, timer, setting the background |
| `sources.js` | Reads the answers of Spotlight and Bing |
| `net.js` | Downloads without blocking the desktop |
| `library.js` | Remembers the last 8 days, decides when a change is due, deletes old files |
| `settings-schema.json` | The settings window, drawn by Cinnamon |

Run the tests with `cjs tests/run.js`. They work offline. Spotlight's service is undocumented, so if it changes, `sources.js` is the place to look.
