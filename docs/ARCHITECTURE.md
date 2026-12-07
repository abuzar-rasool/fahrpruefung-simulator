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
| sim | `js/sim/` | The simulation: the player's car (`P`), AI traffic (`TR`), the examiner (`EX`), the demonstration driver (`AP`), right-of-way situations (`situations.js`), the basic tasks at a junction (`basictasks.js`), one drive step (`drive.js`) | DOM, three.js, input devices |
| input | `js/input/` | Keyboard and gamepad (`controls.js`), head tracking (`headtrack.js`), where the driver looks (`look.js`) | rendering, screens |
| render | `js/render/` | three.js: the town (`world.js`), the scenery (`scenery.js`), light and weather (`env.js`), the cockpit, the camera (`view.js`) | screens |
| audio | `js/audio/` | Engine and effects, the examiner's voice | screens |
| ui | `js/ui/` | Screens: loading gate, menu, pause, settings and help (`screens.js`), first-visit setup and camera gate (`onboard.js`), heads-up display, report, route settings | the app layer |
| app | `js/app/` | Start-up (`boot`), the game loop (`frame`, `step`), starting a drive, keyboard shortcuts | — |
| data | `js/data/` | Generated data: 3D models, textures, the voice table (made by the scripts in `tools/`) | everything (no imports) |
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

## How the layers talk upwards

Lower layers never import higher ones. When they need to reach up, they use one of three small mechanisms:

- **Callbacks on the state object.** The examiner calls `EX.onSay`, `EX.onFault` and `EX.onFinish`; the app sets
  them in `startDrive` to the heads-up display and the report.
- **Registered hooks.** Traffic needs to know where parked cars may stand, which only the 3D scenery knows; the
  scenery registers `setKerbCheck(kerbBlocked)` when it loads. Headless, there is no check.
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
- **A new real town:** add it to `TOWNS` in `tools/build_towns.js` (test-centre position and a box around it in
  metres) and run `node tools/build_towns.js <id>`. The tool fetches the streets from OpenStreetMap, simplifies the
  graph until every lane can be driven in both directions of travel, and writes `js/data/towns.js`. In
  `js/core/map.js`, `realLayout` turns it into nodes and edges (`easeBends` rounds corners that are tighter than a
  car can follow), puts the start next to the test centre, links the northernmost exit to the same Landstraße and
  Autobahn as the generated towns, and then reuses the priority rules and `genRoute`. `test/unit/realtown.test.js` checks every new town.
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
- **A new setting:** add the default to `SIM.opt` in `js/core/state.js` and the control in `js/ui/settings.js`.

## Tests

| Command | What | Where |
|---|---|---|
| `npm test` | Logic: town generator and route, right of way and signals, examiner rules, traffic, car physics, head tracking (virtual head), 3 full demo exams | `test/unit/`, `test/integration/` |
| `npm run test:e2e` | The real page in headless Chrome: modes, report, smooth demo, privacy, security | `test/e2e/` |
| `npm run test:bot` | The test bot drives 10 full exams in the page | `tools/botdrive.js`, `tools/testbot.js` |
| `npm run test:bot:traps` | The test bot follows the examiner into a closed road and must get the test-ending fault | `tools/botdrive.js`, `tools/testbot.js` |
| `node tools/ht_e2e.js full <video>` | Head-tracking setup with a camera video as fake webcam | `tools/ht-recordings/` |

`js/dev/debug.js` makes the module exports available as window names (`EX`, `step()` …) for automated tests and
with `?debug`, so tests and the browser console can reach the game.

## Layer check

```
grep -rn "^import" js/core js/sim       # must show only core/ and sim/ (and input/ is not allowed here)
grep -rn "^import" js/ui js/render js/audio | grep "/app/"   # must be empty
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
screen and the setup; `?onboard` opens the setup anyway. With `?go=` the loading screen continues by itself.

The town is chosen in the menu (`#town`, `js/ui/seedui.js`, `SIM.opt.townStyle`). A new town needs a fresh page,
because the 3D town is built once at start-up: `newTownGate` shows `#boot` again in its quick form ("Getting your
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
