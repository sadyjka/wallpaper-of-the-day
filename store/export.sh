#!/bin/sh
# Writes the applet into a copy of github.com/linuxmint/cinnamon-spices-applets,
# in the layout of the Cinnamon applet store. Usage: store/export.sh path/to/cinnamon-spices-applets
set -eu

uuid='wallpaper-of-the-day@vytautaska'
repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
spices=${1:?Usage: store/export.sh path/to/cinnamon-spices-applets}

[ -f "$spices/validate-spice" ] || { echo "$spices is not a copy of cinnamon-spices-applets" >&2; exit 1; }

# The store may add translations, so take those over before replacing the rest.
mkdir -p "$repo/$uuid/po"
for translation in "$spices/$uuid/files/$uuid/po"/*.po; do
    [ -f "$translation" ] && cp "$translation" "$repo/$uuid/po/"
done

rm -rf "${spices:?}/$uuid"
mkdir -p "$spices/$uuid/files"
cp -r "$repo/$uuid" "$spices/$uuid/files/"
cp "$repo/LICENSE" "$spices/$uuid/files/$uuid/"
cp "$repo/store/info.json" "$repo/store/README.md" "$repo/store/screenshot.png" "$spices/$uuid/"

cd "$spices"
./cinnamon-spices-makepot "$uuid"
cp "$uuid/files/$uuid/po/$uuid.pot" "$repo/$uuid/po/"
./validate-spice "$uuid"
