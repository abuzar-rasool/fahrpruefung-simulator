# UX research: onboarding, main menu, loading screen, UI sound, palette and type

Scope: the browser driving-test simulator (Klasse B, three.js, keyboard/gamepad/wheel/touch, optional webcam head tracking; modes: Prüfungsfahrt, Üben mit Hilfen, Freies Fahren, Vorführfahrt). Goal: a cinematic, premium "big open-world game" feel for the menu and loading screen, using genre conventions only. No Rockstar or other studio logos, fonts, art, names or colour schemes are copied or imitated.

Confidence labels: **[fact]** = primary source or vendor docs; **[reported]** = press or interview coverage; **[heuristic]** = practitioner advice, no hard data.

---

## 1. Onboarding: first-time vs returning players

### What the evidence says

- **Text tutorials don't do much.** NN/g tested 70 users on 4 apps with "deck-of-cards" tutorials. People who skipped the tutorial did slightly better (94% vs 91% task success) and rated the tasks easier. NN/g's advice: skip instructional onboarding when you can, and teach in context. **[fact]** ([NN/g, Mobile tutorials](https://www.nngroup.com/articles/mobile-tutorials/), [NN/g, Onboarding: skip it when possible](https://www.nngroup.com/videos/onboarding-skip-it-when-possible/))
- **Learn by doing, in a safe space, spread out over time.** Celia Hodent's GDC 2016 talk on the UX of onboarding grounds this in how memory and attention work: teach in context, one thing at a time, then let players practise. **[reported]**: I found the session listing and a write-up, not the transcript or slides. ([GDC Vault, The Gamer's Brain Part 2](https://gdcvault.com/play/1022951/contactUs), [Game Developer write-up](https://gamedeveloper.com/design/video-inside-the-ux-of-onboarding-and-player-engagement)). Two related talks: "Prime, Teach, Observe" ([GDC Vault](https://gdcvault.com/play/1020131/Prime-Teach-Observe-Tutorializing-Innovative)) and Extra Credits "Tutorials 101" (2011) ([episode list](https://wikipedia.com/wiki/List_of_Extra_Credits_episodes)).
- **Portal and Celeste teach through level design.** Each new mechanic first shows up in a test chamber or room with no other risk around it, and only gets combined with other mechanics later. **[fact]** ([Game Developer, Examining organic tutorials](https://gamedeveloper.com/design/examining-organic-tutorials), [Analysis of player learning in Portal](https://gamedeveloper.com/design/analysis-of-game-concepts-and-player-learning-in-portal), [No more tutorials](https://gamedeveloper.com/audio/no-more-tutorials-how-to-convey-information-through-design))

### How specific games handle it

| Game | Pattern | Lesson for us |
|---|---|---|
| Forza Horizon 5 | Roughly 10-minute scripted "initial drive". Drops you into several cars and biomes in short 15–20 s beats, then finishes at the festival. It is a playable tour of the whole game, with characters talking to you "like a friend" rather than giving lessons. Character creation and choosing your first car come **after** the drive. **[reported]** ([GamesRadar](https://www.gamesradar.com/why-the-stunning-forza-horizon-5-intro-sequence-took-six-months-to-create), [The Loadout](https://www.theloadout.com/forza-horizon-5/opening-drive), [Digital Trends](https://digitaltrends.com/gaming/forza-horizon-5-hands-on)) | Put the player in the car within seconds. Setup and options can wait until they have had a taste. |
| Gran Turismo 7 | The Café "menu books" are a linear checklist that leads the player through the game. Licence tests are short, scored drills (bronze/silver/gold) that teach one skill each. Instructors are presented as friendly real people. Reviewers praised the map hub as a menu but criticised the Café for too much dialogue and clunky menus. **[reported]** ([GT7 manual: Café](https://gran-turismo.com/gb/gt7/manual/cafe/01), [GamesRadar](https://www.gamesradar.com/how-gran-turismo-7s-unconventional-mo-makes-it-a-real-racing-simulator-for-almost-everyone), [GameSpot](https://gamespot.com/reviews/gran-turismo-7-review-round-we-go-again/1900-6417837/), [Digital Trends review](https://digitaltrends.com/gaming/gran-turismo-7-review)) | Use bite-size drills (Schulterblick, Anfahren am Berg, Rechts vor Links) with a clear "next thing to do". Keep the talking short. |
| Euro Truck Simulator 2 | On first launch you create a profile and pick a **control method** (keyboard, gamepad or wheel) and a **gearbox** type (simple automatic … manual), then get one guided delivery job. Controls are saved per profile. **[reported]** ([gamepressure: first steps](https://www.gamepressure.com/eurotrucksimulator2/first-steps/z445d7), [Truck Sim wiki](https://trucksimulator.wiki.gg/wiki/Tutorials/Getting_Started/Euro_Truck_Simulator_2)) | Ask one question about the input device and one about the gearbox (Automatik/Schaltwagen). Nothing more before driving. |
| Mario Kart 8 Deluxe | Smart Steering and Auto-Accelerate are assists that are **on by default** and can be switched off per player. That lets beginners and experts play together, and it has helped disabled players. **[reported]** ([Nintendo Life](https://www.nintendolife.com/guides/what-is-smart-steering-and-how-to-turn-it-off-in-mario-kart-8-deluxe-explained), [AV Club](https://www.avclub.com/with-mario-kart-8-deluxe-the-best-mario-kart-ever-gets-1798261375)) | Treat "Üben mit Hilfen" as the default first mode. Assists should be visible toggles, not a hidden difficulty setting. |
| Celeste | Assist Mode is a set of separate toggles. The wording was rewritten after community feedback so it no longer felt judgmental, and the badge on assisted save files was removed. **[reported]** ([Vice](https://www.vice.com/en/article/celeste-assist-mode-change-and-accessibility)) | Never shame players for using aids ("Hilfen" ≠ "Easy"). |
| Rocket League | Separate Basic and Advanced tutorials, plus training packs. Many experienced players skip them, and guides warn against doing so. **[reported]** ([gamepressure](https://www.gamepressure.com/rocketleague/how-to-start-playing/z37a74)) | Offer skipping, but make the first drive itself the tutorial so skipping costs nothing. |
| Hitman (2016) | Guided Training in a staged "plywood" facility, then a Freeform run of the same level. **[reported]** ([GamesRadar](https://www.gamesradar.com/hilarious-brilliant-fakery-hitmans-tutorial), [StrategyWiki](https://www.strategywiki.org/wiki/HITMAN/Freeform_Training)) | Use the same short route twice: first with aids and prompts, then without. |
| Need for Speed (recent) | Opens on a scripted, high-stakes drive before the menus, the same "hook first" idea as FH5. **[heuristic / general knowledge]** | Show the game's best moment first. |

### Patterns to apply
1. **Teach by doing.** A 2–3 minute playable first drive is better than any slide deck.
2. **Progressive disclosure.** Introduce one new control per beat (Gas/Bremse → lenken → blinken → Spiegel → Schulterblick). Wait for each prompt to be done before showing the next.
3. **Contextual prompts.** Show the input glyph for the device that is actually being used (key, pad button or touch control). Prompts disappear once the action is done a set number of times. ([Android game-controller practices](https://developer.android.com/games/sdk/game-controller/recommended-practices))
4. **Skip for veterans.** Keep a visible "Überspringen" option. Also detect competence: if the player does the action before the prompt appears, never show that prompt.
5. **Returning players get Continue.** One button takes them back to the last mode and route, and shows their last result.
6. **Few choices before playing.** Only ask what changes the first minute (input device, gearbox). Head tracking is a "recommended upgrade" that can come later.

### Where the current build stands
- `#intro` is a Prev/Next/Skip **text slide deck**, which is the pattern NN/g found to be no better than skipping. **Replace it** with a playable first drive in practice mode.
- `#menu` shows a head-tracking CTA and four equally weighted mode buttons. First-time players face five choices at once.
- `#ob` (camera onboarding) is good, but it belongs **after** the first drive, triggered when the player first reaches a Schulterblick moment or chooses the test drive.
- Persistence already exists in `localStorage['fahrsim']` → `SIM.opt.introSeen`, `SIM.opt.htSetup`, `SIM.opt.cam` (`js/ui/settings.js`, `js/ui/menu.js`, `js/ui/onboard.js`). Reuse it and add `firstDriveDone`, `lastMode`, `lastResult {date, verdict, faults}` and `inputKind`.

---

## 2. Main menu design

**General rules [heuristic, broadly agreed]:**
- **One primary call to action.** It is the largest element and has focus by default. Continue goes first and Exit goes last. ([Kotaku, Ten commandments of menus](https://kotaku.com/the-ten-commandments-of-video-game-menus-5955855), [Apple WWDC17 game design session](https://developer-rno.apple.com/videos/play/wwdc2017/811/))
- **Three to five items** at the top level.
- A/Enter always confirms and B/Esc always goes back one level, never straight to the root. Keep focus states clearly separate from hover states. ([Xbox Accessibility Guideline 112](https://devdocs.xbox.com/gaming/accessibility/xbox-accessibility-guidelines/112))
- Menu transitions should take **≤ 300–500 ms**.
- Show input glyphs that match the device in use.

**How the reference games are structured** (described, not copied):
- **Open-world racers (Forza Horizon):** a "press any button" title card over live gameplay, then straight into the world. The pause menu is the hub, with tabs across the top for campaign, cars, online, settings and so on. The live world takes the place of a static menu background.
- **GT7:** the main menu is a stylised **bird's-eye town map**. Each building is a destination (Café, Garage, Licence Center, Brand Central). Reviewers liked how easy the map is to navigate. ([GTPlanet review](https://gtplanet.net/gran-turismo-7-review-return-of-the-king), [Digital Trends](https://digitaltrends.com/gaming/gran-turismo-7-review))
- **Big open-world crime/action games:** the start screen shows rotating full-bleed key art with bold condensed type. The pause menu has tabs (Map, Brief, Stats, Settings, Game). The look comes from photo-art and strong type, not from many widgets.
- **Cyberpunk 2077:** a vertical text list (Continue, New Game, Load, Settings, Credits, Quit) in a strong house style with glitch and motion accents over an animated backdrop. A GDC session covers the UI work. ([GDC Vault: User Interface in Cyberpunk 2077](https://gdcvault.com/play/1034160/User-Interface-in-Cyberpunk-2077), [interfaceingame critique](https://interfaceingame.com/articles/cyberpunk-2077-ux-ui-critique))

**Common thread:** a live or animated scene behind the menu, a short left-aligned vertical list, one dominant action, a large condensed display face, and sounds on focus and confirm.

---

## 3. Loading screens

**What makes a good one:**
- **Honest progress.** Fake bars that stall at 95–99% make people think the app has frozen. Walmart Labs dropped a simulated bar for this reason. Use a determinate bar only when you can measure progress. Otherwise use an indeterminate indicator plus a status line. **[reported]** ([Walmart Labs](https://medium.com/walmartlabs/designing-a-loading-screen-to-fit-your-app-f044bda4f6bf), [Apple HIG: Loading](https://developer-mdn.apple.com/design/human-interface-guidelines/patterns/loading))
- **Acceleration feels faster.** In Harrison et al. (UIST 2007), bars that sped up toward the end were perceived as shorter than linear bars of the same duration. **[fact]** ([CMU repository](https://kilthub.cmu.edu/articles/journal_contribution/Rethinking_the_Progress_Bar/6470396/1), [author page](https://chrisharrison.net/index.php/Research/ProgressBars)). Weight early, cheap items low and late, heavy items (GPU warm-up) high. Never move the bar backwards.
- **Don't flash a loader on fast loads.** Show nothing for the first ~300 ms. Once it is visible, keep it up for at least ~600 ms so it doesn't flicker. **[heuristic]**
- **Give the wait some content.** Full-bleed art, one tip per screen, and a status line. Loads over 10 s should say what is happening. **[reported]** ([Walmart Labs](https://medium.com/walmartlabs/designing-a-loading-screen-to-fit-your-app-f044bda4f6bf)). Stylised photo-art loading cards are a common genre convention ([GTA wiki: entry screen](https://gta.wiki/w/Entry_Screen)). Do it with our own renders of our own town.
- **"Press any key to continue"** after loading finishes doubles as the Web Audio unlock (see below) and lets the player read the tip.

**Web-specific techniques [fact]:**
- **`fetch` with byte progress:** read `response.body.getReader()` and compare against `Content-Length` for large assets (HDRI, city audio, textures). Run independent groups with `Promise.all`.
- **three.js `LoadingManager`:** callbacks are `onStart(url, loaded, total)`, `onProgress(url, loaded, total)`, `onLoad()`, `onError(url)`. Progress counts **items, not bytes**, and `itemsTotal` grows as new loads start, so `onLoad` can fire early and the percentage can drop. Register all loads up front and use a monotonic, weighted progress value. ([three.js LoadingManager](https://threejs.org/docs/pages/LoadingManager.html))
- **Decode images before showing them:** `await img.decode()` before inserting loading art, so it doesn't paint half-decoded or cause jank. ([MDN decode()](https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/decode))
- **Warm the GPU:** `await renderer.compileAsync(scene, camera)` uses `KHR_parallel_shader_compile` to avoid first-frame shader hitches. `renderer.initTexture(tex)` uploads textures ahead of time. ([three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html))
- **Audio:** fetch → `arrayBuffer` → `ctx.decodeAudioData()`. Decoding works on a suspended context, so do it during loading.

**Autoplay and user activation [fact]:**
- An `AudioContext` created before the user has interacted starts **`suspended`**. Call `resume()` from an input handler, then check `ctx.state === 'running'`. Chrome also auto-resumes once a source node's `start()` is called after interaction. ([Chrome: autoplay](https://developer.chrome.com/blog/autoplay), [Chrome: Web Audio, autoplay and games](https://developer.chrome.com/blog/web-audio-autoplay), [MDN autoplay guide](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay))
- **Events that grant user activation:** `keydown` (except **Esc** and reserved keys), `mousedown`, `pointerdown` (mouse), `pointerup` (non-mouse), `touchend`. **Gamepad buttons do not count** in today's browsers. ([MDN User activation](https://developer.mozilla.org/en-US/docs/Web/Security/User_activation), [Firefox bug 1679817](https://bugzilla.mozilla.org/show_bug.cgi?id=1679817), [WebKit bug 264179](https://bugs.webkit.org/show_bug.cgi?id=264179))
- `navigator.getAutoplayPolicy('audiocontext')` lets you check up front where it is supported.

---

## 4. UI sound design

**Typical set:** focus/hover tick, confirm, back/cancel, error/blocked, screen-transition whoosh, toggle on/off, a "result" sting, and an ambient music or ambience bed.

**Guidelines [heuristic unless marked]:**
- Sound should follow the UI hierarchy. Commits (confirm) are the most prominent, focus ticks are quiet, and **mouse hover should be nearly silent or have no sound**, so the cursor doesn't "machine-gun" across the list. Silence is a design tool too. ([Material: Applying sound to UI](https://m2.material.io/design/sound/applying-sound-to-ui.html), [Material: About sound](https://m2.material.io/design/sound/about-sound.html), [Audiokinetic: UI audio from a UI design perspective](https://www.audiokinetic.com/en/approaching-ui-audio-ui-design-perspective-2))
- Ticks and clicks: 10–60 ms. Confirms: < 200 ms. Whooshes: 250–400 ms, about as long as the visual transition.
- Loudness: console games have mixed to about **−23/−24 LUFS integrated** (Sony ASWG). **[reported]** ([Designing Sound interview with Garry Taylor](https://designingsound.org/2012/07/30/video-games-and-loudness-standards-interview-with-sonys-garry-taylor/), [GANG IESD mix levels](https://www.audiogang.org/wp-content/uploads/2015/04/IESD-Mix-Ref-Levels-v03.02.pdf)). In practice, put UI on its own gain bus about 12–18 dB under peak engine level, with peaks ≤ −6 dBFS. Duck the music bed by about 6 dB during the briefing voice or text.
- Add ±3–5% random pitch on repeated ticks to avoid fatigue. Respect a "UI-Sounds" volume slider and mute when `document.hidden`.

**Sources and licences:**

| Source | Licence | Notes |
|---|---|---|
| [Kenney UI Audio](https://kenney.nl/assets/ui-audio) (50 assets) | **CC0 1.0** (public domain dedication) | No attribution required, but credit it in `docs/CREDITS.md` anyway. |
| [Freesound](https://freesound.org/help/faq/) | **Per file:** CC0, CC BY (4.0/3.0), CC BY-NC, or legacy Sampling+ | Filter to **CC0**, or CC BY with attribution in `docs/CREDITS.md`. **Avoid BY-NC and Sampling+.** Downloading needs a Freesound account, which the owner has to do. |
| Sonniss "GameAudioGDC" bundles | Royalty-free, commercial use, **no attribution**. Terms change by year, and **2024+ forbids AI training** (reported). Other limits (for example redistributing the raw files as a library) are unverified. | Read the `License.pdf` in that year's download before using anything. ([80.lv](https://80.lv/articles/the-gameaudiogdc-bundle-by-sonniss), [BPB on the 2024 terms](https://bedroomproducersblog.com/2024/06/27/sonniss-gdc-2024/)) |
| **Procedural Web Audio** | Your own code, no licence issue | **Recommended** for ticks, confirms, whooshes and toggles. Zero bytes to load, tunable, and consistent across the set. Use recorded assets only for the music bed and the result sting. |

---

## 5. Colour and type

### 5.1 Critique of the yellow brand colour `#f7c600`
1. **It collides with fault colours, which is a functional problem.** In an OKLab colour-distance check with colour-vision-deficiency simulation (Machado 2009), brand yellow vs the minor-fault orange `#ffa200` comes out at **ΔE 0.087 for normal vision and 0.056 for deuteranopia**. That is nearly indistinguishable. A brand-yellow highlight next to a minor-fault chip reads as a fault.
2. **It means things on German roads.** Yellow markings are **temporary markings** that override the white ones in work zones (StVO; [BASt](https://www.bast.de/EN/Traffic_Engineering/Subjects/markierungen.html)). Yellow is also the background of ordinary Wegweiser signs outside motorways. In ISO 3864, yellow with black means **hazard or caution** ([ISO 3864](https://www.wikipedia.org/wiki/ISO_3864)). Together this makes the UI read as roadworks or a warning sign, not as a premium game.
3. **The existing fault colours are also too close.** Minor `#ffa200` vs serious `#ff6a3d` gives ΔE **0.132 normally and 0.089 for deuteranopia**. Move serious toward a true red, `#ff4d5a`, which raises it to 0.197 / 0.131. Once yellow is out of the brand, minor can stay a pure amber.
4. **Green vs amber is the weakest pair in the whole system.** Good `#3ecf73` vs minor `#ffa200` measures **0.080 for protanopia and 0.099 for deuteranopia**, and good vs serious measures 0.070 for deuteranopia. Moving good to a bluer mint, `#3dd6b0`, raises the smallest distances to 0.152 (vs minor), 0.127 (vs serious), 0.158 (vs violet) and 0.136 (vs route blue), and it still reads as green. Even so, a shape plus a label is **mandatory** for good/minor/serious (● good, ▲ minor, ■ serious, WCAG 1.4.1). Colour alone cannot carry this distinction for every player.

Scope of the change: `#f7c600` is hardcoded in the SVGs in `index.html` (`#tWheel`, `#tRotate`, `#bHtCta`) and in `public/brand/fahrsim-logo-light.svg`, `fahrsim-logo-dark.svg` and `fahrsim-icon.svg`. A new palette means a logo update too.

### 5.2 Base: "Night asphalt" (shared by all options)

| Token | Hex | Contrast of ink on it |
|---|---|---|
| `--bg` | `#0b1017` | ink 16.96, dim 8.48, mute 5.44 |
| `--surface` | `#121923` | ink 15.70, dim 7.85, mute 5.04 |
| `--surface-2` | `#1a2330` | ink 14.07, dim 7.03, mute 4.51 |
| `--ink` | `#eef2f6` | |
| `--dim` | `#a3aebb` | |
| `--mute` | `#7f8a98` | AA for body text on all surfaces |

Semantic colours, kept distinct from the accent:

| Token | Hex | On bg / s1 / s2 | Note |
|---|---|---|---|
| `--good` | `#3dd6b0` (was `#3ecf73`) | 10.40 / 9.62 / 8.62. Ink `#04170f` on fill: 10.09 | bluer mint, separates better from amber and red under CVD |
| `--warn` (minor) | `#ffa200` | 9.47 / 8.76 / 7.85 | unchanged |
| `--serious` | `#ff4d5a` (was `#ff6a3d`) | 5.87 / 5.43 / 4.87 | more red, separates better from minor |
| `--fault` | `#d0202f` | 3.57 / 3.30 / 2.96 | **fill only** (white text on it). Use `--fault-text #ff6b74` for text. |

### 5.3 Accent options
CVD columns: smallest OKLab distance from the accent to the good, minor and serious colours across normal, protan, deutan and tritan simulation. Higher is safer, and below ~0.1 counts as risky.

| Option | Accent (text/lines) | Fill + ink on fill | Contrast on bg / s1 / s2 | Smallest CVD distance to a fault colour | Domain fit | Risk |
|---|---|---|---|---|---|---|
| **A. "Ambient Violet"** (recommended) | `#a68bff` | fill `#a68bff` + ink `#120a2e` = **7.00:1** | 7.05 / 6.52 / 5.85 | **0.140** (good, tritan). All others ≥ 0.17. With the new good `#3dd6b0`: ≥ 0.158. | Night-time ambient interior lighting and instrument glow. **No German road sign uses violet**, so it can't be confused with signage or faults. | Less obviously "car". Make it feel automotive through the art and motion. |
| B. "Autobahn Blue" | `#7fb0ff` (text), `#4d8dff` (lines) | fill `#1d5fd1` + white = **5.82:1** | text 8.68 / 8.04 / 7.20. `#4d8dff` 5.97 / 5.53 / 4.95 | **0.107** (good, tritan). Others ≥ 0.24. | Echoes Autobahn and information signs (RAL 5017). Already used by the `#nav` panel. | Blends into blue signs in the 3D world and into the navigation panel. Generic "tech blue". |
| C. "Dashboard Cyan" | `#2fd8e6` | fill `#2fd8e6` + ink `#03161a` = **10.66:1** | 10.98 / 10.16 / 9.11 | **0.068** (good, tritan). Only 0.143–0.152 vs good in the other simulations. | Cool LED instrument cluster. | Too close to the "good" green. A cyan CTA next to a green "good" chip is ambiguous. |

**Recommendation: Option A, Ambient Violet,** set up as a three-role system:
- **Violet** = you and the game: CTA, focus ring, selection, brand.
- **Blue** = the route: navigation only, as on real signs.
- **Green / amber / red** = the examiner's assessment, used for nothing else.

**Caveat:** violet `#a68bff` vs route blue `#4d8dff` measures only **0.024 for protanopia** (0.072 for deuteranopia), so to protanopes they look like the same blue. That is acceptable only because the route never depends on hue: it lives in a fixed top-left panel with arrow and distance glyphs, and violet appears mainly in menus and as the focus ring, rarely in the driving HUD. Don't put violet elements inside or next to the nav panel.

Focus ring: 2 px `#a68bff` plus a 2 px `#0b1017` gap. Decorative backgrounds and loading art use a "blue hour" gradient: `#0b1017 → #18203a → #2a2350 → #3b2f6b` at the horizon. That is original night-drive art, not a sunset scheme.

### 5.4 Fonts (all SIL Open Font License 1.1; self-host woff2 in `public/fonts/`, because the CSP is `font-src 'self' data:`)

Checked against the Google Fonts repo metadata and the actual font files (cmap/GSUB): every candidate has umlauts and ß.

| Font | Role | Licence | ẞ (U+1E9E) | Tabular figures | Verdict |
|---|---|---|---|---|---|
| **Archivo** (variable, wdth 62–125, wght 100–900) | Display (wdth ~62–70, wght 800) and HUD numbers | OFL 1.1 | yes | `tnum` yes | **Recommended display font.** One file covers condensed headlines and numbers. |
| **Inter** (variable, opsz + wght) | UI body | OFL 1.1 | yes | `tnum` yes | **Recommended UI font.** Subset to Latin to keep it small. |
| Manrope | UI alternative | OFL 1.1 | yes | `tnum` yes | Good, warmer than Inter. |
| Space Grotesk | UI/numbers alternative | OFL 1.1 | yes | `tnum` yes | Quirky, more "tech". |
| Bebas Neue | Display alternative | OFL 1.1 | yes | digits tabular by default | Caps only, one weight. |
| Anton | Display alternative | OFL 1.1 | yes | **no** (proportional digits, no `tnum`) | Fine for titles, not for the speedometer. |
| Oswald | Display alternative | OFL 1.1 | yes | **no** | Same as Anton. |
| Barlow / Barlow Condensed | Alternative pair | OFL 1.1 | **no** | `tnum` yes | Works, since CSS `uppercase` turns ß into "SS", but the capital ẞ is missing. |
| Saira (variable wdth 50–125) | Display alternative | OFL 1.1 | yes | `tnum` yes | Rounded, sporty. |

Pairing: **Archivo Condensed ExtraBold** for titles and HUD numbers (`font-variant-numeric: tabular-nums`) + **Inter** for UI text. Use `lang="de"` so `text-transform: uppercase` handles ß correctly. Preload only the two woff2 files the menu needs.

---

## 6. Recommended spec

### (a) First-run flow (no `firstDriveDone`)
1. **Boot and load (0–3 s).** Full-bleed loading art with the logo, a status line and an honest weighted progress bar. Everything decodes in the background: audio buffers, `img.decode()`, `compileAsync`.
2. **Title card: "Klicken oder Taste drücken · Click or press a key"**, shown over the live town scene (slow cinematic camera). The first `pointerdown`/`keydown` (not Esc)/`touchend` calls `ctx.resume()`, checks `ctx.state === 'running'`, and starts the ambience. Browser differences:
   - **Chromium:** a gamepad press can be read via polling, but it doesn't unlock audio. Continue silently and show a small "(speaker icon) Klicken für Ton · Click for sound" chip until the context is running.
   - **Firefox:** gamepads aren't exposed until the page has had a click or key press, so a gamepad-only press on the title card may not register at all. The prompt therefore asks for a click or key.
3. **One choice screen with two questions, both pre-filled from detection:**
   - Input: Tastatur / Gamepad / Lenkrad / Touch, auto-selected from the last input event.
   - Gearbox: Automatik (default) / Schaltwagen.
   - Then a "Los geht's" button.
4. **First drive (2–3 min, practice mode, aids on).** A short loop through the real town, with one new skill per beat: anfahren → lenken → bremsen at a Stop sign → blinken → Spiegelblick → Schulterblick (keyboard fallback shown) → Rechts vor Links → anhalten. Each prompt shows the glyph for the current device and disappears once the action is done. Prompts the player has already done are never shown. "Überspringen" stays available.
5. **Mini-debrief (10 s).** "So bewertet der Prüfer" (how the examiner scores you): show one good, one minor and one serious example, each with its icon and colour. This is where the semantic colours get taught.
6. **Upgrade offer:** "Kopf-Tracking für echten Schulterblick?" Opens `#ob` (camera), with "Später" as an equally visible option.
7. **Main menu** with the primary CTA **"Prüfungsfahrt starten"** (start test drive) and "Weiter üben" (keep practising) as secondary. Set `firstDriveDone`, `introSeen` and `inputKind`.

### (b) Returning-player flow
1. Loading → title card (keypress also unlocks audio) → **main menu with "Weiterfahren · Continue" focused**. Continue resumes `lastMode` and `lastRoute`, with a one-line summary such as "Letzte Prüfung: nicht bestanden · 2 Fehler (Vorfahrt) · gestern".
2. Enter or A from the title card goes straight into Continue. That is two presses from loading to driving.
3. After a new release, show one dismissible "Neu" card. Never block the player with it.

### (c) Menu structure
Left-aligned vertical list over the live 3D scene (a slow drive-by camera, with dusk or night set by the conditions):
1. **Weiterfahren · Continue** (primary, only shown when progress exists)
2. **Prüfungsfahrt · Test drive** (primary for first-timers)
3. **Üben mit Hilfen · Practice** → submenu of drills (Schulterblick, Anfahren am Berg, Einparken …)
4. **Freies Fahren · Free drive**
5. **Vorführfahrt · Demonstration**
6. **Einstellungen · Settings** (input, head tracking, audio, graphics, language)

Footer: input glyph hints (Enter/A Auswählen · Esc/B Zurück), version, privacy link. The head-tracking prompt becomes a compact status chip ("Kopf-Tracking: aus · einrichten") instead of a big CTA. Keyboard, gamepad (D-pad/stick + A/B) and touch all use one focus model. Focus is visible and transitions take ≤ 300 ms.

### (d) Loading screen
- **Art:** a full-bleed still rendered from our own town scenes (night street, rain-wet asphalt, roundabout at blue hour) with light grading and grain. Rotate cards every 8 s on long loads. Decode before showing.
- **Type:** big condensed Archivo title of the route or district ("Innenstadt · Prüfungsroute 3").
- **One tip per load**, bilingual, from the Prüfungs-tips pool (for example "Schulterblick vor jedem Fahrstreifenwechsel").
- **Progress:** a thin bar with weighted, monotonic steps (fetch 40% · decode 20% · build scene 15% · `compileAsync` 25%), lightly eased toward the end and never moving backwards. A status line ("Shader werden vorbereitet…"). An indeterminate shimmer when a step can't be measured.
- **Behaviour:** don't show it at all if loading takes < 300 ms, and keep it up at least 600 ms once shown. When done, the bar turns into "Weiter mit beliebiger Taste" (Enter / click / tap), which also unlocks audio. Have a `prefers-reduced-motion` variant with no Ken-Burns pan.

### (e) UI sounds (procedural Web Audio unless noted; UI bus about −18 dB under the engine mix)

| Event | Character | Duration | Recipe |
|---|---|---|---|
| Focus move (keyboard/pad) | Soft high tick, glassy | 25–40 ms | Sine 2.2 kHz with fast exponential decay, ±4% random pitch |
| Mouse hover | None, or the focus tick at −10 dB | – | Off by default |
| Confirm | Two-note rising "blip", warm | 120–160 ms | Triangle 660 → 990 Hz, short attack |
| Back/cancel | Single falling note | 80–120 ms | Triangle 660 → 440 Hz |
| Error/blocked | Low muted double-thud | 150 ms | Sine 180 Hz ×2, lowpassed |
| Toggle on / off | Click + up/down pitch | 50–70 ms | Filtered noise burst + sine 1.2/0.9 kHz |
| Screen transition | Airy whoosh | 250–350 ms | Bandpassed white noise, filter sweep 600 → 3 kHz, matches the visual |
| Title "press any key" | Low swell plus engine start | 0.8–1.2 s | Recorded engine start (own or CC0) under a sine pad |
| Result sting: bestanden / nicht bestanden | Short major chord / soft minor two-note | 1.0–1.5 s | Synth pad, or a CC0 asset credited in `docs/CREDITS.md` |
| Menu ambience bed | Distant town ambience with a soft synth pad | loop | Reuse the existing city ambience at low level, ducked about 6 dB under voice and text |

### (f) Palette and fonts

```css
:root {
  --bg:#0b1017; --surface:#121923; --surface-2:#1a2330; --line:rgba(255,255,255,.12);
  --ink:#eef2f6; --dim:#a3aebb; --mute:#7f8a98;
  --brand:#a68bff; --brand-ink:#120a2e;            /* Ambient Violet: CTA, focus, selection */
  --route:#4d8dff; --route-text:#7fb0ff;           /* navigation only */
  --good:#3dd6b0; --good-ink:#04170f; --warn:#ffa200; --serious:#ff4d5a;
  --fault:#d0202f; --fault-ink:#ffffff; --fault-text:#ff6b74;
  --art-gradient: linear-gradient(180deg,#0b1017 0%,#18203a 55%,#2a2350 85%,#3b2f6b 100%);
  --display:'Archivo', 'Bahnschrift', system-ui, sans-serif; /* wdth 62–70, wght 800 */
  --ui:'Inter', 'Segoe UI', system-ui, sans-serif;
}
```

Fonts: **Archivo** (display and numbers, OFL 1.1) + **Inter** (UI, OFL 1.1), both self-hosted as subset woff2 under `public/fonts/` with `@font-face` and `font-display: swap`. Keep each font's OFL.txt next to its files and list them in `docs/CREDITS.md`.

---

### Method notes
- Contrast ratios use the WCAG 2.x relative-luminance formula.
- CVD distances use Machado 2009 (severity 1.0) simulation in linear RGB, measured as OKLab Euclidean distance. Scripts were run locally and are not shipped.
- Font glyph and `tnum` checks were run with fontTools on the upstream google/fonts files.
- Not verified: the full current StVO text, the Sonniss 2026 licence file, and whether NFS or GT7 currently let you skip their openings.
