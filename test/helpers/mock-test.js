import { DT, SIM } from '../../js/core/state.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { jamInit } from '../../js/sim/jam.js';
import { RUN } from '../../js/sim/situation-plan.js';
import { startRun } from '../../js/sim/situation-run.js';
import { streetInit } from '../../js/sim/street-events.js';
import { SURPRISE, surpriseInit } from '../../js/sim/surprises.js';
import { useTown } from './district.js';
import { sameCity } from './fingerprint.js';
import { watchStops } from './longest-stop.js';
import { watchRoad } from './road-watch.js';

const LONGEST = 45 * 60;

const START = {
  exam() {},
  train: () => startRun('train'),
  without() {
    RUN.plan = [];
    SURPRISE.left = 0;
  },
  free() {
    EX.mode = 'free';
    startRun('free');
    jamInit('free', EX.plan);
    streetInit('free');
    surpriseInit('free');
  },
};

export function useRoute({ id }, seed) {
  SIM.opt.townStyle = 'auto';
  if (id === 'offenbach') sameCity(seed, 'exam');
  else useTown(id, seed);
}

export function driveMockTest(city, seed, kind = 'exam') {
  useRoute(city, seed);
  startSimDrive('demo');
  START[kind]();
  const planned = RUN.plan.map(({ id }) => id);
  const { step, seen } = watchRoad();
  const stops = watchStops();
  while (EX.phase === 'drive' && !EX.crash && AP.on && EX.t < LONGEST) {
    driveStep(DT, {}, null);
    step();
    stops.step();
  }
  AP.on = false;
  return {
    city: city.id,
    seed,
    planned,
    situations: RUN.done,
    ended: EX.phase === 'done',
    crash: EX.crash?.en ?? null,
    minutes: EX.t / 60,
    longestStop: stops.longest,
    ...seen,
  };
}
