import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { SHARED, cityRecords, isPackFile, sourcesOf } from './city_sources.js';
import { addressesOf, changedInputs, readList } from './raw_inputs.js';

const USAGE = `node tools/city_builds.js list                    reads the ids in BUILD for the machines of GitHub
node tools/city_builds.js sources                 shows which servers of the raw data answer this machine
node tools/city_builds.js collect <build> <result>  copies the finished city and writes the checksum of each file
node tools/city_builds.js compare <folder>          compares all builds of the same city in a folder`;

export function buildList(text, known) {
  const ids = text.split(/[\s,]+/).filter(Boolean);
  const wrong = ids.filter((id) => !known.some((record) => record.id === id));
  if (!ids.length || wrong.length)
    throw new Error(`No record in tools/cities.json for: ${wrong.join(', ') || 'an empty list'}`);
  return ids.map((city, i) => ({
    city,
    copy: ids.slice(0, i + 1).filter((id) => id === city).length,
    cells: !!known.find(({ id }) => id === city).cities,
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
  return { all: a.size, files, inputs: changedInputs(before, after) };
}

function compare(folder) {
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

if (import.meta.url === 'file://' + process.argv[1]) {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === 'list') {
    const builds = buildList(process.env.BUILD || '', cityRecords());
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `builds=${JSON.stringify(builds)}\n`);
  } else if (mode === 'sources') await showServers(cityRecords());
  else if (mode === 'collect' && args.length === 2) console.log(`${collect(...args)} files`);
  else if (mode === 'compare' && args.length === 1) process.exitCode = compare(...args) ? 0 : 1;
  else throw new Error(USAGE);
}
