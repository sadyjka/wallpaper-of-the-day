#!/bin/sh
# Installs the applet for the current user. Run it again after changing the code.
set -eu

uuid='spotlight-wallpaper@sadyjka'
source=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/$uuid
target=${XDG_DATA_HOME:-$HOME/.local/share}/cinnamon/applets/$uuid

mkdir -p "$target"
cp "$source"/* "$target"/

echo "Installed to $target"
echo "Add it with: right-click the panel > Applets > Spotlight Wallpaper > +"
echo "Already added? Restart Cinnamon to load the new code: Ctrl+Alt+Esc"
