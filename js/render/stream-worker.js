import { marketFrontages } from '../data/offenbach-frontages.js';
import { forecourtTrees } from '../data/offenbach-places.js';
import { speciesTable } from '../core/cover.js';
import { decodeBuildingTile } from '../core/tiles.js';
import { buildingTilesFor, meshTile, roadIndex, tileParts } from './stream-mesh.js';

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
          return res.arrayBuffer();
        })
        .then((buf) => {
          const tile = decodeBuildingTile(new Uint8Array(buf));
          if (S.forecourtTrees && a === -1 && b === -2 && tile.ground)
            tile.ground.trees.push(...S.forecourtTrees.flat());
          return tile;
        }),
    );
  const hit = S.cache.get(key);
  S.cache.delete(key);
  S.cache.set(key, hit);
  while (S.cache.size > KEEP) S.cache.delete(S.cache.keys().next().value);
  return hit;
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
    const bundled = S.base.endsWith('towns/offenbach/v1/');
    S.frontages = data.frontages ?? (bundled ? marketFrontages : null);
    S.forecourtTrees = data.forecourtTrees ?? (bundled ? forecourtTrees : null);
    S.storefronts = data.storefronts;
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
    const decoded = await Promise.all(buildingTilesFor(data.i, data.j).map(load));
    const result = meshTile({
      i: data.i,
      j: data.j,
      parts: tileParts(decoded, data.i, data.j),
      roads: S.roads,
      nodes: S.nodes,
      keys: S.index.get(data.i + ',' + data.j),
      detail: data.detail,
      skipShell: data.skipShell,
      decoded,
      site: S.site,
      storefronts: S.storefronts,
      frontages: S.frontages,
      detailed: S.detailed,
      paved: S.paved,
      species: S.species,
      worldLamps: S.worldLamps,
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
