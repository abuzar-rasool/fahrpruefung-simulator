---
name: add-city
description: Add or rebuild a real German city or TÜV test centre in Glowlane. Load when you build, check or register city data.
---

# Add a city or test centre

Never edit `public/towns/` by hand. The tools write it. The fields of a record, the checks and the data sources are in
[docs/CITIES.md](../../docs/CITIES.md).

1. Add a record to `tools/cities.json`.
2. Try it: `npm run city:add -- <id> --out=<folder outside public/>`.
3. Publish it: `npm run city:add -- <id>`. This builds map, ground, street facts, kerbs and skyline, and replaces nothing if
   the check fails.
4. Register it. The command prints a record and a list of junctions:
   - record in `js/data/cities.js`, with German and English names and lines
   - three to five junctions in `js/data/hotspots.js`
   - name in `REAL` in `public/boot.js`
   - picture: `npm run place-pics -- --only <id>`
   - all data sources in `docs/CREDITS.md`, and licence texts in `public/licenses/` if a licence asks for them
   - name in `README.md` and in the place lists of `.github/ISSUE_TEMPLATE/`
5. Check it: `npm run city:check -- <id>`, then
   `node --test test/unit/city-check.test.js test/unit/places.test.js test/unit/townpick.test.js test/unit/documents.test.js`.
6. Look at it: `npm start`, then `http://localhost:8765/drive.html?town=<id>&city=1&nointro&mute`.
7. Commit, then run `npm run test:online -- cities`.
