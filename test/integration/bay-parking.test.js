import test from 'node:test';
import assert from 'node:assert/strict';
import { BOX_ANGLES } from '../../js/core/bays.js';
import { MAP, START } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { boxNow } from '../../js/sim/box-task.js';
import { EX } from '../../js/sim/examiner.js';
import { placesFor } from '../../js/sim/topic-places.js';
import { TR, mkVeh, placeOnLane } from '../../js/sim/traffic.js';
import { closeCity } from '../helpers/exam-drive.js';
import { DT, useTown } from '../helpers/district.js';
import { demoFrom } from '../helpers/topic-drive.js';

const EACH = 2;
const LONGEST = 300;
const RUN_UP = { edge: 12, metres: 150 };
const degrees = (id) => Math.round((MAP.edges[id].bay.angle * 180) / Math.PI);

function comeTowards({ site }, metres) {
  const e = MAP.edges[site];
  const lane = e.bay.side > 0 ? 1 : 0;
  const v = mkVeh('car');
  placeOnLane(v, e, lane, e.lane[lane].project(EX.P.x, EX.P.z).s - metres);
  v.v = 7;
  TR.veh = [v];
  return v;
}

function inAndOut(place, seed, each = () => {}) {
  setRng(mulberry32(seed));
  startSimDrive('free', true, { ...place.spot, stage: place.stage });
  demoFrom(place.spot);
  let out = false;
  while (EX.t < LONGEST && !EX.crash && !(out && !EX.task)) {
    driveStep(DT, { keySteer: false }, null);
    out ||= EX.task?.phase === 'out';
    each();
  }
  for (const end = EX.t + 5; EX.t < end && !EX.crash;) driveStep(DT, { keySteer: false }, null);
  AP.on = false;
}

for (const { id } of CITIES)
  test(`a careful driver parks in a bay in ${id}, square and at an angle, and drives out again without a fault`, () => {
    try {
      useTown(id);
      SIM.lesson = null;
      const bays = placesFor(MAP, 'basics', START).filter(({ kind }) => kind === 'box');
      for (const angle of BOX_ANGLES) {
        const some = bays.filter(({ site }) => degrees(site) === angle).slice(0, EACH);
        assert.ok(some.length, `${id}: no bay at ${angle} degrees`);
        for (const [k, place] of some.entries()) {
          inAndOut(place, k + 1);
          const label = `${place.id} at ${angle} degrees`;
          assert.equal(EX.crash, null, label);
          assert.equal(EX.task, null, `${label}: still parking`);
          assert.deepEqual(
            EX.faults.filter(({ sev }) => sev > 0).map(({ code }) => code),
            [],
            label,
          );
          assert.ok(
            EX.faults.some(({ code }) => code === 'boxok'),
            label,
          );
        }
      }
    } finally {
      closeCity();
    }
  });

function meetAtTheBay(place, metres) {
  let car = null;
  inAndOut(place, 1, () => {
    if (!car && EX.task?.phase === 'in' && boxNow(MAP.edges[place.site]).along > -40) car = comeTowards(place, metres);
  });
  return car;
}

for (const { id } of CITIES)
  test(`an oncoming car waits before the bay in the narrowest street of ${id}, and both get through`, () => {
    try {
      useTown(id);
      SIM.lesson = null;
      const width = ({ site }) => MAP.edges[site].hw;
      const [place] = placesFor(MAP, 'basics', START)
        .filter(({ kind, site }) => kind === 'box' && !MAP.edges[site].oneway)
        .sort((a, b) => width(a) - width(b));
      for (const metres of [92, 96, 100, 104]) {
        const label = `${place.id}, ${metres} m`;
        assert.ok(meetAtTheBay(place, metres), label);
        assert.equal(EX.crash, null, label);
        assert.equal(EX.task, null, `${label}: still parking`);
        assert.ok(
          EX.faults.some(({ code }) => code === 'boxok'),
          `${label}: ${EX.faults.map(({ code }) => code)}`,
        );
      }
    } finally {
      closeCity();
    }
  });

function longRunUp(place) {
  const { edgeId, dir, s } = place.spot;
  const lane = MAP.edges[edgeId].lane[dir];
  const from = Math.max(RUN_UP.edge, s - RUN_UP.metres);
  const { x, z, dx, dz } = lane.at(from);
  return { ...place, metres: s - from, spot: { ...place.spot, s: from, x, z, h: Math.atan2(dz, dx), v: 5 } };
}

function cyclistAhead(metres) {
  const v = Object.assign(mkVeh('bike'), { carLane: true, vb: 4.6, lo: -0.55 });
  placeOnLane(v, AP.g.e, AP.g.idx, AP.g.s + metres);
  v.v = v.vb;
  TR.veh = [v];
  return v;
}

for (const { id } of CITIES)
  test(`a careful driver in ${id} who looks for the bay stays behind a cyclist instead of overtaking`, () => {
    try {
      useTown(id);
      SIM.lesson = null;
      const [place] = placesFor(MAP, 'basics', START)
        .filter(({ kind }) => kind === 'box')
        .map(longRunUp)
        .sort((a, b) => b.metres - a.metres);
      let rider = null;
      let overtook = false;
      inAndOut(place, 1, () => {
        rider ||= cyclistAhead(16);
        overtook ||= !!EX.task && !!AP.g.over;
      });
      assert.equal(overtook, false, `${place.id}: overtook on the way to the bay`);
      assert.equal(EX.crash, null, place.id);
      assert.deepEqual(
        EX.faults.map(({ code }) => code),
        ['boxok'],
        place.id,
      );
    } finally {
      closeCity();
    }
  });
