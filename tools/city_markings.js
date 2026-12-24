import { gridAddBox, gridAt, makeGrid } from '../js/core/grid.js';
import { Poly } from '../js/core/util.js';

const turns = { through: 'S', straight: 'S', left: 'L', right: 'R', slight_left: 'l', slight_right: 'r' };
function symbols(value) {
  const kinds = new Set(value.split(';').map((v) => turns[v.trim()]));
  return ['L', 'l', 'S', 'r', 'R'].filter((k) => kinds.has(k)).join('') || '-';
}

export function paintLanes(tags, ow, direction, count) {
  if (!count || (ow && direction !== ow)) return '';
  const suffix = direction === 1 ? ':forward' : ':backward';
  const tag = (key) => tags[key + suffix] ?? (ow ? tags[key] : undefined);
  const perLane = tag('turn:lanes');
  if (!perLane) {
    const common = tag('turn');
    return common ? Array(count).fill(symbols(common)).join('|') : '';
  }
  const lanes = perLane.split('|');
  const bus = (tag('bus:lanes') || tag('psv:lanes') || '').split('|');
  const cars = lanes.filter((_, i) => bus.length !== lanes.length || bus[i] !== 'designated');
  return cars.length === count ? cars.map(symbols).join('|') : '';
}

function paintSpec(tags, ow, dir, count) {
  if (!count || (ow && dir !== ow)) return ['', ''];
  const suffix = dir === 1 ? ':forward' : ':backward';
  const tag = (key) => tags[key + suffix] ?? (ow ? tags[key] : undefined);
  const list = (key) =>
    tag(key)
      ?.split('|')
      .map((v) => v.trim());
  const access = list('motorcar:lanes') || list('motor_vehicle:lanes') || list('vehicle:lanes') || list('access:lanes');
  const transit = list('bus:lanes') || list('psv:lanes');
  const change = list('change:lanes');
  const turn = list('turn:lanes');
  const width = Number(tag('lanes')) || count;
  const reserved = transit?.map((t, i) => {
    const cars = access?.length === transit.length && access[i];
    return (t === 'designated' && cars !== 'yes') || (t === 'yes' && cars === 'no');
  });
  const n = reserved?.filter(Boolean).length || 0;
  const bus =
    n > 0 &&
    n < width &&
    transit.length === width &&
    (width === count || (ow && width === count + n && turn?.length === width));
  const size = bus ? width : count;
  const arrows = paintLanes(tags, ow, dir, count);
  const spec = bus
    ? reserved.map((b, i) => (b ? 'B' : turn?.length === size ? symbols(turn[i]) : '-')).join('|')
    : arrows;
  let dividers = '';
  for (let k = 1; k < size; k++) {
    const closed =
      change?.length === size &&
      ['no', 'not_right', 'only_left'].includes(change[k - 1]) &&
      ['no', 'not_left', 'only_right'].includes(change[k]);
    dividers += bus && reserved[k - 1] !== reserved[k] ? 'B' : closed ? '|' : '.';
  }
  return [spec, /[B|]/.test(dividers) ? dividers : ''];
}

function paintSource(ways) {
  const grid = makeGrid(32);
  for (const way of ways) {
    if (['motorway', 'ramp'].includes(way.attr.kind)) continue;
    const line = new Poly(way.nodes);
    const xs = line.p.map((p) => p.x);
    const zs = line.p.map((p) => p.z);
    gridAddBox(grid, { way, line }, Math.min(...xs) - 4, Math.max(...xs) + 4, Math.min(...zs) - 4, Math.max(...zs) + 4);
  }
  return (edge, p) => {
    let best = null;
    let nearest = 4;
    for (const id of gridAt(grid, p.x, p.z)) {
      const { way, line } = grid.items[id];
      if (way.attr.name !== edge.name || way.attr.lv !== edge.lv || !!way.attr.ow !== !!edge.ow) continue;
      const hit = line.project(p.x, p.z);
      if (hit.dist >= nearest) continue;
      const q = line.at(hit.s);
      const dot = q.dx * p.dx + q.dz * p.dz;
      if (Math.abs(dot) < 0.92 || (edge.ow && dot * way.attr.ow < 0)) continue;
      best = { way, dir: Math.sign(dot) };
      nearest = hit.dist;
    }
    return best;
  };
}

export function cityMarkings(ways, edges) {
  const source = paintSource(ways);
  const rows = [];
  edges.forEach((edge, i) => {
    if (edge.pair || edge.lot || ['motorway', 'ramp'].includes(edge.kind)) return;
    const line = new Poly(edge.pts);
    const count = Math.ceil(line.len / 2);
    let last = null;
    for (let k = 0; k < count; k++) {
      const hit = source(edge, line.at((line.len * (k + 0.5)) / count));
      if (!hit) {
        last = null;
        continue;
      }
      const { way, dir } = hit;
      const end = Math.round(((k + 1) * 10000) / count);
      if (last?.way === way && last.dir === dir) {
        if (last.row) last.row[3] = end;
        continue;
      }
      last = { way, dir, row: null };
      const { tags, attr } = way;
      const divider = tags.divider === 'double_solid_line' ? 'double' : tags.lane_markings;
      const lines = ['yes', 'no', 'double'].includes(divider) ? divider : '';
      const [forward, fd] = paintSpec(tags, attr.ow, dir, edge.nl?.[0] ?? 1);
      const [backward, bd] = edge.ow ? ['', ''] : paintSpec(tags, attr.ow, -dir, edge.nl?.[1] ?? 1);
      if (!lines && !forward && !backward && !fd && !bd) continue;
      last.row = [i, way.id, Math.round((k * 10000) / count), end, lines, forward, backward];
      if (fd || bd) last.row.push(fd, bd);
      rows.push(last.row);
    }
  });
  return rows;
}

const SOFT_LANE = /^(soft_lane|shared_lane)$/;
const sideTag = (tags, side, suffix = '') =>
  tags[`cycleway:${side}${suffix}`] ?? tags['cycleway:both' + suffix] ?? tags['cycleway' + suffix];

function cycleLaneOn(tags, side) {
  const lane = sideTag(tags, side);
  if (!/lane/.test(lane || '')) return null;
  return SOFT_LANE.test(lane) || /^(advisory|pictogram)$/.test(sideTag(tags, side, ':lane')) ? 'advisory' : 'exclusive';
}

export function cycleLaneKinds(tags, dir = 1) {
  const right = cycleLaneOn(tags, 'right');
  const left = cycleLaneOn(tags, 'left');
  const [along, against] = dir > 0 ? [right, left] : [left, right];
  return along || against ? [along || against, against || along] : null;
}

const fillGaps = (kinds) => {
  const known = kinds.flatMap((k, i) => (k ? [i] : []));
  return kinds.map((k, i) => k || kinds[known.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a), known[0])]);
};

export function advisoryLanes(ways, edges, bikes) {
  const source = paintSource(ways);
  return bikes.flatMap((i) => {
    const line = new Poly(edges[i].pts);
    const count = Math.ceil(line.len / 2);
    const samples = Array.from({ length: count }, (_, k) => {
      const hit = source(edges[i], line.at((line.len * (k + 0.5)) / count));
      return hit && cycleLaneKinds(hit.way.tags, hit.dir);
    });
    const rows = [];
    fillGaps(samples).forEach((kinds, k) => {
      const sides = (kinds || []).reduce((bits, kind, idx) => bits | (kind === 'advisory' ? 1 << idx : 0), 0);
      const end = Math.round(((k + 1) * 10000) / count);
      const last = rows.at(-1);
      if (last?.[3] === sides) last[2] = end;
      else rows.push([i, Math.round((k * 10000) / count), end, sides]);
    });
    return rows.filter((row) => row[3]);
  });
}
