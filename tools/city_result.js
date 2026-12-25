import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { latLonAt } from '../js/core/geo.js';
import { addAll } from '../js/core/util.js';
import { checkDrives, checkPack, checkRegistration, findings, layOut, openPack } from './city_check.js';
import { checkEverything } from './city_everything.js';
import { STATES, cityRecord, packDir } from './city_sources.js';

const LINKS = 3;

export function placesIn(text, M, geo) {
  const spots = [...text.matchAll(/(-?\d+)\/(-?\d+)/g)].map(([, x, z]) => ({ x: Number(x), z: Number(z) }));
  for (const [id] of text.matchAll(/\b[qQ]\d+[a-z]*\b/g)) {
    const at = M?.nodes[id] || M?.edges[id]?.poly.at(M.edges[id].len / 2);
    if (at) spots.push({ x: Math.round(at.x), z: Math.round(at.z) });
  }
  return spots.slice(0, LINKS).map((spot) => {
    const [lat, lon] = latLonAt(geo, spot).map((v) => v.toFixed(5));
    return { ...spot, map: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=19/${lat}/${lon}` };
  });
}

export const gameLink = ({ id, cities }, { x, z }) =>
  `?${cities ? `world=${id}` : `town=${id}&city=1`}&go=roam&at=${x}_${z}`;

function guarded(name, out, check) {
  try {
    return check();
  } catch (err) {
    out.bad(`The check "${name}" stopped: ${err.message}`, 'Repair this first, then check again');
    return null;
  }
}

export function resultOf(id, { dir = packDir(id), manifest, cells, minutes = 5 } = {}) {
  const record = cityRecord(id, manifest);
  const published = path.resolve(dir) === path.resolve(packDir(id));
  const out = findings();
  const lists = [];
  const run = (name, check) => {
    const found = guarded(name, out, check);
    if (found) lists.push(found);
    return found;
  };
  const map = run('map', () => checkPack(dir, record));
  if (published) run('game', () => checkRegistration(id));
  if (map && !map.problems.length) run('drives', () => checkDrives(dir, { minutes }));
  let has = [];
  let M = null;
  let geo = null;
  guarded('everything', out, () => {
    if (!['graph.json', 'index.json', 'facts.json'].every((name) => fs.existsSync(path.join(dir, name)))) return;
    const pack = openPack(dir);
    geo = pack.graph.geo;
    M = layOut(pack);
    has = checkEverything(M, pack, record, out, { cells, registered: published });
  });
  const withPlaces = (list) =>
    list.map((point) => ({
      ...point,
      places: geo ? placesIn(point.what, M, geo).map((spot) => ({ ...spot, game: gameLink(record, spot) })) : [],
    }));
  const all = [...lists, out];
  const faults = withPlaces(all.flatMap((list) => list.faults));
  const home = STATES[record.state]?.homeOnly;
  return {
    id,
    ready: !faults.length,
    published,
    faults,
    looks: withPlaces(all.flatMap((list) => list.looks)),
    has: Object.fromEntries(has.map(({ name, count }) => [name, count])),
    build: home ? `only on an own computer: ${home}` : 'on the computers of GitHub or on an own computer',
    notes: [...lists, out].flatMap((list) => list.notes),
  };
}

const pointLines = (points) =>
  points.flatMap(({ what, todo, places }, k) => [
    `${k + 1}. ${what}`,
    `   What to do: ${todo}`,
    ...places.flatMap((spot) => [`   ${spot.map}`, `   in the game: ${spot.game}`]),
  ]);

export function describeResult({ id, ready, published, faults, looks = [], has, build }) {
  const many = `${faults.length} ${faults.length === 1 ? 'fault' : 'faults'}`;
  const lines = [ready ? `${id}: ready` : `${id}: not ready, ${many}`];
  addAll(lines, pointLines(faults));
  if (looks.length) addAll(lines, ['Look at this once. It does not stop the city:', ...pointLines(looks)]);
  const list = Object.entries(has).map(([name, count]) => `${name} ${count || 'none'}`);
  if (list.length) lines.push(`On the map: ${list.join(', ')}`);
  lines.push(`Build: ${build}`);
  if (ready && !published) lines.push(`Not in the game yet. Next: npm run city:register -- ${id}`);
  return lines;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      dir: { type: 'string' },
      cells: { type: 'string' },
      manifest: { type: 'string' },
      minutes: { type: 'string', default: '5' },
      json: { type: 'string' },
      notes: { type: 'boolean' },
    },
  });
  if (positionals.length !== 1)
    throw new Error('Usage: npm run city:result -- <id> [--dir=folder] [--cells=folder] [--json=file] [--notes]');
  const result = resultOf(positionals[0], { ...values, minutes: Number(values.minutes) });
  for (const line of describeResult(result)) console.log(line);
  if (values.notes) for (const note of result.notes) console.log(`note: ${note}`);
  if (values.json) fs.writeFileSync(values.json, JSON.stringify(result, null, 2) + '\n');
  if (!result.ready) process.exitCode = 1;
}
