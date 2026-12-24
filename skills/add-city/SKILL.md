---
name: add-city
description: Add or rebuild a real German city or TÜV test centre in Glowlane. Load when you build, check or register city data.
---

# Add a city or test centre

Never edit `public/towns/` by hand. The tools write it. The fields of a record, the checks and the data sources are in
[docs/CITIES.md](../../docs/CITIES.md).

1. Write the record: `npm run city:new -- "<name>"`. Confirm the start with a page of TÜV, DEKRA or a driving school, or give it with
   `--start=<lat>,<lon>`.
2. Try it: `npm run city:add -- <id> --out=<folder outside public/>`.
3. Publish it: `npm run city:add -- <id>`. This builds map, ground, street facts, kerbs and skyline, and replaces nothing if
   the check fails. Then it registers a new city in every file that names the cities, picks the practice junctions and takes the
   picture. `npm run city:register -- <id>` does this part alone.
4. Read what it wrote (`git diff`). It ends with a list of what is still to do. Licence texts go to `public/licenses/` if a licence asks for them.
5. Check it: `npm run city:check -- <id>`, then
   `node --test test/unit/city-check.test.js test/unit/places.test.js test/unit/townpick.test.js test/unit/documents.test.js`.
6. Look at it: `npm start`, then `http://localhost:8765/drive.html?town=<id>&city=1&nointro&mute`.
7. Commit, then run `npm run test:online -- cities`.
