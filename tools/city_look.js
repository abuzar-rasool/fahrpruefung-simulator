import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { decodeCover, greenCell } from '../js/core/cover.js';
import { decodeBuildingTile, facadeColour, facadeGroup, facadeLevels } from '../js/core/tiles.js';
import { CITIES } from '../js/data/cities.js';
import { packDir } from './city_sources.js';

const IN_TOWN = new Set(['main', 'town', 'zone']);
const REACH = 40;
const STEP = 10;
const HOUSE = 50;
const COVER_STRIDE = 3;

function townStreets({ nodes, edges }) {
  const cells = new Map();
  let length = 0;
  for (const edge of edges) {
    if (!IN_TOWN.has(edge[2])) continue;
    const bends = edge.find(Array.isArray) || [];
    const line = [nodes[edge[0]].slice(0, 2)];
    for (let i = 0; i + 1 < bends.length; i += 2) line.push([bends[i], bends[i + 1]]);
    line.push(nodes[edge[1]].slice(0, 2));
    for (let i = 1; i < line.length; i++) {
      const [[ax, az], [bx, bz]] = [line[i - 1], line[i]];
      const part = Math.hypot(bx - ax, bz - az);
      length += part;
      const n = Math.max(1, Math.ceil(part / STEP));
      for (let k = 0; k <= n; k++) {
        const [x, z] = [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n];
        const key = Math.floor(x / REACH) + ',' + Math.floor(z / REACH);
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push([x, z]);
      }
    }
  }
  const near = (x, z) => {
    const [i, j] = [Math.floor(x / REACH), Math.floor(z / REACH)];
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        if (cells.get(a + ',' + b)?.some(([px, pz]) => Math.hypot(px - x, pz - z) <= REACH)) return true;
    return false;
  };
  return { km: length / 1000, near };
}

const countPoints = (flat, size, near) => {
  let n = 0;
  for (let k = 0; k + size <= flat.length; k += size) if (near(flat[k], flat[k + 1])) n++;
  return n;
};

function greenShare(file, near) {
  if (!fs.existsSync(file)) return null;
  const cover = decodeCover(new Uint8Array(fs.readFileSync(file)));
  let all = 0;
  let green = 0;
  for (let j = 0; j < cover.h; j += COVER_STRIDE)
    for (let i = 0; i < cover.w; i += COVER_STRIDE)
      if (near(cover.x0 + (i + 0.5) * cover.cell, cover.z0 + (j + 0.5) * cover.cell)) {
        all++;
        green += greenCell(cover, i, j);
      }
  return all ? green / all : null;
}

export function cityLook(dir) {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  const graph = read('graph.json');
  const index = read('index.json');
  const { km, near } = townStreets(graph);
  const houses = new Map();
  const count = { trees: 0, shops: 0, lamps: 0 };
  for (const [i, j] of index.buildings.tiles) {
    const tile = decodeBuildingTile(new Uint8Array(fs.readFileSync(path.join(dir, `t_${i}_${j}.bin`))));
    tile.parts.forEach(([use, [x, z, hl, hw]], k) => {
      if (use === 's' || 4 * hl * hw < HOUSE || !near(x, z)) return;
      const flags = tile.flags[k];
      const group = facadeGroup(flags);
      const key = [i, j, group ? 'g' + group : k].join();
      const house = houses.get(key) || {};
      house.floors ||= facadeLevels(flags) > 0;
      house.colour ||= facadeColour(flags) != null;
      house.front ||= !!index.frontages?.[x + ',' + z];
      houses.set(key, house);
    });
    const ground = tile.ground;
    if (!ground) continue;
    count.trees += countPoints(ground.trees, 2, near);
    count.lamps += countPoints(ground.lamps, 2, near);
    count.shops += countPoints(ground.shops, 3, near);
  }
  const share = (key) => (houses.size ? [...houses.values()].filter((h) => h[key]).length / houses.size : 0);
  return {
    km,
    realSigns: graph.msigns?.attribution !== undefined,
    signs: (graph.msigns?.list.length || 0) / km,
    trees: count.trees / km,
    lamps: count.lamps / km,
    shops: count.shops / km,
    green: greenShare(path.join(dir, 'cover.bin'), near),
    houses: houses.size,
    floors: share('floors'),
    colour: share('colour'),
    front: share('front'),
  };
}

const percent = (v) => (v == null ? 'none' : (100 * v).toFixed(v < 0.1 ? 1 : 0) + ' %');

export function describeLook(look) {
  return [
    `look, for each km of the ${Math.round(look.km)} km of town streets: ${look.signs.toFixed(1)} signs ` +
      `(${look.realSigns ? 'from street photographs' : 'OpenStreetMap only'}), ` +
      `${look.trees.toFixed(1)} trees, ${look.shops.toFixed(1)} shops, ${look.lamps.toFixed(1)} lamps; ` +
      `green ground ${percent(look.green)}`,
    `look, of ${look.houses} houses along them: front known ${percent(look.front)}, wall colour ${percent(look.colour)}, ` +
      `floors ${percent(look.floors)}; the game guesses the rest`,
  ];
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { dir: { type: 'string' } } });
  for (const id of positionals.length ? positionals : CITIES.map((c) => c.id)) {
    console.log(id);
    for (const line of describeLook(cityLook(values.dir ? path.resolve(values.dir) : packDir(id))))
      console.log('  ' + line);
  }
}
