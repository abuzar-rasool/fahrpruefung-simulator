import assert from 'node:assert/strict';
import { DT } from '../../js/core/state.js';
import { hyp } from '../../js/core/util.js';
import { EX } from '../../js/sim/examiner.js';
import { JAM } from '../../js/sim/jam.js';
import { P } from '../../js/sim/player.js';
import { RUN } from '../../js/sim/situation-plan.js';
import { STREET } from '../../js/sim/street-events.js';
import { SURPRISE } from '../../js/sim/surprises.js';
import { TR, boxGap, unseen } from '../../js/sim/traffic.js';

const LOOK_STEP = 0.4;
export function behindParkedCar({ x, z }) {
  const far = hyp(x - P.x, z - P.z);
  for (let s = 0; s < far; s += LOOK_STEP) {
    const at = [P.x + ((x - P.x) * s) / far, P.z + ((z - P.z) * s) / far];
    if (TR.parked.some((c) => c.type === 'car' && boxGap(c, ...at) < 0)) return true;
  }
  return false;
}

const runsOut = (v) => v.child || v.ball;
const cameInAt = ({ x, z, h, v = 0 }) => [x - Math.cos(h) * v * DT, z - Math.sin(h) * v * DT];
const stepsOutOfTram = (v) => v.passenger && v.state === 'out';
const cameFairly = (v, eyes) =>
  stepsOutOfTram(v) ||
  eyes.some((from) => unseen(from, ...cameInAt(v))) ||
  !!v.pull ||
  (runsOut(v) && behindParkedCar(v));

const GOING_ON = {
  situation: () => RUN.now && !RUN.now.left,
  task: () => EX.task,
  siren: () => TR.siren && !EX.sir?.done,
  door: () => EX.doorEv,
  child: () => TR.peds.some((p) => runsOut(p) && p.onRoad),
  runner: () => STREET.hurry,
  pullOut: () => EX.pullEv && !EX.pullEv.done,
  van: () => STREET.van?.near != null && !STREET.van.passed,
  jam: () => JAM.on && P.apNode === JAM.on.node && !P.jx,
};

export function watchRoad() {
  let nextId = TR.nextId;
  let { from } = SURPRISE;
  let faults = EX.faults.length;
  let before = [];
  const passengers = new WeakSet(TR.peds.filter((p) => p.passenger));
  const isNew = (v) => {
    if (!v.passenger) return v.id >= nextId;
    if (passengers.has(v)) return false;
    passengers.add(v);
    return true;
  };
  let eyes = P;
  let bus = null;
  const leftItsStop = (v) => v.type === 'bus' && !!bus && hyp(v.x - bus.x, v.z - bus.z) < 1;
  const seen = { appeared: [], together: [], began: [], surprises: [], faults: [] };
  const now = () => Math.round(EX.t);
  const step = () => {
    for (const v of [...TR.veh, ...TR.peds])
      if (isNew(v) && !leftItsStop(v) && !cameFairly(v, [eyes, P]))
        seen.appeared.push(`${v.type} ${Math.round(hyp(v.x - P.x, v.z - P.z))} m away at ${now()} s`);
    nextId = TR.nextId;
    eyes = { x: P.x, z: P.z, h: P.h };
    bus = TR.bus && { x: TR.bus.x, z: TR.bus.z };
    const going = Object.keys(GOING_ON).filter((what) => GOING_ON[what]());
    const fresh = going.filter((what) => !before.includes(what));
    for (const what of fresh) seen.began.push({ what, t: now() });
    if (fresh.length && going.length > 1) seen.together.push(`${going.join(' and ')} at ${now()} s`);
    const around = [...new Set([...before, ...going])];
    before = going;
    if (SURPRISE.from !== from) seen.surprises.push(SURPRISE.order.at(-1));
    from = SURPRISE.from;
    for (const f of EX.faults.slice(faults))
      if (f.sev > 0) seen.faults.push([`${f.code}${f.sev}@${now()}`, ...around].join(' '));
    faults = EX.faults.length;
  };
  return { step, seen };
}

const MOST = { situations: 6, surprises: 1 };
export function assertFair({ appeared, together, began, surprises }) {
  assert.deepEqual(appeared, [], 'everybody starts out of sight');
  assert.deepEqual(together, [], 'one thing at a time');
  const situations = began.filter(({ what }) => what === 'situation').length;
  assert.ok(situations <= MOST.situations, `${situations} traffic situations`);
  assert.ok(surprises.length <= MOST.surprises, `surprises: ${surprises.join(', ')}`);
}
