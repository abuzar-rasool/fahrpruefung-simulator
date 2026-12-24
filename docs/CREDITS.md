# Credits and licences

This page names everything in Glowlane that others made, with its source and licence. The project's own Blender scripts make most vehicles, the
cockpit, the simple pedestrians, trees and props. The assets below ship with the game. Only the head
tracking (MediaPipe) comes from outside servers, and only when the camera is switched on.

## Offenbach street detail

- Six adult characters and their walk and idle animations from [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9), copyright 2020 Microsoft, MIT.
  The licence is in `public/licenses/Microsoft-Rocketbox.txt`. `tools/build_rocketbox.py` fits the animations to the characters, converts and compresses them.

- [Maya](https://www.innerscene.com/tools/library/3d-parts/relaxed-walk-maya-3d-person-animated-2c6669a2) and
  [Sam](https://www.innerscene.com/tools/library/3d-parts/relaxed-walk-sam-3d-person-animated-732f1206)
  by Innerscene, based on MakeHuman, CC0. `tools/build_people.py` simplifies the shapes and textures.
  The game makes the walking and standing poses itself.
- [Tevy](https://tevy.dev/models.json), CC0 1.0. The 18 models in `assets/street` include four pedestrians,
  seven vehicles, four tree species, a bicycle, a scooter and a chalkboard. Source paths, levels of
  detail and checksums are in [the asset manifest](../tools/street-assets.json). Changed: textures compressed again,
  trouser seams of the walking people adjusted, nearby parked vehicles drawn together by material.
- [Potted Plant 01](https://polyhaven.com/a/potted_plant_01) by Rico Cilliers, Poly Haven, CC0.
  `tools/build_planter.py` simplifies the shape and stores colour and shading in its points.
- Shop locations, names and categories in the Offenbach tile index are derived from
  [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0.
  Which front belongs to which shop is an estimate. Interiors, colours, signs and decoration are invented.
- Shop interiors, apartment windows, road surfaces, walls, fabrics and leaf textures were generated with ImageGen.

## Code (loaded by the page)

| Component | Licence | Where |
|---|---|---|
| three.js and its GLTFLoader (npm package `three`, bundled by Vite; full notice in `public/licenses/three.txt`) | MIT, © 2010-present three.js authors | https://threejs.org |
| MediaPipe Tasks Vision 0.10.14 and the Face Landmarker model (head tracking, loaded only when the camera is switched on) | Apache 2.0, © Google | https://ai.google.dev/edge/mediapipe |

Only `tools/pack_models.js` uses glTF Transform (MIT, © 2024 Don McCurdy, https://gltf-transform.dev) and meshoptimizer (MIT, © Arseny
Kapoulkine, https://github.com/zeux/meshoptimizer). They are not part of the page.

## Real town maps (`js/data/towns.js`)

The streets of Offenbach am Main and Hanau come from OpenStreetMap: map data © OpenStreetMap contributors,
available under the Open Database Licence (ODbL 1.0, https://www.openstreetmap.org/copyright). `tools/build_towns.js`
gets them once from the Overpass API and simplifies them: it joins dual carriageways, rounds bends and drops dead ends.
The result stays under the ODbL. The home screen names OpenStreetMap when a real town is chosen. Help shows the full
credit under "Sources and licences".

## Towns and outline of Germany (`js/data/german-towns.js`, `js/data/germany-outline.js`)

The city selection knows all 2,060 German towns with their federal state, their geographic centre and their order by
population. They are an extract of the municipality register (Gemeindeverzeichnis, 31 December 2025) of the German
statistical offices: © Statistisches Bundesamt (Destatis), 2026. The cover sheet of the
[register file](https://www.destatis.de/DE/Themen/Laender-Regionen/Regionales/Gemeindeverzeichnis/Administrativ/Archiv/GVAuszugJ/31122025_Auszug_GV.xlsx?__blob=publicationFile)
gives the permission for the whole file, centre coordinates included: "Vervielfältigung und Verbreitung, auch
auszugsweise, mit Quellenangabe gestattet." (copying and distribution, also of extracts, allowed when the source is
named). Titles such as "Stadt" are left out of the names and coordinates are rounded to 0.01 degrees. Help names the source under "Sources and
licences". The foreign names of towns in `js/data/town-names.js` are written by hand.

The outline comes from [Natural Earth](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/LICENSE.md) 5.1.2
(1:10m countries), public domain, simplified to about 600 m. `tools/build_germany.js` makes both files and stops if the
register no longer states its permission.

## Real buildings (`js/data/buildings_offenbach.js`, `js/data/buildings_hanau.js`)

3D-Gebäudemodelle LoD2: HVBG Hessen, dl-de/zero-2.0, bearbeitet. The measured building shapes (walls, flat, gable
and hip roofs) in the game area of each real town come from the LoD2 building models of the Hessische
Verwaltung für Bodenmanagement und Geoinformation. Their licence, Data licence Germany – Zero – 2.0
(https://www.govdata.de/dl-de/zero-2-0), asks for no conditions.

- **Edited:** `tools/build_buildings.js` gets them from the INSPIRE WFS of Hessen, moves them into game coordinates and drops
  buildings that would stand on a game road.
- **Test centres:** the game draws their buildings and yards from these shapes and from the Hessen DOP20 aerial photographs (also
  dl-de/zero-2.0). At the Hanau site, the hall seen on the 2023 photograph replaces the outdated hall of 2020.
- **Ground under the buildings:** car parks, yards, service roads, parks, woods, water, single trees, tree rows, fences, walls and
  hedges come from OpenStreetMap (© OpenStreetMap contributors, ODbL) and stay under the ODbL.

## Lawns, paved ground and street trees of the cities (`public/towns/*/v1/cover.bin`)

Digitale Orthophotos DOP20 (colour infrared): HVBG Hessen, dl-de/zero-2.0, bearbeitet.
`tools/build_ground_cover.js` reads the aerial photographs from the map service of the Hessische Verwaltung für
Bodenmanagement und Geoinformation. It compares the near-infrared and red channels to tell living plants from paving, and
keeps one green or paved cell for each 2.5 m near the streets. No aerial photograph is in the repository or in the game.

Species, height and crown width of Frankfurt's street trees come from the
[Baumkataster Stadt Frankfurt am Main](https://offenedaten.frankfurt.de/dcat/dataset/de-he-frankfurtam-baumkataster_op.html),
dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0), bearbeitet: matched to the trees already in the city data and grouped
into the tree shapes of the game.

The other cities use the same steps with the services of their state. Berlin and Nordrhein-Westfalen ask for no credit; the game names
them all the same. Bavaria asks for the words in the table
([terms of use](https://www.geodaten.bayern.de/odd/m/3/html/nutzungsbedingungen.html)). Help shows the sources of every city in the game
under "Sources and licences".

| City | Data | Source | Licence |
|---|---|---|---|
| Berlin | 3D building models LoD2 | [Geoportal Berlin](https://gdi.berlin.de/data/a_lod2/atom/0.atom), bearbeitet | dl-de/zero-2.0 (https://www.govdata.de/dl-de/zero-2-0) |
| Berlin | Digitale TrueOrthophotos 2025, colour infrared | [Geoportal Berlin](https://gdi.berlin.de/services/wms/truedop_2025_sommer), bearbeitet | dl-de/zero-2.0 |
| Berlin | Baumbestand: place, species, height and crown of street and park trees | [Geoportal Berlin](https://gdi.berlin.de/services/wfs/baumbestand), bearbeitet | dl-de/zero-2.0 |
| Paderborn | 3D building models LoD2 | [Geobasis NRW](https://www.opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/lod2_gml/), bearbeitet | dl-de/zero-2.0 |
| Paderborn | Digitale Orthophotos, colour infrared | [Geobasis NRW](https://www.wms.nrw.de/geobasis/wms_nw_dop), bearbeitet | dl-de/zero-2.0 |
| Bamberg | 3D building models LoD2 | Bayerische Vermessungsverwaltung – [www.geodaten.bayern.de](https://www.geodaten.bayern.de), bearbeitet | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/) |
| Bamberg | Digitale Orthophotos DOP20, colour infrared | Bayerische Vermessungsverwaltung – [www.geodaten.bayern.de](https://www.geodaten.bayern.de), bearbeitet | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/) |

Their street map comes from the [Geofabrik](https://download.geofabrik.de/) extracts of OpenStreetMap
(© OpenStreetMap contributors, ODbL 1.0).

## Street facts of the cities (`public/towns/*/v1/facts.json`)

`tools/build_street_facts.js` takes the area of each city from the sources below, moves the data to the streets of the
game and counts it for each junction, street or stop (edited).

- **Each table keeps the licence of its own source** and names it in the key `licences`. The file is a collection of separate
  tables. Its key `sources` repeats the source notes.
- The columns `edge`, `s`, `side` and `nodes` only point to a street of the map (`graph.json`, ODbL 1.0).
- No table mixes OpenStreetMap with another source. `stops` comes from the timetable alone.
- To shorten the name of a stop, the tool compares it with the name of the municipality where the stop stands. The borders and names come from
  *Verwaltungsgebiete 1:250 000 (VG250)*: © [BKG](https://www.bkg.bund.de) (2026) dl-de/by-2-0
  (https://www.govdata.de/dl-de/by-2-0), [Datenquellen](https://sg.geodatenzentrum.de/web_public/gdz/datenquellen/datenquellen_vg_nuts.pdf).
  Nothing of them is in the packs.
- The game uses the tables for the traffic on each street, the cyclists, the plates under one-way signs, and the names, lines and buses of the stops.
- The zebras and stops that the game draws stand at the `streetPoints` of `graph.json` (© OpenStreetMap contributors, ODbL 1.0).
  Points on streets that cannot carry them are left out.
- The menu shows the notes under *Help › Sources* (*Quellen*), next to the map credits.

| Content | Source | Licence |
|---|---|---|
| `accidents`, `scenes`: accident hotspots 2021–2025 (accidents with injured people that involve a car), with their usual partner, time of day, light and road surface at the practice junctions | [Unfallatlas](https://unfallatlas.statistikportal.de/), © Statistische Ämter des Bundes und der Länder, files from [Open.NRW](https://www.opengeodata.nrw.de/produkte/transport_verkehr/unfallatlas/), bearbeitet | dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0) |
| `crossings`, `places`, `bothWays`: position of the crossings, schools, kindergartens and playgrounds, and the one-way streets that cyclists may use both ways | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) | ODbL 1.0 |
| `stops`: position, name, lines and departures of the stops | DELFI e.V. / [GTFS.DE](https://gtfs.de/), bearbeitet | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/) |
| `traffic`: vehicles per day on Frankfurt's streets | [Verkehrsmengen 2019–2023](https://geowebdienste.frankfurt.de/Verkehrsmengen?service=WFS&request=GetCapabilities), Stadt Frankfurt am Main, Straßenverkehrsamt, bearbeitet | dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0) |
| `traffic`: vehicles per working day (DTVw) on Berlin's streets | [Verkehrsmengen 2023](https://gdi.berlin.de/services/wfs/verkehrsmengen_2023?SERVICE=WFS&REQUEST=GetCapabilities), Geoportal Berlin, bearbeitet | dl-de/zero-2.0 (https://www.govdata.de/dl-de/zero-2-0) |
| `traffic`: vehicles per day on motorways and federal roads | Dauerzählstellen 2024 and 2025, [Bundesanstalt für Straßen- und Verkehrswesen (BASt)](https://www.bast.de/), bearbeitet | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/) |

## Places for parking in a bay (`public/towns/*/v1/bays.json`)

`tools/city_bays.js` finds straight, quiet streets with room beside them (edited).

- **Sources:** streets, parking areas, trees and fences © OpenStreetMap contributors, ODbL 1.0; buildings: LoD2 of the state office that is named above for the city.
- **Licence of the file:** ODbL 1.0.

## Frankfurt skyline (`js/data/skyline.js`)

`tools/build_skyline.js` takes the position, size and height of every building part of at least 70 m from the LoD2 tiles
of the shipped cities (HVBG Hessen, dl-de/zero-2.0, bearbeitet). The Europaturm and the European Central Bank stand
outside those tiles. Their position and height are entered by hand as plain facts.

## Real traffic signs of Offenbach (`public/towns/offenbach/v1/graph.json`, key `msigns`)

Verkehrszeichen: [Mapillary](https://www.mapillary.com), bearbeitet. The places, types and directions of the real
traffic signs in the whole city come from the Mapillary map features: data that Mapillary takes from street photos.

- **What the terms ask for:** section 11 of the [Mapillary Terms of Use](https://www.mapillary.com/terms) (effective 15 February
  2024, read on 23 December 2026) says that an application with such data must visibly show the Mapillary logo and link to
  the Mapillary homepage. Help shows both under "Sources and licences".
- **Open question:** section 3 names CC BY-SA for content of other users, such as the photos. The terms name no Creative Commons
  licence for the extracted data, so none is claimed here.
- **Edited:** `tools/mapillary_signs.js` gets the signs once from the Mapillary API v4 into a local cache outside the repository.
  `tools/city_signs.js` (run by `tools/build_city.js`) keeps the signs that matter for driving, moves each one to the nearest
  street and its direction of travel, and drops duplicates.
- The signs are drawn with the pictures listed in [SIGNS.md](SIGNS.md).
- The credit text inside the published `graph.json` still has the older wording until the next build.

`public/brand/mapillary-logo.png` is the official Mapillary logo for dark backgrounds, unmodified, from the
[Mapillary press kit](https://www.mapillary.com/press-kit) (`logos.zip`, v0.0.4). It is a trademark of Mapillary and appears
only as the attribution that section 11 asks for. The "Logo usage guidelines" in the kit allow no change of colour, spacing,
typeface or proportions.

## Building age (`public/towns/*/v*/t_*.bin`)

Zensus 2022, *Gebäude nach Baujahr (Jahrzehnte)* in 100 m cells, © Statistische Ämter des Bundes und der Länder, 2024,
[dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0), modified: the counts of a cell are shared out among its houses.
Download: https://www.destatis.de/static/DE/zensus/gitterdaten/Gebaeude_nach_Baujahr_Jahrzehnte.zip. Churches, palaces and
other old buildings are from © OpenStreetMap contributors, ODbL 1.0.

## House fronts of Waldstraße, Offenbach (`tools/house-fronts/`, `public/towns/offenbach/v1/fronts.json`)

Colours, floors, windows, doors, gables and shop names of 40 buildings were noted by hand while looking at street photos of
[robffm](https://www.mapillary.com/app/user/robffm) on [Mapillary](https://www.mapillary.com) from 2022 to 2025. The number of every
photo stands next to its house in `tools/house-fronts/offenbach-waldstrasse.json`; open it with
`https://www.mapillary.com/app/?pKey=<number>`. Some shop names and places also come from OpenStreetMap (© OpenStreetMap contributors).
No photo is part of the repository or the game. Nothing about people, number plates or residents was noted.

These facts are published under the [Open Data Commons Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
The Mapillary help page
[OpenStreetMap compatibility](https://help.mapillary.com/hc/en-us/articles/115001777705-OpenStreetMap-compatibility)
(updated 10 December 2024, read on 23 December 2026) counts "building descriptions" as derived metadata and says: "Derived metadata may
be published elsewhere for the community to use if it is publicly accessible and licensed under the Open Data Commons Open Database
License (ODbL)." The photos themselves are CC BY-SA. `fronts.json` also holds the older Marktplatz observations, which stay under
CC BY-SA 4.0 (see *Marktplatz storefront study*).

## Town sounds

When the recordings below cannot load, the game makes the church bells, tram, bus and birds itself with Web
Audio. These sounds in `js/audio/city-clips.js` are original project code and have the same licence as the project. There are
no voices outside shops or at the school.

## Engine, tyre and traffic sounds

The browser calculates the sounds of all engines, roads, levers, wipers, brakes and impacts, in `js/audio/engine-synth.js` and
`js/audio/effect-synth.js`. They contain no recordings. They are original project code and have the same licence as the project.

## Audio generated with ElevenLabs (`public/audio/ui.bin`)

The menu music and the menu sounds were generated with ElevenLabs on a paid (Creator) plan in December 2026.

- **Edited:** trimmed, looped, faded, peak-normalised to -1.5 dBFS and encoded as AAC-LC 44.1 kHz (afconvert).
  `tools/pack_ui_audio.js` packs them into a single non-standalone game asset bundle (`public/audio/ui.bin`), which is part of Glowlane.
- **Loudness:** `js/audio/uisfx.js` sets each clip to the K-weighted level of the synthetic sound that it replaces (measured by
  rendering both in Chrome). Every kind keeps its synthetic sound as a replacement.
- **Not for other uses:** under Glowlane's [LICENSE](../LICENSE), this bundled game audio may not be extracted, copied, or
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
the menu sounds above. `tools/build_drive_audio.js` cuts each recording and joins loops with an equal-power crossfade
(0.8 s, horn 0.15 s). It adds 0.25 s of wrap-around padding on both ends of a loop. It brings loops to -20 dBFS RMS and single
sounds to a peak of -1.5 dBFS, encodes mono AAC-LC at 56 kbps (afconvert) and packs them. The playback levels are in
`js/audio/sound.js` and `js/audio/city.js`. Every kind except rain and town ambience has a synthetic replacement. Under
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

One male voice for each language, made with Piper TTS (MIT, https://github.com/rhasspy/piper). Every sentence
is recorded. A sentence without a recording is shown but not spoken; a unit test checks that none is missing.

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
Changed for the game:

- **Textures** (`assets/textures/*.jpg`): downloaded at 1K, then levelled, desaturated, resized and compressed again.
- **Sky images** (`assets/hdri/*.rgbe`): downloaded at 1K (.hdr), box-filtered to 512 x 256, the sun clamped, stored as raw RGBE.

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

More Poly Haven sources, used in the compressed WebP textures. All are CC0.

- [Kloofendal 48d Partly Cloudy Pure Sky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) by Greg Zaal and Jarod Guest, cropped to the upper hemisphere for the moving sky.
- [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock) by Rob Tuytel for terrain.
- [Comfy Cafe](https://polyhaven.com/a/comfy_cafe) and [Decor Shop](https://polyhaven.com/a/decor_shop) by Sergej Majboroda, plus [Cloudy Netted Nursery](https://polyhaven.com/a/cloudy_netted_nursery) by Dimitrios Savva and Jarod Guest, combined with Dresden Square in the shop panorama atlas.
- Street and facade PBR textures (CC0, Poly Haven, fetched via `tools/fetch_cc0_assets.js`): `asphalt_02`, `road_damaged_clean`, `square_cobblestone`, `cobblestone_pavement`, `concrete_pavers`, `square_concrete_pavers`, `red_sandstone_wall`, `plastered_wall_02`, `roof_slates_02`, `leafy_grass`, `water_manhole_cover`.
- Street 3D models (CC0, Poly Haven, packed as WebP GLBs via `tools/fetch_cc0_assets.js`): `utility_box_01` (`assets/street/utility-box.glb`), `outdoor_table_chair_set_01` (`assets/street/cafe-seating.glb`), `painted_wooden_bench` (`assets/street/park-bench.glb`).
- Frankfurt am Main districts (`public/towns/frankfurt/v1/`, `public/towns/frankfurt-kalbach/v1/`, `public/towns/frankfurt-rebstock/v1/`): street network and land cover © OpenStreetMap contributors (ODbL 1.0), 3D building models LoD2 © HVBG Hessen (dl-de/zero-2.0, modified), municipal street trees from [Baumkataster Stadt Frankfurt am Main](https://offenedaten.frankfurt.de/dcat/dataset/de-he-frankfurtam-baumkataster_op.html) (dl-de/by-2-0, modified).
- Frankfurt and Offenbach as one map (record `rhein-main` in `tools/cities.json`, built with `npm run city:add`, not published yet): streets, city limits, city-limit signs, well-known places and land cover © OpenStreetMap contributors (ODbL 1.0), read from the [Geofabrik](https://download.geofabrik.de/europe/germany/hessen.html) extract of Hessen; 3D building models LoD2 © HVBG Hessen (dl-de/zero-2.0, modified); street trees of Frankfurt from the Baumkataster (dl-de/by-2-0, modified); ground cover from the aerial photographs of the HVBG; street facts as for the single cities; around Offenbach also the real traffic signs from Mapillary and the observations of robffm named in this file. The files name all of them in `index.json` and `graph.json`.
- Paderborn (`public/towns/paderborn/v1/`): street network and land cover © OpenStreetMap contributors (ODbL 1.0). LoD2 · Geobasis NRW · dl-de/zero-2.0, bearbeitet. Ground cover: Digitale Orthophotos, Geobasis NRW, dl-de/zero-2.0, bearbeitet.
- Bamberg (`public/towns/bamberg/v1/`): street network and land cover © OpenStreetMap contributors (ODbL 1.0). LoD2 · Bayerische Vermessungsverwaltung – www.geodaten.bayern.de · CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), bearbeitet. Ground cover: Digitale Orthophotos DOP20, Bayerische Vermessungsverwaltung – www.geodaten.bayern.de · CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), bearbeitet.

## Start page (`public/landing/`)

| File | Source | Licence |
|---|---|---|
| `D-DIN.woff2`, `D-DIN-Bold.woff2`, `D-DINCondensed-Bold.woff2` | [D-DIN](https://www.datto.com/fonts/d-din/) by Datto Inc., unmodified | SIL Open Font License 1.1, text in `public/licenses/D-DIN.txt` |
| `drive.mp4`, all `.webp` pictures and `share-en.jpg` | recorded in this simulator | same as the project |
| `map-offenbach.svg`, `map-frankfurt.svg`, `map-paderborn.svg`, `map-bamberg.svg` | drawn by `tools/build_landing_maps.js` from `graph.json`, © OpenStreetMap contributors | ODbL 1.0 |

## Marktplatz storefront study

Street photos used as a visual reference: by [robffm](https://www.mapillary.com/app/user/robffm), Mapillary,
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
[Street approach](https://www.mapillary.com/app/?pKey=1611986459543254),
[bus stops](https://www.mapillary.com/app/?pKey=366040722901606),
[intersection](https://www.mapillary.com/app/?pKey=1205416723674875).
The photos from February and March 2024 helped to estimate facade colours, window layouts and shop fronts.
The game draws its own shapes and lettering. No part of a street photo is in the game.
The Marktplatz frontage observations in `js/data/offenbach-frontages.js` are shared under CC BY-SA 4.0.
Shop names and locations also use OpenStreetMap contributors' data under ODbL 1.0.
