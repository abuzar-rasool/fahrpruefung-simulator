import { SIM } from '../core/state.js';
import { EX, inNarrow } from './examiner.js';
import { INTRO } from './intro-run.js';
import { P } from './player.js';
import { TR } from './traffic.js';
import { tramNear } from './tram-rules.js';

const BACK = { still: 0.08, stood: 0.3, turnsRound: 0.5 };
const WAITING = { queue: 12, junction: 15, light: 30, crossing: 20, tram: 25 };
const BEHIND = { metres: 8, inTask: 3, rolling: 2, seconds: 3, spare: 0.5 };
const AHEAD = {
  person: { metres: 15, side: 2.5 },
  parked: { metres: 15, side: 2.5 },
  oncoming: { metres: 35, side: 6 },
};
const STOP_TASKS = ['gb', 'halt'];

function placeOf(w) {
  const ch = Math.cos(P.h);
  const sh = Math.sin(P.h);
  const x = w.x - P.x;
  const z = w.z - P.z;
  return { along: x * ch + z * sh, side: Math.abs(z * ch - x * sh) };
}
const isAhead = (w, { metres, side }) => {
  const at = placeOf(w);
  return at.along > 0 && at.along < metres && at.side < side;
};
const personAhead = () => TR.peds.some((p) => isAhead(p, AHEAD.person));
const roadIsTight = () => (P.e && inNarrow(P.e, P.es)) || TR.parked.some((c) => isAhead(c, AHEAD.parked));
const oncoming = () =>
  roadIsTight() &&
  TR.veh.some((w) => w.v > BACK.turnsRound && Math.cos(w.h - P.h) < -0.6 && isAhead(w, AHEAD.oncoming));

export function hasToWait() {
  if (EX.lead && EX.leadGap < WAITING.queue) return true;
  const n = P.jx ? P.jx.node : P.apNode;
  if (!n || n.type === 'pass') return false;
  return !!P.jx || P.apDist < (n.type === 'light' ? WAITING.light : WAITING.junction);
}

function crossingAhead() {
  if (P.jx || !P.e) return false;
  const ahead = (at) => at != null && (P.dir === 0 ? at - P.es : P.es - at);
  return [P.e.zebra, P.e.rail].some((at) => ahead(at) > 0 && ahead(at) < WAITING.crossing + P.len / 2);
}

function somebodyBehind(metres) {
  const close = (gap, w) => gap < metres + (w.v || 0) * BEHIND.seconds;
  return [TR.veh, TR.ab, TR.trams, TR.peds, TR.bus ? [TR.bus] : []].flat().some((w) => {
    if (w.lead === P && close(w.leadGap, w)) return true;
    const { along, side } = placeOf(w);
    const beside = side - (P.wid + (w.wid || 0.6)) / 2;
    return along < 0 && beside < BEHIND.spare && close(-along - (P.len + (w.len || 0.6)) / 2, w);
  });
}

const reversingTask = () => {
  const { type, phase, corner, passed, revT } = EX.task || {};
  return type === 'park' || (type === 'box' && phase !== 'soon') || (!!corner && (passed || revT != null));
};
const mustStand = () =>
  P.hand ||
  (!(EX.task?.corner && reversingTask()) && hasToWait()) ||
  crossingAhead() ||
  tramNear(P.x, P.z, WAITING.tram) ||
  somebodyBehind(reversingTask() ? BEHIND.inTask : BEHIND.metres) ||
  (!reversingTask() && oncoming());
const surprise = () => [EX.doorEv, EX.ballEv, EX.pullEv].some((event) => event && !event.done);
const stopsForSomething = () =>
  EX.phase !== 'drive' ||
  !!INTRO.now ||
  !!TR.siren ||
  surprise() ||
  STOP_TASKS.includes(EX.task?.type) ||
  (!!EX.lead && EX.leadGap < WAITING.queue) ||
  personAhead();

function newPressNeeded(ctl, standing) {
  if (!ctl.brake) return false;
  if (P.newPress || ctl.kick || stopsForSomething()) return true;
  if (standing) return mustStand();
  return P.backKey ? somebodyBehind(BEHIND.rolling) : reversingTask();
}

export function brakeReverse(dt, ctl) {
  P.brakeReverses = !!ctl.brakeReverses && SIM.opt.trans !== 'manual' && ctl.pad?.brake == null;
  if (P.gear !== 'R' || !P.brakeReverses) P.backKey = false;
  P.brakeHeld = !!ctl.brake;
  if (!P.brakeReverses) return ctl;
  const standing = Math.abs(P.sv) < BACK.still;
  P.stoodT = standing ? P.stoodT + dt : 0;
  P.newPress = newPressNeeded(ctl, standing);
  const back = ctl.brake && !ctl.gas && !P.newPress;
  if (!P.backKey && back && P.stoodT >= BACK.stood && P.gear !== 'R') Object.assign(P, { gear: 'R', backKey: true });
  if (P.backKey && ctl.gas && !ctl.brake && Math.abs(P.sv) < BACK.turnsRound)
    Object.assign(P, { gear: 'D', backKey: false });
  return P.backKey ? { ...ctl, gas: back, brake: !back } : ctl;
}
