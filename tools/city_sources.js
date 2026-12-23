import fs from 'node:fs';
import path from 'node:path';
import { CITY_BY_ID } from '../js/data/cities.js';
import { fetchBulk } from './lod2_bulk.js';

export const ROOT = path.join(import.meta.dirname, '..');
export const RECORDS = path.join(import.meta.dirname, 'cities.json');
export const CACHE = path.join(ROOT, '.district-cache');
export const OSM_CREDIT = '© OpenStreetMap contributors · ODbL 1.0';
export const packDir = (id) => path.join(ROOT, 'public', 'towns', id, 'v' + (CITY_BY_ID[id]?.version || 1));

export const STATES = {
  'DE-HE': {
    name: 'Hessen',
    holder: 'HVBG Hessen',
    utmZone: 32,
    buildings: { credit: 'LoD2 · HVBG Hessen · dl-de/zero-2.0, bearbeitet', fetch: fetchBulk },
    aerial: {
      wms: 'https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows',
      layer: 'he_dop20_cir',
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
};

export function sourcesOf(record) {
  const { id, state, lod2, lod2Bulk, trees } = record;
  if (!/^DE-[A-Z]{2}$/.test(state || ''))
    throw new Error(`${id}: give the federal state as "state" (for example "DE-HE" for Hessen) in the city record`);
  const known = STATES[state] || {};
  if ((lod2 || lod2Bulk) && !known.buildings)
    throw new Error(`${id}: no LoD2 source for ${state}. Add one to tools/city_sources.js or remove lod2 and lod2Bulk`);
  if (trees && !known.trees?.[trees])
    throw new Error(`${id}: no tree register "${trees}" for ${state} in tools/city_sources.js`);
  return { ...known, trees: trees ? known.trees[trees] : null, buildings: lod2 || lod2Bulk ? known.buildings : null };
}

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
    trees ? null : 'no tree register: only the trees of OpenStreetMap, without species',
  ].filter(Boolean);
}

export const cityRecords = (file = RECORDS) => JSON.parse(fs.readFileSync(file, 'utf8'));

export function cityRecord(id, file = RECORDS) {
  const record = cityRecords(file).find((c) => c.id === id);
  if (!record) throw new Error(`No record for "${id}" in ${path.relative(ROOT, file)}. Add one, see docs/CITIES.md`);
  return record;
}
