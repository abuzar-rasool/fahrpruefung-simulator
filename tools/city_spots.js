import fs from 'node:fs';
import path from 'node:path';
import { pointAt } from '../js/core/geo.js';
import { decodeBuildingTile } from '../js/core/tiles.js';
import { hyp } from '../js/core/util.js';
import { JUNCTIONS } from '../js/data/hotspots.js';
import { PLACES, PLACE_CITY_BY_ID } from '../js/data/places.js';
import { riverPieces } from '../js/render/river.js';
import { startDirections } from '../js/sim/roam.js';

const SQUARE = 512;
const CELL = 50;
const STEP = 20;
const BEFORE = 40;
const APART = 150;
const CENTRES = 2;
const FAST = 70;
const ON_STREET = 8;

const cellOf = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);

function groundCounts({ dir, index }) {
  const many = { houses: new Map(), trees: new Map(), shops: new Map() };
  const water = new Map();
  const add = (kind, x, z) => many[kind].set(cellOf(x, z), (many[kind].get(cellOf(x, z)) || 0) + 1);
  for (const [i, j] of index.buildings.tiles) {
    const { parts, ground } = decodeBuildingTile(new Uint8Array(fs.readFileSync(path.join(dir, `t_${i}_${j}.bin`))));
    for (const [, [x, z]] of parts) add('houses', x, z);
    if (!ground) continue;
    for (let k = 0; k + 1 < ground.trees.length; k += 2) add('trees', ground.trees[k], ground.trees[k + 1]);
    for (let k = 0; k + 2 < ground.shops.length; k += 3) add('shops', ground.shops[k], ground.shops[k + 1]);
    if (ground.water.length) water.set(i + ',' + j, riverPieces(ground.water));
  }
  const wet = (x, z) => !!water.get(Math.floor(x / SQUARE) + ',' + Math.floor(z / SQUARE))?.inWater(x, z);
  return { many, wet };
}

const bridgePoints = (streets) =>
  streets.flatMap((e) =>
    (e.levels || []).filter(([, , level]) => level > 0).map(([a, b]) => ({ e, s: (a + b) / 2, size: b - a })),
  );

function trackPoints(lines) {
  const cells = new Map();
  for (const line of lines)
    for (let i = 2; i + 1 < line.length; i += 2) {
      const [x0, z0, x1, z1] = line.slice(i - 2, i + 2);
      const parts = Math.ceil(hyp(x1 - x0, z1 - z0) / ON_STREET);
      for (let k = 0; k <= parts; k++) {
        const [x, z] = [x0 + ((x1 - x0) * k) / (parts || 1), z0 + ((z1 - z0) * k) / (parts || 1)];
        const cell = cellOf(x, z);
        (cells.get(cell) || cells.set(cell, []).get(cell)).push([x, z]);
      }
    }
  return cells;
}

function tramStreets(streets, lines) {
  const tracks = trackPoints(lines);
  const onTracks = (x, z) =>
    [-ON_STREET, 0, ON_STREET].some((dx) =>
      [-ON_STREET, 0, ON_STREET].some((dz) =>
        tracks.get(cellOf(x + dx, z + dz))?.some(([tx, tz]) => hyp(tx - x, tz - z) < ON_STREET),
      ),
    );
  return streets.flatMap((e) => {
    const found = [];
    for (let s = STEP; s < e.len; s += STEP) {
      const { x, z } = e.poly.at(s);
      if (onTracks(x, z)) found.push(s);
    }
    return found.length ? [{ e, s: found[found.length >> 1], size: found.length }] : [];
  });
}

function streetNear(streets, { x, z }) {
  let best = null;
  for (const e of streets) {
    const { s, dist } = e.poly.project(x, z);
    if (!best || dist < best.dist) best = { e, s, dist };
  }
  return best;
}

function standBefore({ e, s }) {
  const at = Math.max(Math.min(8, e.len / 2), s - BEFORE);
  const { x, z } = e.poly.at(at);
  const turn = Math.round((e.poly.heading(at) * 180) / Math.PI);
  return { x: Math.round(x), z: Math.round(z), h: turn, street: e.street || '' };
}

export function spotsOf(M, pack) {
  const { graph } = pack;
  const { many, wet } = groundCounts(pack);
  const starts = M.edgeList.filter((e) => e.len >= BEFORE && startDirections(M, e).length);
  const streets = starts.filter((e) => e.len > 2 * BEFORE && !e.dead);
  const most = (kind) => {
    let best = null;
    for (const e of streets)
      for (let s = STEP; s < e.len; s += STEP) {
        const { x, z } = e.poly.at(s);
        const size = many[kind].get(cellOf(x, z)) || 0;
        if (size && (!best || size > best.size)) best = { e, s, size };
      }
    return best ? [best] : [];
  };
  const biggest = (list) => list.toSorted((a, b) => b.size - a.size).slice(0, 12);
  const bridges = bridgePoints(starts);
  const overWater = bridges.filter(({ e, s }) => {
    const { x, z } = e.poly.at(s);
    return wet(x, z);
  });
  const junctions = (test, size) =>
    biggest(M.nodeList.filter(test).map((n) => ({ x: n.x, z: n.z, size: size(n) }))).map((at) =>
      streetNear(starts, at),
    );
  const centres = PLACES.filter(
    (place) => place.testCentre && (place.pack || PLACE_CITY_BY_ID[place.city].area) === graph.id,
  ).slice(0, CENTRES);
  const practice = JUNCTIONS[graph.id]?.[0];
  const wishes = [
    ...centres.map(({ en, at }) => [en, [streetNear(starts, pointAt(graph.geo, at))]]),
    ...(centres.length ? [] : [['start', [streetNear(starts, { x: graph.start[0], z: graph.start[1] })]]]),
    ['bridge over water', biggest(overWater)],
    ['bridge', biggest(bridges)],
    [
      'large junction',
      junctions(
        (n) => n.type === 'light',
        (n) => n.arms.length + n.rad / 10,
      ),
    ],
    [
      'roundabout',
      junctions(
        (n) => !!n.rb,
        (n) => n.rad,
      ),
    ],
    ['tram', biggest(tramStreets(streets, graph.tram || []))],
    ['shops', most('shops')],
    ['many houses', most('houses')],
    ['many trees', most('trees')],
    ['fast road', biggest(streets.filter((e) => e.limit >= FAST).map((e) => ({ e, s: e.len / 2, size: e.len })))],
    ...(practice ? [['practice junction', [streetNear(starts, { x: practice.at[0], z: practice.at[1] })]]] : []),
  ];
  const chosen = [];
  for (const [name, list] of wishes) {
    const free = list.filter(Boolean).find((at) => {
      const { x, z } = at.e.poly.at(at.s);
      return chosen.every((other) => hyp(other.x - x, other.z - z) > APART);
    });
    if (free) chosen.push({ name, ...standBefore(free) });
  }
  return chosen;
}
