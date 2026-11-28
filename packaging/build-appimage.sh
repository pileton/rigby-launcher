#!/bin/bash
set -euo pipefail

NAME="rigby-launcher"
ROOT="$(dirname "$(dirname "$(readlink -f "$0")")")"
VERSION="${VERSION:-$(sed -n 's/^__version__ = "\(.*\)".*/\1/p' "$ROOT/rigby_launcher/__init__.py")}"
ARCH="${ARCH:-x86_64}"
BUILD="$ROOT/packaging/appimage-build"
APPDIR="$BUILD/RigbyLauncher.AppDir"

if [ -z "$VERSION" ]; then
  echo "Could not determine version" >&2
  exit 1
fi

rm -rf "$BUILD"
mkdir -p "$APPDIR/usr/share/$NAME" \
         "$APPDIR/usr/share/applications" \
         "$APPDIR/usr/share/icons/hicolor/256x256/apps"

cp -r "$ROOT/rigby_launcher" "$APPDIR/usr/share/$NAME/"
find "$APPDIR/usr/share/$NAME" -name '__pycache__' -type d -prune -exec rm -rf {} +
find "$APPDIR/usr/share/$NAME" -name '*.pyc' -delete
printf '%s\n' "$VERSION" > "$APPDIR/usr/share/$NAME/VERSION"

install -m755 "$ROOT/packaging/appimage/AppRun" "$APPDIR/AppRun"
install -m644 "$ROOT/packaging/appimage/rigby-launcher.desktop" "$APPDIR/$NAME.desktop"
install -m644 "$ROOT/packaging/appimage/rigby-launcher.desktop" "$APPDIR/usr/share/applications/$NAME.desktop"
install -m644 "$ROOT/packaging/appimage/rigby-launcher.png" "$APPDIR/$NAME.png"
install -m644 "$ROOT/packaging/appimage/rigby-launcher.png" "$APPDIR/usr/share/icons/hicolor/256x256/apps/$NAME.png"
ln -sf "$NAME.png" "$APPDIR/.DirIcon"

TOOL="${APPIMAGETOOL:-appimagetool}"
if ! command -v "$TOOL" >/dev/null 2>&1; then
  echo "appimagetool not found. Install it or set APPIMAGETOOL=/path/to/appimagetool" >&2
  exit 1
fi

ARCH="$ARCH" "$TOOL" --no-appstream "$APPDIR" "$ROOT/${NAME}-${VERSION}-${ARCH}.AppImage"
echo "Built: ${NAME}-${VERSION}-${ARCH}.AppImage"
