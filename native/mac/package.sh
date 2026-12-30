#!/bin/sh
# Builds dist/ERP X.app and a .dmg for Apple and Intel Macs.
# Signed for this computer only, unless SIGN_ID names a "Developer ID Application" certificate.
set -eu
cd "$(dirname "$0")"

swift build -c release --product ERPX --arch arm64 --arch x86_64
app="dist/ERP X.app"
rm -rf dist
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$(swift build -c release --arch arm64 --arch x86_64 --show-bin-path)/ERPX" "$app/Contents/MacOS/"
cp Info.plist "$app/Contents/"
cp ../shared/hi.json "$app/Contents/Resources/"
cp ../../osapp/src-tauri/icons/icon.icns "$app/Contents/Resources/"
codesign --force --options runtime --sign "${SIGN_ID:--}" "$app"

version=$(plutil -extract CFBundleShortVersionString raw Info.plist)
ln -s /Applications dist/Applications
hdiutil create -quiet -volname "ERP X" -srcfolder dist -format UDZO "dist-$version.dmg"
rm dist/Applications
mv "dist-$version.dmg" "dist/ERP X $version.dmg"
echo "dist/ERP X $version.dmg"
