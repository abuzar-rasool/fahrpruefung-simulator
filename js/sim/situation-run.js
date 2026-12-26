import { closuresOf } from '../core/closures.js';
import { NEVER_MET, situationNeed } from '../core/learning.js';
import { MAP } from '../core/map.js';
import { SIM } from '../core/state.js';
import { clamp, hyp, mulberry32, textHash } from '../core/util.js';
import { EX, calmStart } from './examiner.js';
import { JAM } from './jam.js';
import {
  FAR,
  aimAt,
  approach,
  arrival,
  beyondCrossing,
  clearLane,
  cutOff,
  driveOther,
  faultFrom,
  junctionsAhead,
  letWalk,
  noteMeeting,
  notePace,
  notePassing,
  secondsLostBefore,
  stageCrossing,
  toLine,
} from './meeting.js';
import { LOOK, RUN, looksFrom, planRoute, streetsBefore } from './situation-plan.js';
import { SITUATIONS, castOf, range, situationOf, startPlaces } from './situations.js';
import { STREET } from './street-events.js';
import { SURPRISE } from './surprises.js';
import { TR, goesFirst, leaveToLearner, mayVanish, usesCycleLane, unseen } from './traffic.js';

const SHARE = { exam: 1, demo: 1, train: 2 };
const LOOK_EVERY = 0.25;
const KEPT_FREE = 700;
const WISH = { near: 30, visible: 25 };
const BEYOND_LINE = 4;
const KEEP = 150;
const LAST = { metres: 15, hold: 8 };
const REST = { exam: 10, train: 20, free: 140, place: 0, apart: 20, others: 5, surprise: 15 };
const CHANCE = { free: 0.3, train: 0.55, most: 0.9 };
const APPROACH = 60;
const LANE_ROOM = 12;
const CLOSE_BEHIND = 40;
const TURN_SEEN = { indicated: 40, line: 12 };
const END = { left: 2, astray: 2, most: 120, meeting: 15 };

const need = (id) => situationNeed(SIM.learned, id, RUN.done);

export function startRun(mode, fixed = false, done = []) {
  const share = SHARE[mode];
  Object.assign(RUN, {
    mode: share === 2 ? 'train' : share ? 'exam' : fixed ? 'place' : 'free',
    wish: null,
    now: null,
    draws: new Map(),
    restT: 0,
    lookT: 0,
    steady: 0,
    share: 1,
    done,
  });
  RUN.plan = share ? planRoute(MAP, EX.plan, share, RUN.mode === 'train' ? need : undefined) : [];
}

export function wishSituation({ node, ids }) {
  RUN.wish = { node, ids };
}

const pace = () => (RUN.mode === 'free' && SIM.lesson ? 'train' : RUN.mode);
const hidden = (q) => unseen(EX.P, q.x, q.z);
const mayGo = (w) => mayVanish(EX.P, w.x, w.z);
const open = (c) => !c.bike && !c.far && !c.closed;
const wayAt = (step, e) => MAP.nodes[step.node]?.connMap[e.id]?.find((c) => open(c) && c.out.id === step.out);

function calm() {
  if (!EX.started || EX.quiet || EX.scene || EX.task || EX.inBay || EX.crash || EX.ab.zone != null) return false;
  if (calmStart() || (EX.P.jx && EX.plan[0]?.task)) return false;
  const planned = Math.max(RUN.restT, SURPRISE.cameT + REST.surprise);
  if (EX.t < (RUN.mode === 'free' ? EX.hazardCoolT : planned)) return false;
  if (TR.siren || EX.doorEv || STREET.hurry) return false;
  return [EX.pullEv, EX.ballEv].every((ev) => !ev || ev.done);
}

export function drawByNeed(list, chance, dice) {
  const luck = dice();
  const needs = list.map(({ sit }) => need(sit.id));
  let at = dice() * needs.reduce((a, b) => a + b, 0);
  const i = needs.findIndex((q) => (at -= q) < 0);
  return luck < clamp((chance * needs[i]) / NEVER_MET, chance / 2, CHANCE.most) ? list[i] : null;
}

function drawn({ n, e, c }, visit) {
  const dice = mulberry32((textHash(`${MAP.town}|${n.id}|${e.id}|${visit}`) + MAP.seed * 7919) | 0);
  const ways = EX.roam ? n.connMap[e.id].filter(open) : c ? [c] : [];
  const fits = ways.flatMap((conn) =>
    SITUATIONS.map((sit) => ({ sit, conn, cast: castOf(sit, conn) })).filter(({ cast }) => cast),
  );
  return drawByNeed(fits, CHANCE[pace()], dice);
}

function freePlace(at, list) {
  if (near(list, at, kept)) return null;
  const key = at.n.id + '|' + at.e.id;
  const had = RUN.draws.get(key);
  const again = had && EX.t - had.t < APPROACH;
  const visit = again ? had.visit : (had?.visit ?? 0) + 1;
  const place = again ? had.place : drawn(at, visit);
  RUN.draws.set(key, { visit, place, t: EX.t });
  return place;
}

const jammed = ({ n, step }) => JAM.on?.node === n || (!!step && step === JAM.step);
const kept = ({ n, e, step }) => jammed({ n, step }) || !!step?.task || !!closuresOf(MAP).traps[n.id + '|' + e.id];
const near = (list, at, taken) => list.some((q) => Math.abs(q.metres - at.metres) < KEEP && taken(q));

function plannedPlace(at, list) {
  const { e, step } = at;
  const own = step && RUN.plan.find((q) => q.step === step);
  if (!step || near(list, at, own ? jammed : kept)) return null;
  const waiting = own ? [own] : RUN.plan.filter((q) => !EX.plan.includes(q.step) && q.id !== RUN.done.at(-1)?.id);
  const conn = wayAt(step, e);
  for (const entry of waiting) {
    const sit = situationOf(entry.id);
    const cast = conn && castOf(sit, conn);
    if (cast) return { sit, conn, entry, cast };
  }
  return null;
}

function sceneAt({ n, e }, { sit, conn }) {
  const gives = n.type === 'rvl' || (n.type === 'prio' && !n.prio.includes(e.id));
  return { id: sit.id, sit, node: n, conn, gives, t0: EX.t, share: RUN.share, lost: secondsLostBefore(n), actors: [] };
}

const COMES_LATER = 9;
const laterAt = ({ node, conn }) => COMES_LATER * mulberry32((textHash(node.id + '|' + conn.in.id) + MAP.seed) | 0)();
function arrives(S, metres) {
  const { inOurLane, kind } = S.sit;
  if (kind !== 'rider') return arrival(S, metres) + S.lost;
  const rides = arrival(S, metres, false);
  if (inOurLane) return rides + S.lost;
  S.later ??= laterAt(S);
  return rides + Math.min(S.later, arrival(S, metres) - rides) + S.lost;
}

const laneFree = ({ e, idx, s }) =>
  !e.narrow?.live &&
  TR.veh.every((w) => w.e !== e || w.idx !== idx || w.conn || Math.abs(w.s - s) > LANE_ROOM || mayGo(w));
const mayComeIn = (q) => hidden(q) && (!q.lane || laneFree(q));

function aim(S, v, late) {
  const { beyond } = S.sit;
  if (beyond) {
    v.apart = v.path.in !== S.conn.out;
    return Object.assign(v, v.apart && v.own, { yields: true, mine: S.conn.poly.len + beyond, theirs: -beyond, late });
  }
  v.apart = !range(v.path, S.conn);
  v.yields = v.apart || !goesFirst(v, v.path, S.conn);
  return v.apart ? Object.assign(v, v.own) : aimAt(S, v, late);
}

const wayTo = (node, list) => list.slice(0, list.findIndex(({ n }) => n === node) + 1);
function othersOn(way) {
  const { P } = EX;
  const ahead = (w) => (w.x - P.x) * Math.cos(P.h) + (w.z - P.z) * Math.sin(P.h) > 0;
  const comesTo = (w, { e, idx }) => (w.conn ? w.conn.out === e : w.e === e && w.idx === idx);
  const isThere = (w) => way.some((at, k) => comesTo(w, at) && (k > 0 || ahead(w)));
  return TR.veh.filter((w) => !w.isGhost && !usesCycleLane(w) && isThere(w));
}
function turnsOff(w, way) {
  const known = w.conn ? [w.after?.c] : [w.next, w.after?.c];
  const from = way.findIndex(({ e }) => e === (w.conn?.out ?? w.e));
  return way.slice(from, -1).some(({ n, e, c }, k) => {
    const goes = known[k];
    return goes ? goes.out !== c.out : n.connMap[e.id].some((q) => open(q) && !q.out.noAI && q.out !== c.out);
  });
}
function keepFree(way) {
  const others = othersOn(way);
  if (way.length) leaveToLearner(way.map(({ e }) => e));
  if (!others.every((w) => mayGo(w) || turnsOff(w, way))) return false;
  TR.veh = TR.veh.filter((w) => !others.includes(w) || !mayGo(w));
  return true;
}
function cyclistComesAt(step, e) {
  const riders = RUN.plan.filter(({ id }) => situationOf(id).inOurLane);
  if (riders.some((q) => q.step === step)) return true;
  const c = riders.some((q) => !EX.plan.includes(q.step)) && wayAt(step, e);
  return !!c && riders.some(({ id }) => castOf(situationOf(id), c));
}
function wayToCyclist() {
  if (RUN.now?.sit.inOurLane) return wayTo(RUN.now.node, junctionsAhead()).map(({ e }) => e);
  return streetsBefore(EX.P, EX.plan, KEPT_FREE, cyclistComesAt);
}

function comeIn(S, found) {
  const { node, conn, sit } = S;
  TR.veh = TR.veh.filter((w) => w.conn?.node !== node || !mayGo(w));
  clearLane(conn.in, conn.inIdx, 0, FAR, mayGo);
  for (const { type, conn: path, late, start } of found)
    S.actors.push(aim(S, Object.assign(approach(type, path, start, mayGo), { fresh: true }), late));
  if (sit.walkers) stageCrossing(S, sit.walkers);
  RUN.now = S;
}

function comeAsWished(list) {
  const { node, ids } = RUN.wish;
  const at = list.find(({ n }) => n.id === node);
  RUN.wish = null;
  if (!at?.c || at.metres < WISH.near) return;
  const away = (q) => hyp(q.x - EX.P.x, q.z - EX.P.z) > WISH.visible;
  for (const sit of ids.toSorted((a, b) => need(b) - need(a)).map(situationOf)) {
    const cast = castOf(sit, at.c);
    const S = sceneAt(at, { sit, conn: at.c });
    const found = cast && startPlaces(cast, away, arrives(S, BEYOND_LINE), Infinity);
    if (found) return comeIn(S, found);
  }
}

const passedBefore = (at, list) => at.n === EX.P.jx?.node || list.find(({ n }) => n === at.n) !== at;

function look() {
  const list = junctionsAhead();
  if (RUN.wish) return comeAsWished(list);
  if (RUN.mode === 'place') return;
  for (const at of list) {
    if (jammed(at) || at.step?.task) return;
    if (at.metres < LOOK.near || at.n.type === 'pass' || passedBefore(at, list)) continue;
    const place = RUN.mode === 'free' ? freePlace(at, list) : plannedPlace(at, list);
    if (!place || at.metres > looksFrom(place.sit)) continue;
    const S = sceneAt(at, place);
    const hold = at.metres < (place.entry?.last ?? 0) + LAST.metres ? LAST.hold : undefined;
    const found = startPlaces(place.cast, mayComeIn, arrives(S, BEYOND_LINE), hold);
    if (!found || !keepFree(place.sit.inOurLane ? wayTo(at.n, list) : [])) return;
    comeIn(S, found);
    RUN.plan = RUN.plan.filter((q) => q !== place.entry);
    return;
  }
}

function driveActor(S, v) {
  v.sitT = TR.time;
  if (v.apart) return;
  const { inOurLane } = S.sit;
  if (inOurLane && v.released && hyp(v.x - EX.P.x, v.z - EX.P.z) < CLOSE_BEHIND) v.locked = true;
  driveOther(v, arrives(S, v.mine), inOurLane || undefined, !inOurLane && hidden(v));
  if (!v.yields && cutOff(S, v)) Object.assign(v, { sb: Math.max(v.sb || 0, 0.3), cutOff: true });
}

export function runTraffic(dt) {
  notePace(RUN, dt);
  RUN.lookT -= dt;
  if (RUN.lookT <= 0) {
    RUN.lookT = LOOK_EVERY;
    leaveToLearner(wayToCyclist());
    if (!RUN.now && calm()) look();
  }
  const S = RUN.now;
  if (!S || (S.left && !S.sit.beyond)) return;
  EX.hazardCoolT = Math.max(EX.hazardCoolT, EX.t + REST.others);
  TR.pedT = Math.max(TR.pedT, REST.others);
  if (S.left) return;
  Object.assign(S, { share: RUN.share, lost: secondsLostBefore(S.node) });
  for (const v of S.actors) {
    driveActor(S, v);
    v.fresh &&= hidden(v);
  }
  if (S.crossers) letWalk(S, arrives(S, beyondCrossing(S)));
}

function followWay(S) {
  const { P } = EX;
  const shown = EX.roam && P.apNode === S.node && P.apDist < (P.ind ? TURN_SEEN.indicated : TURN_SEEN.line);
  const c = P.jx?.node === S.node ? P.conn : shown ? P.apConn : null;
  if (!c || c === S.conn || c.in !== S.conn.in) return;
  S.conn = c;
  for (const v of S.actors) aim(S, v, v.late);
}

function over(S, dt) {
  if (S.left) return EX.t - S.left > (S.sit.beyond && !S.met ? END.meeting : END.left);
  S.astray = toLine(S) === FAR ? (S.astray || 0) + dt : 0;
  const stopped = EX.crash || EX.task || EX.quiet || EX.ab.zone != null;
  return stopped || S.astray > END.astray || EX.t - S.t0 > END.most;
}

function close(S) {
  const fault = faultFrom(S, S.sit.faults);
  const state = fault || S.forced ? 'missed' : S.met ? 'met' : 'apart';
  if (fault?.back) fault.back.stage = { node: S.node.id, ids: [S.id] };
  for (const v of S.actors) Object.assign(v, v.own, { situation: false, way: null });
  for (const p of S.crossers || []) Object.assign(p, { delay: S.walking ? p.delay : p.t, holds: false });
  if (EX.sit?.node === S.node) EX.sit = null;
  RUN.done.push({ id: S.id, state, code: fault?.code ?? null });
  RUN.now = null;
  RUN.restT = EX.t + (state === 'apart' ? Math.min(REST.apart, REST[pace()]) : REST[pace()]);
  if (RUN.mode === 'free') EX.hazardCoolT = Math.max(EX.hazardCoolT, RUN.restT);
}

export function runJudge(dt) {
  const S = RUN.now;
  if (!S) return;
  if (!S.left) followWay(S);
  if (S.sit.beyond) noteMeeting(S);
  else notePassing(S);
  if (S.met && !S.told) {
    S.told = true;
    EX.sit = { node: S.node, de: S.sit.de, en: S.sit.en };
  }
  if (!S.left && EX.lastExit?.node === S.node && EX.lastExit.t >= S.t0) S.left = EX.t;
  if (over(S, dt)) close(S);
}
