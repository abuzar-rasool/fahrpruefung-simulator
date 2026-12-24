import { MAP, START } from '../core/map.js';
import { worldWindow } from '../core/world-window.js';
import { startFrom } from '../core/starts.js';
import { loadMotorway } from '../core/autobahn.js';
import { noCarriageway } from '../core/carriageway.js';
import { closureProps } from '../core/closures.js';
import { P } from './player.js';
import { TR } from './traffic.js';
import { EX } from './examiner.js';
import { STREET } from './street-events.js';
import { SIM } from '../core/state.js';
import { addAll } from '../core/util.js';

function inUse() {
  const ids = new Set();
  const hold = (e) => {
    if (e?.id) ids.add(e.id);
  };
  const turn = (c) => {
    hold(c?.in);
    hold(c?.out);
  };
  const vehicle = (v) => {
    if (!v) return;
    hold(v.e);
    hold(v.heightEdge);
    hold(v.lastEdge);
    hold(v.loc?.e);
    turn(v.conn);
    turn(v.next);
    turn(v.apConn);
    turn(v.lastConn);
    turn(v.after?.c);
    for (const e of v.trail || []) hold(e);
  };
  vehicle(P);
  for (const v of TR.veh) vehicle(v);
  for (const p of TR.peds) vehicle(p);
  for (const e of TR.parkBubble.edges.keys()) hold(e);
  vehicle(TR.bus);
  hold(TR.hold?.free);
  hold(STREET.van?.e);
  hold(P.leftJx?.edge);
  turn(P.jx?.conn);
  for (const step of [...(EX.plan || []), ...(EX.back?.plan || []), ...(EX.trap?.plan || [])]) ids.add(step.out);
  for (const id of [EX.back?.e, EX.task?.edge, EX.trap?.edge, START.edge, SIM.lesson?.spot?.edgeId])
    if (id) ids.add(id);
  return ids;
}

export function streamDrive(manifest, read, changed = null, from = null) {
  const town = (id) => (id && manifest.graph.starts ? startFrom(manifest.graph, id) : manifest.graph);
  const { areas, cities } = manifest.graph;
  const world = { ...manifest, areas, cities };
  let testAvailable;
  function startAt(id) {
    const home = id ? manifest.centres[id] : manifest;
    if (!home) throw new Error('Unknown world start');
    testAvailable = id ? !!manifest.tests[id] : Object.keys(manifest.tests).length > 0;
    Object.assign(world, { graph: town(id), start: home.start, centre: home.centre });
  }
  startAt(from);
  const drive = worldWindow(world, read, {
    pins: inUse,
    change(view, { jump, exam, seed }) {
      view.world.graph = exam ? town(exam.id) : world.graph;
      const closures = view.world.closures;
      closures.traps = {};
      if (exam) for (const cl of exam.traps) closures.traps[cl.node + '|' + cl.inEdge] = cl;
      Object.assign(MAP, view);
      if (jump) {
        Object.assign(MAP, {
          built: true,
          builtSeed: seed,
          builtKey: null,
          city: true,
          cityOnly: !exam?.motorway,
          town: world.graph.id,
          seed,
          info: { ...world.info, ...exam?.info, testAvailable },
          style: world.graph.style,
          drives: [],
          parks: [],
          ab: null,
          kerbPlan: null,
          role: exam ? { ...exam.role } : { start: world.start.edge },
          route: exam ? exam.route.map((st) => ({ ...st })) : [],
        });
        Object.assign(START, exam?.start || world.start);
        noCarriageway();
        if (exam?.motorway) loadMotorway(MAP, view.world.graph, exam.motorway);
      } else {
        TR.parked = TR.parked.filter((v) => !v.closure);
        addAll(TR.parked, closureProps(MAP));
      }
      MAP.role.boxes = MAP.edgeList.filter((e) => e.bay?.boxes).map((e) => e.id);
      changed?.(view, jump);
    },
  });
  return Object.assign(drive, { startAt });
}
