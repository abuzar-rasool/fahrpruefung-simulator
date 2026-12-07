# Traffic sign images

The traffic signs in the simulator are the official drawings of the German Verkehrszeichenkatalog, as SVG files
from Wikimedia Commons. Official traffic signs are works of the authorities and in the public domain in Germany
(§ 5 Abs. 1 UrhG); Commons marks them with the licence shown below. `tools/build_signs.js` downloads them, removes
anything that is not a drawing and rasterises them to `js/data/signs.js`. Signs with a free text (town names,
direction signs, most additional plates) are still drawn by the game (`js/render/world.js`).

| Game code | Sign | Licence | Source |
|---|---|---|---|
| `stop` | Zeichen 206 - Halt! Vorfahrt gewähren! StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_206_-_Halt!_Vorfahrt_gew%C3%A4hren!_StVO_2017.svg |
| `yield` | Zeichen 205 - Vorfahrt gewähren! StVO 1970 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_205_-_Vorfahrt_gew%C3%A4hren!_StVO_1970.svg |
| `prio` | Zeichen 306 - Vorfahrtstraße, StVO 1970 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_306_-_Vorfahrtstra%C3%9Fe,_StVO_1970.svg |
| `vorfahrt` | Zeichen 301 - Vorfahrt, StVO 1970 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_301_-_Vorfahrt,_StVO_1970.svg |
| `round` | Zeichen 215 - Kreisverkehr, StVO 2000 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_215_-_Kreisverkehr,_StVO_2000.svg |
| `l10` | Zeichen 274-10 - Zulässige Höchstgeschwindigkeit, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_274-10_-_Zul%C3%A4ssige_H%C3%B6chstgeschwindigkeit,_StVO_2017.svg |
| `l20` | Zeichen 274-20 - Zulässige Höchstgeschwindigkeit, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_274-20_-_Zul%C3%A4ssige_H%C3%B6chstgeschwindigkeit,_StVO_2017.svg |
| `l30` | Zeichen 274-30 - Zulässige Höchstgeschwindigkeit, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_274-30_-_Zul%C3%A4ssige_H%C3%B6chstgeschwindigkeit,_StVO_2017.svg |
| `l40` | Zeichen 274-40 - Zulässige Höchstgeschwindigkeit, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_274-40_-_Zul%C3%A4ssige_H%C3%B6chstgeschwindigkeit,_StVO_2017.svg |
| `l50` | Zeichen 274-50 - Zulässige Höchstgeschwindigkeit, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_274-50_-_Zul%C3%A4ssige_H%C3%B6chstgeschwindigkeit,_StVO_2017.svg |
| `l60` | Zeichen 274-60 - Zulässige Höchstgeschwindigkeit, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_274-60_-_Zul%C3%A4ssige_H%C3%B6chstgeschwindigkeit,_StVO_2017.svg |
| `l70` | Zeichen 274-70 - Zulässige Höchstgeschwindigkeit, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_274-70_-_Zul%C3%A4ssige_H%C3%B6chstgeschwindigkeit,_StVO_2017.svg |
| `l80` | Zeichen 274-80 - Zulässige Höchstgeschwindigkeit, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_274-80_-_Zul%C3%A4ssige_H%C3%B6chstgeschwindigkeit,_StVO_2017.svg |
| `l100` | Zeichen 274-100 - Zulässige Höchstgeschwindigkeit, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_274-100_-_Zul%C3%A4ssige_H%C3%B6chstgeschwindigkeit,_StVO_2017.svg |
| `l120` | Zeichen 274-120 - Zulässige Höchstgeschwindigkeit, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_274-120_-_Zul%C3%A4ssige_H%C3%B6chstgeschwindigkeit,_StVO_2017.svg |
| `l30end` | Zeichen 278-30 - Ende der zulässigen Höchstgeschwindigkeit, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_278-30_-_Ende_der_zul%C3%A4ssigen_H%C3%B6chstgeschwindigkeit,_StVO_2017.svg |
| `z30` | Zeichen 274.1 - Beginn einer Tempo 30-Zone, StVO 2013 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_274.1_-_Beginn_einer_Tempo_30-Zone,_StVO_2013.svg |
| `z30end` | Zeichen 274.2 - Ende einer Tempo 30-Zone (einseitig), StVO 2013 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_274.2_-_Ende_einer_Tempo_30-Zone_(einseitig),_StVO_2013.svg |
| `vb` | Zeichen 325.1 - Beginn eines verkehrsberuhigten Bereichs, StVO 2009 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_325.1_-_Beginn_eines_verkehrsberuhigten_Bereichs,_StVO_2009.svg |
| `vbend` | Zeichen 325.2 - Ende eines verkehrsberuhigten Bereichs, StVO 2009 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_325.2_-_Ende_eines_verkehrsberuhigten_Bereichs,_StVO_2009.svg |
| `fstr` | Zeichen 244.1 - Beginn einer Fahrradstraße, StVO 2013 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_244.1_-_Beginn_einer_Fahrradstra%C3%9Fe,_StVO_2013.svg |
| `fstrend` | Zeichen 244.2 - Ende einer Fahrradstraße, StVO 2013 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_244.2_-_Ende_einer_Fahrradstra%C3%9Fe,_StVO_2013.svg |
| `sack` | Zeichen 357-50 - Durchlässige Sackgasse für Fußgänger und Radverkehr, StVO 2009 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_357-50_-_Durchl%C3%A4ssige_Sackgasse_f%C3%BCr_Fu%C3%9Fg%C3%A4nger_und_Radverkehr,_StVO_2009.svg |
| `bike` | Zeichen 237 - Sonderweg Radfahrer, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_237_-_Sonderweg_Radfahrer,_StVO_1992.svg |
| `rw240` | Zeichen 240 - Gemeinsamer Fuß- und Radweg, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_240_-_Gemeinsamer_Fu%C3%9F-_und_Radweg,_StVO_1992.svg |
| `rw241` | Zeichen 241-30 - getrennter Rad- und Fußweg, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_241-30_-_getrennter_Rad-_und_Fu%C3%9Fweg,_StVO_1992.svg |
| `walk` | Zeichen 239 - Sonderweg Fußgänger, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_239_-_Sonderweg_Fu%C3%9Fg%C3%A4nger,_StVO_1992.svg |
| `noentry` | Zeichen 267 - Verbot der Einfahrt, StVO 1970 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_267_-_Verbot_der_Einfahrt,_StVO_1970.svg |
| `nolkw` | Zeichen 253 - Verbot für Kraftfahrzeuge mit einem zulässigen Gesamtgewicht, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_253_-_Verbot_f%C3%BCr_Kraftfahrzeuge_mit_einem_zul%C3%A4ssigen_Gesamtgewicht,_StVO_1992.svg |
| `noveh` | Zeichen 250 - Verbot für Fahrzeuge aller Art, StVO 1970 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_250_-_Verbot_f%C3%BCr_Fahrzeuge_aller_Art,_StVO_1970.svg |
| `nopark` | Zeichen 286 - Eingeschränktes Halteverbot, StVO 1970 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_286_-_Eingeschr%C3%A4nktes_Halteverbot,_StVO_1970.svg |
| `nostop` | Zeichen 283 - Absolutes Haltverbot, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_283_-_Absolutes_Haltverbot,_StVO_2017.svg |
| `park` | Zeichen 314 - Parken, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_314_-_Parken,_StVO_2017.svg |
| `parkhaus` | Zeichen 314-50 - Parkhaus, Parkgarage, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_314-50_-_Parkhaus,_Parkgarage,_StVO_2017.svg |
| `ow_r` | Zeichen 220-20 - Einbahnstraße, rechtsweisend, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_220-20_-_Einbahnstra%C3%9Fe,_rechtsweisend,_StVO_2017.svg |
| `ow_l` | Zeichen 220-10 - Einbahnstraße, linksweisend, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_220-10_-_Einbahnstra%C3%9Fe,_linksweisend,_StVO_2017.svg |
| `kinder` | Zeichen 136-10 - Kinder, Aufstellung rechts, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_136-10_-_Kinder,_Aufstellung_rechts,_StVO_1992.svg |
| `peds` | Zeichen 133-10 - Fußgänger (Aufstellung rechts), StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_133-10_-_Fu%C3%9Fg%C3%A4nger_(Aufstellung_rechts),_StVO_1992.svg |
| `bikewarn` | Zeichen 138-10 - Radverkehr, StVO 2013 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_138-10_-_Radverkehr,_StVO_2013.svg |
| `danger` | Zeichen 101 - Gefahrstelle, StVO 1970 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_101_-_Gefahrstelle,_StVO_1970.svg |
| `slip` | Zeichen 114 - Schleuder- oder Rutschgefahr, StVO 2013 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_114_-_Schleuder-_oder_Rutschgefahr,_StVO_2013.svg |
| `bumps` | Zeichen 112 – Unebene Fahrbahn, StVO 1970 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_112_%E2%80%93_Unebene_Fahrbahn,_StVO_1970.svg |
| `wild` | Zeichen 142-10 - Wildwechsel, Aufstellung rechts, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_142-10_-_Wildwechsel,_Aufstellung_rechts,_StVO_1992.svg |
| `signals` | Zeichen 131 - Lichtzeichenanlage, StVO 1970 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_131_-_Lichtzeichenanlage,_StVO_1970.svg |
| `narrowR` | Zeichen 121-10 - einseitig (rechts) verengte Fahrbahn, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_121-10_-_einseitig_(rechts)_verengte_Fahrbahn,_StVO_1992.svg |
| `zebra` | Zeichen 350-10 - Fußgängerüberweg (rechts), StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_350-10_-_Fu%C3%9Fg%C3%A4nger%C3%BCberweg_(rechts),_StVO_1992.svg |
| `gv208` | Zeichen 208 - Dem Gegenverkehr Vorrang gewähren! 600x600, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_208_-_Dem_Gegenverkehr_Vorrang_gew%C3%A4hren!_600x600,_StVO_1992.svg |
| `gv308` | Zeichen 308 - Vorrang vor dem Gegenverkehr, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_308_-_Vorrang_vor_dem_Gegenverkehr,_StVO_1992.svg |
| `andreas` | Zeichen 201-50 – Andreaskreuz - Dem Schienenverkehr Vorrang gewähren! StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_201-50_%E2%80%93_Andreaskreuz_-_Dem_Schienenverkehr_Vorrang_gew%C3%A4hren!_StVO_1992.svg |
| `railwarn` | Zeichen 151 - Bahnübergang, StVO 2013 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_151_-_Bahn%C3%BCbergang,_StVO_2013.svg |
| `works` | Zeichen 123 - Arbeitsstelle, StVO 2013 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_123_-_Arbeitsstelle,_StVO_2013.svg |
| `halt` | Zeichen 224 - Haltestelle, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_224_-_Haltestelle,_StVO_2017.svg |
| `gp` | Zeichen 720 - Grünpfeil, StVO 1994 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_720_-_Gr%C3%BCnpfeil,_StVO_1994.svg |
| `ab` | Zeichen 330.1 - Autobahn, StVO 2013 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_330.1_-_Autobahn,_StVO_2013.svg |
| `abend` | Zeichen 330.2 - Ende der Autobahn, StVO 2013 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_330.2_-_Ende_der_Autobahn,_StVO_2013.svg |
| `zz:Anlieger frei` | Zusatzzeichen 1020-30 - Anlieger frei (600x330), StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zusatzzeichen_1020-30_-_Anlieger_frei_(600x330),_StVO_1992.svg |
| `zz:@bike` | Zusatzzeichen 1022-10 - Radfahrer frei, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zusatzzeichen_1022-10_-_Radfahrer_frei,_StVO_1992.svg |
| `zz:Lieferverkehr|frei` | Zusatzzeichen 1026-35 - Lieferverkehr frei, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zusatzzeichen_1026-35_-_Lieferverkehr_frei,_StVO_1992.svg |
| `zz:@lkw` | Zusatzzeichen 1048-12 - nur Kraftfahrzeuge mit einem zulässigen Gesamtgewicht über 2,8 t, einschließlich ihrer Anhänger, und Zugmaschinen, ausgenommen Personenkraftwagen und Kraftomnibusse, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zusatzzeichen_1048-12_-_nur_Kraftfahrzeuge_mit_einem_zul%C3%A4ssigen_Gesamtgewicht_%C3%BCber_2,8_t,_einschlie%C3%9Flich_ihrer_Anh%C3%A4nger,_und_Zugmaschinen,_ausgenommen_Personenkraftwagen_und_Kraftomnibusse,_StVO_1992.svg |
| `zz:@wet` | Zusatzzeichen 1052-36 - bei Nässe, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zusatzzeichen_1052-36_-_bei_N%C3%A4sse,_StVO_1992.svg |
| `nokfz` | Zeichen 260 - Verbot für Krafträder und Mofas und sonstige mehrspurige Kraftfahrzeuge, StVO 1992 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_260_-_Verbot_f%C3%BCr_Kraftr%C3%A4der_und_Mofas_und_sonstige_mehrspurige_Kraftfahrzeuge,_StVO_1992.svg |
| `mustR` | Zeichen 209 - Vorgeschriebene Fahrtrichtung, rechts, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_209_-_Vorgeschriebene_Fahrtrichtung,_rechts,_StVO_2017.svg |
| `mustL` | Zeichen 209-10 - Vorgeschriebene Fahrtrichtung, links, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_209-10_-_Vorgeschriebene_Fahrtrichtung,_links,_StVO_2017.svg |
| `mustS` | Zeichen 209-30 - Vorgeschriebene Fahrtrichtung, Geradeaus, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_209-30_-_Vorgeschriebene_Fahrtrichtung,_Geradeaus,_StVO_2017.svg |
| `mustSR` | Zeichen 214 - Vorgeschriebene Fahrtrichtung, Geradeaus oder rechts, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_214_-_Vorgeschriebene_Fahrtrichtung,_Geradeaus_oder_rechts,_StVO_2017.svg |
| `mustSL` | Zeichen 214-10 - Vorgeschriebene Fahrtrichtung, Geradeaus oder links, StVO 2017 | Public domain | https://commons.wikimedia.org/wiki/File:Zeichen_214-10_-_Vorgeschriebene_Fahrtrichtung,_Geradeaus_oder_links,_StVO_2017.svg |
