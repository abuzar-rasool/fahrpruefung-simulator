# Adding a city

One record describes a city. One command builds and checks it. Nothing in `public/` changes before the check passes.

## Build

1. Add a record to [tools/cities.json](../tools/cities.json):

   | Field | Meaning |
   |---|---|
   | `id`, `name` | id in small letters (folder and address), full name |
   | `state` | federal state as ISO code, for example `DE-HE`; it selects the official sources |
   | `lat`, `lon`, `radius` | centre, and half of the side of the square in metres (700 to 1100 works well) |
   | `start` | `lat`, `lon` of the first drive, near the test centre; without it the centre |
   | `seed` | number of the layout; 7 is fine |
   | `lod2Bulk` or `lod2` | official 3D buildings: `"area/archive"` of the state's download, or local files |
   | `trees` | name of a city's tree list from the source table |

2. Try it: `npm run city:add -- <id> --out=<folder>`. The folder must be outside `public/`.
3. Build it: `npm run city:add -- <id>`. It builds the map, the ground, the street facts, the kerb corners and the parking bays in
   `.district-cache/build/<id>/` and checks them. Then it replaces `public/towns/<id>/v1/` in one step. The old folder moves to
   `.district-cache/previous/`. The command refuses a build that lacks a file of the published city.
4. Register the city. The command prints the record and the junctions with the most accidents:
   - the record in `js/data/cities.js`
   - three to five junctions in `js/data/hotspots.js`
   - the name in `REAL` in `public/boot.js`
   - the picture: `npm run place-pics -- --only <id>`
   - the sources in [CREDITS.md](CREDITS.md)
   - the name in the README and in the place lists in `.github/ISSUE_TEMPLATE/`
5. Run `npm run city:check -- <id>` and `npm test`.

If a build stops, run the same command again: it goes on where it stopped. It starts again from the beginning if the record or a tool
changed, or with `--fresh`. With `--offline` it uses only files that it has downloaded before.

`npm run city:bays -- <id>` finds only the parking bays again (`bays.json`). A bay stands where no building, tree or fence is in the way.

Offenbach is the only whole city (`wholeCity`). `tools/build_city.js` gives it its own outline and the Autobahn. After a
new build of Offenbach also run `npm run fidelity` and `npm run test:city`.

## Check

`npm run city:check -- <id>` checks one city; without an id it checks all. With `--dir=<folder>` it checks a build that is not
published. `npm test` checks every city in `js/data/cities.js`.

- **Streets** connect with the start, never end in a trap and have sensible speed limits.
- **Junctions:** every light turns green, crossing streets are never green together, and signs do not contradict each other.
- **Surroundings:** zebras and stops are at a road. No tree or building stands on it.
- **Mock test:** three seeds give a route, if the city offers the test.
- **Files:** tiles, street facts, credits, menu, picture and loading screen are complete.
- **Three demo drives:** no crash, nobody stands for more than 150 seconds, at most one drive with a serious fault.

`PROBLEM` fails the check and says what to do. `note` is a small gap in the data that the game accepts. One demo drive with a serious
fault is a `note`, because the demo driver is not perfect. Look at that place once.

## Sources by federal state

`STATES` in [tools/city_sources.js](../tools/city_sources.js) holds the sources of each state: UTM zone, 3D buildings (LoD2), aerial
photographs, tree lists, traffic counts and credit lines. Only Hessen (`DE-HE`) is there.

- **A state without an entry works too.** Buildings, lawns and trees then come from OpenStreetMap.
- **To add a state,** enter its services with the exact credit that their licence asks for. Describe them in [CREDITS.md](CREDITS.md).
- **Street facts** (accidents, timetable, traffic counts) cover all of Germany.
- **Real traffic signs** come from Mapillary. Put a free token into `~/.config/glowlane/mapillary-token` or `MAPILLARY_TOKEN`.
  Without it the city has only the signs of OpenStreetMap.

## Profile and mock test

Every city offers the mock test, unless its record has `mockTest: false`.

- **`'exam'`:** the graph has `areas`, the parts of town that a test can visit. The test drives to one of them and over a country road
  or motorway. The build writes `areas` only if three seeds find such a route: a traffic light near the start and a fast road within
  the time of a test.
- **`'district'`:** the graph has no `areas`. The test uses the tasks and roads inside the area.

The check compares `profile` with the graph.
