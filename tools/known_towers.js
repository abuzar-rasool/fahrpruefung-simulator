import { boxOf } from './build_buildings.js';
import { partRecord } from './build_city_buildings.js';

const SIDES = 20;
const NEAR = 4;

const TOWERS = [
  {
    name: 'Berliner Fernsehturm',
    lat: 52.52082,
    lon: 13.40941,
    above: 100,
    rings: [
      [-0.3, 10],
      [12, 8.2],
      [30, 7.2],
      [100, 6],
      [199, 4.6],
      [201.5, 9.3],
      [206, 13.2],
      [211, 15.5],
      [216, 16],
      [221, 15.5],
      [226, 13.2],
      [230.5, 9.3],
      [233, 4.6],
      [250, 4.2],
      [252, 2.2],
      [300, 1.4],
      [368, 0.4],
    ],
    skyline: [
      { height: 368, half: 1.4, from: 250 },
      { height: 250, half: 4.6 },
      { height: 230, half: 13, from: 202 },
    ],
  },
  {
    name: 'Siegessäule',
    lat: 52.51452,
    lon: 13.35009,
    above: 20,
    rings: [
      [17.5, 3.4],
      [50, 3],
      [51.5, 4.4],
      [54, 4.4],
      [54.5, 2.2],
      [59, 1.8],
      [60, 1],
      [64, 1.6],
      [67, 0.4],
    ],
    skyline: [],
  },
];

const flat = (ring) => ring.flatMap((p) => [p.x, p.y, p.z]);

function shapeOf({ name, lat, lon, rings }, to) {
  const { x, z } = to(lat, lon);
  const circles = rings.map(([y, r]) =>
    Array.from({ length: SIDES }, (_, i) => {
      const angle = (i / SIDES) * Math.PI * 2;
      return { x: x + Math.cos(angle) * r, y, z: z + Math.sin(angle) * r };
    }),
  );
  const walls = circles.slice(1).flatMap((upper, k) =>
    upper.map((_, i) => {
      const next = (i + 1) % SIDES;
      return flat([circles[k][i], upper[i], upper[next], circles[k][next]]);
    }),
  );
  const foot = circles[0].map((p) => ({ x: p.x, z: p.z }));
  const box = boxOf(foot);
  const roofs = [flat(circles.at(-1).toReversed())];
  return { id: name, foot, c: { x, z }, heightSource: 'known', rec: partRecord({ box, use: 's', walls, roofs }) };
}

const topOf = ({ rec }) => Math.max(...rec[2].flatMap((ring) => ring.filter((_, i) => i % 3 === 1))) / 10;

export function withKnownTowers(parts, to, inside) {
  const towers = TOWERS.map((tower) => ({ ...tower, at: to(tower.lat, tower.lon) })).filter(({ at }) =>
    inside(at.x, at.z),
  );
  if (!towers.length) return parts;
  const replaced = (part) =>
    towers.some(({ at, above }) => {
      const [x, z] = part.rec[1];
      return Math.hypot(x - at.x, z - at.z) < NEAR && topOf(part) > above;
    });
  return [...parts.filter((part) => !replaced(part)), ...towers.map((tower) => shapeOf(tower, to))];
}

export const TOWER_SILHOUETTES = TOWERS.flatMap(({ lat, lon, skyline }) =>
  skyline.map((piece) => ({ lat, lon, ...piece })),
);
