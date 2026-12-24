import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { district, graphAgain, fromCenter } from './build_districts.js';
import { CACHE as cache, RECORDS, ROOT as root, cityRecord } from './city_sources.js';
import { storefrontsOf } from './city_shops.js';
import { cityStats } from './build_city.js';
import { buildOffenbach } from './offenbach_source.js';
import { collectPhotos, matchPhotos } from './shop_references.js';
import { marketFrontages } from '../js/data/offenbach-frontages.js';
import { forecourtTrees } from '../js/data/offenbach-places.js';
import { decodeBuildingTile } from '../js/core/tiles.js';
import { graphRoads, roadIndex, meshTile, tileParts, STREAM_TILE } from '../js/render/stream-mesh.js';
import { measureCity, CITY_METRICS, CITY_BASELINE_FILE, worse } from '../test/helpers/fidelity.js';

const output = path.join(root, 'dev/generated');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const write = (f, v) => fs.writeFileSync(f, JSON.stringify(v) + '\n');
export function cityDigest(dir) {
  const sha = createHash('sha256');
  for (const name of fs.readdirSync(dir).sort()) {
    if (name === 'report.json') continue;
    const bytes = fs.readFileSync(path.join(dir, name));
    sha.update(name + '|' + bytes.length + '|').update(bytes);
  }
  return sha.digest('hex');
}

export function inspectTiles(dir, index, graph) {
  const { roads, nodes } = graphRoads(graph);
  const keys = roadIndex(roads, nodes);
  const signs = [];
  const storefronts = storefrontsOf(dir, index);
  const seen = new Set();
  const centres = new Set();
  let parts = 0;
  let maxBytes = 0;
  let maxTriangles = 0;
  for (const [a, b, n, size] of index.buildings.tiles) {
    const key = a + ',' + b;
    if (!Number.isInteger(a) || !Number.isInteger(b) || seen.has(key)) throw new Error('Invalid tile ' + key);
    seen.add(key);
    const bytes = fs.readFileSync(path.join(dir, 't_' + a + '_' + b + '.bin'));
    if (bytes.length !== size) throw new Error('Tile size mismatch ' + key);
    const tile = decodeBuildingTile(bytes);
    if (tile.i !== a || tile.j !== b || tile.parts.length !== n) throw new Error('Tile geometry mismatch ' + key);
    parts += n;
    const targets = new Set();
    for (const [, [x, z]] of tile.parts) {
      const id = x + ',' + z;
      centres.add(id);
      if (storefronts[id] || index.frontages?.[id])
        targets.add(Math.floor(x / STREAM_TILE) + ',' + Math.floor(z / STREAM_TILE));
    }
    for (const target of targets) {
      const [i, j] = target.split(',').map(Number);
      const result = meshTile({
        i,
        j,
        parts: tileParts([tile], i, j),
        roads,
        nodes,
        keys: keys.get(target),
        detail: true,
        decoded: [tile],
        storefronts,
        frontages: index.frontages,
        detailed: true,
        skipRoads: true,
      });
      for (const m of result.meshes) {
        if (!m.pos.every(Number.isFinite) || !m.idx.every((v) => v < m.pos.length / 3))
          throw new Error('Broken mesh ' + target);
        if (m.labels)
          for (const [k, [name]] of m.labels.entries()) {
            const off = k * 12;
            const x = result.ox + (m.pos[off] + m.pos[off + 6]) / 2;
            const z = result.oz + (m.pos[off + 2] + m.pos[off + 8]) / 2;
            const vx = m.pos[off + 3] - m.pos[off];
            const vz = m.pos[off + 5] - m.pos[off + 2];
            const len = Math.hypot(vx, vz);
            if (!(len > 0)) throw new Error('Empty sign: ' + name);
            const dir = m.uv[k * 8] < m.uv[k * 8 + 2] ? 1 : -1;
            signs.push({ name, x, z, nx: (-dir * vz) / len, nz: (dir * vx) / len });
          }
      }
      maxBytes = Math.max(maxBytes, result.bytes);
      maxTriangles = Math.max(maxTriangles, result.tris);
    }
  }
  if (!parts || parts !== index.buildings.parts) throw new Error('Missing building parts');
  for (const [id, p] of Object.entries(index.frontages || {})) {
    if (!centres.has(id)) throw new Error('Survey building missing: ' + id);
    for (const [px, pz, name] of p.shops || [])
      if (!signs.some((s) => s.name === name && Math.hypot(s.x - px, s.z - pz) < 12))
        throw new Error('Survey shop missing: ' + name);
  }
  return {
    parts,
    tiles: seen.size,
    anchors: signs,
    renderedSigns: signs.length,
    maxShopTileBytes: maxBytes,
    maxShopTileTriangles: maxTriangles,
  };
}

const ownBuild = (conf) => conf.id === 'offenbach';

export async function buildPack(conf, dir, opts = {}) {
  if (!ownBuild(conf)) return district(conf, path.dirname(dir), opts.offline);
  fs.mkdirSync(dir, { recursive: true });
  return buildOffenbach(dir, opts);
}

export async function buildGraph(conf, dir, { offline } = {}) {
  if (ownBuild(conf)) throw new Error(`The graph of ${conf.id} is made by tools/build_city.js`);
  if (!fs.existsSync(path.join(dir, 'graph.json'))) throw new Error(`No finished build in ${dir}`);
  return graphAgain(conf, dir, offline);
}

export async function generate(id, opts = {}) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error('Use a lowercase city id');
  const conf = opts.center ? fromCenter(opts.center, { ...opts, id }) : cityRecord(id, opts.config || RECORDS);
  const full = ownBuild(conf);
  if (opts.center && fs.existsSync(path.join(root, 'public/towns', id)))
    throw new Error('Use another id for a custom area');
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync(output, { recursive: true });
  const stage = fs.mkdtempSync(path.join(cache, 'generate-'));
  const dir = path.join(stage, id);
  const dest = path.join(output, id);
  try {
    await buildPack(conf, dir, opts);
    const graph = read(path.join(dir, 'graph.json'));
    const file = path.join(dir, 'index.json');
    const index = read(file);
    if (graph.id !== id || index.id !== id || !graph.edges.length) throw new Error('Invalid city graph');
    if (full) {
      index.frontages = marketFrontages;
      index.forecourtTrees = forecourtTrees;
      index.attribution.push(
        'Marktplatz frontage observations · robffm / Mapillary · CC BY-SA 4.0 · see docs/CREDITS.md',
      );
    }
    if (opts.frontages) index.frontages = { ...index.frontages, ...read(opts.frontages) };
    write(file, index);
    const shops = Object.values(storefrontsOf(dir, index)).flat();
    const { anchors, ...coverage } = inspectTiles(dir, index, graph);
    const photos = opts.photos
      ? read(opts.photos)
      : await collectPhotos(shops, graph.geo, path.join(cache, 'photos'), opts.offline, !opts.references);
    const refs = matchPhotos(shops, graph.geo, photos, anchors);
    write(path.join(dir, 'shops.json'), refs);
    if (full) {
      const metrics = measureCity(graph, undefined, dir);
      const base = read(CITY_BASELINE_FILE);
      const regressions = Object.keys(base).filter((k) => worse(k, metrics[k], base[k], CITY_METRICS));
      if (regressions.length) throw new Error('City fidelity regressed: ' + regressions.join(', '));
      write(path.join(dir, 'validation.json'), {
        metrics,
        belowTarget: Object.keys(metrics).filter((k) => worse(k, metrics[k], CITY_METRICS[k].target, CITY_METRICS)),
      });
    }
    const report = {
      ...(!full ? read(path.join(dir, 'report.json')) : {}),
      id,
      ...cityStats(graph),
      ...coverage,
      signs: graph.msigns?.list.length || 0,
      facades: index.buildings.facades,
      matchedShops: shops.length,
      signsWithCandidates: refs.filter((s) => s.sign && s.candidates.length).length,
      review: '/dev/storefronts.html?city=' + id,
      photoSamples: photos.length,
      shopsWithCandidates: refs.filter((s) => s.candidates.length).length,
      simulator: full
        ? '/?town=offenbach&city=1&generated=1&seed=7&webgpu&nointro&street&activity=landmarks&spot=1'
        : '/?district=' + id + '&seed=7&webgpu&nointro&street',
      sha256: cityDigest(dir),
    };
    write(path.join(dir, 'report.json'), report);
    if (
      fs.existsSync(dest) &&
      fs.existsSync(path.join(dest, 'report.json')) &&
      cityDigest(dest) === report.sha256 &&
      JSON.stringify(read(path.join(dest, 'report.json'))) === JSON.stringify(report)
    )
      return report;
    const old = path.join(stage, '.previous');
    if (fs.existsSync(dest)) {
      if (!fs.existsSync(path.join(dest, 'report.json')) || read(path.join(dest, 'report.json')).id !== id)
        throw new Error('Unmanaged output directory ' + dest);
      fs.renameSync(dest, old);
    }
    try {
      fs.renameSync(dir, dest);
    } catch (err) {
      if (fs.existsSync(old)) fs.renameSync(old, dest);
      throw err;
    }
    return report;
  } finally {
    if (!fs.existsSync(path.join(stage, '.previous'))) fs.rmSync(stage, { recursive: true, force: true });
  }
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const options = Object.fromEntries(
    ['center', 'config', 'state', 'radius', 'name', 'lod2-bulk', 'photos', 'frontages', 'facades'].map((k) => [
      k,
      { type: 'string' },
    ]),
  );
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { ...options, offline: { type: 'boolean' }, references: { type: 'boolean' } },
  });
  if (positionals.length !== 1)
    throw new Error('Usage: npm run city:generate -- <id> [--center=lat,lon --state=DE-HE]');
  const report = await generate(positionals[0], values);
  console.log(report);
  console.log('Open http://localhost:8765' + report.simulator);
  console.log('Compare http://localhost:8765' + report.review);
}
