import { featureOrder, featureRng } from './world-format.js';
import { applyPaintLayout } from './road-paint.js';
import { readAdvisory } from './cycle-lanes.js';
import { applyStreetFacts, placeMappedStops } from './activities.js';
import { Poly, RNG, TAU, addAll, bezC, bezQ, clamp, hyp, lineX, ms, mulberry32, textHash, wrapPi } from './util.js';
import { SIM } from './state.js';
import { TOWNS } from '../data/towns.js';
import { CITY_BY_ID } from '../data/cities.js';
import { cornerFits, planKerbs } from './kerbs.js';
import { JUNCTION_FIELDS, STREET_FIELDS, WAY_FIELDS, withFields } from './fields.js';
import { COUNTRY_AUTOBAHN, CW, noCarriageway, useCarriageway } from './carriageway.js';
import { realAutobahn } from './autobahn.js';
import { closeMappedTurns, closeTraps } from './closures.js';
import { levelAt, levelProfiles } from './levels.js';
import { alignMotorways, middleOfLanes, placeBarriers } from './motorway.js';
import { placeBoxes, straightestPlace } from './bays.js';
import { completeTasks } from './exam-tasks.js';
import { autobahnSeconds, planExam, roadSeconds } from './exam-route.js';
import { OpenList } from './open-list.js';
import { CAR, roomAtForks } from './forks.js';
import { junctionsOf } from './starts.js';
import { giveRingsTheWay } from './roundabouts.js';
import { markSignalCrossings } from './signal-crossings.js';
import { markSolids, openForWays, sizesOf } from './road-lines.js';
import { gridAdd, gridAddBox, gridAt, gridBox, gridNear, makeGrid, mapGrids } from './grid.js';

export const TOWN_STYLES = {
  klein: { de: 'Kleinstadt', en: 'Small town', parked: 1 },
  alt: { de: 'Altstadt', en: 'Old town', parked: 1.35 },
  dorf: { de: 'Dorf', en: 'Village', parked: 0.45 },
  vorstadt: { de: 'Vorstadt', en: 'Suburb', parked: 0.7 },
};
export function townStyle(seed, choice) {
  const ids = Object.keys(TOWN_STYLES);
  return ids.includes(choice) ? choice : ids[(Math.imul(seed | 0, 2654435761) >>> 0) % ids.length];
}

export const KIND = {
  zone: { lw: 2.75, bike: 0, sw: 2.0, limit: 30, town: true, zone: true },
  town: { lw: 3.0, bike: 0, sw: 2.0, limit: 50, town: true, center: true },
  main: { lw: 3.25, bike: 1.85, sw: 2.2, limit: 50, town: true, center: true, cs: 3.25 },
  land: { lw: 3.5, bike: 0, sw: 0, limit: 100, town: false, center: true, edgeLine: true },
  ramp: { lw: 4.5, bike: 0, sw: 0, limit: 100, town: false, oneway: true, edgeLine: true, noAI: true },
  motorway: { lw: 3.75, bike: 0, sw: 0, limit: 130, town: false, oneway: true, edgeLine: true, noAI: true },
};
export const CITY = {
  region: 3000,
  picks: 1500,
  turns: { left: 0.5, right: 0.35, ahead: 0.15 },
  areaReach: 2750,
  examReach: 4500,
  lightReach: 1500,
  leadsOn: 40,
  lineUp: { left: 36, right: 5 },
  lotReach: 60,
  graphs: {},
  facts: {},
};
export const cityGraphUrl = (id) =>
  import.meta.env?.DEV &&
  (MAP.district === id || (CITY_BY_ID[id] && new URLSearchParams(location.search).get('generated') === '1'))
    ? `dev/generated/${id}/graph.json`
    : `towns/${id}/v${CITY_BY_ID[id]?.version || 1}/graph.json`;
export const WHOLE_CITY_STREETS = 12000;
export function wholeCity({ id, edges }) {
  if (edges.length > WHOLE_CITY_STREETS)
    throw new Error(
      `${id} has ${edges.length} streets, a whole city at most ${WHOLE_CITY_STREETS}: split it with tools/split_world.js and open it with ?world=`,
    );
}
export function setCityGraph(T, facts = null) {
  CITY.graphs[T.id] = T;
  CITY.facts[T.id] = facts;
}
export const cityFacts = () => (MAP.world ? MAP.world.facts : CITY.facts[MAP.town] || null);
export const RB = { island: 6, rc: 9.5, outer: 13, trim: 17, delta: 0.5 };
const RBM = { island: 3.0, rc: 6.7, outer: 9.8, trim: 13.5, delta: 0.55, mini: true };
const SIG = { cycle: 40, arrows: 48, pair: 52, extra: 17, near: 25, blocked: 30 };
const CLASH = { metres: 0.6, oncoming: -0.5, mostGroups: 5 };
const HAIRPIN = 1.5;
const TURN_BACK = { facing: -0.65, beside: 3 };

export const MAP = {
  world: null,
  nodes: {},
  edges: {},
  edgeList: [],
  nodeList: [],
  built: false,
  seed: 1,
  role: {},
  parks: [],
  route: [],
  turnBans: [],
  trained: [],
  info: {},
  drives: [],
};
export const START = { edge: null, s: 0 };
const styleChoice = () => (MAP.styleChoice !== undefined ? MAP.styleChoice : SIM.opt && SIM.opt.townStyle);
export const CITY_TOWN = 'offenbach';
export const REAL_TOWNS = TOWNS.map((t) => ({ id: t.id, de: t.de, en: t.en, centre: t.centre }));

export function townFromSearch(search) {
  const id = ((search || '').match(/[?&]town=([a-z0-9-]+)/) || [])[1];
  if (TOWNS.some((t) => t.id === id) || (id && CITY_BY_ID[id])) return id;
  return /[?&]seed=\d/.test(search || '') ? 'auto' : null;
}
export function realTown() {
  const id = MAP.town || (SIM.opt && SIM.opt.town);
  if (MAP.city && MAP.world?.id === id) return MAP.world.graph;
  if (MAP.city && CITY.graphs[id]) return CITY.graphs[id];
  return TOWNS.find((t) => t.id === id) || null;
}
export function driveDice(salt, mode) {
  const another = mode === 'free' ? Math.floor(RNG() * 1e9) : 0;
  return mulberry32((MAP.seed * 7919 + textHash(realTown()?.id || '') + salt + another) | 0);
}
export function cityFromSearch(search) {
  return /[?&]city=1\b/.test(search || '');
}

export function defaultToCity(search, opt) {
  if (townFromSearch(search)) return;
  if (opt.city && opt.town && CITY_BY_ID[opt.town]) return;
  opt.town = CITY_TOWN;
  opt.city = true;
}

export function pinTown(search, opt) {
  MAP.seed = seedFromSearch(search);
  const fromUrl = townFromSearch(search);
  MAP.town = fromUrl || opt.town || 'auto';
  const reg = CITY_BY_ID[MAP.town];
  MAP.city =
    (fromUrl ? cityFromSearch(search) || reg?.profile === 'district' : !!opt.city && Boolean(reg)) &&
    MAP.town !== 'auto';
  MAP.cityOnly = MAP.city && (reg?.profile === 'district' || (!!fromUrl && !/[?&]route=exam\b/.test(search || '')));
  MAP.styleChoice = opt.townStyle || 'auto';
}

function seedFromSearch(search) {
  const s = +(((search || '').match(/[?&]seed=(\d+)/) || [])[1] || 0);
  return s > 0 ? s : 1 + Math.floor(Math.random() * 99998);
}

function generateMap(seed, attempt) {
  const M = MAP;
  useCarriageway(COUNTRY_AUTOBAHN);
  M.world = null;
  M.nodes = {};
  M.edges = {};
  M.edgeList = [];
  M.nodeList = [];
  M.built = false;
  M.parks = [];
  M.role = {};
  M.route = [];
  M.turnBans = [];
  M.trained = [];
  M.info = {};
  const R = mulberry32((seed * 7919 + (attempt || 0) * 104729 + 13) | 0);
  const rr = (a, b) => a + (b - a) * R();
  const ch = (p) => R() < p;
  const shuf = (a) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(R() * (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  };
  const N = (id, x, z, o) => (M.nodes[id] = withFields(JUNCTION_FIELDS, { id, x, z, arms: [], ...o }));
  const E = (id, a, b, kind, o) => {
    const e = withFields(STREET_FIELDS, { id, a, b, kind, shape: [], ...KIND[kind], ...o });
    M.edges[id] = e;
    M.edgeList.push(e);
    return e;
  };
  const del = (id) => {
    M.edgeList.splice(M.edgeList.indexOf(M.edges[id]), 1);
    delete M.edges[id];
  };
  const inc = (nid) => M.edgeList.filter((e) => e.a === nid || e.b === nid);
  const elen = (e) => hyp(M.nodes[e.a].x - M.nodes[e.b].x, M.nodes[e.a].z - M.nodes[e.b].z);
  const real = realTown();
  if (real) return realLayout(real, seed, { R, rr, ch, shuf, N, E, inc, attempt }) && mapConnected();

  const mir = ch(0.5) ? -1 : 1;
  const Xb = Math.round(rr(125, 185));
  const gaps = [0, 0, 0, 0, 0].map(() => rr(108, 148));
  gaps[Math.floor(R() * 3)] = rr(140, 156);
  const lx = [];
  lx[3] = Xb;
  for (let l = 2; l >= 0; l--) lx[l] = lx[l + 1] - mir * gaps[l];
  lx[4] = Xb + mir * gaps[3];
  lx[5] = lx[4] + mir * gaps[4];
  const rz = [-300, -160 + rr(-10, 10), 0];
  const rt = ['n', 'ring', 'main'];
  {
    let z = 0;
    const med = ch(0.85) ? 1 + Math.floor(R() * 2) : -1;
    for (let k = 0; k < 4; k++) {
      z += rr(92, 122);
      if (k === med) {
        rz.push(z);
        rt.push('mN');
        z += 23;
        rz.push(z);
        rt.push('mS');
      } else {
        rz.push(z);
        rt.push('z');
      }
    }
  }
  const NR = rz.length;
  const nid = (l, r) => 'K' + l + r;
  const H = (l, r) => 'h' + l + r;
  const V = (l, r) => 'v' + l + r;
  const need = (l, r) => {
    const id = nid(l, r);
    if (M.nodes[id]) return id;
    const j = r >= 3 && l !== 3 && rt[r] === 'z' ? 1.5 : 0;
    N(id, Math.round(lx[l] + rr(-j, j)), Math.round(rz[r] + rr(-j, j)));
    return id;
  };
  const addH = (l, r, kind, o) => E(H(l, r), need(l, r), need(l + 1, r), kind, o);
  const addV = (l, r, kind, o) => E(V(l, r), need(l, r), need(l, r + 1), kind, o);
  for (let l = 0; l < 3; l++) {
    addH(l, 0, 'zone');
    addV(l, 0, 'zone');
  }
  E('n1', need(3, 1), need(3, 0), 'town');
  addH(0, 1, 'zone');
  for (let l = 1; l < 5; l++) addH(l, 1, 'town');
  ['zone', 'town', 'zone', 'town', 'zone', 'town'].forEach((k, l) => addV(l, 1, k));
  for (let l = 0; l < 5; l++) addH(l, 2, 'main');
  for (let r = 2; r < NR - 1; r++) for (let l = 0; l < 6; l++) addV(l, r, l === 3 ? 'town' : 'zone');
  for (let r = 3; r < NR; r++)
    for (let l = 0; l < 5; l++) {
      if (rt[r] === 'mN' || rt[r] === 'mS') {
        const rev = (rt[r] === 'mN') === mir > 0;
        E(H(l, r), need(rev ? l + 1 : l, r), need(rev ? l : l + 1, r), 'zone', { oneway: true, lw: 4, dbl: true });
      } else addH(l, r, 'zone');
    }
  N('PWm', lx[0] - mir * 250, 0);
  N('PEm', lx[5] + mir * 250, 0);
  N('PS', Xb, rz[NR - 1] + 200);
  E('mw', 'PWm', nid(0, 2), 'main');
  E('me', nid(5, 2), 'PEm', 'main');
  E('b0', 'PS', nid(3, NR - 1), 'town');
  addCountry(N, E, Xb, nid(3, 0));

  Object.assign(M.nodes[nid(3, 2)], {
    type: 'light',
    arrows: true,
    groups: [
      [H(2, 2), H(3, 2)],
      [V(3, 1), V(3, 2)],
    ],
    sigOff: 0,
  });
  Object.assign(M.nodes[nid(1, 2)], {
    type: 'light',
    arrows: true,
    groups: [
      [H(0, 2), H(1, 2)],
      [V(1, 1), V(1, 2)],
    ],
    sigOff: 13,
  });
  M.nodes[nid(3, 1)].type = 'roundabout';

  const plainZ = () =>
    M.edgeList.filter((e) => e.kind === 'zone' && !e.oneway && !e.res && /^[hv]\d\d$/.test(e.id) && +e.id[2] >= 3);
  const byLen = plainZ()
    .filter((e) => e.id[0] === 'h')
    .sort((a, b) => elen(b) - elen(a));
  const gbE = byLen[0];
  gbE.res = 'gb';
  const emid = (e) => ({ x: (M.nodes[e.a].x + M.nodes[e.b].x) / 2, z: (M.nodes[e.a].z + M.nodes[e.b].z) / 2 });
  const centreE = shuf(
    [V(5, 1), V(1, 1), H(4, 1), H(1, 1)].map((id) => M.edges[id]).filter((e) => e && elen(e) > 95),
  )[0];
  const startE = centreE || shuf(plainZ().filter((e) => elen(e) > 95))[0];
  startE.res = 'start';
  startE.centre = !!centreE;
  const sm = emid(startE);
  const parkE = plainZ()
    .filter((e) => elen(e) > 100)
    .sort((a, b) => hyp(emid(a).x - sm.x, emid(a).z - sm.z) - hyp(emid(b).x - sm.x, emid(b).z - sm.z))[
    Math.floor(R() * 3)
  ];
  parkE.res = 'park';

  {
    let k = 3 + Math.floor(R() * 3);
    for (const e of shuf(plainZ())) {
      if (k <= 0) break;
      if (inc(e.a).length > 3 && inc(e.b).length > 3 && e.a[1] !== '3' && e.b[1] !== '3') {
        del(e.id);
        if (mapConnected()) k--;
        else {
          M.edges[e.id] = e;
          M.edgeList.push(e);
        }
      }
    }
  }
  {
    let dir = ch(0.5) ? 1 : -1;
    let done = 0;
    for (const l of shuf([0, 1, 2, 4, 5])) {
      if (done >= 2) break;
      const ch2 = [];
      for (let r = 2; r < NR - 1; r++) {
        const e = M.edges[V(l, r)];
        if (e && !e.res && !e.oneway) ch2.push(e);
      }
      if (ch2.length < 2) continue;
      const cf = ch(0.6);
      for (const e of ch2) {
        e.oneway = true;
        e.lw = 4;
        e.cf = cf;
        if (dir < 0) {
          const t = e.a;
          e.a = e.b;
          e.b = t;
        }
      }
      if (mapConnected()) {
        done++;
        dir = -dir;
      } else
        for (const e of ch2) {
          e.oneway = false;
          e.lw = 2.75;
          e.cf = false;
          if (dir < 0) {
            const t = e.a;
            e.a = e.b;
            e.b = t;
          }
        }
    }
  }
  const used = {};
  const split = (id, x) => {
    const e = M.edges[id];
    const A = M.nodes[e.a];
    const B = M.nodes[e.b];
    const t = (x - A.x) / (B.x - A.x);
    const m = N('S' + id, Math.round(x), Math.round(A.z + (B.z - A.z) * t));
    del(id);
    E(id + 'a', e.a, m.id, e.kind);
    E(id + 'b', m.id, e.b, e.kind);
    return m;
  };
  {
    const cells = [];
    for (let r = 3; r < NR - 1; r++)
      if (rt[r] === 'z' && rt[r + 1] === 'z') for (let l = 0; l < 5; l++) cells.push([l, r]);
    const kinds = ['vb', 'dead', 'lane'];
    let ki = 0;
    for (const [l, r] of shuf(cells)) {
      if (ki >= kinds.length) break;
      const k = kinds[ki];
      const a = M.edges[H(l, r)];
      const b = M.edges[H(l, r + 1)];
      const ok = (e) => e && !e.res && !e.oneway && elen(e) > 112;
      if (!ok(a) || (k !== 'dead' && !ok(b))) continue;
      const x = (M.nodes[a.a].x + M.nodes[a.b].x) / 2 + rr(-8, 8);
      if (k === 'dead') {
        const m = split(a.id, x);
        N('D' + ki, m.x, m.z + 50, { type: 'deadend' });
        E('sg' + ki, m.id, 'D' + ki, 'zone', { dead: true, noAI: true });
      } else {
        const m1 = split(a.id, x);
        const m2 = split(b.id, x);
        if (k === 'vb') {
          E('vb' + ki, m1.id, m2.id, 'zone', { vb: true, zone: false, lw: 2.75, sw: 0, limit: 10, noAI: true });
          for (const m of [m1, m2])
            Object.assign(m, {
              type: 'prio',
              quiet: true,
              prio: inc(m.id)
                .filter((e) => !e.vb)
                .map((e) => e.id),
            });
        } else E('ln' + ki, m1.id, m2.id, 'zone');
      }
      used[l + ',' + r] = k;
      ki++;
    }
  }
  {
    const cells = [
      [0, 0],
      [1, 0],
      [2, 0],
    ];
    for (let r = 3; r < NR - 1; r++) for (let l = 0; l < 5; l++) if (!used[l + ',' + r]) cells.push([l, r]);
    const rect = (l, r, kind) => {
      const xs = [lx[l], lx[l + 1]];
      const zs = [rz[r], rz[r + 1]];
      M.parks.push({ x0: Math.min(xs[0], xs[1]), x1: Math.max(xs[0], xs[1]), z0: zs[0], z1: zs[1], kind });
    };
    let k = 0;
    for (const [l, r] of shuf(cells)) {
      if (rt[r] === 'mN') continue;
      if (k >= 2) break;
      if (l === 2 && r === 0) continue;
      rect(l, r, k === 0 ? 'park' : ch(0.5) ? 'square' : 'park');
      k++;
    }
    for (let r = 3; r < NR - 1; r++) if (rt[r] === 'mN') for (let l = 0; l < 5; l++) rect(l, r, 'median');
  }
  {
    const c = shuf(
      Object.values(M.nodes).filter(
        (n) =>
          /^K[^3][3-9]$/.test(n.id) &&
          inc(n.id).length === 4 &&
          inc(n.id).every((e) => e.kind === 'zone' && !e.oneway && !e.res && elen(e) > 75),
      ),
    );
    if (c.length) {
      c[0].type = 'roundabout';
      c[0].rb = RBM;
    }
  }

  const mid = (e) => elen(e) / 2;
  const plain = shuf(
    M.edgeList.filter(
      (e) =>
        e.kind === 'zone' &&
        !e.oneway &&
        !e.res &&
        !e.vb &&
        !e.dead &&
        elen(e) > 96 &&
        !/^(v\d1|h\d0|v\d0|h01)$/.test(e.id),
    ),
  );
  const take = () => plain.pop();
  {
    let e = take();
    if (e) e.narrow = { s0: mid(e) - 12, s1: mid(e) + 12, side: ch(0.5) ? 1 : -1 };
    e = take();
    if (e) e.narrow = { s0: mid(e) - 3, s1: mid(e) + 3, side: ch(0.5) ? 1 : -1, van: true };
    const nSites = 1 + Math.floor(R() * 3);
    const col = shuf([3, 4, 5].filter((r) => r < NR - 1 && M.edges[V(3, r)] && elen(M.edges[V(3, r)]) > 96)).map(
      (r) => M.edges[V(3, r)],
    );
    for (let i = 0; i < nSites; i++) {
      e = i === 0 ? col[0] : take();
      if (e) {
        e.narrow = { s0: mid(e) - 13, s1: mid(e) + 13, side: ch(0.5) ? 1 : -1, site: true };
        if (e.kind === 'town') {
          e.limit = 30;
          e.temp = true;
        }
      }
    }
  }
  {
    const e = M.edges[V(3, 2)];
    e.school = true;
    e.limit = 30;
    e.zebra = Math.round(mid(e) + 6);
  }
  {
    const lights = [nid(1, 2), nid(3, 2)];
    const c = shuf(
      M.edgeList.filter(
        (e) =>
          e.kind === 'town' &&
          !e.oneway &&
          !e.school &&
          !e.narrow &&
          !e.bus &&
          !e.res &&
          e.zebra == null &&
          elen(e) > 95,
      ),
    );
    for (const e of c) {
      const ends = ['a', 'b'].filter((k) => !lights.includes(e[k]) && inc(e[k]).length >= 3);
      if (ends.length) {
        e.zebraNear = ends[Math.floor(R() * ends.length)];
        break;
      }
    }
  }
  {
    const ms2 = shuf([0, 1, 2, 3, 4].map((l) => M.edges[H(l, 2)]).filter((e) => elen(e) > 104));
    if (ms2[0]) ms2[0].zebra = Math.round(mid(ms2[0]) + 4);
    if (ms2[1]) ms2[1].bus = { s: Math.round(mid(ms2[1])), side: 1 };
  }
  const fs = M.edges[V(ch(0.5) ? 2 : 4, 1)];
  fs.bikeStreet = true;
  for (const e of M.edgeList) if (e.sw) e.pk = e.kind === 'zone' ? rr(0.12, 0.7) : rr(0.1, 0.4);
  M.style = townStyle(seed, styleChoice());
  for (const e of M.edgeList) if (e.pk != null) e.pk = Math.min(0.85, e.pk * TOWN_STYLES[M.style].parked);
  {
    const m = mid(startE);
    startE.bay = { s0: m - 10, s1: m + 10, side: 1 };
    START.edge = startE.id;
    START.s = m;
  }
  {
    const s0 = mid(parkE) - 10;
    parkE.bay = parkingBay(s0, ch(0.5) ? 1 : -1);
  }
  M.role = { start: startE.id, park: parkE.id, gb: gbE.id, siren: 'l2', sirenDir: 1 };
  {
    const C = mulberry32((seed * 97 + 3) | 0);
    const hs = [0, 1, 2, 3, 4]
      .map((l) => M.edges[H(l, 2)])
      .filter((e) => e && !e.school && !e.bus && e.zebra == null && !e.narrow && elen(e) > 104);
    M.edges.l2.cond = { v: 70, when: 'wet' };
    if (hs.length) hs[Math.floor(C() * hs.length)].cond = { v: 30, when: 'night' };
  }

  markPriority(inc);
  {
    const stopAt = (e) => {
      for (const id of [e.a, e.b]) {
        const n = M.nodes[id];
        if (
          n.type === 'prio' &&
          !n.quiet &&
          !n.prio.includes(e.id) &&
          inc(id).some((o) => o.kind === 'main') &&
          !(e.oneway && e.a === id)
        )
          n.stop = (n.stop || []).concat([e.id]);
      }
    };
    stopAt(fs);
    if (ch(0.5)) {
      const c = shuf(M.edgeList.filter((e) => e.kind === 'zone' && /^v[024]2$/.test(e.id)));
      if (c[0]) stopAt(c[0]);
    }
  }
  {
    const n = M.nodes[nid(ch(0.5) ? 3 : 1, 2)];
    const c = inc(n.id).filter((e) => e.kind !== 'main' && !(e.oneway && e.a === n.id));
    if (c.length) n.gp = shuf(c)[0].id;
  }
  for (const id of [nid(1, 2), nid(3, 2)]) {
    const n = M.nodes[id];
    n.rarr = inc(id)
      .filter((e) => e.kind !== 'main' && !(e.oneway && e.a === id) && e.id !== n.gp)
      .map((e) => e.id);
  }
  M.info = { mir, cols: lx.map(Math.round), rows: rz.map(Math.round), rt };
  return mapConnected();
}
function hashText(t) {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return h | 0;
}
const shapePoly = (e) => new Poly([MAP.nodes[e.a], ...e.shape, MAP.nodes[e.b]].map((p) => ({ x: p.x, z: p.z })));
const shapeLen = (e) => shapePoly(e).len;
function straightAround(e, s, half) {
  const poly = shapePoly(e);
  for (let d = -half; d <= half; d += 2) if (Math.abs(poly.turn(s - half, s + d)) > 0.1) return false;
  return true;
}
function nearestOnShape(e, p) {
  const at = shapePoly(e).project(p.x, p.z);
  return { dist: at.dist, s: at.s, side: at.d >= 0 ? 1 : -1 };
}
function flipEdge(e) {
  const t = e.a;
  e.a = e.b;
  e.b = t;
  e.shape.reverse();
}

const LEAD = { spare: 5, least: 35, seconds: 2.5 };
const BEND_R = { zone: 8.5, town: 9.5, main: 13 };
const headingOf = (a, b) => Math.atan2(b.z - a.z, b.x - a.x);
const gap = (a, b) => hyp(b.x - a.x, b.z - a.z);
function dropCrowdedPoints(pts) {
  const keep = [pts[0]];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++)
    if (gap(keep[keep.length - 1], pts[i]) >= 1.2 && gap(pts[i], last) >= 1.2) keep.push(pts[i]);
  keep.push(last);
  return keep;
}
function arcPoints(from, dir, turn, tl) {
  const r = tl / Math.tan(Math.abs(turn) / 2);
  const side = Math.sign(turn);
  const h0 = Math.atan2(dir.z, dir.x);
  const cx = from.x - Math.sin(h0) * side * r;
  const cz = from.z + Math.cos(h0) * side * r;
  const n = Math.max(2, Math.ceil((r * Math.abs(turn)) / 2.4));
  const out = [];
  for (let k = 0; k <= n; k++) {
    const h = h0 + (turn * k) / n;
    out.push({ x: cx + Math.sin(h) * side * r, z: cz - Math.cos(h) * side * r });
  }
  return out;
}
function slipBend(n, ai, ao) {
  const ow = (a) => a.e.slip && a.e.oneway;
  return (
    !!MAP.info.city &&
    n.type === 'prio' &&
    ow(ai) &&
    ow(ao) &&
    dotOf(ai.d, ao.d) < 0.99 &&
    !n.arms.some((a) => a.e.slip && !a.e.oneway)
  );
}
function sharpTurn(c) {
  return Math.abs(c.poly.turn(0, c.poly.len)) > 2;
}
function tightestRadius(turns, at) {
  let r = Infinity;
  for (let k = 0; k < turns.length; k++) {
    let local = 0;
    for (let m = 0; m < turns.length; m++) if (Math.abs(at[m] - at[k]) <= 3) local += Math.abs(turns[m]);
    r = Math.min(r, 6 / Math.max(local, 1e-6));
  }
  return r;
}
function filletCluster(before, first, last, after, turn, room, minR) {
  const hIn = headingOf(before, first);
  const hOut = headingOf(last, after);
  const uIn = { x: Math.cos(hIn), z: Math.sin(hIn) };
  const uOut = { x: Math.cos(hOut), z: Math.sin(hOut) };
  const V = lineX(first, uIn, last, uOut);
  if (!V) return null;
  const half = Math.tan(Math.abs(turn) / 2);
  const dIn = (V.x - room.from.x) * uIn.x + (V.z - room.from.z) * uIn.z;
  const dOut = (after.x - V.x) * uOut.x + (after.z - V.z) * uOut.z;
  const tl = Math.min(minR * half, dIn * room.inK, dOut * room.outK);
  if (tl <= 0) return null;
  return { r: tl / half, pts: arcPoints({ x: V.x - uIn.x * tl, z: V.z - uIn.z * tl }, uIn, turn, tl) };
}
function easeBends(pts, minR) {
  const p = dropCrowdedPoints(pts);
  const turnAt = (i) => wrapPi(headingOf(p[i], p[i + 1]) - headingOf(p[i - 1], p[i]));
  const out = [p[0]];
  let i = 1;
  while (i < p.length - 1) {
    let j = i;
    while (j + 1 < p.length - 1 && gap(p[j], p[j + 1]) < 8) j++;
    const cluster = p.slice(i, j + 1);
    const turns = cluster.map((_, k) => turnAt(i + k));
    const at = cluster.map((q, k) => (k ? gap(cluster[k - 1], q) : 0));
    for (let k = 1; k < at.length; k++) at[k] += at[k - 1];
    const turn = turns.reduce((a, t) => a + t, 0);
    const rNow = tightestRadius(turns, at);
    const room = { from: out[out.length - 1], inK: out.length === 1 ? 0.7 : 0.9, outK: j + 2 === p.length ? 0.7 : 0.5 };
    const eased =
      rNow < minR && Math.abs(turn) >= 0.12 && Math.abs(turn) <= 2.8
        ? filletCluster(p[i - 1], cluster[0], cluster[cluster.length - 1], p[j + 1], turn, room, minR)
        : null;
    addAll(out, eased && eased.r > rNow ? eased.pts : cluster);
    i = j + 1;
  }
  out.push(p[p.length - 1]);
  return out;
}
export const splitFlows = (a, b) => a.in === b.out && !a.in.oneway && a.out.oneway && b.in.oneway && a.out !== b.in;
export const WAITS_BEFORE = 1.8;
export const TAIL_ROOM = 1.2;
const STOP_BACK = { most: 10, step: 0.5, before: 30, after: 8, room: 0.6, better: 0.05 };
const CORNER_REACHES = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const NEEDLE = { reach: 1.5, metres: 45, reaches: [0.4, 0.55, 0.7, 0.85, 1, 1.2] };
const CROSSES = { side: 0.5, ends: 0.3 };
function pathsCross(a, b) {
  let left = false;
  let right = false;
  for (let s = 0; s <= a.len; s += 0.25) {
    const p = a.at(s);
    const q = b.project(p.x, p.z);
    if (q.s < CROSSES.ends || q.s > b.len - CROSSES.ends) continue;
    left ||= q.d < -CROSSES.side;
    right ||= q.d > CROSSES.side;
  }
  return left && right;
}
const apartFlows = (a, b) => (splitFlows(a, b) || splitFlows(b, a)) && !pathsCross(a.poly, b.poly);
function withoutEndCrumbs(line, outerLane) {
  const p = line.p.slice();
  const laneRunsBack = (end, next, after) =>
    outerLane * Math.tan(Math.abs(wrapPi(headingOf(next, after) - headingOf(end, next))) / 2) > gap(end, next);
  while (p.length > 2 && laneRunsBack(p[0], p[1], p[2])) p.splice(1, 1);
  while (p.length > 2 && laneRunsBack(p[p.length - 1], p[p.length - 2], p[p.length - 3])) p.splice(p.length - 2, 1);
  return p.length === line.p.length ? line : new Poly(p);
}
function leadsOn(M, inc, node, first) {
  const seen = new Set([node]);
  const open = [[node, first]];
  while (open.length && seen.size <= CITY.leadsOn) {
    const [id, e] = open.pop();
    if (e.dead || e.kind === 'ramp' || e.kind === 'motorway' || (e.oneway && e.a !== id)) continue;
    const next = e.a === id ? e.b : e.a;
    if (seen.has(next)) continue;
    seen.add(next);
    for (const o of inc(next)) if (o !== e) open.push([next, o]);
  }
  return seen.size > CITY.leadsOn;
}
function lightWays(M, inc, id, from) {
  const n = M.nodes[id];
  const back = armDir(n, from);
  const head = { x: -back.x, z: -back.z };
  const out = {};
  for (const e of inc(id)) {
    if (e === from || e.dead || (e.oneway && e.a !== id) || !leadsOn(M, inc, id, e)) continue;
    const d = armDir(n, e);
    const cross = head.x * d.z - head.z * d.x;
    const turn = dotOf(head, d) > 0.7 ? 'ahead' : cross < 0 ? 'left' : 'right';
    if (turn !== 'ahead' && shapeLen(from) < CITY.lineUp[turn]) continue;
    const score = Math.abs(cross) + (e.kind === 'main' || e.kind === 'land' ? 1 : 0);
    if (!out[turn] || score > out[turn].score) out[turn] = { id: e.id, i: e.a === id ? 0 : 1, d, score };
  }
  return Object.keys(out).length ? out : null;
}
export function firstLight(M, inc, startE, startP) {
  const from = startE.lot && M.nodes[startE.a].type !== 'deadend' ? startE.a : startE.b;
  const dist = new Map([[from, 0]]);
  const via = new Map([[from, startE]]);
  const open = [from];
  while (open.length) {
    open.sort((a, b) => dist.get(b) - dist.get(a));
    const id = open.pop();
    const d = dist.get(id);
    if (d > CITY.lightReach) break;
    if (M.nodes[id].type === 'light') {
      const n = M.nodes[id];
      const out = lightWays(M, inc, id, via.get(id));
      if (out) return { node: id, out, near: hyp(n.x - startP.x, n.z - startP.z) };
    }
    for (const e of inc(id)) {
      if (e === startE || e.lot || e.dead || (e.oneway && e.a !== id)) continue;
      const o = e.a === id ? e.b : e.a;
      const nd = d + shapeLen(e);
      if (nd < (dist.has(o) ? dist.get(o) : Infinity)) {
        dist.set(o, nd);
        via.set(o, e);
        open.push(o);
      }
    }
  }
  return null;
}
function cityPlan(M, inc, startE, startP, seed, attempt, areas) {
  const near = areas
    .map(([name, x, z]) => ({ name, x, z }))
    .filter((a) => hyp(a.x - startP.x, a.z - startP.z) < CITY.areaReach);
  const light = near.length ? firstLight(M, inc, startE, startP) : null;
  if (!light) return null;
  const V = mulberry32((seed * 69621 + (attempt || 0) * 7883 + 311) | 0);
  const turns = Object.keys(CITY.turns).filter((t) => light.out[t]);
  const total = turns.reduce((s, t) => s + CITY.turns[t], 0);
  let r = ((((seed * 0.6180339887 + 0.31) % 1) + 1) % 1) * total;
  const turn = turns.find((t) => (r -= CITY.turns[t]) < 0) || turns[turns.length - 1];
  return {
    light: light.node,
    out: Object.fromEntries(Object.entries(light.out).map(([t, o]) => [t, { id: o.id, i: o.i }])),
    turn,
    area: { ...near[Math.floor(V() * near.length)] },
  };
}
function incidenceOf(M) {
  const map = new Map();
  for (const e of M.edgeList)
    for (const id of [e.a, e.b]) {
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(e);
    }
  return (id) => map.get(id) || [];
}
const parkingBay = (s0, side) => ({
  s0,
  s1: s0 + 20,
  side,
  gap: { cars: [s0 + 4, s0 + 15.1], s0: s0 + 6.15, s1: s0 + 12.95 },
});
function realLayout(T, seed, h) {
  const M = MAP;
  const city = !T.link;
  const { R, rr, ch, N, E } = h;
  const draw = (key) => (T.worldBake ? featureRng(seed, key)() : R());
  const order = (key, list) => (T.worldBake ? featureOrder(seed, key, list) : h.shuf(list));
  const sideOf = (e) => ((T.worldBake ? draw('side:' + e.id) < 0.5 : ch(0.5)) ? 1 : -1);
  const F = mulberry32(hashText(T.id));
  const list = T.edges.map((e, i) => ({ id: 'q' + i, i, e })).filter(({ e }) => e);
  const used = new Set(list.flatMap(({ e }) => [e[0], e[1]]));
  T.nodes.forEach(([x, z, f], i) => {
    const tag = city ? { real: true } : null;
    if (!city || used.has(i)) N('Q' + i, x, z, f & 4 ? { type: 'deadend', ...tag } : tag);
  });
  const parts = new Map();
  for (const { id, i } of list) parts.set(i, (parts.get(i) || []).concat(id));
  const partsOf = (i) => (parts.get(i) || []).map((id) => M.edges[id]);
  const zoneOf = T.zones ? new Map(T.zones) : null;
  list.forEach(({ id, i, e: [a, b, kind, f, limit, name, sh] }) => {
    const shape = cityShape({ x: T.nodes[a][0], z: T.nodes[a][1] }, { x: T.nodes[b][0], z: T.nodes[b][1] }, kind, sh);
    const o = { shape, limit, street: T.names[name] };
    if (f & 1) Object.assign(o, { oneway: true, lw: 4 }, city ? { cs: 0 } : {});
    if (f & 2) Object.assign(o, { vb: true, zone: false, lw: 2.75, sw: 0, limit: 10, noAI: true });
    if (f & 8) Object.assign(o, { dead: true, noAI: true });
    if (f & 16) o.exit = true;
    if (f & 32) Object.assign(o, { lot: true, sw: 0 });
    if (f & 64) o.apart = true;
    if (f & 128) Object.assign(o, { dead: true, noAI: true, private: true });
    if (f & 256) o.slip = true;
    if (city && f & 512) o.pairLink = true;
    if (city && f & 1024) o.ring = true;
    if (city && !limit) Object.assign(o, { limit: KIND[kind].limit, noLimit: true });
    if (city && zoneOf) {
      const z = zoneOf.get(i);
      Object.assign(o, {
        zone30: z === 1 || z === 4,
        ...(z === 2 ? { sign30: true } : {}),
        ...(z === 3 ? { fstr: true } : {}),
      });
    }
    if (city && KIND[kind].oneway && !(f & 1)) o.oneway = false;
    E(id, 'Q' + a, 'Q' + b, kind, o);
    MAPPED_PATH.set(M.edges[id], { first: 'Q' + a, path: sh });
    if (T.walkBlocks?.[id]) M.edges[id].walkBlocks = T.walkBlocks[id];
  });
  for (const [i, idx] of T.noThrough || []) for (const e of partsOf(i)) e.noThrough = idx;
  if (T.limits?.outside) {
    const unsure = new Set(T.limits.unsure);
    for (const i of T.edges.keys()) for (const e of partsOf(i)) e.outside = false;
    for (const i of T.limits.outside)
      for (const e of partsOf(i)) Object.assign(e, unsure.has(i) ? { maybeOutside: true } : { outside: true });
  }
  for (const [name, on] of Object.entries(T.surfaces || {}))
    for (const i of on) for (const e of partsOf(i)) e.surface = name;
  for (const lit of ['yes', 'no'])
    for (const i of T.lit?.[lit] || []) for (const e of partsOf(i)) e.lit = lit === 'yes';
  for (const [i, kind, x, z] of T.bumps || []) for (const e of partsOf(i)) (e.bumps ??= []).push({ kind, x, z });
  let into = null;
  if (!city) {
    const exit = 'Q' + T.exit;
    const link = [];
    for (let k = 0; k + 3 < T.link.length; k += 2) link.push({ x: T.link[k], z: T.link[k + 1] });
    const top = { x: T.link[T.link.length - 2], z: T.link[T.link.length - 1] };
    N('K30', top.x, top.z);
    into = h.inc(exit)[0];
    E('n1', exit, 'K30', 'town', { shape: link });
    addCountry(N, E, top.x, 'K30');
  }
  const inc = city ? incidenceOf(M) : h.inc;
  const startP = { x: T.start[0], z: T.start[1] };
  const centreOf = (e) => ({ x: (M.nodes[e.a].x + M.nodes[e.b].x) / 2, z: (M.nodes[e.a].z + M.nodes[e.b].z) / 2 });
  let pickP = startP;
  const inRegion = (e) => {
    if (!city) return true;
    const c = centreOf(e);
    return hyp(c.x - pickP.x, c.z - pickP.z) < CITY.picks;
  };

  const rank = (e) => (e.kind === 'main' ? 3 : e.kind === 'zone' ? (e.vb ? 0 : 1) : 2);
  T.nodes.forEach(([, , f], i) => {
    const n = M.nodes['Q' + i];
    if (!n) return;
    const es = inc(n.id);
    if (!(f & 1) || es.length < 3) return;
    let best = null;
    let bd = 2;
    for (const p of es)
      for (const q of es) {
        if (p === q) continue;
        const a = armDir(n, p);
        const b = armDir(n, q);
        const d = a.x * b.x + a.z * b.z - (rank(p) + rank(q)) * 0.05;
        if (d < bd) {
          bd = d;
          best = [p.id, q.id];
        }
      }
    const axis = armDir(n, M.edges[best[0]]);
    const onAxis = (e) => best.includes(e.id) || (city && Math.abs(dotOf(armDir(n, e), axis)) > 0.82);
    Object.assign(n, {
      type: 'light',
      groups: [city ? es.filter(onAxis).map((e) => e.id) : best, es.filter((e) => !onAxis(e)).map((e) => e.id)],
      sigOff: Math.floor((T.worldBake ? draw('light:' + n.id) : F()) * 40),
    });
  });
  for (const [i, end] of T.lefts || []) {
    const ps = partsOf(i);
    const e = end === 0 ? ps[ps.length - 1] : ps[0];
    if (!e) continue;
    const n = M.nodes[end === 0 ? e.b : e.a];
    if (n.type !== 'light' || (!city && (e.oneway || !e.cs))) continue;
    n.leftIn = (n.leftIn || []).concat(e.id);
    n.arrows = true;
  }
  if (city) pairLights(M);
  markPriority(inc, city);
  const twoWay = (e) => !e.oneway && e.noThrough == null && !e.vb && !e.dead;
  const reserve = (p) => {
    const lot = M.edgeList.find((e) => e.lot && nearestOnShape(e, p).dist < CITY.lotReach);
    let street = lot;
    let distance = Infinity;
    if (!lot)
      for (const e of M.edgeList) {
        if (!/^q/.test(e.id) || e.kind === 'main' || !twoWay(e) || shapeLen(e) <= 110) continue;
        const { dist } = nearestOnShape(e, p);
        if (dist < distance) {
          distance = dist;
          street = e;
        }
      }
    if (!street) throw new Error('No starting street longer than 110 m in ' + T.id + '. Increase the district radius.');
    if (!lot && !street.centre && nearestOnShape(street, p).side < 0) flipEdge(street);
    const at = nearestOnShape(street, p).s;
    const s = lot ? at : clamp(at, 45, shapeLen(street) - 45);
    street.centre = true;
    street.bay = { s0: s - 10, s1: s + 10, side: 1 };
    return { edge: street.id, s };
  };
  const main = reserve(startP);
  const startE = M.edges[main.edge];
  const centres = {};
  if (T.worldBake)
    for (const {
      id,
      at: [x, z],
    } of T.starts || [])
      centres[id] = x === startP.x && z === startP.z ? main : reserve({ x, z });
  const plan = T.areas ? cityPlan(M, inc, startE, startP, seed, h.attempt, T.areas) : null;
  if (plan) pickP = plan.area;
  if (city && T.msigns) realSigns(T.msigns, inc);

  const through = (e) => inc(e.a).length > 1 && inc(e.b).length > 1;
  const mapped = mappedStreets(M.edgeList, T.streetPoints || []);
  const plainZ = () =>
    M.edgeList.filter(
      (e) => e.kind === 'zone' && twoWay(e) && !e.res && !mapped.has(e) && /^q/.test(e.id) && inRegion(e),
    );
  if (plan && plainZ().filter((e) => shapeLen(e) > 100 && straightAround(e, shapeLen(e) / 2, 20)).length < 6) {
    plan.area = { name: T.centre, x: startP.x, z: startP.z };
    pickP = startP;
  }
  startE.res = 'start';
  for (const { edge } of Object.values(centres)) M.edges[edge].res = 'start';
  const mid = (e) => shapeLen(e) / 2;
  const emid = (e) => ({ x: (M.nodes[e.a].x + M.nodes[e.b].x) / 2, z: (M.nodes[e.a].z + M.nodes[e.b].z) / 2 });
  const straight = (e) => hyp(M.nodes[e.a].x - M.nodes[e.b].x, M.nodes[e.a].z - M.nodes[e.b].z) / shapeLen(e);
  const gbs = plainZ()
    .filter((e) => straight(e) > 0.97)
    .sort((a, b) => shapeLen(b) - shapeLen(a));
  const gbPick = gbs[Math.floor(draw('gb:' + startE.id) * 4)];
  const gbE = city && gbPick && !through(gbPick) ? gbs.find(through) : gbPick;
  if (gbE) gbE.res = 'gb';
  const sm = emid(startE);
  const parkE = plainZ()
    .filter((e) => shapeLen(e) > 100 && straightAround(e, mid(e), 20))
    .sort((a, b) => hyp(emid(a).x - sm.x, emid(a).z - sm.z) - hyp(emid(b).x - sm.x, emid(b).z - sm.z))[
    Math.floor(draw('park:' + startE.id) * 6)
  ];
  if (parkE) parkE.res = 'park';
  const oneways = M.edgeList.filter(
    (e) => /^q/.test(e.id) && e.oneway && e.kind === 'zone' && !e.dead && (!city || (shapeLen(e) > 60 && inRegion(e))),
  );

  const school = !city && T.schools.length ? T.schools[Math.floor(R() * T.schools.length)] : null;
  const schoolE = school
    ? M.edgeList
        .filter((e) => /^q/.test(e.id) && e.kind !== 'main' && twoWay(e) && !e.res && shapeLen(e) > 96)
        .map((e) => [nearestOnShape(e, { x: school[0], z: school[1] }).dist, e])
        .sort((a, b) => a[0] - b[0])
        .map((q) => q[1])[0]
    : null;
  if (schoolE) Object.assign(schoolE, { school: true, limit: 30, zebra: Math.round(mid(schoolE) + 6) });

  const multiLane = new Set((T.lanes || []).flatMap(([i]) => partsOf(i)));
  const plain = order(
    'zone',
    plainZ().filter((e) => !e.school && !multiLane.has(e) && shapeLen(e) > 96),
  );
  const cycleRoads = new Set((city && T.bikes ? T.bikes : []).flatMap((i) => partsOf(i)));
  const take = () => {
    let e = plain.pop();
    while (e && cycleRoads.has(e)) e = plain.pop();
    return e;
  };
  {
    let e = take();
    if (e) e.narrow = { s0: mid(e) - 12, s1: mid(e) + 12, side: sideOf(e) };
    e = take();
    if (e) e.narrow = { s0: mid(e) - 3, s1: mid(e) + 3, side: sideOf(e), van: true };
    const towns = order(
      'town',
      M.edgeList.filter(
        (e) =>
          e.kind === 'town' &&
          twoWay(e) &&
          !multiLane.has(e) &&
          !e.res &&
          !e.school &&
          !mapped.has(e) &&
          shapeLen(e) > 110 &&
          inRegion(e),
      ),
    );
    const nSites = 1 + Math.floor(draw('works:' + startE.id) * 3);
    for (let i = 0; i < nSites; i++) {
      e = (i === 0 && towns.find((q) => !cycleRoads.has(q))) || take();
      if (!e) continue;
      e.narrow = { s0: mid(e) - 13, s1: mid(e) + 13, side: sideOf(e), site: true };
      if (!city && e.kind === 'town') Object.assign(e, { limit: 30, temp: true });
    }
  }
  const mains = city ? [] : inventStops();
  if (!city) {
    const sides = [];
    for (const n of Object.values(M.nodes)) {
      if (n.type !== 'prio' || !inc(n.id).some((o) => o.kind === 'main')) continue;
      for (const e of inc(n.id))
        if (!n.prio.includes(e.id) && e.kind === 'zone' && !e.dead && !(e.oneway && e.a === n.id)) sides.push([n, e]);
    }
    const picks = [];
    for (let i = 0; i < sides.length && picks.length < 2; i++) {
      const q = sides[Math.floor(R() * sides.length)];
      if (!picks.includes(q)) picks.push(q);
    }
    for (const [n, e] of picks) n.stop = (n.stop || []).concat([e.id]);
  }
  for (const e of M.edgeList)
    if (e.sw) {
      const density = (a, b) => (T.worldBake ? a + (b - a) * draw('parking:' + e.id) : rr(a, b));
      e.pk = e.kind === 'zone' ? density(0.12, 0.7) : density(0.1, 0.4);
    }
  M.style = styleChoice() in TOWN_STYLES ? styleChoice() : T.style;
  for (const e of M.edgeList) if (e.pk != null) e.pk = Math.min(0.85, e.pk * TOWN_STYLES[M.style].parked);
  Object.assign(START, main);
  if (parkE) {
    const s0 = mid(parkE) - 10;
    parkE.bay = parkingBay(s0, sideOf(parkE));
  }
  M.role = {
    start: startE.id,
    park: parkE && parkE.id,
    gb: (gbE || parkE || {}).id,
    siren: city ? null : 'l2',
    sirenDir: 1,
    exitIn: into ? { id: into.id, i: into.b === 'Q' + T.exit ? 0 : 1 } : null,
    oneway: oneways.length ? oneways[Math.floor(draw('oneway:' + startE.id) * oneways.length)].id : null,
    ...(plan ? { plan } : {}),
  };
  if (M.edges.l2) M.edges.l2.cond = { v: 70, when: 'wet' };
  if (!city) {
    const night = mains.filter((e) => !e.zebra && !e.bus);
    if (night.length)
      night[Math.floor(mulberry32((seed * 97 + 3) | 0)() * night.length)].cond = { v: 30, when: 'night' };
  }
  for (const [i, v, plate, late] of T.conds || [])
    for (const e of partsOf(i)) e.cond = { v, when: 'day', plate, late: !!late };
  const turnPockets = new Set((T.lefts || []).flatMap(([i]) => partsOf(i).map((e) => e.id)));
  const lanesOfTurns = (t) => (t ? t.split('|').reverse() : null);
  for (const [i, f, b] of T.turns || [])
    for (const e of partsOf(i))
      if (e.kind !== 'motorway' && e.kind !== 'ramp') e.turns = [lanesOfTurns(f), lanesOfTurns(b)];
  for (const [i, way, start, end, lines, f, b, fd, bd] of T.markings || [])
    for (const e of partsOf(i)) {
      e.markings ??= [];
      e.markings.push({
        way,
        start: start / 10000,
        end: end / 10000,
        lines,
        arrows: [lanesOfTurns(f), lanesOfTurns(b)],
        dividers: [fd, bd].map((v) => v?.split('').reverse()),
      });
    }
  for (const [i, fwd, back, bikeLane] of T.lanes || [])
    for (const e of partsOf(i)) {
      e.nl = [fwd, e.oneway ? 1 : back];
      if (e.oneway && fwd > 1) e.lw = KIND[e.kind].lw;
      if (e.oneway || Math.max(fwd, back) < 2) continue;
      e.lw = Math.min(e.lw, 3);
      e.bike = bikeLane ? KIND[e.kind].bike || 1.85 : 0;
      if (!turnPockets.has(e.id)) e.cs = 0;
    }
  for (const [i, sd, , d] of T.medians || []) for (const e of partsOf(i)) e.median = { sd, d };
  for (const [i, gap] of T.duals || [])
    for (const e of partsOf(i)) {
      const lanes = e.nl ? e.nl[0] + e.nl[1] : 2;
      e.dual = true;
      e.cs = clamp(gap - (lanes * e.lw) / 2, e.cs || 0, 12);
    }
  if (city) {
    const bikes = new Set((T.bikes || []).flatMap((i) => partsOf(i).map((e) => e.id)));
    for (const row of T.advisory || []) for (const e of partsOf(row[0])) (e.advisory ??= []).push(readAdvisory(row));
    for (const e of M.edgeList) {
      if (!e.dual && !e.oneway) e.cs = 0;
      if (T.bikes) e.bike = bikes.has(e.id) ? KIND[e.kind].bike || 1.85 : 0;
      applyPaintLayout(e, KIND[e.kind].lw);
      if (e.pairLink) Object.assign(e, { nl: undefined, turns: undefined, lw: KIND[e.kind].lw, bike: 0 });
    }
  }
  alignMotorways(M.edgeList, new Map((T.placements || []).flatMap(([i, left]) => partsOf(i).map((e) => [e, left]))));
  M.info = { mir: 1, cols: [], rows: [], rt: [], town: T.id, attribution: T.attribution };
  M.trained = junctionsOf(T).map(({ at }) => at);
  if (city) Object.assign(M.info, { city: true, big: true });
  if (T.testArea > 0) M.info.testArea = T.testArea;
  if (T.worldBake) Object.assign(M.info, { worldBake: true, centres });
  return true;

  function inventStops() {
    const { shuf } = h;
    const lights = Object.values(M.nodes).filter((n) => n.type === 'light');
    const list = shuf(
      M.edgeList.filter((e) => e.kind === 'main' && twoWay(e) && !e.school && !e.narrow && shapeLen(e) > 110),
    );
    if (list[0]) list[0].zebra = Math.round(mid(list[0]) + 4);
    if (list[1]) list[1].bus = { s: Math.round(mid(list[1])), side: 1 };
    const towns = M.edgeList.filter(
      (e) => e.kind === 'town' && twoWay(e) && !e.school && !e.narrow && !e.res && e.zebra == null && shapeLen(e) > 95,
    );
    for (const e of shuf(towns)) {
      const ends = ['a', 'b'].filter((k) => !lights.includes(M.nodes[e[k]]) && inc(e[k]).length >= 3);
      if (!ends.length) continue;
      e.zebraNear = ends[Math.floor(R() * ends.length)];
      break;
    }
    return list;
  }
}
function mappedStreets(edges, points) {
  const grid = makeGrid();
  for (const [kind, x, z] of points) gridAdd(grid, { x, z, reach: kind === 'crossing' ? 3 : 12 }, x, z);
  const found = new Set();
  for (const e of edges) {
    const poly = shapePoly(e);
    const middle = poly.at(poly.len / 2);
    for (const i of gridNear(grid, middle.x, middle.z, poly.len / 2 + 12)) {
      const p = grid.items[i];
      if (poly.project(p.x, p.z).dist < p.reach) found.add(e);
    }
  }
  return found;
}
function addCountry(N, E, Xb, k30) {
  N('PW', -640, -560);
  N('PE', 3000, -560);
  N('A0', Xb, -560, { type: 'prio', prio: ['l0', 'l1'] });
  N('A1', 420, -560, { type: 'prio', prio: ['l1', 'l2'] });
  N('C1', 1200, -560);
  N('C2', 1700, -560);
  N('A2', 2580, -560, { type: 'prio', prio: ['l4', 'l5'] });
  const re1 = CW.world(CW.accel[0], CW.dAux);
  const rs2 = CW.world(CW.decel[1], CW.dAux);
  N('RE1', re1.x, re1.z, { type: 'rampend' });
  N('RS2', rs2.x, rs2.z, { type: 'rampend' });
  E('n2', k30, 'A0', 'land', { rail: 120 });
  E('l0', 'PW', 'A0', 'land');
  E('l1', 'A0', 'A1', 'land');
  E('l2', 'A1', 'C1', 'land');
  const sc = [];
  for (let i = 1; i < 25; i++) {
    const t = i / 25;
    sc.push({ x: 1200 + 500 * t, z: -560 + 30 * (1 - Math.cos(TAU * t)) });
  }
  E('l3', 'C1', 'C2', 'land', { shape: sc, limit: 70 });
  E('l4', 'C2', 'A2', 'land');
  E('l5', 'A2', 'PE', 'land');
  const r1 = [{ x: 420, z: -600 }];
  for (let i = 1; i <= 12; i++) {
    const th = Math.PI + (i / 12) * (Math.PI / 2);
    r1.push({ x: 480 + 60 * Math.cos(th), z: -600 + 60 * Math.sin(th) });
  }
  for (let i = 1; i < 12; i++) {
    const t = i / 12;
    r1.push({ x: 480 + 150 * t, z: -660 + ((CW.dAux + 660) * (1 - Math.cos(Math.PI * t))) / 2 });
  }
  E('r1', 'A1', 'RE1', 'ramp', { shape: r1 });
  const r2 = [];
  for (let i = 1; i <= 12; i++) {
    const t = i / 12;
    r2.push({ x: 2400 + 120 * t, z: CW.dAux + ((-650 - CW.dAux) * (1 - Math.cos(Math.PI * t))) / 2 });
  }
  for (let i = 1; i <= 12; i++) {
    const th = -Math.PI / 2 + (i / 12) * (Math.PI / 2);
    r2.push({ x: 2520 + 60 * Math.cos(th), z: -590 + 60 * Math.sin(th) });
  }
  E('r2', 'RS2', 'A2', 'ramp', { shape: r2, limit: 60 });
}
function markPriority(inc, city = false) {
  const M = MAP;
  const rank = (e) => (e.lot ? -1 : e.kind === 'main' ? 3 : e.kind === 'zone' ? (e.vb ? 0 : 1) : 2);
  for (const n of Object.values(M.nodes)) {
    if (n.type) continue;
    const es = inc(n.id);
    if (es.length < 3) continue;
    const ring = es.filter((e) => e.ring);
    if (ring.length === 2) {
      n.type = 'prio';
      n.prio = ring.map((e) => e.id);
      continue;
    }
    if (city && es.every((e) => e.zone30 || e.vb || e.lot)) continue;
    const top = Math.max(...es.map(rank));
    const T = es.filter((e) => rank(e) === top);
    if (top === 1 && T.length === es.length) continue;
    if (T.length < 2) continue;
    const dir = (e) => armDir(n, e);
    let best = null;
    let bd = 2;
    for (let i = 0; i < T.length; i++)
      for (let j = i + 1; j < T.length; j++) {
        const a = dir(T[i]);
        const b = dir(T[j]);
        const d = a.x * b.x + a.z * b.z;
        if (d < bd) {
          bd = d;
          best = [T[i].id, T[j].id];
        }
      }
    n.type = 'prio';
    n.prio = best;
    if (bd > -0.7) n.bend = true;
  }
}
const dotOf = (a, b) => a.x * b.x + a.z * b.z;
const SIGN_RANK = (e) => (e.kind === 'main' || e.kind === 'land' ? 3 : e.kind === 'town' ? 2 : e.vb ? 0 : 1);
const SIGN_ROLE = { yield: 'minor', stop: 'stop', prio: 'major', vorfahrt: 'major' };
function priorityPair(n, es, minor, major, sure) {
  const { edges } = MAP;
  const rest = es.filter((e) => !minor.includes(e.id));
  const free = (id) => rest.some((e) => e.id === id);
  if (major.some((id) => minor.includes(id)) || major.length > 2 || rest.length < 2) return null;
  const guessed = n.type === 'prio' && n.prio.every(free);
  const facing = (from, list) => {
    const d = armDir(n, from);
    return list.filter((e) => e !== from).sort((p, q) => dotOf(armDir(n, p), d) - dotOf(armDir(n, q), d))[0];
  };
  let pair = null;
  if (major.length === 2) pair = major;
  else if (major.length === 1 && guessed && n.prio.includes(major[0])) pair = n.prio.slice();
  else if (major.length === 1) {
    const other = facing(edges[major[0]], rest);
    pair = other ? [major[0], other.id] : null;
  } else if (rest.length === 2) pair = rest.map((e) => e.id);
  else if (guessed) pair = n.prio.slice();
  else {
    let bd = 2;
    for (const p of rest)
      for (const q of rest) {
        if (p.id >= q.id) continue;
        const d = dotOf(armDir(n, p), armDir(n, q));
        if (d < bd) {
          bd = d;
          pair = [p.id, q.id];
        }
      }
  }
  if (!pair) return null;
  const photo = minor.filter((id) => !sure.includes(id));
  const top = Math.max(...pair.map((id) => SIGN_RANK(edges[id])));
  const name = (id) => edges[id].street || '';
  const strange = (id) => SIGN_RANK(edges[id]) > top || (name(id) && rest.some((e) => name(e.id) === name(id)));
  return photo.some(strange) ? null : pair;
}
function realSigns(S, inc) {
  const M = MAP;
  const byNode = new Map();
  const stats = { signs: 0, nodes: 0, changed: 0, conflicts: 0, merges: 0 };
  for (const [t, ei, at, side, dir, node, arm, sure] of S.list) {
    const e = M.edges['q' + ei];
    if (!e) continue;
    const code = S.types[t];
    const m = {
      code,
      sure: !!sure,
      at: at / 1000,
      side,
      dir,
      fa: e.a,
      node: node < 0 ? null : 'Q' + node,
      arm: arm < 0 ? null : 'q' + arm,
    };
    (e.msigns = e.msigns || []).push(m);
    stats.signs++;
    const role = SIGN_ROLE[code];
    const n = m.node && M.nodes[m.node];
    const a = m.arm && M.edges[m.arm];
    if (!role || !n || !a) continue;
    if (!byNode.has(n))
      byNode.set(n, { minor: new Set(), stop: new Set(), major: new Set(), sure: new Set(), signs: [] });
    const g = byNode.get(n);
    g[role].add(a.id);
    if (role === 'stop') g.minor.add(a.id);
    if (sure) g.sure.add(a.id);
    g.signs.push([m, a]);
  }
  for (const [n, g] of byNode) {
    const es = inc(n.id);
    if ((n.type && n.type !== 'prio') || es.length < 3) continue;
    const merge = es.every((e) => e.oneway) || es.some((e) => e.kind === 'ramp');
    if (es.some((e) => e.kind === 'motorway') || (merge && !g.sure.size)) {
      stats.merges++;
      continue;
    }
    const known = (set) => [...set].filter((id) => es.some((e) => e.id === id));
    const sure = known(g.sure);
    let pair = priorityPair(n, es, known(g.minor), known(g.major), sure);
    const onlySure = !pair && sure.length > 0;
    if (onlySure) pair = priorityPair(n, es, sure, [], sure);
    const ring = es.filter((e) => e.ring);
    if (!pair || (ring.length === 2 && !ring.every((e) => pair.includes(e.id)))) {
      stats.conflicts++;
      continue;
    }
    const guess = { type: n.type || 'rvl', prio: (n.prio || []).slice().sort(), stop: [] };
    n.type = 'prio';
    n.prio = pair;
    const [p, q] = pair.map((id) => M.edges[id]);
    if (dotOf(armDir(n, p), armDir(n, q)) > -0.7 && !(p.ring && q.ring)) n.bend = true;
    else n.bend = undefined;
    n.stop = known(g.stop).filter((id) => !onlySure || g.sure.has(id));
    n.signed = true;
    n.guess = guess;
    stats.nodes++;
    if (guess.type !== 'prio' || guess.prio.join() !== pair.slice().sort().join() || n.stop.length) stats.changed++;
    for (const [m, a] of g.signs) {
      if (onlySure && !m.sure) continue;
      m.ok = true;
      a.realAt = (a.realAt || []).concat(n.id);
    }
  }
  for (const e of M.edgeList)
    for (const m of e.msigns || []) {
      if (SIGN_ROLE[m.code]) m.draw = !!m.ok || (m.code === 'prio' && !m.node);
      else if (m.code === 'noentry') m.draw = !!e.oneway && m.dir < 0;
      else m.draw = true;
    }
  M.signStats = stats;
}
function pairLights(M) {
  for (const e of M.edgeList) {
    const na = M.nodes[e.a];
    const nb = M.nodes[e.b];
    if (!e.pairLink || na.type !== 'light' || nb.type !== 'light') {
      e.pairLink = false;
      continue;
    }
    nb.sigOff = na.sigOff;
    e.sw = 0;
    na.paired = nb.paired = true;
    nb.pairIn = e.id;
    if (!e.oneway) na.pairIn = e.id;
  }
}
const signalled = (n) => n.type === 'light';
function openTogether(n, m, e) {
  const from = e.na === n ? 0 : 1;
  const lane = e.lane[from];
  if (!lane) return 0;
  const lag = 2 + lane.len / 8;
  const into = n.conns.filter((c) => !c.bike && c.out === e);
  const on = (m.connMap[e.id] || []).filter((c) => !c.bike);
  const ahead = on.filter((c) => c.turn === 'straight');
  const green = (at, c, t) => sigState(at, c.in.id, t, c.sigTurn || c.turn) === 'g';
  const shared = (flow) => {
    let count = 0;
    for (let t = 0; t < n.sigCycle; t += 2)
      if (green(n, flow, t) && (ahead.length ? ahead : on).some((o) => green(m, o, t + lag))) count++;
    return count;
  };
  return into.reduce((sum, c) => {
    const count = shared(c);
    return sum + (c.turn !== 'straight' ? count : count ? 3 * count : -SIG.blocked);
  }, 0);
}
const turnsAcross = (a, b) => a.turn === 'left' && dotOf(a.ai.d, b.ai.d) < CLASH.oncoming;
const waysClash = (a, b) =>
  !!a.node.cr[a.id + '|' + b.id] &&
  !turnsAcross(a, b) &&
  !turnsAcross(b, a) &&
  !!metresTogether(a.poly, b.poly, CLASH.metres);
export function armsClash(n, p, q) {
  const ways = (id) => (n.connMap[id] || []).filter((c) => !c.bike && !c.closed);
  return p !== q && ways(p).some((a) => ways(q).some((b) => waysClash(a, b)));
}
function calmestGroups(n, ids, count) {
  const now = ids.map((id) => groupOf(n, id));
  const price = ids.map((id) => (id === n.pairIn ? 100 : n.armOf[id].e.kind === 'main' ? 2 : 1));
  const clash = ids.map((p) => ids.map((q) => armsClash(n, p, q)));
  let best = null;
  const place = (at, chosen, cost) => {
    if (best && cost >= best.cost) return;
    if (at === ids.length) {
      best = { chosen, cost };
      return;
    }
    for (let g = 0; g < count; g++)
      if (!chosen.some((h, k) => h === g && clash[at][k]))
        place(at + 1, [...chosen, g], cost + (g === now[at] ? 0 : price[at]));
  };
  place(0, [], 0);
  return best?.chosen;
}
function partClashingArms(n) {
  const ids = n.arms.filter((a) => a.canIn && n.connMap[a.e.id]).map((a) => a.e.id);
  for (let count = 2; count <= CLASH.mostGroups; count++) {
    const chosen = calmestGroups(n, ids, count);
    if (!chosen) continue;
    if (chosen.every((g, k) => g === groupOf(n, ids[k]))) return;
    n.groups = Array.from({ length: count }, (_, g) => [
      ...(n.groups[g] || []).filter((id) => !ids.includes(id)),
      ...ids.filter((_, k) => chosen[k] === g),
    ]);
    return;
  }
}
function sameGroupCount(M) {
  for (const e of M.edgeList) {
    if (!e.pairLink) continue;
    const most = Math.max(e.na.groups.length, e.nb.groups.length);
    for (const n of [e.na, e.nb]) while (n.groups.length < most) n.groups.push([]);
  }
}
const hasArrowTime = (n) => !!n.arrows && (n.groups.length < 3 || n.groups[0].some((id) => leftArrow(n, id)));
const ownCycle = (n) =>
  (n.paired ? SIG.pair : hasArrowTime(n) ? SIG.arrows : SIG.cycle) + SIG.extra * Math.max(0, n.groups.length - 2);
function coordinateLights(M) {
  const links = new Map();
  for (const e of M.edgeList) {
    const lane = e.lane[0] || e.lane[1];
    if (!signalled(e.na) || !signalled(e.nb) || !lane || (!e.pairLink && lane.len > SIG.near)) continue;
    for (const n of [e.na, e.nb]) links.set(n, [...(links.get(n) || []), e]);
  }
  const far = (e, n) => (e.na === n ? e.nb : e.na);
  const seen = new Set();
  for (const start of [...links.keys()].sort((a, b) => Number(!!b.paired) - Number(!!a.paired))) {
    if (seen.has(start)) continue;
    const group = [start];
    for (const n of group) {
      seen.add(n);
      for (const e of links.get(n)) if (!group.includes(far(e, n))) group.push(far(e, n));
    }
    const cycle = Math.max(...group.map(ownCycle));
    for (const n of group) n.sigCycle = cycle;
    const placed = new Set();
    for (const n of group) {
      if (placed.has(n)) continue;
      const partner = links.get(n).find((e) => e.pairLink);
      const unit = partner ? [n, far(partner, n)] : [n];
      const known = placed.size > 0;
      unit.forEach((u) => placed.add(u));
      const joins = new Set(unit.flatMap((u) => links.get(u).filter((e) => placed.has(far(e, u)))));
      if (joins.size) bestTiming(unit, [...joins], known ? cycle : 0);
    }
  }
}
function bestTiming(unit, joins, cycle) {
  const usual = unit[0].sigOff;
  const swaps = unit.reduce((list, u) => (u.arrows && !u.paired ? list : list.flatMap((s) => [s, [...s, u]])), [[]]);
  const set = ({ off, swap }) =>
    unit.forEach((u) => Object.assign(u, { sigOff: off, sigSwap: swap.includes(u) || undefined }));
  let best = null;
  for (let shift = 0; shift === 0 || shift < cycle; shift += 2)
    for (const swap of swaps) {
      const plan = { off: cycle ? (usual + shift) % cycle : usual, swap };
      set(plan);
      const score = joins.reduce((sum, e) => sum + openTogether(e.na, e.nb, e) + openTogether(e.nb, e.na, e), 0);
      if (!best || score > best.score) best = { ...plan, score };
    }
  set(best);
}
function armDir(n, e) {
  const o = MAP.nodes[e.a === n.id ? e.b : e.a];
  const q = e.shape.length ? e.shape[e.a === n.id ? 0 : e.shape.length - 1] : o;
  const L = hyp(q.x - n.x, q.z - n.z);
  return { x: (q.x - n.x) / L, z: (q.z - n.z) / L };
}
const AUTOBAHN_ROADS = new Set(['ramp', 'motorway']);
function mapConnected() {
  if (!MAP.info.city) {
    const { states, fwd, rev } = waysOf((e) => e.kind !== 'ramp' && !e.lot);
    return [fwd, rev].every((g) => walkWays(g, states[0]).size === states.length);
  }
  const streets = waysOf((e) => !e.lot && !e.dead && !AUTOBAHN_ROADS.has(e.kind));
  const joined = cityComponent(streets);
  const withAutobahn = cityComponent(waysOf((e) => !e.lot && !e.dead));
  for (const s of streets.states)
    if (!joined.has(s)) {
      const e = MAP.edges[s.slice(0, -1)];
      e.noAI = true;
      if (!withAutobahn.has(s)) e.cut = true;
    }
  return joined.size >= streets.states.length * 0.95;
}
function walkWays(g, from) {
  const seen = new Set([from]);
  const q = [from];
  while (q.length)
    for (const t of g[q.pop()] || [])
      if (!seen.has(t)) {
        seen.add(t);
        q.push(t);
      }
  return seen;
}
function waysOf(ok) {
  const M = MAP;
  const inc = {};
  const city = !!M.info.city;
  const goes = (e, idx) => (idx === 0 || !e.oneway) && e.noThrough !== idx;
  for (const e of M.edgeList) {
    (inc[e.a] = inc[e.a] || []).push(e);
    (inc[e.b] = inc[e.b] || []).push(e);
  }
  const st = [];
  const fwd = {};
  const rev = {};
  let outs = null;
  const portalsOut = () => {
    if (outs) return outs;
    outs = [];
    for (const n of M.nodeList.length ? M.nodeList : Object.values(M.nodes)) {
      const es = inc[n.id] || [];
      if (es.length !== 1 || n.type === 'deadend' || !ok(es[0])) continue;
      const e = es[0];
      const idx = e.a === n.id ? 0 : 1;
      if (goes(e, idx)) outs.push(e.id + '><'[idx]);
    }
    return outs;
  };
  for (const e of M.edgeList)
    if (ok(e)) {
      if (goes(e, 0)) st.push(e.id + '>');
      if (goes(e, 1)) st.push(e.id + '<');
    }
  for (const s of st) {
    const e = M.edges[s.slice(0, -1)];
    const f = s.endsWith('>');
    const n = f ? e.b : e.a;
    const out = (fwd[s] = []);
    if (city && M.nodes[n].type !== 'deadend' && inc[n].length === 1) {
      for (const p of portalsOut()) if (p !== e.id + (f ? '<' : '>')) out.push(p);
    } else if (inc[n].length === 1) {
      if (!e.oneway) out.push(e.id + (f ? '<' : '>'));
    } else
      for (const o of inc[n])
        if (o !== e && ok(o)) {
          const idx = o.a === n ? 0 : 1;
          if (goes(o, idx)) out.push(o.id + '><'[idx]);
        }
    for (const t of out) (rev[t] = rev[t] || []).push(s);
  }
  return { states: st, fwd, rev };
}
function cityComponent({ states: st, fwd, rev }) {
  let comp = new Set();
  const tried = new Set();
  for (const s0 of st) {
    if (comp.size * 2 > st.length) break;
    if (tried.has(s0)) continue;
    const a = walkWays(fwd, s0);
    const b = walkWays(rev, s0);
    const both = new Set([...a].filter((x) => b.has(x)));
    for (const x of both) tried.add(x);
    if (both.size > comp.size) comp = both;
  }
  return comp;
}

function roadsAbove(M) {
  M.ab = null;
  if (!M.info.city) {
    useCarriageway(COUNTRY_AUTOBAHN);
    return true;
  }
  const T = realTown();
  levelProfiles(M.edgeList, T.ways);
  placeBarriers(M.edgeList);
  const roles = M.cityOnly ? null : realAutobahn(M, T);
  if (roles) Object.assign(M.role, roles);
  else noCarriageway();
  insideJunctions(M);
  return true;
}
function insideJunctions(M) {
  const junctions = makeGrid(64);
  const nearby = [];
  for (const n of M.nodeList) {
    if (!n.conns.length || n.type === 'pass') continue;
    let r = 0;
    for (const c of n.conns)
      for (const s of [0, c.poly.len / 2, c.poly.len]) {
        const p = c.poly.at(s);
        r = Math.max(r, hyp(p.x - n.x, p.z - n.z));
      }
    const lv = Math.max(...n.arms.map((a) => Math.abs(levelAt(a.e, a.e.na === n ? 0 : a.e.len))));
    r += 2;
    gridAddBox(junctions, { n, r, lv, paths: n.conns.filter((c) => !c.bike) }, n.x - r, n.x + r, n.z - r, n.z + r);
  }
  function pathBounds(poly, pad) {
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const p of poly.p) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      z0 = Math.min(z0, p.z);
      z1 = Math.max(z1, p.z);
    }
    return { poly, x0: x0 - pad, x1: x1 + pad, z0: z0 - pad, z1: z1 + pad };
  }
  function nearPath(J, p) {
    J.bounds ??= J.paths.map(({ poly }) => pathBounds(poly, 1.5));
    for (const c of J.bounds) {
      if (p.x < c.x0 || p.x > c.x1 || p.z < c.z0 || p.z > c.z1) continue;
      if (c.poly.project(p.x, p.z).dist < 1.5) return true;
    }
    return false;
  }
  const inside = (e, ln) => {
    const { x0, x1, z0, z1 } = pathBounds(ln, 0);
    let hit = 0;
    for (const id of gridBox(junctions, x0, x1, z0, z1, nearby)) {
      const J = junctions.items[id];
      const { n, r } = J;
      if (n === e.na || n === e.nb || n.x + r < x0 || n.x - r > x1 || n.z + r < z0 || n.z - r > z1) continue;
      for (let s = 0; s <= ln.len; s += 1) {
        const p = ln.at(s);
        if (hyp(p.x - n.x, p.z - n.z) > r) continue;
        if ((e.levels?.length ? levelAt(e, e.poly.project(p.x, p.z).s) : 0) !== J.lv) continue;
        if (!nearPath(J, p)) continue;
        hit++;
        if (hit >= 3 && hit * 2 >= ln.len) return true;
      }
    }
    return false;
  };
  for (const e of M.edgeList)
    if (!e.noAI && e.lane.some((ln) => ln && inside(e, ln))) Object.assign(e, { noAI: true, inJx: true });
  for (let more = true; more;) {
    more = false;
    for (const e of M.edgeList) {
      if (e.noAI) continue;
      const dead = (e.oneway ? [0] : [0, 1]).every((idx) => {
        const m = idx === 0 ? e.nb : e.na;
        const go = (m.connMap[e.id] || []).filter((c) => !c.bike);
        return m.type === 'pass' && go.length > 0 && go.every((c) => c.out.inJx);
      });
      if (dead) {
        Object.assign(e, { noAI: true, inJx: true });
        more = true;
      }
    }
  }
}
const placeKey = ({ id, from }) => (from ? id + '@' + from : id);
export function buildMap() {
  const M = MAP;
  if (M.world && M.town === M.world.id && M.city && M.seed === M.builtSeed) return M;
  const town = realTown();
  const styleKey = () =>
    M.seed +
    '|' +
    (styleChoice() || 'auto') +
    '|' +
    (town ? placeKey(town) : '') +
    (M.city ? (M.cityOnly ? '|city' : '|cityab') : '');
  if (M.built && M.builtKey === styleKey()) return M;
  for (let at = 0; at < 30; at++) {
    if (generateMap(M.seed, at) && buildGraph() && roadsAbove(M) && planRoute(M.seed + at * 1000003)) {
      M.info.attempt = at;
      M.info.testAvailable = !!M.route.length;
      planKerbs(M, cornerSites(M), START);
      if (M.info.city) for (const st of M.route) if (M.nodes[st.node]) cornerFits(M.nodes[st.node]);
      M.builtSeed = M.seed;
      M.builtKey = styleKey();
      break;
    }
    if (M.role.plan) M.cityOnly = false;
  }
  return M;
}
export function buildPieceMap(seed, stage = null) {
  const M = MAP;
  const town = realTown();
  M.seed = seed;
  M.built = false;
  if (!generateMap(seed, 0)) return null;
  stage?.('street layout');
  if (!buildGraph()) return null;
  stage?.('lanes and connections');
  if (!roadsAbove(M)) return null;
  stage?.('levels and motorway');
  if (!town.piece && !M.info.worldBake) withAllTasks(M, seed, !!M.role.plan || openExam(M, seed));
  M.info.testAvailable = !!M.route.length;
  planKerbs(M, cornerSites(M), START);
  M.builtSeed = M.seed;
  M.builtKey = M.seed + '|' + (styleChoice() || 'auto') + '|' + placeKey(town) + (M.cityOnly ? '|city' : '|cityab');
  return M;
}
const CORE_MIN = 6;
const CROSSING = { step: 0.5, hair: 0.01 };
function firstTogether(path, along, lim, from, way) {
  const { step, hair } = CROSSING;
  for (let k = from; k >= 0 && k * step <= along.len;) {
    const p = along.at(k * step);
    const { dist } = path.project(p.x, p.z);
    if (dist < lim) return k * step;
    k += way * Math.max(1, Math.ceil((dist - lim - hair) / step));
  }
  return -1;
}
export function metresTogether(path, along, lim) {
  const first = firstTogether(path, along, lim, 0, 1);
  return first < 0 ? null : [first, firstTogether(path, along, lim, Math.floor(along.len / CROSSING.step), -1)];
}
const MOUTH = { corner: 5, zoneCorner: 3.5, least: 2, core: 3, betweenKerbs: 1.5, sideBySide: 0.7 };
const cornerRoom = (e) => (e.zone || e.vb ? MOUTH.zoneCorner : MOUTH.corner);
function setTrim(arm, trim) {
  arm.trim = trim;
  if (arm.end === 0) arm.e.trimA = trim;
  else arm.e.trimB = trim;
}
const MAPPED_PATH = new WeakMap();
function lanesOf(e) {
  const lanes = buildLanes(e, true);
  while (!lanes.next().done) continue;
  return e.lane;
}
function moveEnd(n, e, metres) {
  const { d } = n.arms[0];
  n.x -= d.x * metres;
  n.z -= d.z * metres;
  const { first, path } = MAPPED_PATH.get(e);
  e.shape = e.a === first ? cityShape(e.na, e.nb, e.kind, path) : cityShape(e.nb, e.na, e.kind, path).reverse();
  e.poly = layPoly(e, e.na, e.nb);
  streetDimensions(e);
  for (const end of [e.na, e.nb]) setArm(end, end.armOf[e.id]);
}
function lengthenAtMapEdge(M) {
  for (const n of M.nodeList) {
    if (n.type !== 'portal') continue;
    const { e } = n.arms[0];
    const missing = e.trimA + e.trimB + CORE_MIN - e.len;
    if (missing <= 0 || (e.na.type === 'portal' && e.nb.type === 'portal')) continue;
    moveEnd(n, e, missing);
    e.short = true;
  }
}
function kerbsMeet(arm, other) {
  const apart = Math.abs(cross(arm.d, other.d));
  const along = dot(arm.d, other.d);
  if (along > MOUTH.sideBySide || apart <= 0.3) return 0;
  return Math.max(0, (other.e.hw + arm.e.hw * along) / apart);
}
function mouthOf(n, arm) {
  if (n.type !== 'rvl' && n.type !== 'prio') return { corner: 0, wanted: 0 };
  const corner = Math.max(...n.arms.filter((o) => o !== arm).map((o) => kerbsMeet(arm, o)));
  return { corner: Math.min(arm.trim, corner), wanted: Math.min(arm.trim, corner + MOUTH.least) };
}
function grow(mouths, goals, most) {
  const missing = goals.map((goal, k) => Math.max(0, goal - mouths[k]));
  const share = clamp((most - mouths[0] - mouths[1]) / (missing[0] + missing[1] || 1), 0, 1);
  return mouths.map((mouth, k) => mouth + missing[k] * share);
}
function fitShortTrims(M) {
  for (const e of M.edgeList) {
    const sum = e.trimA + e.trimB;
    if (e.len - sum >= CORE_MIN) continue;
    e.short = true;
    if (sum <= 0) continue;
    const room = e.len > CORE_MIN ? (e.len - CORE_MIN) / sum : (e.len * 0.4) / sum;
    const arms = [e.na, e.nb].map((n) => n.arms.find((a) => a.e === e));
    let mouths = arms.map((a) => a.trim * room);
    if (!arms.some((a) => a.n.type === 'light')) {
      const [first, second] = arms.map((a) => mouthOf(a.n, a));
      const wanted = [first.wanted, second.wanted].map((metres, k) => Math.max(metres, mouths[k]));
      const corners = [first.corner, second.corner];
      const evenly = grow(mouths, wanted, e.len - MOUTH.core);
      const atKerbs = grow(
        mouths.map((metres, k) => Math.min(metres, corners[k])),
        corners,
        e.len - MOUTH.betweenKerbs,
      );
      mouths = evenly.every((metres, k) => metres >= corners[k]) ? evenly : grow(atKerbs, wanted, e.len - MOUTH.core);
    }
    arms.forEach((a, k) => setTrim(a, mouths[k]));
  }
}
const dot = (a, b) => a.x * b.x + a.z * b.z;
const cross = (a, b) => a.x * b.z - a.z * b.x;
const laneOff = (e) =>
  e.oneway ? (e.nl ? (e.lw * (Math.max(...e.nl) - 1)) / 2 : 0) : e.cs / 2 + (e.band || e.lw) - e.lw / 2;

export function cityShape(from, to, kind, sh) {
  const raw = [{ x: from.x, z: from.z }];
  for (let k = 0; k + 1 < sh.length; k += 2) raw.push({ x: sh[k], z: sh[k + 1] });
  raw.push({ x: to.x, z: to.z });
  return easeBends(raw, BEND_R[kind] || BEND_R.town).slice(1, -1);
}
export const layPoly = (e, na, nb) => middleOfLanes(new Poly([na, ...e.shape, nb].map((p) => ({ x: p.x, z: p.z }))), e);
export function setArm(n, a) {
  const p = a.end === 0 ? a.e.poly.at(0) : a.e.poly.at(a.e.len);
  const sg = a.end === 0 ? 1 : -1;
  a.d = { x: p.dx * sg, z: p.dz * sg };
  a.ang = Math.atan2(a.d.z, a.d.x);
  a.n = n;
  a.inIdx = a.end === 1 ? 0 : 1;
  a.outIdx = a.end === 0 ? 0 : 1;
  a.canIn = !a.e.oneway || a.end === 1;
  a.canOut = !a.e.oneway || a.end === 0;
}
export function* buildLanes(e, city, shifts = null, remember = false) {
  const core = withoutEndCrumbs(e.poly.slice(e.trimA, e.len - e.trimB), e.hw - (e.bike || e.lw) / 2);
  e.core = core;
  if (remember && e.nl) e.shifts = [];
  if (e.nl) {
    const wide = Math.max(...e.nl);
    const outer = e.oneway ? (e.lw * (wide - 1)) / 2 : e.cs / 2 + e.band - e.lw / 2;
    const along = (idx, d) => (idx === 0 ? core.offset(d) : core.reversed().offset(d));
    const slotOff = (q, i) => {
      const base = laneOff(q);
      const s = q.carSlots?.[i];
      return s ? base - s[0] * q.lw : base;
    };
    const meet = (n, idx, leaving) => {
      const f = n.arms.length === 2 ? n.arms.find((a) => a.e !== e) : null;
      if (!f || e.oneway !== f.e.oneway) return 0;
      if (e.leftEdge && f.e.leftEdge) return -e.lw * Math.max(0, wide - Math.max(...(f.e.nl || [1])));
      const fIdx = f.e.oneway ? 0 : leaving ? f.inIdx : f.outIdx;
      if (!f.e.lane && f.e.oneway && ((leaving && !f.canIn) || (!leaving && !f.canOut))) return 0;
      const own = slotOff(e, idx);
      const other = slotOff(f.e, fIdx);
      const inside = (q) => q.hw - q.lw / 2;
      if (!f.e.nl) return Math.min(other, inside(e)) - own;
      const mid = (own + other) / 2;
      if (!city) return mid - own;
      return Math.min(mid, inside(e), inside(f.e)) - own;
    };
    e.lanes = [];
    for (const idx of e.oneway ? [0] : [0, 1]) {
      const group = [];
      e.lanes.push(group);
      const from = shifts ? shifts[idx][0] : meet(idx === 0 ? e.na : e.nb, idx, true);
      const to = shifts ? shifts[idx][1] : meet(idx === 0 ? e.nb : e.na, idx, false);
      const [n0, n1] = idx === 0 ? [e.na, e.nb] : [e.nb, e.na];
      const atStart = shifts ? shifts[idx][2] : city && !e.oneway && n0.arms.length === 2;
      const atEnd = shifts ? shifts[idx][3] : city && !e.oneway && n1.arms.length === 2;
      if (remember) e.shifts.push([from, to, atStart, atEnd]);
      const slots = e.carSlots?.[idx];
      const mid = (idx === 0 ? 1 : -1) * (e.mid || 0);
      for (let k = 0; k < (slots?.length ?? e.nl[idx]); k++) {
        const off = outer - (slots?.[k] ?? k) * e.lw;
        const low = mid + e.cs / 2 + e.lw / 2 - off;
        const hi = e.hw - e.lw / 2 - off;
        const own = (shift) => (e.leftEdge ? Math.min(0, shift + k * e.lw) : shift);
        group.push(
          yield* easeShift(
            along(idx, off),
            clamp(own(from), atStart ? low : -Infinity, hi),
            clamp(own(to), atEnd ? low : -Infinity, hi),
            e.leftEdge ? LANE_SHIFT.motorway : LANE_SHIFT.street,
          ),
        );
        yield;
      }
    }
    e.lane = [e.lanes[0][0], e.oneway ? null : e.lanes[1][0]];
    if (e.bike && !e.oneway) {
      const b = e.cs / 2 + e.band + e.bike / 2;
      e.blane = [core.offset(b), core.reversed().offset(b)];
    }
  } else if (e.oneway) e.lane = [core, null];
  else {
    e.lane = [core.offset(e.cs / 2 + e.lw / 2), core.reversed().offset(e.cs / 2 + e.lw / 2)];
    if (e.bike)
      e.blane = [core.offset(e.cs / 2 + e.lw + e.bike / 2), core.reversed().offset(e.cs / 2 + e.lw + e.bike / 2)];
  }
  if (e.narrow) {
    const nw = e.narrow;
    const bi = nw.side < 0 ? 1 : 0;
    const d0 = (nw.side * e.lw) / 2;
    const d1 = -nw.side * (nw.site && e.lw < 2.9 ? 1.3 : 1.0);
    const pts = [];
    for (let q = e.trimA; q <= e.len - e.trimB + 0.01; q += 2) {
      let w = clamp((q - (nw.s0 - 10)) / 10, 0, 1) * clamp((nw.s1 + 10 - q) / 10, 0, 1);
      w = w * w * (3 - 2 * w);
      const p = e.poly.at(Math.min(q, e.len - e.trimB));
      const d = d0 + (d1 - d0) * w;
      pts.push({ x: p.x - p.dz * d, z: p.z + p.dx * d });
    }
    e.lane[bi] = new Poly(bi === 1 ? pts.reverse() : pts);
  }
}
export function streetDimensions(e) {
  e.len = e.poly.len;
  e.cs = e.cs || 0;
  const wide = e.nl ? Math.max(...e.nl) : 1;
  const asym = !!e.nl && !e.oneway && !e.cs && e.nl[0] !== e.nl[1];
  e.band = asym ? (e.lw * (e.nl[0] + e.nl[1])) / 2 : e.lw * wide;
  if (asym) e.mid = (e.lw * (e.nl[1] - e.nl[0])) / 2;
  e.hw = e.oneway ? (e.lw * wide) / 2 : e.band + e.bike + e.cs / 2;
  if (!e.nl) e.band = undefined;
  let x0 = 1e9;
  let x1 = -1e9;
  let z0 = 1e9;
  let z1 = -1e9;
  for (const p of e.poly.p) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z);
    z1 = Math.max(z1, p.z);
  }
  e.bb = [x0 - 14, x1 + 14, z0 - 14, z1 + 14];
  let rmin = 1e9;
  const q = e.poly.p;
  for (let i = 1; i < q.length - 1; i++) {
    const a = hyp(q[i].x - q[i - 1].x, q[i].z - q[i - 1].z);
    const b = hyp(q[i + 1].x - q[i].x, q[i + 1].z - q[i].z);
    const c = hyp(q[i + 1].x - q[i - 1].x, q[i + 1].z - q[i - 1].z);
    const ar =
      Math.abs((q[i].x - q[i - 1].x) * (q[i + 1].z - q[i - 1].z) - (q[i].z - q[i - 1].z) * (q[i + 1].x - q[i - 1].x)) /
      2;
    if (ar > 1e-6 && a > 2 && b > 2) rmin = Math.min(rmin, (a * b * c) / (4 * ar));
  }
  e.vcap = rmin < 400 ? Math.sqrt(2.5 * rmin) : 0;
}
function buildGraph() {
  const M = MAP;
  M.built = true;
  for (const e of M.edgeList) {
    e.na = M.nodes[e.a];
    e.nb = M.nodes[e.b];
    e.poly = layPoly(e, e.na, e.nb);
    streetDimensions(e);
    e.tl = [null, null];
    e.na.arms.push({ e, end: 0 });
    e.nb.arms.push({ e, end: 1 });
  }
  M.nodeList = Object.values(M.nodes);
  for (const n of M.nodeList) {
    for (const a of n.arms) {
      setArm(n, a);
    }
    n.arms.sort((a, b) => a.ang - b.ang);
    if (!n.type) n.type = n.arms.length === 1 ? 'portal' : n.arms.length === 2 ? 'pass' : 'rvl';
    n.prio = n.prio || [];
    n.stop = n.stop || [];
    n.armOf = {};
    for (const a of n.arms) n.armOf[a.e.id] = a;
  }
  for (const n of M.nodeList) {
    n.rad = 0;
    for (const a of n.arms) {
      let t = 0;
      if (n.type === 'portal' || n.type === 'rampend' || n.type === 'deadend') t = 0;
      else if (n.type === 'roundabout') t = (n.rb || RB).trim;
      else {
        for (const o of n.arms)
          if (o !== a) {
            const sn = Math.abs(cross(a.d, o.d));
            if (sn > 0.3) t = Math.max(t, o.e.hw / sn);
            else if (M.info.city && dot(a.d, o.d) > 0) t = Math.max(t, o.e.hw / 0.3);
          }
        if (t === 0 && n.type === 'pass' && n.arms.length === 2) {
          const other = n.arms[0] === a ? n.arms[1] : n.arms[0];
          const gap = Math.max(Math.abs(a.e.hw - other.e.hw), Math.abs((a.e.mid || 0) - (other.e.mid || 0)));
          if (gap > 0.25) {
            n.taper = true;
            const want = a.e.hw >= other.e.hw ? clamp(gap * 6.5, 5, 16) : clamp(gap * 1.5, 1.5, 4);
            t = Math.min(want, Math.max(0.5, a.e.len * 0.28));
          } else t = 0.5;
        } else t = t === 0 ? 0.5 : t + cornerRoom(a.e);
      }
      setTrim(a, t);
      n.rad = Math.max(n.rad, t);
    }
  }
  if (M.info.city) {
    lengthenAtMapEdge(M);
    fitShortTrims(M);
    roomAtForks(M, lanesOf, setTrim);
    M.info.stops = placeMappedStops(M.edgeList, realTown()?.streetPoints || []);
    for (const e of M.edgeList)
      if (e.bumps) e.bumps = e.bumps.map((b) => ({ ...b, s: e.poly.project(b.x, b.z).s })).sort((a, b) => a.s - b.s);
    const facts = CITY.facts[M.info.town];
    if (facts) applyStreetFacts(M.edgeList, facts);
  }
  for (const e of M.edgeList)
    if (e.zebraNear) e.zebra = Math.round(e.zebraNear === 'a' ? e.trimA + 11 : e.len - e.trimB - 11);
  for (const e of M.edgeList) {
    if (e.len - e.trimA - e.trimB < (e.short ? 0 : 6)) return false;
    const lanes = buildLanes(e, M.info.city, null, M.info.worldBake);
    while (!lanes.next().done) continue;
  }
  markSolids(M.edgeList);
  markSignalCrossings(M.nodeList, realTown()?.signalCrossings || []);
  for (const n of M.nodeList) {
    n.conns = [];
    n.connMap = {};
    n.bconnMap = {};
    n.cr = {};
    if (n.type === 'portal' || n.type === 'rampend' || n.type === 'deadend') continue;
    const goesOn = (ai, ao) => ao !== ai && ao.canOut && (!n.real || dot(ai.d, ao.d) < 0.75 || slipBend(n, ai, ao));
    for (const ai of n.arms) if (ai.canIn && n.leftIn) dropNeedlessArrows(n, ai, goesOn);
    for (const ai of n.arms)
      if (ai.canIn)
        for (const ao of n.arms)
          if (goesOn(ai, ao)) {
            const c = makeConn(n, ai, ao, false);
            n.conns.push(c);
            (n.connMap[ai.e.id] = n.connMap[ai.e.id] || []).push(c);
            const spec = ai.e.turns && ai.e.turns[ai.inIdx];
            const wantsLeft = (n.leftIn || []).includes(ai.e.id) || (!!spec && spec.some((t) => t === 'L'));
            const room = ai.e.cs > 0 || laneFor(ai, 'L', n) > 0;
            if (n.paired && ao.e.pairLink && c.turn === 'straight' && wantsLeft && room) {
              const f = makeConn(n, ai, ao, false, 'left');
              n.conns.push(f);
              n.connMap[ai.e.id].push(f);
            }
            if (ai.e.blane && ao.e.blane && c.turn === 'straight') {
              const b = makeConn(n, ai, ao, true);
              n.conns.push(b);
              n.bconnMap[ai.e.id] = b;
            }
          }
    if (n.type === 'prio')
      for (const c of n.conns)
        if (n.prio.includes(c.in.id)) {
          const f = { x: -c.ai.d.x, z: -c.ai.d.z };
          const th = (a) => Math.atan2(cross(f, a.d), dot(f, a.d));
          const other = n.armOf[n.prio.find((id) => id !== c.in.id)];
          c.pturn = c.ao === other ? 'follow' : th(c.ao) < th(other) ? 'left' : 'right';
        }
    for (const a of n.conns)
      for (const b of n.conns) {
        if (a === b) continue;
        if (a.in === b.in && a.bike === b.bike) continue;
        if (n.real && apartFlows(a, b)) continue;
        const lim = a.bike || b.bike ? 1.7 : sharpTurn(a) || sharpTurn(b) ? 3.2 : 2.3;
        const together = metresTogether(a.poly, b.poly, lim);
        if (together) n.cr[a.id + '|' + b.id] = together;
      }
    if (M.info.city && n.type !== 'pass' && n.type !== 'roundabout') setStopBacks(n.conns.filter((c) => !c.bike));
  }
  for (const e of M.edgeList) {
    e.isl = [];
    if (!e.cs || e.zebra == null) continue;
    const T = (i) => (e.tl[i] ? e.tl[i].len + e.tl[i].taper + 3 : 0);
    const lo = e.trimA + T(1);
    const hi = e.len - e.trimB - T(0);
    for (const [a, b] of [
      [e.zebra - 7.5, e.zebra - 2.4],
      [e.zebra + 2.4, e.zebra + 7.5],
    ])
      if (a > lo && b < hi) e.isl.push([a, b]);
  }
  openForWays(M.edgeList);
  closeMappedTurns(M, realTown()?.bans || []);
  if (M.info.city) {
    closeTraps(M);
    giveRingsTheWay(M);
    for (const n of M.nodeList) if (signalled(n)) partClashingArms(n);
    sameGroupCount(M);
    coordinateLights(M);
  }
  return true;

  function dropNeedlessArrows(n, ai, goesOn) {
    const ways = n.arms.filter((ao) => goesOn(ai, ao));
    const letters = ai.e.turns?.[ai.inIdx];
    if (!letters?.some((letter) => letter.includes('L'))) return;
    if (ways.length !== 1 || dot(ai.d, ways[0].d) > -0.8 || !n.leftIn.includes(ai.e.id)) return;
    n.leftIn = n.leftIn.filter((id) => id !== ai.e.id);
    ai.e.turns[ai.inIdx] = null;
  }
  function setStopBacks(conns) {
    const laneInto = (c) => c.appr || c.lead || c.in.lane[c.inIdx];
    const ways = new Map();
    const note = (line, from, to, e) => {
      if (!ways.has(line)) {
        const points = [];
        for (let s = Math.max(0, from); s <= Math.min(to, line.len); s += 1) points.push(line.at(s));
        ways.set(line, { points, from: new Set() });
      }
      ways.get(line).from.add(e);
    };
    for (const c of conns) {
      const before = laneInto(c);
      note(before, before.len - STOP_BACK.before, before.len, c.in);
      note(c.poly, 0, c.poly.len, c.in);
      note(c.out.lane[c.outIdx], 0, STOP_BACK.after, c.in);
    }
    for (const c of conns) {
      const others = [...ways.values()].filter(({ from }) => from.size > 1 || !from.has(c.in));
      c.back = stopBack(
        laneInto(c),
        others.flatMap(({ points }) => points),
      );
    }
  }
  function stopBack(lane, others) {
    const { len, half } = CAR;
    const roomAt = (back) => {
      const car = lane.at(Math.max(0, lane.len - WAITS_BEFORE - back - len / 2));
      let room = Infinity;
      for (const p of others) {
        const along = Math.abs((p.x - car.x) * car.dx + (p.z - car.z) * car.dz) - len / 2;
        const side = Math.abs((p.x - car.x) * car.dz - (p.z - car.z) * car.dx) - half;
        room = Math.min(room, hyp(Math.max(along, 0), Math.max(side, 0)) - half);
      }
      return room;
    };
    const longest = Math.min(STOP_BACK.most, lane.len - WAITS_BEFORE - len - TAIL_ROOM);
    let best = 0;
    let most = roomAt(0);
    for (let back = STOP_BACK.step; most < STOP_BACK.room && back <= longest; back += STOP_BACK.step) {
      const room = roomAt(back);
      if (room > most + STOP_BACK.better) [best, most] = [back, room];
    }
    return best;
  }
}

export function makeConn(n, ai, ao, bike, far = null, saved = null) {
  const li = bike ? ai.e.blane[ai.inIdx] : ai.e.lane[ai.inIdx] || ai.e.counterLane;
  const lo = bike ? ao.e.blane[ao.outIdx] : ao.e.lane[ao.outIdx] || ao.e.counterLane;
  const p0 = li.at(li.len);
  const p1 = lo.at(0);
  const fa = { x: p0.dx, z: p0.dz };
  const fo = { x: p1.dx, z: p1.dz };
  const dt = dot(fa, fo);
  const cr = cross(fa, fo);
  const beside = cross(fa, { x: p1.x - p0.x, z: p1.z - p0.z });
  const turnsBack = dt < TURN_BACK.facing && Math.abs(beside) > TURN_BACK.beside;
  const turn = dt > 0.8 ? 'straight' : (turnsBack ? beside : cr) > 0 ? 'right' : 'left';
  let pts;
  let vmax = Infinity;
  let appr = null;
  const left = turn === 'left' || far === 'left';
  if (saved ? saved.appr : left && n.arrows && ai.e.cs && !bike && (!n.leftIn || n.leftIn.includes(ai.e.id))) {
    appr = ai.appr || (ai.appr = mkAppr(ai.e, ai.inIdx, !saved));
    const q = appr.at(appr.len);
    p0.x = q.x;
    p0.z = q.z;
  }
  let lead = null;
  const k = saved
    ? saved.lead
    : appr || bike || n.type === 'pass'
      ? 0
      : laneFor(ai, left ? 'L' : turn === 'right' ? 'R' : 'S', n, cr > 0 ? 'R' : 'L');
  if (k > 0) {
    ai.leads = ai.leads || [];
    lead = ai.leads[k] || (ai.leads[k] = mkLead(ai.e, ai.inIdx, k));
    const q = lead.at(lead.len);
    p0.x = q.x;
    p0.z = q.z;
  }
  if (n.type === 'roundabout') {
    pts = rbPath(n, ai, ao, p0, p1);
    vmax = n.rb ? 4.6 : 6;
  } else {
    const X = lineX(p0, fa, p1, fo);
    const apart = hyp(p1.x - p0.x, p1.z - p0.z);
    const needle = !!X && Math.max(X.t, -X.u) > NEEDLE.reach * apart && X.t - X.u > NEEDLE.metres;
    if (Math.abs(cr) > 0.15 && X && X.t > 0.2 && X.u < -0.2 && !needle) {
      pts = bezQ(p0, X, p1, 14);
      if (turn !== 'straight' && (ai.e.short || ao.e.short)) pts = widestInCorner(pts, p0, X, p1);
    } else {
      const curve = (a, b) =>
        bezC(p0, { x: p0.x + fa.x * a, z: p0.z + fa.z * a }, { x: p1.x - fo.x * b, z: p1.z - fo.z * b }, p1, 12);
      pts = curve(apart * 0.4, apart * 0.4);
      if ((needle && dt < 0) || (turnsBack && tightest(pts) < HAIRPIN)) pts = roundest(curve, apart);
    }
    const th = Math.acos(clamp(dt, -1, 1));
    if (th > 0.2) {
      const R = hyp(p1.x - p0.x, p1.z - p0.z) / (2 * Math.sin(th / 2));
      const vr = Math.sqrt(3.4 * tightest(pts));
      vmax = clamp(Math.min(Math.sqrt(2.2 * R), vr), Math.min(4, vr), 14);
    } else if (n.type !== 'pass') {
      const shift = Math.sqrt(3.4 * tightest(pts));
      if (shift < 14) vmax = shift;
    }
  }
  const letters = k >= 0 && ai.e.turns && ai.e.turns[ai.inIdx] && ai.e.turns[ai.inIdx][k];
  const want = left ? 'L' : turn === 'right' ? 'R' : 'S';
  const sigTurn = letters && !letters.includes(want) ? (letters.includes('L') ? 'left' : 'right') : null;
  return {
    ...WAY_FIELDS,
    ...(sigTurn ? { sigTurn } : {}),
    id: (bike ? 'b:' : '') + ai.e.id + '>' + ao.e.id + (far ? '+' + far : ''),
    ...(far ? { far } : {}),
    node: n,
    in: ai.e,
    out: ao.e,
    ai,
    ao,
    inIdx: ai.inIdx,
    outIdx: ao.outIdx,
    poly: new Poly(pts),
    turn,
    ...(turnsBack ? { turnsBack } : {}),
    vmax,
    bike,
    appr,
    ...(lead ? { lead } : {}),
    rmin: tightest(pts),
  };
}
function widestInCorner(line, p0, X, p1) {
  const towards = (p, share) => ({ x: p.x + (X.x - p.x) * share, z: p.z + (X.z - p.z) * share });
  const [before, after] = [p0, p1].map((p) => hyp(X.x - p.x, X.z - p.z));
  const even = Math.min(before, after);
  const [from, to] = [towards(p0, 1 - even / before), towards(p1, 1 - even / after)];
  let best = line;
  const compare = (pts) => {
    if (tightest(pts) > tightest(best) * 1.02) best = pts;
  };
  for (const a of CORNER_REACHES)
    for (const b of CORNER_REACHES) compare(bezC(p0, towards(p0, a), towards(p1, b), p1, 14));
  for (const a of CORNER_REACHES) {
    const bend = bezC(from, towards(from, a), towards(to, a), to, 14);
    compare([...(before > even ? [p0] : []), ...bend, ...(after > even ? [p1] : [])]);
  }
  return best;
}
function roundest(curve, apart) {
  let best = null;
  let widest = 0;
  for (const a of NEEDLE.reaches)
    for (const b of NEEDLE.reaches) {
      const pts = curve(a * apart, b * apart);
      const radius = tightest(pts);
      if (radius > widest * 1.05) {
        widest = radius;
        best = pts;
      }
    }
  return best;
}
function tightest(pts) {
  let r = Infinity;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = hyp(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    const b = hyp(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
    const c = hyp(pts[i + 1].x - pts[i - 1].x, pts[i + 1].z - pts[i - 1].z);
    const area = Math.abs(
      (pts[i].x - pts[i - 1].x) * (pts[i + 1].z - pts[i - 1].z) -
        (pts[i].z - pts[i - 1].z) * (pts[i + 1].x - pts[i - 1].x),
    );
    if (area > 1e-6) r = Math.min(r, (a * b * c) / (2 * area));
  }
  return r;
}
const LANE_SHIFT = { street: 30, motorway: 120 };
function* easeShift(ln, from, to, reach) {
  if (Math.abs(from) < 0.05 && Math.abs(to) < 0.05) return ln;
  const L = ln.len;
  const T = Math.min(reach, L / 3);
  const pts = [];
  for (let q = 0; ; q += 2) {
    const s2 = Math.min(q, L);
    const p = ln.at(s2);
    let x = 0;
    if (s2 < T) {
      const w = 1 - s2 / T;
      x += from * w * w * (3 - 2 * w);
    }
    if (s2 > L - T) {
      const w = (s2 - (L - T)) / T;
      x += to * w * w * (3 - 2 * w);
    }
    pts.push({ x: p.x - p.dz * x, z: p.z + p.dx * x });
    if (q >= L) break;
    if (q % 256 === 254) yield;
  }
  return new Poly(pts);
}
function laneFor(ai, want, n, lean = 'R') {
  const lanes = ai.e.lanes && ai.e.lanes[ai.inIdx];
  if (!lanes || lanes.length < 2) return 0;
  const spec = ai.e.turns && ai.e.turns[ai.inIdx];
  if (!spec || spec.length !== lanes.length) return want === 'L' && n.arms.length > 2 ? lanes.length - 1 : 0;
  const fit = spec.map((t, k) => (t.includes(want) ? k : -1)).filter((k) => k >= 0);
  if (!fit.length) return want === 'L' || (want === 'S' && lean === 'L') ? lanes.length - 1 : 0;
  return want === 'L' ? fit[fit.length - 1] : fit[0];
}
function mkLead(e, idx, k) {
  const ln = e.lane[idx];
  const L = ln.len;
  const target = e.lanes[idx][k];
  const { solidFor } = sizesOf(e);
  const end = L < 12 ? L : Math.max(L * 0.5, L - solidFor - LEAD.spare);
  const start = Math.max(0, end - Math.max(LEAD.least, ms(e.limit) * LEAD.seconds) * k);
  const pts = [];
  for (let q = 0; ; q += 2) {
    const s2 = Math.min(q, L);
    const p = ln.at(s2);
    const t = target.at((s2 / L) * target.len);
    let w = clamp((s2 - start) / Math.max(1, end - start), 0, 1);
    w = w * w * (3 - 2 * w);
    pts.push({ x: p.x + (t.x - p.x) * w, z: p.z + (t.z - p.z) * w });
    if (q >= L) break;
  }
  return new Poly(pts);
}
function mkAppr(e, idx, record) {
  const ln = e.lanes ? e.lanes[idx][e.lanes[idx].length - 1] : e.lane[idx];
  const L = ln.len;
  const TL = Math.min(34, L * 0.3);
  const TP = 16;
  const d = e.cs / 2 + e.lw / 2;
  const pts = [];
  for (let q = 0; ; q += 2) {
    const s2 = Math.min(q, L);
    const p = ln.at(s2);
    let w = clamp((s2 - (L - TL - TP)) / TP, 0, 1);
    w = w * w * (3 - 2 * w);
    pts.push({ x: p.x + p.dz * d * w, z: p.z - p.dx * d * w });
    if (q >= L) break;
  }
  if (record) e.tl[idx] = { len: TL, taper: TP };
  return new Poly(pts);
}
function rbPath(n, ai, ao, p0, p1) {
  const Q = n.rb || RB;
  const th0 = ai.ang - Q.delta;
  const th1 = ao.ang + Q.delta;
  let sweep = (th0 - th1) % TAU;
  if (sweep < 0) sweep += TAU;
  const ring = (th) => ({ x: n.x + Q.rc * Math.cos(th), z: n.z + Q.rc * Math.sin(th) });
  const tan = (th) => ({ x: Math.sin(th), z: -Math.cos(th) });
  const Ein = ring(th0);
  const Eout = ring(th1);
  const c0 = lineX(p0, { x: p0.dx, z: p0.dz }, Ein, tan(th0)) || { x: (p0.x + Ein.x) / 2, z: (p0.z + Ein.z) / 2 };
  const c1 = lineX(Eout, tan(th1), p1, { x: p1.dx, z: p1.dz }) || { x: (p1.x + Eout.x) / 2, z: (p1.z + Eout.z) / 2 };
  const pts = bezQ(p0, c0, Ein, 8);
  const k = Math.max(2, Math.ceil(sweep / 0.12));
  for (let i = 1; i < k; i++) pts.push(ring(th0 - (sweep * i) / k));
  return pts.concat(bezQ(Eout, c1, p1, 8));
}

const quietStreet = (e) =>
  e.kind === 'zone' &&
  !e.oneway &&
  !e.dbl &&
  !e.narrow &&
  !e.vb &&
  !e.bikeStreet &&
  !e.school &&
  !e.bus &&
  !e.bay &&
  !e.res &&
  !e.dead &&
  !e.noAI &&
  e.zebra == null &&
  !e.zebraNear &&
  e.rail == null &&
  !!e.sw;
export function cornerSites(M = MAP) {
  const out = [];
  for (const n of M.nodeList) {
    if (n.type !== 'rvl') continue;
    for (const arm of n.arms) {
      const A = arm.e;
      if (!arm.canIn || !quietStreet(A) || A.core.len < 70) continue;
      const cs = (n.connMap[A.id] || []).filter((c) => !c.bike);
      const go = cs.find((c) => c.turn === 'straight');
      const right = cs.find((c) => c.turn === 'right');
      if (!go || !right) continue;
      const B = go.out;
      const S = right.out;
      const fromS = (n.connMap[S.id] || []).filter((c) => !c.bike);
      if (!quietStreet(B) || !quietStreet(S) || B.core.len < 40 || S.core.len < 40) continue;
      if (!fromS.some((c) => c.out === B && c.turn === 'right') || !fromS.some((c) => c.out === A && c.turn === 'left'))
        continue;
      out.push({ node: n.id, A: A.id, ai: A.nb === n ? 0 : 1, B: B.id, S: S.id });
    }
  }
  return out;
}

export function pickBasicTasks(R, sites) {
  const last = sites.length && R() < 0.5 ? 'rev' : 'park';
  const pool = ['gb'];
  if (sites.length > (last === 'rev' ? 1 : 0)) pool.push('turn');
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    const t = pool[i];
    pool[i] = pool[j];
    pool[j] = t;
  }
  return { mid: pool.slice(0, 2), last };
}

export function examRoads(M, startAt, withAutobahn) {
  const chain = new Set(withAutobahn ? CW.chain : []);
  const autobahnEnds = withAutobahn ? [M.nodes[M.role.abExit], M.nodes[M.role.abEntry]] : [];
  return Uint8Array.from(M.edgeList, (e) => {
    if (e.private || e.cut || chain.has(e.id) || e.kind === 'motorway' || (e.kind === 'ramp' && !withAutobahn))
      return 0;
    if (M.info.worldBake && !M.info.testArea) return 1;
    const p = e.poly.at(e.len / 2);
    const from = (q) => hyp(p.x - q.x, p.z - q.z);
    if (from(startAt) < (M.info.testArea || CITY.examReach)) return 1;
    return autobahnEnds.some((n) => from(n) < CITY.region) ? 1 : 0;
  });
}
export function moveParkingBay(M, { edge, side }) {
  if (!M.info.worldBake && M.edges[M.role.park]) M.edges[M.role.park].bay = undefined;
  edge.bay = parkingBay(straightestPlace(edge).s - 10, side);
  M.role.park = edge.id;
}
export function planCityTest(M, town, seed) {
  const [x, z] = town.start;
  M.role.plan = cityPlan(
    M,
    (id) => M.nodes[id].arms.map((a) => a.e),
    M.edges[START.edge],
    { x, z },
    seed,
    0,
    town.areas,
  );
  return withAllTasks(M, seed, cityExam(M, seed)) && M.route.length > 0;
}
function cityExam(M, seed) {
  const began = performance.now();
  const plan = M.role.plan;
  if (!plan) return openExam(M, seed);
  const withAutobahn = !M.cityOnly && !!M.role.abEntry;
  const first = plan.out[plan.turn];
  const trip = planExam(M, seed, {
    usable: examRoads(M, M.edges[START.edge].poly.at(START.s), withAutobahn),
    start: START.edge,
    first: M.edgeList.indexOf(M.edges[first.id]) * 2 + first.i,
    area: plan.area,
    sites: cornerSites(M),
    autobahn: withAutobahn
      ? (state) => ({
          ab: true,
          street: M.ab.ref,
          start: state(M.role.abEntryRamp, 0),
          end: state(M.role.exitRamp, 0),
          steps: [{ node: M.role.abEntry, out: M.role.exitRamp, ab: true }],
          secs: autobahnSeconds(CW) + roadSeconds(M.edges[M.role.exitRamp]),
          metres: CW.decel[1] - CW.exits[Object.keys(CW.exits)[0]],
        })
      : null,
  });
  if (!trip) return false;
  if (trip.park) moveParkingBay(M, trip.park);
  if (trip.box) placeBoxes(trip.box);
  if (trip.gb != null) M.role.gb = M.edgeList[trip.gb].id;
  M.role.sites = [trip.turn, trip.rev].filter(Boolean);
  M.route = trip.steps;
  const nodeTypes = new Set(trip.steps.map((st) => M.nodes[st.node].type));
  Object.assign(M.info, {
    routeMs: +(performance.now() - began).toFixed(1),
    routeDrafts: trip.drafts,
    plan: { turn: plan.turn, area: plan.area.name },
    route: {
      min: +(trip.secs / 60).toFixed(1),
      km: +(trip.metres / 1000).toFixed(1),
      tags: [
        ...new Set(trip.tags),
        ...(nodeTypes.has('light') ? ['lights'] : []),
        ...(nodeTypes.has('roundabout') ? ['roundabout'] : []),
        'landstrasse',
        ...(trip.fast.ab ? ['autobahn'] : []),
        ...(trip.turn ? ['turn'] : []),
        ...(trip.gb != null ? ['gb'] : []),
        ...(trip.box ? ['box'] : []),
        trip.park ? 'park' : 'rev',
      ],
    },
  });
  return true;
}
function openExam(M, seed) {
  M.info.openExam = true;
  const parking = M.edges[M.role.park];
  const trip = planExam(M, seed, {
    usable: new Uint8Array(M.edgeList.length).fill(1),
    start: START.edge,
    sites: cornerSites(M),
    open: { parking: parking?.bay?.gap ? [[M.edgeList.indexOf(parking) * 2 + (parking.bay.side > 0 ? 0 : 1)]] : [] },
  });
  if (!trip) return true;
  if (trip.gb != null) M.role.gb = M.edgeList[trip.gb].id;
  M.role.sites = [trip.turn, trip.rev].filter(Boolean);
  M.route = trip.steps;
  M.info.routeDrafts = trip.drafts;
  M.info.route = {
    min: +(trip.secs / 60).toFixed(1),
    km: +(trip.metres / 1000).toFixed(1),
    tags: [
      ...new Set(trip.tags),
      ...(trip.fast ? ['landstrasse'] : []),
      ...trip.steps.filter((st) => st.task).map((st) => (st.task === 'last' ? 'park' : st.task)),
    ],
  };
  return true;
}
function withAllTasks(M, seed, planned) {
  if (!planned) return false;
  const near = M.info.city && !M.info.openExam && M.route.length;
  const autobahn = near && !M.cityOnly && !!M.role.abEntry;
  completeTasks(M, seed, {
    start: START.edge,
    usable: near
      ? examRoads(M, M.edges[START.edge].poly.at(START.s), autobahn)
      : new Uint8Array(M.edgeList.length).fill(1),
    inLoop: !!M.info.openExam,
    abSecs: autobahn ? autobahnSeconds(CW) : 0,
    moveParking: (edge, side) => moveParkingBay(M, { edge, side }),
  });
  return true;
}
const planRoute = (seed) => withAllTasks(MAP, seed, MAP.info.city ? cityExam(MAP, seed) : genRoute(seed));
function genRoute(seed) {
  const M = MAP;
  const R = mulberry32((seed * 31337 + 7) | 0);
  const noise = {};
  const uses = {};
  const eN = (e, i) => (i === 0 ? e.nb : e.na);
  for (const e of M.edgeList) noise[e.id] = R();
  const spread = !!M.info.town;
  if (spread) {
    const town = M.edgeList.filter((e) => /^q/.test(e.id));
    const f = town[Math.floor(R() * town.length)].poly.at(0);
    const far = town.reduce((most, e) => Math.max(most, hyp(e.poly.at(0).x - f.x, e.poly.at(0).z - f.z)), 0);
    for (const e of town) {
      const p = e.poly.at(e.len / 2);
      noise[e.id] = 0.15 * noise[e.id] + 0.85 * (hyp(p.x - f.x, p.z - f.z) / far);
    }
  }
  const edges = M.edgeList;
  const index = new Map(edges.map((e, k) => [e, k]));
  const factor = (e) => (spread ? 0.45 + 1.6 * noise[e.id] : 0.85 + 0.3 * noise[e.id]);
  const base = Float64Array.from(edges, (e) => (e.len / (Math.min(e.limit, 100) / 4.5)) * factor(e));
  const path = (from, goal) => {
    const k0 = index.get(from.e) * 2 + from.i;
    const dist = new Float64Array(edges.length * 2).fill(Infinity);
    const prev = new Int32Array(edges.length * 2).fill(-1);
    const via = new Array(edges.length * 2);
    dist[k0] = 0;
    const open = new OpenList();
    open.push({ k: k0, d: 0 });
    const relax = (s, k, node, cost) => {
      const d = s.d + cost;
      if (!(dist[k] <= d)) {
        dist[k] = d;
        prev[k] = s.k;
        via[k] = node;
        open.push({ k, d });
      }
    };
    while (open.size) {
      const s = open.pop();
      const se = edges[s.k >> 1];
      const si = s.k & 1;
      if (s.d > dist[s.k]) continue;
      if (s.k !== k0 && goal(se, si)) {
        const steps = [];
        for (let k = s.k; prev[k] !== -1; k = prev[k])
          steps.unshift(
            via[k] === 'RE1'
              ? { node: 'RE1', out: edges[k >> 1].id, ab: true }
              : { node: via[k], out: edges[k >> 1].id },
          );
        return { steps, end: { e: se, i: si }, cost: s.d };
      }
      const n = eN(se, si);
      if (n.id === 'RE1') {
        relax(s, index.get(M.edges.r2) * 2, 'RE1', 70);
        continue;
      }
      for (const c of n.connMap[se.id] || []) {
        const on = eN(c.out, c.outIdx);
        if ((c.out.dead && !(c.out.exit && se.exit)) || on.type === 'portal' || on.type === 'deadend') continue;
        if (spread && n.type !== 'pass' && c.turn !== 'straight' && c.rmin < HAIRPIN) continue;
        if (c.turn !== 'straight' && n.type !== 'pass' && se.core.len < 36 && !se.apart) continue;
        const k = index.get(c.out) * 2 + c.outIdx;
        relax(s, k, n.id, base[k >> 1] + (uses[c.out.id] || 0) * 60 + (c.turn === 'straight' ? 2 : 6));
      }
    }
    return null;
  };
  const edgeGoal = (id, i) => (e, k) => e.id === id && (i == null || k === i);
  const pos = (e) => e.poly.at(e.len / 2);
  const shuf = (a) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(R() * (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  };
  const must = [];
  const opt = [];
  const E = M.edgeList;
  const one = (list) => (list.length ? list[Math.floor(R() * list.length)] : null);
  const add = (arr, tag, e, i, e2, i2) => {
    if (e) arr.push({ tag, goals: e2 ? [edgeGoal(e.id, i), edgeGoal(e2.id, i2)] : [edgeGoal(e.id, i)], at: pos(e) });
  };
  if (M.nodeList.some((n) => n.stop.length))
    must.push({ tag: 'stop', goals: [(e, i) => eN(e, i).stop.includes(e.id)] });
  const oneway = M.role.oneway;
  if (M.edgeList.some((e) => e.oneway && e.kind === 'zone' && !e.dbl && !e.dead))
    must.push({
      tag: 'oneway',
      goals: [(e) => !!e.oneway && e.kind === 'zone' && !e.dbl && !e.dead && (!oneway || e.id === oneway)],
    });
  if (E.some((e) => e.vb)) must.push({ tag: 'vb', goals: [(e) => !!e.vb] });
  {
    const cs = [];
    for (const n of M.nodeList)
      if (n.arrows) for (const c of n.conns) if (c.appr && !c.out.oneway && c.in.core.len > 80) cs.push(c);
    const c = one(cs);
    if (c)
      must.push({
        tag: 'turnlane',
        goals: [edgeGoal(c.in.id, c.inIdx), edgeGoal(c.out.id, c.outIdx)],
      });
  }
  add(opt, 'median', one(E.filter((e) => e.dbl && e.core.len > 60)), 0);
  for (const e of E)
    if (e.narrow) add(opt, e.narrow.site ? 'site' : e.narrow.van ? 'van' : 'narrow', e, e.narrow.side < 0 ? 1 : 0);
  add(opt, 'bikeStreet', one(E.filter((e) => e.bikeStreet)));
  if (E.some((e) => e.school)) must.push({ tag: 'school', goals: [(e) => !!e.school] });
  {
    const ze = E.find((e) => e.zebraNear);
    if (ze) {
      const n = ze.zebraNear === 'a' ? ze.na : ze.nb;
      const idx = n === ze.na ? 0 : 1;
      const cs = n.conns.filter(
        (c) =>
          c.out === ze &&
          c.outIdx === idx &&
          !c.bike &&
          (c.turn !== 'straight' || n.type === 'roundabout') &&
          c.in.core.len >= 36 &&
          !c.in.dead,
      );
      const c = one(cs);
      if (c) must.push({ tag: 'zebraTurn', goals: [edgeGoal(c.in.id, c.inIdx), edgeGoal(ze.id, idx)] });
    }
  }
  add(opt, 'zebra', one(E.filter((e) => e.zebra != null && e.kind === 'main')));
  add(opt, 'bus', one(E.filter((e) => e.bus)), 0);
  {
    const n = M.nodeList.find((m) => m.rb);
    if (n) {
      const a = shuf(n.arms.slice());
      add(opt, 'mini', a[0].e, a[0].inIdx, a[1].e, a[1].outIdx);
    }
  }
  {
    const n = M.nodeList.find((m) => m.bend);
    if (n) {
      const a = n.armOf[n.prio[0]];
      const b = n.armOf[n.prio[1]];
      const f = R() < 0.5;
      add(opt, 'bend', (f ? a : b).e, (f ? a : b).inIdx, (f ? b : a).e, (f ? b : a).outIdx);
    }
  }
  {
    const n = M.nodeList.find((m) => m.type === 'light' && m.sigOff);
    if (n) {
      const a = n.arms.find((q) => q.e.kind !== 'main' && q.canIn);
      if (a) add(opt, 'light2', a.e, a.inIdx);
    }
  }
  shuf(opt);
  const n1 = M.edges.n1;
  const exitIn = M.role.exitIn || { id: 'v31', i: 1 };
  const b2 = M.edges[exitIn.id];
  const autobahn = !!n1 && !!b2;
  const park = M.edges[M.role.park];
  const gb = M.edges[M.role.gb];
  const gp = pos(gb);
  const sd = (q) => hyp(M.nodes[q.node].x - gp.x, M.nodes[q.node].z - gp.z) * (0.8 + 0.4 * R());
  const sites = cornerSites(M)
    .map((q) => [sd(q), q])
    .sort((a, b) => a[0] - b[0])
    .map((x) => x[1]);
  const tasks = pickBasicTasks(R, sites);
  const siteFor = { turn: null, rev: null };
  for (const t of ['rev', 'turn'])
    if (t === tasks.last || tasks.mid.includes(t))
      siteFor[t] =
        sites.find((q) => q !== siteFor.rev && q !== siteFor.turn && (!siteFor.rev || q.node !== siteFor.rev.node)) ||
        null;
  const turnSite = siteFor.turn;
  if (turnSite)
    must.push({ tag: 'turn', goals: [edgeGoal(turnSite.A, turnSite.ai)], run: (corner) => corner('turn', turnSite) });
  const build = (A0, C0) => {
    for (const k in uses) delete uses[k];
    const A = A0.slice();
    const C = C0.slice();
    let cur = { e: M.edges[START.edge], i: 0 };
    const steps = [];
    const tags = [];
    let fail = false;
    const go = (goal, task, site) => {
      if (fail) return;
      if (goal(cur.e, cur.i) && !task) return;
      const p = path(cur, goal);
      if (!p) {
        fail = true;
        return;
      }
      for (const st of p.steps) {
        uses[st.out] = (uses[st.out] || 0) + 1;
        steps.push(st);
      }
      if (task) steps[steps.length - 1].task = task;
      if (site) steps[steps.length - 1].site = site;
      cur = p.end;
    };
    const corner = (task, q) => {
      go(edgeGoal(q.A, q.ai), task, q);
      if (fail || task !== 'turn') return;
      steps.push({ node: q.node, out: q.A, back: true });
      uses[q.A] = (uses[q.A] || 0) + 1;
      cur = { e: M.edges[q.A], i: 1 - q.ai };
    };
    const phase = (list) => {
      while (list.length && !fail) {
        let bi = 0;
        let bc = 1e9;
        list.forEach((it, k) => {
          const p = it.goals[0](cur.e, cur.i) ? { cost: 0 } : path(cur, it.goals[0]);
          if (p && p.cost < bc) {
            bc = p.cost;
            bi = k;
          }
        });
        const it = list.splice(bi, 1)[0];
        if (it.run) it.run(corner);
        else {
          for (const g of it.goals) go(g);
          tags.push(it.tag);
        }
      }
    };
    phase(A);
    if (autobahn) {
      go(edgeGoal(b2.id, exitIn.i));
      go(edgeGoal(n1.id, 0));
      go(edgeGoal('r1', 0));
      go(edgeGoal(M.role.siren, M.role.sirenDir));
      go(edgeGoal(n1.id, 1));
    }
    phase(C);
    if (tasks.mid.includes('gb')) go(edgeGoal(gb.id), 'gb');
    if (tasks.last === 'rev') corner('rev', siteFor.rev);
    else go(edgeGoal(park.id), 'last');
    if (fail) return null;
    let t = 0;
    let len = 0;
    let rep = 0;
    const dr = {};
    for (const st of steps) {
      const e = M.edges[st.out];
      const L = e.len;
      const dt = L / ((Math.min(e.limit, 110) / 3.6) * (e.limit > 50 ? 0.9 : 0.72));
      len += L + (st.ab ? 1800 : 0);
      t += dt + (st.ab ? 62 : 5);
      if (dr[st.out] && e.kind !== 'land' && !st.ab) rep += dt + 5;
      dr[st.out] = 1;
    }
    return { steps, tags, t, len, rep, score: t + rep * 4, side: cur.i === 0 ? 1 : -1 };
  };
  const masks = Array.from({ length: 1 << must.length }, (_, m) => m);
  const orders = [];
  for (const m of masks) {
    const A = must.filter((q, k) => (m >> k) & 1);
    const C = must.filter((q, k) => !((m >> k) & 1));
    const r = build(A, C);
    if (r) orders.push({ r, A, C });
  }
  if (!orders.length) return false;
  orders.sort((a, b) => a.r.score - b.r.score);
  const good = orders.filter((o) => o.r.score <= orders[0].r.score * 1.12);
  const chosen = good[Math.floor(R() * good.length)];
  let best = chosen.r;
  let bA = chosen.A;
  let bC = chosen.C;
  for (const it of opt) {
    if (best.t > 11.5 * 60) break;
    const f = R() < 0.5;
    const r = build(f ? bA.concat([it]) : bA, f ? bC : bC.concat([it]));
    if (r && r.t < 13 * 60 && r.rep <= best.rep + 20) {
      best = r;
      if (f) bA = bA.concat([it]);
      else bC = bC.concat([it]);
    }
  }
  if (tasks.last === 'park') park.bay.side = best.side;
  M.role.sites = [siteFor.turn, siteFor.rev].filter(Boolean);
  M.route = best.steps;
  M.info.route = {
    min: +(best.t / 60).toFixed(1),
    km: +(best.len / 1000).toFixed(1),
    tags: best.tags.concat(
      ['lights', 'roundabout', 'rail', 'landstrasse', 'autobahn'].filter(
        (t) =>
          (autobahn || (t !== 'rail' && t !== 'landstrasse' && t !== 'autobahn')) &&
          (t !== 'lights' || M.nodeList.some((n) => n.type === 'light')) &&
          (t !== 'roundabout' || M.nodeList.some((n) => n.type === 'roundabout')),
      ),
      tasks.mid.filter((t) => t === 'gb' || siteFor[t]),
      [tasks.last],
    ),
  };
  return true;
}

const wrap = (v, c) => ((v % c) + c) % c;
export const groupOf = (n, edgeId) => {
  const g = n.groups.findIndex((ids) => ids.includes(edgeId));
  return g < 0 ? 1 : g;
};
const firstHalf = (n, edgeId) => n.groups[0].includes(edgeId) !== !!n.sigSwap;
const lampAt = (k, green, cycle) => (k >= cycle - 1 ? 'ry' : k < green ? 'g' : k < green + 3 ? 'y' : 'r');
function pairState(n, edgeId, t) {
  const c = n.sigCycle || ownCycle(n);
  const x = (c - ownCycle(n)) / 2;
  const extra = groupOf(n, edgeId) - 2;
  const g0 = firstHalf(n, edgeId);
  const inner = edgeId === n.pairIn;
  const opens = n.groups.slice(2).some((ids) => ids.length) ? c - 5 : SIG.pair - 5 + 2 * x;
  const usual = g0 ? (inner ? [opens, 21 + x] : [0, 16 + x]) : inner ? [21 + x, 45 + 2 * x] : [26 + x, 40 + 2 * x];
  const third = SIG.pair - 3 + 2 * x + SIG.extra * extra;
  const [a, y] = extra < 0 ? usual : [third, third + 11];
  return lampAt(wrap(t + (n.sigOff || 0) - a, c), wrap(y - a, c), c);
}
function extraState(n, edgeId, t) {
  const c = n.sigCycle || ownCycle(n);
  const starts = c - SIG.extra * (n.groups.length - groupOf(n, edgeId)) + (hasArrowTime(n) ? 1 : 0);
  return lampAt(wrap(t + (n.sigOff || 0) - starts, c), SIG.extra - 5, c);
}

export const leftArrow = (n, edgeId) =>
  !!((n.armOf[edgeId] && n.armOf[edgeId].appr) || (MAP.info.city && n.leftIn && n.leftIn.includes(edgeId)));

export const leftish = (c) => !!c && (c.turn === 'left' || c.far === 'left');

export function sigState(n, edgeId, t, turn) {
  if (n.paired) return pairState(n, edgeId, t);
  if (groupOf(n, edgeId) > 1) return extraState(n, edgeId, t);
  if (hasArrowTime(n)) {
    const cycle = n.sigCycle || ownCycle(n);
    const x = (cycle - ownCycle(n)) / 2;
    const tt = wrap(t + (n.sigOff || 0), cycle);
    const ph = (a, g, y) => (tt >= a - 1 && tt < a ? 'ry' : tt >= a && tt < g ? 'g' : tt >= g && tt < y ? 'y' : 'r');
    if (!n.groups[0].includes(edgeId)) {
      if (turn === 'right' && n.rarr && n.rarr.includes(edgeId)) {
        const b = ph(21 + x, 28 + x, 31 + x);
        if (b !== 'r') return b;
      }
      return ph(33 + x, 44 + 2 * x, 47 + 2 * x);
    }
    return turn === 'left' && leftArrow(n, edgeId) ? ph(21 + x, 28 + x, 31 + x) : ph(1, 16 + x, 19 + x);
  }
  const cycle = n.sigCycle || ownCycle(n);
  const x = (cycle - ownCycle(n)) / 2;
  const tt = wrap(t + (n.sigOff || 0), cycle);
  if (firstHalf(n, edgeId)) return tt < 18 + x ? 'g' : tt < 21 + x ? 'y' : tt < cycle - 1 ? 'r' : 'ry';
  return tt < 21.5 + x ? 'r' : tt < 22.5 + x ? 'ry' : tt < 35.5 + 2 * x ? 'g' : tt < 38.5 + 2 * x ? 'y' : 'r';
}

export function fastMerge(n, e) {
  if (e.kind !== 'ramp') return false;
  return n.prio.some((id) => {
    const a = MAP.edges[id];
    return !!a && (a.kind === 'motorway' || (a.kind !== 'ramp' && a.limit >= 100));
  });
}
const oncoming = (a, b) => dot(a.ai.d, b.ai.d) < -0.7;
const isRightOf = (b, a) => cross(b.ai.d, a.ai.d) > 0.5;
const isStraightAheadOf = (b, a) =>
  a.node.arms.every((arm) => arm === a.ai || dot(arm.d, a.ai.d) >= dot(b.ai.d, a.ai.d));
const turnsBefore = (a, b) => a.turn === 'left' && b.turn !== 'left' && oncoming(a, b);
const leftWaits = (a, b) => turnsBefore(a, b) && !(isRightOf(a, b) && (a.out === b.in || !isStraightAheadOf(a, b)));
export function yieldsTo(a, b) {
  const n = a.node;
  if (a.in === b.in) return (!!b.bike && !a.bike && a.turn === 'right') || (!!a.far && !b.far && a.out === b.out);
  if (!n.cr[a.id + '|' + b.id]) return false;
  if (n.type === 'roundabout' || n.type === 'pass') return false;
  if (n.type === 'light') {
    const g = groupOf(n, a.in.id);
    if (g !== groupOf(n, b.in.id)) return false;
    const ownArrow = a.turn !== 'left' || (leftArrow(n, a.in.id) && b.sigTurn !== 'left');
    if (n.arrows && !n.paired && !g && ownArrow) return false;
    return turnsBefore(a, b) || (isRightOf(b, a) && !oncoming(a, b));
  }
  if (n.type === 'prio') {
    const pa = n.prio.includes(a.in.id);
    const pb = n.prio.includes(b.in.id);
    if (pb && !pa) return true;
    if (pa && !pb) return false;
    if (pa) return a.pturn === 'left' && b.pturn !== 'left';
  }
  return leftWaits(a, b) || (isRightOf(b, a) && !leftWaits(b, a));
}

const LOCATE = { reach: 60, pad: 1, against: 8, beyond: 3, stay: 4, end: 0.01, near: [], seen: new Set() };
const nextTo = (e, hint) => !!hint && (e.na === hint.na || e.na === hint.nb || e.nb === hint.na || e.nb === hint.nb);
function placeCost(e, pr, heading, hint) {
  if (heading == null) return pr.dist - e.hw;
  if (pr.s <= LOCATE.end || pr.s >= e.len - LOCATE.end) return pr.dist + LOCATE.beyond;
  const base = pr.dist - e.hw - (e === hint ? LOCATE.stay : 0);
  if (!e.oneway) return base;
  const q = e.poly.at(pr.s);
  return base + (Math.cos(heading) * q.dx + Math.sin(heading) * q.dz < 0 ? LOCATE.against : 0);
}
function nearEdges(G, x, z, hint, level, heading) {
  const b = hint && hint.bb;
  if (!b || MAP.edges[hint.id] !== hint || x < b[0] || x > b[1] || z < b[2] || z > b[3]) return null;
  const pr = hint.poly.project(x, z);
  const cost = placeCost(hint, pr, heading, hint) + G.hwMax + LOCATE.pad + LOCATE.stay;
  const r = MAP.info.city ? Math.max(cost, pr.dist + LOCATE.pad) : cost;
  if (!(r <= LOCATE.reach)) return null;
  const seen = LOCATE.seen;
  seen.clear();
  for (const i of gridNear(G.segs, x, z, r, LOCATE.near)) seen.add(G.segs.items[i].e);
  return seen;
}
export function locate(x, z, level = 0, hint = null, heading = null) {
  let best = null;
  let cost = Infinity;
  const G = mapGrids(MAP);
  const near = nearEdges(G, x, z, hint, level, heading);
  for (const i of gridAt(G.boxes, x, z)) {
    const e = G.boxes.items[i];
    if (near && !near.has(e)) continue;
    const b = e.bb;
    if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) continue;
    const pr = e.poly.project(x, z);
    if (e !== hint && levelAt(e, pr.s) !== level && !nextTo(e, hint)) continue;
    const c = placeCost(e, pr, heading, hint);
    if (!best || c < cost) {
      best = { e, s: pr.s, d: pr.d, dist: pr.dist };
      cost = c;
    }
  }
  return best;
}

export function againstOneWay(x, z, level, heading) {
  let against = null;
  const { boxes } = mapGrids(MAP);
  for (const i of gridAt(boxes, x, z)) {
    const e = boxes.items[i];
    const pr = e.poly.project(x, z);
    if (pr.dist > e.hw || pr.s <= LOCATE.end || pr.s >= e.len - LOCATE.end || levelAt(e, pr.s) !== level) continue;
    const q = e.poly.at(pr.s);
    if (!e.oneway || Math.cos(heading) * q.dx + Math.sin(heading) * q.dz > -0.3) return null;
    against = e;
  }
  return against;
}

export function kerbFree(e, s, sd, m) {
  m = m == null ? 2 : m;
  if (e.median && e.median.sd === sd) return false;
  const b = e.bay;
  if (b && sd === b.side && s > b.s0 - m && s < b.s1 + m) return false;
  if (e.bus && sd === e.bus.side && Math.abs(s - e.bus.s) < 18 + m) return false;
  if (e.zebra != null && Math.abs(s - e.zebra) < 4 + m) return false;
  return true;
}

const condHolds = (cond, env) =>
  !!env &&
  ((cond.when === 'wet' && !!env.wet) ||
    (cond.when === 'night' && env.time === 'nacht') ||
    (cond.when === 'day' && (env.time === 'tag' || (cond.late && env.time === 'abend'))));
export function limitNow(e, env) {
  return e.cond && condHolds(e.cond, env) ? Math.min(e.limit, e.cond.v) : e.limit;
}

export function guessConn(n, e, ind) {
  const list = n.connMap[e.id];
  if (!list || !list.length) return null;
  const want = ind < 0 ? 'left' : ind > 0 ? 'right' : 'straight';
  return list.find((c) => c.turn === want) || list.find((c) => c.turn === 'straight') || list[0];
}
