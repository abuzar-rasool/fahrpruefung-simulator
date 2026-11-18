#!/bin/sh
set -e
cd "$(dirname "$0")/.."
npx vite build --logLevel warn
cp docs/PUBLISH.md dist/README.md
cp docs/CREDITS.md dist/CREDITS.md
touch dist/.nojekyll
if grep -rq "localhost:8766" dist/index.html; then echo "developer log address still in dist/index.html" >&2; exit 1; fi
echo "dist/ ready: $(find dist -type f | wc -l | tr -d ' ') files, $(du -sh dist | cut -f1)"
