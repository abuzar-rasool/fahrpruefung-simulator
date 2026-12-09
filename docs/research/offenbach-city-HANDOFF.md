# Handoff: the whole city of Offenbach (branch `claude/offenbach-city`)

Written 7 December 2026 for an agent that continues this work with no other context. The work is parked on this
branch; it is **not** merged into `main`. Read this file first, then [offenbach-city-plan.md](offenbach-city-plan.md)
(the full plan, numbers and fidelity method), then `docs/ARCHITECTURE.md` and `docs/CONVENTIONS.md`.

## The goal (owner's words and meaning)

"The Offenbach map should match the real world exactly." That means:

- the real street map of the whole city (OSM relation 62695) plus the A 3 corridor;
- real 3D buildings (Hessen LoD2) with the same building spacing as in reality, and "real buildings + add details
  back" (street furniture, yards, fences, trees around them);
- the A 3 eastbound from AS 52 "Offenbach" to AS 53 "Obertshausen" with the real acceleration and exit lanes, real
  bridges and ramps (drawn on levels; the physics stays 2D);
- both route types: a full exam with the Autobahn (about 25–30 min) and a shorter city-only route;
- "next-level" quality: nothing that looks or behaves less real than today.

## Owner decisions (fixed)

| Date | Decision |
|---|---|
| 6 Dec 2026 | Autobahn = A 3 eastbound AS 52 → AS 53 (5.9 km), real acceleration and exit lanes; loop back on real Landstraßen (L 3001 Waldstraße / Sprendlinger Landstraße, or L 3313 → B 459 → AS 52; AS 53 → L 3117 → L 3405 through the Stadtwald → Waldstraße) |
| 6 Dec 2026 | Both route types in Offenbach: full exam with Autobahn (~25–30 min) and city-only |
| 6 Dec 2026 | Real bridges and ramps on levels; physics stays 2D |
| 6 Dec 2026 | Scope: city boundary (OSM relation 62695) plus that corridor |
| 7 Dec 2026 | Real LoD2 buildings with street detail (PR #102, see below) |
| 7 Dec 2026 | "The Offenbach map should match the real world exactly": every phase is measured against OSM and LoD2, and the numbers may only get better |
| 7 Dec 2026 ("Yes, all three") | 1. Dual carriageways and streets with 2+ lanes per direction: yes, as **its own phase after the current release batch** (plan only until the owner says the release is out). 2. Real towns (Offenbach, Hanau) use **only real OSM speed limits** (`maxspeed`, `maxspeed:conditional`, school signs where OSM has them); the invented school / road-works / night 30 zones stay only in generated towns. 3. **Left-turn lanes from OSM `turn:lanes`** at real junctions, with arrow phases at those signals (signal timing there changes; accepted) |
| 7 Dec 2026 | The whole-Offenbach work is parked on this branch; the rest of the batch goes to `main` |
| 9 Dec 2026 | The full exam length is fine as it is (43–63 min of driving in the demo seeds); do not shorten it to 25–30 min |
| 9 Dec 2026 | The city data files (`public/towns/offenbach/v1/`: graph, index, building and ground tiles) stay in git; they are not built at deploy time. Rebuild them only when the data really changes, so the repository does not grow without need |
| 9 Dec 2026 | One fixed city, the whole of Offenbach; the other towns are hidden from the menu and need no checks (`test:towns`, `test:trace`, box screenshots skipped; only the city checks and `npm test` count). Variety comes from the exam routes: first turn, district, task order, A 3 in full exams (issue #55) |
| 9 Dec 2026 | From the TÜV: about half the routes leave left at the first signal (country roads to the left, and the B 3 towards Frankfurt in some full exams) |
| 9 Dec 2026 | Missed Autobahn exit: a real detour (next exit, back on the other carriageway, the planned exit from that side, or a new route); no teleport. A 3 corridor extended past AS 53 to the next exit |
| 9 Dec 2026 | Edge of the playable area: a soft limit inside each portal (about 300 m in town, on the Autobahn the exit after the detour exit); the examiner steers back with no fault of its own; past it a short fade and the car is put back on the route at a safe place (right carriageway on the Autobahn); optional closures (sign 250) on small border side streets with no route |

Still open: detail radius on phones, download budget, town id
(replace `offenbach` or a new id), `osmium` vs a PBF parser as a dev dependency, where the generated-country features
(level crossing, siren on `l2`, wet plate on `l2`) go in the real city.

## Commits on this branch (from `origin/main` 8acf83b)

| Commit | What |
|---|---|
| `3d21c92` | Phase 0 safety net: plan doc, town fingerprints, drive traces, screenshot and bench tools |
| `3afd6f2` | Fidelity report against OSM and LoD2 (`tools/fidelity.js`, `test/unit/fidelity.test.js`) |
| `6ef1111` | Fidelity: lanes per direction, signal offset, a check that new town data gets wired in |
| `24b823e` | Phase 1: `trafficInit` resets leaked state; route search with `OpenList` (binary heap, ties by insertion order), arrays, cached costs: same routes, ~1.7 × faster |
| `715e2e0` | Phase 1: `exInit` resets 13 examiner fields that leaked between drives |
| `c9144d9` | Fidelity: exact map shift (`geo` in the town data), signal position measured at stop lines |
| `8369667` | Real towns keep their dead-end streets (marked dead, flags 8/4 as in PR #102) |
| `d9aee98` | Real towns: OSM signals on approaches light their junction (`markSignals`) |
| `af36db6` | Fidelity: speed and lanes matched only along the street's direction |
| `2179f95` | Plan: street-network progress and the open owner decisions |
| `e63e05d` | Real towns use only real OSM speed limits (invented 30 zones only in generated towns) |
| `0657b0c` | This handoff, plan doc updated with the owner decisions |
| `b6887fd` | Merge of main v1.4.0 (PR #102 buildings, kerbs, sign traps, jams, ring traffic); map shift pinned per town (`shift` in `TOWNS`); buildings rebuilt; fingerprints and traces rewritten after a field-by-field route check |
| (next) | Step A: left-turn lanes from OSM `turn:lanes` with arrow phases |

## The safety net and how to run it

| Check | Command | Time (M1 Pro, idle) | Guards |
|---|---|---|---|
| Logic tests | `npm test` | 3–9 min | Everything, including a sample of 8 town fingerprints and the fidelity ratchet |
| All generated-town fingerprints | `npm run test:towns` | ~2 min on 7 workers | Seeds 1–200 × 4 styles, every node/edge field, roles, route, start: `test/fingerprints/towns.json`. Rewrite only on purpose: `node tools/fingerprint.js write` |
| Demonstration-drive traces | `npm run test:trace` | 40–80 s | 5 seeds, pose every 60 steps and every fault: `test/fingerprints/drives.json` (`node tools/fingerprint.js write-drives`). Changes when traffic or the demo driver changes |
| Screenshots | `npm run screens` (`node tools/views.js shots-write`) | ~20 s + build | 6 fixed views in town 7, Offenbach, Hanau; baselines in `~/.cache/glowlane/screens`; real towns informational |
| Graphics bench | `npm run bench` (`node tools/views.js bench-write`) | ~25 s + build | Draw calls, triangles, GPU-synced frame time: `test/fingerprints/perf.json` |
| City corner fits | `node tools/build_city_fits.js write` (`check` to compare) | ~30–70 s | `public/towns/offenbach/v1/fits.json`: the stored corner fit of every city junction, keyed by the geometry within 25 m of it. **Run `write` after every change of `graph.json`, `realLayout`/`buildGraph` or `js/core/kerbs.js`**; `test/unit/cityfits.test.js` fails when fewer than 97 % of the junctions match. A stale file is never wrong (unmatched junctions are fitted live), only slower |
| City load timeline | `node tools/cityload.js [runs] [seed]` (after `npm run build`) | ~1 min per run | Page load to the first drive frame, cold and warm cache: wall time, main-thread CPU, bytes per phase, CPU per named function (`TOP=40` lists the top functions; `GLOWLANE_DIST=<folder>` for another build) |
| Fidelity | `npm run fidelity` (`node tools/fidelity.js write` to store) | ~1 s | Offenbach vs OSM/LoD2: `test/fidelity/offenbach-ref.json.gz`, `test/fidelity/offenbach-baseline.json`. `node tools/fidelity.js fetch` downloads the reference again |

Helpers: `test/helpers/fingerprint.js`, `test/helpers/fidelity.js`. Real towns are built by
`node tools/build_towns.js` (Overpass, cached in the system temp folder `fahrsim-osm/`); it writes
`js/data/towns.js`. Never edit `js/data/*` by hand.

## Fidelity today (after the real-speed-limit step) vs targets

| Metric | Phase 0 | Today | Target |
|---|---|---|---|
| Street centreline offset, median / 95 % | 0.11 / 4.67 m | 0.06 / 4.32 m | ≤ 0.5 / ≤ 1.5 m |
| OSM streets covered, game box / whole city | 68.1 / 5.1 % | 90.8 / 6.8 % | ≥ 98 / ≥ 98 % |
| Junction offset, median / 95 % | 0.10 / 7.43 m | 0.02 / 7.50 m | ≤ 1 / ≤ 3 m |
| OSM junctions found in the box | 47.3 % | 74.5 % | ≥ 98 % |
| Speed limits equal to OSM | 93.9 % | 98.6 % | ≥ 98 % (met) |
| Lanes per direction equal to OSM | 39.8 % | 39.9 % | ≥ 95 % |
| Left-turn lanes, recall | 0 % | 0 % | ≥ 90 % |
| Signal sites found / real | 61.5 / 100 % | 84.6 / 100 % | ≥ 95 / ≥ 95 % |
| OSM signal to game stop line, median | (new metric) 10.4 m | 10.5 m | ≤ 3 m |
| LoD2 IoU / buildings matched / height error | 0 / 0 % / – (placeholders) | same | ≥ 0.8 / ≥ 98 % / ≤ 1 m |
| A 3 AS 52–53 covered, ramps, bridges | 0 % (placeholders for bridges) | same | ≥ 99 %, ≥ 98 %, 100 % |

## Phase 1 changes (kept, verified)

- `js/sim/traffic.js` `trafficInit`: resets `TR.nextId`, `TR.abGapE`, `TR.abGapW`, `TR.bus`.
- `js/sim/examiner.js` `exInit`: resets `rowStill`, `indDist`, `indDistSide`, `gpStop`, `trigNode`, `tlAt`,
  `tlPrev`, `laneSaid`, `zebraTurnE`, `busBehind`, `kerbGap`, `lastEnterT`, `dtNow` to `undefined`.
- `js/core/map.js` `genRoute` `path`: `OpenList` heap ordered by (cost, insertion order), arrays by edge × lane,
  base cost per edge cached. All 800 fingerprints and the real-town routes unchanged. CPU per town 264–316 ms →
  147–196 ms (mean).

## In flight elsewhere

- **PR #102** (branch `claude/github-ux-onboarding-issue-845845`, "real LoD2 buildings with street detail") is
  going into `main`. It changes `tools/build_towns.js` (test-centre `site`, `keep`, `lights`, `attachSite`, node
  flag 4 / edge flags 8, 16, 32, `geo`), `js/core/map.js` (`HAIRPIN`, `rmin` on connections, `styleChoice`, dead
  and lot edges in `realLayout` and `genRoute`), `test/unit/realtown.test.js`, adds `tools/build_buildings.js`,
  `js/data/buildings_*.js`, `js/render/placement.js`.
- **Graphics branch** `claude/glowlane-graphics` (steps G5, G9, B8 on real buildings) builds on PR #102.

### Merge steps once PR #102 is in `main` (do in this order)

1. `git merge origin/main` on `claude/offenbach-city`.
2. Resolve conflicts:
   - `tools/build_towns.js`: keep both. This branch adds dead-end marking in `pruneDeadEnds`, the `joinPasses`
     guards (dead, limit, `cond`), `condOf`, `markSignals`, the `deadEnd` node flag, edge flag 8, `geo`,
     `conds`. PR #102 adds `keep` names in `pruneDeadEnds`, `site`, `lights`, flags 16/32, its own `geo` (same
     formula; keep one).
   - `js/core/map.js`: `realLayout` (both decode flags 4 and 8 the same way; keep PR #102's lot / start logic and
     this branch's `!e.dead` filters, real `conds`, no invented school/works/night limits); `genRoute` `path` was
     rewritten here, so re-apply PR #102's two lines inside the new loop:
     `if ((c.out.dead && !(c.out.exit && se.exit)) || on.type === 'portal' || on.type === 'deadend') continue;`
     and `if (spread && n.type !== 'pass' && c.turn !== 'straight' && c.rmin < HAIRPIN) continue;`.
   - `test/unit/realtown.test.js`: keep both sets of tests (the signal-phase test is identical by street names).
3. `node tools/build_towns.js` to rebuild `js/data/towns.js` with both changes.
4. PR #102 adds `rmin` to every connection, so all generated-town fingerprints change by that field. Before
   rewriting: check that routes did not change (temporarily drop `rmin` in `townData()` in
   `test/helpers/fingerprint.js`, run `npm run test:towns`, must match), then restore and run
   `node tools/fingerprint.js write`; say so in the merge commit.
5. Connect the buildings: `gameBuildings()` in `test/helpers/fidelity.js` must return
   `[{ ring: [{x, z}, …], h }]` in game coordinates from PR #102's `js/data/buildings_offenbach.js`.
   `offenbachShift()` already prefers `geo`. Update the key list in `test/unit/fidelity.test.js` (it fails on
   purpose for new keys such as `site`, `gate`).
6. `node tools/fidelity.js report`, then `write`; the building numbers stop being placeholders.
7. `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:towns`, `npm run test:trace` (rewrite
   `drives.json` if traffic changed in `main`).

## Status 8 December 2026

- PR #102 is merged in (steps 1–7 of the merge list below are done). The test bot is not clean on `main` itself:
  generated towns 1–10 give 11 `kerbTouch1` faults on `main` 930e425 and the same 11 on this branch; Offenbach 1–2
  gives 1 and Hanau 1–2 gives 2 `kerbTouch1` on this branch.
- Step A is done for two-way main streets at signals (see the plan's street-network table).
- Step H (lanes per direction, medians, lane choice, lane-change and Einordnen rules) is done as H1 and H2; see
  the plan's street-network table. Separate carriageways (H4) are not built: the medians are narrow and stay merged.
- `main` v1.5.0 (af170b7) is merged in after step H.
- `main` 74b9a33 (PR #118, corner fit) is merged in. Real towns needed three changes for the new corner fit:
  `hasCorner` keeps the kerb list, the fit and the test on the same corners (no corner kerb at a gore or a hairpin);
  at real-town junctions (`n.real`) the fit also counts wheels that stay on the road but come close to a street kerb;
  when no fit reaches the goal, the smallest fit within 6 cm of it is taken (never happens in generated towns, so
  their fits are unchanged). `build_towns.js` no longer contracts a short street into a 5-arm node when a dead end
  sits at one of its junctions and the street keeps at least 8 m between the junction trims: the real junctions stay
  apart (Hanau: Alter Rückinger Weg at Im Venussee and at Reichenberger Straße; no street is dropped; Offenbach is
  unchanged). Such a kept street has edge flag 64 (`e.apart`), and the route search lets a turn follow it. The
  Gefahrbremsung street is never a stub that ends at the box edge or a dead end (Hanau seeds 36, 76 and 93 had no
  route; 6 of Offenbach seeds 1–40 get another gb street, seeds 1 and 2 are unchanged). At a bend (2-arm node)
  there is no left-lane approach path and no Einordnen check.

## Status 8 December 2026, later: the Hanau test-bot faults traced

On 8cc40c3 the test bot gives Hanau 1–2 five `kerbTouch` and one `followQ` fault; `main` 74b9a33 gives three
`kerbTouch` (seed 2 on `main` does not finish: it is still driving at 2400 s). Each fault was traced with the car's
pose, the bot's reference line and the corner fit of `js/core/kerbs.js` (design car sweep, overlap against the goal
`need` = −0.18 m):

| Fault | Where | Fit margin at the corner | Bot off its line | Class |
|---|---|---|---|---|
| `kerbTouch` q119, 584 s (seed 1) | after the bend Q115 at the end of the exit link n1 (same place as `main` Q42) | no corner; the lane line keeps 0.70 m | 0.40 m, about 10° off after the kinks of n1 | a: bot |
| `followQ` q77, 750 s (seed 1) | after the pass node Q93 (lane count changes, new on this branch) | – | – | bot: the lead search (`BOT.ahead`) stops at the end of the lane when the next node is a pass node and not a plan step, so it does not see a car standing 8 m past Q93 |
| `kerbTouch` q61, 1121 s (seed 1) and 1105 s (seed 2) | left turn q63 → q61 at Q41 (same junction as `main` Q19, which `main`'s routes do not drive) | −0.66 m: no fit within 2 m / 0.75 m; the line's tightest radius is 3.15 m, the design car needs 3.9 m | 0.23 m | b: line |
| `kerbTouch` q67, 1212 s (seed 1) | Q45, corner q67/q69 | +0.06 m | 0.77 m, rear wheel cuts the corner | a: bot |
| `kerbTouch` q65, 1227 s (seed 2) | Q44, corners next to q65 | +0.05 / +0.07 m | 0.78 m, rear wheel cuts the corner | a: bot |

`main`'s three faults are the same rear-wheel pattern as q67 and q65 (bot 0.6–0.73 m off its line).

Tried for the class-b fault and **not committed**: real-town turns whose quadratic Bézier is tighter than the design
car take a straight piece and a circular arc (`filletPath` in `makeConn`, not on dead streets). Q41 then gets a fit
(margin +0.003 m), the corners without a fit drop from 9 to 7 (Hanau) and 16 to 13 (Offenbach), Offenbach routes
(seeds 1–40) and fidelity are unchanged, Hanau seeds 23, 24, 35 take another right turn at Q28. But the Hanau bot got
worse: the touch at Q41 moved onto the pushed corner kerb (0.05 m, bot only 0.12 m off its line), and seed 1 got
two new collisions (q62 1141 s, q67 1350 s).

### Open item Q41 (Hanau, not urgent)

The left turn q63 → q61 at Hanau Q41 is a line the car cannot drive (tightest radius 3.15 m, design car 3.9 m), so
the car runs 0.48 m over the far kerb of q61 and no corner fit within the limits helps. **Owner, 8 Dec 2026:** do not
widen real-town corners past the corner-fit limit (2 m along each street, 0.75 m at the middle), because that moves
kerbs, crossings and signs away from their real places. The fix is a line for tight real-town turns that a car can
drive **while the corner kerb keeps clear room** (more than the 3 mm the arc gave). The arc try above is the starting
point: a straight piece up to the shorter leg, then a circular arc to the out lane; what it still needs is room at
the far kerb, for example starting the arc later or ending it further into the out street, and checking that the
fit then needs no push at Q41. Check with the Hanau bot (seeds 1–2) and the corner census (no-fit corners 9 Hanau,
16 Offenbach today) before committing.

## Status 8 December 2026, evening: step C done

Step C is done: `js/core/carriageway.js` holds the carriageway object `CW` that replaced `AB`. Positions on the
Autobahn are measured in the carriageway's own frame, `s` along it and `d` across it: `CW.local(x, z)`,
`CW.world(s, d)`, `CW.worldHeading(s, h)` and `CW.localHeading(s, h)`. The generated country uses `straightFrame()`
(the identity, bit for bit, so `s = x` and `d = z` and every old number is the same: `COUNTRY_AUTOBAHN`);
`polyFrame(poly, dBase)` is the frame for a real, bent carriageway (step G). Ported: `abCheck` (examiner), the
Autobahn traffic (`mkAb`, `abInit`, `abStep`, `abLaneFree`, `abPlayer`; the cars now keep `s`, `d` and get `x`, `z`,
`h` from `abPlace`), the demonstration driver's `ab` state (`s`, `d`, `td`), `drive.js` (`nearAutobahn`, putting the
car back), the HUD (exit distance, minimap), the scenery tree check, the test bot's Autobahn block (same steering,
read in the frame), the fidelity helper and `drive.test.js`. The fixed numbers in the old code are now fields:
`joins` (where the ramps meet the barrier), `dAuxOuter`, `exitCall`, `backTo`, `indicateExit`,
`shoulderCheckExit`; `limitAt(s)` is `Infinity` (no limit, as before). All 800 generated-town fingerprints and the 5
demonstration-drive traces are unchanged. Not ported yet, for step G: `buildAutobahn` in `world.js` and the ramps
`r1`, `r2` in `map.js` still draw a straight carriageway from the `CW` numbers (right only for `straightFrame`); the
lanes are still two per direction with one auxiliary lane (`aux: [...]` and `exits` from the plan come with the real
A 3). Step D (city data pipeline) is built on `claude/offenbach-city-data` by another agent.

## Status 8 December 2026, night: Phase 5 pieces without the city data

Proven on today's box (no city data needed); step D is built on `claude/offenbach-city-data` by another agent.

- `js/core/grid.js`: a cell grid (32 m by default). `mapGrids(M)` holds, per edge list, the edges by their search box
  (`e.bb`), the edge segments and the zebra crossings; `listGrid(list)` holds parked cars, `OBST` or ring slots (an
  extent for boxes, loose items that move such as the bus) and is built again when the list changes. Queries return
  indices in insertion order, so every loop keeps its old order and tie-breaking.
- `locate(x, z, level = 0)` reads only the edges whose box holds the point (exact: the cell of the point holds all of
  them) and leaves out edges on another level (no edge has `level` yet, so all are 0). Trying the current edge first
  is not needed: the cell lookup is already exact and short, and a shortcut could not skip the other edges in the
  cell without changing results.
- Hot scans now read grids: the zebra search in `pedStep`, the other cars in `leader` (128 m car grid, rebuilt once per
  traffic step, 8 m slack), the parked cars and obstacles in the examiner's collision and keep-right checks, the ring
  slots in `ringTarget` and `ringPlace`. A run with the old car loop next to the new one (6 drives, 60000 steps) found
  no difference.
- Traffic bubble, only when `MAP.info.big` (no town sets it yet): moving cars come from the ring with `BIG_RING`
  (spawn 300–500 m away and out of sight, removed beyond 600 m); parked cars are lined per street within 400 m of
  the car (`parkStep`, every second) with their own random source `mulberry32(parkSeed(e))` (FNV hash of town and
  edge id), so a street always gets the same cars (in the browser the kerb check of `scenery.js` also looks at cars already parked nearby, so a neighbouring street lined first can still remove one), and removed beyond 700 m. Each car is added to `TR.parked` as soon as it is made, because the kerb check looks at the cars before it. Without `big`, every street is lined at
  the start exactly as before (`parkAlong(e, RNG)`, same random calls in the same order).
- Tests: `test/unit/grid.test.js` (grid queries, `locate` equal to a full scan in a generated town, Offenbach and
  Hanau, levels, zebras, list rebuild), `test/unit/bubble.test.js` (`big` forced on in Offenbach).
- CPU per step, Offenbach demonstration drive, 36000 steps, runs in turn with 879b991: seed 1 323 → 278 µs, seed 2
  237 → 205 µs (about 14 % less). Generated fingerprints and traces identical.
- The car grid in `leader` assumes that no car already in `TR.veh` moves more than 8 m outside `trafficStep` within
  one `TR.time`; today all cars that situations, jams and the examiner place are new cars (`mkVeh`, then pushed),
  which the grid always includes.
- In big mode `BIG_RING.near` (300 m) is also the side range of `sightRange`, which `outOfSight` and the jam placement
  use; `ringFill` still places the first cars from 45 m at the start of a drive.
- `locate` follow-up for the city: long, bent streets have big `bb` boxes, so one cell can hold many edges, each with
  a full `poly.project`. Then use the current edge as a bound and prune with the segment grid (`mapGrids(M).segs`),
  keeping the results identical.
- Left for the city: per-frame scans in rendering (`sceneryUpdate` trees, `updateSignals`, `hud.js` filter, bird
  sites), `trafficInit`'s narrow, bay and bus features (still all at the start), `spawnAtPortal` (portals only exist at
  a box edge), the many `TR.veh.some` scans (small lists), and a town that sets `info.big`.

## Status 9 December 2026: last pieces before the city data

- `locate(x, z, level, hint)`: with the current street as `hint` (`updatePlayerNav` passes `P.e`), only edges with a
  segment within `dist(hint) − hw(hint) + widest hw + 1 m` are projected (segment grid); the result is the same as the
  full cell scan (proof in the commit message; the 1 m pad covers rounding beside axis-aligned streets). Without a
  hint, or when the bound is over 60 m, the cell scan runs.
- Per-frame rendering: the tree update copies prepacked impostor runs between the near trees of a 64 m tree grid
  (200–260 µs → 33–52 µs per update, every 8 m of driving); signal heads beyond the camera's far plane + 200 m are
  not recoloured; the HUD minimap and the bird sites read grids. With the page clock frozen all 18 screenshot views
  are byte-identical; `npm run bench`: same draw calls and triangles, same frame time (the bench stands still).
  To compare screenshots without the leaf-wind noise, freeze `performance.now` in the page (a scratch copy of
  `tools/views.js` did that).
- Behind `MAP.info.big` only: `edgeFeatures(e, R)` lines a street with everything at once (road-works narrowing,
  narrow-street cars, the van, parked cars, bay cars, the bus) and `parkStep` uses it for streets within 400 m (the
  bus goes with its street beyond 700 m, `TR.bus` is then `null`); `spawnFar` puts new bikes (and, without a player,
  cars) on a street 300–500 m away and out of sight instead of at a box-edge portal, and bikes are dropped beyond
  600 m. Without `big`, `trafficInit` calls `edgeFeatures(e, RNG)` for every street in the old order.
- Waiting for the city data (step D): the streaming renderer (step E) and the city run of Phase 5.

## Status 9 December 2026: city data merged in

- Phase 3 (city data pipeline) is on branch `claude/offenbach-city-data`: `tools/build_city.js` (street graph of the
  whole city and the A 3 corridor, `public/towns/offenbach/v1/graph.json`), `tools/build_city_buildings.js` and
  `tools/lod2_bulk.js` (LoD2 from the HVBG bulk ZIPs into 512 m binary tiles, `js/core/tiles.js`), the city
  fidelity check (`node tools/fidelity.js city`). Numbers, decisions and what is left: plan, section "Phase 3".
  Open for the owner: junction recall 87 % (target 98 %) needs separate carriageways and junctions closer than
  18 m.

## Status 9 December 2026: Phase 5 city run (sim side)

`?town=offenbach&city=1` drives the whole city (the box town stays the default). `js/app/main.js` fetches
`towns/offenbach/v1/graph.json` before the first drive (`setCityGraph`, `cityGraphUrl`), `pinTown` sets
`MAP.city`, and `realTown()` returns the city graph. `realLayout` (city branch, `!T.link`):

- kinds `motorway` (new `KIND.motorway`, one-way, no AI) and `ramp` stay in the map but out of the route and the AI;
  limit 0 (`maxspeed=none`) becomes the kind's limit with `noLimit`; flag 128 = `private` (dead, no AI); flag 256 =
  `slip`; no `exit` / `link`, so no generated country, no `l2` siren road, `M.role.exitIn` null;
- **site street joined at load time** (`siteJoined`): the graph holds Rowentastraße twice, the real street
  Q1147–Q1836 and a dead copy through the gate that `attachSite` adds (`dropDeadAlong` only removes dead streets;
  in the box town the street was a dead end, in the city it is not). The real street is split at the gate (`q1794`,
  `q1794g`) and the copies (`q2692`, `q2693`, its dead end) are not laid out; lanes, limits, duals and turn lanes go to
  both halves. **Fix this in `tools/build_city.js`** (split the real street at the gate instead of adding the copy;
  not in the shared `attachSite`, the box towns must stay identical); then `siteJoined` finds nothing to do. Four
  more short pairs of streets lie within 1.5 m of each other for 32–42 m (q186/q188, q800/q2016, q1918/q2134,
  q2257/q2258) and should be checked in the builder;
- picks (gb, park, one-way, school, road works, zebra, bus, stop signs) within 1.5 km of the start
  (`CITY.picks`); `M.info.city` and `M.info.big` are set (traffic bubble on);
- `mapConnected` treats all portals as one node outside and keeps the biggest strongly connected part; the 30
  streets outside it get `cut` and `noAI` (they stay in the map);
- `buildGraph`: a street shorter than its two junction mouths + 6 m gets smaller mouths (`fitShortTrims`, 36 streets,
  mostly ramps and slip roads next to the motorway) instead of failing the whole map.

Route (`genRoute`, city only): only streets within 3 km of the start (`CITY.region`), no motorway, ramp, private or
cut street; no Autobahn part; at most 8 orders of the must-have items (`CITY.orders`, seeded); `M.info.routeMs`.
Seeds 1–10: 47–78 ms per route search, 0–1 retries, routes 13–29 min, 4.9–10.9 km; the whole `buildMap` 1.4–2.1 s
CPU (layout, graph, corner fits along the route).

Sim guards: the generated Autobahn (`CW`) lies inside the city, so `abInit`, `abStep`, `abPlayer`, `abCheck`,
`nearAutobahn`, the HUD minimap lines and the scenery tree check are off when `MAP.info.city`.

Corner fits are faster for every town with identical results (hash of all fits equal for generated seeds 1–3, the
Offenbach and Hanau box and the city): each corner only checks the swept wheels near the hull of all candidate
corner lines or in the street windows, and each try first checks the wheel that broke the last try. City total
75 s → 23 s; worst junction 3.2 s → 0.28 s; box Offenbach worst 1.6 s → 0.2 s. In city mode the fits of the route's
junctions are computed when the map is built and the live corners when the drive starts.

Demonstration drives (Node, `npm run test:city`, `test/fingerprints/city-drives.json`, seeds 1–3): all finish
(`done`) without a crash or a serious fault (1–3 minor faults each). Seed 4 also finishes; **seed 5 does not**
(wrong way, red light, kerb at q116/q120/q2583; not traced yet). Step CPU in Node over a whole drive: median
0.14–0.18 ms, p99 0.7–0.9 ms, p99.9 1.0–1.2 ms, 2–3 steps per drive over 5 ms (max 12–53 ms; not found yet, not
the corner fits). Browser (roads only): step median 0.2 ms, max 4.2 ms over 10 s; one frame 6 ms, 352 draw calls,
2.1 M triangles. `world.js` only skips `buildAutobahn` and `buildScenery` in city mode (lines 1889 and 2062); the
road builder still computes the corner kerbs of every junction at load (about 23 s CPU), which the streaming
renderer (step E) replaces.

## Status 9 December 2026, later: city seeds 1–10 clean

City demo drives, seeds 1–10 (Node, one process each): all finish (`done`), no crash, **no serious fault**, 0–9 minor
faults (mostly lane-change indicator / shoulder check at multi-lane streets). Exam time 14.8–31 min (route
estimate 13.3–29 min), 4.9–10.9 km. Seed 5 and the others had four causes, all at places where the city graph
keeps separate carriageways next to merged ones:

| Fault (seed) | Place | Cause | Fix (sim side, city only) |
|---|---|---|---|
| wrong way, lost route (5) | Q73, Odenwaldring | the two one-way halves (q116 in, q1977 out) meet in one node at a shallow angle; past the junction `locate` put the car on q116, against its direction, and the examiner dropped the plan | `locate(…, heading)`: a one-way street against the heading costs 3 m more; a point beyond a street's end gets no width credit (+3 m) |
| red light, oncoming lane (5, 6, 7, 8, 10) | Q74, Spessartring | the one-way half q119 ends on the centre line of the merged dual q120 (median 3.4 m); the eastbound lane had to jump 3–4 m sideways in a 5 m connection, so the car hovered at the junction mouth and "entered" again from q120 (red for that group) | dual lanes ease from the split halves' lane position (`splitHalf`); no re-entry into the junction just exited from the same street within 1.5 m (`backAtExit`) |
| kerb (5, 6, 7, 9, 10) | Q1835, Rhönstraße | 3 lanes (q2650) meet 2 lanes (q2583) at a pass node; the easing moved q2583's outer lane to the midpoint, on its kerb | eased lanes stay inside both carriageways, each lane stays out of the median and the other direction (two-arm nodes) |
| red light, kerb (9) | Q374 | a wide junction (q2649 hw 10.85): the car on the connection was located on a neighbour arm, left the junction and re-entered from it | stay in the junction while still on the connection and more than 2 m from its end (`stillOnConn`) |

**For the city-data agent** (`tools/build_city.js`, no builder change here): where a dual carriageway is merged on
one side of a node and split into two one-way halves on the other (Q73 Odenwaldring, Q74 Spessartring), the halves
end on the merged centre line instead of at their own lane positions; Q74 also carries a signal although it is only
the carriageway merge (markSignals within 30 m). The sim now copes, but the geometry would be better with the halves
ending at the carriageway they continue.

Step time: the remaining code spikes were corner fits of junctions at the far end of a street next to the car
(`edgeContact` asked `mouthExt` for both ends; now only for an end within 2 m, exact) and the bubble spawn query
(now 12 small queries around random points of the 300–500 m ring). In isolation (load average 10–16) a drive has
4–12 steps over 5 ms with almost no profiler samples inside (preemption); `--trace-gc` shows no GC pause over 5 ms.

Open: two city demo drives in **one** process are not identical (seed 3: 54416 vs 51870 steps); fresh processes are
(the traces). Some state leaks between city drives; not found yet.

## Status 9 December 2026, evening: step G sim side (in progress)

- **Drive-to-drive leak:** the only state that differs between two city drives in one process is `JAM.drives`, a
  session counter in `jamInit` that gives every further drive another queue plan on purpose. It stays in the game;
  `driveTrace` resets it, and `city.test.js` drives seed 3 twice in one process.
- **Levels** (`js/core/levels.js`): `levelProfiles` gives each edge `e.levels = [[s0, s1, level], …]` from the OSM
  `layer` / `bridge` / `tunnel` ways of the graph (same road family only: motorway, motorway_link, other streets;
  direction within 18°). `levelAt(e, s)` and `heightAt(e, s)` (6.5 m per level, 5.5 % ramps outside the run) are
  for the render agent. `locate` leaves out streets on another level unless it is the current street or connected
  to it; `leader` and the collision check compare `lv` (AI cars from their street, Autobahn cars from
  `CW.levelAt`, the player from its street). 66 city streets have a level.
- **Real A 3** (`js/core/autobahn.js`, `realAutobahn`): the eastbound motorway chain from 1 km before the graph's
  exit 52 to past exit 53 becomes `CW` (`useCarriageway(spec, polyFrame(chain, 0))`, `CW.chain` the edge ids): 4
  lanes, entry at the Offenbacher Kreuz connector (Q2, ramp q4; OSM adds a lane there, so `CW.accel` is `null`),
  exit lane 145 m before AS 53 (decel from the 5-lane piece q346), exit ramp q192, `limitAt` (no limit), `levelAt`,
  `exits`, `gore`, `exitCall` = 1000 m before the exit lane. `M.role.abEntry`, `abEntryRamp`, `abExit`,
  `exitRamp`. Generated towns reset `CW` to the straight country Autobahn at every layout (identical).
- **Examiner:** `abCheck` works for n lanes (zones by lane, `keepR` / `passR` against the lane to the right / left),
  only on the A 3 chain itself, limits from `limitAt`, `abfast` (130 recommended) only where there is no limit,
  new faults `auxend` (acceleration lane ended without merging) and `gore` (hatched area / solid line into the exit
  lane), plan steps and the free-drive and exit-ramp checks by role ids instead of `RE1` / `r1` / `r2`.
- **Route type:** `?town=offenbach&city=1&route=exam` plans the full exam; without `route=exam` city mode keeps
  the city-only exam (no Autobahn traffic, unchanged) until the full exam drives through. The full exam uses motorway links and the A 661 up to the A 3 chain, jumps
  from the end of the entry ramp to the exit ramp (`{ node: abEntry, out: exitRamp, ab: true }`), then comes back
  through the Stadtwald on Waldstraße (L 3405, southernmost land piece) before the city tasks.
- The three data causes of the unfinished full exam are fixed (see the next status).

## Status 9 December 2026, night: builder owned here, full exam drives through

- **Keep real junctions apart (Q262):** city clustering is complete-linkage (`clusterClose(net, 18, canJoin,
  true)`: a node joins a cluster only when it is within 18 m of every member, nearest pairs first), so chains of
  way-split nodes 15–18 m apart no longer pull five junctions into one. City nets use `Net` option `apart`:
  `contractShort` keeps a short street between two junctions (edge flag 64) unless the merged node keeps ≤ 4 arms
  or the street core is < 8 m, never contracts a slip lane whose twin between the same nodes is a real street
  (that turned the 35 m two-lane Waldstraße piece at Dag-Hammarskjöld-Platz into a dropped loop), and still
  contracts a street whose only twins are slip lanes (as before). Q262 is now the real 6-arm dual-carriageway
  junction (Gravenbruchring, both halves, three slips) with the slip junctions 25–40 m away kept apart. Generated
  and box towns: default options, `js/data/towns.js` identical.
- **Lanes the branches continue (Q53 / q80):** `laneStarts` in `build_city.js`: at a 3-arm node of one-way
  motorway/ramp/land/main arms (a diverge or merge) the branch that is not the through road starts on the trunk's
  outer lane(s) and eases back to its OSM line as the two branches separate (offset × (1 − separation / full
  separation), sampled every 4 m); a one-way branch leaving a two-way multi-lane trunk (AS 53 exit ramp) starts on
  the trunk's right lane. 91 branches move. Two-way motorway links read `lanes:forward` / `lanes:backward` (the AS
  53 ramp was 3+1, OSM 2+1) and `maxspeed:forward` / `backward` when there is no plain `maxspeed` (it was "no
  limit", OSM 70).
- **A 661 from the north and AS 52:** the corridor now also loads the A 661 (cache `corridor-a661.json`) from
  Offenbach-Kaiserlei to the Offenbacher Kreuz (60 m margin) and motorway links within 1.2 km of AS 15 / 16. In the
  sim, two-way city ramps (no flag 1) stay two-way (`KIND.ramp.oneway` made every ramp one-way, which cut the AS 52
  on-ramp from the city: Q1188 → two-way links → q4). Full exams now enter at AS 52 from the city.
- **Sim fixes:** no parked cars on a bridge/tunnel span of their street (`levelAt`), and in big maps none on
  another street's carriageway (`onOtherRoad`, segment grid; Friedrich-Baur-Straße next to Ringstraße in
  Heusenstamm); `playerReset` refills the parked-car bubble at once in big maps (`parkAround`; the render bench
  teleports with the sim paused, so pose 1 had no parked cars); the tram stays off with a finite position in a map
  without a level crossing (`TR.train.x` was NaN in the city → `PannerNode.setPosition: non-finite value`). Within
  400 m of the start the city has 102 parked cars, the box town 78 (the box's 925 are over the whole box).
- **Fidelity reference fix:** `tools/fidelity.js` treated every motorway way as one-way, also `oneway=no` links
  (13 ways), so it counted both directions' lanes in one. With the fixed reference the old city graph scores
  `lanes.agreement` 97.25 % (stored 97.81 % was measured with the wrong reference); box numbers unchanged.
- **Demo drives:** city-only seeds 1–10 finish without a serious fault; full exam see the commit message.
- **Exam length (owner, 9 Dec 2026: fine as it is):** the full exam is 43–63 min of driving: city tasks, A 3
  AS 52 → AS 53 (5.6 km), back through the Stadtwald on Waldstraße (L 3405), then the rest of the city tasks.
- **Known:** a 10-arm node remains at the Berliner Straße / Goethering crossing (dual × dual, as before) and a new
  one in Heusenstamm (Ringstraße one-way ring around a block, 45 m loop). Both drive through in the demo seeds.

## Status 9 December 2026, late: step H4 (separate carriageways) in progress on `claude/offenbach-city-h4`

- **Measured ceiling (fid.mjs variants on the city graph):** halves kept apart only: recall 94.4 %, junction
  p95 10.3 m, street p95 2.3 m. Halves apart, no 18 m clustering, `contractShort` only where junction mouths
  overlap by > 5 m: recall 99.6 %, junction p95 0.8 m, street p95 0.7 m. Junction p95 ≤ 3 m and recall ≥ 98 %
  need the raw OSM topology; clustering and the 16 m contraction are what cost them.
- **Fully separated, every signalled pair apart:** the sim cannot drive it yet. At the 62 pairs of lights joined by
  a median link (often 12 m, 6 m core) cars stop past a stop line placed at the core end and creep across on
  red-yellow, AI pushes into a full median after `ROOM_PATIENCE`, moving cars do not count as room, opposite left
  turners block each other inside a 12 m median, and "free" median approaches that yield to all gridlock under
  load (Q88/Q90 Odenwaldring / Waldstraße, Q522/Q464 Sprendlinger Landstraße). A real fix needs one coordinated
  signal program per pair with median storage, not yield rules. The patch of that attempt is kept outside the repo.
- **Hybrid on `claude/offenbach-city-h4` (19da6e5, not merged here):** halves apart everywhere; signalled pairs
  across a median (link < 30 m, merged node ≤ 6 arms or link < 15 m) joined into one node (58 pairs). Fidelity:
  street p95 1.03 m, coverage 99.68 %, junction p95 3.30 m, recall 98.92 %, speed 99.57 %, lanes 98.18 %, signals
  86.96 / 97.24 %. City seeds 1–10: 9 clean (seed 6: `row3` / `rowH2` at q1610). Full exam seeds 1–5: 3 clean
  (seed 1: `passR2` at the A 3 entry, `abcut2` at the AS 53 exit lane; seed 5 stalls near Waldstraße q2595). The
  lanes test finds split ends where a two-way street's lanes run into its centre strip (`laneEnds` places the
  halves without the sim's centre strip). `duals` is empty there: the render branch must draw dual carriageways as
  one-way pairs, not from `duals`.
- **10-arm nodes (item 1):** on the H4 branch the Berliner Straße / Goethering crossing is two 5-arm nodes and
  Heusenstamm has no node above 6 arms. On this branch they are unchanged.

## Status 9 December 2026, night: H4 hybrid drives clean (on `claude/offenbach-city-h4` only)

- Owner/coordinator decision: land the hybrid with junction p95 at 3.3 m; the coordinated signal-pair design
  with median storage is its own later step. Not merged into `claude/offenbach-city` until the coordinator says.
- **Split ends:** `laneEnds` places each one-way half with the sim's own numbers: lane width 3 m on multi-lane
  two-way streets, centre strip 3.25 m on `main` unless multi-lane without a left pocket (left pockets are marked
  before `laneEnds` now), and the divider of an asymmetric street (`lw · (nl[1] − nl[0]) / 2`). The sim no
  longer eases a street's lanes towards a split half. The lanes test samples the half of each street at its split
  end, measures from the divider and passes at 1 cm.
- **Demo-drive fixes (city only):** yield look-ahead one junction back for moving cars (q1610), city junctions
  need room for the car plus 2 m beyond (q3028), Autobahn traffic ignores a learner on the exit ramp (AS 53 exit
  lane), earlier: gained-lane entry, amber, zebra, Y-junction trims, axis signal groups.
- **Demo drives (2 processes at a time):** city-only seeds 1–10 and full-exam seeds 1–5 all finish without a
  serious fault.
- **Fidelity on the branch:** street p95 1.08 m (was 1.03 m on the first H4 commit: the 115 split halves now start
  on their real lanes, up to 1.6 m further out than the OSM centreline they are measured against), coverage
  99.68 %, junction p95 3.30 m, recall 98.92 %, speed 99.57 %, lanes 98.18 %, signals 86.96 / 97.24 %.

## Status 9 December 2026, late night: H4 merged, render branch merged, medians drawn

- `claude/offenbach-city-h4` is merged into `claude/offenbach-city` (c8d9d09), then `claude/offenbach-city-render`
  9724e47 (ba297b8).
- **Medians:** the city graph has `medians: [[edge, side, twin, centre distance]]` (291 one-way halves; side is
  +1 right / −1 left of travel, the side of the twin half of the same street, found within 30 m). The sim sets
  `e.median = { sd, d }`. City-only rendering: no sidewalk on the median side (only the 0.18 m kerb; the ground,
  usually grass, shows between the halves), no kerbside furniture there (`kerbFree`), `main` lamps on the outer
  side, no parked cars on the median side. City one-way edges have no centre strip (`cs` 0): `main` one-ways got
  `KIND.main.cs` 3.25 m and the render drew a hatched strip across both lanes. `duals` stays empty.
- Before / after shots (driver's seat raised to 14 m): `~/.cache/glowlane/city-h4-shots/`.
- City-only seeds 1–10 and full-exam seeds 1–5: no serious fault.

## Status after v1.6.0: main merged in (signal-pair task, step 1)

- `origin/main` 9ca8fd7 (v1.6.0, PR #122) is merged into this branch. The release rule stays: every city change
  works only in city mode (`MAP.info.city`, or `city` inside `realLayout`). Box Offenbach and Hanau use main's
  `js/data/towns.js` and `buildings_*.js`.
- One conflict: `mustWait` in `js/sim/traffic.js` keeps both main's `(v.v > 1 || !MAP.info.city)` and this branch's
  city-only `late` yellow check.
- Checked that the branch's own post-fec89e0 work is city-only: H4 halves, `medians` (`e.median` comes only from
  the city graph), `laneEnds` (builder only), `fitShortTrims` (`if (M.info.city)`), the parallel-arm trim, the
  yield look-ahead, room for the car + 2 m, zebra ghosts, `stepVeh` stop, Autobahn `gain` (only from
  `realAutobahn`, which runs only in city mode), `abPlayer` `CW.chain` (city only), the axis signal groups. The
  lowered-kerb merge 9724e47 is in main itself (via the release) and keys on `n.real`, which is city-only.
- Equal to main 9ca8fd7: `npm run test:towns` (800 towns), `npm run test:trace`, a dump of every node, edge, role,
  route and start of Offenbach and Hanau seeds 1–20, box demo drives Offenbach 1–2 and Hanau 1–2 (same trace
  hash), 18 screenshots (`tools/views.js`, frozen clock, own folder) within the noise; `offenbach-7` view 4
  (A1>l1) differs 1.4–1.65 % even between two runs of the same main build, so it proves nothing.
- Box fidelity equals main's lowered baseline; city fidelity unchanged (junction p95 3.3 m).
- City drives: city-only seeds 1–10 and full-exam seeds 1–5 finish without a serious fault; `city-drives.json`
  rewritten and unchanged.

## Status after v1.6.0: signal pairs across a median kept apart (signal-pair task, step 2)

- **Builder:** `lightPairs` in `tools/build_city.js` no longer joins a signalled pair whose two lights are linked
  by one short link (< 30 m) and touch no other such link: 38 pairs stay two nodes, the link gets edge flag 512
  (`pair`). Links of longer chains (a node on two links: one-way triangles, Q72/Q86/Q115/Q129-type nodes; 20
  links) are still joined, because a "never push into the median" rule on a cycle can deadlock.
- **Sim (city only):** `e.pairLink`, `n.paired`, `n.pairIn` (the link's inbound edge at that node), one offset
  for both lights. `pairState` in `js/core/map.js`, cycle 52 s: halves green 0–16 (yellow to 19), cross street
  26–40 (yellow to 43); the median (inner) approach of the cross-street group 21–45 (opens 5 s before the cross
  street, so left-turners waiting in the median clear first, and closes 5 s after it, so the median empties
  before the halves get green); an inner approach in the halves' group 47–21 (back-to-back lights on one street:
  the downstream light opens earlier and closes later). Pair links have no centre strip (`cs` 0), so the left
  turns from both directions start on their own inner lanes. Room in the median: moving cars count when the far
  light is not green within 3 s, no `ROOM_PATIENCE` push into a link, no entry while an opposing car on the link
  waits to turn left at this node (and that car does not yield to the cars it holds back), no yield to a car held
  at a red at a paired node, no U-turn through a link (`chooseNext`).
- **Render:** inner approaches have their own head state (`S.I` in `buildSignals` / `updateSignals`).
- **City-only demo fixes found on the new routes:** locate kept the hint edge out of reach on a single long
  segment (`nearEdges`, Dietzenbacher Straße offroad); the ghost sees a zebra just past a junction while in the
  junction and does not give up the zebra stop after a small overshoot; the ghost's narrow-section look ahead
  adds its own closing distance; a committed ghost standing at a non-signal junction checks right of way again.
- **Fidelity:** junction p95 3.30 → 1.04 m, street p95 1.08 → 0.76 m, coverage 99.68 → 99.80 %, recall 98.92 →
  99.13 %, lanes 98.18 → 98.31 %, speed 99.57 → 99.61 %, signals precision 97.24 → 97.69 %, medians.free 86.3 →
  87.04 % (baseline stored).
- **Drives:** city-only seeds 1–10 and full-exam seeds 1–5 without a serious fault (two processes at a time).
  `test/unit/signalpairs.test.js`: one program per pair, no U-turn, a 10-minute flood of Waldstraße and
  Sprendlinger Landstraße (throughput every cycle at all 8 nodes, longest stand inside a median 30 s; up to 2
  cars stuck on their way out of a median into a street that spills back from the next light are tolerated).
- **Box towns:** unchanged (`test:towns`, `test:trace`, Offenbach/Hanau seeds 1–20 dump, box drives).
- **Known visual change, open:** the cross-street approaches at the kept-apart pairs lost their left-turn pocket
  and arrows (the left turn is now made at the far light, and the pocket is built only for a left turn at the
  node itself), so they show two lanes and a hatched centre strip where the shot before had left / straight /
  straight-right arrows. Shots: `~/.cache/glowlane/city-pairs-shots/` (`before-k`, `after-k`, `-high` raised
  14 m). Next: a pocket and arrows for "left at the far light of the pair" on the outer approach.
- The live v1.6.0 dead-end stall (q1903, `mapEdgeCheck`) is fixed on main by `claude/city-deadend-fix`; merge
  main again when it lands.

## Status: lane structure from OSM (WIP on `claude/offenbach-city-lanes`, not on `claude/offenbach-city`)

Owner decisions: the town menu shows only the whole city; box towns, Hanau and generated towns no longer need
byte-identical checks (`npm test` must stay green). Coordinator tasks: (1) left lane at the far light of a signal
pair, (2) full lane structure from the lane audit (`~/.cache/glowlane/lane-audit/`), (3) draw lanes and turn arrows
from the sim's numbers, plus the aerial findings (`~/.cache/glowlane/aerial-audit/`).

Done in the WIP commit:
- **Builder** (`tools/build_towns.js` `laneSpec`, `tools/build_city.js`): every lane per direction from `lanes`,
  `lanes:forward/backward` and `turn:lanes*` (turn-only and mixed lanes included, bus lanes from `bus:lanes` /
  `psv:lanes` left out, up to 5), `lanes=3` without direction data is 2+1. New graph keys: `turns`
  (`[edge, 'L|S|SR', backward]`, OSM order left to right) and `bikes` (edges with an OSM cycle lane). `lefts` now
  come from the edge's own turn lanes. Chains split where the turn lanes change; `joinPasses` joins a piece
  shorter than 25 m into its neighbour (`laneJoin`), keeping the downstream turn lanes. `--out=` writes the graph
  elsewhere (use it while drives run: drives read `graph.json` per seed).
- **Sim** (`js/core/map.js`): `e.turns` (sim order, lane 0 rightmost; not on motorway/ramp); a conn starts in the
  lane whose arrows allow its turn (`laneFor`, via a `lead` lane change), with a fallback when no lane fits; no
  centre strip in the city except duals; bike lanes only from `bikes`; protected left arrow phase for lane-based
  left lanes (`leftArrow`); pair links one lane each way, no pavement; a far-left conn (`far: 'left'`, id `+left`)
  at paired lights from the left lane into the median, which yields to the plain straight conn into the same link.
- **AI / learner / examiner**: `chooseNext` keeps far-left cars turning left at the far light; `connFor(n, in,
  out, nextOut)` picks the far-left conn for the demo when the next step turns left; `jx.letters` /
  `jx.spec`: "Falsch eingeordnet" when the lane's arrows do not allow the direction (only if another lane does);
  the demo indicates and looks before a lane change to a through lane; a standing demo car checks the light
  again near the stop line.
- **Render** (`js/render/world.js`): an arrow for every lane with OSM turn lanes (not on through-only roads).
  The game draws roads from `world.js` with the sim's numbers (`stream-mesh.js` `marks()`/`graphRoads()` only
  draw roads on the dev stream page, `skipRoads` in the game), so they were not changed.
- **Fidelity:** new `lanes.structure` (visible lanes per direction incl. turn lanes vs OSM): 88.32 → 97.05 %.
  lanes.agreement 98.31 → 98.07 %, junction p95 1.04 → 1.04 m, street p95 0.76 → 0.79 m, coverage 99.80 %,
  medians.free 87.04 → 88.45 %. City baseline NOT rewritten yet (fidelity test fails on the new key until then).
- Aerial before/after side-by-sides (places 02, 04, 09, 16, 24): `~/.cache/glowlane/city-lanes-aerial/`.

Open (why this is not on `claude/offenbach-city`), after the second WIP commit:
- **Demo drives, best round:** 14 of 15 without a serious fault (city 1–10 and full exam 1–5); city seed 7
  crashes at q3014 (Q1461 Friedrichsring): the demo changes from the right-turn lane to the through lane
  (`lead`, 60–25 m before the line) into a car that stands in that lane. Fixed since the first WIP commit: the
  red light at q2094 (a straight conn from a lane whose arrows only allow left now uses the left signal,
  `c.sigTurn`), the stalls at Q1404/Q1490 (AI cars wait 1.8 m further back at city lights), the A 3 entry
  (`laneJoin` never joins Autobahn pieces), merging into the same median lane (far-left yields).
- **Tried and reverted** (each fixed one place and broke the full exam elsewhere): lane changes 100–70 m
  before the line; per-lane stop setbacks computed from the other paths at every junction; passing standing
  cars with a smaller margin inside a junction.
- Single carriageways mapped as two close one-ways (`placement`, Rhönstraße 1686/84) are still two halves.
- Parking lanes from `parking:*`, park paths tagged `living_street`, short hatching before pockets: not done.
- The audit's "missing roads / wrong one-way / unpaired duals" items were already fixed by H4 on this branch
  (checked: Eberhard-von-Rochow-Straße, L 3001 link, Untere Grenzstraße, Dag-Hammarskjöld-Platz, the listed
  Odenwaldring/Waldstraße/Rhönstraße/Taunusring/Erich-Ollenhauer-Straße halves); the audit ran on v1.6.0 (pre-H4).

## Status 9 December 2026: left out of the yard, B 3 towards Frankfurt, varied routes (`claude/offenbach-city-west`)

- **Roads to the left (OSM):** from the yard, left, the first signal is Waldstraße × Rowentastraße × Schreberstraße.
  Left is Waldstraße south (L 3001) to the signal pair at Eberhard-von-Rochow-Straße; from there L 3405 Waldstraße
  through the Stadtwald to Heusenstamm (70 / 100 km/h) and L 3001 Eberhard-von-Rochow-Straße → Dietzenbacher Straße
  (60 / 70) south across the A 3, with L 3117 west to Neu-Isenburg. All of them were already in the graph (`loop`
  corridor). The road signed "Frankfurt-Sachsenhausen" (OSM `destination` on way 4968137) is the B 3 Babenhäuser
  Landstraße west of the Geisfeldkreisel; the graph cut it at the city border and its westbound half was `private`
  (access=no + motor_vehicle=yes).
- **Builder (additive step `CITY.west`):** own Overpass query (`corridor-west.json`), 40 m corridor lines for the B 3
  and its links up to the Kesselbruchschneise junction (a full turning point: exit ramps, the bridge, entry ramps) and
  the public pieces of Kesselbruchschneise. access=no is overridden by motor_vehicle/motorcar=yes (only the four B 3
  ways change; `vehicle=no` Fahrradstraßen stay private, which is an open point). Graph +13 nodes, +16 edges.
- **Tiles:** only t_-5_4 (rewritten) and t_-6_3, t_-6_4 (new, ground) were committed. A full rebuild of the building
  tiles also changes the on-road flags of 66 other tiles because of the H4 graph; those are left as they were (open).
  One LoD2 structure lies in the corridor, so the Frankfurt bulk ZIP is not used.
- **Fidelity:** reference corridor box to 8.71 E; city numbers unchanged; new `west.coverage` 97.48 %, `west.speed`
  100 %, `west.lanes` 100 %.
- **Planner (`M.role.plan`, city only):** first signal found from the yard, arms classed left / right / ahead; the
  turn per seed from a golden-ratio sequence (left 50 %, right 35 %, ahead 15 %); a district (17 Stadtteile, OSM
  admin_level 10 centres, within 3.6 km, on that side) around which the tasks are picked; half the left routes drive a
  country road first (the shortest with a way back, city-only up to 42 min); half the full exams drive the B 3 to the
  Kesselbruchschneise before AS 52 (full exams with extras up to 65 min). Extras are dropped before a retry, a retry
  keeps the turn. Routes could not turn left before: the two signals 40 m apart on Waldstraße (6.5 m core) blocked
  every turn after the short piece; in the city a turn at a signal after a piece of at least 5 m is allowed.
- **Sim fixes found by the new routes:** `locate` search radius (a car on the right lane of Dietzenbacher Straße was
  put on Eifelweg, "left the road"); demo car at a busy zebra waits until it reaches the stripes; at the 304 city nodes
  where a two-way street splits into halves the two flows no longer conflict (Q200, L 3117: both waited for ever).
- **Tools:** `node tools/city_routes.js city|exam 1-40` (first turns, districts, task orders, shared length,
  near-identical pairs); `node tools/city_drives.js city|exam <seeds>` (fails on an unfinished drive or a serious
  fault). CI (`city.yml`) runs city 1–10 and full exams 1–5 in five jobs and the route check.
- **Numbers (CI, seeds 1–40 city / 1–10 full):** first turn left 20, right 13, ahead 7 (full: 5 / 3 / 2); 16 of 17
  districts driven through (full: 14); 21 of 40 task orders differ (full: 9 of 10); shared length between two
  routes median 16 %, 90th percentile 51 %, max 92 % (seeds 11/24 and 39/40 over 90 %); full exams share 61 % median
  (the A 3 and the way back are common), 4 of 10 on the B 3; city-only 19–42 min, full 51–61 min. Six city routes
  fall back to the test centre (the drawn district had too few parking streets). Demo drives: city 1–10 and full
  1–5 all finish with no serious fault; `city-drives.json` rewritten (new routes).
- **Not started (owner decisions of 9 Dec 2026):** the missed-exit detour (next exit eastbound is AS 54 Hanau, about
  4.5 km past AS 53; `CW` covers only the eastbound carriageway, so the way back needs a second carriageway or the
  graph's motorway edges) and the soft edge of the playable area. Cached: `corridor-a3east.json`.

## Status 9 December 2026: missed exit and soft edge (`claude/offenbach-city-edge`, on west)

- **Base:** `claude/offenbach-city-west` only. `apTurned` and the `turned` teleport of the dead-end turn (main,
  PR #126) are ported (a few lines); `main` and `claude/offenbach-city` are **not** merged, because both merges
  make the demo drives red without any of this work:
  - west + city (`claude/offenbach-city-edge-merged-backup`, local): `signalpairs.test.js` flood fails ("Q87: no
    car through in cycle 3"); city drives 6 and 8 fail with `red3` / `einordnen2` (a 2 m left pocket on a 27 m
    Eberhard-von-Rochow-Straße piece) and `wrongway3` (a left turn from the right lane of a 10 m, 3-lane
    Waldstraße piece into Dag-Hammarskjöld-Platz); both short pieces exist only with the pairs kept apart.
    Ruled out as the flood cause: the zebra version, locate `stay`, `splitFlows`, the graph data.
  - west + main (`claude/offenbach-city-edge-main-backup`, local): city drive 3 fails with `red3` / `einordnen2`
    at the Eberhard-von-Rochow-Straße pocket; on the feature branch on top of it also city 8, and city 4 runs the
    red arrow from a full 34 m pocket on Sprendlinger Landstraße (Q220). Candidate fixes on the backup branches:
    left pockets need 30 m of lane in the city; a planned turn at a light after a short piece only when it needs
    no lane change. The red arrow from a full pocket is not explained yet (main's demo lane change, PR #126, is
    the first suspect).
  - After the integration run `node tools/build_city_fits.js write` (no fits file on this base).
- **Data (`CITY.a3east`, cache `corridor-a3east.json`):** both A 3 carriageways to 300 m past the AS 55 diverge,
  AS 54 Hanau (ref 54 in `graph.exits`) with its motorway links and the B 45 trunk and trunk links within 650 m;
  a Kraftfahrstraße without a town limit is `land` (100 on links, `none` = no limit). 23 new tiles + 4 touched.
- **Carriageways:** `realAutobahn` builds `MAP.ab.list`: `main` (52 → 53), `detour` (same eastbound chain, exit
  54), `back` (westbound from the AS 54 entry the exit ramp reaches, exit 53), `back2` (exit 52).
  `useAutobahn(M, name)` swaps `CW` and the four role ids; `startSimDrive` resets to `main`. One active carriageway
  at a time; switching to the westbound marks the eastbound cars `old` (they finish in their own frame) and places
  new cars out of sight (`abSwitch`).
- **Missed exit:** "Fahren Sie bitte bis zur nächsten Ausfahrt und dort ab." → `detour`; 40 m down the AS 54 exit
  ramp → `back` and a new route (B 45, Froschhausen loop, A 3 westbound, AS 53); missing AS 53 westbound goes on
  to AS 52. No teleport, no fault of its own.
- **Soft edge (`softEdge`, city exams):** `portalAhead` follows the street straight on unless the route turns
  off; town warning at 650 m ("Bitte wenden Sie, sobald es möglich ist."), Autobahn after the planned exit ("An
  der nächsten Ausfahrt bitte raus."); at 300 m a 0.6 s fade, the car is put back (town: `EX.back`, the street
  after the last matched route step, with that route; Autobahn: the active exit ramp), 0.8 s fade in, "Wir fahren
  hier weiter." `tools/city_drives.js` fails a drive that meets the soft edge.
- **Demo driver on the real A 3:** accelerates at 2 m/s² on an acceleration lane (from the Froschhausen loop it
  reached the 224 m AS 54 lane at 40 km/h: `auxend`), and in the cruise phase never passes a slower car on a lane
  to its left above 60 km/h (`passR2` at the Offenbacher Kreuz gain lane, exam 4).
- **Drives (CI on the final commit, see the commit / PR for the table):** the soft edge never fired on a planned
  route (`city_drives.js` fails a drive that meets it). Three drives fail on the new routes and traffic that any
  graph change re-rolls; the data-only commit (new graph, west's sim code) reproduces each exactly, so they are
  demo weaknesses of the base, not of this work: city 3 `rowH2` on Isenburger Straße (6 m core between two
  give-way nodes, q2523), city 4 stalls in the 6-arm light on Kaiserstraße (Q232), exam 1 `row3` at a
  right-before-left junction on Waldenburger Weg (q1306). `city-drives.json` seed 3 records the `rowH2`.
- **Not done:** closures (sign 250) on border side streets; past AS 54 `CW` keeps the 4 lanes of AS 52 – 54 where
  the road has 3 (only seen when AS 54 is missed too, until the fade); the fidelity reference ends at 8.85 E, so
  the new pieces are not measured.

## Status 9 December 2026: lanes branch clean, all city branches merged (`claude/offenbach-city`)

`claude/offenbach-city-lanes` was made clean, then `claude/offenbach-city` (a80e3d6), `origin/main` (8f6dc94),
west (6cde73d), zones (813398f), bridges (1c3e0bf), signs (449d096, local) and edge (98fb1a3) were merged into it, in
that order, and `claude/offenbach-city` was fast-forwarded to it.

- **City seed 7 (q3014, Q1461 Friedrichsring):** q3014 is 24 m long, so its lane change to the through lane starts at
  the edge start. Cars coming over the junction looked ahead along the plain right lane and did not see cars standing
  on the lane-change path: two AI cars ran into each other and stood forever, the demo car hit them. Fix (city only):
  AI cars pick their next turn one edge early, so `pathAhead` follows the lead poly they will take (`v.after`,
  `v.ahead`); the demo car takes it from the exam plan (`apAhead`) and indicates on the junction already when the next
  piece is short. A pre-chosen turn into a road closed for a task is picked again.
- **Stalls and crashes that showed up once traffic changed, fixed (city only):** AI cars wait 1.8 m before the line
  at every junction (was: lights only), plus a per-conn setback `c.back` (0.5 m steps, at most 8 m) where the stop
  spot lies on another arm's path (53 conns); a car does not yield to a car held by its own red light or a full exit
  (`v.held`); a car stuck 4 s in the junction (learner: `P.movedAt`) no longer holds back the others; a car queued on a
  conn behind a standing car gets 60 s instead of 12 s before it is taken off (flood test); two cars from the same
  lane on different conns keep their order (`sameMouth`, Q2036 crash).
- **Builder `fitHalves`:** a one-way half whose opposite half runs closer than its lanes need keeps only the lanes
  that fit (21 pieces; Ringstraße q3177 at Q1527 had 3 lanes on top of the outbound half). No lane-change path at a
  pass node. Planner: a turn at a light right after a short multi-lane piece only without a lane change (edge backup
  97c8672). Examiner: the left lane into a median for a left at the far light is no Einordnen fault.
- **Merges:** `graph.json` was never hand-merged: rebuilt with `tools/build_city.js` after each merge that touched it
  (cached Overpass and Mapillary data, no new fetch); the fidelity reference was rebuilt from the cache with
  `node tools/fidelity.js fetch` (west corridor + zone tags); `fits.json` rebuilt; city traces rewritten. The `towns`
  CI job was already gone with main.
- **Fidelity (city baseline rewritten):** lanes.agreement 98.08 -> 97.94 %, lanes.structure 97.19 -> 96.93 %
  (fitHalves), west.lanes 100 -> 99.3 %, signs.priorityAtJunction 76.25 -> 75.95 %, zones.signAgreement 97.08 ->
  97.12 %; all other metrics unchanged. Graph: 2668 nodes, 3460 edges, 407 km, 5295 Mapillary signs.
- **Drives:** CI (`city.yml`) runs all 15 (city 1-10, full exam 1-5) with `tools/city_drives.js`: all finish without a
  serious fault. Tests changed: the zone test skips junctions with real priority signs; the left-lane test accepts OSM
  arrows that put the left turn elsewhere (Senefelderstraße `turn:lanes:backward=through|left`); the corner-site test
  looks at more seeds.
- **Open:** 48 conns still pass within 1.9 m of another arm's waiting car (`c.back` keeps AI cars clear, the learner
  is not held back); Q1527 still has the Rembrücker Straße arm q2665 on two paths. Minor faults on q3011
  (lane change without indicator at the start) remain in several drives.

## Status 9 December 2026: release-QA fixes for 1.7.0 (`claude/offenbach-city-lanes`)

- **Rear-end crash, exam seed 7 (Kesselbruchschneise q212):** not a turn problem. The leader search skipped any car
  on another level, comparing the levels of both cars as a whole; an AI car still on the bridge part of q212 did not
  see the learner standing just past the bridge end. Each sample of `pathAhead` now carries its own level (`LS.l`).
- **yieldfast:** no fault where a ramp merges into a motorway or a 100 km/h road (`fastMerge`, A 3 entry q4 -> Q2).
  Q2107 (A 3 exit q2773) has a real give-way sign, so the rule stays: cars and the demo now slow down for a give-way
  or slow conn at the end of a short piece behind the next junction (`junctionAfterNext`, demo `g.yc`).
- **jam2, exam seed 11 (q2165, Q1441 -> light Q1440, 6 m lane):** on an exit of at most 30 m that ends at a light
  that is not green in 3 s, rolling cars count as standing for AI cars and the demo (`redBeyond`); the examiner
  still judges the learner on standing cars only.
- **Demo lane changes:** the demo indicates, checks the mirror and the shoulder where its lane path crosses a lane
  line without a poly switch (lane ends, approach lanes right after a pass node): `laneDrift` in `autopilot.js`.
- **Signs:** one give-way/stop sign per junction approach (stop wins), junction priority signs on the right
  (`tools/city_signs.js`); graph rebuilt from the cache, 5295 -> 5241 signs; `signs.priorityAtJunction`
  75.95 -> 75.05 % (arithmetic: 54 junction duplicates dropped, unsnapped signs unchanged).
- **Standstills and crashes found by the wider sweep (city 5, exam 10):** the demo waits for an oncoming left turner
  whose path crosses its own at a light (Q93); the demo coming out of a side street waits for a car turning in
  from the priority road that sweeps over the mouth, and an AI car waits for a learner leaving that street
  (`tightPair`, `mouthYield`, Q923); an AI car does not drive onto a piece of at most 15 m whose waiting room the
  learner's path through the next junction crosses (`learnerCrossesShortExit`); before it commits, the demo looks
  across the whole junction and waits while a standing car off its exit blocks its path (`crossBlocked`, Q119).
  Q119/Q2654 is a dense cluster where an AI car waiting at the end of q3067 stands on the conn q3254 > q1513; city
  5 now takes 53 min because the demo waits there.
- **CI:** `city.yml` now drives exams 1-11 and city 1-14. Remaining minor faults in the demo: `lat1` on q3108
  (Q94) and q3272.

## Status 9 December 2026: junction waiting (`claude/offenbach-city-wait`)

- **Learner at the stop line:** 153 pairs of (stop position, other arm's path) where the turning path passes within
  0.4 m of a car standing with its front at the line (Q1527 Rembrücker Straße q2665 included; many sit on 6 m
  median links where a stop line cannot move back). Moving the lines was weighed and not done: 19 legs need more
  setback than the piece has, and the rest would change the drawn markings. Rule instead (city only,
  `learnerAtLineOnPath` in `traffic.js`): an AI car does not start a turn whose path sweeps within 1.3 m of the
  learner's box (stretched to the line while the learner rolls up, at most 8 m away); it waits before its own line as
  `held`, so the learner and the demo do not yield to it. Tests in `cityjunctions.test.js` list the pairs and fail
  if an AI car would go; a scenario at Q93 checks the car waits before its line and goes once the learner has left.
- **Q119/Q2654 (city 5):** q3067 is a piece of the Aschaffenburger Straße loop (q3066 > q3067 > q3068) that runs
  straight through Q119, 1 m beside the conn q3254 > q1513. Cars queued there stood on the demo's path. A city-wide
  check (`insideJunctions` in `map.js`) marks a piece `noAI`/`inJx` when at least half of a lane runs within 1.5 m of
  another junction's paths on the same level, and a piece whose only way on through a pass node is such a piece;
  today it marks q3066 and q3067 only. City 5 (left/Carl-Ulrich-Siedlung land): 53.4 -> 42.5 min (40.6 before the
  release-QA fixes; the 23 min of early runs were a different route, right/Musikerviertel).

## Status 9 December 2026: street props off the carriageway (`claude/offenbach-city-props`)

- **Checker:** `js/render/carriageways.js` builds the carriageway shapes the renderer draws (edge ribbons `core ± hw`
  with centre islands cut out, bus bays, portal stubs, junction kerb polygons from `cornerFits`, roundabout rings,
  dead-end heads) and measures the clearance of any point (`roadIndex(M).gap`). It covers 99.9 % of all lane and conn
  sample points. `test/unit/streetprops.test.js` asserts that no sign, signal or lamp pole of the city (and of two
  generated towns) stands on a carriageway or within 0.5 m of it.
- **Placement:** sign, signal and main-road lamp placement moved out of `buildWorld` into the pure
  `js/render/streetprops.js` (`streetProps(M, { has, lampProps })`), same output as before the move. Every pole must
  be `CLEAR` (0.6 m) from all carriageways: edge signs try the old slots, then slide along the edge, then (one-way
  roads) the other side; guessed signs with no safe spot are dropped; stop and give-way signs are never dropped (they
  go to the nearest clear spot). One-way arrows stand on the kerb of their own edge (was: offset from the node
  along the crossing arm). Signal heads are measured from the edge kerb (`hw`), not from a lane centre, and slide
  back from 0.6 m past the stop line until clear; a left head with no island is dropped (the left-arrow heads then
  hang on the right pole). Main-road lamps stand 0.9-1.2 m behind the kerb.
- **Counts (city, seed 1, before -> after, on / within 0.5 m):** lamps 14/552 -> 0/0, signals 409/40 -> 0/0,
  one-way signs 433/179 -> 0/0, zone/limit 145/15 -> 0/0, priority 59/18 -> 0/0, street names 115/49 -> 0/0, other
  guessed 75/17 -> 0/0, real Mapillary signs 54/23 -> 0/0.
- **Stream furniture:** street lamps, bins and post boxes 0.9 m behind the kerb with a building check, street trees
  1.5 m behind the kerb, OSM trees 2 m clear of the road, wheelie bins not inside another footprint, no yard lamp
  within 15 m of the start pose. The yellow "blank card" on Odenwaldring is the Deutsche Post post box model.

## Next steps (in order) and what "done" means

| Step | Done when (fidelity gates) |
|---|---|
| A. Left-turn lanes from OSM `turn:lanes` (owner: yes) | `turnLanes.recall` ≥ 90 %, precision ≥ 90 %; generated towns identical; demo drives pass. Design: `build_towns.js` finds OSM ways whose `turn:lanes` / `turn:lanes:forward` (arriving at the last node) or `:backward` (first node) contain `left`, matches each to an edge end at a junction (≤ 30 m, same direction), writes `lefts: [[edgeIndex, 0 = arriving at b / 1 = at a]]`; `realLayout` sets `n.leftIn` on signal junctions and `n.arrows = true`; in `buildGraph` the approach lane is built when `turn === 'left' && n.arrows && ai.e.cs && !bike && (!n.leftIn \|\| n.leftIn.includes(ai.e.id))`. Only `main` edges have a centre strip (`cs`), so non-main approaches need a decision |
| B. Merge PR #102 (steps above) | Building metrics measured; baseline stored |
| C. Phase 2: carriageway object `CW` replacing `AB` (**done 8 Dec 2026**, see the status above) | `abCheck` bit-identical for generated towns (fingerprints, traces) |
| D. Phase 3: city data pipeline (whole relation 62695, LoD2 bulk, binary tiles) | `streets.coverageCity` ≥ 98 %, junction recall ≥ 98 %, download budget met |
| E. Phase 4: streaming renderer | Bench budgets in the plan (≤ 600 calls, ≤ 3.5 M tris, worst tile frame < 25 ms) |
| F. Phase 5: simulation in the big city (grid, traffic bubble) (**grid, `locate`, hot scans and bubble done; city run on the sim side done 9 Dec 2026**: `?town=offenbach&city=1`, see the status above) | Demo drives and traces in the city; frame CPU ≤ 5 ms |
| G. Phase 6: real A 3 and Landstraße loop | `a3.coverage` ≥ 99 %, ramps ≥ 98 %, bridges 100 %, A 3 offset p95 ≤ 1 m; both route types |
| H. **After the release batch (owner):** dual carriageways and 2+ lanes per direction | `lanes.agreement` ≥ 95 %, junction offset p95 ≤ 3 m, centreline p95 ≤ 1.5 m. Plan: two one-way edges with a median per dual carriageway (`e.dbl` exists in generated towns); a lane index per direction on town edges; lane changes with indicator, mirror and shoulder check (reuse the Autobahn lane-change logic in `examiner.js` / `autopilot.js`); lane choice before junctions from `turn:lanes`; examiner rules (`einordnen`, wrong lane, Rechtsfahrgebot in town); AI traffic on several lanes (leader per lane, gap acceptance); markings and arrows in `world.js` |
| I. Phase 7: phones and hardening | — |

## Known risks and traps

- **Machine load:** this machine often runs at load average 30–190; wall times are unreliable (the drive trace
  once took 3834 s instead of 60 s). Measure CPU time (`process.cpuUsage`) and compare runs taken in turn.
- **ODbL:** `test/fidelity/offenbach-ref.json.gz` is derived from OSM (share-alike). It lives in `test/` and is not
  shipped in `dist`. LoD2 is dl-de/zero-2.0.
- **Browser-only hooks:** anything that touches `TR.parked` or a render-side hook (the kerb check of `scenery.js`
  through `setKerbCheck`, `OBST`) needs the browser test bot, not only `test:trace`: Node has neither, so the Node
  fingerprints and traces cannot see a change there (1f5d28c fixed such a change of 789ad51).
- **`node_modules` symlink:** `.gitignore` has `node_modules/` (with a slash), which does not match a symlink. A
  scratch worktree with a symlinked `node_modules` committed it once (removed again). Never `git add -A` in a
  worktree with a symlinked `node_modules`.
- **OSM changes** over time change `towns.js`, routes and fidelity numbers; rebuild and store a new baseline in a
  commit of its own.
- Real-town route variety: Hanau shares 29 % of town turns between two routes (test threshold 35 %); adding exam
  items that exist only once (one living street, one one-way street) pushes it up.
- The reference has only 19 stop / give-way signs in the whole city; the sign metric needs another source.

## Rules

- No comments in code (ESLint and `test/unit/conventions.test.js` fail). Explanations go in commit messages and docs.
- No AI attribution in commits, PRs or issues.
- Generated towns must stay byte-identical (`npm run test:towns`); rewrite fingerprints only on purpose, in the same
  commit, saying why.
- The fidelity baseline only moves towards the targets; each street-network step is its own commit with the report
  before and after. A small loss caused by measuring more streets must be named in the commit message.
- Tests: `node:test`, names are sentences; `js/data/*` only through `tools/`; Prettier; `npm run lint`,
  `npm run typecheck`, `npm test` before every commit.
