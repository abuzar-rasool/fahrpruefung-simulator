import { clamp } from '../../js/core/util.js';
import { EX, OBST } from '../../js/sim/examiner.js';
import { openScene } from '../../js/sim/junction-scene.js';
import { P } from '../../js/sim/player.js';
import { parkVan } from '../../js/sim/street-events.js';
import { TR, hideout, spawnBall, spawnSiren } from '../../js/sim/traffic.js';
import {
  autobahnCar,
  car,
  cyclist,
  lampShows,
  parkedCar,
  standingCar,
  tramOn,
  walkerAtZebra,
  walkersAcross,
} from './scene-traffic.js';
import {
  backwardsTimes,
  beside,
  drivingOn,
  leavingWithoutLook,
  rocking,
  stoppingEarly,
  settingOffWithout,
  without,
  withoutLookBack,
  withoutShoulderChecks,
} from './scene-tasks.js';
import { closeRoad, layRails, streetId, streetOf } from './scene-town.js';

export const across = (junction, back = 70) => ({ from: junction + '.west', to: junction + '.east', back });
const right = (junction, back = 90) => ({ from: junction + '.west', to: junction + '.south', back });
const left = (junction, back = 90) => ({ from: junction + '.west', to: junction + '.north', back });
const NO_SIGNAL = { signal: false };
const NO_MIRROR = { mirror: false };
const NO_SHOULDER = { shoulder: false };
const PUSHY = { givesWay: false };
const firstTurn = (D) => D.way.conns[0];
const greenAhead = (D) => lampShows(firstTurn(D), 'g', 9);
const leftAtLight = (metres) => ({
  from: 'light.west',
  to: 'light.north',
  back: 70,
  traffic: (D) => {
    greenAhead(D);
    car({ on: 'light.east', to: 'light.west', metres, kmh: 48 });
  },
});
const pastClosedRoad = {
  ...across('rightBeforeLeft'),
  place: () => closeRoad('rightBeforeLeft.south'),
};
const sentIntoClosedRoad = {
  ...pastClosedRoad,
  traffic: (D) => {
    const { node, in: from } = firstTurn(D);
    const edge = streetId('rightBeforeLeft.south');
    EX.trap = { kind: 'works', edge, node: node.id, inE: from.id, out: edge, planTurn: 'right', t: EX.t, exitT: null };
  },
};
const toTheExit = {
  autobahn: 4300,
  metres: 600,
  exits: 'autobahn.off',
  careful: { kmh: (D) => clamp(100 - (D.s - 4650) * 0.45, 54, 100) },
};
const driveway = (e) => e.drives[0].s;
const zebra = (e) => e.zebra;
const metresTo = (street, place) => {
  const e = streetOf(street);
  return place(e) - e.poly.project(P.x, P.z).s;
};
const turnsRightAt = (street, place) => (D, habits, pad) => {
  if (metresTo(street, place) < 3) pad.steer = 1;
};
const slowsDownBefore = (street, place, kmh) => () => clamp(kmh + (metresTo(street, place) - 6) * 1.2, kmh, 27);
const offTheRoad = (street) => () => {
  const e = streetOf(street);
  return e.poly.project(P.x, P.z).dist > e.hw + 1;
};
const levelCrossing = (closedFor) => ({
  from: 'light.south',
  at: 20,
  stopShort: 40,
  place: () => layRails('light.south'),
  traffic: () => {
    TR.time = 43 + closedFor;
  },
  careless: { lights: false },
});
const crossingOnGreen = {
  ...across('light'),
  traffic: (D) => {
    const { node, in: from, out } = firstTurn(D);
    const spec = { node: node.id, from: from.id, out: out.id, nodes: [node.id] };
    openScene({ ...spec, hint: 'crossingLight', other: 'left', more: 0, calm: false });
  },
};
const once = (when, then) => {
  let last = null;
  return (D) => {
    if (last === D || !when(D)) return;
    last = D;
    then(D);
  };
};
const walkersInTheTurn = (seconds) => ({
  ...right('light'),
  traffic: (D) => {
    greenAhead(D);
    walkersAcross(firstTurn(D), seconds);
  },
});
const aroundCyclist = {
  from: 'townStreet',
  at: 60,
  stopShort: 150,
  v: 9,
  traffic: () => cyclist({ on: 'townStreet', at: 136, kmh: 10 }),
  moves: [
    { at: 60, by: -2.6, over: 30 },
    { at: 120, by: 2.6, over: 30 },
  ],
};
const pastCyclistOutsideTown = (by) => ({
  moves: [
    { at: 50, by: -by, over: 32 },
    { at: 106, by, over: 40 },
  ],
});
const passing = (metres, back) => [
  { at: 15, by: -metres, over: 25 },
  { at: back, by: metres, over: 20 },
];
const wallOn = (street) => {
  const { x, z, dx, dz } = streetOf(street).poly.at(20);
  return { x, z, c: dx, s: dz, hl: 0.5, hw: 4 };
};
const outOfBay = {
  from: 'start',
  parked: true,
  v: 0,
  at: 94,
  stopShort: 70,
  moves: [
    { at: -9, by: 2.525, over: 1, side: 0 },
    { at: 5, by: -2.525, over: 12 },
  ],
};
export const kerbStop = {
  from: 'townStreet',
  stopShort: 200,
  moves: [
    { at: 60, by: 0.4, over: 15 },
    { at: 83, by: -0.4, over: 8 },
  ],
  stands: { at: 81, seconds: 6 },
};
export const leftKerbOfOneWay = {
  ...kerbStop,
  from: 'oneway.north',
  stopShort: 100,
  moves: [
    { at: 60, by: -0.8, over: 15 },
    { at: 83, by: 0.8, over: 10 },
  ],
};
export const outOfLayBy = {
  ...outOfBay,
  traffic: () => {
    EX.started = true;
  },
  stands: { at: 8, seconds: 4 },
};
export const afterEmergencyStop = {
  from: 'townStreet',
  stopShort: 60,
  traffic: () => {
    EX.task = { type: 'gb', st: 0, t: EX.t, edge: streetId('townStreet') };
  },
  careful: {
    kmh: 30,
    act: (D, h, pad) => {
      if (EX.task?.st === 2) Object.assign(pad, { gas: 0, brake: 1 });
    },
  },
};
const PULLS_OUT = [
  { when: 'pulls out from the kerb after a stop', ...kerbStop },
  { when: 'pulls out from the left kerb of a one-way street', ...leftKerbOfOneWay },
  { when: 'pulls out of a parking place beside the lane', ...outOfLayBy },
  { when: 'sets off after the emergency stop', ...afterEmergencyStop },
];
const FORGETS = [
  { fault: 'pullInd', what: 'indicating', careless: NO_SIGNAL, frame: (f) => ({ ...f, ind: 0 }) },
  {
    fault: 'pullMir',
    what: 'a look in the mirror',
    careless: NO_MIRROR,
    frame: (f) => ({ ...f, looks: f.looks.filter((look) => look !== 'mirror') }),
  },
  {
    fault: 'pullSh',
    what: 'a shoulder check',
    careless: NO_SHOULDER,
    frame: (f) => ({ ...f, looks: f.looks.filter((look) => look === 'mirror') }),
  },
];
const PULL_OUT_SCENES = FORGETS.flatMap(({ fault, what, careless, frame }) => [
  ...PULLS_OUT.map((scene) => ({ ...scene, fault, when: scene.when + ' without ' + what, careless })),
  {
    task: 'turn',
    fault,
    when: 'sets off after reversing into the side street without ' + what,
    careless: settingOffWithout(frame),
  },
]);
export const busTurnsOutAt = (seconds, hazardStop) => () => {
  Object.assign(TR.bus, { hazardStop, shift: (26 - 12 - TR.time - seconds + 128) % 64 });
};
const queueBehind = (junction) => (D) => {
  lampShows(firstTurn(D), 'g', 12, 5);
  for (const at of [4, 10, 16]) standingCar({ on: junction + '.east', dir: 1, at });
};
const changeToLeft = { from: 'widening', at: 40, stopShort: 250, moves: [{ at: 60, by: -3, over: 40 }] };

export const SCENES = [
  {
    fault: 'indearly',
    when: 'signals before a driveway, long before the turn',
    ...right('rightBeforeLeft'),
    careless: { signalsAhead: 70 },
  },
  {
    fault: 'kerbLow',
    when: 'drives into a driveway faster than walking pace',
    from: 'quietStreet',
    at: 190,
    careful: { kmh: slowsDownBefore('quietStreet', driveway, 7), act: turnsRightAt('quietStreet', driveway) },
    until: offTheRoad('quietStreet'),
    careless: { kmh: slowsDownBefore('quietStreet', driveway, 14) },
  },
  {
    fault: 'kerbRamp',
    when: 'drives onto the pavement at the lowered kerb of the zebra',
    from: 'zebra',
    at: 190,
    stopShort: 150,
    also: ['kerbTouch'],
    careless: { kmh: slowsDownBefore('zebra', zebra, 8), act: turnsRightAt('zebra', zebra) },
    until: offTheRoad('zebra'),
  },
  {
    fault: 'rail',
    when: 'drives over the level crossing on red',
    ...levelCrossing(-3),
  },
  {
    fault: 'train',
    also: ['rail'],
    when: 'drives in front of a train',
    ...levelCrossing(4.5),
  },
  {
    fault: 'lookout',
    when: 'drives off on green without a look at a car that still crosses',
    ...crossingOnGreen,
    careless: PUSHY,
  },
  {
    fault: 'rvlfast',
    when: 'rushes into a junction with priority from the right',
    ...across('rightBeforeLeft'),
    careless: { approach: 29 },
  },
  {
    fault: 'yieldfast',
    when: 'rushes to the priority road',
    from: 'yield.south',
    to: 'yield.north',
    back: 70,
    careless: { approach: 40, pace: 1.05 },
  },
  {
    fault: 'gpstop',
    when: 'turns right at the green arrow plate on red without stopping first',
    from: 'greenArrow.south',
    to: 'greenArrow.east',
    back: 90,
    traffic: (D) => lampShows(firstTurn(D), 'r', 14, 8),
    careless: { stops: false },
  },
  {
    fault: 'vbspeed',
    when: 'drives at 18 km/h where walking pace is the rule',
    from: 'calm',
    seconds: 20,
    until: (D) => D.t > 12,
    careful: { kmh: 6 },
    v: 1.7,
    careless: { kmh: 18 },
  },
  {
    fault: 'keepright',
    when: 'drives in the middle of a narrow street for no reason',
    from: 'quietStreet',
    stopShort: 250,
    careless: { moves: [{ at: 30, by: -1.3, over: 25, side: 0 }] },
  },
  {
    fault: 'indon',
    when: 'forgets the indicator on a straight road',
    from: 'country',
    stopShort: 900,
    careless: {
      act: () => {
        P.ind = 1;
      },
    },
  },
  {
    fault: 'sperr',
    when: 'drives on the hatched area',
    from: 'hatched',
    stopShort: 300,
    careless: { moves: [{ at: 20, by: -2.7, over: 25 }] },
  },
  {
    fault: 'pullInd',
    when: 'pulls out from the kerb without indicating',
    ...outOfBay,
    careless: NO_SIGNAL,
  },
  { fault: 'pullMir', when: 'pulls out from the kerb without a look in the mirror', ...outOfBay, careless: NO_MIRROR },
  { fault: 'pullSh', when: 'pulls out from the kerb without a shoulder check', ...outOfBay, careless: NO_SHOULDER },
  ...PULL_OUT_SCENES,
  {
    fault: 'narrowInd',
    when: 'passes parked cars without indicating left',
    from: 'parkedCars',
    dir: 1,
    stopShort: 60,
    moves: [{ at: 55, by: 0, over: 20, side: -1 }],
    careless: NO_SIGNAL,
  },
  {
    fault: 'narrowMir',
    when: 'passes parked cars without a look in the mirror',
    from: 'parkedCars',
    dir: 1,
    stopShort: 60,
    moves: [{ at: 55, by: 0, over: 20, side: -1 }],
    careless: NO_MIRROR,
  },
  {
    fault: 'narrowGap',
    when: 'squeezes past a delivery van in the second row',
    from: 'townStreet',
    stopShort: 200,
    place: () => parkVan(TR, { e: streetOf('townStreet'), idx: 0, s: 140 }),
    careful: { kmh: 25 },
    v: 7,
    moves: [{ at: 95, by: 0, over: 30, side: -1 }],
    careless: { moves: [{ at: 95, by: 0.4, over: 20, side: -1 }] },
  },
  {
    fault: 'busout',
    when: 'does not let the bus pull out of its stop',
    from: 'bus',
    at: 120,
    stopShort: 80,
    traffic: busTurnsOutAt(3, false),
    careless: PUSHY,
  },
  {
    fault: 'jam',
    when: 'follows a queue into the junction and stands in it',
    ...across('light'),
    traffic: queueBehind('light'),
    until: (D) => D.t > 24,
    careless: PUSHY,
  },
  {
    fault: 'jamline',
    when: 'rolls over the line although the queue leaves no room',
    ...across('light'),
    traffic: queueBehind('light'),
    until: (D) => D.t > 16,
    careless: { lineGap: -1.6 },
  },
  {
    fault: 'jamblock',
    also: ['jam'],
    when: 'blocks the cars that cross because the queue leaves no room',
    ...across('yield'),
    traffic: (D) => {
      for (const at of [4, 10, 16]) standingCar({ on: 'yield.east', dir: 1, at });
      car({ on: 'yield.south', to: 'yield.north', metres: 60, kmh: 25 });
    },
    until: (D) => D.t > 25,
    careless: PUSHY,
  },
  {
    fault: 'coast',
    when: 'rolls along with the clutch down',
    from: 'country',
    gears: 'manual',
    stopShort: 700,
    v: 24,
    careless: {
      act: (D, habits, pad) => {
        pad.clutch = D.t > 4 && D.t < 14 ? 1 : 0;
      },
    },
  },
  {
    fault: 'hirev',
    when: 'stays in third gear at 90',
    from: 'country',
    gears: 'manual',
    stopShort: 800,
    v: 24,
    careless: { gear: 3 },
  },
  {
    fault: 'lorev',
    when: 'drives in sixth gear in town',
    from: 'townStreet',
    gears: 'manual',
    v: 9,
    careless: { gear: 6 },
  },
  {
    fault: 'auxend',
    also: ['shoulder'],
    when: 'drives on past the end of the acceleration lane',
    autobahn: 1830,
    lane: 'aux',
    metres: 420,
    moves: [{ at: 110, by: -3.75, over: 90 }],
    careless: { moves: [] },
  },
  {
    fault: 'abcut',
    when: 'merges right in front of a faster car',
    autobahn: 1830,
    lane: 'aux',
    metres: 480,
    traffic: () => autobahnCar({ s: 1790, lane: 0, kmh: 130 }),
    moves: [{ at: 170, by: -3.75, over: 80 }],
    careless: { moves: [{ at: 60, by: -3.75, over: 60 }] },
  },
  {
    fault: 'keepR',
    when: 'stays in the left lane although the right one is free',
    autobahn: 2300,
    lane: 1,
    metres: 700,
    moves: [{ at: 120, by: 3.75, over: 100 }],
    careless: { moves: [] },
  },
  { fault: 'abslow', when: 'crawls on an empty Autobahn', autobahn: 2300, metres: 900, careless: { kmh: 70 }, v: 22 },
  {
    fault: 'mergeslow',
    when: 'merges at 75 km/h although there is room to speed up',
    autobahn: 1830,
    lane: 'aux',
    metres: 480,
    v: 21,
    moves: [{ at: 170, by: -3.75, over: 80 }],
    careless: { kmh: 75 },
  },
  {
    fault: 'exitslow',
    when: 'brakes on the main lane while the exit lane is already there',
    autobahn: 4250,
    metres: 480,
    moves: [{ at: 270, by: 3.75, over: 80 }],
    careless: { kmh: (D) => (D.s > 4525 ? 60 : 100) },
  },
  {
    fault: 'exitslow',
    when: 'brakes on the main lane and then rolls into the exit lane',
    ...toTheExit,
    careless: { kmh: (D) => clamp(100 - (D.s - 4400) * 0.45, 54, 100) },
  },
  {
    fault: 'gore',
    when: 'takes the exit too late, over the painted area',
    ...toTheExit,
    careless: { takesExit: 'late' },
  },
  {
    fault: 'passR',
    when: 'overtakes on the right',
    autobahn: 2300,
    metres: 700,
    traffic: () => autobahnCar({ s: 2350, lane: 1, kmh: 85 }),
    careful: { kmh: 80 },
    v: 22,
    careless: { kmh: 105 },
  },
  {
    fault: 'shoulder',
    when: 'drives on the hard shoulder',
    autobahn: 2300,
    metres: 400,
    careless: { moves: [{ at: 100, by: 3.4, over: 90 }] },
  },
  { fault: 'lcInd', when: 'changes lanes without indicating', ...changeToLeft, careless: NO_SIGNAL },
  { fault: 'lcMir', when: 'changes lanes without a look in the mirror', ...changeToLeft, careless: NO_MIRROR },
  { fault: 'lcSh', when: 'changes lanes without a shoulder check', ...changeToLeft, careless: NO_SHOULDER },
  {
    fault: 'bikecross',
    when: 'moves onto the cycle lane without a shoulder check',
    from: 'cycleLane.west',
    to: 'cycleLane.east',
    at: 30,
    stopShort: 330,
    moves: [
      { at: 60, by: 1.7, over: 20 },
      { at: 74, by: -1.7, over: 20 },
    ],
    careless: NO_SHOULDER,
  },
  {
    fault: 'bikeout',
    when: 'pulls out around a cyclist without a shoulder check',
    ...aroundCyclist,
    traffic: () => cyclist({ on: 'townStreet', at: 122, kmh: 10 }),
    moves: [
      { at: 60, by: -2.6, over: 50 },
      { at: 115, by: 2.6, over: 30 },
    ],
    careless: NO_SHOULDER,
  },
  {
    fault: 'bikeout',
    when: 'pulls out early around a cyclist who is still far ahead',
    ...aroundCyclist,
    careless: NO_SHOULDER,
  },
  {
    fault: 'bikeout',
    when: 'pulls out around a cyclist on a dashed cycle lane of a narrow street without a shoulder check',
    ...aroundCyclist,
    from: 'narrowAdvisoryLane',
    traffic: () => {
      const w = cyclist({ on: 'narrowAdvisoryLane', at: 122, kmh: 10, onLane: true });
      w.situation = false;
    },
    moves: [
      { at: 60, by: -1.2, over: 30 },
      { at: 120, by: 1.2, over: 30 },
    ],
    careless: NO_SHOULDER,
  },
  {
    fault: 'bikegap',
    when: 'passes a cyclist far too closely',
    ...aroundCyclist,
    careless: {
      keepsBack: false,
      moves: [
        { at: 60, by: -1.7, over: 30 },
        { at: 120, by: 1.7, over: 30 },
      ],
    },
  },
  {
    fault: 'bikegap',
    when: 'leaves a cyclist outside town less than 2 metres',
    from: 'country',
    at: 60,
    stopShort: 1000,
    v: 16.6,
    traffic: () => cyclist({ on: 'country', at: 136, kmh: 10 }),
    careful: { kmh: 60, keepsBack: false },
    ...pastCyclistOutsideTown(2.8),
    careless: pastCyclistOutsideTown(2.2),
  },
  {
    fault: 'bikecut',
    when: 'moves back in right in front of a cyclist and slows down',
    ...aroundCyclist,
    careless: {
      keepsBack: false,
      kmh: (D) => (D.front > 117 ? 6 : 30),
      moves: [
        { at: 60, by: -2.6, over: 30 },
        { at: 117, by: 2.6, over: 20 },
      ],
    },
  },
  {
    fault: 'bikefollow',
    when: 'sticks to the back wheel of a cyclist',
    from: 'townStreet',
    stopShort: 300,
    v: 6,
    traffic: () => cyclist({ on: 'townStreet', at: 50, kmh: 16 }),
    careless: { follow: 0.2 },
  },
  {
    fault: 'bikelane',
    when: 'drives on the cycle lane',
    from: 'cycleLane.west',
    to: 'cycleLane.east',
    at: 40,
    stopShort: 330,
    careless: { moves: [{ at: 20, by: 1.6, over: 40, side: 0 }] },
  },
  {
    fault: 'advisory',
    when: 'drives on the advisory cycle lane without need',
    from: 'advisoryLane',
    stopShort: 200,
    careless: { moves: [{ at: 20, by: 1.6, over: 40, side: 0 }] },
  },
  {
    fault: 'advisory',
    when: 'drives on the advisory cycle lane close behind a cyclist',
    from: 'advisoryLane',
    until: (D) => D.t > 8,
    v: 4.4,
    traffic: () => cyclist({ on: 'advisoryLane', at: 30, kmh: 16, onLane: true }),
    careful: { kmh: 17 },
    careless: { keepsBack: false, moves: [{ at: 5, by: 1.6, over: 20, side: 0 }] },
    also: ['bikefollow'],
    severity: 2,
  },
  {
    fault: 'bus',
    when: 'rushes past a bus with its warning lights on',
    from: 'bus',
    at: 120,
    stopShort: 80,
    traffic: busTurnsOutAt(20, true),
    careless: PUSHY,
  },
  {
    fault: 'ball',
    when: 'does not brake for a ball on the road',
    from: 'quietStreet',
    stopShort: 200,
    traffic: () => parkedCar({ on: 'quietStreet', at: 80 }),
    act: once(
      (D) => D.t > 3,
      () => {
        EX.ballEv = { p: spawnBall(hideout(P, 30, 38)), t0: EX.t, v0: P.v };
      },
    ),
    careless: PUSHY,
  },
  {
    fault: 'crash',
    when: 'drives into a standing car',
    from: 'townStreet',
    at: 60,
    stopShort: 250,
    until: (D) => D.t > 15,
    traffic: () => standingCar({ on: 'townStreet', at: 140 }),
    careless: { keepsBack: false },
  },
  {
    fault: 'dawdle',
    when: 'stays put although the left arrow is green',
    ...left('leftArrow'),
    traffic: (D) => lampShows(firstTurn(D), 'g', 14, 2),
    careless: { kmh: (D) => (D.front > D.way.parts[1].from - 14 && D.t < 20 ? 0 : 46) },
  },
  {
    fault: 'door',
    when: 'passes a parked car whose door opens without room',
    from: 'townStreet',
    at: 60,
    stopShort: 200,
    traffic: () => parkedCar({ on: 'townStreet', at: 140 }),
    act: once(
      (D) => D.t > 2,
      () => {
        EX.doorEv = { c: TR.parked.at(-1), t0: EX.t, warn: 1.1, hold: 6 };
      },
    ),
    careless: PUSHY,
  },
  {
    fault: 'einordnen',
    when: 'turns left from the right-hand lane',
    ...left('twoLanes'),
    careless: { sortsIn: false },
  },
  {
    fault: 'followH',
    when: 'follows with less than half the speed in metres',
    from: 'townStreet',
    stopShort: 150,
    v: 11,
    traffic: () => car({ on: 'townStreet', at: 60, kmh: 34 }),
    careless: { follow: 1.1 },
  },
  {
    fault: 'followQ',
    also: ['followH'],
    when: 'tailgates',
    from: 'townStreet',
    stopShort: 150,
    v: 11,
    traffic: () => car({ on: 'townStreet', at: 60, kmh: 34 }),
    careless: { follow: 0.4 },
  },
  { fault: 'ind', when: 'turns without indicating', ...right('light'), traffic: greenAhead, careless: NO_SIGNAL },
  {
    fault: 'ind',
    when: 'follows the bending priority road without indicating',
    from: 'bend.west',
    to: 'bend.north',
    back: 90,
    careless: NO_SIGNAL,
  },
  {
    fault: 'indside',
    when: 'indicates left and turns right',
    ...right('light'),
    traffic: greenAhead,
    careless: { signal: 'other' },
  },
  {
    fault: 'indwrong',
    when: 'indicates and drives straight on',
    ...across('light'),
    traffic: greenAhead,
    careless: {
      act: (D) => {
        P.ind = D.front > 20 && D.front < 90 ? 1 : 0;
      },
    },
  },
  {
    fault: 'mir',
    when: 'turns without a look in the mirror',
    ...right('light'),
    traffic: greenAhead,
    careless: NO_MIRROR,
  },
  {
    fault: 'sh',
    when: 'turns right without a shoulder check',
    ...right('light'),
    traffic: greenAhead,
    careless: NO_SHOULDER,
  },
  {
    fault: 'posL',
    when: 'turns left from the right-hand edge',
    ...left('light'),
    traffic: greenAhead,
    careless: { moves: [{ at: 5, by: 0.36, over: 25, side: 0 }] },
  },
  {
    fault: 'posR',
    when: 'turns right from the middle of the road',
    ...right('light'),
    traffic: greenAhead,
    careless: { moves: [{ at: 5, by: -0.9, over: 25, side: 0 }] },
  },
  {
    fault: 'island',
    also: ['sperr'],
    when: 'drives onto the traffic island',
    from: 'hatched',
    at: 120,
    stopShort: 150,
    careless: { moves: [{ at: 20, by: -2.9, over: 50 }] },
  },
  {
    fault: 'kerb',
    also: ['kerbTouch'],
    when: 'drives over the kerb',
    from: 'townStreet',
    stopShort: 300,
    careless: { moves: [{ at: 30, by: 4, over: 25, side: 0 }] },
  },
  {
    fault: 'kerbTouch',
    when: 'touches the kerb',
    from: 'townStreet',
    stopShort: 300,
    careless: { moves: [{ at: 30, by: 1.8, over: 40, side: 0 }] },
  },
  {
    fault: 'lat',
    when: 'throws the car around the corner',
    ...left('light'),
    traffic: greenAhead,
    careless: { turnsFaster: 4 },
  },
  {
    fault: 'lights',
    when: 'drives without lights in the dark',
    from: 'townStreet',
    env: { dark: true },
    careful: {
      act: () => {
        P.lights = true;
      },
    },
    careless: { act: () => {} },
  },
  {
    fault: 'wiper',
    when: 'leaves the wipers off in the rain',
    from: 'townStreet',
    env: { rain: true, wet: true },
    careful: {
      act: () => {
        P.lights = true;
        P.wiper = true;
      },
    },
    careless: {
      act: () => {
        P.lights = true;
      },
    },
  },
  {
    fault: 'narrow',
    when: 'forces a way past parked cars against a car that is coming',
    from: 'parkedCars',
    dir: 1,
    stopShort: 60,
    traffic: () => car({ on: 'parkedCars', dir: 0, at: 15, kmh: 28 }),
    moves: [{ at: 55, by: 0, over: 20, side: -1 }],
    careful: { kmh: (D) => (D.t < 16 && D.front > 40 ? 0 : 27) },
    careless: { kmh: null },
  },
  {
    fault: 'offroad',
    also: ['kerb', 'kerbTouch'],
    when: 'leaves the road',
    from: 'country',
    stopShort: 1150,
    careless: { moves: [{ at: 60, by: 6, over: 120, side: 0 }] },
  },
  {
    fault: 'pedturn',
    when: 'does not wait for people who want to cross the side street',
    ...walkersInTheTurn(11.3),
    careless: PUSHY,
  },
  {
    fault: 'prioyield',
    when: 'stops on the priority road for nobody',
    ...across('yield'),
    careless: { kmh: (D) => (D.front > D.way.parts[1].from - 20 && D.t < 16 ? 0 : 46) },
  },
  {
    fault: 'pullcut',
    when: 'pulls out in front of a car',
    ...outOfBay,
    traffic: () => car({ on: 'start', at: 62, kmh: 48 }),
    careful: { kmh: (D) => (D.t < 9 ? 0 : 27) },
    careless: { kmh: null },
  },
  {
    fault: 'pullout',
    when: 'does not brake for a car that pulls out',
    from: 'townStreet',
    at: 60,
    v: 8.3,
    until: (D) => D.t > 6,
    traffic: () => {
      parkedCar({ on: 'townStreet', at: 117 });
      EX.puT = 0;
      EX.hazardCoolT = 0;
    },
    careful: { kmh: 30 },
    careless: { keepsBack: false },
  },
  { fault: 'rbexit', when: 'leaves the roundabout without indicating', ...across('ring'), careless: NO_SIGNAL },
  {
    fault: 'rbind',
    when: 'indicates when entering the roundabout',
    ...across('ring'),
    careless: {
      act: (D) => {
        if (D.front > 40 && D.front < 74) P.ind = 1;
      },
    },
  },
  {
    fault: 'rbfast',
    also: ['lat'],
    when: 'enters the roundabout too fast',
    ...across('ring'),
    careless: { approach: 32, turnsFaster: 3 },
  },
  {
    fault: 'closed',
    when: 'turns into a closed road',
    ...pastClosedRoad,
    careless: { to: 'rightBeforeLeft.south' },
  },
  {
    fault: 'trapstop',
    when: 'stops in the junction because the way is closed',
    ...sentIntoClosedRoad,
    careless: { kmh: (D) => (D.t > 20 ? 28 : clamp((74 - D.front) * 1.5, 0, 28)) },
  },
  {
    fault: 'trapbrake',
    when: 'brakes hard because the way is closed',
    ...sentIntoClosedRoad,
    careless: {
      act: (D, habits, pad) => {
        if (D.front > 45 && D.front < 52 && P.v > 3) Object.assign(pad, { gas: 0, brake: 1 });
      },
    },
  },
  {
    fault: 'red',
    when: 'drives through a red light',
    ...across('light'),
    traffic: (D) => lampShows(firstTurn(D), 'r', 7),
    careless: { lights: false },
  },
  {
    fault: 'red',
    also: ['einordnen'],
    when: 'turns left from the straight lane while only the left arrow is green',
    ...left('leftArrow'),
    traffic: (D) => lampShows(firstTurn(D), 'g', 9, 3),
    careless: { sortsIn: false, lights: false },
  },
  {
    fault: 'yellow',
    when: 'drives on at amber although stopping was possible',
    ...across('light'),
    traffic: (D) => lampShows(firstTurn(D), 'y', 3.9, 1.45),
    careless: { lights: false },
  },
  {
    fault: 'stop',
    when: 'rolls past the stop sign',
    from: 'stop.south',
    to: 'stop.north',
    back: 70,
    careless: { stops: false },
  },
  {
    fault: 'stopline',
    when: 'stops beyond the line at the stop sign',
    from: 'stop.south',
    to: 'stop.north',
    back: 70,
    careless: { lineGap: -1.3 },
  },
  {
    fault: 'stopline',
    when: 'stops beyond the line at a red light and waits there for half a minute',
    ...across('light'),
    traffic: (D) => lampShows(firstTurn(D), 'r', 9),
    careless: { lineGap: -1.3 },
    times: 1,
  },
  {
    fault: 'row',
    when: 'takes the right of way from a car on the priority road',
    from: 'yield.south',
    to: 'yield.north',
    back: 70,
    traffic: () => car({ on: 'yield.east', to: 'yield.west', metres: 130, kmh: 48 }),
    careless: PUSHY,
  },
  {
    fault: 'rowH',
    when: 'makes a car on the priority road brake',
    from: 'yield.south',
    to: 'yield.north',
    back: 70,
    traffic: () => car({ on: 'yield.east', to: 'yield.west', metres: 120, kmh: 48 }),
    careless: PUSHY,
  },
  {
    fault: 'rowH',
    when: 'crosses so late that a car on the priority road brakes to a crawl',
    from: 'yield.south',
    to: 'yield.north',
    back: 70,
    traffic: () => car({ on: 'yield.east', to: 'yield.west', metres: 145, kmh: 48 }),
    careless: PUSHY,
  },
  {
    fault: 'rowH',
    when: 'makes a cyclist on the priority road brake',
    from: 'yield.south',
    to: 'yield.north',
    back: 70,
    traffic: () => cyclist({ on: 'yield.west', to: 'yield.east', metres: 52, kmh: 20 }),
    careless: PUSHY,
  },
  {
    fault: 'rowH',
    when: 'overtakes a cyclist just before turning right and makes them brake',
    ...right('yield', 110),
    traffic: () => cyclist({ on: 'yield.west', to: 'yield.east', metres: 52, kmh: 16 }),
    careless: { ...PUSHY, keepsBack: false, moves: passing(2.8, 84) },
    also: ['bikegap'],
  },
  {
    fault: 'row',
    when: 'turns right across the way of a cyclist who goes straight on',
    ...right('yield', 110),
    traffic: () => cyclist({ on: 'yield.west', to: 'yield.east', metres: 48, kmh: 17 }),
    careless: { ...PUSHY, keepsBack: false, moves: passing(3.2, 95) },
    also: ['bikegap', 'wrong'],
  },
  {
    fault: 'rowH',
    when: 'makes a car from the right brake where right goes before left',
    from: 'rightBeforeLeft.south',
    to: 'rightBeforeLeft.north',
    back: 70,
    traffic: () => car({ on: 'rightBeforeLeft.east', to: 'rightBeforeLeft.west', metres: 80, kmh: 28 }),
    careless: PUSHY,
  },
  {
    fault: 'rowH',
    when: 'turns left at the light and makes an oncoming car brake',
    ...leftAtLight(100),
    careless: PUSHY,
  },
  {
    fault: 'row',
    when: 'turns left at the light into an oncoming car',
    ...leftAtLight(90),
    careless: PUSHY,
    also: ['crash'],
  },
  {
    fault: 'siren',
    when: 'does not make way for the ambulance',
    from: 'country',
    at: 200,
    stopShort: 200,
    act: once(
      (D) => D.t > 1,
      () => spawnSiren(P),
    ),
    careful: { kmh: () => (EX.sir && !EX.sir.done ? 45 : 92) },
    careless: { kmh: 92 },
  },
  { fault: 'slow', when: 'creeps along an empty street', from: 'townStreet', careless: { kmh: 22 } },
  {
    fault: 'solid',
    when: 'crosses the solid line of the turn lane',
    ...left('leftArrow'),
    careless: { sortsIn: 'late' },
  },
  { fault: 'speed1', when: 'drives 55 where 50 is allowed', from: 'townStreet', careless: { kmh: 54.8 } },
  {
    fault: 'tramrow',
    when: 'turns left in front of a tram',
    ...left('tramRoad', 70),
    traffic: () => tramOn({ on: 'tramRoad.east', at: 108, kmh: 30 }),
    careless: PUSHY,
  },
  {
    fault: 'tramblock',
    also: ['tramrow', 'jam'],
    when: 'follows a queue onto the tracks and stands there',
    from: 'tramRoad.south',
    to: 'tramRoad.north',
    back: 70,
    traffic: () => {
      for (const at of [3, 9]) standingCar({ on: 'tramRoad.north', dir: 1, at });
      tramOn({ on: 'tramRoad.east', at: 52, kmh: 30 });
    },
    until: (D) => D.t > 40,
    careless: { givesWay: false, follow: 0.8 },
  },
  {
    fault: 'tramstop',
    when: 'drives past a tram while people get off',
    from: 'tramStreet',
    at: 20,
    stopShort: 150,
    traffic: () => tramOn({ on: 'tramStreet', at: 190, kmh: 12, stopIn: 6 }),
    careless: PUSHY,
  },
  {
    fault: 'tramleft',
    also: ['solid', 'wrong'],
    when: 'overtakes a tram on the left',
    from: 'tramStreet',
    at: 30,
    stopShort: 120,
    traffic: () => tramOn({ on: 'tramStreet', at: 110, kmh: 10 }),
    careless: { moves: [{ at: 10, by: -6, over: 30 }] },
  },
  {
    fault: 'speed2',
    when: 'speeds up to more than 60 for a moment where 50 is allowed',
    from: 'townStreet',
    careless: { kmh: (D) => (D.t > 5 && D.t < 7.4 ? 80 : 46) },
  },
  { fault: 'speed3', when: 'keeps driving 70 where 50 is allowed', from: 'townStreet', careless: { kmh: 70 } },
  {
    fault: 'stall',
    when: 'brakes to a stop without the clutch',
    from: 'townStreet',
    gears: 'manual',
    v: 8,
    until: (D) => D.t > 12,
    careful: { kmh: (D) => (D.t > 4 ? 0 : 30) },
    careless: {
      act: (D, habits, pad) => {
        if (D.t > 4) pad.clutch = 0;
      },
    },
  },
  {
    fault: 'wall',
    when: 'does not stop before the wall at the end of a dead end',
    from: 'deadEnd.south',
    dir: 1,
    at: 10,
    stopShort: 0,
    traffic: () => OBST.push(wallOn('deadEnd.south')),
    until: (D) => D.t > 18,
    careful: { kmh: (D) => (D.front > 50 ? 0 : 27) },
    careless: { kmh: null },
  },
  {
    fault: 'wrong',
    when: 'drives on the left side of the road',
    from: 'quietStreet',
    stopShort: 250,
    careless: { moves: [{ at: 30, by: -2.7, over: 30 }] },
  },
  {
    fault: 'wrongway',
    when: 'drives into a one-way street from the wrong end',
    from: 'oneway.north',
    careless: { reversed: true },
  },
  {
    fault: 'zebra',
    when: 'does not let a person cross at the zebra',
    from: 'zebra',
    at: 155,
    stopShort: 120,
    traffic: () => walkerAtZebra('zebra'),
    careless: PUSHY,
  },
  {
    fault: 'gb',
    when: 'brakes gently when the examiner orders an emergency stop',
    from: 'townStreet',
    stopShort: 100,
    traffic: () => {
      EX.task = { type: 'gb', st: 0, t: EX.t, edge: streetId('townStreet') };
    },
    careful: {
      kmh: 30,
      act: (D, h, pad) => {
        if (EX.task?.st === 2) Object.assign(pad, { gas: 0, brake: 1 });
      },
    },
    careless: {
      act: (D, h, pad) => {
        if (EX.task?.st === 2) Object.assign(pad, { gas: 0, brake: 0.4 });
      },
    },
  },
  {
    fault: 'pednear',
    also: ['pedturn'],
    when: 'turns right past people who are on the road',
    ...walkersInTheTurn(10.6),
    careless: PUSHY,
  },
  {
    fault: 'pedhit',
    also: ['pednear'],
    when: 'turns right into people who are on the road',
    ...walkersInTheTurn(11),
    careless: PUSHY,
  },
  {
    fault: 'rail',
    also: ['shoulder'],
    when: 'hits the crash barrier',
    autobahn: 2300,
    metres: 400,
    careless: { moves: [{ at: 100, by: 6, over: 80 }] },
  },
  { task: 'park', fault: 'parkFast', when: 'reverses into the parking place too fast', careless: backwardsTimes(4) },
  {
    task: 'park',
    fault: 'parkLook',
    when: 'reverses into the parking place without a look round',
    careless: withoutShoulderChecks,
  },
  { task: 'park', fault: 'parkInd', when: 'parks without indicating', careless: without({ ind: 0 }) },
  { task: 'park', fault: 'parkHand', when: 'leaves the car without the handbrake', careless: without({ hand: false }) },
  { task: 'park', fault: 'parkKerb', when: 'touches the kerb while parking', careless: beside(0.6) },
  { task: 'park', fault: 'parkMinor', when: 'parks at a slight angle', careless: stoppingEarly(0.9) },
  { task: 'park', fault: 'parkBad', when: 'stops half inside the parking place', careless: stoppingEarly(0.5) },
  { task: 'bay', fault: 'boxMinor', when: 'parks in the bay a little over the line', careless: beside(-0.6) },
  { task: 'bay', fault: 'boxBad', when: 'drives past the free bay', careless: drivingOn(20) },
  {
    task: 'bay',
    fault: 'boxOut',
    when: 'drives out of the bay without a look round',
    careless: leavingWithoutLook,
  },
  { task: 'turn', fault: 'revLook', when: 'turns round without a look back', careless: withoutLookBack },
  { task: 'reverse', fault: 'revFast', when: 'reverses round the corner too fast', careless: backwardsTimes(4) },
  {
    task: 'reverse',
    fault: 'revMinor',
    when: 'reverses round the corner too far from the kerb',
    careless: beside(-0.5),
  },
  { task: 'reverse', fault: 'revBad', when: 'drives on without reversing round the corner', careless: drivingOn(218) },
  { task: 'turn', fault: 'turnMoves', when: 'needs seven moves to turn round', careless: rocking(2) },
  { task: 'turn', fault: 'turnBad', when: 'drives on without turning round', careless: drivingOn(218) },
];
