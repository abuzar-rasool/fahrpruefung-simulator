import { MAP } from '../core/map.js';
import { levelAt } from '../core/levels.js';
import { onCarriageway } from '../core/pavement.js';
import { RNG, rand } from '../core/util.js';
import { TR, laneOf, mkPed, mkVeh, placeOnLane, setPose } from './traffic.js';

const laneFree = (e, idx, s, gap) =>
  !TR.veh.some((w) => w.e === e && w.idx === idx && !w.conn && Math.abs(w.s - s) < gap);

const cross = (a, b) => a.d.x * b.d.z - a.d.z * b.d.x;
const dot = (a, b) => a.d.x * b.d.x + a.d.z * b.d.z;
export const fromRight = (arm, o) => cross(o, arm) > 0.5;
export const fromLeft = (arm, o) => cross(o, arm) < -0.5;
export const opposite = (arm, o) => dot(o, arm) < -0.7;
export const otherArms = (n, arm) => n.arms.filter((o) => o !== arm && o.canIn && !o.e.noAI && o.e.kind !== 'ramp');
export const connFrom = (n, o, turn) =>
  (n.connMap[o.e.id] || []).find((c) => !c.bike && !c.closed && c.turn === turn) || null;

const goes = (n, o, ...turns) => turns.some((t) => !!connFrom(n, o, t));

function arrive(n, o, c, eta, type = 'car', behind = null) {
  if (!c) return null;
  const bike = type === 'bike';
  const ln = o.e.lane[o.inIdx];
  const t = Math.max(0.5, eta);
  const speed = Math.max(bike ? 3 : 3.6, Math.min(bike ? rand(4.6, 5.4) : rand(6.5, 8), (ln.len - 8) / t));
  let s = ln.len - t * speed - 2;
  if (behind && behind.e === o.e && behind.idx === o.inIdx) s = Math.min(s, behind.s - 12);
  if (s < 4 || !laneFree(o.e, o.inIdx, s, 12)) return null;
  const v = mkVeh(type);
  v.aggr = false;
  if (bike) Object.assign(v, { carLane: true, vb: speed, lo: -0.55 });
  placeOnLane(v, o.e, o.inIdx, s);
  v.next = c;
  v.poly = (c.appr || c.lead) && !bike ? c.appr || c.lead : laneOf(v, o.e, o.inIdx);
  setPose(v);
  v.v = speed;
  v.situation = true;
  TR.veh.push(v);
  return v;
}

const KERB = { back: 0.9, path: 1.6 };
const crossingAt = (c) => (c.ao.end === 0 ? c.out.trimA + 4 : c.out.len - c.out.trimB - 4);
function pavementOnBothSides(c) {
  const e = c.out;
  const s = crossingAt(c);
  const q = e.poly.at(s);
  return [1, -1].every((side) => {
    const x = q.x - q.dz * side * (e.hw + KERB.back);
    const z = q.z + q.dx * side * (e.hw + KERB.back);
    if (onCarriageway(MAP, x, z, e, levelAt(e, s))) return false;
    return !c.node.conns.some((o) => !o.bike && o.poly.project(x, z).dist < KERB.path);
  });
}

export function crossingPeds(c, eta, count = 2) {
  const e = c.out;
  if (!e.sw) return [];
  const s = crossingAt(c);
  const q = e.poly.at(s);
  const out = [];
  for (let k = 0; k < count; k++) {
    const side = k % 2 ? -1 : 1;
    const rx = -q.dz * side;
    const rz = q.dx * side;
    const back = e.hw + 1.2 + k * 0.9;
    const p = mkPed(q.x + rx * back, q.z + rz * back);
    Object.assign(p, {
      turnCross: true,
      e,
      cs: s,
      cx: q.x,
      cz: q.z,
      dirX: -rx,
      dirZ: -rz,
      h: Math.atan2(-rz, -rx),
      state: 'walk',
      delay: Math.max(0, eta - 4.5) + k * 0.8,
    });
    TR.peds.push(p);
    out.push(p);
  }
  return out;
}

const LINE_ROOM = 22;
const carsAtLine = (e, idx) =>
  !!e.lane[idx] && TR.veh.some((w) => w.e === e && w.idx === idx && !w.conn && e.lane[idx].len - w.s < LINE_ROOM);

export const SITUATIONS = [
  {
    id: 'rvlBoth',
    fits: (n, arm) =>
      n.type === 'rvl' &&
      otherArms(n, arm).some((o) => fromRight(arm, o) && goes(n, o, 'straight', 'right')) &&
      otherArms(n, arm).some((o) => fromLeft(arm, o) && goes(n, o, 'straight', 'left')),
    stage(n, arm, c, eta) {
      const R = otherArms(n, arm).find((o) => fromRight(arm, o) && goes(n, o, 'straight', 'right'));
      const L = otherArms(n, arm).find((o) => fromLeft(arm, o) && goes(n, o, 'straight', 'left'));
      return [
        arrive(n, R, connFrom(n, R, 'straight') || connFrom(n, R, 'right'), eta - 0.6),
        arrive(n, L, connFrom(n, L, 'straight') || connFrom(n, L, 'left'), eta + 0.4),
      ];
    },
    de: 'Rechts vor links: Das Auto von rechts fährt zuerst. Das Auto von links muss Ihnen Vorfahrt gewähren – Sie fahren vor ihm.',
    en: 'Right before left: the car from the right goes first. The car from the left must give way to you, so you go before it.',
  },
  {
    id: 'rvlLeftOncoming',
    fits: (n, arm, c) =>
      n.type === 'rvl' &&
      c.turn === 'left' &&
      otherArms(n, arm).some((o) => fromRight(arm, o) && goes(n, o, 'straight', 'left')) &&
      otherArms(n, arm).some((o) => opposite(arm, o) && goes(n, o, 'straight')),
    stage(n, arm, c, eta) {
      const R = otherArms(n, arm).find((o) => fromRight(arm, o) && goes(n, o, 'straight', 'left'));
      const O = otherArms(n, arm).find((o) => opposite(arm, o) && goes(n, o, 'straight'));
      return [
        arrive(n, R, connFrom(n, R, 'straight') || connFrom(n, R, 'left'), eta - 0.4),
        arrive(n, O, connFrom(n, O, 'straight'), eta + 0.3),
      ];
    },
    de: 'Erst das Auto von rechts (rechts vor links), dann der Gegenverkehr: Wer links abbiegt, lässt entgegenkommende Fahrzeuge vorbei.',
    en: 'First the car from the right (right before left), then the oncoming car: when you turn left, oncoming traffic goes first.',
  },
  {
    id: 'leftOncomingBike',
    fits: (n, arm, c) =>
      c.turn === 'left' &&
      ((n.type === 'prio' && n.prio.includes(arm.e.id)) || (n.type === 'light' && !n.arrows)) &&
      otherArms(n, arm).some((o) => opposite(arm, o) && connFrom(n, o, 'straight')),
    stage(n, arm, c, eta) {
      const O = otherArms(n, arm).find((o) => opposite(arm, o));
      const go = connFrom(n, O, 'straight');
      const car = arrive(n, O, go, eta + 0.4);
      return [car, arrive(n, O, go, eta + 2.6, 'bike', car)];
    },
    de: 'Linksabbiegen: Der Gegenverkehr hat Vorrang – auch der Radfahrer hinter dem Auto. Warten Sie, bis beide vorbei sind.',
    en: 'Turning left: oncoming traffic goes first, including the cyclist behind the car. Wait until both have passed.',
  },
  {
    id: 'sideRoadBothWays',
    fits: (n, arm) =>
      n.type === 'prio' &&
      !n.prio.includes(arm.e.id) &&
      !n.stop.includes(arm.e.id) &&
      n.prio.length === 2 &&
      otherArms(n, arm).filter((o) => n.prio.includes(o.e.id)).length === 2,
    stage(n, arm, c, eta) {
      const main = otherArms(n, arm).filter((o) => n.prio.includes(o.e.id));
      const L = main.find((o) => fromLeft(arm, o)) || main[0];
      const R = main.find((o) => o !== L);
      const straight = (o) =>
        (n.connMap[o.e.id] || []).find((x) => !x.bike && !x.closed && x.out.id === (o === L ? R : L).e.id) || null;
      const right = arrive(n, R, straight(R), eta + 1.6);
      return [arrive(n, L, straight(L), eta + 0.2), right, arrive(n, R, straight(R), eta + 4.0, 'bike', right)];
    },
    de: 'Sie kommen aus der Nebenstraße: Alle auf der Vorfahrtstraße haben Vorfahrt – von links und von rechts, auch der Radfahrer.',
    en: 'You come from the side road: everyone on the priority road goes first, from the left and from the right, the cyclist too.',
  },
  {
    id: 'turnPeds',
    fits: (n, arm, c) =>
      n.type !== 'roundabout' && c.turn !== 'straight' && !!c.out.sw && c.out.zebra == null && pavementOnBothSides(c),
    stage: (n, arm, c, eta) => (carsAtLine(c.out, 1 - c.outIdx) ? [] : crossingPeds(c, eta, 2)),
    de: 'Beim Abbiegen haben Fußgänger, die die Straße überqueren, in die Sie einbiegen, Vorrang (§ 9 Abs. 3 StVO). Warten Sie, bis sie drüben sind.',
    en: 'When you turn, pedestrians crossing the street you turn into have priority (§ 9 (3) StVO). Wait until they are across.',
  },
];

const CHANCE = { exam: 0.4, train: 0.55, free: 0.25 };
const MAX = { exam: 4, train: 99, free: 99 };

export function maybeStage(book, mode, n, arm, c, eta) {
  if (!c || !arm || n.type === 'pass' || n.type === 'portal' || book.count >= (MAX[mode] || 4)) return null;
  const wish = book.wish?.node === n.id ? book.wish.ids : null;
  const gap = mode === 'exam' ? 25 : 35;
  if (!wish && book.lastT != null && book.t - book.lastT < gap) return null;
  const fit = SITUATIONS.filter((s) => (!wish || wish.includes(s.id)) && s.fits(n, arm, c));
  if (!fit.length || (!wish && RNG() >= (CHANCE[mode] || 0.4))) return null;
  const sit = fit[Math.floor(RNG() * fit.length)];
  const actors = sit.stage(n, arm, c, eta).filter(Boolean);
  if (!actors.length) return null;
  book.count++;
  book.lastT = book.t;
  return { id: sit.id, de: sit.de, en: sit.en, node: n, actors };
}
