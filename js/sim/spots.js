import { clamp, hyp, pick } from '../core/util.js';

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
        tipDe: 'Anfahren vom Fahrbahnrand mit Blinker & Schulterblick',
        tipEn: 'Pulling out from the kerb with signal & shoulder check',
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
      tipDe: 'Vorfahrt beim Einfahren · rechts blinken & Schulterblick beim Ausfahren',
      tipEn: 'Yield on entry · signal right & check shoulder on exit',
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
      tipDe: 'Sanft anhalten (Auto-Hold) · Blinker & Schulterblick beim Abbiegen',
      tipEn: 'Stop smoothly (Auto-Hold) · signal & check shoulder on turns',
      introDe: 'Ampelkreuzung voraus: Sanft bremsen, Blinker setzen und frei in jede Richtung fahren.',
      introEn: 'Traffic lights ahead: brake smoothly, signal early and turn any way you like.',
    },
    pickNodeSpot(map, 'light', 38, used),
  );

  add(
    {
      id: 'rvl',
      kind: 'rvl',
      parked: false,
      icon: '↱',
      de: 'Rechts vor Links',
      en: 'Right before left',
      tipDe: 'Früh bremsbereit sein · rechts schauen und Vorfahrt gewähren',
      tipEn: 'Slow down early · look right and yield to traffic from the right',
      introDe: 'Rechts-vor-Links-Kreuzung voraus: Tempo reduzieren und rechts auf Querverkehr achten.',
      introEn: 'Right-before-left junction ahead: ease off and watch for traffic from the right.',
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
      tipDe: 'Ruhiges Stadttempo üben · sanft lenken und Rechts vor Links beachten',
      tipEn: 'Practise calm urban speed · gentle steering and right-before-left',
      introDe: 'Tempo-30-Zone: Entspannt Tempo halten (C = Tempomat) und enge Straßen üben.',
      introEn: '30 km/h zone: keep a calm pace (C = Cruise) and practise narrow streets.',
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
      tipDe: 'Flüssiges Fahren bei 50 km/h · Spur halten und Schilder lesen',
      tipEn: 'Flowing 50 km/h driving · lane control and reading signs',
      introDe: 'Hauptstraße (50 km/h): Frei fahren, Spurgefühl und Abbiegen im Verkehr üben.',
      introEn: 'Main road (50 km/h): drive freely, practise lane feel and turning in traffic.',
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
      tipDe: 'Höheres Tempo und weite Kurven sicher meistern',
      tipEn: 'Higher speeds and sweeping bends with confidence',
      introDe: 'Landstraße: Weit vorausschauen und Kurvengeschwindigkeit sauber dosieren.',
      introEn: 'Country road: look far ahead and judge bend speeds smoothly.',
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

export function randomSpot(map, excludeEdgeId = null) {
  const list = map.edgeList.filter((e) => edgeDriveable(e) && e.len >= 55 && e.id !== excludeEdgeId);
  const pool = list.length ? list : map.edgeList.filter(edgeDriveable);
  if (!pool.length) return null;
  const e = pick(pool);
  const pose = poseOnEdge(e, 0, safeS(e, e.len * 0.35));
  return {
    id: 'random',
    kind: 'custom',
    parked: false,
    icon: '✦',
    de: pose.street || 'Zufälliger Startort',
    en: pose.street || 'Random start spot',
    tipDe: 'Frei erkunden · Tempolimit ' + pose.limit + ' km/h',
    tipEn: 'Explore freely · speed limit ' + pose.limit + ' km/h',
    introDe: 'Freie Fahrt' + (pose.street ? ' ab ' + pose.street : '') + ' – fahre wohin du möchtest.',
    introEn: 'Free drive' + (pose.street ? ' from ' + pose.street : '') + ' – drive anywhere you like.',
    ...pose,
  };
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
    tipDe: 'Start direkt auf dieser Straße · Limit ' + pose.limit + ' km/h',
    tipEn: 'Start directly on this street · limit ' + pose.limit + ' km/h',
    introDe: 'Freie Fahrt' + (pose.street ? ' ab ' + pose.street : '') + ' – erkunde die Gegend nach Lust und Laune.',
    introEn: 'Free drive' + (pose.street ? ' from ' + pose.street : '') + ' – explore at your own pace.',
    ...pose,
  };
}

export function mapBounds(map) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const e of map.edgeList) {
    if (SKIP_KIND.has(e.kind) || !e.poly) continue;
    for (const p of e.poly.p) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
  }
  if (!Number.isFinite(minX)) return { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
  const pad = Math.max(40, Math.max(maxX - minX, maxZ - minZ) * 0.06);
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}
