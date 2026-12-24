import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LIST = 'maps.json';
const RELEASES = 'https://github.com/abuzar-rasool/fahrpruefung-simulator/releases/download/';
const LICENCE = 'MAP-DATA.txt';
const NOTE = `Map data © OpenStreetMap contributors, https://www.openstreetmap.org/copyright
Licence: Open Database License (ODbL) 1.0, https://opendatacommons.org/licenses/odbl/1-0/
Other sources: https://github.com/abuzar-rasool/fahrpruefung-simulator/blob/main/docs/CREDITS.md
`;
const USAGE = `npm run maps                       fetch the maps of the large cities that are missing or old
node tools/maps.js check           stop when a map is missing or not complete
node tools/maps.js pack CITY DIR   put a finished map into one file for a release and print its line for ${LIST}`;

export const filesIn = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? filesIn(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
const foldersOf = (id) => [path.join('public', 'towns', id), path.join('public', 'worlds', id)];
const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const archiveName = ({ id, sha256 }) => `${id}-${sha256.slice(0, 12)}.tar.gz`;
export const releaseOf = ({ id, sha256 }) => `maps-${id}-${sha256.slice(0, 12)}`;
export const addressOf = (map) => RELEASES + releaseOf(map) + '/' + archiveName(map);
export const readList = (root) => JSON.parse(fs.readFileSync(path.join(root, LIST), 'utf8')).maps;

export function contentOf(root, id) {
  const files = foldersOf(id)
    .filter((folder) => fs.existsSync(path.join(root, folder)))
    .flatMap((folder) => filesIn(path.join(root, folder)))
    .map((file) => [path.relative(root, file).split(path.sep).join('/'), file])
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const all = crypto.createHash('sha256');
  for (const [name, file] of files) all.update(name + '\0' + sha(fs.readFileSync(file)) + '\n');
  return { files: files.length, content: files.length ? all.digest('hex') : '' };
}

export function problemOf(root, map) {
  const { files, content } = contentOf(root, map.id);
  if (!files) return `The map ${map.id} is missing.`;
  if (files !== map.files) return `The map ${map.id} is not complete: ${files} of ${map.files} files.`;
  return content === map.content ? '' : `The map ${map.id} has other content than ${LIST} says.`;
}

export function checkMaps(root) {
  const problems = readList(root)
    .map((map) => problemOf(root, map))
    .filter(Boolean);
  if (problems.length) throw new Error(problems.join('\n') + '\nRun: npm run maps');
}

async function download(address) {
  const response = await fetch(address).catch((error) => {
    throw new Error(`No answer from ${address} (${error.cause?.code || error.message})`);
  });
  if (!response.ok) throw new Error(`Cannot fetch ${address}: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

export async function fetchMap(root, map, read = download) {
  const bytes = await read(addressOf(map));
  if (sha(bytes) !== map.sha256) throw new Error(`The checksum of the map ${map.id} is wrong. Nothing was changed.`);
  const work = fs.mkdtempSync(path.join(root, '.maps-'));
  try {
    fs.writeFileSync(path.join(work, 'map.tar.gz'), bytes);
    execFileSync('tar', ['-xzf', 'map.tar.gz'], { cwd: work });
    const problem = problemOf(work, map);
    if (problem) throw new Error(problem);
    for (const folder of foldersOf(map.id)) {
      fs.rmSync(path.join(root, folder), { recursive: true, force: true });
      if (!fs.existsSync(path.join(work, folder))) continue;
      fs.mkdirSync(path.dirname(path.join(root, folder)), { recursive: true });
      fs.renameSync(path.join(work, folder), path.join(root, folder));
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

export async function fetchMaps(root, read) {
  for (const map of readList(root)) {
    if (!problemOf(root, map)) continue;
    console.log(`Fetching the map ${map.id}, ${Math.round(map.bytes / 1e6)} MB`);
    await fetchMap(root, map, read);
  }
}

export function packMap(root, id, out) {
  const folders = foldersOf(id).filter((folder) => fs.existsSync(path.join(root, folder)));
  if (!folders.length) throw new Error(`No map ${id} in public/towns or public/worlds`);
  fs.mkdirSync(out, { recursive: true });
  const notes = fs.mkdtempSync(path.join(os.tmpdir(), 'maps-'));
  const draft = path.join(out, id + '.tar.gz');
  try {
    fs.writeFileSync(path.join(notes, LICENCE), NOTE);
    execFileSync('tar', ['-czf', path.resolve(draft), '-C', notes, LICENCE, '-C', path.resolve(root), ...folders], {
      env: { ...process.env, COPYFILE_DISABLE: '1' },
    });
  } finally {
    fs.rmSync(notes, { recursive: true, force: true });
  }
  const bytes = fs.readFileSync(draft);
  const map = { id, bytes: bytes.length, sha256: sha(bytes), ...contentOf(root, id) };
  const file = path.join(out, archiveName(map));
  fs.renameSync(draft, file);
  return { map, file };
}

async function main([command = 'fetch', id, out]) {
  const root = path.resolve(import.meta.dirname, '..');
  if (command === 'fetch') await fetchMaps(root);
  else if (command === 'check') checkMaps(root);
  else if (command === 'hint') {
    const missing = readList(root).filter((map) => contentOf(root, map.id).files !== map.files);
    if (missing.length) console.log(`Not here yet: ${missing.map((map) => map.id).join(', ')}. Run: npm run maps`);
  } else if (command === 'pack' && id && out) {
    const { map, file } = packMap(root, id, out);
    console.log(`${file}\nRelease: ${releaseOf(map)}\n${JSON.stringify(map)}\n\nText of the release:\n${NOTE}`);
  } else {
    console.log(USAGE);
    process.exitCode = 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename)
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
