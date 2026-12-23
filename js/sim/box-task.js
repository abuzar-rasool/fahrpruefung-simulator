import { BOX, bayDepth, boxAlong, boxPose, rowFrame, rowPoint, squareBay } from '../core/bays.js';
import { MAP } from '../core/map.js';
import { clamp, ms, wrapPi } from '../core/util.js';
import { EX, LOOK_WIN, exFault, exPraise, exSay, tm, vulnerableNear } from './examiner.js';
import { corrections } from './basictasks.js';
import { TR, carComing } from './traffic.js';
import { CAR } from './player.js';

const DEG = 180 / Math.PI;
const LIMIT = {
  line: { minor: 0.05, bad: 0.25 },
  road: { minor: 0.05, bad: 0.3 },
  angle: { minor: 6, bad: 12 },
  corrections: 2,
  signal: 10,
};
const WAIT = { soon: 1, good: 1.5, set: 1.5, other: 6, lost: 25, longest: 240 };
const GONE = { past: 9, away: 12 };
const SWING = { len: 15, middle: 1.5, square: 4.6, angled: 2.9, slow: 1, from: -6, near: 3 };
const OUT = { angle: 20, speed: 1 };

export function boxNow(e, P = EX.P) {
  const pose = boxPose(e, P.x, P.z, P.h);
  const turned = pose.turned;
  const F = rowFrame(e);
  const half = (e.bay.s1 - e.bay.s0) / 2;
  let across = 0;
  let nearest = Infinity;
  let farthest = -Infinity;
  for (const lon of [P.len / 2, -P.len / 2])
    for (const side of [P.wid / 2, -P.wid / 2]) {
      const x = P.x + Math.cos(P.h) * lon - Math.sin(P.h) * side;
      const z = P.z + Math.sin(P.h) * lon + Math.cos(P.h) * side;
      const q = boxPose(e, x, z, P.h);
      across = Math.max(across, Math.abs(q.across));
      nearest = Math.min(nearest, q.right);
      farthest = Math.max(farthest, q.right);
    }
  const askew = Math.abs(turned) * DEG;
  return {
    ...pose,
    angle: Math.min(askew, 180 - askew),
    line: across - BOX.wide / 2,
    road: -nearest,
    entered: farthest > 0.2 && Math.abs(pose.along) < half + 1,
    here: Math.abs(pose.across) < BOX.wide / 2 && pose.right > 0,
    heading: wrapPi(P.h - F.h),
    past: pose.along - half,
    away: Math.abs(pose.along) - half,
  };
}

export function boxSoon(e) {
  EX.task = { type: 'box', edge: e.id, phase: 'soon', t: EX.t };
}

export function startBox(e) {
  EX.task = {
    type: 'box',
    edge: e.id,
    phase: 'in',
    t: EX.t,
    first: 0,
    lastDir: 0,
    corrections: 0,
    looked: false,
    moved: false,
    stillT: 0,
  };
  EX.seen.box = true;
  exSay(
    'Nächste Aufgabe: Einparken. Bitte parken Sie in die freie Parklücke auf der rechten Seite ein. Ob vorwärts oder rückwärts, entscheiden Sie selbst.',
    'Next task: parking in a bay. Please park in the free space on the right. Forwards or backwards, you choose.',
    'P',
  );
}

const lookedRound = () => EX.t - Math.max(EX.look.shL, EX.look.shR) <= LOOK_WIN.reverse;

function checksOnEntry(backwards) {
  if (!lookedRound())
    exFault(
      'parkLook',
      vulnerableNear() ? 2 : 1,
      'VB',
      backwards
        ? 'Unzureichende Verkehrsbeobachtung vor dem Rückwärtsfahren (Rundumblick, Schulterblick)'
        : 'Unzureichende Verkehrsbeobachtung vor dem Einparken (Schulterblick nach rechts)',
      backwards
        ? 'No look round (shoulder check) before reversing'
        : 'No shoulder check to the right before turning into the parking space',
      30,
    );
  if (EX.t - EX.indLast[1] > LIMIT.signal)
    exFault(
      'parkInd',
      1,
      'KO',
      'Unterlassene Fahrtrichtungsanzeige (rechts) vor dem Einparken',
      'No right indicator before parking',
      30,
    );
}

function leave(dropped = false) {
  EX.task = null;
  EX.calmT = EX.t;
  if (dropped)
    exSay('Die Aufgabe lassen wir. Bitte fahren Sie weiter.', 'We will leave that task. Please drive on.', '');
}

function notDone(T, why) {
  exFault(
    'boxBad',
    2,
    'FB',
    'Grundfahraufgabe „Einfahren in eine Parklücke“ nicht durchgeführt' +
      (why === 'time' ? ' (abgebrochen)' : ' (an der Lücke vorbeigefahren)'),
    'Parking in a bay not done' + (why === 'time' ? ' (stopped)' : ' (drove past the space)'),
    1,
  );
  leave(true);
}

function judge(T, G) {
  const bad = [];
  const badE = [];
  const minor = [];
  const minorE = [];
  const rate = (value, limit, de, en) => {
    if (value > limit.bad) (bad.push(de), badE.push(en));
    else if (value > limit.minor) (minor.push(de), minorE.push(en));
  };
  if (!G.here) {
    bad.push('nicht in der freien Parklücke');
    badE.push('not in the free space');
  } else {
    rate(G.line, LIMIT.line, 'steht über der seitlichen Markierung', 'over the line at the side');
    rate(G.road, LIMIT.road, 'ragt in die Fahrbahn', 'sticks out into the road');
    const askew = G.angle.toFixed(0) + '°';
    rate(G.angle, LIMIT.angle, 'steht schräg in der Lücke (' + askew + ')', 'at an angle in the space (' + askew + ')');
  }
  if (T.corrections > LIMIT.corrections) {
    bad.push(T.corrections + ' Korrekturzüge (höchstens 2)');
    badE.push(T.corrections + ' corrections (2 at most)');
  }
  const all = bad.concat(minor).join(', ');
  const allE = badE.concat(minorE).join(', ');
  if (bad.length)
    exFault(
      'boxBad',
      2,
      'FB',
      'Grundfahraufgabe „Einfahren in eine Parklücke“ nicht erfüllt: ' + all,
      'Parking in a bay not passed: ' + allE,
      1,
    );
  else if (minor.length)
    exFault('boxMinor', 1, 'FB', 'Einparken mit Mängeln: ' + all, 'Parking with flaws: ' + allE, 1);
  else
    exPraise(
      'boxok',
      'In die Parklücke eingeparkt: gerade, innerhalb der Markierung, ' + corrections(T.corrections)[0],
      'Parked in the bay: straight, inside the lines, ' + corrections(T.corrections)[1],
      1,
    );
  Object.assign(T, { phase: 'out', outT: EX.t, moved: false, stillT: 0 });
  exSay(
    'Danke. Bitte parken Sie wieder aus und fahren Sie in der gleichen Richtung weiter.',
    'Thank you. Please drive out again and go on in the same direction.',
    '',
  );
}

function swingArea(e) {
  const F = rowFrame(e);
  const wid = squareBay(e.bay) ? SWING.square : SWING.angled;
  return { ...rowPoint(F, SWING.middle, -wid / 2), h: F.h, len: SWING.len, wid, v: 0, lv: 0 };
}
function swinging(T, G) {
  if (T.phase === 'out') return T.moved;
  return !!T.first || (EX.P.v < SWING.slow && G.along > SWING.from && G.away < SWING.near);
}

function goingIn(T, G, dir, dt) {
  const P = EX.P;
  if (dir && dir !== T.lastDir) {
    if (dir < 0 && !T.looked) {
      T.looked = true;
      checksOnEntry(true);
    }
    if (T.first && dir !== T.first) T.corrections++;
    T.lastDir = dir;
  }
  if (G.entered && !T.first && dir) {
    T.first = dir;
    if (!T.looked) {
      T.looked = true;
      checksOnEntry(false);
    }
  }
  const set = P.hand || P.gear === 'N';
  const good = G.here && G.line <= LIMIT.line.minor && G.road <= LIMIT.road.minor && G.angle <= LIMIT.angle.minor;
  if (P.v >= 0.05 || !T.first) T.stillT = 0;
  else if (good || set || !carComing(P, 3)) T.stillT += dt;
  const patience = good ? WAIT.good : !G.here ? WAIT.lost : set ? WAIT.set : WAIT.other;
  if (T.stillT > patience) judge(T, G);
  else if (!T.first && G.past > GONE.past) notDone(T, 'left');
}

function goingOut(T, G, dir) {
  const P = EX.P;
  if (dir && !T.moved) {
    T.moved = true;
    if (!lookedRound())
      exFault(
        'boxOut',
        vulnerableNear() ? 2 : 1,
        'VB',
        'Unzureichende Verkehrsbeobachtung beim Ausparken (Rundumblick, Schulterblick)',
        'No look round (shoulder check) before leaving the parking space',
        30,
      );
  }
  if (!G.entered && P.sv > OUT.speed && Math.abs(G.heading) * DEG < OUT.angle) leave();
}

export function boxStep(dt, T) {
  const P = EX.P;
  const e = MAP.edges[T.edge];
  if (T.phase === 'soon') {
    if (EX.t - T.t > WAIT.soon) startBox(e);
    return;
  }
  const dir = P.sv > 0.12 ? 1 : P.sv < -0.12 ? -1 : 0;
  const G = boxNow(e);
  const away = (P.jx || P.e !== e) && G.away > GONE.away;
  if (EX.t - T.t > WAIT.longest || (away && T.phase === 'in' && EX.t - T.t > 3)) {
    if (T.phase === 'in') notDone(T, away ? 'left' : 'time');
    else leave();
    return;
  }
  if (away && T.phase === 'out') {
    leave();
    return;
  }
  if (tm('parkFast', P.sv < -ms(8.5), dt) > 0.5)
    exFault(
      'parkFast',
      1,
      'GA',
      'Zu schnelles Rückwärtsfahren beim Einparken (Schrittgeschwindigkeit)',
      'Reversed too fast while parking (walking pace only)',
      10,
    );
  TR.keepClear = swinging(T, G) ? swingArea(e) : null;
  if (T.phase === 'in') goingIn(T, G, dir, dt);
  else goingOut(T, G, dir);
}

const WAY = {
  back: { radius: 3.95, aside: 2.3, room: 0.45 },
  ahead: { radius: 5, aside: 1.9, room: 0 },
};

export function boxWay(e, backwards = squareBay(e.bay)) {
  const F = rowFrame(e);
  const { bay } = e;
  const depth = bayDepth(bay);
  const { radius: R, aside, room } = backwards ? WAY.back : WAY.ahead;
  const turn = backwards ? Math.PI - bay.angle : bay.angle;
  const lat = -aside;
  const arcEnd = lat + R * (1 - Math.cos(turn));
  const from = boxAlong(bay, BOX.free, arcEnd) + (backwards ? 1 : -1) * R * Math.sin(turn);
  const tail = CAR.len / 2 - CAR.cRear;
  const last = backwards ? depth - room - tail * Math.sin(bay.angle) : depth / 2 - CAR.cRear * Math.sin(bay.angle);
  const straight = Math.max(0, last - arcEnd) / Math.sin(bay.angle);
  const arc = R * turn;
  const sign = backwards ? -1 : 1;
  const steer = Math.atan(CAR.L / R);
  return {
    backwards,
    sign,
    steer,
    len: arc + straight,
    arc,
    lat,
    start: from + CAR.cRear,
    at(u) {
      const psi = clamp(u, 0, arc) / R;
      const on = Math.max(0, u - arc);
      const along = from + sign * R * Math.sin(psi) + on * Math.cos(bay.angle);
      const right = lat + R * (1 - Math.cos(psi)) + on * Math.sin(bay.angle);
      const h = wrapPi(F.h + sign * psi);
      const q = rowPoint(F, along, right);
      return { x: q.x + Math.cos(h) * CAR.cRear, z: q.z + Math.sin(h) * CAR.cRear, h };
    },
  };
}
