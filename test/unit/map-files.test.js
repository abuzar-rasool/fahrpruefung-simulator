import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mapBytes, mapText } from '../../js/core/map-file.js';
import { decodeBuildingTile } from '../../js/core/tiles.js';
import { decodeCover } from '../../js/core/cover.js';
import { addressOf, checkMaps, contentOf, fetchMaps, packMap, readList } from '../../tools/maps.js';
import { packMaps } from '../../tools/pack_maps.js';

const TOWN = 'public/towns/frankfurt-rebstock';
const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'map-files-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const put = (root, file, text) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};
const list = (root, maps) => put(root, 'maps.json', JSON.stringify({ maps }));

function published(t) {
  const maker = folder(t);
  put(maker, 'public/towns/big/v1/t_0_0.bin', 'houses');
  put(maker, 'public/worlds/big/cell_0_0.txt', 'streets');
  const { map, file } = packMap(maker, 'big', path.join(maker, 'out'));
  const player = folder(t);
  list(player, [map]);
  return { map, player, archive: fs.readFileSync(file) };
}

test('the packed website gives the game the same houses, green and cells as the map files', async (t) => {
  const dist = folder(t);
  const town = path.join(dist, 'towns/rebstock');
  fs.cpSync(TOWN, town, { recursive: true });
  put(dist, 'worlds/rebstock/cell_0_0.txt', '{"name":"Straße"}\n'.repeat(40));
  const { cities } = packMaps(dist);
  assert.ok(cities[0].after < cities[0].before * 0.7);
  const names = fs.readdirSync(path.join(TOWN, 'v1')).filter((name) => name.endsWith('.bin'));
  for (const name of names) {
    const plain = new Uint8Array(fs.readFileSync(path.join(TOWN, 'v1', name)));
    const small = fs.readFileSync(path.join(town, 'v1', name));
    assert.ok(small.length < plain.length, name);
    const read = name === 'cover.bin' ? decodeCover : decodeBuildingTile;
    assert.deepEqual(read(await mapBytes(new Response(small))), read(plain), name);
    assert.deepEqual(await mapBytes(new Response(plain)), plain, 'a plain file stays as it is');
  }
  const cell = fs.readFileSync(path.join(dist, 'worlds/rebstock/cell_0_0.txt'));
  assert.equal(await mapText(new Response(cell)), '{"name":"Straße"}\n'.repeat(40));
});

test('a website that is too big stops the build and names the largest map', (t) => {
  const dist = folder(t);
  put(dist, 'towns/berlin/v1/t_0_0.bin', Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * i * 31) % 251)));
  put(dist, 'towns/bamberg/v1/t_0_0.bin', 'small');
  assert.throws(() => packMaps(dist, 100), /limit.*berlin/s);
});

test('a map comes complete from its release and is not fetched twice', async (t) => {
  const { map, player, archive } = published(t);
  assert.throws(() => checkMaps(player), /big is missing[\s\S]*npm run maps/);
  const asked = [];
  const read = async (address) => (asked.push(address), archive);
  await fetchMaps(player, read);
  await fetchMaps(player, read);
  assert.deepEqual(asked, [addressOf(map)]);
  assert.equal(fs.readFileSync(path.join(player, 'public/worlds/big/cell_0_0.txt'), 'utf8'), 'streets');
  checkMaps(player);
});

test('a half or changed map stops the build', async (t) => {
  const { player, archive } = published(t);
  await fetchMaps(player, async () => archive);
  put(player, 'public/worlds/big/cell_0_0.txt', 'strects');
  assert.throws(() => checkMaps(player), /other content/);
  fs.rmSync(path.join(player, 'public/worlds/big/cell_0_0.txt'));
  assert.throws(() => checkMaps(player), /not complete: 1 of 2 files/);
});

test('a download with a wrong checksum leaves the old map in place', async (t) => {
  const { player } = published(t);
  put(player, 'public/towns/big/v1/t_0_0.bin', 'old houses');
  await assert.rejects(
    fetchMaps(player, async () => Buffer.from('broken')),
    /checksum of the map big is wrong/,
  );
  assert.equal(contentOf(player, 'big').files, 1);
  assert.deepEqual(
    fs.readdirSync(player).filter((name) => name.startsWith('.maps-')),
    [],
  );
});

test('the maps that belong to this version are here, and git does not store them', () => {
  checkMaps('.');
  for (const { id } of readList('.'))
    for (const file of [`public/towns/${id}/v1/index.json`, `public/worlds/${id}/world.json`])
      execFileSync('git', ['check-ignore', '-q', file]);
});
