import { BEND, secondsOver } from '../core/bends.js';
import { counterLane, counterWays } from '../core/counter-lane.js';
import { MAP, limitNow, metresTogether, sigState, yieldsTo } from '../core/map.js';
import { levelAt } from '../core/levels.js';
import { onCarriageway } from '../core/pavement.js';
import { preferred } from '../core/shared-lanes.js';
import { SIM } from '../core/state.js';
import { addAll, clamp, ms } from '../core/util.js';
import { RIDER, TR, leadsOn, meetsInMouth, mkPed, sharesRoad, turnsAcross } from './traffic.js';

const cross = (a, b) => a.d.x * b.d.z - a.d.z * b.d.x;
const dot = (a, b) => a.d.x * b.d.x + a.d.z * b.d.z;
export const fromRight = (arm, o) => cross(o, arm) > 0.5;
export const fromLeft = (arm, o) => cross(o, arm) < -0.5;
export const opposite = (arm, o) => dot(o, arm) < -0.7;
export const otherArms = (n, arm) => n.arms.filter((o) => o !== arm && o.canIn && !o.e.noAI && o.e.kind !== 'ramp');
const cyclistsOnly = (n, arm) => n.arms.filter((o) => o !== arm && !o.canIn && counterWays(o.e).length);
const drivesOn = ({ out, outIdx }) => !out.pairLink && leadsOn(out, outIdx) && !sharesRoad(out, outIdx);
export function connFrom(n, o, turn) {
  const all = o.canIn ? n.connMap[o.e.id] || [] : counterWays(o.e);
  const ways = all.filter((c) => !c.bike && !c.closed && c.turn === turn);
  return preferred(ways, drivesOn)[0] || null;
}

const START = { car: [30, 140], bike: [30, 110], ahead: [30, 200], against: [55, 160], step: 5, apart: 12 };
export const BIKE = { pace: 5, slow: 3.2, fast: 6.4, near: 30, back: 62 };
export const CAR = { pace: 9.5, share: 0.85, slow: 3, near: 45, back: 95 };
export const SLOWEST = 0.65;
const BESIDE = 1.7;
function sideBySide(a, b) {
  const known = (a.sideBySide ??= new Map());
  if (!known.has(b)) known.set(b, metresTogether(a.poly, b.poly, BESIDE));
  return known.get(b);
}
export const range = (a, b) =>
  turnsAcross(a, b) || turnsAcross(b, a) ? sideBySide(a, b) : a.node.cr[a.id + '|' + b.id];
export const freePace = (e) => ms(limitNow(e, SIM.env)) * CAR.share;
export const carPace = (e, line = e.poly, from = 0, cross = BEND.car) =>
  (line.len - from) / secondsOver(line, freePace(e), cross, from);
export function usualPace(type, way, toLine) {
  if (type === 'bike') return BIKE.pace;
  let pace = Infinity;
  let left = toLine;
  for (let k = way.length - 1; k >= 0 && (left > 0 || pace === Infinity); k--) {
    const { in: e, inIdx } = way[k];
    const lane = e.lane[inIdx];
    pace = Math.min(pace, carPace(e, lane, clamp(lane.len - left, 0, lane.len - 1)));
    left -= lane.len + (way[k - 1]?.poly.len ?? 0);
  }
  return pace;
}

export const givesWay = ({ node: n, in: e, turn }) =>
  n.type !== 'pass' && (n.type !== 'prio' || turn === 'left' || !n.prio.includes(e.id));

const laneFor = (e, idx, cycle) => (cycle ? e.blane : e.lane)[idx] || counterLane(e);
const waysAt = (n, e, idx) => (e.lane[idx] ? n.conns : cyclistsOnly(n, null).flatMap((o) => counterWays(o.e)));

export function upstream(e, idx, metres, { len = laneFor(e, idx).len, cycle = false } = {}) {
  const chain = [];
  while (len < metres) {
    const start = idx === 0 ? e.na : e.nb;
    if (start.type !== 'pass') break;
    const ways = waysAt(start, e, idx);
    const c = ways.find((q) => !!q.bike === cycle && !q.closed && q.out === e && q.outIdx === idx && !q.in.noAI);
    if (!c) break;
    chain.unshift(c);
    e = c.in;
    idx = c.inIdx;
    len += c.poly.len + laneFor(e, idx, cycle).len;
  }
  return { e, idx, chain, len };
}

export const LANE_START = 3;
export function startPlace(type, arm, conn, back) {
  const cycle = type === 'bike' && !!conn.bike && !!arm.e.blane;
  const last = (!cycle && (conn.appr || conn.lead)) || laneFor(arm.e, conn.inIdx, cycle);
  const place = (from) => ({ ...from, lane: from.chain.length ? laneFor(from.e, from.idx, cycle) : last });
  let from = place(upstream(arm.e, conn.inIdx, back, { len: last.len, cycle }));
  const [c, ...chain] = from.chain;
  const beyond = from.len - back - from.lane.len;
  if (c && beyond > c.poly.len / 2)
    from = place({ e: c.out, idx: c.outIdx, chain, len: from.len - from.lane.len - c.poly.len });
  const s = clamp(from.len - back, LANE_START, from.lane.len - LANE_START);
  return { ...from, s, back: from.len - s };
}

const WAIT = { back: 1.2, apart: 0.9, path: 1.6 };
const CROSSED = 15;
const crossingAt = (c) => (c.ao.end === 0 ? c.out.trimA + 4 : c.out.len - c.out.trimB - 4);

function waitingPeople(c, count) {
  const e = c.out;
  const cs = crossingAt(c);
  const { x: cx, z: cz, dx, dz } = e.poly.at(cs);
  return Array.from({ length: count }, (_, k) => {
    const side = k % 2 ? -1 : 1;
    const back = e.hw + WAIT.back + k * WAIT.apart;
    const [dirX, dirZ] = [dz * side, -dx * side];
    return { x: cx - dirX * back, z: cz - dirZ * back, e, cs, cx, cz, dirX, dirZ };
  });
}

const ACROSS = { pace: 1.35, kerbs: 1, start: 1.8, turn: 2.5 };
const SIGNAL = { step: 0.5, watch: 240 };
const greens = new WeakMap();
function greenSeconds(c) {
  if (greens.has(c)) return greens.get(c);
  let [longest, green] = [0, -Infinity];
  for (let t = 0; t < SIGNAL.watch; t += SIGNAL.step) {
    green = sigState(c.node, c.in.id, t, c.sigTurn || c.turn) === 'g' ? green + SIGNAL.step : 0;
    longest = Math.max(longest, green);
  }
  greens.set(c, longest);
  return longest;
}
const timeToTurnAfterThem = (c) =>
  c.node.type !== 'light' ||
  greenSeconds(c) >= ACROSS.start + (2 * c.out.hw + ACROSS.kerbs) / ACROSS.pace + ACROSS.turn;

const offTheRoad =
  (c) =>
  ({ x, z, e, cs }) =>
    !onCarriageway(MAP, x, z, e, levelAt(e, cs)) &&
    !c.node.conns.some((o) => !o.bike && o.poly.project(x, z).dist < WAIT.path);

export function crossingPeds(c, eta, count = 2) {
  if (!c.out.sw) return [];
  const people = waitingPeople(c, count).map(({ x, z, ...way }, k) =>
    Object.assign(mkPed(x, z), way, {
      turnCross: true,
      h: Math.atan2(way.dirZ, way.dirX),
      delay: Math.max(0, eta - 4.5) + k * 0.8,
    }),
  );
  addAll(TR.peds, people);
  return people;
}

const ROOM = 30;
const roomOn = (o) => !sharesRoad(o.e, o.inIdx) && upstream(o.e, o.inIdx, ROOM).len >= ROOM;

function atLine({ e, inIdx }) {
  const lane = laneFor(e, inIdx);
  const { dx, dz } = lane.at(lane.len);
  return { d: { x: -dx, z: -dz } };
}
function comer(c, side, turns, mayCome, arms = otherArms) {
  const sees = atLine(c.ai);
  for (const arm of arms(c.node, c.ai)) {
    if (!side(c.ai, arm) || !side(sees, atLine(arm)) || !roomOn(arm)) continue;
    const conn = turns.map((t) => connFrom(c.node, arm, t)).find((x) => x && drivesOn(x) && mayCome(x));
    if (conn) return { arm, conn };
  }
  return null;
}
const first = (c, side, ...turns) => comer(c, side, turns, (x) => yieldsTo(c, x));
const second = (c, side, ...turns) => comer(c, side, turns, (x) => yieldsTo(x, c));
const firstRider = (c, side, ...turns) =>
  comer(c, side, turns, (x) => yieldsTo(c, x) && !meetsInMouth(c, x), cyclistsOnly);

function rider(c, { arm, conn }) {
  const cycle = c.node.bconnMap[arm.e.id];
  return { arm, conn: cycle && yieldsTo(c, cycle) ? cycle : conn, type: 'bike', maybe: true };
}

const straightOn = (c) =>
  !c.in.bike &&
  carPace(c.in) > BIKE.slow &&
  (c.node.connMap[c.in.id] || []).find((o) => turnsAcross(c, o) && !o.closed && drivesOn(o));

const fromSideRoad = ({ node, in: e }) =>
  node.type === 'prio' && node.prio.length === 2 && !node.prio.includes(e.id) && !node.stop.includes(e.id);

const BEHIND_JUNCTION = 25;
function rideTowards(c) {
  if (c.out.lane[c.outIdx].len < START.against[0]) return null;
  return ['right', 'straight', 'left'].map((turn) => connFrom(c.node, c.ao, turn)).find((x) => x && drivesOn(x));
}

const RIGHT_FIRST = ['row', 'rowH', 'rvlfast'];
const LET_PASS = ['row', 'rowH'];

export const SITUATIONS = [
  {
    id: 'rvlRight',
    kind: 'rvl',
    faults: RIGHT_FIRST,
    who(c) {
      const right = c.node.type === 'rvl' && first(c, fromRight, 'straight', 'left', 'right');
      return right ? [{ ...right, type: 'car', late: 0 }] : null;
    },
    de: 'Rechts vor links: Das Auto von rechts hat Vorfahrt. Fahren Sie langsam heran und lassen Sie es durch.',
    en: 'Right before left: the car from the right has right of way. Approach slowly and let it pass.',
  },
  {
    id: 'rvlBoth',
    kind: 'rvl',
    faults: RIGHT_FIRST,
    who(c) {
      const right = c.node.type === 'rvl' && first(c, fromRight, 'straight', 'right');
      const left = right && second(c, fromLeft, 'straight', 'left');
      return left
        ? [
            { ...right, type: 'car', late: -0.2 },
            { ...left, type: 'car', late: 0.6 },
          ]
        : null;
    },
    de: 'Rechts vor links: Das Auto von rechts fährt zuerst. Das Auto von links muss Ihnen Vorfahrt gewähren – Sie fahren vor ihm.',
    en: 'Right before left: the car from the right goes first. The car from the left must give way to you, so you go before it.',
  },
  {
    id: 'rvlLeftOncoming',
    kind: 'left',
    faults: RIGHT_FIRST,
    who(c) {
      const right = c.node.type === 'rvl' && c.turn === 'left' && first(c, fromRight, 'straight', 'left');
      const ahead = right && first(c, opposite, 'straight');
      return ahead && ahead.arm !== right.arm
        ? [
            { ...right, type: 'car', late: 0 },
            { ...ahead, type: 'car', late: 0.4 },
          ]
        : null;
    },
    de: 'Linksabbiegen bei rechts vor links: Das Auto von rechts und der Gegenverkehr haben beide Vorrang. Warten Sie, bis beide vorbei sind.',
    en: 'Turning left with right before left: the car from the right and the oncoming car both go first. Wait until both have passed.',
  },
  {
    id: 'leftOncoming',
    kind: 'left',
    faults: LET_PASS,
    who(c) {
      const ahead = c.turn === 'left' && first(c, opposite, 'straight');
      return ahead
        ? [
            { ...ahead, type: 'car', late: 0.3 },
            { ...rider(c, ahead), late: 2.4 },
          ]
        : null;
    },
    de: 'Linksabbiegen: Der Gegenverkehr hat Vorrang, auch Radfahrer. Warten Sie, bis alle vorbei sind.',
    en: 'Turning left: oncoming traffic goes first, cyclists too. Wait until everybody has passed.',
  },
  {
    id: 'sideRoadBothWays',
    kind: 'side',
    faults: LET_PASS,
    who(c) {
      const left = fromSideRoad(c) && first(c, fromLeft, 'straight', 'right', 'left');
      const right = left && first(c, fromRight, 'straight', 'left', 'right');
      if (!left) return null;
      return right
        ? [
            { ...left, type: 'car', late: 0.2 },
            { ...right, type: 'car', late: 1.6 },
            { ...rider(c, right), late: 3.6 },
          ]
        : [
            { ...left, type: 'car', late: 0.2 },
            { ...rider(c, left), late: 2.4 },
          ];
    },
    de: 'Sie kommen aus der Nebenstraße: Alle auf der Vorfahrtstraße haben Vorfahrt – von links und von rechts, auch der Radfahrer.',
    en: 'You come from the side road: everyone on the priority road goes first, from the left and from the right, the cyclist too.',
  },
  {
    id: 'turnPeds',
    kind: 'turn',
    faults: ['pedturn', 'pednear'],
    walkers: 2,
    who: (c) =>
      /^(light|prio|rvl)$/.test(c.node.type) &&
      c.turn !== 'straight' &&
      !!c.out.sw &&
      c.out.zebra == null &&
      c.out.lane[c.outIdx].len > CROSSED &&
      timeToTurnAfterThem(c)
        ? []
        : null,
    de: 'Beim Abbiegen haben Fußgänger, die die Straße überqueren, in die Sie einbiegen, Vorrang (§ 9 Abs. 3 StVO). Warten Sie, bis sie drüben sind.',
    en: 'When you turn, pedestrians crossing the street you turn into have priority (§ 9 (3) StVO). Wait until they are across.',
  },
  {
    id: 'bikeRight',
    kind: 'rider',
    faults: ['row', 'rowH', 'sh'],
    who(c) {
      const conn = c.in.bike && c.turn === 'right' && c.node.type !== 'roundabout' && c.node.bconnMap[c.in.id];
      return conn && yieldsTo(c, conn) ? [{ arm: c.ai, conn, type: 'bike', late: 0.3 }] : null;
    },
    de: 'Rechtsabbiegen: Der Radfahrer neben Ihnen fährt geradeaus und hat Vorrang. Schulterblick nach rechts, dann warten, bis er vorbei ist.',
    en: 'Turning right: the cyclist beside you goes straight on and has priority. Check over your right shoulder, then wait until they have passed.',
  },
  {
    id: 'bikeAhead',
    kind: 'rider',
    inOurLane: true,
    faults: ['row', 'rowH', 'sh', 'bikegap', 'bikecut', 'bikefollow'],
    who(c) {
      const conn = straightOn(c);
      return conn ? [{ arm: c.ai, conn, type: 'bike', late: 0.5 }] : null;
    },
    de: 'Rechtsabbiegen: Der Radfahrer vor Ihnen fährt geradeaus und hat Vorrang. So kurz vor der Kreuzung nicht mehr überholen, sondern dahinter bleiben, bis er durch ist.',
    en: 'Turning right: the cyclist ahead of you goes straight on and has priority. Do not overtake so close to the junction, stay behind until they are through.',
  },
  {
    id: 'bikeOutOfOneWay',
    kind: 'rvl',
    faults: RIGHT_FIRST,
    who(c) {
      const right = c.node.type === 'rvl' && firstRider(c, fromRight, 'straight', 'left', 'right');
      return right ? [{ ...right, type: 'bike', late: 0 }] : null;
    },
    de: 'Rechts vor links gilt auch hier: Radfahrer dürfen diese Einbahnstraße in beiden Richtungen befahren. Von rechts kommt kein Auto, aber ein Fahrrad.',
    en: 'Right before left counts here, too: cyclists may use this one-way street in both directions. No car comes from the right, but a bicycle does.',
  },
  {
    id: 'bikeAgainstOneWay',
    kind: 'meet',
    beyond: BEHIND_JUNCTION,
    faults: ['bikegap'],
    who(c) {
      const conn = !c.ao.canIn && rideTowards(c);
      return conn ? [{ arm: c.ao, conn, type: 'bike', late: 0 }] : null;
    },
    de: 'In dieser Einbahnstraße dürfen Radfahrer auch entgegenkommen (Zusatzzeichen unter dem blauen Schild). Rechts halten und langsam vorbeifahren.',
    en: 'Cyclists may come towards you in this one-way street (extra plate below the blue sign). Keep right and pass slowly.',
  },
];
export const situationOf = (id) => SITUATIONS.find((s) => s.id === id);

const COME_IN = { hold: 4, behind: 1.5, usual: 0.85 };
const PATIENCE = { light: 90, usual: 30 };
function startsOf({ type, arm, conn }, theirs, [near, far]) {
  const cycle = !!conn.bike && !!arm.e.blane;
  const len = cycle ? arm.e.blane[conn.inIdx].len : undefined;
  const most = Math.min(far, upstream(arm.e, conn.inIdx, far, { len, cycle }).len - LANE_START);
  const side = type === 'bike' && !cycle ? RIDER.lane : 0;
  const list = [];
  for (let back = most; back >= near; back -= START.step) {
    const place = startPlace(type, arm, conn, back);
    const { x, z, dx, dz } = place.lane.at(place.s);
    const time = (place.back + theirs) / usualPace(type, [...place.chain, conn], place.back);
    list.push({ ...place, x: x + dz * side, z: z - dx * side, time });
  }
  return list;
}

export function castOf(sit, c) {
  const who = sit.who(c);
  if (!who) return null;
  const meets = ({ conn }) => (sit.beyond ? -sit.beyond : range(c, conn)[0]);
  const actors = who
    .map((actor) => ({
      ...actor,
      starts: startsOf(actor, meets(actor), START[sit.beyond ? 'against' : sit.inOurLane ? 'ahead' : actor.type]),
    }))
    .filter((o) => o.starts.length || !o.maybe);
  const people = waitingPeople(c, sit.walkers || 0);
  if (actors.some((o) => !o.starts.length) || !people.every(offTheRoad(c))) return null;
  const patience = c.node.type === 'light' ? PATIENCE.light : PATIENCE.usual;
  return { actors, people, patience, stands: !sit.inOurLane };
}

const sameLane = (a, b) => a.arm === b.arm && !!a.conn.bike === !!b.conn.bike;
function everybody(actors, mayStand, seconds, hold) {
  const list = [];
  for (const actor of actors.toReversed()) {
    const behind = list.find((o) => sameLane(o, actor));
    const most = behind ? behind.start.back - START.apart : Infinity;
    const due = seconds + actor.late;
    const inTime = ({ time }) => time <= due + COME_IN.behind && time >= (due - hold) * SLOWEST;
    const off = ({ time }) => Math.abs(time - due * COME_IN.usual);
    const start = actor.starts
      .filter((q) => q.back <= most && inTime(q) && mayStand(q))
      .reduce((a, b) => (a && off(a) <= off(b) ? a : b), null);
    if (!start) return null;
    list.unshift({ ...actor, start });
  }
  return list;
}

export function startPlaces({ actors, people, patience, stands }, mayStand, seconds, longest = COME_IN.hold) {
  const hold = stands ? longest : 0;
  if (people.length && seconds - hold > patience) return null;
  if (!people.every(mayStand)) return null;
  const sure = actors.filter((o) => !o.maybe);
  const all = everybody(actors, mayStand, seconds, hold);
  return all || (sure.length < actors.length ? everybody(sure, mayStand, seconds, hold) : null);
}
