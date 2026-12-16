#!/usr/bin/env bash
# Runs on a Mac (GitHub Actions). Signs the built app ad-hoc, then packages it.
#
# Without a paid Apple Developer account the app can't carry a Developer ID signature.
# Apple Silicon Macs still need *some* signature or macOS calls the app "damaged", so we
# give it an ad-hoc one. People then see "Apple can't verify this app" the first time, and
# open it once from System Settings → Privacy & Security → Open Anyway.
set -euo pipefail
cd "$(dirname "$0")/.."
APP="$(ls -d dist/mac-universal/Atelier.app)"
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"
echo "signed ad-hoc: $APP"

# Zip (for anyone who prefers it) and a disk image with the usual drag-to-Applications layout.
rm -f dist/Atelier-mac.zip dist/Atelier-mac.dmg
ditto -c -k --keepParent "$APP" dist/Atelier-mac.zip
STAGE="$(mktemp -d)"
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
hdiutil create -volname "Atelier" -srcfolder "$STAGE" -ov -format UDZO dist/Atelier-mac.dmg
ls -lh dist/Atelier-mac.*
