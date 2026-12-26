import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START } from '../../js/core/map.js';
import { CW } from '../../js/core/carriageway.js';
import { DT, SIM } from '../../js/core/state.js';
import { CITIES } from '../../js/data/cities.js';
import { frameLead } from '../../js/render/motion.js';
import { driveStep, keepDriving, recoverCar, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { placesFor } from '../../js/sim/topic-places.js';
import { useTown } from '../helpers/district.js';
import { useCity } from '../helpers/fingerprint.js';

const pad = (steer, gas = null, wheel = false) => ({ steer, gas, brake: null, clutch: null, wheel });
const DEVICES = {
  keys: { idle: { keySteer: true }, gas: { keySteer: true, gas: true }, left: { keySteer: true, left: true } },
  mouse: { idle: { mouseX: 0 }, gas: { mouseX: 0, gas: true }, left: { mouseX: -0.5 } },
  touch: { idle: { pad: null }, gas: { gas: true }, left: { pad: pad(-0.5) } },
  gamepad: { idle: { pad: pad(null) }, gas: { pad: pad(null, 0.8) }, left: { pad: pad(-0.5) } },
  wheel: { idle: { pad: pad(0, 0, true) }, gas: { pad: pad(0, 0.8, true) }, left: { pad: pad(-0.04, 0, true) } },
};
const { keys } = DEVICES;
const { steer } = SIM.opt;
afterEach(() => Object.assign(SIM.opt, { steer }));

function drive(seconds, controls) {
  for (let i = 0; i < seconds / DT && !EX.crash; i++) driveStep(DT, controls, null);
}
function begin(place, device = 'keys') {
  SIM.opt.steer = device === 'mouse' ? 'mouse' : 'keys';
  startSimDrive('free', true, { ...place.spot, stage: place.stage });
  driveStep(DT, DEVICES[device].idle, null);
}
const where = () => [P.x, P.z, P.h];
const mistakes = () => [
  ...EX.faults.filter(({ sev }) => sev > 0).map(({ code }) => code),
  ...(EX.crash ? ['crash'] : []),
];
const useMap = (id) => (id === 'offenbach' ? useCity(1, 'exam') : useTown(id));
const autobahnPlaces = () => placesFor(MAP, 'autobahn', START);
const onTheAutobahn = () => autobahnPlaces().find(({ kind }) => kind === 'leave');

for (const { id } of CITIES.filter(({ autobahn }) => autobahn))
  test(`${id}: who does nothing for 3 s, before and after the first key, makes no mistake at any Autobahn place`, () => {
    useMap(id);
    const places = autobahnPlaces();
    assert.ok(places.length);
    for (const place of places)
      for (const [device, { idle, gas }] of Object.entries(DEVICES)) {
        const about = `${place.id}, ${device}`;
        begin(place, device);
        const at = where();
        drive(3, idle);
        assert.deepEqual([where(), mistakes()], [at, []], about);
        if (!place.spot.v) continue;
        drive(0.2, gas);
        drive(3, idle);
        assert.ok(P.v * 3.6 > 80, about);
        assert.deepEqual(mistakes(), [], about);
      }
  });

test('on a ramp the car stands before the bend, and nobody drives into it while the player waits', () => {
  for (const id of ['offenbach', 'paderborn']) {
    useMap(id);
    for (const place of autobahnPlaces().filter(({ kind }) => kind !== 'leave')) {
      begin(place);
      const lane = MAP.edges[place.spot.edgeId].lane[place.spot.dir];
      assert.equal(P.v, 0, place.id);
      assert.ok(Math.abs(lane.turn(place.spot.s, place.spot.s + 40)) < 0.1, `${place.id} is straight`);
      drive(30, keys.idle);
      assert.deepEqual(mistakes(), [], place.id);
      drive(4, keys.gas);
      assert.ok(P.v > 5, `${place.id}: the gas pedal alone sets the car off`);
    }
  }
});

test('the first steering input wins at once, with every device', () => {
  useMap('offenbach');
  for (const [device, { gas, left }] of Object.entries(DEVICES)) {
    begin(onTheAutobahn(), device);
    drive(DT, gas);
    const { wheel } = P;
    drive(DT, left);
    assert.ok(P.wheel < wheel - 0.005, `${device}: the wheel turns in the first step`);
  }
});

test('the brake and the steering keys start the drive too', () => {
  useMap('offenbach');
  for (const input of [{ brake: true }, keys.left]) {
    begin(onTheAutobahn());
    const at = where();
    drive(0.2, input);
    assert.notDeepEqual(where(), at);
  }
});

test('going on after a crash on the Autobahn waits for the player too', () => {
  useMap('offenbach');
  for (const goOn of [recoverCar, keepDriving]) {
    begin(onTheAutobahn());
    drive(3, keys.gas);
    EX.stopped = { code: 'rail', place: { at: CW.local(P.x, P.z).s, v: 25 } };
    goOn();
    const at = where();
    drive(3, keys.idle);
    assert.deepEqual([where(), P.v > 20], [at, true], goOn.name);
    drive(0.2, keys.gas);
    assert.notDeepEqual(where(), at, goOn.name);
  }
});

test('while the game waits the picture stands still, the limit is right and looking around works', () => {
  useMap('offenbach');
  begin(onTheAutobahn());
  assert.ok(EX.limitNow >= 100);
  let looked = 0;
  driveStep(DT, keys.idle, () => {
    looked++;
    return [];
  });
  SIM.acc = DT / 2;
  assert.deepEqual([frameLead(), looked], [0, 1]);
  driveStep(DT, keys.gas, null);
  assert.equal(frameLead(), DT / 2);
  SIM.acc = 0;
});
