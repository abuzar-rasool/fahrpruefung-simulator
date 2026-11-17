// Road network: a seeded town generator (nodes = junctions, edges = roads), lanes, junction paths,
// right-of-way rules and the exam route. The same seed always gives the same town and route.
import { Poly, TAU, bezC, bezQ, clamp, hyp, lineX, mulberry32 } from './util.js';

export const KIND = {
  zone: { lw: 2.75, bike: 0, sw: 2.0, limit: 30, town: true, zone: true },
  town: { lw: 3.0, bike: 0, sw: 2.0, limit: 50, town: true, center: true },
  // cs = centre strip: hatched area between the carriageways that becomes the left-turn lane before signals
  main: { lw: 3.25, bike: 1.85, sw: 2.2, limit: 50, town: true, center: true, cs: 3.25 },
  land: { lw: 3.5, bike: 0, sw: 0, limit: 100, town: false, center: true, edgeLine: true },
  ramp: { lw: 4.5, bike: 0, sw: 0, limit: 100, town: false, oneway: true, edgeLine: true, noAI: true },
};
export const RB = { island: 6, rc: 9.5, outer: 13, trim: 17, delta: 0.5 };
// Mini roundabout (Zeichen 215 with a flat, paved centre island)
if (typeof window !== 'undefined') window.RB_BIG = RB;
export const RBM = { island: 3.0, rc: 6.7, outer: 9.8, trim: 13.5, delta: 0.55, mini: true };
// Autobahn runs west-east. Eastbound carriageway is the southern one.
export const AB = {
  x0: -700, x1: 3700, zMed: -700,
  laneE: [-692.375, -696.125], laneW: [-707.625, -703.875], zAux: -688.75,
  zEdgeE: -690.5, zLaneSep: -694.25, zMedE: -698, zOuterE: -687.6,
  accel: [630, 880], decel: [2200, 2400], taper: 40,
};
export const SIG = { cycle: 40 };

export const MAP = { nodes: {}, edges: {}, edgeList: [], nodeList: [], built: false, seed: 1, role: {}, parks: [], route: [], info: {} };
export const START = { edge: null, s: 0 };   // where the car stands at the beginning (a parking bay)

// The town number (seed) from the address (?seed=123); without one every page load gets a new town.
// The app sets MAP.seed from it before the first buildMap(); tests set MAP.seed directly.
export function seedFromSearch(search) {
  const s = +(((search || '').match(/[?&]seed=(\d+)/) || [])[1] || 0);
  return s > 0 ? s : 1 + Math.floor(Math.random() * 99998);
}

// ---------- generator ----------
export function generateMap(seed, attempt) {
  const M = MAP; M.nodes = {}; M.edges = {}; M.edgeList = []; M.nodeList = []; M.built = false; M.parks = []; M.role = {}; M.route = []; M.info = {};
  const R = mulberry32((seed * 7919 + (attempt || 0) * 104729 + 13) | 0), rr = (a, b) => a + (b - a) * R(), ch = (p) => R() < p;
  const shuf = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
  const N = (id, x, z, o) => (M.nodes[id] = Object.assign({ id, x, z, arms: [] }, o || {}));
  const E = (id, a, b, kind, o) => { const e = Object.assign({ id, a, b, kind, shape: [] }, KIND[kind], o || {}); M.edges[id] = e; M.edgeList.push(e); return e; };
  const del = (id) => { M.edgeList.splice(M.edgeList.indexOf(M.edges[id]), 1); delete M.edges[id]; };
  const inc = (nid) => M.edgeList.filter((e) => e.a === nid || e.b === nid);
  const elen = (e) => hyp(M.nodes[e.a].x - M.nodes[e.b].x, M.nodes[e.a].z - M.nodes[e.b].z);

  // Grid: six columns (logical index 3 is the collector road to the station and the Landstraße),
  // mirrored east-west for half of the seeds; rows: north quarter, ring, Hauptstraße, Tempo-30 quarter.
  const mir = ch(0.5) ? -1 : 1, Xb = Math.round(rr(125, 185));
  const gaps = [0, 0, 0, 0, 0].map(() => rr(108, 148)); gaps[Math.floor(R() * 3)] = rr(140, 156);
  const lx = []; lx[3] = Xb; for (let l = 2; l >= 0; l--) lx[l] = lx[l + 1] - mir * gaps[l]; lx[4] = Xb + mir * gaps[3]; lx[5] = lx[4] + mir * gaps[4];
  const rz = [-300, -160 + rr(-10, 10), 0], rt = ['n', 'ring', 'main'];
  { let z = 0; const med = ch(0.85) ? 1 + Math.floor(R() * 2) : -1;
    for (let k = 0; k < 4; k++) { z += rr(92, 122); if (k === med) { rz.push(z); rt.push('mN'); z += 23; rz.push(z); rt.push('mS'); } else { rz.push(z); rt.push('z'); } } }
  const NR = rz.length, nid = (l, r) => 'K' + l + r, H = (l, r) => 'h' + l + r, V = (l, r) => 'v' + l + r;
  const need = (l, r) => {
    const id = nid(l, r); if (M.nodes[id]) return id;
    const j = r >= 3 && l !== 3 && rt[r] === 'z' ? 1.5 : 0; N(id, Math.round(lx[l] + rr(-j, j)), Math.round(rz[r] + rr(-j, j))); return id;
  };
  const addH = (l, r, kind, o) => E(H(l, r), need(l, r), need(l + 1, r), kind, o), addV = (l, r, kind, o) => E(V(l, r), need(l, r), need(l, r + 1), kind, o);
  for (let l = 0; l < 3; l++) { addH(l, 0, 'zone'); addV(l, 0, 'zone'); }
  E('n1', need(3, 1), need(3, 0), 'town');
  addH(0, 1, 'zone'); for (let l = 1; l < 5; l++) addH(l, 1, 'town');
  ['zone', 'town', 'zone', 'town', 'zone', 'town'].forEach((k, l) => addV(l, 1, k));
  for (let l = 0; l < 5; l++) addH(l, 2, 'main');
  for (let r = 2; r < NR - 1; r++) for (let l = 0; l < 6; l++) addV(l, r, l === 3 ? 'town' : 'zone');
  for (let r = 3; r < NR; r++) for (let l = 0; l < 5; l++) {
    // Double street with a green strip in between: two one-way carriageways, the strip on the driver's left
    if (rt[r] === 'mN' || rt[r] === 'mS') { const rev = (rt[r] === 'mN') === (mir > 0); E(H(l, r), need(rev ? l + 1 : l, r), need(rev ? l : l + 1, r), 'zone', { oneway: true, lw: 4, dbl: true }); }
    else addH(l, r, 'zone');
  }
  N('PWm', lx[0] - mir * 250, 0); N('PEm', lx[5] + mir * 250, 0); N('PS', Xb, rz[NR - 1] + 200);
  E('mw', 'PWm', nid(0, 2), 'main'); E('me', nid(5, 2), 'PEm', 'main'); E('b0', 'PS', nid(3, NR - 1), 'town');
  // Landstraße and Autobahn (fixed part of the map)
  N('PW', -640, -560); N('PE', 3000, -560);
  N('A0', Xb, -560, { type: 'prio', prio: ['l0', 'l1'] });
  N('A1', 420, -560, { type: 'prio', prio: ['l1', 'l2'] });
  N('C1', 1200, -560); N('C2', 1700, -560);
  N('A2', 2580, -560, { type: 'prio', prio: ['l4', 'l5'] });
  N('RE1', AB.accel[0], AB.zAux, { type: 'rampend' }); N('RS2', AB.decel[1], AB.zAux, { type: 'rampend' });
  E('n2', nid(3, 0), 'A0', 'land', { rail: 120 });
  E('l0', 'PW', 'A0', 'land'); E('l1', 'A0', 'A1', 'land'); E('l2', 'A1', 'C1', 'land');
  const sc = []; for (let i = 1; i < 25; i++) { const t = i / 25; sc.push({ x: 1200 + 500 * t, z: -560 + 30 * (1 - Math.cos(TAU * t)) }); }
  E('l3', 'C1', 'C2', 'land', { shape: sc, limit: 70 }); E('l4', 'C2', 'A2', 'land'); E('l5', 'A2', 'PE', 'land');
  const r1 = [{ x: 420, z: -600 }];
  for (let i = 1; i <= 12; i++) { const th = Math.PI + (i / 12) * (Math.PI / 2); r1.push({ x: 480 + 60 * Math.cos(th), z: -600 + 60 * Math.sin(th) }); }
  for (let i = 1; i < 12; i++) { const t = i / 12; r1.push({ x: 480 + 150 * t, z: -660 + (AB.zAux + 660) * (1 - Math.cos(Math.PI * t)) / 2 }); }
  E('r1', 'A1', 'RE1', 'ramp', { shape: r1 });
  const r2 = [];
  for (let i = 1; i <= 12; i++) { const t = i / 12; r2.push({ x: 2400 + 120 * t, z: AB.zAux + (-650 - AB.zAux) * (1 - Math.cos(Math.PI * t)) / 2 }); }
  for (let i = 1; i <= 12; i++) { const th = -Math.PI / 2 + (i / 12) * (Math.PI / 2); r2.push({ x: 2520 + 60 * Math.cos(th), z: -590 + 60 * Math.sin(th) }); }
  E('r2', 'RS2', 'A2', 'ramp', { shape: r2, limit: 60 });

  // Fixed junction types on the main roads
  Object.assign(M.nodes[nid(3, 2)], { type: 'light', arrows: true, groups: [[H(2, 2), H(3, 2)], [V(3, 1), V(3, 2)]], sigOff: 0 });
  Object.assign(M.nodes[nid(1, 2)], { type: 'light', arrows: true, groups: [[H(0, 2), H(1, 2)], [V(1, 1), V(1, 2)]], sigOff: 13 });
  M.nodes[nid(3, 1)].type = 'roundabout';

  // Edges with a job in the exam: emergency stop (longest plain street), reverse parking, the start
  const plainZ = () => M.edgeList.filter((e) => e.kind === 'zone' && !e.oneway && !e.res && /^[hv]\d\d$/.test(e.id) && +e.id[2] >= 3);
  const byLen = plainZ().filter((e) => e.id[0] === 'h').sort((a, b) => elen(b) - elen(a));
  const gbE = byLen[0]; gbE.res = 'gb';
  const emid = (e) => ({ x: (M.nodes[e.a].x + M.nodes[e.b].x) / 2, z: (M.nodes[e.a].z + M.nodes[e.b].z) / 2 }), gm = emid(gbE);
  const parkE = plainZ().filter((e) => elen(e) > 100).sort((a, b) => hyp(emid(a).x - gm.x, emid(a).z - gm.z) - hyp(emid(b).x - gm.x, emid(b).z - gm.z))[Math.floor(R() * 3)]; parkE.res = 'park';
  const startE = shuf(plainZ().filter((e) => elen(e) > 95))[0]; startE.res = 'start';

  // Take out a few streets: T-junctions and larger blocks
  { let k = 3 + Math.floor(R() * 3);
    for (const e of shuf(plainZ())) { if (k <= 0) break; if (inc(e.a).length > 3 && inc(e.b).length > 3 && e.a[1] !== '3' && e.b[1] !== '3') { del(e.id); if (mapConnected()) k--; else { M.edges[e.id] = e; M.edgeList.push(e); } } } }
  // One-way streets (Gründerzeit grid): whole side streets south of the Hauptstraße, alternating directions
  { let dir = ch(0.5) ? 1 : -1, done = 0;
    for (const l of shuf([0, 1, 2, 4, 5])) {
      if (done >= 2) break; const ch2 = [];
      for (let r = 2; r < NR - 1; r++) { const e = M.edges[V(l, r)]; if (e && !e.res && !e.oneway) ch2.push(e); }
      if (ch2.length < 2) continue; const cf = ch(0.6);
      for (const e of ch2) { e.oneway = true; e.lw = 4; e.cf = cf; if (dir < 0) { const t = e.a; e.a = e.b; e.b = t; } }
      if (mapConnected()) { done++; dir = -dir; } else for (const e of ch2) { e.oneway = false; e.lw = 2.75; e.cf = false; if (dir < 0) { const t = e.a; e.a = e.b; e.b = t; } }
    } }
  // Mid-block streets: a verkehrsberuhigter Bereich through a block, a Sackgasse, an ordinary lane (offset T-junctions)
  const used = {};
  const split = (id, x) => {
    const e = M.edges[id], A = M.nodes[e.a], B = M.nodes[e.b], t = (x - A.x) / (B.x - A.x), m = N('S' + id, Math.round(x), Math.round(A.z + (B.z - A.z) * t)); del(id);
    E(id + 'a', e.a, m.id, e.kind); E(id + 'b', m.id, e.b, e.kind); return m;
  };
  { const cells = []; for (let r = 3; r < NR - 1; r++) if (rt[r] === 'z' && rt[r + 1] === 'z') for (let l = 0; l < 5; l++) cells.push([l, r]);
    const kinds = ['vb', 'dead', 'lane']; let ki = 0;
    for (const [l, r] of shuf(cells)) {
      if (ki >= kinds.length) break; const k = kinds[ki], a = M.edges[H(l, r)], b = M.edges[H(l, r + 1)];
      const ok = (e) => e && !e.res && !e.oneway && elen(e) > 112; if (!ok(a) || (k !== 'dead' && !ok(b))) continue;
      const x = (M.nodes[a.a].x + M.nodes[a.b].x) / 2 + rr(-8, 8);
      if (k === 'dead') { const m = split(a.id, x); N('D' + ki, m.x, m.z + 50, { type: 'deadend' }); E('sg' + ki, m.id, 'D' + ki, 'zone', { dead: true, noAI: true }); }
      else {
        const m1 = split(a.id, x), m2 = split(b.id, x);
        if (k === 'vb') { E('vb' + ki, m1.id, m2.id, 'zone', { vb: true, zone: false, lw: 2.75, sw: 0, limit: 10, noAI: true }); for (const m of [m1, m2]) Object.assign(m, { type: 'prio', quiet: true, prio: inc(m.id).filter((e) => !e.vb).map((e) => e.id) }); }
        else E('ln' + ki, m1.id, m2.id, 'zone');
      }
      used[l + ',' + r] = k; ki++;
    } }
  // Parks and squares: whole blocks left free of buildings; the strip between the double street
  { const cells = [[0, 0], [1, 0], [2, 0]]; for (let r = 3; r < NR - 1; r++) for (let l = 0; l < 5; l++) if (!used[l + ',' + r]) cells.push([l, r]);
    const rect = (l, r, kind) => { const xs = [lx[l], lx[l + 1]], zs = [rz[r], rz[r + 1]]; M.parks.push({ x0: Math.min(xs[0], xs[1]), x1: Math.max(xs[0], xs[1]), z0: zs[0], z1: zs[1], kind }); };
    let k = 0; for (const [l, r] of shuf(cells)) { if (rt[r] === 'mN') continue; if (k >= 2) break; if (l === 2 && r === 0) continue; rect(l, r, k === 0 ? 'park' : ch(0.5) ? 'square' : 'park'); k++; }
    for (let r = 3; r < NR - 1; r++) if (rt[r] === 'mN') for (let l = 0; l < 5; l++) rect(l, r, 'median'); }
  // Mini roundabout in the Tempo-30 quarter
  { const c = shuf(Object.values(M.nodes).filter((n) => /^K[^3][3-9]$/.test(n.id) && inc(n.id).length === 4 && inc(n.id).every((e) => e.kind === 'zone' && !e.oneway && !e.res && elen(e) > 75)));
    if (c.length) { c[0].type = 'roundabout'; c[0].rb = RBM; } }

  // Street furniture and hazards on ordinary two-way streets
  const mid = (e) => elen(e) / 2;
  const plain = shuf(M.edgeList.filter((e) => e.kind === 'zone' && !e.oneway && !e.res && !e.vb && !e.dead && elen(e) > 96 && !/^(v\d1|h\d0|v\d0|h01)$/.test(e.id)));
  const take = () => plain.pop();
  { let e = take(); if (e) e.narrow = { s0: mid(e) - 12, s1: mid(e) + 12, side: ch(0.5) ? 1 : -1 };
    e = take(); if (e) e.narrow = { s0: mid(e) - 3, s1: mid(e) + 3, side: ch(0.5) ? 1 : -1, van: true };
    const nSites = 1 + Math.floor(R() * 3), col = shuf([3, 4, 5].filter((r) => r < NR - 1 && M.edges[V(3, r)] && elen(M.edges[V(3, r)]) > 96)).map((r) => M.edges[V(3, r)]);
    for (let i = 0; i < nSites; i++) { e = i === 0 ? col[0] : take(); if (e) { e.narrow = { s0: mid(e) - 13, s1: mid(e) + 13, side: ch(0.5) ? 1 : -1, site: true }; if (e.kind === 'town') { e.limit = 30; e.temp = true; } } } }
  // School beside the collector road: 30 km/h on school days, zebra crossing
  { const e = M.edges[V(3, 2)]; e.school = true; e.limit = 30; e.zebra = Math.round(mid(e) + 6); }
  // A zebra crossing just round the corner (about 11 m after a junction): one must wait for pedestrians before turning in
  { const lights = [nid(1, 2), nid(3, 2)], c = shuf(M.edgeList.filter((e) => e.kind === 'town' && !e.oneway && !e.school && !e.narrow && !e.bus && !e.res && e.zebra == null && elen(e) > 95));
    for (const e of c) { const ends = ['a', 'b'].filter((k) => !lights.includes(e[k]) && inc(e[k]).length >= 3); if (ends.length) { e.zebraNear = ends[Math.floor(R() * ends.length)]; break; } } }
  // Hauptstraße: zebra crossing and a bus bay
  { const ms2 = shuf([0, 1, 2, 3, 4].map((l) => M.edges[H(l, 2)]).filter((e) => elen(e) > 104)); if (ms2[0]) ms2[0].zebra = Math.round(mid(ms2[0]) + 4); if (ms2[1]) ms2[1].bus = { s: Math.round(mid(ms2[1])), side: 1 }; }
  // Fahrradstraße from the north quarter down to the Hauptstraße (it ends at a STOP sign there)
  const fs = M.edges[V(ch(0.5) ? 2 : 4, 1)]; fs.bikeStreet = true;
  for (const e of M.edgeList) if (e.sw) e.pk = e.kind === 'zone' ? rr(0.12, 0.7) : rr(0.1, 0.4);
  { const m = mid(startE); startE.bay = { s0: m - 10, s1: m + 10, side: 1 }; START.edge = startE.id; START.s = m; }
  { const s0 = mid(parkE) - 10; parkE.bay = { s0, s1: s0 + 20, side: ch(0.5) ? 1 : -1, gap: { cars: [s0 + 4, s0 + 15.1], s0: s0 + 6.15, s1: s0 + 12.95 } }; }
  M.role = { start: startE.id, park: parkE.id, gb: gbE.id, siren: 'l2', sirenDir: 1 };
  // Speed limits with a condition plate, valid only while the condition holds (limitNow): 70 "bei Nässe" on a country
  // road, 30 "22-6 h" (noise protection, at night) on a stretch of the Hauptstraße. Own random source: the town stays the same.
  { const C = mulberry32((seed * 97 + 3) | 0), hs = [0, 1, 2, 3, 4].map((l) => M.edges[H(l, 2)]).filter((e) => e && !e.school && !e.bus && e.zebra == null && !e.narrow && elen(e) > 104);
    M.edges.l2.cond = { v: 70, when: 'wet' };
    if (hs.length) hs[Math.floor(C() * hs.length)].cond = { v: 30, when: 'night' }; }

  // Right of way at every other junction follows from the rank of the roads that meet there
  const rank = (e) => (e.kind === 'main' ? 3 : e.kind === 'zone' ? (e.vb ? 0 : 1) : 2);
  for (const n of Object.values(M.nodes)) {
    if (n.type) continue; const es = inc(n.id); if (es.length < 3) continue;
    const top = Math.max(...es.map(rank)), T = es.filter((e) => rank(e) === top);
    if (top === 1 && T.length === es.length) continue;          // rechts vor links
    if (T.length < 2) continue;
    const dir = (e) => { const o = M.nodes[e.a === n.id ? e.b : e.a], q = e.shape.length ? e.shape[e.a === n.id ? 0 : e.shape.length - 1] : o, L = hyp(q.x - n.x, q.z - n.z); return { x: (q.x - n.x) / L, z: (q.z - n.z) / L }; };
    let best = null, bd = 2;
    for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) { const a = dir(T[i]), b = dir(T[j]), d = a.x * b.x + a.z * b.z; if (d < bd) { bd = d; best = [T[i].id, T[j].id]; } }
    n.type = 'prio'; n.prio = best; if (bd > -0.7) n.bend = true;
  }
  // STOP signs: the Fahrradstraße at the Hauptstraße, sometimes one more side street
  { const stopAt = (e) => { for (const id of [e.a, e.b]) { const n = M.nodes[id]; if (n.type === 'prio' && !n.quiet && !n.prio.includes(e.id) && inc(id).some((o) => o.kind === 'main') && !(e.oneway && e.a === id)) n.stop = (n.stop || []).concat([e.id]); } };
    stopAt(fs); if (ch(0.5)) { const c = shuf(M.edgeList.filter((e) => e.kind === 'zone' && /^v[024]2$/.test(e.id))); if (c[0]) stopAt(c[0]); } }
  // Grünpfeil (green arrow plate, Zeichen 720) on one approach to a signalised junction
  { const n = M.nodes[nid(ch(0.5) ? 3 : 1, 2)], c = inc(n.id).filter((e) => e.kind !== 'main' && !(e.oneway && e.a === n.id)); if (c.length) n.gp = shuf(c)[0].id; }
  // Green right-turn arrow heads (Zeichen 721 signal) on the side-road approaches of the arrow junctions, but never together with a Grünpfeil plate
  for (const id of [nid(1, 2), nid(3, 2)]) { const n = M.nodes[id]; n.rarr = inc(id).filter((e) => e.kind !== 'main' && !(e.oneway && e.a === id) && e.id !== n.gp).map((e) => e.id); }
  M.info = { mir, cols: lx.map(Math.round), rows: rz.map(Math.round), rt };
  return mapConnected();
}
// Can every lane reach every other lane? (keeps one-way streets from creating traps)
export function mapConnected() {
  const M = MAP, inc = {}, ok = (e) => e.kind !== 'ramp' && !e.dead;
  for (const e of M.edgeList) { (inc[e.a] = inc[e.a] || []).push(e); (inc[e.b] = inc[e.b] || []).push(e); }
  const st = [], fwd = {}, rev = {};
  for (const e of M.edgeList) if (ok(e)) { st.push(e.id + '>'); if (!e.oneway) st.push(e.id + '<'); }
  for (const s of st) {
    const e = M.edges[s.slice(0, -1)], f = s.endsWith('>'), n = f ? e.b : e.a, out = fwd[s] = [];
    if (inc[n].length === 1) { if (!e.oneway) out.push(e.id + (f ? '<' : '>')); }
    else for (const o of inc[n]) if (o !== e && ok(o)) { if (o.a === n) out.push(o.id + '>'); else if (!o.oneway) out.push(o.id + '<'); }
    for (const t of out) (rev[t] = rev[t] || []).push(s);
  }
  const reach = (g) => { const seen = new Set([st[0]]), q = [st[0]]; while (q.length) for (const t of g[q.pop()] || []) if (!seen.has(t)) { seen.add(t); q.push(t); } return seen.size; };
  return reach(fwd) === st.length && reach(rev) === st.length;
}

export function buildMap() {
  const M = MAP; if (M.built && M.builtSeed === M.seed) return M;   // built once per town; a new seed builds anew
  // Generate; a seed whose first attempt fails a check gets a deterministic second try
  for (let at = 0; at < 30; at++) { if (generateMap(M.seed, at) && buildGraph() && genRoute(M.seed + at * 1000003)) { M.info.attempt = at; M.builtSeed = M.seed; break; } }
  return M;
}
export function buildGraph() {
  const M = MAP; M.built = true;
  const dot = (a, b) => a.x * b.x + a.z * b.z, cross = (a, b) => a.x * b.z - a.z * b.x;
  for (const e of M.edgeList) {
    e.na = M.nodes[e.a]; e.nb = M.nodes[e.b];
    e.poly = new Poly([e.na, ...e.shape, e.nb].map((p) => ({ x: p.x, z: p.z })));
    e.len = e.poly.len; e.cs = e.cs || 0; e.hw = e.oneway ? e.lw / 2 : e.lw + e.bike + e.cs / 2; e.tl = [null, null];
    e.na.arms.push({ e, end: 0 }); e.nb.arms.push({ e, end: 1 });
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const p of e.poly.p) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    e.bb = [x0 - 14, x1 + 14, z0 - 14, z1 + 14];
    // Comfortable speed through the tightest bend of this road
    let rmin = 1e9; const q = e.poly.p;
    for (let i = 1; i < q.length - 1; i++) {
      const a = hyp(q[i].x - q[i - 1].x, q[i].z - q[i - 1].z), b = hyp(q[i + 1].x - q[i].x, q[i + 1].z - q[i].z), c = hyp(q[i + 1].x - q[i - 1].x, q[i + 1].z - q[i - 1].z);
      const ar = Math.abs((q[i].x - q[i - 1].x) * (q[i + 1].z - q[i - 1].z) - (q[i].z - q[i - 1].z) * (q[i + 1].x - q[i - 1].x)) / 2;
      if (ar > 1e-6 && a > 2 && b > 2) rmin = Math.min(rmin, a * b * c / (4 * ar));
    }
    e.vcap = rmin < 400 ? Math.sqrt(2.5 * rmin) : 0;
  }
  M.nodeList = Object.values(M.nodes);
  for (const n of M.nodeList) {
    for (const a of n.arms) {
      const p = a.end === 0 ? a.e.poly.at(0) : a.e.poly.at(a.e.len); const sg = a.end === 0 ? 1 : -1;
      a.d = { x: p.dx * sg, z: p.dz * sg }; a.ang = Math.atan2(a.d.z, a.d.x); a.n = n;
      a.inIdx = a.end === 1 ? 0 : 1; a.outIdx = a.end === 0 ? 0 : 1;
      a.canIn = !a.e.oneway || a.end === 1; a.canOut = !a.e.oneway || a.end === 0;
    }
    n.arms.sort((a, b) => a.ang - b.ang);
    if (!n.type) n.type = n.arms.length === 1 ? 'portal' : n.arms.length === 2 ? 'pass' : 'rvl';
    n.prio = n.prio || []; n.stop = n.stop || [];
    n.armOf = {}; for (const a of n.arms) n.armOf[a.e.id] = a;
  }
  // How far each road is cut back from the junction centre (where the stop line sits)
  for (const n of M.nodeList) {
    n.rad = 0;
    for (const a of n.arms) {
      let t = 0;
      if (n.type === 'portal' || n.type === 'rampend' || n.type === 'deadend') t = 0;
      else if (n.type === 'roundabout') t = (n.rb || RB).trim;
      else {
        for (const o of n.arms) if (o !== a) { const sn = Math.abs(cross(a.d, o.d)); if (sn > 0.3) t = Math.max(t, o.e.hw / sn); }
        t = t === 0 ? 0.5 : t + (a.e.zone || a.e.vb ? 3.5 : 5);
      }
      a.trim = t; if (a.end === 0) a.e.trimA = t; else a.e.trimB = t; n.rad = Math.max(n.rad, t);
    }
  }
  for (const e of M.edgeList) if (e.zebraNear) e.zebra = Math.round(e.zebraNear === 'a' ? e.trimA + 11 : e.len - e.trimB - 11);
  for (const e of M.edgeList) {
    if (e.len - e.trimA - e.trimB < 6) return false;
    const core = e.poly.slice(e.trimA, e.len - e.trimB);
    e.core = core;
    if (e.oneway) e.lane = [core, null];
    else {
      e.lane = [core.offset(e.cs / 2 + e.lw / 2), core.reversed().offset(e.cs / 2 + e.lw / 2)];
      if (e.bike) e.blane = [core.offset(e.cs / 2 + e.lw + e.bike / 2), core.reversed().offset(e.cs / 2 + e.lw + e.bike / 2)];
    }
    if (e.narrow) {
      // Parked cars block one lane: that direction has to swing out onto the other half of the road
      const nw = e.narrow, bi = nw.side < 0 ? 1 : 0, d0 = nw.side * e.lw / 2, d1 = -nw.side * (nw.site && e.lw < 2.9 ? 1.3 : 1.0), pts = [];
      for (let q = e.trimA; q <= e.len - e.trimB + 0.01; q += 2) {
        let w = clamp((q - (nw.s0 - 10)) / 10, 0, 1) * clamp((nw.s1 + 10 - q) / 10, 0, 1); w = w * w * (3 - 2 * w);
        const p = e.poly.at(Math.min(q, e.len - e.trimB)), d = d0 + (d1 - d0) * w; pts.push({ x: p.x - p.dz * d, z: p.z + p.dx * d });
      }
      e.lane[bi] = new Poly(bi === 1 ? pts.reverse() : pts);
    }
  }
  // Paths through each junction
  for (const n of M.nodeList) {
    n.conns = []; n.connMap = {}; n.bconnMap = {}; n.cr = {};
    if (n.type === 'portal' || n.type === 'rampend' || n.type === 'deadend') continue;
    for (const ai of n.arms) if (ai.canIn) for (const ao of n.arms) if (ao !== ai && ao.canOut) {
      const c = makeConn(n, ai, ao, false); n.conns.push(c); (n.connMap[ai.e.id] = n.connMap[ai.e.id] || []).push(c);
      if (ai.e.bike && ao.e.bike && c.turn === 'straight') { const b = makeConn(n, ai, ao, true); n.conns.push(b); n.bconnMap[ai.e.id] = b; }
    }
    // Priority road: which way does the priority road go, seen from each priority arm? (abknickende Vorfahrt)
    if (n.type === 'prio') for (const c of n.conns) if (n.prio.includes(c.in.id)) {
      const f = { x: -c.ai.d.x, z: -c.ai.d.z }, th = (a) => Math.atan2(cross(f, a.d), dot(f, a.d)), other = n.armOf[n.prio.find((id) => id !== c.in.id)];
      c.pturn = c.ao === other ? 'follow' : th(c.ao) < th(other) ? 'left' : 'right';
    }
    // For each pair of paths: the stretch of path b that lies close to path a
    for (const a of n.conns) for (const b of n.conns) {
      if (a === b) continue;
      if (a.in === b.in && a.bike === b.bike) continue;
      const lim = a.bike || b.bike ? 1.7 : 2.3; let s0 = -1, s1 = -1;
      for (let s = 0; s <= b.poly.len; s += 0.5) {
        const p = b.poly.at(s); if (a.poly.project(p.x, p.z).dist < lim) { if (s0 < 0) s0 = s; s1 = s; }
      }
      if (s0 >= 0) n.cr[a.id + '|' + b.id] = [s0, s1];
    }
  }
  // Refuge islands on the centre strip beside a zebra crossing, where no left-turn lane needs the space
  for (const e of M.edgeList) {
    e.isl = []; if (!e.cs || e.zebra == null) continue;
    const T = (i) => (e.tl[i] ? e.tl[i].len + e.tl[i].taper + 3 : 0), lo = e.trimA + T(1), hi = e.len - e.trimB - T(0);
    for (const [a, b] of [[e.zebra - 7.5, e.zebra - 2.4], [e.zebra + 2.4, e.zebra + 7.5]]) if (a > lo && b < hi) e.isl.push([a, b]);
  }
  return true;

  function makeConn(n, ai, ao, bike) {
    const li = bike ? ai.e.blane[ai.inIdx] : ai.e.lane[ai.inIdx], lo = bike ? ao.e.blane[ao.outIdx] : ao.e.lane[ao.outIdx];
    const p0 = li.at(li.len), p1 = lo.at(0);
    const fa = { x: p0.dx, z: p0.dz }, fo = { x: p1.dx, z: p1.dz };
    const dt = dot(fa, fo), cr = cross(fa, fo);
    const turn = dt > 0.8 ? 'straight' : cr > 0 ? 'right' : 'left';
    let pts, vmax = Infinity, appr = null;
    if (turn === 'left' && n.arrows && ai.e.cs && !bike) {
      // Left-turn lane on the centre strip: the approach path leaves the through lane over a taper
      appr = ai.appr || (ai.appr = mkAppr(ai.e, ai.inIdx)); const q = appr.at(appr.len); p0.x = q.x; p0.z = q.z;
    }
    if (n.type === 'roundabout') { pts = rbPath(n, ai, ao, p0, p1); vmax = n.rb ? 4.6 : 6; }
    else {
      const X = lineX(p0, fa, p1, fo);
      if (Math.abs(cr) > 0.15 && X && X.t > 0.2 && X.u < -0.2) pts = bezQ(p0, X, p1, 14);
      else { const k = hyp(p1.x - p0.x, p1.z - p0.z) * 0.4; pts = bezC(p0, { x: p0.x + fa.x * k, z: p0.z + fa.z * k }, { x: p1.x - fo.x * k, z: p1.z - fo.z * k }, p1, 12); }
      const th = Math.acos(clamp(dt, -1, 1));
      if (th > 0.2) { const R = hyp(p1.x - p0.x, p1.z - p0.z) / (2 * Math.sin(th / 2)); vmax = clamp(Math.sqrt(2.2 * R), 4, 14); }
    }
    return { id: (bike ? 'b:' : '') + ai.e.id + '>' + ao.e.id, node: n, in: ai.e, out: ao.e, ai, ao, inIdx: ai.inIdx, outIdx: ao.outIdx, poly: new Poly(pts), turn, vmax, bike, appr };
  }
  function mkAppr(e, idx) {
    const ln = e.lane[idx], L = ln.len, TL = Math.min(34, L * 0.3), TP = 16, d = e.cs / 2 + e.lw / 2, pts = [];
    for (let q = 0; ; q += 2) { const s2 = Math.min(q, L), p = ln.at(s2); let w = clamp((s2 - (L - TL - TP)) / TP, 0, 1); w = w * w * (3 - 2 * w); pts.push({ x: p.x + p.dz * d * w, z: p.z - p.dx * d * w }); if (q >= L) break; }
    e.tl[idx] = { len: TL, taper: TP };
    return new Poly(pts);
  }
  // Roundabout path: enter, circulate with the island on the left, exit.
  function rbPath(n, ai, ao, p0, p1) {
    const Q = n.rb || RB, th0 = ai.ang - Q.delta, th1 = ao.ang + Q.delta;
    let sweep = (th0 - th1) % TAU; if (sweep < 0) sweep += TAU;
    const ring = (th) => ({ x: n.x + Q.rc * Math.cos(th), z: n.z + Q.rc * Math.sin(th) });
    const tan = (th) => ({ x: Math.sin(th), z: -Math.cos(th) });
    const Ein = ring(th0), Eout = ring(th1);
    const c0 = lineX(p0, { x: p0.dx, z: p0.dz }, Ein, tan(th0)) || { x: (p0.x + Ein.x) / 2, z: (p0.z + Ein.z) / 2 };
    const c1 = lineX(Eout, tan(th1), p1, { x: p1.dx, z: p1.dz }) || { x: (p1.x + Eout.x) / 2, z: (p1.z + Eout.z) / 2 };
    const pts = bezQ(p0, c0, Ein, 8);
    const k = Math.max(2, Math.ceil(sweep / 0.12));
    for (let i = 1; i < k; i++) pts.push(ring(th0 - sweep * i / k));
    return pts.concat(bezQ(Eout, c1, p1, 8));
  }
}

// ---------- sites for the Grundfahraufgaben at a junction ----------
// "Umkehren" and "Rückwärtsfahren nach rechts um eine Ecke" need a quiet junction in the Tempo-30 quarter (rechts vor
// links), approached on street A, with B straight on and a side street S on the right: the car passes S, stops on B and
// reverses round the corner into S. Returns [{ node, A, ai, B, S }] (ai: A's lane index towards the junction).
const quietStreet = (e) => e.kind === 'zone' && !e.oneway && !e.dbl && !e.narrow && !e.vb && !e.bikeStreet && !e.school && !e.bus && !e.bay && !e.res && !e.dead && !e.noAI && e.zebra == null && !e.zebraNear && e.rail == null && !!e.sw;
export function cornerSites(M = MAP) {
  const out = [];
  for (const n of M.nodeList) {
    if (n.type !== 'rvl') continue;
    for (const arm of n.arms) {
      const A = arm.e; if (!arm.canIn || !quietStreet(A) || A.core.len < 70) continue;
      const cs = (n.connMap[A.id] || []).filter((c) => !c.bike), go = cs.find((c) => c.turn === 'straight'), right = cs.find((c) => c.turn === 'right');
      if (!go || !right) continue;
      const B = go.out, S = right.out, fromS = (n.connMap[S.id] || []).filter((c) => !c.bike);
      if (!quietStreet(B) || !quietStreet(S) || B.core.len < 40 || S.core.len < 40) continue;
      if (!fromS.some((c) => c.out === B && c.turn === 'right') || !fromS.some((c) => c.out === A && c.turn === 'left')) continue;
      out.push({ node: n.id, A: A.id, ai: A.nb === n ? 0 : 1, B: B.id, S: S.id });
    }
  }
  return out;
}

// The Grundfahraufgaben of one exam, as in FeV Anlage 7 (class B): one of "reversing round a corner to the right" and
// "reverse parallel parking", and two of "turning round", "emergency stop" (and "bay parking"). The first one ends the
// drive; the other two come on the way. R: the route's random source; sites: from cornerSites().
export function pickBasicTasks(R, sites) {
  const last = sites.length && R() < 0.5 ? 'rev' : 'park';
  const pool = ['gb'];
  if (sites.length > (last === 'rev' ? 1 : 0)) pool.push('turn');
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
  return { mid: pool.slice(0, 2), last };
}

// ---------- exam route ----------
// A list of steps {node, out, task} that visits the mandatory exam elements in an order that
// depends on the seed: Tempo-30 quarter (rechts vor links, one-way street, verkehrsberuhigter
// Bereich), Vorfahrtstraße with STOP sign, traffic lights, roundabout, level crossing, Landstraße,
// Autobahn, back to town, emergency stop and reverse parking at the end.
export function genRoute(seed) {
  const M = MAP, R = mulberry32((seed * 31337 + 7) | 0), noise = {}, uses = {}, eN = (e, i) => (i === 0 ? e.nb : e.na);
  for (const e of M.edgeList) noise[e.id] = R();
  const key = (e, i) => e.id + '|' + i;
  const path = (from, goal) => {
    const k0 = key(from.e, from.i), dist = new Map([[k0, 0]]), prev = new Map(), open = [{ e: from.e, i: from.i, d: 0 }];
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (open[k].d < open[bi].d) bi = k;
      const s = open.splice(bi, 1)[0], sk = key(s.e, s.i); if (s.d > dist.get(sk)) continue;
      if (sk !== k0 && goal(s.e, s.i)) { const steps = []; let k = sk; while (prev.has(k)) { const p = prev.get(k); steps.unshift(p.step); k = p.from; } return { steps, end: { e: s.e, i: s.i }, cost: s.d }; }
      const n = eN(s.e, s.i);
      const push = (e, i, step, cost) => { const k = key(e, i), d = s.d + cost; if (!(dist.get(k) <= d)) { dist.set(k, d); prev.set(k, { from: sk, step }); open.push({ e, i, d }); } };
      if (n.id === 'RE1') { push(M.edges.r2, 0, { node: 'RE1', out: 'r2', ab: true }, 70); continue; }
      for (const c of n.connMap[s.e.id] || []) {
        const on = eN(c.out, c.outIdx); if (c.out.dead || on.type === 'portal' || on.type === 'deadend') continue;
        if (c.turn !== 'straight' && n.type !== 'pass' && s.e.core.len < 36) continue;   // too short to signal a turn properly
        push(c.out, c.outIdx, { node: n.id, out: c.out.id }, c.out.len / (Math.min(c.out.limit, 100) / 4.5) * (0.85 + 0.3 * noise[c.out.id]) + (uses[c.out.id] || 0) * 60 + (c.turn === 'straight' ? 2 : 6));
      }
    }
    return null;
  };
  const edgeGoal = (id, i) => (e, k) => e.id === id && (i == null || k === i);
  const pos = (e) => e.poly.at(e.len / 2), shuf = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
  // Things worth driving past, each as one or two goals
  const must = [], opt = [], E = M.edgeList, one = (list) => (list.length ? list[Math.floor(R() * list.length)] : null);
  const add = (arr, tag, e, i, e2, i2) => { if (e) arr.push({ tag, goals: e2 ? [edgeGoal(e.id, i), edgeGoal(e2.id, i2)] : [edgeGoal(e.id, i)], at: pos(e) }); };
  // the nearest one of its kind is taken, wherever the car happens to be at that point of the route
  must.push({ tag: 'stop', goals: [(e, i) => eN(e, i).stop.includes(e.id)] });
  must.push({ tag: 'oneway', goals: [(e) => !!e.oneway && e.kind === 'zone' && !e.dbl] });
  if (E.some((e) => e.vb)) must.push({ tag: 'vb', goals: [(e) => !!e.vb] });
  { // left turn from the left-turn lane at arrow signals (Einordnen, lane change with shoulder check)
    const cs = []; for (const n of M.nodeList) if (n.arrows) for (const c of n.conns) if (c.appr && !c.out.oneway && c.in.core.len > 80) cs.push(c);
    const c = one(cs); if (c) must.push({ tag: 'turnlane', goals: [edgeGoal(c.in.id, c.inIdx), edgeGoal(c.out.id, c.outIdx)] }); }
  add(opt, 'median', one(E.filter((e) => e.dbl && e.core.len > 60)), 0);
  for (const e of E) if (e.narrow) add(opt, e.narrow.site ? 'site' : e.narrow.van ? 'van' : 'narrow', e, e.narrow.side < 0 ? 1 : 0);
  add(opt, 'bikeStreet', one(E.filter((e) => e.bikeStreet)));
  must.push({ tag: 'school', goals: [(e) => !!e.school] });
  { // zebra crossing right after a turn
    const ze = E.find((e) => e.zebraNear); if (ze) { const n = ze.zebraNear === 'a' ? ze.na : ze.nb, idx = n === ze.na ? 0 : 1;
      const cs = n.conns.filter((c) => c.out === ze && c.outIdx === idx && !c.bike && (c.turn !== 'straight' || n.type === 'roundabout') && c.in.core.len >= 36 && !c.in.dead);
      const c = one(cs); if (c) must.push({ tag: 'zebraTurn', goals: [edgeGoal(c.in.id, c.inIdx), edgeGoal(ze.id, idx)] }); } }
  add(opt, 'zebra', one(E.filter((e) => e.zebra != null && e.kind === 'main')));
  add(opt, 'bus', one(E.filter((e) => e.bus)), 0);
  { const n = M.nodeList.find((m) => m.rb); if (n) { const a = shuf(n.arms.slice()); add(opt, 'mini', a[0].e, a[0].inIdx, a[1].e, a[1].outIdx); } }
  { const n = M.nodeList.find((m) => m.bend); if (n) { const a = n.armOf[n.prio[0]], b = n.armOf[n.prio[1]], f = R() < 0.5; add(opt, 'bend', (f ? a : b).e, (f ? a : b).inIdx, (f ? b : a).e, (f ? b : a).outIdx); } }
  { const n = M.nodeList.find((m) => m.type === 'light' && m.sigOff); if (n) { const a = n.arms.find((q) => q.e.kind !== 'main' && q.canIn); if (a) add(opt, 'light2', a.e, a.inIdx); } }
  shuf(opt);
  const n1 = M.edges.n1, b2 = M.edges.v31, park = M.edges[M.role.park], gb = M.edges[M.role.gb];
  // the Grundfahraufgaben, each junction task at its own junction
  // (the junctions nearest the emergency-stop street, where the drive ends, keep the route short)
  const gp = pos(gb), sd = (q) => hyp(M.nodes[q.node].x - gp.x, M.nodes[q.node].z - gp.z) * (0.8 + 0.4 * R());
  const sites = cornerSites(M).map((q) => [sd(q), q]).sort((a, b) => a[0] - b[0]).map((x) => x[1]), tasks = pickBasicTasks(R, sites), siteFor = { turn: null, rev: null };
  for (const t of ['rev', 'turn']) if (t === tasks.last || tasks.mid.includes(t)) siteFor[t] = sites.find((q) => q !== siteFor.rev && q !== siteFor.turn && (!siteFor.rev || q.node !== siteFor.rev.node)) || null;
  // turning round comes wherever it fits best on the way (like the other mandatory items); it is run by build()
  const turnSite = siteFor.turn; if (turnSite) must.push({ tag: 'turn', goals: [edgeGoal(turnSite.A, turnSite.ai)], run: (corner) => corner('turn', turnSite) });
  // Try every way of putting the mandatory items before or after the Autobahn loop and keep the shortest;
  // then add optional sights one at a time while the drive stays within about 13 minutes.
  const build = (A0, C0) => {
    for (const k in uses) delete uses[k];
    const A = A0.slice(), C = C0.slice(); let cur = { e: M.edges[START.edge], i: 0 }; const steps = [], tags = []; let fail = false;
    const go = (goal, task, site) => {
      if (fail) return; if (goal(cur.e, cur.i) && !task) return;
      const p = path(cur, goal); if (!p) { fail = true; return; }
      for (const st of p.steps) { uses[st.out] = (uses[st.out] || 0) + 1; steps.push(st); }
      if (task) steps[steps.length - 1].task = task; if (site) steps[steps.length - 1].site = site; cur = p.end;
    };
    // a junction task starts on the way into street A; after turning round the car drives back along A
    const corner = (task, q) => {
      go(edgeGoal(q.A, q.ai), task, q); if (fail || task !== 'turn') return;
      steps.push({ node: q.node, out: q.A, back: true }); uses[q.A] = (uses[q.A] || 0) + 1; cur = { e: M.edges[q.A], i: 1 - q.ai };
    };
    const phase = (list) => { while (list.length && !fail) { let bi = 0, bc = 1e9; list.forEach((it, k) => { const p = it.goals[0](cur.e, cur.i) ? { cost: 0 } : path(cur, it.goals[0]); if (p && p.cost < bc) { bc = p.cost; bi = k; } }); const it = list.splice(bi, 1)[0]; if (it.run) it.run(corner); else { for (const g of it.goals) go(g); tags.push(it.tag); } } };
    phase(A);
    go(edgeGoal(b2.id, 1)); go(edgeGoal(n1.id, 0)); go(edgeGoal('r1', 0)); go(edgeGoal(M.role.siren, M.role.sirenDir)); go(edgeGoal(n1.id, 1));
    phase(C);
    if (tasks.mid.includes('gb')) go(edgeGoal(gb.id), 'gb');
    if (tasks.last === 'rev') corner('rev', siteFor.rev); else go(edgeGoal(park.id), 'last');
    if (fail) return null;
    let t = 0, len = 0, rep = 0; const dr = {}; for (const st of steps) { const e = M.edges[st.out], L = e.len, dt = L / (Math.min(e.limit, 110) / 3.6 * (e.limit > 50 ? 0.9 : 0.72)); len += L + (st.ab ? 1800 : 0); t += dt + (st.ab ? 62 : 5); if (dr[st.out] && e.kind !== 'land' && !st.ab) rep += dt + 5; dr[st.out] = 1; }
    return { steps, tags, t, len, rep, score: t + rep * 4, side: cur.i === 0 ? 1 : -1 };
  };
  let best = null, bA = [], bC = [];
  for (let m = 0; m < 1 << must.length; m++) { const A = must.filter((q, k) => m >> k & 1), C = must.filter((q, k) => !(m >> k & 1)), r = build(A, C); if (r && (!best || r.score < best.score)) { best = r; bA = A; bC = C; } }
  if (!best) return false;
  for (const it of opt) { if (best.t > 11.5 * 60) break; const f = R() < 0.5, r = build(f ? bA.concat([it]) : bA, f ? bC : bC.concat([it])); if (r && r.t < 13 * 60 && r.rep <= best.rep + 20) { best = r; if (f) bA = bA.concat([it]); else bC = bC.concat([it]); } }
  if (tasks.last === 'park') park.bay.side = best.side;   // the parking gap is on the right of the direction the route arrives from
  M.role.sites = [siteFor.turn, siteFor.rev].filter(Boolean);   // kept free of parked cars (sim/traffic.js)
  M.route = best.steps; M.info.route = { min: +(best.t / 60).toFixed(1), km: +(best.len / 1000).toFixed(1), tags: best.tags.concat(['lights', 'roundabout', 'rail', 'landstrasse', 'autobahn'], tasks.mid.filter((t) => t === 'gb' || siteFor[t]), [tasks.last]) };
  return true;
}

// Signal state for traffic approaching node n on edge: 'g', 'y', 'r' or 'ry' (red+yellow).
// With arrow signals (n.arrows) the left-turn lane of the main road has its own protected phase:
// A main road straight/right, B main road left arrows, C side roads (left turners there give way to oncoming).
export function sigState(n, edgeId, t, turn) {
  if (n.arrows) {
    const tt = (((t + (n.sigOff || 0)) % 48) + 48) % 48, ph = (a, g, y) => (tt >= a - 1 && tt < a ? 'ry' : tt >= a && tt < g ? 'g' : tt >= g && tt < y ? 'y' : 'r');
    if (!n.groups[0].includes(edgeId)) {
      // side roads: right turners with their own green arrow head (n.rarr) may already go while the main road's left turners have their arrow
      if (turn === 'right' && n.rarr && n.rarr.includes(edgeId)) { const b = ph(21, 28, 31); if (b !== 'r') return b; }
      return ph(33, 44, 47);
    }
    return turn === 'left' && n.armOf[edgeId] && n.armOf[edgeId].appr ? ph(21, 28, 31) : ph(1, 16, 19);
  }
  const tt = (((t + (n.sigOff || 0)) % SIG.cycle) + SIG.cycle) % SIG.cycle;
  if (n.groups[0].includes(edgeId)) return tt < 18 ? 'g' : tt < 21 ? 'y' : tt < 39 ? 'r' : 'ry';
  return tt < 21.5 ? 'r' : tt < 22.5 ? 'ry' : tt < 35.5 ? 'g' : tt < 38.5 ? 'y' : 'r';
}

// Does a vehicle on junction path a have to give way to one on path b?
export function yieldsTo(a, b) {
  const n = a.node;
  if (a.in === b.in) return !!b.bike && !a.bike && a.turn === 'right';
  if (!n.cr[a.id + '|' + b.id]) return false;
  if (n.type === 'roundabout' || n.type === 'pass') return false;
  const fa = { x: -a.ai.d.x, z: -a.ai.d.z }, db = b.ai.d;
  const fromRight = db.x * -fa.z + db.z * fa.x > 0.5;
  const oncoming = db.x * fa.x + db.z * fa.z > 0.7;
  const leftRule = a.turn === 'left' && oncoming && b.turn !== 'left';
  if (n.type === 'light') {
    const g = n.groups[0].includes(a.in.id); if (g !== n.groups[0].includes(b.in.id)) return false;
    // arrow signals: the main road's left turners have their own phase and meet no oncoming traffic
    if (n.arrows && g) return false;
    return leftRule;   // full green: left turners give way to oncoming traffic (bedingt verträglich)
  }
  if (n.type === 'prio') {
    const pa = n.prio.includes(a.in.id), pb = n.prio.includes(b.in.id);
    if (pb && !pa) return true; if (pa && !pb) return false;
    // Both on the priority road: whoever leaves it across the other's path (to the "left" of its course) waits
    if (pa) return a.pturn === 'left' && b.pturn !== 'left';
    // Both waiting on side roads: rechts vor links between them, and left turners give way to oncoming
    return fromRight || leftRule;
  }
  return fromRight || leftRule;
}

// Which road is the point on? Returns nearest edge with arc length s and signed offset d.
export function locate(x, z) {
  let best = null;
  for (const e of MAP.edgeList) {
    const b = e.bb; if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) continue;
    const pr = e.poly.project(x, z);
    if (!best || pr.dist - e.hw < best.dist - best.e.hw) best = { e, s: pr.s, d: pr.d, dist: pr.dist };
  }
  return best;
}

// May a post, lamp, tree or other prop stand at the kerb of edge e at arc length s on side sd
// (1 = right of the edge's a→b direction, as e.bay.side and e.bus.side)? Not in a parking bay (the exam's
// start and parking bays), not at a bus stop, not at a zebra crossing, with margin m metres either side.
export function kerbFree(e, s, sd, m) {
  m = m == null ? 2 : m; const b = e.bay;
  if (b && sd === b.side && s > b.s0 - m && s < b.s1 + m) return false;
  if (e.bus && sd === e.bus.side && Math.abs(s - e.bus.s) < 18 + m) return false;
  if (e.zebra != null && Math.abs(s - e.zebra) < 4 + m) return false;
  return true;
}

// The speed limit on edge e right now. A limit sign with a condition plate (e.cond = { v, when }) applies only while
// the condition holds: 'wet' (Zusatzzeichen "bei Nässe") on a wet road, 'night' ("22-6 h") at night. env: SIM.env.
export const condHolds = (when, env) => !!env && ((when === 'wet' && !!env.wet) || (when === 'night' && env.time === 'nacht'));
export function limitNow(e, env) { return e.cond && condHolds(e.cond.when, env) ? Math.min(e.limit, e.cond.v) : e.limit; }

// Most likely junction path for a vehicle entering node n from edge e with the given indicator.
export function guessConn(n, e, ind) {
  const list = n.connMap[e.id]; if (!list || !list.length) return null;
  const want = ind < 0 ? 'left' : ind > 0 ? 'right' : 'straight';
  return list.find((c) => c.turn === want) || list.find((c) => c.turn === 'straight') || list[0];
}
