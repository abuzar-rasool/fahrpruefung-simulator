import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describeResult } from './city_result.js';
import { CACHE, SHARED, cityRecord, cityRecords, isPackFile, sourcesOf } from './city_sources.js';
import { assemble, doneIn, packSteps, rawOf, rawPaths, runSteps, stepsNamed, whyAgain } from './city_steps.js';
import {
  addressesOf,
  allRawFiles,
  changedFiles,
  changedInputs,
  inputName,
  listFile,
  listInputs,
  rawFile,
  readList,
  writeList,
} from './raw_inputs.js';

const USAGE = `node tools/city_builds.js list                      reads the cities in BUILD for the machines of GitHub
node tools/city_builds.js sources                   shows which servers of the raw data answer this machine
node tools/city_builds.js due <city> <steps>        says if one of these steps must run again
node tools/city_builds.js run <city> <steps>        runs the steps that are not done yet
node tools/city_builds.js give <city> <steps> <to>  copies the finished steps for another machine
node tools/city_builds.js take <city> <from>        puts such steps into the build
node tools/city_builds.js keep <city> <steps> <to>  collects the raw data that the steps have read
node tools/city_builds.js bring <from>              puts such raw data where the build looks for it
node tools/city_builds.js result <city> <to>        writes the finished city, its checksums and the short result
node tools/city_builds.js compare <folder>          compares all builds of the same city in a folder
Give several steps with commas, for example map,facts.`;

const LANES = 4;
const MOST_CITY_BYTES = 5e9;
const CITY_CACHE = 'city-';
export const workOf = (id) => path.join(CACHE, 'build', id);

export function findCity(word, known) {
  const same = (text) => text?.toLowerCase() === word.toLowerCase();
  return known.find(({ id, name, nameEn }) => [id, name, nameEn].some(same))?.id;
}

export function buildList(text, known) {
  const words = text.split(/[\s,]+/).filter(Boolean);
  const wrong = words.filter((word) => !findCity(word, known));
  if (!words.length || wrong.length)
    throw new Error(`No record in tools/cities.json for: ${wrong.join(', ') || 'an empty list'}`);
  const ids = words.map((word) => findCity(word, known));
  const isJoined = (city) => !!known.find(({ id }) => id === city).cities;
  const long = Math.min(LANES - 1, ids.filter(isJoined).length);
  const lanesFor = (city, i) => {
    const before = ids.slice(0, i).filter((id) => isJoined(id) === isJoined(city)).length;
    const [first, count] = isJoined(city) ? [0, LANES] : [long, LANES - long];
    return Array.from({ length: LANES }, (_, k) => `city-build-${first + ((before + k) % count)}`);
  };
  return ids.map((city, i) => ({
    city,
    copy: ids.slice(0, i + 1).filter((id) => id === city).length,
    joined: isJoined(city),
    lanes: JSON.stringify(lanesFor(city, i)),
  }));
}

export function collect(from, to) {
  const dir = path.join(to, 'city');
  fs.mkdirSync(dir, { recursive: true });
  const names = fs.existsSync(from) ? fs.readdirSync(from).filter(isPackFile).sort() : [];
  const sums = names.map((name) => {
    const body = fs.readFileSync(path.join(from, name));
    fs.writeFileSync(path.join(dir, name), body);
    return `${createHash('sha256').update(body).digest('hex')}  ${name}`;
  });
  fs.writeFileSync(path.join(to, 'checksums.txt'), sums.map((line) => line + '\n').join(''));
  return names.length;
}

export function serversOf(records) {
  const addresses = records.flatMap((record) => [
    ...Object.values(addressesOf(record)),
    sourcesOf(record).buildings?.index,
    sourcesOf(record).buildings?.tile?.('0_0'),
  ]);
  return [
    ...new Set([...addresses, ...Object.values(SHARED)].filter(Boolean).map((url) => new URL(url).origin)),
  ].sort();
}

async function showServers(records) {
  const answers = await Promise.all(
    serversOf(records).map(async (origin) => {
      const options = { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(30000) };
      const status = await fetch(origin, options).then(
        (response) => `answers (${response.status})`,
        (error) => `no answer (${error.cause?.code || error.name})`,
      );
      return `${origin}: ${status}`;
    }),
  );
  console.log(answers.join('\n'));
}

const readSums = (dir) =>
  new Map(
    fs
      .readFileSync(path.join(dir, 'checksums.txt'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('  ').reverse()),
  );

export function differences(one, two) {
  const [a, b] = [one, two].map(readSums);
  const files = [...new Set([...a.keys(), ...b.keys()])].filter((name) => a.get(name) !== b.get(name)).sort();
  const [before, after] = [one, two].map((dir) => readList(path.join(dir, 'inputs.json'))?.files || {});
  return { all: b.size, files, inputs: changedInputs(before, after) };
}

export function compare(folder) {
  const cities = Map.groupBy(fs.readdirSync(folder).sort(), (name) => name.replace(/-\d+$/, ''));
  let equal = true;
  for (const [city, [first, ...others]] of cities)
    for (const other of others) {
      const { all, files, inputs } = differences(path.join(folder, first), path.join(folder, other));
      if (inputs.length) console.log(`${city}: the raw data differ: ${inputs.join(', ')}`);
      const same = all > 0 && !files.length;
      equal &&= same;
      console.log(same ? `${city}: all ${all} files are the same` : `${city}: ${files.length} of ${all} files differ`);
      if (files.length) console.log('  ' + files.slice(0, 40).join(' '));
    }
  return equal;
}

const output = (name, value) => {
  console.log(`${name}: ${value}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
};

function link(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.rmSync(to, { force: true });
  try {
    fs.linkSync(from, to);
  } catch {
    const { atime, mtime } = fs.statSync(from);
    fs.copyFileSync(from, to);
    fs.utimesSync(to, atime, mtime);
  }
}

export function keepRaw(files, to) {
  let bytes = 0;
  for (const file of files) {
    link(file, path.join(to, inputName(file)));
    bytes += fs.statSync(file).size;
  }
  return bytes;
}

export function bringRaw(from, folders) {
  const names = fs
    .readdirSync(from, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(from, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
  for (const name of names)
    if (!fs.existsSync(rawFile(name, folders))) link(path.join(from, name), rawFile(name, folders));
  return names.length;
}

export const fitsBeside = (bytes, caches) =>
  bytes + caches.filter(({ key }) => key.startsWith(CITY_CACHE)).reduce((sum, { size_in_bytes: n }) => sum + n, 0) <=
  MOST_CITY_BYTES;

const cachesNow = () =>
  JSON.parse(
    execFileSync(
      'gh',
      ['api', `repos/${process.env.GITHUB_REPOSITORY}/actions/caches?per_page=100&key=${CITY_CACHE}`],
      { encoding: 'utf8' },
    ),
  ).actions_caches;

const list = (names) => names.join(', ') || 'nothing';

export function resultText(found, reports, loaded, changed) {
  const again = reports.filter(({ why }) => why);
  const said = (found.looks || []).map(({ what, todo }) => `${what}. ${todo}`);
  return [
    ...describeResult({ ...found, published: true }),
    ...found.notes.filter((text) => !said.includes(text)).map((text) => `  note     ${text}`),
    `Made now: ${list(again.map(({ name, why, seconds }) => `${name} (${why}, ${seconds} s)`))}`,
    `Not changed: ${list(reports.filter(({ why }) => !why).map(({ name }) => name))}`,
    `Raw data loaded: ${list(loaded)}`,
    changed.length ? `Raw data that changed: ${changed.join(', ')}` : 'No raw data changed since the build before.',
  ];
}

const span = (days) => [...new Set([days[0], days.at(-1)])].join(' to ');

function writeResult(record, to) {
  const work = workOf(record.id);
  const steps = packSteps(record);
  const stopped = stoppedResult(record, work, [...steps, ...stepsNamed(['check'], record)]);
  if (stopped) {
    const text = describeResult(stopped);
    fs.mkdirSync(to, { recursive: true });
    writeList(path.join(to, 'check.json'), stopped);
    fs.writeFileSync(path.join(to, 'result.txt'), text.join('\n') + '\n');
    console.log(text.join('\n'));
    return;
  }
  const dir = path.join(work, record.id);
  assemble(record, work, dir);
  const files = collect(dir, to);
  const raw = rawOf(work, steps);
  const inputs = { addresses: addressesOf(record), files: listInputs(raw) };
  writeList(path.join(to, 'inputs.json'), inputs);
  writeList(path.join(to, 'raw-files.json'), [
    ...new Map(raw.map(({ name, bytes, sha256 }) => [name, { name, bytes, sha256 }])).values(),
  ]);
  const found = readList(path.join(work, 'steps', 'check', 'files', 'check.json'));
  for (const fault of stoppedFaults(work, ['cells'])) {
    found.ready = false;
    found.faults.push(fault);
    found.problems.push(fault.what);
  }
  writeList(path.join(to, 'check.json'), found);
  const reports = [...steps.map(({ name }) => name), 'check'].map((name) => ({
    name,
    why: null,
    ...readList(reportOf(work, name)),
  }));
  const published = readList(listFile(record.id));
  const changed = [
    ...reports.flatMap((report) => report.changed || []),
    ...(published
      ? changedInputs(published.files, inputs.files).map((name) => `${name} (since the published city)`)
      : []),
  ];
  const days = Object.values(inputs.files)
    .flatMap(({ loaded }) => loaded)
    .sort();
  const text = resultText(found, reports, [span(days)], changed);
  fs.writeFileSync(path.join(to, 'result.txt'), text.join('\n') + '\n');
  console.log(text.join('\n'));
  console.log(`${files} files`);
}

const reportOf = (work, name) => path.join(work, 'reports', `${name}.json`);

export async function runNamed(steps, ctx) {
  const { work } = ctx;
  const report = (ran) => {
    for (const { name, why, seconds, known } of ran) {
      const changed = changedFiles(known, doneIn(work, name).raw).map((file) => file.name);
      for (const file of changed) console.log(`  note     the source of ${file} changed`);
      writeList(reportOf(work, name), { why, seconds, changed });
    }
  };
  try {
    report(await runSteps(steps, ctx));
  } catch (error) {
    report(error.ran || []);
    if (error.step) writeList(reportOf(work, error.step), { stopped: error.message });
    throw error;
  }
}

const stepFault = (what) => ({
  what,
  todo: 'Read the log of this step, repair the cause and start the build again',
  places: [],
});

const stoppedFaults = (work, names) =>
  names.flatMap((name) => {
    const { stopped } = readList(reportOf(work, name)) || {};
    return stopped ? [stepFault(`The step ${name} stopped: ${stopped.split('\n')[0]}`)] : [];
  });

export function stoppedResult(record, work, steps) {
  const names = steps.map(({ name }) => name);
  const lost = names.filter((name) => !doneIn(work, name));
  if (!lost.length) return null;
  const known = stoppedFaults(work, names);
  const faults = known.length ? known : [stepFault(`These steps gave no files: ${list(lost)}`)];
  return {
    id: record.id,
    ready: false,
    faults,
    problems: faults.map(({ what }) => what),
    has: {},
    notes: [],
    build: 'stopped, there are no files of the city',
  };
}

async function main([mode, ...args]) {
  if (mode === 'list') {
    const builds = buildList(process.env.BUILD || '', cityRecords());
    output('builds', JSON.stringify(builds));
    output(
      'twice',
      builds.some(({ copy }) => copy > 1),
    );
    return;
  }
  if (mode === 'sources') return showServers(cityRecords());
  if (mode === 'compare' && args.length === 1) {
    if (!compare(args[0])) process.exitCode = 1;
    return;
  }
  if (mode === 'bring' && args.length === 1) return console.log(`${bringRaw(args[0])} raw files`);
  if (!['due', 'run', 'give', 'take', 'keep', 'result'].includes(mode) || args.length < 2) throw new Error(USAGE);
  const record = cityRecord(args[0]);
  const work = workOf(record.id);
  if (mode === 'result') return writeResult(record, args[1]);
  if (mode === 'take') {
    for (const folder of ['steps', 'reports'])
      if (fs.existsSync(path.join(args[1], folder)))
        fs.cpSync(path.join(args[1], folder), path.join(work, folder), { recursive: true });
    return;
  }
  const steps = stepsNamed(args[1].split(','), record);
  const fresh = process.env.FRESH === 'true';
  if (mode === 'run') return runNamed(steps, { record, work, fresh });
  if (mode === 'due') {
    if (steps.some(({ name }) => name === 'check') && stoppedResult(record, work, packSteps(record)))
      return output('due', false);
    const reasons = [];
    for (const step of steps) reasons.push([step.name, await whyAgain(step, { record, work, fresh })]);
    for (const [name, why] of reasons) console.log(`${name}: ${why || 'already done'}`);
    return output(
      'due',
      reasons.some(([, why]) => why),
    );
  }
  if (mode === 'give') {
    const done = steps.filter(({ name }) => doneIn(work, name));
    for (const { name } of done)
      fs.cpSync(path.join(work, 'steps', name), path.join(args[2], 'steps', name), { recursive: true });
    for (const { name } of steps)
      if (fs.existsSync(reportOf(work, name)))
        fs.cpSync(reportOf(work, name), path.join(args[2], 'reports', `${name}.json`));
    return output('given', done.length > 0);
  }
  const finished = steps.every(({ name }) => doneIn(work, name));
  const files = finished ? rawPaths(work, steps).filter((file) => fs.existsSync(file)) : allRawFiles();
  const bytes = keepRaw(files, args[2]);
  const room = files.length > 0 && fitsBeside(bytes, cachesNow());
  console.log(`${files.length} raw files, ${Math.round(bytes / 1e6)} MB${files.length && !room ? ', no room' : ''}`);
  output('keep', room);
}

if (import.meta.url === 'file://' + process.argv[1]) await main(process.argv.slice(2));
