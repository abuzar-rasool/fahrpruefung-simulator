# Architecture

Fahrprüfung Simulator is a static web page: plain ES modules with three.js from npm, built by Vite (`npm run build`)
and served by the Vite dev server while developing (`npm start`); no framework. The code has no comments (see [CONVENTIONS.md](CONVENTIONS.md#no-comments-in-code)):
this document, the tests and the commit history explain it. `drive.html` is the game and loads `js/app/entry.js`; every other file is reached through imports. `index.html` is the start page: `js/site/` and
`css/landing.css`, without the game. Old game addresses with a town or a route are sent on to `drive.html` by `public/landing/start.js`.
A phone (main pointer is a finger, short side under 600 px, no `?phone` in the address) never loads the game: `start.js` keeps it on
the start page, `public/boot.js` sends it there from `drive.html`, and *Send the link to your computer* passes on the drive it asked for
(`<html data-drive>`). The start page counts nothing on a computer; on a phone `countPhoneVisit` (`js/app/usage.js`) counts the visit
without cookies or storage. Nothing is counted at `localhost` and `127.0.0.1` (`fromDevelopment`), in the game neither, so a test server
never shows up in the statistics.

## Layers

Each folder is a layer. A file may import from its own layer and from the layers **above it in this list**, never
from a layer below. `render`, `audio` and `ui` form one group: they may import each other, but never `app`. ESLint
checks every import; the layer rule is kept by review and the [layer check](#layer-check). The rules for
contributors are in [CONTRIBUTING.md](../CONTRIBUTING.md) and [CONVENTIONS.md](CONVENTIONS.md).

| Layer | Folder | Job | Must not touch |
|---|---|---|---|
| core | `js/core/` | Shared state (`SIM`, `DT`), math helpers, the event bus, the town generator and the traffic rules (right of way, signals), the learning progress and next-step recommendation (`learning.js`) | DOM, three.js |
| sim | `js/sim/` | The simulation: the player's car (`P`), AI traffic (`TR`), the examiner (`EX`), the demonstration driver (`AP`), right-of-way situations (`situations.js`), the typical situation at a trained junction (`junction-scene.js`), the look into the side street at a junction (`junction-look.js`), the queue beyond a junction (`jam.js`), the delivery van in the second row and the person running to the bus (`street-events.js`), the basic tasks at a junction (`basictasks.js`), one drive step (`drive.js`), the practice spots of a town (`spots.js`), the free choice of a start (`roam.js`), the real places of a practice topic (`topic-places.js`), the judging of one place (`topic-run.js`) and the introduction (`intro-run.js`) | DOM, three.js, input devices |
| input | `js/input/` | Keyboard and gamepad (`controls.js`), head tracking (`headtrack.js`), where the driver looks (`look.js`) | rendering, screens |
| render | `js/render/` | three.js: the town (`world.js`), the scenery (`scenery.js`), the streamed city (`stream.js`), light and weather (`env.js`), the cockpit, the camera (`view.js`) and its glance into a turn (`turn-gaze.js`) | the app layer |
| audio | `js/audio/` | Engine and effects, the examiner's voice | the app layer |
| ui | `js/ui/` | Screens: loading gate, menu, pause, settings and help (`screens.js`), first-visit setup and camera gate (`onboard.js`), heads-up display, report, route settings, the place menu (`places.js`), the free-practice spot picker (`free-picker.js`) with its map (`spot-map.js`), guided lessons (`lesson-run.js`) and the texts of the introduction (`intro-text.js`) | the app layer |
| app | `js/app/` | Start-up (`boot`), the game loop (`frame`, `step`), starting a drive, keyboard shortcuts, what stops a drive from outside: a hidden tab or a tablet turned upright (`interrupts.js`), a lost graphics device and the way back after the reload (`lost-picture.js`) | — |
| data | `js/data/` | Generated data: 3D models, textures, the voice table, the real towns (made by the scripts in `tools/`); two hand-written registries: the streamed cities and test centres (`cities.js`) and the guided lessons (`lessons.js`); every layer may import it | everything (no imports) |
| dev | `js/dev/` | Developer tools: the live drive log (`?live`) and test access (`?debug`, automated tests) | — (never imported by the game) |

The **simulation runs without a browser.** `core`, `sim` and `input` import nothing from `render`, `ui` or `app`, so the
tests import them in Node directly, and a whole exam can run headless (`test/integration/demo-drive.test.js`).

Every street, junction, way over a junction, vehicle and the player's car starts with all the fields it can ever have
(`js/core/fields.js`). Objects of one kind then have one shape, and the browser reads them about twice as fast. Name a
new field there, and set a field to `undefined` instead of deleting it; `test/unit/fields.test.js` checks both.

## Start-up

```
app/entry.js                                   small first chunk, runs at once
  ├─ download stage    streams the chunks main.js needs (byte counts written in by vite.config.js), then import('./main.js')
  └─ app/main.js  boot()                       settings, analytics, input, the town and route
       └─ app/preload.js  preload(onProgress)
            ├─ models    render/world.js  loadModels(done, onItem)   GLB models and sign images, by data size
            ├─ world     render/view.js   init3D(), then the env textures (render/env.js envTexturesReady)
            ├─ shaders   render/view.js   warmUp()   compile every material for the screen and a mirror, then one render()
            └─ audio     audio/sound.js   voicePrefetch()   the opening examiner lines in the chosen language (started at once)
       then camApply, key layout, town number box, loadDone(), requestAnimationFrame(frame)
```

Each update goes through `loadProgress` (`app/progress.js`) as `{ stage, label: { de, en }, done, total, fraction }`:
`fraction` runs from 0 to 1 over all stages and never goes back; the shares are `LOAD_WEIGHTS`. It is sent on the bus
(`loadProgress`) and as the DOM event `glowlane:load`, because the loading screen in `drive.html` (`public/boot.js`)
starts before any game code. At the end `loadDone` sets `<html data-boot="ready">`, emits `loaded` with the measured
times (`{ ms, sincePageStart, stages, failed }`, also as `performance.measure` entries named `preload:<stage>`) and
dispatches `glowlane:ready`. Every wait has a time limit and a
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
  │    │    └─ sim/road-feel.js  rideStep     → body and tyres, after the car has moved
  │    ├─ crash screen (app)
  │    └─ busEmit('step')                      → dev/livelog.js (only with ?live)
  ├─ ui/hud.js  hudUpdate()
  ├─ audio/sound.js  audioUpdate()
  └─ render/view.js  drawFrame() → render()     skips pictures only while an even 30 is held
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

In automatic drive, a digital accelerator ramps up power gradually. The optional softer
response uses the current road limit, including conditional limits, to reduce pedal pressure
over the last 3.6 to 9.7 km/h before the signposted speed. Holding W continues to accelerate
through that speed. The driver controls braking and can use Shift for full power. Analog
pedals and reverse keep their own response.

Normal keyboard braking ramps quickly to firm braking and eases off near rest. Shift with the
brake, or the brake alone after the emergency stop command, gives full braking.

Strong keyboard help can follow a signalled turn after the driver steers in the matching direction
at the entrance. Countersteering cancels the turn. The suggested corner speed is advisory. Practice and exam modes project both front tyre paths from the current steering and available grip, assuming a steady turn. The tracks dim at cruising speed and brighten as steering increases. G toggles the paths independently for each mode and also controls corner speed cues in practice. Navigation stays in the HUD. M shows live rear and door mirrors without panning the view. Recorded examiner directions
use a stereo source on the passenger side when Web Audio is available.

### The body on its springs

`playerStep` and `apStep` move the car; the body only follows. `rideStep` (`js/sim/road-feel.js`) runs after the move and
nothing from it goes back into position, speed, steering or the examiner, so the stored drives stay the same.

- **`js/sim/suspension.js`** is the model, without map and page: heave, pitch and roll of the body and the height of four
  wheels, each with spring, damper and tyre, four sub-steps per simulation step. `COMPACT` and `HEAVY` hold the values of
  a small car and of a bus or truck. Inputs are the forward and sideways acceleration and the road height at each wheel.
- **`js/sim/road-feel.js`** gives that height. `SURFACES` holds the roughness per surface in the unit of ISO 8608; the
  unevenness is a fixed function of the place, so the same spot always feels the same. `surfaceOf(e)` reads `e.surface`,
  and without it the kind of street, the traffic-calmed area and the mapped "uneven road" sign. Kerbs come from
  `kerbContact`, tram rails from `graph.tram`, the level crossing from `e.rail` and bridge joints from `e.levels`.
- **`js/sim/bumps.js`** holds the speed bumps from `e.bumps`, a list of `{ kind, s }` with `s` in metres along the street.
  `BUMPS` has the height, length, ramp and passing speed of a `bump`, `hump`, `table` and `cushion`, with German sizes: a
  plastic bump of 5 cm and 25 to 30 cm, a round hump of 10 cm and 3.60 m (EAE), a raised table of 8 to 10 cm with ramps of
  1:10 to 1:7 (RASt) and a cushion of 6.5 cm and 3 m. Two things are estimates, not
  published figures: the 5 cm that a small car climbs on a cushion, because its wheels roll over the sloping sides, and
  the passing speeds. Traffic slows down before a bump (`speedBeforeBump`). Without the field nothing changes.
- **`P.tyres`** is the signal for the sound: four objects (front right, front left, rear right, rear left) with `surface`,
  `hit` (0 to 1), `on` (`kerb`, `rail`, `joint`, `bump`) and `time` (`TR.time` of the last hit, -1 for none).
- **`js/render/car-lean.js`** is for the picture: the car around the driver moves fully, the head follows 40 % of it, and
  not at all in the calm view (`SIM.opt.carMotion` off, or reduced motion in the system). Moving cars, trucks and buses
  within 45 m use the same model without road and wheels are drawn on the road, so they move in their arches. Everything
  farther away has no springs.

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
  `fault`, `examEnd`, `menu`, `carPlaced` (the learner's car was put somewhere else, so the mirrors start afresh), and while loading `loadProgress` and `loaded` (see [Start-up](#start-up)). Optional parts follow the drive this way (the live log); a failing listener never
  breaks the game.
- **App actions for screens** (`ui/actions.js`): the menu calls `APP.startDrive(mode)`; `app/main.js` fills `APP`
  in at start-up.

## Adding things

- **A streamed city or test centre:** add a record to `tools/cities.json` and run `npm run city:add -- <id>`;
  [CITIES.md](CITIES.md) has the steps, the check and the sources by federal state.
  `cityGraphUrl` in `js/core/map.js` loads `towns/<id>/v<version>/graph.json` from the
  registry; `profile` `'exam'` has exam routes, `'district'` is city training only. `js/ui/places.js` groups the areas of one city for the menu (`CITY_GROUPS`).
- **A guided lesson:** a record in `LESSONS` (`js/data/lessons.js`) names its practice spot (an `id` from
  `discoverSpots` in `js/sim/spots.js`) and its goal. `js/ui/lesson-run.js` places the car, shows the goal line and
  judges the goal in `lessonTick`; `js/core/learning.js` keeps the progress in `localStorage` (`fahrsimLearn`) and
  `recommendNext` picks the next step for the report, using `FAULT_TO_LESSON` for the last fault.
- **A step of the introduction:** `TASKS` in `js/sim/intro-run.js` lists what a new driver learns, in order. Each task has
  `done`: the next one starts only when it is true. `introStep` finds the car on the line (`INTRO.now.points`) and says in
  `INTRO.now.cue` what the player should do right now. `goBack` puts the car back on the line for another try: when it
  gets lost, when the road ahead is too short, and when it enters the junction without the left indicator or the look.
  `introPedals` keeps the pace and waits at the junction, and behind it until the indicator is off; `introCurvature`
  steers along after a failed try. The examiner is silent meanwhile (`EX.quiet`) and the traffic is away.
  `js/ui/intro-text.js` has one card per task and one prompt per cue, `makeIntroLine` (`js/render/lane-guide.js`) draws
  the glowing line. It is the only guide on the road: the tyre paths stay hidden, and the screen in the car shows the
  same way.
- **The way out of the introduction:** the result, the home screen and a new drive all go through `closeIntro`. Another
  street picked in the pause is a full `startSimDrive`, not just a jump, so traffic and street life are back as in every
  drive.
- **The street of the introduction** comes from `pickCalmSpot` (`js/sim/spots.js`): wide, straight, without traffic
  lights, near the start and with a left turn at the end. In a town without such a turn it is the longest straight
  street; the introduction then ends after five steps, and its result does not mention turning (`withoutTurn` in
  `js/data/lessons.js`). Those steps need 90 m (`CALM.withoutTurn`). In a town without such a street either,
  `lessonSpotFor` answers with a free-roam start, and `startDrive` begins a normal free drive there. `learnIntro`
  (`test/helpers/intro-learner.js`) is a simulated beginner who does only what the prompts say;
  `test/unit/intro-run.test.js` lets it drive in every city.
- **A free-practice spot:** `discoverSpots` finds each spot once per town; `js/ui/free-picker.js` lists them with a
  map, and `jumpToSpot` (`js/sim/drive.js`) puts the car there. Texts that name a key use an action placeholder such
  as `({shL})`, which `withKeys` in `js/ui/lesson-run.js` turns into the player's key.
- **A practice topic:** a record in `TOPICS` (`js/data/topics.js`) holds the texts and one goal per kind of place. A finder
  in `js/sim/topic-places.js` returns every place of the loaded map for it: the start, the plan the examiner announces,
  the edges on the way, the finish and what to stage there (`stagePlace` in `js/sim/topic-run.js`). `chooseRound`
  (`js/core/topic-round.js`) takes up to five of them with a seed and never the last set again. The round itself is the
  one from "drive your mistakes again" (`js/ui/again.js`), with `judgePlace` for the result. A topic appears only in a town
  with at least three different places. `test/integration/topic-drives-*.test.js` drives each kind of place.
- **A new examiner rule:** add the check to the right function in `js/sim/examiner.js` (`roadChecks`,
  `speedCheck`, `specialChecks`, `onExit` …) and call `exFault(code, severity, category, german, english,
  cooldownSeconds)`. Add a unit test in `test/unit/examiner.test.js`, and run `npm run test:bot` so a careful
  driver still gets no fault in 10 towns.
- **A street event:** `js/sim/street-events.js` holds the events that happen between junctions. It imports only from `core`
  and gets the traffic state passed in, so `traffic.js` can use it without a circular import. `STREET` is its state, with
  its own random numbers seeded by the town and the drive number, so an event that does not happen changes nothing else.
  A van (`parkVan`) is parked out of sight on a street of the route, beside a kerb-parked car. While it stands, its street has
  an `e.narrow` with `live: true` and a lane bent round the van, so the gates of the AI cars, the examiner's narrow-section
  faults, the keyboard help, the demonstration driver and the test bot treat it like a built narrow section; `streetReset`
  and `removeVan` give the street back its lane. `courtesyStep` lets a waiting side through after 12 s of steady oncoming
  traffic. The person running to the bus (`hurryStage`, `hurryPersonStep`) steps out only when every vehicle has
  `stoppingRoom`; `callBus` and `holdBus` move the bus clock (`bus.shift`) out of the learner's sight, so that the bus
  stands when the learner arrives. The demonstration drive has no street events (`streetQuiet` in `drive.js`), which keeps
  the stored drives of `test:city` independent of them. `examiner.js` only
  schedules (`streetStage`, spaced by `EX.hazardCoolT`) and judges (`streetJudge`). The map's shops make a van more likely
  through `setDeliveryPull`, which the render layer calls when the city's shop list has loaded.
- **A new basic task (Grundfahraufgabe):** in the generated towns the exam picks its tasks in `pickBasicTasks`
  (`js/core/map.js`) and `genRoute` puts them on the route as steps with `task`; in the whole city `planExam`
  (`js/core/exam-route.js`) does both and needs the usual length of the task in `TASK_S`; the examiner starts them in `routeOnExit` and runs them in
  `taskStep`. Tasks at a junction live in `js/sim/basictasks.js`; teach the demonstration driver
  (`js/sim/autopilot.js`) and the test bot (`tools/testbot.js`) to do them, so the full-route tests keep passing.
- **A new spoken sentence:** use `exSay(german, english)` (a sentence built in code also goes into `tools/phrases.js`); then
  render the voice with `tools/make_voices.py`. `test/unit/voice.test.js` fails until it is recorded.
- **A new real town:** add it to `TOWNS` in `tools/build_towns.js` (test-centre position and a box around it in metres)
  and run `node tools/build_towns.js <id>`. For the menu and the loading screen, also make the town's picture with
  `npm run place-pics -- --only <id>` (`public/brand/place-<id>.webp`, at most 110 kB), add its line under the name in
  `PLACE_LINES` in `js/ui/places.js` (German and English; `js/ui/seedui.js` re-exports it as `TOWN_LINES`), and its name
  in `REAL` in `public/boot.js` (the loading screen runs before any module, so it keeps its own list).
  `test/unit/townpick.test.js` fails until all three are there. The tool fetches the
  streets from OpenStreetMap, simplifies the graph until every lane can be driven in both directions of travel, and
  writes `js/data/towns.js`. In `js/core/map.js`, `realLayout` turns it into nodes and edges (`easeBends` rounds corners
  that are tighter than a car can follow), puts the start next to the test centre, links the northernmost exit to the
  same Landstraße and Autobahn as the generated towns, and then reuses the priority rules and `genRoute`.
  The test-centre site of a town is set in its `site` entry: the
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
  merged vertex-coloured shell. Near tiles enter layer 2 at 350 m and stay there until 398 m. Wall and roof textures blend into the shell colour between 210 and 315 m. The main camera uses layer 2 and distant shells on
  layer 4 beyond that and on layer 3 for the mirrors; only near buildings cast shadows. The dev page
  `dev/city.html` (`vite.city.config.js`, `node tools/citybench.js`) checks it without the game.
  The roads of the game itself (asphalt, kerbs, paint, signs) are built in the same 256 m tiles on the main thread.
  `js/render/squares.js` defines the squares for everybody. `road-works.js` cuts the map into parts (one road, one
  junction, one tram line) that can be laid in any order; `road-tiles.js` collects the triangles whose centre lies in
  a square, so all squares together are exactly the road built in one piece (`test/unit/road-tiles.test.js`).
  `square-stream.js` decides what is built when: everything within 564 m while the game loads, further squares up to
  900 m in slices of about 1 ms per picture, away again beyond 1200 m; road tiles are shown up to 500 m. After a jump
  (practice, free roam, map edge) the first picture has every square within 100 m, and the rest of the view follows in
  the next pictures with 60 ms of building each, so that no picture stands still for long on a slow computer. A builder in `W3.squares` has `has(key)`, `*build(key)`
  (a `yield` after each small step, returns `[{ name, geometry }]` with a layer of `ROAD_LAYERS`) and, if it needs
  them, `drop(key)` and `forget()` (nothing is left to build).
  The hidden group `roadSamples` holds one tiny mesh per layer with the vertex format of the tiles, so every material
  is patched and compiled during loading; a new tile takes the material its sample has at that moment. Which signs
  stand where is still decided once for the whole city (`streetprops.js`), because signs make room for each other.
  Generated towns build the same parts in one piece.
  House fronts are drawn by one material for all buildings of a tile. `js/render/facades.js` holds the style table
  (`FACADES`), the palettes and `facadeLook`, which picks ground floor, upper floors and colour from the survey hash and
  the place, so neighbours differ and a building is the same on all walls. `lod2mesh.js` writes the choice per vertex
  (`style`: ground row, upper row, floors with the gable and attic marks, windows per floor; 0 windows is a blind wall).
  `js/render/facade-shader.js` draws windows, reveals, sills, plinths and joints from `uv` (u counts windows, v floors)
  and is translated for both renderers: write only `float`, `vec` and `mat4`, decimal literals, no `?:` and no
  assignment to a parameter. `facade-material.js` adds the light for WebGL and `gpu-facades.js` for WebGPU; change
  both together. A new style is a new row in `FACADES` and costs no texture, material or draw call.
  `cover.bin` (`js/core/cover.js`, built by `npm run city:cover`) says for each 2.5 m cell whether the ground is green or
  paved and lists the trees with a known species. `js/render/ground-cover.js` keeps a 2.56 km window of it in one texture
  and refills it a few rows per frame while the car drives on. LoD2 parts that are high and wide (`TOWER` in
  `lod2mesh.js`) become glass towers; `js/render/skyline.js` draws the towers beyond the streamed tiles from
  `js/data/skyline.js` in one instanced call, scaled so that each keeps its true angle above the horizon.
  Far shells get their windows from `js/render/shell-windows.js`: `glazingCode` stores floors and storey height in the
  alpha of the vertex colour, 1 means no windows.
- **Light at night in both renderers:** WebGPU ignores `onBeforeCompile`. `ENV_GLSL` in `js/render/env.js` lights the
  WebGL materials and `js/render/gpu-light.js` the WebGPU ones with the same formulas; change both together. WebGPU
  tone-maps the finished picture, so colours that are meant as display values (sky photo, fog) pass through `untone` in
  `js/render/tone.js` first.
- **Street facts of a city:** `public/towns/<id>/v1/facts.json` holds accident hotspots, bus and tram stops, crossings,
  schools and playgrounds at the road, and daily traffic of main roads. `tools/build_street_facts.js`
  (`npm run city:facts -- <id>`, with `--offline` from the cache in `~/.cache/street-facts`, with `--report` for the
  worst junctions) snaps them to the edges and nodes of `graph.json`; `npm run city:add` runs it too. The pack stores
  a stamp of the graph and a test fails when it is out of date. `js/core/facts.js` reads it: `loadFacts(factsUrl(graphUrl), graph)`, then
  `hazardsNear`, `stopsNear` and `trafficOf`. A missing or foreign pack gives empty facts and a `problem`, never an
  error. `setCityGraph(graph, facts)` hands them to the town builder; `useCity` in the tests does the same. They change
  the simulation, so a new pack also changes the stored drives. `useFacts` in `js/ui/hotspots.js` takes them after
  the city is ready, for the real junctions in the practice list (`js/data/hotspots.js`, placed by `junctionSpots` in
  `js/sim/spots.js`), the one hint per junction in practice and the source notes in the help.
  The table `scenes` belongs to the junctions in `js/data/hotspots.js`: the accidents that match the hint of the
  junction, who took part, the shortest time of day that holds two thirds of them (`-1` for fewer than four
  accidents), and how many happened on workdays, in winter, at dusk, in the dark and on a wet road. It is optional and
  arrives as `hazard.scene`; `typicalTime` in `js/core/conditions.js` picks daylight or a low sun from it.
- **Mapped driving rules of a city:** `readCity` (`tools/build_city.js`) also reads the OpenStreetMap turn restrictions
  (loaded once by `loadRestrictions` into the local cache), stop and give-way signs, `maxspeed:type` and roundabouts.
  `turnBans` (`tools/city_turns.js`) tests every turn of a merged junction on the original streets; `applyTurnBans`
  leaves an approach open when closing it would cut off a street or the way back to the Autobahn. `graph.json` keeps
  the closed turns in `bans` (`[node, from edge, to edge]`), two-way streets with one direction that leads out of the
  map in `noThrough` (`[edge, lane index]`), ring streets as edge flag 1024 and the edges of each bridge and tunnel in
  `ways[].on`. `closeMappedTurns` (`js/core/closures.js`) closes the turns in the game and gives them sign 209 or 214
  when one fits. `closeTraps` then closes every way into a street that has no way on, so neither traffic nor a route
  gets stuck there. A mapped stop or give-way sign (last value 1 in `msigns.list`) outranks every guess and photo sign.
- **Cycle lanes of a city:** `bikes` in `graph.json` lists the streets with a cycle lane and `advisory` the parts that are
  only advisory (Schutzstreifen, dashed line): `[edge, start, end, sides]`, start and end in 1/10000 of the street, bit 1
  for the lane along the street and bit 2 for the one against it. `advisoryLanes` (`tools/city_markings.js`) reads them
  from the OpenStreetMap tags for every city, so a new pack has them too. `isAdvisory` (`js/core/cycle-lanes.js`) is the
  one question for the line on the road and for the examiner. A lane without a kind in the map counts as a real one.
- **Real zebras and bus stops of a city:** `streetPoints` in `graph.json` lists the mapped points (`['crossing' | 'bus', x, z]`).
  `streetPoints` in `tools/city_crossings.js` picks them for every city: `tools/build_city.js` writes them for Offenbach
  and `tools/build_districts.js` for the districts. `placeMappedStops` (`js/core/activities.js`) removes every invented
  zebra and stop from the town and puts the real ones on the streets that can carry them (`CARRIES`: distance to the
  street, room to the junctions, how far a point may slide). A street section between two junctions takes one zebra and
  one stop, on either side. `MAP.info.stops` counts what was placed and dropped, with the reason. `applyStreetFacts`
  then adds the name, lines and departures of a stop, the counted traffic (`e.perDay`) and where many people cycle
  (`e.riders`: bicycle roads, junctions with many bicycle accidents). After a change here run
  `node tools/build_city_fits.js write`.
- **Life on the city streets:** `js/sim/local-traffic.js` holds the numbers: `carsPerKm` (counted cars per day, otherwise
  the class of the street), `roadPull` (cars prefer the busier way at a junction), `throughput` (fewer cars where a short link behind a light lets
  only one car through per green, or the queue never clears), `RIDERS` (extra cyclists near the
  car) and `serveStops`. There is one bus at a time in a city: it moves to the next stop ahead once the last one lies
  behind the car, and it comes more often where the timetable has more departures. Its chance has its own seed
  (`busRoll`), because the parked cars are also loaded before a drive starts.
- **Drawn motion:** the simulation steps 60 times a second, the screen may be faster. `js/render/motion.js` draws the car
  and the traffic ahead by the time left in `SIM.acc` (at most one step). Only the picture uses it, never the simulation.
- **Weak computers:** `detectGraphicsTier` (`js/render/visibility.js`) picks the low tier: shorter ranges, `Lambert`
  materials without normal maps, skinned people only within 11 m. With WebGPU it knows the chip from the adapter
  (`adapterName`). During a drive `pictureLadder` (`js/render/quality.js`, pure, no three.js) finds the slow side
  before it lowers anything. `drawFrame` in `js/render/view.js` feeds it the time between pictures, the script time and
  the graphics time:

  | Slow side | Steps, first to last |
  |---|---|
  | Graphics | resolution down to 0.75 (low tier 0.65), then shadows drawn less often |
  | Script | mirrors every second picture (always so on the low tier), parked cars to 150 m, moving traffic to 320 m and fewer walkers, small props to 60 % of their range |
  | Neither helps | every step is given back and the picture is held at an even 30 |
  | The screen itself (battery saver) | nothing is lowered |

  A step is a trial over 1.2 s windows. If the last step of a side did not make the pictures come on time, the other
  side is tried; what did not help is undone and tried again after 20 s, then 40 s, up to 160 s. After about 10 calm
  seconds one step comes back. The hold only skips pictures: the simulation keeps its 1/60 s steps, and calling
  `render()` directly always draws. MSAA is not a step, because WebGL fixes it with the canvas and WebGPU compiles every
  pipeline again. The graphics time comes from `js/render/graphics-clock.js`: `onSubmittedWorkDone` with WebGPU, the
  timer extension with WebGL. Three.js can time passes only with WebGPU, only when chosen at start-up, and at the cost
  of queries and a read-back. Without a clock the script time decides, and the trial corrects a wrong guess. The level
  that stood for 30 s is stored for a week in `fahrsimQuality`, for this renderer, chip and window size; a stored
  level gets its first step up after a calm minute. `slowCause` (`js/ui/slow-cause.js`) turns `pictureReport()` into one
  sentence and one step for the learner. No buffer uses
  `DynamicDrawUsage`: WebGPU uploads a dynamic buffer whole in every render. Set the update range and `needsUpdate`
  once per frame instead. New building materials go into `LOD2_KINDS`, so
  `warmTiles` compiles them before the drive.
- **Driving sounds:** `public/audio/drive.bin` (`tools/build_drive_audio.js`) holds the recordings that `js/audio/clips.js`
  loads at the first drive. `bedLevels` in `js/audio/sound.js` sets the loops from speed and weather; they are halved
  while the examiner speaks. Each clip has a synthetic fallback except rain and town ambience.
- **A new situation at a junction:** short right-of-way scenes go into `SITUATIONS` in `js/sim/situations.js`.
  The queue beyond a junction (`js/sim/jam.js`) is planned once per drive with its own seeded random source, placed
  out of the driver's sight (on the route at least 60 m away, in free driving one junction further on), and held by
  `jamHold` on its first car (at most `JAM_HOLD` seconds). If the exit road first comes into the driver's view
  closer than their stopping distance, `JAM.lateAt` marks the junction and the examiner gives no queue fault there.
  Every car obeys the room rule in `mustWait` (`exitFull` in `js/sim/traffic.js`): it waits before the junction
  until the road beyond has room for it. The examiner judges it in `jamCheck`.
- **The situation at a trained junction:** `ways` in `js/data/hotspots.js` says for each junction which way the learner
  goes (`go`, `to`), where the other one comes from (`other`: `left`, `right`, `oncoming`, `beside`, `ahead`,
  `crossing`) and how many more follow. `junctionSpots` picks a way by the number of earlier visits (`VISITS`, `null` is
  a calm visit) and gives the drive its `plan` and `scene`. `openScene` in `js/sim/junction-scene.js` then places the
  other road users out of sight, `sceneTraffic` works out again in every step when the learner arrives and sets their
  pace, and holds the light until the learner is near. They follow the normal traffic rules and brake at the last moment
  if the learner cuts them off. `sceneJudge` sets `SCENE.now.result` (`met`, `calm`, `missed` with the examiner's fault,
  or `apart`) behind the junction. `js/ui/junction-practice.js` turns it into the line in the result and runs the
  practice like a lesson (`SIM.lesson.junction`). `test/helpers/junctions.js` drives every junction with a careful, a
  slow, a fast and an ignoring driver.
- **A new junction or road feature:** the generator is `js/core/map.js`; the drawing is in `js/render/world.js`.
- **Roundabouts of the real cities:** `js/core/roundabouts.js` finds the ring streets (`ringsOf`): edges with
  `ring: true` in the graph, or, when a graph has none, small round one-way loops. `giveRingsTheWay` gives the ring
  the right of way at every entry; `signalSide` is the one rule for the indicator in the examiner, the look prompts,
  the demonstration, traffic and the test bot. Box towns keep their own `roundabout` junction type.
- **Mock tests and free driving without a stored plan:** `openExam` in `js/core/map.js` plans a district test with the
  tasks the place allows. `js/core/open-roads.js` (`openRoads`) is the largest set of streets that all lead back; the
  examiner plans free directions about 400 m ahead only inside it (`planAhead`).
- **Closed roads and sign traps:** `js/core/closures.js` (`closuresOf(MAP)`) picks, from its own seeded source, the
  streets closed by sign 260 "Anlieger frei" or road works, the banned turns, and the junctions of the exam route
  where the examiner assesses sign awareness (`traps`, keyed `node|inEdge`); the town and route stay unchanged, and
  every route junction must stay reachable. A closure marks connections `c.closed` (and works roads `noAI`), so
  traffic (`chooseNext`), staged situations, reroutes (`findPath`) and free driving never use them. `trafficInit`
  computes the closures and adds the works barriers (`closureProps`); `placeSigns` draws `closureSigns`. The
  examiner's side is in `js/sim/signtrap.js` (texts, the call, the options at a junction) and in `routeStep`
  (`trapNow`, `previewTurn`), `onExit` (`closed` fault, `trapExit`, the confirmation after the junction, no "too late" indicator
  fault at the trap junction) and `trapWatch` (stopping or hard braking in the junction when `junctionWaitReason`,
  built on the traffic rule `mustWait`, finds no reason; turning round after a wrong-way entry). The frequencies are
  the `TRAPS` constants: a trap on nearly every route, "Anlieger frei" first in about half of the towns, a second trap
  of another kind in about half. `npm run test:bot:traps` lets the test bot deliberately enter a restricted road (`BOT.wrong.trap`)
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
- **A new setting:** add the default to `SIM.opt` in `js/core/state.js` and the control in `js/ui/settings.js`; a new
  `localStorage` key also goes into `privacy.html`.

## Looks at junctions

`js/sim/junction-look.js` knows where a driver must look left or right before driving on. `lookSides(conn)` returns the
sides from which somebody comes who goes first and whose way crosses the driver's own. It uses the right-of-way rules
the traffic uses (`yieldsTo`). `junctionLookStep` runs after each examiner step. When the front of the car reaches the
way of the others, it asks if the driver looked to that side in the last 15 seconds and 35 metres. 15 seconds is
long enough for a look 18 metres before the junction at walking pace.

| Kind (`lookKind`) | Look to | Source |
| --- | --- | --- |
| `right`: no signs | right | § 8 (1) StVO |
| `giveWay`, `stop`: signs 205 and 206 | every side somebody comes from | § 8 (2) StVO; task list 4.1.2.1: cross traffic from both directions |
| `ring`: entering a roundabout | left | § 8 (1a) StVO; task list 5.1.2.1 |
| `bend`: leaving a bending priority road | the side of the priority road | § 9 (3) StVO |
| `leave`: out of a living street or a car park without a priority sign | every side somebody comes from | § 10 StVO; task list 4.4.2.1 |
| green light, priority road, merging | nothing | they go first, or the mirror and shoulder checks apply |

The task list is the official *Fahraufgabenkatalog* for class B. When turning, the look to the side of the turn for
cyclists and pedestrians (§ 9 (3) StVO) is the shoulder check, which the examiner already judges (`sh`), so it is not
asked for twice.

What counts as a look comes from `lookStep` (`js/input/look.js`): `P.lookAt` or the turned view `P.lookYaw`.

| Input | What it proves |
| --- | --- |
| Look keys, touch buttons, gamepad and wheel buttons | The player turned the view to that side. Mouse players use these keys, because the mouse only steers |
| Gamepad stick | The view was turned to that side, as far as the outside mirror or further |
| Camera | The head turned to that side, or the eyes went to the outside mirror |

None of them proves that the player noticed anybody. A look into the street, into the outside mirror and over the
shoulder of the same side cannot be told apart, so each of them counts. Without a camera the game cannot see a player
who only moves the eyes on a wide screen. For these reasons a missing look is a hint in practice (`ruleHint`, at most
one in 30 seconds) and a tip on the result page (`js/ui/look-tip.js`), and never a fault.

`node tools/junction_looks.js [samples] [seeds] [mock tests]` measures how often careful model drivers get a wrong hint
in all cities of the registry.

## Tests

| Command | What | Where |
|---|---|---|
| `npm test` | Logic: town generator and route, right of way and signals, examiner rules, traffic, car physics, head tracking (virtual head), 3 full demo exams | `test/unit/`, `test/integration/` |
| `npm run test:e2e` | The real page in headless Chrome: modes, report, smooth demo, privacy, security | `test/e2e/` |
| `npm run test:bot` | The test bot drives 10 exams in the whole city of Offenbach in the page (`BOT_ROUTE=exam` for the full exam route, `BOT_TOWN=auto` for a generated town) | `tools/botdrive.js`, `tools/testbot.js` |
| `npm run fidelity` | How close the whole city of Offenbach is to OSM and the LoD2 buildings; `npm test` fails when a number gets worse | `tools/fidelity.js`, `test/fidelity/` |
| `npm run test:city` | Three demonstration exams in the whole city drive exactly as stored (pose every second, every fault) | `tools/fingerprint.js`, `test/fingerprints/city-drives.json` |
| `npm run test:bot:traps` | The test bot deliberately takes a closed road and must get the test-ending fault | `tools/botdrive.js`, `tools/testbot.js` |
| `node tools/ht_e2e.js full <video>` | Head-tracking setup with a camera video as fake webcam | `tools/ht-recordings/` |

The faults of the examiner are tested in a small town that only the tests know (`test/helpers/scene-town.js`). It has the
format of a city graph and one place of every kind, such as a yield sign, a roundabout or an Autobahn. Streets have names:
`yield.south` is the south arm of the junction `yield`. To add a place, add one line to `STREETS` or `JUNCTIONS`. The other
scenes stay the same.

A scene in `test/helpers/examiner-scenes.js` names the expected fault, the start and the end of the drive, and the mistake:

```js
{
  fault: 'stop',
  when: 'rolls past the stop sign',
  from: 'stop.south',
  to: 'stop.north',
  back: 70,
  careless: { stops: false },
}
```

- `scene-driver.js` drives with the pedals and the wheel. `CAREFUL` lists the habits that a scene can change.
- `scene-tasks.js` parks, reverses and turns round.
- `scene-traffic.js` places the other road users.
- `also` names faults that come with the mistake.

Changing the way the demonstration drive goes in the city is never a side effect: rewrite the stored city traces on
purpose (`node tools/fingerprint.js write-city`) in the same commit and say why. Generated towns and the box towns
Offenbach and Hanau are hidden and have no stored checks. Frame cost of the city: `node tools/citybench.js game-bench`.

`js/dev/debug.js` makes the module exports available as window names (`EX`, `step()` …) for automated tests and
with `?debug`, so tests and the browser console can reach the game.

## Layer check

Each line must print nothing. They read every `from '…'` and `import '…'`, also in imports that span several lines.

```
grep -rhoE "(from|import) '[^']+'" js/core | grep -vE "'\./|'\.\./data/"
grep -rhoE "(from|import) '[^']+'" js/sim | grep -vE "'\./|'\.\./(core|data)/"
grep -rhoE "(from|import) '[^']+'" js/input | grep -vE "'\./|'\.\./(core|sim|data)/"
grep -rnoE "(from|import) '[^']+'" js/ui js/render js/audio | grep "/app/"
grep -rnE "Math\.random|Date\.now|performance\.now" js/sim
```

The last line lists randomness or clock reads in the simulation; it must print nothing. In `js/core/` only the
existing seed fallback (`seedFromSearch`), the time-of-day and weather roll (`conditions.js`) and the build timing in
`buildMap` may use them.

## Loading screen, first visit and menus

`drive.html` shows `#boot` before any module runs. `public/boot.js` is a small classic script (no module, so it runs
first): it picks the language (saved, or from the browser), names the place, loads its picture and draws the progress
bar from the window event `glowlane:load`. After 12 seconds it adds a note, and on `glowlane:fail` (sent by `loadFail`
in `app/progress.js`) it shows the error and a "Reload" button. The picture is `public/brand/place-<id>.webp`, made by
`npm run place-pics`: the first camera shot of the menu at that place, so the picture fades into nearly the same live
view. Only the picture of the chosen place is downloaded.

`js/ui/screens.js` fades the loading screen out by itself (`bootDone`) and owns the pause, Settings and Help screens,
keyboard navigation and the language switch (`setLang`, `applyLangText`). `js/ui/home.js` fills the home screen: free
roam and the mock test as two equal choices (`.choice`), practice below; the result of the introduction offers the same
two. `js/ui/free-picker.js` has two faces: only the map with its start button for free roam (`roamOnly`), and the
practice list beside the map for *Practise* and the pause. `js/ui/town-picker.js` is the city list. All menus use one layout, `.stage` in `css/stage.css`;
`js/ui/dialog.js` moves the focus into the top screen, keeps it there and gives it back. The home and pause screens show
the focus ring only after the first key or gamepad press (`keyFocus` on `<html>`), so a page that just opened marks no
choice. The menu sounds are in `js/audio/uisfx.js`.

A first visit asks for consent (`#consent`, by `app/analytics.js`), then once for the camera, and then opens the home
screen. Its main button starts the introduction at once; free roam and the mock test stand below it.

**The camera is recommended but optional.** `js/ui/onboard.js` sets it up, with the pages `why`, `load`, `err`, `prev`
(face check) and `try` (four looks in the cockpit). `js/ui/camrules.js` decides who hears about it: `camAsked` opens
`why` once for everybody on a computer with a camera who has no `SIM.opt.htSetup` yet and did not come with a link to a
drive; going on with the keys stores `'skip'`. `camOffered` recommends the camera on the home screen (`#bHomeCam`) as
long as it is not in use. `js/ui/camera-offer.js` looks for a camera with `enumerateDevices`, which asks for no
permission. The setup also opens from Help and Settings, and after a failed start with the page `err` right away.
The camera counts as in use when `SIM.opt.cam === true` and `SIM.opt.htSetup === 'done'` (`camInUse` in
`js/ui/camrules.js`). Only then does it start without a click in the setup; `loadOpt()` turns every other stored value
into off. With the camera in use the head does the looking and the look keys (M, Z, X) rest; without it
`INPUT.lookKeys` is true. In a mock test with the camera, `faceGuardStep()` switches `SIM.state` to `'look'` when the
camera does not see the face and shows `#faceWait`; the simulation does not step until the face is back or the player
goes on with the keys.
Automated tests (`navigator.webdriver`), `?nointro` and `?debug` skip the loading screen and keep the look keys
(`CAM_FREE`); `?onboard` switches this off.

The town is chosen in the menu (`#town`, `js/ui/town-picker.js` and `js/ui/seedui.js`, `SIM.opt.town` and `SIM.opt.townStyle`). A new town
needs a fresh page, because the 3D town is built once at start-up. So `boot()` pins the town with `pinTown` (`MAP.town`
and `MAP.styleChoice`, from the address or the saved choice), and every later `buildMap` (a menu-demo restart, the
cockpit practice, a drive) builds that same town, whatever the player picks. `townPending()` compares the pick with
the pinned town. When they differ, "Drive here" (`goToTown`) shows `#boot` with the new picture and loads the page of
that town, which opens on the home screen. `newTownGate` does the same before a drive and adds `&go=<mode>`, so the
drive starts by itself.

Behind the menu and the setup pages a model drive runs by itself: `app/main.js` starts the demonstration driver on
the current town (`menuDemoStart`, without the examiner's callbacks, so nothing is spoken, shown or counted) and
restarts it at the end of the route. In the menu, `js/render/attract.js` replaces the cockpit view with slow camera shots of the car and the town that follow the moving car
(`attractMode()` in `view.js`, also behind the setup pages except the cockpit practice). The camera hangs on the
drawn car (`shownCar()`, between two simulation steps) and turns with the street in one soft movement, so it never
moves in steps or jumps within a shot (`test/unit/attract.test.js`). The menu has its own picture ladder: it starts
from the level of the last drive and never changes what the ladder of the drives has learned or stored. `pictureWork` in `graphics-clock.js` keeps their measured times apart, also those that arrive late. The first frame of a drive
returns to the driver camera. The first test drive is coached by `js/ui/coach.js`
(handbrake, gas, steering, brakes); its step is shown in the action line and never names a judged duty.

The drive display (`js/ui/hud.js`) shows each fact once: one direction card at the top (`js/ui/direction.js` decides
what it says, how long, and when it steps back so that it never covers a traffic light), one action line
(`js/ui/prompts.js`, task steps in `js/ui/taskhint.js`, key caps in `js/ui/keycaps.js`), the speed, and one fault card
(`js/ui/toasts.js`). `js/ui/lookneed.js` asks the examiner's own `mirrorOk` and `shJudge`, so a hint and a fault cannot
disagree. `js/ui/gearneed.js` shows the gear key outside a task: in neutral, and in free roam when the driver stands and
brakes again. The HUD compares before it writes: on a straight road only the speed number changes. In practice the in-car
tablet shows the map (`js/render/drive-screen.js`).

Styles: tokens in `css/theme.css`, shared components and the drive display in `css/ui.css`, the full-screen screens in
`css/stage.css`.

## District previews and visual review

A preview of any place stays local, outside the menu:
`npm run city:generate -- offenbach-zentrum --center=50.1046,8.7645 --state=DE-HE --radius=700`, then `npm start` and
the printed address. Use the id of a record in `tools/cities.json` without `--center` to preview that city. Append
`--offline` to use only cached downloads. `--lod2-bulk="Kreisfreie Stadt Offenbach-am-Main/Offenbach_am_Main-LoD2"`
adds the official buildings; without it OSM building ways are extruded using height, floor count or an estimate.

The builder queries public Overpass interpreters in small cells, reuses `.district-cache` and deduplicates
OSM ids. Set `GLOWLANE_OVERPASS` to your own interpreter for bulk work. Inspect `dev/generated/<id>/report.json` for
coverage and road proximity flags. City generation requires no language model.

The builder validates a playable road graph, places tagged zebra crossings and selects a suitable
right-side bay for the single simulated bus. It lists available practice activities in the report.
Open `/?district=offenbach-zentrum&seed=7&street&activity=crossing&nointro&mute` for the
generated neighbourhood. The report's `preview` link opens the separate aerial viewer.
Check the estimated heights, road proximity flags and junction geometry before treating this as
an accurate representation of a street.

Refresh shop matches in the shipped Offenbach index with
`node tools/build_city_buildings.js --shops-only --cached-ground` when the ground cache is complete.
Matches use positions relative to building footprints. A visible sign also requires a sufficiently
wide, street-facing facade.

For visual review open `/dev/models.html#leon` or `/dev/models.html#family-sedan` on the dev server.
The model selector changes the URL fragment. Orbit with drag, zoom with scroll and pause with Space.
Open GLB accepts local self-contained files, including animation clips, without adding them to the
project. To inspect the running city use
`/?town=offenbach&city=1&route=exam&seed=7&nointro&mute&time=tag&weather=klar&street`.
Use the activity selector and arrow to inspect streets, zebra crossings, cycle lanes, bus stops and
traffic lights where available. Drive starts free practice and Retry repeats the same approach.
The URL supports `activity=street|crossing|cycle|bus|signal` and a zero-based `spot` index.
Drag to look around. Keys 1 through 4 select day, sunset, night and rainy dusk.
Remove `&mute` and press V for a sample instruction. The game prefers the existing Piper recordings.
A new line without a recording can use a local browser voice in the chosen language when sound and
voice are enabled. If no matching local voice exists the line is silent.
Pavement walkers and boarding passengers are visual. `js/core/streetlife.js` says how many people a street has
(shops, stations, time, weather); `js/render/walkers.js` gives them paths, company and errands and lets them step
around props, each other and the car. Scored crossings come from the traffic simulation.
Inspect shared street furniture at `/dev/models.html#bike-parking` and `/dev/models.html#bus-stop`.
Each furniture type uses one indexed mesh with vertex colours. Streamed prop batches reuse their
allocated buffers as tiles change. The renderer keeps nearby shadow casters, tests distant traffic
against the driver and mirror cameras, and uses baked trees outside the driver's view. Sustained slow
frames reduce the drawing resolution in small steps. Recovery waits for a longer stable interval.

To rebuild the CC0 Tevy models, fetch the manifest paths from https://tevy.dev into a local directory
as `<slug>.glb`. Run `node tools/pack_street_assets.js <directory>` with ffmpeg and cwebp installed.
For the Innerscene models, use `python3 tools/build_people.py <directory>` with gltfpack 1.3 and cwebp.
For the plant use Blender in background mode with `--disable-autoexec --python tools/build_planter.py -- path/to/plant.gltf`
and the associated binary and diffuse textures. Sources are listed in [CREDITS.md](CREDITS.md).

To regenerate the six Rocketbox pedestrians use the Microsoft revision linked in the credits.
With Blender 5, gltfpack 1.3 and cwebp on PATH, run
`blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P tools/build_rocketbox.py -- /path/to/Microsoft-Rocketbox`.
Append a space-separated subset of names from CAST for a partial rebuild. Keep the licence in
`public/licenses` with the distribution. Then run `node tools/build_crowd.js`, which writes the light index lists for
the same bodies to `assets/people/crowd.bin`.

## Reproducible district and driving checks

Build a preview twice with `npm run city:generate` (see above) and compare the SHA-256 in `report.json`: identical
inputs give identical files. It covers the road graph, index and building tiles.
A fresh OSM download can change the result. [SUMO's OSM tutorial](https://sumo.dlr.de/docs/Tutorials/Import_from_OpenStreetMap.html)
shows a comparable conversion from map features to a drivable network.

After updating the vehicle GLBs run `node tools/build_fleet.js`. The offline build uses
[meshoptimizer](https://github.com/zeux/meshoptimizer) to simplify each model at three resolutions.
The renderer keeps the same model ID across distances and uses different thresholds when approaching
and leaving. Each city pedestrian keeps the same model and clothing at every visible distance: near the
car as a skinned model, further away as a light body with baked walking poses. `js/render/crowd-far.js` draws all
distant people as one `BatchedMesh`. Preloading includes facade textures and a hidden draw of skinned pedestrians.

To reproduce the streaming check, use the street URL above with `&activity=cycle`, choose Drive and
hold ArrowUp without steering until the parked-car collision. This deliberately fails the activity.
On the local Chrome run at 1366 × 768 with device scale factor 2, the longest measured frame fell
from 283 ms to 33.4 ms over about 86 m. The 95th percentile stayed near 33 ms. Of seven tracked
parked cars, four used to change model and none changed in the final run. Compare on the same
hardware and record adaptive resolution when retesting.

The automatic transmission ramps force through gear changes. Check acceleration and the rate of
change of acceleration separately. [De Winkel et al.](https://pubmed.ncbi.nlm.nih.gov/36058166/)
studied both in a motion simulator. Glowlane's tuning is specific to its controls. Collision checks
use a [time of impact](https://box2d.org/doc_version_2_4/md__e_1_2github_2box2d__24_2docs_2collision.html)
within a simulation step. The sweep uses relative translation and holds orientation constant during
the step. The player stops at first contact. The simulation does not model deformation or rebound.


## Reviewing district alignment

Open `/dev/validation.html?district=offenbach-zentrum` after generation. The map and list link to
street cameras at flagged locations. `validation.json` records both directions of the road comparison
and the building adjustments. The standalone command `node tools/validate_roads.js graph.json extract.json`
accepts additional OSM extracts as arguments.

The centreline audit samples at intervals up to one metre and weights samples by length. A nearby
parallel or grade-separated road can be a match. This measures agreement with the source in plan.
Check junctions, signs, street names and travel direction separately before using a route for exams.

The builder prefers Hessen LoD2 geometry. An OSM footprint fills a gap if overlap is at most 2%
and at most 0.5 m². Height comparisons use the highest roof vertex when both footprints overlap
by at least 70% of their own areas. A building may have multiple LoD2 parts. Differences between
the sources include roof shape and acquisition dates.

Road clearance uses the simulation's offset road strips and decimetre-rounded ground footprints.
It does not cover the full swept vehicle path, every junction patch or every street prop. At a
conflict the builder cuts back the ground floor, preserving tall upper floors over a 4.8 m opening
where possible. This is a simulation clearance, not a surveyed passage height. Narrow or low parts
can be omitted. The builder checks the result again and records any unresolved conflicts. A separate
pavement pass excludes obstructed intervals from ambient walker routes.

### Offenbach road markings

The city build matches OSM ways to the simplified graph every two metres, checking street name, level, one-way direction, heading and a four-metre distance threshold. Each markings row stores the edge index, source way ID, start and end in ten-thousandths of edge length, divider setting and the two directions of lane arrows. The layout reverses the lane order once to put the rightmost lane first. Routing and examiner logic keep their own turn data.

The renderer respects tagged unmarked sections and skips unknown arrow types, missing directions and inconsistent lane counts. Arrow locations and repetition are estimates within each matched interval. The turn tags describe lane indications, which may come from signs. They do not establish the precise location of paint. Roads without divider data retain the simulator's default line treatment.

The same builder runs for new districts. `bus:lanes` and `psv:lanes` with explicit designation or a bus permission paired with vehicle exclusion supply reserved slots. A stop, a count alone or a shared vehicle permission is insufficient. The optional final two fields encode separators between adjacent lanes in source order. A dot allows dashes, a vertical bar indicates a solid line inferred from two-sided change restrictions, and B marks a bus boundary. The renderer keeps dash spacing continuous across source intervals and positions each row of arrows on a common road tangent.

`e.nl` describes physical slots. `e.carSlots` maps each usable car lane to a physical index starting from the right, preserving the offsets used in routing, lane detection and turn approaches. The layout requires a consistent reservation over at least 60% of the edge. Restoring a missing one-way lane requires 80% coverage and a matching full turn array. These thresholds deliberately omit ambiguous transitions. BUS legends indicate mapped transit lanes, with estimated spacing. They do not model bus timetables.

For a reproducibility check, run `node tools/build_city.js --out=/tmp/offenbach-check.json` with the same OSM and sign caches and compare the result to the shipped graph. Run `node --test test/unit/city-markings.test.js test/unit/multilane.test.js` to check geometry and car paths. The local street preview accepts `?town=offenbach&city=1&route=exam&seed=7&nointro&street&activity=signal&spot=44` for the Waldstraße approach in this snapshot.

### Exam route and time budget

`EXAM` in `js/core/exam-route.js` is the one time budget of the mock exam: at most 30 minutes (`EXAM.max`). `EXAM.country` and `EXAM.autobahn` hold the planned length of the two kinds of route. The planner and the examiner both read it, and both estimate time with `planSeconds`: driving time per street, a waiting time for each kind of junction and turn, and a usual time per task. The waiting times were measured on demonstration drives. A new kind of junction or task needs its time there.

`planExam` first draws the kind of route from the seed. In Offenbach four in ten exams (`EXAM.autobahnShare`) take the A 3. The way there is about 13 minutes long and already includes a country road, so these routes resemble each other more than the rest. All others visit the district drawn in `cityPlan`, before or after a country road, if the time allows. A draft also has the emergency stop, sometimes turning round, optional sights and a last task. The first draft is taken that fits the time and has enough 30 zone (`EXAM.zone`) and 50 km/h streets (`town`). Every step carries its `leg` and `kind`. If no draft fits, `buildMap` tries another town. The city-only mode (an address without `route=exam`) has no Autobahn. The Frankfurt districts have no Autobahn that can be driven in full, so their route takes the roads the district offers. `node tools/city_routes.js exam 1-40` prints the routes and how much two of them share.

`js/sim/exam-clock.js` compares the drive with the plan after every junction. A driver who is late first loses the optional sights, then gets a nearer last task, then loses turning round, the emergency stop and the country road. A country road already driven on another way counts, so the planned one is left out first. If the last task no longer fits, the examiner asks for a safe stop. The report names what was left out. `test/integration/city-exam-1.test.js` (with `-2` and `-late`) drives whole exams and checks what was reached.

### Exam cues and replay verification

The examiner times directions in seconds, not in metres. `callDistance` in `js/sim/lane-call.js` asks how far the car gets in `CALL.seconds` (a little more above 50 km/h) with the speed it has and the acceleration it shows (`EX.pace`), and never calls later than `CALL.floor` metres before the junction. A standing car gets nowhere, so a queue delays the call by itself. After a junction or another sentence the examiner waits a moment (`resting`) unless the next turn is close.

Lanes come from `js/core/lane-choice.js`: which lanes the arrows allow for a connection, which lane a car is in after a turn, and the last place where a calm change is still possible before the divider gets solid. The planner, the examiner, the hints and the judgement all use it, so they cannot disagree. `laneNeed` finds the first junction ahead that needs another lane, and `laneDue` decides who speaks: with one lane to change, arrows on the road and enough time it is the learner's task and the turn is only called a little earlier; otherwise the examiner asks for the lane first, together with the turn if both are due. `followUp` adds the lane to a turn that is followed at once by one from another lane. `EX.laneWish` tells the direction card that the lane is still open.

A lane change is hurried when a car pulling away from the last turn, or from a junction it had to cross in another lane, has less than `UNHURRIED` seconds until its last safe start. The route planner adds `RUSHED_S` to such a link and prefers a draft without one (`countRushed`), and free drives avoid it in `chooseWay`. `test/unit/lane-call.test.js` checks the calls and that planned routes have no hurried lane change. A direction or lane call that came too late for the learner to act on is not judged (`IND_TIME.called`, `IND_TIME.missed`, `unfairOut`).

The examiner checks the next connection before giving a direction. A straight route followed by a nearby turn can use the next available turn cue if the first junction has no legal car exit on that side. A valid earlier exit on that side delays the cue until the driver passes it. A long turn pocket adds preparation distance before the taper. Sign awareness is still assessed independently of the voice recording. Projected tyre paths default on in exams. A saved opt-out remains in effect and the practice HUD stays hidden.

The three city reference drives were refreshed after the physical lane offsets, converging traffic and reverse parking approach changed. Each reached the end of its route. Seed 2 retained its existing minor lateral clearance fault on q3108. Seeds 1 and 3 had no scored faults. The missed AS 53 detour has a separate full-route test in `test/unit/cityedge.test.js`.

### Citywide facade data

For Offenbach, use an OpenStreetMap Overpass JSON extract with full way geometry. The query for the December 2026 snapshot was

```overpass
[out:json][timeout:75];
rel(62695);map_to_area->.of;
way(area.of)["building"][~"^building:(levels|colour|material)$"~"."];
out geom;
```

Pass the saved file to `node tools/build_city_buildings.js --facades=buildings.json` during a full rebuild. To update the existing tiles with the same cached Hessen archives and OSM boundary, run `node tools/city_facades.js buildings.json`. Both paths use the survey geometry and the graph's coordinate transform. The matcher requires at least 70% coverage of the mapped footprint and 80% of a survey part. Multiple competing matches leave the part untagged. Unmatched OSM buildings are excluded. The renderer checks storey heights before applying the count. Only mapped levels and colours are imported. Other finishes are estimates.

The upper bits of each variable-length flag hold a shared style seed derived from the survey parent ID for multipart structures. The seed is for visual consistency only. The lower 32 bits retain the road flag, levels and colour. The counts in `index.json` under `buildings.facades` describe tagged parts, including parts that may be culled or fail the height check. Reuse the same input snapshots to reproduce a build.
