<div align="center">

<img src="docs/images/drive.jpg" alt="A test drive through a German town: the examiner says to turn left at the next junction" width="100%">

<h1>Glowlane</h1>

<p><em>Fahrprüfung-Simulator · Klasse B</em></p>

<p><strong>Practise the German driving test (Klasse B) in your browser, with an examiner who watches every mirror check and shoulder check.</strong></p>

<p>
  <a href="https://abuzar-rasool.github.io/fahrpruefung-simulator/"><img alt="Play now" src="https://img.shields.io/badge/%E2%96%B6_play-now-c53030"></a>
  <img alt="Runs in the browser" src="https://img.shields.io/badge/runs_in-the_browser-2b6cb0">
  <img alt="No install" src="https://img.shields.io/badge/install-none-2f855a">
  <img alt="German and English" src="https://img.shields.io/badge/language-Deutsch_%C2%B7_English-c05621">
  <a href="https://github.com/abuzar-rasool/fahrpruefung-simulator/releases/tag/v1.8.0"><img alt="Release v1.8.0" src="https://img.shields.io/badge/release-v1.8.0-2b6cb0"></a>
  <img alt="Tests" src="https://img.shields.io/badge/tests-224_logic_%C2%B7_41_browser-2f855a">
  <img alt="Logic coverage" src="https://img.shields.io/badge/logic_coverage-88%25-2f855a">
  <img alt="Licence" src="https://img.shields.io/badge/licence-all_rights_reserved-4a5568">
</p>

<p>
  <a href="#-about">About</a> ·
  <a href="#-how-a-test-drive-goes">How a test drive goes</a> ·
  <a href="#-screenshots">Screenshots</a> ·
  <a href="#-features">Features</a> ·
  <a href="#-getting-started">Getting started</a> ·
  <a href="#-how-to-drive">How to drive</a> ·
  <a href="#-faq">FAQ</a> ·
  <a href="#-for-developers">For developers</a> ·
  <a href="#-roadmap">Roadmap</a>
</p>

</div>

---

> [!IMPORTANT]
> **Disclaimer.** This project is based on the author's own learning and experience while preparing for the German
> driving test. The traffic rules and the examiner's judgement are shown as the author understood them, to the best of
> their knowledge, with **no guarantee that they are correct, complete or up to date**. The simulator is a practice aid
> only: it does **not** replace lessons with a licensed driving instructor (Fahrschule) or the official test. Only the
> rules in force (StVO, FeV), your driving instructor and your examiner are authoritative. Use at your own risk.

## 📖 About

Most people who fail the practical driving test in Germany do not fail because they cannot steer. They fail because
they **forget to look**: no shoulder check before turning, a late mirror check, a missed car from the right.

Fahrprüfung Simulator lets you practise exactly that, as often as you like, before your next lesson:

- You drive a real exam route through a German town, on country roads and on the Autobahn.
- An **examiner** sits next to you and gives directions the way a real examiner does ("Bitte biegen Sie an der
  nächsten Kreuzung rechts ab") and marks every mistake by the official task catalogue (*Fahraufgabenkatalog*).
- With **head tracking**, you turn your head like in a real car. Your webcam sees it, and the view turns with you.
  So you train the real movement, not a key press. The camera picture never leaves your computer.
  For a demo or a video, turn on **Show webcam** in the settings: a small box shows your camera picture with the
  face points and the head direction, and its button moves it to another corner.
- At the end you get a **report sheet** like the real test form: passed, borderline or failed, every fault with
  the time it happened, and a short tip on how to do it right.

Every town is different, but a town number always gives the same town and route again, so you can repeat a drive.

## 🎬 How a test drive goes

<table>
  <tr>
    <td width="33%"><img src="docs/images/story-1-menu.jpg" alt="The menu: choose Prüfungsfahrt"><br><sub><b>1. Choose the test.</b> Prüfungsfahrt, like the real one.</sub></td>
    <td width="33%"><img src="docs/images/story-2-drive.jpg" alt="The test drive starts: the examiner says Bitte fahren Sie los"><br><sub><b>2. Drive.</b> The examiner gives the directions and watches.</sub></td>
    <td width="33%"><img src="docs/images/story-3-report.jpg" alt="The record sheet with the stamp Bestanden"><br><sub><b>3. Get your result.</b> A record sheet, as after the real test.</sub></td>
  </tr>
</table>

## 📸 Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/shoulder-check.jpg" alt="Shoulder check to the left before a left turn: the view turns to the blind spot"><br><sub><b>Shoulder check.</b> Turn your head and look into the blind spot, like in a real car.</sub></td>
    <td width="50%"><img src="docs/images/autobahn.jpg" alt="Merging onto the Autobahn from the acceleration lane, indicator on"><br><sub><b>Autobahn.</b> Merging, lane changes and taking the exit.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/night-rain.jpg" alt="Driving through town at night in the rain, lights and wipers on"><br><sub><b>Night and rain.</b> Lights and wipers count, too.</sub></td>
    <td><img src="docs/images/report.jpg" alt="The report sheet after a test drive, with the stamp Bestanden"><br><sub><b>Report sheet.</b> Modelled on the official test form.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/menu.jpg" alt="The main menu: Start the test, with a model drive playing behind it"><br><sub><b>One click to drive.</b> Start the test; a model drive plays behind the menu. Pick your town and language here too.</sub></td>
    <td><img src="docs/images/head-tracking-setup.jpg" alt="Camera setup: Siehst du dich? with the webcam picture and the face found"><br><sub><b>Your webcam is how you look around.</b> Set up in one minute with any webcam. The video stays on your device.</sub></td>
  </tr>
</table>

### Town styles

<table>
  <tr>
    <td width="50%"><img src="docs/images/town-klein.jpg" alt="Small town: houses with front gardens"><br><sub><b>Kleinstadt.</b> Houses with front gardens, shops on the main road.</sub></td>
    <td width="50%"><img src="docs/images/town-alt.jpg" alt="Old town: half-timbered houses in a close row"><br><sub><b>Altstadt.</b> Half-timbered houses right at the pavement, many parked cars.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/town-dorf.jpg" alt="Village: low houses with big gardens and trees"><br><sub><b>Dorf.</b> Low houses, big gardens, trees, little traffic.</sub></td>
    <td><img src="docs/images/town-vorstadt.jpg" alt="Suburb: white flat-roofed houses with hedges"><br><sub><b>Vorstadt.</b> Modern houses with flat roofs, hedges and fences.</sub></td>
  </tr>
</table>

## ✨ Features

**The exam**
- 🧑‍✈️ An examiner who speaks (German, with English subtitles) and grades like the real test: minor faults,
  serious faults, and faults that end the test.
- 🗺️ Exam routes with everything the test asks for: right before left, priority roads, traffic lights with turn
  arrows, stop signs, roundabouts, zebra crossings, a level crossing, a 30 zone near a school, a traffic-calmed
  street, a narrow section, country roads and the Autobahn.
- 🅿️ **Three basic tasks per exam, picked like in the real test** (FeV Anlage 7): reverse parallel parking *or*
  reversing round a corner to the right, plus turning round and an emergency stop.
- ↩️ **Turning round, judged by how you do it.** Best: drive past a side street on the right, stop, reverse into it,
  then drive out to the left. Driving forwards into a side street and reversing out, or turning on the road itself,
  is allowed, and the examiner tells you why another way is better.
- 🚦 **Tricky right-of-way situations**, like in the real test: several cars, cyclists and pedestrians reach the
  junction with you at the same moment, and you work out who goes first.
- 🚶 Pedestrians crossing the street you turn into have priority (§ 9 StVO), with or without a zebra crossing.
- 🏢 **Start at the test centre**: the drive begins in front of the test centre on the edge of town, in a small
  business area, and ends with parking nearby, like the real test.
- 🏘️ **Four kinds of town**: a small town, an old town with half-timbered houses in narrow rows, a village with big
  gardens, and a suburb with modern flat-roofed houses. Each town number has its own; pick one in the menu.
- 🗺️ **The whole city of Offenbach am Main, recreated** (Beta): the game starts there. Streets, curves, one-way
  streets, traffic lights and speed limits come from OpenStreetMap; the houses and shops are made up, so the streets
  drive like the real ones but do not look exactly like them.
- 🪧 **Real German traffic signs**: the official drawings, not look-alikes. And a real **sign forest**: street names
  on every corner, parking rules, signs for lorries or cyclists only, warning signs. You have to find the signs that
  matter to you, and no sign hides another one.
- 🛣️ **Lanes with arrows**: at traffic lights the left-turn lane has its own light. The arrows on the road show
  which lane you need, and the wrong lane (or the red arrow of the way you took) counts as it would in real life.
- 🌧️ **Speed limits with a condition**: "70 bei Nässe" counts only when the road is wet, "30, 22–6 h" only at night.
  The examiner checks exactly that.
- ⚠️ Surprises like in real traffic: a car pulling out, a door that opens, a ball and a child on the road, a bus
  at its stop, an ambulance with blue lights.
- 📝 A report sheet with your rating in the five official competence areas.

**Practising**
- 👀 Head tracking with any webcam: turn your head for mirror and shoulder checks, as in the real test.
- 🎓 One mode, like the real test: no sat-nav, no map, no speed help. Only the look chips (mirror, left and right
  shoulder) light up and remind you, and each mistake shows at once.
- ▶️ Behind the menu, a careful driver shows the whole route.
- 🌦️ A different time of day, weather and traffic on every drive (day, golden hour, dusk, night, rain, fog), or pick
  one in the settings. Automatic or manual gearbox.
- 🚗 Realistic driving feel: braking and steering share the tyre grip, ABS on a hard stop, engine and tyre sounds.
- 🔊 From the driver’s seat you can hear shop conversations, children near schools, birds on quiet streets, the bus,
  and a passing tram at the rail crossing. Church bells strike the hour shown on the dashboard. The cabin muffles
  outside sounds. You can mute them with the Sound setting.
- 🔊 During a drive, the small-car engine rises with the revs over soft road and wind noise. Turn off **Sound**
  to mute everything, including the examiner, or turn off **Examiner voice** to keep just the driving sounds.
- 🎮 Keyboard, gamepad or steering wheel with pedals.
- 📱 Tablets, held sideways: an on-screen steering wheel, gas and brake pedals, and buttons for the indicators,
  mirror and shoulder checks. Phones are not supported for now.

**Privacy**
- 🔒 Everything runs in your browser, with no account. The camera picture for head tracking is analysed on your
  device and never stored or sent. Anonymous usage statistics (EU servers) only if you say yes, and you can switch
  them off in the settings.

## 🚀 Getting started

**Play in your browser: [abuzar-rasool.github.io/fahrpruefung-simulator](https://abuzar-rasool.github.io/fahrpruefung-simulator/)**
— nothing to install. You need a desktop browser (Chrome, Edge, Firefox or Safari) or a tablet held sideways, and a
webcam: checks count only when you really turn your head. The first visit sets up the camera and the keys in about a
minute.

To run it from the code:

```bash
git clone https://github.com/abuzar-rasool/fahrpruefung-simulator.git
cd fahrpruefung-simulator
npm start
```

Then open **http://localhost:8765/** and choose a drive. (`npm start` runs the Vite dev server.
Any static web server works.)

Every version tag (`v…`) is published to GitHub Pages by `.github/workflows/pages.yml`. To host it somewhere else, see
[docs/PUBLISH.md](docs/PUBLISH.md): build the public copy with `npm run build` and upload the `dist/` folder to any
web host with HTTPS.

## 🚗 How to drive

| Action | Keys |
|---|---|
| Gas / brake | ↑ / ↓ or W / S (Shift = full) |
| Steer | ← / → or A / D |
| Toggle tyre paths in the current mode | G |
| Indicator left / right | Q / E |
| Mirror and shoulder checks | Turn your head (camera) |
| Handbrake | Space |
| Gear D / N / R | R |
| Lights / wipers | L / J |
| Repeat the last instruction | I (or click the instruction) |
| Pause | Esc |

On a tablet, hold it sideways: drag the wheel to steer, hold the pedals, and tap the buttons on the screen.

All keys can be changed in the settings. The menu shows only Offenbach. For tests, address options still work: `?seed=123` drives town 123,
`?town=offenbach` (a small area) or `?town=hanau` drives a real town (map data © OpenStreetMap contributors, ODbL), `?phone` opens the game on a phone
anyway (touch controls, not supported). For automated tests, `?nointro` skips the loading screen and the first-visit
setup and brings back the look keys (M, Z, X).

## ❓ FAQ

**Does it replace driving lessons?** No. It trains the habits the examiner checks: looking, signalling, speed and
right of way, so that your lessons and your test go better.

**Is the grading official?** It follows the official task catalogue for the practical test, but it is a practice
tool, not an official assessment. In the real test the examiner decides on the overall impression.

**Do I need a camera?** Yes. The examiner checks where you look, so mirror and shoulder checks count only when you
turn your head. Any laptop camera or webcam works.

**Is my camera video recorded?** No. The face model runs in your browser. Nothing is recorded, stored or sent.

**Do you track me?** Only if you agree. Then the simulator counts, anonymously, how long you drive and which faults
happen, on PostHog's EU servers, to improve it. No names, no camera data, no IP addresses. Details:
[docs/ANALYTICS.md](docs/ANALYTICS.md).

**Does it work on a phone?** Not for now. On a phone the page asks you to open Glowlane on a computer and offers to
copy the link. Tablets work: hold them sideways and use the on-screen wheel, pedals and buttons.

---

## 🛠️ For developers

### Generate a city and compare storefronts

Run `npm start -- --host 127.0.0.1 --port 5173` in one terminal. In another, choose a build below. The command prints links to the simulator and the [storefront review](http://127.0.0.1:5173/dev/storefronts.html?city=offenbach).

```bash
npm run city:generate -- offenbach
npm run city:generate -- offenbach --references
npm run city:generate -- offenbach --offline --references
npm run city:generate -- offenbach-pilot --center=50.1046,8.7645 --radius=700
```

The Offenbach build combines OSM roads, shops and building attributes with Hessen LoD2 geometry, Mapillary road signs and reviewed Marktplatz details. A new area needs a unique lowercase ID, latitude, longitude and radius in metres. It uses the district builder with OSM geometry by default. Supply `--lod2-bulk=Offenbach_am_Main-LoD2` for the corresponding Hessen archive or use `--config=areas.json` with an array of district definitions instead of a centre.

On a fresh machine, configure Mapillary access for road signs and photo searches using `MAPILLARY_TOKEN` or `~/.config/glowlane/mapillary-token`. The first build needs network access. By default the shop search reuses available cached metadata. Add `--references` to fill missing samples, or `--photos=images.json` to supply an array of Mapillary image records. Use `--offline --references` to require cached inputs for the full repeat build.

1. Filter by shop name or missing signs. Open a photo and its paired 3D view to inspect the storefront from the estimated camera position. Up to three candidates are ranked by distance and viewing direction. Check dates, obstructions and neighbouring shops before accepting a match.
2. Record corrections in a JSON object keyed by building centre in local metres. Follow [the Marktplatz examples](js/data/offenbach-frontages.js) using decimal colours for JSON. Each entry replaces that building’s profile. Rebuild with `--frontages=corrections.json`. The generator checks that each specified shop has a nearby 3D sign. Photos remain external and the generator does not infer a 3D facade from pixels.
3. Check `dev/generated/<id>/report.json` for counts and the SHA-256 digest of the other files. Offenbach also writes `validation.json`. Regressions against the existing baseline block publication. Remaining target gaps are recorded for review. Keep source snapshots fixed when comparing digests.

Generated files are local previews. The builder stages and validates them before swapping directories and keeps replaced versions under `.district-cache/generate-*/.previous`. The bundled town stays unchanged.

### Run the checks

After `npm run build`, run `node tools/drive_benchmark.js` for a five-second keyboard drive through Offenbach. The report includes the active renderer, distance, frame rate, median and 95th percentile frame times, and final frame geometry counts. The test releases the handbrake and verifies movement. Results depend on the machine, weather and route.

```bash
npm install          # three.js for the game, plus Vite, TypeScript, ESLint, Prettier and Playwright
npm run lint         # every file is checked as a module: missing imports, unused code
npm test             # 205 logic tests: map, right of way, examiner, traffic, car physics, head tracking, 3 full demo exams
npm run test:e2e     # 41 tests in the real page with headless Chrome (desktop and phone)
npm run coverage     # coverage of the logic layers (core, sim, input): about 88 % of lines
npm run test:bot     # the test bot drives 10 exams in the city of Offenbach in the page (about 1 min each)
npm run build        # the public copy in dist/
```

### How the code is organised

Plain JavaScript modules, type-checked by TypeScript and built with Vite, no framework. The layers only import downwards:

```
core/    rules and data that need nothing else: the town generator, right of way, signals, shared state
sim/     the simulation: the player's car, AI traffic, the examiner, the demonstration driver, one drive step
input/   keyboard and gamepad, head tracking, where the driver is looking
render/  three.js: the town, the street scenery, light and weather, the cockpit, the camera
audio/   engine sound, town ambience, effects and the examiner's voice
ui/      screens: menu, settings, heads-up display, report, head-tracking setup
app/     start-up, the game loop and the keyboard shortcuts that tie everything together
dev/     developer tools: the live drive log (?live) and test access (?debug)
```

Details, the event bus and how to add a new examiner rule: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
Working on the code: [CONTRIBUTING.md](CONTRIBUTING.md) (how we work, tests) and [docs/CONVENTIONS.md](docs/CONVENTIONS.md) (code conventions). The code has no
comments: names, tests, [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and the commit history explain it, and ESLint
keeps it that way. Security: [SECURITY.md](SECURITY.md).

### Developer tools

- **Live drive log**: `npm run log` starts a small log server, then drive with `?live`. Every examiner fault is
  saved with the 15 seconds before it, the right-of-way situation and a screenshot; `node tools/drivelog.js` prints
  them as readable text. Made for checking whether a fault was fair.
- **Head-tracking replay**: `node tools/htreplay.js <recording.json>` plays recorded head movements through the
  same code (record them with `?debug` from the pause screen).

## 🗺️ Roadmap

The plan, kept up to date with every change. Ticked items are on `main`.

**Driving and the examiner**
- [x] Exam routes with all junction types, country roads and the Autobahn
- [x] Report sheet modelled on the official form
- [x] Right-of-way situations with several cars, cyclists and pedestrians
- [x] All basic tasks (Grundfahraufgaben) of class B, picked per exam like the real test
- [x] Lanes with arrows: wrong-lane and red-arrow faults
- [x] Kerb: a light touch is a minor fault, driving over it a serious one
- [x] Clearer directions: the instruction card disappears once you have followed it, I (or a click) repeats it.
      The examiner calls turns about nine seconds ahead
      (at least 120 m where the approach allows), gives the return direction on the Autobahn exit ramp,
      announces close turns together and repeats a turn if you have yet to signal.
- [x] The drive starts at a test centre on the edge of town and ends with parking near it
- [x] Each town number takes the exam items in its own order
- [ ] Different street layouts per town number (the street grid is still the same skeleton)
- [x] The whole city of Offenbach am Main from OpenStreetMap (Beta); Hanau and the small Offenbach by address only

**Look and feel**
- [x] Real German traffic signs and a realistic sign forest; no sign hides another
- [x] Town styles: small town, old town, village, suburb
- [x] Demonstration drive: the head turns like a real learner's (rear-view mirror, both side mirrors, shoulder
      checks, with natural timing)
- [x] A different time of day, weather and traffic on every drive
- [x] Driving feel and sound: braking and steering share the tyre grip, engine and tyre sounds
- [ ] More realistic 3D models (cars, houses, props)

**Practising**
- [x] Head tracking with any webcam
- [x] Live drive log for checking the examiner's decisions
- [ ] Replay of a fault from the driver's seat
- [ ] Practise one topic (for example only roundabouts or only right before left)
- [x] Hear the last instruction again
- [ ] Progress over several drives: which faults come back
- [ ] Difficulty setting (traffic, surprises, examiner strictness)
- [x] Phone and tablet version with touch controls, played sideways

**Publishing**
- [x] Code conventions written down and enforced (no comments, Prettier, ESLint)
- [x] Hosted on GitHub Pages, ready to share
- [x] Privacy-friendly analytics with consent: events, consent banner and tracking plan ([docs/ANALYTICS.md](docs/ANALYTICS.md))
- [x] Privacy policy (Datenschutzerklärung), linked from the menu
- [ ] Impressum: needs a postal address (§ 5 DDG)
- [x] PostHog EU project connected: project key set, dashboards created
- [x] First release: [v1.0.0](https://github.com/abuzar-rasool/fahrpruefung-simulator/releases/tag/v1.0.0)
- [ ] Decide on open source and pricing (research kept outside the repository)

**Code**
- [x] TypeScript step 1: the JavaScript is type-checked in CI (`npm run typecheck`)
- [ ] TypeScript step 2: strict checks, then `.ts` files module by module
- [x] Vite: dev server and build
- [x] The current three.js version (0.187), same look as before
- [x] Colour-managed lighting, lux-based daylight presets and inverse-square street lights ([visual review](docs/lighting-78/README.md))

## 🙏 Acknowledgements

- [three.js](https://threejs.org) for 3D, and [MediaPipe](https://ai.google.dev/edge/mediapipe) for the face model.
- Textures and skies from [Poly Haven](https://polyhaven.com) (CC0). The 3D models are made for this project.
- The examiner's voice was made with [Piper](https://github.com/rhasspy/piper).

All third-party licences: [docs/CREDITS.md](docs/CREDITS.md).

## 📄 Licence

© 2026 Abuzar Rasool. All rights reserved. This repository is private; no licence is granted to use, copy or
distribute the code.
