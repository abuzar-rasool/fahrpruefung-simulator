# Architecture

Fahrprüfung Simulator is a static web page: plain ES modules with three.js from npm, built by Vite (`npm run build`)
and served by the Vite dev server while developing (`npm start`); no framework. The code has no comments (see [CONVENTIONS.md](CONVENTIONS.md#no-comments-in-code)):
this document, the tests and the commit history explain it. `index.html` loads `js/app/entry.js`; every other file is reached through imports.

## Layers

Each folder is a layer. A file may import from its own layer and from the layers **above it in this list**, never
from a layer below. ESLint checks every import; the layer rule is kept by review (see the table at the end).

| Layer | Folder | Job | Must not touch |
|---|---|---|---|
| core | `js/core/` | Shared state (`SIM`, `DT`), math helpers, the event bus, the town generator and the traffic rules (right of way, signals) | DOM, three.js |
| sim | `js/sim/` | The simulation: the player's car (`P`), AI traffic (`TR`), the examiner (`EX`), the demonstration driver (`AP`), right-of-way situations (`situations.js`), the queue beyond a junction (`jam.js`), the basic tasks at a junction (`basictasks.js`), one drive step (`drive.js`) | DOM, three.js, input devices |
| input | `js/input/` | Keyboard and gamepad (`controls.js`), head tracking (`headtrack.js`), where the driver looks (`look.js`) | rendering, screens |
| render | `js/render/` | three.js: the town (`world.js`), the scenery (`scenery.js`), light and weather (`env.js`), the cockpit, the camera (`view.js`) | screens |
| audio | `js/audio/` | Engine and effects, the examiner's voice | screens |
| ui | `js/ui/` | Screens: loading gate, menu, pause, settings and help (`screens.js`), first-visit setup and camera gate (`onboard.js`), heads-up display, report, route settings | the app layer |
| app | `js/app/` | Start-up (`boot`), the game loop (`frame`, `step`), starting a drive, keyboard shortcuts | — |
| data | `js/data/` | Generated data: 3D models, textures, the voice table, the real towns (made by the scripts in `tools/`); every layer may import it | everything (no imports) |
| dev | `js/dev/` | Developer tools: the live drive log (`?live`) and test access (`?debug`, automated tests) | — (never imported by the game) |

The **simulation runs without a browser.** `core`, `sim` and `input` import nothing from `render`, `ui` or `app`, so the
tests import them in Node directly, and a whole exam can run headless (`test/integration/demo-drive.test.js`).

## Start-up

```
app/entry.js                                   small first chunk, runs at once
  ├─ download stage    streams the chunks main.js needs (byte counts written in by vite.config.js), then import('./main.js')
  └─ app/main.js  boot()                       phone gate, settings, analytics, input, the town and route
       └─ app/preload.js  preload(onProgress)
            ├─ models    render/world.js  loadModels(done, onItem)   GLB models and sign images, by data size
            ├─ world     render/view.js   init3D(), then the env textures (render/env.js envTexturesReady)
            ├─ shaders   render/view.js   warmUp()   compile every material for the screen and a mirror, then one render()
            └─ audio     audio/sound.js   voicePrefetch()   the opening examiner lines in the chosen language (started at once)
       then camApply, key layout, town number box, loadDone(), requestAnimationFrame(frame)
```

Each update goes through `loadProgress` (`app/progress.js`) as `{ stage, label: { de, en }, done, total, fraction }`:
`fraction` runs from 0 to 1 over all stages and never goes back; the shares are `LOAD_WEIGHTS`. It is sent on the bus
(`loadProgress`) and as the DOM event `glowlane:load`, because the loading screen in `index.html` (`public/boot.js`)
starts before any game code. At the end `loadDone` sets `<html data-boot="ready">`, emits `loaded` with the measured
times (`{ ms, sincePageStart, stages, failed }`, also as `performance.measure` entries named `preload:<stage>`) and
dispatches `glowlane:ready`. The phone gate does the same with `{ phoneGate: true }`. Every wait has a time limit and a
failing stage is only logged, so the game still starts; the frame loop is not started when building the world failed.
The build puts each `js/data/` file and three.js in its own chunk, so each stays in the browser cache (also in private
windows) and between releases. Under `npm start` the download stage has no byte count (`total` 0).

## One frame

```
app/main.js  frame(now)                        requestAnimationFrame
  ├─ input/headtrack.js  htTick()              one camera detection (when head tracking is on)
  ├─ step(DT) × n      fixed 1/60 s steps      app/main.js
  │    ├─ sim/drive.js  driveStep(dt, controls, looks)
  │    │    ├─ sim/player.js    playerStep     or  sim/autopilot.js apStep (demonstration)
  │    │    ├─ input/look.js    lookStep       → looks for the examiner
  │    │    ├─ sim/traffic.js   trafficStep
  │    │    └─ sim/examiner.js  exStep         → faults, instructions
  │    ├─ crash screen (app)
  │    └─ busEmit('step')                      → dev/livelog.js (only with ?live)
  ├─ ui/hud.js  hudUpdate()
  ├─ audio/sound.js  audioUpdate()
  └─ render/view.js  render()
```

## The car and the input device

`sim/player.js` holds one car (wheelbase, steering ratio, grip, understeer) and three ways to turn its steering wheel.
The car is the same for all; only the path from the input to the steering-wheel angle `P.wheel` differs. The angles
for stick and keys allow for understeer and for the load on the front wheels (gas or brake):

| Input | Path to `P.wheel` |
|---|---|
| Steering wheel (`pad.wheel`) | The angle of the real wheel, 1:1 |
| Stick, touch, mouse | A target angle: full deflection is 5.5 m/s² of lateral acceleration up to 50 km/h, then less: 4.0 m/s² at 90 km/h, 2.8 m/s² at 130 km/h |
| Keys | A held key turns the wheel at a rate that falls with speed, up to the angle for 4.0 m/s² (under the 4.2 m/s² of the examiner's `lat` fault), also while braking. On release the driver unwinds the wheel; at a standstill it stays |

A real driver corrects the heading all the time with small wheel movements; keys cannot. So for key drivers only,
`drive.js` passes the heading of the lane (`laneHeadingForKeySteering`), and a released wheel rests where the car runs
parallel to the lane, with at most 0.6 m/s². It works on the heading alone and never on the position in the lane, and
it is off when the car points more than 0.1 rad away, below 14 km/h, in a junction, a bay or a basic task, on the
Autobahn slip road, beside the road, and for every other input device (`ctl.keySteer`, set in `input/controls.js` from
the device that steered last).

The brake key rises fast to a firm normal brake, then slowly to full, and eases off below 8 km/h so the stop has no
jolt. Shift, and the plain key after the examiner's "Jetzt!" in the emergency stop (`emergencyStopCommanded()` in
`examiner.js`, passed as `opt.emergencyStop`), press the pedal to the floor.

## How the layers talk upwards

Lower layers never import higher ones. When they need to reach up, they use one of three small mechanisms:

- **Callbacks on the state object.** The examiner calls `EX.onSay`, `EX.onFault` and `EX.onFinish`; the app sets
  them in `startDrive` to the heads-up display and the report.
- **Registered hooks.** Traffic needs to know where parked cars may stand, which only the 3D scenery knows; the
  scenery registers `setKerbCheck(kerbBlocked)` when it loads. Headless, there is no check.
- **Driveways from the scenery.** The town's driveways are the garages the scenery places between houses: for each
  one it calls `addDrive` (`core/kerbs.js`), which lowers the kerb there and lists it in `MAP.drives`, unless the
  kerb must stay high (bays, bus stops, zebras, crossings, the start, the corners of the reversing tasks).
  `render/world.js` draws the pavement kerbs after the scenery for this reason. Headless there are no driveways;
  tests add them with `addDrive`.
- **The event bus** (`core/events.js`): `busEmit` / `busOn` with the events `beforeDrive`, `driveStart`, `step`,
  `fault`, `examEnd`, `menu`, and while loading `loadProgress` and `loaded` (see [Start-up](#start-up)). Optional parts follow the drive this way (the live log); a failing listener never
  breaks the game.
- **App actions for screens** (`ui/actions.js`): the menu calls `APP.startDrive(mode)`; `app/main.js` fills `APP`
  in at start-up.

## Adding things

- **A new examiner rule:** add the check to the right function in `js/sim/examiner.js` (`roadChecks`,
  `speedCheck`, `specialChecks`, `onExit` …) and call `exFault(code, severity, category, german, english,
  cooldownSeconds)`. Add a unit test in `test/unit/examiner.test.js`, and run `npm run test:bot` so a careful
  driver still gets no fault in 10 towns.
- **A new basic task (Grundfahraufgabe):** the exam picks its tasks in `pickBasicTasks` (`js/core/map.js`) and
  `genRoute` puts them on the route as steps with `task`; the examiner starts them in `routeOnExit` and runs them in
  `taskStep`. Tasks at a junction live in `js/sim/basictasks.js`; teach the demonstration driver
  (`js/sim/autopilot.js`) and the test bot (`tools/testbot.js`) to do them, so the full-route tests keep passing.
- **A new spoken sentence:** use `exSay(german, english)` (a sentence built in code also goes into `tools/phrases.js`); then
  render the voice with `tools/make_voices.py`. `test/unit/voice.test.js` fails until it is recorded.
- **A new real town:** add it to `TOWNS` in `tools/build_towns.js` (test-centre position and a box around it in metres)
  and run `node tools/build_towns.js <id>`. For the menu and the loading screen, also add the town's picture
  `public/brand/town-<id>.jpg` (560 × 175 px, shown at 280 × 88), its line under the name in `TOWN_LINES` in
  `js/ui/seedui.js` (German and English), and its name in `REAL` in `public/boot.js` (the loading screen runs before any
  module, so it keeps its own list). `test/unit/townpick.test.js` fails until all three are there. The tool fetches the
  streets from OpenStreetMap, simplifies the graph until every lane can be driven in both directions of travel, and
  writes `js/data/towns.js`. In `js/core/map.js`, `realLayout` turns it into nodes and edges (`easeBends` rounds corners
  that are tighter than a car can follow), puts the start next to the test centre, links the northernmost exit to the
  same Landstraße and Autobahn as the generated towns, and then reuses the priority rules and `genRoute`.
  `test/unit/realtown.test.js` checks every new town. The test-centre site of a town is set in its `site` entry: the
  yard lane (`drive`, in metres from the test centre, ending at the gate), the street that reaches the gate (`street`,
  OSM way ids, kept even when it is a dead end), the bay and the yard model (`model`: apron, bays, signs, fences, flags
  …). After simplifying, the tool adds these as edges with flags: 8 dead end (no route goes in, no traffic), 16 exit
  (the drive may leave through it), 32 yard lane (no kerbs, the start). `realLayout` starts the drive in the yard lane's
  bay; `genRoute` may follow exit edges only outwards. `keep` and `lights` in a town entry keep a box-edge street that
  is shorter than 60 m and put lights on a junction whose signal nodes OSM maps away from it.
- **Real buildings:** `node tools/build_buildings.js` fetches the Hessen LoD2 buildings of a real town
  (`buildings.box` for the whole town box, or `buildings.radius` around the test centre) from the INSPIRE WFS in
  small tiles, and the ground (car parks, yards, service roads, green areas, woods, water, trees, fences) from
  Overpass; both are cached in the system temp folder. It projects them with the town's `geo` from
  `js/data/towns.js`, drops buildings closer than half the carriageway + 2.5 m to a game road and writes
  `js/data/buildings_<town>.js` (walls and roofs as polygons in decimetres around each building's box). `loadModels`
  loads that chunk only in a real town; `scenery.js` merges the polygons per 256 m block and material (so blocks are
  culled and draw calls stay flat), skips generated houses inside the area, registers an obstacle box only where it
  stays clear of the road, and draws the test centre from the town's `site` instead of the generic `testCentre`.
  `realFronts` finds the walls that face a street (parallel to it, at most 22 m behind the pavement) and turns each
  into a front: door or shop front (OSM shops and cafés from the ground data), balconies on window columns, a front
  garden when the space up to the pavement is free of buildings, car parks and roads. Each front is added to the
  street's house row, so the clutter pass (`buildClutter`) treats it like a generated house; decals and garages skip
  these fronts (`b.real`). Bus stops from OSM get shelters on the pavement. The rules for where this scenery may
  stand are in `js/render/placement.js`, so the tests run them against the town data: the fallback park skips a
  street where its lawn would cover a real house, a road, a car park or water; map fences, walls and hedges are cut
  back off roads and pavements; `yardLamps` puts lamp poles in the test centre yard clear of its lane, bays and
  buildings; and `discGrid` keeps the building lookups fast with thousands of LoD2 parts. In real towns `genRoute`
  skips turns whose path is tighter than 1.5 m (`HAIRPIN`).
- **The whole city (streaming):** `js/render/stream.js` draws a big town in tiles of 256 m around the camera:
  `streamInit(scene, opts)` (renderer, camera, mirror cameras, data folder) and `streamUpdate(camera, dt)` once per
  frame; `streamIdle()` says when every wanted tile is built. Workers (`stream-worker.js`) fetch the 512 m building
  tiles (`js/core/tiles.js`) and mesh a tile with `stream-mesh.js`: the same LoD2 building style as the box towns
  (`lod2mesh.js`, shared with `scenery.js`), roads, kerbs, pavements and markings from plain road records, and one
  merged vertex-coloured shell. Near tiles (within 350 m) are drawn in full on layer 2 (main camera only), shells on
  layer 4 beyond that and on layer 3 for the mirrors; only near buildings cast shadows. The dev page
  `dev/city.html` (`vite.city.config.js`, `node tools/citybench.js`) checks it without the game.
- **A new situation at a junction:** short right-of-way scenes go into `SITUATIONS` in `js/sim/situations.js`.
  The queue beyond a junction (`js/sim/jam.js`) is planned once per drive with its own seeded random source, placed
  out of the driver's sight (on the route at least 60 m away, in free driving one junction further on), and held by
  `jamHold` on its first car (at most `JAM_HOLD` seconds). If the exit road first comes into the driver's view
  closer than their stopping distance, `JAM.lateAt` marks the junction and the examiner gives no queue fault there.
  Every car obeys the room rule in `mustWait` (`exitFull` in `js/sim/traffic.js`): it waits before the junction
  until the road beyond has room for it. The examiner judges it in `jamCheck`.
- **A new junction or road feature:** the generator is `js/core/map.js`; the drawing is in `js/render/world.js`.
- **Closed roads and sign traps:** `js/core/closures.js` (`closuresOf(MAP)`) picks, from its own seeded source, the
  streets closed by sign 260 "Anlieger frei" or road works, the banned turns, and the junctions of the exam route
  where the examiner names the closed way (`traps`, keyed `node|inEdge`); the town and route stay unchanged, and
  every route junction must stay reachable. A closure marks connections `c.closed` (and works roads `noAI`), so
  traffic (`chooseNext`), staged situations, reroutes (`findPath`) and free driving never use them. `trafficInit`
  computes the closures and adds the works barriers (`closureProps`); `placeSigns` draws `closureSigns`. The
  examiner's side is in `js/sim/signtrap.js` (texts, the call, the options at a junction) and in `routeStep`
  (`sayTrap`), `onExit` (`closed` fault, `trapExit`, the confirmation after the junction, no "too late" indicator
  fault at the trap junction) and `trapWatch` (stopping or hard braking in the junction when `junctionWaitReason`,
  built on the traffic rule `mustWait`, finds no reason; turning round after a wrong-way entry). The frequencies are
  the `TRAPS` constants: a trap on nearly every route, "Anlieger frei" first in about half of the towns, a second trap
  of another kind in about half. `npm run test:bot:traps` lets the test bot follow the trap call (`BOT.wrong.trap`)
  and expects the test-ending fault.
- **Kerbs:** `planKerbs` (`js/core/kerbs.js`) runs when the town is built and lowers the kerb at zebras and where
  people cross at junctions (`e.lowered`, flush for bikes on bike-lane streets); `kerbAt(e, s, side)` says what the
  kerb is at a point. The car meets the kerb at its four tyres (`js/sim/kerb.js`): `kerbResist` holds a creeping car
  at a high kerb, `kerbChecks` in the examiner judges touches and drive-overs. A tyre keeps the kind of kerb it went
  over until it is back on the road, so a car that came up a driveway is not judged for the high kerb beside it. In
  junctions the corner kerbs count (`liveCorners`), except a corner that the traffic line itself cuts. A tyre on the
  carriageway of any street of the junction is on the road, also where real streets meet with a jog and a corner kerb
  runs beside the lane. `cornerCurve` builds each corner kerb from the true ends of the street kerbs, for the drawing and the car alike.
  `cornerFits` widens a corner that leaves a Klasse B car (`DESIGN_CAR`) less room than the street itself (at most
  20 cm) on its traffic lines: the corner starts up to 2 m further along a street and bulges up to 75 cm toward the
  pavement. It is worked out lazily per junction, without the town's random source, so the town plan and the routes
  stay the same. `mouthExt` says where the street kerb on that side then starts, for `edgeContact` and `kerbSide`.
  `onYard(x, z)` says whether a point is on the paved yard of a real town's test centre (the `apron` of its site). A
  tyre there has no kerb or road edge, the car there is not off the road, the keyboard kerb guard stays out, and the
  yard lane has no oncoming lane.
  `drivesAhead` lists the driveways ahead of a lane as right or left turns.
- **A new setting:** add the default to `SIM.opt` in `js/core/state.js` and the control in `js/ui/settings.js`.

## Tests

| Command | What | Where |
|---|---|---|
| `npm test` | Logic: town generator and route, right of way and signals, examiner rules, traffic, car physics, head tracking (virtual head), 3 full demo exams | `test/unit/`, `test/integration/` |
| `npm run test:e2e` | The real page in headless Chrome: modes, report, smooth demo, privacy, security | `test/e2e/` |
| `npm run test:bot` | The test bot drives 10 full exams in the page | `tools/botdrive.js`, `tools/testbot.js` |
| `npm run test:towns` | Every generated town (seeds 1–200 × 4 styles) is byte-identical to its stored fingerprint (`npm test` checks a sample) | `tools/fingerprint.js`, `test/fingerprints/towns.json` |
| `npm run test:trace` | Five demonstration exams drive exactly as stored (pose every second, every fault) | `tools/fingerprint.js`, `test/fingerprints/drives.json` |
| `npm run fidelity` | How close the Offenbach map is to OSM and the LoD2 buildings; `npm test` fails when a number gets worse | `tools/fidelity.js`, `test/fidelity/` |
| `npm run screens`, `npm run bench` | Six fixed views per town: pixel diff against local baselines; draw calls, triangles and frame time | `tools/views.js`, `test/fingerprints/perf.json` |
| `npm run test:bot:traps` | The test bot follows the examiner into a closed road and must get the test-ending fault | `tools/botdrive.js`, `tools/testbot.js` |
| `node tools/ht_e2e.js full <video>` | Head-tracking setup with a camera video as fake webcam | `tools/ht-recordings/` |

Changing a generated town or the way the demonstration drive goes is never a side effect: rewrite the stored
fingerprints on purpose (`node tools/fingerprint.js write` or `write-drives`) in the same commit and say why. Details
in [research/offenbach-city-plan.md](research/offenbach-city-plan.md#phase-0-the-safety-net-done).

`js/dev/debug.js` makes the module exports available as window names (`EX`, `step()` …) for automated tests and
with `?debug`, so tests and the browser console can reach the game.

## Layer check

Each line must print nothing. They read every `from '…'` and `import '…'`, also in imports that span several lines.

```
grep -rhoE "(from|import) '[^']+'" js/core | grep -vE "'\./|'\.\./data/"
grep -rhoE "(from|import) '[^']+'" js/sim | grep -vE "'\./|'\.\./(core|data)/"
grep -rhoE "(from|import) '[^']+'" js/input | grep -vE "'\./|'\.\./(core|sim|data)/"
grep -rnoE "(from|import) '[^']+'" js/ui js/render js/audio | grep "/app/"
```

## Loading screen, first visit and menus

`index.html` shows `#boot` before any module runs. `public/boot.js` is a small classic script (no module, so it runs
first): it picks the language (saved, or from the browser) and draws the progress bar from the `glowlane:load` and
`glowlane:ready` window events. The picture behind it is a real render of the town, `public/brand/glowlane-boot.webp`,
made by `npm run boot-still`.

`js/ui/screens.js` owns the "continue" press (unlocks audio, fades the screen out, emits `bootDone`), the menu's
Continue button (`SIM.opt.lastMode`, `SIM.opt.lastRun`), the pause, Settings and Help screens, keyboard navigation,
the language switch (`setLang`, `applyLangText`) and the menu sounds (`js/audio/uisfx.js`). The loading screen, the
first-visit setup, the menu, the pause, Settings and Help all use one layout, `.stage` in `css/stage.css`.

`js/ui/onboard.js` runs the first-visit setup after `bootDone`. It starts at the first step that is not done yet:

| Step | Pages | Done when |
|---|---|---|
| Start | `hello`: the practice-game note and, if analytics is on, the consent question (`#consent`, asked by `app/analytics.js` through `consentAsk`/`consentDone`) | `SIM.opt.discV` and a consent answer |
| Camera | `why`, `load`, `err`, `prev` (face check), `try` (four looks in the cockpit) | `SIM.opt.cam` and `SIM.opt.htSetup === 'done'` |
| Controls | `keys`: press each key once | `SIM.opt.keysDone` |

**The camera is required.** `app/main.js` sets `APP.startDrive` to `obGate(mode, startDrive)`: without a set-up
camera, every way into a drive (menu, Continue, Drive again, `?go=`) opens the camera step first and then the drive.
During a drive, `faceGuardStep()` switches `SIM.state` to `'look'` when the camera does not see the face for 1.5 s
(or is off) and shows `#faceWait`; the simulation does not step until the face is back. The look keys (M, Z, X) only
work when `INPUT.lookKeys` is true, which `main.js` sets only under `navigator.webdriver`, `?nointro` or `?debug`
(`CAM_FREE`), so the automated tests and the test bot still drive without a camera. Those also skip the loading
screen and the setup; `?onboard` opens the setup anyway. With `?go=` the loading screen continues by itself. When a
drive is asked for while the setup is open (for example `?go=` and a step that is not done yet), `obGate` keeps it
as the setup's destination, so the drive starts when the setup ends, never under it. The pure rules (camera needed,
face lost, guard on) are in `js/ui/camrules.js`, so the unit tests reach them.

The town is chosen in the menu (`#town`, `js/ui/seedui.js`, `SIM.opt.town` and `SIM.opt.townStyle`). A new town
needs a fresh page, because the 3D town is built once at start-up. So `boot()` pins the town with `pinTown` (`MAP.town`
and `MAP.styleChoice`, from the address or the saved choice), and every later `buildMap` (a menu-demo restart, the
cockpit practice, a drive) builds that same town, whatever the player picks. `townPending()` compares the pick with
the pinned town, and when they differ `newTownGate` shows `#boot` again in its quick form ("Getting your
drive ready" with the town name) and loads `?seed=…&go=<mode>`; on that page `public/boot.js` keeps the same quick
look and the drive starts by itself.

Behind the menu and the setup pages a model drive runs by itself: `app/main.js` starts the demonstration driver on
the current town (`menuDemoStart`, without the examiner's callbacks, so nothing is spoken, shown or counted) and
restarts it at the end of the route. In the menu, `js/render/attract.js` replaces the cockpit view with slow camera shots of the car and the town that follow the moving car
(`attractMode()` in `view.js`, also behind the setup pages except the cockpit practice). The first frame of a drive
returns to the driver camera. The first test drive is coached step by step by `js/ui/coach.js` (the real
pull-out routine first: handbrake, signal, mirror and shoulder check, then gas, steering and brakes).

Styles: tokens in `css/theme.css`, shared components in `css/ui.css`, the full-screen screens in `css/stage.css`, the
coach in `css/coach.css`.
