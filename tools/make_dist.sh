#!/bin/sh
set -e
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist/audio
sed -e '/js\/dev\/livelog/d' -e 's# http://localhost:8766##' index.html > dist/index.html
cp privacy.html dist/
cp -R js dist/ && rm -f dist/js/dev/livelog.js
if [ -f .env ]; then
  set -a
  . ./.env
  set +a
fi
if [ -n "$POSTHOG_KEY" ] && [ -n "$POSTHOG_HOST" ]; then
  printf "window.POSTHOG_CONFIG = { key: '%s', host: '%s' };\n" "$POSTHOG_KEY" "$POSTHOG_HOST" > dist/js/app/posthog-config.js
else
  printf 'window.POSTHOG_CONFIG = {};\n' > dist/js/app/posthog-config.js
fi
cp audio/* dist/audio/
cp docs/PUBLISH.md dist/README.md
cp docs/CREDITS.md dist/CREDITS.md
touch dist/.nojekyll
if grep -q livelog dist/index.html; then echo "livelog tag still in dist/index.html" >&2; exit 1; fi
echo "dist/ ready: $(find dist -type f | wc -l | tr -d ' ') files, $(du -sh dist | cut -f1)"
