<div align="center">

<h1>Glowlane</h1>

<p>A free driving simulator for your browser. Practise for the German driving test (Klasse B) on real streets.</p>

<p>
  <a href="https://abuzar-rasool.github.io/fahrpruefung-simulator/"><img alt="Play in browser" src="https://img.shields.io/badge/Play_in_browser-2f855a"></a>
  <img alt="Version 2.2.1" src="https://img.shields.io/badge/version-v2.2.1-2b6cb0">
  <a href="LICENSE"><img alt="Source-Available licence" src="https://img.shields.io/badge/licence-Source--Available-4a5568"></a>
</p>

<p>
  <a href="#start-driving">Start driving</a> ·
  <a href="#what-you-can-do">What you can do</a> ·
  <a href="#controls">Controls</a> ·
  <a href="#recommended-browsers">Browsers</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="#for-contributors--developers">Contribute</a>
</p>

<img src="docs/images/drive.jpg" alt="View from the driver’s seat as the examiner asks you to turn left at the end of the road" width="100%">

</div>

## Start driving

**[Play in your browser](https://abuzar-rasool.github.io/fahrpruefung-simulator/)** on a computer. You install nothing.

1. Click *Drive now*.
2. New here? The main button starts an introduction of two minutes.
3. Then drive freely, practise one topic or take the mock test.

> [!NOTE]
> Glowlane does not replace driving lessons. It can miss a rule or make a mistake. Your instructor and the current traffic law are right.

## What you can do

- **Drive freely.** Choose a street on the city map. Glowlane shows your mistakes.
- **Take a mock test.** An examiner gives directions for up to 30 minutes. The route is new each time.
- **Practise one topic,** for example roundabouts, left turns or the Autobahn, at several real places.
- **Practise at difficult junctions.** Official statistics record many accidents there.
- **Follow the Learning Path:** six short steps from the first drive to the mock test.
- **Turn your head to look.** With a webcam you check mirrors and blind spots as in a real car.
- **Learn from the report.** It shows each mistake, its time and a tip.

**Places:** Offenbach am Main (TÜV Offenbach) and Frankfurt am Main (TÜV Kalbach, TÜV Rebstock, Innenstadt). Streets, buildings and
trees come from real map data.

<table>
  <tr>
    <td width="33%"><img src="docs/images/story-1-menu.jpg" alt="Home screen with free roam and the mock test side by side, practice below"><br><b>1. Choose.</b> Free roam (<em>Frei fahren</em>) or the mock test (<em>Probeprüfung</em>).</td>
    <td width="33%"><img src="docs/images/story-2-drive.jpg" alt="The examiner starts the test and asks you to move off"><br><b>2. Drive.</b> The examiner speaks German. You can read the English text.</td>
    <td width="33%"><img src="docs/images/story-3-report.jpg" alt="Result page: Bestanden, with one minor fault and a tip"><br><b>3. Read your result.</b> <em>Bestanden</em> means that you passed.</td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/images/shoulder-check.jpg" alt="Looking over the left shoulder before turning"><br>Look over your shoulder before you turn.</td>
    <td width="50%"><img src="docs/images/zebra.jpg" alt="A pedestrian on a zebra crossing in Offenbach"><br>Stop for people at a zebra crossing.</td>
  </tr>
  <tr>
    <td><img src="docs/images/night-rain.jpg" alt="Driving at night with headlights and wipers on"><br>Drive in the dark or in the rain.</td>
    <td><img src="docs/images/report.jpg" alt="Result page: Nicht bestanden, with the main reason and a matching exercise"><br>See your biggest mistake and practise it.</td>
  </tr>
</table>

## Controls

| Action | Keys |
| --- | --- |
| Accelerate / brake | ↑ / ↓ or `W` / `S` |
| Steer left / right | ← / → or `A` / `D` |
| Signal left / right | `Q` / `E` |
| Look in the mirror | `M` |
| Look left or over your left shoulder | `Z` (`Y` on a German keyboard) |
| Look right or over your right shoulder | `X` |
| Drive, neutral, reverse | `R` |
| Handbrake | Space |
| Clutch / shift up / shift down (manual) | `C` / `F` / `V` |
| Headlights / wipers | `L` / `J` |
| Hear the direction again / pause | `I` / Esc |
| Camera: set the middle again | Look straight ahead and press `K` |

With the camera on, turn your head instead of pressing `M`, `Z` or `X`.

## Recommended browsers

**Use the current Chrome or Edge on a computer.** We test Glowlane in Chrome.

| Browser or device | What to expect |
| --- | --- |
| Chrome, Edge | **Recommended.** Uses the faster WebGPU graphics if your computer has them. |
| Firefox, Safari | Should work, but we do not test them. They can be slower. |
| Tablet, held sideways | Works with a wheel and pedals on the screen. |
| Phone | Not supported yet. |

**The drive is slow?**

1. Turn on **hardware acceleration** in the browser settings and restart the browser.
2. Plug in your laptop. Close other tabs, video calls and games.
3. In Glowlane, set *Settings › Graphics quality* to **Low-end (faster FPS)**. Then start a new drive.

## FAQ

**Do I need a camera?** No, but we recommend it. You can use the keys at any time.

**Is my video recorded?** No. Your browser reads the head movement on your device. It never saves or sends the video.

**Which data do you collect?** Settings and progress stay in your browser. We count visits anonymously. We collect driving
statistics only if you agree, and you can change that in Settings. Read the
[privacy notice](https://abuzar-rasool.github.io/fahrpruefung-simulator/privacy.html).

## For contributors & developers

With Git and Node.js 20 or newer:

```bash
git clone https://github.com/abuzar-rasool/fahrpruefung-simulator.git
cd fahrpruefung-simulator
npm install && npm start
```

Then open http://localhost:8765/.

- [CONTRIBUTING.md](CONTRIBUTING.md): how to help, tests, releases
- [Architecture](docs/ARCHITECTURE.md) and [code conventions](docs/CONVENTIONS.md)
- [Add a city](docs/CITIES.md)
- [AGENTS.md](AGENTS.md): rules for AI agents
- [SECURITY.md](SECURITY.md): report a security problem

## Credits & Licence

Glowlane is **Source-Available**. You may read the code, run it on your computer for personal, non-commercial practice, learning or
bug reports, and fork it to send a pull request. Everything else needs written permission first: copies, hosting, mirrors, clones,
redistribution and commercial use. The [full licence](LICENSE) counts.

Map data © OpenStreetMap contributors. Buildings and aerial photographs: HVBG Hessen. Street trees: Baumkataster Stadt Frankfurt
am Main. Maps, artwork, audio and libraries of others keep their own licences: see [Credits](docs/CREDITS.md).
