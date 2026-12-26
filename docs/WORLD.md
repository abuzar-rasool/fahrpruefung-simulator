# Connected worlds

A city folder and its house tiles stay unchanged. Cells are optional. One area uses one projection and one street layout.
Street and junction ids are the original graph indices, including at the boundary between two cities.

## Build format 6

```sh
node tools/split_world.js <PACK>/graph.json WORLD [layout-seed] [tests-per-centre]
node tools/check_world.js <PACK>/graph.json WORLD
```

Use a new output directory. The defaults are seed 1 and ten different tests per centre.
The splitter prints time, heap and resident memory at each stage.
The checker rebuilds the reference map and visits cells in reverse order.

- `world.json` holds the revision, occupied cells, starts, test counts and map metadata.
  `CELL_FIELDS` lists the graph fields stored elsewhere. New fields pass through by default.
- `cell_i_j.txt` has one JSON record per line. Local objects come first, then streets, junctions and an end record.
  All parts carry the same format and revision. The revision is made from the written cells, tests and manifest,
  so any change of data or build code gives a new one. Change `WORLD_VERSION` when the format changes.
- `map.json` holds the streets, names, districts and city borders in whole metres. The start screen loads it to choose a street.
- Finished maps live in a [GitHub release](CITIES.md#large-maps-live-in-a-github-release), not in git.
- `test_ID_N.json` holds one route, its tasks, traps, start, motorway chains and required cells.
  Only starts marked `exam` get tests. A single-centre graph uses its own id. Without districts, the splitter skips planning.

The splitter builds the whole graph once. Cutting the graph first would change turns, trims and signal timing.
It saves priority, coordinated lights, components, corner fits, lane shifts, signs and parking.
Random choices use a seed and feature id. The loader rebuilds curves and lanes from the original coordinates.

Each cell spans 512 metres. Use floor division on both axes, including negative coordinates.
Every cell touched by a street carries both junctions and their incident streets. Turns belong to junctions.
An outer endpoint keeps its type. It has no turns until the rest of the junction arrives.
Signs, poles, street facts and building fronts belong to their position. Cover uses the source grid origin.
The building worker reads the local road index and fronts from the same cell.

Trams (`js/core/tram-cells.js`): the splitter finds the lines, stops, speeds and crossings once on the whole map.
Every cell that a line passes carries the whole line. A line keeps its number, so trams run on when a new view arrives.
A crossing names its street or turn. The game looks it up in the present view. `trams` in the manifest says that the map has tracks.

## Start a drive

Serve WORLD under `worlds/ID/` on the game origin. Set `WORLD_BASE` once in `js/core/world-format.js`.
Use `drive.html?world=ID&place=CENTRE&go=free`. Optional `wx` and `wz` select a position in metres.
The browser revalidates the manifest. Each cell and test URL includes the revision for caching.

Free roam fetches no test. Use `go=exam&seed=1` for the first test.
Seeds select files in order, wrapping at the test count. Replaying a seed always selects the same file.
The game keeps the seed of the last mock test for each centre (`lastTests` in the learning progress), so a new test never opens the
same file twice in a row, also after a new visit. A shared link and *Same route again* keep their seed.
A shared link carries the world, place and drive seed. The layout seed stays fixed.
The planner uses the supplied `testArea` where present.
Parking bays come from `bays.json` of the pack. Without this file, the splitter picks quiet, straight streets.
The cells hold the bays of all tests and six for practice near each start. A test names the street of its own bay.
No bay stands on a street that a test uses for an emergency stop, turning or reversing.
Shared closures cannot block the planned paths. Each test selects its own examiner traps.
A test pins its streets, junctions, tasks and motorway chains, including missed exits, before the first step.

Give each joined map a record in `WORLDS` (`js/data/cities.js`): name and number plates. Its id is also the id of an area in
`js/data/places.js`, and its start ids are the ids of the places there.

**The start screen opens it when its area says `connected: true`.** Today this is `rhein-main` (Frankfurt and Offenbach). Its files are
the cells in `public/worlds/rhein-main/` and the house tiles in `public/towns/rhein-main/v1/`.

`?world=ID` opens one map that is not published. `?worlds` opens all of them, and the city list also shows cities that have only a joined map,
such as Munich. To try this, run `npm run build`, then `node tools/world_server.js [--port N] [--dist DIR] WORLD PACK [WORLD PACK …]`, and
open the address it prints. The mock test lists only cities with a test centre.

**Practice opens the small maps** (`practicePlaces` in `js/ui/area-map.js`), because a joined map offers only what is loaded near the start.
A city with several small maps asks which one. An exercise chosen in the pause of a drive uses the open map.

An old link such as `?town=offenbach&city=1&seed=7` still opens the small map of that place, until the player chooses a place.
A drive in another city of the same map needs no new page (`startAt` in `js/sim/world-drive.js`).

In a drive, the name and the plates are those of the city at the start.

## Move the window

Call `streamDrive(manifest, readCell, changed, from)`, then `jump(position, test, driveSeed)`. Omit the test for free roam.
Call `work(more)` with a time budget (`workTime`): a tenth of the last picture while you drive, 40 ms while nobody can drive.
The game draws no picture until a prepared start is ready, so a slow graphics card cannot delay it. Check `ready(player)` before each simulation step.
A jump keeps the previous map live until the new one is ready.

Every 96 metres the simulator publishes the prepared view and requests the next one.
Load within 1,216 metres of the car and another point 480 metres ahead. Keep cells to 1,728 metres.
This covers visible roads and traffic beyond the removal distance. Live references also pin their cells.
Reuse shared streets, junctions and turns across views. Replace sorted lists together to invalidate caches.
A late request holds the simulation clock at the checkpoint. Show a notice and retry without advancing time.
Network order cannot change a drive. Road squares, signs, mirrors and scenery use the published view.

## Measure

```sh
node --expose-gc tools/world_drive.js legacy PACK
node --expose-gc tools/world_drive.js start WORLD
node --expose-gc tools/world_drive.js exam WORLD CENTRE 1
node --expose-gc tools/world_drive.js legacy-drive PACK
node --expose-gc tools/world_drive.js drive WORLD <PACK>/graph.json
node tools/world_page.js --pack=PACK --cells=WORLD '?world=ID&place=CENTRE'
```

Startup includes local reads and simulation setup. It excludes drawing and network time.
The exam command drives the selected test to its end. Both motorway runs follow the same chain at 130 km/h.
They count cars within 500 metres every 100 metres and sample memory every kilometre after garbage collection.
Slices measure map work. Frames include publication and pinning. Stalls count waits for missing data.
The last command needs `npm run build` first. It opens the real page and reports the start time, the demo drive and memory.
Add `'?town=offenbach&city=1&route=exam'` to compare with a normal city folder.
With `--to=CENTRE` the autopilot drives from `place` to another centre at three times the speed.
