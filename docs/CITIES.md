# Adding a city

One record describes a city, one command builds it, one check says if it is good enough. Nothing in `public/` changes
before the check passes.

## Build

1. Add a record to [tools/cities.json](../tools/cities.json):

   | Field | Meaning |
   |---|---|
   | `id`, `name` | lowercase id (folder and address), full name |
   | `state` | federal state as ISO code, for example `DE-HE`; picks the official sources |
   | `lat`, `lon`, `radius` | centre and half of the side of the square, in metres (700 to 1100 works well) |
   | `start` | where the first drive starts, near the test centre (`lat`, `lon`); without it the centre |
   | `seed` | layout number, 7 is fine |
   | `lod2Bulk` or `lod2` | official 3D buildings: `"area/archive"` of the state's download, or local files |
   | `trees` | name of a municipal tree register from the source table |

2. Try it without publishing: `npm run city:add -- <id> --out=<folder>`. The folder must lie outside `public/`.
3. Build it: `npm run city:add -- <id>`. The command loads the map, the ground cover, the street facts and the fitted kerb corners
   (`fits.json`) into `.district-cache/build/<id>/`, runs the check, and only then replaces `public/towns/<id>/v1/` in one step. The old
   folder moves to `.district-cache/previous/`. A build that lacks a file the published city has is refused.
4. Do the steps it prints at the end: the record in `js/data/cities.js`, three to five junctions in
   `js/data/hotspots.js` (it lists the ones with the most accidents), the name in `REAL` in `public/boot.js`, the
   picture (`npm run place-pics -- --only <id>`) and the sources in [CREDITS.md](CREDITS.md).
5. Run `npm run city:check -- <id>` and `npm test`.

A stopped build goes on where it stopped when you run the same command again. It starts from the beginning when the
record or a tool changed, or with `--fresh`. Downloads are kept; `--offline` uses only them.

Offenbach is the only whole city (`wholeCity`): it has its own outline, fitted kerbs and the Autobahn from
`tools/build_city.js`. After a new Offenbach build also run `npm run fidelity` and `npm run test:city`.

## Check

`npm run city:check -- <id>` works for every city; `npm test` runs it for all cities in `js/data/cities.js`.
Without an id it checks all of them, with `--dir=<folder>` a build that is not published. It looks at

- **streets:** connected with the start, no way that ends in a trap, plausible speed limits;
- **junctions:** every light turns green, crossing streets are not green together, signs do not contradict each other,
  crossing ways know about each other;
- **surroundings:** zebras and stops at a road, no trees or buildings on the carriageway;
- **exam routes:** three seeds give a route over open streets when the city offers the test;
- **files and registration:** complete tiles, matching street facts, the right credits, menu, picture, loading screen;
- **three demo drives:** no crash, nobody stuck for more than 150 seconds, and not more than one drive with a serious
  fault. A single one is a `note`, because the demo driver itself is not perfect; look at the place once.

`PROBLEM` lines fail the check and say what to do. `note` lines are small gaps of the real data that the game copes
with.

## Sources by federal state

`STATES` in [tools/city_sources.js](../tools/city_sources.js) holds, per state, the UTM zone, the 3D buildings (LoD2), the
aerial photographs, the tree registers, the traffic counts and the credit line of each. Only Hessen (`DE-HE`) is
filled in. A state without an entry still works: buildings, lawns and trees then come from OpenStreetMap, the command
says so, and only OpenStreetMap is credited. To add a state, enter its services there with the exact credit their
licence asks for, and describe them in [CREDITS.md](CREDITS.md).

The street facts (accidents, timetable, traffic counters) cover all of Germany. Real traffic signs come from
Mapillary for any place: put a free Mapillary token into `~/.config/glowlane/mapillary-token` or `MAPILLARY_TOKEN`.
Without one the city has the signs of OpenStreetMap only.

## Profile and mock test

Every city offers the mock test unless it is registered with `mockTest: false`; the check wants a route for three seeds.
`profile` says which one. With `'exam'` the graph has `areas`, the parts of town a test can visit, and the test drives
to one of them and over a country road or motorway. The build takes the names from OpenStreetMap and writes them only
if three seeds find such a route: a traffic light near the start and a fast road within the time of a test. Without
`areas` the profile is `'district'`: the test takes the tasks and roads inside the area. The check compares both.
