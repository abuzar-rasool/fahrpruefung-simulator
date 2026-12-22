import { typicalTime } from '../core/conditions.js';
import { clamp, hyp } from '../core/util.js';

const SKIP_KIND = new Set(['motorway', 'ramp']);

const SPOT_CACHE = { key: null, spots: null };

function edgeDriveable(e) {
  if (!e || SKIP_KIND.has(e.kind) || e.private || e.cut || e.closed || e.lot || !e.lane || !e.lane[0]) return false;
  return e.len >= 42;
}

function nodeHasRightArm(node, edgeId) {
  const arm = node.armOf && node.armOf[edgeId];
  if (!arm || !node.arms) return false;
  for (const o of node.arms) if (o !== arm && o.canIn && o.d.x * arm.d.z - o.d.z * arm.d.x > 0.5) return true;
  return false;
}

function safeS(e, preferred) {
  const lo = Math.min(e.len * 0.45, (e.trimA || 0) + 14);
  const hi = Math.max(lo, e.len - (e.trimB || 0) - 18);
  return clamp(preferred, lo, hi);
}

function poseOnEdge(e, dir, s) {
  const lane = e.lane[e.oneway ? 0 : dir] || e.lane[0];
  const at = clamp(s, 4, Math.max(4, lane.len - 4));
  const q = lane.at(at);
  return {
    edgeId: e.id,
    dir: e.oneway ? 0 : dir,
    s: at,
    x: q.x,
    z: q.z,
    h: Math.atan2(q.dz, q.dx),
    limit: e.limit || 50,
    street: e.street || '',
  };
}

function incomingForNode(map, node, distBefore = 34, minLen = 52, requireRightArm = false) {
  let best = null;
  for (const e of map.edgeList) {
    if (!e || SKIP_KIND.has(e.kind) || e.private || e.cut || e.closed || e.lot || !e.lane || !e.lane[0]) continue;
    if (e.len < minLen) continue;
    let dir = -1;
    if (e.nb === node) dir = 0;
    else if (e.na === node && !e.oneway) dir = 1;
    if (dir < 0) continue;
    if (requireRightArm && !nodeHasRightArm(node, e.id)) continue;
    const lane = e.lane[dir];
    if (!lane || lane.len < Math.min(44, minLen - 4)) continue;
    const score = (e.street ? 30 : 0) + Math.min(120, e.len) - (e.bay ? 25 : 0);
    if (!best || score > best.score) best = { e, dir, lane, score };
  }
  if (!best) return null;
  const s = clamp(best.lane.len - Math.min(distBefore, best.lane.len * 0.65), 8, Math.max(8, best.lane.len - 12));
  return { ...poseOnEdge(best.e, best.dir, s), targetNode: node.id };
}

function pickNodeSpot(map, type, distBefore, used, minLen = 52, requireRightArm = false) {
  const nodes = map.nodeList.filter((n) => n.type === type);
  if (!nodes.length) return null;
  const cx = map.centre?.x || 0;
  const cz = map.centre?.z || 0;
  nodes.sort((a, b) => hyp(a.x - cx, a.z - cz) - hyp(b.x - cx, b.z - cz));
  for (const n of nodes) {
    const pose = incomingForNode(map, n, distBefore, minLen, requireRightArm);
    if (pose && !used.has(pose.edgeId)) return pose;
  }
  for (const n of nodes) {
    const pose = incomingForNode(map, n, distBefore, minLen, requireRightArm);
    if (pose) return pose;
  }
  return null;
}

function pickStraightSpot(map, used) {
  const cx = map.centre?.x || 0;
  const cz = map.centre?.z || 0;
  const pool = map.edgeList.filter((e) => {
    if (!edgeDriveable(e) || e.len < 82 || (e.limit || 50) > 35) return false;
    const lane = e.lane[0];
    if (!lane || lane.len < 76) return false;
    const a = lane.at(10);
    const b = lane.at(Math.min(lane.len - 10, 80));
    const chord = hyp(b.x - a.x, b.z - a.z);
    return chord > 55;
  });
  const list = pool.length
    ? pool
    : map.edgeList.filter((e) => edgeDriveable(e) && e.len >= 70 && (e.limit || 50) <= 50);
  if (!list.length) return null;
  list.sort((a, b) => {
    const ma = a.poly.at(a.len / 2);
    const mb = b.poly.at(b.len / 2);
    return (
      (a.limit === 30 ? -400 : 0) - (b.limit === 30 ? -400 : 0) + hyp(ma.x - cx, ma.z - cz) - hyp(mb.x - cx, mb.z - cz)
    );
  });
  const e = list.find((x) => !used.has(x.id)) || list[0];
  return poseOnEdge(e, 0, Math.min(18, e.lane[0].len * 0.2));
}

function pickEdgeSpot(map, test, used, preferMid = true) {
  const edges = map.edgeList.filter((e) => edgeDriveable(e) && e.len >= 60 && test(e));
  if (!edges.length) return null;
  const cx = map.centre?.x || 0;
  const cz = map.centre?.z || 0;
  edges.sort((a, b) => {
    const ma = a.poly.at(a.len / 2);
    const mb = b.poly.at(b.len / 2);
    const sa = (a.street ? -250 : 0) + hyp(ma.x - cx, ma.z - cz);
    const sb = (b.street ? -250 : 0) + hyp(mb.x - cx, mb.z - cz);
    return sa - sb;
  });
  const e = edges.find((x) => !used.has(x.id)) || edges[0];
  const s = preferMid ? safeS(e, e.len * 0.38) : safeS(e, e.len * 0.28);
  return poseOnEdge(e, 0, s);
}

export function discoverSpots(map, start) {
  const cacheKey = (map.builtKey || '') + '|' + (start ? start.edge + ':' + start.s : '');
  if (cacheKey !== '|' && SPOT_CACHE.key === cacheKey && SPOT_CACHE.spots) return SPOT_CACHE.spots;
  const spots = [];
  const used = new Set();
  const add = (meta, pose) => {
    if (!pose) return;
    used.add(pose.edgeId);
    spots.push({ ...meta, ...pose });
  };

  const startEdge = start && map.edges[start.edge];
  if (startEdge) {
    const c = startEdge.poly.at(start.s);
    const off = startEdge.hw + 1.15;
    add(
      {
        id: 'start',
        kind: 'start',
        parked: true,
        icon: 'P',
        de: 'Prüfstelle (Start)',
        en: 'Test centre (Start)',
        tipDe: 'Vom Fahrbahnrand anfahren, mit Blinker und Schulterblick',
        tipEn: 'Move off from the kerb with signal and shoulder check',
        introDe: 'Start am Fahrbahnrand: Links blinken, Schulterblick ({shL}) und losfahren.',
        introEn: 'Start at the kerb: signal left, check your shoulder ({shL}) and pull out.',
      },
      {
        edgeId: startEdge.id,
        dir: 0,
        s: start.s,
        x: c.x - c.dz * off,
        z: c.z + c.dx * off,
        h: Math.atan2(c.dz, c.dx),
        limit: startEdge.limit || 30,
        street: startEdge.street || '',
      },
    );
  }

  add(
    {
      id: 'roundabout',
      kind: 'roundabout',
      parked: false,
      icon: '↻',
      de: 'Kreisverkehr',
      en: 'Roundabout',
      tipDe: 'Beim Einfahren Vorfahrt achten, beim Ausfahren rechts blinken',
      tipEn: 'Give way on entry, signal right on exit',
      introDe: 'Kreisverkehr voraus: Vorfahrt beachten, vor der Ausfahrt rechts blinken und Schulterblick ({shR}).',
      introEn: 'Roundabout ahead: yield on entry, signal right and check shoulder ({shR}) before exiting.',
    },
    pickNodeSpot(map, 'roundabout', 30, used, 28),
  );

  add(
    {
      id: 'light',
      kind: 'light',
      parked: false,
      icon: '●',
      de: 'Ampelkreuzung',
      en: 'Traffic lights',
      tipDe: 'Sanft anhalten, beim Abbiegen Blinker und Schulterblick',
      tipEn: 'Stop smoothly, signal and check your shoulder when turning',
      introDe: 'Ampel voraus: Brems sanft und blinke früh. Du wählst die Richtung.',
      introEn: 'Traffic lights ahead: brake smoothly and signal early. You choose the way.',
    },
    pickNodeSpot(map, 'light', 38, used),
  );

  add(
    {
      id: 'rvl',
      kind: 'rvl',
      parked: false,
      icon: '↱',
      de: 'Rechts vor links',
      en: 'Priority from the right',
      tipDe: 'Früh bremsbereit sein, nach rechts schauen, Vorfahrt gewähren',
      tipEn: 'Slow down early, look right, give way to traffic from the right',
      introDe: 'Rechts vor links voraus: Fahr langsamer und schau nach rechts.',
      introEn: 'Priority from the right ahead: slow down and look right.',
    },
    pickNodeSpot(map, 'rvl', 32, used, 42, true) || pickNodeSpot(map, 'rvl', 32, used, 36, false),
  );

  add(
    {
      id: 'zone30',
      kind: 'zone30',
      parked: false,
      icon: '30',
      de: 'Tempo-30-Zone',
      en: '30 km/h zone',
      tipDe: 'Tempo halten, sanft lenken, rechts vor links beachten',
      tipEn: 'Hold the speed, steer gently, watch for priority from the right',
      introDe: 'Tempo-30-Zone: Halte das Tempo und bleib in deiner Spur.',
      introEn: '30 zone: hold the speed and stay in your lane.',
    },
    pickEdgeSpot(map, (e) => (e.limit || 0) === 30 && (e.kind === 'zone' || e.kind === 'res' || e.zone), used) ||
      pickEdgeSpot(map, (e) => (e.limit || 0) === 30, used),
  );

  add(
    {
      id: 'main50',
      kind: 'main50',
      parked: false,
      icon: '50',
      de: 'Hauptstraße',
      en: 'Main road',
      tipDe: 'Mit 50 fahren, Spur halten, Schilder lesen',
      tipEn: 'Drive at 50, hold your lane, read the signs',
      introDe: 'Hauptstraße: Fahr mit dem Verkehr und halte deine Spur.',
      introEn: 'Main road: drive with the traffic and hold your lane.',
    },
    pickEdgeSpot(map, (e) => (e.limit || 0) === 50 && e.kind === 'main', used) ||
      pickEdgeSpot(map, (e) => (e.limit || 0) >= 50 && e.kind !== 'land', used),
  );

  add(
    {
      id: 'zebra',
      kind: 'zebra',
      parked: false,
      icon: '≡',
      de: 'Zebrastreifen',
      en: 'Zebra crossing',
      tipDe: 'Fußgänger früh erkennen und sicher anhalten',
      tipEn: 'Spot pedestrians early and stop smoothly',
      introDe: 'Zebrastreifen voraus: Bremsbereit bleiben und Fußgänger sicher queren lassen.',
      introEn: 'Zebra crossing ahead: stay ready to brake and let pedestrians cross safely.',
    },
    pickEdgeSpot(map, (e) => !!e.zebra && e.zebra > safeS(e, e.len * 0.28) + 25, used, false) ||
      pickEdgeSpot(map, (e) => !!e.zebra, used, false),
  );

  add(
    {
      id: 'land',
      kind: 'land',
      parked: false,
      icon: '70',
      de: 'Landstraße',
      en: 'Country road',
      tipDe: 'Höheres Tempo und weite Kurven',
      tipEn: 'Higher speeds and wide bends',
      introDe: 'Landstraße: Schau weit voraus und brems vor der Kurve.',
      introEn: 'Country road: look far ahead and brake before the bend.',
    },
    pickEdgeSpot(map, (e) => e.kind === 'land' && (e.limit || 70) >= 70, used),
  );

  add(
    {
      id: 'straight',
      kind: 'straight',
      parked: false,
      hold: true,
      hidden: true,
      icon: '1',
      de: 'Ruhige Übungsstraße',
      en: 'Calm practice street',
      tipDe: 'Geradeaus anfahren und sanft anhalten',
      tipEn: 'Pull away straight and stop smoothly',
      introDe: 'Sanft anfahren und ruhig wieder anhalten.',
      introEn: 'Pull away gently and brake smoothly to a stop.',
    },
    pickStraightSpot(map, used),
  );

  if (cacheKey !== '|') {
    SPOT_CACHE.key = cacheKey;
    SPOT_CACHE.spots = spots;
  }
  return spots;
}

const JUNCTION = { reach: 12, before: 130, shortest: 70 };
const VISITS = [0, 1, null, 1, 0, 0, null, 1];

export const isTrainedJunction = (hazard, { at }) =>
  hazard.kind === 'accidents' && hazard.nodes.length > 0 && hyp(hazard.x - at[0], hazard.z - at[1]) < JUNCTION.reach;

function runUp(map, e, dir) {
  const steps = [];
  let len = e.lane[dir].len;
  for (;;) {
    const start = dir === 0 ? e.na : e.nb;
    if (len >= JUNCTION.before || start.type !== 'pass') break;
    const c = start.conns.find((q) => !q.bike && !q.closed && q.out === e && q.outIdx === dir && edgeDriveable(q.in));
    if (!c) break;
    steps.unshift({ node: start.id, out: e.id });
    e = c.in;
    dir = c.inIdx;
    len += c.poly.len + e.lane[dir].len;
  }
  return { e, dir, len, steps };
}

function approachTo(map, nodeIds, street) {
  let best = null;
  for (const id of nodeIds)
    for (const { e, canIn, inIdx } of map.nodes[id]?.arms || []) {
      if (!canIn || e.street !== street || !edgeDriveable(e) || !e.lane[inIdx]) continue;
      if (nodeIds.includes(e.a) && nodeIds.includes(e.b)) continue;
      const len = e.lane[inIdx].len;
      if (len >= JUNCTION.shortest && (!best || len > best.len)) best = { e, dir: inIdx, len, node: id };
    }
  return best;
}

export const wayOut = (node, e, { go, to }) =>
  (node.connMap[e.id] || []).find(
    (c) => !c.bike && !c.closed && !c.far && c.turn === go && (!to || c.out.street === to),
  );

function sceneFor(map, { hint, ways }, way, nodes, visit) {
  const kind = VISITS[visit % VISITS.length];
  const { other, more = 0, ...turn } = ways[(kind ?? visit) % ways.length];
  const out = wayOut(map.nodes[way.node], way.e, turn);
  return out ? { hint, other, more, calm: kind == null, node: way.node, from: way.e.id, out: out.out.id, nodes } : null;
}

export function junctionSpots(map, hazards, junctions, visits = null) {
  return junctions.flatMap((junction) => {
    const { id, from, name, watchDe, watchEn } = junction;
    const hazard = hazards.find((h) => isTrainedJunction(h, junction));
    const way = hazard && approachTo(map, hazard.nodes, from);
    const spotId = 'junction-' + id;
    const scene = way && sceneFor(map, junction, way, hazard.nodes, visits ? visits(spotId) : 0);
    if (!scene) return [];
    const start = runUp(map, way.e, way.dir);
    return {
      id: spotId,
      kind: 'junction',
      parked: false,
      icon: '●',
      de: name,
      en: name,
      tipDe: watchDe,
      tipEn: watchEn,
      targetNode: way.node,
      ...poseOnEdge(start.e, start.dir, Math.max(12, start.len - JUNCTION.before)),
      plan: [...start.steps, { node: scene.node, out: scene.out }],
      scene,
      facts: hazard,
      typical: { time: typicalTime(hazard.scene) },
    };
  });
}

export function nearestRoadSpot(map, x, z) {
  let best = null;
  for (const e of map.edgeList) {
    if (!edgeDriveable(e)) continue;
    const lane = e.lane[0];
    const pr = lane.project(x, z);
    if (!best || pr.dist < best.dist) best = { e, pr, dist: pr.dist };
  }
  if (!best) return null;
  const e = best.e;
  const lane = e.lane[0];
  const s = clamp(best.pr.s, 8, Math.max(8, lane.len - 12));
  const pose = poseOnEdge(e, 0, s);
  return {
    id: 'custom',
    kind: 'custom',
    parked: false,
    icon: '◎',
    de: pose.street || 'Gewählte Straße',
    en: pose.street || 'Selected street',
    tipDe: 'Tempolimit ' + pose.limit + ' km/h',
    tipEn: 'Speed limit ' + pose.limit + ' km/h',
    introDe: (pose.street ? 'Start: ' + pose.street + '. ' : '') + 'Fahr, wohin du möchtest.',
    introEn: (pose.street ? 'Start: ' + pose.street + '. ' : '') + 'Drive anywhere you like.',
    ...pose,
  };
}

const EDGE_SHARE = 0.02;

function middleSpan(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const cut = Math.floor((sorted.length - 1) * EDGE_SHARE);
  return [sorted[cut], sorted[sorted.length - 1 - cut]];
}

export function mapBounds(map) {
  const points = map.edgeList.filter((e) => !SKIP_KIND.has(e.kind) && e.poly).flatMap((e) => [e.na, e.nb]);
  const nodes = [...new Set(points)].filter(Boolean);
  if (!nodes.length) return { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
  const [minX, maxX] = middleSpan(nodes.map((n) => n.x));
  const [minZ, maxZ] = middleSpan(nodes.map((n) => n.z));
  const pad = Math.max(40, Math.max(maxX - minX, maxZ - minZ) * 0.03);
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}
