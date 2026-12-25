import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { decodeBuildingTile, tileOf, withGround } from '../js/core/tiles.js';
import { FROM_PHOTO, decodeCover, encodeCover, treeKey } from '../js/core/cover.js';
import { gridAdd, gridNear, makeGrid } from '../js/core/grid.js';
import { MAP, buildPieceMap, setCityGraph } from '../js/core/map.js';
import { carriedOver } from '../js/core/starts.js';
import { boundsOf, mulberry32, setRng } from '../js/core/util.js';
import { graphRoads } from '../js/render/stream-mesh.js';
import { projector } from './build_city.js';
import { CACHE as cache, cityRecord, findsPhotoTrees, packDir, sourcesOf } from './city_sources.js';
import { fetchTreeCsv, readTreeSpecies } from './city_trees.js';
import { openFacts } from './facts_files.js';
import { datesOf, patiently } from './photo_dates.js';
import { photoSheets, sheetReach, streetTrees } from './photo_trees.js';
import { CITIES } from '../js/data/cities.js';

const CELL = 2.5;
const BLOCK = 1024;
const OVERSAMPLE = 2;
const CORRIDOR = 75;
const VEGETATION = 0.12;
const SKIRT = 1.5;
const BLANK_SHARE = 0.2;
const SAME_TREE = 2;

export function decodePng(file) {
  let at = 8;
  let w = 0;
  let h = 0;
  let channels = 0;
  let palette = null;
  const data = [];
  while (at < file.length) {
    const size = file.readUInt32BE(at);
    const type = file.toString('latin1', at + 4, at + 8);
    const body = file.subarray(at + 8, at + 8 + size);
    if (type === 'IHDR') {
      w = body.readUInt32BE(0);
      h = body.readUInt32BE(4);
      channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[body[9]];
      if (body[8] !== 8 || body[12]) throw new Error('unsupported PNG');
    } else if (type === 'PLTE') palette = body;
    else if (type === 'IDAT') data.push(body);
    at += size + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(data));
  const line = w * channels;
  const out = Buffer.alloc(line * h);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (line + 1)];
    for (let x = 0; x < line; x++) {
      const value = raw[y * (line + 1) + 1 + x];
      const a = x >= channels ? out[y * line + x - channels] : 0;
      const b = y ? out[(y - 1) * line + x] : 0;
      const c = y && x >= channels ? out[(y - 1) * line + x - channels] : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      out[y * line + x] = value + [0, a, b, (a + b) >> 1, paeth][filter];
    }
  }
  return { w, h, channels, pixels: out, palette };
}

async function aerialPng(name, url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'glowlane-build (ground cover)' } });
  const body = Buffer.from(await res.arrayBuffer());
  if (!res.ok || body.length < 8 || body.readUInt32BE(0) !== 0x89504e47)
    throw new Error('aerial image ' + name + ': ' + res.status + ' ' + body.subarray(0, 300));
  return body;
}

async function image({ wms, layer }, name, bbox, size, offline) {
  const file = path.join(cache, 'dop20', name + '.png');
  if (!fs.existsSync(file)) {
    if (offline) throw new Error('Missing local aerial image: ' + file);
    const query = new URLSearchParams({
      SERVICE: 'WMS',
      VERSION: '1.3.0',
      REQUEST: 'GetMap',
      LAYERS: layer,
      STYLES: '',
      CRS: 'EPSG:4326',
      BBOX: bbox.join(','),
      WIDTH: String(size),
      HEIGHT: String(size),
      FORMAT: 'image/png',
    });
    const body = await patiently(() => aerialPng(name, wms + '?' + query));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }
  return decodePng(fs.readFileSync(file));
}

export function spread(state, w, h) {
  const around = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
  const near = (i, d) => {
    const n = i + d;
    const step = (n % w) - (i % w);
    return n >= 0 && n < w * h && step >= -1 && step <= 1 ? n : -1;
  };
  const open = (i) => around.some((d) => near(i, d) >= 0 && state[near(i, d)] === 2);
  let edge = [];
  for (let i = 0; i < state.length; i++) if (state[i] < 2 && open(i)) edge.push(i);
  while (edge.length) {
    const next = new Set();
    for (const i of edge) for (const d of around) if (near(i, d) >= 0 && state[near(i, d)] === 2) next.add(near(i, d));
    const values = [...next].map((i) => {
      let sum = 0;
      let n = 0;
      for (const d of around) {
        const q = near(i, d);
        if (q < 0 || state[q] === 2) continue;
        sum += state[q];
        n++;
      }
      return [i, sum * 2 > n ? 1 : 0];
    });
    for (const [i, v] of values) state[i] = v;
    edge = values.map(([i]) => i);
  }
  return state;
}

export function smooth(state, w, h) {
  const out = state.slice();
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += state[(y + dy) * w + x + dx];
      out[y * w + x] = sum >= 5 ? 1 : 0;
    }
  return out;
}

const isBlank = (pixels, channels, at) => {
  const [a, b] = [pixels[at * channels], pixels[at * channels + 1]];
  return a === b && (a === 0 || a === 255);
};
export const blankShare = (pixels, channels, cells) =>
  cells.filter((at) => isBlank(pixels, channels, at)).length / Math.max(1, cells.length);

export function checkPhotographs(id, stateName, blocks) {
  const all = blocks.reduce((sum, { cells }) => sum + cells, 0);
  const blank = blocks.reduce((sum, { cells, share }) => sum + cells * share, 0) / Math.max(1, all);
  if (blank > BLANK_SHARE)
    throw new Error(
      `${id}: ${Math.round(blank * 100)} % of the aerial photographs are empty. ` +
        `Is the city really in ${stateName}? Check "state" in its record`,
    );
  return blocks
    .filter(({ share }) => share > BLANK_SHARE)
    .map(
      ({ name, share }) => `${Math.round(share * 100)} % of aerial block ${name} is empty, as at the border of a state`,
    );
}

export function cityMap(dir, graph, seed = 7) {
  setCityGraph(graph, openFacts(dir, graph));
  setRng(mulberry32(seed * 7919));
  Object.assign(MAP, { town: graph.id, city: true, cityOnly: true, seed, built: false, route: [] });
  buildPieceMap(seed);
  return MAP;
}

export function withoutTrees(ground, keys) {
  const trees = [];
  for (let k = 0; k + 1 < ground.trees.length; k += 2)
    if (!keys.has(treeKey(ground.trees[k], ground.trees[k + 1]))) trees.push(ground.trees[k], ground.trees[k + 1]);
  return { ...ground, trees };
}

export function photoTreesOf({ trees }, from, into) {
  const found = [];
  for (let k = 0; k < trees.length; k += 5)
    if (trees[k + 2] >= FROM_PHOTO) {
      const [x, z] = carriedOver([trees[k] / 10, trees[k + 1] / 10], from, into).map((v) => Math.round(v * 10) / 10);
      found.push({ x, z, size: { kind: trees[k + 2], height: trees[k + 3], crown: trees[k + 4] } });
    }
  return found;
}

export function plantApart(found, tiles) {
  const at = new Map(tiles.map((tile) => [tile.i + ',' + tile.j, tile]));
  const standing = makeGrid();
  const stand = (x, z) => gridAdd(standing, { x, z }, x, z);
  for (const { ground } of tiles)
    for (let k = 0; ground && k + 1 < ground.trees.length; k += 2) stand(ground.trees[k], ground.trees[k + 1]);
  return found.filter(({ x, z }) => {
    const ground = at.get(tileOf(x, z).join())?.ground;
    const taken = gridNear(standing, x, z, SAME_TREE).some(
      (k) => Math.hypot(standing.items[k].x - x, standing.items[k].z - z) < SAME_TREE,
    );
    if (!ground || taken) return false;
    ground.trees.push(x, z);
    stand(x, z);
    return true;
  });
}

const smallCovers = ({ starts = [] }) =>
  starts.flatMap(({ pack, geo }) => {
    const file = pack && path.join(packDir(pack), 'cover.bin');
    return geo && fs.existsSync(file) ? [{ geo, cover: decodeCover(new Uint8Array(fs.readFileSync(file))) }] : [];
  });

export async function groundCover(dir, record, offline = false) {
  const { id } = record;
  const sources = sourcesOf(record);
  const { aerial, trees: register, utmZone, name: stateName } = sources;
  if (!aerial)
    throw new Error(`${id}: no aerial photographs for ${record.state}. The game uses the OpenStreetMap areas`);
  const graph = JSON.parse(fs.readFileSync(path.join(dir, 'graph.json'), 'utf8'));
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  const [lat0, lon0, dx, dz] = graph.geo;
  const proj = projector(lat0, lon0);
  const latlon = (x, z) => proj.back(x - dx, z - dz);
  const { roads } = graphRoads(graph);
  const bounds = boundsOf(
    roads.flatMap((r) => r.pts),
    CORRIDOR,
  );
  const x0 = Math.floor(bounds.x0);
  const z0 = Math.floor(bounds.z0);
  const w = Math.ceil((bounds.x1 - x0) / CELL);
  const h = Math.ceil((bounds.z1 - z0) / CELL);
  const wanted = new Uint8Array(w * h);
  const disc = (grid, x, z, r, value) => {
    for (let j = Math.floor((z - r - z0) / CELL); j <= (z + r - z0) / CELL; j++)
      for (let i = Math.floor((x - r - x0) / CELL); i <= (x + r - x0) / CELL; i++)
        if (i >= 0 && j >= 0 && i < w && j < h && Math.hypot(x0 + (i + 0.5) * CELL - x, z0 + (j + 0.5) * CELL - z) <= r)
          grid[j * w + i] = value;
  };
  const along = (step, visit) => {
    for (const r of roads)
      for (let k = 1; k < r.pts.length; k++) {
        const [a, b] = [r.pts[k - 1], r.pts[k]];
        const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
        for (let q = 0; q <= n; q++) visit(a.x + ((b.x - a.x) * q) / n, a.z + ((b.z - a.z) * q) / n, r);
      }
  };
  along(CORRIDOR / 2, (x, z) => disc(wanted, x, z, CORRIDOR, 1));
  const photo = findsPhotoTrees(sources) ? photoSheets(x0, z0) : null;
  const season = { summer: () => true };
  if (photo && aerial.flown) {
    const file = path.join(cache, 'dop20', `${id}_${x0}_${z0}_dates.json`);
    const places = [];
    along(200, (x, z) => places.push([x, z]));
    Object.assign(season, await datesOf(aerial, { file, places, latlon, offline }));
    console.log(`  ${id}: aerial photographs of`, season.dates.join(', '));
  }
  if (photo) along(40, (x, z) => season.summer(x, z) && photo.want(x, z, sheetReach));
  const state = new Uint8Array(w * h).fill(2);
  const blocks = [];
  for (let bj = 0; bj * BLOCK < h; bj++)
    for (let bi = 0; bi * BLOCK < w; bi++) {
      const cells = [];
      for (let j = bj * BLOCK; j < Math.min(h, (bj + 1) * BLOCK); j++)
        for (let i = bi * BLOCK; i < Math.min(w, (bi + 1) * BLOCK); i++) if (wanted[j * w + i]) cells.push([i, j]);
      if (!cells.length) continue;
      const west = x0 + bi * BLOCK * CELL;
      const north = z0 + bj * BLOCK * CELL;
      const a = latlon(west, north + BLOCK * CELL);
      const b = latlon(west + BLOCK * CELL, north);
      const png = await image(
        aerial,
        `${id}_${x0}_${z0}_${bi}_${bj}`,
        [a.lat, a.lon, b.lat, b.lon],
        BLOCK * OVERSAMPLE,
        offline,
      );
      const pixelOf = ([i, j]) => (j - bj * BLOCK) * OVERSAMPLE * png.w + (i - bi * BLOCK) * OVERSAMPLE;
      const blank = blankShare(png.pixels, png.channels, cells.map(pixelOf));
      blocks.push({ name: `${bi},${bj}`, cells: cells.length, share: blank });
      for (const [i, j] of cells) {
        if (blank > BLANK_SHARE && isBlank(png.pixels, png.channels, pixelOf([i, j]))) continue;
        let sum = 0;
        for (let v = 0; v < OVERSAMPLE; v++)
          for (let u = 0; u < OVERSAMPLE; u++) {
            const at = ((j - bj * BLOCK) * OVERSAMPLE + v) * png.w + (i - bi * BLOCK) * OVERSAMPLE + u;
            const nir = png.pixels[at * png.channels];
            const red = png.pixels[at * png.channels + 1];
            sum += (nir - red) / Math.max(1, nir + red);
          }
        state[j * w + i] = sum / OVERSAMPLE ** 2 > VEGETATION ? 1 : 0;
      }
      photo?.fill(png, bi * BLOCK * OVERSAMPLE, bj * BLOCK * OVERSAMPLE);
      console.log(`  ${id}: aerial block ${bi},${bj}, ${cells.length} cells`);
    }
  for (const text of checkPhotographs(id, stateName, blocks)) console.log(`  note     ${text}`);
  for (let i = 0; i < state.length; i++) if (!wanted[i]) state[i] = 1;
  const raw = state.slice();
  const placed = (lat, lon) => {
    const p = proj.to(lat, lon);
    return { x: p.x + dx, z: p.z + dz };
  };
  const species = register ? readTreeSpecies(await fetchTreeCsv(register, cache, offline), placed, utmZone) : new Map();
  const files = index.buildings.tiles.map(([i, j]) => path.join(dir, `t_${i}_${j}.bin`));
  const tiles = files.map((file) => decodeBuildingTile(new Uint8Array(fs.readFileSync(file))));
  const old = path.join(dir, 'cover.bin');
  const carried = smallCovers(graph).flatMap(({ cover, geo }) => photoTreesOf(cover, geo, graph.geo));
  const replants = !register || carried.length > 0;
  if (replants && fs.existsSync(old)) {
    const { trees } = decodeCover(new Uint8Array(fs.readFileSync(old)));
    const keys = new Set();
    for (let k = 0; k < trees.length; k += 5) if (trees[k + 2] >= FROM_PHOTO) keys.add(trees[k] + ',' + trees[k + 1]);
    for (const tile of tiles) if (tile.ground) tile.ground = withoutTrees(tile.ground, keys);
  }
  if (photo) {
    const found = streetTrees({
      photo,
      M: cityMap(dir, graph),
      tiles,
      points: graph.streetPoints,
      summer: season.summer,
    });
    const at = new Map(tiles.map((tile) => [tile.i + ',' + tile.j, tile]));
    for (const { x, z, kind, height, crown } of found.trees) {
      const ground = at.get(tileOf(x, z).join())?.ground;
      if (!ground) continue;
      ground.trees.push(x, z);
      species.set(treeKey(x, z), {
        kind: kind + FROM_PHOTO,
        height: Math.round(height * 10),
        crown: Math.round(crown * 10),
      });
    }
    console.log(`  ${id}: ${species.size} street trees from the aerial photographs, left out:`, found.left);
  }
  const planted = plantApart(carried, tiles);
  for (const { x, z, size } of planted) species.set(treeKey(x, z), size);
  if (planted.length) console.log(`  ${id}: ${planted.length} street trees taken over from the small maps`);
  const trees = [];
  for (const { ground } of tiles)
    for (let k = 0; ground && k + 1 < ground.trees.length; k += 2) {
      const [x, z] = [ground.trees[k], ground.trees[k + 1]];
      const known = species.get(treeKey(x, z));
      if (known) trees.push([Math.round(x * 10), Math.round(z * 10), known.kind, known.height, known.crown]);
      disc(state, x, z, (known ? known.crown / 20 : 4) + SKIRT, 2);
    }
  for (const r of roads) if (!(r.hw > 0)) throw new Error('road without a width');
  along(CELL, (x, z, r) => disc(state, x, z, r.hw + (r.sw || 0), 0));
  const green = smooth(spread(state, w, h), w, h);
  trees.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const bytes = encodeCover({ cell: CELL, x0, z0, w, h, green, trees });
  fs.writeFileSync(old, bytes);
  if (replants)
    tiles.forEach((tile, t) => {
      if (!tile.ground) return;
      const body = withGround(new Uint8Array(fs.readFileSync(files[t])), tile.ground);
      fs.writeFileSync(files[t], body);
      index.buildings.tiles[t].splice(3, 2, body.length, zlib.gzipSync(body, { level: 9 }).length);
    });
  index.cover = { file: 'cover.bin', bytes: bytes.length, gzip: zlib.gzipSync(bytes, { level: 9 }).length };
  index.attribution = [...new Set([...index.attribution, aerial.credit])];
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index) + '\n');
  const share = green.reduce((n, g) => n + g, 0) / green.length;
  console.log(id, w + 'x' + h, 'green', share.toFixed(2), 'trees with a species', trees.length, index.cover);
  return { raw, green, w, h };
}

function preview(file, { raw, green, w, h }) {
  const body = Buffer.alloc((w * 2 + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      body[y * (w * 2 + 1) + 1 + x] = raw[y * w + x] * 110;
      body[y * (w * 2 + 1) + 1 + w + x] = green[y * w + x] * 220;
    }
  const crc = (b) => {
    const out = Buffer.alloc(4);
    out.writeUInt32BE(zlib.crc32(b));
    return out;
  };
  const chunk = (type, data) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const typed = Buffer.concat([Buffer.from(type), data]);
    return Buffer.concat([size, typed, crc(typed)]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w * 2, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  fs.writeFileSync(
    file,
    Buffer.concat([
      Buffer.from('89504e470d0a1a0a', 'hex'),
      chunk('IHDR', head),
      chunk('IDAT', zlib.deflateSync(body)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const args = process.argv.slice(2);
  const ids = args.filter((a) => !a.startsWith('--'));
  const out = args.find((a) => a.startsWith('--preview='))?.slice(10);
  for (const id of ids.length ? ids : CITIES.map((c) => c.id)) {
    const result = await groundCover(packDir(id), cityRecord(id), args.includes('--offline'));
    if (out) preview(path.join(out, id + '.png'), result);
  }
}
