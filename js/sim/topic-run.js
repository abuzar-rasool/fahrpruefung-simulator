import { MAP } from '../core/map.js';
import { boxSoon } from './box-task.js';
import { EX } from './examiner.js';
import { parkVan } from './street-events.js';
import { TR, spawnZebraPed } from './traffic.js';

const STAGE = { walker: null, clear: 60 };
const OFF_WAY = { settle: 12, end: 45 };
const TASK_DONE = {
  gb: ['gbok', 'gb'],
  turn: ['umkehrok', 'turnHint', 'turnBad'],
  rev: ['revok', 'revMinor', 'revBad'],
  park: ['parkok', 'parkMinor', 'parkBad'],
  box: ['boxok', 'boxMinor', 'boxBad'],
};
const TASK_REST = 3;

function stageVan({ edge, dir, s }) {
  const e = MAP.edges[edge];
  TR.veh = TR.veh.filter((w) => w.e !== e || w.idx !== dir || Math.abs(w.s - s) > STAGE.clear);
  parkVan(TR, { e, idx: dir, s });
}

export function stagePlace(stage) {
  STAGE.walker = null;
  if (!stage) return;
  if (stage.box) boxSoon(MAP.edges[stage.box]);
  if (stage.node) EX.sitBook.wish = { node: stage.node, ids: stage.ids };
  if (stage.van) stageVan(stage.van);
  if (stage.zebra) {
    STAGE.walker = stage;
    TR.pedT = Infinity;
  }
}

export function stageStep(P) {
  const stage = STAGE.walker;
  if (!stage) return;
  const e = MAP.edges[stage.zebra];
  const q = e.poly.at(e.zebra);
  if (Math.hypot(q.x - P.x, q.z - P.z) > stage.ahead) return;
  spawnZebraPed(e);
  TR.pedT = stage.pause;
  STAGE.walker = null;
}

export function runInit(place) {
  return {
    place,
    at: 0,
    off: null,
    started: false,
    taskEnd: null,
    reached: false,
    wrong: false,
    late: false,
    done: false,
  };
}

const alongLane = (P) => (P.dir ? P.e.len - P.e.trimB - P.es : P.es - P.e.trimA);

function offWay(run, P) {
  if (!P.e || P.jx) return false;
  const at = run.place.way.indexOf(P.e.id, run.at);
  if (at >= 0) {
    run.at = at;
    run.off = null;
    return false;
  }
  run.off ??= EX.dist;
  if (EX.dist - run.off > OFF_WAY.settle) run.wrong = true;
  if (EX.dist - run.off > OFF_WAY.end) run.done = true;
  return true;
}

function atFinish({ finish }, P) {
  if (!P.e || P.jx || P.e.id !== finish.edge || (!P.e.oneway && P.dir !== finish.dir)) return false;
  return alongLane(P) >= finish.s && (!finish.lane || typeof EX.ab.zone === 'number');
}

function wayStep(run, P) {
  if (EX.plan[0]?.laneFixed) run.late = true;
  if (!offWay(run, P) && atFinish(run.place, P)) run.reached = run.done = true;
}

function taskStep(run, P) {
  const { task } = run.place;
  if (EX.task?.type === task) run.started = true;
  if (EX.faults.some((f) => TASK_DONE[task].includes(f.code))) {
    run.taskEnd ??= EX.t;
    run.reached = true;
    run.done = EX.phase === 'done' || EX.t - run.taskEnd > TASK_REST;
  } else if (run.started) run.done = !EX.task;
  else offWay(run, P);
}

export function runStep(run, P) {
  if (run.done) return true;
  if (run.place.task) taskStep(run, P);
  else wayStep(run, P);
  return run.done;
}

const worst = (faults) => faults.toSorted((a, b) => b.sev - a.sev || a.t - b.t)[0] || null;

export function judgePlace(run, faults = EX.faults) {
  const counted = faults.filter((f) => f.sev > 0);
  const fault = worst(counted);
  const { place, reached, wrong, late } = run;
  const about = { id: place.id, fault, minor: counted.filter((f) => f.sev === 1).length };
  if (fault?.sev >= 2) return { ...about, state: 'fault' };
  if (wrong) return { ...about, state: late ? 'late' : 'way' };
  if (!reached) return { ...about, state: 'open' };
  return { ...about, state: fault ? 'nearly' : 'done' };
}
