# Credits and licences

Most vehicles, the cockpit, fallback pedestrians, trees and props come from the project’s Blender scripts.
The following additional assets are bundled locally.

## Offenbach street detail

- Six adult characters and their walk and idle animations from [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9), copyright 2020 Microsoft, MIT.
  The licence ships in `public/licenses/Microsoft-Rocketbox.txt`. Retargeted, converted and compressed by `tools/build_rocketbox.py`.

- [Maya](https://www.innerscene.com/tools/library/3d-parts/relaxed-walk-maya-3d-person-animated-2c6669a2) and
  [Sam](https://www.innerscene.com/tools/library/3d-parts/relaxed-walk-sam-3d-person-animated-732f1206)
  by Innerscene, based on MakeHuman, CC0. Meshes and embedded maps simplified with
  `tools/build_people.py`. The renderer synthesizes walk and standing poses on their skeletons.
- [Tevy](https://tevy.dev/models.json), CC0 1.0. The 18 models in `assets/street` include four pedestrians,
  seven vehicles, four tree species, a bicycle, a scooter and a chalkboard. The source paths, levels of
  detail and checksums are in [the asset manifest](../tools/street-assets.json). Textures were recompressed,
  trouser seams adjusted on the walking rigs and nearby parked vehicles batched by material.
- [Potted Plant 01](https://polyhaven.com/a/potted_plant_01) by Rico Cilliers, Poly Haven, CC0.
  `tools/build_planter.py` reduces the geometry and bakes diffuse colour and occlusion into vertices.
- Shop locations, names and categories in the Offenbach tile index are derived from
  [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0.
  Facade assignment is estimated. Interiors, colours, signage and decoration are illustrative.
- Shop interiors, apartment windows, road surfaces, walls, fabrics and leaf textures were generated with ImageGen.

## Code (loaded by the page)

| Component | Licence | Where |
|---|---|---|
| three.js and its GLTFLoader (npm package `three`, bundled by Vite; full notice in `public/licenses/three.txt`) | MIT, © 2010-present three.js authors | https://threejs.org |
| MediaPipe Tasks Vision 0.10.14 and the Face Landmarker model (head tracking, loaded only when the camera is switched on) | Apache 2.0, © Google | https://ai.google.dev/edge/mediapipe |

## Real town maps (`js/data/towns.js`)

The street layouts of Offenbach am Main and Hanau come from OpenStreetMap: map data © OpenStreetMap contributors,
available under the Open Database Licence (ODbL 1.0, https://www.openstreetmap.org/copyright). `tools/build_towns.js`
fetches them once from the Overpass API and simplifies them (merges dual carriageways, rounds bends, drops dead ends);
the derived data stays under the ODbL. The home screen names OpenStreetMap when a real town is chosen; Help shows the full attribution
under "Sources and licences".

## Real buildings (`js/data/buildings_offenbach.js`, `js/data/buildings_hanau.js`)

3D-Gebäudemodelle LoD2: HVBG Hessen, dl-de/zero-2.0, bearbeitet. The measured building shapes (walls, flat, gable
and hip roofs) of the whole game area of each real town come from the LoD2 building models of the Hessische
Verwaltung für Bodenmanagement und Geoinformation, published under the Data licence Germany – Zero – 2.0
(https://www.govdata.de/dl-de/zero-2-0), which asks for no conditions. `tools/build_buildings.js` fetches them from
the INSPIRE WFS of Hessen, moves them into game coordinates and drops buildings that would stand on a game road
(edited). The test-centre buildings and yards are drawn by the game from these shapes and from the Hessen DOP20
aerial photographs (also dl-de/zero-2.0); the outdated 2020 hall at the Hanau site is replaced by the hall seen on the
2023 photograph. The ground under the buildings (car parks, yards, service roads, parks, woods, water, single trees,
tree rows, fences, walls and hedges) comes from OpenStreetMap (© OpenStreetMap contributors, ODbL) and stays under the
ODbL.

## Lawns, paved ground and street trees of the cities (`public/towns/*/v1/cover.bin`)

Digitale Orthophotos DOP20 (colour infrared): HVBG Hessen, dl-de/zero-2.0, bearbeitet.
`tools/build_ground_cover.js` reads the aerial photographs from the map service of the Hessische Verwaltung für
Bodenmanagement und Geoinformation, compares the near-infrared and red channels to tell living plants from paving, and
keeps one green or paved cell per 2.5 m near the streets. No aerial photograph is in the repository or in the game.

Species, height and crown width of Frankfurt's street trees come from the
[Baumkataster Stadt Frankfurt am Main](https://offenedaten.frankfurt.de/dcat/dataset/de-he-frankfurtam-baumkataster_op.html),
dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0), bearbeitet: matched to the trees already in the city data and grouped
into the tree shapes of the game.

## Street facts of the cities (`public/towns/*/v1/facts.json`)

`tools/build_street_facts.js` cuts the areas of the cities out of the sources below, snaps them to the streets of the
game and counts them per junction, street or stop (edited). Each pack repeats the source notes in its key `sources`.
The file is a collection of separate tables. **Each table keeps the licence of its own source** and names it in its key
`licences`. The columns `edge`, `s`, `side` and `nodes` only point to a street of the map (`graph.json`, ODbL 1.0).
Only `stops` joins two sources: place and name come from the stop pole in OpenStreetMap where one is near, otherwise from
the timetable; lines and departures always come from the timetable. So both licences hold for this table.
The game uses the tables for the traffic on each street, the cyclists, and the names, lines and buses of the stops. The
zebras and stops that the game draws stand at the `streetPoints` of `graph.json` (© OpenStreetMap contributors, ODbL 1.0);
points on streets that cannot carry them are left out.
The menu shows the notes under *Help › Sources* (*Quellen*), next to the map credits.

| Content | Source | Licence |
|---|---|---|
| `accidents`, `scenes`: accident hotspots 2021–2025 (accidents with injured people that involve a car), with their usual partner, time of day, light and road surface at the practice junctions | [Unfallatlas](https://unfallatlas.statistikportal.de/), © Statistische Ämter des Bundes und der Länder, files from [Open.NRW](https://www.opengeodata.nrw.de/produkte/transport_verkehr/unfallatlas/), bearbeitet | dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0) |
| `stops`: position and name of the stops; `crossings`, `places`: position of the crossings, schools, kindergartens and playgrounds | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) | ODbL 1.0 |
| `stops`: lines and departures of the stops, position and name where the map has no pole | DELFI e.V. / [GTFS.DE](https://gtfs.de/), bearbeitet | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/) |
| `traffic`: vehicles per day on Frankfurt's streets | [Verkehrsmengen 2019–2023](https://geowebdienste.frankfurt.de/Verkehrsmengen?service=WFS&request=GetCapabilities), Stadt Frankfurt am Main, Straßenverkehrsamt, bearbeitet | dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0) |
| `traffic`: vehicles per day on motorways and federal roads | Dauerzählstellen 2024 and 2025, [Bundesanstalt für Straßen- und Verkehrswesen (BASt)](https://www.bast.de/), bearbeitet | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/) |

## Frankfurt skyline (`js/data/skyline.js`)

`tools/build_skyline.js` takes the position, size and height of every building part of at least 70 m from the LoD2 tiles
of the shipped cities (HVBG Hessen, dl-de/zero-2.0, bearbeitet). The Europaturm and the European Central Bank stand
outside those tiles; their position and height are entered by hand as plain facts.

## Real traffic signs of Offenbach (`public/towns/offenbach/v1/graph.json`, key `msigns`)

Verkehrszeichen: [Mapillary](https://www.mapillary.com), bearbeitet. The places, types and facing directions of the real
traffic signs in the whole-city mode come from the Mapillary map features: data that Mapillary extracts from street-level
photos. Section 11 of the [Mapillary Terms of Use](https://www.mapillary.com/terms) (effective 15 February 2024, read on
23 December 2026) says that an application with such data must visibly show the Mapillary logo and link to the Mapillary
homepage; Help shows both under "Sources and licences". Section 3 names CC BY-SA for content of other users, such as the
photos. The terms name no Creative Commons licence for the extracted data, so none is claimed here; this question is open.
`tools/mapillary_signs.js` fetches them once from the Mapillary API v4 into a local cache outside the repository, and
`tools/city_signs.js` (run by `tools/build_city.js`) keeps the signs that matter for driving, snaps each one to the
nearest street and its direction of travel, and drops duplicates (edited). The signs are drawn with the sign images listed
in [SIGNS.md](SIGNS.md). The credit text inside the published `graph.json` still has the older wording until the next build.

`public/brand/mapillary-logo.png` is the official Mapillary logo for dark backgrounds, unmodified, from the
[Mapillary press kit](https://www.mapillary.com/press-kit) (`logos.zip`, v0.0.4). It is a trademark of Mapillary and appears
only as the attribution that section 11 asks for. The "Logo usage guidelines" in the kit allow no change of colour, spacing,
typeface or proportions.

## Town sounds

When the recordings below cannot load, the simulator synthesizes the church bells, tram, bus and birds locally with Web
Audio. Those waveforms in `js/audio/city-clips.js` are original project code and share its licensing status. There are
no voices outside shops or at the school.

## Audio generated with ElevenLabs (`public/audio/ui.bin`)

The menu music bed and the menu sounds were generated with ElevenLabs on a paid (Creator) plan in December 2026,
then trimmed, looped, faded, peak-normalised to -1.5 dBFS, encoded as AAC-LC 44.1 kHz (afconvert), and packed into a
single non-standalone game asset bundle (`public/audio/ui.bin`, built by `tools/pack_ui_audio.js`) incorporated into
Glowlane. The game sets each clip's playback gain in `js/audio/uisfx.js` so it sits at the K-weighted level of the
procedural sound it replaces (measured by rendering both in Chrome). Every kind keeps its procedural sound as
fallback. Under Glowlane's [LICENSE](../LICENSE), this bundled game audio may not be extracted, copied, or
redistributed outside Glowlane.

Licence facts as checked on 6 December 2026 (terms "Last updated: 09 October 2026"):

- Paid plans include a commercial licence; output of Beta Services may not be used commercially. None of the models
  used here is labelled beta. https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform
- Sound effects (ElevenCreative Terms, Exhibit 4): output may be used in games and applications where the plan
  permits commercial use, only combined with other material; it may not be distributed on a standalone basis, as
  isolated audio files or samples, or in a sound library. No attribution is required.
  https://elevenlabs.io/creative-terms
- Music (Eleven Music Terms, Creator plan): "For Individual Use Only"; all online and offline commercial use except
  film, TV, radio and Studio Games; no attribution required. A Studio Game is a monetised game that is not an Indie
  Game; an Indie Game has made under $500,000 since release, from a developer whose game revenue was under
  $1,000,000 in its last financial year. If the game stops qualifying, there are 60 days to move to a plan that
  allows Studio Games. https://elevenlabs.io/eleven-music-model-specific-terms

| File | Length | Model | Settings | Prompt | Processing |
|---|---|---|---|---|---|
| `menu-bed.m4a` | 46.0 s (loop 0.5 s to 45.5 s) | `music_v2_5` | 58 s, instrumental, mp3_44100_128 | Calm minimal ambient electronic bed for a late-night drive menu screen. Warm soft analog-style pads, gentle sustained chords in D major, a subtle slow pulse of muted low synth at 76 BPM, airy high shimmer, cool and clean. Constant steady energy from start to end, no intro, no build, no outro, no fade, no drums, no melody, no lead, no vocals, sparse and spacious, designed to loop seamlessly. | 57 beats (45.0 s) from 0.75 s, 2 s equal-power crossfade of the tail into the head, 0.5 s of wrap-around padding on both ends so the loop points sit inside periodic audio; 80 kbps stereo |
| `reveal.m4a` | 1.6 s | `eleven_text_to_sound_v3` | 2.0 s, influence 0.55 | Gentle airy swell resolving into a soft clean two-note glassy chime, modern premium car welcome sound, calm night, refined and minimal, no music, no voice | from onset, 0.4 s fade-out; mono 80 kbps |
| `pass.m4a` | 1.6 s | `eleven_text_to_sound_v3` | 2.0 s, influence 0.55 | Warm satisfying success chime, soft rising major chord of glassy bell tones with gentle shimmer, premium and calm, not cartoonish, no voice | 0.4 s fade-out; stereo 128 kbps |
| `fail.m4a` | 1.5 s | `eleven_text_to_sound_v3` | 2.0 s, influence 0.55 | Gentle soft descending two-note muted tone over a warm low pad, calm and kind, not harsh, not mocking, premium interface, no voice | from onset, 0.35 s fade-out; mono 80 kbps |
| `confirm.m4a` | 0.8 s | `eleven_text_to_sound_v3` | 1.2 s, influence 0.6 | Refined modern car start-up confirmation: a soft low damped thump followed by a gentle warm rising tonal swell, clean and premium, quiet night, no engine roar, no beep, no music | from onset, 0.25 s fade-out; stereo 128 kbps; the game layers the procedural shimmer on top |
| `whoosh.m4a` | 0.4 s | `eleven_text_to_sound_v3` | 0.6 s, influence 0.6 | Soft airy swipe whoosh for a modern interface screen transition, smooth gentle air movement, clean, no tone, no music | 0.12 s fade-out; stereo 128 kbps |
| `error.m4a` | 0.4 s | `eleven_text_to_sound_v3` | 0.5 s, influence 0.7 | Soft muted double low tap, gentle negative feedback of a premium car touchscreen, dry, not a harsh buzzer, no music | 0.12 s fade-out; mono 80 kbps |
| `select.m4a` | 140 ms | `eleven_text_to_sound_v3` | 0.5 s, influence 0.75 | Premium car dashboard push button press, soft tactile click with a subtle low damped thump, dry, clean, modern luxury interior, no beep, no music | the main click only, 60 ms fade-out; mono 80 kbps |
| `back.m4a` | 115 ms | derived from the `select` recording | | | pitched down 3 semitones, 3.5 kHz low-pass, 50 ms fade-out; mono 80 kbps |
| `toggle.m4a` | 75 ms | `eleven_text_to_sound_v3` | 0.5 s, influence 0.8 | Small precise rocker switch click in a premium car interior, crisp dry tick with a tiny mechanical detent, no beep, no music | the click only, 35 ms fade-out; mono 80 kbps |
| `hover.m4a` | 35 ms | derived from the `toggle` recording | | | 1.8 kHz high-pass, 20 ms fade-out; mono 80 kbps |

## Driving and town sounds generated with ElevenLabs (`public/audio/drive.bin`)

Generated in December 2026 with the ElevenLabs model `eleven_text_to_sound_v3` (mp3_44100_128), under the same terms as
the menu sounds above. `tools/build_drive_audio.js` cuts each recording, joins loops with an equal-power crossfade
(0.8 s, horn 0.15 s), adds 0.25 s of wrap-around padding on both ends of a loop, brings loops to -20 dBFS RMS and single
sounds to a peak of -1.5 dBFS, encodes mono AAC-LC at 56 kbps (afconvert) and packs them. The playback levels are in
`js/audio/sound.js` and `js/audio/city.js`. Every kind except rain and town ambience has a synthetic fallback. Under
Glowlane's [LICENSE](../LICENSE), this bundled game audio may not be extracted, copied, or redistributed outside Glowlane.

| Clip | Length used | Influence | Prompt |
|---|---|---|---|
| `road` | 7 s loop | 0.6 | Steady constant interior sound of a modern compact car rolling at 50 km/h on smooth dry city asphalt, soft low tyre roll noise heard inside the closed cabin, no engine, no wind, no voices, no music, no events, continuous even loop |
| `wet` | 6 s loop | 0.6 | Steady constant car tyres rolling on a wet asphalt street at city speed, continuous soft water hiss and spray, no engine, no thunder, no voices, no passing cars, even loop |
| `rain` | 8 s loop | 0.6 | Steady light rain falling on a car roof and windscreen heard from inside a parked car, soft dense patter, calm, no thunder, no wipers, no voices, no music, even loop |
| `wind` | 7 s loop | 0.6 | Steady constant soft wind noise around a modern car at motorway speed heard from inside the closed quiet cabin, smooth airy rush, no engine, no gusts, no voices, no whistle, even loop |
| `city` | 12 s loop | 0.5 | Quiet daytime ambience of a European residential city street, distant soft traffic hum, faint far away footsteps, calm, no voices close by, no horns, no sirens, no music, no birds, even background loop |
| `bus` | 4 s loop | 0.6 | Modern city bus diesel engine idling at a bus stop heard from the street, low steady rumble, constant, no doors, no beeps, no voices, even loop |
| `tram` | 5 s loop | 0.6 | Electric commuter train passing steadily on rails, smooth electric motor hum and rolling steel wheels, constant level, no horn, no brakes, no voices, even loop |
| `horn` | 0.7 s loop | 0.7 | Modern compact car horn held steadily, dual tone, constant level, dry, no traffic, no voices |
| `birds` | 5.2 s | 0.6 | Two sparrows and a blackbird chirping gently in a street tree, close and clear, calm morning, no traffic, no voices, no music |
| `church` | 4.6 s | 0.65 | One single strike of a medium bronze church tower bell in a German town, long natural decay, distant and warm, no other bells, no birds, no voices |

## Examiner voice (`public/audio/*.m4a`)

One male examiner voice per language, rendered with Piper TTS (MIT, https://github.com/rhasspy/piper). Every sentence
is recorded; there is no system-voice fallback, so a sentence without a recording is shown but not spoken (a unit test
checks that none is missing).

- German: `de_DE-thorsten-high` (Thorsten-Voice dataset, CC0).
- English: `en_GB-alan-medium` (Alan Pope's voice from the Mycroft mimic3 voices, fine-tuned from `en_US-lessac`;
  dataset: https://github.com/MycroftAI/mimic3-voices/tree/master/voices/en_UK/apope_low).

New sentences: add them to `tools/phrases.js` if they are built in code, then run
`python tools/make_voices.py <folder with the two .onnx voices>`.


## Traffic signs (`js/data/signs.js`)

The official drawings of the German Verkehrszeichenkatalog, from Wikimedia Commons. Official traffic signs are public
domain in Germany (§ 5 Abs. 1 UrhG). Every file and its source page: [SIGNS.md](SIGNS.md).

## Textures and sky images

All files below are CC0 1.0 (public domain), from Poly Haven (https://polyhaven.com/license).
Textures were downloaded at 1K and levelled, desaturated, resized and re-compressed for the simulator
(assets/textures/*.jpg). HDRIs were downloaded at 1K (.hdr), box-filtered to 512 x 256, the sun clamped,
and stored as raw RGBE (assets/hdri/*.rgbe). `js/data/models_tex.js` holds the same data
embedded in the page.

| Asset | Author | Source | Licence | Used for |
|---|---|---|---|---|
| Clean Asphalt (`clean_asphalt`) | Dimitrios Savva | https://polyhaven.com/a/clean_asphalt | CC0 | road: albedo detail, normal map |
| Patterned Concrete Pavers (`patterned_concrete_pavers`) | Amal Kumar | https://polyhaven.com/a/patterned_concrete_pavers | CC0 | pavements: albedo, normal map |
| White Plaster 02 (`white_plaster_02`) | Rob Tuytel | https://polyhaven.com/a/white_plaster_02 | CC0 | house walls: plaster detail, normal map |
| Brick Wall 001 (`brick_wall_001`) | Rob Tuytel, Dimitrios Savva | https://polyhaven.com/a/brick_wall_001 | CC0 | Klinker houses: albedo, normal map |
| Clay Roof Tiles 02 (`clay_roof_tiles_02`) | Amal Kumar | https://polyhaven.com/a/clay_roof_tiles_02 | CC0 | roofs: detail, normal map |
| Cobblestone Floor 08 (`cobblestone_floor_08`) | Rob Tuytel | https://polyhaven.com/a/cobblestone_floor_08 | CC0 | 30-zone cobble bands |
| Bark Brown 02 (`bark_brown_02`) | Rob Tuytel | https://polyhaven.com/a/bark_brown_02 | CC0 | tree trunks: albedo, normal map |
| Granite Tile (`granite_tile`) | Charlotte Baglioni | https://polyhaven.com/a/granite_tile | CC0 | kerbstones: detail, normal map |
| Fabric Leather 02 (`fabric_leather_02`) | Rob Tuytel | https://polyhaven.com/a/fabric_leather_02 | CC0 | cockpit: leather / soft-touch grain (normal map) |
| German Town Street (HDRI) | Alexander Scholten | https://polyhaven.com/a/german_town_street | CC0 | clear-day reflections |
| Dresden Square (HDRI) | Greg Zaal | https://polyhaven.com/a/dresden_square | CC0 | reflections, shop glazing and overcast weather |
| Stuttgart Suburbs (HDRI) | Andreas Mischok | https://polyhaven.com/a/stuttgart_suburbs | CC0 | reflections, evening |

Additional Poly Haven sources used in the compressed WebP textures are all CC0.

- [Kloofendal 48d Partly Cloudy Pure Sky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) by Greg Zaal and Jarod Guest, cropped to the upper hemisphere for the moving sky.
- [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock) by Rob Tuytel for terrain.
- [Comfy Cafe](https://polyhaven.com/a/comfy_cafe) and [Decor Shop](https://polyhaven.com/a/decor_shop) by Sergej Majboroda, plus [Cloudy Netted Nursery](https://polyhaven.com/a/cloudy_netted_nursery) by Dimitrios Savva and Jarod Guest, combined with Dresden Square in the shop panorama atlas.
- Street and facade PBR textures (CC0, Poly Haven, fetched via `tools/fetch_cc0_assets.js`): `asphalt_02`, `road_damaged_clean`, `square_cobblestone`, `square_concrete_pavers`, `red_sandstone_wall`, `plastered_wall_02`, `roof_slates_02`, `leafy_grass`, `water_manhole_cover`.
- Street 3D models (CC0, Poly Haven, packed as WebP GLBs via `tools/fetch_cc0_assets.js`): `utility_box_01` (`assets/street/utility-box.glb`), `outdoor_table_chair_set_01` (`assets/street/cafe-seating.glb`), `painted_wooden_bench` (`assets/street/park-bench.glb`).
- Frankfurt am Main districts (`public/towns/frankfurt/v1/`, `public/towns/frankfurt-kalbach/v1/`, `public/towns/frankfurt-rebstock/v1/`): street network and land cover © OpenStreetMap contributors (ODbL 1.0), 3D building models LoD2 © HVBG Hessen (dl-de/zero-2.0, modified), municipal street trees from [Baumkataster Stadt Frankfurt am Main](https://offenedaten.frankfurt.de/dcat/dataset/de-he-frankfurtam-baumkataster_op.html) (dl-de/by-2-0, modified).

## Start page (`public/landing/`)

| File | Source | Licence |
|---|---|---|
| `D-DIN.woff2`, `D-DIN-Bold.woff2`, `D-DINCondensed-Bold.woff2` | [D-DIN](https://www.datto.com/fonts/d-din/) by Datto Inc., unmodified | SIL Open Font License 1.1, text in `public/licenses/D-DIN.txt` |
| `drive.mp4`, all `.webp` pictures and `share-en.jpg` | recorded in this simulator | same as the project |
| `map-offenbach.svg`, `map-frankfurt.svg` | drawn by `tools/build_landing_maps.js` from `graph.json`, © OpenStreetMap contributors | ODbL 1.0 |

## README picture of the camera setup (`docs/images/head-tracking-setup.jpg`)

The person in the camera box is a stock photo that stands in for the user's own webcam picture. It is not a
testimonial, and the person has no connection to this project.

| Photo | Author | Source | Licence | Processing |
|---|---|---|---|---|
| Smiling Man in Shirt on Sofa (Pexels 23224714, uploaded 2 May 2024) | Vitaly Gariev (https://www.pexels.com/@silverkblack/) | https://www.pexels.com/photo/smiling-man-in-shirt-on-sofa-23224714/ | Pexels License (https://www.pexels.com/license/) | 1600 x 900 download cropped to 960 x 720 and scaled to 640 x 480, played to the page as a fake webcam (Chrome `--use-file-for-fake-video-capture`); the real face tracker found the face, and the page was then captured at 1280 x 720 |

Licence facts as checked on 7 December 2026 (Terms of Service "Last updated: October 20th, 2026"):

- Free to use, no attribution required, modification allowed. Identifiable people may not appear in a bad light or
  in a way that is offensive, and a use may not suggest that the person endorses or is affiliated with the product.
- Contributors must hold model releases for the people in their uploads (Terms, section 7A); Pexels does not
  warrant that they did (section 5).
- The photo itself is not in the repository; only the composited screenshot is. Pexels content may not be
  distributed on a standalone basis.

### Marktplatz storefront study

Street-level visual references by [robffm](https://www.mapillary.com/app/user/robffm), Mapillary,
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
[Street approach](https://www.mapillary.com/app/?pKey=1611986459543254),
[bus stops](https://www.mapillary.com/app/?pKey=366040722901606),
[intersection](https://www.mapillary.com/app/?pKey=1205416723674875).
The February and March 2024 photos informed estimates of facade colours, window layouts and storefronts.
The simulation draws its own geometry and lettering. No street photo pixels are embedded.
The Marktplatz frontage observations in `js/data/offenbach-frontages.js` are shared under CC BY-SA 4.0.
Shop names and locations also use OpenStreetMap contributors' data under ODbL 1.0.
