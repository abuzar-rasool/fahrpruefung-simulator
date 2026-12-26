# Architecture

Glowlane is a static web page: ES modules and three.js, built by Vite, without a framework. The code has
[no comments](CONVENTIONS.md#no-comments-in-code). This page says what you cannot see quickly in the code: how the parts fit together,
why they are like this, and how to add things.

- [Pages](#pages), [Layers](#layers), [Start-up](#start-up), [One frame](#one-frame), [How the layers talk upwards](#how-the-layers-talk-upwards)
- [Adding things](#adding-things)
- [Car and steering](#the-car-and-the-input-device), [Examiner](#the-examiner), [Traffic and situations](#traffic-and-situations)
- [City data](#city-data), [Drawing the city](#drawing-the-city), [Picture quality](#picture-quality)
- [Menus and first visit](#loading-screen-first-visit-and-menus), [Tests](#tests), [Tools for developers](#tools-for-developers)

## Pages

- `index.html` is the start page (`js/site/`, `css/landing.css`). It does not contain the game.
- `drive.html` is the game. It loads `js/app/entry.js`; imports reach everything else.
- `public/landing/start.js` sends old addresses with a town or a route on to `drive.html`.
- A phone never loads the game: `start.js` and `public/boot.js` keep it on the start page (`?phone` turns this off). *Send the link to your
  computer* passes on the drive (`<html data-drive>`).
- The start page counts only visits by phone (`countPhoneVisit`), without cookies or storage. Nothing is counted at `localhost`.

## Layers

Each folder is a layer. A file imports only from its own layer and from the layers **above it in this list**. `render`, `audio` and `ui`
are one group and may import each other, but never `app`. Review and the [layer check](#layer-check) keep this rule.

| Layer | Folder | Job | Must not touch |
|---|---|---|---|
| core | `js/core/` | Shared state (`SIM`, `DT`), math, event bus, town generator, traffic rules, learning progress | DOM, three.js |
| sim | `js/sim/` | The player's car (`P`), traffic (`TR`), examiner (`EX`), demo driver (`AP`), situations, basic tasks, one drive step (`drive.js`) | DOM, three.js, input devices |
| input | `js/input/` | Keyboard and gamepad, head tracking, where the driver looks | rendering, screens |
| render | `js/render/` | three.js: town, streamed city, light and weather, cockpit, camera | the app layer |
| audio | `js/audio/` | Engine, effects, the examiner's voice | the app layer |
| ui | `js/ui/` | Screens, drive display, report, settings, practice list, lessons | the app layer |
| app | `js/app/` | Start-up, the game loop, starting and interrupting a drive, statistics | — |
| data | `js/data/` | Models, textures, voice table, towns and lists; every layer may import it | everything (no imports) |
| dev | `js/dev/` | Developer tools; the game loads them only on request (`?live`, `?debug`, `?street`, automated tests) | — |

**The simulation runs without a browser.** So tests import `core`, `sim` and `input` in Node and drive a whole mock test there
(`test/integration/demo-drive.test.js`).

**Name every field in `js/core/fields.js`.** Streets, junctions, ways over a junction, vehicles and the player's car start with all fields
that they can ever have. Objects of one kind then have one shape, and the browser reads them about twice as fast. Set a field to `undefined`;
do not delete it. `test/unit/fields.test.js` checks this.

## Start-up

```
app/entry.js                       small first file, runs at once
  ├─ download the files that main.js needs and the models, then import('./main.js')
  └─ app/main.js  boot()           settings, statistics, input, town and route
       └─ app/preload.js  preload()
            ├─ models    render/world.js  loadModels()   from assets/models.bin
            ├─ world     render/view.js   init3D(), then the sky pictures
            ├─ shaders   render/view.js   warmUp()    with WebGL: compile every material, then one picture
            ├─ audio     audio/sound.js   voicePrefetch()
            └─ street    render/view.js   warmDriverView() with WebGPU, then completeStreet(), both behind the menu
       then requestAnimationFrame(frame)
```

- `loadProgress` (`app/progress.js`) reports a `fraction` from 0 to 1 that never goes back. `LOAD_WEIGHTS` holds the
  share of each stage, from measured times. There is one bar from the page to the drive. A stage without work gives its share to the next one.
- The progress also goes out as the window event `glowlane:load`, because the loading screen (`public/boot.js`) runs before any game code.
  At the end, `loadDone` sets `<html data-boot="ready">` and sends `glowlane:ready`.
- Every wait has a time limit, and a failing stage is only logged, so the game still starts. Only without a 3D world does it not start.
- **Models and pictures are files, not code.** `node tools/pack_models.js` packs `tools/glb/*.glb` into `assets/models.bin`;
  `render/model-files.js` reads it. `loadPictures()` (`render/surfaces.js`) loads only the pictures that the place uses, and
  `render/env.js` first loads the sky of the first drive.
- **What the driver sees first** is one rule: `warmDriverView()` (`render/view.js`). It draws the view of the driver with the mirrors, one of
  every simple kind of thing (houses, roads, trees, cars, people) and an accident, until nothing is missing. It begins while files still arrive. Then `STREET.state.drivable` is true
  and a drive can start (`whenDrivable()`, `ui/street-wait.js`). With WebGL a drive still waits for everything.
- **The rest comes during the drive.** People, rich trees, street things and other skies register with `STREET.later(load)`
  (`render/street-parts.js`). They load after `drivable`. When all are prepared, `STREET.state.whole` is true. Until then the menu shows the picture
  of the place, and automated tests wait.
- **Simple first, detailed later.** Until `whole`, people, trees and street things have their simple shape, so nobody is missing. Then
  `inDetail()` (`render/late-detail.js`) decides: what the driver already saw changes only from 50 m away.
- **Files that did not change stay in the browser.** `public/sw.js` keeps only files from `assets/`; their names change with their content, so old and
  new files never mix. Pages, maps, voices and statistics always come from the server. When a page of a new version is complete, the files of the old
  version are deleted. The build stops when `assets/` is larger than 40 MB. To switch this off for all players, set `KEEP` in `public/sw.js` to `false` and
  release: the worker then removes itself and its files.
- **One picture makes only a few new shaders** (`patientPipelines()`, `render/patient.js`). An object without its shader is left out and comes in one of
  the next pictures. So a new shader never stops a drive while the street is not whole.
- **Large pictures** come through `pictureTexture()` (`render/pictures.js`). The browser unpacks them beside the game and frees them once they are
  on the graphics card.
- `test/e2e/loading.test.js` limits the size of the first download and finds files that load twice.
- The statistics tell download, town and graphics apart (`loadTimes()`, `app/analytics.js`). Time in a hidden tab stands alone.
- Each `js/data/` file and three.js is a file of its own in the build, so it stays in the browser cache between releases.

## One frame

```
app/main.js  frame(now)
  ├─ input/headtrack.js  htTick()              one camera detection
  ├─ step(DT) × n        fixed 1/60 s steps    app/main.js
  │    ├─ sim/drive.js  driveStep(dt, controls, looks)
  │    │    ├─ sim/player.js    playerStep     or  sim/autopilot.js apStep (demo)
  │    │    ├─ input/look.js    lookStep       → looks for the examiner
  │    │    ├─ sim/traffic.js   trafficStep
  │    │    ├─ sim/examiner.js  exStep         → faults, directions
  │    │    └─ sim/road-feel.js rideStep       → body and tyres, after the car has moved
  │    ├─ sim/accident.js accidentStep   → instead of driveStep during an accident
  │    └─ busEmit('step')                      → dev/livelog.js (only with ?live)
  ├─ ui/hud.js  hudUpdate()
  ├─ audio/sound.js  audioUpdate()
  └─ render/view.js  drawFrame() → render()
```

The screen can be faster than 60 pictures a second. `js/render/motion.js` therefore draws the car and traffic a little ahead, by the time
left in `SIM.acc`. People, the look of the driver and the steering wheel stay between the last two steps. Draw everything that moves with
`leadPose`, `trafficPose` or `driverNow`, never from the raw position. Only the picture uses this, never the simulation.

On a 60 Hz screen each picture gets exactly one step: `pictureClock` (`js/core/picture-clock.js`) ignores small time differences there.

### An accident

The examiner gives the verdict as before and stores who was hit in `EX.crash.impact`. The app then sets `SIM.state` to `accident`, runs
`accidentStep` for about two seconds and opens the page. A crash without `impact` opens the page at once.

- **`js/sim/impact.js`:** the physics of a push on flat ground: mass, speed, turning, friction and the depth of a dent.
- **`js/sim/accident.js`:** the cars in the accident (`ACC.now`), the airbag, the stopped engine. For a person or a cyclist only `dark` is set.
  Each push sends `impact` on the event bus. `endAccident` makes all cars whole and puts parked cars back.
- **`js/render/dents.js`** bends the metal. **`js/render/wrecks.js`** makes a copy of the mesh for a damaged car, one part per picture.
  `practiseCrash` draws everything once at the end of loading, so the first accident does not stop the picture.
- **`js/render/crash-scene.js`:** chips, dust, steam, cracked glass and airbags. **`js/render/knocks.js`:** signs, bins and fences that fall.
- **`js/audio/crash-sounds.js`:** how loud each push is and what it sounds like.

## How the layers talk upwards

Lower layers never import higher ones. They use one of these:

- **Callbacks on the state object.** The examiner calls `EX.onSay`, `EX.onFault` and `EX.onFinish`; `startDrive` sets them.
- **Registered hooks.** The scenery knows where a parked car may stand and gives `setKerbCheck(kerbBlocked)` to the traffic.
- **Driveways.** The scenery places the garages and calls `addDrive` (`core/kerbs.js`) for each, which lowers the kerb. So the kerbs are drawn
  after the scenery. Without a browser there are no driveways; tests add them with `addDrive`.
- **Event bus** (`core/events.js`): `busEmit` and `busOn` with `beforeDrive`, `driveStart`, `keptDriving`, `step`, `fault`, `examEnd`, `menu`, `carPlaced`,
  `loadProgress` and `loaded`. A failing listener never breaks the game.
- **App actions** (`ui/actions.js`): the menu calls `APP.startDrive(mode)`; `app/main.js` fills in `APP`.

## Adding things

- **A city or test centre:** [CITIES.md](CITIES.md) and the guide [add-city](../skills/add-city/SKILL.md).
- **An examiner rule or a spoken sentence:** the guide [add-examiner-rule](../skills/add-examiner-rule/SKILL.md). In `js/sim/examiner.js` find
  the right function first (`roadChecks`, `speedCheck`, `specialChecks`, `onExit` …).
- **A setting:** default in `SIM.opt` (`js/core/state.js`), control in `drive.html` and `js/ui/settings.js`. A new `localStorage` key also goes into
  `privacy.html`.
- **A practice spot:** `discoverSpots` (`js/sim/spots.js`) finds each spot once per town. `js/ui/practice-list.js` lists them, and `jumpToSpot`
  (`js/sim/drive.js`) puts the car there.
- **A guided lesson:** a record in `LESSONS` (`js/data/lessons.js`) names its spot and its goal. `lessonTick` in `js/ui/lesson-run.js` judges the
  goal. `nextAfterDrive` in `js/core/learning.js` chooses the next step with `FAULT_TO_LESSON`.
- **A practice topic:** a record in `TOPICS` (`js/data/topics.js`) and a finder in `js/sim/topic-places.js`. The finder returns every place for it:
  start, plan, edges on the way, finish and what to stage (`stagePlace` in `js/sim/topic-run.js`). `chooseRound` takes up to five places, never the
  last set again. A town needs three different places. Test: `test/integration/topic-drives-*.test.js`.
- **A step of the first drive:** `TASKS` in `js/sim/intro-run.js`; card and prompt in `js/ui/intro-text.js`. The next task starts only when `done`
  is true. See [The first drive](#the-first-drive).
- **A basic task (Grundfahraufgabe):**
  1. Generated towns: `pickBasicTasks` and `genRoute` in `js/core/map.js`. Whole city: `planExam` in `js/core/exam-route.js`, with the usual time in
     `TASK_S`. `completeTasks` (`js/core/exam-tasks.js`) adds what is missing.
  2. The examiner starts it in `routeOnExit` and runs it in `taskStep`. Tasks at a junction are in `js/sim/basictasks.js`, parking in a bay in
     `js/sim/box-task.js`.
  3. Teach it to the demo driver (`js/sim/autopilot.js`) and the test bot (`tools/testbot.js`).
- **A situation at a junction:** a record in `SITUATIONS` (`js/sim/situations.js`) says who comes (`who`, or `null` when the junction does not
  fit), which faults belong to it, and one spoken sentence. See [Traffic and situations](#traffic-and-situations).
- **A street event:** `js/sim/street-events.js`. See [Traffic and situations](#traffic-and-situations).
- **A junction or road feature:** the generator is `js/core/map.js`, the drawing is `js/render/world.js`. For cities it is `js/render/road-works.js`.
- **A house front:** a new row in `FACADES` (`js/render/facades.js`). It costs no texture, material or draw call.
- **A small real town** (Hanau and the old Offenbach; not in the menu): `TOWNS` in `tools/build_towns.js`, then `node tools/build_towns.js <id>`,
  `node tools/build_buildings.js`, a picture, a record in `MORE_PLACES` and a line in `MORE_LINES` (`js/ui/places.js`) and the name in `REAL` (`public/boot.js`).
  `test/unit/townpick.test.js` finds what is missing.

## The car and the input device

There is one car (`js/sim/player.js`). Only the way from the input to the angle of the steering wheel (`P.wheel`) differs:

| Input | Way to `P.wheel` |
|---|---|
| Steering wheel | the angle of the real wheel, 1:1 |
| Stick, touch, mouse | a target angle: full deflection is 5.5 m/s² sideways up to 50 km/h, then less (4.0 at 90 km/h, 2.8 at 130 km/h) |
| Keys | a held key turns the wheel, slower at speed, up to 4.0 m/s². That is below the 4.2 m/s² of the examiner's `lat` fault |

- **Keys need help to drive straight.** A real driver corrects all the time; a key cannot. So a released wheel comes to rest parallel to the lane
  (`laneHeadingForKeySteering`), with at most 0.6 m/s². It uses only the heading, never the position in the lane. It is off below 14 km/h, at more
  than 0.1 rad from the lane, in junctions, bays and basic tasks, on slip roads, beside the road and for all other devices.
- **The wheel stays while the driver looks aside,** only with keys and only in a turn (`js/sim/steady-wheel.js`). While the road is out of view, and
  0.35 s after it, a released wheel does not run back. A held or new key steers as always. It ends after 1.5 s. It is off below 4 km/h, in reverse,
  in basic tasks, and where the lane help steers.
- **Gas and brake keys** build up over time. Shift gives full power or full braking. In an emergency stop the brake key alone brakes fully.
- **A start with speed waits for the player** (`js/sim/ready.js`). The simulation stands still until a pedal or a steering key is pressed.
  Only the Autobahn starts with speed. On a ramp the car stands before the bend (`beforeBend`, `js/sim/topic-places.js`).
- **Tyre paths** show where both front tyres go with the present steering and grip. A key (at first `G`) switches them for each mode.

### The body on its springs

`rideStep` (`js/sim/road-feel.js`) runs after the car has moved. Nothing goes back into position, speed, steering or the examiner, so the
stored drives stay the same.

- `js/sim/suspension.js` is the model: body and four wheels with spring, damper and tyre. `COMPACT` is a small car, `HEAVY` a bus or truck.
- `js/sim/road-feel.js` gives the height of the road at each wheel. `SURFACES` holds the roughness (ISO 8608). The same place always feels the same.
- `js/sim/bumps.js` holds speed bumps from `e.bumps` (`{ kind, s }`) with German sizes (EAE, RASt). Two values are estimates: how far a small car
  climbs on a cushion (5 cm), and the passing speeds.
- A city map names the streets with `cobbles`, `paving` or `poor` road (`e.surface`). `js/core/paving.js` gives a junction the stones of most of
  its streets, for the tyres and for the picture. All other streets are asphalt.
- `P.tyres` tells the sound what each tyre hits.
- `js/render/car-lean.js` moves the picture. The head follows 40 % of the car, and nothing in the calm view (`SIM.opt.carMotion` off, or reduced
  motion in the system). Other vehicles have springs only within 45 m.

### Kerbs

- `planKerbs` (`js/core/kerbs.js`) lowers the kerb at zebras and crossings when the town is built. `kerbAt(e, s, side)` says what the kerb is.
- The car meets the kerb with its four tyres (`js/sim/kerb.js`). `kerbResist` holds a creeping car; `kerbChecks` in the examiner judges.
- A tyre remembers the kind of kerb it went over until it is back on the road. So a car that came up a driveway is not judged for the high kerb
  beside it.
- `cornerCurve` makes each corner kerb once, for the drawing and the car. `cornerFits` gives a tight corner more room: at most 20 cm, up to 2 m along
  a street and 75 cm to the pavement. It uses no random numbers, so routes stay the same. The result is stored in `fits.json`.

## The examiner

### Exam route and time budget

`EXAM` in `js/core/exam-route.js` is the one time budget: at most 30 minutes, planned with 27.5 at most. Planner and examiner
both use `planSeconds`: driving time, a waiting time for each kind of junction, and a usual time for each task. A new kind of junction or task needs its time there.
The driving time counts the slow part before and in a bend. `js/core/bends.js` has these speeds for the planner, the demo drive, cars and buses.

- `planExam` draws the kind of route from the seed. In Offenbach four in ten tests take the A 3 (`EXAM.autobahnShare`). All others visit a part of
  town and, if the time allows, a country road. It takes the first draft that fits the time and has enough 30 zone and 50 km/h streets.
- **Three basic exercises.** `completeTasks` (`js/core/exam-tasks.js`) runs after every planner. It adds emergency stop, turning round or a bay until
  the route has two different ones. The third is parking or reversing at the end (Annex 7 no. 2.1.4.2 FeV).
- **Bays.** `boxPlaces` (`js/core/bays.js`) reads the places from `bays.json`; without the file it finds some by the shape of the streets.
- **Calm start.** `calmStart()` (`js/sim/examiner.js`) is true until 60 seconds after pulling out. Ask it before you stage a situation.
- **Pulling out.** `js/sim/pull-out.js` asks for signal, mirror and shoulder check: at the start, after the emergency stop, after reversing into the
  side street, out of a parallel parking place and from the kerb. `EX.pullOut` says that a check is due and to which side. A stop counts as a stop at
  the kerb only without a reason to wait. Leaving a bay at an angle has its own check in `js/sim/box-task.js`.
- **Keep driving.** `EX.stopped` names the fault that ended a mock test early. `keepDriving()` (`js/sim/drive.js`) keeps the test in `EX.test`,
  empties `EX.faults` and puts the car back on its lane with free road. The mode is then `train`, so nothing changes the result.
- The Frankfurt districts have no complete Autobahn, so their route uses what the area offers.
- `js/sim/exam-clock.js` compares drive and plan after each junction. A late driver first loses optional sights, then gets a nearer last task, then
  loses the country road. The basic exercises go only if even a drive without delays takes too long. If nothing fits, the examiner asks for a safe
  stop. The report names what was left out.
- `TR.keepsFree` names the street of the emergency stop. Nobody turns into it or is placed there until the learner has braked.
- `node tools/city_routes.js exam 1-40` prints routes and how much they share.

### Directions and lanes

- **A sentence must be over `CALL.after` seconds before the turn.** `callDistance` (`js/sim/lane-call.js`) adds the time to say it
  (`spokenSeconds`) and works out how far the car gets. A standing car gets nowhere, so a queue delays the call by itself.
- **If the street after a junction is too short for this, the direction comes before that junction** (`nextAction`), unless the learner could
  turn there by mistake. Two directions come in one sentence when the second one alone would be too late (`urgentAfterJunction`).
- **On a long road** the examiner says "We carry on from here" after `KEEP_ON.after` seconds without a sentence (`keepsOn`), and again
  after `KEEP_ON.again` seconds. It comes in the mock test only, also on the Autobahn,
  and only when no direction, lane change, task or closed road is due in the next `KEEP_ON.clear` seconds.
- **One source for lanes:** `js/core/lane-choice.js`. Planner, examiner, hints and judgement use it, so they cannot disagree.
- `laneDue` decides who names the lane. With one lane to change, arrows on the road and enough time it is the learner's task; otherwise the
  examiner asks for the lane.
- The planner avoids hurried lane changes (`UNHURRIED`, `RUSHED_S`, `countRushed`).
- A call that came too late is never judged (`IND_TIME`, `unfairOut`).

### Shoulder check

- **While driving forwards** faster than 7 km/h, the view turns 105° and comes back by itself after `SHORT_LOOK.seconds` (`js/input/headtrack.js`), also
  when the head or the key stays. 105° shows the whole blind spot; further round, the head-rest hides a part of it.
- **For a new look** the key must be pressed again, or the head must come back to less than 10°. Until the head is in the middle, or turns out again,
  the view stays ahead (`HT.dAhead`).
- **Standing and in reverse** the view stays as long as the head or the key.
- **When the car gets slower than 7 km/h** and the head or the key is still turned from the same look, the view goes to that side again
  (`viewComesAgain`). It then stays until the car is faster than 9 km/h for `SHORT_LOOK.seconds`, so it does not go to and fro while the car
  rolls. It is still the same look (`P.lookAgain`): it gives no second look and does not hold the wheel again.
- The examiner watches the head, not the view: a look lasts as long as the head or the key stays (`HT.dStays`, `P.lookHeld`), at most 8 s. So the
  same looks count as with a view that stays. The demo driver has its own looks (`P.apLook`).

### Looks at junctions

`js/sim/junction-look.js` knows where a driver must look before driving on. `lookSides(conn)` returns the sides from which somebody comes who
goes first. It uses the rules of the traffic (`yieldsTo`). When the front of the car reaches their way, the driver must have looked there in the last
15 seconds and 35 metres. 15 seconds is enough for a look 18 metres before the junction at walking pace.

| Kind (`lookKind`) | Look to | Source |
| --- | --- | --- |
| `right`: no signs | right | § 8 (1) StVO |
| `giveWay`, `stop`: signs 205 and 206 | every side somebody comes from | § 8 (2) StVO; task list 4.1.2.1 |
| `ring`: entering a roundabout | left | § 8 (1a) StVO; task list 5.1.2.1 |
| `bend`: leaving a bending priority road | the side of the priority road | § 9 (3) StVO |
| `leave`: out of a living street or a car park | every side somebody comes from | § 10 StVO; task list 4.4.2.1 |
| green light, priority road, merging | nothing | they go first, or the mirror and shoulder checks apply |

The task list is the official *Fahraufgabenkatalog* for class B. The look for cyclists and pedestrians in a turn (§ 9 (3) StVO) is the shoulder
check (`sh`), so it is not asked for twice.

**A missing look is a hint or a tip, never a fault.** A look counts from the look keys and buttons, the gamepad stick, the turned head or the eyes on the
outside mirror (`js/input/look.js`). None of these proves that the player noticed anybody. Without a camera the game cannot see eyes that move
on a wide screen. `node tools/junction_looks.js [samples] [seeds] [mock tests]` measures wrong hints for careful drivers in all cities.

### Closed roads and sign traps

- `closuresOf(MAP)` (`js/core/closures.js`) chooses streets closed by sign 260 or road works, banned turns, and the junctions where the examiner names a
  closed road (`traps`). It has its own seed, so town and route stay the same, and every junction of the route stays reachable.
- A closure marks connections as `c.closed`. Traffic, situations, new routes and free driving never use them.
- `js/sim/signtrap.js` holds the texts. `routeStep`, `onExit` and `trapWatch` judge. At a trap the late indicator is not judged.
- `TRAPS` holds how often traps come. `npm run test:bot:traps` drives into a closed road on purpose and expects the end of the test.

## Traffic and situations

- **Numbers for city traffic** are in `js/sim/local-traffic.js`: `carsPerKm` (counted cars, else the class of street), `roadPull`, `throughput`, `RIDERS`
  (cyclists) and `serveStops`. A city has one bus at a time; it moves to the next stop ahead.
- **Room beyond a junction.** Every car waits before a junction until there is room for it (`exitFull` in `js/sim/traffic.js`).
- **A car with priority drives on** while the learner can still stop before its way, at every junction and before parked cars. `metresToStop`
  (`js/sim/traffic.js`) works out where the learner will stand: with the braking of this moment, or below 9 km/h with calm braking. The car
  drives on when the learner stands at least 1.2 m from the middle of its way there (`ROLL.beside`), which is 0.3 m beside a car. Else it
  brakes. Roundabouts have their own rule. `node tools/priority_meetings.js [town]` counts how often the others brake, and whether they still
  brake when the learner takes their way.
- **The others guess the way of the learner** from the signal (`updatePlayerNav`). A signal for a lane or fork that the examiner asked for behind
  the junction does not count (`P.asked`, from `askedAhead` in `js/sim/examiner.js`): then the others expect the learner to go straight on until
  the car really turns.
- **A street that splits in two halves.** A car that turns in can touch a car that comes out (`splitPair`). The demo car waits for the others
  there, and the others wait for the learner.
- **A car in a junction that meets the learner** follows both ways with the outline of both cars (`metresToLearner` in `js/sim/traffic.js`).
  It follows the learner for 20 m, but not past the next line. Where both fit, it drives on. If not, it waits where the learner can pass.
  `learnerStopsIn` says whether the learner stops first. A car that goes straight on and can no longer stop in time brakes only when the
  learner is close in front of it (`learnerInFront`): otherwise it would stand in the way of the learner.
- **Oncoming cars in a narrow junction** (`js/sim/side-room.js`). A car that would pass somebody too closely moves to the right (`keepsRight`):
  at most 60 cm, with all wheels 20 cm from the kerb. If this is not enough for a turn of the learner, it waits before the junction
  (`letsLearnerTurn`), where the learner does not touch it (`clearBefore`). If it cannot stop calmly any more, it drives on. Two cars that
  both turn left stay on their lines.
- **Cyclists on the road.** A car overtakes them only when the whole way is clear (`js/sim/overtaking.js`). `rehearse` works out how long the pass
  takes and how far it goes. `mayPass` then checks the room, the lines, the view and everybody who comes. The demo drive uses the same rules.
- **Cyclists on a dashed cycle lane** (advisory lane, `js/sim/cyclist-room.js`) need the same distance as on the road. Cars move aside in their own
  half (`makeRoom`). Where the half is too narrow (`needsWholeStreet`), they stay behind or overtake. Examiner, demo drive and lane help use the
  same numbers.
- **Cyclists against a one-way street** come only in the planned situations `bikeAgainstOneWay` and `bikeOutOfOneWay`, and only where the sign
  allows it (`e.cf`, from the table `bothWays` in `facts.json`). `js/core/counter-lane.js` makes their lane (`counterLane`) and their ways out of
  the street (`counterWays`). Cars, demo drive and lane help keep right for them (`learnerAside`).
- **Trams** drive near the car in every city with tracks. They have their own random numbers, so a city without tracks drives as before.
  - `tramways(MAP, facts)` (`js/core/tramways.js`) makes the lines from `graph.tram`. It moves a line up to 1.6 m, so that a tram stays on its
    side of the street. The game draws the rails on the same lines.
  - `zonesOn` lists where a line meets a lane, and the rule that lets the tram go first. A tram claims a zone only when it is free. Then cars
    wait (`tramHasWay`, `tramGap` in `js/sim/trams.js`).
  - `js/sim/tram-passengers.js` moves the people at a stop, `js/sim/tram-rules.js` judges the learner, `js/render/trams.js` draws.
- **A queue** (`js/sim/jam.js`) is planned once for each drive, out of sight. If the driver first sees it closer than the stopping distance
  (`JAM.lateAt`), there is no fault.
- **Street events** (`js/sim/street-events.js`) happen between junctions. They have their own random numbers, so an event that does not happen
  changes nothing else.
  - A delivery van gives its street an `e.narrow` with `live: true`. Everybody then treats it like a built narrow place.
  - A person who runs to the bus stands on the pavement before the learner can see the stop. They step out only when every vehicle has
    `stoppingRoom`.
  - The demo drive has no van (`streetQuiet`).
- **Traffic situations of a drive.** A mock test brings at most six, for example a car from the right.
  - `js/sim/situation-plan.js` finds the junctions where everybody can start out of sight and still arrive in time (`fairPlaces`). `planRoute`
    chooses from them with the mix `MIX`. The route number decides, so the same route brings the same situations.
  - `js/sim/situation-run.js` opens one when the learner comes near. In free roam it takes a junction ahead (`CHANCE`, `REST`). `RUN.done` says
    how it went: `met`, `missed` or `apart`.
  - `js/sim/meeting.js` works out when the learner arrives and sets the pace of the others. Trained junctions use it, too. When something holds the
    learner up, the others wait where nobody sees them.
  - People at a turn step out only when the learner can still stop. If they must stop or run (`pushedT`), it is a fault. At a light they come only
    where the green lasts long enough for them and the learner.
  - A cyclist at a right turn rides beside the learner or ahead in the same lane (`inOurLane`). Nobody may drive between the learner and a
    cyclist ahead: `leaveToLearner` sends the cars that nobody sees another way. `COMES` says how many mock tests may have a planned cyclist.
  - `recordDrive` (`js/core/learning.js`) keeps how each situation went. `situationNeed` makes a weight from it: what went wrong or never came is
    chosen more often in free roam. The app hands the progress in as `SIM.learned`. The mock test never uses it.
  - `node tools/situation_drives.js <route numbers>` counts what a learner meets in every city. `1-20 places` tries every junction that fits.
- **Surprises** (`js/sim/surprises.js`): a child or a ball from behind a parked car, an opening door, a car ahead that brakes hard, or a person who
  runs to the bus. One of three mock tests has one, and free roam at most one in ten minutes. `calmForSurprise` in `examiner.js` keeps them away
  from exercises, situations and lessons.
- **Trained junctions.** `ways` in `js/data/hotspots.js` says which way the learner goes (`go`, `to`), where the other one comes from (`other`) and how
  many follow. `openScene` (`js/sim/junction-scene.js`) places the others out of sight. `sceneTraffic` sets their pace in each step so that they
  arrive together with the learner. They follow the normal rules. `sceneJudge` gives `met`, `calm`, `missed` or `apart`. The number of earlier
  visits chooses the way; `null` in `VISITS` is a calm visit.
- **Roundabouts.** `ringsOf` (`js/core/roundabouts.js`) finds the ring streets and gives them the right of way. `signalSide` is the one rule for
  the indicator.
- **Free directions.** The examiner plans about 400 m ahead, only on streets that lead back (`openRoads` in `js/core/open-roads.js`).
- **People on the pavement** are only a picture (`js/core/streetlife.js`, `js/render/walkers.js`). People who cross and count for the examiner come from
  the traffic simulation.

### The first drive

- `TASKS` begin as the examiner wants it: signal left, mirror, shoulder check, then go. The car stands at the kerb until all three are done.
- `introStep` finds the car on the line and says in `INTRO.now.cue` what to do now. `goBack` puts a lost car back for another try. The examiner is
  silent (`EX.quiet`) and the traffic is away.
- `pickCalmSpot` chooses a wide, straight street near the start with a left turn at the end. Without such a turn the first drive ends after five
  steps (`withoutTurn`). Without such a street a normal free drive starts.
- Every way out goes through `closeIntro`, so the next drive has traffic again.
- `test/helpers/intro-learner.js` is a beginner who does only what the prompts say. `test/unit/intro-run.test.js` lets it drive in every city.

## City data

A city is the folder `public/towns/<id>/v<version>/`. `npm run city:add` builds all of it ([CITIES.md](CITIES.md)).

| File | What it holds | Reader |
|---|---|---|
| `graph.json` | streets, junctions, lanes, signs, turn bans, cycle lanes, zebras and stops | `js/core/map.js` |
| `index.json`, `t_*.bin` | buildings (LoD2) in tiles of 512 m, shops | `js/core/tiles.js` |
| `cover.bin` | green or paved for each 2.5 m, trees with a known species | `js/core/cover.js` |
| `facts.json` | accidents, stops, crossings, schools, traffic counts, one-way streets open to cyclists | `js/core/facts.js` |
| `fits.json` | kerb corners that are already worked out | `js/core/kerbs.js` |
| `bays.json` | places for parking in a bay | `js/core/bays.js` |
| `houses.json` | only Bavaria: all house outlines, and the towers | `js/core/pavement-houses.js` |
| `shop-names.json` | only Bavaria: shop names with their places | `js/core/shop-match.js` |
| `old-places.json` | only Bavaria: outlines of churches, palaces and other old buildings | `js/render/house-places.js` |

- **Facts change the simulation.** `setCityGraph(graph, facts)` gives them to the town builder, so new facts also change the stored drives. The file has
  a stamp of its graph; a test fails when it is old. A missing file gives empty facts, never an error. The table `scenes` belongs to the junctions in
  `js/data/hotspots.js`.
- **Turn bans.** `turnBans` (`tools/city_turns.js`) tests every turn on the original streets. In `graph.json`, `bans` holds
  `[node, from edge, to edge]` and `noThrough` holds `[edge, lane index]`. `closeMappedTurns` closes them; `closeTraps` closes ways into streets without
  a way out.
- **Signs.** A mapped stop or give-way sign (last value 1 in `msigns.list`) wins over every guess and photo sign.
- **Cycle lanes.** `bikes` lists the streets with a lane, `advisory` the parts with a dashed line (Schutzstreifen): `[edge, start, end, sides]`, in
  1/10000 of the street. `isAdvisory` (`js/core/cycle-lanes.js`) is the one question for drawing and examiner. A lane without a kind counts as a real one.
- **Road lines.** `js/core/road-lines.js` knows every painted line along a street, by the RMS and the StVO. `road-markings.js` only paints what it
  says. `markSolids` writes the solid lengths to `e.solids` when the map is built, so a tile needs only its own street.
- **Solid before a stop line:** the last 20 m, outside town 40 m. It is shorter where a car needs the room to change lanes (`ROOM`).
- **One source for solid lines:** `solidLines(e)`. The painter, the examiner (`js/sim/solid-line.js`, fault `solid`) and the lane choice
  (`solidBefore`) use it, so picture and examiner cannot differ. `openForWays` opens a mapped solid line where a lane must cross it (`e.gaps`).
- **Lines in a junction** are in `js/core/junction-lines.js`: guide lines, joints of a cut street, crossings with traffic lights.
- **Crossings with traffic lights.** `signalCrossings` lists the mapped ones. `markSignalCrossings` gives each one to an arm of a junction
  (`n.crossings`). A junction without a mapped crossing gets one on every arm with a pavement.
  Two crossings never overlap: the junction gets as many as fit. A mapped one may also lie on a one-way street that only leads away. One that does
  not fit is not painted.
- **Zebras and stops.** `placeMappedStops` (`js/core/activities.js`) removes the invented ones and puts the real `streetPoints` on streets that can
  carry them. After a change there, run `node tools/build_city_fits.js write`.

- **Crossings with traffic lights.** `streetFurniture` (`tools/city_crossings.js`) writes the mapped ones to `signalCrossings` (`[x, z]`).
  `markSignalCrossings` (`js/core/signal-crossings.js`) gives each one to an arm of a junction with lights. A junction without any mapped crossing gets
  one on every arm with a pavement.
- **One large map in cells.** [WORLD.md](WORLD.md) says how several cities become one map that loads around the car.

### Offenbach road markings

`tools/city_markings.js` matches OpenStreetMap ways to the graph every two metres by street name, level, direction and distance (4 m).

- `e.nl` counts the lanes on the ground. `e.carSlots` maps each car lane to them, from the right.
- A bus lane needs a clear tag: `bus:lanes` or `psv:lanes`. A stop or a number of lanes is not enough. At least 60 % of the edge must agree.
- Unknown arrows and lane numbers that do not fit are left out on purpose. The exact place of an arrow is an estimate.

### Facade data

`node tools/city_facades.js buildings.json` adds mapped storeys and colours to the tiles. The file is an Overpass extract with full geometry:

```overpass
[out:json][timeout:75];
rel(62695);map_to_area->.of;
way(area.of)["building"][~"^building:(levels|colour|material)$"~"."];
out geom;
```

For a full rebuild use `node tools/build_city_buildings.js --facades=buildings.json`. A match needs 70 % of the mapped outline and 80 % of the survey
part. Unclear matches stay without data. Everything else on a front is an estimate.

## Drawing the city

`js/render/stream.js` draws a city in tiles of 256 m around the camera. `streamInit` starts it, `streamUpdate(camera, dt)` runs once per frame, and
`streamIdle()` says when every wanted tile is there.

- **Buildings.** Workers (`stream-worker.js`) load and mesh them (`stream-mesh.js`, `lod2mesh.js`). Near tiles have full detail from 350 m and keep it
  until 398 m, so they do not flicker. Farther away there is one simple shell per tile. Only near buildings cast shadows.
- **Rivers.** The map has only the outline of the water (`water` in a building tile). `river.js` builds the bed, the banks and the lower
  surface from it, `river-water.js` the waves. They are drawn first. Then a lid at street level that nobody sees hides the ground there, so no
  hole is needed (`RIVER_ORDER`). What stands in the water needs a foot down to the bed, for example houses and piers.
  `decks` in a tile are outlines of bridges. They close the gaps between the roads of a bridge at street level. The water stays whole below.
  An outline without a road is a footbridge. The outline does not say if a railway runs on it.
- **Railings.** `railings.js` puts them on bridges at street level: at the edge of the deck, or at the pavement when the map has no outline. They are
  part of the map tile, because only the tile knows the outlines. `bridges.js` draws the railings of raised bridges and underpasses.
- **Roads** are built on the main thread. `road-works.js` cuts the map into parts, and `road-tiles.js` puts each triangle into one square. All squares
  together are exactly the road built in one piece (`test/unit/road-tiles.test.js`).
- **One draw for each road layer** (`road-sheets.js`): the driver's view shows all squares in range as one mesh per layer, the shared signs too. A square that comes or goes
  changes only its own part of the buffers. The mirrors still draw the near squares one by one.
- **When squares are built** (`square-stream.js`): everything within 564 m while the game loads, up to 900 m in slices of about 1 ms per picture, away
  again beyond 1200 m. After a jump the first picture has every square within 100 m.
- **A new builder** in `W3.squares` has `has(key)` and `*build(key)` with a `yield` after each small step. It returns `[{ name, geometry }]` with a layer
  of `ROAD_LAYERS`. It may have `drop(key)` and `forget()`.
- **No stutter from new materials.** The hidden group `roadSamples` has one small mesh for each road layer, so all materials compile while loading. New
  building materials go into `LOD2_KINDS` for the same reason (`warmTiles`).
- **House fronts** use one material. `facadeLook` chooses the look from the survey hash and the place, so a building is the same on all walls.
  `js/render/facade-shader.js` is translated for both renderers: use only `float`, `vec` and `mat4`, decimal numbers, no `?:`, and assign nothing to a
  parameter.
- **Two renderers.** WebGPU ignores `onBeforeCompile`. Change these pairs together: `ENV_GLSL` in `js/render/env.js` and `js/render/gpu-light.js`;
  `facade-material.js` and `gpu-facades.js`. WebGPU tone-maps the finished picture, so display colours pass through `untone` (`js/render/tone.js`).
- **Ground and skyline.** `ground-cover.js` keeps a window of 2.56 km in one texture. `skyline.js` draws the towers beyond the tiles at their true angle.
- **Signs** are placed once for the whole city (`streetprops.js`), because they make room for each other. Traffic lights and mapped signs come
  first. A sign stands on the right of its driver; `left` is only for the second sign of a pair. The end of a town, 30 zone, traffic-calmed
  area or cycle street hangs on the back of its start sign (`back`). `sign-side.test.js` checks this in every city.
- **Pictures of the signs.** All traffic signs of a map share one picture (`sign-atlas.js`), so no sign can come too late. Street names and names of
  stops do not: `nameBuilder` (`sign-tiles.js`) draws the names of one square into a small picture, together with their plates. It goes away with the
  square. The grey backs of all names use one place in the shared picture.
- **Street lamps** stand on every street that `isLit` (`js/core/town-limits.js`) calls lit: `e.lit` from the map, else in town yes, outside town and on
  the Autobahn no. `streetprops.js` places them on main streets, `streetLamps` in `stream-detail.js` on all others. Mapped lamps come first.
- **Trees** stand at street level. `roomForCrowns` (`stream-detail.js`) leaves out a tree whose crown reaches the road above it, the space of a truck
  there, or the signs beside it. Near and far trees use the same rule. `CROWNS` (`crown.js`) holds the size of each tree model.
- **People and cars** far away use lighter bodies of the same model (`crowd-far.js`, `tools/build_fleet.js`), so nobody changes clothes.

Small real towns use `scenery.js`. The rules for where scenery may stand are in `js/render/placement.js`, so tests can run them without a browser.

## Picture quality

`detectGraphicsTier` (`js/render/visibility.js`) chooses the low tier for weak computers: shorter ranges and simpler materials. During a drive
`pictureLadder` (`js/render/quality.js`, without three.js) finds the slow side before it lowers anything:

| Slow side | Steps, first to last |
|---|---|
| Graphics | resolution down to 0.75 (low tier 0.65), then shadows less often |
| Script | mirrors every second picture, then parked cars, traffic, walkers and small things in a shorter range |
| Neither helps | give every step back and hold an even 30 pictures a second |
| The screen itself (battery saver) | nothing |

- A step is a trial over 1.2 s. What did not help is undone and tried again after 20 s, then later. After about 10 calm seconds one step comes back.
- The hold skips only pictures. The simulation keeps its steps, and `render()` always draws.
- MSAA is not a step: WebGL fixes it with the canvas, and WebGPU would compile everything again.
- `js/render/graphics-clock.js` measures the graphics time. Without a clock the script time decides, and the trial corrects a wrong guess.
- `fahrsimQuality` stores the level for a week for this renderer, chip and window size.
- **Never use `DynamicDrawUsage`:** WebGPU then uploads the whole buffer in every render. Set the update range and `needsUpdate` once per frame.

## Driver's view

`driverView` (`js/render/driver-view.js`) gives seat height, seat position and angle. The angle follows the shape of the window. In `SIM.opt`
these three are `null` until the player moves the slider, so a new default reaches everybody who never chose a value. A shoulder check always
looks from `CAR.eye`: with the seat further back, the door pillar would hide a cyclist.

## Loading screen, first visit and menus

- **Loading screen.** `public/boot.js` is a classic script, so it runs before any module. It keeps its own list of names (`REAL`). The picture
  `public/brand/place-<id>.webp` is the first camera view of the menu, so it fades into nearly the same live view.
- **First visit:** the question about statistics (`#consent`), then the home screen with the first drive.
- **First mock test:** `hintsFirst` in the learning progress is true for a new player. It switches *With hints* on and makes the mock test with hints
  the next step after the first drive. The first mock test sets it to false.
- **The camera is an extra.** The keys are the normal way, and nothing asks for the camera. A quiet line in the menu, the settings and the help open the
  setup. `camInUse` (`js/ui/camrules.js`) is true only when the setup is done. Then the line is gone, the head looks and the look keys rest. In a mock
  test the drive waits when the camera does not see the face.
- **Automated tests,** `?nointro` and `?debug` skip the loading screen and keep the look keys (`?onboard` turns this off).
- **Another town needs a new page,** because the 3D town is built once. `pinTown` keeps the present town, and `goToPlace` loads the page of the new one.
  `&go=<mode>` starts the drive by itself, `&place=<id>` or `&at=<x>_<z>` (metres in that map) says where.
- **Behind the menu** the demo driver drives without the examiner's callbacks. `js/render/attract.js` moves the camera. The menu has its own picture
  ladder and never changes what the drives have learned.
- **One layout** for all menus: `.stage` in `css/stage.css`. `js/ui/dialog.js` keeps the focus in the top screen. Colours are in `css/theme.css`, the drive
  display in `css/ui.css`.
- **Start screen** (`js/ui/start-screen.js`, `#start`): free roam and the mock test begin here. The city button of the menu
  (`#bTown`) opens only step 1 and comes back to the menu. Its steps are:
  1. `city`: the map of Germany (`germany-map.js`), a search (`city-search.js`) and the list, always with the same choice. A missing town can be
     requested (`city-request.js`), only when statistics are allowed.
  2. `centre`: only for the mock test in a city with several test centres. The map shades the area of the tests (`js/data/exam-areas.js`, made by
     `tools/build_exam_areas.js`), never a route.
  3. `street`: only for free roam, and never needed. A calm place, or the last stop (`last-stop.js`), is already chosen.
- **A place is a starting point, not a map.** `js/data/places.js` lists cities and places. `pack` names the map with its streets. `area-map.js` puts the
  maps of one city on one picture and finds the street next to a place. An area with `connected: true` uses its joined map instead
  ([WORLD.md](WORLD.md), `js/core/place-maps.js`). Texts never name a city: names come from the list.
- **Names on the map** come from the map data (`map-names.js`): districts, well-known places, streets. `spot-map.js` writes the important ones first and
  never one over another.
- **Every test centre marks itself.** `testStarts()` (`js/sim/place-spots.js`) gives the start for each place with `testCentre: true`.
  `test-mark.js` draws a light on the ground, and `test-here.js` starts the test when the car stands there. A new centre needs no code.
- **The drive display** (`js/ui/hud.js`) shows each fact once: one direction card, one line for the next action, the speed, one fault card. It writes
  only what changed. `js/ui/lookneed.js` asks the examiner's own `mirrorOk` and `shJudge`, so a hint and a fault cannot disagree.
- **Sounds.** `js/audio/clips.js` loads the recordings at the first drive. Each has a synthetic replacement, except rain and town ambience. They get quieter
  while the examiner speaks.
- **Car and traffic sounds.** They are calculated in the browser, not downloaded. `loadCarSound` in `js/audio/sound.js` starts this at the first drive.
  If it fails, the simple engine plays.
  - `engine-synth.js` makes the engines (`ENGINES`), `effect-synth.js` the roads (`TEXTURES`) and single sounds (`EFFECTS`), in `sound-worker.js`.
  - `own-car.js` plays your car. A new road surface is a row in `TEXTURES`, a row in `SURFACE_LEVEL` and its name in `GROUNDS`.
  - `traffic-voices.js` plays the six loudest vehicles near you (three on weak computers). `KINDS` has a row for each kind of vehicle.
  - `impact(strength, material, from)` in `sound.js` plays a crash with `car`, `metal`, `wall` or `glass`. The strength is 0 to 1.
  - All of this goes into `audio.quiet`, which gets quieter while the examiner speaks.
  - `audioUpdate` plays your own car in every picture. The other cars and the town take turns, each about 30 times a second.

## Tests

The commands are in [CONTRIBUTING.md](../CONTRIBUTING.md#tests). Where things are:

| Folder or file | What |
|---|---|
| `test/unit/`, `test/integration/` | logic, without a browser |
| `test/e2e/` | the real page in headless Chrome |
| `tools/botdrive.js`, `tools/testbot.js` | the test bot (`BOT_ROUTE=exam` for the full route, `BOT_TOWN=auto` for a generated town) |
| `tools/fingerprint.js`, `test/fingerprints/city-drives.json` | the three stored city drives: position each second, every fault |
| `tools/fidelity.js`, `test/fidelity/` | the Offenbach map against its sources |
| `tools/ht_e2e.js`, `tools/ht-recordings/` | head tracking with a recorded video as webcam |

### Scenes for the examiner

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
- `meetings.js` lets the learner meet a car with priority at many arrival times and compares it with a drive without the learner.
- `also` names faults that come with the mistake.

`js/dev/debug.js` makes the modules available in the browser console with `?debug`. The generated towns and the small towns are hidden and have no
stored drives.

## Layer check

Each line must print nothing.

```
grep -rhoE "(from|import) '[^']+'" js/core | grep -vE "'\./|'\.\./data/"
grep -rhoE "(from|import) '[^']+'" js/sim | grep -vE "'\./|'\.\./(core|data)/"
grep -rhoE "(from|import) '[^']+'" js/input | grep -vE "'\./|'\.\./(core|sim|data)/"
grep -rnoE "(from|import) '[^']+'" js/ui js/render js/audio | grep "/app/"
grep -rnE "Math\.random|Date\.now|performance\.now" js/sim
```

In `js/core/` only three places may use chance or the clock: `seedFromSearch`, `conditions.js` and the build time in `buildMap`.

## Tools for developers

### Preview of any place

```bash
npm run city:generate -- offenbach-zentrum --center=50.1046,8.7645 --state=DE-HE --radius=700
```

Then run `npm start` and open the address that is printed, on port 8765. The preview stays in `dev/generated/` and never enters the menu.

- Use the id of a record in `tools/cities.json` without `--center` to preview that city.
- `--offline` uses only files that are already there. `--lod2-bulk="<area/archive>"` adds the official buildings; without it heights come from
  OpenStreetMap or are estimates.
- Set `GLOWLANE_OVERPASS` to your own server for large areas.
- The same input gives the same files: compare the SHA-256 in `report.json`.
- `/dev/validation.html?district=<id>` lists places where roads and buildings do not fit. It compares only the plan. Check junctions, signs and directions
  yourself.
- If a building stands in the road, the builder cuts back its ground floor or leaves out small parts. This is room for the game, not a survey.

### Look at things

- **A street** (only with `npm start`): `/drive.html?town=offenbach&city=1&route=exam&seed=7&nointro&mute&time=tag&weather=klar&street`. Add
  `activity=street|crossing|cycle|bus|signal` and `spot=<number>`. Keys 1 to 4 choose day, sunset, night and rain.
- **A model:** `/dev/models.html#leon`. It also opens your own GLB files.
- **The city without the game:** `dev/city.html`. Measure it with `node tools/citybench.js`; the game with `node tools/citybench.js game-bench`.
- **Slower than the last release?** `npm run test:speed` builds both versions and lets them take turns on your computer: start, driving, even
  movement, and the mirrors on a slow computer. Close other programs first. `-- even visible` opens a window: only there you see how
  unevenly the game moves on a real screen. `-- drive` measures only one part, `-- against=<tag, commit or dist folder>` takes
  another version. It needs a real graphics card, so it does not run on GitHub. The limits are in `LIMITS` (`tools/speed_test.js`).

### Build models again

Sources and licences are in [CREDITS.md](CREDITS.md).

| What | Command |
|---|---|
| Tevy models | put the files as `<slug>.glb` into a folder, then `node tools/pack_street_assets.js <folder>` (needs ffmpeg, cwebp) |
| Innerscene people | `python3 tools/build_people.py <folder>` (needs gltfpack 1.3, cwebp) |
| Cockpit, own cars, trees, street furniture | Blender with `tools/build_models.py`, `build_traffic.py` or `build_props.py`, then `node tools/pack_models.js` (needs cwebp) |
| Plant | Blender: `--background --disable-autoexec --python tools/build_planter.py -- path/to/plant.gltf`, then `node tools/pack_models.js` |
| Rocketbox people | `blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P tools/build_rocketbox.py -- <folder>`, then `node tools/build_crowd.js` |
| Cars at three distances | `node tools/build_fleet.js` |
| Shops in Offenbach | `node tools/build_city_buildings.js --shops-only --cached-ground` |
