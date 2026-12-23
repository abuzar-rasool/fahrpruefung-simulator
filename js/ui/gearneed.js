import { busOn } from '../core/events.js';
import { EX } from '../sim/examiner.js';
import { P } from '../sim/player.js';
import { TASK_STEPS, selectReverse } from './taskhint.js';

const STANDING = 0.3;
const STOPPED = 0.05;
const SETTLED_S = 0.7;
const SHOW_S = 8;
const WAITING = { queue: 8, junction: 8 };

const WISH = {};
const forget = () =>
  Object.assign(WISH, { braking: false, rolled: false, stoppedAt: null, askedAt: null, backwards: false });
forget();
busOn('carPlaced', forget);

function hasToWait() {
  if (EX.lead && EX.leadGap < WAITING.queue) return true;
  const n = P.jx ? P.jx.node : P.apNode;
  return !!n && n.type !== 'pass' && (!!P.jx || P.apDist < WAITING.junction);
}

function watchBrake() {
  const braking = P.brakeRelT === 0;
  const pressed = braking && !WISH.braking;
  WISH.braking = braking;
  const inReverse = P.gear === 'R';
  if (P.v > STANDING || inReverse) Object.assign(WISH, { rolled: !inReverse, stoppedAt: null, askedAt: null });
  else if (WISH.rolled && P.v < STOPPED) Object.assign(WISH, { rolled: false, stoppedAt: EX.t });
  if (!pressed || P.hand || WISH.stoppedAt == null || EX.t - WISH.stoppedAt < SETTLED_S) return;
  WISH.askedAt = hasToWait() ? null : EX.t;
}

const wantsBack = () => EX.roam && EX.ab.zone == null && WISH.askedAt != null && EX.t - WISH.askedAt < SHOW_S;
const taskShowsGear = () => {
  const { type, phase, revT } = EX.task || {};
  return type === 'box' ? phase !== 'soon' : type === 'park' && revT != null;
};

export function gearNeed(helping) {
  watchBrake();
  const standing = P.v <= STANDING;
  if (P.gear !== 'N') WISH.backwards = P.gear === 'D' && standing && EX.task?.revT == null;
  if (P.manual || P.gear !== 'N') return helping && wantsBack() ? selectReverse(P) : null;
  if (!standing || EX.phase !== 'drive' || taskShowsGear()) return null;
  return WISH.backwards ? TASK_STEPS.reverseAgain : TASK_STEPS.forwardNeutral;
}
