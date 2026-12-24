import { clamp, addAll } from '../core/util.js';
import { MAP, cornerSites } from '../core/map.js';
import { CW } from '../core/carriageway.js';
import {
  EXAM,
  TASK_S,
  autobahnSeconds,
  isCountryRoad,
  reach,
  roadSeconds,
  roadNet,
  stepsTo,
} from '../core/exam-route.js';
import { brakingRoom, routeSeconds } from '../core/exam-tasks.js';
import { EX, exFault, exFinish, exSay } from './examiner.js';

const SPARE_S = 15;
const STEADY_S = 300;
const HALT = { before: 45, room: 45, brake: 1.5, stand: 1, longest: 40, grace: 120 };
const DROP_ORDER = ['sight', 'nearer', 'turn', 'box', 'gb', 'fast'];
const EXERCISES = ['turn', 'box', 'gb'];
const WORTH_S = 20;
const LEG_NAMES = {
  turn: ['Umkehren', 'turning round'],
  box: ['Einparken', 'parking in a bay'],
  gb: ['Gefahrbremsung', 'emergency stop'],
  fast: ['Landstraße', 'country road'],
  autobahn: ['Autobahn', 'Autobahn'],
  last: ['Rückwärtsaufgabe am Schluss', 'the reversing task at the end'],
};

export function clockInit() {
  EX.maxT = EXAM.max;
  EX.clock = { driven: 0, fast: 0, apart: 0, dropped: [], late: false, again: false };
}

const roadClock = () => autobahnSeconds(CW);
export const pace = () => clamp((EX.t - EX.clock.apart + STEADY_S) / (EX.clock.driven + STEADY_S), 1, 1.6);
function secondsToFinalTask() {
  const P = EX.P;
  const { task } = EX.plan[EX.plan.length - 1] || {};
  if (!P.e || !task) return Infinity;
  return (routeSeconds(MAP, P.e, Math.max(0, P.apDist || 0), EX.plan, roadClock()) - TASK_S[task]) * pace();
}

function stateOf(net, st) {
  const e = MAP.edges[st.out];
  const n = MAP.nodes[st.node];
  return e && n ? net.state(e.id, e.na === n ? 0 : 1) : null;
}
const onStreets = (net, from) =>
  reach(net, from, { cost: (link) => (link.c.out.kind === 'ramp' ? Infinity : link.secs) });

function dropLeg(plan, leg, here) {
  const net = roadNet(MAP);
  const nextGoal = plan.findIndex((st) => st.goal && st.leg > leg);
  if (nextGoal < 0) return null;
  let first = plan.findIndex((st) => st.leg === leg);
  while (first > 0 && plan[first - 1].leg == null) first--;
  const from = first > 0 ? stateOf(net, plan[first - 1]) : here(net);
  const steps = stepsTo(onStreets(net, from), stateOf(net, plan[nextGoal]));
  if (!steps.length) return null;
  const arrival = steps.pop();
  return [...plan.slice(0, first), ...steps, { ...plan[nextGoal], ...arrival }, ...plan.slice(nextGoal + 1)];
}

function nearerFinish(plan, here, tooMuch) {
  const net = roadNet(MAP);
  const goalAt = plan.findIndex((st) => st.goal && st.kind === 'last');
  if (goalAt < 0) return null;
  const { leg } = plan[goalAt];
  let first = plan.findIndex((st) => st.leg === leg);
  while (first > 0 && plan[first - 1].leg == null) first--;
  const from = first > 0 ? stateOf(net, plan[first - 1]) : here(net);
  const tree = onStreets(net, from);
  const open = (id) => !MAP.edges[id].closure;
  const wish = tree.secs[stateOf(net, plan[goalAt])] - tooMuch;
  const sites = cornerSites(MAP)
    .filter((q) => [q.A, q.B, q.S].every(open))
    .map((q) => ({ q, k: net.state(q.A, q.ai) }))
    .filter(({ k }) => k !== from)
    .sort((a, b) => tree.secs[b.k] - tree.secs[a.k]);
  const site = sites.find(({ k }) => tree.secs[k] <= wish) || sites[sites.length - 1];
  if (!site || tree.secs[site.k] === Infinity) return null;
  const steps = stepsTo(tree, site.k).map((st) => ({ ...st, leg, kind: 'last' }));
  Object.assign(steps[steps.length - 1], { goal: true, task: 'rev', site: site.q });
  return [...plan.slice(0, first), ...steps];
}

function shorterPlans(kind, here, tooMuch) {
  if (kind === 'nearer') return [nearerFinish(EX.plan, here, tooMuch)];
  return EX.plan.filter((st) => st.goal && st.kind === kind).map(({ leg }) => dropLeg(EX.plan, leg, here));
}

const autobahnAhead = () => EX.plan.some((st) => st.ab);
const missingName = (kind) => (kind === 'fast' && autobahnAhead() ? 'autobahn' : kind);

const secondsFrom = (outE, plan) => routeSeconds(MAP, outE, outE.len, plan, roadClock());

function fastRunFits(outE) {
  const last = EX.plan.findIndex((st) => st.kind === 'last');
  return EX.t + secondsFrom(outE, EX.plan.slice(0, last)) * pace() < EX.maxT - HALT.before;
}

const leftTooShort = (outE, plan) => EX.t + secondsFrom(outE, plan) * pace() < EXAM.shortest;

function shorten(outE, dir, tooMuch) {
  const here = (net) => net.state(outE.id, dir);
  const now = secondsFrom(outE, EX.plan);
  const fastDone = EX.clock.fast >= EXAM.fast.enough && !autobahnAhead();
  const inTime = EX.t + now < EX.maxT - SPARE_S;
  for (const kind of fastDone ? ['fast', ...DROP_ORDER] : DROP_ORDER) {
    if (inTime && EXERCISES.includes(kind)) continue;
    const plan = shorterPlans(kind, here, tooMuch).find(
      (q) => q && now - secondsFrom(outE, q) >= WORTH_S && !leftTooShort(outE, q),
    );
    if (!plan) continue;
    const spare = tooMuch - now + secondsFrom(outE, plan);
    const giveUpFast = kind === 'fast' && !fastDone;
    if (giveUpFast && fastRunFits(outE)) return;
    if (LEG_NAMES[kind] && (kind !== 'fast' || !fastDone)) EX.clock.dropped.push(missingName(kind));
    EX.plan = (giveUpFast && nearerFinish(plan, here, spare)) || plan;
    return;
  }
}

export function brakeLater() {
  const C = EX.clock;
  const plan = EX.plan;
  const net = roadNet(MAP);
  const goalAt = plan.findIndex((st) => st.goal);
  const place =
    !C.again && goalAt > 0 ? nearestQuietStreet(net, stateOf(net, plan[0]), stateOf(net, plan[goalAt])) : null;
  if (!place) {
    if (goalAt >= 0) C.dropped.push('gb');
    return false;
  }
  const detour = place.secs + TASK_S.gb - routeSeconds(MAP, MAP.edges[plan[0].out], 0, plan.slice(1, goalAt + 1), 0);
  if (EX.t + secondsToFinalTask() + detour * pace() > EX.maxT - SPARE_S) {
    C.dropped.push('gb');
    return false;
  }
  C.again = true;
  const leg = plan[goalAt].leg - 0.5;
  const there = place.there.map((st) => ({ ...st, leg, kind: 'gb' }));
  Object.assign(there[there.length - 1], { goal: true, task: 'gb' });
  const arrival = place.onward.pop();
  EX.plan = [
    { ...plan[0], leg },
    ...there,
    ...place.onward,
    { ...plan[goalAt], ...arrival },
    ...plan.slice(goalAt + 1),
  ];
  return true;
}

function nearestQuietStreet(net, from, goal) {
  const there = onStreets(net, from);
  const back = reach(net, goal, { back: true });
  let best = null;
  net.edges.forEach((e, j) => {
    if (e.closure || !brakingRoom(e)) return;
    for (const k of [j * 2, j * 2 + 1]) {
      const secs = there.secs[k] + back.secs[k];
      if (k !== from && k !== goal && (!best || secs < best.secs)) best = { k, secs };
    }
  });
  if (!best || best.secs === Infinity) return null;
  const onward = stepsTo(onStreets(net, best.k), goal);
  return onward.length ? { secs: best.secs, there: stepsTo(there, best.k), onward } : null;
}

export function clockExit(n, inE, outE) {
  const C = EX.clock;
  if (EX.mode !== 'exam' || inE === outE) return;
  C.driven += routeSeconds(MAP, inE, 0, [{ node: n.id, out: outE.id }], 0);
  if (isCountryRoad(inE)) C.fast += roadSeconds(inE);
  const next = EX.plan[0];
  if (EX.task || EX.trap || !next || next.said || next.ab || !EX.plan.some((st) => st.goal)) return;
  const tooMuch = secondsFrom(outE, EX.plan) - (EX.maxT - SPARE_S - EX.t) / pace();
  if (tooMuch > 0) shorten(outE, outE.na === n ? 0 : 1, tooMuch);
}

function safePlaceToStop(P) {
  const e = P.e;
  if (!e || !e.sw || e.limit > 50 || e.narrow || e.kind === 'ramp') return false;
  return P.apDist > HALT.room + (P.v * P.v) / (2 * HALT.brake);
}
export const halting = () => !!EX.task && EX.task.type === 'halt';

function leaveOut(plan) {
  addAll(
    EX.clock.dropped,
    plan.filter(({ goal, kind }) => goal && LEG_NAMES[kind]).map(({ kind }) => missingName(kind)),
  );
}
export function noteMissing() {
  leaveOut(EX.plan);
  if (EX.clock.dropped.includes('autobahn') && EX.clock.fast < EXAM.fast.enough) EX.clock.dropped.push('fast');
  const braked = [...(EX.test?.faults || []), ...EX.faults].some(({ code }) => code === 'gb' || code === 'gbok');
  const names = [...new Set(EX.clock.dropped)]
    .filter((kind) => kind !== 'gb' || !braked)
    .filter((kind) => kind !== 'fast' || EX.clock.fast < EXAM.fast.enough)
    .map((kind) => LEG_NAMES[kind]);
  EX.clock.dropped = [];
  if (!names.length) return;
  exFault(
    'timeout',
    0,
    'VB',
    'Hinweis: aus Zeitgründen entfallen: ' + names.map((q) => q[0]).join(', ') + ' – kein Fehler',
    'Note: left out because the time ran short: ' + names.map((q) => q[1]).join(', ') + ' – not a fault',
    0,
  );
}
function endOfDrive() {
  EX.task = null;
  exSay('Danke. Damit ist die Prüfungsfahrt beendet.', 'Thank you. That is the end of the test.', '');
  exFinish();
}

export function windDown(dt, onAutobahn) {
  if (EX.mode !== 'exam' || EX.phase !== 'drive') return;
  const P = EX.P;
  const T = EX.task;
  if (T || !EX.started || onAutobahn) EX.clock.apart += dt;
  if (halting()) {
    T.stillT = P.v < 0.05 ? T.stillT + dt : 0;
    const asked = EX.t - T.t;
    if (!P.jx && (T.stillT > HALT.stand || (asked > HALT.longest && EX.t >= EX.maxT))) endOfDrive();
    return;
  }
  if (T || P.jx) return;
  const fast = onAutobahn || !P.e || P.e.kind === 'ramp' || P.e.limit > 50;
  if (EX.t >= EX.maxT) {
    if (EX.t > EX.maxT + HALT.grace || !(fast || EX.clock.late)) endOfDrive();
    else if (fast) EX.clock.late = true;
  }
  const over = EX.t > EX.maxT - HALT.before && EX.t + secondsToFinalTask() > EX.maxT;
  if (EX.phase !== 'drive' || fast || !over || !safePlaceToStop(P)) return;
  leaveOut(EX.plan);
  EX.plan = [];
  EX.task = { type: 'halt', t: EX.t, stillT: 0 };
  exSay(
    'Die Prüfungszeit ist um. Bitte halten Sie am rechten Fahrbahnrand an, sobald es sicher möglich ist.',
    'The test time is over. Please stop at the right-hand side of the road as soon as it is safe.',
    'P',
  );
}
