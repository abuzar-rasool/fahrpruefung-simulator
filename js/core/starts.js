import { JUNCTIONS } from '../data/hotspots.js';

const LAT = 110540;
const LON = 111320;

export function startFrom(graph, id) {
  const start = graph.starts?.find((s) => s.id === id);
  if (!start) throw new Error(`No start "${id}" in ${graph.id}`);
  const { areas, ...rest } = graph;
  return {
    ...rest,
    from: id,
    start: start.at,
    centre: start.name,
    city: start.city,
    exits: start.exits,
    ...(start.exam ? { areas } : {}),
  };
}

export function carriedOver([x, z], [lat, lon, dx, dz], [toLat, toLon, toX, toZ]) {
  const width = (at) => Math.cos((at * Math.PI) / 180) * LON;
  return [((x - dx) / width(lat) + lon - toLon) * width(toLat) + toX, z - dz + (toLat - lat) * LAT + toZ];
}

export const junctionsOf = ({ id, geo, starts }) =>
  starts
    ? starts.flatMap((start) =>
        (JUNCTIONS[start.pack] || []).map((junction) => ({
          ...junction,
          at: carriedOver(junction.at, start.geo, geo),
        })),
      )
    : JUNCTIONS[id] || [];
