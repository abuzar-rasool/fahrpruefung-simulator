import { MAP } from '../../js/core/map.js';
import { CW } from '../../js/core/carriageway.js';
import { SIM } from '../../js/core/state.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { JAM } from '../../js/sim/jam.js';
import { P } from '../../js/sim/player.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { useCity } from './fingerprint.js';

export const close = () => {
  MAP.city = false;
  MAP.cityOnly = false;
  MAP.town = undefined;
  MAP.built = false;
};

export function demo(seed, route) {
  SIM.opt.townStyle = 'auto';
  JAM.drives = 0;
  useCity(seed, route);
  startSimDrive('demo');
  EX.maxT = Infinity;
  const log = { said: [], names: [CW.name], fades: 0, onWest: false, from: null, to: null };
  EX.onSay = (de) => log.said.push(de);
  const step = () => {
    driveStep(1 / 60, {}, null);
    if (CW.name !== log.names[log.names.length - 1]) log.names.push(CW.name);
    if (CW.name !== 'main' && log.from == null) log.from = EX.t;
    if (EX.fade && EX.fade.at === EX.t) log.fades++;
    if (CW.name === 'back' && P.e && CW.chain.includes(P.e.id)) log.onWest = true;
    else if (log.onWest && log.to == null && P.e && !P.jx) log.to = EX.t;
  };
  const run = (until, minutes = 90) => {
    for (let k = 0; k < minutes * 3600 && EX.phase === 'drive' && AP.on && !EX.crash && !until(); k++) step();
  };
  return { log, run };
}
export function startNear(run, step) {
  run(() => AP.g && AP.mode === 'road');
  const st = EX.plan[step];
  const e = MAP.edges[st.out];
  const q = e.lane[e.a === st.node ? 0 : 1].at(3);
  EX.teleport = { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 0, clear: 40, turned: true };
  EX.plan = EX.plan.slice(step + 1);
}
const STEPS_BEFORE = 5;
export const startBeforeAutobahn = (run) =>
  startNear(run, EX.plan.findIndex((st) => st.out === MAP.role.abEntryRamp) - STEPS_BEFORE);
export const serious = (from = -1, to = Infinity) =>
  EX.faults
    .filter((f) => f.sev >= 2 && f.t >= from && f.t <= to)
    .map((f) => `${f.code}${f.sev}@${Math.round(f.t)} ${f.road}`);
