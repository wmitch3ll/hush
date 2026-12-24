#!/bin/sh
# uBlock Origin's scriptlets run inside every page, so the CODE is pinned to one reviewed release (tag 1.78.2). To update: look through the changes, then edit PIN.
# The rules that say where they run (uAssets) stay fresh, or YouTube and others would stop working; they can only pick from the pinned code.
set -e; PIN=6e0acf8de00de87d8982f14ae58a4fdcab258b19
rm -rf /tmp/ublock /tmp/uassets; git init -q /tmp/ublock; git -C /tmp/ublock fetch -q --depth 1 https://github.com/gorhill/uBlock $PIN; git -C /tmp/ublock checkout -q FETCH_HEAD
[ "$(git -C /tmp/ublock rev-parse HEAD)" = "$PIN" ]
git clone -q --depth 1 --branch gh-pages https://github.com/uBlockOrigin/uAssets /tmp/uassets
node "$(dirname "$0")/build-scriptlets.mjs" /tmp/ublock /tmp/uassets
