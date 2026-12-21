<div align="center">

<h1>Glowlane</h1>

<p>Practise the German driving test (Klasse B) in your browser, from your first shoulder check to a full mock exam.</p>

<p>
  <a href="https://abuzar-rasool.github.io/fahrpruefung-simulator/"><img alt="Play in browser" src="https://img.shields.io/badge/Play_in_browser-2f855a"></a>
  <img alt="Version 1.9.0" src="https://img.shields.io/badge/version-v1.9.0-2b6cb0">
  <a href="LICENSE"><img alt="Source-Available licence" src="https://img.shields.io/badge/licence-Source--Available-4a5568"></a>
</p>

<p>
  <a href="#what-you-get">What you get</a> ·
  <a href="#how-a-drive-works">How a drive works</a> ·
  <a href="#start-driving">Start driving</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="#for-contributors--developers">Contribute</a>
</p>

<img src="docs/images/drive.jpg" alt="View from the driver’s seat as the examiner asks you to turn left at the next junction" width="100%">

</div>

> [!NOTE]
> Glowlane is for practice between driving lessons. It can miss a rule or mark a drive incorrectly. Follow your instructor’s guidance and current German traffic law.

## What you get

- **Learn in six steps.** Follow the Learning Path from First Drive → Moving Off → 30-Zone → Right Before Left → Traffic Lights → Mock Exam.
- **Pick a spot on the Practice Map.** Jump straight to a street or choose a type of junction to try again. Your browser saves your progress on this device.
- **Take a full mock exam in Offenbach am Main.** Follow a route from the TÜV test centre through town, along country roads and onto the A 3 Autobahn.
- **Practise in Frankfurt am Main.** Choose TÜV Kalbach, TÜV Rebstock or Innenstadt.
- **Build the habit of looking.** With a webcam, turn your head to check mirrors and blind spots. Switch to keyboard checks at any time.
- **Read the road.** Practise German right-of-way rules with official traffic signs, cars, cyclists and pedestrians. Get feedback on your lane position and how close you drive to the kerb.
- **Follow the examiner.** Hear directions in German and read along with English subtitles.
- **Know what to practise next.** Your test-style report shows when each mistake happened and gives you a tip for your next drive.

## How a drive works

<table>
  <tr>
    <td width="33%"><img src="docs/images/story-1-menu.jpg" alt="Prüfungsfahrt in the main menu"><br><b>1. Choose a mock exam.</b> Look for <em>Prüfungsfahrt</em> in German.</td>
    <td width="33%"><img src="docs/images/story-2-drive.jpg" alt="The examiner says Bitte fahren Sie los"><br><b>2. Follow directions.</b> “Bitte fahren Sie los” means “Please move off.”</td>
    <td width="33%"><img src="docs/images/story-3-report.jpg" alt="Report sheet stamped Bestanden"><br><b>3. Read your report.</b> <em>Bestanden</em> means you passed.</td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/images/shoulder-check.jpg" alt="Looking over the left shoulder before turning"><br>Check your blind spot before a turn.</td>
    <td width="50%"><img src="docs/images/autobahn.jpg" alt="Joining the Autobahn from the acceleration lane"><br>Find a gap to join the Autobahn.</td>
  </tr>
  <tr>
    <td><img src="docs/images/night-rain.jpg" alt="Driving at night with headlights and wipers on"><br>Try the same skills after dark or in the rain.</td>
    <td><img src="docs/images/report.jpg" alt="Detailed mock exam report"><br>Review the examiner’s feedback after your drive.</td>
  </tr>
</table>

## Start driving

**[Play in your browser](https://abuzar-rasool.github.io/fahrpruefung-simulator/)** on a computer. No installation needed. If you’re new, choose **First Drive**.

On your first drive, Glowlane offers camera setup by default. We recommend it so you practise turning your head. Your video stays on your device. You can skip setup and use the keyboard immediately.

| Action                                    | Default controls                                  |
| ----------------------------------------- | ------------------------------------------------- |
| Accelerate / brake                        | ↑ / ↓ or `W` / `S`                                |
| Steer left / right                        | ← / → or `A` / `D`                                |
| Signal left / right                       | `Q` / `E`                                         |
| Check the mirror                          | Look towards the mirror or press `M`              |
| Check over your left shoulder             | Turn left or press `Z` (`Y` on a German keyboard) |
| Check over your right shoulder            | Turn right or press `X`                           |
| Re-centre head tracking                   | Face forward and press `K`                        |
| Handbrake                                 | Space                                             |
| Switch between drive, neutral and reverse | `R`                                               |
| Clutch / shift up / shift down (manual)   | `C` / `F` / `V`                                   |
| Headlights / wipers                       | `L` / `J`                                         |
| Repeat directions / pause                 | `I` / Esc                                         |

### Run locally

With Git and Node.js installed, run these commands and open [Glowlane on your computer](http://localhost:8765/).

```bash
git clone https://github.com/abuzar-rasool/fahrpruefung-simulator.git
cd fahrpruefung-simulator
npm install && npm start
```

## FAQ

**Do I need a camera?** No. You can switch to keyboard checks at any time. Use `M` for the mirror, `Z` or `Y` for the left shoulder and `X` for the right.

**Is my video recorded?** No. Your browser reads your head movements on your device. It never saves or uploads the video.

**Does this replace driving lessons?** No. You still need lessons with a licensed instructor and the official test. Your mock exam result is only a guide.

**Can I use a phone or tablet?** Turn a tablet sideways to use the on-screen wheel, pedals and buttons. Phones aren’t supported yet.

**What data do you collect?** Settings and progress stay in your browser. If you decline statistics, Glowlane still counts visits anonymously. It only shares driving statistics such as faults with your consent. You can change your choice in Settings. Read the [privacy notice](https://abuzar-rasool.github.io/fahrpruefung-simulator/privacy.html).

## For contributors & developers

Start with [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md). See the [architecture guide](docs/ARCHITECTURE.md) for how the simulator works and [coding conventions](docs/CONVENTIONS.md) before making changes. Report vulnerabilities through [SECURITY.md](SECURITY.md).

```bash
npm install     # Install dependencies
npm start       # Start the local server
npm test        # Run unit and integration tests
npm run lint    # Check code and formatting
npm run build   # Build the site in dist/
```

To rebuild Offenbach, run `npm run city:generate -- offenbach`. Add `--references` for storefront comparisons or `--offline --references` to use cached data. See the [city generator](tools/generate_city.js) for more options.

## Credits & Licence

Glowlane is **Source-Available**. You’re free to read the code, run a local copy for personal, non-commercial practice, learning or bug reporting, and fork it to submit a pull request here.

Outside those permissions, copying, hosting, mirrors, clones, redistribution and commercial use require prior written permission. See the [full licence](LICENSE).

Map data © OpenStreetMap contributors. Third-party maps, artwork, audio and libraries retain their own licences. See [Credits](docs/CREDITS.md) for attribution and terms.
