import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { useCity } from './fingerprint.js';
import { watchRoad } from './road-watch.js';

const DT = 1 / 60;
const TASK_RESULT = {
  gb: ['gbok', 'gb'],
  turn: ['umkehrok', 'turnHint', 'turnBad'],
  rev: ['revok', 'revMinor', 'revBad'],
  box: ['boxok', 'boxMinor', 'boxBad'],
  park: ['parkok', 'parkMinor', 'parkBad'],
};

export function closeCity() {
  Object.assign(MAP, { city: false, cityOnly: false, town: undefined, built: false });
}

export function driveExam(seed, { route = 'exam', each = () => {} } = {}) {
  SIM.opt.townStyle = 'auto';
  useCity(seed, route);
  startSimDrive('demo');
  const planned = MAP.route.filter((st) => st.task).map((st) => (st.task === 'last' ? 'park' : st.task));
  const log = {
    planned,
    started: {},
    zoneAt: null,
    zoneMetres: 0,
    townMetres: 0,
    fastAt: null,
    fastSeconds: 0,
    fastest: 0,
  };
  const said = [];
  EX.onSay = (de) => said.push(de);
  const road = watchRoad();
  let pastStart = false;
  while (EX.phase === 'drive' && !EX.crash && AP.on && EX.t < 35 * 60) {
    each();
    driveStep(DT, {}, null);
    road.step();
    const { P } = EX;
    log.fastest = Math.max(log.fastest, P.v * 3.6);
    if (P.jx && P.jx.node.id === MAP.role.plan.light) pastStart = true;
    if (EX.task) log.started[EX.task.type] ??= EX.t;
    if (!P.e || P.jx || !pastStart) continue;
    if (P.e.kind === 'zone' && P.e.limit === 30) {
      log.zoneAt ??= EX.t;
      log.zoneMetres += P.v * DT;
    } else if (P.e.limit === 50) log.townMetres += P.v * DT;
    if (P.e.kind === 'land' && P.e.limit >= 70) {
      log.fastAt ??= EX.t;
      if (P.v * 3.6 > 55) log.fastSeconds += DT;
    }
  }
  const codes = EX.faults.map((f) => f.code);
  return {
    ...log,
    road: road.seen,
    autobahn: MAP.info.route.tags.includes('autobahn'),
    said,
    phase: EX.phase,
    crash: EX.crash && EX.crash.en,
    end: EX.t,
    speedAtEnd: EX.P.v,
    left: EX.plan.length,
    done: planned.filter((task) => TASK_RESULT[task].some((code) => codes.includes(code))),
    wrongWays: EX.faults.filter((f) => f.code === 'nav').length,
    note: EX.faults.find((f) => f.code === 'timeout')?.de ?? null,
    serious: EX.faults.filter((f) => f.sev >= 2).map((f) => `${f.code}${f.sev}@${Math.round(f.t)} ${f.road}`),
  };
}
