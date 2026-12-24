import { hyp } from './util.js';

const STEP_M = 8;
const JUMP_M = 40;
const KEEP_M = 420;
const BACK_M = 80;
const BACK_S = 8;
const PLAN_STEPS = 4;
const AFTER_M = 45;
export const MOST_PLACES = 5;

const TRAIL = { points: [], exit: null };

export function trailReset() {
  Object.assign(TRAIL, { points: [], exit: null });
}

function noteOwnWay({ roam, lastExit }) {
  if (!roam || !lastExit || lastExit === TRAIL.exit) return;
  TRAIL.exit = lastExit;
  const { node, conn } = lastExit;
  if (!conn) return;
  for (const { plan } of TRAIL.points) if (plan.length < PLAN_STEPS) plan.push({ node: node.id, out: conn.out.id });
}

export function trailStep(car, exam) {
  noteOwnWay(exam);
  const last = TRAIL.points.at(-1);
  if (last && exam.dist - last.dist < STEP_M) return;
  const road = car.e;
  if (!road || car.jx || exam.task || exam.inBay || typeof exam.ab?.zone === 'number') return;
  if (road.kind === 'ab' || road.kind === 'ramp') return;
  if (last && hyp(car.x - last.x, car.z - last.z) > exam.dist - last.dist + JUMP_M) TRAIL.points = [];
  const dir = road.oneway ? 0 : car.dir || 0;
  const lane = road.lane[dir] || road.lane[0];
  TRAIL.points.push({
    road: road.id,
    dir,
    s: lane.project(car.x, car.z).s,
    x: car.x,
    z: car.z,
    dist: exam.dist,
    plan: exam.plan.slice(0, PLAN_STEPS).map((step) => ({ node: step.node, out: step.out })),
  });
  while (TRAIL.points.length && exam.dist - TRAIL.points[0].dist > KEEP_M) TRAIL.points.shift();
}

export function placeBefore(dist, speed) {
  const wanted = Math.max(BACK_M, speed * BACK_S);
  const near = TRAIL.points.filter((p) => dist - p.dist <= KEEP_M);
  const point = near.findLast((p) => dist - p.dist >= wanted) || near[0];
  return point ? { ...point, ahead: Math.round(dist - point.dist) } : null;
}

export function placesToRetry(ranked) {
  return ranked
    .filter((group) => group.fault.back)
    .slice(0, MOST_PLACES)
    .map(({ fault }) => ({ code: fault.code, fault, back: fault.back }));
}

export function retrySpot(back) {
  return {
    edgeId: back.road,
    s: back.s,
    dir: back.dir,
    plan: back.plan.map((step) => ({ ...step })),
    stage: back.stage,
    goal: back.ahead + AFTER_M,
  };
}
