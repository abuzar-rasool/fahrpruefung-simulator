// Right-of-way situations: several road users reach a junction at the same moment as the player, so the learner has
// to work out the order, as in the real test. Each situation names the junction it fits, places the cars, cyclists
// and pedestrians with the right timing, and gives the explanation the examiner offers in practice drives.
//
// Timing: everyone is placed so that they reach the junction about when the player does. `eta` is the player's
// estimated time to the junction (s); an actor with offset +1 arrives one second after the player would.
import { RNG, rand } from '../core/util.js';
import { TR, laneOf, mkPed, mkVeh, placeOnLane, setPose } from './traffic.js';

// No vehicle of any kind (car or cyclist) within `gap` m of lane position s
const laneFree = (e, idx, s, gap) => !TR.veh.some((w) => w.e === e && w.idx === idx && !w.conn && Math.abs(w.s - s) < gap);

// Where another arm of the junction is, seen from the player's arm (arm.d points from the node to where the player comes from)
const cross = (a, b) => a.d.x * b.d.z - a.d.z * b.d.x, dot = (a, b) => a.d.x * b.d.x + a.d.z * b.d.z;
const fromRight = (arm, o) => cross(o, arm) > 0.5, fromLeft = (arm, o) => cross(o, arm) < -0.5, opposite = (arm, o) => dot(o, arm) < -0.7;
const otherArms = (n, arm) => n.arms.filter((o) => o !== arm && o.canIn && !o.e.noAI && o.e.kind !== 'ramp');
const connFrom = (n, o, turn) => (n.connMap[o.e.id] || []).find((c) => !c.bike && c.turn === turn) || null;

// A car (or a cyclist on the carriageway) on arm o's lane, placed to reach the junction at `eta` s, then taking path c.
// behind: a vehicle already placed on the same lane; the new one starts at least 12 m behind it (never ahead of it,
// where a faster car would catch up and the two would block each other).
export function arrive(n, o, c, eta, type = 'car', behind = null) {
  if (!c) return null;
  const bike = type === 'bike', ln = o.e.lane[o.inIdx], t = Math.max(0.5, eta);
  // a short street: start slower rather than too late (down to about 13 km/h for a car, 11 for a cyclist)
  const speed = Math.max(bike ? 3 : 3.6, Math.min(bike ? rand(4.6, 5.4) : rand(6.5, 8), (ln.len - 8) / t));
  let s = ln.len - t * speed - 2;
  if (behind && behind.e === o.e && behind.idx === o.inIdx) s = Math.min(s, behind.s - 12);
  if (s < 4 || !laneFree(o.e, o.inIdx, s, 12)) return null;
  const v = mkVeh(type); v.aggr = false;
  if (bike) Object.assign(v, { carLane: true, vb: speed, lo: -0.55 });
  placeOnLane(v, o.e, o.inIdx, s);
  v.next = c; v.poly = c.appr && !bike ? c.appr : laneOf(v, o.e, o.inIdx); setPose(v);
  v.v = speed; v.situation = true; TR.veh.push(v); return v;
}

// Pedestrians crossing the street the player turns into, a few metres from the junction (they have priority, § 9 (3)
// StVO). They reach the kerb about 3.5 s before the player is expected, so a driver who looks can stop for them.
export function crossingPeds(c, eta, count = 2) {
  const e = c.out; if (!e.sw) return [];
  const s = c.ao.end === 0 ? e.trimA + 4 : e.len - e.trimB - 4, q = e.poly.at(s), out = [];
  for (let k = 0; k < count; k++) {
    const side = k % 2 ? -1 : 1, rx = -q.dz * side, rz = q.dx * side, back = e.hw + 1.2 + k * 0.9;
    const p = mkPed(q.x + rx * back, q.z + rz * back);
    Object.assign(p, { turnCross: true, e, cs: s, cx: q.x, cz: q.z, dirX: -rx, dirZ: -rz, h: Math.atan2(-rz, -rx), state: 'walk', delay: Math.max(0, eta - 4.5) + k * 0.8 });
    TR.peds.push(p); out.push(p);
  }
  return out;
}

// The catalogue. fits(n, arm, c): may this situation happen when the player enters node n from arm along path c?
// stage(n, arm, c, eta): place the road users, return them (empty: not possible here).
export const SITUATIONS = [
  {
    id: 'rvlBoth',
    fits: (n, arm) => n.type === 'rvl' && otherArms(n, arm).some((o) => fromRight(arm, o)) && otherArms(n, arm).some((o) => fromLeft(arm, o)),
    stage(n, arm, c, eta) {
      const R = otherArms(n, arm).find((o) => fromRight(arm, o)), L = otherArms(n, arm).find((o) => fromLeft(arm, o));
      return [arrive(n, R, connFrom(n, R, 'straight') || connFrom(n, R, 'right'), eta - 0.6), arrive(n, L, connFrom(n, L, 'straight') || connFrom(n, L, 'left'), eta + 0.4)];
    },
    de: 'Rechts vor links: Das Auto von rechts fährt zuerst. Das Auto von links muss Ihnen Vorfahrt gewähren – Sie fahren vor ihm.',
    en: 'Right before left: the car from the right goes first. The car from the left must give way to you, so you go before it.',
  },
  {
    id: 'rvlLeftOncoming',
    fits: (n, arm, c) => n.type === 'rvl' && c.turn === 'left' && otherArms(n, arm).some((o) => fromRight(arm, o)) && otherArms(n, arm).some((o) => opposite(arm, o)),
    stage(n, arm, c, eta) {
      const R = otherArms(n, arm).find((o) => fromRight(arm, o)), O = otherArms(n, arm).find((o) => opposite(arm, o));
      return [arrive(n, R, connFrom(n, R, 'straight') || connFrom(n, R, 'left'), eta - 0.4), arrive(n, O, connFrom(n, O, 'straight'), eta + 0.3)];
    },
    de: 'Erst das Auto von rechts (rechts vor links), dann der Gegenverkehr: Wer links abbiegt, lässt entgegenkommende Fahrzeuge vorbei.',
    en: 'First the car from the right (right before left), then the oncoming car: when you turn left, oncoming traffic goes first.',
  },
  {
    id: 'leftOncomingBike',
    fits: (n, arm, c) => c.turn === 'left' && ((n.type === 'prio' && n.prio.includes(arm.e.id)) || (n.type === 'light' && !n.arrows)) && otherArms(n, arm).some((o) => opposite(arm, o) && connFrom(n, o, 'straight')),
    stage(n, arm, c, eta) {
      const O = otherArms(n, arm).find((o) => opposite(arm, o)), go = connFrom(n, O, 'straight'), car = arrive(n, O, go, eta + 0.4);
      return [car, arrive(n, O, go, eta + 2.6, 'bike', car)];
    },
    de: 'Linksabbiegen: Der Gegenverkehr hat Vorrang – auch der Radfahrer hinter dem Auto. Warten Sie, bis beide vorbei sind.',
    en: 'Turning left: oncoming traffic goes first, including the cyclist behind the car. Wait until both have passed.',
  },
  {
    id: 'sideRoadBothWays',
    fits: (n, arm) => n.type === 'prio' && !n.prio.includes(arm.e.id) && !n.stop.includes(arm.e.id) && n.prio.length === 2 && otherArms(n, arm).filter((o) => n.prio.includes(o.e.id)).length === 2,
    stage(n, arm, c, eta) {
      const main = otherArms(n, arm).filter((o) => n.prio.includes(o.e.id)), L = main.find((o) => fromLeft(arm, o)) || main[0], R = main.find((o) => o !== L);
      const straight = (o) => (n.connMap[o.e.id] || []).find((x) => !x.bike && x.out.id === (o === L ? R : L).e.id) || null;
      const right = arrive(n, R, straight(R), eta + 1.6);
      return [arrive(n, L, straight(L), eta + 0.2), right, arrive(n, R, straight(R), eta + 4.0, 'bike', right)];
    },
    de: 'Sie kommen aus der Nebenstraße: Alle auf der Vorfahrtstraße haben Vorfahrt – von links und von rechts, auch der Radfahrer.',
    en: 'You come from the side road: everyone on the priority road goes first, from the left and from the right, the cyclist too.',
  },
  {
    id: 'turnPeds',
    fits: (n, arm, c) => n.type !== 'roundabout' && c.turn !== 'straight' && !!c.out.sw && c.out.zebra == null,
    stage: (n, arm, c, eta) => crossingPeds(c, eta, 2),
    de: 'Beim Abbiegen haben Fußgänger, die die Straße überqueren, in die Sie einbiegen, Vorrang (§ 9 Abs. 3 StVO). Warten Sie, bis sie drüben sind.',
    en: 'When you turn, pedestrians crossing the street you turn into have priority (§ 9 (3) StVO). Wait until they are across.',
  },
];

// How often: in the exam a few junctions per route, in practice drives most junctions that fit
const CHANCE = { exam: 0.4, train: 0.7, free: 0.35 }, MAX = { exam: 4, train: 99, free: 99 };

// Called when the player is 34-48 m from junction n on path c (examiner scenarioEvents). Returns the staged
// situation { id, de, en, node, actors } or null. `mode` is 'exam' | 'train' | 'free'; state is kept in `book`.
export function maybeStage(book, mode, n, arm, c, eta) {
  if (!c || !arm || n.type === 'pass' || n.type === 'portal' || book.count >= (MAX[mode] || 4)) return null;
  if (book.lastT != null && book.t - book.lastT < 25) return null;
  const fit = SITUATIONS.filter((s) => s.fits(n, arm, c));
  if (!fit.length || RNG() >= (CHANCE[mode] || 0.4)) return null;
  const sit = fit[Math.floor(RNG() * fit.length)], actors = sit.stage(n, arm, c, eta).filter(Boolean);
  if (!actors.length) return null;
  book.count++; book.lastT = book.t;
  return { id: sit.id, de: sit.de, en: sit.en, node: n, actors };
}
