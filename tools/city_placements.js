import { polyLen } from './build_towns.js';

const PLACED = /^(right_of|middle_of|left_of):(\d+)$/;
const LANE_EDGE = { right_of: 0, middle_of: 0.5, left_of: 1 };
const LEAVES_OR_JOINS = /^(slight_right|right|merge_to_left)$/;

const isMotorway = (e) => e.kind === 'motorway' && !!e.ow;
const lanesOfWay = (tags) => parseInt(tags.lanes, 10) || 1;
const lanesOfEdge = (e) => Math.max(1, ...(e.nl || []));

export function lanesLeftOfLine(tags) {
  const lanes = lanesOfWay(tags);
  const [, side, lane] = PLACED.exec(tags.placement || '') || [];
  if (side) return +lane - LANE_EDGE[side];
  const turns = (tags['turn:lanes'] || '').split('|');
  const goOn = turns.length === lanes ? turns.findLastIndex((turn) => !LEAVES_OR_JOINS.test(turn)) + 1 : lanes;
  return (goOn || lanes) / 2;
}

export function placementsOf(ways) {
  const byId = new Map(ways.map((way) => [way.id, way]));
  return (e) => {
    const lanes = lanesOfEdge(e);
    const metres = new Map();
    for (const { tags, nodes } of (e.ways || []).map((id) => byId.get(id))) {
      if (lanesOfWay(tags) !== lanes) continue;
      const left = lanesLeftOfLine(tags);
      metres.set(left, (metres.get(left) || 0) + polyLen(nodes));
    }
    const [longest] = [...metres].sort((a, b) => b[1] - a[1]);
    return longest ? longest[0] : lanes / 2;
  };
}

export function lanePlacements(ways, edges) {
  const leftOf = placementsOf(ways);
  return edges.flatMap((e, i) => (isMotorway(e) && leftOf(e) !== lanesOfEdge(e) / 2 ? [[i, leftOf(e)]] : []));
}
