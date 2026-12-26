import { placeBefore, trailReset } from '../core/retry.js';
import { laneWindow } from './lane-window.js';
import {
  CALL,
  LANE_CALL,
  callDistance,
  hurriedAfterTurn,
  laneAfterTurn,
  laneNeed,
  laneSentence,
  paceStep,
  secondsTo,
  spokenSeconds,
  urgentAfterJunction,
  usualMetres,
} from './lane-call.js';
import { contactTime, crossingDuringStep, stopAtImpact } from './contact.js';
import {
  BIKE_GAP,
  bikeGapNeed,
  carsPullOutFor,
  inCycleLane,
  learnerAside,
  onAdvisoryLane,
  outOfTown,
  ridesAgainstOneWay,
} from './cyclist-room.js';
import { RNG, clamp, hyp, kmh, ms, pick, rand, wrapPi } from '../core/util.js';
import { SIM } from '../core/state.js';
import { busEmit } from '../core/events.js';
import { MAP, START, againstOneWay, fastMerge, leftish, limitNow, sigState } from '../core/map.js';
import { CW, entryS, rightEdge, laneClosed } from '../core/carriageway.js';
import { useAutobahn } from '../core/autobahn.js';
import { CELL, listGrid, listNear } from '../core/grid.js';
import { arrowsAllow, bends, headingAlong, hurried, laneTask, unhurriedSeconds } from '../core/lane-choice.js';
import { levelAt } from '../core/levels.js';
import { isAdvisory } from '../core/cycle-lanes.js';
import { onRing, ringExit, ringPart, signalSide } from '../core/roundabouts.js';
import { openRoads, stepsBack, waysOn } from '../core/open-roads.js';

const NEAR = [];
import { TRAPS, closedConn, closuresOf } from '../core/closures.js';
import {
  TRAP_BRAKE,
  TRAP_FAULT,
  TRAP_STOP,
  TRAP_TURN_ROUND,
  freeTrapDice,
  trapConfirm,
  trapOptions,
} from './signtrap.js';
import { JAM, JAM_SAY, jamAt, jamInit, jamLate, jamStep, stopWay } from './jam.js';
import { cornerStep, corrections, releaseRoads, startCornerTask } from './basictasks.js';
import { brakeLater, clockExit, clockInit, halting, noteMissing, windDown } from './exam-clock.js';
import { EXAM } from '../core/exam-route.js';
import {
  HURRY,
  STREET,
  VAN_GAP,
  hurryStage,
  stoppingRoom,
  streetInit,
  trackHurry,
  trackVan,
  vanStep,
} from './street-events.js';
import { range } from './situations.js';
import { RUN, isPlanned, onSituation, somethingWithin } from './situation-plan.js';
import { surpriseCame, surpriseDue, surpriseInit } from './surprises.js';
import {
  TR,
  abSwitch,
  boxGap,
  carComing,
  edgeS,
  endNode,
  exitFull,
  goesFirst,
  hideout,
  laneS,
  letsOthersThrough,
  meetAtZebra,
  meetsInMouth,
  mustWait,
  railClosed,
  spawnBall,
  spawnChild,
  spawnPullOut,
  spawnRoadBike,
  spawnSiren,
  turnsAcross,
  unseen,
  waitsBeforeNarrow,
  zebraHidden,
} from './traffic.js';
import { brakesHardFor, hadToBrake, noteForced, whoAndWhere } from './right-of-way.js';
import { mayPassTramLeft, tramBoarding, tramCheck, tramNear } from './tram-rules.js';
import { stillPullingOut } from './local-traffic.js';
import { CAR } from './player.js';
import { boxStep, startBox } from './box-task.js';
import { movesOffKerb, pullOutStep, willPullOut } from './pull-out.js';
import { bayDepth } from '../core/bays.js';
import { comesBack, freeToReturn, isCentre, leavesNoRoom, lineUnder, lineWords } from './solid-line.js';
import { TYRE, driveEntry, kerbContact, kerbState } from './kerb.js';
import { driveAt, driveDepth, drivesAhead, onYard } from '../core/kerbs.js';

export const OBST = [];
export const EX = { onSay: null, onFault: null, onFinish: null };

export const EXAM_MAX_S = EXAM.max;
export const CALM_START_S = 60;
export const calmStart = () => EX.mode === 'exam' && (!EX.started || EX.t < EX.pullOutT + CALM_START_S);
const manoeuvring = () => !!EX.task && (!!EX.task.corner || EX.task.type === 'box');
export const emergencyStopCommanded = () => !!EX.task && EX.task.type === 'gb' && EX.task.st === 2;

export function exInit(mode, P) {
  releaseRoads();
  trailReset();
  Object.assign(EX, {
    mode,
    P,
    t: 0,
    dist: 0,
    phase: 'drive',
    maxT: EXAM_MAX_S,
    faults: [],
    cool: {},
    speedWarning: false,
    speedIncident: null,
    busPass: null,
    kerbDeep: false,
    kerbWas: null,
    kerbLeap: null,
    kerbIn: null,
    kerbSide: 1,
    kerbHit: false,
    kerbClearT: 0,
    timers: {},
    plan: mode === 'exam' ? MAP.route.map((s) => Object.assign({}, s)) : [],
    look: { mirror: -99, shL: -99, shR: -99 },
    odo: [],
    latCalm: [0, 0],
    stillT: 0,
    indSince: 0,
    lastInd: 0,
    indLast: [-99, -99],
    ab: {
      zone: null,
      lcT: -99,
      moveT: -99,
      exitSaid: false,
      last: false,
      turn: false,
      v: 0,
      braked: 0,
      pastExit: false,
      signalled: false,
      goreT: -99,
    },
    fade: null,
    edgeSaid: false,
    astray: false,
    back: null,
    task: null,
    lastExit: null,
    rowTaken: null,
    rowAhead: new WeakMap(),
    lead: null,
    leadSince: 0,
    leadGap: 1e9,
    trams: null,
    inBay: true,
    wasBay: true,
    pullOutT: -99,
    offKerbT: -99,
    pullOut: null,
    stand: null,
    wasAt: null,
    started: false,
    gbPending: false,
    stopFlag: null,
    approach: null,
    stopTicks: 0,
    line: null,
    mirrorHistory: [],
    yellow: null,
    nwIn: false,
    bikeLeader: null,
    bikesNear: new WeakMap(),
    narrowId: 0,
    missN: {},
    calmT: -99,
    wrongTurns: 0,
    prevRs: null,
    seen: {},
    crash: null,
    stopped: null,
    test: null,
    teleport: null,
    curLim: 30,
    limGrace: 0,
    limitNow: 30,
    prevFs: null,
    said: null,
    wx: SIM.wx || {},
    sir: null,
    pullEv: null,
    ballEv: null,
    puT: rand(65, 125),
    sirDone: false,
    sirT: rand(150, 260),
    doorEv: null,
    hazardCoolT: 0,
    busyT: -99,
    lookHist: { shL: [], shR: [] },
    sit: null,
    scene: false,
    quiet: false,
    indOnAt: [null, null],
    prevSide: 0,
    prevSince: 0,
    stallSeen: 0,
    bsEdge: null,
    wxT: 0,
    slowW: slowWindow(),
    slowWhy: {},
    slowLast: null,
    slowHintT: null,
    ruleHint: null,
    bikeOut: null,
    bikeIn: null,
    prioArm: null,
    stallT: null,
    stopT: 0,
    trap: null,
    trapBook: { used: {}, dice: null },
    busBehind: undefined,
    dtNow: undefined,
    gpStop: undefined,
    indDist: undefined,
    indDistSide: undefined,
    kerbGap: undefined,
    laneSaid: undefined,
    laneWish: null,
    pace: null,
    lastEnterT: undefined,
    rowStill: undefined,
    lnPrev: undefined,
    lnCross: null,
    lineAt: null,
    lineFree: null,
    lnAt: undefined,
    tlAt: undefined,
    tlPrev: undefined,
    zebraTurnE: undefined,
    prep: null,
    ring: null,
    aheadOf: null,
    roam: false,
    indEarly: null,
    turnExitT: 0,
    leftAt: null,
  });
  if (MAP.info.city && !MAP.world) openRoads(MAP);
  clockInit();
  jamInit(mode, EX.plan);
  streetInit(mode);
  surpriseInit(mode);
}
export function exRoam(spot) {
  EX.roam = !!spot.roam;
  if (EX.roam) Object.assign(EX, { trap: null, back: { e: spot.edgeId, idx: spot.dir, plan: [] } });
}
export function exSay(de, en, icon) {
  EX.said = { de, en, icon: icon || '', t: EX.t };
  if (EX.onSay) EX.onSay(de, en, icon || '');
}
function laneSignalFault(side, what, whatE) {
  if (signalShown(side))
    exFault(
      'lcInd',
      1,
      'KO',
      what + ': zu späte Fahrtrichtungsanzeige nach ' + sideDe(side) + ', mindestens 2 Sekunden vorher blinken',
      whatE + ': indicated ' + sideEn(side) + ' too late, switch it on at least 2 seconds before you move over',
      3,
    );
  else
    exFault(
      'lcInd',
      1,
      'KO',
      what + ': unterlassene Fahrtrichtungsanzeige nach ' + sideDe(side),
      whatE + ': no ' + sideEn(side) + ' indicator',
      3,
    );
}
function laneChangeChecks(side, de, en, { from = latStart(side), signalled = false } = {}) {
  if (latStart(side) <= EX.offKerbT) return;
  if (!signalled && !indHeld(side, 1)) laneSignalFault(side, 'Fahrstreifenwechsel', 'Lane change');
  const starts = [from, latStart(side)];
  if (!starts.some((t) => mirrorOk(side, t)))
    exFault(
      'lcMir',
      1,
      'VB',
      'Fahrstreifenwechsel: unzureichende Verkehrsbeobachtung (Spiegel)',
      'Lane change: no mirror check',
      3,
    );
  {
    const looks = starts.map((t) => shJudge(side, t, EX.t + LOOK_WIN.shAfter));
    if (looks.every(Boolean)) {
      const tx = shText(looks[0]);
      exFault(
        'lcSh',
        1,
        'VB',
        'Fahrstreifenwechsel: fehlende Verkehrsbeobachtung (Schulterblick nach ' + de + ')' + tx[0],
        'Lane change: no shoulder check to the ' + en + tx[1],
        3,
      );
    }
  }
}

export function exFault(code, sev, cat, de, en, cd, extra) {
  if (EX.phase !== 'drive' || EX.quiet) return null;
  if (sev === 0 && EX.cool[code] > EX.t) return null;
  const previous =
    EX.cool[code] > EX.t
      ? EX.faults.findLast((f) => f.code === code && f.incident === extra?.incident && f.t + (cd ?? 10) > EX.t)
      : null;
  if (previous && previous.sev >= sev) return null;
  EX.cool[code] = EX.t + (cd == null ? 10 : cd);
  const f = {
    t: EX.t,
    code,
    sev,
    cat,
    de,
    en,
    road: EX.P.e ? EX.P.e.id : '',
    along: Math.round(EX.P.es || 0),
    back: sev > 0 && !EX.task ? placeBefore(EX.dist, EX.P.v) : null,
    ...extra,
  };
  if (previous) EX.faults.splice(EX.faults.indexOf(previous), 1);
  EX.faults.push(f);
  if (EX.onFault) EX.onFault(f);
  busEmit('fault', f);
  return f;
}
export function exPraise(code, de, en, cd) {
  return exFault(code, 0, 'VB', de, en, cd == null ? 25 : cd);
}
export const offRoadMargin = (e, loc) => (e.sw ? e.sw + 0.8 + driveDepth(loc) : 2.6);
export function exLeftRoad() {
  return exFault('offroad', 3, 'VB', 'Abkommen von der Fahrbahn', 'Left the road', 30);
}
function exCrash(code, de, en) {
  if (EX.crash) return;
  exFault(code, 3, 'VB', de, en, 3);
  EX.crash = { de, en };
  EX.stopped = { code, crash: true };
}
export const IND_TIME = {
  late: 2.5,
  lateRun: 20,
  fairT: 4,
  fairRun: 30,
  early: 30,
  held: 1.5,
  wrongSide: 1,
  least: 1.2,
  called: 7.5,
  missed: 4.5,
  leastShare: 0.5,
};
export const TURN_PREP = {
  window: 30,
  end: 3,
  minRun: 12,
  share: 0.5,
  hugR: 0.25,
  minR: 0.25,
  overL: 0.1,
  minL: 0.35,
  near: 25,
};
export const LOOK_WIN = {
  shBefore: 4,
  shRollBefore: 7,
  shRollDist: 12,
  shAfter: 0.6,
  turnStart: 0.15,
  mirAfter: 0.2,
  mirBefore: 10,
  mirBeforeInd: 4,
  mirMax: 20,
  latStart: 0.3,
  reverse: 8,
};
export function exLook(kind) {
  const L = EX.look;
  const t = EX.t;
  if (kind === 'shL') L.shL = t;
  else if (kind === 'shR') L.shR = t;
  else {
    L.mirror = t;
    const history = EX.mirrorHistory;
    if (!history.length || t - history.at(-1) > 0.1) history.push(t);
    if (history.length > 210) history.shift();
  }
  if (kind === 'shL' || kind === 'shR') {
    const H = EX.lookHist || (EX.lookHist = { shL: [], shR: [] });
    const h = H[kind];
    if (h.length && t - h[h.length - 1][1] < 0.35) {
      const g = h[h.length - 1];
      g[1] = t;
      g[2] = EX.dist;
    } else {
      h.push([t, t, EX.dist]);
      if (h.length > 30) h.shift();
    }
  }
}
function odoAt(t) {
  const O = EX.odo || [];
  if (!O.length || t >= EX.t) return EX.dist;
  for (let i = O.length - 1; i >= 0; i--) if (O[i][0] <= t) return O[i][1];
  return O[0][1];
}
export function lateralSpeed(P) {
  if (EX.ab.zone != null) return P.sv * Math.sin(CW.localHeading(CW.local(P.x, P.z).s, P.h));
  const loc = P.loc;
  if (P.jx || !loc || !P.e || loc.e !== P.e) return 0;
  const a = P.e.poly.at(loc.s);
  return P.sv * Math.sin(wrapPi(P.h - Math.atan2(a.dz, a.dx) - (P.dir ? Math.PI : 0)));
}
function manoeuvreTrack(P) {
  const O = EX.odo || (EX.odo = []);
  if (!O.length || EX.t - O[O.length - 1][0] >= 0.1) {
    O.push([EX.t, EX.dist]);
    if (O.length > 400) O.shift();
  }
  const lv = lateralSpeed(P);
  const C = EX.latCalm || (EX.latCalm = [EX.t, EX.t]);
  if (!(lv < -LOOK_WIN.latStart)) C[0] = EX.t;
  if (!(lv > LOOK_WIN.latStart)) C[1] = EX.t;
  if (P.v < 0.3) EX.stillT = EX.t;
}
export const latStart = (side) => Math.min(EX.t, (EX.latCalm || [EX.t, EX.t])[side < 0 ? 0 : 1]);
export function mirrorOk(side, from) {
  const indT = EX.indOnAt[side < 0 ? 0 : 1];
  const valid = (m) =>
    m <= from + LOOK_WIN.mirAfter &&
    (m >= from - LOOK_WIN.mirBefore ||
      (indT != null && m <= indT && m >= indT - LOOK_WIN.mirBeforeInd && m >= from - LOOK_WIN.mirMax));
  return valid(EX.look.mirror) || EX.mirrorHistory.some(valid);
}
export const signalShown = (side, within = 0.6) => EX.t - EX.indLast[side < 0 ? 0 : 1] < within;
function indHeld(side, dur) {
  const k = side < 0 ? 0 : 1;
  if (EX.P.ind === side) return EX.t - EX.indSince >= dur;
  return EX.prevSide === side && signalShown(side) && EX.indLast[k] - EX.prevSince >= dur;
}
export function shJudge(side, from, until = from + LOOK_WIN.shAfter) {
  const H = EX.lookHist || { shL: [], shR: [] };
  const own = H[side < 0 ? 'shL' : 'shR'];
  const oth = H[side < 0 ? 'shR' : 'shL'];
  const W = LOOK_WIN;
  const fresh = (g) =>
    g[1] >= from - W.shBefore || (g[1] >= from - W.shRollBefore && odoAt(from) - g[2] <= W.shRollDist);
  let last = null;
  for (const g of own) if (g[0] <= until && g[1] >= from - 30) last = g;
  if (!last) {
    if (own.some((g) => g[0] > until && g[0] <= until + 3)) return 'late';
    return oth.some((g) => g[0] <= until && fresh(g)) ? 'wrong' : 'none';
  }
  return fresh(last) ? null : 'early';
}
export const shSerious = (r) => r === 'none' || r === 'wrong';
export const shText = (r) =>
  r === 'late'
    ? [
        ' (Schulterblick zu spät – erst nach Beginn des Fahrmanövers)',
        ' (shoulder check too late – only after the manoeuvre began)',
      ]
    : r === 'wrong'
      ? [' (Schulterblick zur falschen Seite)', ' (looked over the wrong shoulder)']
      : r === 'early'
        ? [
            ' (Schulterblick zu früh, nicht unmittelbar vor dem Fahrmanöver)',
            ' (shoulder check too early, not just before the manoeuvre)',
          ]
        : ['', ''];
export function tm(k, cond, dt) {
  const T = EX.timers;
  T[k] = cond ? (T[k] || 0) + dt : 0;
  return T[k];
}
const sideDe = (s) => (s < 0 ? 'links' : 'rechts');
const sideEn = (s) => (s < 0 ? 'left' : 'right');

export function vulnerableNear(r) {
  const P = EX.P;
  for (const w of TR.veh) if (w.type === 'bike' && hyp(w.x - P.x, w.z - P.z) < (r || 25)) return true;
  for (const p of TR.peds) if (hyp(p.x - P.x, p.z - P.z) < 20) return true;
  return false;
}

export function connFor(n, inE, outId, nextOut = null) {
  const list = n.connMap[inE.id] || [];
  const c = list.find((q) => q.out.id === outId && !q.far) || null;
  const f = nextOut && list.find((q) => q.far && q.out.id === outId);
  if (!f) return c;
  const far = f.out.na === n ? f.out.nb : f.out.na;
  const then = (far.connMap[f.out.id] || []).find((q) => q.out.id === nextOut);
  return then && then.turn === f.far ? f : c;
}
const afterStep = (st) => {
  const k = EX.plan.indexOf(st);
  return k >= 0 && EX.plan[k + 1] ? EX.plan[k + 1].out : null;
};
export function describe(n, inE, outId) {
  const c = connFor(n, inE, outId);
  if (!c || c.closed || c.bike || n.type === 'pass') return null;
  const part = ringPart(c);
  if (part === 'round') return null;
  if (outId === 'r1' || (MAP.role.abEntry && c.out.kind === 'ramp' && c.in.kind !== 'ramp'))
    return [
      'Bitte folgen Sie der Beschilderung zur Autobahn und fahren Sie auf.',
      'Follow the signs to the Autobahn and join it.',
      '↰',
    ];
  if (outId === 'n1' && n.type === 'roundabout')
    return [
      'Bitte folgen Sie im Kreisverkehr der Beschilderung Richtung Altdorf.',
      'At the roundabout, follow the signs for Altdorf.',
      '↻',
    ];
  if (n.bend && c.pturn === 'follow')
    return [
      'Bitte folgen Sie dem Verlauf der Vorfahrtstraße.',
      'Follow the course of the priority road.',
      c.turn === 'left' ? '↰' : '↱',
    ];
  if (n.type === 'roundabout') {
    const k = (((n.arms.indexOf(c.ai) - n.arms.indexOf(c.ao)) % n.arms.length) + n.arms.length) % n.arms.length;
    return exitDirection(k);
  }
  if (c.turn === 'straight') return null;
  const de = c.turn === 'left' ? 'links' : 'rechts';
  const en = c.turn;
  const ic = c.turn === 'left' ? '↰' : '↱';
  if (n.type === 'light')
    return ['Bitte biegen Sie an der Ampel nach ' + de + ' ab.', 'At the traffic lights, turn ' + en + '.', ic];
  if (!n.arms.some((o) => o !== c.ai && -(c.ai.d.x * o.d.x + c.ai.d.z * o.d.z) > 0.8))
    return ['Bitte biegen Sie am Ende der Straße nach ' + de + ' ab.', 'At the end of the road, turn ' + en + '.', ic];
  const typ = n.arms.length >= 4 ? 'Kreuzung' : 'Einmündung';
  return [
    'Bitte biegen Sie an der nächsten ' + typ + ' nach ' + de + ' ab.',
    'At the next junction, turn ' + en + '.',
    ic,
  ];
}
function exitDirection(k) {
  return [
    'Bitte verlassen Sie den Kreisverkehr an der ' + ['', 'erste', 'zweite', 'dritte', 'vierte'][k] + 'n Ausfahrt.',
    'At the roundabout, take the ' + ['', 'first', 'second', 'third', 'fourth'][k] + ' exit.',
    '↻' + k,
  ];
}
function ringDirection(at, inE) {
  const k = ringExit(EX.plan.slice(at), inE);
  return k >= 1 && k <= 4 ? exitDirection(k) : null;
}
function directionFor(at, n, inE) {
  const st = EX.plan[at];
  const c = connFor(n, inE, st.out);
  return ringDirection(at, inE) || (c && forkDirection(n, inE, c)) || describe(n, inE, st.out);
}
export const UNSAID = { said: false, said2: false, calledAt: null, laneAt: null };
function markSaid(at) {
  let k = at;
  const ringed = onRing(MAP.edges[EX.plan[k].out]);
  if (ringed) while (EX.plan[k + 1] && onRing(MAP.edges[EX.plan[k].out])) k++;
  for (const st of EX.plan.slice(at, k + 1)) Object.assign(st, { said: true, said2: ringed, calledAt: EX.t });
  return EX.plan[k];
}
const FORK = { apart: 0.35, straight: 0.17 };
const otherStraights = (n, inE, c) =>
  (n.connMap[inE.id] || []).filter(
    (q) => q !== c && q.out !== c?.out && !q.bike && !q.closed && !q.far && q.turn === 'straight',
  );
const forksFurther = (n, inE, c, side) =>
  otherStraights(n, inE, c).some((q) => wrapPi(headingAlong(q) - headingAlong(c)) * side > 0);
export function forkSide(n, inE, c) {
  if (!MAP.info.city || n.type === 'pass' || c?.turn !== 'straight' || ringPart(c)) return 0;
  const others = otherStraights(n, inE, c);
  if (!others.length) return 0;
  const mine = headingAlong(c);
  const theirs = others.map((q) => headingAlong(q));
  const gaps = theirs.map((h) => wrapPi(mine - h));
  if (Math.max(...gaps.map(Math.abs)) < FORK.apart) return 0;
  const goesStraight =
    Math.abs(mine) < FORK.straight && theirs.every((h) => Math.abs(h) > Math.abs(mine) + FORK.straight);
  const roadBendsAway = n.prio.includes(inE.id) && others.some((q) => n.prio.includes(q.out.id));
  if (goesStraight && !roadBendsAway) return 0;
  return gaps.every((g) => g > 0) ? 1 : gaps.every((g) => g < 0) ? -1 : 0;
}
export const keepSide = (side) => [
  'Bitte halten Sie sich an der nächsten Gabelung ' + sideDe(side) + '.',
  'At the next fork, keep ' + sideEn(side) + '.',
  side < 0 ? '↰' : '↱',
];
function forkDirection(n, inE, c) {
  const side = forkSide(n, inE, c);
  return side ? keepSide(side) : null;
}
export function followingDirection(direction) {
  const [de, en] = direction;
  return [de.replace(/^Bitte /, 'Danach '), 'Then ' + en[0].toLowerCase() + en.slice(1)];
}
const fastRoad = (e) => e.kind === 'ramp' || e.kind === 'motorway';
function findPath(e0, idx0, goal, streets) {
  const q = [{ e: e0, idx: idx0, path: [] }];
  const seen = new Set([e0.id + idx0]);
  while (q.length) {
    const s = q.shift();
    const n = endNode(s.e, s.idx);
    if (goal(s.e, n)) return s.path;
    if (s.path.length >= (MAP.info.city ? 40 : 16)) continue;
    const push = (e, idx, step) => {
      const k = e.id + idx;
      if (!seen.has(k)) {
        seen.add(k);
        q.push({ e, idx, path: s.path.concat([step]) });
      }
    };
    if (n.type === 'portal' && MAP.info.city) continue;
    if (n.type === 'portal' || n.type === 'deadend') push(s.e, 1 - s.idx, { node: n.id, out: s.e.id, uturn: true });
    else if (n.id === abStepOf().node && (!MAP.role.abEntry || s.e.id === MAP.role.abEntryRamp)) {
      const exitRamp = MAP.edges[abStepOf().out];
      if (exitRamp) push(exitRamp, 0, abStepOf());
    } else
      for (const c of n.connMap[s.e.id] || [])
        if (!c.closed && !(streets && fastRoad(c.out))) push(c.out, c.outIdx, { node: n.id, out: c.out.id });
  }
  return null;
}
const openConn = (n, inE, outId) => {
  const c = connFor(n, inE, outId);
  return !!c && !c.closed;
};
export function reroute(e, idx, avoid) {
  if (EX.mode !== 'exam' || openDrive()) {
    EX.plan = [];
    EX.aheadOf = null;
    return;
  }
  EX.astray = true;
  if (!EX.plan.length && !EX.task && MAP.info.city && EX.back) EX.plan = EX.back.plan.map((st) => ({ ...st }));
  let best = null;
  for (let k = 0; k < Math.min(EX.plan.length, 8); k++) {
    const st = EX.plan[k];
    if (!st.ab && !st.uturn) {
      const there = (pe, n) => n.id === st.node && pe.id !== st.out && openConn(n, pe, st.out);
      const path = (MAP.info.city && findPath(e, idx, there, true)) || findPath(e, idx, there);
      if (path) {
        const back = avoid && (st.node === avoid || path.some((q) => q.node === avoid));
        const cost = path.length + k * 1.5 + (back ? (EX.missN && EX.missN[avoid] >= 2 ? 1000 : 6) : 0);
        if (!best || cost < best.cost) best = { cost, plan: path.concat(EX.plan.slice(k)) };
      }
    }
    if (st.task) break;
  }
  EX.plan = best ? best.plan : MAP.info.city && MAP.route.length ? EX.plan : [];
  for (const step of EX.plan) Object.assign(step, UNSAID);
}
function routeOnExit(n, inE, outE, quiet) {
  if (halting() || (EX.task && EX.task.corner)) return;
  const st = EX.plan[0];
  if (!st) {
    keepBack(n, outE);
    return;
  }
  if (st.node === n.id && st.out === outE.id) {
    EX.astray = false;
    EX.plan.shift();
    keepBack(n, outE);
    if (st.task === 'gb') EX.task = { type: 'gb', st: 0, t: EX.t, edge: outE.id };
    if (st.task === 'turn' || st.task === 'rev') startCornerTask(st.task, st.site);
    if (st.task === 'box') startBox(outE);
    if (st.second) st.second = false;
    if (st.task === 'last') {
      EX.task = { type: 'park', prev: inE, moves: 0, lastDir: 0, revT: null, stillT: 0, t: EX.t };
      EX.seen.park = true;
      exSay(
        'Bitte parken Sie rückwärts in die Parklücke zwischen den beiden Fahrzeugen auf der rechten Seite ein.',
        'Please reverse into the parking space between the two cars on the right.',
        'P',
      );
    }
    return;
  }
  if (st.ab && MAP.info.city) return;
  const missed = st.node === n.id && EX.mode === 'exam' && !st.ab && !quiet;
  if (missed) {
    EX.missN = EX.missN || {};
    EX.missN[n.id] = (EX.missN[n.id] || 0) + 1;
    EX.wrongTurns = (EX.wrongTurns || 0) + 1;
    EX.calmT = EX.t;
    exFault(
      'nav',
      0,
      'VB',
      'Hinweis: anders gefahren als angesagt – kein Fehler, solange sicher gefahren wird',
      'Note: not the announced direction – no fault as long as it is driven safely',
      1,
    );
  }
  reroute(outE, outE.na === n ? 0 : 1, st.node === n.id ? n.id : null);
  if (missed && (EX.plan[0] || openDrive())) {
    if (EX.plan[0]?.uturn)
      exSay(
        'Kein Problem. Bitte fahren Sie geradeaus weiter, am Ende der Strecke wenden wir.',
        'No problem. Please drive straight on; we will turn round at the end of the road.',
        '›',
      );
    else
      exSay(
        'Kein Problem, wir fahren anders weiter. Ich sage Ihnen den Weg an.',
        'No problem, we will take another way. I will tell you where to go.',
        '›',
      );
  }
}
const AHEAD = { metres: 400, steps: 8, turns: 0.6 };
const tasksLeft = () => (EX.plan.length ? EX.plan : EX.back?.plan || []).some((st) => st.task);
function openDrive() {
  if (EX.mode !== 'free' && EX.mode !== 'exam') return false;
  if (EX.mode === 'free' || !MAP.route.length) return true;
  return !!MAP.info.openExam && !tasksLeft();
}
function ringWays(c) {
  const ways = [];
  const from = c.in.na === c.node ? c.in.nb : c.in.na;
  const path = [c];
  for (let at = c; at;) {
    const list = waysOn(MAP, at.out, at.outIdx);
    for (const q of list)
      if (!onRing(q.out) && q.out !== c.in && endNode(q.out, q.outIdx) !== from) ways.push([...path, q]);
    at = list.find((q) => onRing(q.out) && !path.some((p) => p.out === q.out));
    if (at) path.push(at);
  }
  return ways;
}
const calmWays = (ways, e, idx, runUp) =>
  ways.filter((c) => {
    const lanes = laneTask(e, idx, c);
    return !lanes || !hurried(lanes, e.limit, runUp);
  });
function chooseWay(e, idx, runUp) {
  const n = endNode(e, idx);
  const ways = waysOn(MAP, e, idx);
  const calm = calmWays(ways, e, idx, runUp);
  const list = calm.length ? calm : ways;
  const ramp = MAP.role.abEntry && (n.connMap?.[e.id] || []).find((c) => c.out.id === entryRampId() && !c.closed);
  if (ramp) list.push(ramp);
  if (!list.length) return [];
  const turns = list.filter((c) => c.turn !== 'straight');
  const c = turns.length && RNG() < AHEAD.turns ? pick(turns) : pick(list);
  const exits = ringPart(c) === 'enter' ? ringWays(c) : [];
  return exits.length ? pick(exits) : [c];
}
function planAhead() {
  const P = EX.P;
  if (!P.apNode || P.jx || EX.task) return;
  const here = P.e.id + '|' + P.dir;
  if (EX.plan.length && EX.aheadOf === here) return;
  if (EX.plan.some((st) => st.ab || st.uturn)) return;
  EX.aheadOf = here;
  let e = P.e;
  let idx = P.dir;
  let metres = 0;
  let runUp = Infinity;
  const follow = (out, next, c) => {
    runUp = c && bends(c) ? 0 : runUp + e.core.len + (c?.poly.len || 0);
    e = out;
    idx = next;
    metres += out.len;
  };
  for (const st of EX.plan)
    follow(MAP.edges[st.out], MAP.edges[st.out].na.id === st.node ? 0 : 1, connFor(MAP.nodes[st.node], e, st.out));
  while (metres < AHEAD.metres && EX.plan.length < AHEAD.steps) {
    const way = chooseWay(e, idx, runUp + e.core.len);
    if (!way.length) return;
    for (const c of way) {
      EX.plan.push({ node: c.node.id, out: c.out.id });
      follow(c.out, c.outIdx, c);
    }
    if (MAP.role.abEntry && e.id === entryRampId()) {
      EX.plan.push(abStepOf());
      return;
    }
  }
}

export function nextPossibleTurn(turn) {
  const left = turn === 'left';
  return [
    'Bitte biegen Sie bei der nächsten Möglichkeit ' + (left ? 'links' : 'rechts') + ' ab.',
    'Take the next available ' + turn + ' turn.',
    left ? '↰' : '↱',
  ];
}

const REPEAT_S = 4;
const straightAhead = (n) => [
  'Bitte fahren Sie an der nächsten ' + (n.arms.length >= 4 ? 'Kreuzung' : 'Einmündung') + ' geradeaus.',
  'At the next junction, go straight on.',
  '↑',
];
const together = (first, then) => {
  const [de, en] = followingDirection(then);
  return [first[0] + ' ' + de, first[1] + ' ' + en, first[2]];
};
const offers = (n, e, turn) => n.connMap[e.id].some((q) => !q.closed && !q.bike && q.turn === turn);
function* plannedWays(from) {
  let e = from;
  for (const [k, st] of EX.plan.entries()) {
    const n = MAP.nodes[st.node];
    const c = n && connFor(n, e, st.out, EX.plan[k + 1]?.out);
    if (!c) return;
    yield { c, st };
    e = c.out;
  }
}
function calledSide(from) {
  const passed = [];
  for (const { c, st } of plannedWays(from)) {
    const turn = signalSide(c);
    const side = turn || forkSide(c.node, c.in, c);
    const early = !!turn && passed.some((p) => offers(p.node, p.in, sideEn(turn)));
    if (side) return st.calledAt == null || early ? 0 : side;
    if (ringPart(c) || c.node.type === 'roundabout') return 0;
    passed.push(c);
  }
  return 0;
}
const fitsCall = (side, from) => side === EX.laneWish?.side || side === calledSide(from);
function askedAhead({ jx, e }) {
  const from = jx?.inEdge || e;
  const side = from && ((jx ? jx.asked : EX.laneWish?.side) || calledSide(from));
  if (!side) return null;
  const straightOn = [];
  for (const { c } of plannedWays(from)) {
    if (signalSide(c)) break;
    straightOn.push(c.node);
  }
  return { side, straightOn };
}
const showsRoad = (n, e, turn) => {
  const { d } = n.armOf[e.id];
  const side = turn === 'right' ? 1 : -1;
  return n.arms.some((o) => o.e !== e && (o.d.x * d.z - o.d.z * d.x) * side > 0.5);
};
const STRAIGHT = straightAhead({ arms: [] });
const callDue = (step, words) => {
  const { apDist, dir, e } = EX.P;
  return apDist <= callDistance(e, dir, step, words || STRAIGHT, EX.pace);
};
const timeTo = (metres) => secondsTo(metres, EX.pace, EX.P.e.limit);

function nextAction(st, current, passed, reach = null) {
  let c = current;
  let metres = 0;
  if (st.task) return null;
  for (let k = EX.plan.indexOf(st) + 1; ; k++) {
    const next = EX.plan[k];
    const edge = c.out;
    if (!next || next.ab || next.uturn || next.said) return null;
    const n = MAP.nodes[next.node];
    if (!n || n.type === 'roundabout' || n.bend || trapWaits(next, edge.id)) return null;
    metres += edge.core.len + c.poly.len;
    const dir = c.outIdx;
    c = connFor(n, edge, next.out);
    if (!c || c.closed || c.bike) return null;
    if (c.out.kind === 'ramp' && edge.kind !== 'ramp' && passed.length) return null;
    const direction = n.type === 'pass' ? null : directionFor(k, n, edge);
    const after = metres - current.poly.len;
    const lead = callDistance(edge, dir, next, direction || STRAIGHT);
    if (reach ? metres > reach : after > lead + usualMetres(edge, CALL.settle)) return null;
    if (direction) {
      const turn = { '↰': 'left', '↱': 'right' }[direction[2]];
      const fork = forkSide(n, edge, c);
      const mistaken = ([at, from, way]) => (fork ? forksFurther(at, from, way, fork) : offers(at, from, turn));
      const early = turn ? passed.filter(mistaken) : [];
      const clear = turn && !fork && passed.length && !mistaken(passed.at(-1)) ? nextPossibleTurn(turn) : direction;
      const shut = !!turn && !fork && passed.some(([at, from]) => showsRoad(at, from, turn));
      return { k, metres, after, lead, conn: c, direction: clear, early, shut, both: false };
    }
    if (next.task) return null;
    if (n.type !== 'pass') passed.push([n, edge, c]);
  }
}
function previewTurn(st, current, reach) {
  const P = EX.P;
  const here = P.apNode;
  if ((here.type !== 'pass' && current.turn !== 'straight') || ringPart(current)) return null;
  const a = nextAction(st, current, here.type === 'pass' ? [] : [[here, P.e, current]], reach);
  if (!a) return null;
  if (!a.early.length) return a.shut && !reach && timeTo(a.after) > CALL.urgent + CALL.settle ? null : a;
  if (!MAP.info.city || a.early.length > 1 || a.early[0][0] !== here) return null;
  if (!urgentAfterJunction(a.after, current.out.limit, a.direction)) return null;
  return { ...a, direction: together(straightAhead(here), a.direction), both: true };
}
const turnOf = (need) => need.k + (need.c.far ? 1 : 0);
const goesStraight = (c) => c.turn === 'straight' && !c.far;
function followUp(st, current, need) {
  if (!MAP.info.city) return null;
  const a = nextAction(st, current, []);
  const near = a && !a.early.length && urgentAfterJunction(a.after, current.out.limit, a.direction) ? a : null;
  if (!need || need.turn < 0 || EX.plan[need.turn] !== st || !hurriedAfterTurn(need)) return near;
  const straight = goesStraight(need.c);
  if (!need.outer && !straight) return near;
  const action = nextAction(st, current, [], LANE_CALL.together);
  const named = action && !action.early.length && action.k === turnOf(need) ? action : null;
  return {
    k: named ? named.k : 0,
    lane: EX.plan[need.k],
    direction: laneAfterTurn(need, named?.direction, straight && !named),
  };
}

function wayAhead() {
  const P = EX.P;
  const way = [];
  let e = P.e;
  let idx = P.dir;
  let metres = P.apDist;
  for (let k = 0; k < EX.plan.length && metres < AHEAD.metres; k++) {
    const st = EX.plan[k];
    const n = endNode(e, idx);
    if (st.ab || st.uturn || st.back || st.node !== n.id) break;
    const c = connFor(n, e, st.out, EX.plan[k + 1]?.out);
    if (!c || c.closed || c.bike) break;
    way.push({ c, metres });
    if (st.task) break;
    e = c.out;
    idx = c.outIdx;
    metres += c.poly.len + e.core.len;
  }
  return way;
}
function laneDue(need, st, current) {
  const P = EX.P;
  const step = need && need.turn < 0 ? EX.plan[need.k] : null;
  if (!step || step.laneFixed || step.laneAt != null || EX.dist <= 3) return null;
  const left = timeTo(need.room);
  const near = need.room <= LANE_CALL.near * need.changes;
  if (step.calledAt != null) {
    const helped = SIM.help && P.ind !== need.side && (near || left <= LANE_CALL.help);
    return helped ? { step, words: laneSentence(need, false) } : null;
  }
  const words = laneSentence(need, false);
  if (left > spokenSeconds(words) + unhurriedSeconds(need.changes) && !near) return null;
  const between = P.apNode.type === 'pass' ? [] : [[P.apNode, P.e, current]];
  const turn = turnOf(need);
  const action = turn ? nextAction(st, current, between, Infinity) : null;
  const direction = turn
    ? action?.k === turn && !action.early.length
      ? action.direction
      : null
    : directionFor(0, P.apNode, P.e);
  if (direction && need.changes === 1 && need.c.in.turns?.[need.c.inIdx] && left >= LANE_CALL.easy)
    return { turn: true };
  const both = !!direction && timeTo(need.metres) <= spokenSeconds(direction) + CALL.after + LANE_CALL.withTurn;
  return { step, words: laneSentence(need, !direction && goesStraight(need.c)), both };
}
const stillTalking = () => !!EX.said && EX.t - EX.said.t < spokenSeconds([EX.said.de, EX.said.en]) + CALL.settle;
const resting = (metres) =>
  timeTo(metres) > CALL.urgent && ((EX.leftAt != null && EX.t - EX.leftAt < CALL.settle) || stillTalking());

const KEEP_ON = { after: 75, again: 150, clear: 25, merged: 150, speed: ms(20) };
function clearAhead(st, current) {
  const far = usualMetres(EX.P.e, KEEP_ON.clear);
  let edge = EX.P.e;
  let metres = EX.P.apDist;
  let c = current;
  for (let k = EX.plan.indexOf(st); metres <= far; k++) {
    const step = EX.plan[k];
    if (!step || step.ab || step.uturn || step.task || trapWaits(step, edge.id)) return false;
    const n = MAP.nodes[step.node];
    c = k ? connFor(n, edge, step.out) : c;
    if (!c || c.closed || directionFor(k, n, edge) || laneTask(edge, c.inIdx, c)) return false;
    edge = c.out;
    metres += c.poly.len + edge.core.len;
  }
  return true;
}
function clearMotorway() {
  if (typeof EX.ab.zone !== 'number' || EX.ab.exitSaid) return false;
  const { s } = CW.local(EX.P.x, EX.P.z);
  return s > entryEnd() + KEEP_ON.merged && s + EX.P.v * KEEP_ON.clear < CW.exitCall;
}
function keepsOn() {
  if (EX.mode !== 'exam' || EX.task || EX.P.v < KEEP_ON.speed || calmStart()) return false;
  if (!EX.said) return false;
  const silence = EX.said.keepsOn ? KEEP_ON.again : KEEP_ON.after;
  return EX.t - EX.said.t >= silence;
}
function sayKeepOn() {
  exSay('Wir fahren hier weiter.', 'We carry on from here.', '');
  EX.said.keepsOn = true;
}

function routeStep(dt) {
  const P = EX.P;
  EX.laneWish = null;
  if (MAP.info.city) P.wantOut = EX.plan[0] ? EX.plan[0].node + '>' + EX.plan[0].out : null;
  const directed = openDrive() && !EX.roam;
  if (MAP.info.city && directed) planAhead();
  else if (directed && !EX.plan.length && P.apNode && !P.jx) {
    let list = (P.apNode.connMap[P.e.id] || []).filter(
      (c) => !/portal|deadend/.test(endNode(c.out, c.outIdx).type) && !c.out.vb && !c.closed,
    );
    if (!list.length) list = (P.apNode.connMap[P.e.id] || []).filter((c) => !c.closed);
    if (list.length) {
      const turns = list.filter((c) => c.turn !== 'straight');
      const c = turns.length && RNG() < 0.6 ? pick(turns) : pick(list);
      EX.plan = [{ node: P.apNode.id, out: c.out.id }];
      if (c.out.id === entryRampId()) EX.plan.push(abStepOf());
    }
  }
  if (halting() || manoeuvring()) {
    tm('mis', false, dt);
    return;
  }
  const onExitRamp = P.e?.id === abStepOf().out && EX.ab.zone == null && !P.jx;
  if (EX.plan[0]?.ab && onExitRamp) {
    EX.plan.shift();
    EX.ab.exitSaid = false;
    if (MAP.info.city) EX.ab.turn = true;
  }
  if (EX.ab.turn && P.e && !P.jx && !(P.e.id === MAP.role.exitRamp && P.es < 40)) {
    EX.ab.turn = false;
    turnBack();
  }
  if (MAP.info.city && !openDrive() && !EX.plan.length && !EX.task && EX.back && P.e && !P.jx) {
    if (tm('replan', P.v > 1, dt) > 3) {
      tm('replan', false, dt);
      reroute(P.e, P.dir);
    }
  }
  const st = EX.plan[0];
  if (!st || st.ab || P.jx || !P.apNode) {
    tm('mis', false, dt);
    if (st?.ab && keepsOn() && clearMotorway()) sayKeepOn();
    return;
  }
  if (P.apNode.id !== st.node && !st.uturn) {
    if (tm('mis', P.v > 1, dt) > 2.5) {
      tm('mis', false, dt);
      reroute(P.e, P.dir);
    }
    return;
  }
  tm('mis', false, dt);
  if (EX.task?.type === 'gb') return;
  if (laneAdvice(st)) return;
  const need = laneNeed({ v: P.v, lane: P.ln || 0 }, wayAhead());
  const wrongLane = need && need.turn < 0 ? EX.plan[need.k] : null;
  if (wrongLane && (wrongLane.calledAt != null || wrongLane.laneAt != null))
    EX.laneWish = { side: need.side, step: wrongLane };
  if (st.calledAt != null && !st.said2 && wrongLane !== st && P.apDist <= Math.max(35, P.v * 3)) {
    const c = connFor(P.apNode, P.e, st.out);
    const side = signalSide(c);
    if (side) {
      if (P.ind === side) st.said2 = true;
      else if (EX.t - st.calledAt >= 5 && !stillTalking()) {
        st.said2 = true;
        const reminder =
          st.out === 'r1'
            ? [
                'Hier bitte ' + sideDe(side) + ' auf die Autobahn.',
                'Here, ' + sideEn(side) + ' onto the Autobahn.',
                side < 0 ? '↰' : '↱',
              ]
            : directionFor(0, P.apNode, P.e);
        if (reminder) sayRouteDirection(st, reminder);
      }
    }
  }
  const current = connFor(P.apNode, P.e, st.out);
  if (!current || current.closed || current.bike) return;
  const lane = need && !resting(need.room) ? laneDue(need, st, current) : null;
  if (lane?.words && !lane.both) {
    lane.step.laneAt = EX.t;
    sayLane(lane.step, lane.words);
    return;
  }
  let d = st.said ? null : directionFor(0, P.apNode, P.e);
  if (!st.said && EX.dist > 3 && (onExitRamp || lane || (callDue(st, d) && !resting(P.apDist)))) {
    const missed = EX.missN[P.apNode.id];
    const preview = !d && !missed && previewTurn(st, current, lane ? Infinity : null);
    if (preview && !lane && !preview.both && P.apDist > Math.max(15, preview.lead - preview.metres)) return;
    st.said = true;
    if (lane?.both) lane.step.laneAt = EX.t;
    const withLane = (words) => (lane?.both ? together(lane.words, words) : words);
    const sign = trapNow(P.apNode, P.e, st);
    if (sign) {
      EX.trap = { ...sign, node: P.apNode.id, inE: P.e.id, out: st.out, t: EX.t, exitT: null };
    }
    if (preview) {
      const until = markSaid(preview.k);
      const then = !preview.both && !lane?.both && followUp(until, preview.conn, null);
      sayRouteDirection(until, then ? withFollowUp(preview.direction, then) : withLane(preview.direction));
      Object.assign(EX.said, { at: EX.plan[preview.k], preview: { k: preview.k, distance: preview.metres } });
      return;
    }
    if (!d && (sign || missed) && P.apNode.type !== 'pass' && current.turn === 'straight') {
      d = straightAhead(P.apNode);
    }
    if (d) {
      const until = markSaid(0);
      const then = until === st && !sign && !lane?.both && followUp(st, current, need);
      sayRouteDirection(until, then ? withFollowUp(d, then) : withLane(d));
      EX.said.at = st;
    }
  } else if (keepsOn() && clearAhead(st, current)) {
    sayKeepOn();
  } else if (st.said && EX.t - st.calledAt > REPEAT_S && callDue(st)) {
    const turns = signalSide(current) || forkSide(P.apNode, P.e, current);
    const first = turns && directionFor(0, P.apNode, P.e);
    const then = first && followUp(st, current, need);
    if (!then || then.lane?.laneAt != null) return;
    sayRouteDirection(st, withFollowUp(first, then));
  }
}
function withFollowUp(first, then) {
  if (then.k) markSaid(then.k);
  if (!then.lane) return together(first, then.direction);
  then.lane.laneAt = EX.t;
  return [first[0] + ' ' + then.direction[0], first[1] + ' ' + then.direction[1], first[2]];
}
function sayLane(step, words) {
  sayRouteDirection(step, words);
  EX.said.lane = true;
}

function sayRouteDirection(st, d) {
  exSay(d[0], d[1], SIM.mode === 'exam' ? '' : d[2]);
  EX.said.until = st;
}

function trapWaits(step, inId) {
  if (EX.mode !== 'exam') return false;
  const key = step.node + '|' + inId;
  return !!closuresOf(MAP).traps[key] && !EX.trapBook.used[key];
}
function trapNow(n, inE, st) {
  const book = EX.trapBook;
  const options = trapOptions(n, inE, st.out);
  if (!options.length) return null;
  if (EX.mode === 'exam') {
    const key = n.id + '|' + inE.id;
    const closure = closuresOf(MAP).traps[key];
    if (!closure || book.used[key]) return null;
    book.used[key] = true;
    return options.find((o) => o.edge === closure.edge) || null;
  }
  if (RUN.mode === 'place' || RUN.now || EX.t < EX.hazardCoolT) return null;
  if (!book.dice) book.dice = freeTrapDice(MAP.seed || 0);
  if (book.dice() >= TRAPS.free) return null;
  EX.hazardCoolT = EX.t + HAZARD_REST;
  return options[Math.floor(book.dice() * options.length)];
}
function trapJunction(n, inE) {
  const T = EX.trap;
  return !!T && T.exitT == null && T.node === n.id && T.inE === inE.id;
}
function trapExit(n, inE, outE) {
  const T = EX.trap;
  if (!trapJunction(n, inE)) return null;
  T.exitT = EX.t;
  T.result = outE.id === T.edge ? 'entered' : 'obeyed';
  T.plan = EX.plan.slice();
  EX.seen.signTrap = true;
  busEmit('signTrap', { sign: T.kind, result: T.result });
  return T;
}
function trapAfterExit(T, outE) {
  if (T.result === 'entered') {
    if (T.kind === 'noentry' || T.kind === 'oneway') {
      T.recover = true;
      exSay(TRAP_TURN_ROUND[0], TRAP_TURN_ROUND[1], SIM.mode === 'exam' ? '' : '↶');
    }
    return;
  }
  exPraise('trapok', 'Verkehrszeichen beachtet', 'Followed the traffic sign', 5);
  if (EX.plan[0] && EX.said?.until === EX.plan[0] && outE.id === T.out) return;
  const say = trapConfirm(T, outE.id !== T.out ? 'new' : T.planTurn === 'straight' ? 'straight' : 'on');
  exSay(say[0], say[1], SIM.mode === 'exam' ? '' : '›');
}
function junctionWaitReason(n) {
  const P = EX.P;
  if (EX.lead && EX.leadGap < 25) return 'lead';
  if (TR.peds.some((p) => (p.onRoad || p.state === 'cross') && hyp(p.x - P.x, p.z - P.z) < 25)) return 'pedestrian';
  const inE = P.jx ? P.jx.inEdge : P.e;
  if (!inE) return null;
  const open = (n.connMap[inE.id] || []).filter((c) => !c.bike && !c.closed);
  const conns = P.conn && open.includes(P.conn) ? [P.conn] : open;
  const probe = { v: P.v, stopped: true, stopT: 0, waitT: 0, id: 0, isGhost: true, aggr: false, tookPrio: false };
  for (const c of conns) {
    const wait = mustWait(probe, n, c, P.jx ? 0 : Math.max(0, P.apDist), 0);
    if (wait) return wait === 1 ? 'rule' : 'traffic';
  }
  return null;
}
function trapWatch(dt) {
  const T = EX.trap;
  const P = EX.P;
  if (!T) return;
  if (T.exitT != null) {
    if (!T.recover) {
      if (EX.t - T.exitT > 2) EX.trap = null;
    } else if (!EX.plan.length && P.e && P.e.id === T.edge && !P.jx && P.fwd > 0.3) {
      EX.plan = T.plan;
      reroute(P.e, 0);
      EX.trap = null;
    } else if (EX.t - T.exitT > 240) EX.trap = null;
    return;
  }
  const n = MAP.nodes[T.node];
  const coming = P.jx ? P.jx.node === n : P.apNode === n && !!P.e && P.e.id === T.inE;
  if (!coming) {
    tm('trapstop', false, dt);
    tm('trapbrake', false, dt);
    if (EX.t - T.t > 90) EX.trap = null;
    return;
  }
  const stopped = !!P.jx && P.v < 0.3;
  const braking = P.acc < -6.5 && P.v > 1 && EX.leadGap > 25 && (!!P.jx || P.apDist < 50);
  const reason = stopped || braking ? junctionWaitReason(n) : null;
  if (tm('trapstop', stopped && !reason, dt) > 3) exFault('trapstop', 1, 'GA', TRAP_STOP[0], TRAP_STOP[1], 30);
  const hard = braking && !reason;
  if (tm('trapbrake', hard, dt) > 0.3) exFault('trapbrake', 1, 'VB', TRAP_BRAKE[0], TRAP_BRAKE[1], 30);
}

function laneLamp(n, P) {
  const lamps = lampsOfLane(n, P.e, P.e.turns?.[P.dir]?.[P.ln]);
  return lamps.length > 1 && P.apConn ? lampTurn(P.apConn) : lamps[0] || 'straight';
}
const isRed = (state) => /^r/.test(state);
const lampTurn = (c) => ((c.sigTurn ? c.sigTurn === 'left' : leftish(c)) ? 'left' : 'straight');
const letterOf = (c) => (leftish(c) ? 'L' : c.turn === 'right' ? 'R' : 'S');
function lampsOfLane(n, e, letters) {
  const open = (n.connMap[e.id] || []).filter((c) => !c.bike && !c.closed);
  const allowed = letters ? open.filter((c) => c.sigTurn || letters.includes(letterOf(c))) : open;
  return [...new Set((allowed.length ? allowed : open).map(lampTurn))];
}
export function hasRightArm(n, arm) {
  for (const o of n.arms) if (o !== arm && o.canIn && o.d.x * arm.d.z - o.d.z * arm.d.x > 0.5) return true;
  return false;
}
function onEnter(ev) {
  const P = EX.P;
  const n = ev.node;
  const e = ev.inEdge;
  const jx = ev.jx;
  const arm = n.armOf[e.id];
  jx.aggr = TR.veh.some((w) => w.tookPrio && w.aggr && (w.jn === n || (w.apNode === n && w.apDist < 6)));
  jx.ring = new Set(TR.veh.filter((w) => w.jn === n).map((w) => w.id));
  jx.nF = hardFaults();
  jx.tE = EX.t;
  EX.lastEnterT = EX.t;
  jx.ind = P.ind;
  jx.indDur = P.ind ? EX.t - EX.indSince : 0;
  const inLane = e.lane[arm.inIdx];
  const mouth = inLane ? inLane.at(inLane.len) : { dx: -arm.d.x, dz: -arm.d.z };
  jx.h0 = Math.atan2(mouth.dz, mouth.dx);
  jx.turnT = null;
  const atLane = EX.lnAt && EX.lnAt.node === n ? EX.lnAt : null;
  jx.ln = atLane ? atLane.ln : 0;
  jx.lnN = atLane ? atLane.n : 1;
  const spec = e.turns && e.turns[arm.inIdx];
  jx.spec = spec && spec.length === jx.lnN ? spec : null;
  jx.letters = jx.spec ? spec[jx.ln] : null;
  jx.indRun = P.ind ? EX.dist - odoAt(EX.indSince) : 0;
  const step = EX.plan[0]?.node === n.id ? EX.plan[0] : null;
  const called = step?.calledAt ?? -Infinity;
  jx.lateCall = EX.t - called < IND_TIME.called;
  jx.noTime = EX.t - called < IND_TIME.missed;
  jx.unfairOut = step?.unfairOut;
  jx.asked = EX.laneWish?.side;
  jx.fair = { t: EX.t - EX.turnExitT, run: EX.dist - odoAt(EX.turnExitT) };
  jx.prep = EX.prep && EX.prep.node === n && EX.prep.e === e ? EX.prep : null;
  EX.prep = null;
  if (n.type === 'pass' || !arm.canIn) return;
  const v = kmh(P.v);
  if (n.type === 'light') {
    const line = EX.line?.node === n && EX.line.edge === e ? EX.line : null;
    jx.line = line;
    const time = line && !line.stopped ? line.time : TR.time;
    const ownLane = !!e.tl[n === e.nb ? 0 : 1];
    const lamps = ownLane ? [] : lampsOfLane(n, e, jx.letters);
    const leftLane = line?.left ?? ((EX.tlAt && EX.tlAt.node === n && EX.tlAt.v) || jx.letters === 'L');
    const tl = lamps.length === 1 ? lamps[0] === 'left' : leftLane;
    jx.lane = ownLane ? (tl ? 'L' : 'T') : null;
    const shown = { left: sigState(n, e.id, time, 'left'), straight: sigState(n, e.id, time, 'straight') };
    const differ = isRed(shown.left) !== isRed(shown.straight);
    if (!ownLane && differ && (lamps.length > 1 || !isRed(shown[lamps[0]]))) jx.lamps = shown;
    const st = sigState(n, e.id, time, tl ? 'left' : 'straight');
    const other = jx.lane ? sigState(n, e.id, time, tl ? 'straight' : 'left') : null;
    if (jx.lane) jx.sigOther = { turn: tl ? 'straight' : 'left', st: other };
    const stR = n.rarr && n.rarr.includes(e.id) ? sigState(n, e.id, time, 'right') : null;
    if ((st === 'r' || st === 'ry') && (stR === 'g' || stR === 'y')) jx.rarr = true;
    else if ((st === 'r' || st === 'ry') && n.gp === e.id) jx.gp = { stopped: EX.gpStop === n };
    else if ((st === 'r' || st === 'ry') && !jx.lamps)
      exFault(
        'red',
        3,
        'VB',
        other === 'g'
          ? 'Nichtbeachten des Rotlichts: bei rotem Pfeil gefahren (Grün galt nur für den Nachbarfahrstreifen)'
          : 'Nichtbeachten des Rotlichts der Lichtzeichenanlage',
        other === 'g' ? 'Drove on a red arrow (the green was for the other lane)' : 'Ran a red light',
        5,
      );
    else if (st === 'y' && line?.could && !line.stopped)
      exFault(
        'yellow',
        2,
        'VB',
        'Nichtbeachten des Gelblichts: Einfahren, obwohl gefahrloses Anhalten möglich war',
        'Entered on amber although stopping was possible',
        5,
      );
  }
  if (n.stop.includes(e.id) && EX.stopFlag !== n)
    exFault(
      'stop',
      3,
      'VB',
      'Nichtbeachten des Vorschriftzeichens „Halt. Vorfahrt gewähren“: nicht an der Haltlinie angehalten',
      'Stop sign: no full stop at the line',
      5,
    );
  if (n.stop.includes(e.id) && EX.stopFlag === n && !EX.approach?.overrun)
    exPraise('stopok', 'Am Stoppschild vollständig angehalten', 'Came to a full stop at the stop sign', 5);
  EX.stopFlag = null;
  if (n.type === 'rvl' && hasRightArm(n, arm)) {
    if (v > 33)
      exFault(
        'rvlfast',
        2,
        'GA',
        'Nicht angepasste Geschwindigkeit: viel zu schnell in eine Kreuzung mit „rechts vor links“ eingefahren',
        'Far too fast into a priority-to-the-right junction',
        4,
      );
    else if (v > 23)
      exFault(
        'rvlfast',
        1,
        'GA',
        'Nicht angepasste Geschwindigkeit beim Heranfahren an „rechts vor links“',
        'Too fast approaching a priority-to-the-right junction',
        4,
      );
  } else if (n.type === 'prio' && !n.prio.includes(e.id) && !n.stop.includes(e.id) && v > 28 && !fastMerge(n, e)) {
    if (n.arms.some((a) => onRing(a.e))) ringSpeedFault();
    else
      exFault(
        'yieldfast',
        1,
        'GA',
        'Nicht angepasste Geschwindigkeit beim Heranfahren an die Vorfahrtstraße',
        'Too fast approaching the priority road',
        4,
      );
  } else if (n.type === 'roundabout') {
    if (v > 32) ringSpeedFault();
    if (P.ind !== 0) ringSignalFault();
  }
}
function ringSpeedFault() {
  exFault(
    'rbfast',
    1,
    'GA',
    'Nicht angepasste Geschwindigkeit beim Einfahren in den Kreisverkehr',
    'Entered the roundabout too fast',
    4,
  );
}
function ringSignalFault() {
  exFault(
    'rbind',
    1,
    'KO',
    'Unzulässige Fahrtrichtungsanzeige beim Einfahren in den Kreisverkehr',
    'Indicated when entering the roundabout (not allowed in Germany)',
    4,
  );
}
function ringExitFault() {
  exFault(
    'rbexit',
    1,
    'KO',
    'Unterlassene Fahrtrichtungsanzeige beim Verlassen des Kreisverkehrs',
    'No right indicator when leaving the roundabout',
    3,
  );
}
function ringPraise() {
  exPraise(
    'rbok',
    'Kreisverkehr richtig befahren: Vorfahrt beachtet und beim Verlassen geblinkt',
    'Roundabout done correctly: gave way and indicated when leaving',
    75,
  );
}
const hardFaults = () => EX.faults.filter((f) => f.sev > 0).length;
function judgeRing(part, jx) {
  if (part === 'enter') {
    EX.ring = { faults: jx.nF };
    if (jx.ind !== 0 && jx.indDur > IND_TIME.held) ringSignalFault();
  } else if (part === 'leave') {
    if (EX.indLast[1] < jx.tE - 0.5) ringExitFault();
    else if (EX.ring?.faults === hardFaults()) ringPraise();
    EX.ring = null;
  }
}
function wrongSignalFault() {
  exFault(
    'indwrong',
    1,
    'KO',
    'Irreführende Fahrtrichtungsanzeige (geblinkt, aber geradeaus gefahren)',
    'Indicator on while going straight',
    3,
  );
}
function onExit(ev) {
  const n = ev.node;
  const jx = ev.jx;
  const plain = connFor(n, ev.inEdge, ev.outEdge.id);
  const c =
    (jx.lane === 'L' &&
      !leftish(plain) &&
      (n.connMap[ev.inEdge.id] || []).find((q) => q.far && q.out === ev.outEdge)) ||
    plain;
  EX.lastExit = { t: EX.t, node: n, conn: c, ring: jx.ring };
  if (jx.skip) {
    routeOnExit(n, ev.inEdge, ev.outEdge);
    return;
  }
  if (EX.sit && EX.sit.node === n) {
    if (SIM.help) exSay(EX.sit.de, EX.sit.en, 'i');
    EX.sit = null;
  }
  const shut = closedConn(n, ev.inEdge, ev.outEdge);
  if (shut) exFault('closed', 3, 'VB', TRAP_FAULT[shut.kind][0], TRAP_FAULT[shut.kind][1], 5, { sign: shut.kind });
  const lamp = c && jx.lamps ? jx.lamps[lampTurn(c)] : null;
  const ownGreen = !!lamp && !isRed(lamp);
  if (lamp && !ownGreen && !jx.rarr && !jx.gp)
    exFault('red', 3, 'VB', 'Nichtbeachten des Rotlichts der Lichtzeichenanlage', 'Ran a red light', 5);
  if (jx.rarr && !ownGreen && (!c || c.turn !== 'right'))
    exFault(
      'red',
      3,
      'VB',
      'Nichtbeachten des Rotlichts: bei Rot gefahren (der grüne Pfeil galt nur für Rechtsabbieger)',
      'Ran a red light (the green arrow was for turning right only)',
      5,
    );
  if (jx.rarr && c && c.turn === 'right') EX.seen.rarr = true;
  if (jx.gp && !ownGreen) {
    if (!c || c.turn !== 'right')
      exFault('red', 3, 'VB', 'Nichtbeachten des Rotlichts der Lichtzeichenanlage', 'Ran a red light', 5);
    else if (!jx.gp.stopped)
      exFault(
        'gpstop',
        2,
        'VB',
        'Grünpfeilschild: bei Rot ohne vorheriges Anhalten an der Haltlinie rechts abgebogen',
        'Green-arrow plate: turned right on red without stopping at the line first',
        5,
      );
    else
      exPraise(
        'gpok',
        'Grünpfeilschild richtig genutzt: angehalten, dann bei freier Bahn rechts abgebogen',
        'Green-arrow plate used correctly: stopped, then turned right when clear',
        30,
      );
  }
  if (
    c &&
    jx.sigOther &&
    (c.turn === 'left') === (jx.sigOther.turn === 'left') &&
    /^r/.test(jx.sigOther.st) &&
    !jx.rarr &&
    !jx.gp &&
    !(c.turn === 'right' && n.rarr && n.rarr.includes(ev.inEdge.id))
  )
    exFault(
      'red',
      3,
      'VB',
      'Nichtbeachten des Rotlichts: aus der falschen Spur ' +
        (c.turn === 'left'
          ? 'links abgebogen, der Pfeil nach links zeigte Rot'
          : 'geradeaus oder rechts gefahren, das Signal dafür zeigte Rot'),
      c.turn === 'left'
        ? 'Ran a red light: turned left from the wrong lane while the left arrow was red'
        : 'Ran a red light: went straight or right from the left-turn lane while that light was red',
      5,
    );
  const ring = n.type === 'pass' ? null : ringPart(c);
  const judged = !!c && n.type !== 'pass' && !c.bike && c.out.id !== jx.unfairOut;
  if (ring) EX.indEarly = null;
  else if (judged && jx.letters && !jx.lane) {
    const farLeft =
      jx.letters.includes('L') && (n.connMap[c.in.id] || []).some((q) => q.far === 'left' && q.out === c.out);
    if (!farLeft && arrowsAllow(jx.spec, jx.ln, c) === false)
      exFault(
        'einordnen',
        2,
        'FP',
        'Falsch eingeordnet: Richtungspfeile des Fahrstreifens missachtet (§ 9 Abs. 1, § 41 StVO)',
        'Wrong lane: the arrows of the lane did not allow this direction',
        5,
      );
  } else if (judged && jx.lnN > 1 && !jx.lane) {
    if (c.turn === 'left' && jx.ln !== jx.lnN - 1)
      exFault(
        'einordnen',
        2,
        'FP',
        'Falsch eingeordnet: zum Linksabbiegen nicht auf dem linken Fahrstreifen (§ 9 Abs. 1 StVO)',
        'Wrong lane: did not turn left from the left-hand lane',
        5,
      );
    else if (c.turn === 'right' && jx.ln !== 0)
      exFault(
        'einordnen',
        2,
        'FP',
        'Falsch eingeordnet: zum Rechtsabbiegen nicht auf dem rechten Fahrstreifen (§ 9 Abs. 1 StVO)',
        'Wrong lane: did not turn right from the right-hand lane',
        5,
      );
  }
  if (judged && jx.lane && n.type === 'light') {
    if (c.turn === 'left' && jx.lane !== 'L')
      exFault(
        'einordnen',
        2,
        'FP',
        'Falsch eingeordnet: nicht aus dem Linksabbiegestreifen nach links abgebogen',
        'Wrong lane: turned left from outside the left-turn lane',
        5,
      );
    else if (!leftish(c) && jx.lane === 'L')
      exFault(
        'einordnen',
        2,
        'FP',
        'Falsch eingeordnet: Richtungspfeile missachtet (aus dem Linksabbiegestreifen geradeaus oder nach rechts gefahren)',
        'Wrong lane: ignored the lane arrows (went straight or right from the left-turn lane)',
        5,
      );
  }
  if (jx.aggr && !EX.crash)
    exFault(
      'react',
      0,
      'VB',
      'Sichere Reaktion auf verkehrswidriges Verhalten eines anderen Verkehrsteilnehmers (Vorfahrt wurde Ihnen genommen)',
      'Safe reaction when another driver took your right of way',
      5,
    );
  if (c && n.type === 'roundabout') {
    if (!(jx.exitSignal && EX.t - EX.indLast[1] <= 1)) ringExitFault();
  } else if (ring) judgeRing(ring, jx);
  else if (c && n.type !== 'pass' && c.turn !== 'straight') {
    const side = c.turn === 'left' ? -1 : 1;
    const trapChoice = trapJunction(n, ev.inEdge) && ev.outEdge.id !== EX.trap.edge;
    const de = sideDe(side);
    const en = sideEn(side);

    if (jx.ind !== side) {
      const last = EX.indLast[side < 0 ? 0 : 1];
      const wentOff = EX.indOnAt[side < 0 ? 0 : 1] < jx.tE && last > Math.max(jx.tE - 5, EX.turnExitT);
      const late = !wentOff && last > jx.tE - 0.1;
      if (jx.ind === -side && jx.indDur >= IND_TIME.wrongSide && !trapChoice)
        exFault(
          'indside',
          2,
          'KO',
          'Irreführende Fahrtrichtungsanzeige: nach ' + sideDe(-side) + ' geblinkt, aber nach ' + de + ' abgebogen',
          'Indicated ' + sideEn(-side) + ' but turned ' + en,
          2,
        );
      else if (wentOff)
        exFault(
          'ind',
          last > jx.tE - 1 ? 1 : 2,
          'KO',
          'Blinker nach ' + de + ' war schon vor dem Abbiegen wieder aus',
          'The ' + en + ' indicator was already off again before the turn',
          2,
        );
      else if (!late && n.bend && c.pturn === 'follow')
        exFault(
          'ind',
          2,
          'KO',
          'Unterlassene Fahrtrichtungsanzeige beim Folgen der abknickenden Vorfahrtstraße',
          'No indicator when following the bending priority road',
          2,
        );
      else if (late) {
        if (!trapChoice && !jx.lateCall) lateSignal(de, en);
      } else if (!jx.noTime)
        exFault(
          'ind',
          2,
          'KO',
          'Unterlassene Fahrtrichtungsanzeige beim Abbiegen nach ' + de,
          'Turned ' + en + ' without indicating',
          2,
        );
    } else if (indLate(jx) && !trapChoice && !jx.lateCall) lateSignal(de, en);
    else if (EX.indEarly && EX.indEarly.side === side && jx.indDur >= jx.tE - EX.indEarly.t && !trapChoice)
      exFault(
        'indearly',
        1,
        'KO',
        'Zu frühe Fahrtrichtungsanzeige: schon vor einer früheren Einfahrt nach ' + de + ' geblinkt (irreführend)',
        'Indicated ' + en + ' too early: already on before an earlier driveway on that side',
        3,
      );
    if (!c.bike && !c.appr && !c.lead && !jx.lane && jx.lnN === 1 && !trapChoice && !jx.lateCall)
      prepJudge(jx.prep, side);
    const from = jx.turnAt?.[side < 0 ? 0 : 1] ?? jx.turnT ?? jx.tE;
    const seenM = mirrorOk(side, from);
    if (!seenM)
      exFault(
        'mir',
        1,
        'VB',
        'Unzureichende Verkehrsbeobachtung: Spiegel vor dem Abbiegen nicht benutzt',
        'No mirror check before turning',
        2,
      );
    const shr = shJudge(side, from);
    if (shr) {
      const vul = shSerious(shr) && vulnerableNear();
      const tx = shText(shr);
      exFault(
        'sh',
        vul ? 2 : 1,
        'VB',
        'Fehlende Verkehrsbeobachtung: kein gültiger Schulterblick nach ' +
          de +
          ' vor dem Abbiegen' +
          tx[0] +
          (vul ? ' (Radfahrer/Fußgänger in der Nähe)' : ''),
        'No valid shoulder check to the ' +
          en +
          ' before turning' +
          tx[1] +
          (vul ? ' (cyclist/pedestrian nearby)' : ''),
        2,
      );
    }
  } else if (
    c &&
    n.type !== 'pass' &&
    jx.ind !== 0 &&
    EX.t - EX.indSince > 2 &&
    jx.ind !== forkSide(n, ev.inEdge, c) &&
    jx.ind !== jx.asked &&
    !(EX.plan[0]?.out === c.out.id && fitsCall(jx.ind, ev.inEdge))
  ) {
    if (n.id === MAP.role.abExit && jx.ind === 1 && EX.ab.pastExit) EX.ab.signalled = true;
    else wrongSignalFault();
  }
  if (c && !ring && n.type !== 'pass' && hardFaults() === jx.nF) {
    if (n.type === 'roundabout') ringPraise();
    else if (c.turn !== 'straight')
      exPraise(
        'turnok',
        'Abbiegen mit Spiegel, Blinker und Schulterblick richtig ausgeführt',
        'Turn done correctly with mirrors, indicator and shoulder check',
        75,
      );
  }
  if (n.type !== 'pass') {
    EX.turnExitT = EX.leftAt = EX.t;
    EX.indEarly = null;
  }
  const trap = trapExit(n, ev.inEdge, ev.outEdge);
  routeOnExit(n, ev.inEdge, ev.outEdge, !!trap);
  clockExit(n, ev.inEdge, ev.outEdge);
  if (trap) trapAfterExit(trap, ev.outEdge);
}

function lateSignal(de, en) {
  exFault(
    'ind',
    1,
    'KO',
    'Zu späte Fahrtrichtungsanzeige nach ' + de + ': mindestens 3 Sekunden vor dem Abbiegen blinken',
    'Indicated ' + en + ' too late: switch it on at least 3 seconds before turning',
    2,
  );
}
export function indLate(jx) {
  const T = IND_TIME;
  if (jx.indDur < Math.min(T.least, jx.fair.t * T.leastShare)) return true;
  if (jx.indDur >= jx.fair.t * T.leastShare) return false;
  return jx.indDur < T.late && jx.indRun < T.lateRun && jx.fair.t > T.fairT && jx.fair.run > T.fairRun;
}
function prepJudge(R, side) {
  const T = TURN_PREP;
  if (side < 0 && R && R.runL >= T.minRun && R.hug >= T.share * R.runL)
    exFault(
      'posL',
      1,
      'FP',
      'Falsch eingeordnet: vor dem Linksabbiegen am rechten Fahrbahnrand geblieben, nicht zur Mitte eingeordnet (§ 9 Abs. 1 StVO)',
      'Before turning left: stayed at the right edge instead of moving towards the centre of the road',
      3,
    );
  else if (side > 0 && R && R.runR >= T.minRun && R.over >= T.share * R.runR)
    exFault(
      'posR',
      1,
      'FP',
      'Falsch eingeordnet: vor dem Rechtsabbiegen nicht rechts eingeordnet, zur Mitte hin ausgeholt (§ 9 Abs. 1 StVO)',
      'Before turning right: did not keep right, swung out towards the centre of the road',
      3,
    );
}
function earlySignal(P, e) {
  if (!P.ind || EX.t - EX.indSince < IND_TIME.held || P.apDist <= IND_TIME.early || P.v < 1) return;
  if (driveAt(e, P.loc.s, P.ind * (P.dir === 0 ? 1 : -1), 0)) EX.indEarly = { t: EX.t, side: P.ind };
}
export function signalWait(e, idx, s, toMouth, turn) {
  const back = 3;
  return drivesAhead(e, idx, s - (idx === 0 ? back : -back), toMouth + back).some(
    (o) => o.turn === turn && toMouth + back - o.ahead > IND_TIME.early - 5,
  );
}
const nearBy = (w, P, r) => hyp(w.x - P.x, w.z - P.z) < r;
function turnPrep(dt) {
  const P = EX.P;
  const n = P.apNode;
  const e = P.e;
  if (!n || !e || P.jx || EX.task || !EX.started || !P.loc || P.loc.e !== e) return;
  earlySignal(P, e);
  let R = EX.prep;
  if (!R || R.node !== n || R.e !== e || R.dir !== P.dir)
    R = EX.prep = { node: n, e, dir: P.dir, runL: 0, runR: 0, hug: 0, over: 0 };
  const T = TURN_PREP;
  if (P.apDist > T.window || P.apDist < T.end || P.v < 0.5 || n.type === 'pass' || n.type === 'roundabout') return;
  if (e.lot || e.bay || onYard(P.x, P.z)) return;
  if (e.tl[P.dir] || (e.lanes && e.lanes[P.dir].length > 1) || !e.lane[P.dir]) return;
  if (e.narrow && P.loc.s > e.narrow.s0 - T.window && P.loc.s < e.narrow.s1 + T.window) return;
  const lane = e.lane[P.dir];
  const pr = lane.project(P.x, P.z);
  const q = lane.at(pr.s);
  if (Math.abs(wrapPi(P.h - Math.atan2(q.dz, q.dx))) > 0.35) return;
  const ds = P.v * dt;
  const f = (e.lw - P.wid) / 2;
  const oncoming = TR.veh.some((w) => w.e === e && w.idx !== P.dir && nearBy(w, P, T.near));
  const blocked =
    TR.parked.some((w) => nearBy(w, P, T.near)) ||
    TR.veh.some((w) => w.e === e && w.type === 'bike' && nearBy(w, P, T.near)) ||
    TR.peds.some((p) => p.onRoad && nearBy(p, P, T.near));
  if (!oncoming) {
    R.runL += ds;
    if (pr.d > Math.max(T.minR, f - T.hugR)) R.hug += ds;
  }
  if (!blocked) {
    R.runR += ds;
    if (pr.d < -Math.max(T.minL, f - T.overL)) R.over += ds;
  }
}

export function speedCheck(dt, abz) {
  const P = EX.P;
  let lim = EX.curLim;
  if (abz != null) lim = CW.limitAt(CW.local(P.x, P.z).s);
  else if (P.e && !P.jx && P.loc.dist < P.e.hw + 3) lim = limitNow(P.e, SIM.env);
  if (lim !== EX.curLim) {
    if (lim < EX.curLim) EX.limGrace = EX.t + 3;
    EX.curLim = lim;
  }
  EX.limitNow = lim;
  const vbE = P.e && P.e.vb && !P.jx && abz == null;
  if (tm('vb', vbE && kmh(P.v) > 10, dt) >= 1.2)
    exFault(
      'vbspeed',
      kmh(P.v) > 20 ? 2 : 1,
      'GA',
      'Schrittgeschwindigkeit im verkehrsberuhigten Bereich (Zeichen 325.1) überschritten (gefahren ' +
        Math.round(kmh(P.v)) +
        ' km/h)',
      'Faster than walking pace in the traffic-calmed area (driven ' + Math.round(kmh(P.v)) + ' km/h)',
      12,
    );
  const k = kmh(P.v);
  const over = vbE ? 0 : k - lim;
  EX.speedWarning = vbE ? k > 7 : over > 3;
  const substantial = over > (abz != null || outOfTown(P.e) ? 10 : 5);
  const bs = P.e && P.e.bikeStreet && !P.jx;
  const txt = (bs ? ' in der Fahrradstraße' : '') + ' (erlaubt ' + lim + ', gefahren ' + Math.round(k) + ' km/h)';
  const txe = (bs ? ' in the cycle street' : '') + ' (limit ' + lim + ', driven ' + Math.round(k) + ' km/h)';
  const cnd =
    abz == null && P.e && !P.jx && P.e.cond && lim === P.e.cond.v
      ? P.e.cond.when === 'wet'
        ? [' – Zusatzzeichen „bei Nässe“: die Fahrbahn ist nass', ' – plate "when wet": the road is wet']
        : P.e.cond.when === 'day'
          ? [
              ' – Zusatzzeichen „' + P.e.cond.plate.replace('|', ' ') + '“',
              ' – plate "' + P.e.cond.plate.replace('|', ' ') + '"',
            ]
          : [' – Zusatzzeichen „22-6 h“: es ist Nacht', ' – plate "22-6 h": it is night']
      : ['', ''];
  let incident = EX.speedIncident;
  if (incident?.high > 0 && !substantial && !incident.fault && lim === incident.lim && EX.t >= EX.limGrace && !vbE) {
    incident.fault = exFault(
      'speed1',
      1,
      'GA',
      'Tempoüberschreitung korrigiert (§ 3 StVO)' + incident.de,
      'Speeding corrected' + incident.en,
      0,
    );
  }
  if (incident && (incident.lim !== lim || over <= 3)) {
    EX.speedIncident = null;
    incident = null;
  }
  if (over > 3) {
    incident ??= EX.speedIncident = { lim, time: 0, high: 0, fault: null };
    if (substantial) {
      incident.de = txt + cnd[0];
      incident.en = txe + cnd[1];
    }
    incident.time += dt;
    incident.high = substantial ? incident.high + dt : 0;
    const fatal = incident.high > 3.000001;
    const serious = over > 10 && incident.high >= 1;
    const minor = over > 4 && incident.time >= 2;
    if (
      (fatal || (EX.t >= EX.limGrace && (serious || minor))) &&
      (!incident.fault || (fatal && incident.fault.sev < 3) || (serious && incident.fault.sev < 2))
    ) {
      if (incident.fault) EX.faults.splice(EX.faults.indexOf(incident.fault), 1);
      incident.fault = exFault(
        fatal ? 'speed3' : serious ? 'speed2' : 'speed1',
        fatal ? 3 : serious ? 2 : 1,
        'GA',
        (fatal
          ? 'Geschwindigkeit nicht innerhalb von 3 Sekunden korrigiert (§ 3 StVO)'
          : serious
            ? 'Deutliches Überschreiten der zulässigen Höchstgeschwindigkeit'
            : 'Überschreiten der zulässigen Höchstgeschwindigkeit') +
          txt +
          cnd[0],
        (fatal
          ? 'Speed not corrected within 3 seconds'
          : serious
            ? 'Well over the speed limit'
            : 'Over the speed limit') +
          txe +
          cnd[1],
        0,
      );
      if (fatal && EX.mode === 'exam' && !EX.test) {
        EX.stopped = { code: 'speed3' };
        exFinish();
        return;
      }
    }
  }
  if (tm('lat', Math.abs(P.v * (P.yawRate || 0)) > 4.2, dt) > 0.7)
    exFault(
      'lat',
      1,
      'GA',
      'Nicht angepasste Geschwindigkeit in der Kurve oder beim Abbiegen',
      'Took a bend or turn too fast',
      8,
    );
  slowCheck(dt, lim, k, abz);
}
const SLOW = { window: 25, limit: 15, hintAt: 8, share: 0.55, junction: 35, afterExit: 5, afterStop: 8 };
function slowWindow() {
  return { b: new Array(SLOW.window).fill(0), i: 0, f: 0, sum: 0 };
}
function slowAdd(W, dt, slow) {
  const add = slow ? dt : 0;
  W.b[W.i] += add;
  W.sum += add;
  W.f += dt;
  while (W.f >= 1) {
    W.f -= 1;
    W.i = (W.i + 1) % W.b.length;
    W.b[W.i] = 0;
    W.sum = W.b.reduce((a, x) => a + x, 0);
  }
}
function slowPaused(P, abz) {
  return (
    abz != null ||
    !P.e ||
    !!P.jx ||
    !EX.started ||
    (P.apDist != null && P.apDist < SLOW.junction) ||
    (!!EX.lastExit && EX.t - EX.lastExit.t < SLOW.afterExit)
  );
}
function slowExcuse() {
  const P = EX.P;
  const e = P.e;
  const env = SIM.env || EX.wx || {};
  if (P.v < 0.5) EX.stopT = EX.t;
  if (EX.lead && EX.leadGap < 55) return 'lead';
  if (TR.veh.some((w) => (w.carLane || w.pull) && hyp(w.x - P.x, w.z - P.z) < 60)) return 'traffic';
  if (vulnerableNear(30)) return 'vulnerable';
  if ((EX.ballEv && !EX.ballEv.done) || e.school || TR.peds.some((p) => p.child)) return 'children';
  if (e.narrow) return 'narrow';
  if (e.rail != null && railClosed() >= 0) return 'rail';
  if (tramBoarding(P)) return 'tram';
  if (TR.bus?.e === e && TR.bus.st !== 'away') return 'bus';
  if (EX.sir && !EX.sir.done) return 'siren';
  if (env.fog || env.rain || env.snow || env.dark) return 'weather';
  if (EX.task || EX.t - (EX.calmT || -99) < 15) return 'task';
  if (EX.t - (EX.stopT == null ? -99 : EX.stopT) < SLOW.afterStop) return 'stop';
  return null;
}
function slowRef(e, lim) {
  return Math.min(lim, e.vcap ? kmh(e.vcap) * 1.2 : Infinity);
}
function slowReport(outcome, lim, k) {
  const W = EX.slowW;
  busEmit('slowJudged', {
    outcome,
    limit_kmh: lim,
    speed_kmh: Math.round(k),
    slow_seconds: Math.round(W.sum * 10) / 10,
    excused: Object.fromEntries(Object.entries(EX.slowWhy).map(([r, s]) => [r, Math.round(s)])),
    last_excuse: EX.slowLast ? EX.slowLast.why : null,
    seconds_since_excuse: EX.slowLast ? Math.round(EX.t - EX.slowLast.t) : null,
  });
}
function slowCheck(dt, lim, k, abz) {
  const P = EX.P;
  if (!EX.slowW) EX.slowW = slowWindow();
  if (!EX.slowWhy) EX.slowWhy = {};
  const W = EX.slowW;
  if (abz != null) {
    EX.slowW = slowWindow();
    return;
  }
  if (slowPaused(P, abz)) {
    if (P.v < 0.5) EX.stopT = EX.t;
    return;
  }
  const below = isFinite(lim) && lim >= 30 && !P.e.vb && k < slowRef(P.e, lim) * SLOW.share;
  const why = slowExcuse();
  if (below && why) {
    EX.slowWhy[why] = (EX.slowWhy[why] || 0) + dt;
    EX.slowLast = { why, t: EX.t };
  }
  slowAdd(W, dt, below && !why);
  const practice = EX.mode !== 'exam';
  if (practice && W.sum > SLOW.hintAt && (EX.slowHintT == null || EX.t - EX.slowHintT > 60)) {
    EX.slowHintT = EX.t;
    slowReport('hint', lim, k);
  }
  if (W.sum <= SLOW.limit) return;
  if (practice && (EX.slowHintT == null || EX.t - EX.slowHintT < SLOW.hintAt)) return;
  const f = exFault(
    'slow',
    1,
    'GA',
    'Zu langsames Fahren ohne triftigen Grund (Behinderung des Verkehrsflusses)',
    'Driving much too slowly for no reason',
    25,
  );
  if (!f) return;
  slowReport('fault', lim, k);
  EX.slowW = slowWindow();
  EX.slowWhy = {};
}
const OWN_LINE = { near: 2, ends: 8, probe: 2, step: 0.1, since: 4 };
function ownLines(P) {
  const st = EX.plan[0];
  const n = P.jx ? P.jx.node : P.apNode;
  const near = P.jx || P.apDist < OWN_LINE.ends;
  const planned = near && n && st?.node === n.id ? connFor(n, P.jx ? P.jx.inEdge : P.e, st.out) : null;
  const left = EX.lastExit && EX.t - EX.lastExit.t < OWN_LINE.since ? EX.lastExit.conn : null;
  const driven = [planned, P.jx ? P.conn : near && P.apConn, left].filter((c) => c && !c.bike);
  return driven.flatMap((c) => {
    const from = c.appr || c.lead || c.in.lane[c.inIdx];
    return [
      [from, from.len - OWN_LINE.ends, from.len],
      [c.poly, 0, c.poly.len],
      [c.out.lane[c.outIdx], 0, OWN_LINE.ends],
    ];
  });
}
function kerbAcrossLine(P) {
  return ownLines(P).some(([line, from, to]) => {
    const pr = line.project(P.x, P.z);
    if (pr.dist > OWN_LINE.near) return false;
    for (let s = Math.max(from, pr.s - OWN_LINE.probe); s <= Math.min(to, pr.s + OWN_LINE.probe); s += OWN_LINE.step) {
      const q = line.at(s);
      const pose = { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), jx: P.jx, loc: P.loc, e: P.e };
      if (kerbContact(pose).worst.overlap > TYRE.touch) return true;
    }
    return false;
  });
}
const KERB_LEAP = { by: 1, sure: 0.8 };
function leapsOverCorner(w, metres) {
  const leaps = w.s == null && EX.kerbWas != null && w.overlap - EX.kerbWas > KERB_LEAP.by;
  EX.kerbWas = w.overlap;
  if (w.overlap <= TYRE.touch) EX.kerbLeap = null;
  else if (leaps) EX.kerbLeap = 0;
  else if (EX.kerbLeap != null) EX.kerbLeap += metres;
  return EX.kerbLeap != null && EX.kerbLeap < KERB_LEAP.sure;
}
export function kerbChecks(dt = 1 / 60) {
  const P = EX.P;
  const r = kerbState(P, EX.task && EX.task.corner ? EX.task.I.n : null);
  const w = r.worst;
  if (leapsOverCorner(w, P.v * dt)) return;
  const relSide = w.side ? (P.dir === 1 ? -w.side : w.side) : 1;
  EX.kerbSide = relSide;
  EX.kerbIn = driveEntry(P, r, EX.kerbIn);
  const entering = w.kind === 'drive' && EX.kerbIn === w.k;
  EX.kerbGap = entering || w.kind === 'none' ? null : -(w.overlap + P.wid / 2 - TYRE.side);
  const deep = w.kind === 'high' && w.overlap > TYRE.over;
  const mounted = deep && !EX.kerbDeep && P.v > 0;
  EX.kerbDeep = deep;
  if ((deep && !mounted) || (!mounted && P.v <= 0.5) || w.overlap <= TYRE.touch) {
    tm('kerbBrush', false, dt);
    if (w.overlap < -0.15) {
      EX.kerbClearT = (EX.kerbClearT || 0) + dt;
      if (EX.kerbClearT >= 0.8) EX.kerbHit = false;
    } else EX.kerbClearT = 0;
    return;
  }
  EX.kerbClearT = 0;
  if (kerbAcrossLine(P)) return;
  const paved = w.kind !== 'edge';
  if (entering) {
    if (P.v > ms(10))
      exFault(
        'kerbLow',
        1,
        'GA',
        'Abgesenkten Bordstein an einer Grundstückseinfahrt zu schnell überfahren (§ 10 StVO: Schrittgeschwindigkeit)',
        'Drove over the lowered kerb of a driveway too fast (walking pace only)',
        10,
      );
    return;
  }
  if (w.overlap > TYRE.over && w.kind === 'high') {
    EX.kerbHit = true;
    exFault(
      'kerb',
      3,
      'FP',
      'Überfahren des hohen Bordsteins – Gehweg befahren (§ 2 Abs. 1 StVO)',
      'Drove over the high kerb onto the pavement',
      8,
    );
  } else if (w.overlap > TYRE.over && paved) {
    EX.kerbHit = true;
    exFault(
      'kerbRamp',
      2,
      'FP',
      'Gehweg über eine Bordsteinabsenkung befahren (§ 2 Abs. 1 StVO)',
      'Drove onto the pavement where the kerb is lowered',
      8,
    );
  } else if (w.overlap > TYRE.over) {
    EX.kerbHit = true;
    exFault('kerb', 2, 'FP', 'Überfahren der Fahrbahnbegrenzung', 'Drove over the edge of the road', 8);
  } else {
    if (w.overlap <= 0.1 && tm('kerbBrush', true, dt) < 0.12) return;
    if (EX.kerbHit && EX.cool.kerbTouch != null) return;
    EX.kerbHit = true;
    const deEdge = relSide < 0 ? 'linken' : 'rechten';
    const enEdge = relSide < 0 ? 'left-hand' : 'right-hand';
    exFault(
      'kerbTouch',
      1,
      'FP',
      paved ? 'Bordstein berührt (zu dicht am ' + deEdge + ' Fahrbahnrand)' : 'Fahrbahnbegrenzung berührt',
      paved ? 'Touched the kerb (too close to the ' + enEdge + ' edge)' : 'Touched the edge of the road',
      12,
    );
  }
}
const PULL_OUT_S = 5;
const BIKE_BESIDE = { ahead: 22, behind: 16, aside: 4.5 };
function lineCrossing(P, e, last) {
  const here = last?.e === e && last.dir === P.dir;
  if (here && last.ln === P.ln) return last;
  const side = here && P.ln < last.ln ? 1 : -1;
  return { e, dir: P.dir, ln: P.ln, from: latStart(side), signalled: indHeld(side, 1) };
}
function wrongWayFault({ kind }) {
  const ramp = kind === 'ramp';
  exFault(
    'wrongway',
    3,
    'VB',
    ramp
      ? 'Befahren entgegen der vorgeschriebenen Fahrtrichtung'
      : 'Verbot der Einfahrt (Zeichen 267) missachtet: Einbahnstraße entgegen der Fahrtrichtung befahren',
    ramp
      ? 'Drove against the direction of traffic'
      : 'Ignored the no-entry sign: drove the wrong way down a one-way street',
    20,
  );
}
const BESIDE = { seconds: 0.3, way: 2.5, along: 0.8 };
function onItsWay(P) {
  const line = P.jx && P.conn?.poly;
  const at = line && line.project(P.x, P.z);
  if (!at || at.dist > BESIDE.way) return false;
  const q = line.at(at.s);
  return Math.cos(P.h) * q.dx + Math.sin(P.h) * q.dz > BESIDE.along;
}
function wrongWayBeside(P, loc, dt) {
  const beside = loc.dist > loc.e.hw && P.v > 2 && !onItsWay(P);
  const e = beside ? againstOneWay(P.x, P.z, P.level || 0, P.h) : null;
  if (tm('wrongway', !!e, dt) > BESIDE.seconds) wrongWayFault(e);
  return !!e;
}
const parkedNear = (P, reach) =>
  listNear(
    listGrid(TR.parked, CELL, null, (w) => w === TR.bus),
    P.x,
    P.z,
    reach,
    NEAR,
  ).map((i) => TR.parked[i]);
export function roadChecks(dt) {
  const P = EX.P;
  const e = P.e;
  const loc = P.loc;
  if (!e || !loc) return;
  const far = loc.dist - e.hw;
  const bay = e.bay && loc.s > e.bay.s0 - 1 && loc.s < e.bay.s1 + 1 && loc.d * e.bay.side > 0;
  EX.wasBay = EX.inBay;
  EX.inBay = !!bay && far > -0.9;
  if (wrongWayBeside(P, loc, dt) || onGore(P)) {
    EX.lineAt = null;
    return;
  }
  if (P.jx) {
    EX.lineAt = null;
    kerbChecks(dt);
    return;
  }
  if (far > (bay ? bayDepth(e.bay) + 0.3 : offRoadMargin(e, loc)) && !onYard(P.x, P.z)) {
    exLeftRoad();
    return;
  }
  if (bay) EX.kerbGap = null;
  else kerbChecks(dt);
  const ownLanes = e.lanes && e.lanes[P.dir];
  EX.lnCross = lineCrossing(P, e, EX.lnCross);
  if (!ownLanes || ownLanes.length < 2 || P.inTL || (EX.task && EX.task.corner)) EX.lnPrev = null;
  else if (P.fwd >= 0.97) {
    const now = { e, dir: P.dir, v: P.ln };
    const was = EX.lnPrev;
    if (was && was.e === e && was.dir === P.dir && was.v !== now.v && P.v > 0.5) {
      const side = now.v > was.v ? -1 : 1;
      laneChangeChecks(side, sideDe(side), sideEn(side), EX.lnCross);
    }
    EX.lnPrev = now;
  }
  solidLineCheck(P, dt, bay);
  if (e.oneway) {
    if (P.fwd < -0.3 && P.v > 2) wrongWayFault(e);
    return;
  }
  let bikeNear = false;
  const ch = Math.cos(P.h);
  const sh = Math.sin(P.h);
  for (const w of TR.veh)
    if (w.type === 'bike') {
      const dx = (w.x - P.x) * ch + (w.z - P.z) * sh;
      const dy = -(w.x - P.x) * sh + (w.z - P.z) * ch;
      if (dx > -BIKE_BESIDE.behind && dx < BIKE_BESIDE.ahead && Math.abs(dy) < BIKE_BESIDE.aside) bikeNear = true;
    }
  const inNw = inNarrow(e, loc.s);
  const c2 = e.cs / 2;
  const lat = P.lat - (e.mid ? (P.dir === 0 ? e.mid : -e.mid) : 0);
  if (e.cs) {
    const tl = e.tl[P.dir];
    const T = tl ? tl.len + tl.taper : 0;
    const zone = !!tl && P.apDist < T + 4;
    if (tm('sperr', lat < c2 - 0.55 && lat > -c2 - 0.3 && !zone && P.v > 1, dt) > 0.7)
      exFault(
        'sperr',
        2,
        'FP',
        'Überfahren einer Sperrfläche (schraffierte Fläche in der Fahrbahnmitte)',
        'Drove over the hatched area in the middle of the road',
        10,
      );
    if (Math.abs(lat) < c2 + 0.5 && e.isl.some((q) => loc.s > q[0] - 1.5 && loc.s < q[1] + 1.5))
      exCrash('island', 'Auf die Verkehrsinsel gefahren', 'Drove onto the traffic island');
    const st = zone ? { e, dir: P.dir, v: P.inTL } : null;
    const pv = EX.tlPrev;
    if (st && pv && pv.e === e && pv.dir === P.dir && pv.v !== st.v && P.v > 0.5) {
      const side = st.v ? -1 : 1;
      const de = sideDe(side);
      const en = sideEn(side);
      laneChangeChecks(side, de, en);
      EX.seen.turnlane = true;
    }
    EX.tlPrev = st;
  } else EX.tlPrev = null;
  if (e.lot) EX.timers.wrong = -dt;
  if (
    tm(
      'wrong',
      lat + c2 < (e.zone ? -1 : -0.45) &&
        P.v > 1 &&
        !bikeNear &&
        !bay &&
        !inNw &&
        !manoeuvring() &&
        !(EX.cool.solid > EX.t) &&
        !(EX.lineFree && EX.t - EX.lineFree.t < PASS_S) &&
        !mayPassTramLeft(P),
      dt,
    ) > 2
  )
    exFault(
      'wrong',
      2,
      'FP',
      'Nichteinhalten des Rechtsfahrgebots (Fahrstreifen des Gegenverkehrs benutzt)',
      'Used the oncoming lane for no reason',
      10,
    );
  if (!e.center && !e.oneway) {
    const fs = P.dir === 0 ? loc.s - e.trimA : e.len - e.trimB - loc.s;
    const busy =
      TR.veh.some((w) => (w.pull || w.carLane) && hyp(w.x - P.x, w.z - P.z) < 40) ||
      TR.peds.some((p) => hyp(p.x - P.x, p.z - P.z) < 25) ||
      parkedNear(P, 51).some((w) => {
        const dx = (w.x - P.x) * ch + (w.z - P.z) * sh;
        const dy = -(w.x - P.x) * sh + (w.z - P.z) * ch;
        return dx > -20 && dx < 50 && dy > 0 && dy < 6;
      });
    if (
      tm(
        'keepright',
        lat < 0.45 &&
          lat >= (e.zone ? -1 : -0.45) &&
          P.v > 3 &&
          !bikeNear &&
          !bay &&
          !inNw &&
          !busy &&
          !EX.task &&
          P.apDist > 12 &&
          fs > 14,
        dt,
      ) > 3.5
    )
      exFault(
        'keepright',
        1,
        'FP',
        'Nichteinhalten des Rechtsfahrgebots: ohne Grund in der Fahrbahnmitte gefahren',
        'Not keeping right: drove in the middle of the road for no reason',
        20,
      );
  }
  if (e.bike) cycleLaneCheck(P, e, loc, dt);
}
const ON_LINE_S = 2;
const PASS_S = 8;
export const inNarrow = (e, s) => !!e.narrow && s > e.narrow.s0 - 16 && s < e.narrow.s1 + 16;
const standing = (w) => !(w.v > 0.3);
function lineIsFree(P, hit) {
  if ((EX.task && EX.task.type !== 'gb') || EX.plan[0]?.uturn || TR.siren || inNarrow(P.e, P.loc.s)) return true;
  if (comesBack(P, hit) || freeToReturn(EX.lineFree, hit, EX.t)) return true;
  const pulling = TR.veh.filter((w) => w.pull);
  return leavesNoRoom(P, hit, [...parkedNear(P, 51).filter(standing), ...pulling, ...TR.peds]);
}
const swingsOut = (P, hit) =>
  isCentre(hit.line) && EX.prep?.node === P.apNode && EX.prep.over > 0 && P.apConn?.turn === 'right';
function solidLineCheck(P, dt, bay) {
  const { now, hit } = lineUnder(P, EX.lineAt);
  EX.lineAt = now;
  const against = P.e.oneway && P.fwd < 0;
  const judged = hit && !bay && !against && P.v > 0.5 && Math.abs(P.fwd) > 0.7;
  const free = judged && lineIsFree(P, hit);
  if (free) EX.lineFree = { line: hit.line, t: EX.t };
  const along = tm('onLine', judged && !free && !swingsOut(P, hit), dt) > ON_LINE_S;
  if (!judged || free || !(hit.crossed || along)) return;
  exFault('solid', hit.crossed ? 2 : 1, 'FP', ...lineWords(P, hit), 8);
}
const CYCLE_LANE = { mouth: 14, start: 10, real: 1.5, noNeed: 4, rider: 1, roomAhead: 60, roomBehind: 10 };
function cycleLaneCheck(P, e, loc, dt) {
  const fromStart = P.dir === 0 ? loc.s - e.trimA : e.len - e.trimB - loc.s;
  const driving = EX.started && !EX.inBay && !EX.task && P.v > 1 && EX.t - EX.offKerbT > PULL_OUT_S;
  const over = P.lat + 0.9 > e.hw - e.bike + 0.2 && P.apDist > CYCLE_LANE.mouth && fromStart > CYCLE_LANE.start;
  const advisory = isAdvisory(e, P.dir, loc.s);
  const onLane = driving && over;
  if (tm('bikelane', onLane && !advisory, dt) > CYCLE_LANE.real)
    exFault(
      'bikelane',
      vulnerableNear(15) ? 2 : 1,
      'FP',
      'Unzulässiges Befahren des Radfahrstreifens',
      'Drove on the cycle lane',
      10,
    );
  if (tm('advisoryRider', onLane && advisory && riderOnTheLane(P), dt) > CYCLE_LANE.rider)
    exFault(
      'advisory',
      2,
      'FP',
      'Radfahrer auf dem Schutzstreifen gefährdet (Anlage 3 StVO, Zeichen 340)',
      'Drove on the advisory cycle lane next to or close behind a cyclist',
      10,
    );
  if (tm('advisory', onLane && advisory && !needsAdvisoryLane(P), dt) > CYCLE_LANE.noNeed)
    exFault(
      'advisory',
      1,
      'FP',
      'Ohne Bedarf auf dem Schutzstreifen für Radfahrer gefahren (Anlage 3 StVO, Zeichen 340)',
      'Drove on the advisory cycle lane without need',
      20,
    );
}
const seenFrom = (P, w) => {
  const ch = Math.cos(P.h);
  const sh = Math.sin(P.h);
  return { dx: (w.x - P.x) * ch + (w.z - P.z) * sh, dy: -(w.x - P.x) * sh + (w.z - P.z) * ch };
};
const riderOnTheLane = (P) =>
  TR.veh.some((w) => {
    if (w.type !== 'bike' || Math.cos(w.h - P.h) < 0.6) return false;
    const { dx, dy } = seenFrom(P, w);
    return dx > -6 && dx < Math.max(8, P.v * 1.2) && dy > -1 && dy < 3;
  });
const needsAdvisoryLane = (P) =>
  P.ind === 1 ||
  !!TR.siren ||
  TR.veh.some((w) => {
    const oncoming = Math.cos(w.h - P.h) < -0.5;
    if (w.type === 'bike' || !(oncoming || w.v < 2)) return false;
    const { dx, dy } = seenFrom(P, w);
    return dx > -CYCLE_LANE.roomBehind && dx < CYCLE_LANE.roomAhead && dy > -7 && dy < 0.5;
  });
const PASSING = { gain: 1, upTo: ms(30) };
export function secondsToPass(metres, v) {
  if (v >= PASSING.upTo) return metres / v;
  const speeding = (PASSING.upTo ** 2 - v * v) / (2 * PASSING.gain);
  if (metres < speeding) return (Math.sqrt(v * v + 2 * PASSING.gain * metres) - v) / PASSING.gain;
  return (PASSING.upTo - v) / PASSING.gain + (metres - speeding) / PASSING.upTo;
}
const BUS_WALK = ms(10);
function busGrace(bus, v, room) {
  const wet = !!SIM.env?.wet;
  const decel = wet ? HURRY.wetDecel : HURRY.decel;
  const slowingDown = stoppingRoom(v, wet) - Math.min(v, BUS_WALK) ** 2 / (2 * decel);
  if (Math.max(0, room) + v * bus.boardT >= slowingDown) return HURRY.react;
  return HURRY.react + Math.max(0, v - BUS_WALK) / decel;
}
function busCheck(P, e) {
  const bus = TR.bus;
  if (!e.bus || bus?.e !== e) {
    EX.busPass = null;
    return;
  }
  const room = Math.abs(P.es - e.bus.s) - (P.len + bus.len) / 2;
  if (room <= 0) EX.seen.bus = true;
  if (!bus.haz) EX.busPass = null;
  else if (EX.busPass?.bus !== bus) EX.busPass = { bus, until: busGrace(bus, P.v, room), fast: false };
  else if (kmh(P.v) <= 10) EX.busPass.until = Math.min(EX.busPass.until, HURRY.react);
  if (!bus.haz || room > 0) return;
  if (kmh(P.v) > 10) {
    EX.busPass.fast = true;
    if (bus.boardT >= EX.busPass.until)
      exFault(
        'bus',
        kmh(P.v) > 20 ? 3 : 2,
        'GA',
        'Am haltenden Bus mit Warnblinklicht nicht mit Schrittgeschwindigkeit vorbeigefahren (§ 20 Abs. 4 StVO)',
        'Passed a bus with hazard lights faster than walking pace',
        10,
      );
  } else if (!EX.busPass.fast && Math.abs(P.es - e.bus.s) < 2 && kmh(P.v) <= 7 && P.v > 0.3)
    exPraise(
      'busok',
      'Mit Schrittgeschwindigkeit am Bus mit Warnblinklicht vorbeigefahren',
      'Passed the bus with hazard lights at walking pace',
      40,
    );
}
function specialChecks(dt) {
  const P = EX.P;
  const e = P.e;
  if (!e || P.jx) {
    EX.nwIn = false;
    EX.prevRs = null;
    return;
  }
  if (e.narrow) {
    const nw = e.narrow;
    const bi = nw.side < 0 ? 1 : 0;
    const a = nw.s0 - 8;
    const b = nw.s1 + 8;
    const inside = P.es > a && P.es < b;
    const pulled =
      inside &&
      P.dir === bi &&
      !waitsBeforeNarrow(P, e) &&
      (P.lat < e.lw / 2 - 0.8 || (P.dir === 0 ? P.es > nw.s0 - 3 : P.es < nw.s1 + 3));
    if (pulled && !EX.nwIn && P.v > 0.5) {
      EX.seen.narrow = true;
      EX.narrowId++;
      for (const W of TR.veh)
        if (W.e === e && !W.conn && W.type === 'car' && W.idx !== bi && W.v > 1 && !letsOthersThrough(W)) {
          const wes = edgeS(W);
          const sign = bi ? -1 : 1;
          const front = P.es * sign + P.len / 2;
          const other = wes * sign - W.len / 2;
          const end = (bi ? nw.s0 : nw.s1) * sign;
          const start = (bi ? nw.s1 : nw.s0) * sign;
          if (other + W.len <= front - P.len || other + W.len < start || front - P.len > end) continue;
          const arrive = Math.max(0, other - end) / W.v;
          const clear = secondsToPass(end - front + P.len, P.v);
          const queues = (U) =>
            U.e === e &&
            !U.conn &&
            U.idx === W.idx &&
            U.v < 0.5 &&
            edgeS(U) * sign > end &&
            edgeS(U) * sign < wes * sign;
          if (TR.veh.some(queues)) continue;
          if (arrive > clear + 1 || (start - front) / P.v > (other + W.len - start) / W.v + 1) continue;
          if (other <= end && other - front < (W.v + P.v) * 1.5)
            exFault(
              'narrow',
              3,
              'VB',
              'Nichtbeachten des Vorrangs des Gegenverkehrs an der Engstelle (Gefährdung)',
              'Did not give way to oncoming traffic at the narrow section (danger)',
              6,
              { incident: EX.narrowId },
            );
          else if (arrive < clear)
            exFault(
              'narrow',
              2,
              'VB',
              'Nichtbeachten des Vorrangs des Gegenverkehrs an der Engstelle (Behinderung)',
              'Did not give way to oncoming traffic at the narrow section',
              6,
              { incident: EX.narrowId },
            );
        }
      if (EX.t - EX.indLast[0] > 4)
        exFault(
          'narrowInd',
          1,
          'KO',
          'Unterlassene Fahrtrichtungsanzeige beim Ausscheren vor dem Hindernis',
          'No left indicator before pulling out around the obstacle',
          6,
        );
      if (!mirrorOk(-1, latStart(-1)))
        exFault(
          'narrowMir',
          1,
          'VB',
          'Unzureichende Verkehrsbeobachtung vor dem Ausscheren (Spiegel)',
          'No mirror check before pulling out around the obstacle',
          6,
        );
    }
    if (
      pulled &&
      !EX.nwIn &&
      !nw.live &&
      P.v > 0.5 &&
      !(EX.cool.narrow > EX.t) &&
      !(EX.cool.narrowInd > EX.t) &&
      !(EX.cool.narrowMir > EX.t)
    )
      exPraise(
        'narrowok',
        'Engstelle richtig durchfahren: Gegenverkehr beachtet und Ausscheren angezeigt',
        'Narrow section handled correctly',
        30,
      );
    EX.nwIn = inside && (EX.nwIn || (pulled && P.v > 0.5));
  }
  {
    const b = TR.bus;
    if (b?.e === e && P.dir === b.idx && (b.st === 'out' || (b.st === 'go' && stillPullingOut(b)))) {
      const rel = (P.dir === 0 ? P.es - e.trimA : e.len - e.trimB - P.es) - b.s;
      EX.seen.busout = true;
      if (rel < -(b.len + EX.P.len) / 2 - 2 && rel > -32) {
        EX.busBehind = EX.t;
        if (b.st === 'go' && P.v < 2.5)
          exPraise(
            'busoutok',
            'Dem Linienbus das Abfahren von der Haltestelle ermöglicht',
            'Let the bus pull out of its stop',
            40,
          );
      } else if (EX.busBehind && EX.t - EX.busBehind < 5 && rel > 1 && P.v > 2) {
        EX.busBehind = 0;
        exFault(
          'busout',
          2,
          'VB',
          'Linienbus mit Blinker das Abfahren von der Haltestelle nicht ermöglicht (§ 20 Abs. 5 StVO)',
          'Did not let the indicating bus pull out of its stop',
          20,
        );
      }
    } else if (!b || b.st !== 'out') EX.busBehind = 0;
  }
  busCheck(P, e);
  if (e.rail != null) {
    const rs = (P.dir === 0 ? e.rail - P.es : P.es - e.rail) - P.len / 2 - 3;
    if (EX.prevRs != null && EX.prevRs > 0 && rs <= 0) {
      EX.seen.rail = true;
      if (railClosed() > 2.5)
        exFault(
          'rail',
          3,
          'VB',
          'Bahnübergang trotz rotem Blinklicht und sich senkender Schranke überquert',
          'Crossed the level crossing against the red light',
          8,
        );
    }
    EX.prevRs = rs;
    if (railClosed() > 3 && rs > 0 && rs < 14 && P.v < 0.2)
      exPraise(
        'railok',
        'Am geschlossenen Bahnübergang richtig gewartet',
        'Waited correctly at the closed level crossing',
        60,
      );
    const T = TR.train;
    if (T.on && Math.abs(P.z - T.z) < 3 && Math.abs(P.x - T.x) < T.len / 2 + 2.5)
      exCrash('train', 'Zusammenstoß mit einem Zug', 'Hit by a train');
  } else EX.prevRs = null;
}
const BIKE_FAIR = { still: 0.3, junction: 40, moveOff: 5, closer: 0.2, react: 3 };
const WAITED_TOGETHER = { seconds: 12, reach: 6, faster: 1 };
const NOT_FAR_OFF = 1;
const sideGap = (P, w, dy) => Math.abs(dy) - ((P.wid || 1.8) + (w.wid || 0.6)) / 2;
const atJunction = (P) => !!P.jx && P.jx.node.type !== 'pass';
function rememberBike(P, w, beside, gap, dx) {
  const seen = EX.bikesNear.get(w);
  const b = seen || {
    passedT: -99,
    tooCloseT: -99,
    inFrontT: null,
    changedT: -99,
    stoodT: -99,
    waitedT: -99,
    stoodGap: 0,
    beside: false,
    cameT: -99,
    cameGap: 0,
  };
  if (!seen) EX.bikesNear.set(w, b);
  const advisory = onAdvisoryLane(w);
  const ownLane = inCycleLane(w) && !advisory;
  if ((b.ownLane && !ownLane) || (advisory && atJunction(P))) b.changedT = EX.t;
  b.ownLane = ownLane;
  if (!beside) b.cameT = -99;
  else if (w.v > P.v && (b.cameT > 0 || (!b.beside && dx < 0)))
    Object.assign(b, { cameT: EX.t, cameGap: b.cameT > 0 && P.v >= BIKE_FAIR.still ? b.cameGap : gap });
  b.beside = beside;
  if (!beside) b.stoodT = -99;
  else if (P.v < BIKE_FAIR.still && w.v < BIKE_FAIR.still && P.apNode && P.apDist < BIKE_FAIR.junction)
    Object.assign(b, { stoodT: EX.t, waitedT: EX.t, stoodGap: gap });
  return b;
}
const startsBeside = (P, w, { waitedT, stoodT }) =>
  EX.t - waitedT < WAITED_TOGETHER.seconds &&
  (atJunction(P) || !!w.conn || (stoodT > 0 && P.sv > w.v + WAITED_TOGETHER.faster));
function fairBikeGap(P, w, b) {
  const need = bikeGapNeed(P.e, w);
  if (EX.t - b.cameT < BIKE_FAIR.moveOff) return Math.min(need, b.cameGap - BIKE_FAIR.closer);
  if (startsBeside(P, w, b) || EX.t - b.stoodT < BIKE_FAIR.moveOff)
    return Math.min(need, b.stoodGap - BIKE_FAIR.closer);
  return EX.t - b.changedT < BIKE_FAIR.react ? Math.min(need, BIKE_GAP.lane) : need;
}
const PASS_ENDS = 5;
function noteBikePassed(P, w, b) {
  if (EX.t - b.passedT > PASS_ENDS || b.street !== P.e || P.lat < b.lat) Object.assign(b, { street: P.e, lat: P.lat });
  Object.assign(b, { passedT: EX.t, inFrontT: null, at: { x: w.x, z: w.z } });
}
const movedBack = (P, b) => (P.e && b.street === P.e ? P.lat - b.lat : 0);
function swungOut(P, w, b) {
  const [before, now] = [b.at, w].map(({ x, z }) => P.e.poly.project(x, z).d);
  return P.dir === 0 ? before - now : now - before;
}
const TOO_CLOSE = {
  rural: [
    'Unterschreitung des Sicherheitsabstands zur Seite beim Überholen eines Radfahrers (außerorts mindestens 2 m, § 5 Abs. 4 StVO)',
    'Passed a cyclist too closely (at least 2 m needed outside town)',
  ],
  town: [
    'Unterschreitung des Sicherheitsabstands zur Seite beim Überholen eines Radfahrers (innerorts mindestens 1,5 m, § 5 Abs. 4 StVO)',
    'Passed a cyclist too closely (at least 1.5 m needed in town)',
  ],
  advisory: [
    'Unterschreitung des Sicherheitsabstands zur Seite beim Überholen eines Radfahrers auf dem Schutzstreifen (auch dort innerorts mindestens 1,5 m, § 5 Abs. 4 StVO)',
    'Passed a cyclist on the advisory cycle lane too closely (at least 1.5 m needed there, too)',
  ],
};
function bikePass(P, w, gap, need) {
  if (gap >= need || (EX.rowTaken?.slight?.code === 'bikecut' && rowTaken(w))) return;
  const advisory = onAdvisoryLane(w);
  EX.bikesNear.get(w).tooCloseT = EX.t;
  const [de, en] = TOO_CLOSE[outOfTown(P.e) ? 'rural' : advisory ? 'advisory' : 'town'];
  exFault('bikegap', advisory && gap >= NOT_FAR_OFF ? 1 : 2, 'FP', de, en, 8);
}
const MEETING_SECONDS = 0.07;
function bikeMeeting(P, w) {
  if (boxGap(P, w.x, w.z) - w.wid / 2 >= P.v * MEETING_SECONDS) return;
  exFault(
    'bikegap',
    1,
    'FP',
    'Zu schnell und zu dicht an einem Radfahrer vorbeigefahren, der in der Einbahnstraße entgegenkommen darf (§ 1 Abs. 2 StVO)',
    'Passed a cyclist who may come towards you in the one-way street too fast and too closely',
    8,
  );
}
export function ruleHint(de, en) {
  EX.ruleHint = { t: EX.t, text: de + ' · ' + en };
}
export const RULE_HINT_S = 5;
function cyclistAhead(P, reach) {
  const ch = Math.cos(P.h);
  const sh = Math.sin(P.h);
  for (const w of TR.veh) {
    if (w.type !== 'bike' || !carsPullOutFor(w) || Math.cos(w.h - P.h) < 0.6) continue;
    const dx = (w.x - P.x) * ch + (w.z - P.z) * sh;
    const dy = -(w.x - P.x) * sh + (w.z - P.z) * ch;
    if (dx > 0 && dx < reach && dy > -0.8 && dy < 2.6) return w;
  }
  return null;
}
const TO_PASS = { metres: 25, seconds: 3, aside: 1.5 };
function cyclistToPass(P, lat) {
  if (cyclistAhead(P, BIKE_LOOK.ahead)) return true;
  const { e, loc } = P;
  const reach = TO_PASS.metres + P.v * TO_PASS.seconds;
  return TR.veh.some((w) => {
    if (w.type !== 'bike' || w.e !== e || w.conn || w.idx !== P.dir || !carsPullOutFor(w)) return false;
    const at = e.poly.project(w.x, w.z);
    const ahead = P.dir === 0 ? at.s - loc.s : loc.s - at.s;
    const aside = Math.abs((P.dir === 0 ? at.d : -at.d) - lat) - (P.wid + w.wid) / 2;
    return ahead > 0 && ahead < reach && aside < TO_PASS.aside;
  });
}
const BIKE_LOOK = { into: 0.5, hold: 0.4, out: 0.7, ahead: 25, junction: 25, settle: 3, calm: 1.5 };
function bikeLookFault(side, from, de, en) {
  const mir = mirrorOk(side, from);
  const sh = shJudge(side, from, EX.t + LOOK_WIN.shAfter);
  if (mir && !sh) return null;
  const sd = side < 0 ? 'links' : 'rechts';
  const se = side < 0 ? 'left' : 'right';
  const miss = [!mir && ['Spiegel', 'mirror'], sh && ['Schulterblick nach ' + sd, se + ' shoulder check']].filter(
    Boolean,
  );
  const tx = shText(sh);
  return exFault(
    side < 0 ? 'bikeout' : 'bikecross',
    1,
    'VB',
    de + ' (' + miss.map((m) => m[0]).join(' und ') + ')' + tx[0],
    'No ' + miss.map((m) => m[1]).join(' or ') + ' ' + en + tx[1],
    10,
  );
}
export function bikeLookCheck(dt) {
  const P = EX.P;
  const e = P.e;
  const loc = P.loc;
  const quiet =
    !e ||
    !loc ||
    P.jx ||
    !EX.started ||
    !!EX.task ||
    !!TR.siren ||
    (P.apNode && P.apDist < BIKE_LOOK.junction) ||
    EX.t - EX.stillT < BIKE_LOOK.settle ||
    EX.t - EX.turnExitT < BIKE_LOOK.settle;
  const settled = (from) => from - EX.stillT > BIKE_LOOK.settle && from - EX.turnExitT > BIKE_LOOK.settle;
  if (e && e.bike && !quiet) {
    const fromStart = P.dir === 0 ? loc.s - e.trimA : e.len - e.trimB - loc.s;
    const edge = e.hw - e.bike;
    const right = P.lat + (P.wid || 1.8) / 2;
    const deep = right > edge + BIKE_LOOK.into && fromStart > 10 && P.v > 1;
    if (deep && !EX.bikeIn) EX.bikeIn = { from: latStart(1), done: !settled(latStart(1)) };
    if (EX.bikeIn && !EX.bikeIn.done && tm('bikecross', deep, dt) > BIKE_LOOK.hold) {
      const advisory = isAdvisory(e, P.dir, loc.s);
      EX.bikeIn.done = true;
      bikeLookFault(
        1,
        EX.bikeIn.from,
        advisory
          ? 'Unzureichende Verkehrsbeobachtung vor dem Befahren des Schutzstreifens'
          : 'Unzureichende Verkehrsbeobachtung vor dem Befahren des Radfahrstreifens',
        advisory ? 'before moving onto the advisory cycle lane' : 'before moving onto the cycle lane',
      );
    }
    if (right < edge) EX.bikeIn = null;
  } else {
    const onLane = !!e && !!e.bike && P.lat + (P.wid || 1.8) / 2 > e.hw - e.bike;
    EX.bikeIn = onLane ? { from: EX.t, done: true } : null;
    tm('bikecross', false, dt);
  }
  const lanes = e && e.lanes && e.lanes[P.dir];
  const inNw = !!e && !!loc && inNarrow(e, loc.s);
  if (quiet || e.oneway || (lanes && lanes.length > 1) || inNw || P.v < 2) {
    EX.bikeOut = null;
    return;
  }
  const lat = P.lat - (e.mid ? (P.dir === 0 ? e.mid : -e.mid) : 0);
  const laneMid = ((e.cs || 0) / 2 + e.hw - (e.bike || 0)) / 2;
  const movingL = latStart(-1) < EX.t;
  const B = EX.bikeOut;
  if (!B) {
    if (movingL)
      EX.bikeOut = { lat0: lat, lane0: P.lat, from: latStart(-1), moveT: EX.t, done: !settled(latStart(-1)) };
    return;
  }
  if (movingL) B.moveT = EX.t;
  if (lat > B.lat0 + 0.2 || EX.t - B.moveT > (B.done ? BIKE_LOOK.settle : BIKE_LOOK.calm)) {
    EX.bikeOut = null;
    return;
  }
  if (!B.done && B.lat0 - lat > BIKE_LOOK.out && lat < laneMid - 0.4 && cyclistToPass(P, B.lane0)) {
    B.done = true;
    bikeLookFault(
      -1,
      B.from,
      'Unzureichende Verkehrsbeobachtung vor dem Ausscheren zum Überholen eines Radfahrers',
      'before pulling out to pass a cyclist',
    );
  }
}
const ADVISORY_HINT = 3;
function bikeHint(P) {
  if (EX.task || P.jx) return;
  const aside = learnerAside(P, TR.veh);
  if (P.v > ADVISORY_HINT && aside < 0)
    ruleHint(
      'Radfahrer dürfen in dieser Einbahnstraße entgegenkommen: rechts halten und langsam vorbeifahren',
      'Cyclists may come towards you in this one-way street: keep right and pass slowly',
    );
  if (P.v > ADVISORY_HINT && aside > 0)
    ruleHint(
      'Radfahrer auf dem Schutzstreifen: auch hier mindestens 1,5 m Abstand – etwas weiter links fahren oder dahinter bleiben',
      'Cyclist on the advisory cycle lane: at least 1.5 m clearance here, too – drive a little further left or stay behind',
    );
  const w = cyclistAhead(P, 30);
  if (!w || P.v < w.v + 1) return;
  if (outOfTown(P.e))
    ruleHint(
      'Radfahrer: Spiegel, Schulterblick links, außerorts mindestens 2 m Abstand – sonst dahinter bleiben',
      'Cyclist: mirror, left shoulder check, at least 2 m clearance outside town – or stay behind',
    );
  else
    ruleHint(
      'Radfahrer: Spiegel, Schulterblick links, innerorts mindestens 1,5 m Abstand – sonst dahinter bleiben',
      'Cyclist: mirror, left shoulder check, at least 1.5 m clearance in town – or stay behind',
    );
}
const PRIO_YIELD = { v: 0.8, wait: 3, near: 0, far: 18, arm: 2, hint: 1.5, cars: 30, ahead: 25, restart: 5 };
export function prioWaitReason(n) {
  const P = EX.P;
  const r = junctionWaitReason(n);
  if (r) return r;
  if (vulnerableNear(25)) return 'vulnerable';
  if (TR.siren) return 'siren';
  if (tramNear(P.x, P.z, PRIO_YIELD.cars)) return 'tram';
  if (jamAt(n)) return 'jam';
  if (EX.trap && MAP.nodes[EX.trap.node] === n) return 'trap';
  if (P.stalled || EX.t - (EX.stallT ?? -99) < PRIO_YIELD.restart) return 'stalled';
  const e = P.e;
  if (e && e.rail != null && (railClosed() > 0 || (TR.train && TR.train.on))) return 'rail';
  if (e && P.loc && inNarrow(e, P.loc.s)) return 'narrow';
  if ((EX.ballEv && !EX.ballEv.done) || (EX.doorEv && !EX.doorEv.done) || (EX.pullEv && !EX.pullEv.done))
    return 'hazard';
  const ch = Math.cos(P.h);
  const sh = Math.sin(P.h);
  for (const W of TR.veh) {
    if (W === P || W.isPlayer) continue;
    if (W.jn === n) return 'junction';
    const dx = (W.x - P.x) * ch + (W.z - P.z) * sh;
    const queued = W.e === e && W.idx === P.dir && !W.conn && dx < 0;
    if (queued) continue;
    if (W.apNode === n && W.apDist < PRIO_YIELD.cars) return 'approach';
    if (dx > -2 && hyp(W.x - P.x, W.z - P.z) < PRIO_YIELD.ahead) return 'near';
  }
  return null;
}
export function prioYieldCheck(dt) {
  const P = EX.P;
  const n = !P.jx && P.e ? P.apNode : null;
  const own =
    !!n &&
    n.type === 'prio' &&
    n.prio.includes(P.e.id) &&
    !n.stop.includes(P.e.id) &&
    P.apDist >= PRIO_YIELD.near &&
    P.apDist < PRIO_YIELD.far + 30;
  if (!own || EX.task || !EX.started) {
    EX.prioArm = null;
    tm('prioyield', false, dt);
    return;
  }
  if (P.v > PRIO_YIELD.arm) EX.prioArm = n;
  const waiting = EX.prioArm === n && P.v < PRIO_YIELD.v && P.apDist < PRIO_YIELD.far;
  const t = tm('prioyield', waiting && !prioWaitReason(n), dt);
  if (t > PRIO_YIELD.hint) ruleHint('Sie haben Vorfahrt – zügig weiterfahren', 'You have right of way – drive on');
  if (t > PRIO_YIELD.wait) {
    EX.prioArm = null;
    exFault(
      'prioyield',
      1,
      'VB',
      'Vorfahrt ohne Grund aufgegeben (an der Vorfahrtstraße ohne erkennbaren Grund angehalten)',
      'Gave up priority without a reason (stopped on the priority road with nothing to wait for)',
      30,
    );
  }
}
const onOtherLevel = (P, w) => (w.lv || 0) !== (P.lv || 0) && (w.type === 'tram' || (!!w.e && w.e !== P.e));
export function followCheck(dt) {
  const P = EX.P;
  bikeHint(P);
  const ch = Math.cos(P.h);
  const sh = Math.sin(P.h);
  let best = null;
  let bg = 1e9;
  const see = (w) => {
    if (onOtherLevel(P, w)) return;
    const dx = (w.x - P.x) * ch + (w.z - P.z) * sh;
    if (dx > 90) return;
    const dy = -(w.x - P.x) * sh + (w.z - P.z) * ch;
    if (w.type === 'bike') {
      if (w.e === P.e && ridesAgainstOneWay(w)) bikeMeeting(P, w);
      const beside = Math.abs(dx) < (P.len + (w.len || 1.8)) / 2 && Math.cos(w.h - P.h) > 0.6;
      const gap = sideGap(P, w, dy);
      const b = rememberBike(P, w, beside, gap, dx);
      const turnsIn = rowTaken(w) || (P.jx && priorityOver(w));
      if (beside && P.sv > w.v + 0.2) {
        noteBikePassed(P, w, b);
        if (!turnsIn) bikePass(P, w, gap, fairBikeGap(P, w, b));
      }
      if (w.lead === P) b.inFrontT ??= EX.t;
      return;
    }
    if (dx <= 0 || Math.abs(dy) > 1.3 || Math.cos(w.h - P.h) < 0.6) return;
    const g = dx - (w.len + P.len) / 2;
    if (g < bg) {
      bg = g;
      best = w;
    }
  };
  for (const w of TR.veh) see(w);
  for (const w of TR.ab) see(w);
  for (const w of TR.trams) see(w);
  if (best !== EX.lead) EX.leadSince = EX.t;
  EX.lead = best;
  EX.leadGap = bg;
  const k = kmh(P.v);
  const cutIn = !!best && (best.siren || best.pull) && EX.t - EX.leadSince < 4;
  const on = k > 25 && !!best && !cutIn;
  if (tm('fq', on && bg < k / 4, dt) > 1.2)
    exFault(
      'followQ',
      2,
      'FP',
      'Erhebliche Unterschreitung des Sicherheitsabstands nach vorne (weniger als ¼ Tacho)',
      'Following far too closely (less than ¼ of speed in metres)',
      10,
    );
  else if (tm('fh', on && bg < k / 2 && EX.t - EX.ab.lcT > 5, dt) > 2.5)
    exFault(
      'followH',
      1,
      'FP',
      'Unterschreitung des Sicherheitsabstands nach vorne (weniger als ½ Tacho)',
      'Following too closely (less than half of speed in metres)',
      12,
    );
}
const seesRed = ({ apConn: c }, n) =>
  n.type === 'light' && !!c && sigState(n, c.in.id, TR.time, c.sigTurn || c.turn) !== 'g';
const waitsForOthers = (W) => W.waiting && !W.waitsForLearner && W.v < 3;
const justLeft = () => (EX.lastExit && EX.t - EX.lastExit.t < 4 ? EX.lastExit : null);
const SET_OFF_TOGETHER = 0.5;
function noteStanding(n) {
  const since = EX.rowStill?.n === n ? EX.rowStill.since : new Map();
  for (const W of TR.veh) {
    const near = W.jn === n || (W.apNode === n && W.apDist < 35 && !seesRed(W, n));
    if (near && (W.v < 1.5 || waitsForOthers(W))) since.set(W.id, EX.t);
    else if (EX.t - since.get(W.id) > SET_OFF_TOGETHER) since.delete(W.id);
  }
  EX.rowStill = { n, since };
}
const stopsBeforeLine = (P) => P.acc < 0 && (P.v * P.v) / (-2 * P.acc) < P.apDist;
function wayIn(P, t) {
  const braking = Math.max(0, -(P.acc || 0));
  const rolls = braking > 0 ? Math.min(t, P.v / braking) : t;
  return P.v * rolls - (braking * rolls * rolls) / 2;
}
const stoodLately = (W) => TR.time - Math.max(W.waitedAt ?? -99, W.stillAt ?? -99) < 6;
const rowTaken = (W) => EX.rowTaken?.from === W && EX.t - EX.rowTaken.t < 8;
const cameTowards = (W, n) => EX.rowAhead.get(W)?.n === n && EX.t - EX.rowAhead.get(W).t < 3;
const letLearnerStart = (W, n) => TR.time - (W.waitedAt || -9) < 2.5 || stoodWhenLearnerCame(W, n);
function rowFault(W, n) {
  const P = EX.P;
  if (P.jx) P.jx.row = true;
  if (rowTaken(W) && EX.rowTaken.slight) EX.faults.splice(EX.faults.indexOf(EX.rowTaken.slight), 1);
  EX.rowTaken = { from: W, t: EX.t };
  const bike = W.type === 'bike';
  exFault(
    'row',
    3,
    'VB',
    bike
      ? 'Nichtbeachten des Vorrangs eines Radfahrers beim Abbiegen (Gefährdung)'
      : n.bend
        ? 'Nichtbeachten der abknickenden Vorfahrt (Zusatzzeichen 1002): Gefährdung eines Vorfahrtberechtigten'
        : n.quiet
          ? 'Beim Ausfahren aus dem verkehrsberuhigten Bereich die Vorfahrt nicht beachtet (§ 10 StVO)'
          : 'Nichtbeachten der Vorfahrt (Gefährdung eines anderen Verkehrsteilnehmers)',
    bike
      ? 'Endangered a cyclist while turning (ignored their priority)'
      : 'Ignored right of way – endangered another vehicle',
    4,
    { simCaused: stoodLately(W) },
  );
}
const TURNED_BEFORE_BIKE = [
  'Vor dem Radfahrer neben Ihnen abgebogen: Er fährt geradeaus und hat Vorrang (§ 9 Abs. 3 StVO)',
  'Turned in front of the cyclist beside you: they are going straight on and go first (§ 9 (3) StVO)',
];
function turnsBeforeBike(W, its, pc) {
  const b = EX.bikesNear.get(W);
  if (!EX.P.jx || !b || EX.t - b.waitedT > WAITED_TOGETHER.seconds) return false;
  if (pc.turn !== 'right' || its.turn !== 'straight' || !goesFirst(W, its, pc)) return false;
  if (!W.lead?.isPlayer || W.leadGap > WAITED_TOGETHER.reach || W.waiting) return false;
  b.waitedT = -99;
  const slight = rowTaken(W) ? null : exFault('rowH', 2, 'VB', ...TURNED_BEFORE_BIKE, 6);
  if (slight) EX.rowTaken = { from: W, t: EX.t, slight };
  return true;
}
function meetsAfter(P, way, at, near) {
  const h = P.h + (((P.yawRate || 0) * way) / P.v) * 0.5;
  return hyp(P.x + Math.cos(h) * way - at.x, P.z + Math.sin(h) * way - at.z) < near;
}
export function rowCheck() {
  const P = EX.P;
  const n = P.jx ? P.jx.node : P.apNode && P.apDist < 2 ? P.apNode : null;
  if (!n) {
    if (!justLeft()) EX.rowStill = null;
    return;
  }
  if (EX.rowStill?.n !== n || P.v < 0.8) noteStanding(n);
  if (P.v < 0.8 || (!P.jx && stopsBeforeLine(P))) return;
  const pc = P.jx ? P.conn : P.apConn;
  if (!pc || (P.jx && P.jx.row)) return;
  for (const W of TR.veh) {
    let wc = null;
    if (W.jn === n && W.conn) wc = W.conn;
    else if (W.apNode === n && W.apConn && W.apDist < 35) wc = W.apConn;
    if (!wc || meetsInMouth(pc, wc) || turnsBeforeBike(W, wc, pc)) continue;
    if (W.tookPrio || letLearnerStart(W, n)) continue;
    if (n.type === 'roundabout' && P.jx && P.jx.ring && !P.jx.ring.has(W.id)) continue;
    let must = goesFirst(W, wc, pc);
    if (n.type === 'roundabout' && W.jn === n && n.cr[pc.id + '|' + wc.id] && (!P.jx || P.s < 9)) must = true;
    if (!must) continue;
    const tooLate = takesWayOf(wc, pc, HARDEST_STOP);
    if (tooLate && cameTowards(W, n) && W.brakesFor === P) {
      rowFault(W, n);
      return;
    }
    if (W.v < 1.5) continue;
    const lim = W.type === 'bike' ? 1.7 : 2.3;
    const ring = n.type === 'roundabout';
    for (let t = 0.3; t < (ring ? 1.7 : 2.2); t += 0.3) {
      let poly = W.poly;
      let s = W.s + W.v * t;
      if (s > poly.len && !W.conn && W.next) {
        s -= poly.len;
        poly = W.next.poly;
      }
      const q = poly.at(s);
      if (meetsAfter(P, P.v * t, q, lim) && meetsAfter(P, wayIn(P, t), q, lim)) {
        if (!tooLate) {
          EX.rowAhead.set(W, { n, t: EX.t });
          break;
        }
        rowFault(W, n);
        return;
      }
    }
  }
}
const AMBER = { reaction: 0.7, slow: 1.5, push: 0.5 };
const settingOff = (P) => P.v < AMBER.slow && P.acc > AMBER.push;
function amberStop(P) {
  const gained = clamp(P.acc || 0, 0, 3);
  const speed = P.v + gained;
  return P.v + gained / 2 + (speed * speed) / 8;
}
const stoodWhenLearnerCame = (W, n) => EX.rowStill?.n === n && EX.rowStill.since.has(W.id);
const TURN_AHEAD = 20;
function turnsInFrontOf(W) {
  const { jx, apNode: n, apConn: conn, apDist } = EX.P;
  if (jx || W.type !== 'bike' || !n || W.apNode !== n || apDist > TURN_AHEAD || apDist > W.apDist) return null;
  return conn && W.apConn && turnsAcross(conn, W.apConn) ? { n, conn } : null;
}
function priorityOver(W) {
  const { jx, conn } = EX.P;
  const left = justLeft();
  const at = jx
    ? { n: jx.node, conn, ring: jx.ring, jx }
    : turnsInFrontOf(W) || (left && { n: left.node, conn: left.conn, ring: left.ring });
  if (!at?.conn) return null;
  const { n } = at;
  if (n.type === 'roundabout' && at.ring && !at.ring.has(W.id)) return null;
  const its = [W.conn, W.apNode === n ? W.apConn : null, W.lastConn].find((c) => c?.node === n);
  if (!its) return null;
  return goesFirst(W, its, at.conn) || (n.type === 'roundabout' && n.cr[at.conn.id + '|' + its.id])
    ? { ...at, its }
    : null;
}
const onTheRoadAhead = (P) =>
  (EX.ballEv && !EX.ballEv.done) ||
  (EX.doorEv && !EX.doorEv.done) ||
  TR.peds.some((p) => p.onRoad && hyp(p.x - P.x, p.z - P.z) < 30);
const LATEST_STOP = { brake: 5, reacts: 0.2 };
const HARDEST_STOP = { brake: 8, reacts: 0 };
function takesWayOf(its, own, stop = LATEST_STOP) {
  const P = EX.P;
  const way = range(its, own);
  if (!way || (P.jx?.node !== own.node && P.apNode !== own.node)) return true;
  const front = P.jx ? P.s + P.len / 2 : -P.apDist;
  return front + P.v * stop.reacts + (P.v * P.v) / (2 * stop.brake) > way[0];
}
const onlyBehind = (W, its, own) => its.in === own.in && W.type !== 'bike' && !W.forced.inside;
export const forcedByLearner = (W, its, own) =>
  hadToBrake(W) && W.forced.node === own.node && !onlyBehind(W, its, own) && takesWayOf(its, own);
const letsLearnerGo = (W) =>
  !!EX.rowStill?.since.has(W.id) || waitsForOthers(W) || (!W.waitsForLearner && TR.time - (W.stillAt ?? -9) < 2.5);
function comesFromOtherStreet(P, W) {
  const own = P.jx ? P.conn : P.apConn;
  if (!own) return null;
  const its = W.jn === own.node ? W.conn : W.apNode === own.node ? W.apConn : null;
  return its && its.in !== own.in ? { its, own } : null;
}
function stopsForPriority(P, W) {
  const at = P.jx ? null : comesFromOtherStreet(P, W);
  return !!at && !takesWayOf(at.its, at.own);
}
function cutIn(W) {
  if (comesFromOtherStreet(EX.P, W) || (EX.t - EX.offKerbT >= PULL_OUT_S && !movesOffKerb())) return false;
  exFault(
    'pullcut',
    2,
    'VB',
    'Vermeidbare Behinderung des fließenden Verkehrs beim Anfahren',
    'Pulled out into the path of moving traffic',
    8,
  );
  return true;
}
const CUT_BACK = { passed: 15, inFront: 2, tooClose: 10, over: 0.5, swing: 0.5 };
function justPassed(W) {
  const b = EX.bikesNear.get(W);
  return b && EX.t - b.passedT < CUT_BACK.passed && EX.t - b.tooCloseT > CUT_BACK.tooClose ? b : null;
}
const passedBeforeTurn = (W) => !!turnsInFrontOf(W) && !!justPassed(W);
function cutBack(W) {
  const b = justPassed(W);
  if (!b || EX.t - (b.inFrontT ?? EX.t) > CUT_BACK.inFront || movedBack(EX.P, b) < CUT_BACK.over) return null;
  if (swungOut(EX.P, W, b) > CUT_BACK.swing) return null;
  return exFault(
    'bikecut',
    2,
    'VB',
    'Nach dem Überholen zu früh wieder eingeordnet: Radfahrer musste stark bremsen (§ 5 Abs. 4 StVO)',
    'Moved back in too early after passing: the cyclist had to brake hard',
    8,
  );
}
function forcedNode(P, W, left) {
  if (P.jx) return P.jx.node;
  if (turnsInFrontOf(W)) return P.apNode;
  if (
    left &&
    (W.jn === left.node || W.apNode === left.node || (W.lastConn?.node === left.node && W.e === P.e && W.idx === P.dir))
  )
    return left.node;
  return P.apNode;
}
function forcedBrakes() {
  const P = EX.P;
  if (TR.events.some(({ type }) => type === 'forcedBrake') && (EX.t - EX.ab.moveT < 3 || EX.t - EX.ab.lcT < 4))
    exFault(
      'abcut',
      2,
      'VB',
      'Vermeidbare Behinderung des nachfolgenden Verkehrs beim Einfädeln oder Fahrstreifenwechsel',
      'Cut in front of traffic when merging or changing lanes',
      8,
    );
  const hazard = onTheRoadAhead(P);
  const left = justLeft();
  noteForced(
    P,
    (W) => hazard || letsLearnerGo(W) || stopsForPriority(P, W),
    (W) => forcedNode(P, W, left),
  );
  for (const W of TR.veh) {
    if (!P.jx && W.e === P.e && ridesAgainstOneWay(W)) continue;
    if ((brakesHardFor(W, P) && cutIn(W)) || !hadToBrake(W)) continue;
    if (rowTaken(W)) {
      EX.rowTaken.t = EX.t;
      continue;
    }
    const at = priorityOver(W);
    if (!at || !(forcedByLearner(W, at.its, at.conn) || (W.forced.node === at.n && passedBeforeTurn(W)))) {
      const slight = cutBack(W);
      if (slight) EX.rowTaken = { from: W, t: EX.t, slight };
      continue;
    }
    if (cameTowards(W, at.n)) {
      rowFault(W, at.n);
      continue;
    }
    const [de, en] = whoAndWhere(W, at.its, at.conn);
    const slight = exFault(
      'rowH',
      2,
      'VB',
      `Vorfahrt nicht beachtet: ${de} musste stark bremsen (§ 8, § 9 StVO)`,
      `Did not give way: ${en} had to brake hard (§ 8, § 9 StVO)`,
      6,
      { simCaused: !W.forced.atLine && stoodLately(W) },
    );
    if (slight) EX.rowTaken = { from: W, t: EX.t, slight };
  }
}
function clearOfCar(p, ch, sh) {
  const P = EX.P;
  const side = -(p.x - P.x) * sh + (p.z - P.z) * ch;
  const away = -p.dirX * sh + p.dirZ * ch;
  return Math.abs(side) >= 2.6 && side * away > 0;
}
const PUSHED = { speed: 3, seconds: 2.5 };
export function pedChecks() {
  const P = EX.P;
  const ch = Math.cos(P.h);
  const sh = Math.sin(P.h);
  const e = P.e;
  if (e && e.zebra != null && !P.jx) {
    const fs = P.es + (P.dir === 0 ? 2.15 : -2.15);
    const zl = e.zebra + (P.dir === 0 ? -2.5 : 2.5);
    if (EX.prevFs != null && (EX.prevFs - zl) * (fs - zl) <= 0 && P.v > 0.5) {
      for (const p of TR.peds)
        if (p.zebra && p.e === e) {
          if (p.state === 'cross' && p.onRoad && !clearOfCar(p, ch, sh))
            exFault(
              'zebra',
              3,
              'VB',
              'Nichtbeachten des Vorrangs am Fußgängerüberweg (Gefährdung eines Fußgängers)',
              'Endangered a pedestrian on the zebra crossing',
              5,
            );
          else if (p.state === 'wait' && p.waitT > 2)
            exFault(
              'zebra',
              2,
              'VB',
              'Nichtbeachten des Vorrangs am Fußgängerüberweg (wartender Fußgänger)',
              'Did not let a waiting pedestrian cross at the zebra crossing',
              5,
            );
        }
    }
    EX.prevFs = fs;
    const zd = P.dir === 0 ? zl - fs : fs - zl;
    if (zd > 0 && zd < 12 && P.v < 0.2 && TR.peds.some((p) => p.zebra && p.e === e && p.state === 'cross'))
      exPraise('zebraok', 'Fußgänger am Überweg vorgelassen', 'Let the pedestrian cross at the zebra crossing', 40);
  } else EX.prevFs = null;
  if (e && !P.jx) {
    const fs = P.es + (P.dir === 0 ? 2.15 : -2.15);
    for (const p of TR.peds)
      if (p.turnCross && p.e === e && !p.judged) {
        if (p.prevFs != null && (p.prevFs - p.cs) * (fs - p.cs) <= 0 && P.v > 0.5) {
          p.judged = true;
          const dy = -(p.x - P.x) * sh + (p.z - P.z) * ch;
          if (p.onRoad && Math.abs(dy) < 2.6)
            exFault(
              'pedturn',
              3,
              'VB',
              'Nichtbeachten des Vorrangs von Fußgängern beim Abbiegen (Gefährdung, § 9 Abs. 3 StVO)',
              'Did not let a pedestrian cross when turning – endangered them',
              6,
            );
          else if (
            (p.onRoad && !clearOfCar(p, ch, sh)) ||
            (p.state === 'kerb' && p.t - p.kerbT > 2.5 && EX.t - (p.t - p.kerbT) < (EX.lastEnterT ?? Infinity) - 0.3) ||
            (P.v > PUSHED.speed && EX.t - (p.pushedT ?? -Infinity) < PUSHED.seconds)
          )
            exFault(
              'pedturn',
              2,
              'VB',
              'Nichtbeachten des Vorrangs von Fußgängern beim Abbiegen (§ 9 Abs. 3 StVO)',
              'Did not let pedestrians cross the street you turned into',
              6,
            );
          else if (p.state === 'leave')
            exPraise(
              'pedturnok',
              'Beim Abbiegen die Fußgänger über die Straße gelassen',
              'Let the pedestrians cross when turning',
              40,
            );
        }
        p.prevFs = fs;
      }
  }
  for (const p of TR.peds)
    if (p.onRoad && !p.ball) {
      const dx = (p.x - P.x) * ch + (p.z - P.z) * sh;
      const dy = -(p.x - P.x) * sh + (p.z - P.z) * ch;
      if (P.v > 3 && dx > -1 && dx < 3.5 && Math.abs(dy) < 1.9)
        exFault(
          'pednear',
          2,
          'VB',
          p.child ? 'Kind auf der Fahrbahn gefährdet (zu schnell/zu dicht vorbeigefahren)' : 'Fußgänger gefährdet',
          p.child ? 'Endangered a child on the road' : 'Endangered a pedestrian',
          6,
        );
    }
}
function collisionCheck(frame) {
  if (EX.crash) return;
  const P = EX.P;
  let time = Infinity;
  let hit;
  let kind;
  const consider = (other, group) => {
    const t = contactTime(P, other, frame);
    if (t < time) {
      time = t;
      hit = other;
      kind = group;
    }
  };
  for (const p of TR.peds) if (crossingDuringStep(p, frame)) consider(p, 'person');
  for (const w of TR.veh) consider(w, 'traffic');
  for (const w of TR.ab) consider(w, 'motorway');
  for (const w of TR.trams) consider(w, 'tram');
  for (const w of parkedNear(P, 14)) consider(w, 'parked');
  const obstacles = listGrid(OBST, CELL, (o) => hyp(o.hl, o.hw) + 1);
  for (const i of listNear(obstacles, P.x, P.z, 5, NEAR)) consider(OBST[i], 'wall');
  if (!hit) return;
  const speed = P.v;
  const at = kind === 'traffic' && speed > 0.8 ? priorityOver(hit) : null;
  const impact = { kind, hit, sv: P.sv, yawRate: P.yawRate };
  if (frame) stopAtImpact(P, frame, time, hit);
  if (at && (!rowTaken(hit) || EX.rowTaken.slight) && !hit.tookPrio && !hit.runsRed && !stoodWhenLearnerCame(hit, at.n))
    rowFault(hit, at.n);
  if (kind === 'person')
    exCrash(
      'pedhit',
      hit.child ? 'Kind angefahren' : 'Fußgänger angefahren',
      hit.child ? 'Hit a child' : 'Hit a pedestrian',
    );
  else if (kind === 'wall') exCrash('wall', 'Gegen ein Hindernis gefahren', 'Hit an obstacle');
  else if (kind === 'motorway') exCrash('crash', 'Zusammenstoß auf der Autobahn', 'Collision on the Autobahn');
  else if (kind === 'tram') exCrash('crash', 'Zusammenstoß mit einer Straßenbahn', 'Collision with a tram');
  else if (kind === 'parked' && !hit.v) exCrash('crash', 'Haltendes Fahrzeug angefahren', 'Hit a parked vehicle');
  else
    exCrash(
      'crash',
      hit.type === 'bike' ? 'Zusammenstoß mit einem Radfahrer' : 'Zusammenstoß mit einem anderen Fahrzeug',
      hit.type === 'bike' ? 'Collision with a cyclist' : 'Collision with another vehicle',
    );
  Object.assign(EX.crash, { speed, fraction: time, impact });
}

const entryEnd = () => (CW.accel ? CW.accel[1] : CW.exits[Object.keys(CW.exits)[0]]);
function laneZone(d) {
  if (CW.laneE.length === 2) return d > CW.dLaneSep ? 0 : 1;
  return clamp(Math.round((CW.laneE[0] - d) / CW.lw), 0, CW.laneE.length - 1);
}
const entryRampId = () => MAP.role.abEntryRamp || 'r1';
function abStepOf() {
  const r = MAP.role;
  return r.abEntry ? { node: r.abEntry, out: r.exitRamp, ab: true } : { node: 'RE1', out: 'r2', ab: true };
}
const GORE = { wheel: 0.9, over: 0.1, seconds: 8 };
function lateExit(P, A) {
  if (!CW.gore) return;
  const [nose, end] = CW.gore;
  const { s, d } = CW.local(P.x, P.z);
  if (s < nose) {
    A.pastExit = typeof A.zone === 'number' && s > CW.decel[0];
    A.signalled = false;
  } else if (A.pastExit && s < end) {
    if (d + GORE.wheel < rightEdge(s) + GORE.over) return;
    Object.assign(A, { pastExit: false, goreT: EX.t });
    exFault(
      'gore',
      2,
      'FP',
      'Sperrfläche oder durchgezogene Linie zur Ausfahrt überfahren',
      'Crossed the hatched area or the solid line into the exit lane',
      10,
    );
  } else if (A.pastExit) {
    A.pastExit = false;
    if (A.signalled) wrongSignalFault();
  }
}
export function onGore(P) {
  if (EX.t - EX.ab.goreT > GORE.seconds || CW.local(P.x, P.z).s > CW.gore[1]) return false;
  return MAP.edges[MAP.role.exitRamp].poly.project(P.x, P.z).d < 0;
}
function abCheck(dt) {
  const P = EX.P;
  const A = EX.ab;
  if (!CW.on) {
    A.zone = null;
    return null;
  }
  lateExit(P, A);
  if (CW.chain && !(P.loc && CW.chain.includes(P.loc.e.id))) {
    A.zone = null;
    return null;
  }
  const F = CW.local(P.x, P.z);
  const near = P.loc && P.loc.e.oneway && P.loc.dist < P.loc.e.hw + 0.5;
  const onRamp = CW.chain
    ? (near && F.s < entryS()) || (F.s > CW.decel[1] && F.d > rightEdge(F.s))
    : near && (F.s < entryS() || F.s > CW.decel[1]);
  if (
    onRamp ||
    F.s < CW.s0 ||
    F.s > CW.s1 ||
    F.d > CW.dOuterE - (CW.dEdgeE - rightEdge(F.s)) + 2.2 ||
    F.d < CW.dMedE - 2.5
  ) {
    A.zone = null;
    return null;
  }
  const inAcc = !!CW.accel && F.s >= CW.accel[0] - (CW.chain ? 20 : 5) && F.s <= CW.accel[1] + CW.taper;
  const inDec = F.s >= CW.decel[0] - CW.taper && F.s <= CW.decel[1] + 5;
  const zone = F.d > rightEdge(F.s) ? (inAcc || inDec ? 'aux' : 'shoulder') : laneZone(F.d);
  const prev = A.zone;
  if (prev == null) {
    A.ahead = null;
    EX.timers.abslow = 0;
    EX.timers.abfast = 0;
  }
  const limit = CW.limitAt(F.s);
  const clearWeather = !(SIM.env?.fog || SIM.env?.rain || SIM.env?.wet || SIM.env?.snow);
  const clearRoad = clearWeather && !(CW.drop && F.s >= CW.drop[0] - 150 && F.s <= CW.drop[1] + 100) && !P.e?.noAI;
  if (zone === 'aux' && inAcc && (prev !== 'aux' || EX.leadGap < 45 || P.v < 1)) A.runStart = F.s;
  if (typeof zone === 'number') {
    const noReason = prev === zone && clearRoad && EX.leadGap > 60 && F.s >= CW.decel[0] - 150;
    const from = P.brakeIn >= 0.1 ? Math.min(A.v, ms(Math.min(limit, 130))) : Math.min(A.v, P.v);
    A.braked = noReason ? Math.max(0, A.braked + from - P.v) : 0;
  }
  A.v = P.v;
  A.zone = zone;
  if (Math.abs(P.v * Math.sin(CW.localHeading(F.s, P.h))) > 0.3) A.moveT = EX.t;
  const st = EX.plan[0];
  if (!st || !st.ab) EX.plan.unshift(abStepOf());
  const rank = (z) => (typeof z === 'number' ? z : -1);
  if (prev != null && prev !== zone && prev !== 'shoulder' && zone !== 'shoulder') {
    const side = rank(zone) > rank(prev) ? -1 : 1;
    const de = sideDe(side);
    const en = sideEn(side);
    const what = prev === 'aux' ? 'Einfädeln' : zone === 'aux' ? 'Ausfädeln' : 'Fahrstreifenwechsel';
    const whatE = prev === 'aux' ? 'Merging' : zone === 'aux' ? 'Exiting' : 'Lane change';
    if (!indHeld(side, 1.2)) laneSignalFault(side, what, whatE);
    const from = latStart(side);
    if (!mirrorOk(side, from))
      exFault('lcMir', 1, 'VB', what + ': unzureichende Verkehrsbeobachtung (Spiegel)', whatE + ': no mirror check', 3);
    const shr = shJudge(side, from, EX.t + LOOK_WIN.shAfter);
    if (shr) {
      let near = false;
      const lz = zone === 'aux' ? CW.dAux : CW.laneE[zone];
      for (const c of TR.ab)
        if (c.dir > 0 && Math.abs(c.d - lz) < 2.6 && c.s - F.s > -45 && c.s - F.s < 12) near = shSerious(shr);
      exFault(
        'lcSh',
        near ? 2 : 1,
        'VB',
        what +
          ': fehlende Verkehrsbeobachtung (Schulterblick nach ' +
          de +
          ')' +
          (near ? ' (Fahrzeug im toten Winkel möglich)' : ''),
        whatE + ': no shoulder check to the ' + en + (near ? ' (vehicle nearby)' : ''),
        3,
      );
    }
    const flow = TR.ab.filter((c) => c.dir > 0 && Math.abs(c.d - CW.laneE[0]) < 1.6 && Math.abs(c.s - F.s) < 120);
    const target = Math.min(limit, 100, ...flow.map((c) => kmh(c.v)));
    const run = F.s - (A.runStart ?? entryS());
    if (prev === 'aux' && inAcc && clearRoad && run >= 100 && target - kmh(P.v) > 15 && EX.leadGap > 30)
      exFault(
        'mergeslow',
        1,
        'GA',
        'Beim Einfädeln deutlich langsamer als der Verkehr auf der Autobahn (§ 18 StVO)',
        'Merged well below the speed of traffic despite room to accelerate',
        5,
      );
    if (zone === 'aux' && inDec && clearRoad && kmh(A.braked) > 15 && EX.leadGap > 60)
      exFault(
        'exitslow',
        1,
        'GA',
        'Vermeidbares Verzögern auf dem durchgehenden Fahrstreifen vor dem Ausfädelungsstreifen',
        'Braked hard on the main carriageway before the exit lane',
        5,
      );
    if (
      prev === 'aux' &&
      zone === 0 &&
      !(EX.cool.lcInd > EX.t) &&
      !(EX.cool.lcMir > EX.t) &&
      !(EX.cool.lcSh > EX.t) &&
      !(EX.cool.mergeslow > EX.t)
    )
      exPraise(
        'mergeok',
        'Zügig und sicher auf die Autobahn eingefädelt',
        'Merged onto the Autobahn briskly and safely',
        30,
      );
    A.lcT = EX.t;
  }
  if (zone === 'shoulder' && P.v > 1)
    exFault('shoulder', 2, 'FP', 'Unzulässiges Befahren des Seitenstreifens', 'Drove on the hard shoulder', 10);
  const k = kmh(P.v);
  const main = typeof zone === 'number';
  const right = main && zone > 0 ? CW.laneE[zone - 1] : CW.laneE[0];
  const rightGone = main && zone === CW.dropN && laneClosed(F.s);
  let rightFree = true;
  let passing = false;
  const candidates = new Set();
  const queue = TR.ab.some((c) => c.dir > 0 && Math.abs(c.s - F.s) < 80 && kmh(c.v) <= 60);
  const joining = CW.gain != null && F.s < CW.gain + 250;
  for (const c of TR.ab)
    if (c.dir > 0) {
      const dx = c.s - F.s;
      if (Math.abs(c.d - right) < 2.6 && dx > -25 && dx < 160) rightFree = false;
      if (
        main &&
        prev === zone &&
        !joining &&
        !queue &&
        k > 60 &&
        Math.abs(dx) < 60 &&
        CW.laneE.some((d, i) => i > zone && Math.abs(c.d - d) < 1)
      ) {
        const separation = (P.len + c.len) / 2;
        if (dx > separation || A.ahead?.has(c)) {
          if (dx < -separation) passing = true;
          else candidates.add(c);
        }
      }
    }
  A.ahead = candidates;
  if (tm('keepR', main && zone > 0 && !rightGone && rightFree && F.s < CW.decel[0] - 100, dt) > 12)
    exFault(
      'keepR',
      1,
      'FP',
      'Nichteinhalten des Rechtsfahrgebots (links geblieben, obwohl rechts frei)',
      'Stayed in the left lane although the right lane was free',
      30,
    );
  if (passing && k > 60)
    exFault('passR', 2, 'VB', 'Unzulässiges Überholen auf der rechten Seite', 'Overtook on the right', 20);
  if (
    tm(
      'abslow',
      main &&
        clearRoad &&
        !queue &&
        limit >= 100 &&
        k < 80 &&
        EX.leadGap > 80 &&
        F.s > entryEnd() + 150 &&
        F.s < CW.decel[0] - 80,
      dt,
    ) > 8
  )
    exFault(
      'abslow',
      1,
      'GA',
      'Zu langsames Fahren ohne triftigen Grund auf der Autobahn',
      'Drove slowly for a prolonged period on a clear Autobahn',
      25,
    );
  if (tm('abfast', k > 140 && CW.limitAt(F.s) === Infinity, dt) > 4)
    exFault(
      'abfast',
      0,
      'GA',
      'Hinweis: Auf der Autobahn werden 130 km/h empfohlen',
      'Advice: the recommended Autobahn speed is 130 km/h',
      30,
    );
  if (prev === 'aux' && zone === 'shoulder' && CW.accel && F.s > CW.accel[1])
    exFault(
      'auxend',
      2,
      'GA',
      'Einfädelungsstreifen bis zum Ende befahren, ohne einzufädeln',
      'The acceleration lane ended without merging',
      10,
    );
  const join = CW.joins.some(([s0, s1]) => F.s > s0 && F.s < s1);
  if (F.d - 0.9 < CW.dMedE - CW.barrierAt(F.s)) exCrash('rail', 'Mittelleitplanke berührt', 'Hit the central barrier');
  else if (!join && F.d + 0.9 > (zone === 'aux' ? CW.dAuxOuter : CW.dOuterE - (CW.dEdgeE - rightEdge(F.s))) + 1.1)
    exCrash('rail', 'Leitplanke berührt', 'Hit the crash barrier');
  if (!A.exitSaid && F.s > CW.exitCall && F.s < CW.decel[0]) {
    A.exitSaid = true;
    if (!EX.roam)
      exSay('Bitte verlassen Sie die Autobahn an der nächsten Ausfahrt.', 'Please take the next exit.', '↱');
    if (!EX.roam && MAP.info.city) EX.said.until = EX.plan.find((st) => st.ab) || null;
  }
  if (main && F.s > CW.decel[1] + 45 && MAP.info.city) missedExit();
  else if (main && F.s > CW.decel[1] + 45) {
    A.exitSaid = false;
    A.zone = null;
    const back = CW.world(CW.backTo, CW.laneE[0]);
    EX.teleport = { x: back.x, z: back.z, h: CW.worldHeading(CW.backTo, 0), v: ms(100), clear: 90 };
    if (EX.roam) exSay('Wir fahren hier weiter.', 'We carry on from here.', '');
    else
      exSay(
        'Ausfahrt verpasst. Ich setze Sie vor die Ausfahrt zurück.',
        'You missed the exit. I am putting you back before it.',
        '↱',
      );
  }
  return zone;
}

function missedExit() {
  const A = EX.ab;
  const C = MAP.ab && MAP.ab.list[CW.name];
  if (C && C.next && useAutobahn(MAP, C.next)) {
    const st = abStepOf();
    const k = EX.plan.findIndex((q) => q.ab);
    if (k >= 0) EX.plan[k] = st;
    else EX.plan.unshift(st);
    A.exitSaid = true;
    A.last = false;
    EX.calmT = EX.t;
    if (EX.roam) return;
    exSay(
      'Fahren Sie bitte bis zur nächsten Ausfahrt und dort ab.',
      'Please drive on to the next exit and leave there.',
      '↱',
    );
    EX.said.until = st;
  } else if (!A.last && !EX.roam) {
    A.last = true;
    exSay('An der nächsten Ausfahrt bitte raus.', 'Please leave at the next exit.', '↱');
  }
}
function turnBack() {
  const C = MAP.ab && MAP.ab.list[CW.name];
  if (!C || !C.after || !abSwitch(C.after)) return;
  EX.ab.last = false;
  reroute(EX.P.e, EX.P.dir);
}

const BRAKE_ORDER = { after: 1.2, quiet: 4.5, explained: 9.5, least: 4, room: 40, lastSeconds: 1.2 };
const explained = (T, P) =>
  EX.t - T.t > BRAKE_ORDER.explained ||
  (EX.t - T.t > BRAKE_ORDER.least && P.apDist < BRAKE_ORDER.room + P.v * BRAKE_ORDER.lastSeconds);
const brakingStreet = () =>
  EX.task?.type === 'gb' ? EX.task.edge || MAP.role.gb : EX.plan.find(({ task }) => task === 'gb')?.out;
function taskStep(dt) {
  const P = EX.P;
  if (EX.gbPending && !EX.task && P.e?.id === MAP.role.gb && !P.jx && P.apDist > 70) {
    EX.gbPending = false;
    EX.task = { type: 'gb', st: 0, t: EX.t };
  }
  const T = EX.task;
  TR.keepsFree = brakingStreet();
  TR.learnerBacksUp = T?.type === 'park' || manoeuvring();
  if (T?.type !== 'box') TR.keepClear = null;
  pullOutStep();
  if (!T) return;
  if (T.type === 'gb') {
    const on = P.e && P.e.id === (T.edge || MAP.role.gb) && !P.jx;
    if (T.st === 0 && EX.t - T.t > BRAKE_ORDER.after && !(EX.t - EX.said?.t < BRAKE_ORDER.quiet)) {
      T.st = 1;
      exSay(
        'Wir führen jetzt eine Gefahrbremsung durch. Beschleunigen Sie bitte auf 30 km/h. Auf mein Kommando „Jetzt“ bremsen Sie mit höchstmöglicher Verzögerung bis zum Stillstand.',
        'Emergency stop: speed up to 30 km/h. When I say "Jetzt", brake as hard as you can until the car stops.',
        '!',
      );
      T.t = EX.t;
    } else if (T.st === 1) {
      if (
        on &&
        kmh(P.v) >= 27 &&
        kmh(P.v) <= 33 &&
        P.apDist > BRAKE_ORDER.room &&
        EX.leadGap > 26 &&
        !vulnerableNear(26) &&
        !TR.veh.some((w) => {
          const r = relPos(w);
          return r.dx < 0 && r.dx > -Math.max(15, w.v * 2) && Math.abs(r.dy) < 2;
        }) &&
        explained(T, P)
      ) {
        T.st = 2;
        T.t0 = EX.t;
        T.v0 = P.v;
        T.d0 = EX.dist;
        T.react = null;
        exSay('Jetzt!', 'Now!', '!');
      } else if (!on || P.apDist < BRAKE_ORDER.room) {
        EX.task = null;
        EX.gbPending = !brakeLater();
        if (!EX.gbPending)
          exSay(
            'Die Gefahrbremsung holen wir später nach. Bitte fahren Sie weiter.',
            'We will do the emergency stop later. Please continue.',
            '',
          );
        else
          exSay(
            'Die Gefahrbremsung lassen wir aus. Bitte fahren Sie weiter.',
            'We will skip the emergency stop. Please continue.',
            '',
          );
      }
    } else if (T.st === 2) {
      const bIn = P.brakeIn || 0;
      if (T.react == null && bIn > 0.1) T.react = EX.t - T.t0;
      if (T.react != null) {
        if (T.full == null && bIn >= 0.95) T.full = EX.t - T.t0 - T.react;
        if (bIn >= 0.5) T.firm = true;
        else if (P.v > 0.3 && (T.firm || bIn <= 0.1)) T.rel = true;
      }
      if (P.v < 0.3 || EX.t - T.t0 > 6) {
        const d = EX.dist - T.d0;
        const ok = P.v < 0.3 && T.react != null && T.react < 1.3 && T.full != null && T.full <= 1.1 && !T.rel;
        if (ok)
          exFault(
            'gbok',
            0,
            'FB',
            'Abbremsen mit höchstmöglicher Verzögerung gut ausgeführt (Bremsweg ' + d.toFixed(1) + ' m)',
            'Emergency stop done well (stopped in ' + d.toFixed(1) + ' m)',
            1,
          );
        else
          exFault(
            'gb',
            T.react == null ? 2 : 1,
            'FB',
            'Abbremsen mit höchstmöglicher Verzögerung: zu spät oder nicht mit voller Kraft gebremst',
            'Emergency stop: braked too late or not hard enough',
            1,
          );
        EX.task = null;
        if (P.v < 0.3) willPullOut('brake');
        exSay('Danke. Bitte fahren Sie weiter und folgen Sie dem Straßenverlauf.', 'Thank you. Please continue.', '');
      }
    }
  } else if (T.type === 'park') parkStep(dt, T);
  else if (T.type === 'box') boxStep(dt, T);
  else if (T.corner) cornerStep(dt, T);
}
export function parkPose() {
  const P = EX.P;
  const e = MAP.edges[MAP.role.park];
  const g = e.bay.gap;
  const pr = e.poly.project(P.x, P.z);
  const q = e.poly.at(pr.s);
  const back = e.bay.side > 0 ? 1 : -1;
  const tH = Math.atan2(q.dz * back, q.dx * back);
  const dh = wrapPi(P.h - tH);
  const lat = pr.d * back;
  const u = pr.s * back;
  const kerb = e.hw + 2.5;
  let maxLat = -1e9;
  let u0 = 1e9;
  let u1 = -1e9;
  for (const fx of [P.len / 2, -P.len / 2])
    for (const fy of [P.wid / 2, -P.wid / 2]) {
      const cl = lat + fx * Math.sin(dh) + fy * Math.cos(dh);
      const cu = u + fx * Math.cos(dh) - fy * Math.sin(dh);
      maxLat = Math.max(maxLat, cl);
      u0 = Math.min(u0, cu);
      u1 = Math.max(u1, cu);
    }
  const gu0 = Math.min(g.s0 * back, g.s1 * back);
  const gu1 = Math.max(g.s0 * back, g.s1 * back);
  return {
    e,
    dh,
    lat,
    u,
    kerb,
    kerbGap: kerb - maxLat,
    front: gu1 - u1,
    rear: u0 - gu0,
    inGap: u0 > gu0 - 0.05 && u1 < gu1 + 0.05 && lat > kerb - 2.2,
    back,
    gu0,
    gu1,
  };
}
function parkStep(dt, T) {
  const P = EX.P;
  const e = MAP.edges[MAP.role.park];
  if (P.e && P.e !== e && P.e !== T.prev && !P.jx) {
    exFault(
      'parkBad',
      2,
      'FB',
      'Grundfahraufgabe „Rückwärtsfahren in eine Parklücke“ nicht durchgeführt (an der Lücke vorbeigefahren)',
      'Reverse parking not done (drove past the space)',
      1,
    );
    exSay(
      'Sie sind an der Parklücke vorbeigefahren. Die Fahrt ist damit beendet.',
      'You drove past the parking space. The drive ends here.',
      '',
    );
    exFinish();
    return;
  }
  if (P.e !== e || P.jx) return;
  const G = parkPose();
  const dirNow = P.sv > 0.12 ? 1 : P.sv < -0.12 ? -1 : 0;
  if (dirNow === -1 && T.revT == null) {
    T.revT = EX.t;
    T.moves = 1;
    T.lastDir = -1;
    if (EX.t - Math.max(EX.look.shL, EX.look.shR) > LOOK_WIN.reverse)
      exFault(
        'parkLook',
        1,
        'VB',
        'Unzureichende Verkehrsbeobachtung vor dem Rückwärtsfahren (Rundumblick, Schulterblick)',
        'No look round (shoulder check) before reversing',
        30,
      );
    if (EX.t - EX.indLast[1] > 10)
      exFault(
        'parkInd',
        1,
        'KO',
        'Unterlassene Fahrtrichtungsanzeige (rechts) vor dem Einparken',
        'No right indicator before parking',
        30,
      );
  } else if (dirNow && T.revT != null && dirNow !== T.lastDir) {
    T.moves++;
    T.lastDir = dirNow;
  }
  if (T.revT != null) {
    if (tm('parkFast', P.sv < -ms(8.5), dt) > 0.5)
      exFault(
        'parkFast',
        1,
        'GA',
        'Zu schnelles Rückwärtsfahren beim Einparken (Schrittgeschwindigkeit)',
        'Reversed too fast while parking (walking pace only)',
        10,
      );
    if (G.kerbGap < -0.35 && P.v > 0.05)
      exFault('parkKerb', 2, 'FP', 'Bordstein beim Einparken überfahren', 'Drove up onto the kerb while parking', 10);
    else if (G.kerbGap < -0.03 && P.v > 0.05)
      exFault('parkKerb', 1, 'FP', 'Bordstein beim Einparken berührt', 'Touched the kerb while parking', 10);
  }
  if (P.v >= 0.05) T.stillT = 0;
  else if (P.hand || P.gear === 'N' || !carComing(P, 3)) T.stillT += dt;
  const dhDeg = (Math.abs(G.dh) * 180) / Math.PI;
  const good = G.inGap && dhDeg < 6 && G.kerbGap < 0.5;
  if (T.revT == null && EX.inBay && T.stillT > 3) ((T.revT = EX.t - 0.01), (T.fwd = true));
  if (T.revT == null) return;
  if (!((T.stillT > 1.5 && (P.hand || P.gear === 'N' || good)) || T.stillT > 7 || EX.t - T.revT > 150)) return;
  const corr = Math.max(0, T.moves - 1);
  const bad = [];
  const badE = [];
  const minor = [];
  const minorE = [];
  if (T.fwd) {
    bad.push('vorwärts statt rückwärts eingeparkt');
    badE.push('parked forwards instead of reversing');
  }
  if (!G.inGap) {
    bad.push('Fahrzeug steht nicht vollständig in der Parklücke');
    badE.push('car not fully inside the space');
  }
  if (corr > 2) {
    bad.push(corr + ' Korrekturzüge (höchstens 2)');
    badE.push(corr + ' corrections (2 at most)');
  }
  if (dhDeg >= 12) {
    bad.push('deutlich schräg (' + dhDeg.toFixed(0) + '°)');
    badE.push('clearly at an angle (' + dhDeg.toFixed(0) + '°)');
  } else if (dhDeg >= 6) {
    minor.push('nicht parallel zum Bordstein (' + dhDeg.toFixed(0) + '°)');
    minorE.push('not parallel to the kerb (' + dhDeg.toFixed(0) + '°)');
  }
  const cm = Math.round(Math.max(0, G.kerbGap) * 100);
  if (G.kerbGap >= 0.8) {
    bad.push('zu weit vom Bordstein (' + cm + ' cm)');
    badE.push('too far from the kerb (' + cm + ' cm)');
  } else if (G.kerbGap >= 0.5) {
    minor.push('Abstand zum Bordstein zu groß (' + cm + ' cm)');
    minorE.push('too far from the kerb (' + cm + ' cm)');
  }
  if (bad.length)
    exFault(
      'parkBad',
      2,
      'FB',
      'Grundfahraufgabe „Rückwärtsfahren in eine Parklücke“ nicht erfüllt: ' + bad.concat(minor).join(', '),
      'Reverse parking not passed: ' + badE.concat(minorE).join(', '),
      1,
    );
  else if (minor.length)
    exFault(
      'parkMinor',
      1,
      'FB',
      'Einparken mit Mängeln: ' + minor.join(', '),
      'Parking with flaws: ' + minorE.join(', '),
      1,
    );
  else
    exPraise(
      'parkok',
      'Rückwärts eingeparkt: parallel, ' + cm + ' cm vom Bordstein, ' + corrections(corr)[0],
      'Reverse-parked: parallel, ' + cm + ' cm from the kerb, ' + corrections(corr)[1],
      1,
    );
  if (!P.hand)
    exFault(
      'parkHand',
      1,
      'FB',
      'Fahrzeug nach dem Abstellen nicht gegen Wegrollen gesichert (Handbremse)',
      'Did not secure the car with the handbrake after parking',
      1,
    );
  EX.task = null;
  if (EX.mode === 'exam')
    exSay('Danke. Damit ist die Prüfungsfahrt beendet.', 'Thank you. That is the end of the test.', '');
  exFinish();
}

export function doorTip(c) {
  const fx = Math.cos(c.h);
  const fz = Math.sin(c.h);
  const lx = fz;
  const lz = -fx;
  const a = Math.min(1, c.door || 0) * 1.15;
  const hx = c.x + fx * (c.len / 2 - 1.05) + (lx * c.wid) / 2;
  const hz = c.z + fz * (c.len / 2 - 1.05) + (lz * c.wid) / 2;
  return { x: hx + (-fx * Math.cos(a) + lx * Math.sin(a)) * 1.0, z: hz + (-fz * Math.cos(a) + lz * Math.sin(a)) * 1.0 };
}
function relPos(w) {
  const P = EX.P;
  const ch = Math.cos(P.h);
  const sh = Math.sin(P.h);
  return { dx: (w.x - P.x) * ch + (w.z - P.z) * sh, dy: -(w.x - P.x) * sh + (w.z - P.z) * ch };
}
const SIREN = { near: 50, patience: 5 };
function sirenFault(severity) {
  exFault(
    'siren',
    severity,
    'VB',
    'Einsatzfahrzeug mit blauem Blinklicht und Einsatzhorn nicht sofort freie Bahn geschaffen (§ 38 StVO)',
    'Did not make way at once for an emergency vehicle with blue lights and siren',
    20,
  );
}
const PULL_OUT = { moving: 0.3, react: 0.7, brake: 2 };
function droveUpToPullOut(P, setOffT, gap, closing) {
  const since = EX.t - setOffT;
  if (gap < -1 || gap > 4 || closing < 1.5 || since < PULL_OUT.react) return false;
  const brakesInTime = P.acc < 0 && (closing * closing) / (-2 * P.acc) < gap;
  return since > PULL_OUT.brake || !brakesInTime;
}
function scenarioStep(dt) {
  const P = EX.P;
  const e = P.e;
  const S = TR.siren;
  if (S && !S.dead) {
    const r = relPos(S);
    if (!EX.sir && r.dx < -6 && r.dx > -80 && Math.cos(S.h - P.h) > 0.8) {
      EX.sir = {
        t0: EX.t,
        v0: P.v,
        lat0: P.lat || 0,
        react: false,
        waits: 0,
        initiallyClear: Math.abs(r.dy) >= (P.wid + (S.wid || 2)) / 2 + 0.25,
      };
      EX.seen.siren = true;
    }
    const R = EX.sir;
    if (R && !R.done) {
      const clear = Math.abs(r.dy) >= (P.wid + (S.wid || 2)) / 2 + 0.25;
      const shifted = Math.abs((P.lat || 0) - R.lat0) > 0.35;
      if (clear && (shifted || R.initiallyClear || P.v < R.v0 * 0.8)) R.react = true;
      const room =
        e &&
        !P.jx &&
        e.hw - Math.abs(P.lat) - P.wid / 2 > 0.6 &&
        EX.leadGap > 12 &&
        !vulnerableNear(12) &&
        !TR.parked.some((w) => nearBy(w, P, 12));
      const yields = R.react || P.v < Math.max(2, R.v0 * 0.8) || (P.lat || 0) - R.lat0 > 0.35 || P.ind > 0;
      if (room && !yields && r.dx < 0 && r.dx > -SIREN.near) R.waits += dt;
      if (R.waits > SIREN.patience && !R.blamed) {
        R.blamed = true;
        sirenFault(1);
      }
      if (r.dx > 4 || EX.t - R.t0 > 22) {
        R.done = true;
        if (!clear && !R.react && room && r.dx < 0 && P.v > R.v0 + 2.5) sirenFault(2);
        else if (R.react && clear && r.dx > 4)
          exPraise(
            'sirenok',
            'Dem Einsatzfahrzeug richtig Platz gemacht',
            'Made way correctly for the emergency vehicle',
            20,
          );
      }
    }
  } else if (S && S.dead) {
    TR.siren = null;
    EX.sir = null;
  }
  const Q = EX.pullEv;
  if (Q && !Q.done) {
    const W = Q.v;
    const r = relPos(W);
    const gap = r.dx - (W.len + P.len) / 2;
    const closing = P.v - W.v * Math.cos(W.h - P.h);
    if (Q.setOffT == null && W.v > PULL_OUT.moving) Q.setOffT = EX.t;
    const setOff = Q.setOffT != null;
    if (!W.dead && setOff && Math.abs(r.dy) < 2.6 && droveUpToPullOut(P, Q.setOffT, gap, closing)) {
      Q.bad = true;
      exFault(
        'pullout',
        2,
        'VB',
        'Fehlende Bremsbereitschaft: zu dicht auf ein ausparkendes Fahrzeug aufgefahren',
        'Not ready to brake: got far too close to a car pulling out',
        10,
      );
    }
    if (!W.pull && Q.outT == null) Q.outT = EX.t;
    if (
      W.dead ||
      r.dx < -2 ||
      EX.t - Q.t0 > 25 ||
      (!W.pull && W.v > 5 && gap > 12) ||
      (Q.outT != null && EX.t - Q.outT > 4)
    ) {
      Q.done = true;
      if (setOff && !Q.bad && !EX.crash)
        exPraise(
          'pullok',
          'Auf das ausparkende Fahrzeug vorausschauend reagiert',
          'Reacted in good time to the car pulling out',
          30,
        );
    }
  }
  const B = EX.ballEv;
  if (B && !B.done) {
    if (P.v < B.v0 * 0.7 || P.v < ms(12)) B.react = true;
    const r = relPos(B.p);
    if (r.dx < 0.5 || EX.t - B.t0 > 8) {
      B.done = true;
      if (!B.react)
        exFault(
          'ball',
          2,
          'GA',
          'Fehlende Bremsbereitschaft: auf den Ball auf der Fahrbahn nicht reagiert (es kann ein Kind folgen)',
          'Did not slow down for the ball on the road (a child may follow it)',
          20,
        );
      else
        exPraise(
          'ballok',
          'Beim Ball auf der Fahrbahn sofort gebremst – ein Kind lief hinterher',
          'Braked at once for the ball – a child ran after it',
          20,
        );
    }
  }
  const D = EX.doorEv;
  if (D) {
    const c = D.c;
    const warn = D.warn || 0;
    const elapsed = EX.t - D.t0;
    const opening = elapsed >= warn && elapsed < warn + D.hold;
    if (elapsed < warn) {
      c.brake = true;
      c.door = Math.min(0.14, (c.door || 0) + dt * 0.25);
    } else if (opening) {
      c.brake = true;
      c.door = Math.min(1, (c.door || 0) + dt / 0.9);
    } else {
      c.brake = false;
      c.door = Math.max(0, (c.door || 0) - dt / 0.7);
    }
    const q = doorTip(c);
    const r = relPos(q);
    if (!D.done && c.door > 0.3) {
      if (D.prevDx != null && D.prevDx > 0 && r.dx <= 0 && Math.abs(r.dy) < 4) {
        D.done = true;
        const gap = Math.abs(r.dy) - P.wid / 2;
        if (gap < 0.05) exCrash('door', 'Gegen eine geöffnete Fahrzeugtür gefahren', 'Hit an opening car door');
        else if (gap < 0.8)
          exFault(
            'door',
            2,
            'VB',
            'Zu geringer Seitenabstand an einer sich öffnenden Fahrzeugtür (Gefährdung)',
            'Passed an opening car door far too closely',
            10,
          );
        else
          exPraise(
            'doorok',
            'Auf die sich öffnende Fahrzeugtür richtig reagiert (Abstand gehalten bzw. gewartet)',
            'Reacted correctly to the opening car door',
            30,
          );
      }
      D.prevDx = r.dx;
    }
    if (!opening && elapsed >= warn && c.door <= 0) {
      c.brake = false;
      if (!D.done)
        exPraise(
          'doorok',
          'Auf die sich öffnende Fahrzeugtür richtig reagiert (gewartet)',
          'Waited correctly for the opening car door',
          30,
        );
      EX.doorEv = null;
    }
  }
  let leader = null;
  let nearest = Infinity;
  for (const w of TR.veh)
    if (w.type === 'bike' && w.carLane && Math.cos(w.h - P.h) > 0.7) {
      const r = relPos(w);
      const gap = r.dx - (w.len + P.len) / 2;
      if (gap > -0.5 && gap < nearest && Math.abs(r.dy) < 1.4) {
        leader = w;
        nearest = gap;
      }
    }
  if (EX.bikeLeader !== leader) EX.timers.bikeF = 0;
  EX.bikeLeader = leader;
  if (tm('bikeF', leader && nearest < Math.max(3, P.v * 0.9) && P.sv > 2.5 && P.sv > leader.v - 0.5, dt) > 1.5)
    exFault('bikefollow', 1, 'FP', 'Zu dichtes Auffahren auf einen Radfahrer', 'Following a cyclist too closely', 12);
  if (e && e.bikeStreet && !P.jx) EX.seen.bikeStreet = true;
  const env = SIM.env ? SIM.env : null;
  const wx = env ? { dark: !!env.dark || !!env.fog, rain: env.rain != null ? !!env.rain : !!env.wet } : EX.wx || {};
  if (EX.started && (wx.dark || wx.rain) && !P.lights) {
    if (tm('lightsOff', true, dt) > 12)
      exFault(
        'lights',
        1,
        'KO',
        'Abblendlicht bei ' + (wx.dark ? 'Dämmerung' : 'Regen') + ' nicht eingeschaltet',
        'Dipped headlights not switched on in ' + (wx.dark ? 'twilight' : 'the rain'),
        90,
      );
  } else tm('lightsOff', false, dt);
  if (EX.started && wx.rain && !P.wiper) {
    if (tm('wiperOff', true, dt) > 15)
      exFault(
        'wiper',
        1,
        'FB',
        'Scheibenwischer bei Regen nicht eingeschaltet',
        'Wipers not switched on in the rain',
        90,
      );
  } else tm('wiperOff', false, dt);
  if (P.manual) {
    if (P.stallN > EX.stallSeen) {
      EX.stallSeen = P.stallN;
      EX.stallT = EX.t;
      exFault('stall', 1, 'FB', 'Motor abgewürgt', 'Stalled the engine', 15);
    }
    if (tm('hirev', P.rpm > 4300 && P.clEng > 0.9, dt) > 5)
      exFault(
        'hirev',
        1,
        'FB',
        'Nicht rechtzeitig hochgeschaltet (hohe Drehzahl, nicht umweltbewusst)',
        'Did not change up in time (high revs)',
        30,
      );
    if (tm('lorev', P.rpm < 1050 && P.mg >= 2 && P.clEng > 0.95 && P.v > 1 && P.throttle > 0.25, dt) > 2.5)
      exFault('lorev', 1, 'FB', 'Untertouriges Fahren: Gang zu hoch gewählt', 'Lugging the engine: gear too high', 30);
    if (tm('coast', P.clutch > 0.7 && P.v > 7, dt) > 7)
      exFault(
        'coast',
        1,
        'FB',
        'Längeres Rollen mit getretener Kupplung',
        'Coasting for a long time with the clutch down',
        30,
      );
  }
}
export const HAZARD_REST = 120;
const othersWait = () => EX.t < EX.hazardCoolT || !!STREET.busVisit?.person;
function carPullsOut() {
  const { P } = EX;
  const e = P.e;
  if (EX.pullEv || EX.t < EX.puT || othersWait() || somethingWithin(P, EX.plan, CALM.pullOut)) return;
  if (!e.sw || e.bike || e.narrow || e.bikeStreet || P.v <= 4.5 || P.apDist <= 65 || EX.t - EX.lastExit?.t <= 8) return;
  const v = spawnPullOut(P);
  if (!v) return;
  EX.pullEv = { v, t0: EX.t };
  EX.hazardCoolT = EX.t + HAZARD_REST;
}
function sirenBehind() {
  const { P } = EX;
  const e = P.e;
  if (EX.sirDone || TR.siren || e.kind !== 'land' || P.v <= 14 || P.apDist <= 320 || e.rail) return;
  if (EX.mode === 'exam' ? e.id !== MAP.role.siren || P.dir !== MAP.role.sirenDir : EX.t <= EX.sirT) return;
  if (spawnSiren(P)) EX.sirDone = true;
}
function personAtNextZebra() {
  for (const step of EX.plan.slice(0, 2)) {
    const e = !step.ab && MAP.edges[step.out];
    if (!e?.zebraNear || EX.zebraTurnE === e || isPlanned(step) || !zebraHidden(EX.P, e)) continue;
    EX.zebraTurnE = e;
    if (EX.mode === 'exam' || RNG() < 0.7) meetAtZebra(e);
    return;
  }
}
function riderOnCycleStreet() {
  const { e, dir, apConn: c } = EX.P;
  for (const [street, idx] of [
    [c?.out, c?.outIdx],
    [e, dir],
  ])
    if (street?.bikeStreet && EX.bsEdge !== street && spawnRoadBike(EX.P, street, idx)) EX.bsEdge = street;
}
function everydayEvents(dt) {
  const { P } = EX;
  if (!P.e || P.jx || EX.task || EX.inBay || !EX.started || calmStart()) return;
  sirenBehind();
  carPullsOut();
  personAtNextZebra();
  riderOnCycleStreet();
  deliveryVan(dt);
}
function deliveryVan(dt) {
  if (SIM.lesson) return;
  const { P } = EX;
  const inUse = (e) => onSituation(e) || JAM.on?.conn.out === e || JAM.step?.out === e.id;
  vanStep(dt, TR, P, EX.plan, !othersWait(), inUse);
  if (vanAhead()) EX.hazardCoolT = Math.max(EX.hazardCoolT, EX.t + 45);
}
const vanAhead = () => {
  const { van } = STREET;
  return !!van && !van.passed && hyp(van.car.x - EX.P.x, van.car.z - EX.P.z) < 200;
};

const CALM = { ahead: 250, pullOut: 120, after: 25 };
function calmForSurprise() {
  const { P } = EX;
  if (EX.task || EX.gbPending || RUN.now || JAM.on || TR.siren) EX.busyT = EX.t;
  if (!P.e || P.jx || EX.inBay || !EX.started || EX.quiet || EX.scene || SIM.lesson || EX.ab.zone != null) return false;
  if (calmStart() || EX.t < Math.max(EX.busyT + CALM.after, EX.hazardCoolT)) return false;
  return !somethingWithin(P, EX.plan, CALM.ahead);
}
function childRunsOut() {
  const { P } = EX;
  const e = P.e;
  if (!e.zone || P.v <= 4.5 || P.apDist <= 48 || laneS(e, P.dir, P.es) <= 20) return false;
  const withBall = e.school || RNG() < 0.5;
  const place = hideout(P, ...(withBall ? CHILD.ball : CHILD.alone));
  if (!place) return false;
  if (withBall) EX.ballEv = { p: spawnBall(place), t0: EX.t, v0: P.v };
  else spawnChild(place);
  return true;
}
const CHILD = { alone: [25, 33], ball: [30, 38] };
const DOOR = { ajar: 1.1, seen: 1.2, within: 16 };
function doorOpens() {
  const { P } = EX;
  const e = P.e;
  if (!e.sw || e.narrow || e.bikeStreet || e.oneway || P.v <= 4 || EX.t - EX.lastExit?.t <= 8) return false;
  const near = P.v * DOOR.seen + stoppingRoom(P.v, !!SIM.env?.wet);
  const far = Math.min(near + DOOR.within, P.apDist);
  const next = TR.parked
    .filter((c) => c.type === 'car' && !c.bay && !c.van && Math.cos(c.h - P.h) > 0.95)
    .map((c) => ({ c, ...relPos(c) }))
    .filter(({ dx, dy }) => dx > near && dx < far && dy > 1.8 && dy < 4.5)
    .sort((a, b) => a.dx - b.dx)[0];
  if (!next) return false;
  EX.doorEv = { c: next.c, t0: EX.t, warn: DOOR.ajar, hold: rand(5, 7) };
  return true;
}
function leadBrakesHard() {
  const L = EX.lead;
  if (!L || L.ab || L.conn || L.type !== 'car' || L.siren || L.pull || L.situation || L.over || L.v <= 6) return false;
  if (EX.t - EX.leadSince <= 3 || EX.leadGap <= 8 || EX.leadGap >= 45 || L.poly.len - L.s <= 45) return false;
  L.sb = 1.8;
  return true;
}
function personRunsToBus(dt, quiet) {
  const { P } = EX;
  const seen = (x, z) => !unseen(P, x, z);
  const wanted = surpriseDue('hurry', EX.t) && !SIM.lesson;
  return !!hurryStage(dt, TR, P, EX.plan, { wanted, quiet, wet: !!SIM.env?.wet, seen });
}
const SURPRISES = { child: childRunsOut, door: doorOpens, braking: leadBrakesHard };
function surprises(dt) {
  const quiet = calmForSurprise();
  const kind = personRunsToBus(dt, quiet)
    ? 'hurry'
    : quiet && Object.keys(SURPRISES).find((k) => surpriseDue(k, EX.t) && SURPRISES[k]());
  if (!kind) return;
  surpriseCame(kind, EX.t);
  EX.hazardCoolT = EX.t + HAZARD_REST;
}
function streetJudge() {
  const ev = trackVan(EX.P, EX.t);
  if (ev?.near < -5)
    ruleHint(
      'Lieferwagen in zweiter Reihe: Gegenverkehr zuerst, dann Spiegel, blinken, Schulterblick links, 1 m Abstand',
      'Delivery van in the second row: oncoming traffic first, then mirrors, indicate, left shoulder check, 1 m of room',
    );
  if (ev?.passed) {
    EX.hazardCoolT = EX.t + HAZARD_REST;
    vanPassed(ev.passed);
  }
  const H = trackHurry(EX.P);
  if (H?.crossed && H.reacted && !EX.crash && !(EX.cool.pednear > EX.t))
    exPraise(
      'react',
      'Für die Person, die zum Bus lief, rechtzeitig gebremst',
      'Braked in good time for the person running to the bus',
    );
}
function vanPassed({ gap, fastest, since }) {
  if (gap < VAN_GAP.fault)
    exFault(
      'narrowGap',
      gap < VAN_GAP.serious && fastest > VAN_GAP.seriousSpeed ? 2 : 1,
      'FP',
      'Zu geringer Seitenabstand beim Vorbeifahren an einem in zweiter Reihe haltenden Fahrzeug (§ 6 StVO)',
      'Passed a vehicle standing in the second row with too little room at the side',
      10,
    );
  if (EX.crash || EX.faults.some((f) => f.sev > 0 && f.t >= since && /^narrow/.test(f.code))) return;
  exPraise(
    'narrowok',
    'Am Lieferwagen in zweiter Reihe richtig vorbeigefahren: Gegenverkehr beachtet, geblinkt und Abstand gehalten',
    'Passed the van in the second row correctly: watched oncoming traffic, indicated and kept enough room',
    30,
  );
}
export function exFinish() {
  if (EX.phase !== 'drive') return;
  if (!EX.stopped) noteMissing();
  EX.phase = 'done';
  busEmit('examEnd');
  if (EX.onFinish) EX.onFinish();
}
function laneAdvice(st) {
  const P = EX.P;
  const n = P.apNode;
  const e = P.e;
  if (st.uturn || st.laneFixed || n.type === 'pass' || n.type === 'roundabout' || n.id !== st.node) return false;
  const tl = e.tl[P.dir];
  if (tl ? P.apDist > tl.len + tl.taper : !(e.lanes?.[P.dir]?.length > 1)) return false;
  const c = connFor(n, e, st.out, afterStep(st));
  if (!c || c.closed || c.bike) return false;
  const window = laneWindow(P, c);
  if (!window) return false;
  if (window.late) {
    const list = (n.connMap[e.id] || []).filter(
      (q) =>
        !q.far &&
        !q.bike &&
        !q.closed &&
        window.fits(q) &&
        (!MAP.info.city || !portalAhead({ e: q.out, dir: q.outIdx, es: q.outIdx ? q.out.len : 0, jx: null })),
    );
    const lane = list.find((q) => q.turn === 'straight') || list[0];
    if (!lane) return false;
    followLaneInstead(n, lane);
    return true;
  }
  if (SIM.help && tl && EX.laneSaid !== st && st.said) {
    EX.laneSaid = st;
    sayChangeLane(leftish(c));
    return true;
  }
  return false;
}
function sayChangeLane(needL) {
  if (needL)
    exSay(
      'Bitte ordnen Sie sich links ein: Links abbiegen nur aus dem Linksabbiegestreifen.',
      'Please move into the left-turn lane: you may turn left only from that lane.',
      '↰',
    );
  else
    exSay(
      'Sie sind im Linksabbiegestreifen. Für Ihren Weg bitte zurück in die rechte Spur.',
      'You are in the left-turn lane. For your way, please move back to the right lane.',
      '›',
    );
}
function followLaneInstead(n, lane) {
  const wanted = EX.plan[0];
  const told = wanted.laneAt ?? wanted.calledAt;
  const unfairOut = told == null || EX.t - told < LANE_CALL.fair ? wanted.out : null;
  if (!wanted.task) EX.plan.shift();
  reroute(lane.out, lane.outIdx, n.id);
  const step = { node: n.id, out: lane.out.id, said: true, calledAt: EX.t, laneFixed: true, unfairOut };
  EX.plan.unshift(step);
  if (MAP.info.city) EX.P.wantOut = n.id + '>' + step.out;
  if (!SIM.help) {
    const d = describe(n, EX.P.e, step.out) || [
      'Bitte fahren Sie an der nächsten Kreuzung geradeaus.',
      'At the next junction, go straight on.',
      '↑',
    ];
    sayRouteDirection(step, d);
    return;
  }
  const way =
    lane.turn === 'left'
      ? ['biegen Sie links ab', 'turn left', '↰']
      : lane.turn === 'right'
        ? ['biegen Sie rechts ab', 'turn right', '↱']
        : ['fahren Sie geradeaus', 'go straight on', '↑'];
  exSay(
    'Zu spät zum Einordnen. Bleiben Sie in Ihrer Spur und ' + way[0] + ', ich sage Ihnen danach den neuen Weg an.',
    'Too late to change lanes. Stay in your lane and ' + way[1] + '; I will give you the new way after that.',
    way[2],
  );
}
export const EDGE = {
  town: 300,
  warnTown: 650,
  warnFast: 2500,
  look: 3000,
  gap: 4,
  close: 40,
  fadeOut: 0.6,
  fadeIn: 0.8,
};
function keepBack(n, e) {
  if (!MAP.info.city || n.type === 'roundabout' || onRing(e)) return;
  if (fastRoad(e) || e.limit > 60 || e.core.len < 40) return;
  const idx = e.na === n ? 0 : 1;
  if (stepsBack(MAP, e, idx) > 0) return;
  EX.back = { e: e.id, idx, plan: EX.plan.map((st) => ({ ...st })) };
}
export function straightOn(n, e) {
  const list = (n.connMap[e.id] || []).filter((c) => !c.bike && !c.closed);
  const ahead = list.filter((c) => c.turn === 'straight');
  if (ahead.length) return ahead.find((c) => c.out.kind === e.kind) || ahead[0];
  return list.length === 1 && list[0].out !== e ? list[0] : null;
}
export function portalAhead(P) {
  if (!P.e || P.jx) return null;
  const wants = new Map();
  if (!EX.astray) for (const st of EX.plan) if (!st.ab && !wants.has(st.node)) wants.set(st.node, st.out);
  const last = EX.plan.at(-1);
  let e = P.e;
  let idx = P.dir;
  let d = idx === 0 ? e.len - P.es : P.es;
  for (let k = 0; k < 40 && d < EDGE.look; k++) {
    const n = endNode(e, idx);
    if (n.type === 'portal' || (n.type === 'deadend' && e.oneway)) return { d, fast: fastRoad(P.e) };
    if (n.type === 'deadend') return null;
    const c = straightOn(n, e);
    const want = wants.get(n.id);
    if (!c || (want && (c.out.id !== want || n.id === last.node))) return null;
    e = c.out;
    idx = c.outIdx;
    d += e.len;
  }
  return null;
}
function edgePose() {
  const P = EX.P;
  if (CW.chain && P.e && CW.chain.includes(P.e.id) && MAP.role.exitRamp) {
    const r = MAP.edges[MAP.role.exitRamp];
    const q = r.lane[0].at(Math.min(20, r.lane[0].len / 3));
    const level = levelAt(r, r.poly.project(q.x, q.z).s);
    return { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 0, level, clear: 60, turned: true, plan: null };
  }
  EX.back ??= { e: START.edge, idx: 0, plan: MAP.route.map((st) => ({ ...st })) };
  const e = MAP.edges[EX.back.e];
  const ln = e.lane[EX.back.idx];
  const q = ln.at(Math.min(20, ln.len / 2));
  const level = levelAt(e, e.poly.project(q.x, q.z).s);
  return { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 0, level, clear: 40, turned: true, plan: EX.back.plan };
}
function softEdge() {
  const P = EX.P;
  const F = EX.fade;
  if (F) {
    if (F.at == null && EX.t - F.t0 >= EDGE.fadeOut) {
      F.at = EX.t;
      const { plan, ...pose } = F.pose;
      EX.teleport = pose;
      if (plan) {
        EX.plan = plan.map((st) => ({ ...st, ...UNSAID }));
        if (EX.back) EX.back.plan = plan;
      }
      EX.aheadOf = null;
      EX.ab.zone = null;
      EX.astray = false;
      EX.edgeSaid = false;
      EX.calmT = EX.t;
      exSay('Wir fahren hier weiter.', 'We carry on from here.', '');
    }
    if (F.at != null && EX.t - F.at > EDGE.fadeIn) EX.fade = null;
    return;
  }
  if (!MAP.info.city || !['exam', 'free'].includes(EX.mode) || EX.phase !== 'drive' || EX.task) return;
  if (EX.mode === 'free' && (!P.e || P.jx || stepsBack(MAP, P.e, P.dir) < Infinity)) return;
  const onChain = CW.chain && P.e && CW.chain.includes(P.e.id);
  if (onChain && CW.local(P.x, P.z).s < CW.decel[1] + 45) return;
  const a = portalAhead(P);
  if (!a) {
    if (EX.edgeSaid && !P.jx && P.e) EX.edgeSaid = false;
    return;
  }
  if (!EX.edgeSaid && a.d < (a.fast ? EDGE.warnFast : EDGE.warnTown)) {
    EX.edgeSaid = EX.t;
    EX.calmT = EX.t;
    if (EX.roam) exSay('Gleich endet die Karte.', 'The map ends soon.', '');
    else if (a.fast && !EX.ab.last)
      exSay('An der nächsten Ausfahrt bitte raus.', 'Please leave at the next exit.', '↱');
    else if (!a.fast) exSay('Bitte wenden Sie, sobald es möglich ist.', 'Please turn round as soon as you can.', '↶');
  }
  if (a.d < EDGE.town && (EX.t - (EX.edgeSaid || EX.t) > EDGE.gap || a.d < EDGE.close)) {
    const pose = edgePose();
    if (pose) EX.fade = { t0: EX.t, at: null, pose };
  }
}
export function fadeLevel() {
  const F = EX.fade;
  if (!F) return 0;
  if (F.at == null) return clamp((EX.t - F.t0) / EDGE.fadeOut, 0, 1);
  return clamp(1 - (EX.t - F.at) / EDGE.fadeIn, 0, 1);
}
function mapEdgeCheck() {
  const P = EX.P;
  const e = P.e;
  if (!e || P.jx || e.oneway || EX.fade) return;
  const n = endNode(e, P.dir);
  if (
    (n.type === 'portal' && (P.dir === 0 ? e.len - P.es : P.es) < 32) ||
    (n.type === 'deadend' && (P.dir === 0 ? e.len - P.es : P.es) < 9)
  ) {
    const ln = e.lane[1 - P.dir];
    const q = ln.at(ln.project(P.x, P.z).s + 6);
    EX.teleport = { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 0, clear: 35, turned: true };
    EX.calmT = EX.t;
    if (n.type === 'deadend')
      exSay(
        'Das ist eine Sackgasse. Ich habe das Fahrzeug für Sie gewendet.',
        'This is a dead end. I have turned the car around for you.',
        '',
      );
    else
      exSay(
        'Hier endet die Karte. Ich habe das Fahrzeug für Sie gewendet.',
        'The map ends here. I have turned the car around for you.',
        '',
      );
    if (EX.plan[0] && EX.plan[0].uturn && EX.plan[0].node === n.id) EX.plan.shift();
    else reroute(e, 1 - P.dir);
  }
}

const STOP_AT = 3;
export function exStep(dt, frame) {
  const P = EX.P;
  EX.dtNow = dt;
  if (EX.phase !== 'drive') {
    P.navEv.length = 0;
    TR.events.length = 0;
    return;
  }
  EX.t += dt;
  EX.dist += P.v * dt;
  manoeuvreTrack(P);
  if (P.ind !== EX.lastInd) {
    const blip = P.ind && P.ind === EX.prevSide && EX.t - EX.indLast[P.ind < 0 ? 0 : 1] < 0.7;
    const since = blip ? EX.prevSince : EX.t;
    if (EX.lastInd) {
      EX.prevSide = EX.lastInd;
      EX.prevSince = EX.indSince;
    }
    EX.lastInd = P.ind;
    EX.indSince = since;
    if (P.ind) (EX.indOnAt || (EX.indOnAt = [null, null]))[P.ind < 0 ? 0 : 1] = EX.indSince;
  }
  if (P.ind) EX.indLast[P.ind < 0 ? 0 : 1] = EX.t;
  for (const ev of P.navEv) {
    if (ev.type === 'enter') {
      if (EX.task && EX.task.corner) ev.jx.skip = true;
      else onEnter(ev);
    } else onExit(ev);
  }
  P.navEv.length = 0;
  if (P.jx) {
    const jx = P.jx;
    const dh = wrapPi(P.h - jx.h0);
    if (jx.turnT == null && Math.abs(dh) > 0.35) jx.turnT = EX.t;
    const at = (jx.turnAt ??= [null, null]);
    const k = dh < 0 ? 0 : 1;
    if (Math.abs(dh) > LOOK_WIN.turnStart && at[k] == null) at[k] = EX.t;
    if (P.ind !== 1) jx.signalReleased = true;
    if (P.ind === 1 && (jx.signalReleased || EX.indSince > jx.tE)) jx.exitSignal = true;
  } else if (P.apNode) {
    const n = P.apNode;
    if (EX.approach?.node !== n || EX.approach.edge !== P.e || (P.apDist > STOP_AT && (EX.stopFlag || EX.gpStop))) {
      EX.stopFlag = EX.gpStop = null;
      EX.stopTicks = 0;
      EX.line = null;
      EX.approach = { node: n, edge: P.e };
    }
    const queued = P.apDist > 1 && EX.lead && EX.leadGap < STOP_AT + 1;
    EX.stopTicks = P.v <= 0.02 && !queued && P.apDist <= STOP_AT && P.apDist > -3 ? EX.stopTicks + 1 : 0;
    const overrun = P.apDist < -(P.len / 2 - CAR.L + CAR.cRear);
    if (n.stop.includes(P.e.id) && EX.stopTicks >= 2 && EX.stopFlag !== n) {
      if (!overrun) EX.stopFlag = n;
      else {
        EX.stopFlag = n;
        EX.approach.overrun = true;
        exFault(
          'stopline',
          2,
          'FP',
          'Haltlinie am Stoppschild überfahren: erst hinter der Haltlinie angehalten',
          'Overran the stop line at the stop sign: stopped only beyond the line',
          8,
        );
      }
    }
    const oneLamp = n.type !== 'light' || !!P.e.tl?.[P.dir];
    const myTurn = P.inTL ? 'left' : oneLamp ? 'straight' : laneLamp(n, P);
    EX.tlAt = { node: n, v: P.inTL };
    EX.lnAt = { node: n, ln: P.ln || 0, n: (P.e.lanes && P.e.lanes[P.dir] && P.e.lanes[P.dir].length) || 1 };
    if (n.gp === P.e.id && EX.stopTicks >= 2 && !overrun) EX.gpStop = n;
    else if (EX.gpStop && EX.gpStop !== n) EX.gpStop = null;
    const dt = EX.dtNow;
    const pedsCrossing = TR.peds.some(
      (p) => p.turnCross && (p.state === 'kerb' || p.state === 'cross') && hyp(p.x - P.x, p.z - P.z) < 40,
    );
    if (
      n.arrows &&
      P.inTL &&
      sigState(n, P.e.id, TR.time, 'left') === 'g' &&
      EX.leadGap > 12 &&
      !pedsCrossing &&
      P.apConn &&
      !exitFull(P, P.apConn) &&
      !(TR.siren && !TR.siren.dead && nearBy(TR.siren, P, 50)) &&
      !mustWait({ isGhost: true, stopped: true, v: P.v, waitT: 0 }, n, P.apConn, P.apDist, 0, false)
    ) {
      if (tm('dawdle', P.apDist < 9 && P.v < 0.6, dt) > 3.5)
        exFault(
          'dawdle',
          1,
          'GA',
          'Bei grünem Pfeil nicht zügig angefahren (Zögern behindert den nachfolgenden Verkehr)',
          'Green arrow: did not set off promptly',
          20,
        );
    } else tm('dawdle', false, dt);
    const lamp = n.type === 'light' ? sigState(n, P.e.id, TR.time, myTurn) : null;
    const { lamp: atBumper, could } = EX.line || {};
    const rightlyOver = lamp === 'y' && (atBumper === 'g' || (atBumper === 'y' && !could));
    EX.approach.wentAt = overrun ? EX.approach.wentAt || (rightlyOver ? 'g' : lamp) : null;
    const wrongly = isRed(lamp) && EX.approach.wentAt !== 'g';
    if (EX.stopTicks >= 2 && overrun && P.apDist > -3 && wrongly && firstOverLine())
      exFault(
        'stopline',
        1,
        'FP',
        'Haltlinie an der Ampel überfahren',
        'Stopped beyond the stop line at the lights',
        20,
      );
    if (lamp === 'y') {
      if (!EX.yellow || EX.yellow.node !== n || EX.yellow.turn !== myTurn || EX.yellow.edge !== P.e)
        EX.yellow = { node: n, turn: myTurn, edge: P.e, since: EX.t, could: P.apDist > amberStop(P) };
      else if (EX.t - EX.yellow.since < AMBER.reaction && settingOff(P) && P.apDist <= amberStop(P))
        EX.yellow.could = false;
    } else EX.yellow = null;
    if (n.type === 'light' && P.apDist <= 0)
      EX.line ??= { node: n, edge: P.e, time: TR.time, lamp, left: myTurn === 'left', could: !!EX.yellow?.could };
    else EX.line = null;
    if (EX.line && EX.stopTicks >= 2) EX.line.stopped = true;
  } else {
    EX.approach = null;
    EX.line = null;
    EX.yellow = null;
    EX.stopFlag = EX.gpStop = null;
  }
  if (P.jx || !P.apNode) {
    EX.approach = null;
    EX.timers.dawdle = 0;
  }
  const abz = abCheck(dt);
  if (abz == null) turnPrep(dt);
  if (P.ind && P.ind === EX.indDistSide) EX.indDist += P.v * dt;
  else {
    EX.indDist = 0;
    EX.indDistSide = P.ind;
  }
  if (P.jx || (P.e && P.e.narrow && abz == null) || EX.task || !EX.started || EX.t - EX.ab.lcT < 1) EX.indDist = 0;
  if (P.ind && P.e && fitsCall(P.ind, P.e)) EX.indDist = 0;
  if (P.ind && P.v > 3 && EX.indDist > (abz != null ? 450 : 170) && !(P.apNode && P.apDist < 70)) {
    EX.indDist = 0;
    exFault(
      'indon',
      1,
      'KO',
      'Fahrtrichtungsanzeiger nicht zurückgestellt (Blinker nach dem Abbiegen oder Fahrstreifenwechsel weiter an)',
      'Indicator left on after the turn or lane change',
      30,
    );
  }
  if (abz == null) roadChecks(dt);
  else {
    EX.wasBay = EX.inBay = false;
  }
  if (abz == null) specialChecks(dt);
  if (abz == null) tramCheck(dt);
  followCheck(dt);
  if (abz == null) bikeLookCheck(dt);
  speedCheck(dt, abz);
  if (EX.phase !== 'drive') {
    TR.events.length = 0;
    return;
  }
  rowCheck();
  jamCheck(dt);
  if (abz == null) prioYieldCheck(dt);
  forcedBrakes();
  collisionCheck(frame);
  if (EX.crash) {
    TR.events.length = 0;
    return;
  }
  pedChecks();
  scenarioStep(dt);
  streetJudge();
  EX.pace = paceStep(EX.pace, P.v, dt);
  routeStep(dt);
  P.asked = askedAhead(P);
  windDown(dt, abz != null);
  if (EX.phase !== 'drive') {
    TR.events.length = 0;
    return;
  }
  trapWatch(dt);
  taskStep(dt);
  if (!EX.quiet) surprises(dt);
  softEdge();
  if (abz == null) {
    if (!EX.quiet) everydayEvents(dt);
    mapEdgeCheck();
  }
  TR.events.length = 0;
}

export function exSummary() {
  const c = [0, 0, 0, 0];
  for (const f of EX.faults) c[f.sev]++;
  let verdict = 'fail';
  if (c[3] === 0 && c[2] === 0 && c[1] <= 6) verdict = 'pass';
  else if (c[3] === 0 && c[2] === 1 && c[1] <= 3) verdict = 'border';
  const cats = {};
  for (const f of EX.faults) if (f.sev > 0) cats[f.cat] = (cats[f.cat] || 0) + 1;
  const before = EX.test?.summary || { time: 0, dist: 0 };
  return {
    good: c[0],
    light: c[1],
    severe: c[2],
    fatal: c[3],
    verdict,
    cats,
    time: EX.t - before.time,
    dist: EX.dist - before.dist,
  };
}

const JAM_NODES = ['light', 'prio', 'rvl'];
const jamMargin = (c) => (c.in.zone || c.in.vb ? 3.5 : 5) + 0.5;
const boxWord = (n) => (n.arms.length > 3 ? 'Kreuzung' : 'Einmündung');

export function jamCheck(dt) {
  const P = EX.P;
  jamExplain();
  const busy = EX.task || (EX.mode === 'free' && (RUN.now || EX.t < EX.hazardCoolT));
  const on = busy && !JAM.on ? null : jamStep(dt, P, EX.plan, EX.mode);
  if (on) {
    EX.hazardCoolT = Math.max(EX.hazardCoolT, EX.t + HAZARD_REST);
    JAM.sayAt = { node: on.node, t: EX.t };
  }
  const n = P.jx ? P.jx.node : P.apNode;
  const c = P.jx ? P.conn : P.apConn;
  const decideAt = Math.max(30, stopWay(P.v) + 10);
  if (!EX.started || EX.task || !n || !c || !JAM_NODES.includes(n.type) || (!P.jx && P.apDist > decideAt)) {
    JAM.choice = null;
    jamTimers(dt);
    return;
  }
  const full = exitFull(P, c);
  const choice = jamChoice(n, full);
  if (P.jx && P.jx.jamFull == null) P.jx.jamFull = full && (choice.full || choice.stood);
  const depth = P.jx ? (P.s || 0) + P.len / 2 : -P.apDist;
  const still = P.v < 0.3;
  const red = n.type === 'light' && P.e && !P.jx && /^r/.test(sigState(n, P.e.id, TR.time, c.turn));
  const inBox = !!P.jx && depth > jamMargin(c);
  const overLine = n.type === 'light' && depth > 1 && !inBox && !red;
  const entered = P.jx ? P.jx.jamFull : choice.full;
  if (tm('jam', full && still && entered && (inBox || overLine) && !jamLate(n), dt) > 1.5) jamFault(n, inBox);
  jamBlockCheck(n, c, dt);
  if (tm('jamwait', full && still && !P.jx && depth <= 1, dt) > 2) JAM.waitedAt = n;
  jamPraise();
}

function jamChoice(n, full) {
  const P = EX.P;
  if (!JAM.choice || JAM.choice.node !== n) JAM.choice = { node: n, full: true, stood: false };
  const choice = JAM.choice;
  if (P.jx) return choice;
  if (P.apDist > stopWay(P.v)) Object.assign(choice, { full, stood: false });
  else if (P.v < 0.3) choice.stood = full;
  return choice;
}

function jamTimers(dt) {
  tm('jam', false, dt);
  tm('jamwait', false, dt);
  tm('jamblock', false, dt);
  jamPraise();
}

function jamExplain() {
  const L = EX.lastExit;
  const at = JAM.sayAt;
  if (!at) return;
  const passed = !!L && L.node === at.node && L.t >= at.t;
  if (!passed && JAM.waitedAt !== at.node) return;
  JAM.sayAt = null;
  if (SIM.help) exSay(JAM_SAY.de, JAM_SAY.en, 'i');
}

function firstOverLine() {
  const at = EX.approach;
  if (at?.overLine) return false;
  if (at) at.overLine = true;
  return true;
}
function jamFault(n, inBox) {
  const P = EX.P;
  JAM.faultAt = n;
  if (!inBox) {
    if (!firstOverLine()) return;
    exFault(
      'jamline',
      1,
      'FP',
      'Bei stockendem Verkehr mit der Fahrzeugfront in den Kreuzungsbereich gerollt und dort gewartet – vor der Haltlinie warten (§ 11 Abs. 1 StVO)',
      'Rolled the front of the car into the junction area while the traffic beyond was queuing, and waited there; wait before the stop line',
      20,
    );
    return;
  }
  if (P.jx.jamF) return;
  P.jx.jamF = true;
  exFault(
    'jam',
    2,
    'VB',
    'Bei stockendem Verkehr in die ' +
      boxWord(n) +
      ' eingefahren und darin stehen geblieben (§ 11 Abs. 1 StVO: auch bei Grün oder mit Vorfahrt nicht einfahren, wenn man darin warten müsste)',
    'Drove into the junction although the traffic beyond it was queuing, and stopped inside it (even on green or with right of way, wait before the junction)',
    30,
  );
}

function jamBlockCheck(n, c, dt) {
  const P = EX.P;
  const jx = P.jx;
  const blocking =
    !!jx &&
    jx.jamF &&
    !jx.jamB &&
    P.v < 0.3 &&
    TR.veh.some((W) => {
      const wc = W.apNode === n ? W.apConn : null;
      if (!wc || !(W.waiting || W.lead === P) || W.v > 0.5 || W.apDist > 3 || wc.in === c.in) return false;
      const r = n.cr[wc.id + '|' + c.id];
      if (!r || P.s + P.len / 2 < r[0] - 1 || P.s - P.len / 2 > r[1]) return false;
      if (n.type === 'light' && sigState(n, wc.in.id, TR.time, wc.turn) !== 'g') return false;
      return !exitFull(W, wc);
    });
  if (tm('jamblock', blocking, dt) <= 3) return;
  jx.jamB = true;
  exFault(
    'jamblock',
    3,
    'VB',
    'Kreuzung blockiert: Wegen Ihres in der Kreuzung stehenden Fahrzeugs musste der Querverkehr warten (§ 11 Abs. 1 StVO, erhebliche Behinderung)',
    'Blocked the junction: cross traffic had to wait because your car stood in it',
    30,
  );
}

function jamPraise() {
  const L = EX.lastExit;
  if (!JAM.waitedAt || !L || L.node !== JAM.waitedAt) return;
  if (JAM.faultAt !== L.node)
    exPraise(
      'jamok',
      'Bei Stau hinter der Kreuzung richtig davor gewartet, bis Platz war',
      'Waited correctly before the junction until there was room beyond it',
      60,
    );
  JAM.waitedAt = null;
}
