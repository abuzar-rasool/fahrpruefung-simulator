import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { SHARED, CACHE, ROOT, sourcesOf } from './city_sources.js';

const HOME_CACHE = path.join(os.homedir(), '.cache');
const OWN_WORK = ['build', 'previous', 'new-city'].map((name) => path.join(CACHE, name) + path.sep);
const LISTS = path.join(ROOT, 'tools', 'inputs');
export const listFile = (id) => path.join(LISTS, id + '.json');

const plain = (file) => file.replace(/\.gz$/, '');
export function inputName(file, { cache = CACHE, home = HOME_CACHE } = {}) {
  const inside = (folder) =>
    file.startsWith(folder + path.sep) && path.relative(folder, file).split(path.sep).join('/');
  const own = inside(cache);
  if (own) return own;
  const shared = inside(home);
  return shared || null;
}

const groupOf = (name) => (name.includes('/') ? path.posix.dirname(name) : name);
const isRaw = (file) =>
  !OWN_WORK.some((folder) => file.startsWith(folder)) && !file.endsWith('.part') && inputName(file) !== null;

export function watchReads() {
  let seen = new Set();
  const real = {};
  for (const name of ['readFileSync', 'openSync', 'createReadStream']) {
    real[name] = fs[name];
    fs[name] = (target, ...rest) => {
      if (typeof target === 'string' && !/[wa+]/.test(String((name === 'openSync' && rest[0]) || 'r'))) {
        const file = path.resolve(target);
        if (isRaw(file)) seen.add(file);
      }
      return real[name].call(fs, target, ...rest);
    };
  }
  return {
    take() {
      const files = [...seen].filter((file) => fs.existsSync(file)).sort();
      seen = new Set();
      return files.map((file) => stampOf(file));
    },
    stop: () => Object.assign(fs, real),
  };
}

function stampOf(file) {
  const { size, mtimeMs } = fs.statSync(file);
  return [file, size, Math.round(mtimeMs)];
}
export const isSame = ([file, ...stamp]) => fs.existsSync(file) && stampOf(file).slice(1).join() === stamp.join();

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

export async function listInputs(stamps, folders) {
  const groups = new Map();
  const files = new Map(stamps.map(([file, , time]) => [plain(inputName(file, folders)), { file, time }]));
  for (const [name, { file, time }] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const group = groups.get(groupOf(name)) || { files: 0, bytes: 0, from: Infinity, to: 0, sum: createHash('sha256') };
    const { bytes, sha256 } = await contentOf(file);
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
