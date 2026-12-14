# What the public Roadarium viewer reveals about scaling

Observed on 12 December 2026 using the public [Offenbach viewer](https://app.roadarium.com/?city=offenbach),
its [city index](https://data.roadarium.com/offenbach/index.json) and the [district catalogue](https://data.roadarium.com/districts.json).

The Offenbach index reported 200 one-kilometre tiles, a block radius of two and 158,856 buildings.
The viewer requested 25 nearby map tiles, 49 terrain tiles, 24 storefront resources and 25 storey resources
during one cold visit. The index credits OpenStreetMap, Overture and Mapzen Terrarium elevation data.
The district catalogue contained 831 entries. Of those, 812 carried generation timestamps within roughly
five hours on 30 November. That clustering suggests batch processing. A refresh could account for many
entries. The timestamps do not measure how long it takes to add a new city.

REA analysis of the public loader excerpt in `main-46ZEWJJ6.js` produced evidence record
`ev_8b66687235bd9ea58a3d5e5774e3f0dbcb595399cb7912a14ef6c01ec6a46787`.
The private build process, manual corrections and survey accuracy remain unknown.

Glowlane retains its own road graph, 512 m building tiles, 256 m render blocks and driving rules.
The district tool reuses these formats and runs offline from extracts. Its report separates measured
heights, floor counts and estimates. Review flagged conflicts, signs, junctions and routing before
considering any preview for an exam. No Roadarium meshes, map files or client code are bundled.

## Pedestrian pipeline

The public [pedestrian manifest](https://app.roadarium.com/assets/pedestrians/manifest.json) listed 59
characters and 88 rig-specific clips across four rigs. Its metadata names Blender, Microsoft Rocketbox
and UAL2, two mesh detail levels, texture variants, travel speeds and foot-lock corrections. The
viewer samples skeleton poses into a floating-point texture for crowd rendering. Counts include
multiple versions of the same motion for different skeletons.

Glowlane's six named residents use independent exports from Microsoft's MIT-licensed source files.
The Blender conversion measures forward displacement, removes it from the pelvis animation and saves
the distance per cycle. The runtime samples the walk according to travelled distance, blends a
time-based standing clip when slowing and pools nearby characters. Farther walkers use shared meshes.
