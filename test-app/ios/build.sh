#!/bin/bash
# Builds P4PTest.app for the iPhone simulator into the folder given.
set -e; cd "$(dirname "$0")"; export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
A="$1/P4PTest.app"; mkdir -p "$A"; cp Info.plist "$A/"
xcrun -sdk iphonesimulator swiftc -D DEBUG -module-name P4PTest -parse-as-library -swift-version 5 -target arm64-apple-ios16.4-simulator App.swift -o "$A/P4PTest"
codesign -s - --force "$A"; echo "built $A"
