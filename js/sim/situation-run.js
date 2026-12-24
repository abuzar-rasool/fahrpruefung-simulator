import { closuresOf } from '../core/closures.js';
import { MAP, yieldsTo } from '../core/map.js';
import { SIM } from '../core/state.js';
import { hyp, mulberry32, textHash } from '../core/util.js';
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
  judgeForced,
  junctionsAhead,
  letWalk,
  noteCruise,
  notePassing,
  secondsLostBefore,
  stageCrossing,
  toLine,
} from './meeting.js';
import { LOOK, RUN, planRoute } from './situation-plan.js';
import { SITUATIONS, castOf, range, situationOf, startPlaces } from './situations.js';
import { STREET } from './street-events.js';
import { SURPRISE } from './surprises.js';
import { TR, unseen } from './traffic.js';

const SHARE = { exam: 1, demo: 1, train: 2 };
const LOOK_EVERY = 0.25;
const WISH = { near: 30, visible: 25 };
const BEYOND_LINE = 4;
const KEEP = 150;
const LAST = { metres: 15, hold: 8 };
const REST = { exam: 10, train: 20, free: 140, place: 0, apart: 20, others: 5, surprise: 15 };
const CHANCE = { free: 0.3, train: 0.55 };
const APPROACH = 60;
const LANE_ROOM = 12;
const TURN_SEEN = { indicated: 40, line: 12 };
const END = { left: 2, astray: 2, most: 120 };

export function startRun(mode, fixed = false) {
  const share = SHARE[mode];
  Object.assign(RUN, {
    mode: share === 2 ? 'train' : share ? 'exam' : fixed ? 'place' : 'free',
    plan: share ? planRoute(MAP, EX.plan, share) : [],
    wish: null,
    now: null,
    draws: new Map(),
    restT: 0,
    lookT: 0,
    done: [],
  });
}

export function wishSituation({ node, ids }) {
  RUN.wish = { node, ids };
}

const pace = () => (RUN.mode === 'free' && SIM.lesson ? 'train' : RUN.mode);
const hidden = (q) => unseen(EX.P, q.x, q.z);
const open = (c) => !c.bike && !c.far && !c.closed;

function calm() {
  if (!EX.started || EX.quiet || EX.scene || EX.task || EX.inBay || EX.crash || EX.ab.zone != null) return false;
  if (calmStart() || (EX.P.jx && EX.plan[0]?.task)) return false;
  const planned = Math.max(RUN.restT, SURPRISE.cameT + REST.surprise);
  if (EX.t < (RUN.mode === 'free' ? EX.hazardCoolT : planned)) return false;
  if (TR.siren || EX.doorEv || STREET.hurry) return false;
  return [EX.pullEv, EX.ballEv].every((ev) => !ev || ev.done);
}

function drawn({ n, e, c }, visit) {
  const dice = mulberry32((textHash(`${MAP.town}|${n.id}|${e.id}|${visit}`) + MAP.seed * 7919) | 0);
  if (dice() >= CHANCE[pace()]) return null;
  const ways = EX.roam ? n.connMap[e.id].filter(open) : c ? [c] : [];
  const fits = ways.flatMap((conn) =>
    SITUATIONS.map((sit) => ({ sit, conn, cast: castOf(sit, conn) })).filter(({ cast }) => cast),
  );
  return fits[Math.floor(dice() * fits.length)] || null;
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
  const { n, e, step } = at;
  const own = step && RUN.plan.find((q) => q.step === step);
  if (!step || near(list, at, own ? jammed : kept)) return null;
  const waiting = own ? [own] : RUN.plan.filter((q) => !EX.plan.includes(q.step) && q.id !== RUN.done.at(-1)?.id);
  const conn = n.connMap[e.id].find((q) => open(q) && q.out.id === step.out);
  for (const entry of waiting) {
    const sit = situationOf(entry.id);
    const cast = conn && castOf(sit, conn);
    if (cast) return { sit, conn, entry, cast };
  }
  return null;
}

function sceneAt({ n, e }, { sit, conn }) {
  const gives = n.type === 'rvl' || (n.type === 'prio' && !n.prio.includes(e.id));
  return { id: sit.id, sit, node: n, conn, gives, t0: EX.t, lost: secondsLostBefore(n), actors: [] };
}

const arrives = (S, metres) => arrival(S, metres) + S.lost;

const laneFree = ({ e, idx, s }) =>
  !e.narrow?.live &&
  TR.veh.every((w) => w.e !== e || w.idx !== idx || w.conn || Math.abs(w.s - s) > LANE_ROOM || hidden(w));
const mayComeIn = (q) => hidden(q) && (!q.lane || laneFree(q));

function aim(S, v, late) {
  v.apart = !range(v.path, S.conn);
  v.yields = v.apart || !yieldsTo(S.conn, v.path);
  return v.apart ? Object.assign(v, v.own) : aimAt(S, v, late);
}

function comeIn(S, found) {
  const { node, conn, sit } = S;
  TR.veh = TR.veh.filter((w) => w.conn?.node !== node || !hidden(w));
  clearLane(conn.in, conn.inIdx, 0, FAR, hidden);
  for (const { type, conn: path, late, start } of found)
    S.actors.push(aim(S, Object.assign(approach(type, path, start, hidden), { fresh: true }), late));
  if (sit.walkers) stageCrossing(S, sit.walkers);
  RUN.now = S;
}

function comeAsWished(list) {
  const { node, ids } = RUN.wish;
  const at = list.find(({ n }) => n.id === node);
  RUN.wish = null;
  if (!at?.c || at.metres < WISH.near) return;
  const away = (q) => hyp(q.x - EX.P.x, q.z - EX.P.z) > WISH.visible;
  for (const sit of ids.map(situationOf)) {
    const cast = castOf(sit, at.c);
    const S = sceneAt(at, { sit, conn: at.c });
    const found = cast && startPlaces(cast, away, arrives(S, BEYOND_LINE), Infinity);
    if (found) return comeIn(S, found);
  }
}

function look(dt) {
  RUN.lookT -= dt;
  if (RUN.lookT > 0 || !calm()) return;
  RUN.lookT = LOOK_EVERY;
  const list = junctionsAhead();
  if (RUN.wish) return comeAsWished(list);
  if (RUN.mode === 'place') return;
  for (const at of list) {
    if (jammed(at) || at.step?.task) return;
    if (at.metres < LOOK.near || at.metres > LOOK.far || at.n.type === 'pass') continue;
    const place = RUN.mode === 'free' ? freePlace(at, list) : plannedPlace(at, list);
    if (!place) continue;
    const S = sceneAt(at, place);
    const hold = at.metres < (place.entry?.last ?? 0) + LAST.metres ? LAST.hold : undefined;
    const found = startPlaces(place.cast, mayComeIn, arrives(S, BEYOND_LINE), hold);
    if (!found) return;
    comeIn(S, found);
    RUN.plan = RUN.plan.filter((q) => q !== place.entry);
    return;
  }
}

function driveActor(S, v) {
  v.sitT = TR.time;
  if (v.apart) return;
  driveOther(v, arrives(S, v.mine));
  if (!v.yields && cutOff(S, v)) Object.assign(v, { sb: Math.max(v.sb || 0, 0.3), cutOff: true });
}

export function runTraffic(dt) {
  if (!RUN.now) look(dt);
  const S = RUN.now;
  if (!S || S.left) return;
  EX.hazardCoolT = Math.max(EX.hazardCoolT, EX.t + REST.others);
  TR.pedT = Math.max(TR.pedT, REST.others);
  if (EX.P.e === S.conn.in && !EX.P.jx) noteCruise(S, dt);
  S.lost = secondsLostBefore(S.node);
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
  if (S.left) return EX.t - S.left > END.left;
  S.astray = toLine(S) === FAR ? (S.astray || 0) + dt : 0;
  const stopped = EX.crash || EX.task || EX.quiet || EX.ab.zone != null;
  return stopped || S.astray > END.astray || EX.t - S.t0 > END.most;
}

function close(S) {
  const fault = faultFrom(S, S.sit.faults);
  const state = fault || S.forced ? 'missed' : S.met ? 'met' : 'apart';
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
  notePassing(S);
  judgeForced(S);
  if (S.met && !S.told) {
    S.told = true;
    EX.sit = { node: S.node, de: S.sit.de, en: S.sit.en };
  }
  if (!S.left && EX.lastExit?.node === S.node && EX.lastExit.t >= S.t0) S.left = EX.t;
  if (over(S, dt)) close(S);
}
