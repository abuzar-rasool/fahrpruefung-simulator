# Plan: the whole city of Offenbach and the real Autobahn

**Parked on branch `claude/offenbach-city` (7 December 2026). To continue, start with
[offenbach-city-HANDOFF.md](offenbach-city-HANDOFF.md).**

Plan from 6 December 2026. It extends step 2 and step 4 of the plan in [real-towns.md](real-towns.md): from a
1.96 km² box around the test centre to the whole city, with the real A 3 and a real Landstraße loop.

## Owner decisions (fixed)

- **Autobahn:** A 3 eastbound from AS 52 "Offenbach" to AS 53 "Obertshausen" (5.9 km), with the real acceleration
  and exit lanes.
- **Loop back on real Landstraßen:** L 3001 Waldstraße / Sprendlinger Landstraße, or L 3313 → B 459 → AS 52;
  from AS 53 → L 3117 → L 3405 through the Stadtwald → Waldstraße.
- **Two route types in Offenbach:** a full exam with the Autobahn (about 25–30 min) and a shorter city-only route.
- **Real bridges and ramps** on their own levels. The physics stays 2D; levels only change which road the car is on
  and the drawn height.
- **Scope:** the city boundary (OSM relation 62695) plus the Autobahn and Landstraße corridor above.

- **Fidelity (7 December 2026):** "the Offenbach map should match the real world exactly". Every phase is measured
  against OpenStreetMap and the Hessen LoD2 buildings, and no change may make a number worse (see
  [Fidelity](#fidelity-how-close-offenbach-is-to-the-real-world)).
- **Full exam length (9 December 2026):** the full exam may take as long as the real route needs (43–63 min of
  driving in the demo seeds: city tasks, A 3 AS 52 → AS 53, back through the Stadtwald, more city tasks). It is
  not shortened to the 25–30 min first planned.
- **City data in git (9 December 2026):** the city data files (`public/towns/offenbach/v1/`: graph, index, building
  and ground tiles) stay in git and are not built at deploy time. Rebuild them only when the data really changes, so
  the repository does not grow without need.

- **One city, varied routes (9 December 2026):** the game has one fixed city, the whole of Offenbach; the other
  towns are hidden from the menu and need no checks (`test:towns`, `test:trace`, box screenshots are skipped). Variety
  comes from the exam routes: different first turns out of the yard (about half leave left at the first signal,
  towards the country roads), different districts, a different task order, the A 3 in full exams, some full exams on
  the B 3 towards Frankfurt. Checked with `node tools/city_routes.js` over seeds 1–40 (issue #55).
- **Missed Autobahn exit (9 December 2026):** handled as in reality, with a real detour: on to the next exit, off,
  back on the other carriageway, and the planned exit from that side (or the examiner's new route). No teleport. The
  A 3 corridor is extended past AS 53 to the next exit eastbound with both carriageways and ramps; the examiner gives
  the real instruction and counts a fault only where the real exam does.
- **Edge of the playable area (9 December 2026):** a soft limit a little inside each portal (about 300 m in town; on
  the Autobahn the exit after the detour exit). Before it the examiner steers back as in a real exam ("Bitte wenden
  Sie, sobald es möglich ist", "An der nächsten Ausfahrt bitte raus"), with no fault of its own; past it a short
  fade to black and the car is put back on the route at a safe place, on the Autobahn on the right carriageway.
  Optional real-looking closures (sign 250, barrier) on small side streets at the city border where no route goes.

### Still open (decide later)

- Radius of detail on phones.
- Where the features of the generated country go in the real city: level crossing, siren (`siren: 'l2'`), wet plate.

Decided by the coordinator on 8 December 2026 (Phase 3):

- **Download budget:** at most 1.5 MB gzip before the first drive: the city graph, its index and the building tiles
  within 1 km of the start; the whole city at most 4.5 MB gzip (4 MB before the ground data was added). Binary tiles of 512 m, versioned folder
  (`public/towns/offenbach/v1/`). Checked by `test/unit/citytiles.test.js`.
- **Town id:** `offenbach` stays the test-centre box town. The whole city is a separate data set in
  `public/towns/offenbach/v1/`, loaded only when the city flag (`M.info.big`) is on, so today's game does not change.
- **OSM source:** Overpass in 1 km tiles with a persistent cache (`~/.cache/glowlane/osm-city`), no native dev
  dependency (no `osmium`, no PBF parser).
- **LoD2 source:** the HVBG download centre (gds.hessen.de, free, no account). It is not tiled: there is one ZIP per
  municipality with one CityGML 1.0 file in ETRS89 / UTM 32N (Offenbach 96 MB ZIP, about 1 GB of GML). The build
  streams the ZIP and cuts the parts into 512 m tiles itself.

## Scope in numbers

| What | Value |
|---|---|
| Area | OSM relation 62695 (admin_level 6), 44.5 km², about 23 × today's box (1.96 km²) |
| Bounding box | lat 50.0468–50.1374, lon 8.7224–8.8428 |
| In game coordinates (origin 50.0868 / 8.7713, dx 972.7, dz 886.4) | x −2520…6080, z −4707…5308 |
| Drivable streets | 267 km in 2345 ways; one-way 71 km; `maxspeed` on 87 %; `turn:lanes` on 178 ways |
| Graph | about 2000–2500 edges if dead ends and both carriageways are kept |
| Signals | 453 `traffic_signals` nodes (132–162 sites) |
| Crossings | 710 (333 with signals) |
| Other | 306 bus stops, 9 level crossings, 29 roundabout ways |
| Motorways in the city | A 3 11.7 km, A 661 11.3 km, links 13.9 km |
| Buildings | OSM 34,506; LoD2 inside the boundary estimated 37k–51k |
| Trees | 1158 nodes, plus tree rows and the Stadtwald |

The city box overlaps the generated Landstraße and Autobahn (x −700…3700, z −560…−700), so `addCountry` and `AB`
cannot be used in city mode.

### Data size

- Today: 458 B raw / 126 B gzip per building part. For the city in today's JSON: 18–26 MB raw, 5–7 MB gzip.
- Quantized binary tiles of 512 m: about 2.5–3.5 MB gzip.
- LoD2: the HVBG bulk CityGML download in 1 km tiles (about 60) instead of about 1900 WFS requests.

## What assumes the small box today

Fixed coordinates and shapes:

- `js/core/map.js`: `AB` and `addCountry` (edges PW, PE, A0, A1, C1, C2, A2, RE1, RS2).
- `tools/build_towns.js`: `EXIT {150, -300}`.
- `js/render/world.js`: `buildAutobahn`, the ground `PlaneGeometry(9000, 3600)`.
- `js/render/scenery.js`: the `field()` rectangles, `M.edges.n2.rail`, `AB.zOuterE`.

Hard-coded edge ids (r1, r2, RE1, n1, l2, l4):

- `js/sim/examiner.js` lines 209, 215, 270, 358, 365, 391, 402, 1636
- `js/sim/autopilot.js` lines 138, 255–317
- `js/sim/drive.js:98`
- `js/render/world.js` lines 2140–2230
- `js/render/scenery.js:3150`
- `js/ui/hud.js` lines 219, 263
- `tools/testbot.js` lines 278, 602–612
- `js/core/map.js` `genRoute` (lines 1312, 1492), `M.edges.l2.cond`, `siren: 'l2'`

Linear scans in every step:

- `locate()` over all edges; `pedStep` over all edges; the examiner over all `TR.parked` and `OBST`.
- `trafficInit` lines every edge with parked cars (about 37k in the city).
- `spawnAtPortal` spreads 26 cars over the whole graph.

Linear work in every frame: `sceneryUpdate` over all trees; `updateSignals` over all heads (4 meshes each);
the filter in `hud.js:263`; the bird sites in `audio/city.js`. The roads are one global batch per material and are
never culled.

O(n²) at start-up:

- `genRoute`: the `path` Dijkstra has a linear open list and runs for 2^|must| orders; `phase()` searches again for
  each item. 38 ms per attempt today, about 2500 × at city scale.
- Scenery: `obbClear` (buildings × edges), `footprintFree` with `every()`, tree placement with `blds.some`, the wood
  budget of 1500 is global.

Build tools (`tools/build_towns.js`):

- `clusterClose` is O(N²); `Net.strongest` uses `edges.indexOf`.
- `pruneDeadEnds` and `joinPasses` rebuild the incidence after each change; `contractShort` joins one pair per round.
- `tidy` stops after 400 rounds: a correctness bug on big graphs.

## Target design

### Core

- The whole graph stays in memory. New `core/grid.js`: a 32 m grid of edge segments, parked cars, `OBST` and zebras.
- `locate` tries the current and the next edge first and ignores edges on other levels.
- Incidence maps instead of scans. Keep the order of every loop so that generated towns stay identical.

### Route

- Dijkstra with a binary heap; one single-source tree per phase step.
- Exam region about 3 km around the test centre plus the Autobahn corridor.
- Try at most 8 orders of the must-have items. Under 150 ms on the main thread.

### Traffic bubble

- 26 × density moving cars, spawned 300–500 m away and out of view, removed beyond 600 m.
- Parked cars made lazily per edge within 400 m, seeded by `hash(town, edge id)`, removed beyond 700 m.
- Pedestrians and the bus the same way.
- The old code path stays for small towns, behind `M.info.big`.

### Streaming renderer

- Near tiles of 256 m: full detail within 350 m, built when closer than 450 m, removed beyond 600 m.
- Far super-tiles of 512 m from 350 to 1300 m: one merged vertex-coloured shell, no shadows, impostor trees.
- Roads, kerbs and markings per tile. Instanced signal heads, hidden beyond 400 m. A tree grid per tile.
- Forest trees only in a 60 m band along roads, with an impostor wall behind it.
- A terrain tile that follows the player.
- Meshes are built in a worker (the CSP already allows `worker-src blob:` and `connect-src self`), with transferable
  arrays, at most 2 ms of upload per frame, and a seed per tile.
- Mirrors: far tiles and decals go on a layer the mirrors skip; only near tiles cast shadows.

### Budgets (M1 Pro, 3 mirrors)

| What | Budget |
|---|---|
| Main view | ≤ 600 draw calls, ≤ 3.5 M triangles |
| Each mirror | ≤ 120 draw calls |
| CPU per frame | ≤ 5 ms |
| Worst frame when crossing a tile at 60 km/h | < 25 ms |
| GPU memory | no more than the box town (461 MB measured, see below) |
| JS heap | ≤ 250 MB |
| Download before the first drive | about 1–1.5 MB gzip |

GPU memory (decision, 9 December 2026): the owner's rule is "the same performance as today". The first budget of
250 MB was set before anything was measured. Measured with a WebGL meter (textures, buffers, renderbuffers; the
canvas framebuffer and driver conversion buffers are not counted), today's box town uses 461 MB, most of it shared
textures: the 4096² sun shadow map, the sign atlas, the tree impostor atlas and the material textures. 250 MB in city
mode would need visible cuts (a smaller shadow map, 16-bit shadow depth, smaller atlases or material textures). So the
budget is "city mode uses no more GPU memory than the box town", and none of those cuts is made.

### Data

`public/towns/offenbach/`: the graph as JSON plus tiles `t_<i>_<j>.bin`, versioned.

## Real Autobahn

Junctions in game coordinates:

| Road | Junction | x, z |
|---|---|---|
| A 661 | 15 Kaiserlei | −1406, −1236 |
| A 661 | 16 Taunusring | −1220, −64 |
| A 661 | 17 Offenbacher Kreuz | −2191, 3407 |
| A 3 | 52 Offenbach | −906, 3351 |
| A 3 | 53 Obertshausen | 5023, 3075 |

The A 3 has no speed limit here and 3–4 lanes.

- **Import:** both A 3 carriageways from about 1 km before AS 52 to about 1 km after AS 53, with the
  `motorway_link` ways (`lanes`, `maxspeed`, `destination`, `layer` / `bridge`), and the Landstraße corridor with
  LoD2 buildings and ground within 150–200 m (parts of Heusenstamm and Obertshausen).
- **Carriageway object** `CW` replaces `AB`: `{ frame(P) → { s, d }, lanes, aux: [{ d, accel | decel: [s0, s1], taper,
  ramp }], edgeD, medD, outerD, limitAt(s), exits }`. Generated towns use an identity frame, so `abCheck` stays
  bit-identical; the real one uses `Poly.project`.
- **Port to `CW`:** `abCheck`, `abInit` / `abStep` / `mkAb` / `abLaneFree`, autopilot state `'ab'`, `drive.js:98`,
  `buildAutobahn`, the minimap in `hud.js`, `tools/testbot.js`.
- Ramps stay edges of kind `ramp`. The jump RE1 → r2 becomes `M.role.abEntry`, `M.role.abExit`, `M.role.exitRamp`.
- **Levels:** a height profile per edge from `layer` / `bridge` (6.5 m per level, ramps 5–6 %). `locate` skips edges
  more than 2.5 m above or below; `abCheck` returns null on bridges; leader and hit checks compare levels. The height
  is only drawn (y), never simulated. Bridge decks are built in `world.js`.
- **Examiner:**
  - acceleration and exit lanes from changes of `lanes` (check with DOP20);
  - `mergeslow` below 70 km/h; a new fault "lane ended without merging";
  - `keepR` and `passR` for n lanes; `abfast` only where `maxspeed=none`; limits from `limitAt(s)`;
  - the exit instruction at the 1000 m sign; a new fault for crossing the hatched area or solid line into the exit
    lane; `exitslow`; the ramp curve.

## Phases

| Phase | What | Agent-days |
|---|---|---|
| 0 | Safety net: fingerprint test (hash of `MAP` nodes, edges, shapes, roles and route for seeds 1–200 × 4 styles); headless demo-drive trace hash (pose every 60 steps and faults, 5 seeds); screenshots at 6 fixed points with a pixel-diff tolerance; graphics bench baseline for generated towns and both real towns. Every later phase keeps the generated fingerprints byte-identical. | 2–3 |
| 1 | A core that scales, proven on today's box | 4–6 |
| 2 | Carriageway abstraction (`CW`) | 3–5 |
| 3 | City data pipeline: Geofabrik Hessen PBF + `osmium` cut, or Overpass in 1 km tiles with a persistent cache; city mode in `build_towns.js`; LoD2 bulk download; binary tiles; a size-budget test | 6–9 |
| 4 | Streaming renderer | 8–12 |
| 5 | Simulation in the big city | 4–6 |
| 6 | Real Autobahn and Landstraße corridor | 8–12 |
| 7 | Phones and hardening | 3–5 |
| | **Total** | **about 38–58** |

## Phase 3: the city data pipeline

### Street graph of the whole city (8 December 2026)

`node tools/build_city.js` writes `public/towns/offenbach/v1/graph.json` (the whole city in the box-town format, so a
later step can give it to `realLayout`). Cache: `~/.cache/glowlane/osm-city` (`--cache=` to change). Rebuilding
from the cache takes about 3 s of CPU.

- **Download:** the outline of relation 62695, one corridor query (A 3, `motorway_link`, L 3001, L 3313, B 459,
  L 3117, L 3405), then 85 Overpass tiles of 1 km (only the tiles that touch the area). One request at a time, at
  least 2.5 s apart, exponential back-off, failed tiles retried in later passes; each answer is cached on disk.
- **Area:** the city polygon plus 150 m, every drivable way that touches the city in full (plus 20 m), and 200 m
  around the corridor: the A 3 both ways from 1 km before AS 52 "Offenbach" to 1 km after AS 53 "Obertshausen"
  (junctions picked by number and name: OSM also tags the Offenbacher Kreuz as 52), the `motorway_link`s within
  1.2 km of them, and the Landstraßen of the loop north of 50.05° N and west of 8.85° E. Streets are cut where they
  leave the area; the cut end is a portal (node flag 2).
- **Streets:** all `motorway` … `living_street` classes including `_link` (box towns: only `primary` …
  `living_street`). Kinds: `motorway`, `ramp` (`motorway_link`), `main`, `town`, `zone`, and `land` for `main` /
  `town` streets with a limit of 70 or more. `maxspeed=none` is limit 0. Roundabouts and motorways are one-way
  without an `oneway` tag. Private streets are kept with edge flag 128; `trunk/primary/secondary/tertiary_link` have
  flag 256.
- **Cleaning:** the box rules (`splitDualJunctions`, `chains`, `clusterClose(18)`, `tidy` with
  `contractShort(16)`, `markSignals(30)`, `markLefts(35)`, the test-centre yard) with these city-only options of
  `Net`, chosen so that no real street is lost:
  - portals are one way out: one-way streets that leave the area are kept, and the strongly connected check treats
    all portals as one node outside;
  - motorways and ramps are never merged, clustered or contracted, and nodes on a bridge or in a tunnel are never
    clustered with nodes on the ground;
  - only real dual carriageways are merged (two one-way streets in opposite directions, at most 12 m apart); two
    parallel two-way streets stay two streets;
  - a street that runs from a junction back to it (a loop, more than 40 m) is kept;
  - streets with different limits are never joined (box towns join different kinds and take the lower limit);
  - after cleaning, a loop or a second street between the same two junctions gets a pass node in the middle, so
    the graph has no loops and no repeated streets.
- **Side data in the graph:** `ways` (every motorway, ramp, `_link` and bridge / tunnel / layer way with `ref`,
  `lanes`, `turn:lanes`, `maxspeed`, `destination`, `destination:ref`, layer, `bridge`, `tunnel` and its line),
  `exits` (AS 52, AS 53), `junctions` (all `motorway_junction` nodes), `lights` (OSM signals more than 30 m from a
  junction: pedestrian lights; the game has none yet), `outline` (the city boundary), `schools`.
- **Shared fixes in `build_towns.js`, box towns byte-identical** (`node tools/build_towns.js` gives the same
  `js/data/towns.js`): `Net.strongest` keys edges with a map instead of `indexOf`; `contractShort` counts arms once
  per round; `clusterClose` uses a grid and keeps the old pair order; `tidy` runs until nothing changes (Offenbach
  needs 4 rounds, Hanau 9; the cap of 400 is gone).

Result: 2014 junctions (141 portals), 2695 streets, 363.6 km; 386 kB, 130 kB gzip.

Fidelity of the whole-city graph (`node tools/fidelity.js city`, ratchet in `test/unit/fidelity.test.js`, baseline
`test/fidelity/offenbach-city-baseline.json`, measured against the same `offenbach-ref.json.gz`):

The existing reference already holds every drivable OSM way of relation 62695 with its full line (`city` flag),
all OSM junctions of the city, all signals, the A 3 with `layer` / `bridge` and the links near AS 52 and AS 53, so
no second ODbL file is stored. It is from 7 December 2026, the graph from 8 December 2026. "Game" here means the
city data itself: streets are its edge lines (dual carriageways offset by half the stored gap), junctions are its
nodes with 3 or more streets, signal junctions have node flag 1. The A 3 stretch is the reference's: from the
westmost OSM node tagged 52 (the Offenbacher Kreuz) to AS 53.

| Metric | Before (box town, same check) | City graph | Target |
|---|---|---|---|
| OSM street length in the city covered | 6.8 % | 98.5 % | ≥ 98 % |
| Street centreline offset, median / 95 % | 0.05 / 2.37 m | 0.07 / 2.69 m | ≤ 0.5 / ≤ 1.5 m |
| OSM junctions in the city found (15 m) | 6.1 % | 87.0 % | ≥ 98 % |
| Junction offset, median / 95 % | 0 / 6.0 m | 0 / 11.7 m | ≤ 1 / ≤ 3 m |
| Speed limits equal to OSM | 99.7 % | 99.1 % | ≥ 98 % |
| Lanes per direction equal to OSM | 99.3 % | 97.8 % | ≥ 95 % |
| Signal sites in the city found / real | 8.7 / 100 % | 85.5 / 95.1 % | ≥ 95 / ≥ 95 % |
| A 3 AS 52–53 covered, ramps, bridges with a level | 0 / 0 / 0 % | 100 / 100 / 100 % | ≥ 99 / ≥ 98 / 100 % |

What is left, and why:

- **Junctions (87 %):** 127 of the 180 missed OSM junctions have a game junction 15–40 m away. The box rules
  merge junctions closer than 18 m, contract streets with less than 16 m between the junction mouths and merge the
  two junctions of a dual carriageway. Without `clusterClose` and `contractShort` the recall is 93.9 %; the rest are
  dual-carriageway crossings. 98 % needs separate carriageways and junctions closer than the game's corner
  geometry allows today (handoff, step H4): **owner decision.**
- **Signals (85.5 %):** 17 of the 20 missed sites are pedestrian lights between junctions (kept in `lights`);
  the game has no lights there yet.
- **Coverage (98.5 %):** 0.96 km of the reference lies outside the imported area (parts of ways that leave the
  city far out), the rest is dual carriageways more than 8 m from the merged line and streets moved by merging.

### LoD2 buildings of the whole city (8 December 2026)

`node tools/build_city_buildings.js` (after `build_city.js`) writes the building tiles
`public/towns/offenbach/v1/t_<i>_<j>.bin` and the index `public/towns/offenbach/v1/index.json`.

- **Source:** the HVBG download centre (`tools/lod2_bulk.js`): the list comes from its REST interface, the ZIPs
  `Offenbach_am_Main-LoD2` (96 MB), `Heusenstamm-LoD2` (27 MB) and `Obertshausen-LoD2` (27 MB) are cached in
  `~/.cache/glowlane/lod2-bulk`. Each ZIP holds one CityGML 1.0 file in ETRS89 / UTM 32N with DHHN2016 heights
  (Offenbach: about 1 GB, 47,288 buildings, 56,612 parts). The ZIP is read as a stream (no unzip tool), each
  `bldg:Building` and `bldg:BuildingPart` with its wall, roof, ground and closure rings becomes one part, UTM is
  converted to WGS 84 in JavaScript (Krüger series) and the part goes through the same `partGeometry` as the box
  town. Use from the ALKIS function code: 1xxx residential, 2000–2099 commerce, 2100–2199 industry,
  2700–2799 farming, 3xxx public, everything else other (the same as the WFS `currentUse` for all codes found in the
  box).
- **Check against the box town:** rebuilt from the bulk files, the box parts match the WFS parts of
  `buildings_offenbach.js`: 4622 of 4628 found (centre within 0.5 m), footprint IoU median 0.984 (p5 0.905),
  height equal in 95 % (max 1.9 m), use equal for 4605.
- **Kept:** every part in the city (plus 150 m) and in the corridor; 403 Offenbach parts are lower than 1.5 m or
  have no roof surface (the box rule). Parts that touch a street of the city graph are kept and marked (flag 1,
  3792 parts) instead of being dropped, because the street widths are only fixed later by `realLayout`; the box
  town drops them. Buildings on the test-centre yard get use `s` as in the box town.
- **Tiles:** 512 m, by the part centre. Format (`js/core/tiles.js`, version 1): a 44-byte header (magic, version,
  tile index, part count, six stream lengths), then six streams of zig-zag varints: per part use, flag, centre
  (dm from the tile corner), half length and width (dm), angle (mrad) and counts; the vertex x, y, z of each part
  as differences (dm, each vertex once); ring lengths; vertex indices as differences. It decodes to exactly the
  box-town part format (`[use, [cx, cz, hl, hw, ang], walls, roofs]`); a round trip of all box parts is equal.
  57 B gzip per part (box JSON: 121 B).
- **Size:** 62,262 parts in 174 tiles, 7.12 MB, 3.76 MB gzip; the graph 130 kB gzip. Before the first drive (graph,
  index and the 18 tiles within 1 km of the start, 10,802 parts): 0.75 MB gzip (budget 1.5 MB); within 1.5 km it
  would be 1.51 MB. Checked by `test/unit/citytiles.test.js`.
- **Fidelity:** the city tiles inside today's box against the LoD2 reference: footprint IoU median 0.99, 96.9 % of
  the LoD2 buildings matched, height error median 0 m (box town today: 1.0, 94.3 %, 0 m; it drops the parts on
  roads). The reference covers only the box; the whole city is checked by the box comparison above.

What is left in Phase 3:

- Ground data (OSM land use, trees, parking, fences, shops, bus stops) for the whole city: today only the box town
  has it (`groundOf` in `build_buildings.js`).
- Buildings in the 150 m margin outside the city that belong to Frankfurt, Mühlheim or Neu-Isenburg (other ZIPs).
- Feeding the graph to `realLayout` (portals instead of one exit, new kinds `motorway`, `ramp`, `land`, edge flags
  128 and 256) belongs to Phases 5 and 6.

## Phase 4: the streaming renderer (first version, 8 December 2026)

Entry points for city mode (`js/render/stream.js`): `streamInit(scene, { renderer, camera, mirrors, shadows, base,
graph, index, roads, look, patch })` and `streamUpdate(camera, dt)` every frame; `streamIdle()`, `streamStats()`,
`streamDispose()`. City mode must pass the cockpit mirror cameras (`mirrors`), the sun (`shadows`), and
`patch: (m) => envPatch(m, 'lit')` so the weather and night-window shader reach the streamed materials, and it must
stop `buildWorld` / `buildScenery` from building roads, the ground plane and the real buildings for a big map
(otherwise everything is drawn twice). That gate belongs to city mode on the sim side.

- **Tiles:** 256 m. Near detail is built under 450 m, shown under 350 m, removed beyond 600 m. Every tile also has
  one merged vertex-coloured shell (buildings and flat roads): shown in the main view from 350 m to 1300 m (layer 4),
  in the mirrors up to 600 m (layer 3), removed beyond 1500 m. The far ring uses these 256 m shells instead of the
  planned 512 m super-tiles: four calls instead of one per 512 m, still far under the budget.
- **Workers:** two module workers fetch and decode the 512 m building tiles (24 kept), mesh the tile (LoD2 buildings
  with the box-town style through `lod2mesh.js`, roads from plain records, the shell), compute normals and bounding
  spheres, and transfer the arrays. The main thread only wraps them; uploads are paced to 2 ms and 3 MB per frame.
- **Layers:** near detail on layer 2 (main camera only, near buildings cast shadows; the sun's shadow camera enables
  layer 2), markings off the mirrors, shells on layers 3 and 4, no shadows from shells.
- **Signals:** instanced poles and heads at every signal junction approach, shown within 400 m (no light phases yet).
- **Terrain:** one grass tile of 3.6 km that follows the camera in 64 m steps.
- **Check without the game:** `dev/city.html` (`npx vite --config vite.city.config.js`, port 8767) drives a 9 km route
  through the city at 60 km/h with three mirror cameras like the cockpit's (two mirrors per frame).
  `node tools/citybench.js bench [runs]` drives 1 km from three starts on the route (0, 2.5 and 5 km) at a fixed
  1/60 s step with GPU sync; `node tools/citybench.js shots` compares the box town and the streamed city at the box
  start pose and a box street pose, and takes one view outside the box (PNGs in `~/.cache/glowlane/city`).

Bench (M1 Pro, Metal, headless Chrome, 1280 × 800, two runs, 3 × 1 km each; the city only, without cockpit, car,
traffic and the sky and weather shader):

| Metric | City stream | Budget | Box town today (game bench, whole frame) |
|---|---|---|---|
| Main view draw calls (max) | 105 | ≤ 600 | 662–1269 |
| Main view triangles (max) | 0.32 M | ≤ 3.5 M | 2.7–4.5 M |
| Calls per mirror (max, with the shadow pass) | 42 | ≤ 120 | – |
| Frame time median / p99 | 1.8–3.4 / 3.4–4.6 ms | – | 9.0–11.3 ms median |
| Worst frame while driving 1 km at 60 km/h | 4.8–7.8 ms (one earlier run: 87 ms once) | < 25 ms | – |
| Geometry on the GPU | 20–58 MB | ≤ 250 MB (all) | – |
| JS heap of the page | 55–99 MB | ≤ 250 MB | – |

The worker heaps are not in the page's heap (each keeps at most 24 decoded 512 m tiles). The 87 ms frame happened
once in six runs, not at an upload; it was not reproduced.

### Near the camera like the box town (9 December 2026)

1. **Ground data for the whole city** (`build_city.js` `loadGround`, `build_city_buildings.js` `cityGround`): land use,
   parks, woods (also multipolygon relations such as the Stadtwald), water, pitches, car parks, yards, service lanes,
   fences, walls, hedges, trees and tree rows, street lamps, bus stops and shops from OSM, one Overpass query per 1 km
   tile, cached next to the street tiles (`ground_<i>_<j>.json`). Areas and lines are clipped to the 512 m tiles and
   stored in the same tiles (format version 2: three more varint streams; version 1 tiles still decode without
   ground). Only tiles that touch the city or the corridor are kept.
2. **Near-tile detail with the box-town rules**, all in the worker: the ground areas and lines through the shared
   `groundAreas` / `groundLines`; house fronts (doors, shop fronts with awnings and signs, balconies, satellite
   dishes, front gardens with hedges or fences, bins) through the shared `realFronts`; bus shelters; street lamps
   (OSM lamps where mapped, else the box rule: post lamps every 35 m in 30 zones, mast lamps every 34 m elsewhere,
   LED lamps on main streets), bins, bike racks, cabinets, post boxes and street trees with tree guards on main
   streets (the box clutter rules); trees from OSM, tree rows, front gardens, parks and the forest band within 60 m
   of a street (9 m grid as in the box); pavements and kerbs round every junction corner (a curve from one arm's kerb
   to the next); lowered kerbs where a service lane or driveway from OSM meets the pavement. Props are drawn with the
   box models and materials (`props.js`), one instanced mesh per kind for all near tiles; trees with the box tree
   system (`trees.js`, near models, mid impostors with the same baked atlas); far shells carry low-poly trees.
3. **The test-centre yard** through the shared `siteModel` (apron, bay lines, canopy, flags, yard lamps, the
   PRÜFSTELLE signs) on the real Rowentastraße gate.

Still missing next to the box town: signal light phases, parked cars and traffic (sim side), the generated
fallback houses and parks the box adds where OSM has nothing. The roads come from `graph.json`; when city mode
builds `MAP` for the city, the road records must come from the `MAP` edges (`realLayout` widths, eased bends,
trims), so the drawn road is the driven one.

Bench after each step (dev page, M1 Pro, Metal, 1280 × 800, 1 km at 60 km/h from 0, 2.5 and 5 km on the route,
three mirror cameras; the city only, without cockpit, car, traffic and the sky and weather shader):

| Step | Main calls (max) | Main triangles (max) | Mirror calls (max) | Frame median | Worst frame | Geometry | Page heap |
|---|---|---|---|---|---|---|---|
| First version (8 Dec) | 105 | 0.32 M | 42 | 1.8–3.4 ms | 4.8–7.8 ms | 20–58 MB | 55–99 MB |
| 2: near detail | 157 | 2.72 M | 97 | 4.7–7.1 ms | 9.3–14.7 ms | 23–74 MB | 80–140 MB |
| 3: test-centre yard | 157 | 2.73 M | 99 | 3.6–6.3 ms | 12.8–15.9 ms | 23–74 MB | 63–141 MB |
| Budget | ≤ 600 | ≤ 3.5 M | ≤ 120 | – | < 25 ms | ≤ 250 MB (all) | ≤ 250 MB |

Step 1 changes no rendering on its own (the data only). The first build of the near trees (with the impostor bake)
takes about 60 ms; it happens while the city loads, before the drive.

Box versus city at the same pose: `node tools/citybench.js shots` writes `box-0.png` / `city-0.png` (the start pose
in the yard), `box-1.png` / `city-1.png` (a street in the box) and `city-outside.png` into `~/.cache/glowlane/city`.

### The streamer in the real game (city mode, 9 December 2026)

With `?town=offenbach&city=1` (`MAP.info.big`) `init3D` starts the streamer (`cityStream` in `view.js`); the game
loop calls `streamUpdate` before each frame and `warmUp` waits for `cityReady`.

- **The drawn road is the driven road.** `mapRoads(MAP)` (`stream-mesh.js`) gives the worker the road records from
  the `MAP` edges: `realLayout` widths, eased centre lines, junction trims, bays. `world.js` still builds the road
  surfaces, kerbs and markings of the whole city as big batches; the streamer cuts them into 256 m tile meshes
  (`streamAdopt`), shown within 500 m, and the worker draws no road surfaces of its own near the camera
  (`skipRoads`). The far shells keep their simple roads.
- **Signals, lamps, cars from the sim.** The signal heads are the sim's (`world.js` `buildSignals`, phases from the
  sim), moved into the same tile groups (`streamAdoptObjects`); the worker draws no signal heads in city mode. The
  main-street lamps are the sim's `W3.lamps`; the worker puts a lamp model at each and keeps its own lamp rules
  only for the other streets. Parked cars and traffic are the sim's (`TR`); the streamer adds none. The sim places
  fewer parked cars in the city (169 at seed 7) than in the box (923), so streets like pose 1 have none yet.
- **The yard** is drawn by the worker with the shared `siteModel` and the city graph's `site`. From the start pose
  the canopy and the PRÜFSTELLE signs are behind the car and the flags about 57° to the side, in both modes; the
  shoulder-look shot (`game-*-3.png`) shows the flags and the yard the same in box and city.
- **Filler rules where OSM has nothing**, as in the box: lamps (post lamps every 35 m in 30 zones, masts every 34 m,
  LED lamps on main streets), street trees with guards on main streets, house fronts with balconies, doors, shop
  fronts and front gardens. The generated filler houses are not needed (LoD2 has every building); the generated
  fallback park is not ported (the city has its real OSM parks).
- **Costs found in the real game and fixed:** 6,200 tile meshes and 1,100 signal heads (4,400 meshes) as single scene
  objects cost 6–12 ms of CPU per frame in matrix updates and culling. Now each 256 m tile is one group with frozen
  matrices (`matrixAutoUpdate` and `matrixWorldAutoUpdate` off); the renderer walks 177 objects per frame (the box
  town: 1,339). The adopted roads are on the main-view layer only: the mirrors draw the shells' roads, as before.
  Geometry arrays are dropped from the JS heap after the GPU upload (`onUpload`), and the upload happens when a
  tile is placed (inside the 2 ms upload budget), not at the first frame that shows it. The props and the trees are
  rebuilt on two frames, not one.

Full-game bench (`node tools/citybench.js game-bench 120`): the real game, seed 7, with cockpit, car, traffic, three
mirrors, the sky and the weather shader, GPU sync each frame (`readPixels`); M1 Pro, Metal, 1280 × 800. Two drives:
the demonstration driver on the exam route for 120 s (it stops often: the city run drove 0.69 km at up to 46 km/h
and crossed 4 tiles, the box run 0.8 km), and `cruise=60`: 60 km/h without stops along the longest chain of main
streets for up to 150 s (the city run drove 2.5 km and crossed 14 tiles; the box town's longest chain is 1.3 km,
79 s). Numbers after the shader warm-up, machine load 5–13 (other agents still running):

| Mode | Drive | Main calls (median / max) | Main triangles (max) | Calls per mirror (max) | Frame median / p95 / p99 | Worst frame | Frames > 25 ms | Programs compiled while driving |
|---|---|---|---|---|---|---|---|---|
| Box town (`town=offenbach`) | exam route | 627 / 872 | 2.84 M | 254 | 13.9 / 18.2 / 19.3 ms | 25.9 ms | 4 of 7,200 | 0 |
| City (`&city=1`) | exam route | 432 / 536 | 3.36 M | 106 | 11.4 / 16.7 / 18.7 ms | 25.4 ms | 1 of 7,200 | 0 |
| Box town | cruise 60 km/h | 674 / 984 | 2.82 M | 280 | 14.0 / 18.3 / 20.0 ms | 28.8 ms | 3 of 4,713 | 0 |
| City | cruise 60 km/h | 244 / 353 | 2.97 M | 106 | 13.0 / 17.0 / 19.4 ms | 28.3 ms | 2 of 9,000 | 0 |
| Budget | | ≤ 600 | ≤ 3.5 M | ≤ 120 | – | < 25 ms | – | 0 |

- **Shader warm-up.** `renderer.compile` makes no shadow-depth programs, and three.js picks the program of its shared
  depth material by the map and side of the first object drawn after an instancing change, so which depth programs
  a drive needed depended on draw order (3 were compiled during the city drive, one frame took 130 ms). The
  streamer's `precompile` now also renders one shadow pass with only temporary meshes on a spare layer: the tile,
  prop and tree materials (the alpha-tested leaf, the `uv` variant) and every shared variant (plain, instanced,
  instanced with colour; with and without map; front and double side). It costs 7 more programs while the city
  loads (114 at the start of the drive instead of 107) and none while driving. The box town does not run it.
  `game-bench` lists the object that made each new program (`compiledBy`).
- **Over 25 ms:** 1–3 frames per drive in both modes, all GPU waits (19–23 ms in `readPixels`) with 2–3 ms CPU; the
  worst city cruise frame (28.3 ms) is a tile placement with the props and trees rebuilt (3.1 ms in the streamer).
- **GPU memory** (`game-bench 30 gpu=1`): city 372 MB (textures 283 MB, buffers 69 MB), box town 461 MB. The city
  sign atlas is 2048 × 6144 (750 sign kinds; more than 128 kinds pack the street-name plates at half resolution).
  `game-plates` shows the city plates as readable as the box plates at 8 m and the same at 15 m, also with a long
  name (`sn:Strahlenbergerstraße`), so the packing stays. Long names (from about 15 letters) run over the plate's
  border in both modes; that is the plate drawing (`signCanvas`), not the atlas.
- **JS heap after GC:** about 190 MB in city mode, the same as the box town (budget ≤ 250 MB). It was 303–312 MB
  until 1c152a4: `W3.signAt` kept the whole scope of `buildWorld` (and so the road-building data) alive; the sign
  finder now holds only the sign list.
- The city run logs `PannerNode.setPosition` errors (a non-finite sound position, sim side).

Screenshots of the real game: `node tools/citybench.js game-shots` writes `game-box-0.png` / `game-city-0.png` (the
start pose), `game-box-1.png` / `game-city-1.png` (a street), `game-*-2.png` (the start pose turned round) and
`game-*-3.png` (the start pose looking at the flags) into `~/.cache/glowlane/city`.

### Fast start of the city (9 December 2026, branch `claude/offenbach-city-fastload`)

QA measured about 40 s from Start to the first drive. In city mode `boot` fetches the graph, lays out the whole city
(`startSimDrive` → `buildMap`), and `preload` builds the world and waits for the streamer before the menu is ready, so
the whole wait is before the menu. `node tools/cityload.js [runs] [seed]` measures it on the built game (muted
headless Chrome, Metal, 1280 × 800, `?town=offenbach&city=1&route=exam&seed=7`): page load → ready → `startDrive` →
first drive frame → 30 s of driving, each with a cold cache (new profile) and a warm cache (reload). It counts the
bytes its own server sends (worker requests included) and the main-thread CPU per named function (CDP profiler;
`TOP=40` lists the top functions; an unminified build, `npx vite build --minify false --outDir <dir>` and
`GLOWLANE_DIST=<dir>`, gives the function names).

**Timeline before and after** (wall time depends on the machine load, which was 46–350 during this work because
other agents ran; CPU is the main-thread CPU in the same window):

| Phase | Before (1e0d908) | After |
|---|---|---|
| Page load → graph and fits fetched | 0.1 s, 446 KB graph | 0.1 s, 446 KB graph + 41 KB fits |
| Layout of the whole city (`buildMap`: `realLayout`, `buildGraph`, `genRoute`, route fits) | 3.9 s CPU (2.4 s of it corner fits of the route) | 2.2 s CPU (`buildGraph` 1.2, `genRoute` 0.5, fits not in the file 0.3) |
| Models, signs, textures (`loadModels`) | 0.1 s, 14.6 MB JS (incl. 2.1 MB box-town buildings) | 0.1 s, 12.5 MB JS (box-town buildings not loaded in city mode) |
| World (`buildWorld`) | 45.5 s CPU: sign placement 30.9 s, corner fits of every junction 11.7 s, roads, kerbs, markings ~2 s | 1.0 s CPU: sign placement 0.18 s, fits from the file, roads, kerbs, markings ~0.6 s |
| Streamer start, adopt, shader warm-up, near tiles | 2.2 s wall (0.8 s CPU), waits for all tiles to 1.35 km, 2.0 MB tiles | 1.7 s wall (0.8 s CPU), waits only for near detail and shells to 600 m; 2.0 MB tiles (far shells share the 512 m tile files and in practice still finish before Start) |
| Start → first drive frame | 0.3–0.8 s (audio context 0.5 s) | same |
| **Page load → first drive frame, runs taken in turn (load 175–256), cold / warm** | **139.2 / 137.6 s** | **16.2, 15.7 / 15.1, 14.9 s** (11 %) |
| Single runs at lower load | 56.5 / 53.9 s (load 46) | 6.9 s cold (load 275) |
| Main-thread CPU page → ready, same A/B | 133.9 / 132.9 s | 12.6, 12.3 / 12.1, 12.1 s |

The machine was never idle; in the runs taken in turn the new build needs 9 % of the old build's main-thread CPU and
11 % of its wall time, so on an idle M1 Pro the start should be about 3–5 s. That is an estimate from the ratio, not a measurement: the
machine never went below load 46 while this was done, so the 8 s target is not yet measured as met. The first 30 s of driving
showed the same worst frames before and after (33–100 ms under this load, GPU waits).

What made it slow and what changed:

1. **Sign placement was O(n²)** (`placeSigns` → `edgeSign` → `signView` against every plate of the city: 17,199
   signs). A plate can only hide a sign within about 31 m (eye 30 m behind, 2.6 m to the side), so the plates sit
   in a 40 m grid and each sign checks the 3 × 3 cells around it. The sign log is byte-identical (hash of
   `W3.signLog` for box Offenbach 7, Hanau 3, generated 5 and 42, and the city 7).
2. **Corner fits are stored with the city data.** `node tools/build_city_fits.js write` lays out the city (seed 1)
   and writes `public/towns/offenbach/v1/fits.json` (2,021 junctions, 41 KB; each fit as step and direction index).
   Each row has a key of what the fit reads: the junction, each arm's width, pavement, trim, direction, lane room,
   the street and lane geometry within 25 m, and the connection lines. The game loads the file with the graph
   (`useFitTable`); `cornerFits` takes a row only when the key matches and fits live otherwise. Seed 3 full exam:
   2,003 of 2,021 junctions from the file, 18 fitted live (seed picks), all 2,021 equal to live fitting. Node and
   Chrome differ in the last bit of some angles, so the key rounds to 0.1 mm / 0.1 mrad. `test/unit/cityfits.test.js`
   checks a sample against live fits and fails when fewer than 97 % of the keys match (then run `write` again).
3. **The start waits only for what is near**: `cityReady(…, near)` waits for the detail tiles within 450 m and the
   shells within the mirror range (600 m); the start no longer waits for the far shells (to 1.35 km). In the measured
   runs they still finish before Start (near and far shells read the same 512 m tile files), so the bytes before
   the menu are unchanged. The box-town building data (2.1 MB) is no longer loaded in city mode.
4. **Progress**: a city stage moves the loading bar after the graph fetch and after the layout (the bar stood still
   for 2–7 s before).

Not done (open for the owner/coordinator): **roads, kerbs and markings per tile in the worker.** After steps 1–2 the
whole-city road build costs about 0.6 s and `streamAdopt` about 0.3 s of main-thread CPU, about 15 % of the start.
Moving it into the worker means taking the road code out of `buildWorld` (where it is mixed with signs and lamp
posts) and giving the worker the laid-out MAP; that touches `stream-mesh.js` / `stream*.js`, which the city branch
(markings) and the bridge branch (heights) are changing now. The next larger costs are the city layout
(`buildGraph` 1.2 s, `genRoute` 0.5 s), which could also move to a worker or be stored per data version.

Checks: routes of city seeds 1–10 and full-exam seeds 1–5 identical (hash of `MAP.route`, roles and route info,
before vs after); `npm run test:towns` all 800 match; `game-shots` before/after differ only in tree sway, the clock
and traffic (0–1.1 % of pixels); `game-bench 150 cruise=60` taken in turn at load about 200 (both far over the
12 ms of an idle machine): city median 21.9 → 21.7 ms, p99 32.1 → 30.2 ms, worst 116 → 48 ms, 609 calls and 3.6 M
triangles at most in both, streamer 0.2 ms per frame in both; box town unchanged.

### Pieces of the city (for tests, 9 December 2026)

`js/core/piece.js` cuts an area out of the city graph and builds a working MAP for it:

- `cityPiece(graph, x, z, r)` keeps every street with at least one end within `r` of (x, z); the other end stays where
  it is and becomes a portal (one arm; `mapConnected` treats all portals as one outside node, as for the city
  border) or stays a real dead end. Node and street ids are the city's (`Q<i>`, `q<i>`), so a test can name real
  streets and junctions, and the stored corner fits match (all but the junctions next to the border).
- `usePiece(piece, seed)` builds MAP (`buildPieceMap` in `map.js`: layout, graph, levels, kerbs; no route search, no
  picks outside the piece) in about 50–80 ms CPU for a 500 m piece (75 streets). Signal offsets differ from the whole
  city (they are drawn in node order).
- `pieceRoute(MAP, goals)` sets a short route from the start through goals (street ids or tests, in order).
- Named pieces (`PIECES`): `tuv` (the yard, Rowentastraße, Waldstraße; the drive starts in the yard), `pair` (the
  signal pair of Waldstraße across the median, link `q140`), `ring` (Friedrichsring with its signal pair).

How a test uses a piece (`test/unit/citypieces.test.js`):

```js
const CITY = JSON.parse(fs.readFileSync(CITY_GRAPH, 'utf8'));
usePiece(namedPiece(CITY, 'pair'));
pieceRoute(MAP, [MAP.edgeList.find((e) => e.pairLink).id]);
startSimDrive('demo');
while (EX.plan.length || …) driveStep(1 / 60, {}, null);
assert.deepEqual(EX.faults.filter((f) => f.sev >= 2), []);
```

An exam-rule test can instead place the player (`playerReset`) on a named street of the piece and drive with its
own controls. The game itself keeps the whole-city sim MAP, so the routes of a seed stay the same; what grows around
the car is the per-area work (tiles, shells, props, trees).

## Risks

- ODbL share-alike applies to the tile data made from OSM.
- Rate limits of Overpass and the WFS.
- Route numbers in Offenbach change when the data changes.
- The loop with the Autobahn is long (25–30 min).

## Phase 0: the safety net (done)

| Check | Command | Time (M1 Pro) | What it guards |
|---|---|---|---|
| Town fingerprints | `npm test` checks a fixed sample of 8 towns; `npm run test:towns` checks all 800 | sample 20–30 s; all 3–4 min on 7 workers | Every generated town, seeds 1–200 in each of the 4 styles: all fields of every node and edge (shapes, lanes, connections, signals, conditions), `MAP.style`, `role`, `parks`, `route`, `info` and `START`, rounded to 1 µm and hashed, against `test/fingerprints/towns.json`. Rewrite on purpose with `node tools/fingerprint.js write` |
| Demonstration-drive traces | `npm run test:trace` | about 2 min (one worker per drive) | The car's pose (x, z, heading, speed, edge) every 60 steps and every fault and praise of a demonstration exam, seeds 3, 7, 21, 150, 43051, against `test/fingerprints/drives.json`. Rewrite with `node tools/fingerprint.js write-drives`. Not in `npm test`: five full exams take minutes |
| Screenshots | `npm run screens` (`node tools/views.js shots-write` for new baselines) | about 20 s plus the build | 6 fixed views per town (the start, then 5 route steps spread over the route, 30 m after the junction) in town 7 (generated), Offenbach and Hanau; a pixel counts as changed when a channel moves by more than 24, a view fails above 1 % changed pixels. Baselines live in `~/.cache/glowlane/screens` (or `GLOWLANE_SHOTS`); a failing view writes `<name>.new.png` and `<name>.diff.png` next to them |
| Graphics bench | `npm run bench` (`node tools/views.js bench-write` to store) | about 25 s plus the build | Draw calls and triangles of one full frame (3 mirrors and the main view), median and p95 GPU-synced frame time (`render()` and a 1-pixel `readPixels`), at the same views, against `test/fingerprints/perf.json` |

- Baseline of the bench (M1 Pro, Metal, 1280 × 800, day, clear): 374–863 draw calls and 1.8–3.9 M triangles per
  full frame (main view and the mirrors drawn that frame), median 9.7–13.1 ms GPU-synced. Calls and triangles repeat
  exactly from run to run; frame times move by about ±0.5 ms.
- The screenshot tool fixes the wall clock in the page (the cockpit clock and date) and removes moving traffic;
  repeated runs differ by at most 0.4 % of the pixels.
- Building one generated town takes about 0.22–0.29 s of CPU (median, M1 Pro); the 1.6–6 s first measured were
  wall time on a heavily loaded machine. Most of it is the `path` search in `genRoute` (`js/core/map.js`).
- The town fingerprints cover generated towns only and must stay byte-identical on every branch. The drive traces
  change on purpose when the traffic or the demonstration driver changes: then rewrite them in the same commit.
- Real-town screenshots and bench rows are informational: other branches change the real-town data and will
  rewrite them. `npm run screens` fails only for the generated town.
- Each drive trace runs in its own worker thread. Phase 0 found that the simulation kept state between drives in one
  process (`TR.nextId`, `TR.abGapE`, `TR.abGapW`, `TR.bus` were not reset by `trafficInit`); Phase 1 fixed it.

## Phase 2: the carriageway object (done, 8 December 2026)

`CW` in `js/core/carriageway.js` replaces `AB`. Every Autobahn rule, the Autobahn traffic, the demonstration driver,
the HUD and the test bot read positions in the carriageway frame (`s` along, `d` across). The generated country uses
the identity frame, so all 800 generated-town fingerprints and the demonstration-drive traces are unchanged; a frame
along a polyline (`polyFrame`) is ready for the real A 3. The Autobahn mesh and the two ramps are still built for a
straight carriageway; they move to the frame with phase 6.

## Phase 1: progress

- **Drives start clean.** `trafficInit` resets `TR.nextId`, `TR.abGapE`, `TR.abGapW` and `TR.bus`; `exInit` also
  resets 13 examiner fields that were set during a drive and never cleared (`rowStill`, `indDist`, `gpStop`,
  `trigNode`, `tlAt`, `tlPrev`, `laneSaid`, `zebraTurnE`, `busBehind`, `kerbGap`, `lastEnterT`, `indDistSide`,
  `dtNow`), back to `undefined`, as on a first drive. `rowStill` showed it: once vehicle numbers restart at 1, a
  car in a new drive could inherit "stood still" from a car of the last drive with the same number. Five full
  demonstration drives one after another in one process now give exactly the hashes of fresh processes
  (`test/fingerprints/drives.json` unchanged); `test/unit/drive-reset.test.js` guards it, and
  `test/integration/demo-drive.test.js` passes (5 of 5).
- **Faster route search, same routes.** `path` in `genRoute` uses `OpenList`, a binary heap ordered by cost and then
  by insertion order (exactly the order the old linear open list took), arrays indexed by edge and lane instead of
  string-keyed maps, and the edge cost without the per-run part computed once per route. All 800 generated-town
  fingerprints are unchanged (`npm run test:towns`), and the routes of Offenbach and Hanau (seeds 1, 2, 3, 7, 42)
  are unchanged. CPU per town (40 towns, seeds 1–10 × 4 styles, two interleaved runs): mean 264–316 ms → 147–196 ms,
  median 224–290 ms → 126–162 ms (about 1.7 × faster). The heap alone did not help on today's small graphs (a few
  hundred lane states); the arrays and the cached costs did. The heap is what keeps the search fast on the city graph.

## Street network towards the fidelity targets (in progress)

Each step is its own commit with the report before and after (7 December 2026):

| Step | Streets covered (box) | Junctions found | Speed limits | Lanes per direction | Signals found |
|---|---|---|---|---|---|
| Phase 0 baseline | 68.1 % | 47.3 % | 93.9 % | 39.8 % | 61.5 % |
| Exact map shift, signals measured at stop lines | 68.1 % | 47.3 % | 93.9 % | 39.9 % | 61.5 % |
| Dead-end streets kept | 90.8 % | 74.5 % | 96.5 % | 39.6 % | 61.5 % |
| Signals on approaches light their junction | 90.8 % | 74.5 % | 96.5 % | 39.6 % | 84.6 % |
| Speed and lanes matched along the street | 90.8 % | 74.5 % | 96.7 % | 39.9 % | 84.6 % |
| Only real OSM speed limits in real towns | 90.8 % | 74.5 % | 98.6 % | 39.9 % | 84.6 % |
| Merge of main v1.4.0 (real buildings, yard start) | 91.1 % | 74.5 % | 98.6 % | 40.0 % | 84.6 % |
| Left-turn lanes from OSM `turn:lanes` (arrow phases) | 91.1 % | 74.5 % | 98.6 % | 40.0 % | 84.6 % |
| Fair yard handling, exact game frame, through-lane metric | 91.1 % | 74.5 % | 98.6 % | 56.5 % | 84.6 % |
| H1: lanes per direction, real medians, junctions kept in place | 91.1 % | 77.3 % | 99.7 % | 99.3 % | 92.3 % |
| H2: lane choice and lane-change rules | 91.1 % | 77.3 % | 99.7 % | 99.3 % | 92.3 % |

Step H (8 December 2026): dual carriageways stay merged into one street with their measured median (the
carriageway centres are 3.4–9.4 m apart in both towns, so the medians are 0–3 m wide); separate carriageways would
need two junction nodes per crossing with coordinated signals and are not built. Because of that the junction
offset p95 stays at 6.0 m (target 3 m): a merged junction lies between the OSM nodes of the two carriageways. Left
turns from a multi-lane approach start in the left lane (lead path); the examiner checks lane changes (indicator,
mirror, shoulder check, § 7 (5) StVO) and the lane before a turn (§ 9 (1)); there is no keep-right rule in town
(§ 7 (3)). Lane arrows are drawn on through lanes at turn pockets only; per-lane arrows from `turn:lanes` are still
missing.

After the merge the buildings are measured for the first time: footprint IoU 0.98 (median), 93.5 % of the LoD2
buildings matched, height error 0 m. Left-turn lanes: 41.4 % of the dedicated OSM left-turn lanes in the box are
built (precision 100 %); the rest are on one-way carriageways or on streets without a centre strip, which need
dual carriageways and multi-lane streets (handoff, step H).

What is left, and why:

- **Streets (90.8 %):** streets cut by the box edge that are one-way or shorter than 60 m are still removed
  (Egerländer Straße, Karl-Ferdinand-Becker-Weg, Wilhelm-Weber-Weg, Am Wetterpark …); a cut street cannot end in a
  dead end (wrong Sackgasse sign) and a portal needs room. The whole-city phase removes the box edge.
- **Junctions (74.5 %, offset 95 % 7.5 m), lanes per direction (39.9 %), centreline offset 95 % (4.3 m):** the
  game merges each dual carriageway into one two-way street with one lane per direction, and merges the junctions
  of both carriageways into one. Reaching the targets needs dual carriageways (two one-way streets with a median)
  and streets with two or more lanes per direction in town: lane changes, lane choice before junctions, the
  examiner's lane rules, AI traffic and markings. **Owner, 7 Dec 2026:** yes, as its own phase after the current
  release batch (plan in the handoff, step H).
- **Speed limits (98.6 %, done):** **Owner, 7 Dec 2026:** real towns use only real OSM limits (`maxspeed`,
  `maxspeed:forward/backward`, `maxspeed:conditional` as a daytime plate); the invented school, road-works and night
  30 zones stay in generated towns only.
- **Signals (84.6 %):** the two missing sites are pedestrian lights between junctions, which the game does not have.
- **Left-turn lanes (0 %):** the game builds them only at signal junctions with arrow phases (`n.arrows`) on main
  streets with a centre strip. **Owner, 7 Dec 2026:** yes, from OSM `turn:lanes` with arrow phases (next step, see
  the handoff, step A).

## Fidelity: how close Offenbach is to the real world

`npm run fidelity` (`node tools/fidelity.js report`) builds the Offenbach map in Node and compares it with
`test/fidelity/offenbach-ref.json.gz`: OSM streets of the whole city (relation 62695) and the main roads of the A 3
corridor, OSM signals and stop / give-way signs, the A 3 junctions 52 and 53, and the LoD2 buildings of today's game
box (5678 footprints with heights). `test/unit/fidelity.test.js` (in `npm test`, about 1 s) fails when any number is
worse than `test/fidelity/offenbach-baseline.json`, and also when one got better without the baseline being stored
(`node tools/fidelity.js write`), so the baseline only moves towards the targets. `node tools/fidelity.js fetch`
downloads the reference again (Overpass and the HVBG WFS, cached in the system temp folder); a new reference needs a
new baseline in the same commit. A third test fails when the shape of the Offenbach entry in `js/data/towns.js`
changes (new keys or longer edge tuples): new real-world data must be wired into the check, not slip past it.

How it measures (game coordinates; a game street "matches" an OSM way within 8 m). The test-centre yard lane
(`e.lot`) and its gate junction are left out of the street and junction offsets: they are a private driveway, which
the OSM street reference (public drivable streets only) does not contain.

- Street offset: the game centreline every 5 m, distance to the nearest OSM street (capped at 40 m).
- Coverage: OSM street length every 5 m with a game street within 8 m, in the game box and in the whole city.
- Junctions: each game junction (3 or more arms) to the nearest OSM node shared by 3 or more way ends; recall = OSM
  junctions in the box with a game junction within 15 m.
- Speed and lanes: game street length matched to an OSM way with `maxspeed` / lanes, share that agrees. Lanes are
  compared per direction (`lanes` on one-way ways, else `lanes:forward` / `lanes:backward` or half of `lanes`), so a
  dual carriageway merged into one game street does not count as right; the game has 1 lane per direction today.
  Since 8 December 2026 the check compares through lanes per direction: turn-only lanes in `turn:lanes` (only left
  or only right) are not counted, because the game builds the left-turn lane separately (`e.tl`); a two-way street
  with `lanes=1` counts as one lane each way; each direction of a two-way game street is compared on its own.
- Turn lanes: OSM `turn:lanes` with `left` at the end of a way, against game left-turn lanes (`e.tl`) within 25 m.
- Signals: OSM `traffic_signals` nodes clustered to sites (50 m), against game signal junctions within 40 m. The
  position check takes each OSM signal node near a game signal junction and measures the distance to the nearest
  game stop line (the mouth of an approach), because OSM maps signals where they stand, not at the junction centre.
- Signs: OSM `stop` / `give_way` nodes and `traffic_sign` DE:205 / DE:206, against the mouth of each game approach
  that has to give way (20 m).
- Buildings: each LoD2 footprint against the best game footprint within 30 m (IoU on a 0.5 m raster); coverage =
  IoU above 0.5; height error of the matched ones. The game has no fixed footprints yet (procedural buildings), so
  these are 0: wire the real-building data into `gameBuildings()` in `test/helpers/fidelity.js` when it lands.
- A 3: OSM A 3 length between AS 52 and AS 53 (both carriageways) with a game Autobahn lane within 5 m; distance of
  the game Autobahn to the A 3; `motorway_link` length near the two junctions with a game ramp within 5 m; share of
  OSM bridges on that stretch that the game builds on a level.

| Metric | Today (7 Dec 2026) | Target |
|---|---|---|
| Street centreline offset, median / 95 % | 0.11 m / 4.67 m | ≤ 0.5 m / ≤ 1.5 m |
| OSM street length covered, game box / whole city | 68 % / 5 % | ≥ 98 % / ≥ 98 % |
| Junction offset, median / 95 % | 0.1 m / 7.4 m | ≤ 1 m / ≤ 3 m |
| OSM junctions found in the box | 47 % | ≥ 98 % |
| Speed limit equal to OSM `maxspeed` | 94 % | ≥ 98 % |
| Lanes per direction equal to OSM | 40 % | ≥ 95 % |
| Left-turn lanes, recall / precision | 0 % / not measurable (no turn lanes on real streets) | ≥ 90 % / ≥ 90 % |
| Signal sites, recall / precision | 62 % / 100 % | ≥ 95 % / ≥ 95 % |
| OSM signal to the game stop line, median | 10.4 m | ≤ 3 m |
| Stop and give-way signs, recall / precision | no OSM sign in the box / 0 % | ≥ 90 % / ≥ 90 % |
| LoD2 footprint IoU (median) / buildings matched | placeholder 0 / 0 % (no real footprints in the game) | ≥ 0.8 / ≥ 98 % |
| Building height error (median) | not measurable yet | ≤ 1 m |
| A 3 AS 52–53 covered / offset 95 % | 0 % / over 1 km | ≥ 99 % / ≤ 1 m |
| Ramps at AS 52 and AS 53 covered | 0 % | ≥ 98 % |
| OSM bridges on that stretch built on a level | placeholder 0 % (the game has no levels; the check must be written with them) | 100 % |

The map shift between OSM and game coordinates is stored with the town data (`geo`: origin and `dx`, `dz`), so
the check no longer estimates it from the rounded start point.

Limits of the reference: OSM maps only 19 stop / give-way signs in the whole city, so the sign check needs another
source (DOP20 aerial photos or a survey) before it means much; lane counts are tagged on part of the streets only;
LoD2 is from 2020–2023. OSM data is ODbL (share-alike applies to the reference file); LoD2 is dl-de/zero-2.0.
