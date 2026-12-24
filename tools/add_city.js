import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { CITY_BY_ID } from '../js/data/cities.js';
import { writeFits } from './build_city_fits.js';
import { writeBays } from './city_bays.js';
import { groundCover } from './build_ground_cover.js';
import { houseSources, writeFronts } from './build_house_fronts.js';
import { buildSkyline } from './build_skyline.js';
import { buildFacts } from './build_street_facts.js';
import { checkDrives, checkPack, report } from './city_check.js';
import { CACHE, RECORDS, ROOT, cityRecord, fallbacks, packDir, sourcesOf, TILE, isPackFile } from './city_sources.js';
import { buildGraph, buildPack } from './generate_city.js';
import {
  addressesOf,
  changedInputs,
  isSame,
  listFile,
  listInputs,
  readList,
  watchReads,
  writeList,
} from './raw_inputs.js';
import { describeCity } from './register_city.js';

const NOT_INPUT = [
  'add_city.js',
  'city_builds.js',
  'city_check.js',
  'city_look.js',
  'new_city.js',
  'raw_inputs.js',
  'register_city.js',
  'city_junctions.js',
  'remove_bridges.js',
];

function toolsKey() {
  const sha = createHash('sha256');
  for (const folder of ['tools', 'js/core'])
    for (const name of fs.readdirSync(path.join(ROOT, folder)).sort())
      if (name.endsWith('.js') && !NOT_INPUT.includes(name)) sha.update(fs.readFileSync(path.join(ROOT, folder, name)));
  return sha.digest('hex');
}

export async function runSteps(work, key, steps, log = console.log) {
  const file = path.join(work, 'steps.json');
  const done = readList(file) || {};
  const inputs = done.key === key ? done.inputs || {} : {};
  let kept = done.key === key ? done.steps : [];
  const save = () => fs.writeFileSync(file, JSON.stringify({ key, steps: kept, inputs }));
  const watch = watchReads();
  try {
    for (const [i, [name, run]] of steps.entries()) {
      const changed = inputs[name]?.find((stamp) => !isSame(stamp));
      if (kept[i] === name && !changed) {
        log(`${name}: already done`);
        continue;
      }
      if (kept[i] === name) log(`  the raw file ${changed[0]} changed`);
      log(name);
      kept = kept.slice(0, i);
      save();
      const began = Date.now();
      watch.take();
      await run();
      inputs[name] = watch.take();
      const gb = (process.resourceUsage().maxRSS / 1e6).toFixed(1);
      log(`${name}: ${Math.round((Date.now() - began) / 1000)} s, peak memory so far ${gb} GB`);
      kept.push(name);
      save();
    }
  } finally {
    watch.stop();
  }
  return steps.flatMap(([name]) => inputs[name] || []);
}

async function checkInputs(record, work, stamps, same) {
  const list = { addresses: addressesOf(record), files: await listInputs(stamps) };
  writeList(path.join(work, 'inputs.json'), list);
  const known = readList(listFile(record.id));
  const changed = known ? changedInputs(known.files, list.files) : [];
  if (changed.length) console.log(`  note     other raw data than for the published city: ${changed.join(', ')}`);
  if (same && (changed.length || !known)) {
    console.log(
      known ? 'Nothing was published, because --same asks for the same raw data' : `No list ${listFile(record.id)}`,
    );
    return null;
  }
  return list;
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

const LOOKS = new Set(['lit']);

async function onlyGraph(record, dir, offline) {
  const { added, changed, rivers } = await buildGraph(record, dir, { offline });
  console.log(
    `graph: new ${added.join(', ') || 'nothing'}; changed ${changed.join(', ') || 'nothing'}; water and bridges new in ${rivers} tiles`,
  );
  if ([...added, ...changed].every((key) => LOOKS.has(key))) return;
  if (changed.length) {
    console.log('facts');
    await buildFacts(record, dir, { offline });
  }
  console.log('kerbs');
  writeFits(dir, record.id);
  console.log('bays');
  writeBays(dir, record.id);
}

async function buildAll(record, work, dir, offline) {
  const { aerial } = sourcesOf(record);
  const key = createHash('sha256')
    .update(
      JSON.stringify([
        { ...record, startConfirmed: undefined, startSource: undefined, plates: undefined },
        houseSources(record),
      ]) + toolsKey(),
    )
    .digest('hex');
  return runSteps(work, key, [
    [
      'map',
      async () => {
        for (const name of fs.readdirSync(dir)) if (isPackFile(name)) fs.rmSync(path.join(dir, name));
        await buildPack(record, dir, { offline });
      },
    ],
    ['facts', () => buildFacts(record, dir, { offline })],
    ['kerbs', () => writeFits(dir, record.id)],
    ['bays', () => writeBays(dir, record.id)],
    ...(aerial ? [['ground', () => groundCover(dir, record, offline)]] : []),
    ...(houseSources(record).length ? [['fronts', () => writeFronts(dir, record)]] : []),
  ]);
}

export async function addCity(
  id,
  { manifest = RECORDS, out, offline = false, fresh = false, graph = false, same = false } = {},
) {
  const record = cityRecord(id, manifest);
  if (record.cities && !out)
    throw new Error(`${id} joins several cities, and the game cannot load it yet. Build it with --out=folder`);
  for (const text of fallbacks(record)) console.log(`  note     ${text}`);
  const work = out ? path.resolve(out) : path.join(CACHE, 'build', id);
  const dir = path.join(work, id);
  if (path.relative(path.join(ROOT, 'public'), work).split(path.sep)[0] !== '..')
    throw new Error('Choose an output folder outside public/');
  if (fresh) fs.rmSync(path.join(work, 'steps.json'), { force: true });
  fs.mkdirSync(dir, { recursive: true });
  let inputs = null;
  if (graph) await onlyGraph(record, dir, offline);
  else {
    inputs = await checkInputs(record, work, await buildAll(record, work, dir, offline), same);
    if (!inputs) return false;
  }
  console.log('check');
  const checks = [checkPack(dir, record)];
  if (!checks[0].problems.length) checks.push(checkDrives(dir));
  if (!report(id, checks)) {
    console.log(`Nothing was published. The build is in ${dir}`);
    return false;
  }
  if (out) {
    if (!CITY_BY_ID[id]) console.log(describeCity(record, dir));
    console.log(`Trial run only, nothing was published. The build is in ${dir}`);
    return true;
  }
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const kept = publish(dir, packDir(id), path.join(CACHE, 'previous', `${id}-${stamp}`));
  console.log(`Published ${path.relative(ROOT, packDir(id))}${kept ? `, the old files are in ${kept}` : ''}`);
  if (inputs) writeList(listFile(id), inputs);
  buildSkyline();
  execFileSync(
    process.execPath,
    [
      path.join(ROOT, 'tools', 'register_city.js'),
      id,
      ...(manifest === RECORDS ? [] : ['--manifest=' + path.resolve(manifest)]),
    ],
    { stdio: 'inherit' },
  );
  const result = spawnSync(
    process.execPath,
    [
      path.join(ROOT, 'tools', 'city_result.js'),
      id,
      ...(manifest === RECORDS ? [] : ['--manifest=' + path.resolve(manifest)]),
    ],
    { stdio: 'inherit' },
  );
  console.log(`Now look at the city: npm run city:pictures -- ${id}`);
  return result.status === 0;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      manifest: { type: 'string' },
      out: { type: 'string' },
      offline: { type: 'boolean' },
      fresh: { type: 'boolean' },
      graph: { type: 'boolean' },
      same: { type: 'boolean' },
    },
  });
  if (positionals.length !== 1)
    throw new Error(
      'Usage: npm run city:add -- <id> [--offline] [--fresh] [--graph] [--same] [--manifest=file.json] [--out=folder]',
    );
  if (!(await addCity(positionals[0], values))) process.exitCode = 1;
}
