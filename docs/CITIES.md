# Adding a city

Two commands make a city:

```
npm run city:new -- "Bamberg"
npm run city:add -- bamberg
```

The first one writes the record of the city. The second one builds, checks and registers it. Nothing in `public/` changes before the
check passes.

This page is all you need, as a person or as a coding agent. You also need Node.js 20 or newer, `npm install`, and some
GB of free disk space: a city of 180 km² needs about 2 GB of downloads, Munich about 7 GB. Building tiles that come as
plain `.gml` files are stored packed (`.gml.gz`), which takes about a tenth of the space or less. After each step the build
writes its time and the peak memory so far.

**Rules**

- Never edit files in `public/towns/` by hand. A fault there is a fault in a tool, in the record or in OpenStreetMap.
- Never weaken a check so that a city passes. Say what is missing.
- Use a source only when its licence clearly allows it, and credit it.

## The steps

1. Look for an issue about the city, or open one, and say that you work on it.
2. Choose the area and the start: [Whole city or district](#whole-city-or-district), [Choosing the start](#choosing-the-start).
3. Look if the state is known: [Sources by federal state](#sources-by-federal-state).
4. Build, check and register until the result says "ready": [Build](#build), [Check](#check).
5. Make the page with pictures and look at the city yourself: [What a person must check](#what-a-person-must-check).
6. Open the pull request: [Pull request](#pull-request).

## Build

1. Run `npm run city:new -- "<name>"`. It asks OpenStreetMap for the boundary, the state, the centre, the test centres and the
   number plates, and picks the smallest download. When several places have the name, it lists them. It writes the record to
   [tools/cities.json](../tools/cities.json). Confirm the start yourself: [Choosing the start](#choosing-the-start). Give
   `--start=<lat>,<lon>` if you know the test centre. The fields of a record:

   | Field | Meaning |
   |---|---|
   | `id`, `name` | lowercase id (folder and address), full name |
   | `state` | federal state as ISO code, for example `DE-HE`; picks the official sources |
   | `lat`, `lon` | centre of the city; the origin of its map |
   | `relation` | OpenStreetMap relation of the city boundary: builds the whole city |
   | `extract` | path of the [Geofabrik](https://download.geofabrik.de/) extract that holds the city, for example `europe/germany/berlin` |
   | `autobahn` | only to overrule the build, which looks for the Autobahn itself. Motorway of the mock test: `ref` and the numbers of two or three `exits` (from, to, and one further on for a missed exit) |
   | `radius` | only for a district: half of the side of a square, in metres (700 to 1100 works well), instead of `relation` and `extract` |
   | `start` | where the first drive starts, near the test centre (`lat`, `lon`); without it the centre |
   | `startConfirmed` | `false` while the start is only a proposal: the check then names it. Leave it out when a person has confirmed the test centre |
   | `startSource` | who names the start or the test centre: the address and the page. The result shows it while the start is not confirmed |
   | `plates` | letters on the number plates: those of the city first, then those of the areas around it |
   | `nameEn` | English name, if it is another one |
   | `seed` | layout number, 7 is fine |
   | `mapillary` | `false` leaves out the real traffic signs, until their licence and quality are checked for this city. A box (`s`, `w`, `n`, `e`) asks for them only there |
   | `lod2Bulk` or `lod2` | official 3D buildings in Hessen: `"area/archive"` of the state's download, or local files. Berlin and North Rhine-Westphalia offer 1 km tiles, which the build picks itself. The servers of North Rhine-Westphalia refuse GitHub's computers: build a city there on your own computer |
   | `trees` | name of a municipal tree register from the source table |
   | `cities`, `starts`, `roads`, `shift` | only for several cities on one map, see [below](#several-cities-on-one-map) |

2. Try it without publishing: `npm run city:add -- <id> --out=<folder>`. The folder must lie outside `public/`.
   With `--graph` it makes only the streets, facts, kerbs and bays of a finished build again, for example when a tool reads something new from
   OpenStreetMap. Buildings and ground stay, only water and the outlines of bridges are read
   again. Kerbs and bays stay when only the look changes. It stops without a change if the streets themselves are different now.
3. Build it: `npm run city:add -- <id>`. The command puts the map, the ground cover, the street facts, the fitted kerb corners
   (`fits.json`) and the parking bays (`bays.json`) into `.district-cache/build/<id>/`, runs the check, and only then replaces `public/towns/<id>/v1/` in one step. The old
   folder moves to `.district-cache/previous/`. A build that lacks a file the published city has is refused.
4. The build then starts `npm run city:register -- <id>` itself. For a new city it writes the record in
   `js/data/cities.js`, the loading screen, the issue forms, the README line, [CREDITS.md](CREDITS.md), three to five practice
   junctions and the picture. A practice junction is taken only when test drives prove it: a careful driver gets through, and
   a driver who does not look gets the right fault. Read the names and lines once. After each later build it looks for the same
   junctions by their street names near the old place, proves them again and replaces only those that the new map has lost.
5. Name the sources of the city by hand in *Help › Sources* (`helpSources` in `drive.html`), in both languages, and in the source line of
   the README. Use the words of its `credit` in [tools/city_sources.js](../tools/city_sources.js). `test/unit/documents.test.js` fails without them.
6. Read the result. `npm run city:add` ends with it, and `npm run city:result -- <id>` shows it again. It says "ready", or lists each
   fault with what to do, a link to the place on the map and the address of the place in the game. It runs all checks of `city:check` and
   looks if the city has everything: streets, signs, lights, lamps, houses, trees, bus stops, test centre, starts, practice junctions. It
   also counts bridges, rivers and tram tracks: a zero there can be right, so compare it with the real city. `--dir=<folder>` tests a build
   that is not published, `--json=<file>` writes the result. "Look at this once" lists points that do not stop the city: a start that
   nobody confirmed, less than 10 % of the mock test outside town, a serious fault of the demo drive with its place.
   It also names streets that are too short before a give-way line, and places where oncoming cars have too little room, on a street or in
   a junction.
7. Run `npm run city:pictures -- <id>`. It makes one page, `screenshots/cities/<id>/index.html`, with up to 12 kinds of places by day, at
   night and in rain: test centre, bridge, large junction, tram, shops, houses, trees. It also measures the time until the menu is
   ready, the first download, the time for one picture and the memory of the game. Each may be at most 1.5 times as much as in Offenbach on the same computer.
   It takes about 10 minutes. `--result=<file>` puts the result of `--json` on the page.
8. Run `npm test`. The build of the website stops when all maps together are too large.

If a build stops, run the same command again: it goes on where it stopped. A finished step runs again only when its own tool, the record, a
file that it reads or its raw data changed. The build says why. `--fresh` makes all steps again. With `--offline` it uses only files that it
has downloaded before. `tools/inputs/<id>.json` keeps the list of the raw data of the published city: address, day, size and checksum
of each group. With `--same` the build stops when the raw data differ from that list.

### Build on GitHub

```
npm run city:online -- bamberg munich
```

This builds and checks the cities there, each in its own jobs, and brings the files back to `.district-cache/online/<id>/`. Your computer
only waits. `result.txt` says if the city is ready, which steps were made and which raw data changed. If a step stopped or a source
gave nothing, it says "not ready" and the reason. Start the same command again: it goes on after the last finished step.
When you have looked at the city, publish it with `npm run city:add -- bamberg --from=.district-cache/online/bamberg`.

- **The download failed** or your computer slept: `npm run city:bring -- <number of the run>` gets the finished files. They stay for 3 days.
- **A second run** makes only what changed. It must come from the same branch: GitHub keeps finished steps and raw data for each branch.
- **All data new:** add `--fresh`. **Proof that a build can be repeated:** `bamberg bamberg` builds it on two sets of computers and compares every file.
- **Raw data** stay in the cache of GitHub, never in a download. Cities may use at most 5 of its 10 GB; the tests need the rest. GitHub
  deletes what nobody used for 7 days. The next build then loads it again and names each source that changed.
- **A dated copy** on your computer: `npm run city:keep -- bamberg` puts the raw data with their checksums into `~/glowlane-map-data/`. It takes
  only files that are the same as on GitHub, from all worktrees on this computer. It loads a missing street map or accident file again.
- **The same day again:** `extractDate` in the record (for example `261201`) takes the street map of a fixed day. Geofabrik keeps the first day
  of a month for about three months.
- **North Rhine-Westphalia:** GitHub cannot reach the servers of this state. Build such a city on your computer.
- Build a city for a release always there: another kind of processor can round the last digit of a number in another way.

## Whole city or district

A whole city is the normal case. The build reads the boundary relation from the extract, adds a margin of 150 m and the
roads that lead out of the city, and takes the exits of the Autobahn from the map. A district is a square around a
test centre; use it only when a whole city is not wanted.

Limits below 20 km/h that the game has no sign for become the next lower one (15 becomes 10), and zebras in car parks are left
out.

Offenbach has its own build in `tools/build_city.js`: a boundary with country roads and the A 3 outside the city. After a new Offenbach build also run `npm run fidelity` and `npm run test:city`.

## Several cities on one map

A record with `cities` builds one map with one origin, so streets run through the city limits without a cut. The record
`rhein-main` joins Frankfurt and Offenbach. To add a neighbour, add it to the list. The game cannot load such a map yet,
so the build needs `--out=<folder>`.

| Field | Meaning |
|---|---|
| `cities` | `id`, `name` and boundary `relation` of each city; all lie in the one `extract` |
| `starts` | `id`, `name`, `lat`, `lon` of each start; `test: true` marks a test centre, where mock tests begin; the others are for free roam. Mark a place only when a source confirms that practical tests start there. `autobahn` is the motorway near this start, as above. `pack` names the published folder that this start had before, so its practice junctions and checks move with it. `town` names a start whose surroundings were measured by hand, today only `offenbach` |
| `roads` | roads to keep outside the cities: `ref` and `class` (OpenStreetMap `highway`) choose them, `box` limits them, `margin` is the width of the strip in metres |
| `testArea` | metres around every test centre in which all roads belong to the map, also beyond the city limits. It is this one value; the graph carries it as `testArea` |
| `mapillary` | the box of the real signs from Mapillary; with `cities` only signs in these cities and on `roads` are used |
| `shift` | metres added to all positions. Places, trees and fronts of a hand-measured `town` are carried over to this origin; with the origin of the town they keep their numbers |

Motorways and trunk roads that leave the cities and come back within 6 km are kept without an entry in `roads`. An entry that
matches no road stops the build.

The graph then has, besides the usual fields:

- `testArea`: the distance around a test centre in metres that the map covers with all roads. `junctions` lists the exits of all
  motorways there with number and name;
- `cities`: `id`, `name`, `relation` and `outline` (rings of x, z) of each city;
- `starts`: `id`, `pack`, `name`, `city`, `at` (x, z), `test`, `exam` (three seeds give a full test route from here), `exits` (the
  exits of its motorway) and `geo`, the origin of the city's own pack. `startFrom(graph, id)` in `js/core/starts.js` gives the same map seen from one start, and `carriedOver` moves a
  point of the old pack;
- `limits`: `outside` and `unsure` as in every city, and the city-limit signs 310 and 311 as `rows` of edge, position along it in thousandths, direction of travel into the town (1 or
  -1), the town entered and the town left (places in `names`, empty when unknown), and 1 for a sign mapped in OpenStreetMap or 0 for a place where a street crosses
  the boundary between two cities of the list and no sign is mapped within 400 m. A sign without a tagged direction points to the
  side with more houses;
- `areas`: also every `place=suburb` that the hand-checked list of a town does not have.

## Well-known places

`landmarks` in the graph of a whole city lists places for a map: `[name, kind, x, z, famous]`. `kind` is `station` (railway, S-Bahn,
U-Bahn), `harbour`, `hospital`, `museum`, `shopping`, `stadium` or `square`, and `famous` is 1 when OpenStreetMap links the place to
Wikipedia or Wikidata. The rules are in `tools/landmarks.js`.

## Age of each house

Every map build writes one number for each building part into the map tiles, in a table of its own. The city check fails without it.
`node tools/build_house_kinds.js <city>` does only this step. The number is the kind plus 16 times the wall that looks to the street.

| Kind | House | Source |
|---|---|---|
| 1 to 5 | built before 1919, 1919 to 1949, 1950 to 1979, 1980 to 1999, since 2000 | Zensus 2022, 100 m cells, all of Germany |
| 6, 7, 8 | church with a slate, copper or tiled roof | OpenStreetMap |
| 9, 10, 11 | palace, monastery, old town hall or old museum with a slate, copper or tiled roof | OpenStreetMap |
| 0 | not known: the game guesses from use, height and roof | |

- The census only counts the houses of each age in a cell. The oldest-looking houses get the oldest years.
- A building is old when OpenStreetMap says so: `heritage`, `historic`, or a `start_date` before 1919. A later `start_date` wins.
- A large building with a sloped roof is also old when 70 % of the houses in its cell are from before 1919.
- In a state that keeps its houses apart (Bavaria), the ages use only the houses and the census. The old buildings of OpenStreetMap lie in
  `old-places.json`. The game adds them and the street wall while it loads (`js/render/house-places.js`).
- A palace without a mapped roof gets the usual roof of the old houses in its city. The rules are in `tools/old_buildings.js`.
- `js/render/house-age.js` turns the kind into walls, windows, roof and balconies.
- A colour or number of floors from OpenStreetMap wins over this rule. A recorded front wins over both.

## Trees

The game shows the trees of OpenStreetMap and of the tree register of a city. It adds none along streets.

A city without a register also gets large street trees from the aerial photographs (`tools/photo_trees.js`, part of the ground cover):

- not in a state that keeps its houses apart (Bavaria);
- only from photographs taken between 1 June and 15 September. `flown` in `tools/city_sources.js` names the layer and field with the date.
  Use `leaves: true` if all photographs of a source are from summer;
- only crowns with a radius of 3.2 m or more, at most 4 m beside a street;
- never on a road, path, junction or crossing, at a bus stop, or where the tree hides a sign or a traffic light;
- never within 5 m of a mapped tree.

Height and kind are estimates. All these trees in one street are of one kind. `cover.bin` adds 16 to their kind: a second build replaces them,
and the game draws them with the normal tree model.

## House fronts seen in the street

`fronts.json` in the folder of a map holds fronts that somebody looked at, and `index.json` names it in `fronts` (`file`, `bytes`).
Any map can have the file; the game draws the other houses from their facts as before.

```json
{ "version": 1, "attribution": ["credit"], "fronts": { "481.7,-1093": { "normal": [1, 0], "wall": 14803645, "rows": 7 } } }
```

The key is the centre `x,z` of the building part, exactly as it stands in its tile. All fields of a front are optional:

| Field | Meaning |
|---|---|
| `normal` | direction from the wall to the street as [x, z] |
| `wall` | colour of the wall as a number |
| `rows` | rows of windows |
| `ribbon` | `true` for windows in bands |
| `shops` | signs over the doors as `[x, z, name]` |
| `openCanopy` | `true` for a roof on posts without walls |

The build takes the fronts of a hand-measured `town`, gives each the key of the building part at most 1 m away and stops when a front
has no building.

## Checking a joined map

`npm run city:check -- <id> --dir=<folder>` tests the exam routes and drives from every start. Four more tools help:

- `node tools/plan_routes.js --dir=<folder> --seeds=1-10 --reach` plans mock tests from every test centre and lists their time and
  length, the kilometres at 70 or more outside town and on the Autobahn, and why a route has none. `--reach` also plans each route
  without Autobahn once more with it, to see if it would fit;
- `node tools/compare_packs.js --dir=<folder>` compares the map with the published packs of its starts: streets, lights, signs,
  buildings, trees, shops and facades. Signs, fronts, trees and places are also compared one by one, same thing at the same place;
- `npm run fidelity -- --dir=<folder>` measures the Offenbach part against the stored reference and its limits;
- `node tools/trip.js --dir=<folder> --from=<start> --to=<start>` drives from one start to another without a picture and reports the
  time to lay out the map, crashes and faults.

## Check

`npm run city:check -- <id>` checks one city; without an id it checks all. With `--dir=<folder>` it checks a build that is not
published. `npm test` checks every city in `js/data/cities.js`.

- **streets:** connected with the start, no way that ends in a trap, plausible speed limits;
- **junctions:** every light turns green, crossing streets are not green together, signs do not contradict each other,
  crossing ways know about each other;
- **surroundings:** zebras and stops at a road, no trees or buildings on the carriageway;
- **signs:** the number of different signs and street name plates, and the size of the picture that holds all signs but the
  street names. Above 8,192 in either direction many graphics cards refuse it and the game stays black. Above 4,096 some
  old phones may refuse it too. Only the joined map is higher, with 5,120, so this is still an open question there;
- **what the data names is on the map:** every sign on its street, every light, exit and place at a street, every front at a building;
- **what a joined map must keep:** every sign, front, tree and place of the published packs of its starts, at the same place
  (0.15 m, and for a sign half a step of its position along the street). A shift with a known reason is a note;
- **exam routes:** three seeds give a route over open streets when the city offers the test. A `note` gives the share of the driving
  time outside town (country roads and Autobahn). [FeV annex 7, no. 2.4](https://www.gesetze-im-internet.de/fev_2010/anlage_7.html) asks for about half,
  if possible with Autobahn or a divided road with two lanes each way;
- **files and registration:** complete tiles, matching street facts, the right credits, menu, picture, loading screen;
- **three demo drives:** no crash, nobody stuck for more than 150 seconds, and not more than one drive with a serious
  fault. A single one is a `note`, because the demo driver itself is not perfect; look at the place once.

- **town limits:** a `note` says how many kilometres lie outside town, behind the yellow sign, and how many are not sure. Those
  count as town;
- **road surface:** kilometres of asphalt, paving, cobbles and poor road, and the speed bumps and raised crossings, as a
  `note`. They come from `surface`, `smoothness` and `traffic_calming` in OpenStreetMap by the table in
  `tools/city_surfaces.js`. Asphalt and streets without these tags are not stored: the game takes asphalt;
- **lamps:** `lit` in `graph.json` lists the streets with (`yes`) and without lamps (`no`), from `lit` in OpenStreetMap. In the game
  it is `e.lit`. A street in neither list has no data;
- **Autobahn:** the two sides never lie over each other, and the central barrier stands in no lane. `placements` in `graph.json` says how many
  lanes lie left of the line that OpenStreetMap draws, from its tag `placement` (`tools/city_placements.js`). `js/core/motorway.js` lays the
  lanes beside this line and places the barrier. `node tools/add_placements.js <id>` adds the field to a finished map whose streets have
  changed in OpenStreetMap;
- **look:** signs, trees, shops and lamps for each km of town street, the share of green ground, and for how many houses the
  front, the wall colour and the number of floors are known. These lines are `note` only: they say how much of the place is
  real data, not if it resembles the real street. `npm run city:look` prints them alone, in seconds.

`PROBLEM` lines fail the check and say what to do. `look` lines name a place that a person must look at once. `note` lines are small gaps of the real data that the game copes
with.

The check leaves out a one-way street that only leads out of a dead end, because no car starts there. Every other street that cannot be
reached or left is counted.

The build reads the trams from OpenStreetMap: the tracks as `tram`, turned round where `railway:preferred_direction=backward` or `oneway=-1`
says so, and `tramPoints` for St Andrew's crosses (`crossing:saltire=yes` or sign DE:201 at a road crossing) and for the stops. A stop
counts as `platform` when a platform lies within 4.5 m of the track, as `street` when it lies farther away and the track runs in a street.
A stop without a mapped platform is left out.

## What a person must check

The check cannot see the picture and does not know the real place. Run `npm start` and open
`http://localhost:8765/?town=<id>&nointro&mute`.

- [ ] **The start is a real test centre.** A page of TÜV or DEKRA or a local driving school says that driving tests start there. An
      office that only hands out licences is not enough. Without such a page keep `"startConfirmed": false` and say so.
- [ ] **The game shows a picture** at the start, on a main street, in a 30 zone, in the old town, on a country road and on the Autobahn, by
      day, by night and in rain. Nothing floats, no house or tree stands on the road.
- [ ] **It looks like the real place.** Compare with street photographs. They are only for looking: do not put them into the
      repository, an issue or a pull request. The real place is the measure, not another city of the game.
- [ ] **One full mock test** goes to its end, and the examiner is right.
- [ ] **Every `note` of the check** was looked at once.
- [ ] **The licences** of new sources were read on the page of the provider.

## Faults we met

| What you see | Why | What to do |
|---|---|---|
| Black screen, no error | the picture with all signs is too large for the graphics card | the check reports the size; leave out signs by a rule, not by hand |
| "No LoD2 coverage" or no buildings | wrong state, archive or tile size, or another form of CityGML | read one file alone with `readBulk` in `tools/lod2_bulk.js` |
| Trees or houses stand on the road | wrong UTM zone (32 or 33) | correct `utmZone` of the state |
| No route for the mock test | the start lies in a closed-off block, or no fast road is near | move the start to another street right at the test centre; when that does not help, improve the planner |
| A server sends 502 or drops the line | public map services are often busy | run the same command again, downloads are kept |
| One step takes very long in a large city | it compares everything with everything | measure which step it is and repair the tool |
| Few trees | there is no tree register, not few real trees | look for a register of the city |

## Pull request

1. Work on a branch from `main`, for example `feature/add-hanau`. One city for each pull request; a new state or a repaired tool
   goes into its own pull request before it.
2. It holds the record, the folder `public/towns/<id>/v1/`, the entries of step 4 under [Build](#build), and a line in the CHANGELOG. Downloads and build folders stay out.
3. Run `npm run format && npm run lint && npm run typecheck && npm test && npm run test:e2e`. When you changed a tool, also run
   `npm run test:city` and `npm run fidelity`: the other cities must stay the same.
4. Open it as a draft with the [template](../.github/pull_request_template.md) and `Closes #<issue>`. Add the output of
   `npm run city:check -- <id>`, some pictures of the game, the list above, and what is missing or only a guess.
5. Mark it ready for review when all points are done. CI starts then. [CONTRIBUTING.md](../CONTRIBUTING.md) has the general rules.

## Sources by federal state

`STATES` in [tools/city_sources.js](../tools/city_sources.js) holds, per state, the UTM zone, the 3D buildings (LoD2), the
aerial photographs, the tree registers, the traffic counts and the credit line of each. Hessen (`DE-HE`),
Berlin (`DE-BE`), North Rhine-Westphalia (`DE-NW`), Bavaria (`DE-BY`),
Baden-Württemberg (`DE-BW`) and Hamburg (`DE-HH`) are filled in. No city in Baden-Württemberg was built yet. Hamburg offers no
aerial photographs with infrared, so its lawns come from OpenStreetMap. A state without an entry still works: buildings, lawns and trees then come from OpenStreetMap, the command
says so, and only OpenStreetMap is credited.

To add a state:

1. Find the 3D buildings (LoD2), the aerial photographs with infrared and a tree register at the state's survey office.
2. Read the licence on the page of the office itself. dl-de/zero-2.0 asks for nothing, dl-de/by-2-0 asks for a credit. Both allow
   mixing with OpenStreetMap data.
3. **CC BY 4.0 (Bavaria) must stay apart** from OpenStreetMap data, which is under the ODbL. Write `apart: true` at the buildings of
   such a state. Then house shapes come only from the state, no houses from OpenStreetMap fill the gaps, and floors, wall
   colours and cuts at roads lie in a table of their own at the end of each tile. `houses.json` holds only house shapes,
   `shop-names.json` only shops, `old-places.json` only old buildings. The game joins them while it loads. `tools/check_apart.js` fails when a file mixes the two.
   The building ages have their own table too, and each tile names the source of each table.
   The build says how many houses are missing.
4. Read one small real file with `readBulk` before you load a city. No buildings means that the file has another form.
5. In the infrared picture the first channel must be near infrared and the second red.
6. Enter the services in `STATES` with the exact credit the licence asks for, add a test with a small sample, and describe them in
   [CREDITS.md](CREDITS.md).

The 3D buildings of a state also contain bridges (`bldg:function` `53001_18…`). The build leaves them out: the game draws
its own bridges. `node tools/remove_bridges.js <id>` takes them out of a published city and leaves the streets and all other houses as
they are. It also writes the places of the bridges into `tools/official_bridges.json`, and a test looks for houses there.

The street facts (accidents, timetable, traffic counters) cover all of Germany. Real traffic signs come from
Mapillary, but its terms are still open: leave `"mapillary": false` for a new city. For the cities that have them, put a free Mapillary token into `~/.config/glowlane/mapillary-token` or `MAPILLARY_TOKEN`.
Without one the city has the signs of OpenStreetMap only.

## Profile and mock test

Every city offers the mock test unless it is registered with `mockTest: false`; the check wants a route for three seeds.
`profile` says which one. With `'exam'` the graph has `areas`, the parts of town a test can visit, and the test drives
to one of them and over a country road or motorway. The build takes the names from OpenStreetMap and writes them only
if three seeds find such a route: a traffic light near the start and a fast road within the time of a test. Without
`areas` the profile is `'district'`: the test takes the tasks and roads inside the area. The check compares both.

## Choosing the start

A real start is worth more than a convenient one. When a route from there is hard to plan, improve the planner and leave the start.

Take the car park or the street of a real test centre, and name it "Start an der Prüfstelle" in the game. A mock test
needs, near the start:

- a traffic light within 1.5 km by road;
- a straight country road with 70 km/h or more that takes at least 55 seconds, within 4.5 km of the start or 2.1 km of
  a named part of town that is at most 3.6 km away;
- for the Autobahn part, two exits that are at most a few minutes apart.

The build leaves `areas` out when three seeds find no such route. Then look at the roads around the start before you
change anything else; neither weaken the check nor move to another test centre.

## Files of a large city

- `facts.json` stays below 60 KB. A city with more street facts gets one more file per 2 km square (`facts_<i>_<j>.json`);
  the game loads those within 3 km of the start, and the others when the car comes near.
- Towers of at least 70 m lie in `skyline` of the city's own `graph.json`. `js/data/skyline.js` holds only the towers
  that Offenbach and the Frankfurt districts share.
- The official data show a tower with a sphere or a platform as one solid block. `tools/known_towers.js` holds the true shape
  of such towers. Add a tower there when it looks wrong in the game.
- The part of a bridge outline (`man_made=bridge`) that lies over water goes into the tile as `decks`.
  The game closes the gaps between the roads and tracks there.
- `plates` in `js/data/cities.js` lists the letters on the number plates, the city's own first. Three of five cars have them.

## Trams

Every city with `tram` in its `graph.json` gets trams, without a setting. `tools/city_trams.js` reads the lines from OpenStreetMap
(`railway=tram`, no tunnels). A line with `railway:preferred_direction=backward` or `oneway=-1` is turned round, because the trams drive in the
direction of the line. `tramPoints` says what the lines cannot:

- `['cross', x, z]`: a St Andrew's cross (`crossing:saltire=yes` or sign DE:201). The game puts up sign 201 there, and only there does the
  examiner apply § 19 StVO.
- `['platform', x, z]`: a stop with a platform or an island within 4.5 m of the track.
- `['street', x, z]`: a stop where people step onto the road, so § 20 (2) StVO applies.

A stop without a mapped platform is left out. Without the list, the room between tram and kerb decides about the stop.

## Large maps live in a GitHub release

A new build of a large map would make the git history grow by its full size. So git keeps only one line for it in `maps.json`:
name, size, checksum of the download, number of files and checksum of the content.

- `npm run maps` fetches the maps that are missing or old. The small cities work without it.
- The build and the tests stop when a map is missing, not complete or different.
- The build packs the map files with gzip. `js/core/map-file.js` unpacks them in the game. It also reads files that are not packed.
- The build prints the size of each city and stops when the website is larger than 900 MB. GitHub Pages takes at most 1 GB.

**To publish a new build of a large map:**

1. Put the finished files into `public/towns/<id>/` and `public/worlds/<id>/`. Add both folders to `.gitignore`. Run all checks.
2. `node tools/maps.js pack <id> <folder>` writes one file and prints the name of the release, the line for `maps.json` and the text.
   Read the list of files first: `tar -tzf <file>`. Only finished city files belong in it.
3. Make the release. It must never be the latest one, because the latest one is the game:
   `gh release create <name> <file> --prerelease --latest=false --title "Map data: <city>" --notes-file <text>`.
4. Put the line into `maps.json`, commit it, and run `npm run test:online`.

Keep the release of every map that a published version uses. Without it, that version cannot go live again.
