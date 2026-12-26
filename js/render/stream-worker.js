import { workerDetail } from './world-detail.js';
import { worldCellUrl, worldKey } from '../core/world-format.js';
import { SQUARE } from './squares.js';
import { speciesTable } from '../core/cover.js';
import { matchShops, shopGrid, shopNames, shopsAround } from '../core/shop-match.js';
import { joinPlaces, openPlaces, segmentsOf } from './house-places.js';
import { decodeBuildingTile, tileOf } from '../core/tiles.js';
import { buildingTilesFor, meshTile, roadIndex, tileParts } from './stream-mesh.js';
import { mapBytes, mapText } from '../core/map-file.js';
import { addAll } from '../core/util.js';

const S = { base: '', have: new Set(), cache: new Map(), roads: [], nodes: [], index: new Map(), look: {}, site: null };
const KEEP = 24;

function load([a, b]) {
  const key = a + ',' + b;
  if (!S.have.has(key)) return Promise.resolve({ parts: [], flags: [], ground: null });
  if (!S.cache.has(key))
    S.cache.set(
      key,
      fetch(S.base + `t_${a}_${b}.bin`)
        .then((res) => {
          if (!res.ok) throw new Error('building tile ' + key + ': ' + res.status);
          return mapBytes(res);
        })
        .then((bytes) => {
          const tile = decodeBuildingTile(bytes);
          if (S.placeAt) joinPlaces(tile.parts, S.placeAt, S.nearRoads);
          const trees = S.forecourtTrees.get(key);
          if (trees && tile.ground) addAll(tile.ground.trees, trees);
          if (S.shops) tile.storefronts = matchShops(shopsAround(S.shops, tile), tile.parts);
          return tile;
        })
        .catch((error) => {
          S.cache.delete(key);
          throw error;
        }),
    );
  const hit = S.cache.get(key);
  S.cache.delete(key);
  S.cache.set(key, hit);
  while (S.cache.size > KEEP) S.cache.delete(S.cache.keys().next().value);
  return hit;
}

const scenery = new Map();
async function detailAt(i, j) {
  if (!S.world) return S;
  const key = worldKey(i * SQUARE, j * SQUARE);
  if (!S.world.keys.has(key)) return { roads: [], nodes: [], index: new Map(), worldLamps: [] };
  if (!scenery.has(key))
    scenery.set(
      key,
      fetch(worldCellUrl(S.world, key), { cache: 'force-cache', signal: AbortSignal.timeout(15000) })
        .then(async (response) => {
          if (!response.ok) throw new Error('Missing world detail ' + key);
          const { roads, nodes, lamps, trees, frontages } = workerDetail(
            key,
            await mapText(response),
            S.world.revision,
          );
          return {
            roads,
            nodes,
            frontages,
            index: roadIndex(roads, nodes),
            worldLamps: lamps,
            species: speciesTable(trees),
          };
        })
        .catch((error) => {
          scenery.delete(key);
          throw error;
        }),
    );
  const result = scenery.get(key);
  scenery.delete(key);
  scenery.set(key, result);
  while (scenery.size > KEEP) scenery.delete(scenery.keys().next().value);
  return result;
}

function buffersOf(result) {
  const out = [];
  for (const m of [...result.meshes, result.shell].filter(Boolean))
    for (const k of ['pos', 'nrm', 'uv', 'col', 'seed', 'style', 'idx']) if (m[k]) out.push(m[k].buffer);
  for (const a of Object.values(result.props || {})) out.push(a.buffer);
  if (result.trees) out.push(result.trees.buffer);
  return out;
}

self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    S.base = data.base;
    S.world = data.world && { ...data.world, keys: new Set(data.world.keys) };
    S.frontages = data.frontages;
    S.forecourtTrees = new Map();
    for (const [x, z] of data.forecourtTrees || []) {
      const key = tileOf(x, z).join(',');
      if (!S.forecourtTrees.has(key)) S.forecourtTrees.set(key, []);
      S.forecourtTrees.get(key).push(x, z);
    }
    S.shops = Array.isArray(data.storefronts) ? shopGrid(shopNames({ shops: data.storefronts })) : null;
    S.storefronts = S.shops ? null : data.storefronts;
    S.placeAt = data.oldPlaces && openPlaces(data.oldPlaces);
    S.nearRoads = S.placeAt && segmentsOf(data.roads.map(({ pts }) => pts.flatMap(({ x, z }) => [x, z])));
    S.detailed = data.detailed;
    S.paved = data.paved;
    S.species = data.trees && speciesTable(data.trees);
    S.have = new Set(data.have);
    S.roads = data.roads;
    S.nodes = data.nodes;
    S.look = data.look || {};
    S.site = data.site || null;
    S.worldLamps = data.worldLamps || null;
    S.skipRoads = !!data.skipRoads;
    S.index = roadIndex(S.roads, S.nodes);
    self.postMessage({ type: 'ready' });
    return;
  }
  if (data.type !== 'tile') return;
  const t0 = performance.now();
  try {
    const [decoded, local] = await Promise.all([
      Promise.all(buildingTilesFor(data.i, data.j).map(load)),
      detailAt(data.i, data.j),
    ]);
    const result = meshTile({
      i: data.i,
      j: data.j,
      parts: tileParts(decoded, data.i, data.j),
      roads: local.roads,
      nodes: local.nodes,
      keys: local.index.get(data.i + ',' + data.j),
      detail: data.detail,
      skipShell: data.skipShell,
      decoded,
      site: S.site,
      storefronts: S.shops ? Object.assign({}, ...decoded.map((tile) => tile.storefronts)) : S.storefronts,
      frontages: local.frontages ?? S.frontages,
      detailed: S.detailed,
      paved: S.paved,
      species: local.species,
      worldLamps: local.worldLamps,
      skipRoads: S.skipRoads,
      look: S.look.trees != null ? S.look : undefined,
      walls: S.look.walls,
      roofs: S.look.roofs,
    });
    result.ms = performance.now() - t0;
    self.postMessage({ type: 'tile', id: data.id, result }, { transfer: buffersOf(result) });
  } catch (err) {
    self.postMessage({ type: 'error', id: data.id, message: String(err && err.message) });
  }
};
