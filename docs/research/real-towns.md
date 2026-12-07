# Real towns: open data for Offenbach and Hanau

Research from 6 December 2026, open data only (no Google Maps or Street View: their terms forbid derived works).

## What was found

- **The game started at the wrong street in both towns.** The start point matched the real test centre (0.3 m and
  4.5 m off), but the test centre was built on the nearest two-way, non-main street:
  - Offenbach: the real centre is on **Rowentastraße** (east of Waldstraße, 6 lanes, signals). `pruneDeadEnds()` in
    `tools/build_towns.js` removed Rowentastraße because it ends in a turning loop, so the centre landed on
    Schreberstraße across Waldstraße.
  - Hanau: the real centre has its own one-way driveway (OSM way 1463768186) with an entry gate north and an exit
    gate south, both on **Bruchköbeler Landstraße (B 45)**. Main edges were not allowed, so the centre landed on
    Gronauer Straße across the B 45.
- Before the fix, 600 m around each start (left: OpenStreetMap, middle: game roads, right: overlay; green diamond =
  real test centre, cyan = the street the game used): [Offenbach](real-towns/compare_offenbach_start600m.png),
  [Hanau](real-towns/compare_hanau_start600m.png). Map data © OpenStreetMap contributors, ODbL.
- The game's streets lie within a few metres of the real ones, but many minor streets, dead ends and one dual
  carriageway are dropped (for example the signalised junction Waldstraße / Eberhard-von-Rochow-Straße).
- Neither official TÜV Hessen page lists driving tests at these addresses; the practical test starts "at the agreed
  location". The owner decided to keep the start at these sites.

## Data sources

| Source | Licence | What it gives |
|---|---|---|
| OpenStreetMap via Overpass | ODbL 1.0 | Streets, speed limits (92–95 % tagged), one-ways, lanes and `turn:lanes` (main roads ~80 % / ~20 %), signals, crossings (Offenbach 95, Hanau 85), bus stops and routes, cycle lanes, parking, land use, trees, building footprints (heights rarely tagged: 3–11 %) |
| Hessen LoD2 3D buildings (HVBG) | free, no conditions; WFS states dl-de/zero-2.0 | Measured footprints, ground and roof heights, roof types for every building. Hanau partly from 2020 |
| Hessen DOP20 aerial photos (HVBG) | same | 20 cm/px, best visual reference (2023) |
| Hessen DGM1 / DOM1 | same | Terrain and surface heights (roof and tree heights) |
| Wikimedia Commons | per file (CC0, CC BY, CC BY-SA) | A few photos near Offenbach; none of either test centre |
| Mapillary | needs an account token | Not used |

Credit line when Hessen data is used: "3D-Gebäudemodelle LoD2 / Luftbilder DOP20: HVBG Hessen, dl-de/zero-2.0,
bearbeitet." Links: https://hvbg.hessen.de/open-data, LoD2 WFS
`https://inspire-hessen.de/ows/services/org.2.ef07833e-78a6-4c2c-a895-e31de788aac3_wfs` (`bu-core3d:Building`,
`EPSG:7423`), DOP20 WMS `https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows` (`he_dop20_rgb`).

## The two test centres

- **Offenbach, Rowentastraße 3.** One building, flat roofs: main block ~17 × 21 m, 6.05 m; long low wing
  ~36.5 × 8 m, 3.9 m; small part 4.0 m. IMO car wash to the north (4.2 m), A.T.U hall to the south-east (6.5 m).
  Dark asphalt apron toward Waldstraße, customer bays east, one-way lane south of the wing, grass verge and tree row
  along Waldstraße. Entry from Rowentastraße, which has a signalised crossroads with Waldstraße 75 m west.
- **Hanau, Bruchköbeler Landstraße 93.** Office strip ~57 × 6–8 m, 8.1 m, flat dark roof with a white parapet; a
  flat hall ~21 × 17 m south of it (rebuilt after 2020, height not in LoD2). One-way loop: in at the north gate, out
  at the south gate, both on the B 45. Fixed speed camera about 27 m north of the site.

Signs use the plain text "PRÜFSTELLE"; the TÜV name and logo are trademarks.

## How the coordinates map

`tools/build_towns.js` projects around the town origin and shifts the map so that the exit link ends at
`(150, -300)`:

```
x_game =  (lon - town.lon) * cos(town.lat) * 111320 + dx
z_game = -(lat - town.lat) * 110540              + dz
```

`dx` and `dz` depend on the exit link, so they can change on a rebuild; derive them from the built data, never
hard-code them.

## Plan

1. Put the test centre on the real street (keep Rowentastraße; model the Hanau driveway).
2. Real LoD2 buildings around the start, then for the whole of Offenbach (chunked, merged per material, with LOD),
   with real land use and trees.
3. Hand-built test-centre models from the LoD2 sizes and aerial photos.
4. Real Autobahn and country-road approach for Offenbach, real pedestrian lights and zebras, the Hanau level crossing.
