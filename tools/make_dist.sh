#!/bin/sh
# Builds dist/: the files a visitor's browser needs, ready for any static HTTPS host
# (GitHub Pages, Netlify, Cloudflare Pages, a web server). No build step, no server code.
#   sh tools/make_dist.sh            then test:  python3 -m http.server 8771 -d dist
# Left out: tools/, logs/, docs/, screenshots/, the Blender sources (models/, assets/ textures; the page has them
# embedded in js/data/models*.js) and the developer live log (js/dev/livelog.js + its script tag).
set -e
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist/audio
sed -e '/js\/dev\/livelog/d' -e '/Developer live log/d' -e 's# http://localhost:8766##' -e 's#     http://localhost:8766 is the developer live log (js/dev/, removed from the public build). -->#-->#' index.html > dist/index.html
cp -R js dist/ && rm -f dist/js/dev/livelog.js
cp audio/* dist/audio/
cp docs/PUBLISH.md dist/README.md
cp docs/CREDITS.md dist/CREDITS.md
touch dist/.nojekyll
if grep -q livelog dist/index.html; then echo "livelog tag still in dist/index.html" >&2; exit 1; fi
echo "dist/ ready: $(find dist -type f | wc -l | tr -d ' ') files, $(du -sh dist | cut -f1)"
