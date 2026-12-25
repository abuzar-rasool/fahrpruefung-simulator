import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { CITY_BY_ID } from '../js/data/cities.js';
import { writeFits } from './build_city_fits.js';
import { writeBays } from './city_bays.js';
import { assemble, packSteps, rawOf, runSteps } from './city_steps.js';
import { buildSkyline } from './build_skyline.js';
import { buildFacts } from './build_street_facts.js';
import { checkDrives, checkPack, report } from './city_check.js';
import { CACHE, RECORDS, ROOT, cityRecord, fallbacks, packDir, TILE, isPackFile } from './city_sources.js';
import { buildGraph } from './generate_city.js';
import { addressesOf, changedInputs, listFile, listInputs, readList, sumOf, writeList } from './raw_inputs.js';
import { describeCity } from './register_city.js';

function checkInputs(record, work, raw, same) {
  const list = { addresses: addressesOf(record), files: listInputs(raw) };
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

export function readOnline(from) {
  const wrong = fs
    .readFileSync(path.join(from, 'checksums.txt'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('  '))
    .filter(([sha256, name]) => sumOf(path.join(from, 'city', name)) !== sha256)
    .map(([, name]) => name);
  if (wrong.length) throw new Error(`The download is not complete: ${wrong.slice(0, 5).join(', ')}`);
  const { problems } = readList(path.join(from, 'check.json'));
  if (problems.length) throw new Error(`The city is not ready: ${problems.join('; ')}`);
  return { dir: path.join(from, 'city'), inputs: readList(path.join(from, 'inputs.json')) };
}

function publishCity(record, dir, inputs, manifest) {
  const { id } = record;
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const kept = publish(dir, packDir(id), path.join(CACHE, 'previous', `${id}-${stamp}`));
  console.log(`Published ${path.relative(ROOT, packDir(id))}${kept ? `, the old files are in ${kept}` : ''}`);
  if (inputs) writeList(listFile(id), inputs);
  buildSkyline();
  const other = manifest === RECORDS ? [] : ['--manifest=' + path.resolve(manifest)];
  const tool = (name) => [path.join(ROOT, 'tools', name), id, ...other];
  execFileSync(process.execPath, tool('register_city.js'), { stdio: 'inherit' });
  const result = spawnSync(process.execPath, tool('city_result.js'), { stdio: 'inherit' });
  console.log(`Now look at the city: npm run city:pictures -- ${id}`);
  return result.status === 0;
}

export async function addCity(
  id,
  { manifest = RECORDS, out, offline = false, fresh = false, graph = false, same = false, from } = {},
) {
  const record = cityRecord(id, manifest);
  if (record.cities && !out)
    throw new Error(`${id} joins several cities, and the game cannot load it yet. Build it with --out=folder`);
  if (from) {
    const online = readOnline(path.resolve(from));
    return publishCity(record, online.dir, online.inputs, manifest);
  }
  for (const text of fallbacks(record)) console.log(`  note     ${text}`);
  const work = out ? path.resolve(out) : path.join(CACHE, 'build', id);
  const dir = path.join(work, id);
  const steps = packSteps(record);
  if (path.relative(path.join(ROOT, 'public'), work).split(path.sep)[0] !== '..')
    throw new Error('Choose an output folder outside public/');
  let inputs = null;
  if (graph) await onlyGraph(record, dir, offline);
  else {
    await runSteps(steps, { record, work, offline, fresh });
    assemble(record, work, dir);
    inputs = checkInputs(record, work, rawOf(work, steps), same);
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
  return publishCity(record, dir, inputs, manifest);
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
      from: { type: 'string' },
    },
  });
  if (positionals.length !== 1)
    throw new Error(
      'Usage: npm run city:add -- <id> [--offline] [--fresh] [--graph] [--same] [--manifest=file.json] [--out=folder] [--from=folder]',
    );
  if (!(await addCity(positionals[0], values))) process.exitCode = 1;
}
