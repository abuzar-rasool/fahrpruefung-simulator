# Code conventions

The code has no comments. This page holds what names alone cannot say: units, coordinates, shared state, words for road parts, and the
rules for faults, texts and tests.

| Checked by | What |
|---|---|
| Prettier (`npm run format`, `npm run lint`) | 2 spaces, single quotes, semicolons, trailing commas, lines up to 120 characters |
| TypeScript (`npm run typecheck`) | types of the game code; browser names are in `types/globals.d.ts`, helper types in `.d.ts` files beside their module |
| ESLint (`npm run lint`) | no comments, no unused code, `const` where possible, one variable for each declaration, `===` |
| `test/unit/conventions.test.js` | no comments in Python, shell, workflow files, pages and generated data; scripted browsers are silent |
| Review | everything else on this page |

## Format and language

- ES modules with **named exports only**. One file, one job.
- `const` by default, `let` only when the value changes, never `var`.
- Arrow functions for small helpers, `function` for the named steps of a module.
- Return early instead of nesting `if`. Keep functions so short that the name says everything.

## No comments in code

Comments become wrong when the code changes. So put an explanation where people review it:

| What you want to explain | Where it goes |
|---|---|
| What the code does | a clear name; split the function until each part has one |
| Why it is like this | the commit message and the pull request |
| How the parts fit together | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Which traffic rule the examiner checks | the fault text (with the StVO paragraph) and its tip in `js/ui/tips.js` |
| A difficult case that must keep working | a test whose name is a sentence |

## Names

- Whole words for local things: `distance`, `speed`, `pedestrians`. The short names below are used everywhere; invent no new ones.
- German traffic terms stay German where the test uses them: `Einordnen`, `Vorfahrt`, `Grundfahraufgabe`, `Schulterblick`. Everything
  else is English.
- Module state objects are in capital letters (`MAP`, `TR`, `EX`, `P`, `AP`, `SIM`, `W3`). They are the only shared state that changes.
  Pass everything else in.
- Booleans are statements: `inBay`, `passed`, `revDone`, not `flag2`.

### Shared state

| Name | Module | What it holds |
|---|---|---|
| `SIM` | `core/state.js` | Game state and the player's settings (`SIM.opt`), weather and time of day (`SIM.env`) |
| `MAP` | `core/map.js` | The town: `nodes`, `edges`, `edgeList`, `nodeList`, the exam `route`, `role` (start, parking, tasks), `style` |
| `TR` | `sim/traffic.js` | Other road users: `veh` (cars and bikes), `peds`, `parked`, the bus, the train, `hold` |
| `P` | `sim/player.js` | The player's car |
| `EX` | `sim/examiner.js` | The examiner: `plan` (route steps left), `task`, `faults`, `look` (last glances), timers |
| `AP` | `sim/autopilot.js` | The demonstration driver |
| `W3` | `render/world.js` | The 3D world built for the town (render layer only) |

### Words for road parts

| Name | Meaning |
|---|---|
| node `n` | A junction (types `rvl` right before left, `prio`, `light`, `roundabout`, `pass`, `portal`, `deadend`, `rampend`) |
| edge `e` | The road between two nodes `e.na` and `e.nb`; `e.kind` is `main`, `town`, `zone`, `land` or `ramp` |
| lane index `idx`, `dir` | `0` travels from `na` to `nb`, `1` from `nb` to `na` |
| `e.lane[idx]` | The lane's centre line as a `Poly`, in its direction of travel |
| `e.core` | The edge's own stretch between the two junction mouths; `e.trimA`, `e.trimB` are the cut-off lengths |
| `e.hw`, `e.lw`, `e.sw`, `e.cs` | Half width of the carriageway, lane width, pavement width, centre strip width (metres) |
| arm `a` | One road at a node, seen from the node: `a.e`, `a.inIdx` (lane into the node), `a.outIdx` (lane out of it) |
| connection `c` | A path through a node: `c.in`, `c.out`, `c.turn` (`left`, `right`, `straight`), `c.poly`; `c.appr` is the left-turn lane leading to it |
| `n.connMap[e.id]` | All connections that start on edge `e` |
| `e.tl[idx]` | Left-turn lane before the node at the end of lane `idx` (`len`, `taper`) |
| `e.lowered` | Lowered kerbs of the edge: `{ s0, s1, side, kind, h }`, `kind` is `drive`, `ped`, `zebra` or `bike`; anywhere else the kerb is high (`KERB.high`, 13 cm) |
| drive `d` | A driveway in `MAP.drives` and `e.drives`: `s`, `side`, `w`, the point `x`, `z` on the kerb and the heading `h` into it |
| step `st` | One route step `{ node, out }`: leave `node` on edge `out`; `task` and `site` for basic tasks |

### The player's car `P`

| Name | Meaning |
|---|---|
| `x`, `z`, `h` | Position of the car's centre and heading |
| `v`, `sv` | Speed (always ≥ 0) and signed speed (negative when reversing), m/s |
| `e`, `dir`, `es`, `lat` | Edge the car is on, its lane index, arc length along the edge, sideways offset (right positive) |
| `jx` | The junction the car is in, or `null` |
| `apNode`, `apDist`, `apConn` | The next junction, the distance from the front bumper to its mouth, the likely path through it |
| `inTL` | The car is in the left-turn lane |
| `ind` | Indicator: `-1` left, `0` off, `1` right |

## Units and geometry

- The simulation uses **metres, seconds, metres per second and radians**. Convert only at the edges, with `kmh(v)` and `ms(kmh)` from
  `core/util.js`. Players see km/h.
- The ground is the **x–z plane**; `y` is up.
- A heading `h` is `Math.atan2(dz, dx)` of the direction of travel. Use `wrapPi` for differences of angles.
- **Right of a direction** `(dx, dz)` is `(-dz, dx)`. Offsets are positive to the right everywhere (`Poly.project(...).d`, `P.lat`, the
  `side` of bays and stops).
- `Poly` is the type for lines: `at(s)` gives the point and direction at length `s`, `project(x, z)` gives `{ s, d, dist }`. Do not pass
  lists of points.

## Randomness

- The simulation uses `RNG()` from `core/util.js`, never `Math.random`. Tests set it with `setRng(mulberry32(seed))`.
- The town number alone decides the town and the route. The same number gives the same result in one build, but not always in the next.

## Faults, praise and texts

- A fault is `exFault(code, severity, category, german, english, cooldownSeconds)`.
  - `code`: short and stable. Tips, report and tests use it (`kerb`, `pedturn`, `einordnen`).
  - `severity`: `0` praise or note, `1` minor, `2` serious, `3` ends the test.
  - `category`: the five areas of the official test: `VB` observation, `FP` vehicle positioning, `GA` speed, `KO` communication,
    `FB` vehicle control and basic tasks.
  - The German text names the rule (StVO §, FeV, Fahraufgabenkatalog).
- `exPraise(code, german, english)` is for good driving. `exSay(german, english, icon)` is what the examiner says.
- A fault that happens often has a tip in `js/ui/tips.js`.
- **Every text for players is in German and in English,** in simple words. The player sees one of them (`SIM.opt.lang`).
  - HTML: `<span class="de">` and `<span class="en">`. Options in a `<select>`: `data-de` and `data-en`.
  - Code (`js/ui/dom.js`): `bi(de, en)` for HTML, `tx(de, en)` for text and attributes, `pick('Deutsch · English')` for one string.
- **Never write a key letter into a text.** Players change their keys. Use `keyLabel(code)` (`js/ui/settings.js`) with the binding from
  `INPUT.map`. Below the UI layer write `({shL})`; `withKeys(text)` (`js/ui/lesson-run.js`) fills it in.

## Colours and logo

- Colours of the interface are CSS variables in `css/theme.css`. Never use a hex value elsewhere. Road signs and the screens in the car
  are the exception.
- Add a new pair of text colours to `PAIRS` in `test/unit/brand.test.js`. It fails below WCAG AA contrast.
- The logo is in `public/brand/`. Change the SVG files, then run `npm run brand`.

## Documents and release notes

Write so that a learner understands it at once (ASD-STE100 style).

- One idea in a sentence, at most 20 words. Use everyday words and the active voice.
- Use one word for one thing. Say each thing once.
- The CHANGELOG has one line for each change: a short bold title, then at most 25 words. Say what the player gets.
- Leave out causes, street names and measurements. They belong in the issue or the pull request.
- When you change a document, cut what is not needed.

## Layers

`core` → `sim` → `input` → `render`, `audio`, `ui` → `app`. A module imports only from its own layer and the layers before it. Details and
the check: [ARCHITECTURE.md](ARCHITECTURE.md#layers).

## Tests

- Use `node:test` and `node:assert/strict`, no test framework.
- A test name is a sentence that a driver understands: `'turning left from the straight-on lane is a wrong-lane fault'`.
- Drive the simulation in steps (`exStep`, `driveStep`, `trafficStep` with `1 / 60` s), never in real time.
- Use the helpers in `test/helpers/` (`town`, `exam`, `emptyTraffic`, `openGame`); do not build state by hand.
- Scripted browsers are silent: `--mute-audio` for every `chromium.launch`, and `mute` in the address
  (`?town=offenbach&city=1&mute`).
- Every fault of the examiner has a scene in `test/helpers/examiner-scenes.js`: a careful driver gets no fault, a driver
  who makes one mistake gets exactly that fault. A new fault code without a scene fails `examiner-scenes.test.js`.

## Safety and generated files

- No inline scripts. A new script or connection host needs a deliberate change of the Content Security Policy in `index.html` or
  `drive.html`.
- Text from outside (saved settings, the address) goes through `escHtml` before it becomes HTML.
- Never edit generated files: most of `js/data/`, `public/towns/*/v1/` and `test/fingerprints/city-drives.json`. Change the script in
  `tools/` and run it again. [Hard rules 7 and 8](../AGENTS.md#hard-rules) list the exceptions and say when the stored drives may change.
- List a new `localStorage` key or statistics event in `privacy.html`, in both languages.
