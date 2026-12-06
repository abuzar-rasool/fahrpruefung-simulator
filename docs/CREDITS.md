# Credits and licences

Fahrprüfung Simulator uses the following third-party work. The 3D models (car interior, traffic, pedestrians,
street props, trees) were made for this project with the Blender scripts in tools/ (no third-party meshes).

## Code (loaded by the page)

| Component | Licence | Where |
|---|---|---|
| three.js and its GLTFLoader (npm package `three`, bundled by Vite) | MIT, © 2010-present three.js authors | https://threejs.org |
| MediaPipe Tasks Vision 0.10.14 and the Face Landmarker model (head tracking, loaded only when the camera is switched on) | Apache 2.0, © Google | https://ai.google.dev/edge/mediapipe |

## Real town maps (`js/data/towns.js`)

The street layouts of Offenbach am Main and Hanau come from OpenStreetMap: map data © OpenStreetMap contributors,
available under the Open Database Licence (ODbL 1.0, https://www.openstreetmap.org/copyright). `tools/build_towns.js`
fetches them once from the Overpass API and simplifies them (merges dual carriageways, rounds bends, drops dead ends);
the derived data stays under the ODbL. The menu shows the attribution when a real town is chosen.

## Town sounds

The simulator synthesizes the church bells, tram, bus and birds locally with Web Audio. The waveforms in
`js/audio/city-clips.js` are original project code and share its licensing status. There are no voices outside shops
or at the school.

## Examiner voice (`public/audio/*.m4a`)

One male examiner voice per language, rendered with Piper TTS (MIT, https://github.com/rhasspy/piper). Every sentence
is recorded; there is no system-voice fallback, so a sentence without a recording is shown but not spoken (a unit test
checks that none is missing).

- German: `de_DE-thorsten-high` (Thorsten-Voice dataset, CC0).
- English: `en_GB-alan-medium` (Alan Pope's voice from the Mycroft mimic3 voices, fine-tuned from `en_US-lessac`).
  **Check the licence of this voice before commercial use** (dataset:
  https://github.com/MycroftAI/mimic3-voices/tree/master/voices/en_UK/apope_low).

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
| German Town Street (HDRI) | Alexander Scholten | https://polyhaven.com/a/german_town_street | CC0 | clear-day sky and reflections |
| Dresden Square (HDRI) | Greg Zaal | https://polyhaven.com/a/dresden_square | CC0 | reflections, overcast / rain / fog by day |
| Stuttgart Suburbs (HDRI) | Andreas Mischok | https://polyhaven.com/a/stuttgart_suburbs | CC0 | reflections, evening |
