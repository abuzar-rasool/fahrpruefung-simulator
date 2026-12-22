import assert from 'node:assert/strict';
import { CW } from '../../js/core/carriageway.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { AP, apStart } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { JAM } from '../../js/sim/jam.js';
import { P } from '../../js/sim/player.js';
import { judgePlace, runInit, runStep } from '../../js/sim/topic-run.js';
import { mkVeh, placeOnLane } from '../../js/sim/traffic.js';
import { DT } from './district.js';

export function demoFrom(spot) {
  apStart();
  P.hand = false;
  AP.g = Object.assign(mkVeh('car'), { isGhost: true, aggr: false, v0f: 0.93, T: 2.1, v: spot.v || 0 });
  if (spot.at != null) {
    AP.mode = 'ab';
    AP.ab = { s: spot.at, d: CW.laneE[0], v: spot.v, ph: 'cruise', td: CW.laneE[0], hold: 0 };
    return;
  }
  AP.mode = 'road';
  placeOnLane(AP.g, P.e, spot.dir, spot.s);
}

export function drivePlace(place, { seed = 1, seconds = 420, each = () => {} } = {}) {
  JAM.drives = 0;
  SIM.lesson = { id: 'place', place };
  setRng(mulberry32(seed * 7919));
  startSimDrive('free', true, { ...place.spot, stage: place.stage });
  demoFrom(place.spot);
  const said = [];
  EX.onSay = (de) => said.push(de);
  const run = runInit(place);
  while (!run.done && !EX.crash && AP.on && EX.t < seconds) {
    driveStep(DT, { keySteer: false }, null);
    runStep(run, P);
    each(run);
  }
  AP.on = false;
  SIM.lesson = null;
  return {
    run,
    said,
    ...judgePlace(run),
    seconds: EX.t,
    crash: EX.crash,
    faults: EX.faults.map((f) => f.code + f.sev),
  };
}

export const sampleOf = (places) => [...new Map(places.map((place) => [place.kind, place])).values()];

export function drivesWell(place) {
  const { state, faults, crash } = drivePlace(place);
  assert.ok(['done', 'nearly'].includes(state), `${place.id} ${state} ${faults} ${crash?.de || ''}`);
}
