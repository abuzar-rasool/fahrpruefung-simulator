import fs from 'node:fs';
import path from 'node:path';
import { pointAt } from '../js/core/geo.js';
import { decodeBuildingTile } from '../js/core/tiles.js';
import { hyp } from '../js/core/util.js';
import { JUNCTIONS } from '../js/data/hotspots.js';
import { PLACES } from '../js/data/places.js';
import { riverPieces } from '../js/render/river.js';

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

function bridgePoints(M) {
  return M.edgeList.flatMap((e) =>
    (e.levels || []).filter(([, , level]) => level > 0).map(([a, b]) => ({ e, s: (a + b) / 2, size: b - a })),
  );
}

function streetNear(M, { x, z }) {
  let best = null;
  for (const e of M.edgeList) {
    if (e.private || e.len < BEFORE) continue;
    const { s, d } = e.poly.project(x, z);
    if (!best || Math.abs(d) < Math.abs(best.d)) best = { e, s, d };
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
  const streets = M.edgeList.filter((e) => e.len > 2 * BEFORE && !e.private && !e.dead);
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
  const bridges = biggest(bridgePoints(M));
  const overWater = bridgePoints(M).filter(({ e, s }) => {
    const { x, z } = e.poly.at(s);
    return wet(x, z);
  });
  const junctions = (test, size) =>
    biggest(M.nodeList.filter(test).map((n) => ({ x: n.x, z: n.z, size: size(n) }))).map((at) => streetNear(M, at));
  const centres = PLACES.filter((place) => place.testCentre && place.pack === graph.id).slice(0, CENTRES);
  const practice = JUNCTIONS[graph.id]?.[0];
  const trams = biggest((graph.tram || []).map((line) => ({ line, size: line.length })))
    .map(({ line }) => {
      const k = 2 * Math.floor(line.length / 4);
      return streetNear(M, { x: line[k], z: line[k + 1] });
    })
    .filter((at) => Math.abs(at.d) < ON_STREET);
  const wishes = [
    ...centres.map(({ en, at }) => [en, [streetNear(M, pointAt(graph.geo, at))]]),
    ...(centres.length ? [] : [['start', [streetNear(M, { x: graph.start[0], z: graph.start[1] })]]]),
    ['bridge over water', biggest(overWater)],
    ['bridge', bridges],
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
    ['tram', trams],
    ['shops', most('shops')],
    ['many houses', most('houses')],
    ['many trees', most('trees')],
    ['fast road', biggest(streets.filter((e) => e.limit >= FAST).map((e) => ({ e, s: e.len / 2, size: e.len })))],
    ...(practice ? [['practice junction', [streetNear(M, { x: practice.at[0], z: practice.at[1] })]]] : []),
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
