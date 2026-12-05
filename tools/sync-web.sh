#!/bin/sh
# Kopierar webbappen in i Android-appen och lägger till shim.js (lokal lagring, Claude API, filsparning).
set -e
cd "$(dirname "$0")/.."
sed 's#<head>#<head><script src="shim.js"></script>#' web/index.html > app/src/main/assets/index.html
cp web/shim.bundle.js app/src/main/assets/shim.js
