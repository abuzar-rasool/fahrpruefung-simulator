import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CITY_BY_ID } from '../js/data/cities.js';
import { download, fetchBulk } from './lod2_bulk.js';

export const ROOT = path.join(import.meta.dirname, '..');
export const RECORDS = path.join(import.meta.dirname, 'cities.json');
export const CACHE = path.join(ROOT, '.district-cache');
export const OSM_CREDIT = '© OpenStreetMap contributors · ODbL 1.0';
export const packDir = (id) => path.join(ROOT, 'public', 'towns', id, 'v' + (CITY_BY_ID[id]?.version || 1));
export const TILE = /^t_-?\d+_-?\d+\.bin$|^facts_-?\d+_-?\d+\.json$/;
const PACK = /^(graph|index|facts|fits|bays|fronts|houses|old-places|shop-names)\.json$|^cover\.bin$/;
export const SHARED = {
  accidents: 'https://www.opengeodata.nrw.de/produkte/transport_verkehr/unfallatlas/',
  accidentsCopy: 'https://data.mfdz.de/destatis_Unfalldaten/body.zip',
  timetable: 'https://download.gtfs.de/germany/nv_free/latest.zip',
  borders: 'https://sgx.geodatenzentrum.de/wfs_vg250',
  stations: 'https://www.bast.de/DE/Themen/Digitales/HF_1/Massnahmen/verkehrszaehlung/Daten/',
};
export const isPackFile = (name) => PACK.test(name) || TILE.test(name);

const BAVARIA =
  'Bayerische Vermessungsverwaltung – www.geodaten.bayern.de · CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), bearbeitet';
const LGL = 'Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0), bearbeitet';
const DL_BY = 'dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0), bearbeitet';

export const STATES = {
  'DE-HE': {
    name: 'Hessen',
    holder: 'HVBG Hessen',
    utmZone: 32,
    buildings: { credit: 'LoD2 · HVBG Hessen · dl-de/zero-2.0, bearbeitet', fetch: fetchBulk },
    aerial: {
      wms: 'https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows',
      layer: 'he_dop20_cir',
      flown: { layer: 'he_dop_rgb_info', field: 'bildflug' },
      credit: 'Ground cover: Digitale Orthophotos DOP20, © HVBG Hessen, bearbeitet',
    },
    trees: {
      frankfurt: {
        file: 'frankfurt-baumkataster.csv',
        url: 'https://offenedaten.frankfurt.de/dcat/dataset/de-he-frankfurtam-baumkataster_op/content.csv',
        credit: 'Baumkataster Stadt Frankfurt am Main · dl-de/by-2-0, bearbeitet',
      },
    },
    counts: {
      url:
        'https://geowebdienste.frankfurt.de/Verkehrsmengen?service=WFS&version=1.1.0&request=GetFeature' +
        '&typeName=opendata_zaehlstellen:zs_kfz24&outputFormat=application/json',
      file: 'frankfurt/zs_kfz24.json',
      licence: 'dl-de/by-2-0',
      credit:
        'Verkehrsmengen 2019–2023 · Stadt Frankfurt am Main, Straßenverkehrsamt · dl-de/by-2-0 (https://www.govdata.de/dl-de/by-2-0), bearbeitet · ' +
        'https://geowebdienste.frankfurt.de/Verkehrsmengen',
    },
  },
  'DE-BE': {
    name: 'Berlin',
    holder: 'Geoportal Berlin',
    utmZone: 33,
    buildings: {
      credit: 'LoD2 · Geoportal Berlin · dl-de/zero-2.0, bearbeitet',
      index: 'https://gdi.berlin.de/data/a_lod2/atom/0.atom',
      tile: (name) => `https://gdi.berlin.de/data/a_lod2/atom/LoD2_${name}.zip`,
    },
    aerial: {
      wms: 'https://gdi.berlin.de/services/wms/truedop_2025_sommer',
      layer: 'truedop_2025_sommer_cir',
      leaves: true,
      credit: 'Ground cover: Digitale TrueOrthophotos 2025, Geoportal Berlin, dl-de/zero-2.0, bearbeitet',
    },
    trees: {
      berlin: {
        file: 'berlin-baumbestand.csv',
        url: 'https://gdi.berlin.de/services/wfs/baumbestand',
        layers: ['baumbestand:strassenbaeume', 'baumbestand:anlagenbaeume'],
        credit: 'Baumbestand Berlin · Geoportal Berlin · dl-de/zero-2.0, bearbeitet',
      },
    },
    counts: {
      url:
        'https://gdi.berlin.de/services/wfs/verkehrsmengen_2023?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature' +
        '&TYPENAMES=verkehrsmengen_2023:dtvw2023kfz&OUTPUTFORMAT=application/json',
      file: 'berlin/dtvw2023kfz.json',
      licence: 'dl-de/zero-2.0',
      fields: { name: 'str_name', perDay: 'dtvw_kfz' },
      credit:
        'Verkehrsmengen 2023, Kfz an Werktagen (DTVw) · Geoportal Berlin · dl-de/zero-2.0, bearbeitet · ' +
        'https://gdi.berlin.de/services/wfs/verkehrsmengen_2023',
    },
  },
  'DE-NW': {
    name: 'Nordrhein-Westfalen',
    holder: 'Geobasis NRW',
    homeOnly: 'the servers of Geobasis NRW refuse the computers of GitHub',
    utmZone: 32,
    buildings: {
      credit: 'LoD2 · Geobasis NRW · dl-de/zero-2.0, bearbeitet',
      index: 'https://www.opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/lod2_gml/index.json',
      tile: (name) => `https://www.opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/lod2_gml/LoD2_32_${name}_1_NW.gml`,
    },
    aerial: {
      wms: 'https://www.wms.nrw.de/geobasis/wms_nw_dop',
      layer: 'nw_dop_cir',
      flown: { layer: 'nw_dop_utm_info', field: 'Bildflugdatum' },
      credit: 'Ground cover: Digitale Orthophotos, Geobasis NRW, dl-de/zero-2.0, bearbeitet',
    },
  },
  'DE-BY': {
    name: 'Bayern',
    holder: 'Bayerische Vermessungsverwaltung',
    utmZone: 32,
    buildings: {
      credit: `LoD2 · ${BAVARIA}`,
      index: 'https://geodaten.bayern.de/odd/a/lod2/citygml/meta/metalink/09.meta4',
      tile: (name) => `https://download1.bayernwolke.de/a/lod2/citygml/${name}.gml`,
      tileKm: 2,
      apart: true,
    },
    aerial: {
      wms: 'https://geoservices.bayern.de/od/wms/dop/v1/dop20',
      layer: 'by_dop20cir',
      credit: `Ground cover: Digitale Orthophotos DOP20, ${BAVARIA}`,
    },
  },
  'DE-BW': {
    name: 'Baden-Württemberg',
    holder: 'LGL Baden-Württemberg',
    utmZone: 32,
    buildings: {
      credit: `LoD2 · ${LGL}`,
      tile: (name) => `https://opengeodata.lgl-bw.de/data/lod2/LoD2_32_${name}_2_bw.zip`,
      tileKm: 2,
      tileFrom: [1, 0],
    },
    aerial: {
      wms: 'https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_CIR',
      layer: 'IMAGES_DOP_20_CIR',
      credit: `Ground cover: Digitale Orthophotos DOP20, ${LGL}`,
    },
  },
  'DE-HH': {
    name: 'Hamburg',
    holder: 'Freie und Hansestadt Hamburg',
    utmZone: 32,
    buildings: {
      credit: `LoD2 · Freie und Hansestadt Hamburg, Landesbetrieb Geoinformation und Vermessung (LGV) · ${DL_BY}`,
      archive: 'https://daten-hamburg.de/opendata/3d_stadtmodell_lod2/LoD2-DE_HH_2026-04-28.zip',
    },
    trees: {
      hamburg: {
        file: 'hamburg-strassenbaumkataster.csv',
        url: 'https://geodienste.hamburg.de/HH_WFS_Strassenbaumkataster',
        layers: ['de.hh.up:strassenbaumkataster'],
        format: 'application/geo+json',
        fields: { id: 'baumid', name: 'art_latein', crown: 'kronendurchmesser' },
        credit:
          'Straßenbaumkataster · Freie und Hansestadt Hamburg, Behörde für Umwelt, Klima, Energie und Agrarwirtschaft · ' +
          DL_BY,
      },
    },
  },
};

const WHOLE_STATES = path.join(os.homedir(), '.cache', 'glowlane');
export const extractFile = ({ extract, extractDate }) =>
  path.join(WHOLE_STATES, 'osm-extract', [path.basename(extract), extractDate].filter(Boolean).join('-') + '.osm.pbf');
export const tileFolder = (record) => path.join(WHOLE_STATES, 'lod2-tiles', record.state);

export async function fetchExtract(record, offline = false, log = console.log) {
  const file = extractFile(record);
  if (fs.existsSync(file)) return file;
  if (offline) throw new Error('Missing local OpenStreetMap extract: ' + file);
  log(`  downloading the OpenStreetMap extract ${record.extract}`);
  return download(
    `https://download.geofabrik.de/${record.extract}-${record.extractDate || 'latest'}.osm.pbf`,
    file,
    log,
  );
}

export const findsPhotoTrees = ({ aerial, trees, buildings }) =>
  !trees && !buildings?.apart && !!(aerial?.leaves || aerial?.flown);

export function sourcesOf(record) {
  const { id, state, lod2, lod2Bulk, trees } = record;
  if (!/^DE-[A-Z]{2}$/.test(state || ''))
    throw new Error(`${id}: give the federal state as "state" (for example "DE-HE" for Hessen) in the city record`);
  const known = STATES[state] || {};
  if ((lod2 || lod2Bulk) && !known.buildings)
    throw new Error(`${id}: no LoD2 source for ${state}. Add one to tools/city_sources.js or remove lod2 and lod2Bulk`);
  if (trees && !known.trees?.[trees])
    throw new Error(`${id}: no tree register "${trees}" for ${state} in tools/city_sources.js`);
  const measured = lod2 || lod2Bulk || known.buildings?.tile || known.buildings?.archive;
  return { ...known, trees: trees ? known.trees[trees] : null, buildings: measured ? known.buildings : null };
}

export const relationsOf = ({ relation, cities }) => (cities ? cities.map((city) => city.relation) : relation);

export const bulkArchives = (record) =>
  (record.lod2Bulk || []).map((entry) => {
    const [area, name] = entry.split('/');
    if (!area || !name) throw new Error(`${record.id}: write lod2Bulk entries as "area/archive", not "${entry}"`);
    return [area, name];
  });

export function fallbacks(record) {
  const { buildings, aerial, trees } = sourcesOf(record);
  return [
    buildings ? null : 'no official 3D buildings: shapes and heights come from OpenStreetMap',
    aerial ? null : 'no aerial photographs: lawns and paving come from OpenStreetMap areas',
    trees
      ? null
      : findsPhotoTrees({ aerial, trees, buildings })
        ? 'no tree register: the trees of OpenStreetMap, and large street trees from aerial photographs taken in summer'
        : 'no tree register: only the trees of OpenStreetMap, without species',
  ].filter(Boolean);
}

export const cityRecords = (file = RECORDS) => JSON.parse(fs.readFileSync(file, 'utf8'));

export function cityRecord(id, file = RECORDS) {
  const record = cityRecords(file).find((c) => c.id === id);
  if (!record) throw new Error(`No record for "${id}" in ${path.relative(ROOT, file)}. Add one, see docs/CITIES.md`);
  return record;
}
