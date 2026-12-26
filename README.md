<div align="center">

<h1>Glowlane</h1>

<p>Practise for the German driving test (Klasse B) in your browser, on real streets.</p>

<p><a href="https://abuzar-rasool.github.io/fahrpruefung-simulator/"><img alt="Play now, free in your browser" src="https://img.shields.io/badge/Play_now-free_in_your_browser-2f855a?style=for-the-badge"></a></p>

<p>
  <img alt="Version 2.8.0" src="https://img.shields.io/badge/version-v2.8.0-2b6cb0">
  <a href="LICENSE"><img alt="Source-Available licence" src="https://img.shields.io/badge/licence-Source--Available-4a5568"></a>
</p>

<a href="https://abuzar-rasool.github.io/fahrpruefung-simulator/"><img src="docs/images/drive.webp" alt="Moving picture from the driver’s seat: the examiner asks for a left turn, the car signals, the driver looks over the shoulder and turns" width="100%"></a>

</div>

You need a computer and nothing else. New here? Your first drive takes two minutes and shows you how to set off, steer, brake and turn.

- **Take a mock test.** An examiner gives directions for up to 30 minutes, on a new route each time.
- **Meet typical traffic.** A mock test brings up to six situations, for example a car from the right.
- **Drive freely.** Choose a street on the city map. Situations that went wrong come again.
- **Practise one topic,** for example roundabouts, left turns or the Autobahn.
- **Train at real junctions** where official statistics record many accidents.
- **Look over your shoulder with the keys.** You see all mirrors all the time. With a webcam you turn your head, and the examiner also checks your looks into the mirrors.
- **Learn from the report.** It shows each mistake and what to practise next. After a failed test you can keep driving on the same route.

You drive in **Offenbach am Main** (TÜV Offenbach), **Frankfurt am Main** (TÜV Kalbach, Rebstock, Innenstadt), **Paderborn** (TÜV Paderborn) and **Bamberg** (TÜV Bamberg).

<table>
  <tr>
    <td width="33%"><img src="docs/images/story-1-menu.jpg" alt="Home screen with free roam and the mock test side by side, practice below"><br><b>Choose</b> free roam or the mock test.</td>
    <td width="33%"><img src="docs/images/story-2-drive.jpg" alt="The examiner starts the test and asks you to move off"><br><b>Drive.</b> The examiner speaks German; you can read English.</td>
    <td width="33%"><img src="docs/images/story-3-report.jpg" alt="Result page: Bestanden without a mistake, with a tip"><br><b>Read your result.</b> <em>Bestanden</em> means “passed”.</td>
  </tr>
</table>

> [!NOTE]
> Glowlane does not replace driving lessons. It can miss a rule or make a mistake. Trust your instructor and the current traffic law.

## Keys

Drive with the arrow keys or with WASD. The other hand looks around. Your first press chooses. You can change every key in *Settings → Keys*.

| Action | With the arrow keys | With WASD |
| --- | --- | --- |
| Accelerate / brake | ↑ / ↓ | `W` / `S` |
| Steer | ← / → | `A` / `D` |
| Look left / right and over your shoulder | `A` / `D` | ← / → |
| Reverse | Stop, press ↓ again and hold it | Stop, press `S` again and hold it |
| Signal left / right | `Q` / `E` | `Q` / `E` |

<details>
<summary><b>All other keys</b></summary>

| Action | Key |
| --- | --- |
| Drive, neutral, reverse | `R` |
| Handbrake | Space |
| Clutch / shift up / shift down (manual) | `C` / `F` / `V` |
| Headlights / wipers | `L` / `J` |
| Hazard lights | `B` |
| Also look left / right | `Z` (`Y` on a German keyboard) / `X` |
| Hear the direction again / pause | `I` / Esc |
| Camera: set the middle again | Look straight ahead and press `K` |

With the camera on, turn your head instead of pressing keys.

While you drive, a short look over your shoulder is enough: the view comes back by itself. When you are slow, it stays as long as you look.

</details>

<details>
<summary><b>Browsers and slow computers</b></summary>

| Browser or device | What to expect |
| --- | --- |
| Chrome, Edge (current version) | **Recommended.** We test in Chrome. |
| Firefox, Safari (current version) | Should work, but we do not test them. They can be slower. |
| Tablet, held sideways | Works with a wheel and pedals on the screen. |
| Phone | Not supported yet. |

If a drive is slow:

1. Turn on **hardware acceleration** in the browser settings and restart the browser.
2. Plug in your laptop. Close other tabs, video calls and games.
3. In the settings of Glowlane, set **Graphics** to **Low** and reload the page.

</details>

<details>
<summary><b>Questions: camera, video, data</b></summary>

**Do I need a camera?** No. You look around with the keys. A webcam is an extra: you set it up in the settings, then you turn your head instead.

**Is my video recorded?** No. Your browser reads the head movement on your device. It never saves or sends the video.

**Which data do you collect?** Settings and progress stay in your browser. We count visits anonymously. We collect driving
statistics only if you agree, and you can change that in the settings. Read the
[privacy notice](https://abuzar-rasool.github.io/fahrpruefung-simulator/privacy.html).

</details>

<details>
<summary><b>More pictures</b></summary>

<table>
  <tr>
    <td width="50%"><img src="docs/images/shoulder-check.jpg" alt="Looking over the left shoulder before turning"><br>Look over your shoulder before you turn.</td>
    <td width="50%"><img src="docs/images/zebra.jpg" alt="A pedestrian on a zebra crossing in Offenbach"><br>Stop for people at a zebra crossing.</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/images/bamberg.jpg" alt="Free drive through the shopping street Lange Straße in Bamberg, past a bus at its stop"><br>Drive through the old town of Bamberg.</td>
  </tr>
  <tr>
    <td><img src="docs/images/night-rain.jpg" alt="Driving at night with headlights and wipers on"><br>Drive in the dark or in the rain.</td>
    <td><img src="docs/images/report.jpg" alt="Result page: Nicht bestanden, with the main reason and a matching exercise"><br>See your biggest mistake and practise it.</td>
  </tr>
</table>

</details>

## For developers

With Git and Node.js 20 or newer:

```bash
git clone https://github.com/abuzar-rasool/fahrpruefung-simulator.git
cd fahrpruefung-simulator
npm install && npm start
```

Open http://localhost:8765/. Then read [how to help](CONTRIBUTING.md), the [architecture](docs/ARCHITECTURE.md) and
[how to add a city](docs/CITIES.md). AI agents start with [AGENTS.md](AGENTS.md). Report security problems
[in private](SECURITY.md).

## Licence and credits

**Source-Available.** You may read the code, run it for personal, non-commercial practice or learning, and fork it to send a pull
request. **You may not copy it, also not with AI tools.** Everything else needs written permission first, for example hosting,
commercial use and AI training. The [full licence](LICENSE) counts.

Map data © OpenStreetMap contributors. Buildings and aerial photographs, all edited: HVBG Hessen (Frankfurt, Offenbach), Geobasis NRW
(Paderborn) and Bayerische Vermessungsverwaltung – [www.geodaten.bayern.de](https://www.geodaten.bayern.de) (Bamberg,
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Street trees, edited: Baumkataster Stadt Frankfurt am Main
([dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0)). Material from others keeps its own licence: see [Credits](docs/CREDITS.md).
