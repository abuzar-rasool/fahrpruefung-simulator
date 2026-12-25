import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.join(import.meta.dirname, '..');
const CACHE = path.join(ROOT, '.district-cache');
const ONLINE = path.join(CACHE, 'online');
const COPY = path.join(os.homedir(), 'glowlane-map-data');
const FREE_BYTES = 50e9;
const DOWNLOAD_TRIES = 3;
const OWN_CACHE = /^(city-(?:step|data)-.+?)-\d+-\d+$/;

const USAGE = `npm run city:bring -- <run>
  Downloads the cities of a finished run of "npm run city:online" again.

npm run city:keep -- <city> [folder]
  Keeps a dated copy of the raw data of the last build that "npm run city:online" brought back. The files come from this
  computer, also from the other worktrees, and a missing map or accident file from its server. Each one must have the checksum that GitHub noted. The folder is ${COPY}, outside the repository.`;

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

export function newFiles(before, now) {
  const sums = (dir) => {
    const file = path.join(dir, 'checksums.txt');
    return new Set(fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);
  };
  const [old, fresh] = [sums(before), sums(now)];
  return old.size ? { all: fresh.size, other: [...fresh].filter((line) => !old.has(line)).length } : null;
}

function downloadResult(gh, target, run, stage) {
  for (let left = DOWNLOAD_TRIES; ; left--)
    try {
      const { artifacts } = JSON.parse(gh(['api', `repos/${target}/actions/runs/${run}/artifacts?per_page=100`]));
      if (!artifacts.some(({ name }) => /^(city|cells)-/.test(name))) return false;
      gh(['run', 'download', String(run), '-R', target, '-D', stage, '-p', 'city-*', '-p', 'cells-*']);
      return true;
    } catch (error) {
      fs.rmSync(stage, { recursive: true, force: true });
      if (left <= 1)
        throw new Error(`The download failed, but the build is on GitHub. Get it with: npm run city:bring -- ${run}`, {
          cause: error,
        });
    }
}

export function bringBack(gh, target, run) {
  const stage = path.join(ONLINE, `run-${run}`);
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  if (!downloadResult(gh, target, run, stage)) {
    console.log('No city was finished, so there is nothing to bring back.');
    fs.rmSync(stage, { recursive: true, force: true });
    return;
  }
  for (const name of fs.readdirSync(stage).sort()) {
    if (name.startsWith('city-') && !fs.existsSync(path.join(stage, name, 'checksums.txt'))) {
      console.log(`\n${fs.readFileSync(path.join(stage, name, 'result.txt'), 'utf8').trim()}`);
      continue;
    }
    const [, kind, id, copy = '1'] = name.match(/^(city|cells)-(.+?)(?:-(\d+))?$/);
    const to = path.join(ONLINE, kind === 'cells' ? `${id}-cells` : copy === '1' ? id : `${id}-${copy}`);
    const change = kind === 'city' && copy === '1' ? newFiles(to, path.join(stage, name)) : null;
    fs.rmSync(to, { recursive: true, force: true });
    fs.renameSync(path.join(stage, name), to);
    if (kind === 'city' && copy === '1')
      console.log('\n' + fs.readFileSync(path.join(to, 'result.txt'), 'utf8').trim());
    if (change) console.log(`${change.other} of ${change.all} files are different from the last download.`);
    console.log(`Files: ${path.relative(ROOT, to)}`);
  }
  fs.rmSync(stage, { recursive: true, force: true });
}

export function oldCaches(caches, ref) {
  const newest = new Map();
  const own = caches
    .filter(({ key, ref: of }) => of === ref && OWN_CACHE.test(key))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return own.filter(({ key }) => {
    const [, part] = key.match(OWN_CACHE);
    if (newest.has(part)) return true;
    newest.set(part, key);
    return false;
  });
}

export function tidyCaches(gh, target, ref) {
  const { actions_caches: caches } = JSON.parse(gh(['api', `repos/${target}/actions/caches?per_page=100&key=city-`]));
  for (const { id } of oldCaches(caches, ref)) gh(['api', '-X', 'DELETE', `repos/${target}/actions/caches/${id}`]);
}

const cachesOfAllWorktrees = () =>
  execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => path.join(line.slice('worktree '.length), '.district-cache'))
    .sort((a, b) => (b === CACHE) - (a === CACHE));

export async function copyRaw(files, to, caches, home) {
  const { inputName, isSame, rawFile } = await import('./raw_inputs.js');
  const { withoutTime } = await import('./build_street_facts.js');
  const found = { kept: 0, missing: [], other: [] };
  for (const { name, sha256 } of files) {
    const plain = name.replace(/\.gz$/, '');
    let state = 'missing';
    for (const cache of caches) {
      const file = [plain, plain + '.gz'].map((known) => rawFile(known, { cache, home })).find(fs.existsSync);
      if (!file) continue;
      state = 'other';
      const same = await isSame({ name, sha256 }, { cache, home });
      const plainBody = !same && file.endsWith('.json') ? withoutTime(fs.readFileSync(file)) : null;
      if (!same && (!plainBody || createHash('sha256').update(plainBody).digest('hex') !== sha256)) continue;
      const copy = path.join(to, inputName(file, { cache, home }));
      fs.mkdirSync(path.dirname(copy), { recursive: true });
      if (same) fs.copyFileSync(file, copy, fs.constants.COPYFILE_FICLONE);
      else fs.writeFileSync(copy, plainBody);
      state = 'kept';
      break;
    }
    if (state === 'kept') found.kept++;
    else found[state].push(name);
  }
  return found;
}

async function loadAgain(id, names, files, to) {
  const { SHARED, cityRecord, extractFile } = await import('./city_sources.js');
  const { download } = await import('./lod2_bulk.js');
  const { addressesOf, rawEntries } = await import('./raw_inputs.js');
  const record = cityRecord(id);
  const addresses = {
    [path.basename(extractFile(record))]: `${addressesOf(record).streets}-${record.extractDate || 'latest'}.osm.pbf`,
    'all-years.zip': SHARED.accidentsCopy,
  };
  const loaded = [];
  for (const name of names) {
    const address = addresses[path.basename(name)];
    if (!address) continue;
    const file = path.join(to, name);
    await download(address, file);
    const [{ sha256 }] = await rawEntries([file], { cache: to, home: to });
    if (sha256 === files.find((entry) => entry.name === name).sha256) loaded.push(name);
    else fs.rmSync(file);
  }
  return loaded;
}

async function keep(id, folder = COPY) {
  const from = path.join(ONLINE, id);
  if (!fs.existsSync(from)) throw new Error(`No build of ${id} in ${path.relative(ROOT, from)}`);
  const to = path.join(path.resolve(folder), `${id}-${new Date().toISOString().slice(0, 10)}`);
  if (!path.relative(ROOT, to).startsWith('..')) throw new Error('Choose a folder outside the repository');
  const files = read(path.join(from, 'raw-files.json'));
  const need = files.reduce((sum, { bytes }) => sum + bytes, 0);
  fs.mkdirSync(to, { recursive: true });
  const { bavail, bsize } = fs.statfsSync(to);
  if (bavail * bsize - need < FREE_BYTES) throw new Error(`Less than ${FREE_BYTES / 1e9} GB would stay free`);
  const found = await copyRaw(files, to, cachesOfAllWorktrees());
  const loaded = await loadAgain(id, [...found.missing, ...found.other], files, to);
  found.kept += loaded.length;
  for (const state of ['missing', 'other']) found[state] = found[state].filter((name) => !loaded.includes(name));
  for (const name of ['inputs.json', 'raw-files.json']) fs.copyFileSync(path.join(from, name), path.join(to, name));
  console.log(`${found.kept} of ${files.length} raw files are in ${to}`);
  if (found.missing.length) console.log(`Not on this computer: ${found.missing.join(', ')}`);
  if (found.other.length) console.log(`Other content than on GitHub: ${found.other.join(', ')}`);
  return !found.missing.length && !found.other.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, id, folder, ...rest] = process.argv.slice(2);
  if (!['bring', 'keep'].includes(mode) || !id || rest.length || (mode === 'bring' && folder)) throw new Error(USAGE);
  const gh = (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (mode === 'bring')
    bringBack(gh, gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).trim(), id);
  else if (!(await keep(id, folder))) process.exitCode = 1;
}
