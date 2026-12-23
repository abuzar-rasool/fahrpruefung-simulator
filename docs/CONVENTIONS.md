# Code conventions

How the code of Fahrprüfung Simulator is written. The code has no comments, so this page holds what a reader needs to
know that names alone cannot say: units, coordinates, the shared state, the words used for road parts, and the rules
for faults, texts and tests. Tools check most of it; the rest is checked in review.

| Checked by | What |
|---|---|
| Prettier (`npm run format`, `npm run lint`) | Layout: 2 spaces, single quotes, semicolons, trailing commas, lines up to 120 characters |
| TypeScript (`npm run typecheck`) | Types of all game code, inferred from the JavaScript; browser-only names are declared in `types/globals.d.ts`, helper types in `.d.ts` files next to their module |
| ESLint (`npm run lint`) | No comments, no unused code, `const` unless reassigned, one variable per declaration, `===` |
| `test/unit/conventions.test.js` | No comments in Python, shell, workflow files, the page or generated data; every scripted Chromium is muted |
| Review | Everything else on this page |

## Format and language

- Run `npm run format` before you commit; `npm run lint` fails on unformatted code.
- ES modules with **named exports only** (no `export default`). One file, one job.
- `const` by default, `let` only when the value changes, never `var`. One variable per `const` or `let`.
- Arrow functions for small helpers, `function` declarations for the named steps of a module.
- Prefer early `return` over nested `if`. Keep functions short enough that their name says all they do.
- No comments (see [No comments in code](#no-comments-in-code)). If you want to write one, rename, split the
  function, or write a test whose name says it.

## No comments in code

Code has **no comments**: not in JavaScript, Python, shell scripts, workflow files or the page. ESLint
(`house/no-comments`) and `test/unit/conventions.test.js` fail on any comment.

The reason: comments drift. Code changes, the comment stays, and soon it tells the next reader something that is no
longer true. So the code has to explain
itself, and the explanations that are worth keeping go where they are reviewed and versioned:

| What you want to explain | Where it goes |
|---|---|
| What a piece of code does | A clear name. Split the function until each part has a name that says it. |
| Why the code is like this | The commit message and the pull request description. |
| How the parts fit together | [ARCHITECTURE.md](ARCHITECTURE.md). |
| Which traffic rule the examiner checks | The fault text the player sees (with the StVO paragraph), and its tip in `js/ui/tips.js`. |
| A tricky case that must keep working | A test with a name that reads like a sentence. |

## Names

- Whole words for anything local and short-lived: `distance`, `speed`, `pedestrians`.
- The short names below are used all over the simulation; keep them, and do not invent new abbreviations.
- German traffic terms stay German where the driving test uses them: `Einordnen`, `Vorfahrt`, `Grundfahraufgabe`,
  `Schulterblick`. Everything else is English.
- Module state objects are single upper-case words (`MAP`, `TR`, `EX`, `P`, `AP`, `SIM`, `W3`). They are the only
  shared mutable state; everything else is passed in.
- Booleans read as a statement: `inBay`, `passed`, `revDone`, not `flag2`.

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

- **Metres, seconds, metres per second, radians** inside the simulation. Convert only at the edges with `kmh(v)` and
  `ms(kmh)` from `core/util.js`. Anything shown to the player is in km/h.
- The ground is the **x–z plane**, `y` is up.
- A heading `h` is `Math.atan2(dz, dx)` of the direction of travel. Normalise angle differences with `wrapPi`.
- **Right of a direction** `(dx, dz)` is `(-dz, dx)`. Offsets that are positive to the right are the rule everywhere
  (`Poly.project(...).d`, `P.lat`, the `side` of bays and stops).
- `Poly` is the polyline type: `at(s)` gives the point and unit direction at arc length `s`, `project(x, z)` gives
  `{ s, d, dist }`. Build paths as `Poly`s instead of passing point lists around.

## Randomness

- The simulation never calls `Math.random` directly: it uses `RNG()` from `core/util.js`, which tests replace with a
  seeded generator (`setRng(mulberry32(seed))`).
- The town and route come from the town number alone (`mulberry32` seeded by it), so the same number gives the same
  town and route in one build. Generated towns are small test fixtures and are not kept identical between builds.

## Faults, praise and texts

- A fault is `exFault(code, severity, category, german, english, cooldownSeconds)`.
  - `code`: short and stable, used by tips, the report and tests (`kerb`, `pedturn`, `einordnen`).
  - `severity`: `0` praise or a note, `1` minor, `2` serious, `3` ends the test.
  - `category`: the five competence areas of the official test: `VB` observation, `FP` vehicle positioning,
    `GA` speed, `KO` communication, `FB` vehicle control and basic tasks.
  - Rules of the road name their source in the German text (StVO §, FeV, Fahraufgabenkatalog).
- `exPraise(code, german, english)` for good driving; `exSay(german, english, icon)` for what the examiner says.
- **Every text the player sees is written in German and in English**, in simple words, and the player sees one of
  them (`SIM.opt.lang`, `'de'` or `'en'`). In HTML, put both in `<span class="de">` and `<span class="en">`; the page
  hides the other one. In code, use the helpers in `js/ui/dom.js`: `bi(de, en)` for HTML, `tx(de, en)` for text and
  attributes, and `pick('Deutsch · English')` for hints that are kept as one string. Options in a `<select>` carry
  `data-de` and `data-en`.
- Every fault code that can happen often has a tip in `ui/tips.js`.
- **Never write a key letter into a text.** Players use QWERTZ, AZERTY and their own bindings. Show a key with
  `keyLabel(code)` (`js/ui/settings.js`) for the action's binding in `INPUT.map`. Texts below the UI layer write the
  action as a placeholder, `({shL})`, and the UI resolves it with `withKeys(text)` (`js/ui/lesson-run.js`).

## Colours and logo

- Every colour of the interface is a CSS variable in `css/theme.css`, the one place for the theme. Use the token,
  never a hex value, in `index.html`, `drive.html`, `privacy.html` and the UI modules. Real road-sign colours and the in-car
  screens are the exception.
- A new text colour pair goes into `PAIRS` in `test/unit/brand.test.js`, which fails below WCAG AA contrast.
- The logo lives in `public/brand/`. Edit the SVGs, then run `npm run brand` to render the PNGs again.

## Documents and release notes

Write so that a learner understands it at once (ASD-STE100 style).

- One idea in a sentence, at most 20 words. Use everyday words and the active voice.
- Use one word for one thing. Say each thing once.
- The CHANGELOG has one line for each change: a short bold title, then at most 25 words. Say what the player gets.
- Leave out causes, street names and measurements. They belong in the issue or the pull request.
- When you change a document, cut what is not needed.

## Layers

`core` → `sim` → `input` → `render`, `audio`, `ui` → `app`, plus `data` (generated data and two hand-written
registries) and `dev` (developer tools). A module imports only from its own layer and the layers before it; `render`,
`audio` and `ui` are one group and may import each other. The simulation (`core`, `sim`, `input`) never touches
the page, so it runs in Node for the tests. Details: [ARCHITECTURE.md](ARCHITECTURE.md).

## Tests

- `node:test` and `node:assert/strict`, no test framework.
- A test name is a sentence about behaviour a driver would notice:
  `'turning left from the straight-on lane is a wrong-lane fault'`.
- Tests drive the simulation in steps (`exStep`, `driveStep`, `trafficStep` with `1 / 60` s), never with real time.
- Use the helpers in `test/helpers/` (`town`, `exam`, `emptyTraffic`, `openGame`) instead of building state by hand.
- Every fault of the examiner has a scene in `test/helpers/examiner-scenes.js`: a careful driver gets no fault, a driver
  who makes one mistake gets exactly that fault. A new fault code without a scene fails `examiner-scenes.test.js`.
- Every new rule gets a test; every fixed false fault gets the test that would have caught it.
- Scripted browsers make no sound: every `chromium.launch` passes `--mute-audio`, and a page opened by a
  tool adds `mute` to the query (`?town=offenbach&mute`). A person who plays
  leaves it out.

## Safety and generated files

- No inline scripts and no new script or connection hosts without updating the Content Security Policy in
  `index.html` or `drive.html` on purpose.
- Text from outside (saved settings, the address) goes through `escHtml` before it becomes HTML.
- `js/data/*.js` is generated by the scripts in `tools/`. Change the script and run it again; never edit the output.
- The city data in `public/towns/*/v1/` and the stored drives in `test/fingerprints/city-drives.json` are generated too.
  Rewrite the drives (`node tools/fingerprint.js write-city`) only when the change of driving is intended, in the same
  commit, and say why in the commit message.
- A new `localStorage` key or analytics event is listed in `privacy.html` in both languages.
