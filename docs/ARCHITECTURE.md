# Architecture

Fahrprüfung Simulator is a static web page: plain ES modules with three.js from npm, built by Vite (`npm run build`)
and served by the Vite dev server while developing (`npm start`); no framework. The code has no comments (see [CONVENTIONS.md](CONVENTIONS.md#no-comments-in-code)):
this document, the tests and the commit history explain it. `index.html` loads `js/app/main.js`; every other file is reached through imports.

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
| ui | `js/ui/` | Screens: menu, settings, heads-up display, report, head-tracking setup, town number | the app layer |
| app | `js/app/` | Start-up (`boot`), the game loop (`frame`, `step`), starting a drive, keyboard shortcuts | — |
| data | `js/data/` | Generated data: 3D models, textures, the voice table (made by the scripts in `tools/`) | everything (no imports) |
| dev | `js/dev/` | Developer tools: the live drive log (`?live`) and test access (`?debug`, automated tests) | — (never imported by the game) |

The **simulation runs without a browser.** `core`, `sim` and `input` import nothing from `render`, `ui` or `app`, so the
tests import them in Node directly, and a whole exam can run headless (`test/integration/demo-drive.test.js`).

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
  `fault`, `examEnd`, `menu`. Optional parts follow the drive this way (the live log); a failing listener never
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
- **A new setting:** add the default to `SIM.opt` in `js/core/state.js` and the control in `js/ui/settings.js`.

## Tests

| Command | What | Where |
|---|---|---|
| `npm test` | Logic: town generator and route, right of way and signals, examiner rules, traffic, car physics, head tracking (virtual head), 3 full demo exams | `test/unit/`, `test/integration/` |
| `npm run test:e2e` | The real page in headless Chrome: modes, report, smooth demo, privacy, security | `test/e2e/` |
| `npm run test:bot` | The test bot drives 10 full exams in the page | `tools/botdrive.js`, `tools/testbot.js` |
| `node tools/ht_e2e.js full <video>` | Head-tracking setup with a camera video as fake webcam | `tools/ht-recordings/` |

`js/dev/debug.js` makes the module exports available as window names (`EX`, `step()` …) for automated tests and
with `?debug`, so tests and the browser console can reach the game.

## Layer check

```
grep -rn "^import" js/core js/sim       # must show only core/ and sim/ (and input/ is not allowed here)
grep -rn "^import" js/ui js/render js/audio | grep "/app/"   # must be empty
```
