import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { CW } from '../../js/core/carriageway.js';
import { MAP, buildMap } from '../../js/core/map.js';
import { barrierAt, middleOfLanes, motorwaysOf, oncoming } from '../../js/core/motorway.js';
import { DT, SIM } from '../../js/core/state.js';
import { Poly, ms } from '../../js/core/util.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR } from '../../js/sim/traffic.js';
import { checkMotorways, findings } from '../../tools/city_check.js';
import { lanePlacements, lanesLeftOfLine } from '../../tools/city_placements.js';
import { spreadPairs } from '../../tools/city_pairs.js';
import { WHEEL_DEG, pedals, steering } from '../helpers/learner.js';
import { realTown } from '../helpers/real-town.js';

const CITIES = ['offenbach', 'bamberg', 'paderborn', 'frankfurt-kalbach', 'frankfurt-rebstock'];
const SPEED = 100;

after(() => Object.assign(MAP, { city: false, cityOnly: false, town: undefined, built: false }));

test('the line of a motorway lies where OpenStreetMap says, or in the middle of the lanes that go on', () => {
  for (const [lanes, placement, turns, left] of [
    ['5', 'middle_of:2', '', 1.5],
    ['4', 'right_of:1', 'through|through|slight_right|slight_right', 1],
    ['3', 'left_of:2', '', 1],
    ['4', undefined, 'none|none|none|merge_to_left', 1.5],
    ['3', undefined, 'through|through|slight_right', 1],
    ['3', 'transition', '', 1.5],
    ['2', undefined, 'slight_right|slight_right', 1],
  ])
    assert.equal(lanesLeftOfLine({ lanes, placement, 'turn:lanes': turns }), left, `${lanes} ${placement} ${turns}`);
  const nodes = [
    { x: 0, z: 0 },
    { x: 90, z: 0 },
  ];
  const ways = [
    { id: 1, nodes, tags: { lanes: '4', placement: 'middle_of:2' } },
    { id: 2, nodes, tags: { lanes: '3' } },
  ];
  const road = (kind, lanes, id) => ({ kind, ow: 1, nl: [lanes, 0], ways: [id] });
  const edges = [road('motorway', 3, 2), road('motorway', 4, 1), road('main', 4, 1)];
  assert.deepEqual(lanePlacements(ways, edges), [[1, 1.5]]);
});

test('where a lane begins on the right, the left edge of the road goes straight on', () => {
  const line = new Poly([
    { x: 0, z: 0 },
    { x: 300, z: 0 },
  ]);
  const leftOf = (lanes, leftEdge) => {
    const e = { lw: 3.75, nl: [lanes, 1], leftEdge };
    const middle = middleOfLanes(line, e);
    return [0, 30, 150, 300].map((s) => middle.at(s).z - (lanes * e.lw) / 2);
  };
  const edge = 1.5 * 3.75;
  for (const lanes of [3, 4, 5]) assert.deepEqual(leftOf(lanes, [edge, edge, edge]), Array(4).fill(-edge));
  const [start, soon, half, end] = leftOf(4, [edge + 1, edge, edge]);
  assert.ok(Math.abs(start + edge + 1) < 0.01 && soon > start && soon < half, 'a step is spread over a long way');
  assert.deepEqual([half, end], [-edge, -edge]);
});

test('two sides whose mapped lines are too close move apart, a crossing on two levels stays', () => {
  const at = (id, x, z) => ({ id, x, z });
  const side = (a, b) => ({ a: a.id, b: b.id, kind: 'motorway', ow: 1, name: '', pts: [a, b] });
  const [a, b, c, d] = [at('a', 0, 0), at('b', 600, 0), at('c', 600, -7), at('d', 0, -7)];
  const netOf = (edges) => {
    const nodes = new Map(edges.flatMap(({ pts }) => pts).map((p) => [p.id, { ...p }]));
    const incidence = () => new Map([...nodes.keys()].map((id) => [id, edges.filter((e) => e.a === id || e.b === id)]));
    return { nodes, edges, incidence };
  };
  const [east, west] = [side(a, b), side(c, d)];
  assert.equal(
    spreadPairs(netOf([east, west]), () => 1),
    2,
  );
  const middle = (e) => e.pts.find(({ x }) => Math.abs(x - 300) < 3).z;
  assert.ok(middle(east) - middle(west) >= 2 * 3.75 + 0.5, `${middle(east)} ${middle(west)}`);
  assert.deepEqual([east.pts[0].z, west.pts[0].z], [0, -7], 'the ends of the map stay');
  const crossing = [side(a, b), side(at('e', 600, 40), at('f', 0, -40))];
  assert.equal(
    spreadPairs(netOf(crossing), () => 1),
    0,
  );
});

const besideLine = (e) => e.hw - e.leftEdge[1];

function tightest(roads) {
  let worst = null;
  for (const e of roads) {
    const beside = oncoming(e, motorwaysOf(MAP.edgeList));
    for (let s = 60; s < e.len - 60; s += 10) {
      const other = beside(s);
      const room = other && other.gap - besideLine(e) - besideLine(other.o);
      if (other && !(worst?.room <= room)) worst = { e, s, other, room };
    }
  }
  return worst;
}

function leftLane(e, from, to) {
  const lane = e.poly.offset(e.lw / 2 - e.hw);
  return Array.from({ length: Math.floor((to - from) * 2) }, (_, k) => lane.at(from + k / 2));
}

function driveLeft({ e, s, other }) {
  Object.assign(SIM, { mode: 'free', lesson: null, env: null, help: false });
  Object.assign(SIM.cond, { time: 'tag', weather: 'klar', dens: '0' });
  Object.assign(SIM.opt, { steerSens: 1, wheelDeg: WHEEL_DEG, speedAssist: false, trans: 'auto' });
  const points = leftLane(e, Math.max(0, s - 90), Math.min(e.len, s + 90));
  startSimDrive('free', true, { edgeId: e.id, dir: 0, s: s - 60 });
  const [first] = points;
  playerReset(first.x, first.z, Math.atan2(first.dz, first.dx), ms(SPEED));
  const against = other.o.poly.offset(other.o.lw / 2 - other.o.hw);
  const state = { k: 0 };
  let nearest = Infinity;
  for (let t = 0; t < 12 && !EX.crash && state.k < points.length - 20; t += DT) {
    TR.veh = [];
    TR.ab = [-40, -20, 0, 20, 40].map((d, id) => {
      const q = against.at(other.s + d);
      return { id, x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 0, len: 4.5, wid: 1.9, dir: -1, s: -1e4, d: 0 };
    });
    driveStep(
      DT,
      { keySteer: false, pad: { steer: steering({ points }, state), wheel: true, ...pedals(ms(SPEED)) } },
      null,
    );
    const at = e.poly.project(P.x, P.z);
    nearest = Math.min(nearest, e.hw + barrierAt(e, at.s).room + at.d - P.wid / 2);
  }
  return { crash: EX.crash?.code, faults: EX.faults.filter(({ sev }) => sev > 0).map(({ code }) => code), nearest };
}

for (const city of CITIES)
  test(`${city}: the left lane is free of the barrier and of oncoming cars, also where it was worst`, () => {
    realTown(city);
    const out = findings();
    checkMotorways(MAP, out);
    assert.deepEqual(out.problems, []);
    const roads = motorwaysOf(MAP.edgeList);
    const place = tightest(roads);
    assert.ok(place.room < 0.5, 'the worst place would be too narrow without the placement of the line');
    const { crash, faults, nearest } = driveLeft(place);
    assert.deepEqual([crash, faults], [undefined, []]);
    assert.ok(nearest > 0.5, `${nearest} m between the car and the barrier`);
    for (const e of roads) e.poly = e.poly.offset(-besideLine(e));
    checkMotorways(MAP, out);
    assert.ok(out.problems.length, 'the check finds roads with their lanes in the middle of the mapped line');
  });

test('the examiner reports the central barrier where it is drawn, and drives in the lanes that are drawn', () => {
  realTown('offenbach');
  Object.assign(MAP, { cityOnly: false, built: false });
  buildMap();
  assert.ok(CW.on);
  let start = 0;
  for (const id of CW.chain) {
    const e = MAP.edges[id];
    for (let s = 40; s < e.len - 40; s += 200) {
      const barrier = CW.world(start + s, CW.dMedE - CW.barrierAt(start + s));
      const { s: along, d } = e.poly.project(barrier.x, barrier.z);
      assert.ok(Math.abs(d + e.hw + barrierAt(e, along).room) < 0.1, `${id} ${s}: ${d}`);
      const lane = CW.world(start + s, CW.laneE.at(-1));
      assert.ok(Math.abs(e.poly.project(lane.x, lane.z).d + e.hw - e.lw / 2) < 0.1, `${id} ${s}`);
    }
    start += e.len;
  }
});
