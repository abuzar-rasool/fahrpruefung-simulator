import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { MAP, buildPieceMap, setCityGraph } from '../js/core/map.js';
import { CITY_BY_ID } from '../js/data/cities.js';
import { writeFits } from './build_city_fits.js';
import { writeBays } from './city_bays.js';
import { groundCover } from './build_ground_cover.js';
import { buildSkyline } from './build_skyline.js';
import { buildFacts } from './build_street_facts.js';
import { checkDrives, checkPack, checkRegistration, openPack, report } from './city_check.js';
import { CACHE, RECORDS, ROOT, cityRecord, fallbacks, packDir, sourcesOf } from './city_sources.js';
import { buildPack } from './generate_city.js';

const TILE = /^t_-?\d+_-?\d+\.bin$/;
const PACK = /^(graph|index|facts|fits|bays)\.json$|^cover\.bin$/;
const NOT_INPUT = ['add_city.js', 'city_check.js'];
const isPackFile = (name) => PACK.test(name) || TILE.test(name);

function toolsKey() {
  const sha = createHash('sha256');
  for (const folder of ['tools', 'js/core'])
    for (const name of fs.readdirSync(path.join(ROOT, folder)).sort())
      if (name.endsWith('.js') && !NOT_INPUT.includes(name)) sha.update(fs.readFileSync(path.join(ROOT, folder, name)));
  return sha.digest('hex');
}

export async function runSteps(work, key, steps, log = console.log) {
  const file = path.join(work, 'steps.json');
  const done = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  let kept = done.key === key ? done.steps : [];
  for (const [i, [name, run]] of steps.entries()) {
    if (kept[i] === name) {
      log(`${name}: already done`);
      continue;
    }
    log(name);
    kept = kept.slice(0, i);
    fs.writeFileSync(file, JSON.stringify({ key, steps: kept }));
    await run();
    kept.push(name);
    fs.writeFileSync(file, JSON.stringify({ key, steps: kept }));
  }
}

export function publish(from, to, previous) {
  const names = fs.readdirSync(from).filter(isPackFile);
  const old = fs.existsSync(to) ? fs.readdirSync(to) : [];
  const lost = old.filter((name) => !TILE.test(name) && !names.includes(name));
  if (lost.length)
    throw new Error(
      `The new build has no ${lost.join(', ')}, which ${to} has. Nothing was replaced. Build that part first`,
    );
  const fresh = from + '-publish';
  fs.rmSync(fresh, { recursive: true, force: true });
  fs.mkdirSync(fresh, { recursive: true });
  for (const name of names) fs.copyFileSync(path.join(from, name), path.join(fresh, name));
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.mkdirSync(path.dirname(previous), { recursive: true });
  if (old.length) fs.renameSync(to, previous);
  try {
    fs.renameSync(fresh, to);
  } catch (error) {
    if (old.length) fs.renameSync(previous, to);
    throw error;
  }
  return old.length ? previous : null;
}

function describeRegistration(record, dir) {
  const { graph, facts } = openPack(dir);
  const { id, name } = record;
  setCityGraph(graph, facts);
  Object.assign(MAP, { town: id, city: true, cityOnly: true, built: false, route: [] });
  buildPieceMap(record.seed || 7);
  console.log('Record for js/data/cities.js, with the names and lines still to write:');
  console.log({
    id,
    city: id,
    pick: id + '-city',
    version: 1,
    profile: graph.areas ? 'exam' : 'district',
    de: name,
    en: name,
    fits: true,
    mockTest: true,
    autobahn: !!MAP.role.abEntry,
  });
  console.log('Junctions with accidents, choose three to five for js/data/hotspots.js:');
  for (const h of facts.hazards.filter((q) => q.nodes.length).slice(0, 10)) {
    const streets = h.nodes.flatMap((n) => MAP.nodes[n]?.arms.map((a) => a.e.street) || []);
    console.log(
      `  [${Math.round(h.x)}, ${Math.round(h.z)}] ${h.count} accidents, mostly ${h.pattern}: ` +
        [...new Set(streets)].filter(Boolean).join(' / '),
    );
  }
}

export async function addCity(id, { manifest = RECORDS, out, offline = false, fresh = false } = {}) {
  const record = cityRecord(id, manifest);
  const { aerial } = sourcesOf(record);
  for (const text of fallbacks(record)) console.log(`  note     ${text}`);
  const work = out ? path.resolve(out) : path.join(CACHE, 'build', id);
  const dir = path.join(work, id);
  if (path.relative(path.join(ROOT, 'public'), work).split(path.sep)[0] !== '..')
    throw new Error('Choose an output folder outside public/');
  if (fresh) fs.rmSync(path.join(work, 'steps.json'), { force: true });
  fs.mkdirSync(dir, { recursive: true });
  const key = createHash('sha256')
    .update(JSON.stringify(record) + toolsKey())
    .digest('hex');
  await runSteps(work, key, [
    [
      'map',
      async () => {
        for (const name of fs.readdirSync(dir)) if (isPackFile(name)) fs.rmSync(path.join(dir, name));
        await buildPack(record, dir, { offline });
      },
    ],
    ...(aerial ? [['ground', () => groundCover(dir, record, offline)]] : []),
    ['facts', () => buildFacts(record, dir, { offline })],
    ['kerbs', () => writeFits(dir, id)],
    ['bays', () => writeBays(dir, id)],
  ]);
  console.log('check');
  const checks = [checkPack(dir, record)];
  if (!checks[0].problems.length) checks.push(checkDrives(dir));
  if (!report(id, checks)) {
    console.log(`Nothing was published. The build is in ${dir}`);
    return false;
  }
  if (out) {
    if (!CITY_BY_ID[id]) describeRegistration(record, dir);
    console.log(`Trial run only, nothing was published. The build is in ${dir}`);
    return true;
  }
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const kept = publish(dir, packDir(id), path.join(CACHE, 'previous', `${id}-${stamp}`));
  console.log(`Published ${path.relative(ROOT, packDir(id))}${kept ? `, the old files are in ${kept}` : ''}`);
  buildSkyline();
  if (!CITY_BY_ID[id]) describeRegistration(record, dir);
  const { problems } = checkRegistration(id);
  console.log(problems.length ? 'Still to do before npm test passes:' : 'Registered completely. Now run npm test');
  for (const problem of problems) console.log('  ' + problem);
  return true;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      manifest: { type: 'string' },
      out: { type: 'string' },
      offline: { type: 'boolean' },
      fresh: { type: 'boolean' },
    },
  });
  if (positionals.length !== 1)
    throw new Error('Usage: npm run city:add -- <id> [--offline] [--fresh] [--manifest=file.json] [--out=folder]');
  if (!(await addCity(positionals[0], values))) process.exitCode = 1;
}
