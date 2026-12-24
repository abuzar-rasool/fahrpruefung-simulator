import { MAP } from '../../js/core/map.js';
import { openRoads } from '../../js/core/open-roads.js';
import { DT, SIM } from '../../js/core/state.js';
import { ms, mulberry32, setRng } from '../../js/core/util.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { RUN, fairPlaces } from '../../js/sim/situation-plan.js';
import { situationOf } from '../../js/sim/situations.js';
import { againLesson } from '../../js/ui/again.js';
import { driveToJunction } from './learner.js';
import { watchRoad } from './road-watch.js';
import { demoFrom } from './topic-drive.js';

const START = { before: 320, line: 30, edge: 6, room: 50, v: 6, share: 0.9 };
const LONGEST = 240;
const AFTERWARDS = 2;

const laneTo = (c) => c.appr || c.lead || c.in.lane[c.inIdx];
const step = ({ c }) => ({ node: c.node.id, out: c.out.id });

function openLinks() {
  const { net, loop } = openRoads(MAP);
  return net.into.map((links) => links.filter(({ c, from, to }) => !c.closed && loop[from] && loop[to]));
}

function wayTo(link, into) {
  const way = [link];
  let left = START.before;
  for (;;) {
    const { in: e, inIdx: dir } = way[0].c;
    const { len } = laneTo(way[0].c);
    if (left <= len - START.edge && len >= START.room && !e.narrow) {
      const s = Math.max(START.edge, Math.min(len - left, len - START.line));
      const v = Math.min(START.v, ms(e.limit) * START.share);
      return { conn: link.c, ahead: way.length - 1, spot: { edgeId: e.id, dir, s, v, plan: way.map(step) } };
    }
    const before = into[way[0].from].toSorted((a, b) => (b.c.turn === 'straight') - (a.c.turn === 'straight'))[0];
    if (!before || way.includes(before)) return null;
    left -= len + before.c.poly.len;
    way.unshift(before);
  }
}

function placeOn(way, id) {
  const { edgeId, plan } = way.spot;
  const place = fairPlaces(MAP, [{ out: edgeId }, ...plan]).find((p) => p.id === id && p.step === plan.at(-1));
  return place && { ...way, place };
}

export function* placesOnMap(id) {
  const into = openLinks();
  const ways = into
    .flat()
    .filter(({ c }) => situationOf(id).who(c))
    .map((link) => wayTo(link, into))
    .filter(Boolean);
  for (const way of ways.toSorted((a, b) => a.ahead - b.ahead)) {
    const planned = placeOn(way, id);
    if (planned) yield planned;
  }
}

function withoutOthers() {
  SIM.lesson = null;
  SIM.cond.dens = '0';
}

function planOnly({ place, ahead }) {
  Object.assign(RUN, { mode: 'exam', plan: [{ ...place, step: EX.plan[ahead] }] });
  return watchRoad();
}

const report = ({ seen }) => ({
  ...(RUN.done[0] ?? { state: 'nothing came' }),
  ...seen,
  crash: EX.crash?.en ?? null,
  codes: EX.faults.filter((f) => f.sev > 0).map((f) => f.code),
});

const droveOn = ({ conn }) => EX.lastExit?.conn === conn && EX.t - EX.lastExit.t > AFTERWARDS && !RUN.now;

function driveFrom(spot, { begin = watchRoad, over = () => false, watch = () => {} } = {}) {
  setRng(mulberry32(1));
  withoutOthers();
  startSimDrive('free', true, spot);
  const road = begin();
  demoFrom(spot);
  while (!RUN.done.length && !EX.crash && !over() && EX.t < LONGEST) {
    driveStep(DT, { keySteer: false }, null);
    road.step();
    watch();
  }
  return report(road);
}

export function driveWithCare(planned, { alone = false, watch } = {}) {
  const begin = () => {
    const road = planOnly(planned);
    if (alone) RUN.plan = [];
    return road;
  };
  return driveFrom(planned.spot, { begin, over: () => droveOn(planned), watch });
}
export const driveAgain = (fault) => driveFrom(againLesson({ code: fault.code, fault, back: fault.back }, 0, 1).spot);

export function driveWithoutLooking(planned, { watch = () => {} } = {}) {
  const { conn, spot } = planned;
  let road = null;
  const begin = () => {
    road = planOnly(planned);
    demoFrom(spot);
    return {
      conn,
      node: conn.node,
      get result() {
        return RUN.done[0];
      },
    };
  };
  withoutOthers();
  driveToJunction(spot, {
    seconds: LONGEST,
    begin,
    guided: () => AP.on && (!!P.jx || P.e !== conn.in),
    watch() {
      road.step();
      watch();
    },
  });
  SIM.lesson = null;
  return report(road);
}

const CRASHES = ['crash', 'pedhit'];
export function tryPlace(planned) {
  const { place, conn } = planned;
  const careful = driveWithCare(planned);
  const usual = careful.codes.length ? driveWithCare(planned, { alone: true }).codes : [];
  const careless = driveWithoutLooking(planned);
  const fitting = [...CRASHES, ...situationOf(place.id).faults].includes(careless.code);
  return {
    name: `${place.id} at ${conn.id}`,
    problems: [
      ...careful.codes.filter((code) => !usual.includes(code)).map((code) => `wrong fault: ${code}`),
      ...careful.appeared.map((who) => `in view: ${who}`),
      ...careful.together.map((what) => `at once: ${what}`),
    ],
    known: careful.codes.filter((code) => usual.includes(code)).map((code) => `also without the others: ${code}`),
    missed: [
      careful.state !== 'met' && `a careful driver does not meet it: ${careful.state}`,
      !fitting && `a careless driver gets no fitting fault: ${careless.state} ${careless.code ?? ''}`,
    ].filter(Boolean),
  };
}
