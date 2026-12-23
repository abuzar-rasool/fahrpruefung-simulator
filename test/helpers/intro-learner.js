import { MAP, START } from '../../js/core/map.js';
import { DT, SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { LESSON_BY_ID } from '../../js/data/lessons.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { INTRO } from '../../js/sim/intro-run.js';
import { P, playerAction } from '../../js/sim/player.js';
import { lessonSpotFor } from '../../js/ui/lesson-run.js';

const TAP = { left: 'left', right: 'right' };
const SWITCH = { indL: 'indL', offL: 'indL', cancel: 'indL', indR: 'indR', offR: 'indR' };
const LOOK = { shL: 'shL', shR: 'shR' };
const BRAKE = ['stop', 'slow'];
const GEARS = { hand: 1.6, first: 2.5, press: 3 };

export function startIntro(seed = 1, trans = 'auto') {
  setRng(mulberry32(seed));
  SIM.mode = 'free';
  Object.assign(SIM.opt, { steerSens: 1, trans, keyAssist: 'off', steer: 'keys', speedAssist: true });
  startSimDrive('free', true, lessonSpotFor(LESSON_BY_ID['first-drive'], MAP, START));
  return INTRO.now;
}

function sideOfTheLine(I) {
  const aim = I.points[Math.min(I.points.length - 1, Math.round((I.at + Math.max(7, P.v * 2)) * 2))];
  return -(aim.x - P.x) * Math.sin(P.h) + (aim.z - P.z) * Math.cos(P.h);
}

function shiftGears(t, brake) {
  if (P.hand && t > GEARS.hand) playerAction('hand');
  const first = P.mg === 0 && t > GEARS.first;
  if (first && P.clutch > 0.8) playerAction('gearUp');
  return first || P.stalled || (brake && P.v < GEARS.press);
}

export function learnIntro({
  seed = 1,
  seconds = 240,
  delay = 0.4,
  tap = 0.25,
  slack = 0.5,
  heldGas = true,
  watchesRoad = true,
  trans = 'auto',
  ignores = [],
  each = () => {},
} = {}) {
  const I = startIntro(seed, trans);
  const seen = [];
  const log = [];
  const rest = delay + 0.6;
  const hands = { key: null, until: 0, next: 0 };
  let gas = false;
  let t = 0;
  for (; t < seconds && !I.done; t += DT) {
    if (I.task !== log.at(-1)?.[1]) log.push([+t.toFixed(1), I.task, Math.round(I.at)]);
    const missed = ignores.includes(I.cue) || ignores.includes(I.task + ':' + I.cue);
    seen.push({ cue: missed ? null : I.cue, side: sideOfTheLine(I) });
    const { cue, side } = seen[Math.max(0, seen.length - 1 - Math.round(delay / DT))];
    const brake = BRAKE.includes(cue);
    if (cue === 'gas') gas = true;
    else if (brake || (!heldGas && !cue)) gas = false;
    if (TAP[cue] && t >= hands.next) Object.assign(hands, { key: TAP[cue], until: t + tap, next: t + tap + rest });
    if (SWITCH[cue] && t >= hands.next) {
      playerAction(SWITCH[cue]);
      hands.next = t + rest;
    }
    const tapping = t < hands.until ? hands.key : null;
    const looking = watchesRoad && !tapping && P.v > 1;
    const left = tapping === 'left' || (looking && side < -slack);
    const right = tapping === 'right' || (looking && side > slack);
    const clutch = trans === 'manual' && shiftGears(t, brake);
    driveStep(DT, { keySteer: true, gas, brake, clutch, left, right }, () => (LOOK[cue] ? [LOOK[cue]] : []));
    each(I, t);
  }
  return { I, seconds: t, log, faults: EX.faults.length };
}
