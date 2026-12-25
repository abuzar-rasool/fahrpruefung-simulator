import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { pipeline } from 'node:stream/promises';
import { SHARED, CACHE, ROOT, sourcesOf } from './city_sources.js';

const HOME_CACHE = path.join(os.homedir(), '.cache');
const HOME_FOLDERS = ['glowlane', 'street-facts'];
const OWN_WORK = ['build', 'previous', 'new-city', 'online'].map((name) => path.join(CACHE, name) + path.sep);
const LISTS = path.join(ROOT, 'tools', 'inputs');
export const listFile = (id) => path.join(LISTS, id + '.json');

const plain = (file) => file.replace(/\.gz$/, '');
export function inputName(file, { cache = CACHE, home = HOME_CACHE } = {}) {
  const inside = (folder) =>
    file.startsWith(folder + path.sep) && path.relative(folder, file).split(path.sep).join('/');
  const own = inside(cache);
  if (own) return own;
  const shared = inside(home);
  return shared && HOME_FOLDERS.includes(shared.split('/')[0]) ? shared : null;
}
export const rawFile = (name, { cache = CACHE, home = HOME_CACHE } = {}) =>
  path.join(HOME_FOLDERS.includes(name.split('/')[0]) ? home : cache, name);

const groupOf = (name) => (name.includes('/') ? path.posix.dirname(name) : name);
const isRaw = (file) =>
  !OWN_WORK.some((folder) => file.startsWith(folder)) && !file.endsWith('.part') && inputName(file) !== null;
const isOwn = (file) =>
  file.startsWith(ROOT + path.sep) &&
  !file.startsWith(CACHE + path.sep) &&
  !file.startsWith(path.join(ROOT, 'node_modules') + path.sep);

export function allRawFiles() {
  const walk = (dir) =>
    !fs.existsSync(dir)
      ? []
      : fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
          const file = path.join(dir, entry.name);
          return entry.isDirectory() ? (OWN_WORK.includes(file + path.sep) ? [] : walk(file)) : [file];
        });
  return [CACHE, ...HOME_FOLDERS.map((name) => path.join(HOME_CACHE, name))].flatMap(walk).filter(isRaw);
}

export function watchReads(work = null) {
  let seen = new Set();
  const real = {};
  for (const name of ['readFileSync', 'openSync', 'createReadStream']) {
    real[name] = fs[name];
    fs[name] = (target, ...rest) => {
      if (typeof target === 'string' && !/[wa+]/.test(String((name === 'openSync' && rest[0]) || 'r'))) {
        const file = path.resolve(target);
        if (!work || !file.startsWith(path.resolve(work) + path.sep)) seen.add(file);
      }
      return real[name].call(fs, target, ...rest);
    };
  }
  syncBuiltinESMExports();
  return {
    take() {
      const files = [...seen].filter((file) => fs.existsSync(file) && fs.statSync(file).isFile()).sort();
      seen = new Set();
      const own = files.filter(isOwn).map((file) => [path.relative(ROOT, file).split(path.sep).join('/'), sumOf(file)]);
      return { raw: files.filter(isRaw), own: Object.fromEntries(own) };
    },
    stop() {
      Object.assign(fs, real);
      syncBuiltinESMExports();
    },
  };
}

export function sumOf(file) {
  if (!fs.existsSync(file)) return null;
  const sum = createHash('sha256');
  const piece = Buffer.alloc(1 << 20);
  const open = fs.openSync(file, 'r');
  try {
    for (let n; (n = fs.readSync(open, piece, 0, piece.length, null));) sum.update(piece.subarray(0, n));
  } finally {
    fs.closeSync(open);
  }
  return sum.digest('hex');
}

const stampOf = (file) => {
  const { size, mtimeMs } = fs.statSync(file);
  return { size, time: Math.round(mtimeMs) };
};

export async function isSame({ name, size, time, sha256 }, folders) {
  const file = [plain(name), plain(name) + '.gz'].map((known) => rawFile(known, folders)).find(fs.existsSync);
  if (!file) return true;
  const now = stampOf(file);
  return (now.size === size && now.time === time) || (await contentOf(file)).sha256 === sha256;
}

async function contentOf(file) {
  const sum = createHash('sha256');
  let bytes = 0;
  const unpack = file.endsWith('.gz') ? [zlib.createGunzip()] : [];
  await pipeline(fs.createReadStream(file), ...unpack, async (stream) => {
    for await (const chunk of stream) {
      bytes += chunk.length;
      sum.update(chunk);
    }
  });
  return { bytes, sha256: sum.digest('hex') };
}

export async function rawEntries(files, folders) {
  const entries = [];
  for (const file of files)
    entries.push({ name: inputName(file, folders), ...stampOf(file), ...(await contentOf(file)) });
  return entries;
}

export function listInputs(entries) {
  const groups = new Map();
  const files = new Map(entries.map((entry) => [plain(entry.name), entry]));
  for (const [name, { bytes, sha256, time }] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const group = groups.get(groupOf(name)) || { files: 0, bytes: 0, from: Infinity, to: 0, sum: createHash('sha256') };
    group.sum.update(`${path.posix.basename(name)} ${sha256}\n`);
    groups.set(groupOf(name), {
      ...group,
      files: group.files + 1,
      bytes: group.bytes + bytes,
      from: Math.min(group.from, time),
      to: Math.max(group.to, time),
    });
  }
  const day = (time) => new Date(time).toISOString().slice(0, 10);
  return Object.fromEntries(
    [...groups].map(([name, { files, bytes, from, to, sum }]) => [
      name,
      { loaded: [...new Set([day(from), day(to)])], files, bytes, sha256: sum.digest('hex') },
    ]),
  );
}

export function changedFiles(known, now) {
  const before = new Map(known.map(({ name, sha256 }) => [plain(name), sha256]));
  return now
    .map((entry) => ({ ...entry, name: plain(entry.name) }))
    .filter(({ name, sha256 }) => before.has(name) && before.get(name) !== sha256);
}

export const changedInputs = (known, now) =>
  [...new Set([...Object.keys(known), ...Object.keys(now)])]
    .filter((name) => known[name]?.sha256 !== now[name]?.sha256)
    .sort();

export function addressesOf(record) {
  const { buildings, aerial, trees, counts } = sourcesOf(record);
  return {
    streets: `https://download.geofabrik.de/${record.extract}`,
    ...(buildings ? { buildings: buildings.archive || buildings.tile?.('*') || 'https://gds.hessen.de' } : {}),
    ...(aerial ? { photographs: aerial.wms } : {}),
    ...(trees ? { trees: trees.url } : {}),
    ...(counts ? { traffic: counts.url } : {}),
    ...SHARED,
  };
}

export const readList = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
export function writeList(file, list) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(list, null, 2) + '\n');
}
