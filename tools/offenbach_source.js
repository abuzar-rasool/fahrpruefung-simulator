import fs from 'node:fs';
import path from 'node:path';
import {
  buildCityNet,
  cityOut,
  cityStreetPoints,
  citySignStep,
  defaultCache,
  loadCity,
  loadRegion,
  overpassCached,
  readCity,
  tilesOf,
} from './build_city.js';
import { BULK, CITY_DIR, buildBuildings } from './build_city_buildings.js';
import { defaultSignCache, signCacheComplete } from './mapillary_signs.js';
import { MAP, setCityGraph } from '../js/core/map.js';
import { fitTable, useFitTable } from '../js/core/kerbs.js';
import { town as layout } from '../test/helpers/game.js';

const query =
  '[out:json][timeout:75];rel(62695);map_to_area->.of;way(area.of)["building"][~"^building:(levels|colour|material)$"~"."];out geom;';
export async function buildOffenbach(dir, { offline = false, facades } = {}) {
  const osmCache = defaultCache();
  const bulkCache = path.resolve(osmCache, '../lod2-bulk');
  const facadeFile = facades || path.resolve(import.meta.dirname, '../.district-cache/offenbach-facades-20261214.json');
  function requireFile(file) {
    if (!fs.existsSync(file)) throw new Error('Offline input missing: ' + file);
  }
  if (offline) {
    requireFile(facadeFile);
    for (const key of ['boundary', 'corridor', 'corridor-a661', 'corridor-west', 'corridor-a3east', 'restrictions'])
      requireFile(path.join(osmCache, key + '.json'));
    for (const [, name] of BULK) requireFile(path.join(bulkCache, name + '.zip'));
    if (!signCacheComplete()) throw new Error('Offline Mapillary sign cache incomplete');
    const { region } = await loadRegion(osmCache, () => {});
    for (const [i, j] of tilesOf(region))
      for (const kind of ['tile', 'ground']) requireFile(path.join(osmCache, kind + '_' + i + '_' + j + '.json'));
  }
  if (facades) requireFile(facades);
  await overpassCached(query, facadeFile, console.log, 0, [
    process.env.GLOWLANE_OVERPASS || 'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  ]);
  const { data, region, town, proj } = await loadCity(osmCache);
  const read = readCity(data, proj);
  const { net, site, lone, bans } = buildCityNet(read, region.inside, town, data);
  const graph = cityOut(town, read, region, net, site, lone, bans);
  const signs = await citySignStep(net, proj, console.log, defaultSignCache(), read.giveWay);
  if (signs) graph.msigns = signs;
  graph.streetPoints = await cityStreetPoints({ data, region, town, proj }, osmCache, console.log, offline);
  fs.writeFileSync(path.join(dir, 'graph.json'), JSON.stringify(graph) + '\n');
  await buildBuildings({ dir, osmCache, bulkCache, facadeFile });
  const fits = path.join(CITY_DIR, 'fits.json');
  useFitTable(fs.existsSync(fits) ? JSON.parse(fs.readFileSync(fits)) : null);
  setCityGraph(graph);
  Object.assign(MAP, { town: graph.id, city: true, cityOnly: true, built: false });
  layout(1);
  fs.writeFileSync(path.join(dir, 'fits.json'), JSON.stringify(fitTable(MAP.nodeList)) + '\n');
}
