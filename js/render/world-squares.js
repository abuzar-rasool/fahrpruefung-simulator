import { gridBox, mapGrids } from '../core/grid.js';
import { namePlate, worldKey } from '../core/world-format.js';
import { roadBuilder } from './road-tiles.js';
import { roadWorks } from './road-works.js';
import { pierFootings } from './bridges.js';
import { RIVER_ORDER } from './river.js';
import { NAME_BACK, backOnly, nameBuilder, plateBuilder } from './sign-tiles.js';
import { placeOf, SQUARE, squareAt } from './squares.js';
import { addAll } from '../core/util.js';

export function signQuad(q) {
  const tx = Math.cos(q.h);
  const tz = Math.sin(q.h);
  const rx = (-tz * q.w) / 2;
  const rz = (tx * q.w) / 2;
  const y = q.height + q.baseY;
  return [q.x - rx, y - q.hh, q.z - rz, q.x + rx, q.z + rz, y + q.hh, tx * 0.03, tz * 0.03];
}

const pad = 96;

export function roadsForSquare(M, key) {
  const [i, j] = placeOf(key);
  const x = i * SQUARE;
  const z = j * SQUARE;
  const boxes = mapGrids(M).boxes;
  const nearby = new Set(
    gridBox(boxes, x - pad, x + SQUARE + pad, z - pad, z + SQUARE + pad).map((k) => boxes.items[k]),
  );
  const edgeList = M.edgeList.filter(
    (e) => nearby.has(e) || e.rail != null || e.na.type === 'portal' || e.nb.type === 'portal',
  );
  const nodeList = M.nodeList.filter(
    (n) => !n.rim && n.x >= x - pad && n.x <= x + SQUARE + pad && n.z >= z - pad && n.z <= z + SQUARE + pad,
  );
  const tram = M.world.trams.lines
    .filter(({ bb }) => bb.x0 < x + SQUARE + pad && bb.x1 > x - pad && bb.z0 < z + SQUARE + pad && bb.z1 > z - pad)
    .map((line) => line.flat);
  const local = { edgeList, nodeList, info: M.info, world: M.world };
  return roadBuilder(roadWorks(local, { painted: M.world.graph.markings, tram }));
}

export function worldSquares(M, { art, plateAt, uv }) {
  const available = new Set(M.world.manifest.keys);
  return {
    has(key) {
      const [i, j] = placeOf(key);
      for (const x of [i * SQUARE - pad, (i + 1) * SQUARE + pad])
        for (const z of [j * SQUARE - pad, (j + 1) * SQUARE + pad]) {
          const cell = worldKey(x, z);
          if (available.has(cell) && !M.world.cells.has(cell)) return false;
        }
      return true;
    },
    *build(key) {
      const [i, j] = placeOf(key);
      const x = i * SQUARE;
      const z = j * SQUARE;
      const world = M.world;
      const roads = roadsForSquare(M, key);
      yield;
      const made = [];
      if (roads.has(key)) addAll(made, yield* roads.build(key));
      const standard = [];
      const names = [];
      for (const q of world.props.signs) {
        if (q.x < x - 3 || q.x > x + SQUARE + 3 || q.z < z - 3 || q.z > z + SQUARE + 3) continue;
        const quad = signQuad(q);
        if (!namePlate(q.type)) standard.push(plateAt(quad, ...uv.get(q.type)));
        else {
          standard.push(backOnly(plateAt(quad, ...uv.get(NAME_BACK))));
          names.push({ type: q.type, quad });
        }
      }
      const signs = plateBuilder(standard);
      if (signs.has(key)) addAll(made, yield* signs.build(key));
      const named = nameBuilder(names, { art, plateAt, width: 128 });
      if (named.has(key)) addAll(made, yield* named.build(key));
      const local = world.cells.get(worldKey(x, z))?.local;
      const boxes = local?.supports?.filter(([x, , z]) => squareAt(x, z) === key);
      if (boxes?.length) made.push({ name: 'bridgeSupports', boxes });
      const below = pierFootings(boxes || []);
      if (below.length) made.push({ name: 'bridgeSupports', boxes: below, order: RIVER_ORDER.bed });
      const poles = local?.poles.map(([, p]) => p).filter((p) => p.lamp == null && squareAt(p.x, p.z) === key);
      if (poles?.length) made.push({ name: 'signPoles', poles });
      return made;
    },
  };
}
